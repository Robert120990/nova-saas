/**
 * Helper centralizado en frontend para resolver y formatear el límite por empresa
 * a partir del cual una Factura Electrónica (DTE 01) exige identificación del cliente.
 */

export const DEFAULT_FE_ID_LIMIT = 25000;

export function resolveFeIdLimit(companyOrLimit) {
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

export function formatFeIdLimit(limit) {
    const value = resolveFeIdLimit(limit);
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
