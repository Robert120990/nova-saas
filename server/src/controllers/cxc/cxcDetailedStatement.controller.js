const pool = require('../../config/db');
const {
    dteValidoExistsSql,
    dteLatestColSql,
    cxcCreditSaleFilterSql,
    cxcActiveCreditNoteTotalForSaleSql,
    cxcCreditNoteAppliesToCxcSql
} = require('../../services/dteQueryFilters');
const { getCxcBranchConfig } = require('../../services/cxcBranchConfig.service');
const reportPdfHelper = require('../../utils/reportPdfHelper');
const excelService = require('../../services/excel.service');
const { generateDetailedStatementPDF } = require('../../services/pdf/detailedStatementPdf.service');

/**
 * Exports Detailed Customer Statement (Estado de Cuenta Detallado) in PDF or Excel.
 * Modes:
 * - all_consumptions=1: All consumptions in date range regardless of whether paid/cancelled (no receipts).
 * - include_payments=1 (default): All consumptions + payment receipts in date range.
 * - include_payments=0: Only consumptions with pending balance in date range.
 */
const exportDetailedStatementPDF = async (req, res) => {
    const {
        customer_id,
        branch_id,
        start_date,
        end_date,
        startDate,
        endDate,
        format,
        include_payments,
        solo_consumos,
        all_consumptions,
        show_linked_vouchers
    } = req.query;
    const fromDate = (start_date || startDate || '').trim() || null;
    const toDate = (end_date || endDate || '').trim() || null;
    const company_id = req.company_id;
    const isAllConsumptions = all_consumptions === '1' || all_consumptions === 'true';
    const shouldIncludePayments = !isAllConsumptions && solo_consumos !== '1' && solo_consumos !== 'true' && include_payments !== '0' && include_payments !== 'false';
    const onlyPending = !shouldIncludePayments && !isAllConsumptions;
    const showLinkedVouchers = show_linked_vouchers === '1' || show_linked_vouchers === 'true';

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const comp = await reportPdfHelper.getCompanyInfo(company_id);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ? AND company_id = ?', [branch_id, company_id]);
        const [customerRows] = await pool.query(
            'SELECT nombre, correo, nit, nrc, numero_documento, telefono FROM customers WHERE id = ? AND company_id = ?',
            [customer_id, company_id]
        );

        if (!customerRows.length) {
            return res.status(404).json({ message: 'Cliente no encontrado' });
        }
        const customer = customerRows[0];
        const branchName = branchRows[0]?.nombre || 'Sucursal Principal';

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        // 1. Invoiced Credit Sales Items
        let salesSql = `
            SELECT 
                h.id as sale_id,
                i.id as item_id,
                h.fecha_emision as fecha,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CAST(h.id AS CHAR)) as documento,
                CASE h.tipo_documento 
                    WHEN '01' THEN 'FAC' WHEN '03' THEN 'CCF' WHEN '04' THEN 'NR' WHEN '05' THEN 'NC' WHEN '06' THEN 'ND' WHEN '11' THEN 'FEX' WHEN '14' THEN 'FSE'
                    ELSE COALESCE(cat.description, h.tipo_documento)
                END as tipo,
                i.descripcion as producto,
                CAST(COALESCE(i.cantidad, 0) AS DECIMAL(12,4)) as cantidad,
                COALESCE(NULLIF(h.vehicle_plate, ''), NULLIF(cf.placa, ''), '—') as placas,
                '0.00' as odometro,
                ROUND(COALESCE(i.cantidad * i.precio_unitario, i.venta_gravada + i.venta_exenta), 2) as valor,
                0 as abono,
                (COALESCE((SELECT SUM(p.monto) FROM customer_payments p WHERE p.sale_id = h.id), 0) + ${cxcActiveCreditNoteTotalForSaleSql('h')}) as sale_total_abono
            FROM sales_headers h
            JOIN sales_items i ON h.id = i.sale_id
            LEFT JOIN customer_fleets cf ON h.customer_fleet_id = cf.id
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ? 
              AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
              AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
              AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
              AND ${dteValidoExistsSql('h')}
              AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
        `;
        const salesParams = [company_id, branch_id, customer_id];

        if (onlyPending) {
            salesSql += ` AND (h.total_pagar - COALESCE((SELECT SUM(p.monto) FROM customer_payments p WHERE p.sale_id = h.id), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h')}) > 0.001`;
        }
        if (fromDate) { salesSql += ' AND h.fecha_emision >= ?'; salesParams.push(fromDate); }
        if (toDate) { salesSql += ' AND h.fecha_emision <= ?'; salesParams.push(toDate); }

        const [rawSalesRows] = await pool.query(salesSql, salesParams);

        const remainingSaleAbono = new Map();
        if (onlyPending) {
            rawSalesRows.forEach(r => {
                const totalAb = parseFloat(r.sale_total_abono) || 0;
                if (totalAb > 0 && !remainingSaleAbono.has(r.sale_id)) {
                    remainingSaleAbono.set(r.sale_id, totalAb);
                }
            });
        }
        const salesRows = rawSalesRows.map(r => {
            let itemAbono = 0;
            if (onlyPending && remainingSaleAbono.has(r.sale_id)) {
                const rem = remainingSaleAbono.get(r.sale_id) || 0;
                const val = parseFloat(r.valor) || 0;
                itemAbono = Math.min(val, rem);
                remainingSaleAbono.set(r.sale_id, Math.max(0, Math.round((rem - itemAbono) * 100) / 100));
            }
            return { ...r, abono: itemAbono };
        });

        // 2. Gas Station Closeout Credits (if active for this branch)
        let gasRows = [];
        if (gasActive) {
            let gasSql = `
                SELECT 
                    c.fecha_turno as fecha,
                    COALESCE(NULLIF(gcc.documento, ''), CAST(gcc.id AS CHAR)) as documento,
                    COALESCE(NULLIF(gcc.tipo_documento, ''), 'CCF') as tipo,
                    COALESCE(NULLIF(gcc.producto_descripcion, ''), 'COMBUSTIBLE') as producto,
                    CAST(COALESCE(gcc.cantidad, 0) AS DECIMAL(12,4)) as cantidad,
                    COALESCE(NULLIF(gcc.placa, ''), '—') as placas,
                    COALESCE(NULLIF(gcc.kilometraje, ''), '0.00') as odometro,
                    CAST(gcc.monto AS DECIMAL(12,2)) as valor,
                    ${onlyPending ? 'CAST(COALESCE((SELECT SUM(p.monto) FROM customer_payments p WHERE p.gas_credito_id = gcc.id), 0) AS DECIMAL(12,2))' : '0'} as abono
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
            `;
            const gasParams = [company_id, branch_id, customer_id];

            if (onlyPending) {
                gasSql += ' AND (gcc.monto - COALESCE((SELECT SUM(p.monto) FROM customer_payments p WHERE p.gas_credito_id = gcc.id), 0)) > 0.001';
            }
            if (desdeFecha) { gasSql += ' AND c.fecha_turno >= ?'; gasParams.push(desdeFecha); }
            if (fromDate) { gasSql += ' AND c.fecha_turno >= ?'; gasParams.push(fromDate); }
            if (toDate) { gasSql += ' AND c.fecha_turno <= ?'; gasParams.push(toDate); }

            const [gRows] = await pool.query(gasSql, gasParams);
            gasRows = gRows;
        }

        // 3. Customer Payments (Abonos)
        let paymentRows = [];
        if (shouldIncludePayments) {
            let paymentsSql = `
                SELECT 
                    p.id, p.sale_id, p.gas_credito_id,
                    p.fecha_pago as fecha,
                    COALESCE(NULLIF(p.referencia, ''), CONCAT('REC-', p.id)) as documento,
                    'RECIBO' as tipo, p.metodo_pago,
                    '—' as placas, '—' as odometro,
                    CAST(p.monto AS DECIMAL(12,2)) as abono
                FROM customer_payments p
                WHERE p.company_id = ? AND p.branch_id = ? AND p.customer_id = ?
                  AND (
                      p.gas_credito_id IS NULL OR (
                          ? = 1 AND EXISTS (
                              SELECT 1 FROM gas_station_closeout_creditos gcc2
                              JOIN gas_station_closeouts c2 ON gcc2.closeout_id = c2.id
                              WHERE gcc2.id = p.gas_credito_id
                              ${desdeFecha ? 'AND c2.fecha_turno >= ?' : ''}
                          )
                      )
                  )
            `;
            const paymentParams = [
                company_id, branch_id, customer_id,
                gasActive ? 1 : 0,
                ...(gasActive && desdeFecha ? [desdeFecha] : [])
            ];

            if (fromDate) { paymentsSql += ' AND p.fecha_pago >= ?'; paymentParams.push(fromDate); }
            if (toDate) { paymentsSql += ' AND p.fecha_pago <= ?'; paymentParams.push(toDate); }

            const [rawPaymentRows] = await pool.query(paymentsSql, paymentParams);
            const saleIds = Array.from(new Set(rawPaymentRows.map(p => p.sale_id).filter(Boolean)));
            const gasCreditoIds = Array.from(new Set(rawPaymentRows.map(p => p.gas_credito_id).filter(Boolean)));

            const salesMap = new Map();
            if (saleIds.length > 0) {
                const [sList] = await pool.query('SELECT id, total_pagar FROM sales_headers WHERE id IN (?)', [saleIds]);
                sList.forEach(s => salesMap.set(s.id, s));
            }
            const gasMap = new Map();
            if (gasCreditoIds.length > 0) {
                const [gList] = await pool.query('SELECT id, monto FROM gas_station_closeout_creditos WHERE id IN (?)', [gasCreditoIds]);
                gList.forEach(g => gasMap.set(g.id, g));
            }

            let allPriorPayments = [];
            if (saleIds.length > 0 || gasCreditoIds.length > 0) {
                const conds = [];
                const priorParams = [];
                if (saleIds.length > 0) { conds.push('sale_id IN (?)'); priorParams.push(saleIds); }
                if (gasCreditoIds.length > 0) { conds.push('gas_credito_id IN (?)'); priorParams.push(gasCreditoIds); }
                const [pRows] = await pool.query(
                    `SELECT id, sale_id, gas_credito_id, monto, fecha_pago FROM customer_payments WHERE ${conds.join(' OR ')} ORDER BY fecha_pago ASC, id ASC`,
                    priorParams
                );
                allPriorPayments = pRows;
            }

            paymentRows = rawPaymentRows.map(p => {
                const abonoMonto = parseFloat(p.abono) || 0;
                let saldoAnterior = abonoMonto;
                const calcPrior = (key, id, total) => {
                    const pDate = new Date(p.fecha).getTime();
                    const prior = allPriorPayments.filter(p2 =>
                        p2[key] === id &&
                        (new Date(p2.fecha_pago).getTime() < pDate || (new Date(p2.fecha_pago).getTime() === pDate && p2.id < p.id))
                    ).reduce((sum, p2) => sum + (parseFloat(p2.monto) || 0), 0);
                    return Math.max(abonoMonto, Math.round((total - prior) * 100) / 100);
                };
                if (p.sale_id) {
                    saldoAnterior = calcPrior('sale_id', p.sale_id, parseFloat(salesMap.get(p.sale_id)?.total_pagar) || 0);
                } else if (p.gas_credito_id) {
                    saldoAnterior = calcPrior('gas_credito_id', p.gas_credito_id, parseFloat(gasMap.get(p.gas_credito_id)?.monto) || 0);
                }
                const metodo = p.metodo_pago ? ` (${p.metodo_pago})` : '';
                return {
                    fecha: p.fecha,
                    documento: p.documento,
                    tipo: p.tipo,
                    producto: `ABONO A CUENTA${metodo}`,
                    cantidad: 0,
                    placas: p.placas,
                    odometro: p.odometro,
                    valor: saldoAnterior,
                    abono: abonoMonto,
                    acumulado: Math.round((saldoAnterior - abonoMonto) * 100) / 100
                };
            });
        }

        // 3b. Credit Notes applying to CxC (when including payments / full statement)
        let ncRows = [];
        if (shouldIncludePayments) {
            let ncSql = `
                SELECT
                    h.fecha_emision as fecha,
                    COALESCE(${dteLatestColSql('h', 'numero_control')}, CAST(h.id AS CHAR)) as documento,
                    'NC' as tipo,
                    'NOTA DE CRÉDITO' as producto,
                    0 as cantidad,
                    '—' as placas,
                    '—' as odometro,
                    0 as valor,
                    CAST(h.total_pagar AS DECIMAL(12,2)) as abono
                FROM sales_headers h
                WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ?
                  AND ${cxcCreditNoteAppliesToCxcSql('h')}
                  AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
                  AND ${dteValidoExistsSql('h')}
            `;
            const ncParams = [company_id, branch_id, customer_id];
            if (fromDate) { ncSql += ' AND h.fecha_emision >= ?'; ncParams.push(fromDate); }
            if (toDate) { ncSql += ' AND h.fecha_emision <= ?'; ncParams.push(toDate); }
            const [rawNcRows] = await pool.query(ncSql, ncParams);
            ncRows = rawNcRows;
        }

        // 4. Combine and sort
        const combined = [...salesRows, ...gasRows, ...paymentRows, ...ncRows].sort((a, b) => {
            const da = new Date(a.fecha).getTime();
            const db = new Date(b.fecha).getTime();
            if (da !== db) return da - db;
            return String(a.documento).localeCompare(String(b.documento));
        });

        // 4b. Optionally attach linked closeout vouchers as informational sub-rows beneath their parent DTE
        let expandedRows = combined;
        if (showLinkedVouchers && salesRows.length > 0) {
            const distinctSaleIds = Array.from(new Set(salesRows.map(r => r.sale_id).filter(Boolean)));
            if (distinctSaleIds.length > 0) {
                const [linkedVouchers] = await pool.query(`
                    SELECT
                        gcc.sale_id,
                        c.fecha_turno as fecha,
                        COALESCE(NULLIF(gcc.documento, ''), CAST(gcc.id AS CHAR)) as documento,
                        COALESCE(NULLIF(gcc.tipo_documento, ''), 'VALE') as tipo,
                        COALESCE(NULLIF(gcc.producto_descripcion, ''), 'COMBUSTIBLE') as producto,
                        CAST(COALESCE(gcc.cantidad, 0) AS DECIMAL(12,4)) as cantidad,
                        COALESCE(NULLIF(gcc.placa, ''), '—') as placas,
                        COALESCE(NULLIF(gcc.kilometraje, ''), '0.00') as odometro,
                        CAST(gcc.monto AS DECIMAL(12,2)) as valor_referencia
                    FROM gas_station_closeout_creditos gcc
                    JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                    WHERE gcc.sale_id IN (?)
                    ORDER BY c.fecha_turno ASC, gcc.id ASC
                `, [distinctSaleIds]);

                const vouchersBySale = new Map();
                const lastIndexBySale = new Map();
                linkedVouchers.forEach(v => {
                    if (!vouchersBySale.has(v.sale_id)) vouchersBySale.set(v.sale_id, []);
                    vouchersBySale.get(v.sale_id).push(v);
                });
                combined.forEach((row, idx) => {
                    if (row.sale_id) lastIndexBySale.set(row.sale_id, idx);
                });

                expandedRows = [];
                combined.forEach((row, idx) => {
                    expandedRows.push(row);
                    if (row.sale_id && lastIndexBySale.get(row.sale_id) === idx && vouchersBySale.has(row.sale_id)) {
                        const subRows = vouchersBySale.get(row.sale_id).map(v => ({
                            fecha: v.fecha,
                            documento: v.documento,
                            tipo: v.tipo,
                            producto: v.producto,
                            cantidad: v.cantidad,
                            placas: v.placas,
                            odometro: v.odometro,
                            valor: 0,
                            abono: 0,
                            acumulado: 0,
                            valor_referencia: v.valor_referencia,
                            isLinkedVoucher: true
                        }));
                        expandedRows.push(...subRows);
                    }
                });
            }
        }

        // 5. Map calculations (never double-count informational linked voucher sub-rows)
        let totalCantidad = 0;
        let totalValor = 0;
        let totalAbono = 0;

        const movements = expandedRows.map(item => {
            const cantidad = parseFloat(item.cantidad) || 0;
            if (item.isLinkedVoucher) {
                return {
                    ...item,
                    cantidad,
                    valor: 0,
                    abono: 0,
                    acumulado: 0
                };
            }
            const valor = parseFloat(item.valor) || 0;
            const abono = parseFloat(item.abono) || 0;
            const acumulado = item.acumulado !== undefined ? item.acumulado : (valor - abono);
            totalCantidad += cantidad;
            totalValor += valor;
            totalAbono += abono;
            return { ...item, cantidad, valor, abono, acumulado };
        });

        const totalAcumulado = totalValor - totalAbono;

        // 6. Handle Excel Export
        if (format === 'excel' || req.query.format === 'excel') {
            const cleanCustName = (customer.nombre || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_');
            const buffer = await excelService.createExcelBuffer({
                title: `ESTADO DE CUENTA DETALLADO - ${(customer.nombre || '').toUpperCase()}`,
                subtitle: [
                    (fromDate && toDate) ? `PERÍODO DEL ${fromDate} AL ${toDate}` : '',
                    isAllConsumptions ? '(CONSUMO DEL PERÍODO - INCLUYE CANCELADOS)' : (onlyPending ? '(SOLO CONSUMOS)' : '')
                ].filter(Boolean).join(' - ') || undefined,
                sheets: [{
                    name: 'Estado de Cuenta Detallado',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 14 },
                        { header: 'Documento', key: 'documento', width: 18 },
                        { header: 'Tipo', key: 'tipo', width: 12 },
                        { header: 'Producto', key: 'producto', width: 34 },
                        { header: 'Placas', key: 'placas', width: 16 },
                        { header: 'Odómetro', key: 'odometro', width: 14 },
                        { header: 'Galones', key: 'cantidad', width: 14 },
                        { header: 'Valor', key: 'valor', width: 16 },
                        { header: 'Abono', key: 'abono', width: 16 },
                        { header: 'Acumulado', key: 'acumulado', width: 16 }
                    ],
                    data: [
                        ...movements.map(m => ({
                            fecha: reportPdfHelper.formatDate(m.fecha),
                            documento: m.isLinkedVoucher ? `↳ Vale #${m.documento}` : m.documento,
                            tipo: m.tipo,
                            producto: m.isLinkedVoucher ? `${m.producto} (Incluido en DTE)` : m.producto,
                            placas: m.placas,
                            odometro: m.odometro,
                            cantidad: m.cantidad,
                            valor: m.isLinkedVoucher ? 0 : m.valor,
                            abono: m.isLinkedVoucher ? 0 : m.abono,
                            acumulado: m.isLinkedVoucher ? 0 : m.acumulado
                        })),
                        {
                            fecha: '', documento: '', tipo: '',
                            producto: 'TOTAL VALORES',
                            placas: '', odometro: '',
                            cantidad: Math.round(totalCantidad * 100) / 100,
                            valor: totalValor, abono: totalAbono, acumulado: totalAcumulado
                        }
                    ]
                }]
            });
            return excelService.sendExcelResponse(res, buffer, `Estado_Cuenta_Detallado_${cleanCustName}.xlsx`);
        }

        // 7. Handle PDF Generation
        const pdfData = {
            company: comp,
            branch_name: branchName,
            customer_name: customer.nombre,
            customer_email: customer.correo,
            customer_nit: customer.nit || customer.numero_documento,
            customer_nrc: customer.nrc,
            customer_phone: customer.telefono,
            startDate: fromDate,
            endDate: toDate,
            movements,
            totalCantidad,
            totalAcumulado,
            onlyConsumptions: onlyPending,
            allConsumptions: isAllConsumptions
        };

        const pdfBuffer = await generateDetailedStatementPDF(pdfData);
        const cleanName = (customer.nombre || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_');

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="Estado_Cuenta_Detallado_${cleanName}.pdf"`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('Error in exportDetailedStatementPDF:', error);
        res.status(500).json({ message: 'Error al generar estado de cuenta detallado', error: error.message });
    }
};

module.exports = {
    exportDetailedStatementPDF,
    getCreditosAfectanCxcConfig: getCxcBranchConfig
};
