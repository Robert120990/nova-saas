const pool = require('../config/db');
const mailer = require('../services/mailer.service');
const {
    dteValidoExistsSql,
    dteLatestColSql,
    cxcCreditSaleFilterSql,
    cxcActiveCreditNoteTotalForSaleSql,
    cxcCreditNoteAppliesToCxcSql
} = require('../services/dteQueryFilters');
const { getCxcBranchConfig } = require('../services/cxcBranchConfig.service');
const { 
    generateStatementPDF, 
    generateAgingPDF,
    generateTrupputStatementPDF,
    generateCustomerBalancesPDF,
    generatePaymentReceiptPDF
  } = require('../services/pdf.service');
const excelService = require('../services/excel.service');
const notificationService = require('../services/notification.service');
const reportPdfHelper = require('../utils/reportPdfHelper');
const { exportDetailedStatementPDF } = require('./cxc/cxcDetailedStatement.controller');

const extractDateYMD = (d) => {
    if (!d) return '';
    if (typeof d === 'string') return d.split('T')[0].substring(0, 10);
    if (d instanceof Date && !isNaN(d)) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }
    return String(d).substring(0, 10);
};

/**
 * Obtiene la configuración de gasolinera para determinar si los créditos de cierre afectan CxC.
 */
const getCreditosAfectanCxcConfig = async (companyId, branchId) => getCxcBranchConfig(companyId, branchId);

/**
 * Obtiene el estado de cuenta de un cliente para una sucursal específica.
 */
const getCustomerStatement = async (req, res) => {
    const { customer_id, branch_id, search, page = 1, limit = 15 } = req.query;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    const offset = (page - 1) * limit;
    const searchTerm = search ? `%${search}%` : null;

    try {
        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        let countGasSql = '';
        let countGasParams = [];
        if (gasActive) {
            countGasSql = `
                UNION ALL
                SELECT gcc.id FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                ${searchTerm ? 'AND (gcc.documento LIKE ? OR gcc.cliente_nombre LIKE ?)' : ''}
            `;
            countGasParams = [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : []),
                ...(searchTerm ? [searchTerm, searchTerm] : [])
            ];
        }

        const [totalRows] = await pool.query(`
            SELECT COUNT(*) as total FROM (
                SELECT h.id FROM sales_headers h
                WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ? 
                AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
                AND ${dteValidoExistsSql('h')}
                AND (
                    (COALESCE(h.tipo_documento, '') NOT IN ('05', '07') AND (h.payment_condition = 2 OR h.condicion_operacion = 2) AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })})
                    OR ${cxcCreditNoteAppliesToCxcSql('h')}
                )
                ${searchTerm ? 'AND (h.codigo_generacion LIKE ? OR h.id LIKE ?)' : ''}
                UNION ALL
                SELECT p.id FROM customer_payments p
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
                ${searchTerm ? 'AND (p.referencia LIKE ? OR p.notas LIKE ?)' : ''}
                ${countGasSql}
            ) as combined
        `, [
            company_id, branch_id, customer_id,
            ...(searchTerm ? [searchTerm, searchTerm] : []),
            company_id, branch_id, customer_id,
            gasActive ? 1 : 0,
            ...(gasActive && desdeFecha ? [desdeFecha] : []),
            ...(searchTerm ? [searchTerm, searchTerm] : []),
            ...countGasParams
        ]);

        const totalItems = totalRows[0].total;

        const [sales] = await pool.query(`
            SELECT 
                h.id as doc_id,
                h.fecha_emision as fecha,
                COALESCE(cat.description, h.tipo_documento) as tipo,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, h.id) as numero,
                CASE WHEN COALESCE(h.tipo_documento, '') = '05' THEN 0 ELSE h.total_pagar END as cargo,
                CASE WHEN COALESCE(h.tipo_documento, '') = '05' THEN h.total_pagar ELSE 0 END as abono,
                CASE
                    WHEN COALESCE(h.tipo_documento, '') = '05' THEN 'NOTA DE CRÉDITO'
                    WHEN COALESCE(h.tipo_documento, '') = '06' THEN 'NOTA DE DÉBITO'
                    WHEN h.tipo_documento = '00' OR h.observaciones LIKE '%SALDO INICIAL%' THEN 'SALDO INICIAL'
                    ELSE 'VENTA'
                END as concepto,
                COALESCE(c.nombre, h.cliente_nombre, CONCAT('CLIENTE #', c.id)) as cliente_nombre
            FROM sales_headers h
            JOIN customers c ON h.customer_id = c.id
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ? 
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND (
                (COALESCE(h.tipo_documento, '') NOT IN ('05', '07') AND (h.payment_condition = 2 OR h.condicion_operacion = 2) AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })})
                OR ${cxcCreditNoteAppliesToCxcSql('h')}
            )
            ${searchTerm ? 'AND (h.numero_control LIKE ? OR h.id LIKE ?)' : ''}
        `, [company_id, branch_id, customer_id, ...(searchTerm ? [searchTerm, searchTerm] : [])]);

        let gasCredits = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    gcc.id as doc_id,
                    c.fecha_turno as fecha,
                    gcc.tipo_documento as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) as numero,
                    gcc.monto as cargo,
                    0 as abono,
                    CONCAT('CRÉDITO TURNO #', COALESCE(c.numero_turno, c.id), CASE WHEN gcc.producto_descripcion != '' THEN CONCAT(' - ', gcc.producto_descripcion) ELSE '' END) as concepto,
                    COALESCE(cust.nombre, gcc.cliente_nombre, CONCAT('CLIENTE #', cust.id)) as cliente_nombre
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                LEFT JOIN customers cust ON gcc.cliente_id = cust.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                ${searchTerm ? 'AND (gcc.documento LIKE ? OR gcc.cliente_nombre LIKE ?)' : ''}
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : []),
                ...(searchTerm ? [searchTerm, searchTerm] : [])
            ]);
            gasCredits = gRows;
        }

        const [payments] = await pool.query(`
            SELECT 
                p.id as doc_id,
                p.fecha_pago as fecha,
                'RECIBO' as tipo,
                p.referencia as numero,
                0 as cargo,
                p.monto as abono,
                'ABONO' as concepto,
                COALESCE(c.nombre, CONCAT('CLIENTE #', c.id)) as cliente_nombre
            FROM customer_payments p
            JOIN customers c ON p.customer_id = c.id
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
            ${searchTerm ? 'AND (p.referencia LIKE ? OR p.notas LIKE ?)' : ''}
        `, [
            company_id, branch_id, customer_id,
            gasActive ? 1 : 0,
            ...(gasActive && desdeFecha ? [desdeFecha] : []),
            ...(searchTerm ? [searchTerm, searchTerm] : [])
        ]);

        const movementsAll = [...sales, ...gasCredits, ...payments].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let currentBalance = 0;
        const historyAll = movementsAll.map(m => {
            currentBalance += (parseFloat(m.cargo) - parseFloat(m.abono));
            return { ...m, balance: currentBalance };
        });

        const historyPaginated = historyAll.slice(offset, offset + parseInt(limit));

        res.json({
            movements: historyPaginated,
            total_balance: currentBalance,
            pagination: {
                total: totalItems,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(totalItems / limit)
            }
        });
    } catch (error) {
        console.error('Error in getCustomerStatement:', error);
        res.status(500).json({ message: 'Error al obtener estado de cuenta' });
    }
};

/**
 * Obtiene documentos pendientes (ventas a crédito y créditos de gasolinera con saldo > 0) ordenados del más antiguo al más reciente.
 */
const getPendingDocuments = async (req, res) => {
    const { customer_id, branch_id } = req.query;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        const [rows] = await pool.query(`
            SELECT 
                h.id as sale_id,
                NULL as gas_credito_id,
                h.fecha_emision as fecha,
                COALESCE(cat.description, h.tipo_documento) as tipo,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) as documento,
                h.total_pagar as total_original,
                (COALESCE(SUM(p.monto), 0) + ${cxcActiveCreditNoteTotalForSaleSql('h')}) as total_abonado,
                ROUND(h.total_pagar - COALESCE(SUM(p.monto), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h')}, 2) as saldo_pendiente
            FROM sales_headers h
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            LEFT JOIN customer_payments p ON p.sale_id = h.id
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ?
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
            AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
            GROUP BY h.id, h.fecha_emision, h.tipo_documento, cat.description, h.total_pagar, h.codigo_generacion, h.numero_control, h.company_id
            HAVING saldo_pendiente >= 0.01
            ORDER BY h.fecha_emision ASC, h.id ASC
        `, [company_id, branch_id, customer_id]);

        let gasPending = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    NULL as sale_id,
                    gcc.id as gas_credito_id,
                    c.fecha_turno as fecha,
                    CONCAT('Crédito Turno - ', gcc.tipo_documento) as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id), ' (Turno #', COALESCE(c.numero_turno, c.id), ')') as documento,
                    gcc.monto as total_original,
                    COALESCE(SUM(p.monto), 0) as total_abonado,
                    ROUND(gcc.monto - COALESCE(SUM(p.monto), 0), 2) as saldo_pendiente
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                LEFT JOIN customer_payments p ON p.gas_credito_id = gcc.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                GROUP BY gcc.id, c.fecha_turno, gcc.tipo_documento, gcc.documento, c.numero_turno, c.id, gcc.monto
                HAVING saldo_pendiente >= 0.01
                ORDER BY c.fecha_turno ASC, gcc.id ASC
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : [])
            ]);
            gasPending = gRows;
        }

        const combined = [...rows, ...gasPending].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        res.json(combined);
    } catch (error) {
        console.error('Error in getPendingDocuments:', error);
        res.status(500).json({ message: 'Error al obtener documentos pendientes' });
    }
};

/**
 * Registra uno o varios abonos para un cliente (uno por documento).
 */
