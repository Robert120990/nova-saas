const round2 = (value) => {
    const num = parseFloat(value);
    if (Number.isNaN(num)) return 0;
    return Math.round((num + Number.EPSILON) * 100) / 100;
};

const SYNCABLE_DTE_TYPES = new Set(['01', '03', '05', '06', '11']);

/**
 * Maps an official DTE resumen payload onto sales_headers columns so the
 * stored sale always mirrors the exact monetary values transmitted to MH.
 *
 * For Factura (01), MH reports totalGravada IVA-inclusive while sales_headers
 * stores net taxable base (without IVA) and total_iva separately.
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

    if (normalizedType === '01') {
        const fields = {
            total_gravado: round2(Math.max(0, rawGravada - totalIva)),
            total_exento: totalExenta,
            total_nosujetas: totalNoSuj,
            total_iva: totalIva,
            iva_retenido: ivaRetenido,
            total_pagar: totalPagar
        };
        // Non-exempt Factura (01) embeds FOVIAL/COTRANS inside item price; only overwrite when DTE reports them explicitly.
        if (fovial > 0) fields.fovial = fovial;
        if (cotrans > 0) fields.cotrans = cotrans;
        return fields;
    }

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
    buildHeaderSyncFieldsFromDteResumen,
    syncSaleHeaderFromDteResumen
};
