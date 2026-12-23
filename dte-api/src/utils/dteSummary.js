const { round } = require('./calculations');

/**
 * Extracts normalized fiscal summary figures from a generated DTE JSON so
 * the main server can synchronize sales_headers with the exact figures sent to MH.
 */
function extractDteSummary(dte) {
    const tipoDte = String(dte?.identificacion?.tipoDte || '').trim().padStart(2, '0');
    const resumen = dte?.resumen;
    if (!resumen || typeof resumen !== 'object') return null;

    const tributos = Array.isArray(resumen.tributos) ? resumen.tributos : [];
    const getTributoValue = (code) => {
        const entry = tributos.find((t) => t && String(t.codigo) === code);
        return entry ? round(parseFloat(entry.valor) || 0) : 0;
    };

    let totalIva = 0;
    if (tipoDte === '01') {
        totalIva = round(parseFloat(resumen.totalIva) || 0);
    } else if (tipoDte === '03' || tipoDte === '05' || tipoDte === '06') {
        totalIva = getTributoValue('20');
    } else if (tipoDte === '11') {
        totalIva = 0;
    }

    return {
        totalGravada: round(parseFloat(resumen.totalGravada) || 0),
        totalExenta: round(parseFloat(resumen.totalExenta) || 0),
        totalNoSuj: round(parseFloat(resumen.totalNoSuj) || 0),
        totalIva,
        fovial: getTributoValue('D1'),
        cotrans: getTributoValue('C8'),
        ivaRetenido: round(parseFloat(resumen.ivaRete1 ?? resumen.ivaRete ?? resumen.totalIvaRetenido) || 0),
        ivaPercibido: round(parseFloat(resumen.ivaPerci1 ?? resumen.ivaPerci) || 0),
        totalPagar: round(parseFloat(resumen.totalPagar ?? resumen.montoTotalOperacion) || 0)
    };
}

module.exports = {
    extractDteSummary
};