const registerPayment = async (req, res) => {
    const { customer_id, branch_id, fecha_pago, metodo_pago, referencia, notas, documentos } = req.body;
    const company_id = req.company_id;

    if (!customer_id || !branch_id || !metodo_pago || !documentos || !Array.isArray(documentos)) {
        return res.status(400).json({ message: 'Faltan datos obligatorios' });
    }

    const validDocs = documentos.filter(d => parseFloat(d.monto) > 0);
    if (validDocs.length === 0) {
        return res.status(400).json({ message: 'Debe haber al menos un documento con monto de abono mayor a cero' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Insert first document to get the base insertId as the recibo_numero
        const [firstResult] = await conn.query(`
            INSERT INTO customer_payments 
            (company_id, branch_id, customer_id, sale_id, gas_credito_id, monto, fecha_pago, metodo_pago, referencia, notas, recibo_numero)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
        `, [
            company_id, branch_id, customer_id,
            validDocs[0].sale_id || null,
            validDocs[0].gas_credito_id || null,
            parseFloat(validDocs[0].monto),
            fecha_pago,
            metodo_pago,
            referencia || null,
            notas || null
        ]);

        const reciboNumero = firstResult.insertId;
        await conn.query('UPDATE customer_payments SET recibo_numero = ? WHERE id = ?', [reciboNumero, reciboNumero]);

        const insertedIds = [reciboNumero];

        // 2. Insert remaining documents assigned to the same recibo_numero
        for (let i = 1; i < validDocs.length; i++) {
            const doc = validDocs[i];
            const [result] = await conn.query(`
                INSERT INTO customer_payments 
                (company_id, branch_id, customer_id, sale_id, gas_credito_id, monto, fecha_pago, metodo_pago, referencia, notas, recibo_numero)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                company_id, branch_id, customer_id,
                doc.sale_id || null,
                doc.gas_credito_id || null,
                parseFloat(doc.monto),
                fecha_pago,
                metodo_pago,
                referencia || null,
                notas || null,
                reciboNumero
            ]);
            insertedIds.push(result.insertId);
        }

        await conn.commit();

        // Enviar un solo correo de comprobante para el abono global
        mailer.sendPaymentReceiptEmail(reciboNumero).catch(err => {
            console.error(`[CXC Controller] Error sending payment email for receipt ${reciboNumero} on registration:`, err);
        });

        const [customerRows] = await pool.query('SELECT nombre FROM customers WHERE id = ? AND company_id = ?', [customer_id, company_id]);
        const customerName = customerRows.length > 0 ? customerRows[0].nombre : '';
        const totalMonto = validDocs.reduce((acc, d) => acc + parseFloat(d.monto || 0), 0);

        notificationService.notify('cxc_payment_received', req.company_id, req.user?.branch_id, {
            pago_id: reciboNumero,
            cliente_nombre: customerName,
            monto: Math.round(totalMonto * 100) / 100,
            referencia: referencia || '',
            sucursal: req.branch_name || ''
        }).catch(() => {});

        res.status(201).json({
            id: reciboNumero,
            recibo_numero: reciboNumero,
            ids: insertedIds,
            message: `Abono global registrado exitosamente (${validDocs.length} documentos)`
        });
    } catch (error) {
        await conn.rollback();
        console.error('Error in registerPayment:', error);
        res.status(500).json({ message: 'Error al registrar los abonos' });
    } finally {
        conn.release();
    }
};

/**
 * Obtiene el historial de abonos agrupado por recibo global (paginado).
 */
const getPaymentHistory = async (req, res) => {
    const { customer_id, branch_id, page = 1, limit = 15, search = '' } = req.query;
    const company_id = req.company_id;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    let whereClauses = ['p.company_id = ?'];
    let queryParams = [company_id];

    if (customer_id && customer_id !== 'undefined' && customer_id !== '') {
        whereClauses.push('p.customer_id = ?');
        queryParams.push(customer_id);
    }
    if (branch_id && branch_id !== 'undefined' && branch_id !== '') {
        whereClauses.push('p.branch_id = ?');
        queryParams.push(branch_id);
    }
    if (search) {
        const cleanSearch = String(search).trim();
        const s = `%${cleanSearch}%`;
        const numericSearch = parseInt(cleanSearch.replace(/\D/g, ''), 10);
        const searchId = !isNaN(numericSearch) ? numericSearch : null;

        whereClauses.push(`(
            p.recibo_numero = ? 
            OR CAST(COALESCE(p.recibo_numero, p.id) AS CHAR) LIKE ? 
            OR LPAD(COALESCE(p.recibo_numero, p.id), 6, '0') LIKE ? 
            OR CONCAT('REC-', LPAD(COALESCE(p.recibo_numero, p.id), 5, '0')) LIKE ? 
            OR p.referencia LIKE ? 
            OR c.nombre LIKE ? 
            OR p.recibo_numero IN (
                SELECT sub_p.recibo_numero 
                FROM customer_payments sub_p
                LEFT JOIN sales_headers sub_h ON sub_p.sale_id = sub_h.id
                LEFT JOIN dtes sub_d ON sub_h.id = sub_d.venta_id
                LEFT JOIN gas_station_closeout_creditos sub_gcc ON sub_p.gas_credito_id = sub_gcc.id
                WHERE sub_p.company_id = ?
                AND (sub_d.numero_control LIKE ? OR sub_gcc.documento LIKE ? OR CONCAT('VTA-', sub_h.id) LIKE ?)
            )
        )`);
        queryParams.push(searchId, s, s, s, s, s, company_id, s, s, s);
    }

    const whereStr = whereClauses.join(' AND ');

    try {
        const [[{ total }]] = await pool.query(`
            SELECT COUNT(DISTINCT COALESCE(p.recibo_numero, p.id)) as total 
            FROM customer_payments p
            LEFT JOIN customers c ON p.customer_id = c.id
            WHERE ${whereStr}
        `, queryParams);

        const [rows] = await pool.query(`
            SELECT 
                COALESCE(p.recibo_numero, p.id) as id,
                COALESCE(p.recibo_numero, p.id) as recibo_numero,
                p.fecha_pago,
                ROUND(SUM(p.monto), 2) as monto,
                p.metodo_pago,
                p.referencia,
                p.notas,
                MAX(p.created_at) as created_at,
                c.nombre as cliente_nombre,
                b.nombre as sucursal_nombre,
                COUNT(p.id) as documentos_count,
                CASE 
                    WHEN COUNT(p.id) = 1 THEN
                        CASE 
                            WHEN MAX(p.gas_credito_id) IS NOT NULL THEN CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(MAX(gcc.documento), ''), MAX(gcc.id)), ' (Turno #', COALESCE(MAX(gsc.numero_turno), MAX(gsc.id)), ')')
                            ELSE COALESCE(
                                (SELECT MAX(d2.numero_control) FROM dtes d2 WHERE d2.venta_id = MAX(h.id)),
                                CONCAT('VTA-', MAX(h.id))
                            )
                        END
                    ELSE CONCAT(COUNT(p.id), ' DOCUMENTOS ABONADOS')
                END as documento_afectado,
                GROUP_CONCAT(DISTINCT COALESCE(d.numero_control, gcc.documento, CONCAT('VTA-', h.id)) SEPARATOR ', ') as documentos_resumen
            FROM customer_payments p
            LEFT JOIN customers c ON p.customer_id = c.id
            LEFT JOIN branches b ON p.branch_id = b.id
            LEFT JOIN sales_headers h ON p.sale_id = h.id
            LEFT JOIN gas_station_closeout_creditos gcc ON p.gas_credito_id = gcc.id
            LEFT JOIN gas_station_closeouts gsc ON gcc.closeout_id = gsc.id
            LEFT JOIN dtes d ON h.id = d.venta_id
            WHERE ${whereStr}
            GROUP BY COALESCE(p.recibo_numero, p.id), p.fecha_pago, p.metodo_pago, p.referencia, p.notas, c.nombre, b.nombre
            ORDER BY p.fecha_pago DESC, COALESCE(p.recibo_numero, p.id) DESC
            LIMIT ? OFFSET ?
        `, [...queryParams, parseInt(limit), offset]);

        res.json({
            payments: rows,
            pagination: {
                total,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(total / parseInt(limit))
            }
        });
    } catch (error) {
        console.error('Error in getPaymentHistory:', error);
        res.status(500).json({ message: 'Error al obtener historial de abonos' });
    }
};

/**
 * Obtiene el detalle de un recibo de abono con sus documentos abonados.
 */
const getPaymentById = async (req, res) => {
    const { id } = req.params;
    const company_id = req.company_id;

    try {
        const [targetRows] = await pool.query(
            'SELECT id, recibo_numero FROM customer_payments WHERE (id = ? OR recibo_numero = ?) AND company_id = ? LIMIT 1',
            [id, id, company_id]
        );
        if (targetRows.length === 0) return res.status(404).json({ message: 'Abono no encontrado' });
        const targetRecibo = targetRows[0].recibo_numero || targetRows[0].id;

        const [rows] = await pool.query(`
            SELECT 
                p.*,
                c.nombre as cliente_nombre,
                c.correo as cliente_correo,
                b.nombre as sucursal_nombre,
                CASE
                    WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('Crédito Turno - ', gcc.tipo_documento)
                    ELSE COALESCE(cat.description, h.tipo_documento)
                END as documento_tipo,
                CASE
                    WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id))
                    ELSE COALESCE(d.numero_control, CONCAT('VTA-', h.id))
                END as documento_aplicado,
                CASE
                    WHEN p.gas_credito_id IS NOT NULL THEN gsc.fecha_turno
                    ELSE h.fecha_emision
                END as fecha_documento,
                CASE
                    WHEN p.gas_credito_id IS NOT NULL THEN gcc.tipo_documento
                    ELSE h.tipo_documento
                END as tipo_documento,
                CASE
                    WHEN p.gas_credito_id IS NOT NULL THEN gcc.monto
                    ELSE h.total_pagar
                END as total_documento
            FROM customer_payments p
            JOIN customers c ON p.customer_id = c.id
            JOIN branches b ON p.branch_id = b.id
            LEFT JOIN sales_headers h ON p.sale_id = h.id
            LEFT JOIN gas_station_closeout_creditos gcc ON p.gas_credito_id = gcc.id
            LEFT JOIN gas_station_closeouts gsc ON gcc.closeout_id = gsc.id
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            LEFT JOIN dtes d ON h.id = d.venta_id
            WHERE (p.recibo_numero = ? OR p.id = ?) AND p.company_id = ?
            ORDER BY p.id ASC
        `, [targetRecibo, targetRecibo, company_id]);

        if (rows.length === 0) return res.status(404).json({ message: 'Abono no encontrado' });

        const first = rows[0];
        const totalMonto = rows.reduce((acc, r) => acc + parseFloat(r.monto || 0), 0);

        res.json({
            id: first.recibo_numero || first.id,
            recibo_numero: first.recibo_numero || first.id,
            fecha_pago: first.fecha_pago,
            monto: Math.round(totalMonto * 100) / 100,
            metodo_pago: first.metodo_pago,
            referencia: first.referencia,
            notas: first.notas,
            cliente_nombre: first.cliente_nombre,
            cliente_correo: first.cliente_correo,
            sucursal_nombre: first.sucursal_nombre,
            documentos_count: rows.length,
            documentos: rows.map(r => ({
                id: r.id,
                sale_id: r.sale_id,
                gas_credito_id: r.gas_credito_id,
                documento_tipo: r.documento_tipo,
                documento_aplicado: r.documento_aplicado,
                fecha_documento: r.fecha_documento,
                total_documento: r.total_documento,
                monto: r.monto
            }))
        });
    } catch (error) {
        console.error('Error in getPaymentById:', error);
        res.status(500).json({ message: 'Error al obtener el abono' });
    }
};

/**
 * Actualiza un abono existente.
 */
const updatePayment = async (req, res) => {
    const { id } = req.params;
    const { monto, fecha_pago, metodo_pago, referencia, notas } = req.body;
    const company_id = req.company_id;

    if (!monto || !fecha_pago || !metodo_pago) {
        return res.status(400).json({ message: 'Monto, fecha y método de pago son obligatorios' });
    }

    try {
        const [existing] = await pool.query(
            'SELECT id FROM customer_payments WHERE (recibo_numero = ? OR id = ?) AND company_id = ?',
            [id, id, company_id]
        );
        if (existing.length === 0) return res.status(404).json({ message: 'Abono no encontrado' });

        await pool.query(`
            UPDATE customer_payments 
            SET fecha_pago = ?, metodo_pago = ?, referencia = ?, notas = ?
            WHERE (recibo_numero = ? OR id = ?) AND company_id = ?
        `, [fecha_pago, metodo_pago, referencia || null, notas || null, id, id, company_id]);

        res.json({ message: 'Abono actualizado correctamente' });
    } catch (error) {
        console.error('Error in updatePayment:', error);
        res.status(500).json({ message: 'Error al actualizar el abono' });
    }
};

/**
 * Elimina un abono completo (todos los documentos asociados al recibo).
 */
const deletePayment = async (req, res) => {
    const { id } = req.params;
    const company_id = req.company_id;

    try {
        const [existing] = await pool.query(
            `SELECT p.id, p.recibo_numero, p.monto, p.referencia, c.nombre as customer_name
             FROM customer_payments p
             LEFT JOIN customers c ON p.customer_id = c.id
             WHERE (p.recibo_numero = ? OR p.id = ?) AND p.company_id = ?`,
            [id, id, company_id]
        );
        if (existing.length === 0) return res.status(404).json({ message: 'Abono no encontrado' });

        const totalMonto = existing.reduce((sum, r) => sum + parseFloat(r.monto || 0), 0);
        const receiptNo = existing[0].recibo_numero || existing[0].id;
        const customerName = existing[0].customer_name;
        const ref = existing[0].referencia;

        await pool.query('DELETE FROM customer_payments WHERE (recibo_numero = ? OR id = ?) AND company_id = ?', [id, id, company_id]);

        notificationService.notify('cxc_payment_deleted', req.company_id, req.user?.branch_id, {
            pago_id: receiptNo,
            cliente_nombre: customerName || '',
            monto: totalMonto,
            referencia: ref || '',
            sucursal: req.branch_name || ''
        }).catch(() => {});

        res.json({ message: 'Abono eliminado correctamente' });
    } catch (error) {
        console.error('Error in deletePayment:', error);
        res.status(500).json({ message: 'Error al eliminar el abono' });
    }
};

/**
 * Envía el comprobante de abono por correo (Reenvío manual).
 */
const sendReceiptEmail = async (req, res) => {
    const { id } = req.params;
    try {
        await mailer.sendPaymentReceiptEmail(id);
        res.json({ message: 'Copia enviada al cliente' });
    } catch (error) {
        console.error('[CXC Controller] Error re-sending receipt email:', error);
        res.status(500).json({ message: error.message || 'Error enviando correo' });
    }
};

/**
 * Genera y descarga el recibo de abono en PDF.
 */
const exportPaymentPDF = async (req, res) => {
    const { id } = req.params;
    const company_id = req.company_id;

    try {
        const [targetPaymentRows] = await pool.query('SELECT * FROM customer_payments WHERE (recibo_numero = ? OR id = ?) AND company_id = ?', [id, id, company_id]);
        if (targetPaymentRows.length === 0) return res.status(404).json({ message: 'Abono no encontrado' });
        const p = targetPaymentRows[0];
        const reciboNumero = p.recibo_numero || p.id;

        const [paymentRows] = await pool.query(`
            SELECT p.*, 
                   c.nombre AS customer_name,
                   c.nit AS customer_nit, c.nrc AS customer_nrc, c.numero_documento AS customer_dui, c.telefono AS customer_phone, c.correo AS customer_email,
                   b.nombre AS branch_name, b.logo_url AS branch_logo_url,
                   comp.id AS company_id, comp.razon_social AS company_name, comp.nombre_comercial, comp.logo_url AS company_logo_url, comp.nit AS company_nit, comp.nrc AS company_nrc,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('Crédito Turno - ', gcc.tipo_documento)
                       ELSE COALESCE(cat.description, h.tipo_documento)
                   END as documento_tipo,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id))
                       ELSE COALESCE(d.numero_control, CONCAT('VTA-', h.id))
                   END as documento_aplicado,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN gsc.fecha_turno
                       ELSE h.fecha_emision
                   END as documento_fecha,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN gcc.monto
                       ELSE h.total_pagar
                   END as documento_total
            FROM customer_payments p
            JOIN customers c ON p.customer_id = c.id
            JOIN branches b ON p.branch_id = b.id
            JOIN companies comp ON b.company_id = comp.id
            LEFT JOIN sales_headers h ON p.sale_id = h.id
            LEFT JOIN gas_station_closeout_creditos gcc ON p.gas_credito_id = gcc.id
            LEFT JOIN gas_station_closeouts gsc ON gcc.closeout_id = gsc.id
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            LEFT JOIN dtes d ON h.id = d.venta_id
            WHERE (p.recibo_numero = ? OR (p.customer_id = ? AND p.branch_id = ? AND p.fecha_pago = ? AND p.metodo_pago = ? AND ABS(TIMESTAMPDIFF(SECOND, p.created_at, ?)) < 10))
            AND p.company_id = ?
            ORDER BY p.id ASC
        `, [reciboNumero, p.customer_id, p.branch_id, p.fecha_pago, p.metodo_pago, p.created_at, company_id]);

        const first = paymentRows[0];
        const receiptData = {
            id: first.recibo_numero || first.id, // Referencia del recibo global
            recibo_numero: first.recibo_numero || first.id,
            company_id: first.company_id || company_id,
            company_name: first.company_name,
            company_nit: first.company_nit,
            company_nrc: first.company_nrc,
            branch_name: first.branch_name,
            company_logo_url: first.company_logo_url,
            branch_logo_url: first.branch_logo_url,
            customer_name: first.customer_name,
            customer_nit: first.customer_nit,
            customer_nrc: first.customer_nrc,
            customer_dui: first.customer_dui,
            customer_phone: first.customer_phone,
            customer_email: first.customer_email,
            monto: paymentRows.reduce((sum, row) => sum + parseFloat(row.monto), 0),
            fecha_pago: first.fecha_pago,
            metodo_pago: first.metodo_pago,
            referencia: first.referencia,
            notas: first.notas,
            documentos: paymentRows.map(row => ({
                tipo: row.documento_tipo,
                numero: row.documento_aplicado,
                fecha: row.documento_fecha,
                total: row.documento_total,
                abono: row.monto
            }))
        };

        const pdfBuffer = await generatePaymentReceiptPDF(receiptData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Recibo_Abono_${reciboNumero}.pdf`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('[CXC Controller] Error generating payment PDF:', error);
        res.status(500).json({ message: 'Error al generar PDF' });
    }
};

