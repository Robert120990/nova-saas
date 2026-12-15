const { getDteTypeName } = require('../../controllers/sales/salesUtils');

const round2 = (val) => Math.round((parseFloat(val) || 0) * 100) / 100;

const normalizeAmbiente = (amb) => {
    const raw = String(amb || '').trim().toLowerCase();
    if (raw === '01' || raw === 'produccion' || raw === 'production') return 'produccion';
    return 'pruebas';
};

/**
 * Construye un resumen unificado del resultado DTE para respuestas de creación,
 * emisión de Nota de Crédito y regeneración de DTE.
 */
function buildDteResultSummary({
    saleId = null,
    operation = 'sale',
    isNewSale = false,
    tipoDocumento = null,
    dteActive = true,
    dteSuccess = false,
    contingencia = false,
    dteInfo = {},
    dteError = null,
    ambiente = null,
    clienteNombre = null,
    clienteNit = null,
    clienteNrc = null,
    totals = {},
    documentoRelacionado = null,
    recalculatedWithCurrentCustomer = false
} = {}) {
    const cleanObs = Array.isArray(dteInfo?.observaciones)
        ? dteInfo.observaciones.map(o => String(o || '').trim()).filter(Boolean)
        : [];

    let dteStatus = 'NO_APLICA';
    let estadoMH = 'NO_APLICA';
    let aprobado = false;

    if (dteActive) {
        if (contingencia) {
            dteStatus = 'CONTINGENCIA_PENDIENTE';
            estadoMH = 'CONTINGENCIA';
            aprobado = false;
        } else if (dteSuccess) {
            dteStatus = 'ACCEPTED';
            estadoMH = 'APROBADO';
            aprobado = true;
        } else {
            dteStatus = 'REJECTED';
            estadoMH = 'RECHAZADO';
            aprobado = false;
        }
    }

    const tipoDoc = tipoDocumento ? String(tipoDocumento).trim() : null;

    return {
        sale_id: saleId || null,
        operation,
        is_new_sale: Boolean(isNewSale),
        tipo_documento: tipoDoc,
        tipo_documento_nombre: tipoDoc ? getDteTypeName(tipoDoc) : 'Documento Tributario',
        aprobado,
        contingencia: Boolean(contingencia),
        dte_status: dteStatus,
        estado_mh: estadoMH,
        ambiente: normalizeAmbiente(dteInfo?.ambiente || ambiente),
        numero_control: dteInfo?.numero_control || null,
        codigo_generacion: dteInfo?.codigo_generacion || null,
        sello_recepcion: dteInfo?.sello_recepcion || null,
        fh_procesamiento: dteInfo?.fh_procesamiento || null,
        codigo_msg: dteInfo?.codigo_msg || null,
        descripcion_msg: dteInfo?.descripcion_msg || dteError || null,
        observaciones: cleanObs,
        cliente_nombre: clienteNombre || 'Consumidor Final',
        cliente_nit: clienteNit || null,
        cliente_nrc: clienteNrc || null,
        total_gravado: round2(totals.total_gravado),
        total_exento: round2(totals.total_exento),
        total_iva: round2(totals.total_iva),
        fovial: round2(totals.fovial),
        cotrans: round2(totals.cotrans),
        iva_retenido: round2(totals.iva_retenido),
        iva_percibido: round2(totals.iva_percibido),
        total_pagar: round2(totals.total_pagar),
        documento_relacionado: documentoRelacionado || null,
        recalculated_with_current_customer: Boolean(recalculatedWithCurrentCustomer)
    };
}

module.exports = {
    buildDteResultSummary
};
