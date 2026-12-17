const pool = require('../../config/db');
const { dteValidoExistsSql, dteLatestColSql } = require('../../services/dteQueryFilters');
const { reconcileGasCreditosWithSales } = require('../../services/gasCloseout/gasCreditoSaleLink.service');

/**
 * Fetches closeout credit rows enriched with dispatcher and linked DTE sale metadata.
 */
async function fetchEnrichedCloseoutCreditos(closeoutId) {
    const [rows] = await pool.query(`
        SELECT c.*,
               d.codigo as despachador_codigo,
               COALESCE(NULLIF(cd.nombre, ''), d.descripcion, '') as despachador_descripcion,
               ${dteLatestColSql('sh', 'numero_control')} as linked_numero_control,
               sh.fecha_emision as linked_sale_fecha,
               sh.total_pagar as linked_sale_total,
               sh.estado as linked_sale_estado,
               COALESCE(sh.payment_condition, sh.condicion_operacion, 1) as linked_sale_payment_condition
        FROM gas_station_closeout_creditos c
        LEFT JOIN gas_station_despachadores d ON c.despachador_id = d.id
        LEFT JOIN gas_station_closeout_despachadores cd ON cd.closeout_id = c.closeout_id AND cd.despachador_id = c.despachador_id
        LEFT JOIN sales_headers sh ON sh.id = c.sale_id
        WHERE c.closeout_id = ?
        ORDER BY c.id ASC
    `, [closeoutId]);
    return rows;
}

/**
 * Lists valid credit sales eligible for manual linking to a closeout credit row.
 */
exports.getLinkableCreditSales = async (req, res) => {
    try {
        const { id } = req.params;
        const { customer_id, search = '', date, include_contado = '1' } = req.query;
        const includeContado = include_contado !== '0' && include_contado !== 'false';

        const [closeouts] = await pool.query(
            'SELECT branch_id, fecha_turno FROM gas_station_closeouts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (closeouts.length === 0) {
            return res.status(404).json({ message: 'Cierre no encontrado' });
        }
        const closeout = closeouts[0];
        const effectiveBranchId = closeout.branch_id || req.user?.branch_id;

        const conditions = [
            'h.company_id = ?',
            'h.branch_id = ?',
            "h.estado != 'ANULADO'",
            "h.tipo_documento != '00'",
            dteValidoExistsSql('h')
        ];
        if (!includeContado) {
            conditions.push('(h.payment_condition = 2 OR h.condicion_operacion = 2)');
        }
        const params = [req.company_id, effectiveBranchId];

        if (customer_id) {
            conditions.push('h.customer_id = ?');
            params.push(customer_id);
        }

        if (date) {
            conditions.push('DATE(h.fecha_emision) = ?');
            params.push(String(date).slice(0, 10));
        }

        if (search && String(search).trim()) {
            const term = `%${String(search).trim()}%`;
            conditions.push(`(
                COALESCE(${dteLatestColSql('h', 'numero_control')}, '') LIKE ?
                OR CAST(h.id AS CHAR) LIKE ?
                OR CAST(h.total_pagar AS CHAR) LIKE ?
                OR EXISTS (SELECT 1 FROM sales_items si_s WHERE si_s.sale_id = h.id AND si_s.descripcion LIKE ?)
            )`);
            params.push(term, term, term, term);
        }

        const turnoDateYmd = closeout.fecha_turno
            ? (closeout.fecha_turno instanceof Date
                ? `${closeout.fecha_turno.getFullYear()}-${String(closeout.fecha_turno.getMonth() + 1).padStart(2, '0')}-${String(closeout.fecha_turno.getDate()).padStart(2, '0')}`
                : String(closeout.fecha_turno).slice(0, 10))
            : null;
        const orderSql = turnoDateYmd
            ? `ORDER BY CASE WHEN DATE(h.fecha_emision) = ? THEN 0 ELSE 1 END ASC, CASE WHEN (h.payment_condition = 2 OR h.condicion_operacion = 2) THEN 0 ELSE 1 END ASC, ABS(DATEDIFF(DATE(h.fecha_emision), ?)) ASC, h.id DESC`
            : `ORDER BY CASE WHEN (h.payment_condition = 2 OR h.condicion_operacion = 2) THEN 0 ELSE 1 END ASC, h.fecha_emision DESC, h.id DESC`;
        const orderParams = turnoDateYmd ? [turnoDateYmd, turnoDateYmd] : [];

        const [rows] = await pool.query(`
            SELECT
                h.id,
                h.fecha_emision,
                h.tipo_documento,
                COALESCE(h.payment_condition, h.condicion_operacion, 1) AS payment_condition,
                COALESCE(h.condicion_operacion, h.payment_condition, 1) AS condicion_operacion,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) AS numero_control,
                h.total_pagar,
                h.customer_id,
                c.nombre AS customer_name,
                GROUP_CONCAT(DISTINCT i.descripcion SEPARATOR ' | ') AS productos,
                ROUND(COALESCE(SUM(i.cantidad), 0), 4) AS total_cantidad,
                (SELECT COUNT(*) FROM gas_station_closeout_creditos gcc WHERE gcc.sale_id = h.id) AS linked_vales_count
            FROM sales_headers h
            LEFT JOIN customers c ON c.id = h.customer_id
            LEFT JOIN sales_items i ON i.sale_id = h.id
            WHERE ${conditions.join(' AND ')}
            GROUP BY h.id, h.fecha_emision, h.tipo_documento, h.payment_condition, h.condicion_operacion, h.total_pagar, h.customer_id, c.nombre
            ${orderSql}
            LIMIT 60
        `, [...params, ...orderParams]);

        res.json({ data: rows, fecha_turno: closeout.fecha_turno });
    } catch (error) {
        console.error('Error getLinkableCreditSales:', error);
        res.status(500).json({ message: 'Error al consultar DTEs al crédito disponibles' });
    }
};