/**
 * Envía el estado de cuenta por correo electrónico.
 */
const sendStatementEmail = async (req, res) => {
    const { customer_id, branch_id } = req.body;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        await mailer.sendCustomerStatementEmail(customer_id, branch_id, company_id);
        res.json({ message: 'Estado de cuenta enviado exitosamente' });
    } catch (error) {
        console.error('Error in sendStatementEmail:', error);
        res.status(500).json({ message: error.message || 'Error al enviar el correo' });
    }
};

/**
 * Genera y descarga el PDF del estado de cuenta.
 */
const exportStatementPDF = async (req, res) => {
    const { customer_id, branch_id, start_date, end_date, startDate, endDate } = req.query;
    const fromDate = (start_date || startDate || '').trim() || null;
    const toDate = (end_date || endDate || '').trim() || null;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const comp = await reportPdfHelper.getCompanyInfo(company_id);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
        const [customerRows] = await pool.query('SELECT nombre, correo, nit, nrc, numero_documento, telefono FROM customers WHERE id = ?', [customer_id]);

        if (!customerRows.length) return res.status(404).json({ message: 'Cliente no encontrado' });
        const customer = customerRows[0];

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        const [sales] = await pool.query(`
            SELECT h.fecha_emision as fecha, COALESCE(cat.description, h.tipo_documento) as tipo, COALESCE(${dteLatestColSql('h', 'numero_control')}, h.id) as numero,
                   CASE WHEN COALESCE(h.tipo_documento, '') = '05' THEN 0 ELSE h.total_pagar END as cargo,
                   CASE WHEN COALESCE(h.tipo_documento, '') = '05' THEN h.total_pagar ELSE 0 END as abono,
                   CASE
                       WHEN COALESCE(h.tipo_documento, '') = '05' THEN 'NOTA DE CRÉDITO'
                       WHEN COALESCE(h.tipo_documento, '') = '06' THEN 'NOTA DE DÉBITO'
                       WHEN h.tipo_documento = '00' OR h.observaciones LIKE '%SALDO INICIAL%' THEN 'SALDO INICIAL'
                       ELSE 'VENTA'
                   END as concepto
            FROM sales_headers h
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ? 
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND (
                (COALESCE(h.tipo_documento, '') NOT IN ('05', '07') AND (h.payment_condition = 2 OR h.condicion_operacion = 2) AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })})
                OR ${cxcCreditNoteAppliesToCxcSql('h')}
            )
        `, [company_id, branch_id, customer_id]);

        let gasCredits = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    c.fecha_turno as fecha,
                    gcc.tipo_documento as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) as numero,
                    gcc.monto as cargo,
                    0 as abono,
                    CONCAT('CRÉDITO TURNO #', COALESCE(c.numero_turno, c.id), CASE WHEN gcc.producto_descripcion != '' THEN CONCAT(' - ', gcc.producto_descripcion) ELSE '' END) as concepto
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : [])
            ]);
            gasCredits = gRows;
        }

        const [payments] = await pool.query(`
            SELECT p.fecha_pago as fecha, 'RECIBO' as tipo, p.referencia as numero,
                   0 as cargo, p.monto as abono, 'ABONO' as concepto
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
        `, [
            company_id, branch_id, customer_id,
            gasActive ? 1 : 0,
            ...(gasActive && desdeFecha ? [desdeFecha] : [])
        ]);

        const movementsAll = [...sales, ...gasCredits, ...payments].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let initialBalance = 0;
        const inPeriodMovements = [];

        movementsAll.forEach(m => {
            const fStr = extractDateYMD(m.fecha);
            const cargo = parseFloat(m.cargo) || 0;
            const abono = parseFloat(m.abono) || 0;

            if (fromDate && fStr < fromDate) {
                initialBalance += (cargo - abono);
            } else if (!toDate || fStr <= toDate) {
                inPeriodMovements.push(m);
            }
        });

        let currentBalance = initialBalance;
        const inPeriodHistory = inPeriodMovements.map(m => {
            const cargo = parseFloat(m.cargo) || 0;
            const abono = parseFloat(m.abono) || 0;
            currentBalance += (cargo - abono);
            return { ...m, cargo, abono, balance: currentBalance };
        });

        const history = fromDate ? [
            {
                fecha: fromDate,
                tipo: 'SALDO',
                numero: '—',
                concepto: 'SALDO ANTERIOR',
                cargo: initialBalance > 0 ? initialBalance : 0,
                abono: initialBalance < 0 ? Math.abs(initialBalance) : 0,
                balance: initialBalance
            },
            ...inPeriodHistory
        ] : inPeriodHistory;

        if (req.query.format === 'excel') {
            const buffer = await excelService.createExcelBuffer({
                title: `ESTADO DE CUENTA - ${customer.nombre.toUpperCase()}`,
                subtitle: (fromDate && toDate) ? `PERÍODO DEL ${fromDate} AL ${toDate}` : undefined,
                sheets: [{
                    name: 'Estado de Cuenta',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 14 },
                        { header: 'Tipo', key: 'tipo', width: 14 },
                        { header: 'Documento/Referencia', key: 'numero', width: 22 },
                        { header: 'Concepto', key: 'concepto', width: 28 },
                        { header: 'Cargo (+)', key: 'cargo', width: 16 },
                        { header: 'Abono (-)', key: 'abono', width: 16 },
                        { header: 'Saldo', key: 'balance', width: 16 }
                    ],
                    data: history.map(m => ({
                        fecha: reportPdfHelper.formatDate(m.fecha),
                        tipo: m.tipo,
                        numero: m.numero,
                        concepto: m.concepto,
                        cargo: parseFloat(m.cargo) || 0,
                        abono: parseFloat(m.abono) || 0,
                        balance: parseFloat(m.balance) || 0
                    }))
                }]
            });
            return excelService.sendExcelResponse(res, buffer, `Estado_Cuenta_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
        }

        const pdfData = {
            company: comp,
            branch_name: branchRows[0]?.nombre,
            customer_name: customer.nombre,
            customer_email: customer.correo,
            customer_nit: customer.nit || customer.numero_documento,
            customer_nrc: customer.nrc,
            customer_phone: customer.telefono,
            startDate: fromDate,
            endDate: toDate,
            total_balance: currentBalance,
            movements: history
        };

        const pdfBuffer = await generateStatementPDF(pdfData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=Estado_Cuenta_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
        res.send(pdfBuffer);

    } catch (error) {
        console.error('Error in exportStatementPDF:', error);
        res.status(500).json({ message: 'Error al generar PDF' });
    }
};

/**
 * Obtiene el reporte de antigüedad de saldos.
 */
const getAgingReport = async (req, res) => {
    const { customer_id, branch_id } = req.query;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        const [rows] = await pool.query(`
            SELECT 
                h.id as sale_id,
                NULL as gas_credito_id,
                h.fecha_emision as fecha,
                COALESCE(cat.description, h.tipo_documento) as tipo,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) as documento,
                h.total_pagar as total_original,
                (COALESCE(SUM(p.monto), 0) + ${cxcActiveCreditNoteTotalForSaleSql('h')}) as total_abonado,
                (h.total_pagar - COALESCE(SUM(p.monto), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h')}) as saldo_pendiente,
                DATEDIFF(NOW(), h.fecha_emision) as dias_antiguedad
            FROM sales_headers h
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            LEFT JOIN customer_payments p ON p.sale_id = h.id
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ?
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
            AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
            GROUP BY h.id, h.fecha_emision, h.tipo_documento, cat.description, h.total_pagar, h.codigo_generacion, h.numero_control, h.company_id
            HAVING saldo_pendiente > 0.001
            ORDER BY h.fecha_emision ASC
        `, [company_id, branch_id, customer_id]);

        let gasRows = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    NULL as sale_id,
                    gcc.id as gas_credito_id,
                    c.fecha_turno as fecha,
                    CONCAT('Crédito Turno - ', gcc.tipo_documento) as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) as documento,
                    gcc.monto as total_original,
                    COALESCE(SUM(p.monto), 0) as total_abonado,
                    (gcc.monto - COALESCE(SUM(p.monto), 0)) as saldo_pendiente,
                    DATEDIFF(NOW(), c.fecha_turno) as dias_antiguedad
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                LEFT JOIN customer_payments p ON p.gas_credito_id = gcc.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                GROUP BY gcc.id, c.fecha_turno, gcc.tipo_documento, gcc.documento, gcc.monto
                HAVING saldo_pendiente > 0.001
                ORDER BY c.fecha_turno ASC
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : [])
            ]);
            gasRows = gRows;
        }

        const allDocs = [...rows, ...gasRows].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        const totals = {
            t0_30: 0, t31_60: 0, t61_90: 0, t91_180: 0, t181_365: 0, t365_plus: 0
        };

        const documents = allDocs.map(r => {
            const days = r.dias_antiguedad;
            const saldo = parseFloat(r.saldo_pendiente);
            const docBuckets = { d0_30: 0, d31_60: 0, d61_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0 };

            if (days <= 30) { docBuckets.d0_30 = saldo; totals.t0_30 += saldo; }
            else if (days <= 60) { docBuckets.d31_60 = saldo; totals.t31_60 += saldo; }
            else if (days <= 90) { docBuckets.d61_90 = saldo; totals.t61_90 += saldo; }
            else if (days <= 180) { docBuckets.d91_180 = saldo; totals.t91_180 += saldo; }
            else if (days <= 365) { docBuckets.d181_365 = saldo; totals.t181_365 += saldo; }
            else { docBuckets.d365_plus = saldo; totals.t365_plus += saldo; }

            return { ...r, ...docBuckets };
        });

        const total_balance = Object.values(totals).reduce((a, b) => a + b, 0);

        res.json({ documents, totals, total_balance });
    } catch (error) {
        console.error('Error in getAgingReport:', error);
        res.status(500).json({ message: 'Error al obtener reporte de antigüedad' });
    }
};

/**
 * Exporta el reporte de antigüedad a PDF.
 */
const exportAgingPDF = async (req, res) => {
    const { customer_id, branch_id } = req.query;
    const company_id = req.company_id;

    try {
        const comp = await reportPdfHelper.getCompanyInfo(company_id);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
        const [customerRows] = await pool.query('SELECT nombre, correo, nit, nrc, numero_documento, telefono FROM customers WHERE id = ?', [customer_id]);

        if (!customerRows.length) return res.status(404).json({ message: 'Cliente no encontrado' });
        const customer = customerRows[0];

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        const [rows] = await pool.query(`
            SELECT 
                h.id as sale_id, h.fecha_emision as fecha,
                COALESCE(cat.description, h.tipo_documento) as tipo,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) as documento,
                (h.total_pagar - COALESCE((SELECT SUM(monto) FROM customer_payments WHERE sale_id = h.id), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h')}) as saldo_pendiente,
                DATEDIFF(NOW(), h.fecha_emision) as dias_antiguedad
            FROM sales_headers h
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ?
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
            AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
            HAVING saldo_pendiente > 0.001 ORDER BY h.fecha_emision ASC
        `, [company_id, branch_id, customer_id]);

        let gasRows = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    NULL as sale_id,
                    gcc.id as gas_credito_id,
                    c.fecha_turno as fecha,
                    CONCAT('Crédito Turno - ', gcc.tipo_documento) as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) as documento,
                    (gcc.monto - COALESCE((SELECT SUM(monto) FROM customer_payments WHERE gas_credito_id = gcc.id), 0)) as saldo_pendiente,
                    DATEDIFF(NOW(), c.fecha_turno) as dias_antiguedad
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                HAVING saldo_pendiente > 0.001 ORDER BY c.fecha_turno ASC
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : [])
            ]);
            gasRows = gRows;
        }

        const allDocs = [...rows, ...gasRows].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        const totals = { t0_30: 0, t31_60: 0, t61_90: 0, t91_180: 0, t181_365: 0, t365_plus: 0 };
        const documents = allDocs.map(r => {
            const days = r.dias_antiguedad;
            const saldo = parseFloat(r.saldo_pendiente);
            const b = { d0_30: 0, d31_60: 0, d61_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0 };
            if (days <= 30) { b.d0_30 = saldo; totals.t0_30 += saldo; }
            else if (days <= 60) { b.d31_60 = saldo; totals.t31_60 += saldo; }
            else if (days <= 90) { b.d61_90 = saldo; totals.t61_90 += saldo; }
            else if (days <= 180) { b.d91_180 = saldo; totals.t91_180 += saldo; }
            else if (days <= 365) { b.d181_365 = saldo; totals.t181_365 += saldo; }
            else { b.d365_plus = saldo; totals.t365_plus += saldo; }
            return { ...r, ...b, saldo_pendiente: saldo };
        });

        const total_balance = Object.values(totals).reduce((a, b) => a + b, 0);

        if (req.query.format === 'excel') {
            const buffer = await excelService.createExcelBuffer({
                title: `ANTIGÜEDAD DE SALDOS - ${customer.nombre.toUpperCase()}`,
                sheets: [{
                    name: 'Antigüedad de Saldos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 14 },
                        { header: 'Documento', key: 'documento', width: 22 },
                        { header: 'Tipo', key: 'tipo', width: 20 },
                        { header: '0-30 Días', key: 'd0_30', width: 14 },
                        { header: '31-60 Días', key: 'd31_60', width: 14 },
                        { header: '61-90 Días', key: 'd61_90', width: 14 },
                        { header: '91-180 Días', key: 'd91_180', width: 14 },
                        { header: '181-365 Días', key: 'd181_365', width: 14 },
                        { header: '+365 Días', key: 'd365_plus', width: 14 },
                        { header: 'Total Saldo', key: 'saldo_pendiente', width: 16 }
                    ],
                    data: documents.map(d => ({
                        fecha: reportPdfHelper.formatDate(d.fecha),
                        documento: d.documento,
                        tipo: d.tipo,
                        d0_30: d.d0_30 || 0,
                        d31_60: d.d31_60 || 0,
                        d61_90: d.d61_90 || 0,
                        d91_180: d.d91_180 || 0,
                        d181_365: d.d181_365 || 0,
                        d365_plus: d.d365_plus || 0,
                        saldo_pendiente: d.saldo_pendiente || 0
                    }))
                }]
            });
            return excelService.sendExcelResponse(res, buffer, `Antiguedad_Saldos_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
        }

        const pdfData = {
            company: comp,
            branch_name: branchRows[0]?.nombre,
            customer_name: customer.nombre,
            customer_email: customer.correo,
            customer_nit: customer.nit || customer.numero_documento,
            customer_nrc: customer.nrc,
            customer_phone: customer.telefono,
            documents,
            totals,
            total_balance
        };

        const pdfBuffer = await generateAgingPDF(pdfData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=Antiguedad_Saldos_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('Error in exportAgingPDF:', error);
        res.status(500).json({ message: 'Error al generar PDF' });
    }
};

/**
 * Envía el reporte de antigüedad por correo electrónico.
 */
const sendAgingEmail = async (req, res) => {
    const { customer_id, branch_id } = req.body;
    const company_id = req.company_id;

    try {
        const [companyRows] = await pool.query('SELECT nombre FROM companies WHERE id = ?', [company_id]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
        const [customerRows] = await pool.query('SELECT nombre, correo FROM customers WHERE id = ?', [customer_id]);

        if (!customerRows[0].correo) {
            return res.status(400).json({ message: 'El cliente no tiene un correo electrónico registrado' });
        }

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        const [rows] = await pool.query(`
            SELECT 
                h.id as sale_id, h.fecha_emision as fecha,
                COALESCE(cat.description, h.tipo_documento) as tipo,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) as documento,
                (h.total_pagar - COALESCE((SELECT SUM(monto) FROM customer_payments WHERE sale_id = h.id), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h')}) as saldo_pendiente,
                DATEDIFF(NOW(), h.fecha_emision) as dias_antiguedad
            FROM sales_headers h
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ?
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
            AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
            HAVING saldo_pendiente > 0.001 ORDER BY h.fecha_emision ASC
        `, [company_id, branch_id, customer_id]);

        let gasRows = [];
        if (gasActive) {
            const [gRows] = await pool.query(`
                SELECT 
                    NULL as sale_id,
                    gcc.id as gas_credito_id,
                    c.fecha_turno as fecha,
                    CONCAT('Crédito Turno - ', gcc.tipo_documento) as tipo,
                    CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) as documento,
                    (gcc.monto - COALESCE((SELECT SUM(monto) FROM customer_payments WHERE gas_credito_id = gcc.id), 0)) as saldo_pendiente,
                    DATEDIFF(NOW(), c.fecha_turno) as dias_antiguedad
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                WHERE c.company_id = ? AND c.branch_id = ? AND gcc.cliente_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                HAVING saldo_pendiente > 0.001 ORDER BY c.fecha_turno ASC
            `, [
                company_id, branch_id, customer_id,
                ...(desdeFecha ? [desdeFecha] : [])
            ]);
            gasRows = gRows;
        }

        const allDocs = [...rows, ...gasRows].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        const totals = { t0_30: 0, t31_60: 0, t61_90: 0, t91_180: 0, t181_365: 0, t365_plus: 0 };
        const documents = allDocs.map(r => {
            const days = r.dias_antiguedad;
            const saldo = parseFloat(r.saldo_pendiente);
            const b = { d0_30: 0, d31_60: 0, d61_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0 };
            if (days <= 30) { b.d0_30 = saldo; totals.t0_30 += saldo; }
            else if (days <= 60) { b.d31_60 = saldo; totals.t31_60 += saldo; }
            else if (days <= 90) { b.d61_90 = saldo; totals.t61_90 += saldo; }
            else if (days <= 180) { b.d91_180 = saldo; totals.t91_180 += saldo; }
            else if (days <= 365) { b.d181_365 = saldo; totals.t181_365 += saldo; }
            else { b.d365_plus = saldo; totals.t365_plus += saldo; }
            return { ...r, ...b };
        });

        const { generateAgingPDF } = require('../services/pdf.service');
        const pdfBuffer = await generateAgingPDF({
            company_name: companyRows[0].nombre,
            branch_name: branchRows[0].nombre,
            customer_name: customerRows[0].nombre,
            customer_email: customerRows[0].correo,
            documents,
            totals,
            total_balance: Object.values(totals).reduce((a, b) => a + b, 0)
        });

        await mailer.sendMail({
            branchId: branch_id,
            to: customerRows[0].correo,
            subject: `Antigüedad de Saldos - ${companyRows[0].nombre}`,
            text: `Estimado(a) ${customerRows[0].nombre},\n\nAdjuntamos su reporte de antigüedad de saldos detallando sus compromisos pendientes.\n\nAtentamente,\n${companyRows[0].nombre}`,
            attachments: [{ filename: 'Antiguedad_Saldos.pdf', content: pdfBuffer }]
        });

        res.json({ message: 'Correo enviado exitosamente' });
    } catch (error) {
        console.error('Error in sendAgingEmail:', error);
        res.status(500).json({ message: 'Error al enviar el correo' });
    }
};

/**
 * Obtiene el reporte de saldos de todos los clientes a una fecha de corte específica.
 */
const getCustomerBalancesReport = async (req, res) => {
    const { branch_id, endDate } = req.query;
    const company_id = req.company_id;

    if (!branch_id || !endDate) {
        return res.status(400).json({ message: 'Sucursal y fecha de corte son obligatorios' });
    }

    try {
        const [companyRows] = await pool.query('SELECT razon_social as nombre FROM companies WHERE id = ?', [company_id]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);

        if (!companyRows.length || !branchRows.length) {
            return res.status(404).json({ message: 'Empresa o Sucursal no encontrada' });
        }

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        let gasSubqueryCargo = '0';
        let gasCargoParams = [];
        if (gasActive) {
            gasSubqueryCargo = `
                COALESCE((
                    SELECT SUM(gcc.monto)
                    FROM gas_station_closeout_creditos gcc
                    JOIN gas_station_closeouts gsc ON gcc.closeout_id = gsc.id
                    WHERE gcc.cliente_id = c.id
                    AND gsc.branch_id = ?
                    AND gsc.fecha_turno <= ?
                    ${desdeFecha ? 'AND gsc.fecha_turno >= ?' : ''}
                ), 0)
            `;
            gasCargoParams = [branch_id, endDate, ...(desdeFecha ? [desdeFecha] : [])];
        }

        const [rows] = await pool.query(`
            SELECT 
                c.id,
                c.nombre,
                COALESCE(c.nit, c.numero_documento, '-') as dui_nit,
                COALESCE(c.nrc, '-') as nrc,
                (
                    COALESCE((
                        SELECT SUM(h.total_pagar)
                        FROM sales_headers h
                        WHERE h.customer_id = c.id 
                        AND h.branch_id = ? 
                        AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
                        AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
                        AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
                        AND h.fecha_emision <= ?
                        AND ${dteValidoExistsSql('h')}
                        AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
                    ), 0) -
                    COALESCE((
                        SELECT SUM(nc.total_pagar)
                        FROM sales_headers nc
                        WHERE nc.customer_id = c.id
                        AND nc.branch_id = ?
                        AND ${cxcCreditNoteAppliesToCxcSql('nc')}
                        AND LOWER(COALESCE(nc.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
                        AND nc.fecha_emision <= ?
                        AND ${dteValidoExistsSql('nc')}
                    ), 0) +
                    ${gasSubqueryCargo} - 
                    COALESCE((
                        SELECT SUM(p.monto)
                        FROM customer_payments p
                        WHERE p.customer_id = c.id 
                        AND p.branch_id = ?
                        AND p.fecha_pago <= ?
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
                    ), 0)
                ) as saldo
            FROM customers c
            WHERE c.company_id = ?
            HAVING saldo > 0.001 OR saldo < -0.001
            ORDER BY c.nombre ASC
        `, [
            branch_id, endDate,
            branch_id, endDate,
            ...gasCargoParams,
            branch_id, endDate,
            gasActive ? 1 : 0,
            ...(gasActive && desdeFecha ? [desdeFecha] : []),
            company_id
        ]);


        const pdfData = {
            company_name: companyRows[0].nombre,
            branch_name: branchRows[0].nombre,
            endDate,
            items: rows,
            total_general: rows.reduce((acc, r) => acc + parseFloat(r.saldo), 0)
        };

        if (req.query.format === 'excel') {
            const excelData = rows.map(r => ({
                Cliente: r.nombre,
                'DUI/NIT': r.dui_nit,
                NRC: r.nrc,
                Saldo: parseFloat(r.saldo).toFixed(2)
            }));
            excelData.push({ Cliente: 'TOTAL GENERAL', 'DUI/NIT': '', NRC: '', Saldo: rows.reduce((acc, r) => acc + parseFloat(r.saldo), 0).toFixed(2) });
            const buffer = await excelService.createExcelBuffer({
                sheets: [{ name: 'Saldos Clientes', columns: [
                    { header: 'Cliente', key: 'Cliente', width: 40 },
                    { header: 'DUI/NIT', key: 'DUI/NIT', width: 20 },
                    { header: 'NRC', key: 'NRC', width: 15 },
                    { header: 'Saldo', key: 'Saldo', width: 15 }
                ], data: excelData }]
            });
            return excelService.sendExcelResponse(res, buffer, `Saldos_Clientes_${endDate}.xlsx`);
        }

        const pdfBuffer = await generateCustomerBalancesPDF(pdfData);


        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Saldos_Clientes_${endDate}.pdf`);
        res.send(pdfBuffer);

    } catch (error) {
        console.error('Error in getCustomerBalancesReport:', error);
        res.status(500).json({ message: 'Error al generar reporte de saldos de clientes' });
    }
};

/**
 * Exporta el reporte detallado de documentos pendientes a PDF.
 */
const exportPendingDocumentsDetailedPDF = async (req, res) => {
    const { branch_id, cutoffDate, customer_id } = req.query;
    const company_id = req.company_id;

    if (!branch_id || !cutoffDate) {
        return res.status(400).json({ message: 'Sucursal y fecha de corte son obligatorios' });
    }

    try {
        const [companyRows] = await pool.query('SELECT razon_social, nit FROM companies WHERE id = ?', [company_id]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);

        if (!companyRows.length || !branchRows.length) {
            return res.status(404).json({ message: 'Empresa o Sucursal no encontrada' });
        }

        const { mode: cxcMode, gasActive, desdeFecha } = await getCxcBranchConfig(company_id, branch_id);

        let sql = `
            SELECT 
                h.fecha_emision as fecha,
                DATEDIFF(?, h.fecha_emision) as dias,
                CAST(CASE h.tipo_documento 
                    WHEN '01' THEN 'Factura'
                    WHEN '03' THEN 'Crédito Fiscal'
                    WHEN '04' THEN 'Nota de Remisión'
                    WHEN '05' THEN 'Nota de Crédito'
                    WHEN '06' THEN 'Nota de Débito'
                    WHEN '11' THEN 'Factura de Exportación'
                    ELSE h.tipo_documento 
                END AS CHAR) COLLATE utf8mb4_unicode_ci as tipo,
                CAST(COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) AS CHAR) COLLATE utf8mb4_unicode_ci as documento,
                h.total_pagar as monto,
                (h.total_pagar - COALESCE((
                    SELECT SUM(monto) FROM customer_payments 
                    WHERE sale_id = h.id AND fecha_pago <= ?
                ), 0) - ${cxcActiveCreditNoteTotalForSaleSql('h', '?')}) as saldo,
                c.id as customer_id,
                CAST(c.nombre AS CHAR) COLLATE utf8mb4_unicode_ci as customer_name
            FROM sales_headers h
            JOIN customers c ON h.customer_id = c.id
            WHERE h.company_id = ? AND h.branch_id = ?
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
            AND COALESCE(h.tipo_documento, '') NOT IN ('05', '07')
            AND LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
            AND ${dteValidoExistsSql('h')}
            AND ${cxcCreditSaleFilterSql('h', { mode: cxcMode, desdeFecha })}
            AND h.fecha_emision <= ?
        `;
        const params = [cutoffDate, cutoffDate, cutoffDate, company_id, branch_id, cutoffDate];

        if (customer_id && customer_id !== 'all' && customer_id !== 'undefined') {
            sql += ' AND h.customer_id = ?';
            params.push(customer_id);
        }

        sql += ' HAVING saldo > 0.001 ORDER BY c.nombre, h.fecha_emision';

        const [rows] = await pool.query(sql, params);

        let gasRows = [];
        if (gasActive) {
            let gasSql = `
                SELECT 
                    c.fecha_turno as fecha,
                    DATEDIFF(?, c.fecha_turno) as dias,
                    CAST(CONCAT('Crédito Turno - ', gcc.tipo_documento) AS CHAR) COLLATE utf8mb4_unicode_ci as tipo,
                    CAST(CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id)) AS CHAR) COLLATE utf8mb4_unicode_ci as documento,
                    gcc.monto as monto,
                    (gcc.monto - COALESCE((
                        SELECT SUM(monto) FROM customer_payments 
                        WHERE gas_credito_id = gcc.id AND fecha_pago <= ?
                    ), 0)) as saldo,
                    cust.id as customer_id,
                    CAST(cust.nombre AS CHAR) COLLATE utf8mb4_unicode_ci as customer_name
                FROM gas_station_closeout_creditos gcc
                JOIN gas_station_closeouts c ON gcc.closeout_id = c.id
                JOIN customers cust ON gcc.cliente_id = cust.id
                WHERE c.company_id = ? AND c.branch_id = ?
                ${desdeFecha ? 'AND c.fecha_turno >= ?' : ''}
                AND c.fecha_turno <= ?
            `;
            const gasParams = [
                cutoffDate, cutoffDate, company_id, branch_id,
                ...(desdeFecha ? [desdeFecha] : []),
                cutoffDate
            ];
            if (customer_id && customer_id !== 'all' && customer_id !== 'undefined') {
                gasSql += ' AND gcc.cliente_id = ?';
                gasParams.push(customer_id);
            }
            gasSql += ' HAVING saldo > 0.001 ORDER BY cust.nombre, c.fecha_turno';
            const [gRows] = await pool.query(gasSql, gasParams);
            gasRows = gRows;
        }

        const combinedRows = [...rows, ...gasRows].sort((a, b) => a.customer_name.localeCompare(b.customer_name) || (new Date(a.fecha) - new Date(b.fecha)));

        // Group by customer
        const grouped = [];
        let grandTotal = 0;

        combinedRows.forEach(row => {
            let customer = grouped.find(c => c.customer_id === row.customer_id);
            if (!customer) {
                customer = {
                    customer_id: row.customer_id,
                    customer_name: row.customer_name,
                    documents: [],
                    subtotal: 0
                };
                grouped.push(customer);
            }
            customer.documents.push(row);
            customer.subtotal += parseFloat(row.saldo);
            grandTotal += parseFloat(row.saldo);
        });

        const pdfData = {
            company_name: companyRows[0].razon_social,
            company_nit: companyRows[0].nit,
            branch_name: branchRows[0].nombre,
            cutoffDate,
            customers: grouped,
            grandTotal
        };

        if (req.query.format === 'excel') {
            const excelData = combinedRows.map(r => ({
                Cliente: r.customer_name,
                Fecha: new Date(r.fecha).toLocaleDateString('es-SV'),
                Días: r.dias,
                Tipo: r.tipo,
                Documento: r.documento,
                Monto: parseFloat(r.monto).toFixed(2),
                Saldo: parseFloat(r.saldo).toFixed(2)
            }));
            const buffer = await excelService.createExcelBuffer({
                sheets: [{ name: 'Documentos Pendientes', columns: [
                    { header: 'Cliente', key: 'Cliente', width: 35 },
                    { header: 'Fecha', key: 'Fecha', width: 14 },
                    { header: 'Días', key: 'Días', width: 8 },
                    { header: 'Tipo', key: 'Tipo', width: 18 },
                    { header: 'Documento', key: 'Documento', width: 22 },
                    { header: 'Monto', key: 'Monto', width: 15 },
                    { header: 'Saldo', key: 'Saldo', width: 15 }
                ], data: excelData }]
            });
            return excelService.sendExcelResponse(res, buffer, `Documentos_Pendientes_${cutoffDate}.xlsx`);
        }

        const { generatePendingDocumentsDetailedPDF } = require('../services/pdf.service');
        const pdfBuffer = await generatePendingDocumentsDetailedPDF(pdfData);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Documentos_Pendientes_${cutoffDate}.pdf`);
        res.send(pdfBuffer);

    } catch (error) {
        console.error('Error in exportPendingDocumentsDetailedPDF:', error);
        res.status(500).json({ message: 'Error al generar reporte de documentos pendientes' });
    }
};

