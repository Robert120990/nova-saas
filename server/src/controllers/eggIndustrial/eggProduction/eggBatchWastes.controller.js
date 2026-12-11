const { eggRules, pool } = require('./shared');
const { recalculateBatchCost } = require('../../../services/eggIndustrial/batchCosting.service');

const getBatchWastes = async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await pool.query(
            'SELECT * FROM egg_batch_waste_logs WHERE batch_id = ? AND company_id = ? ORDER BY created_at DESC',
            [id, req.company_id]
        );
        const mapped = rows.map(w => ({
            ...w,
            weight_lbs: parseFloat(w.quantity_lbs || 0),
            notes: w.reason || ''
        }));
        res.json(mapped);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const createBatchWaste = async (req, res) => {
    try {
        const { id } = req.params;
        const { stage, waste_type, quantity_lbs, weight_lbs, reason, notes, operator_name } = req.body;
        const company_id = req.company_id;

        await eggRules.owned(pool, 'egg_production_batches', id, company_id);
        const qty = eggRules.number(quantity_lbs ?? weight_lbs, 'Peso de remanente', 0.001);
        if (qty <= 0) return res.status(400).json({ message: 'La cantidad de merma debe ser mayor a cero.' });

        const wasteReason = reason || notes || null;
        const [result] = await pool.query(
            `INSERT INTO egg_batch_waste_logs (company_id, batch_id, stage, waste_type, quantity_lbs, reason, operator_name)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [company_id, id, stage || 'quebraje', waste_type || 'merma_operativa', qty, wasteReason, operator_name || req.user?.nombre || null]
        );

        await pool.query(
            `INSERT INTO egg_industrial_events (company_id, event_type, severity, description, payload, operator_name)
             VALUES (?, 'waste.logged', 'info', ?, ?, ?)`,
            [
                company_id,
                `Registrada merma de ${qty} Lbs en etapa ${stage} para lote #${id}.`,
                JSON.stringify({ waste_id: result.insertId, batch_id: parseInt(id), quantity_lbs: qty, stage, reason: wasteReason }),
                operator_name || req.user?.nombre || 'Operador'
            ]
        );

        try {
            await recalculateBatchCost(company_id, id);
        } catch (costErr) {
            console.error('[batchCosting] Error recalculating after createBatchWaste:', costErr.message);
        }

        res.status(201).json({ id: result.insertId, success: true, message: 'Merma registrada exitosamente.' });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const updateBatchWaste = async (req, res) => {
    try {
        const targetId = req.params.wasteId || req.params.id;
        const { stage, waste_type, quantity_lbs, weight_lbs, reason, notes, operator_name } = req.body;
        const qty = parseFloat(quantity_lbs ?? weight_lbs ?? 0);
        const wasteReason = reason ?? notes ?? null;

        const [wRows] = await pool.query('SELECT batch_id FROM egg_batch_waste_logs WHERE id = ? AND company_id = ?', [targetId, req.company_id]);
        await pool.query(
            `UPDATE egg_batch_waste_logs
             SET stage = COALESCE(?, stage),
                 waste_type = COALESCE(?, waste_type),
                 quantity_lbs = CASE WHEN ? > 0 THEN ? ELSE quantity_lbs END,
                 reason = COALESCE(?, reason),
                 operator_name = COALESCE(?, operator_name)
             WHERE id = ? AND company_id = ?`,
            [stage || null, waste_type || null, qty, qty, wasteReason, operator_name || null, targetId, req.company_id]
        );
        if (wRows[0]?.batch_id) {
            try {
                await recalculateBatchCost(req.company_id, wRows[0].batch_id);
            } catch (costErr) {
                console.error('[batchCosting] Error recalculating after updateBatchWaste:', costErr.message);
            }
        }
        res.json({ success: true, message: 'Merma actualizada exitosamente.' });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const deleteBatchWaste = async (req, res) => {
    try {
        const targetId = req.params.wasteId || req.params.id;
        const [wRows] = await pool.query('SELECT batch_id FROM egg_batch_waste_logs WHERE id = ? AND company_id = ?', [targetId, req.company_id]);
        await pool.query('DELETE FROM egg_batch_waste_logs WHERE id = ? AND company_id = ?', [targetId, req.company_id]);
        if (wRows[0]?.batch_id) {
            try {
                await recalculateBatchCost(req.company_id, wRows[0].batch_id);
            } catch (costErr) {
                console.error('[batchCosting] Error recalculating after deleteBatchWaste:', costErr.message);
            }
        }
        res.json({ success: true, message: 'Registro de merma eliminado.' });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

module.exports = { getBatchWastes, createBatchWaste, updateBatchWaste, deleteBatchWaste };
