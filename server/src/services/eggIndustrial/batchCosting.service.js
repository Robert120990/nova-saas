const pool = require('../../config/db');
const { getRealRawEggMetrics, ensureAndLinkCostingCatalog } = require('./eggCostsSync.service');
const { ensureBatchSuppliesSchema } = require('./eggBatchSupplies.service');

const AUTO_CONCEPT_MP = 'Materia Prima (Huevo en Cáscara Procesado)';
const AUTO_CONCEPT_PKG = 'Material de Empaque y Envasado del Lote';
const AUTO_CONCEPT_SHRINKAGE = 'Merma de Huevo en Cáscara (Absorbida)';
const AUTO_CONCEPT_SUPPLIES = 'Insumos y Aditivos de Producción';
const AUTO_CONCEPTS_SET = new Set([AUTO_CONCEPT_MP, AUTO_CONCEPT_PKG, AUTO_CONCEPT_SHRINKAGE, AUTO_CONCEPT_SUPPLIES]);

function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
}

function round4(v) {
    return Math.round((Number(v) || 0) * 10000) / 10000;
}

function buildUnitPackCostResolver(packMap) {
    return (pres) => {
        const p = (pres || '').toLowerCase();
        if (p.includes('medio gal')) {
            return (packMap['MEDIO-GALON'] || 0.2441) + (packMap['TAPA-MEDIO-GALON'] || 0.0215) + (packMap['ETIQ-4X2'] || 0.035);
        }
        if (p.includes('gal')) {
            return (packMap['GALON-8LB'] || 0.3639) + (packMap['TAPA-GALON'] || 0.0215) + (packMap['ETIQ-4X2'] || 0.035);
        }
        if (p.includes('medio litro')) {
            return (packMap['MEDIO-LITRO-1LB'] || 0.25) + (packMap['TAPA-MEDIO-LITRO'] || 0.0215) + (packMap['ETIQ-4X2'] || 0.035);
        }
        if (p.includes('litro')) {
            return (packMap['LITRO-2LB'] || 0.1522) + (packMap['TAPA-LITRO'] || 0.0215) + (packMap['ETIQ-4X2'] || 0.035);
        }
        return (packMap['CUBETA-30LB'] || 2.40) + (packMap['TAPA-30LB'] || 0.65) + (packMap['LINER-30LB'] || 0.30) + (packMap['ETIQ-4X4'] || 0.05);
    };
}

function getBatchMonthKey(batch) {
    const dt = batch.started_at || batch.completed_at || batch.created_at;
    if (!dt) return null;
    if (dt instanceof Date) return dt.toISOString().slice(0, 7);
    return String(dt).slice(0, 7);
}

/**
 * Estadísticas consolidadas de merma activa de huevo en cáscara para un período o histórico.
 */
async function getPeriodShellShrinkageStats(companyId, startDate = null, endDate = null) {
    const rawMetrics = await getRealRawEggMetrics(companyId, startDate, endDate);
    const fallbackCostPerLb = rawMetrics.avg_lbs_per_box > 0
        ? round4(rawMetrics.real_box_cost / rawMetrics.avg_lbs_per_box)
        : 0;

    let sql = `
        SELECT
            COUNT(*) AS count_records,
            COALESCE(SUM(boxes_count), 0) AS total_boxes,
            COALESCE(SUM(cartons_count), 0) AS total_cartons,
            COALESCE(SUM(quantity_lbs), 0) AS total_lbs,
            COALESCE(SUM(CASE WHEN estimated_cost_usd > 0 THEN estimated_cost_usd ELSE quantity_lbs * ? END), 0) AS total_cost_usd
        FROM egg_raw_material_writeoffs
        WHERE company_id = ? AND reason_type = 'merma_dano' AND status = 'activo'
    `;
    const params = [fallbackCostPerLb, companyId];
    if (startDate && endDate) {
        sql += ' AND DATE(created_at) BETWEEN ? AND ?';
        params.push(startDate, endDate);
    } else if (startDate) {
        sql += ' AND DATE(created_at) >= ?';
        params.push(startDate);
    } else if (endDate) {
        sql += ' AND DATE(created_at) <= ?';
        params.push(endDate);
    }

    try {
        const [[row]] = await pool.query(sql, params);
        const totalLbs = round2(row?.total_lbs);
        const totalCostUsd = round2(row?.total_cost_usd);
        const shrinkagePctOfReceived = rawMetrics.total_lbs_received > 0
            ? round2((totalLbs / rawMetrics.total_lbs_received) * 100)
            : 0;
        return {
            count: parseInt(row?.count_records, 10) || 0,
            total_boxes: parseInt(row?.total_boxes, 10) || 0,
            total_cartons: parseInt(row?.total_cartons, 10) || 0,
            total_lbs: totalLbs,
            total_cost_usd: totalCostUsd,
            shrinkage_pct_of_received: shrinkagePctOfReceived,
            fallback_cost_per_lb: fallbackCostPerLb
        };
    } catch {
        return {
            count: 0,
            total_boxes: 0,
            total_cartons: 0,
            total_lbs: 0,
            total_cost_usd: 0,
            shrinkage_pct_of_received: 0,
            fallback_cost_per_lb: fallbackCostPerLb
        };
    }
}

