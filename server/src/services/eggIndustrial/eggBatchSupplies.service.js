const pool = require('../../config/db');

let schemaEnsured = false;

function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
}

function round4(v) {
    return Math.round((Number(v) || 0) * 10000) / 10000;
}

function formatYMD(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

async function ensureBatchSuppliesSchema(conn = pool) {
    if (schemaEnsured) return;
    await conn.query(`
        CREATE TABLE IF NOT EXISTS egg_batch_supplies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            batch_id INT NOT NULL,
            supply_id INT NULL,
            supply_code VARCHAR(50) NULL,
            supply_name VARCHAR(180) NOT NULL,
            category ENUM('empaque','quimico_cip','aditivo','suministro') NOT NULL DEFAULT 'aditivo',
            unit VARCHAR(30) NOT NULL DEFAULT 'lb',
            quantity DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
            deducted_quantity DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
            unit_cost DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
            total_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
            include_in_cost TINYINT(1) NOT NULL DEFAULT 1,
            movement_id INT NULL,
            notes TEXT NULL,
            created_by INT NULL,
            created_by_name VARCHAR(150) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            KEY idx_ebs_company_batch (company_id, batch_id),
            KEY idx_ebs_supply (company_id, supply_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [cols] = await conn.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'egg_industrial_costs' AND COLUMN_NAME = 'supplies_cost'`
    );
    if (cols.length === 0) {
        await conn.query(
            'ALTER TABLE egg_industrial_costs ADD COLUMN supplies_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER chemicals_cip_cost'
        );
    }

    schemaEnsured = true;
}

function summarizeBatchSupplies(items = []) {
    let totalCost = 0;
    let includedCost = 0;
    let excludedCost = 0;
    let stockWarningsCount = 0;

    for (const item of items) {
        const tc = round2(item.total_cost);
        totalCost = round2(totalCost + tc);
        if (Number(item.include_in_cost) === 1 || item.include_in_cost === true) {
            includedCost = round2(includedCost + tc);
        } else {
            excludedCost = round2(excludedCost + tc);
        }
        if (item.supply_id && Number(item.deducted_quantity) < Number(item.quantity)) {
            stockWarningsCount++;
        }
    }

    return {
        count: items.length,
        total_cost: totalCost,
        included_cost: includedCost,
        excluded_cost: excludedCost,
        stock_warnings_count: stockWarningsCount
    };
}

async function getBatchSupplies(companyId, batchId, conn = pool) {
    await ensureBatchSuppliesSchema(conn);
    const [rows] = await conn.query(
        `SELECT ebs.*, s.current_stock AS catalog_current_stock, s.unit_of_measure AS catalog_unit
         FROM egg_batch_supplies ebs
         LEFT JOIN egg_industrial_supplies s ON s.id = ebs.supply_id AND s.company_id = ebs.company_id
         WHERE ebs.company_id = ? AND ebs.batch_id = ?
         ORDER BY ebs.created_at ASC, ebs.id ASC`,
        [companyId, batchId]
    );

    const items = rows.map((r) => ({
        ...r,
        quantity: round4(r.quantity),
        deducted_quantity: round4(r.deducted_quantity),
        unit_cost: round4(r.unit_cost),
        total_cost: round2(r.total_cost),
        include_in_cost: Number(r.include_in_cost) === 1,
        catalog_current_stock: r.catalog_current_stock !== null && r.catalog_current_stock !== undefined
            ? round2(r.catalog_current_stock)
            : null
    }));

    return {
        items,
        summary: summarizeBatchSupplies(items)
    };
}

function normalizeCategory(raw) {
    const val = String(raw || 'aditivo').trim().toLowerCase();
    if (['empaque', 'quimico_cip', 'aditivo', 'suministro'].includes(val)) return val;
    return 'aditivo';
}

async function recordBatchSuppliesInTransaction(conn, companyId, batchId, rawItems = [], user = null, options = {}) {
    await ensureBatchSuppliesSchema(conn);

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        return { inserted: [], warnings: [] };
    }

    let batchCode = options.batchCode || null;
    if (!batchCode) {
        const [bRows] = await conn.query(
            'SELECT batch_code_display FROM egg_production_batches WHERE id = ? AND company_id = ? LIMIT 1',
            [batchId, companyId]
        );
        batchCode = bRows[0]?.batch_code_display || `LOTE-${batchId}`;
    }

    const userId = user?.id || null;
    const userName = user?.nombre || user?.name || user?.username || 'Operador';
    const movementDate = formatYMD(new Date());

    const inserted = [];
    const warnings = [];

    for (const raw of rawItems) {
        if (!raw) continue;
        const qty = round4(parseFloat(raw.quantity ?? raw.qty ?? 0));
        if (!(qty > 0)) continue;

        const supplyId = raw.supply_id ? parseInt(raw.supply_id, 10) : null;
        let catalogSupply = null;

        if (supplyId) {
            const [sRows] = await conn.query(
                'SELECT * FROM egg_industrial_supplies WHERE id = ? AND company_id = ? LIMIT 1 FOR UPDATE',
                [supplyId, companyId]
            );
            if (sRows.length === 0) {
                const err = new Error(`Insumo #${supplyId} no encontrado en el catálogo de la empresa.`);
                err.status = 404;
                throw err;
            }
            catalogSupply = sRows[0];
        }

        const supplyName = String(raw.supply_name || raw.item_name || catalogSupply?.item_name || '').trim();
        if (!supplyName) continue;

        const supplyCode = raw.supply_code || raw.item_code || catalogSupply?.item_code || null;
        const category = normalizeCategory(raw.category || catalogSupply?.category || 'aditivo');
        const unit = String(raw.unit || raw.unit_of_measure || catalogSupply?.unit_of_measure || 'lb').trim().slice(0, 30);

        const hasExplicitCost = raw.unit_cost !== undefined && raw.unit_cost !== null && raw.unit_cost !== '';
        const unitCost = round4(
            Math.max(0, hasExplicitCost ? parseFloat(raw.unit_cost) : parseFloat(catalogSupply?.unit_cost || 0))
        );
        const totalCost = round2(qty * unitCost);

        // Cero doble conteo: por defecto aditivo/suministro suman al costo; empaque/quimico_cip no (salvo indicación explícita)
        const hasExplicitInclude = raw.include_in_cost !== undefined && raw.include_in_cost !== null;
        const includeInCost = hasExplicitInclude
            ? (raw.include_in_cost === true || raw.include_in_cost === 1 || raw.include_in_cost === '1' ? 1 : 0)
            : (category === 'aditivo' || category === 'suministro' ? 1 : 0);

        const notes = raw.notes ? String(raw.notes).trim() : null;

        let deductedQty = 0;
        let movementId = null;

        if (catalogSupply) {
            const prevStock = Math.max(0, round2(catalogSupply.current_stock || 0));
            const desiredDeduct = round2(qty);
            deductedQty = round2(Math.min(prevStock, desiredDeduct));

            if (deductedQty > 0) {
                const newStock = Math.max(0, round2(prevStock - deductedQty));
                await conn.query(
                    'UPDATE egg_industrial_supplies SET current_stock = ? WHERE id = ? AND company_id = ?',
                    [newStock, catalogSupply.id, companyId]
                );

                const moveCost = round2(deductedQty * unitCost);
                const moveNotes = notes || `Consumo en producción ${batchCode}${deductedQty < desiredDeduct ? ` (parcial por stock inicial ${prevStock})` : ''}`;
                const [moveRes] = await conn.query(
                    `INSERT INTO egg_industrial_supply_movements (
                        company_id, supply_id, item_code, item_name, category, movement_type,
                        quantity, previous_stock, new_stock, unit_cost, total_cost,
                        reference_doc, batch_id, batch_code, notes, user_id, user_name, movement_date
                    ) VALUES (?, ?, ?, ?, ?, 'salida_produccion', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        companyId,
                        catalogSupply.id,
                        catalogSupply.item_code,
                        catalogSupply.item_name,
                        catalogSupply.category,
                        deductedQty,
                        prevStock,
                        newStock,
                        unitCost,
                        moveCost,
                        batchCode,
                        batchId,
                        batchCode,
                        moveNotes.slice(0, 255),
                        userId,
                        userName,
                        movementDate
                    ]
                );
                movementId = moveRes.insertId;
            }

            if (deductedQty < desiredDeduct) {
                warnings.push(
                    `${supplyName}: stock disponible ${prevStock} ${unit} (< ${qty} ${unit}). Se registró el uso y costeo en producción sin bloquear el lote.`
                );
            }
        }

        const [insRes] = await conn.query(
            `INSERT INTO egg_batch_supplies (
                company_id, batch_id, supply_id, supply_code, supply_name, category, unit,
                quantity, deducted_quantity, unit_cost, total_cost, include_in_cost, movement_id,
                notes, created_by, created_by_name
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                companyId,
                batchId,
                catalogSupply ? catalogSupply.id : null,
                supplyCode,
                supplyName.slice(0, 180),
                category,
                unit,
                qty,
                deductedQty,
                unitCost,
                totalCost,
                includeInCost,
                movementId,
                notes,
                userId,
                userName
            ]
        );

        inserted.push({
            id: insRes.insertId,
            batch_id: batchId,
            supply_id: catalogSupply ? catalogSupply.id : null,
            supply_code: supplyCode,
            supply_name: supplyName,
            category,
            unit,
            quantity: qty,
            deducted_quantity: deductedQty,
            unit_cost: unitCost,
            total_cost: totalCost,
            include_in_cost: Boolean(includeInCost),
            movement_id: movementId,
            notes
        });
    }

    return { inserted, warnings };
}

async function addBatchSupplies(companyId, batchId, rawItems = [], user = null) {
    const itemsList = Array.isArray(rawItems) ? rawItems : [rawItems];
    if (itemsList.length === 0) {
        const err = new Error('Debe enviar al menos un insumo con cantidad mayor a cero.');
        err.status = 400;
        throw err;
    }

    const conn = await pool.getConnection();
    let result;
    let batchCode = null;
    try {
        await ensureBatchSuppliesSchema(conn);
        await conn.beginTransaction();

        const [bRows] = await conn.query(
            'SELECT id, batch_code_display FROM egg_production_batches WHERE id = ? AND company_id = ? LIMIT 1',
            [batchId, companyId]
        );
        if (bRows.length === 0) {
            const err = new Error('Lote de producción no encontrado.');
            err.status = 404;
            throw err;
        }
        batchCode = bRows[0].batch_code_display || `LOTE-${batchId}`;

        result = await recordBatchSuppliesInTransaction(conn, companyId, Number(batchId), itemsList, user, { batchCode });
        if (result.inserted.length === 0) {
            const err = new Error('No se registró ningún insumo válido (verifique nombre y cantidad > 0).');
            err.status = 400;
            throw err;
        }

        await conn.commit();
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }

    let costBreakdown = null;
    try {
        const { getBatchCostBreakdown } = require('./batchCosting.service');
        costBreakdown = await getBatchCostBreakdown(companyId, Number(batchId));
    } catch (costErr) {
        console.error('[eggBatchSupplies] Error recalculating batch cost after addBatchSupplies:', costErr.message);
    }

    const listData = await getBatchSupplies(companyId, Number(batchId));
    return {
        ...listData,
        inserted: result.inserted,
        warnings: result.warnings,
        cost_breakdown: costBreakdown
    };
}

async function removeBatchSupply(companyId, batchId, supplyUsageId, user = null) {
    const conn = await pool.getConnection();
    try {
        await ensureBatchSuppliesSchema(conn);
        await conn.beginTransaction();

        const [rows] = await conn.query(
            'SELECT * FROM egg_batch_supplies WHERE id = ? AND batch_id = ? AND company_id = ? LIMIT 1 FOR UPDATE',
            [supplyUsageId, batchId, companyId]
        );
        if (rows.length === 0) {
            const err = new Error('Registro de insumo del lote no encontrado.');
            err.status = 404;
            throw err;
        }

        const usage = rows[0];
        const deductedQty = round2(usage.deducted_quantity || 0);

        if (usage.supply_id && deductedQty > 0) {
            const [sRows] = await conn.query(
                'SELECT * FROM egg_industrial_supplies WHERE id = ? AND company_id = ? LIMIT 1 FOR UPDATE',
                [usage.supply_id, companyId]
            );
            if (sRows.length > 0) {
                const supply = sRows[0];
                const prevStock = round2(supply.current_stock || 0);
                const newStock = round2(prevStock + deductedQty);

                await conn.query(
                    'UPDATE egg_industrial_supplies SET current_stock = ? WHERE id = ? AND company_id = ?',
                    [newStock, supply.id, companyId]
                );

                const [bRows] = await conn.query(
                    'SELECT batch_code_display FROM egg_production_batches WHERE id = ? AND company_id = ? LIMIT 1',
                    [batchId, companyId]
                );
                const batchCode = bRows[0]?.batch_code_display || `LOTE-${batchId}`;
                const userName = user?.nombre || user?.name || user?.username || 'Operador';

                await conn.query(
                    `INSERT INTO egg_industrial_supply_movements (
                        company_id, supply_id, item_code, item_name, category, movement_type,
                        quantity, previous_stock, new_stock, unit_cost, total_cost,
                        reference_doc, batch_id, batch_code, notes, user_id, user_name, movement_date
                    ) VALUES (?, ?, ?, ?, ?, 'ajuste_positivo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        companyId,
                        supply.id,
                        supply.item_code,
                        supply.item_name,
                        supply.category,
                        deductedQty,
                        prevStock,
                        newStock,
                        round4(usage.unit_cost),
                        round2(deductedQty * (Number(usage.unit_cost) || 0)),
                        `REV-${batchCode}`,
                        batchId,
                        batchCode,
                        `Reversión por eliminación de insumo en lote ${batchCode}`.slice(0, 255),
                        user?.id || null,
                        userName,
                        formatYMD(new Date())
                    ]
                );
            }
        }

        await conn.query(
            'DELETE FROM egg_batch_supplies WHERE id = ? AND batch_id = ? AND company_id = ?',
            [supplyUsageId, batchId, companyId]
        );

        await conn.commit();
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }

    let costBreakdown = null;
    try {
        const { getBatchCostBreakdown } = require('./batchCosting.service');
        costBreakdown = await getBatchCostBreakdown(companyId, Number(batchId));
    } catch (costErr) {
        console.error('[eggBatchSupplies] Error recalculating batch cost after removeBatchSupply:', costErr.message);
    }

    const listData = await getBatchSupplies(companyId, Number(batchId));
    return {
        deleted: true,
        ...listData,
        cost_breakdown: costBreakdown
    };
}

async function revertSuppliesForBatchInTransaction(conn, companyId, batchId, user = null, batchCode = null) {
    await ensureBatchSuppliesSchema(conn);
    const [usages] = await conn.query(
        'SELECT * FROM egg_batch_supplies WHERE company_id = ? AND batch_id = ? FOR UPDATE',
        [companyId, batchId]
    );
    if (usages.length === 0) return 0;

    const resolvedBatchCode = batchCode || `LOTE-${batchId}`;
    const userName = user?.nombre || user?.name || user?.username || 'Administrador';

    for (const usage of usages) {
        const deductedQty = round2(usage.deducted_quantity || 0);
        if (usage.supply_id && deductedQty > 0) {
            const [sRows] = await conn.query(
                'SELECT * FROM egg_industrial_supplies WHERE id = ? AND company_id = ? LIMIT 1 FOR UPDATE',
                [usage.supply_id, companyId]
            );
            if (sRows.length > 0) {
                const supply = sRows[0];
                const prevStock = round2(supply.current_stock || 0);
                const newStock = round2(prevStock + deductedQty);
                await conn.query(
                    'UPDATE egg_industrial_supplies SET current_stock = ? WHERE id = ? AND company_id = ?',
                    [newStock, supply.id, companyId]
                );
                await conn.query(
                    `INSERT INTO egg_industrial_supply_movements (
                        company_id, supply_id, item_code, item_name, category, movement_type,
                        quantity, previous_stock, new_stock, unit_cost, total_cost,
                        reference_doc, batch_id, batch_code, notes, user_id, user_name, movement_date
                    ) VALUES (?, ?, ?, ?, ?, 'ajuste_positivo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        companyId,
                        supply.id,
                        supply.item_code,
                        supply.item_name,
                        supply.category,
                        deductedQty,
                        prevStock,
                        newStock,
                        round4(usage.unit_cost),
                        round2(deductedQty * (Number(usage.unit_cost) || 0)),
                        `DEL-${resolvedBatchCode}`,
                        batchId,
                        resolvedBatchCode,
                        `Reversión automática al eliminar lote ${resolvedBatchCode}`.slice(0, 255),
                        user?.id || null,
                        userName,
                        formatYMD(new Date())
                    ]
                );
            }
        }
    }

    await conn.query('DELETE FROM egg_batch_supplies WHERE company_id = ? AND batch_id = ?', [companyId, batchId]);
    return usages.length;
}

module.exports = {
    ensureBatchSuppliesSchema,
    getBatchSupplies,
    recordBatchSuppliesInTransaction,
    addBatchSupplies,
    removeBatchSupply,
    revertSuppliesForBatchInTransaction
};
