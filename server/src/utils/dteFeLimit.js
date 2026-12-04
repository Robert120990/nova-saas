/**
 * Utilidad centralizada para el límite configurable por empresa de identificación
 * del receptor en Factura Electrónica (DTE tipo 01).
 *
 * Por normativa vigente en El Salvador (reforma Art. 114 lit. b num. 7 CT,
 * Decreto Legislativo No. 94 de sept. 2024), el valor por defecto es $25,000.00.
 */

const DEFAULT_FE_ID_LIMIT = 25000;

let ensureColumnPromise = null;

function resolveFeIdLimit(companyOrLimit) {
    const raw = (companyOrLimit && typeof companyOrLimit === 'object')
        ? companyOrLimit.dte_fe_id_limit
        : companyOrLimit;

    if (raw === null || raw === undefined || raw === '') {
        return DEFAULT_FE_ID_LIMIT;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
        return DEFAULT_FE_ID_LIMIT;
    }
    return parsed;
}

function formatFeIdLimit(limit) {
    const value = resolveFeIdLimit(limit);
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function ensureCompanyFeIdLimitColumn(pool) {
    if (!pool) return;
    if (!ensureColumnPromise) {
        ensureColumnPromise = (async () => {
            try {
                const [rows] = await pool.query(
                    `SELECT COLUMN_NAME
                     FROM INFORMATION_SCHEMA.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE()
                       AND TABLE_NAME = 'companies'
                       AND COLUMN_NAME = 'dte_fe_id_limit'`
                );
                if (!rows || rows.length === 0) {
                    await pool.query(
                        'ALTER TABLE `companies` ADD COLUMN `dte_fe_id_limit` DECIMAL(12,2) NOT NULL DEFAULT 25000.00 AFTER `dte_active`'
                    );
                }
            } catch (err) {
                // Permitir reintento en llamadas posteriores si falló temporalmente
                ensureColumnPromise = null;
                console.warn('[dteFeLimit] No se pudo verificar/crear companies.dte_fe_id_limit:', err.message);
            }
        })();
    }
    await ensureColumnPromise;
}

function parseFeIdLimitInput(val) {
    if (val === null || val === undefined || val === '') return DEFAULT_FE_ID_LIMIT;
    const parsed = Number(val);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999999.99) return null;
    return Number(parsed.toFixed(2));
}

module.exports = {
    DEFAULT_FE_ID_LIMIT,
    resolveFeIdLimit,
    formatFeIdLimit,
    parseFeIdLimitInput,
    ensureCompanyFeIdLimitColumn
};
