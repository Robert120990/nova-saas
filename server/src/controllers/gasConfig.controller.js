const pool = require('../config/db');
const {
    VALID_CXC_MODES,
    normalizeCxcMode,
    saveCxcBranchConfig
} = require('../services/cxcBranchConfig.service');

const CXC_MANAGED_KEYS = new Set([
    'cxc_source_mode',
    'creditos_afectan_cxc',
    'creditos_afectan_cxc_desde'
]);

exports.getSettings = async (req, res) => {
    try {
        const branchId = req.user?.branch_id || null;
        const [rows] = await pool.query(
            'SELECT setting_key, setting_value FROM gas_station_settings WHERE company_id = ? AND (branch_id = ? OR (branch_id IS NULL AND ? IS NULL))',
            [req.company_id, branchId, branchId]
        );
        const settings = {};
        rows.forEach(r => { settings[r.setting_key] = r.setting_value; });
        settings.cxc_source_mode = normalizeCxcMode(
            settings.cxc_source_mode,
            settings.creditos_afectan_cxc === '1'
        );
        res.json(settings);
    } catch (error) {
        console.error('Error fetching gas station settings:', error.message);
        res.status(500).json({ error: 'Error al obtener configuración' });
    }
};

exports.updateSettings = async (req, res) => {
    try {
        const branchId = req.user?.branch_id || null;
        const entries = req.body || {};

        if (entries.cxc_source_mode !== undefined) {
            const rawMode = String(entries.cxc_source_mode).trim();
            if (!VALID_CXC_MODES.includes(rawMode)) {
                return res.status(400).json({ error: 'Modo de CxC inválido' });
            }
            await saveCxcBranchConfig(req.company_id, branchId, {
                mode: rawMode,
                desdeFecha: entries.creditos_afectan_cxc_desde ?? null
            });
        }

        for (const [key, value] of Object.entries(entries)) {
            if (entries.cxc_source_mode !== undefined && CXC_MANAGED_KEYS.has(key)) {
                continue;
            }
            if (value !== undefined) {
                await pool.query(
                    `INSERT INTO gas_station_settings (company_id, branch_id, setting_key, setting_value)
                     VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()`,
                    [req.company_id, branchId, key, value]
                );
            }
        }

        res.json({ message: 'Configuración actualizada' });
    } catch (error) {
        console.error('Error updating gas station settings:', error.message);
        res.status(500).json({ error: 'Error al actualizar configuración' });
    }
};
