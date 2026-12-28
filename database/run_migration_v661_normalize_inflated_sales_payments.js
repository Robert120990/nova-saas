const pool = require('../server/src/config/db');
const { normalizeSalePayments } = require('../server/src/utils/salesPayments.util');

/**
 * Migration v661:
 * Normalizes historical `sales_payments.monto` rows where tendered cash / vuelto
 * (or accidental barcode scans into Entregado, or duplicate payment rows) caused
 * SUM(sales_payments.monto) to exceed `sales_headers.total_pagar`.
 *
 * Safe, fast (set-based SQL + targeted multi-payment cleanup) & idempotent:
 * - Never touches `sales_headers`, `dtes`, `pos_shifts`, or `inventory_movements`.
 * - Only modifies `sales_payments` rows belonging to sales where SUM(monto) > total_pagar + 0.009.
 * - Preserves partial credit payments (< total_pagar) untouched.
 */
async function run() {
    const conn = await pool.getConnection();
    try {
        console.log('[v661] Auditing sales with SUM(sales_payments.monto) > sales_headers.total_pagar...');
        const [[beforeStats]] = await conn.query(`
            SELECT COUNT(*) AS inflated_sales,
                   ROUND(COALESCE(SUM(t.sum_pay - t.total_pagar), 0), 2) AS total_excess
            FROM (
                SELECT sh.id, sh.total_pagar, SUM(sp.monto) AS sum_pay
                FROM sales_headers sh
                JOIN sales_payments sp ON sp.sale_id = sh.id
                GROUP BY sh.id, sh.total_pagar
                HAVING SUM(sp.monto) > sh.total_pagar + 0.009
            ) t
        `);
        console.log(`[v661] Before fix: ${beforeStats.inflated_sales} inflated sales, total excess: $${Number(beforeStats.total_excess || 0).toFixed(2)}`);

        if (Number(beforeStats.inflated_sales) === 0) {
            console.log('[v661] Nothing to normalize. Already clean.');
            return;
        }

        // 1. Bulk-fix all single-payment inflated sales (handles ~99.9% in a single statement)
        await conn.beginTransaction();
        let singleUpdated = 0;
        let zeroDeleted = 0;
        try {
            const [delZero] = await conn.query(`
                DELETE sp FROM sales_payments sp
                JOIN (
                    SELECT sp2.sale_id
                    FROM sales_payments sp2
                    JOIN sales_headers sh ON sh.id = sp2.sale_id
                    WHERE COALESCE(sh.total_pagar, 0) <= 0
                    GROUP BY sp2.sale_id
                    HAVING SUM(sp2.monto) > 0.009
                ) t ON t.sale_id = sp.sale_id
            `);
            zeroDeleted = delZero.affectedRows || 0;

            const [updSingle] = await conn.query(`
                UPDATE sales_payments sp
                JOIN (
                    SELECT sp2.sale_id, ROUND(sh.total_pagar, 2) AS target_total
                    FROM sales_payments sp2
                    JOIN sales_headers sh ON sh.id = sp2.sale_id
                    WHERE sh.total_pagar > 0
                    GROUP BY sp2.sale_id, sh.total_pagar
                    HAVING COUNT(*) = 1 AND SUM(sp2.monto) > sh.total_pagar + 0.009
                ) t ON t.sale_id = sp.sale_id
                SET sp.monto = t.target_total
            `);
            singleUpdated = updSingle.affectedRows || 0;
            await conn.commit();
        } catch (err) {
            await conn.rollback();
            throw err;
        }
        console.log(`[v661] Bulk single-payment rows normalized: ${singleUpdated} (zero-total cleared: ${zeroDeleted})`);

        // 2. Fix any remaining multi-payment inflated sales using normalizeSalePayments
        const [multiSales] = await conn.query(`
            SELECT sh.id AS sale_id, sh.total_pagar
            FROM sales_headers sh
            JOIN sales_payments sp ON sp.sale_id = sh.id
            GROUP BY sh.id, sh.total_pagar
            HAVING SUM(sp.monto) > sh.total_pagar + 0.009
            ORDER BY sh.id ASC
        `);

        let multiUpdated = 0;
        let multiDeleted = 0;
        if (multiSales.length > 0) {
            await conn.beginTransaction();
            try {
                for (const s of multiSales) {
                    const [origRows] = await conn.query(
                        'SELECT id, sale_id, metodo_pago, monto, referencia FROM sales_payments WHERE sale_id = ? ORDER BY id ASC',
                        [s.sale_id]
                    );
                    const normalized = normalizeSalePayments(origRows, s.total_pagar);
                    await conn.query('DELETE FROM sales_payments WHERE sale_id = ?', [s.sale_id]);
                    multiDeleted += Math.max(0, origRows.length - normalized.length);
                    for (const p of normalized) {
                        await conn.query('INSERT INTO sales_payments SET ?', [{
                            sale_id: s.sale_id,
                            metodo_pago: p.metodo_pago,
                            monto: p.monto,
                            referencia: p.referencia
                        }]);
                    }
                    multiUpdated += normalized.length;
                }
                await conn.commit();
            } catch (err) {
                await conn.rollback();
                throw err;
            }
        }
        console.log(`[v661] Multi-payment sales normalized: ${multiSales.length} (rows kept: ${multiUpdated}, duplicates removed: ${multiDeleted})`);

        const [[afterStats]] = await conn.query(`
            SELECT COUNT(*) AS remaining
            FROM (
                SELECT sh.id
                FROM sales_headers sh
                JOIN sales_payments sp ON sp.sale_id = sh.id
                GROUP BY sh.id, sh.total_pagar
                HAVING SUM(sp.monto) > sh.total_pagar + 0.009
            ) t
        `);
        console.log(`[v661] After fix: remaining inflated sales = ${afterStats.remaining}`);
    } finally {
        conn.release();
    }
}

run()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('[v661] Migration failed:', err);
        process.exit(1);
    });