/**
 * Manually links a closeout credit row to a valid credit DTE sale.
 */
exports.linkCreditoToSale = async (req, res) => {
    try {
        const { id, creditoId } = req.params;
        const { sale_id, credito_ids } = req.body || {};

        if (!sale_id) {
            return res.status(400).json({ message: 'Debe seleccionar el DTE a vincular' });
        }

        const requestedIds = Array.isArray(credito_ids) && credito_ids.length > 0
            ? Array.from(new Set(credito_ids.map(v => Number(v)).filter(v => Number.isInteger(v) && v > 0)))
            : [Number(creditoId)].filter(v => Number.isInteger(v) && v > 0);

        if (requestedIds.length === 0) {
            return res.status(400).json({ message: 'Debe especificar al menos un crédito válido para vincular' });
        }

        const [closeouts] = await pool.query(
            'SELECT id, estado, branch_id FROM gas_station_closeouts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (closeouts.length === 0) {
            return res.status(404).json({ message: 'Cierre no encontrado' });
        }
        const closeout = closeouts[0];
        if (closeout.estado === 'cerrado') {
            return res.status(400).json({ message: 'El cierre está cerrado. Reábralo para modificar vínculos.' });
        }
        if (req.user?.branch_id && closeout.branch_id != req.user.branch_id) {
            return res.status(404).json({ message: 'Cierre no encontrado' });
        }

        const [creditRows] = await pool.query(
            'SELECT * FROM gas_station_closeout_creditos WHERE id IN (?) AND closeout_id = ?',
            [requestedIds, id]
        );
        if (creditRows.length !== requestedIds.length) {
            return res.status(404).json({ message: 'Uno o más créditos del cierre no fueron encontrados' });
        }

        const alreadyLinked = creditRows.filter(r => Boolean(r.sale_id));
        if (alreadyLinked.length > 0 && requestedIds.length > 1) {
            return res.status(400).json({
                message: 'Uno o más vales seleccionados ya están vinculados a otro DTE.'
            });
        }
        const credito = creditRows.find(r => Number(r.id) === Number(creditoId)) || creditRows[0];

        const [payments] = await pool.query(
            'SELECT COALESCE(SUM(monto), 0) AS total_abonado FROM customer_payments WHERE sale_id = ?',
            [sale_id]
        );
        const totalAbonado = Number(payments[0]?.total_abonado) || 0;
        if (totalAbonado > 0.001) {
            return res.status(400).json({
                message: `No se puede vincular este DTE porque ya tiene abonos directos registrados por $${totalAbonado.toFixed(2)} en CxC.`
            });
        }

        const [sales] = await pool.query(
            `SELECT h.id, h.company_id, h.branch_id, h.customer_id,
                    COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) AS numero_control
             FROM sales_headers h
             WHERE h.id = ?
               AND h.company_id = ?
               AND h.branch_id = ?
               AND h.estado != 'ANULADO'
               AND h.tipo_documento != '00'
               AND ${dteValidoExistsSql('h')}
             LIMIT 1`,
            [sale_id, req.company_id, closeout.branch_id]
        );
        if (sales.length === 0) {
            return res.status(404).json({ message: 'El DTE seleccionado no es válido para esta sucursal' });
        }
        const sale = sales[0];

        const mismatch = creditRows.some(
            c => c.cliente_id && sale.customer_id && Number(c.cliente_id) !== Number(sale.customer_id)
        );
        if (mismatch) {
            return res.status(400).json({
                message: 'El DTE seleccionado pertenece a un cliente diferente al crédito del cierre'
            });
        }

        const linkedRule = requestedIds.length > 1 ? 'manual_ui_multi' : 'manual_ui';
        await pool.query(
            `UPDATE gas_station_closeout_creditos
             SET sale_id = ?, linked_at = NOW(), linked_by = 'manual', linked_rule = ?
             WHERE id IN (?) AND closeout_id = ?`,
            [sale.id, linkedRule, requestedIds, id]
        );

        const updatedRows = await fetchEnrichedCloseoutCreditos(id);
        const updatedRow = updatedRows.find(r => Number(r.id) === Number(credito.id)) || null;
        res.json({
            message: requestedIds.length > 1
                ? `${requestedIds.length} vales vinculados correctamente a ${sale.numero_control}`
                : `Crédito vinculado correctamente a ${sale.numero_control}`,
            linkedCount: requestedIds.length,
            credito: updatedRow,
            creditos: updatedRows
        });
    } catch (error) {
        console.error('Error linkCreditoToSale:', error);
        res.status(500).json({ message: 'Error al vincular crédito con DTE' });
    }
};

