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
               sh.estado as linked_sale_estado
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
        const { customer_id, search = '', date } = req.query;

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
            '(h.payment_condition = 2 OR h.condicion_operacion = 2)',
            "h.estado != 'ANULADO'",
            "h.tipo_documento != '00'",
            dteValidoExistsSql('h')
        ];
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
            conditions.push(`(COALESCE(${dteLatestColSql('h', 'numero_control')}, '') LIKE ? OR CAST(h.id AS CHAR) LIKE ?)`);
            params.push(term, term);
        }

        const [rows] = await pool.query(`
            SELECT
                h.id,
                h.fecha_emision,
                h.tipo_documento,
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
            GROUP BY h.id, h.fecha_emision, h.tipo_documento, h.total_pagar, h.customer_id, c.nombre
            ORDER BY h.fecha_emision DESC, h.id DESC
            LIMIT 40
        `, params);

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
        const { sale_id } = req.body || {};

        if (!sale_id) {
            return res.status(400).json({ message: 'Debe seleccionar el DTE a vincular' });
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
            'SELECT * FROM gas_station_closeout_creditos WHERE id = ? AND closeout_id = ?',
            [creditoId, id]
        );
        if (creditRows.length === 0) {
            return res.status(404).json({ message: 'Crédito de cierre no encontrado' });
        }
        const credito = creditRows[0];

        const [payments] = await pool.query(
            'SELECT COALESCE(SUM(monto), 0) AS total_abonado FROM customer_payments WHERE gas_credito_id = ?',
            [creditoId]
        );
        const totalAbonado = Number(payments[0]?.total_abonado) || 0;
        if (totalAbonado > 0.001) {
            return res.status(400).json({
                message: `No se puede vincular este crédito porque ya tiene abonos registrados por $${totalAbonado.toFixed(2)} en CxC.`
            });
        }

        const [sales] = await pool.query(
            `SELECT h.id, h.company_id, h.branch_id, h.customer_id,
                    COALESCE(${dteLatestColSql('h', 'numero_control')}, CONCAT('VTA-', h.id)) AS numero_control
             FROM sales_headers h
             WHERE h.id = ?
               AND h.company_id = ?
               AND h.branch_id = ?
               AND (h.payment_condition = 2 OR h.condicion_operacion = 2)
               AND h.estado != 'ANULADO'
               AND h.tipo_documento != '00'
               AND ${dteValidoExistsSql('h')}
             LIMIT 1`,
            [sale_id, req.company_id, closeout.branch_id]
        );
        if (sales.length === 0) {
            return res.status(404).json({ message: 'El DTE al crédito seleccionado no es válido para esta sucursal' });
        }
        const sale = sales[0];

        if (credito.cliente_id && sale.customer_id && Number(credito.cliente_id) !== Number(sale.customer_id)) {
            return res.status(400).json({
                message: 'El DTE seleccionado pertenece a un cliente diferente al crédito del cierre'
            });
        }

        await pool.query(
            `UPDATE gas_station_closeout_creditos
             SET sale_id = ?, linked_at = NOW(), linked_by = 'manual', linked_rule = 'manual_ui'
             WHERE id = ? AND closeout_id = ?`,
            [sale.id, creditoId, id]
        );

        const updatedRows = await fetchEnrichedCloseoutCreditos(id);
        const updatedRow = updatedRows.find(r => Number(r.id) === Number(creditoId)) || null;
        res.json({
            message: `Crédito vinculado correctamente a ${sale.numero_control}`,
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

        const [result] = await pool.query(
            `UPDATE gas_station_closeout_creditos
             SET sale_id = NULL, linked_at = NULL, linked_by = NULL, linked_rule = NULL
             WHERE id = ? AND closeout_id = ?`,
            [creditoId, id]
        );
        if (!result.affectedRows) {
            return res.status(404).json({ message: 'Crédito de cierre no encontrado' });
        }

        const updatedRows = await fetchEnrichedCloseoutCreditos(id);
        const updatedRow = updatedRows.find(r => Number(r.id) === Number(creditoId)) || null;
        res.json({
            message: 'Vínculo con DTE eliminado correctamente',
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