/**
 * FUENTE ÚNICA DE COSTEO REAL POR PRODUCCIÓN.
 * Recalcula costos reales de materia prima, empaque, servicios de planta, MOD, GIF,
 * costos variables manuales y merma de huevo en cáscara absorbida por cada lote.
 */
async function recalculateCompanyBatchCosts(companyId, options = {}) {
    if (!companyId) return { updated: 0 };
    const targetBatchIds = Array.isArray(options.batchIds) && options.batchIds.length > 0
        ? new Set(options.batchIds.map((id) => Number(id)))
        : null;

    await ensureAndLinkCostingCatalog(companyId, false);
    await ensureBatchSuppliesSchema(pool).catch(() => {});

    const [
        rawMetrics,
        [configRows],
        [cipRows],
        [packRows],
        [batches],
        [brmRows],
        [pkgRows],
        [varCostRows],
        [rmRows],
        [writeOffRows],
        [supplyCostRows]
    ] = await Promise.all([
        getRealRawEggMetrics(companyId),
        pool.query('SELECT setting_key, setting_value FROM egg_costing_configurations WHERE company_id = ?', [companyId]),
        pool.query("SELECT presentation_qty, presentation_cost, dose_per_batch FROM egg_costing_cip_items WHERE company_id = ? AND status = 'activo'", [companyId]),
        pool.query('SELECT item_code, unit_cost FROM egg_costing_packaging WHERE company_id = ?', [companyId]),
        pool.query(
            `SELECT id, batch_code_display, product_type, presentation, parent_batch_id, is_coproduct,
                    input_weight_lbs, yield_liquid_lbs, waste_shell_lbs, waste_loss_lbs, packaging_loss_lbs,
                    started_at, completed_at, status
             FROM egg_production_batches
             WHERE company_id = ? AND status != 'cancelado'
             ORDER BY id ASC`,
            [companyId]
        ),
        pool.query(
            `SELECT brm.batch_id, brm.raw_material_id, brm.quantity_lbs
             FROM batch_raw_materials brm
             JOIN egg_production_batches b ON b.id = brm.batch_id
             WHERE b.company_id = ? AND b.status != 'cancelado'`,
            [companyId]
        ),
        pool.query(
            `SELECT batch_id, presentation, units_packaged, total_batch_weight_lbs
             FROM egg_packaging_records
             WHERE company_id = ?`,
            [companyId]
        ),
        pool.query(
            `SELECT id, batch_id, concept_name, amount
             FROM egg_batch_variable_costs
             WHERE company_id = ?`,
            [companyId]
        ),
        pool.query(
            `SELECT id, weight_lbs, stock_lbs
             FROM egg_raw_materials
             WHERE company_id = ?`,
            [companyId]
        ),
        pool.query(
            `SELECT id, raw_material_id, quantity_lbs, estimated_cost_usd, DATE_FORMAT(created_at, '%Y-%m') AS period_ym
             FROM egg_raw_material_writeoffs
             WHERE company_id = ? AND reason_type = 'merma_dano' AND status = 'activo'`,
            [companyId]
        ).catch(() => [[]]),
        pool.query(
            `SELECT batch_id, COALESCE(SUM(total_cost), 0) AS total_supplies
             FROM egg_batch_supplies
             WHERE company_id = ? AND include_in_cost = 1
             GROUP BY batch_id`,
            [companyId]
        ).catch(() => [[]])
    ]);

    if (batches.length === 0) return { updated: 0 };

    const cfg = {};
    configRows.forEach((c) => { cfg[c.setting_key] = parseFloat(c.setting_value) || 0; });

    const standardBatchLbs = Math.max(cfg.standard_batch_weight_lbs || 12000, 1);
    const dieselBatch = (cfg.boiler_diesel_gal_batch || 20.84) * (cfg.boiler_diesel_price_gal || 4.14);
    const electricityBatch = cfg.boiler_kwh_cost_batch || 386.00;
    const waterBatch = cfg.boiler_water_cost_batch || 17.34;
    const modCostPerLb = cfg.mod_cost_per_lb ?? 0.05;
    const monthlyGifTotal = cfg.monthly_gif_total || 20379.57;
    const monthlyProjectedLbs = Math.max(cfg.monthly_projected_lbs || 100000, 1);
    const gifPerLb = monthlyGifTotal / monthlyProjectedLbs;

    const cipBatchCost = cipRows.reduce((sum, item) => {
        const qty = parseFloat(item.presentation_qty) || 0;
        const unit = qty > 0 ? (parseFloat(item.presentation_cost) || 0) / qty : 0;
        return sum + unit * (parseFloat(item.dose_per_batch) || 0);
    }, 0) || 50.45;

    const packMap = {};
    packRows.forEach((p) => { packMap[(p.item_code || '').toUpperCase()] = parseFloat(p.unit_cost) || 0; });
    const getUnitPackCost = buildUnitPackCostResolver(packMap);

    const mpCostPerLbRaw = rawMetrics.avg_lbs_per_box > 0
        ? (rawMetrics.real_box_cost / rawMetrics.avg_lbs_per_box)
        : (38.00 / 47.88);

    // Indexar empaques, materia prima consumida y costos variables manuales por lote
    const pkgByBatch = new Map();
    for (const p of pkgRows) {
        if (!pkgByBatch.has(p.batch_id)) pkgByBatch.set(p.batch_id, []);
        pkgByBatch.get(p.batch_id).push(p);
    }

    const brmByBatch = new Map();
    const totalConsumedByRm = new Map();
    for (const row of brmRows) {
        const qty = parseFloat(row.quantity_lbs) || 0;
        if (!brmByBatch.has(row.batch_id)) brmByBatch.set(row.batch_id, []);
        brmByBatch.get(row.batch_id).push({ raw_material_id: row.raw_material_id, quantity_lbs: qty });
        totalConsumedByRm.set(row.raw_material_id, (totalConsumedByRm.get(row.raw_material_id) || 0) + qty);
    }

    const extraVarByBatch = new Map();
    const autoVarIdsByBatch = new Map();
    for (const vc of varCostRows) {
        const name = (vc.concept_name || '').trim();
        if (AUTO_CONCEPTS_SET.has(name)) {
            if (!autoVarIdsByBatch.has(vc.batch_id)) autoVarIdsByBatch.set(vc.batch_id, {});
            autoVarIdsByBatch.get(vc.batch_id)[name] = vc.id;
        } else {
            extraVarByBatch.set(vc.batch_id, round2((extraVarByBatch.get(vc.batch_id) || 0) + (parseFloat(vc.amount) || 0)));
        }
    }

    const rmById = new Map(rmRows.map((r) => [r.id, r]));

    const suppliesCostByBatch = new Map();
    for (const sc of supplyCostRows) {
        suppliesCostByBatch.set(Number(sc.batch_id), round2(sc.total_supplies));
    }

    // 1. Precalcular libras vendibles por lote, grupos de coproductos y totales por mes
    const batchMeta = new Map();
    const coproductGroups = new Map();
    const monthSellableLbs = new Map();

    for (const b of batches) {
        const bPkgs = pkgByBatch.get(b.id) || [];
        const packagedLbs = round2(bPkgs.reduce((s, r) => s + (parseFloat(r.total_batch_weight_lbs) || 0), 0));
        const yieldLbs = parseFloat(b.yield_liquid_lbs) || 0;
        const pkgLossLbs = parseFloat(b.packaging_loss_lbs) || 0;
        const netSellableLbs = packagedLbs > 0 ? packagedLbs : Math.max(0, round2(yieldLbs - pkgLossLbs));
        const rootId = b.parent_batch_id || b.id;
        const monthKey = getBatchMonthKey(b);

        batchMeta.set(b.id, { b, bPkgs, packagedLbs, yieldLbs, netSellableLbs, rootId, monthKey });

        if (!coproductGroups.has(rootId)) coproductGroups.set(rootId, []);
        coproductGroups.get(rootId).push(b.id);

        if (monthKey && netSellableLbs > 0) {
            monthSellableLbs.set(monthKey, round2((monthSellableLbs.get(monthKey) || 0) + netSellableLbs));
        }
    }

    // 2. Indexar merma activa de huevo en cáscara: directa por lote MP vs bolsa mensual no asignada
    const shrinkageByRm = new Map();
    const monthPoolShrinkage = new Map();

    for (const wo of writeOffRows) {
        const lbs = parseFloat(wo.quantity_lbs) || 0;
        const cost = parseFloat(wo.estimated_cost_usd) > 0
            ? parseFloat(wo.estimated_cost_usd)
            : round2(lbs * mpCostPerLbRaw);
        if (lbs <= 0 && cost <= 0) continue;

        const rmConsumed = totalConsumedByRm.get(wo.raw_material_id) || 0;
        if (rmConsumed > 0) {
            const cur = shrinkageByRm.get(wo.raw_material_id) || { lbs: 0, cost: 0 };
            cur.lbs = round2(cur.lbs + lbs);
            cur.cost = round2(cur.cost + cost);
            shrinkageByRm.set(wo.raw_material_id, cur);
        } else if (wo.period_ym) {
            const cur = monthPoolShrinkage.get(wo.period_ym) || { lbs: 0, cost: 0 };
            cur.lbs = round2(cur.lbs + lbs);
            cur.cost = round2(cur.cost + cost);
            monthPoolShrinkage.set(wo.period_ym, cur);
        }
    }

    // 3. Calcular y persistir costo real de cada lote (evitando duplicar MP en coproductos)
    let updatedCount = 0;

    for (const b of batches) {
        if (targetBatchIds && !targetBatchIds.has(Number(b.id))) continue;

        const meta = batchMeta.get(b.id);
        const { bPkgs, netSellableLbs, rootId, monthKey } = meta;
        const groupIds = coproductGroups.get(rootId) || [b.id];
        const isGroupShared = groupIds.length > 1;

        // Materia Prima y Merma Directa de los lotes MP consumidos
        let rawMaterialCost = 0;
        let directShrinkageCost = 0;
        let directShrinkageLbs = 0;

        if (isGroupShared) {
            const rootBatch = batchMeta.get(rootId)?.b || b;
            const rootBrms = brmByBatch.get(rootId) || brmByBatch.get(b.id) || [];
            const groupInputLbs = rootBrms.length > 0
                ? rootBrms.reduce((s, r) => s + r.quantity_lbs, 0)
                : (parseFloat(rootBatch.input_weight_lbs) || 0);
            const groupTotalSellable = groupIds.reduce((s, gid) => s + (batchMeta.get(gid)?.netSellableLbs || 0), 0);
            const share = groupTotalSellable > 0 ? (netSellableLbs / groupTotalSellable) : (1 / groupIds.length);
            rawMaterialCost = round2(groupInputLbs * mpCostPerLbRaw * share);

            for (const consumed of rootBrms) {
                const rmWo = shrinkageByRm.get(consumed.raw_material_id);
                if (!rmWo) continue;
                const rmInfo = rmById.get(consumed.raw_material_id);
                const rmConsumedAll = totalConsumedByRm.get(consumed.raw_material_id) || consumed.quantity_lbs;
                const usefulBase = Math.max(rmConsumedAll, Math.max(0, (parseFloat(rmInfo?.weight_lbs) || 0) - rmWo.lbs));
                if (usefulBase > 0) {
                    const rmShare = (consumed.quantity_lbs / usefulBase) * share;
                    directShrinkageCost = round2(directShrinkageCost + rmWo.cost * rmShare);
                    directShrinkageLbs = round2(directShrinkageLbs + rmWo.lbs * rmShare);
                }
            }
        } else {
            const brms = brmByBatch.get(b.id) || [];
            const effectiveInputLbs = brms.length > 0
                ? brms.reduce((s, r) => s + r.quantity_lbs, 0)
                : (parseFloat(b.input_weight_lbs) || 0);
            rawMaterialCost = round2(effectiveInputLbs * mpCostPerLbRaw);

            for (const consumed of brms) {
                const rmWo = shrinkageByRm.get(consumed.raw_material_id);
                if (!rmWo) continue;
                const rmInfo = rmById.get(consumed.raw_material_id);
                const rmConsumedAll = totalConsumedByRm.get(consumed.raw_material_id) || consumed.quantity_lbs;
                const usefulBase = Math.max(rmConsumedAll, Math.max(0, (parseFloat(rmInfo?.weight_lbs) || 0) - rmWo.lbs));
                if (usefulBase > 0) {
                    const rmShare = consumed.quantity_lbs / usefulBase;
                    directShrinkageCost = round2(directShrinkageCost + rmWo.cost * rmShare);
                    directShrinkageLbs = round2(directShrinkageLbs + rmWo.lbs * rmShare);
                }
            }
        }

        // Bolsa mensual de merma de huevo en cáscara (lotes MP aún no procesados en el período)
        let periodShrinkageCost = 0;
        let periodShrinkageLbs = 0;
        if (monthKey && netSellableLbs > 0) {
            const mPool = monthPoolShrinkage.get(monthKey);
            const mTotalLbs = monthSellableLbs.get(monthKey) || 0;
            if (mPool && mTotalLbs > 0) {
                const mShare = netSellableLbs / mTotalLbs;
                periodShrinkageCost = round2(mPool.cost * mShare);
                periodShrinkageLbs = round2(mPool.lbs * mShare);
            }
        }

        const shellShrinkageCost = round2(directShrinkageCost + periodShrinkageCost);
        const shellShrinkageLbs = round2(directShrinkageLbs + periodShrinkageLbs);

        // Empaque real desde egg_packaging_records (o estimado solo si aún no se envasa)
        let pkgCost = 0;
        if (bPkgs.length > 0) {
            pkgCost = round2(bPkgs.reduce((s, r) => s + (parseFloat(r.units_packaged) || 0) * getUnitPackCost(r.presentation), 0));
        } else if (netSellableLbs > 0) {
            const estUnits = Math.max(1, Math.round(netSellableLbs / 30));
            pkgCost = round2(estUnits * getUnitPackCost(b.presentation || 'cubeta 30LB'));
        }

        const scale = netSellableLbs > 0 ? (netSellableLbs / standardBatchLbs) : 0;
        const dieselCost = round2(dieselBatch * scale);
        const electricityCost = round2(electricityBatch * scale);
        const waterCost = round2(waterBatch * scale);
        const cipCost = round2(cipBatchCost * scale);
        const qualityCost = netSellableLbs > 0 ? 25.00 : 0.00;
        const laborCost = round2(netSellableLbs * modCostPerLb);
        const suppliesCost = suppliesCostByBatch.get(Number(b.id)) || 0;
        const gifAllocatedCost = round2(netSellableLbs * gifPerLb);
        const extraVariableCost = extraVarByBatch.get(b.id) || 0;

        const plantTotalCost = round2(dieselCost + electricityCost + waterCost + laborCost + pkgCost + cipCost + qualityCost);
        const grandTotalCost = round2(rawMaterialCost + plantTotalCost + suppliesCost + gifAllocatedCost + shellShrinkageCost + extraVariableCost);

        const costPerLbBase = netSellableLbs > 0 ? round4((grandTotalCost - shellShrinkageCost) / netSellableLbs) : 0;
        const shrinkageImpactPerLb = netSellableLbs > 0 ? round4(shellShrinkageCost / netSellableLbs) : 0;
        const realCostPerLb = netSellableLbs > 0 ? round4(grandTotalCost / netSellableLbs) : 0;

        await pool.query(
            `INSERT INTO egg_industrial_costs (
                company_id, batch_id, diesel_cost, electricity_cost, water_cost, labor_cost,
                packaging_materials_cost, chemicals_cip_cost, supplies_cost, quality_tests_cost,
                raw_material_cost, shell_shrinkage_cost, shell_shrinkage_lbs,
                gif_allocated_cost, extra_variable_cost, grand_total_cost,
                net_sellable_lbs, cost_per_lb_base, shrinkage_impact_per_lb, real_cost_per_lb,
                last_recalculated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE
                diesel_cost = VALUES(diesel_cost),
                electricity_cost = VALUES(electricity_cost),
                water_cost = VALUES(water_cost),
                labor_cost = VALUES(labor_cost),
                packaging_materials_cost = VALUES(packaging_materials_cost),
                chemicals_cip_cost = VALUES(chemicals_cip_cost),
                supplies_cost = VALUES(supplies_cost),
                quality_tests_cost = VALUES(quality_tests_cost),
                raw_material_cost = VALUES(raw_material_cost),
                shell_shrinkage_cost = VALUES(shell_shrinkage_cost),
                shell_shrinkage_lbs = VALUES(shell_shrinkage_lbs),
                gif_allocated_cost = VALUES(gif_allocated_cost),
                extra_variable_cost = VALUES(extra_variable_cost),
                grand_total_cost = VALUES(grand_total_cost),
                net_sellable_lbs = VALUES(net_sellable_lbs),
                cost_per_lb_base = VALUES(cost_per_lb_base),
                shrinkage_impact_per_lb = VALUES(shrinkage_impact_per_lb),
                real_cost_per_lb = VALUES(real_cost_per_lb),
                last_recalculated_at = NOW()`,
            [
                companyId, b.id, dieselCost, electricityCost, waterCost, laborCost,
                pkgCost, cipCost, suppliesCost, qualityCost,
                rawMaterialCost, shellShrinkageCost, shellShrinkageLbs,
                gifAllocatedCost, extraVariableCost, grandTotalCost,
                netSellableLbs, costPerLbBase, shrinkageImpactPerLb, realCostPerLb
            ]
        );

        // Sincronizar líneas automáticas en egg_batch_variable_costs (preservando ítems manuales)
        const autoIds = autoVarIdsByBatch.get(b.id) || {};
        const syncAutoLine = async (conceptName, amount) => {
            const existingId = autoIds[conceptName];
            if (amount > 0) {
                if (existingId) {
                    await pool.query('UPDATE egg_batch_variable_costs SET amount = ? WHERE id = ? AND company_id = ?', [amount, existingId, companyId]);
                } else {
                    await pool.query(
                        'INSERT INTO egg_batch_variable_costs (company_id, batch_id, concept_name, amount) VALUES (?, ?, ?, ?)',
                        [companyId, b.id, conceptName, amount]
                    );
                }
            } else if (existingId) {
                await pool.query('DELETE FROM egg_batch_variable_costs WHERE id = ? AND company_id = ?', [existingId, companyId]);
            }
        };

        await syncAutoLine(AUTO_CONCEPT_MP, rawMaterialCost);
        await syncAutoLine(AUTO_CONCEPT_PKG, pkgCost);
        await syncAutoLine(AUTO_CONCEPT_SHRINKAGE, shellShrinkageCost);
        await syncAutoLine(AUTO_CONCEPT_SUPPLIES, suppliesCost);

        updatedCount++;
    }

    return { updated: updatedCount };
}

