const pool = require('../config/db');

const VALID_CXC_MODES = ['dte_only', 'hybrid', 'vales_only'];
const CXC_SETTING_KEYS = ['cxc_source_mode', 'creditos_afectan_cxc', 'creditos_afectan_cxc_desde'];

/**
 * Resolves the normalized CxC source mode from explicit setting or legacy flag.
 * @param {string | null | undefined} rawMode
 * @param {boolean} [legacyActive=false]
 * @returns {'dte_only' | 'hybrid' | 'vales_only'}
 */
function normalizeCxcMode(rawMode, legacyActive = false) {
    const trimmed = typeof rawMode === 'string' ? rawMode.trim() : '';
    if (VALID_CXC_MODES.includes(trimmed)) {
        return trimmed;
    }
    return legacyActive ? 'hybrid' : 'dte_only';
}

/**
 * Normalizes an optional YYYY-MM-DD effective start date.
 * @param {string | Date | null | undefined} val
 * @returns {string | null}
 */
function normalizeDesdeFecha(val) {
    if (!val) return null;
    const str = val instanceof Date
        ? (!Number.isNaN(val.getTime()) ? val.toISOString().slice(0, 10) : '')
        : String(val).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(str) ? str : null;
}

/**
 * Builds the normalized CxC branch config object from key-value settings.
 * Both 'hybrid' and 'vales_only' keep closeout credits & DTE linking active.
 * @param {Record<string, string | null | undefined>} kv
 */
function buildConfigFromMap(kv = {}) {
    const legacyActive = kv.creditos_afectan_cxc === '1';
    const mode = normalizeCxcMode(kv.cxc_source_mode, legacyActive);
    const gasActive = mode !== 'dte_only';
    const linkDtesActive = mode !== 'dte_only';
    const desdeFecha = normalizeDesdeFecha(kv.creditos_afectan_cxc_desde);
    return {
        mode,
        gasActive,
        active: gasActive,
        linkDtesActive,
        desdeFecha
    };
}

/**
 * Reads normalized CxC source configuration for a company and branch.
 * Falls back to company-wide row (branch_id IS NULL) if branch-specific row does not exist.
 * @param {number} companyId
 * @param {number | null} branchId
 * @param {object} [queryRunner=pool]
 */
async function getCxcBranchConfig(companyId, branchId, queryRunner = pool) {
    try {
        const [rows] = await queryRunner.query(
            `SELECT setting_key, setting_value
             FROM gas_station_settings
             WHERE company_id = ?
               AND (branch_id = ? OR branch_id IS NULL)
               AND setting_key IN (?)
             ORDER BY (branch_id = ?) ASC`,
            [companyId, branchId || null, CXC_SETTING_KEYS, branchId || null]
        );
        const kv = {};
        for (const row of rows) {
            kv[row.setting_key] = row.setting_value;
        }
        return buildConfigFromMap(kv);
    } catch (error) {
        console.error('[CxcBranchConfig] Error reading gas_station_settings:', error.message);
        return buildConfigFromMap({});
    }
}

/**
 * Batch-loads CxC configuration for multiple branches of a company in one query.
 * @param {number} companyId
 * @param {number[]} branchIds
 * @param {object} [queryRunner=pool]
 * @returns {Promise<Map<number, { mode: string, gasActive: boolean, active: boolean, linkDtesActive: boolean, desdeFecha: string | null }>>}
 */
async function getCxcBranchConfigMap(companyId, branchIds = [], queryRunner = pool) {
    const resultMap = new Map();
    const cleanIds = Array.from(new Set((branchIds || []).map(Number).filter(Boolean)));
    if (!companyId || cleanIds.length === 0) return resultMap;

    try {
        const [rows] = await queryRunner.query(
            `SELECT branch_id, setting_key, setting_value
             FROM gas_station_settings
             WHERE company_id = ?
               AND (branch_id IN (?) OR branch_id IS NULL)
               AND setting_key IN (?)`,
            [companyId, cleanIds, CXC_SETTING_KEYS]
        );

        const globalKv = {};
        const perBranchKv = new Map();
        for (const row of rows) {
            if (row.branch_id === null || row.branch_id === undefined) {
                globalKv[row.setting_key] = row.setting_value;
            } else {
                const bid = Number(row.branch_id);
                if (!perBranchKv.has(bid)) perBranchKv.set(bid, {});
                perBranchKv.get(bid)[row.setting_key] = row.setting_value;
            }
        }

        for (const bid of cleanIds) {
            const merged = { ...globalKv, ...(perBranchKv.get(bid) || {}) };
            resultMap.set(bid, buildConfigFromMap(merged));
        }
    } catch (error) {
        console.error('[CxcBranchConfig] Error batch-reading gas_station_settings:', error.message);
        for (const bid of cleanIds) {
            resultMap.set(bid, buildConfigFromMap({}));
        }
    }
    return resultMap;
}

/**
 * Persists a single setting in gas_station_settings safely even when branch_id is NULL.
 */
async function upsertBranchSetting(queryRunner, companyId, branchId, key, value) {
    if (branchId === null || branchId === undefined) {
        const [updated] = await queryRunner.query(
            `UPDATE gas_station_settings
             SET setting_value = ?, updated_at = NOW()
             WHERE company_id = ? AND branch_id IS NULL AND setting_key = ?`,
            [value, companyId, key]
        );
        if (!updated.affectedRows) {
            await queryRunner.query(
                `INSERT INTO gas_station_settings (company_id, branch_id, setting_key, setting_value)
                 VALUES (?, NULL, ?, ?)`,
                [companyId, key, value]
            );
        }
        return;
    }

    await queryRunner.query(
        `INSERT INTO gas_station_settings (company_id, branch_id, setting_key, setting_value)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()`,
        [companyId, branchId, key, value]
    );
}

/**
 * Saves CxC source mode and effective date for a branch while keeping legacy keys synchronized.
 * @param {number} companyId
 * @param {number | null} branchId
 * @param {{ mode: string, desdeFecha?: string | null }} payload
 * @param {object} [queryRunner=pool]
 */
async function saveCxcBranchConfig(companyId, branchId, { mode, desdeFecha = null } = {}, queryRunner = pool) {
    const normalizedMode = normalizeCxcMode(mode);
    const safeDesde = normalizedMode === 'dte_only' ? null : normalizeDesdeFecha(desdeFecha);
    const legacyFlag = normalizedMode === 'dte_only' ? '0' : '1';

    await upsertBranchSetting(queryRunner, companyId, branchId || null, 'cxc_source_mode', normalizedMode);
    await upsertBranchSetting(queryRunner, companyId, branchId || null, 'creditos_afectan_cxc', legacyFlag);
    await upsertBranchSetting(queryRunner, companyId, branchId || null, 'creditos_afectan_cxc_desde', safeDesde);

    return buildConfigFromMap({
        cxc_source_mode: normalizedMode,
        creditos_afectan_cxc: legacyFlag,
        creditos_afectan_cxc_desde: safeDesde
    });
}

module.exports = {
    VALID_CXC_MODES,
    normalizeCxcMode,
    normalizeDesdeFecha,
    getCxcBranchConfig,
    getCxcBranchConfigMap,
    saveCxcBranchConfig
};
