const pool = require('../config/db');

const CACHE_TTL_MS = 5 * 60 * 1000;
const taxRateCache = new Map();

async function getCompanyIvaRate(companyId, conn = null) {
    const key = Number(companyId);
    if (!key) return 0.13;

    const cached = taxRateCache.get(key);
    if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
        return cached.ivaRate;
    }

    try {
        const db = conn || pool;
        const [rows] = await db.query(
            'SELECT iva_rate FROM tax_configurations WHERE company_id = ? LIMIT 1',
            [key]
        );
        const pct = rows.length > 0 && rows[0].iva_rate !== null && rows[0].iva_rate !== undefined
            ? parseFloat(rows[0].iva_rate)
            : 13;
        const ivaRate = Number.isFinite(pct) && pct >= 0 ? pct / 100 : 0.13;
        taxRateCache.set(key, { ivaRate, ts: Date.now() });
        return ivaRate;
    } catch {
        return 0.13;
    }
}

function invalidateTaxConfigCache(companyId) {
    if (companyId !== undefined && companyId !== null) {
        taxRateCache.delete(Number(companyId));
    } else {
        taxRateCache.clear();
    }
}

module.exports = {
    getCompanyIvaRate,
    invalidateTaxConfigCache
};
