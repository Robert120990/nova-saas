const pool = require('../../config/db');
const { dteValidoExistsSql, dteLatestColSql } = require('../dteQueryFilters');

/**
 * Normalizes product descriptions for fuel/lubricant comparison across POS and closeouts.
 */
function normalizeFuelName(str) {
    return String(str || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

/**
 * Normalizes dates (YYYY-MM-DD) safely across Date objects and ISO strings.
 */
function toYmd(val) {
    if (!val) return '';
    if (typeof val === 'string') return val.slice(0, 10);
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
        return val.toISOString().slice(0, 10);
    }
    return String(val).slice(0, 10);
}

/**
 * Returns true if the sale represents an opening/carried-over balance rather than fuel dispatch.
 */
function isOpeningBalanceSale(sale) {
    if (!sale) return false;
    if (String(sale.tipo_documento || '').trim() === '00') return true;
    const obs = String(sale.observaciones || '').toUpperCase();
    const desc = String(sale.prod || sale.descripcion || '').toUpperCase();
    return obs.includes('SALDO INICIAL') ||
        obs.includes('SALDO TRASLADADO') ||
        desc.includes('SALDO INICIAL') ||
        desc.includes('SALDO TRASLADADO');
}

/**
 * Pure deterministic matcher executing 4 same-day cascade rules for a single credit sale item.
 * Never matches across different dates and never considers rows already paid or used.
 */
function matchValesForSaleItem(saleItem, sameDayCandidateVales) {
    if (!saleItem || isOpeningBalanceSale(saleItem)) return null;
    if (!Array.isArray(sameDayCandidateVales) || sameDayCandidateVales.length === 0) return null;

    const saleQty = Number(saleItem.qty) || 0;
    const saleAmt = Number(saleItem.compare_amt ?? saleItem.total_pagar) || 0;
    const saleProd = normalizeFuelName(saleItem.prod || saleItem.descripcion);

    const eligible = sameDayCandidateVales.filter(v => (Number(v.gas_abono) || 0) <= 0.001 && !v.sale_id);
    if (eligible.length === 0) return null;

    const sameDayProd = eligible.filter(v => normalizeFuelName(v.prod) === saleProd);

    // Rule 1: Exact 1-to-1 match on same day & normalized product by gallonage or amount
    if (sameDayProd.length > 0) {
        const exact1 = sameDayProd.find(v =>
            (saleQty > 0 && Math.abs((Number(v.qty) || 0) - saleQty) <= 0.02) ||
            (saleAmt > 0 && Math.abs((Number(v.amt) || 0) - saleAmt) <= 0.05)
        );
        if (exact1) {
            return { vales: [exact1], rule: '1to1_same_day_prod' };
        }

        // Rule 2: Consolidated N-to-1 sum of all same-day same-product vales matching sale quantity
        if (saleQty > 0) {
            const sumQty = sameDayProd.reduce((acc, v) => acc + (Number(v.qty) || 0), 0);
            if (Math.abs(sumQty - saleQty) <= 0.03) {
                return { vales: sameDayProd, rule: 'all_same_day_prod_qty' };
            }

            // Rule 3: Consolidated sum excluding manual fixed-dollar placeholders entered with qty=1.00
            const realQtyRows = sameDayProd.filter(v => {
                const q = Number(v.qty) || 0;
                const a = Number(v.amt) || 0;
                const isManualPlaceholder = Math.abs(q - 1) <= 0.001 && Math.abs(a - q * 5) >= 10;
                return !isManualPlaceholder;
            });
            if (realQtyRows.length > 0) {
                const sumReal = realQtyRows.reduce((acc, v) => acc + (Number(v.qty) || 0), 0);
                if (Math.abs(sumReal - saleQty) <= 0.03) {
                    return { vales: realQtyRows, rule: 'filtered_real_qty_sum' };
                }
            }
        }
    }

    // Rule 4: Fallback 1-to-1 same-day match across minor product name differences
    const exactAny = eligible.find(v =>
        (saleQty > 0 && Math.abs((Number(v.qty) || 0) - saleQty) <= 0.02) ||
        (saleAmt > 0 && Math.abs((Number(v.amt) || 0) - saleAmt) <= 0.05)
    );
    if (exactAny) {
        return { vales: [exactAny], rule: '1to1_same_day_anyprod' };
    }

    return null;
}

/**
 * Checks if gas station closeout credits affect CxC for the given company and branch.
 */
async function isCreditosAfectanCxcActive(companyId, branchId, queryRunner = pool) {
    try {
        const [rows] = await queryRunner.query(
            `SELECT setting_key, setting_value FROM gas_station_settings
             WHERE company_id = ? AND (branch_id = ? OR branch_id IS NULL)
               AND setting_key IN ('creditos_afectan_cxc', 'creditos_afectan_cxc_desde')
             ORDER BY (branch_id = ?) DESC`,
            [companyId, branchId, branchId]
        );
        const active = rows.find(r => r.setting_key === 'creditos_afectan_cxc')?.setting_value === '1';
        const desdeFecha = rows.find(r => r.setting_key === 'creditos_afectan_cxc_desde')?.setting_value || null;
        return { active, desdeFecha };
    } catch (error) {
        console.error('[GasCreditoSaleLink] Error reading gas_station_settings:', error.message);
        return { active: false, desdeFecha: null };
    }
}

/**
 * Reconciles valid credit sales with unlinked closeout credit vouchers on the same day.
 * Supports dryRun=true preview mode and transactional updates when dryRun=false.
 */
async function reconcileGasCreditosWithSales({
    companyId = null,
    branchId = null,
    customerId = null,
    startDate = null,
    endDate = null,
    saleId = null,
    closeoutId = null,
    dryRun = false,
    linkedBy = 'auto_backfill',
    conn = null
} = {}) {
    const ownConn = !dryRun && !conn;
    const runner = conn || (dryRun ? pool : await pool.getConnection());

    try {
        if (ownConn) {
            await runner.beginTransaction();
        }

        const saleConditions = [
            '(h.payment_condition = 2 OR h.condicion_operacion = 2)',
            "h.estado != 'ANULADO'",
            "h.tipo_documento != '00'",
            dteValidoExistsSql('h'),
            'NOT EXISTS (SELECT 1 FROM gas_station_closeout_creditos gcc_e WHERE gcc_e.sale_id = h.id)'
        ];
        const saleParams = [];

        if (companyId) { saleConditions.push('h.company_id = ?'); saleParams.push(companyId); }
        if (branchId) { saleConditions.push('h.branch_id = ?'); saleParams.push(branchId); }
        if (customerId) { saleConditions.push('h.customer_id = ?'); saleParams.push(customerId); }
        if (saleId) { saleConditions.push('h.id = ?'); saleParams.push(saleId); }
        if (startDate) { saleConditions.push('h.fecha_emision >= ?'); saleParams.push(startDate); }
        if (endDate) { saleConditions.push('h.fecha_emision <= ?'); saleParams.push(endDate); }

        // If scoped to a specific closeout, limit sales to that closeout's branch/date/customers
        if (closeoutId) {
            saleConditions.push(`EXISTS (
                SELECT 1 FROM gas_station_closeout_creditos gcc_c
                JOIN gas_station_closeouts gsc_c ON gcc_c.closeout_id = gsc_c.id
                WHERE gsc_c.id = ?
                  AND gsc_c.company_id = h.company_id
                  AND gsc_c.branch_id = h.branch_id
                  AND gcc_c.cliente_id = h.customer_id
                  AND gsc_c.fecha_turno = DATE(h.fecha_emision)
                  AND gcc_c.sale_id IS NULL
            )`);
            saleParams.push(closeoutId);
        } else {
            saleConditions.push(`EXISTS (
                SELECT 1 FROM gas_station_closeout_creditos gcc_c
                JOIN gas_station_closeouts gsc_c ON gcc_c.closeout_id = gsc_c.id
                WHERE gsc_c.company_id = h.company_id
                  AND gsc_c.branch_id = h.branch_id
                  AND gcc_c.cliente_id = h.customer_id
                  AND gsc_c.fecha_turno = DATE(h.fecha_emision)
                  AND gcc_c.sale_id IS NULL
            )`);
        }

        const [saleItems] = await runner.query(
            `SELECT
                h.id AS sale_id,
                h.company_id,
                h.branch_id,
                h.customer_id,
                DATE_FORMAT(h.fecha_emision, '%Y-%m-%d') AS dt,
                h.tipo_documento,
                h.observaciones,
                COALESCE(${dteLatestColSql('h', 'numero_control')}, CAST(h.id AS CHAR)) AS numero_control,
                CAST(h.total_pagar AS DOUBLE) AS total_pagar,
                i.id AS item_id,
                i.descripcion AS prod,
                CAST(COALESCE(i.cantidad, 0) AS DOUBLE) AS qty,
                ROUND(COALESCE(i.cantidad * i.precio_unitario, i.venta_gravada + i.venta_exenta), 2) AS item_amt,
                (SELECT COUNT(*) FROM sales_items si2 WHERE si2.sale_id = h.id) AS items_count
             FROM sales_headers h
             JOIN sales_items i ON i.sale_id = h.id
             WHERE ${saleConditions.join(' AND ')}
             ORDER BY h.fecha_emision ASC, h.id ASC, i.id ASC`,
            saleParams
        );

        const gccConditions = ['gcc.cliente_id IS NOT NULL', 'gcc.sale_id IS NULL'];
        const gccParams = [];
        if (companyId) { gccConditions.push('g.company_id = ?'); gccParams.push(companyId); }
        if (branchId) { gccConditions.push('g.branch_id = ?'); gccParams.push(branchId); }
        if (customerId) { gccConditions.push('gcc.cliente_id = ?'); gccParams.push(customerId); }
        if (closeoutId) { gccConditions.push('gcc.closeout_id = ?'); gccParams.push(closeoutId); }
        if (startDate) { gccConditions.push('g.fecha_turno >= ?'); gccParams.push(startDate); }
        if (endDate) { gccConditions.push('g.fecha_turno <= ?'); gccParams.push(endDate); }

        const [gccRows] = await runner.query(
            `SELECT
                gcc.id,
                gcc.closeout_id,
                gcc.sale_id,
                g.company_id,
                g.branch_id,
                gcc.cliente_id,
                DATE_FORMAT(g.fecha_turno, '%Y-%m-%d') AS dt,
                gcc.documento,
                gcc.producto_descripcion AS prod,
                CAST(COALESCE(gcc.cantidad, 0) AS DOUBLE) AS qty,
                CAST(COALESCE(gcc.monto, 0) AS DOUBLE) AS amt,
                COALESCE((SELECT SUM(p.monto) FROM customer_payments p WHERE p.gas_credito_id = gcc.id), 0) AS gas_abono
             FROM gas_station_closeout_creditos gcc
             JOIN gas_station_closeouts g ON g.id = gcc.closeout_id
             WHERE ${gccConditions.join(' AND ')}
             ORDER BY g.fecha_turno ASC, gcc.id ASC`,
            gccParams
        );

        // Index candidates by company|branch|customer|date
        const gccByBucket = new Map();
        const skippedWithPayments = [];
        for (const v of gccRows) {
            if ((Number(v.gas_abono) || 0) > 0.001) {
                skippedWithPayments.push({
                    credito_id: v.id,
                    closeout_id: v.closeout_id,
                    customer_id: v.cliente_id,
                    fecha_turno: v.dt,
                    documento: v.documento,
                    monto: v.amt,
                    abonado: Number(v.gas_abono)
                });
                continue;
            }
            const bucketKey = `${v.company_id}|${v.branch_id}|${v.cliente_id}|${v.dt}`;
            if (!gccByBucket.has(bucketKey)) gccByBucket.set(bucketKey, []);
            gccByBucket.get(bucketKey).push(v);
        }

        const usedValeIds = new Set();
        const matchedSalesMap = new Map();
        const unmatchedSales = [];

        for (const item of saleItems) {
            if (isOpeningBalanceSale(item)) continue;
            const dt = toYmd(item.dt);
            const bucketKey = `${item.company_id}|${item.branch_id}|${item.customer_id}|${dt}`;
            const candidates = (gccByBucket.get(bucketKey) || []).filter(v => !usedValeIds.has(v.id));

            const compareItem = {
                ...item,
                compare_amt: Number(item.items_count) === 1 ? item.total_pagar : item.item_amt
            };

            const match = matchValesForSaleItem(compareItem, candidates);
            if (match && match.vales.length > 0) {
                const matchedIds = match.vales.map(v => v.id);
                matchedIds.forEach(vid => usedValeIds.add(vid));

                if (!matchedSalesMap.has(item.sale_id)) {
                    matchedSalesMap.set(item.sale_id, {
                        sale_id: item.sale_id,
                        company_id: item.company_id,
                        branch_id: item.branch_id,
                        customer_id: item.customer_id,
                        fecha: dt,
                        numero_control: item.numero_control,
                        total_pagar: item.total_pagar,
                        rule: match.rule,
                        vale_ids: []
                    });
                }
                const entry = matchedSalesMap.get(item.sale_id);
                entry.vale_ids.push(...matchedIds);
                if (entry.rule !== match.rule) {
                    entry.rule = `${entry.rule},${match.rule}`.slice(0, 40);
                }
            } else {
                unmatchedSales.push({
                    sale_id: item.sale_id,
                    customer_id: item.customer_id,
                    fecha: dt,
                    numero_control: item.numero_control,
                    producto: item.prod,
                    qty: item.qty,
                    total_pagar: item.total_pagar
                });
            }
        }

        const matches = Array.from(matchedSalesMap.values());
        let linkedValesCount = 0;

        for (const m of matches) {
            linkedValesCount += m.vale_ids.length;
            if (!dryRun && m.vale_ids.length > 0) {
                await runner.query(
                    `UPDATE gas_station_closeout_creditos
                     SET sale_id = ?, linked_at = NOW(), linked_by = ?, linked_rule = ?
                     WHERE id IN (?) AND sale_id IS NULL`,
                    [m.sale_id, linkedBy, m.rule.slice(0, 40), m.vale_ids]
                );
            }
        }

        if (ownConn) {
            await runner.commit();
        }

        return {
            dryRun: Boolean(dryRun),
            matchedSalesCount: matches.length,
            linkedValesCount,
            skippedWithPaymentsCount: skippedWithPayments.length,
            skippedWithPayments,
            matches,
            unmatchedSales
        };
    } catch (error) {
        if (ownConn) {
            try { await runner.rollback(); } catch { /* ignore rollback errors */ }
        }
        throw error;
    } finally {
        if (ownConn && runner && typeof runner.release === 'function') {
            runner.release();
        }
    }
}

/**
 * Automatically links matching same-day closeout credit vouchers after creating a credit sale.
 */
async function autoLinkSaleAfterCreate(saleId, companyId, branchId) {
    try {
        const { active } = await isCreditosAfectanCxcActive(companyId, branchId);
        if (!active) return null;
        return await reconcileGasCreditosWithSales({
            companyId,
            branchId,
            saleId,
            dryRun: false,
            linkedBy: 'auto_pos'
        });
    } catch (error) {
        console.error(`[GasCreditoSaleLink] Auto-link error for sale #${saleId}:`, error.message);
        return null;
    }
}

/**
 * Automatically links unlinked closeout credit vouchers after saving a shift closeout.
 */
async function autoLinkCloseoutAfterSave(closeoutId, companyId, branchId) {
    try {
        const { active } = await isCreditosAfectanCxcActive(companyId, branchId);
        if (!active) return null;
        return await reconcileGasCreditosWithSales({
            companyId,
            branchId,
            closeoutId,
            dryRun: false,
            linkedBy: 'auto_closeout'
        });
    } catch (error) {
        console.error(`[GasCreditoSaleLink] Auto-link error for closeout #${closeoutId}:`, error.message);
        return null;
    }
}

/**
 * Releases all closeout credit vouchers linked to a voided/invalidated sale.
 */
async function unlinkSaleFromGasCreditos(saleId, conn = pool) {
    if (!saleId) return 0;
    const [result] = await conn.query(
        `UPDATE gas_station_closeout_creditos
         SET sale_id = NULL, linked_at = NULL, linked_by = NULL, linked_rule = NULL
         WHERE sale_id = ?`,
        [saleId]
    );
    return result.affectedRows || 0;
}

/**
 * Ensures gas_station_closeout_creditos has sale_id linking columns, indexes, and FK
 * on server startup so zero-downtime webhook deploys never fail before manual migrations.
 */
async function ensureGasCreditosSaleLinkSchema() {
    const [cols] = await pool.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'`
    );
    const existingCols = new Set(cols.map(c => c.COLUMN_NAME));
    if (
        existingCols.has('sale_id') &&
        existingCols.has('linked_at') &&
        existingCols.has('linked_by') &&
        existingCols.has('linked_rule')
    ) {
        return;
    }

    if (!existingCols.has('sale_id')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD COLUMN sale_id INT NULL AFTER closeout_id');
    }
    if (!existingCols.has('linked_at')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD COLUMN linked_at DATETIME NULL AFTER sale_id');
    }
    if (!existingCols.has('linked_by')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD COLUMN linked_by VARCHAR(32) NULL AFTER linked_at');
    }
    if (!existingCols.has('linked_rule')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD COLUMN linked_rule VARCHAR(40) NULL AFTER linked_by');
    }

    const [indexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'`
    );
    const existingIndexes = new Set(indexes.map(i => i.INDEX_NAME));
    if (!existingIndexes.has('idx_gcc_sale_id')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD INDEX idx_gcc_sale_id (sale_id)');
    }
    if (!existingIndexes.has('idx_gcc_cliente_sale')) {
        await pool.query('ALTER TABLE gas_station_closeout_creditos ADD INDEX idx_gcc_cliente_sale (cliente_id, sale_id)');
    }

    const [fks] = await pool.query(
        `SELECT CONSTRAINT_NAME
         FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'
           AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
    );
    const existingFks = new Set(fks.map(f => f.CONSTRAINT_NAME));
    if (!existingFks.has('fk_gcc_sale_id')) {
        await pool.query(
            'ALTER TABLE gas_station_closeout_creditos ADD CONSTRAINT fk_gcc_sale_id FOREIGN KEY (sale_id) REFERENCES sales_headers(id) ON DELETE SET NULL'
        );
    }
    console.log('[Startup] Verified gas_station_closeout_creditos sale_id schema');
}

module.exports = {
    normalizeFuelName,
    isOpeningBalanceSale,
    matchValesForSaleItem,
    isCreditosAfectanCxcActive,
    reconcileGasCreditosWithSales,
    autoLinkSaleAfterCreate,
    autoLinkCloseoutAfterSave,
    unlinkSaleFromGasCreditos,
    ensureGasCreditosSaleLinkSchema
};
