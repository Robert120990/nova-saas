const reportPdfHelper = require('../utils/reportPdfHelper');
const excelService = require('./excel.service');

/**
 * Genera el buffer de Excel de transacciones Fusion usando el Worker Pool (no bloqueante).
 */
async function buildTransactionsExcelBuffer({ transactions = [], summary = {}, company, branchName, periodText }) {
    const rows = (Array.isArray(transactions) ? transactions : []).map((tx) => ({
        saleId: tx.saleId || '',
        endDate: tx.endDateIso || tx.endDate || '',
        endTime: tx.endTimeFormatted || tx.endTime || '',
        pumpId: tx.pumpId || 0,
        hoseId: tx.hoseId || 0,
        gradeName: tx.gradeName || tx.gradeId || '',
        volume: Number((parseFloat(tx.volume) || 0).toFixed(3)),
        amount: Number((parseFloat(tx.amount) || 0).toFixed(2)),
        price: Number((parseFloat(tx.price) || 0).toFixed(3)),
        initialVolume: Number((parseFloat(tx.initialVolume) || 0).toFixed(3)),
        finalVolume: Number((parseFloat(tx.finalVolume) || 0).toFixed(3)),
        saleType: tx.saleType || '',
        paymentType: tx.paymentType || ''
    }));

    if (rows.length > 0) {
        rows.push({
            saleId: 'TOTAL',
            endDate: '',
            endTime: '',
            pumpId: '',
            hoseId: '',
            gradeName: `${summary.totalCount ?? rows.length} transacciones`,
            volume: Number((parseFloat(summary.totalVolume) || 0).toFixed(3)),
            amount: Number((parseFloat(summary.totalAmount) || 0).toFixed(2)),
            price: '',
            initialVolume: '',
            finalVolume: '',
            saleType: '',
            paymentType: ''
        });
    }

    const title = [
        company?.razon_social ? String(company.razon_social).toUpperCase() : 'TRANSACCIONES FUSION FFC',
        'REPORTE DE TRANSACCIONES DE COMBUSTIBLE',
        branchName ? `Sucursal: ${branchName}` : null,
        periodText || null
    ].filter(Boolean).join(' — ');

    return excelService.createExcelBuffer({
        title,
        sheets: [{
            name: 'Transacciones',
            columns: [
                { header: 'Sale ID', key: 'saleId', width: 12 },
                { header: 'Fecha', key: 'endDate', width: 13 },
                { header: 'Hora', key: 'endTime', width: 11 },
                { header: 'Bomba', key: 'pumpId', width: 9 },
                { header: 'Manguera', key: 'hoseId', width: 11 },
                { header: 'Producto', key: 'gradeName', width: 26 },
                { header: 'Volumen (Gal)', key: 'volume', width: 14 },
                { header: 'Monto ($)', key: 'amount', width: 14 },
                { header: 'PPU ($/Gal)', key: 'price', width: 13 },
                { header: 'Lect. Inicial', key: 'initialVolume', width: 15 },
                { header: 'Lect. Final', key: 'finalVolume', width: 15 },
                { header: 'Tipo Venta', key: 'saleType', width: 13 },
                { header: 'Pago', key: 'paymentType', width: 13 }
            ],
            data: rows
        }]
    });
}

/**
 * Envía el PDF oficial horizontal de transacciones Fusion (SIN FIRMAS).
 */