/**
 * Estado de cuenta de anticipos (bitácora de movimientos) de un cliente.
 * Cargos: anticipos recibidos (gas_station_advances).
 * Abonos: consumos de anticipos en cierres de gasolinera (gas_station_closeout_anticipos_despachados).
 */
const getAnticiposStatement = async (req, res) => {
    const { customer_id, branch_id, search, page = 1, limit = 15 } = req.query;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    const offset = (page - 1) * limit;
    const searchTerm = search ? `%${search}%` : null;

    try {
        // Cargos: anticipos recibidos
        const [advances] = await pool.query(`
            SELECT 
                DATE_FORMAT(a.fecha, '%Y-%m-%d') as fecha,
                'ANTICIPO' as tipo,
                COALESCE(a.numero, 'S/N') as numero,
                COALESCE(NULLIF(TRIM(a.notas), ''), 'ANTICIPO RECIBIDO') as concepto,
                a.monto as cargo,
                0 as abono
            FROM gas_station_advances a
            WHERE a.company_id = ? AND a.cliente_id = ? AND (a.branch_id = ? OR a.branch_id IS NULL)
            ${searchTerm ? 'AND (a.numero LIKE ? OR a.notas LIKE ?)' : ''}
        `, [
            company_id, customer_id, branch_id,
            ...(searchTerm ? [searchTerm, searchTerm] : [])
        ]);

        // Abonos: consumos de anticipos en cierres de gasolinera
        const [consumptions] = await pool.query(`
            SELECT 
                DATE_FORMAT(c.fecha_turno, '%Y-%m-%d') as fecha,
                'CONSUMO' as tipo,
                COALESCE(ad.documento, 'S/N') as numero,
                COALESCE(CONCAT('CONSUMO ANTICIPO - ', ad.producto_descripcion), 'CONSUMO ANTICIPO') as concepto,
                0 as cargo,
                ad.monto as abono
            FROM gas_station_closeout_anticipos_despachados ad
            JOIN gas_station_closeouts c ON ad.closeout_id = c.id
            WHERE ad.cliente_id = ? AND c.company_id = ? AND c.branch_id = ?
            ${searchTerm ? 'AND (ad.documento LIKE ? OR ad.producto_descripcion LIKE ?)' : ''}
        `, [
            customer_id, company_id, branch_id,
            ...(searchTerm ? [searchTerm, searchTerm] : [])
        ]);

        const movementsAll = [...advances, ...consumptions].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let currentBalance = 0;
        let totalAnticipado = 0;
        let totalConsumido = 0;
        const historyAll = movementsAll.map(m => {
            const cargo = parseFloat(m.cargo) || 0;
            const abono = parseFloat(m.abono) || 0;
            currentBalance += (cargo - abono);
            totalAnticipado += cargo;
            totalConsumido += abono;
            return { ...m, cargo, abono, balance: currentBalance };
        });

        const totalItems = historyAll.length;
        const historyPaginated = historyAll.slice(offset, offset + parseInt(limit));

        res.json({
            movements: historyPaginated,
            total_anticipado: totalAnticipado,
            total_consumido: totalConsumido,
            saldo_disponible: currentBalance,
            pagination: {
                total: totalItems,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(totalItems / limit)
            }
        });
    } catch (error) {
        console.error('Error in getAnticiposStatement:', error);
        res.status(500).json({ message: 'Error al obtener estado de cuenta de anticipos' });
    }
};

