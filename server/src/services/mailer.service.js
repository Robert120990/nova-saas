const nodemailer = require('nodemailer');
const pool = require('../config/db');
const {
    generateAgingPDF,
    generateProviderAgingPDF,
    generateRTEE,
    generateInvalidationPDF,
    generateStatementPDF,
    generateProviderStatementPDF,
    generateTrupputStatementPDF,
    generatePaymentReceiptPDF,
    generateAdvanceReceiptPDF
} = require('./pdf.service');
const { formatDeliveryDteJson } = require('../utils/dteDeliveryHelper');
const { unlinkedCreditSaleSql } = require('./dteQueryFilters');

// ── Private Helpers ─────────────────────────────────────────────────────────

/**
 * Encapsulates the logic to find the correct SMTP account for a branch or its company.
 * Throws Error if not found.
 */
const getSMTPSettings = async (branchId, companyId) => {
    if (!branchId) throw new Error('Se requiere el ID de sucursal para obtener SMTP');

    // 1. Try branch-specific first
    const [branchRows] = await pool.query('SELECT * FROM smtp_settings WHERE branch_id = ?', [branchId]);
    if (branchRows.length > 0) return branchRows[0];

    // 2. Fallback to any SMTP within the same company
    if (companyId) {
        const [companyRows] = await pool.query(`
            SELECT s.* FROM smtp_settings s
            JOIN branches b ON s.branch_id = b.id
            WHERE b.company_id = ?
            LIMIT 1
        `, [companyId]);
        if (companyRows.length > 0) {
            console.log(`[Mailer] Using company fallback SMTP for branch ${branchId}`);
            return companyRows[0];
        }
    }

    throw new Error('No se encontró configuración SMTP para esta sucursal ni para la empresa. Por favor, configure el correo en el panel de sucursales.');
};

/**
 * Creates a nodemailer transporter from smtp settings.
 */
const createTransporter = (smtp) => {
    return nodemailer.createTransport({
        host: smtp.host,
        port: parseInt(smtp.port),
        secure: smtp.encryption === 'ssl' || parseInt(smtp.port) === 465,
        auth: {
            user: smtp.user,
            pass: smtp.password
        },
        tls: {
            rejectUnauthorized: false,
            minVersion: 'TLSv1'
        }
    });
};

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Sends a customer statement email with a PDF attachment
 */
const sendCustomerStatementEmail = async (customerId, branchId, companyId) => {
    try {
        const [companyRows] = await pool.query('SELECT razon_social, nombre_comercial FROM companies WHERE id = ?', [companyId]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branchId]);
        const [customerRows] = await pool.query('SELECT nombre, correo FROM customers WHERE id = ?', [customerId]);

        if (!customerRows.length || !customerRows[0].correo) {
            throw new Error('El cliente no tiene un correo electrónico registrado.');
        }

        const customer = customerRows[0];
        const smtp = await getSMTPSettings(branchId, companyId);

        // Check gas station settings for creditos_afectan_cxc
        let gasActive = false;
        let desdeFecha = null;
        try {
            const [settingsRows] = await pool.query(
                `SELECT setting_key, setting_value FROM gas_station_settings
                 WHERE company_id = ? AND (branch_id = ? OR branch_id IS NULL)
                   AND setting_key IN ('creditos_afectan_cxc', 'creditos_afectan_cxc_desde')
                 ORDER BY (branch_id = ?) DESC`,
                [companyId, branchId, branchId]
            );
            gasActive = settingsRows.find(r => r.setting_key === 'creditos_afectan_cxc')?.setting_value === '1';
            desdeFecha = settingsRows.find(r => r.setting_key === 'creditos_afectan_cxc_desde')?.setting_value || null;
        } catch (err) {
            console.error('Error reading gas station settings in mailer:', err);
        }

        // Fetch movements data
        const [sales] = await pool.query(`
            SELECT h.fecha_emision as fecha, h.tipo_documento as tipo, COALESCE(d.numero_control, h.id) as numero,
                   h.total_pagar as cargo, 0 as abono, 'VENTA' as concepto
            FROM sales_headers h
            LEFT JOIN dtes d ON h.id = d.venta_id
            WHERE h.company_id = ? AND h.branch_id = ? AND h.customer_id = ? 
            AND (h.payment_condition = 2 OR h.condicion_operacion = 2) AND h.estado != 'ANULADO'
            AND (d.status IS NULL OR d.status != 'INVALIDADO')
            AND ${unlinkedCreditSaleSql('h', gasActive, desdeFecha)}
        `, [companyId, branchId, customerId]);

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
                companyId, branchId, customerId,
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
            companyId, branchId, customerId,
            gasActive ? 1 : 0,
            ...(gasActive && desdeFecha ? [desdeFecha] : [])
        ]);

        const movementsAll = [...sales, ...gasCredits, ...payments].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        let currentBalance = 0;
        const history = movementsAll.map(m => {
            const cargo = parseFloat(m.cargo || 0);
            const abono = parseFloat(m.abono || 0);
            currentBalance += (cargo - abono);
            return { ...m, cargo, abono, balance: currentBalance };
        });

        const pdfBuffer = await generateStatementPDF({
            company_name: companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'Empresa',
            branch_name: branchRows[0]?.nombre || 'Sucursal',
            customer_name: customer.nombre,
            customer_email: customer.correo,
            total_balance: currentBalance,
            movements: history
        });

        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: customer.correo,
            subject: `Estado de Cuenta - ${companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'CXC'}`,
            html: `
                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 12px; max-width: 600px; margin: auto;">
                    <h2 style="color: #4f46e5; text-align: center;">Estado de Cuenta</h2>
                    <p>Hola <b>${customer.nombre}</b>,</p>
                    <p>Adjunto encontrará su estado de cuenta actualizado a la fecha: <b>${new Date().toLocaleDateString('es-SV')}</b>.</p>
                    <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0; text-align: center;">
                        <span style="font-size: 10px; color: #64748b; font-weight: bold; text-transform: uppercase; letter-spacing: 0.1em;">Saldo Total Pendiente</span>
                        <div style="font-size: 32px; font-weight: 800; color: #1e293b;">$${parseFloat(currentBalance).toFixed(2)}</div>
                    </div>
                    <p style="font-size: 13px; color: #666;">Adjunto encontrará el archivo PDF con el desglose de sus movimientos.</p>
                    <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                    <p style="font-size: 12px; color: #94a3b8; text-align: center;">Este es un mensaje automático de <b>${branchRows[0].nombre}</b>.</p>
                </div>
            `,
            attachments: [{ filename: `Estado_Cuenta_${customer.nombre.replace(/ /g, '_')}.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] ERROR in sendCustomerStatementEmail:`, error);
        throw error;
    }
};

/**
 * Sends a customer statement email with a PDF attachment
 */