function sendTransactionsPdfResponse(res, { transactions = [], summary = {}, company, branchName, periodText }) {
    const orientation = 'landscape';
    const margin = 30;
    const contentWidth = 792 - (margin * 2);

    const cols = [
        { key: 'saleId', label: 'SALE ID', width: 46, align: 'left' },
        { key: 'fecha', label: 'FECHA', width: 54, align: 'center' },
        { key: 'hora', label: 'HORA', width: 44, align: 'center' },
        { key: 'bomba', label: 'BOMBA', width: 34, align: 'center' },
        { key: 'mang', label: 'MANG.', width: 34, align: 'center' },
        { key: 'producto', label: 'PRODUCTO / GRADO', width: 134, align: 'left' },
        { key: 'volume', label: 'VOL. (GAL)', width: 56, align: 'right' },
        { key: 'amount', label: 'MONTO ($)', width: 60, align: 'right' },
        { key: 'price', label: 'PPU ($/G)', width: 48, align: 'right' },
        { key: 'initVol', label: 'LECT. INICIAL', width: 70, align: 'right' },
        { key: 'finalVol', label: 'LECT. FINAL', width: 70, align: 'right' },
        { key: 'saleType', label: 'TIPO', width: 42, align: 'center' },
        { key: 'payType', label: 'PAGO', width: 40, align: 'center' }
    ];

    const drawTableHeader = (doc) => {
        const y = doc.y;
        doc.rect(margin, y, contentWidth, 14).fill('#f1f5f9');
        doc.moveTo(margin, y + 14).lineTo(margin + contentWidth, y + 14).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7);
        let x = margin;
        for (const c of cols) {
            doc.text(c.label, x + 2, y + 4, { width: c.width - 4, align: c.align, lineBreak: false });
            x += c.width;
        }
        doc.y = y + 16;
    };

    const list = Array.isArray(transactions) ? transactions : [];

    reportPdfHelper.buildPDF(res, (doc) => {
        const subtitle = branchName ? `Estación: ${branchName}` : '';
        reportPdfHelper.renderHeader(
            doc,
            company,
            'REPORTE DE TRANSACCIONES — CONTROLADOR FUSION FFC',
            periodText,
            orientation,
            subtitle
        );

        drawTableHeader(doc);

        doc.font('Helvetica').fontSize(6.8).fillColor('#1e293b');
        const fmtNum3 = (v) => (parseFloat(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

        for (let i = 0; i < list.length; i++) {
            const tx = list[i];
            if (doc.y > 510) {
                doc.addPage({ size: 'LETTER', layout: orientation, margin });
                drawTableHeader(doc);
                doc.font('Helvetica').fontSize(6.8).fillColor('#1e293b');
            }

            const rowY = doc.y;
            if (i % 2 === 1) {
                doc.rect(margin, rowY - 1, contentWidth, 12).fill('#f8fafc');
                doc.fillColor('#1e293b');
            }

            const values = {
                saleId: String(tx.saleId || ''),
                fecha: reportPdfHelper.formatDate(tx.endDateIso || tx.endDate),
                hora: String(tx.endTimeFormatted || tx.endTime || ''),
                bomba: String(tx.pumpId || ''),
                mang: String(tx.hoseId || ''),
                producto: reportPdfHelper.fitText(doc, tx.gradeName || tx.gradeId || '', 130),
                volume: fmtNum3(tx.volume),
                amount: reportPdfHelper.fmt(tx.amount),
                price: `$${fmtNum3(tx.price)}`,
                initVol: fmtNum3(tx.initialVolume),
                finalVol: fmtNum3(tx.finalVolume),
                saleType: reportPdfHelper.fitText(doc, tx.saleType || '-', 38),
                payType: reportPdfHelper.fitText(doc, tx.paymentType || '-', 36)
            };

            let x = margin;
            for (const c of cols) {
                doc.text(values[c.key], x + 2, rowY + 2, { width: c.width - 4, align: c.align, lineBreak: false });
                x += c.width;
            }
            doc.y = rowY + 12;
        }

        if (doc.y > 495) {
            doc.addPage({ size: 'LETTER', layout: orientation, margin });
            drawTableHeader(doc);
        }

        // Fila de totales
        const totY = doc.y + 3;
        doc.moveTo(margin, totY).lineTo(margin + contentWidth, totY).strokeColor('#0f172a').lineWidth(0.75).stroke();
        doc.rect(margin, totY + 1, contentWidth, 15).fill('#f1f5f9');
        doc.font('Helvetica-Bold').fontSize(7.2).fillColor('#0f172a');

        let txX = margin;
        for (const c of cols) {
            let txt = '';
            if (c.key === 'producto') txt = `TOTAL (${list.length} transacciones)`;
            if (c.key === 'volume') txt = fmtNum3(summary.totalVolume);
            if (c.key === 'amount') txt = reportPdfHelper.fmt(summary.totalAmount);
            if (txt) {
                doc.text(txt, txX + 2, totY + 5, { width: c.width - 4, align: c.align, lineBreak: false });
            }
            txX += c.width;
        }
        doc.y = totY + 22;

        reportPdfHelper.renderClosingFooter(doc, list.length, 'Transacciones');
        reportPdfHelper.renderPageNumbers(doc);
    }, orientation);
}

module.exports = {
    buildTransactionsExcelBuffer,
    sendTransactionsPdfResponse
};
