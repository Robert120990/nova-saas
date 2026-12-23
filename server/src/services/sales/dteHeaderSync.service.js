const round2 = (value) => {
    const num = parseFloat(value);
    if (Number.isNaN(num)) return 0;
    return Math.round((num + Number.EPSILON) * 100) / 100;
};

// Factura (01) is intentionally excluded because MH embeds fuel FOVIAL/COTRANS inside
// resumen.totalGravada, whereas sales_headers stores them in dedicated fovial/cotrans columns.
const SYNCABLE_DTE_TYPES = new Set(['03', '05', '06', '11']);

/**
 * Maps an official DTE resumen payload onto sales_headers columns so the
 * stored sale always mirrors the exact monetary values transmitted to MH.
 */
function buildHeaderSyncFieldsFromDteResumen(dteType, resumen) {
    const normalizedType = String(dteType || '').trim().padStart(2, '0');
    if (!SYNCABLE_DTE_TYPES.has(normalizedType) || !resumen || typeof resumen !== 'object') {
        return null;
    }

    const totalPagar = round2(resumen.totalPagar ?? resumen.montoTotalOperacion ?? 0);
    if (totalPagar < 0) return null;

    const totalExenta = round2(resumen.totalExenta || 0);
    const totalNoSuj = round2(resumen.totalNoSuj || 0);
    const rawGravada = round2(resumen.totalGravada || 0);
    const totalIva = round2(resumen.totalIva || 0);
    const fovial = round2(resumen.fovial || 0);
    const cotrans = round2(resumen.cotrans || 0);
    const ivaRetenido = round2(resumen.ivaRetenido || 0);
    const ivaPercibido = round2(resumen.ivaPercibido || 0);

    if (normalizedType === '11') {
        return {
            total_gravado: rawGravada,
            total_exento: 0,
            total_nosujetas: 0,
            total_iva: 0,
            total_pagar: totalPagar
        };
    }

    // CCF (03), Nota de Crédito (05), Nota de Débito (06)
    return {
        total_gravado: rawGravada,
        total_exento: totalExenta,
        total_nosujetas: totalNoSuj,
        total_iva: totalIva,
        fovial,
        cotrans,
        iva_retenido: ivaRetenido,
        iva_percibido: ivaPercibido,
        total_pagar: totalPagar
    };
}

/**
 * Parses a raw DTE resumen JSON object/string into the normalized summary shape
 * expected by buildHeaderSyncFieldsFromDteResumen.
 */
function extractNormalizedResumenFromDteJson(dteType, rawResumen) {
    if (!rawResumen) return null;
    let res = rawResumen;
    if (typeof rawResumen === 'string') {
        try {
            res = JSON.parse(rawResumen);
        } catch {
            return null;
        }
    }
    if (!res || typeof res !== 'object') return null;

    const normalizedType = String(dteType || '').trim().padStart(2, '0');
    const tributos = Array.isArray(res.tributos) ? res.tributos : [];
    const getTributoValue = (code) => {
        const entry = tributos.find((t) => t && String(t.codigo || '').trim() === code);
        return entry !== undefined && entry !== null ? round2(entry.valor) : null;
    };

    let totalIva = 0;
    if (normalizedType === '11') {
        totalIva = 0;
    } else if (normalizedType === '01') {
        totalIva = round2(res.totalIva || 0);
    } else {
        const ivaTrib = getTributoValue('20');
        totalIva = ivaTrib !== null ? ivaTrib : round2(res.totalIva || 0);
    }

    return {
        totalGravada: round2(res.totalGravada || 0),
        totalExenta: round2(res.totalExenta || 0),
        totalNoSuj: round2(res.totalNoSuj || 0),
        totalIva,
        fovial: getTributoValue('D1') ?? 0,
        cotrans: getTributoValue('C8') ?? 0,
        ivaRetenido: round2(res.ivaRete1 ?? res.ivaRete ?? res.ivaRetenido ?? res.totalIvaRetenido ?? 0),
        ivaPercibido: round2(res.ivaPerci1 ?? res.ivaPerci ?? res.ivaPercibido ?? 0),
        totalPagar: round2(res.totalPagar ?? res.montoTotalOperacion ?? 0)
    };
}

/**
 * Returns only the fiscal tax breakdown fields from a DTE resumen, omitting
 * total_pagar so historical alignments never alter cash-register / sales_payments totals.
 */
function buildTaxOnlyHeaderSyncFieldsFromDteResumen(dteType, resumen) {
    const fields = buildHeaderSyncFieldsFromDteResumen(dteType, resumen);
    if (!fields) return null;
    const { total_pagar: _omitted, ...taxFields } = fields;
    return taxFields;
}

/**
 * Updates sales_headers in place (within the caller's transaction) using the
 * official DTE resumen returned by dte-api.
 */
async function syncSaleHeaderFromDteResumen(connection, saleId, dteType, resumen) {
    if (!connection || !saleId) return false;
    const fields = buildHeaderSyncFieldsFromDteResumen(dteType, resumen);
    if (!fields) return false;

    await connection.query('UPDATE sales_headers SET ? WHERE id = ?', [fields, saleId]);
    return true;
}

module.exports = {
    extractNormalizedResumenFromDteJson,
    buildHeaderSyncFieldsFromDteResumen,
    buildTaxOnlyHeaderSyncFieldsFromDteResumen,
    syncSaleHeaderFromDteResumen
};