const sendAnticiposStatementEmail = async (customerId, branchId, companyId) => {
    try {
        const [companyRows] = await pool.query('SELECT razon_social, nombre_comercial FROM companies WHERE id = ?', [companyId]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branchId]);
        const [customerRows] = await pool.query('SELECT nombre, correo FROM customers WHERE id = ?', [customerId]);

        if (!customerRows.length || !customerRows[0].correo) {
            throw new Error('El cliente no tiene un correo electrónico registrado.');
        }

        const customer = customerRows[0];
        const smtp = await getSMTPSettings(branchId, companyId);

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
        `, [companyId, customerId, branchId]);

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
        `, [customerId, companyId, branchId]);

        const movementsAll = [...advances, ...consumptions].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        let currentBalance = 0;
        const history = movementsAll.map(m => {
            const cargo = parseFloat(m.cargo || 0);
            const abono = parseFloat(m.abono || 0);
            currentBalance += (cargo - abono);
            return { ...m, cargo, abono, balance: currentBalance };
        });

        const companyName = companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'Empresa';
        const branchName = branchRows[0]?.nombre || 'Sucursal';
        const customerName = customer.nombre || 'Cliente';

        const pdfBuffer = await generateStatementPDF({
            company_name: companyName,
            branch_name: branchName,
            customer_name: customerName,
            customer_email: customer.correo || '',
            title: 'ESTADO DE CUENTA DE ANTICIPOS',
            balance_label: 'SALDO DISPONIBLE EN ANTICIPOS:',
            total_balance: currentBalance,
            movements: history
        });

        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: customer.correo,
            subject: `Estado de Cuenta de Anticipos - ${companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'CXC'}`,
            html: `
                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 12px; max-width: 600px; margin: auto;">
                    <h2 style="color: #4f46e5; text-align: center;">Estado de Cuenta de Anticipos</h2>
                    <p>Hola <b>${customer.nombre}</b>,</p>
                    <p>Adjunto encontrará el estado de cuenta de sus anticipos actualizado a la fecha: <b>${new Date().toLocaleDateString('es-SV')}</b>.</p>
                    <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0; text-align: center;">
                        <span style="font-size: 10px; color: #64748b; font-weight: bold; text-transform: uppercase; letter-spacing: 0.1em;">Saldo Disponible en Anticipos</span>
                        <div style="font-size: 32px; font-weight: 800; color: #1e293b;">$${parseFloat(currentBalance).toFixed(2)}</div>
                    </div>
                    <p style="font-size: 13px; color: #666;">Adjunto encontrará el archivo PDF con el desglose de sus movimientos de anticipos.</p>
                    <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                    <p style="font-size: 12px; color: #94a3b8; text-align: center;">Este es un mensaje automático de <b>${branchRows[0].nombre}</b>.</p>
                </div>
            `,
            attachments: [{ filename: `Estado_Cuenta_Anticipos_${customer.nombre.replace(/ /g, '_')}.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] ERROR in sendAnticiposStatementEmail:`, error);
        throw error;
    }
};

/**
 * Sends a Trupput (prepago por galonaje) statement email with a PDF attachment
 */
const sendTrupputStatementEmail = async (customerId, branchId, companyId) => {
    try {
        const [companyRows] = await pool.query('SELECT razon_social, nombre_comercial FROM companies WHERE id = ?', [companyId]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branchId]);
        const [customerRows] = await pool.query('SELECT nombre, correo FROM customers WHERE id = ?', [customerId]);

        if (!customerRows.length || !customerRows[0].correo) {
            throw new Error('El cliente no tiene un correo electrónico registrado.');
        }

        const customer = customerRows[0];
        const smtp = await getSMTPSettings(branchId, companyId);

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
          `, [companyId, customerId, branchId]);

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
          `, [customerId, companyId, branchId]);

        const movementsAll = [...recharges, ...dispatches].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        let currentBalanceGal = 0;
        let totalRecargado = 0;
        let totalDespachado = 0;
        const history = movementsAll.map(m => {
            const cargoGal = parseFloat(m.galones_cargo || 0);
            const abonoGal = parseFloat(m.galones_abono || 0);
            currentBalanceGal += (cargoGal - abonoGal);
            totalRecargado += parseFloat(m.cargo || 0);
            totalDespachado += parseFloat(m.abono || 0);
            return { ...m, balance_galones: currentBalanceGal };
        });

        const companyName = companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'Empresa';
        const branchName = branchRows[0]?.nombre || 'Sucursal';
        const customerName = customer.nombre || 'Cliente';

        const pdfBuffer = await generateTrupputStatementPDF({
            company_name: companyName,
            branch_name: branchName,
            customer_name: customerName,
            customer_email: customer.correo || '',
            total_balance_galones: currentBalanceGal,
            total_recargado: totalRecargado,
            total_despachado: totalDespachado,
            movements: history
        });

        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: customer.correo,
            subject: `Estado de Cuenta Trupput - ${companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'CXC'}`,
            html: `
                  <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 12px; max-width: 600px; margin: auto;">
                      <h2 style="color: #4f46e5; text-align: center;">Estado de Cuenta Trupput</h2>
                      <p>Hola <b>${customer.nombre}</b>,</p>
                      <p>Adjunto encontrará el estado de cuenta de su prepago por galonaje actualizado a la fecha: <b>${new Date().toLocaleDateString('es-SV')}</b>.</p>
                      <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0; text-align: center;">
                          <span style="font-size: 10px; color: #64748b; font-weight: bold; text-transform: uppercase; letter-spacing: 0.1em;">Saldo Disponible en Galones</span>
                          <div style="font-size: 32px; font-weight: 800; color: #1e293b;">${parseFloat(currentBalanceGal).toFixed(4)} gal.</div>
                      </div>
                      <p style="font-size: 13px; color: #666;">Adjunto encontrará el archivo PDF con el desglose de sus movimientos de Trupput.</p>
                      <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                      <p style="font-size: 12px; color: #94a3b8; text-align: center;">Este es un mensaje automático de <b>${branchRows[0].nombre}</b>.</p>
                  </div>
              `,
            attachments: [{ filename: `Estado_Cuenta_Trupput_${customer.nombre.replace(/ /g, '_')}.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] ERROR in sendTrupputStatementEmail:`, error);
        throw error;
    }
};

/**
 * Sends a provider statement email with a PDF attachment
 */
