const { pool, dteService, mailerService, dteLatestColSql } = require('./salesUtils');
const { regenerateRejectedSaleInPlace } = require('../../services/sales/dteRegenerateInPlace.service');

const MAX_BATCH_REGENERATE_LIMIT = 100;

/**
 * Extracts normalized MH rejection code/description for preview and batch filtering.
 */
function parseRejectionInfo(rawResp) {
    let parsed = rawResp;
    if (typeof parsed === 'string') {
        try { parsed = JSON.parse(parsed); } catch { return { codigoMsg: null, descripcionMsg: parsed || '' }; }
    }
    const resp = parsed?.respuestaHacienda || parsed || {};
    const obs = Array.isArray(resp.observaciones) ? resp.observaciones.filter(Boolean).join('; ') : '';
    const desc = [resp.descripcionMsg, obs].filter(Boolean).join(' — ') || resp.message || '';
    return {
        codigoMsg: resp.codigoMsg ? String(resp.codigoMsg) : null,
        descripcionMsg: desc
    };
}

/**
 * Lists non-accepted/rejected sales eligible for in-place DTE regeneration,
 * scoped strictly by company and branch.
 */
const getBatchRegenerateCandidates = async (req, res) => {
    try {
        const {
            start_date = '',
            end_date = '',
            tipo_documento = '',
            search = '',
            codigo_msg = '',
            branch_id = '',
            limit = 100
        } = req.query;

        const maxRows = Math.min(MAX_BATCH_REGENERATE_LIMIT, Math.max(1, parseInt(limit, 10) || 100));
        const conditions = [
            'h.company_id = ?',
            "LOWER(COALESCE(h.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')",
            "(h.sello_recepcion IS NULL OR h.sello_recepcion = '')",
            `UPPER(COALESCE(d.status, 'PENDING')) IN ('REJECTED', 'RECHAZADO', 'ERROR', 'ERROR_ENVIO', 'PENDING')`
        ];
        const params = [req.company_id];

        if (req.user?.branch_id) {
            conditions.push('h.branch_id = ?');
            params.push(req.user.branch_id);
        } else if (branch_id && branch_id !== 'all') {
            conditions.push('h.branch_id = ?');
            params.push(Number(branch_id));
        }
        if (start_date) {
            conditions.push('DATE(h.fecha_emision) >= ?');
            params.push(String(start_date).slice(0, 10));
        }
        if (end_date) {
            conditions.push('DATE(h.fecha_emision) <= ?');
            params.push(String(end_date).slice(0, 10));
        }
        if (tipo_documento && tipo_documento !== 'COMPLEMENTARIA') {
            conditions.push('COALESCE(h.tipo_documento, h.dte_type) = ?');
            params.push(String(tipo_documento).trim());
        }
        if (search && String(search).trim()) {
            const term = `%${String(search).trim()}%`;
            conditions.push(`(
                COALESCE(c.nombre, h.cliente_nombre, '') LIKE ?
                OR COALESCE(${dteLatestColSql('h', 'numero_control')}, '') LIKE ?
                OR COALESCE(h.codigo_generacion, '') LIKE ?
                OR CAST(h.id AS CHAR) LIKE ?
            )`);
            params.push(term, term, term, term);
        }
        if (codigo_msg) {
            conditions.push(
                "COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(d.respuesta_hacienda, '$.codigoMsg')), ''), JSON_UNQUOTE(JSON_EXTRACT(d.respuesta_hacienda, '$.respuestaHacienda.codigoMsg'))) = ?"
            );
            params.push(String(codigo_msg).trim());
        }

        const [rows] = await pool.query(
            `SELECT
                h.id,
                h.branch_id,
                b.nombre AS branch_name,
                h.fecha_emision,
                h.hora_emision,
                COALESCE(h.tipo_documento, h.dte_type) AS tipo_documento,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, d.numero_control) AS numero_control,
                h.codigo_generacion,
                h.total_pagar,
                h.customer_id,
                COALESCE(c.nombre, h.cliente_nombre, 'Consumidor Final') AS customer_name,
                COALESCE(NULLIF(TRIM(c.correo), ''), NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(d.json_original, '$.receptor.correo'))), '')) AS customer_email,
                COALESCE(d.status, 'PENDING') AS dte_status,
                d.respuesta_hacienda
             FROM sales_headers h
             LEFT JOIN branches b ON b.id = h.branch_id
             LEFT JOIN customers c ON c.id = h.customer_id
             LEFT JOIN dtes d ON d.id = (
                 SELECT d2.id FROM dtes d2
                 WHERE d2.company_id = h.company_id
                   AND (d2.venta_id = h.id OR (h.codigo_generacion IS NOT NULL AND h.codigo_generacion != '' AND d2.codigo_generacion = h.codigo_generacion))
                 ORDER BY d2.id DESC LIMIT 1
             )
             WHERE ${conditions.join(' AND ')}
             ORDER BY h.fecha_emision DESC, h.id DESC
             LIMIT ?`,
            [...params, maxRows]
        );

        const data = rows.map(r => {
            const { codigoMsg, descripcionMsg } = parseRejectionInfo(r.respuesta_hacienda);
            const cleanEmail = r.customer_email && r.customer_email !== 'null' ? String(r.customer_email).trim() : '';
            const needsCustomerFix = codigoMsg === '009' || codigoMsg === '096' || /\b(nit|distrito|municipio|departamento|nrc)\b/i.test(descripcionMsg);
            return {
                id: r.id,
                branch_id: r.branch_id,
                branch_name: r.branch_name,
                fecha_emision: r.fecha_emision,
                hora_emision: r.hora_emision,
                tipo_documento: r.tipo_documento,
                numero_control: r.numero_control,
                codigo_generacion: r.codigo_generacion,
                total_pagar: Number(r.total_pagar) || 0,
                customer_id: r.customer_id,
                customer_name: r.customer_name,
                customer_email: cleanEmail || null,
                dte_status: r.dte_status,
                codigo_msg: codigoMsg,
                descripcion_msg: descripcionMsg,
                needs_customer_fix: needsCustomerFix
            };
        });

        res.json({ data, total: data.length, maxLimit: MAX_BATCH_REGENERATE_LIMIT });
    } catch (error) {
        console.error('[getBatchRegenerateCandidates] Error:', error);
        res.status(500).json({ message: 'Error al consultar DTEs rechazados elegibles', error: error.message });
    }
};