async function recalculateBatchCost(companyId, batchId) {
    if (!companyId || !batchId) return { updated: 0 };
    // Si pertenece a un grupo de coproductos, recalcular todo el grupo para mantener consistencia
    const [bRows] = await pool.query(
        'SELECT id, parent_batch_id FROM egg_production_batches WHERE id = ? AND company_id = ?',
        [batchId, companyId]
    );
    if (bRows.length === 0) return { updated: 0 };
    const rootId = bRows[0].parent_batch_id || bRows[0].id;
    const [groupRows] = await pool.query(
        'SELECT id FROM egg_production_batches WHERE company_id = ? AND (id = ? OR parent_batch_id = ?)',
        [companyId, rootId, rootId]
    );
    const ids = groupRows.map((r) => r.id);
    return recalculateCompanyBatchCosts(companyId, { batchIds: ids });
}

async function recalculateBatchesForRawMaterial(companyId, rawMaterialId, referenceDate = null) {
    if (!companyId) return { updated: 0 };
    const [linked] = await pool.query(
        `SELECT DISTINCT b.id, b.parent_batch_id
         FROM batch_raw_materials brm
         JOIN egg_production_batches b ON b.id = brm.batch_id
         WHERE b.company_id = ? AND brm.raw_material_id = ? AND b.status != 'cancelado'`,
        [companyId, rawMaterialId]
    );
    if (linked.length > 0) {
        const rootIds = [...new Set(linked.map((r) => r.parent_batch_id || r.id))];
        const [groupRows] = await pool.query(
            `SELECT id FROM egg_production_batches
             WHERE company_id = ? AND status != 'cancelado' AND (id IN (?) OR parent_batch_id IN (?))`,
            [companyId, rootIds, rootIds]
        );
        return recalculateCompanyBatchCosts(companyId, { batchIds: groupRows.map((r) => r.id) });
    }
    // Si el lote de MP aún no entra a producción, recalcular lotes del mes del evento (bolsa mensual)
    let refYm = new Date().toISOString().slice(0, 7);
    if (referenceDate instanceof Date) {
        refYm = referenceDate.toISOString().slice(0, 7);
    } else if (referenceDate) {
        refYm = String(referenceDate).slice(0, 7);
    }
    const [monthBatches] = await pool.query(
        `SELECT id FROM egg_production_batches
         WHERE company_id = ? AND status != 'cancelado' AND DATE_FORMAT(started_at, '%Y-%m') = ?`,
        [companyId, refYm]
    );
    if (monthBatches.length === 0) return { updated: 0 };
    return recalculateCompanyBatchCosts(companyId, { batchIds: monthBatches.map((r) => r.id) });
}

