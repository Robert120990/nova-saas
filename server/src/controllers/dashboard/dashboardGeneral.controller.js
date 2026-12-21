const pool = require('../../config/db');
const { getOrSetDashboard } = require('../../services/dashboardCache.service');
const { ncSignSql } = require('../../services/dteQueryFilters');

/**
 * Global statistics for General Dashboard
 */
const getStats = async (req, res) => {
    try {
        const companyId = req.company_id || req.user?.company_id;
        if (!companyId) {
            return res.json({ summary: {}, recentActivity: [], branches: [] });
        }

        const force = req.query?.force === 'true';
        const cacheKey = `dashboard:general:${companyId}`;

        const data = await getOrSetDashboard(cacheKey, async () => {
            const summary = {
                totalPurchases: 0,
                totalSales: 0,
                todaySales: 0,
                products: 0,
                providers: 0,
                customers: 0,
                monthlySales: 0,
                totalCashInHand: 0,
                activeShiftsCount: 0,
                todaySalesByBranch: [],
                monthlySalesByBranch: [],
                cashInHandByBranch: []
            };

            const [
                pStatsRes,
                bStatsRes,
                prodRes,
                provRes,
                custRes,
                rPurchasesRes,
                rSalesRes,
                rExpensesRes,
                mSalesRes,
                monthlyItemsAggRes,
                activeShiftsRes
            ] = await Promise.all([
                // 1. Total Purchases
                pool.query(`
                    SELECT COALESCE(SUM(monto_total), 0) as total
                    FROM purchase_headers
                    WHERE company_id = ? AND status != 'ANULADO'
                `, [companyId]).catch(e => { console.error('PSTATS ERR', e); return [[]]; }),

                // 2. Monthly and Today Sales by Branch (uses idx_sales_company_created_at)
                pool.query(`
                    SELECT sh.branch_id, b.nombre as branch_name,
                        COALESCE(SUM(sh.total_pagar * ${ncSignSql('sh')}), 0) as monthly,
                        COALESCE(SUM(CASE WHEN sh.created_at >= CURDATE() 
                                           AND sh.created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY) 
                                     THEN sh.total_pagar * ${ncSignSql('sh')} ELSE 0 END), 0) as today
                    FROM sales_headers sh FORCE INDEX (idx_sales_company_created_at)
                    JOIN branches b ON sh.branch_id = b.id
                    LEFT JOIN (
                        SELECT DISTINCT venta_id
                        FROM dtes
                        WHERE company_id = ? AND status = 'INVALIDADO' AND venta_id IS NOT NULL
                    ) d_inv ON d_inv.venta_id = sh.id
                    WHERE sh.company_id = ?
                      AND sh.created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01 00:00:00')
                      AND sh.created_at < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01 00:00:00'), INTERVAL 1 MONTH)
                      AND sh.estado NOT IN ('anulado', 'ANULADO')
                      AND COALESCE(sh.tipo_documento, '') NOT IN ('04', '07')
                      AND d_inv.venta_id IS NULL
                    GROUP BY sh.branch_id, b.nombre
                `, [companyId, companyId]).catch(e => { console.error('BSTATS ERR', e); return [[]]; }),

                // 3. Products Count
                pool.query('SELECT COUNT(*) as c FROM products WHERE company_id = ?', [companyId])
                    .catch(e => { console.error('COUNT PROD ERR', e); return [[]]; }),

                // 4. Providers Count
                pool.query('SELECT COUNT(*) as c FROM providers WHERE company_id = ?', [companyId])
                    .catch(e => { console.error('COUNT PROV ERR', e); return [[]]; }),

                // 5. Customers Count
                pool.query('SELECT COUNT(*) as c FROM customers WHERE company_id = ?', [companyId])
                    .catch(e => { console.error('COUNT CUST ERR', e); return [[]]; }),

                // 6. Recent Purchases
                pool.query(`
                    SELECT ph.id, COALESCE(ph.numero_documento, CAST(ph.id AS CHAR)) as numero_documento, 
                           ph.fecha as date, ph.monto_total as amount, ph.status,
                           COALESCE(p.nombre, 'Proveedor') as entity, 'PURCHASE' as type
                    FROM purchase_headers ph
                    LEFT JOIN providers p ON ph.provider_id = p.id
                    WHERE ph.company_id = ?
                    ORDER BY ph.fecha DESC, ph.id DESC LIMIT 5
                `, [companyId]).catch(e => { console.error('RPURCHASES ERR', e); return [[]]; }),

                // 7. Recent Sales (uses backward index scan on idx_sales_company_created_at)
                pool.query(`
                    SELECT sh.id, CAST(sh.id AS CHAR) as numero_documento, 
                           sh.created_at as date, sh.total_pagar as amount, sh.estado as status,
                           COALESCE(c.nombre, sh.cliente_nombre, 'Consumidor Final') as entity, 'SALE' as type
                    FROM sales_headers sh
                    LEFT JOIN customers c ON sh.customer_id = c.id
                    LEFT JOIN dtes d_inv ON d_inv.company_id = sh.company_id AND d_inv.venta_id = sh.id AND d_inv.status = 'INVALIDADO'
                    WHERE sh.company_id = ?
                      AND d_inv.id IS NULL
                    ORDER BY sh.created_at DESC, sh.id DESC LIMIT 5
                `, [companyId]).catch(e => { console.error('RSALES ERR', e); return [[]]; }),

                // 8. Recent Expenses
                pool.query(`
                    SELECT eh.id, COALESCE(eh.numero_documento, CAST(eh.id AS CHAR)) as numero_documento, 
                           eh.fecha as date, eh.monto_total as amount, eh.status,
                           COALESCE(p.nombre, 'Proveedor') as entity, 'EXPENSE' as type
                    FROM expense_headers eh
                    LEFT JOIN providers p ON eh.provider_id = p.id
                    WHERE eh.company_id = ?
                    ORDER BY eh.fecha DESC, eh.id DESC LIMIT 5
                `, [companyId]).catch(e => { console.error('REXPENSES ERR', e); return [[]]; }),

                // 9. Company Branches (merged in JS with monthly totals from bStatsRes to avoid scanning sales_headers again)
                pool.query(`
                    SELECT id as branch_id, nombre as branch_name, ambiente
                    FROM branches
                    WHERE company_id = ?
                `, [companyId]).catch(e => { console.error('MSALES ERR', e); return [[]]; }),

                // 10. Single-pass Monthly Items Aggregation (replaces 3 separate sales_items scans: topProducts, branchQuantities, categorySales)
                pool.query(`
                    SELECT
                        sh.branch_id,
                        p.id as product_id,
                        p.nombre as product_name,
                        COALESCE(pc.name, 'Sin Categoría') as category,
                        SUM(si.cantidad * ${ncSignSql('sh')}) as total_qty,
                        SUM(si.cantidad * si.precio_unitario * ${ncSignSql('sh')}) as total_amount
                    FROM sales_headers sh FORCE INDEX (idx_sales_company_created_at)
                    JOIN sales_items si ON si.sale_id = sh.id
                    LEFT JOIN products p ON si.product_id = p.id
                    LEFT JOIN product_categories pc ON p.category_id = pc.id
                    LEFT JOIN (
                        SELECT DISTINCT venta_id
                        FROM dtes
                        WHERE company_id = ? AND status = 'INVALIDADO' AND venta_id IS NOT NULL
                    ) d_inv ON d_inv.venta_id = sh.id
                    WHERE sh.company_id = ?
                      AND sh.created_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01 00:00:00')
                      AND sh.created_at < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01 00:00:00'), INTERVAL 1 MONTH)
                      AND sh.estado NOT IN ('anulado', 'ANULADO')
                      AND COALESCE(sh.tipo_documento, '') NOT IN ('04', '07')
                      AND d_inv.venta_id IS NULL
                    GROUP BY sh.branch_id, p.id, p.nombre, pc.name
                `, [companyId, companyId]).catch(e => { console.error('MONTHLY ITEMS AGG ERR', e); return [[]]; }),

                // 11. Active Shifts (two-step grouped aggregation instead of nested correlated subqueries)
                (async () => {
                    const [openShifts] = await pool.query(`
                        SELECT
                            s.id,
                            s.shift_number,
                            sel.nombre as seller_name,
                            p.nombre as pos_name,
                            s.branch_id,
                            b.nombre as branch_name,
                            s.opening_balance,
                            s.start_time
                        FROM pos_shifts s
                        JOIN sellers sel ON s.seller_id = sel.id
                        JOIN points_of_sale p ON s.pos_id = p.id
                        JOIN branches b ON s.branch_id = b.id
                        WHERE s.company_id = ? AND s.status = 'open'
                    `, [companyId]);

                    if (openShifts.length === 0) return [[]];

                    const shiftIds = openShifts.map((s) => s.id);
                    const [[cashSalesRows], [incomesRows], [expensesRows]] = await Promise.all([
                        pool.query(`
                            SELECT
                                per_sale.shift_id,
                                COALESCE(SUM(GREATEST(0, COALESCE(per_sale.total_pagar, 0) - per_sale.non_cash)), 0) AS cash_sales
                            FROM (
                                SELECT
                                    h.shift_id,
                                    h.id,
                                    h.total_pagar,
                                    COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) AS non_cash,
                                    MAX(CASE WHEN p.metodo_pago = '01' THEN 1 ELSE 0 END) AS has_cash
                                FROM sales_headers h
                                JOIN sales_payments p ON p.sale_id = h.id
                                LEFT JOIN dtes d_inv
                                    ON d_inv.company_id = h.company_id
                                   AND d_inv.venta_id = h.id
                                   AND d_inv.status = 'INVALIDADO'
                                WHERE h.company_id = ?
                                  AND h.shift_id IN (?)
                                  AND h.estado != 'anulado'
                                  AND d_inv.id IS NULL
                                GROUP BY h.shift_id, h.id, h.total_pagar
                                HAVING has_cash = 1
                            ) per_sale
                            GROUP BY per_sale.shift_id
                        `, [companyId, shiftIds]),
                        pool.query(`
                            SELECT shift_id, COALESCE(SUM(amount), 0) AS cash_incomes
                            FROM pos_shift_incomes
                            WHERE shift_id IN (?) AND (payment_method = '01' OR payment_method IS NULL)
                            GROUP BY shift_id
                        `, [shiftIds]),
                        pool.query(`
                            SELECT shift_id, COALESCE(SUM(amount), 0) AS cash_expenses
                            FROM pos_shift_expenses
                            WHERE shift_id IN (?)
                            GROUP BY shift_id
                        `, [shiftIds])
                    ]);

                    const cashSalesMap = new Map(cashSalesRows.map((r) => [r.shift_id, parseFloat(r.cash_sales || 0)]));
                    const incomesMap = new Map(incomesRows.map((r) => [r.shift_id, parseFloat(r.cash_incomes || 0)]));
                    const expensesMap = new Map(expensesRows.map((r) => [r.shift_id, parseFloat(r.cash_expenses || 0)]));

                    return [openShifts.map((s) => ({
                        ...s,
                        cash_sales: cashSalesMap.get(s.id) || 0,
                        cash_incomes: incomesMap.get(s.id) || 0,
                        cash_expenses: expensesMap.get(s.id) || 0
                    }))];
                })().catch(e => { console.error('SHIFTS QUERY ERR', e); return [[]]; })
            ]);

            // Assign Summary Values (derived from bStatsRes without redundant full-table scan)
            const bStatsRows = bStatsRes[0] || [];
            const monthlyByBranchMap = {};
            summary.totalPurchases = parseFloat(pStatsRes[0]?.[0]?.total || 0);
            summary.monthlySales = bStatsRows.reduce((acc, r) => {
                const m = parseFloat(r.monthly || 0);
                monthlyByBranchMap[r.branch_id] = m;
                return acc + m;
            }, 0);
            summary.todaySales = bStatsRows.reduce((acc, r) => acc + parseFloat(r.today || 0), 0);

            summary.todaySalesByBranch = bStatsRows.map(r => ({
                branch_id: r.branch_id,
                branch_name: r.branch_name,
                total: parseFloat(r.today || 0)
            }));
            summary.monthlySalesByBranch = bStatsRows.map(r => ({
                branch_id: r.branch_id,
                branch_name: r.branch_name,
                total: parseFloat(r.monthly || 0)
            }));

            summary.products = prodRes[0]?.[0]?.c || 0;
            summary.providers = provRes[0]?.[0]?.c || 0;
            summary.customers = custRes[0]?.[0]?.c || 0;

            const recentActivity = [
                ...(rPurchasesRes[0] || []),
                ...(rSalesRes[0] || []),
                ...(rExpensesRes[0] || [])
            ]
                .sort((a, b) => new Date(b.date) - new Date(a.date))
                .slice(0, 10);

            // Derive topProducts, branchQuantities, and salesByCategory from the single-pass monthly items aggregation
            const monthlyItemsRows = monthlyItemsAggRes[0] || [];
            const topByBranch = {};
            const branchQtyMap = {};
            const catTotalsMap = {};

            for (const row of monthlyItemsRows) {
                const qty = parseFloat(row.total_qty || 0);
                const amount = parseFloat(row.total_amount || 0);
                const branchKey = row.branch_id;
                branchQtyMap[branchKey] = (branchQtyMap[branchKey] || 0) + qty;

                const catKey = row.category || 'Sin Categoría';
                catTotalsMap[catKey] = (catTotalsMap[catKey] || 0) + amount;

                if (row.product_id != null && row.product_name) {
                    if (!topByBranch[branchKey]) topByBranch[branchKey] = [];
                    topByBranch[branchKey].push({
                        branch_id: branchKey,
                        product_name: row.product_name,
                        total_qty: qty
                    });
                }
            }

            for (const branchKey of Object.keys(topByBranch)) {
                topByBranch[branchKey].sort((a, b) => b.total_qty - a.total_qty);
                topByBranch[branchKey] = topByBranch[branchKey].slice(0, 3);
            }

            const branches = (mSalesRes[0] || []).map(ms => ({
                id: ms.branch_id,
                name: ms.branch_name,
                ambiente: ms.ambiente,
                monthlyTotal: monthlyByBranchMap[ms.branch_id] || 0,
                totalQty: branchQtyMap[ms.branch_id] || 0,
                topProducts: topByBranch[ms.branch_id] || [],
                status: 'Online'
            }));

            const activeShifts = (activeShiftsRes[0] || []).map(s => ({
                id: s.id,
                shift_number: s.shift_number,
                seller_name: s.seller_name,
                pos_name: s.pos_name,
                branch_id: s.branch_id,
                branch_name: s.branch_name,
                start_time: s.start_time,
                expected_cash: parseFloat(s.opening_balance || 0) + parseFloat(s.cash_sales || 0) + parseFloat(s.cash_incomes || 0) - parseFloat(s.cash_expenses || 0)
            }));

            summary.totalCashInHand = activeShifts.reduce((acc, s) => acc + s.expected_cash, 0);
            summary.activeShiftsCount = activeShifts.length;

            const cashByBranch = {};
            activeShifts.forEach(s => {
                if (!cashByBranch[s.branch_id]) cashByBranch[s.branch_id] = { branch_id: s.branch_id, branch_name: s.branch_name, total: 0 };
                cashByBranch[s.branch_id].total += s.expected_cash;
            });
            summary.cashInHandByBranch = Object.values(cashByBranch).map(b => ({ ...b, total: parseFloat(b.total || 0) }));

            // Process Category Sales (top 10)
            const catRows = Object.entries(catTotalsMap)
                .map(([category, total]) => ({ category, total }))
                .sort((a, b) => b.total - a.total)
                .slice(0, 10);
            const grandTotal = catRows.reduce((s, r) => s + parseFloat(r.total || 0), 0);
            const salesByCategory = catRows.map(r => ({
                category: r.category,
                total: parseFloat(r.total || 0),
                pct: grandTotal > 0 ? ((r.total / grandTotal) * 100).toFixed(1) : '0'
            }));

            return {
                summary,
                recentActivity,
                branches,
                activeShifts,
                salesByCategory
            };
        }, 45, force);

        return res.json(data);
    } catch (error) {
        console.error('CRITICAL DASHBOARD ERROR:', error);
        return res.status(500).json({ 
            message: 'Error al obtener estadísticas del dashboard',
            error: error.message 
        });
    }
};

