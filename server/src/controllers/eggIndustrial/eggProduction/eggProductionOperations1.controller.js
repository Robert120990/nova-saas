const { pool, ensureEggSchema } = require('./shared');

const getCipLogs = async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT c.*,
                    b.batch_code_display,
                    b.batch_uuid,
                    b.product_type as batch_product
             FROM egg_cip_logs c
             LEFT JOIN egg_production_batches b ON c.batch_id = b.id
             WHERE c.company_id = ?
             ORDER BY c.created_at DESC`,
            [req.company_id]
        );
        res.json(rows);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const createCipLog = async (req, res) => {
    try {
        const {
            equipment_name,
            chemical_used,
            temperature_c,
            duration_minutes,
            operator_name,
            validation_status,
            notes,
            cleaned_at,
            created_at,
            batch_id
        } = req.body;

        const customDate = cleaned_at || created_at || null;
        const targetBatchId = batch_id ? parseInt(batch_id, 10) : null;

        const [result] = await pool.query(
            `INSERT INTO egg_cip_logs (
                company_id,
                equipment_name,
                chemical_used,
                temperature_c,
                duration_minutes,
                operator_name,
                batch_id,
                validation_status,
                notes,
                created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))`,
            [
                req.company_id,
                equipment_name,
                chemical_used,
                temperature_c,
                duration_minutes,
                operator_name || req.user?.nombre || 'Operador',
                targetBatchId,
                validation_status || 'completado',
                notes,
                customDate
            ]
        );

        // Crear evento
        await pool.query(
            `INSERT INTO egg_industrial_events (company_id, event_type, severity, description, payload, operator_name)
             VALUES (?, 'cip.completed', ?, ?, ?, ?)`,
            [
                req.company_id,
                validation_status === 'completado' ? 'info' : 'warning',
                `Sanitización CIP en equipo ${equipment_name} registrada con estado: ${validation_status || 'completado'}${targetBatchId ? ` (Vinculado a lote #${targetBatchId})` : ''}.`,
                JSON.stringify({ cip_id: result.insertId, equipment_name, batch_id: targetBatchId }),
                operator_name || req.user?.nombre || 'Operador'
            ]
        );

        res.status(201).json({ id: result.insertId, ...req.body, created_at: customDate || new Date().toISOString() });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const deleteCipLog = async (req, res) => {
    try {
        const { id } = req.params;
        const company_id = req.company_id;

        const [existing] = await pool.query(
            'SELECT * FROM egg_cip_logs WHERE id = ? AND company_id = ?',
            [id, company_id]
        );
        if (existing.length === 0) {
            return res.status(404).json({ message: 'Registro de sanitización CIP no encontrado.' });
        }

        await pool.query('DELETE FROM egg_cip_logs WHERE id = ? AND company_id = ?', [id, company_id]);

        await pool.query(
            `INSERT INTO egg_industrial_events (company_id, event_type, severity, description, payload, operator_name)
             VALUES (?, 'cip.deleted', 'warning', ?, ?, ?)`,
            [
                company_id,
                `Registro de sanitización CIP #${id} (${existing[0].equipment_name}) eliminado por ${req.user?.nombre || 'Operador'}.`,
                JSON.stringify({ cip_id: parseInt(id), equipment_name: existing[0].equipment_name }),
                req.user?.nombre || 'Operador'
            ]
        );

        res.json({ success: true, message: 'Registro de sanitización CIP eliminado con éxito.' });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const quickSanitizeCip = async (req, res) => {
    try {
        const { operator_name, notes } = req.body;
        const [result] = await pool.query(
            `INSERT INTO egg_cip_logs (company_id, equipment_name, chemical_used, temperature_c, duration_minutes, operator_name, validation_status, notes)
             VALUES (?, 'pasteurizador', 'Ácido Peracético 1.5% (Sanitización Express)', 78.50, 45, ?, 'completado', ?)`,
            [
                req.company_id,
                operator_name || req.user?.nombre || 'Operador de Planta',
                notes || 'Sanitización CIP express validada y aprobada para inicio de turno de producción.'
            ]
        );

        await pool.query(
            `INSERT INTO egg_industrial_events (company_id, event_type, severity, description, payload, operator_name)
             VALUES (?, 'cip.completed', 'info', ?, ?, ?)`,
            [
                req.company_id,
                'Sanitización CIP express en pasteurizador validada y completada.',
                JSON.stringify({ cip_id: result.insertId, equipment_name: 'pasteurizador' }),
                operator_name || req.user?.nombre || 'Operador de Planta'
            ]
        );

        res.status(201).json({ success: true, id: result.insertId, message: 'Sanitización CIP express registrada y aprobada.' });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const getProductionBatches = async (req, res) => {
    try {
        await ensureEggSchema();
        const companyId = req.company_id || req.user?.company_id;
        if (!companyId) {
            return res.status(400).json({ message: 'Company ID is required' });
        }
        try {
            const { ensureHistoricalBatchCosts } = require('../../../services/eggIndustrial/eggCostsSync.service');
            await ensureHistoricalBatchCosts(companyId, false);
        } catch (syncErr) {
            console.warn('[getProductionBatches] Notice syncing batch costs:', syncErr.message);
        }
        let rows = [];
        try {
            const [queriedRows] = await pool.query(
                `SELECT b.*, esp.lot_code as scheduled_lot_code, esp.production_date as scheduled_production_date,
                        pb.batch_code_display as parent_batch_code, pb.product_type as parent_product_type
                 FROM egg_production_batches b
                 LEFT JOIN egg_scheduled_productions esp ON b.scheduled_production_id = esp.id
                 LEFT JOIN egg_production_batches pb ON b.parent_batch_id = pb.id
                 WHERE b.company_id = ?
                 ORDER BY b.started_at DESC`,
                [companyId]
            );
            rows = queriedRows;
        } catch (queryErr) {
            console.warn("[getProductionBatches] Query with join failed, falling back to direct batches query:", queryErr.message);
            const [fallbackRows] = await pool.query(
                `SELECT b.* FROM egg_production_batches b
                 WHERE b.company_id = ?
                 ORDER BY b.started_at DESC`,
                [companyId]
            );
            rows = fallbackRows;
        }

        for (const batch of rows) {
            try {
                const rootBatchId = batch.parent_batch_id || batch.id;
                const relatedIds = [batch.id];
                if (batch.parent_batch_id && !relatedIds.includes(batch.parent_batch_id)) {
                    relatedIds.push(batch.parent_batch_id);
                }

                const [materials] = await pool.query(
                    `SELECT brm.*, rm.egg_type, rm.provider_lot, rm.egg_color, rm.egg_size,
                            CASE WHEN brm.batch_id = ? THEN 0 ELSE 1 END as is_parent_material
                     FROM batch_raw_materials brm
                     JOIN egg_raw_materials rm ON brm.raw_material_id = rm.id
                     WHERE brm.batch_id IN (?)
                     ORDER BY is_parent_material DESC, brm.id ASC`,
                    [rootBatchId, relatedIds]
                );
                for (const m of materials) {
                    if (m.tarimas_json && typeof m.tarimas_json === 'string') {
                        try { m.tarimas = JSON.parse(m.tarimas_json); } catch (e) { m.tarimas = []; }
                    } else {
                        m.tarimas = m.tarimas_json || [];
                    }
                    if (batch.parent_batch_id) {
                        m.is_initial = (m.batch_id === batch.parent_batch_id);
                        m.is_added = !m.is_initial;
                    } else {
                        const hasAddedOnlyTarimas = Array.isArray(m.tarimas) && m.tarimas.length > 0 && m.tarimas.every(t => t.is_added || t.origin_type === 'agregada');
                        m.is_initial = !hasAddedOnlyTarimas;
                        m.is_added = hasAddedOnlyTarimas;
                    }
                }
                batch.raw_materials = materials;
                const totalMatWeight = materials.reduce((sum, m) => sum + parseFloat(m.quantity_lbs || 0), 0);
                batch.total_input_weight_lbs = Math.max(parseFloat(batch.input_weight_lbs || 0), totalMatWeight);
            } catch (matErr) {
                console.warn(`[getProductionBatches] Error fetching materials for batch ${batch.id}:`, matErr.message);
                batch.raw_materials = [];
                batch.total_input_weight_lbs = parseFloat(batch.input_weight_lbs || 0);
            }

            try {
                const [pkgSum] = await pool.query(
                    'SELECT COALESCE(SUM(total_batch_weight_lbs), 0) as packaged_weight FROM egg_packaging_records WHERE batch_id = ? AND company_id = ?',
                    [batch.id, companyId]
                );
                batch.packaged_weight_lbs = pkgSum[0]?.packaged_weight || 0;
            } catch (pkgErr) {
                console.warn(`[getProductionBatches] Error fetching packaged_weight for batch ${batch.id}:`, pkgErr.message);
                batch.packaged_weight_lbs = 0;
            }

            try {
                const [varCosts] = await pool.query(
                    'SELECT * FROM egg_batch_variable_costs WHERE batch_id = ? AND company_id = ?',
                    [batch.id, companyId]
                );
                batch.variable_costs = varCosts;
            } catch (vcErr) {
                batch.variable_costs = [];
            }

            try {
                const [remanentes] = await pool.query(
                    'SELECT * FROM egg_batch_remanentes WHERE target_batch_id = ? AND company_id = ?',
                    [batch.id, companyId]
                );
                batch.remanentes_used = remanentes;
            } catch (remErr) {
                batch.remanentes_used = [];
            }

            try {
                const [pastLogs] = await pool.query(
                    'SELECT * FROM egg_pasteurization_logs WHERE batch_id = ? AND company_id = ? ORDER BY id ASC',
                    [batch.id, companyId]
                );
                batch.pasteurization_logs = pastLogs;
            } catch (pastErr) {
                batch.pasteurization_logs = [];
            }
        }

        try {
            const [modCounts] = await pool.query(
                'SELECT batch_id, COUNT(*) as cnt FROM egg_batch_modification_logs WHERE company_id = ? GROUP BY batch_id',
                [companyId]
            );
            const modCountMap = new Map(modCounts.map(m => [Number(m.batch_id), Number(m.cnt || 0)]));
            for (const batch of rows) {
                batch.modification_logs_count = modCountMap.get(Number(batch.id)) || 0;
            }
        } catch {
            for (const batch of rows) batch.modification_logs_count = 0;
        }

        try {
            const [costRows] = await pool.query(
                `SELECT batch_id, diesel_cost, electricity_cost, water_cost, labor_cost,
                        packaging_materials_cost, chemicals_cip_cost, supplies_cost, quality_tests_cost, total_cost,
                        raw_material_cost, shell_shrinkage_cost, shell_shrinkage_lbs,
                        gif_allocated_cost, extra_variable_cost, grand_total_cost,
                        net_sellable_lbs, cost_per_lb_base, shrinkage_impact_per_lb,
                        real_cost_per_lb, last_recalculated_at
                 FROM egg_industrial_costs
                 WHERE company_id = ?`,
                [companyId]
            );
            const costMap = new Map(costRows.map((c) => [Number(c.batch_id), c]));
            for (const batch of rows) {
                const c = costMap.get(Number(batch.id));
                if (c) {
                    const plantServicesCost = Math.round(((parseFloat(c.diesel_cost) || 0) + (parseFloat(c.electricity_cost) || 0) + (parseFloat(c.water_cost) || 0) + (parseFloat(c.chemicals_cip_cost) || 0) + (parseFloat(c.quality_tests_cost) || 0)) * 100) / 100;
                    batch.cost_summary = {
                        raw_material_cost: parseFloat(c.raw_material_cost) || 0,
                        packaging_materials_cost: parseFloat(c.packaging_materials_cost) || 0,
                        plant_services_cost: plantServicesCost,
                        diesel_cost: parseFloat(c.diesel_cost) || 0,
                        electricity_cost: parseFloat(c.electricity_cost) || 0,
                        water_cost: parseFloat(c.water_cost) || 0,
                        chemicals_cip_cost: parseFloat(c.chemicals_cip_cost) || 0,
                        supplies_cost: parseFloat(c.supplies_cost) || 0,
                        quality_tests_cost: parseFloat(c.quality_tests_cost) || 0,
                        labor_cost: parseFloat(c.labor_cost) || 0,
                        gif_allocated_cost: parseFloat(c.gif_allocated_cost) || 0,
                        extra_variable_cost: parseFloat(c.extra_variable_cost) || 0,
                        shell_shrinkage_cost: parseFloat(c.shell_shrinkage_cost) || 0,
                        shell_shrinkage_lbs: parseFloat(c.shell_shrinkage_lbs) || 0,
                        grand_total_cost: parseFloat(c.grand_total_cost) || 0,
                        net_sellable_lbs: parseFloat(c.net_sellable_lbs) || 0,
                        cost_per_lb_base: parseFloat(c.cost_per_lb_base) || 0,
                        shrinkage_impact_per_lb: parseFloat(c.shrinkage_impact_per_lb) || 0,
                        real_cost_per_lb: parseFloat(c.real_cost_per_lb) || 0,
                        last_recalculated_at: c.last_recalculated_at || null
                    };
                } else {
                    batch.cost_summary = null;
                }
            }
        } catch (costErr) {
            console.warn('[getProductionBatches] Notice attaching cost_summary:', costErr.message);
            for (const batch of rows) batch.cost_summary = null;
        }

        res.json(rows);
    } catch (error) {
        console.error("Error in getProductionBatches:", error);
        res.status(error.status || 500).json({ message: error.message });
    }
};
module.exports = { getCipLogs, createCipLog, deleteCipLog, quickSanitizeCip, getProductionBatches };