async function getBatchCostBreakdown(companyId, batchId) {
    if (!companyId || !batchId) return null;
    await recalculateBatchCost(companyId, batchId);
    const [rows] = await pool.query(
        `SELECT * FROM egg_industrial_costs WHERE company_id = ? AND batch_id = ? LIMIT 1`,
        [companyId, batchId]
    );
    if (rows.length === 0) return null;
    const c = rows[0];
    const plantServicesCost = round2(
        (parseFloat(c.diesel_cost) || 0) +
        (parseFloat(c.electricity_cost) || 0) +
        (parseFloat(c.water_cost) || 0) +
        (parseFloat(c.chemicals_cip_cost) || 0) +
        (parseFloat(c.quality_tests_cost) || 0)
    );
    return {
        batch_id: c.batch_id,
        raw_material_cost: round2(c.raw_material_cost),
        packaging_materials_cost: round2(c.packaging_materials_cost),
        plant_services_cost: plantServicesCost,
        diesel_cost: round2(c.diesel_cost),
        electricity_cost: round2(c.electricity_cost),
        water_cost: round2(c.water_cost),
        chemicals_cip_cost: round2(c.chemicals_cip_cost),
        supplies_cost: round2(c.supplies_cost),
        quality_tests_cost: round2(c.quality_tests_cost),
        labor_cost: round2(c.labor_cost),
        gif_allocated_cost: round2(c.gif_allocated_cost),
        shell_shrinkage_cost: round2(c.shell_shrinkage_cost),
        shell_shrinkage_lbs: round2(c.shell_shrinkage_lbs),
        extra_variable_cost: round2(c.extra_variable_cost),
        grand_total_cost: round2(c.grand_total_cost),
        net_sellable_lbs: round2(c.net_sellable_lbs),
        cost_per_lb_base: round4(c.cost_per_lb_base),
        shrinkage_impact_per_lb: round4(c.shrinkage_impact_per_lb),
        real_cost_per_lb: round4(c.real_cost_per_lb),
        last_recalculated_at: c.last_recalculated_at
    };
}

module.exports = {
    AUTO_CONCEPT_MP,
    AUTO_CONCEPT_PKG,
    AUTO_CONCEPT_SHRINKAGE,
    AUTO_CONCEPT_SUPPLIES,
    getPeriodShellShrinkageStats,
    recalculateCompanyBatchCosts,
    recalculateBatchCost,
    recalculateBatchesForRawMaterial,
    getBatchCostBreakdown
};