/**
 * Genera y descarga el PDF del estado de cuenta de anticipos.
 */
const exportAnticiposStatementPDF = async (req, res) => {
    const { customer_id, branch_id, start_date, end_date, startDate, endDate } = req.query;
    const fromDate = (start_date || startDate || '').trim() || null;
    const toDate = (end_date || endDate || '').trim() || null;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const comp = await reportPdfHelper.getCompanyInfo(company_id);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
        const [customerRows] = await pool.query('SELECT nombre, correo, nit, nrc, numero_documento, telefono FROM customers WHERE id = ?', [customer_id]);

        if (!customerRows.length) return res.status(404).json({ message: 'Cliente no encontrado' });
        const customer = customerRows[0];

        const [advances] = await pool.query(`
            SELECT 
                DATE_FORMAT(a.fecha, '%Y-%m-%d') as fecha,
                'ANTICIPO' as tipo,
                COALESCE(a.numero, 'S/N') as numero,
                COALESCE(NULLIF(TRIM(a.notas), ''), 'ANTICIPO RECIBIDO') as concepto,
                a.monto as cargo,
                0 as abono
            FROM gas_station_advances a
            WHERE a.company_id = ? AND a.cliente_id = ? AND (a.branch_id = ? OR a.branch_id IS NULL)
        `, [company_id, customer_id, branch_id]);

        const [consumptions] = await pool.query(`
            SELECT 
                DATE_FORMAT(c.fecha_turno, '%Y-%m-%d') as fecha,
                'CONSUMO' as tipo,
                COALESCE(ad.documento, 'S/N') as numero,
                COALESCE(CONCAT('CONSUMO ANTICIPO - ', ad.producto_descripcion), 'CONSUMO ANTICIPO') as concepto,
                0 as cargo,
                ad.monto as abono
            FROM gas_station_closeout_anticipos_despachados ad
            JOIN gas_station_closeouts c ON ad.closeout_id = c.id
            WHERE ad.cliente_id = ? AND c.company_id = ? AND c.branch_id = ?
        `, [customer_id, company_id, branch_id]);

        const movementsAll = [...advances, ...consumptions].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let initialBalance = 0;
        const inPeriodMovements = [];

        movementsAll.forEach(m => {
            const fStr = extractDateYMD(m.fecha);
            const cargo = parseFloat(m.cargo) || 0;
            const abono = parseFloat(m.abono) || 0;

            if (fromDate && fStr < fromDate) {
                initialBalance += (cargo - abono);
            } else if (!toDate || fStr <= toDate) {
                inPeriodMovements.push(m);
            }
        });

        let currentBalance = initialBalance;
        const inPeriodHistory = inPeriodMovements.map(m => {
            const cargo = parseFloat(m.cargo) || 0;
            const abono = parseFloat(m.abono) || 0;
            currentBalance += (cargo - abono);
            return { ...m, cargo, abono, balance: currentBalance };
        });

        const history = fromDate ? [
            {
                fecha: fromDate,
                tipo: 'SALDO',
                numero: '—',
                concepto: 'SALDO ANTERIOR',
                cargo: initialBalance > 0 ? initialBalance : 0,
                abono: initialBalance < 0 ? Math.abs(initialBalance) : 0,
                balance: initialBalance
            },
            ...inPeriodHistory
        ] : inPeriodHistory;

        if (req.query.format === 'excel') {
            const buffer = await excelService.createExcelBuffer({
                title: `ESTADO DE CUENTA DE ANTICIPOS - ${customer.nombre.toUpperCase()}`,
                subtitle: (fromDate && toDate) ? `PERÍODO DEL ${fromDate} AL ${toDate}` : undefined,
                sheets: [{
                    name: 'Anticipos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 14 },
                        { header: 'Tipo', key: 'tipo', width: 14 },
                        { header: 'Número/Referencia', key: 'numero', width: 22 },
                        { header: 'Concepto', key: 'concepto', width: 30 },
                        { header: 'Cargo (+)', key: 'cargo', width: 16 },
                        { header: 'Abono (-)', key: 'abono', width: 16 },
                        { header: 'Saldo', key: 'balance', width: 16 }
                    ],
                    data: history.map(m => ({
                        fecha: reportPdfHelper.formatDate(m.fecha),
                        tipo: m.tipo,
                        numero: m.numero,
                        concepto: m.concepto,
                        cargo: parseFloat(m.cargo) || 0,
                        abono: parseFloat(m.abono) || 0,
                        balance: parseFloat(m.balance) || 0
                    }))
                }]
            });
            return excelService.sendExcelResponse(res, buffer, `Estado_Cuenta_Anticipos_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
        }

        const pdfData = {
            company: comp,
            branch_name: branchRows[0]?.nombre,
            customer_name: customer.nombre,
            customer_email: customer.correo,
            customer_nit: customer.nit || customer.numero_documento,
            customer_nrc: customer.nrc,
            customer_phone: customer.telefono,
            title: 'ESTADO DE CUENTA DE ANTICIPOS',
            balance_label: 'SALDO DISPONIBLE EN ANTICIPOS:',
            startDate: fromDate,
            endDate: toDate,
            total_balance: currentBalance,
            movements: history
        };

        const pdfBuffer = await generateStatementPDF(pdfData);

        const cleanCustomerName = customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Estado_Cuenta_Anticipos_${cleanCustomerName}.pdf"`);
        res.send(pdfBuffer);

    } catch (error) {
        console.error('Error in exportAnticiposStatementPDF:', error);
        res.status(500).json({ message: 'Error al generar PDF de anticipos' });
    }
};

