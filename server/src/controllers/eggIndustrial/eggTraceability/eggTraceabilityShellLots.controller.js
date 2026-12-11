const { pool } = require('./shared');
const { computeLotTarimaAvailability } = require('../../../services/eggIndustrial/eggRawMaterialWriteOff.service');
const { getRealRawEggMetrics } = require('../../../services/eggIndustrial/eggCostsSync.service');

const getAvailableShellEggLots = async (req, res) => {
    try {
        const companyId = req.company_id || req.user?.company_id;
        const search = String(req.query.search || '').trim().toLowerCase();

        const [rawMetrics, [rmRows]] = await Promise.all([
            getRealRawEggMetrics(companyId).catch(() => ({ avg_lbs_per_box: 47.88, real_box_cost: 0 })),
            pool.query(
                `SELECT rm.*, COALESCE(p.nombre, p.nombre_comercial, 'Proveedor') AS provider_name
                 FROM egg_raw_materials rm
                 LEFT JOIN providers p ON rm.provider_id = p.id
                 WHERE rm.company_id = ?
                   AND rm.status = 'aprobado'
                   AND rm.stock_lbs > 0
                 ORDER BY rm.fecha ASC, rm.created_at ASC, rm.id ASC`,
                [companyId]
            )
        ]);

        const fallbackCostPerBox = Number(rawMetrics?.real_box_cost || 0);
        const fallbackLbsPerBox = Number(rawMetrics?.avg_lbs_per_box || 47.88);
        const lots = [];

        for (const rm of rmRows) {
            const availTarimas = await computeLotTarimaAvailability(pool, companyId, rm);
            const activeTarimas = availTarimas.filter(
                (t) => !t.is_depleted && (t.available_total_units > 0 || t.available_lbs > 0.01)
            );
            if (activeTarimas.length === 0) continue;

            const totalAvailBoxes = activeTarimas.reduce((s, t) => s + t.available_boxes, 0);
            const totalAvailCartons = activeTarimas.reduce((s, t) => s + t.available_total_cartons, 0);
            const totalAvailUnits = activeTarimas.reduce((s, t) => s + t.available_total_units, 0);
            const totalAvailLbs = Math.round(activeTarimas.reduce((s, t) => s + t.available_lbs, 0) * 100) / 100;

            const lotObj = {
                raw_material_id: rm.id,
                provider_lot: rm.provider_lot || `LOTE-${rm.id}`,
                provider_name: rm.provider_name,
                fecha: rm.fecha,
                expiration_date: rm.expiration_date || null,
                egg_type: rm.egg_type || 'huevo cáscara',
                egg_color: rm.egg_color || 'blanco',
                egg_size: rm.egg_size || 'Grande',
                egg_classification: rm.egg_classification || null,
                storage_location: rm.storage_location || 'abajo',
                available_tarimas_count: activeTarimas.length,
                available_boxes: totalAvailBoxes,
                available_total_cartons: totalAvailCartons,
                available_total_units: totalAvailUnits,
                available_lbs: totalAvailLbs,
                avg_lbs_per_box: activeTarimas[0]?.avg_lbs_per_box || fallbackLbsPerBox,
                unit_cost_per_box: fallbackCostPerBox,
                tarimas: activeTarimas
            };

            if (search) {
                const haystacks = [
                    lotObj.provider_lot,
                    lotObj.provider_name,
                    lotObj.egg_type,
                    lotObj.egg_size,
                    lotObj.egg_color,
                    ...activeTarimas.map((t) => `${t.barcode} #${t.tarima_number}`)
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                if (!haystacks.includes(search)) continue;
            }

            lots.push(lotObj);
        }

        res.json({
            data: lots,
            metrics: {
                avg_lbs_per_box: fallbackLbsPerBox,
                real_box_cost: fallbackCostPerBox
            }
        });
    } catch (error) {
        console.error('Error in getAvailableShellEggLots:', error);
        res.status(error.status || 500).json({ message: error.message });
    }
};

module.exports = { getAvailableShellEggLots };