const sendProviderStatementEmail = async (providerId, branchId, companyId) => {
    try {
        const [companyRows] = await pool.query('SELECT razon_social, nombre_comercial FROM companies WHERE id = ?', [companyId]);
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branchId]);
        const [providerRows] = await pool.query('SELECT nombre, correo FROM providers WHERE id = ?', [providerId]);

        if (!providerRows.length || !providerRows[0].correo) {
            throw new Error('El proveedor no tiene un correo electrónico registrado.');
        }

        const provider = providerRows[0];
        const smtp = await getSMTPSettings(branchId, companyId);

        const [purchases] = await pool.query(`
            SELECT p.fecha_emision as fecha, p.tipo_documento as tipo, p.numero_documento as numero,
                   p.total as cargo, 0 as abono, 'COMPRA' as concepto
            FROM purchases p
            WHERE p.company_id = ? AND p.branch_id = ? AND p.provider_id = ? AND p.estado != 'ANULADO'
        `, [companyId, branchId, providerId]);

        const [payments] = await pool.query(`
            SELECT pp.fecha_pago as fecha, 'RECIBO' as tipo, pp.referencia as numero,
                   0 as cargo, pp.monto as abono, 'PAGO' as concepto
            FROM provider_payments pp
            WHERE pp.company_id = ? AND pp.branch_id = ? AND pp.provider_id = ?
        `, [companyId, branchId, providerId]);

        const movementsAll = [...purchases, ...payments].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
        let currentBalance = 0;
        const history = movementsAll.map(m => {
            currentBalance += (parseFloat(m.cargo || 0) - parseFloat(m.abono || 0));
            return { ...m, balance: currentBalance };
        });

        const pdfBuffer = await generateProviderStatementPDF({
            company_name: companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social || 'Empresa',
            branch_name: branchRows[0]?.nombre || 'Sucursal',
            provider_name: provider.nombre,
            provider_email: provider.correo,
            total_balance: currentBalance,
            movements: history
        });

        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: provider.correo,
            subject: `Estado de Cuenta CXP - ${companyRows[0]?.nombre_comercial || companyRows[0]?.razon_social}`,
            html: `<p>Hola <b>${provider.nombre}</b>, adjunto su estado de cuenta de sus compromisos con nosotros.</p>`,
            attachments: [{ filename: `Estado_Cuenta_Proveedor.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] ERROR in sendProviderStatementEmail:`, error);
        throw error;
    }
};

/**
 * Sends a payment receipt email (Customer Abono)
 */
const sendPaymentReceiptEmail = async (paymentId) => {
    console.log(`[Mailer] Iniciando proceso de envío de recibo para Pago ID: ${paymentId}`);
    try {
        const [paymentRows] = await pool.query(`
            SELECT p.*, 
                   c.nombre AS customer_name, c.correo AS customer_email,
                   b.nombre AS branch_name, b.logo_url AS branch_logo_url, b.company_id,
                   comp.razon_social AS company_name, comp.logo_url AS company_logo_url, comp.nit AS company_nit,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('Crédito Turno - ', gcc.tipo_documento)
                       ELSE COALESCE(cat.description, h.tipo_documento)
                   END as documento_tipo,
                   CASE
                       WHEN p.gas_credito_id IS NOT NULL THEN CONCAT('VALE/CRÉDITO #', COALESCE(NULLIF(gcc.documento, ''), gcc.id))
                       ELSE COALESCE(d.numero_control, CONCAT('VTA-', h.id))
                   END as documento_aplicado
            FROM customer_payments p
            JOIN customers c ON p.customer_id = c.id
            JOIN branches b ON p.branch_id = b.id
            JOIN companies comp ON b.company_id = comp.id
            LEFT JOIN sales_headers h ON p.sale_id = h.id
            LEFT JOIN gas_station_closeout_creditos gcc ON p.gas_credito_id = gcc.id
            LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
            LEFT JOIN dtes d ON h.id = d.venta_id
            WHERE (p.recibo_numero = ? OR p.id = ?)
            ORDER BY p.id ASC
        `, [paymentId, paymentId]);

        if (paymentRows.length === 0) throw new Error('No se encontró el registro del abono indicado.');
        const payment = paymentRows[0];
        const reciboNumero = payment.recibo_numero || payment.id;
        const totalMonto = paymentRows.reduce((sum, row) => sum + parseFloat(row.monto || 0), 0);

        if (!payment.customer_email) {
            throw new Error('El cliente no tiene un correo electrónico configurado.');
        }

        const receiptData = {
            id: reciboNumero,
            company_name: payment.company_name,
            company_nit: payment.company_nit,
            branch_name: payment.branch_name,
            company_logo_url: payment.company_logo_url,
            branch_logo_url: payment.branch_logo_url,
            customer_name: payment.customer_name,
            monto: totalMonto,
            fecha_pago: payment.fecha_pago,
            metodo_pago: payment.metodo_pago,
            referencia: payment.referencia,
            notas: payment.notas,
            documentos: paymentRows.map(row => ({
                tipo: row.documento_tipo,
                numero: row.documento_aplicado,
                fecha: row.documento_fecha,
                total: row.documento_total,
                abono: row.monto
            }))
        };

        const smtp = await getSMTPSettings(payment.branch_id, payment.company_id);
        const pdfBuffer = await generatePaymentReceiptPDF(receiptData);
        const transporter = createTransporter(smtp);

        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: payment.customer_email,
            subject: `Comprobante de Abono - ${payment.company_name}`,
            html: `
                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 12px; max-width: 600px; margin: auto;">
                    <h2 style="color: #4f46e5; text-align: center;">Confirmación de Abono</h2>
                    <p>Hola <b>${payment.customer_name}</b>,</p>
                    <p>Le notificamos que hemos registrado satisfactoriamente su abono.</p>
                    <div style="background: #f8fafc; padding: 20px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0;">
                         <table style="width: 100%; font-size: 14px;">
                            <tr><td style="color: #64748b; padding-bottom: 5px;">Recibo:</td><td style="font-weight: bold; text-align: right;">REC-${String(reciboNumero).padStart(5, '0')}</td></tr>
                            <tr><td style="color: #64748b; padding-bottom: 5px;">Monto Total:</td><td style="font-weight: bold; text-align: right;">$${totalMonto.toFixed(2)}</td></tr>
                            <tr><td style="color: #64748b; padding-bottom: 5px;">Documentos Abonados:</td><td style="font-weight: bold; text-align: right;">${paymentRows.length}</td></tr>
                            <tr><td style="color: #64748b; padding-bottom: 5px;">Método:</td><td style="font-weight: bold; text-align: right;">${payment.metodo_pago}</td></tr>
                            <tr><td style="color: #64748b;">Fecha:</td><td style="font-weight: bold; text-align: right;">${new Date(payment.fecha_pago).toLocaleDateString('es-SV')}</td></tr>
                         </table>
                    </div>
                    <p style="font-size: 13px; color: #666; text-align: center;">Adjuntamos su comprobante en PDF.</p>
                </div>
            `,
            attachments: [{ filename: `Abono_${String(reciboNumero).padStart(6, '0')}.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] Error in sendPaymentReceiptEmail for payment ${paymentId}:`, error);
        throw error;
    }
};

/**
 * Sends a provider payment receipt email
 */
const sendProviderPaymentReceiptEmail = async (paymentId) => {
    console.log(`[Mailer] Iniciando proceso de envío de recibo PROVIDER para Pago ID: ${paymentId}`);
    try {
        const [paymentRows] = await pool.query(`
            SELECT p.*, 
                   prov.nombre AS proveedor_name, prov.correo AS proveedor_email,
                   b.nombre AS branch_name, b.logo_url AS branch_logo_url, b.company_id,
                   comp.razon_social AS company_name, comp.logo_url AS company_logo_url,
                   h.tipo_documento as documento_tipo,
                   h.numero_documento as documento_aplicado
            FROM provider_payments p
            JOIN providers prov ON p.provider_id = prov.id
            JOIN branches b ON p.branch_id = b.id
            JOIN companies comp ON b.company_id = comp.id
            LEFT JOIN purchase_headers h ON p.purchase_id = h.id
            WHERE p.id = ?
        `, [paymentId]);

        if (paymentRows.length === 0) throw new Error('No se encontró el registro del pago al proveedor.');
        const p = paymentRows[0];
        if (!p.proveedor_email) throw new Error('El proveedor no tiene un correo electrónico registrado.');

        const smtp = await getSMTPSettings(p.branch_id, p.company_id);

        // Re-use payment receipt PDF (adjust labels if needed in pdf.service, or provide specifically)
        // For now using general labels.
        const pdfBuffer = await generatePaymentReceiptPDF({
            ...p,
            customer_name: p.proveedor_name, // Map for PDF service compatibility
        });

        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: p.proveedor_email,
            subject: `Comprobante de Pago Entregado - ${p.company_name}`,
            html: `
                <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px; margin: auto;">
                    <h2 style="color: #4f46e5; text-align: center;">Comprobante de Pago</h2>
                    <p>Hola <b>${p.proveedor_name}</b>,</p>
                    <p>Le informamos que se ha procesado un pago hacia su cuenta con el siguiente detalle:</p>
                    <div style="background: #fdf2f2; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #fecaca;">
                        <ul style="list-style: none; padding: 0; margin: 0; font-size: 14px;">
                            <li style="margin-bottom: 5px;"><b>Pago ID:</b> PAG-${String(paymentId).padStart(6, '0')}</li>
                            <li style="margin-bottom: 5px;"><b>Monto:</b> $${parseFloat(p.monto).toFixed(2)}</li>
                            <li style="margin-bottom: 5px;"><b>Método:</b> ${p.metodo_pago}</li>
                            <li><b>Referencia:</b> ${p.referencia || 'N/A'}</li>
                        </ul>
                    </div>
                    <p style="font-size: 12px; color: #666; text-align: center;">Gracias por ser nuestro proveedor estratégico.</p>
                </div>
            `,
            attachments: [{ filename: `Pago_Proveedor_${paymentId}.pdf`, content: pdfBuffer }]
        });
    } catch (error) {
        console.error(`[Mailer] Error in sendProviderPaymentReceiptEmail for payment ${paymentId}:`, error);
        throw error;
    }
};

