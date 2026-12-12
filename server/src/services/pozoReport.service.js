const pool = require('../config/db');
const excelService = require('./excel.service');
const reportPdfHelper = require('../utils/reportPdfHelper');
const pozoCuotaService = require('./pozoCuota.service');

const fmtNum = (v) =>
    (Number(v) || 0).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });

/**
 * Obtiene y consolida datos diarios, entregas de efectivo y cuota de m³ del Pozo.
 */
async function fetchPozoReportData(companyId, branchId, startDate, endDate) {
    const [company, branchRows, despDaily, corteDaily, entregasRows, quotaSummary] = await Promise.all([
        reportPdfHelper.getCompanyInfo(companyId),
        pool.query('SELECT nombre FROM branches WHERE id = ? LIMIT 1', [branchId]),
        pool.query(
            `SELECT DATE_FORMAT(d.fecha, '%Y-%m-%d') AS fecha,
                    COUNT(DISTINCT d.id) AS despachos,
                    MIN(NULLIF(d.odometro_inicial, 0)) AS odometro_inicial,
                    MAX(NULLIF(d.odometro_final, 0)) AS odometro_final,
                    SUM(CASE WHEN d.odometro_inicial IS NOT NULL AND d.odometro_final IS NOT NULL
                                  AND d.odometro_final >= d.odometro_inicial
                             THEN (d.odometro_final - d.odometro_inicial) ELSE 0 END) AS consumo_m3,
                    COALESCE((
                        SELECT SUM(ds.subtotal)
                        FROM pozo_despachos d2
                        JOIN pozo_despacho_servicios ds ON ds.despacho_id = d2.id
                        WHERE d2.company_id = d.company_id AND d2.branch_id = d.branch_id AND d2.fecha = d.fecha
                    ), 0) AS total_ventas,
                    MAX(NULLIF(d.encargado, '')) AS encargado_despacho
             FROM pozo_despachos d
             WHERE d.company_id = ? AND d.branch_id = ? AND d.fecha BETWEEN ? AND ?
             GROUP BY d.fecha
             ORDER BY d.fecha ASC`,
            [companyId, branchId, startDate, endDate]
        ),
        pool.query(
            `SELECT DATE_FORMAT(c.fecha, '%Y-%m-%d') AS fecha,
                    c.encargado,
                    c.estado,
                    c.odometro_final_manual,
                    COALESCE(SUM(g.monto), 0) AS total_gastos
             FROM pozo_cortes c
             LEFT JOIN pozo_corte_gastos g ON g.corte_id = c.id
             WHERE c.company_id = ? AND c.branch_id = ? AND c.fecha BETWEEN ? AND ?
             GROUP BY c.id
             ORDER BY c.fecha ASC`,
            [companyId, branchId, startDate, endDate]
        ),
        pool.query(
            `SELECT id, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, persona_entrega, persona_recibe, monto
             FROM pozo_entregas_efectivo
             WHERE company_id = ? AND branch_id = ? AND fecha BETWEEN ? AND ?
             ORDER BY fecha ASC, id ASC`,
            [companyId, branchId, startDate, endDate]
        ),
        pozoCuotaService.computeQuotaSummary(companyId, branchId, { fecha: endDate }),
    ]);

    const branchName = branchRows[0]?.[0]?.nombre || `Sucursal #${branchId}`;
    const byDate = new Map();

    for (const d of despDaily[0]) {
        byDate.set(d.fecha, {
            fecha: d.fecha,
            encargado: d.encargado_despacho || '---',
            estado: 'Sin corte',
            despachos: Number(d.despachos || 0),
            odometro_inicial: d.odometro_inicial != null ? Number(d.odometro_inicial) : null,
            odometro_final: d.odometro_final != null ? Number(d.odometro_final) : null,
            consumo_m3: pozoCuotaService.round2(d.consumo_m3),
            ventas: pozoCuotaService.round2(d.total_ventas),
            gastos: 0,
            neto: pozoCuotaService.round2(d.total_ventas),
        });
    }

    for (const c of corteDaily[0]) {
        const existing = byDate.get(c.fecha) || {
            fecha: c.fecha,
            encargado: c.encargado || '---',
            estado: 'Abierto',
            despachos: 0,
            odometro_inicial: null,
            odometro_final: null,
            consumo_m3: 0,
            ventas: 0,
            gastos: 0,
            neto: 0,
        };
        existing.encargado = c.encargado || existing.encargado;
        existing.estado = c.estado === 'cerrado' ? 'Cerrado' : 'Abierto';
        if (c.odometro_final_manual != null && Number(c.odometro_final_manual) > 0 && existing.odometro_final == null) {
            existing.odometro_final = Number(c.odometro_final_manual);
        }
        existing.gastos = pozoCuotaService.round2(c.total_gastos);
        existing.neto = pozoCuotaService.round2(existing.ventas - existing.gastos);
        byDate.set(c.fecha, existing);
    }

    const rows = Array.from(byDate.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const entregas = entregasRows[0] || [];

    const totals = rows.reduce(
        (acc, r) => ({
            despachos: acc.despachos + r.despachos,
            consumo_m3: pozoCuotaService.round2(acc.consumo_m3 + r.consumo_m3),
            ventas: pozoCuotaService.round2(acc.ventas + r.ventas),
            gastos: pozoCuotaService.round2(acc.gastos + r.gastos),
            neto: pozoCuotaService.round2(acc.neto + r.neto),
        }),
        { despachos: 0, consumo_m3: 0, ventas: 0, gastos: 0, neto: 0 }
    );
    const totalEntregado = pozoCuotaService.round2(
        entregas.reduce((sum, e) => sum + (Number(e.monto) || 0), 0)
    );

    return {
        company,
        branchName,
        startDate,
        endDate,
        rows,
        entregas,
        totals,
        totalEntregado,
        quotaSummary,
    };
}

/**
 * Construye buffer Excel no bloqueante mediante Worker Threads.
 */
async function buildPozoExcelBuffer(report) {
    const sheets = [
        {
            name: 'Resumen Diario',
            columns: [
                { header: 'Fecha', key: 'fecha', width: 14 },
                { header: 'Encargado', key: 'encargado', width: 24 },
                { header: 'Estado Corte', key: 'estado', width: 14 },
                { header: 'Despachos', key: 'despachos', width: 12 },
                { header: 'Odómetro Ini', key: 'odometro_inicial', width: 14 },
                { header: 'Odómetro Fin', key: 'odometro_final', width: 14 },
                { header: 'Consumo m³', key: 'consumo_m3', width: 14 },
                { header: 'Ventas ($)', key: 'ventas', width: 14 },
                { header: 'Gastos ($)', key: 'gastos', width: 14 },
                { header: 'Neto ($)', key: 'neto', width: 14 },
            ],
            data: [
                ...report.rows.map((r) => ({
                    ...r,
                    fecha: reportPdfHelper.formatDate(r.fecha),
                    odometro_inicial: r.odometro_inicial ?? '',
                    odometro_final: r.odometro_final ?? '',
                })),
                {
                    fecha: 'TOTALES',
                    encargado: '',
                    estado: '',
                    despachos: report.totals.despachos,
                    odometro_inicial: '',
                    odometro_final: '',
                    consumo_m3: report.totals.consumo_m3,
                    ventas: report.totals.ventas,
                    gastos: report.totals.gastos,
                    neto: report.totals.neto,
                },
            ],
        },
        {
            name: 'Entregas de Efectivo',
            columns: [
                { header: 'Fecha', key: 'fecha', width: 14 },
                { header: 'Persona Entrega', key: 'persona_entrega', width: 26 },
                { header: 'Persona Recibe', key: 'persona_recibe', width: 26 },
                { header: 'Monto ($)', key: 'monto', width: 16 },
            ],
            data: [
                ...report.entregas.map((e) => ({
                    fecha: reportPdfHelper.formatDate(e.fecha),
                    persona_entrega: e.persona_entrega || '',
                    persona_recibe: e.persona_recibe || '',
                    monto: pozoCuotaService.round2(e.monto),
                })),
                {
                    fecha: 'TOTAL',
                    persona_entrega: '',
                    persona_recibe: '',
                    monto: report.totalEntregado,
                },
            ],
        },
    ];

    if (report.quotaSummary?.configured && Array.isArray(report.quotaSummary.meses)) {
        sheets.push({
            name: 'Cuota Mensual m3',
            columns: [
                { header: 'Mes', key: 'mes', width: 12 },
                { header: 'Despachos', key: 'despachos', width: 12 },
                { header: 'Consumo m³', key: 'consumo_m3', width: 14 },
                { header: 'Tope Mensual m³', key: 'limite_mensual_m3', width: 16 },
                { header: 'Disponible m³', key: 'disponible_m3', width: 15 },
                { header: 'Exceso m³', key: 'exceso_m3', width: 14 },
                { header: '% Uso', key: 'porcentaje', width: 10 },
                { header: 'Estado', key: 'status', width: 14 },
            ],
            data: report.quotaSummary.meses,
        });
    }

    return excelService.createExcelBuffer({
        title: `REPORTE CONTROL DE POZO - ${report.branchName.toUpperCase()} (${reportPdfHelper.formatDate(report.startDate)} al ${reportPdfHelper.formatDate(report.endDate)})`,
        sheets,
    });
}

const COLS = [
    { label: 'FECHA', width: 62, align: 'left' },
    { label: 'ENCARGADO', width: 115, align: 'left' },
    { label: 'ESTADO', width: 55, align: 'left' },
    { label: 'DESP.', width: 40, align: 'right' },
    { label: 'ODO. INI', width: 62, align: 'right' },
    { label: 'ODO. FIN', width: 62, align: 'right' },
    { label: 'CONSUMO m³', width: 72, align: 'right' },
    { label: 'VENTAS', width: 88, align: 'right' },
    { label: 'GASTOS', width: 88, align: 'right' },
    { label: 'NETO', width: 88, align: 'right' },
];

function drawTableHeader(doc, startX, y) {
    const totalW = COLS.reduce((s, c) => s + c.width, 0);
    doc.save();
    doc.rect(startX, y, totalW, 14).fill('#f1f5f9');
    doc.fontSize(7).font('Helvetica-Bold').fillColor('#0f172a');
    let x = startX;
    for (const col of COLS) {
        doc.text(col.label, x + 3, y + 3.5, { width: col.width - 6, align: col.align, lineBreak: false });
        x += col.width;
    }
    doc.strokeColor('#cbd5e1').lineWidth(0.6).moveTo(startX, y + 14).lineTo(startX + totalW, y + 14).stroke();
    doc.restore();
    return y + 17;
}

/**
 * Construye buffer PDF institucional (Landscape, LETTER, sin firmas).
 */
async function buildPozoPdfBuffer(report) {
    const { doc, getBuffer } = reportPdfHelper.createPdfDocument('landscape');
    const periodText = `DEL ${reportPdfHelper.formatDate(report.startDate)} AL ${reportPdfHelper.formatDate(report.endDate)}`;
    reportPdfHelper.renderHeader(doc, report.company, 'REPORTE DE CONTROL DE POZO', periodText, 'landscape', report.branchName);

    const startX = 30;
    const totalW = 732;
    let y = doc.y + 2;

    doc.save();
    doc.roundedRect(startX, y, totalW, 30, 4).fill('#f8fafc').strokeColor('#e2e8f0').lineWidth(0.5).stroke();
    const quotaText = report.quotaSummary?.configured && report.quotaSummary.mes_actual
        ? `${fmtNum(report.quotaSummary.mes_actual.consumo_m3)} / ${fmtNum(report.quotaSummary.mes_actual.limite_mensual_m3)} m³ (${report.quotaSummary.mes_actual.porcentaje}%)`
        : 'Sin cuota configurada';
    doc.fontSize(7.2).font('Helvetica-Bold').fillColor('#0f172a');
    doc.text(
        `Despachos: ${report.totals.despachos}    |    Consumo Período: ${fmtNum(report.totals.consumo_m3)} m³    |    Ventas: ${reportPdfHelper.fmt(report.totals.ventas)}    |    Gastos: ${reportPdfHelper.fmt(report.totals.gastos)}    |    Neto: ${reportPdfHelper.fmt(report.totals.neto)}`,
        startX + 10,
        y + 6,
        { width: totalW - 20 }
    );
    doc.fontSize(7).font('Helvetica').fillColor('#475569');
    doc.text(
        `Entregas de Efectivo (período): ${reportPdfHelper.fmt(report.totalEntregado)}    |    Estado Cuota Mes (${report.quotaSummary?.mes_referencia || '---'}): ${quotaText}`,
        startX + 10,
        y + 17,
        { width: totalW - 20 }
    );
    doc.restore();
    y += 38;

    y = drawTableHeader(doc, startX, y);

    if (report.rows.length === 0) {
        doc.fontSize(8).font('Helvetica').fillColor('#64748b')
            .text('No hay movimientos de pozo registrados en el período seleccionado.', startX, y + 8, { width: totalW, align: 'center' });
        y += 28;
    } else {
        for (const r of report.rows) {
            if (y > 510) {
                doc.addPage();
                reportPdfHelper.renderHeader(doc, report.company, 'REPORTE DE CONTROL DE POZO', periodText, 'landscape', report.branchName);
                y = drawTableHeader(doc, startX, doc.y + 2);
            }

            const vals = [
                reportPdfHelper.formatDate(r.fecha),
                reportPdfHelper.fitText(doc, r.encargado, COLS[1].width - 6),
                r.estado,
                String(r.despachos),
                r.odometro_inicial != null ? fmtNum(r.odometro_inicial) : '—',
                r.odometro_final != null ? fmtNum(r.odometro_final) : '—',
                `${fmtNum(r.consumo_m3)} m³`,
                reportPdfHelper.fmt(r.ventas),
                reportPdfHelper.fmt(r.gastos),
                reportPdfHelper.fmt(r.neto),
            ];

            doc.fontSize(7).font('Helvetica').fillColor('#1e293b');
            let x = startX;
            COLS.forEach((col, idx) => {
                doc.text(vals[idx], x + 3, y + 2, { width: col.width - 6, align: col.align, lineBreak: false });
                x += col.width;
            });
            doc.strokeColor('#f1f5f9').lineWidth(0.4).moveTo(startX, y + 13).lineTo(startX + totalW, y + 13).stroke();
            y += 14;
        }

        if (y > 510) {
            doc.addPage();
            reportPdfHelper.renderHeader(doc, report.company, 'REPORTE DE CONTROL DE POZO', periodText, 'landscape', report.branchName);
            y = drawTableHeader(doc, startX, doc.y + 2);
        }
        doc.save();
        doc.rect(startX, y, totalW, 15).fill('#f8fafc');
        doc.strokeColor('#94a3b8').lineWidth(0.7).moveTo(startX, y).lineTo(startX + totalW, y).stroke();
        const totVals = [
            'TOTALES', '', '',
            String(report.totals.despachos), '', '',
            `${fmtNum(report.totals.consumo_m3)} m³`,
            reportPdfHelper.fmt(report.totals.ventas),
            reportPdfHelper.fmt(report.totals.gastos),
            reportPdfHelper.fmt(report.totals.neto),
        ];
        doc.fontSize(7.2).font('Helvetica-Bold').fillColor('#0f172a');
        let x = startX;
        COLS.forEach((col, idx) => {
            doc.text(totVals[idx], x + 3, y + 3.5, { width: col.width - 6, align: col.align, lineBreak: false });
            x += col.width;
        });
        doc.restore();
        y += 22;
    }

    if (y > 525) {
        doc.addPage();
        reportPdfHelper.renderHeader(doc, report.company, 'REPORTE DE CONTROL DE POZO', periodText, 'landscape', report.branchName);
        y = doc.y + 10;
    }
    reportPdfHelper.renderClosingFooter(doc, startX, y + 4, report.rows.length, 'Días');
    reportPdfHelper.renderPageNumbers(doc);
    doc.end();
    return getBuffer();
}

module.exports = {
    fetchPozoReportData,
    buildPozoExcelBuffer,
    buildPozoPdfBuffer,
};