/**
 * Unlinks a closeout credit row from its associated DTE sale.
 */
exports.unlinkCreditoFromSale = async (req, res) => {
    try {
        const { id, creditoId } = req.params;
        const unlinkGroup = req.query.group === '1' || req.query.group === 'true' || req.body?.unlink_group === true;

        const [closeouts] = await pool.query(
            'SELECT id, estado, branch_id FROM gas_station_closeouts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (closeouts.length === 0) {
            return res.status(404).json({ message: 'Cierre no encontrado' });
        }
        const closeout = closeouts[0];
        if (closeout.estado === 'cerrado') {
            return res.status(400).json({ message: 'El cierre está cerrado. Reábralo para modificar vínculos.' });
        }
        if (req.user?.branch_id && closeout.branch_id != req.user.branch_id) {
            return res.status(404).json({ message: 'Cierre no encontrado' });
        }

        const [targetRows] = await pool.query(
            'SELECT id, sale_id FROM gas_station_closeout_creditos WHERE id = ? AND closeout_id = ?',
            [creditoId, id]
        );
        if (targetRows.length === 0) {
            return res.status(404).json({ message: 'Crédito de cierre no encontrado' });
        }

        const targetSaleId = targetRows[0].sale_id;
        let result;
        if (unlinkGroup && targetSaleId) {
            [result] = await pool.query(
                `UPDATE gas_station_closeout_creditos
                 SET sale_id = NULL, linked_at = NULL, linked_by = NULL, linked_rule = NULL
                 WHERE closeout_id = ? AND sale_id = ?`,
                [id, targetSaleId]
            );
        } else {
            [result] = await pool.query(
                `UPDATE gas_station_closeout_creditos
                 SET sale_id = NULL, linked_at = NULL, linked_by = NULL, linked_rule = NULL
                 WHERE id = ? AND closeout_id = ?`,
                [creditoId, id]
            );
        }

        const updatedRows = await fetchEnrichedCloseoutCreditos(id);
        const updatedRow = updatedRows.find(r => Number(r.id) === Number(creditoId)) || null;
        res.json({
            message: result.affectedRows > 1
                ? `${result.affectedRows} vales desvinculados del DTE correctamente`
                : 'Vínculo con DTE eliminado correctamente',
            unlinkedCount: result.affectedRows || 0,
            credito: updatedRow,
            creditos: updatedRows
        });
    } catch (error) {
        console.error('Error unlinkCreditoFromSale:', error);
        res.status(500).json({ message: 'Error al desvincular crédito de DTE' });
    }
};

/**
 * Runs or previews automatic reconciliation between closeout credit vouchers and credit DTEs.
 */
exports.reconcileGasCreditos = async (req, res) => {
    try {
        const dryRun = req.query.dry_run === '1' || req.query.dry_run === 'true' || req.body?.dry_run === true;
        const branchId = req.body?.branch_id || req.query.branch_id || req.user?.branch_id || null;
        const customerId = req.body?.customer_id || req.query.customer_id || null;
        const startDate = req.body?.start_date || req.query.start_date || null;
        const endDate = req.body?.end_date || req.query.end_date || null;

        const summary = await reconcileGasCreditosWithSales({
            companyId: req.company_id,
            branchId: branchId ? Number(branchId) : null,
            customerId: customerId ? Number(customerId) : null,
            startDate: startDate || null,
            endDate: endDate || null,
            dryRun,
            linkedBy: 'auto_backfill'
        });

        res.json(summary);
    } catch (error) {
        console.error('Error reconcileGasCreditos:', error);
        res.status(500).json({ message: 'Error al conciliar créditos de cierre con DTEs', error: error.message });
    }
};

exports.fetchEnrichedCloseoutCreditos = fetchEnrichedCloseoutCreditos;