/**
 * Envía el estado de cuenta de anticipos por correo electrónico.
 */
const sendAnticiposStatementEmail = async (req, res) => {
    const { customer_id, branch_id } = req.body;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        await mailer.sendAnticiposStatementEmail(customer_id, branch_id, company_id);
        res.json({ message: 'Estado de cuenta de anticipos enviado exitosamente' });
    } catch (error) {
        console.error('Error in sendAnticiposStatementEmail:', error);
        res.status(500).json({ message: error.message || 'Error al enviar el correo' });
    }
};

/**
 * Estado de cuenta Trupput (prepago por galonaje) de un cliente.
 * Cargos: recargas de galones (gas_station_trupput).
 * Abonos: despachos de galones en cierres de gasolinera (gas_station_closeout_trupput_despachos).
 */
const getTrupputStatement = async (req, res) => {
    const { customer_id, branch_id, search, page = 1, limit = 15 } = req.query;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    const offset = (page - 1) * limit;
    const searchTerm = search ? `%${search}%` : null;

    try {
        // Cargos: recargas Trupput
        const [recharges] = await pool.query(`
            SELECT 
                DATE_FORMAT(t.fecha, '%Y-%m-%d') as fecha,
                'TRUPPUT' as tipo,
                COALESCE(t.numero, 'S/N') as numero,
                COALESCE(NULLIF(TRIM(t.notas), ''), 'RECARGA TRUPPUT') as concepto,
                t.galones as galones_cargo,
                0 as galones_abono,
                t.galones as galones,
                t.monto as cargo,
                0 as abono
            FROM gas_station_trupput t
            WHERE t.company_id = ? AND t.cliente_id = ? AND (t.branch_id = ? OR t.branch_id IS NULL)
            ${searchTerm ? 'AND (t.numero LIKE ? OR t.notas LIKE ?)' : ''}
        `, [
            company_id, customer_id, branch_id,
            ...(searchTerm ? [searchTerm, searchTerm] : [])
        ]);

        // Abonos: despachos de galones en cierres de gasolinera
        const [dispatches] = await pool.query(`
            SELECT 
                DATE_FORMAT(c.fecha_turno, '%Y-%m-%d') as fecha,
                'DESPACHO' as tipo,
                COALESCE(td.documento, 'S/N') as numero,
                COALESCE(CONCAT('DESPACHO TRUPPUT - ', td.producto_descripcion), 'DESPACHO TRUPPUT') as concepto,
                0 as galones_cargo,
                td.galones as galones_abono,
                td.galones as galones,
                0 as cargo,
                td.monto as abono
            FROM gas_station_closeout_trupput_despachos td
            JOIN gas_station_closeouts c ON td.closeout_id = c.id
            WHERE td.cliente_id = ? AND c.company_id = ? AND c.branch_id = ?
            ${searchTerm ? 'AND (td.documento LIKE ? OR td.producto_descripcion LIKE ?)' : ''}
        `, [
            customer_id, company_id, branch_id,
            ...(searchTerm ? [searchTerm, searchTerm] : [])
        ]);

        const movementsAll = [...recharges, ...dispatches].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let currentBalanceGal = 0;
        let totalRecargadoGal = 0;
        let totalDespachadoGal = 0;
        let totalRecargado = 0;
        let totalDespachado = 0;
        const historyAll = movementsAll.map(m => {
            const cargoGal = parseFloat(m.galones_cargo) || 0;
            const abonoGal = parseFloat(m.galones_abono) || 0;
            currentBalanceGal += (cargoGal - abonoGal);
            totalRecargadoGal += cargoGal;
            totalDespachadoGal += abonoGal;
            totalRecargado += parseFloat(m.cargo) || 0;
            totalDespachado += parseFloat(m.abono) || 0;
            return { ...m, galones_cargo: cargoGal, galones_abono: abonoGal, balance_galones: currentBalanceGal };
        });

        const totalItems = historyAll.length;
        const historyPaginated = historyAll.slice(offset, offset + parseInt(limit));

        res.json({
            movements: historyPaginated,
            total_recargado_galones: totalRecargadoGal,
            total_despachado_galones: totalDespachadoGal,
            saldo_galones: currentBalanceGal,
            total_recargado: totalRecargado,
            total_despachado: totalDespachado,
            pagination: {
                total: totalItems,
                page: parseInt(page),
                limit: parseInt(limit),
                pages: Math.ceil(totalItems / limit)
            }
        });
    } catch (error) {
        console.error('Error in getTrupputStatement:', error);
        res.status(500).json({ message: 'Error al obtener estado de cuenta Trupput' });
    }
};