/**
 * Regenerates a batch of rejected/pending sales in-place (preserving sale & shift)
 * and queues email notifications for customers with configured email addresses.
 */
const batchRegenerateRejectedDTE = async (req, res) => {
    try {
        const {
            sale_ids,
            updateDateTime = true,
            notifyEmail = true,
            useCurrentCustomerState = false
        } = req.body || {};

        const requestedIds = Array.isArray(sale_ids)
            ? Array.from(new Set(sale_ids.map(v => Number(v)).filter(v => Number.isInteger(v) && v > 0)))
            : [];

        if (requestedIds.length === 0) {
            return res.status(400).json({ message: 'Debe seleccionar al menos una venta rechazada para regenerar' });
        }
        if (requestedIds.length > MAX_BATCH_REGENERATE_LIMIT) {
            return res.status(400).json({
                message: `El lote máximo permitido por operación es de ${MAX_BATCH_REGENERATE_LIMIT} documentos`
            });
        }

        const scopeConds = ['h.company_id = ?', 'h.id IN (?)'];
        const scopeParams = [req.company_id, requestedIds];
        if (req.user?.branch_id) {
            scopeConds.push('h.branch_id = ?');
            scopeParams.push(req.user.branch_id);
        }

        const [eligibleRows] = await pool.query(
            `SELECT h.id, h.estado, h.sello_recepcion, d.status AS dte_status
             FROM sales_headers h
             LEFT JOIN dtes d ON d.id = (
                 SELECT d2.id FROM dtes d2
                 WHERE d2.company_id = h.company_id
                   AND (d2.venta_id = h.id OR (h.codigo_generacion IS NOT NULL AND h.codigo_generacion != '' AND d2.codigo_generacion = h.codigo_generacion))
                 ORDER BY d2.id DESC LIMIT 1
             )
             WHERE ${scopeConds.join(' AND ')}
             ORDER BY h.id ASC`,
            scopeParams
        );

        const rowMap = new Map(eligibleRows.map(r => [Number(r.id), r]));
        let acceptedCount = 0;
        let failedCount = 0;
        let skippedCount = 0;
        let emailQueuedCount = 0;
        let noEmailCount = 0;
        const results = [];

        for (const saleId of requestedIds) {
            const meta = rowMap.get(saleId);
            if (!meta) {
                skippedCount += 1;
                results.push({ saleId, status: 'skipped', message: 'Venta no encontrada o sin acceso por sucursal' });
                continue;
            }
            if (['anulado', 'anulada', 'invalidado'].includes(String(meta.estado || '').toLowerCase())) {
                skippedCount += 1;
                results.push({ saleId, status: 'skipped', message: 'Venta anulada/invalidada' });
                continue;
            }
            if (String(meta.dte_status || '').toUpperCase() === 'ACCEPTED' || Boolean(meta.sello_recepcion)) {
                skippedCount += 1;
                results.push({ saleId, status: 'skipped', message: 'El DTE ya fue aceptado por Hacienda' });
                continue;
            }

            try {
                const outcome = await regenerateRejectedSaleInPlace({
                    pool,
                    dteService,
                    mailerService,
                    saleId,
                    companyId: req.company_id,
                    userId: req.user?.id || 1,
                    updateDateTime: Boolean(updateDateTime),
                    useCurrentCustomerState: Boolean(useCurrentCustomerState),
                    notifyEmail: Boolean(notifyEmail)
                });

                if (outcome.success) {
                    acceptedCount += 1;
                    if (outcome.emailQueued) emailQueuedCount += 1;
                    else if (!outcome.hasEmail) noEmailCount += 1;
                    results.push({
                        saleId,
                        status: 'accepted',
                        numeroControl: outcome.dteInfo?.numero_control || null,
                        codigoGeneracion: outcome.dteInfo?.codigo_generacion || null,
                        estadoMH: outcome.dteSummary?.estado_mh || 'PROCESADO',
                        emailQueued: outcome.emailQueued,
                        hasEmail: outcome.hasEmail,
                        recipientEmail: outcome.recipientEmail
                    });
                } else {
                    failedCount += 1;
                    results.push({
                        saleId,
                        status: 'rejected',
                        message: outcome.dteSummary?.descripcion_msg || outcome.error || 'Rechazado por Hacienda',
                        codigoMsg: outcome.dteSummary?.codigo_msg || null
                    });
                }
            } catch (err) {
                failedCount += 1;
                results.push({ saleId, status: 'error', message: err.message });
            }
        }

        res.json({
            success: acceptedCount > 0 || failedCount === 0,
            totalRequested: requestedIds.length,
            acceptedCount,
            failedCount,
            skippedCount,
            emailQueuedCount,
            noEmailCount,
            results
        });
    } catch (error) {
        console.error('[batchRegenerateRejectedDTE] Error:', error);
        res.status(500).json({ message: 'Error al regenerar DTEs en lote', error: error.message });
    }
};

module.exports = {
    getBatchRegenerateCandidates,
    batchRegenerateRejectedDTE
};