/**
 * Generic mail sender for other reports or manual needs
 */
const sendMail = async ({ branchId, to, subject, text, html, attachments }) => {
    try {
        const smtp = await getSMTPSettings(branchId);
        const transporter = createTransporter(smtp);

        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to, subject, text, html, attachments
        });
    } catch (error) {
        console.error('[Mailer] Generic sendMail error:', error);
        throw error;
    }
};

/**
 * Sends a customer advance receipt email
 */
const sendAdvanceReceiptEmail = async (advanceId, recipientEmail = null) => {
    console.log(`[Mailer] Iniciando proceso de envío de recibo de anticipo ID: ${advanceId}`);
    try {
        const [rows] = await pool.query(`
            SELECT a.*, 
                   c.nombre AS customer_nombre, c.nrc, c.nit, c.direccion AS customer_direccion, 
                   c.telefono AS customer_telefono, c.correo AS customer_email,
                   b.nombre AS branch_name, b.direccion AS branch_direccion, b.telefono AS branch_telefono, b.logo_url AS branch_logo_url,
                   comp.razon_social AS company_name, comp.nombre_comercial AS company_nombre_comercial, comp.nit AS company_nit, 
                   comp.nrc AS company_nrc, comp.actividad_economica AS company_giro,
                   comp.direccion AS company_direccion, comp.telefono AS company_telefono, comp.logo_url AS company_logo_url
            FROM gas_station_advances a
            LEFT JOIN customers c ON a.cliente_id = c.id
            LEFT JOIN branches b ON a.branch_id = b.id
            LEFT JOIN companies comp ON a.company_id = comp.id
            WHERE a.id = ?
        `, [advanceId]);

        if (rows.length === 0) throw new Error('No se encontró el registro del anticipo indicado.');
        const advance = rows[0];

        const targetEmail = (recipientEmail && recipientEmail.trim()) || advance.customer_email;
        if (!targetEmail || !targetEmail.trim()) {
            throw new Error('El cliente no tiene un correo electrónico registrado y no se especificó ningún destinatario.');
        }

        const smtp = await getSMTPSettings(advance.branch_id, advance.company_id);
        const pdfBuffer = await generateAdvanceReceiptPDF(advance);
        const transporter = createTransporter(smtp);

        const fechaStr = new Date(advance.fecha).toLocaleDateString('es-SV');
        const companyName = advance.company_nombre_comercial || advance.company_name || 'Estación de Servicio';
        const clientName = advance.cliente_nombre || advance.customer_nombre || 'Estimado(a) Cliente';
        const montoNum = parseFloat(advance.monto || 0).toFixed(2);

        await transporter.sendMail({
            from: `"${smtp.from_name || companyName}" <${smtp.from_email || smtp.user}>`,
            to: targetEmail.trim(),
            subject: `Comprobante de Pago Anticipado No. ${advance.numero || advance.id} - ${companyName}`,
            html: `
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; max-width: 600px; margin: auto; background-color: #ffffff;">
                    <div style="text-align: center; margin-bottom: 20px;">
                        <h2 style="color: #4f46e5; margin: 0 0 6px 0; font-size: 22px;">Confirmación de Pago Anticipado</h2>
                        <span style="display: inline-block; background-color: #eef2ff; color: #4338ca; font-size: 11px; font-weight: bold; padding: 4px 12px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.5px;">
                            No. Anticipo: ${advance.numero || String(advance.id).padStart(6, '0')}
                        </span>
                    </div>

                    <p style="font-size: 15px; color: #1e293b; line-height: 1.5;">Estimado(a) <b>${clientName}</b>,</p>
                    <p style="font-size: 14px; color: #475569; line-height: 1.5;">
                        Le confirmamos que hemos registrado satisfactoriamente su pago en concepto de anticipo para suministro de combustibles y productos en nuestra estación de servicio <b>${advance.branch_name || companyName}</b>.
                    </p>

                    <div style="background: #f8fafc; padding: 18px; border-radius: 12px; margin: 20px 0; border: 1px solid #e2e8f0;">
                        <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
                            <tr>
                                <td style="color: #64748b; padding: 6px 0;">Monto Recibido:</td>
                                <td style="font-weight: 800; text-align: right; color: #0f172a; font-size: 16px;">$${montoNum}</td>
                            </tr>
                            <tr>
                                <td style="color: #64748b; padding: 6px 0;">Fecha:</td>
                                <td style="font-weight: 600; text-align: right; color: #334155;">${fechaStr}</td>
                            </tr>
                            <tr>
                                <td style="color: #64748b; padding: 6px 0;">Sucursal:</td>
                                <td style="font-weight: 600; text-align: right; color: #334155;">${advance.branch_name || 'Central'}</td>
                            </tr>
                            <tr>
                                <td style="color: #64748b; padding: 6px 0;">Saldo Disponible Actual:</td>
                                <td style="font-weight: 700; text-align: right; color: #059669;">$${parseFloat(advance.monto_disponible || 0).toFixed(2)}</td>
                            </tr>
                        </table>
                    </div>

                    <p style="font-size: 13px; color: #64748b; text-align: center; margin-top: 16px;">
                        Adjuntamos su comprobante de pago oficial en formato PDF.
                    </p>

                    <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; text-align: center;">
                        <p style="font-size: 11px; color: #94a3b8; margin: 0;">
                            ${companyName} • Sistema de Gestión y Facturación Electrónica Sipe Web SaaS
                        </p>
                    </div>
                </div>
            `,
            attachments: [{
                filename: `Recibo_Anticipo_${advance.numero || advance.id}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }]
        });

        console.log(`[Mailer] Recibo de anticipo ${advanceId} enviado exitosamente a ${targetEmail}`);
        return true;
    } catch (error) {
        console.error(`[Mailer] Error enviando recibo de anticipo ${advanceId}:`, error);
        throw error;
    }
};

module.exports = {
    sendCustomerStatementEmail,
    sendAnticiposStatementEmail,
    sendTrupputStatementEmail,
    sendProviderStatementEmail,
    sendPaymentReceiptEmail,
    sendAdvanceReceiptEmail,
    sendProviderPaymentReceiptEmail,
    getSMTPSettings,
    createTransporter,
    sendMail,
    // Aliases or specific reports can be added below
    sendCustomerAgingEmail: async (pdfData, branchId, toEmail) => {
        const smtp = await getSMTPSettings(branchId);
        const pdfBuffer = await generateAgingPDF(pdfData);
        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: toEmail,
            subject: `Reporte de Antigüedad de Saldos - ${pdfData.customer_name}`,
            html: `<p>Hola, se adjunta el reporte de antigüedad de saldos para <b>${pdfData.customer_name}</b>.</p>`,
            attachments: [{ filename: `Antigüedad_Saldos_${pdfData.customer_name}.pdf`, content: pdfBuffer }]
        });
    },
    sendProviderAgingEmail: async (providerData, branchId, toEmail) => {
        const smtp = await getSMTPSettings(branchId);
        const pdfBuffer = await generateProviderAgingPDF(providerData);
        const transporter = createTransporter(smtp);
        await transporter.sendMail({
            from: `"${smtp.from_name}" <${smtp.from_email}>`,
            to: toEmail,
            subject: `Reporte de Antigüedad de Saldos - Proveedor`,
            html: `<p>Hola, se adjunta el reporte de antigüedad de saldos detallando nuestros compromisos.</p>`,
            attachments: [{ filename: `Antigüedad_Saldos_CXP.pdf`, content: pdfBuffer }]
        });
    },
    sendDTEEmail: async (saleId, companyId = null) => {
        console.log(`[Mailer] Preparando envío de DTE para Venta ID: ${saleId}`);
        try {
            // 1. Obtener datos completos de la venta y DTE
            let query = `
                SELECT h.*, d.json_original, d.json_firmado, d.sello_recepcion, d.numero_control,
                       c.razon_social as company_name, c.nit as company_nit, c.nrc as company_nrc, c.logo_url as company_logo_url,
                       cu.nrc as customer_nrc,
                       b.nombre as branch_name, b.codigo_mh as branch_codigo_mh, b.es_casa_matriz, b.tipo_establecimiento as branch_tipo_est,
                       b.telefono as branch_telefono, b.correo as branch_correo, b.logo_url as branch_logo_url,
                       cat.description as tipo_documento_name
                FROM sales_headers h
                JOIN dtes d ON h.codigo_generacion = d.codigo_generacion
                JOIN companies c ON h.company_id = c.id
                JOIN branches b ON h.branch_id = b.id
                LEFT JOIN customers cu ON h.customer_id = cu.id
                LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
                WHERE h.id = ?
            `;
            const params = [saleId];
            if (companyId) {
                query += ' AND h.company_id = ?';
                params.push(companyId);
            }
            const [rows] = await pool.query(query, params);

            if (!rows.length) throw new Error('Venta o DTE no encontrado');
            const venta = rows[0];
            const dteJson = formatDeliveryDteJson(venta.json_original, venta.json_firmado, venta.sello_recepcion);

            // Mapeo robusto de nombres de documentos
            const dteNames = {
                '01': 'Factura',
                '03': 'Crédito Fiscal',
                '04': 'Nota de Remisión',
                '05': 'Nota de Crédito',
                '06': 'Nota de Débito',
                '07': 'Comprobante de Retención',
                '08': 'Comprobante de Liquidación',
                '09': 'Documento Contable de Liquidación',
                '11': 'Factura de Exportación',
                '14': 'Factura de Sujeto Excluido',
                '15': 'Comprobante de Donación'
            };

            const tipoNombre = dteNames[venta.tipo_documento] || venta.tipo_documento_name || 'Documento Tributario';

            if (!dteJson) throw new Error('El DTE no tiene JSON original para envío');
            if (!dteJson.receptor.correo) {
                // Intentar obtener el correo actualizado del cliente desde la tabla customers
                const [customerRows] = await pool.query(
                    'SELECT correo FROM customers WHERE id = ? AND company_id = ?',
                    [venta.customer_id, venta.company_id]
                );
                if (customerRows.length > 0 && customerRows[0].correo) {
                    dteJson.receptor.correo = customerRows[0].correo;
                    console.log(`[Mailer] Venta ID ${saleId}: Correo recuperado de la tabla customers: ${dteJson.receptor.correo}`);
                } else {
                    console.log(`[Mailer] Venta ID ${saleId}: El cliente no tiene correo configurado. Se omite envío.`);
                    await pool.query('UPDATE sales_headers SET dte_email_sent = 0, dte_email_error = "Cliente sin correo" WHERE id = ?', [saleId]);
                    return { success: false, skip: true };
                }
            }


            // 2. Preparar datos para RTEE
            const reportData = {
                emisor: {
                    nombre: venta.company_name,
                    razon_social: venta.company_name,
                    nombre_comercial: dteJson.emisor?.nombreComercial || null,
                    sucursal_nombre: venta.branch_name || dteJson.emisor?.nombreComercial || null,
                    cod_establecimiento: venta.branch_codigo_mh || dteJson.emisor?.codEstable || dteJson.emisor?.codEstableMH || null,
                    cod_punto_venta: dteJson.emisor?.codPuntoVenta || dteJson.emisor?.codPuntoVentaMH || null,
                    tipo_establecimiento: venta.branch_tipo_est || dteJson.emisor?.tipoEstablecimiento || null,
                    es_casa_matriz: venta.es_casa_matriz ?? 0,
                    nit: venta.company_nit,
                    nrc: venta.company_nrc,
                    descActividad: dteJson.emisor.descActividad,
                    direccion: dteJson.emisor.direccion,
                    telefono: venta.branch_telefono || dteJson.emisor.telefono,
                    correo: venta.branch_correo || dteJson.emisor.correo,
                    sucursal_telefono: venta.branch_telefono || null,
                    sucursal_correo: venta.branch_correo || null,
                    departamento_nombre: 'San Salvador',
                    municipio_nombre: 'San Salvador',
                    logoPath: venta.branch_logo_url || venta.company_logo_url || null
                },
                receptor: {
                    nombre: dteJson.receptor.nombre,
                    nit: dteJson.receptor.nit,
                    nrc: dteJson.receptor.nrc || venta.customer_nrc || null,
                    numDocumento: dteJson.receptor.numDocumento,
                    direccion: dteJson.receptor.direccion,
                    codActividad: dteJson.receptor.codActividad || null,
                    descActividad: dteJson.receptor.descActividad || null,
                    codPais: dteJson.receptor.codPais || null,
                    nombrePais: dteJson.receptor.nombrePais || null
                },
                dte: {
                    tipoDte: dteJson.identificacion.tipoDte,
                    tipoDteNombre: tipoNombre,
                    codigoGeneracion: dteJson.identificacion.codigoGeneracion,
                    numeroControl: dteJson.identificacion.numeroControl,
                    selloRecepcion: venta.sello_recepcion,
                    ambiente: dteJson.identificacion.ambiente
                },
                venta: {
                    fecha_emision: dteJson.identificacion.fecEmi,
                    hora_emision: dteJson.identificacion.horEmi,
                    condicion_operacion: Number(dteJson.resumen?.condicionOperacion ?? venta.condicion_operacion ?? venta.payment_condition) || 1,
                    subtotal_ventas: dteJson.resumen?.subTotalVentas ?? (parseFloat(dteJson.resumen?.totalGravada || 0) + parseFloat(dteJson.resumen?.totalExenta || 0) + parseFloat(dteJson.resumen?.totalNoSuj || 0)),
                    total_gravado: dteJson.resumen.totalGravada || dteJson.resumen.totalSujetoRetencion || 0,
                    total_exento: dteJson.resumen.totalExenta || 0,
                    total_nosujetas: dteJson.resumen.totalNoSuj || 0,
                    total_iva: dteJson.resumen.totalIva || dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || (dteJson.resumen.tributos?.find(t => t.codigo === '20')?.valor || 0),
                    total_descuento: dteJson.resumen?.totalDescu ?? dteJson.resumen?.descuGravada ?? venta.descuento_general ?? 0,
                    descuento_general: dteJson.resumen?.descuGravada ?? venta.descuento_general ?? 0,
                    porcentaje_descuento: dteJson.resumen?.porcentajeDescuento ?? 0,
                    subtotal: dteJson.resumen?.subTotal ?? 0,
                    total_pagar: dteJson.resumen.totalPagar || dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || parseFloat(venta.total_pagar) || 0,
                    total_letras: dteJson.resumen.totalLetras || dteJson.resumen.totalIVAretenidoLetras || '',
                    fovial: parseFloat(venta.fovial) || 0,
                    cotrans: parseFloat(venta.cotrans) || 0,
                    tributos: dteJson.resumen.tributos || [],
                    totalSujetoRetencion: dteJson.resumen.totalSujetoRetencion || 0,
                    totalIVAretenido: dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || 0,
                    totalIvaRetenido: dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || 0,
                    total_retencion: dteJson.resumen.ivaRete || dteJson.resumen.totalIvaRetenido || 0,
                    total_percepcion: dteJson.resumen.ivaPerci || 0
                },
                items: (dteJson.cuerpoDocumento || []).map(item => ({
                    cantidad: item.cantidad || 1,
                    descripcion: item.descripcion || '',
                    precioUnitario: item.precioUni || item.montoSujetoGrav || 0,
                    montoDescuento: item.montoDescu || 0,
                    totalItem: item.ventaGravada || item.ventaExenta || item.ventaNoSuj || item.montoSujetoGrav || 0,
                    montoSujetoGrav: item.montoSujetoGrav || item.ventaGravada || item.ventaExenta || item.ventaNoSuj || 0,
                    ventaExenta: item.ventaExenta || 0,
                    ventaGravada: item.ventaGravada || 0,
                    ventaNoSuj: item.ventaNoSuj || 0,
                    tipoItem: item.tipoItem || (item.ventaExenta > 0 ? 2 : 1),
                    exento: item.tipoItem === 2 || (parseFloat(item.ventaExenta) > 0) || false,
                    uniMedida: item.uniMedida || 59,
                    tipoDte: item.tipoDte || null,
                    tipoGeneracion: item.tipoGeneracion || null,
                    numDocumento: item.numeroDocumento || item.numDocumento || null,
                    numeroDocumento: item.numeroDocumento || item.numDocumento || null,
                    fechaEmision: item.fechaEmision || item.emissionDate || item.fecEmi || null,
                    ivaRetenido: item.ivaRetenido || 0,
                    codigoRetencionMH: item.codigoRetencionMH || null,
                    tributos: item.tributos || null,
                }))
            };

            // 3. Generar PDF y configurar SMTP
            const pdfBuffer = await generateRTEE(reportData);
            const smtp = await getSMTPSettings(venta.branch_id, venta.company_id);
            const transporter = createTransporter(smtp);

            // 4. Enviar correo
            await transporter.sendMail({
                from: `"${smtp.from_name}" <${smtp.from_email}>`,
                to: dteJson.receptor.correo,
                subject: `${reportData.dte.tipoDteNombre} Electrónica - ${venta.company_name}`,
                html: `
                    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 12px; max-width: 600px; margin: auto;">
                        <h2 style="color: #4f46e5; text-align: center;">Su documento electrónico está listo</h2>
                        <p>Estimado(a) <b>${dteJson.receptor.nombre}</b>,</p>
                        <p>Adjunto encontrará su <b>${reportData.dte.tipoDteNombre}</b> electrónica con número de control <b>${venta.numero_control}</b>.</p>
                        <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #e2e8f0; text-align: center;">
                            <span style="font-size: 10px; color: #64748b; font-weight: bold; text-transform: uppercase;">Total a Pagar</span>
                            <div style="font-size: 24px; font-weight: 800; color: #1e293b;">$${parseFloat(venta.total_pagar).toFixed(2)}</div>
                        </div>
                        <p style="font-size: 13px; color: #666;">Se incluyen dos archivos: la representación gráfica (PDF) y el archivo de datos (JSON) para su registro legal.</p>
                        <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                        <p style="font-size: 11px; color: #94a3b8; text-align: center;">Este es un mensaje automático de ${venta.company_name}.</p>
                    </div>
                `,
                attachments: [
                    { filename: `DTE-${venta.numero_control}.pdf`, content: pdfBuffer },
                    { filename: `DTE-${venta.numero_control}.json`, content: JSON.stringify(dteJson, null, 2) }
                ]
            });

            // 5. Actualizar estado en DB
            await pool.query('UPDATE sales_headers SET dte_email_sent = 1, dte_email_error = NULL WHERE id = ?', [saleId]);
            console.log(`[Mailer] DTE enviado con éxito para Venta ID: ${saleId}`);

            return { success: true };

        } catch (error) {
            console.error(`[Mailer] Error enviando DTE ID ${saleId}:`, error.message);
            await pool.query('UPDATE sales_headers SET dte_email_sent = 0, dte_email_error = ? WHERE id = ?', [error.message, saleId]);

            return { success: false, error: error.message };
        }
    },

    sendInvalidatedDTEEmail: async (saleId, companyId = null) => {
        console.log(`[Mailer] Preparando envío de DTE INVALIDADO para Venta ID: ${saleId}`);
        try {
            // 1. Obtener datos completos de la venta y DTE
            let query = `
                SELECT h.*, d.json_original, d.json_firmado, d.sello_recepcion, d.numero_control,
                       c.razon_social as company_name, c.nit as company_nit, c.nrc as company_nrc, c.logo_url as company_logo_url,
                       cu.nrc as customer_nrc,
                       b.id as branch_id, b.nombre as branch_name, b.codigo_mh as branch_codigo_mh, b.es_casa_matriz, b.tipo_establecimiento as branch_tipo_est,
                       b.telefono as branch_telefono, b.correo as branch_correo, b.logo_url as branch_logo_url,
                       cat.description as tipo_documento_name
                FROM sales_headers h
                JOIN dtes d ON h.codigo_generacion = d.codigo_generacion
                JOIN companies c ON h.company_id = c.id
                JOIN branches b ON h.branch_id = b.id
                LEFT JOIN customers cu ON h.customer_id = cu.id
                LEFT JOIN cat_002_tipo_dte cat ON h.tipo_documento = cat.code
                WHERE h.id = ?
            `;
            const params = [saleId];
            if (companyId) {
                query += ' AND h.company_id = ?';
                params.push(companyId);
            }
            const [rows] = await pool.query(query, params);

            if (rows.length === 0) throw new Error('Venta o DTE no encontrado');
            const venta = rows[0];
            const dteJson = formatDeliveryDteJson(venta.json_original, venta.json_firmado, venta.sello_recepcion);

            const dteNames = {
                '01': 'Factura',
                '03': 'Crédito Fiscal',
                '04': 'Nota de Remisión',
                '05': 'Nota de Crédito',
                '06': 'Nota de Débito',
                '07': 'Comprobante de Retención',
                '08': 'Comprobante de Liquidación',
                '09': 'Documento Contable de Liquidación',
                '11': 'Factura de Exportación',
                '14': 'Factura de Sujeto Excluido',
                '15': 'Comprobante de Donación'
            };

            const tipoNombre = dteNames[venta.tipo_documento] || venta.tipo_documento_name || 'Documento Tributario';

            if (!dteJson) throw new Error('El DTE no tiene JSON original para envío');
            if (!dteJson.receptor || !dteJson.receptor.correo) {
                if (!dteJson.receptor) dteJson.receptor = {};
                const [customerRows] = await pool.query(
                    'SELECT correo FROM customers WHERE id = ? AND company_id = ?',
                    [venta.customer_id, venta.company_id]
                );
                if (customerRows.length > 0 && customerRows[0].correo) {
                    dteJson.receptor.correo = customerRows[0].correo;
                    console.log(`[Mailer] Venta ID ${saleId}: Correo recuperado de la tabla customers: ${dteJson.receptor.correo}`);
                } else {
                    console.log(`[Mailer] Venta ID ${saleId}: El cliente no tiene correo configurado. Se omite notificación de invalidación.`);
                    await pool.query('UPDATE sales_headers SET dte_email_sent = 0, dte_email_error = "Cliente sin correo" WHERE id = ?', [saleId]);
                    return { success: false, skip: true };
                }
            }

            // 2. Preparar datos para RTEE con Marca de Agua
            const reportData = {
                emisor: {
                    nombre: venta.company_name,
                    razon_social: venta.company_name,
                    nombre_comercial: dteJson.emisor?.nombreComercial || null,
                    sucursal_nombre: venta.branch_name || dteJson.emisor?.nombreComercial || null,
                    cod_establecimiento: venta.branch_codigo_mh || dteJson.emisor?.codEstable || dteJson.emisor?.codEstableMH || null,
                    cod_punto_venta: dteJson.emisor?.codPuntoVenta || dteJson.emisor?.codPuntoVentaMH || null,
                    tipo_establecimiento: venta.branch_tipo_est || dteJson.emisor?.tipoEstablecimiento || null,
                    es_casa_matriz: venta.es_casa_matriz ?? 0,
                    nit: venta.company_nit,
                    nrc: venta.company_nrc,
                    descActividad: dteJson.emisor.descActividad,
                    direccion: dteJson.emisor.direccion,
                    telefono: venta.branch_telefono || dteJson.emisor.telefono,
                    correo: venta.branch_correo || dteJson.emisor.correo,
                    sucursal_telefono: venta.branch_telefono || null,
                    sucursal_correo: venta.branch_correo || null,
                    departamento_nombre: 'San Salvador',
                    municipio_nombre: 'San Salvador',
                    logoPath: venta.branch_logo_url || venta.company_logo_url || null
                },
                receptor: {
                    nombre: dteJson.receptor.nombre,
                    nit: dteJson.receptor.nit,
                    nrc: dteJson.receptor.nrc || venta.customer_nrc || null,
                    numDocumento: dteJson.receptor.numDocumento,
                    direccion: dteJson.receptor.direccion,
                    codActividad: dteJson.receptor.codActividad || null,
                    descActividad: dteJson.receptor.descActividad || null,
                    codPais: dteJson.receptor.codPais || null,
                    nombrePais: dteJson.receptor.nombrePais || null
                },
                dte: {
                    tipoDte: dteJson.identificacion.tipoDte,
                    tipoDteNombre: tipoNombre,
                    codigoGeneracion: dteJson.identificacion.codigoGeneracion,
                    numeroControl: dteJson.identificacion.numeroControl,
                    selloRecepcion: venta.sello_recepcion,
                    ambiente: dteJson.identificacion.ambiente
                },
                venta: {
                    fecha_emision: dteJson.identificacion.fecEmi,
                    hora_emision: dteJson.identificacion.horEmi,
                    condicion_operacion: Number(dteJson.resumen?.condicionOperacion ?? venta.condicion_operacion ?? venta.payment_condition) || 1,
                    subtotal_ventas: dteJson.resumen?.subTotalVentas ?? (parseFloat(dteJson.resumen?.totalGravada || 0) + parseFloat(dteJson.resumen?.totalExenta || 0) + parseFloat(dteJson.resumen?.totalNoSuj || 0)),
                    total_gravado: dteJson.resumen.totalGravada || dteJson.resumen.totalSujetoRetencion || 0,
                    total_exento: dteJson.resumen.totalExenta || 0,
                    total_nosujetas: dteJson.resumen.totalNoSuj || 0,
                    total_iva: dteJson.resumen.totalIva || dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || (dteJson.resumen.tributos?.find(t => t.codigo === '20')?.valor || 0),
                    total_descuento: dteJson.resumen?.totalDescu ?? dteJson.resumen?.descuGravada ?? venta.descuento_general ?? 0,
                    descuento_general: dteJson.resumen?.descuGravada ?? venta.descuento_general ?? 0,
                    porcentaje_descuento: dteJson.resumen?.porcentajeDescuento ?? 0,
                    subtotal: dteJson.resumen?.subTotal ?? 0,
                    total_pagar: dteJson.resumen.totalPagar || dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || parseFloat(venta.total_pagar) || 0,
                    total_letras: dteJson.resumen.totalLetras || dteJson.resumen.totalIVAretenidoLetras || '',
                    fovial: parseFloat(venta.fovial) || 0,
                    cotrans: parseFloat(venta.cotrans) || 0,
                    tributos: dteJson.resumen.tributos || [],
                    totalSujetoRetencion: dteJson.resumen.totalSujetoRetencion || 0,
                    totalIVAretenido: dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || 0,
                    totalIvaRetenido: dteJson.resumen.totalIvaRetenido || dteJson.resumen.totalIVAretenido || 0,
                    total_retencion: dteJson.resumen.ivaRete || dteJson.resumen.totalIvaRetenido || 0,
                    total_percepcion: dteJson.resumen.ivaPerci || 0
                },
                items: (dteJson.cuerpoDocumento || []).map(item => ({
                    cantidad: item.cantidad || 1,
                    descripcion: item.descripcion || '',
                    precioUnitario: item.precioUni || item.montoSujetoGrav || 0,
                    montoDescuento: item.montoDescu || 0,
                    totalItem: item.ventaGravada || item.ventaExenta || item.ventaNoSuj || item.montoSujetoGrav || 0,
                    montoSujetoGrav: item.montoSujetoGrav || item.ventaGravada || item.ventaExenta || item.ventaNoSuj || 0,
                    ventaExenta: item.ventaExenta || 0,
                    ventaGravada: item.ventaGravada || 0,
                    ventaNoSuj: item.ventaNoSuj || 0,
                    tipoItem: item.tipoItem || (item.ventaExenta > 0 ? 2 : 1),
                    exento: item.tipoItem === 2 || (parseFloat(item.ventaExenta) > 0) || false,
                    uniMedida: item.uniMedida || 59,
                    tipoDte: item.tipoDte || null,
                    tipoGeneracion: item.tipoGeneracion || null,
                    numDocumento: item.numeroDocumento || item.numDocumento || null,
                    numeroDocumento: item.numeroDocumento || item.numDocumento || null,
                    fechaEmision: item.fechaEmision || item.emissionDate || item.fecEmi || null,
                    ivaRetenido: item.ivaRetenido || 0,
                    codigoRetencionMH: item.codigoRetencionMH || null,
                    tributos: item.tributos || null,
                })),
                isVoided: true
            };

            const pdfBuffer = await generateRTEE(reportData);

            // 3. Obtener datos del evento de invalidación
            const [invRows] = await pool.query(
                'SELECT * FROM dte_invalidations WHERE codigo_generacion_dte = ? ORDER BY (estado = "ACCEPTED") DESC, created_at DESC LIMIT 1',
                [venta.codigo_generacion]
            );
            let invalidationPdfBuffer = null;
            let invalidationJsonBuffer = null;
            if (invRows.length > 0) {
                const inv = invRows[0];
                if (inv.json_enviado) {
                    const jsonStr = typeof inv.json_enviado === 'string' ? inv.json_enviado : JSON.stringify(inv.json_enviado);
                    invalidationJsonBuffer = Buffer.from(jsonStr, 'utf8');
                    try {
                        invalidationPdfBuffer = await generateInvalidationPDF(
                            typeof inv.json_enviado === 'string' ? JSON.parse(inv.json_enviado) : inv.json_enviado
                        );
                    } catch (pdfErr) {
                        console.error('[Mailer] Error generando PDF de invalidación:', pdfErr.message);
                    }
                }
            }

            const smtp = await getSMTPSettings(venta.branch_id, venta.company_id);
            const transporter = createTransporter(smtp);

            // 4. Preparar adjuntos
            const attachments = [
                { filename: `ANULADO-DTE-${venta.numero_control}.pdf`, content: pdfBuffer }
            ];
            if (invalidationJsonBuffer) {
                attachments.push({
                    filename: `INVALIDACION-${venta.codigo_generacion}.json`,
                    content: invalidationJsonBuffer,
                    contentType: 'application/json'
                });
            }
            if (invalidationPdfBuffer) {
                attachments.push({
                    filename: `INVALIDACION-${venta.codigo_generacion}.pdf`,
                    content: invalidationPdfBuffer,
                    contentType: 'application/pdf'
                });
            }

            // 5. Enviar Email
            await transporter.sendMail({
                from: `"${venta.company_name}" <${smtp.user}>`,
                to: dteJson.receptor.correo,
                subject: `DOCUMENTO ANULADO: ${reportData.dte.tipoDteNombre} - ${venta.company_name}`,
                html: `
                    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #fee2e2; border-radius: 12px; max-width: 600px; margin: auto; background-color: #fef2f2;">
                        <h2 style="color: #dc2626; text-align: center;">Notificación de Invalidación de Documento</h2>
                        <p>Estimado(a) <b>${dteJson.receptor.nombre}</b>,</p>
                        <p>Le informamos que el documento <b>${reportData.dte.tipoDteNombre}</b> con número de control <b>${venta.numero_control}</b> ha sido <b>INVALIDADO (ANULADO)</b> ante el Ministerio de Hacienda.</p>
                        <p>Adjunto encontrará:</p>
                        <ul>
                            <li>Representación gráfica del documento anulado</li>
                            <li>Documento de invalidación (PDF)</li>
                            <li>Evento de invalidación (JSON)</li>
                        </ul>
                        <div style="background: #ffffff; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #fee2e2; text-align: center;">
                            <span style="font-size: 10px; color: #991b1b; font-weight: bold; text-transform: uppercase;">Estado del Documento</span>
                            <div style="font-size: 20px; font-weight: 800; color: #dc2626;">ANULADO / INVALIDADO</div>
                        </div>
                        <p style="font-size: 13px; color: #666;">Este proceso es definitivo y el documento anterior carece de validez tributaria.</p>
                        <hr style="border: 0; border-top: 1px solid #fee2e2; margin: 20px 0;">
                        <p style="font-size: 11px; color: #94a3b8; text-align: center;">Este es un mensaje automático de ${venta.company_name}.</p>
                    </div>
                `,
                attachments
            });

            await pool.query('UPDATE sales_headers SET dte_email_sent = 1, dte_email_error = NULL WHERE id = ?', [saleId]);
            console.log(`[Mailer] Notificación de invalidación enviada con éxito para Venta ID: ${saleId}`);
            return { success: true };

        } catch (error) {
            console.error(`[Mailer] Error enviando notificación de invalidación ID ${saleId}:`, error.message);
            await pool.query('UPDATE sales_headers SET dte_email_sent = 0, dte_email_error = ? WHERE id = ?', [error.message, saleId]);
            return { success: false, error: error.message };
        }
    },

    // Background queue helpers (delegates to BullMQ mailQueue with fallback)
    queueDTEEmail: (saleId, companyId = null) => require('../queue').mailQueue.enqueueDTEEmail(saleId, companyId),
    queueInvalidatedDTEEmail: (saleId, companyId = null) => require('../queue').mailQueue.enqueueInvalidatedDTEEmail(saleId, companyId),
    queuePaymentReceipt: (paymentId) => require('../queue').mailQueue.enqueuePaymentReceipt(paymentId),
    queueAdvanceReceipt: (advanceId, recipientEmail = null) => require('../queue').mailQueue.enqueueAdvanceReceipt(advanceId, recipientEmail),
    queueMail: (options) => require('../queue').mailQueue.enqueueMail(options)
};