/**
 * Genera y descarga el PDF del estado de cuenta Trupput.
 */
const exportTrupputStatementPDF = async (req, res) => {
    const { customer_id, branch_id, start_date, end_date, startDate, endDate } = req.query;
    const fromDate = (start_date || startDate || '').trim() || null;
    const toDate = (end_date || endDate || '').trim() || null;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        const comp = await reportPdfHelper.getCompanyInfo(company_id);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
        const [customerRows] = await pool.query('SELECT nombre, correo, nit, nrc, numero_documento, telefono FROM customers WHERE id = ?', [customer_id]);

        if (!customerRows.length) return res.status(404).json({ message: 'Cliente no encontrado' });
        const customer = customerRows[0];

        const [recharges] = await pool.query(`
            SELECT 
                DATE_FORMAT(t.fecha, '%Y-%m-%d') as fecha,
                'TRUPPUT' as tipo,
                COALESCE(t.numero, 'S/N') as numero,
                COALESCE(NULLIF(TRIM(t.notas), ''), 'RECARGA TRUPPUT') as concepto,
                t.galones as galones_cargo,
                0 as galones_abono,
                t.galones as galones,
                t.monto as cargo,
                0 as abono
            FROM gas_station_trupput t
            WHERE t.company_id = ? AND t.cliente_id = ? AND (t.branch_id = ? OR t.branch_id IS NULL)
        `, [company_id, customer_id, branch_id]);

        const [dispatches] = await pool.query(`
            SELECT 
                DATE_FORMAT(c.fecha_turno, '%Y-%m-%d') as fecha,
                'DESPACHO' as tipo,
                COALESCE(td.documento, 'S/N') as numero,
                COALESCE(CONCAT('DESPACHO TRUPPUT - ', td.producto_descripcion), 'DESPACHO TRUPPUT') as concepto,
                0 as galones_cargo,
                td.galones as galones_abono,
                td.galones as galones,
                0 as cargo,
                td.monto as abono
            FROM gas_station_closeout_trupput_despachos td
            JOIN gas_station_closeouts c ON td.closeout_id = c.id
            WHERE td.cliente_id = ? AND c.company_id = ? AND c.branch_id = ?
        `, [customer_id, company_id, branch_id]);

        const movementsAll = [...recharges, ...dispatches].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

        let initialBalanceGal = 0;
        const inPeriodMovements = [];

        movementsAll.forEach(m => {
            const fStr = extractDateYMD(m.fecha);
            const cargoGal = parseFloat(m.galones_cargo) || 0;
            const abonoGal = parseFloat(m.galones_abono) || 0;

            if (fromDate && fStr < fromDate) {
                initialBalanceGal += (cargoGal - abonoGal);
            } else if (!toDate || fStr <= toDate) {
                inPeriodMovements.push(m);
            }
        });

        let currentBalanceGal = initialBalanceGal;
        let totalRecargado = 0;
        let totalDespachado = 0;

        const inPeriodHistory = inPeriodMovements.map(m => {
            const cargoGal = parseFloat(m.galones_cargo) || 0;
            const abonoGal = parseFloat(m.galones_abono) || 0;
            currentBalanceGal += (cargoGal - abonoGal);
            totalRecargado += parseFloat(m.cargo) || 0;
            totalDespachado += parseFloat(m.abono) || 0;
            return { ...m, balance_galones: currentBalanceGal };
        });

        const history = fromDate ? [
            {
                fecha: fromDate,
                tipo: 'SALDO',
                numero: '—',
                concepto: 'SALDO ANTERIOR',
                galones: 0,
                galones_cargo: initialBalanceGal > 0 ? initialBalanceGal : 0,
                galones_abono: initialBalanceGal < 0 ? Math.abs(initialBalanceGal) : 0,
                balance_galones: initialBalanceGal,
                cargo: 0,
                abono: 0
            },
            ...inPeriodHistory
        ] : inPeriodHistory;

        if (req.query.format === 'excel') {
            const buffer = await excelService.createExcelBuffer({
                title: `ESTADO DE CUENTA TRUPPUT - ${customer.nombre.toUpperCase()}`,
                subtitle: (fromDate && toDate) ? `PERÍODO DEL ${fromDate} AL ${toDate}` : undefined,
                sheets: [{
                    name: 'Trupput',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 14 },
                        { header: 'Tipo', key: 'tipo', width: 14 },
                        { header: 'Número/Referencia', key: 'numero', width: 22 },
                        { header: 'Concepto', key: 'concepto', width: 30 },
                        { header: 'Galones Recarga (+)', key: 'galones_cargo', width: 18 },
                        { header: 'Galones Despacho (-)', key: 'galones_abono', width: 18 },
                        { header: 'Saldo Galones', key: 'balance_galones', width: 18 },
                        { header: 'Monto Cargo (+)', key: 'cargo', width: 16 },
                        { header: 'Monto Abono (-)', key: 'abono', width: 16 }
                    ],
                    data: history.map(m => ({
                        fecha: reportPdfHelper.formatDate(m.fecha),
                        tipo: m.tipo,
                        numero: m.numero,
                        concepto: m.concepto,
                        galones_cargo: parseFloat(m.galones_cargo) || 0,
                        galones_abono: parseFloat(m.galones_abono) || 0,
                        balance_galones: parseFloat(m.balance_galones) || 0,
                        cargo: parseFloat(m.cargo) || 0,
                        abono: parseFloat(m.abono) || 0
                    }))
                }]
            });
            return excelService.sendExcelResponse(res, buffer, `Estado_Cuenta_Trupput_${customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`);
        }

        const pdfBuffer = await generateTrupputStatementPDF({
            company: comp,
            branch_name: branchRows[0]?.nombre,
            customer_name: customer.nombre,
            customer_email: customer.correo,
            customer_nit: customer.nit || customer.numero_documento,
            customer_nrc: customer.nrc,
            customer_phone: customer.telefono,
            startDate: fromDate,
            endDate: toDate,
            total_balance_galones: currentBalanceGal,
            total_recargado: totalRecargado,
            total_despachado: totalDespachado,
            movements: history
        });

        const cleanCustomerName = customer.nombre.replace(/[^a-zA-Z0-9_-]/g, '_');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Estado_Cuenta_Trupput_${cleanCustomerName}.pdf"`);
        res.send(pdfBuffer);

    } catch (error) {
        console.error('Error in exportTrupputStatementPDF:', error);
        res.status(500).json({ message: 'Error al generar PDF de Trupput' });
    }
};