/**
 * Filtered Category Sales
 */
const getCategorySales = async (req, res) => {
    try {
        const { start_date, end_date, branch_id, force } = req.query;
        const companyId = req.company_id || req.user?.company_id;
        if (!companyId) {
            return res.json([]);
        }

        const isForce = force === 'true';
        const cacheKey = `dashboard:category-sales:${companyId}:${branch_id || 'all'}:${start_date || ''}:${end_date || ''}`;

        const data = await getOrSetDashboard(cacheKey, async () => {
            let sql = `SELECT COALESCE(pc.name, 'Sin Categoría') as category,
                              SUM(si.cantidad * si.precio_unitario) as total
                       FROM sales_headers sh
                       JOIN sales_items si ON si.sale_id = sh.id
                       LEFT JOIN products p ON si.product_id = p.id
                       LEFT JOIN product_categories pc ON p.category_id = pc.id
                       LEFT JOIN (
                           SELECT DISTINCT venta_id
                           FROM dtes
                           WHERE company_id = ? AND status = 'INVALIDADO' AND venta_id IS NOT NULL
                       ) d_inv ON d_inv.venta_id = sh.id
                       WHERE sh.company_id = ?
                         AND sh.estado NOT IN ('anulado', 'ANULADO')
                         AND d_inv.venta_id IS NULL`;
            const params = [companyId, companyId];

            if (start_date) { sql += ' AND sh.created_at >= ?'; params.push(start_date); }
            if (end_date) { sql += ' AND sh.created_at <= ?'; params.push(end_date + ' 23:59:59'); }
            if (branch_id) { sql += ' AND sh.branch_id = ?'; params.push(branch_id); }

            sql += ' GROUP BY pc.name ORDER BY total DESC LIMIT 10';

            const [rows] = await pool.query(sql, params);
            const grandTotal = rows.reduce((s, r) => s + parseFloat(r.total || 0), 0);
            return rows.map(r => ({
                category: r.category,
                total: parseFloat(r.total || 0),
                pct: grandTotal > 0 ? ((r.total / grandTotal) * 100).toFixed(1) : '0'
            }));
        }, 45, isForce);

        return res.json(data);
    } catch (e) { 
        return res.status(500).json({ message: e.message }); 
    }
};

module.exports = {
    getStats,
    getCategorySales
};