/**
 * Envía el estado de cuenta Trupput por correo electrónico.
 */
const sendTrupputStatementEmail = async (req, res) => {
    const { customer_id, branch_id } = req.body;
    const company_id = req.company_id;

    if (!customer_id || !branch_id) {
        return res.status(400).json({ message: 'Cliente y Sucursal son obligatorios' });
    }

    try {
        await mailer.sendTrupputStatementEmail(customer_id, branch_id, company_id);
        res.json({ message: 'Estado de cuenta Trupput enviado exitosamente' });
    } catch (error) {
        console.error('Error in sendTrupputStatementEmail:', error);
        res.status(500).json({ message: error.message || 'Error al enviar el correo' });
    }
};

module.exports = {
    getCustomerStatement,
    getPendingDocuments,
    registerPayment,
    getPaymentHistory,
    getPaymentById,
    updatePayment,
    deletePayment,
    sendReceiptEmail,
    exportPaymentPDF,
    sendStatementEmail,
    exportStatementPDF,
    getAgingReport,
    exportAgingPDF,
    sendAgingEmail,
    getCustomerBalancesReport,
    exportPendingDocumentsDetailedPDF,
    getAnticiposStatement,
    exportAnticiposStatementPDF,
    sendAnticiposStatementEmail,
    getTrupputStatement,
    exportTrupputStatementPDF,
    sendTrupputStatementEmail,
    exportDetailedStatementPDF
};
