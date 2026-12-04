/**
 * Utilidades fiscales centralizadas para detección de Gran Contribuyente
 * y cálculo de Retención 1% de IVA (Art. 162 Código Tributario El Salvador).
 */

const normalizeText = (val) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function isCompanyGranContribuyente(company) {
    const tipo = normalizeText(company?.tipo_contribuyente);
    return tipo === 'grande' || tipo === 'gran contribuyente';
}

function isCustomerGranContribuyente(customer) {
    if (!customer) return false;
    const cond = normalizeText(customer.condicion_fiscal);
    if (cond === 'gran contribuyente' || cond === 'grande') return true;
    if (!cond) {
        const tipo = normalizeText(customer.tipo_contribuyente);
        if (tipo === 'gran contribuyente' || tipo === 'grande') return true;
    }
    return false;
}

function normalizeCondicionFiscal(val) {
    if (val === null || val === undefined || val === '') return val;
    const norm = normalizeText(val);
    if (norm === 'gran contribuyente' || norm === 'grande') return 'gran contribuyente';
    if (norm === 'contribuyente') return 'contribuyente';
    if (norm === 'exento iva') return 'exento IVA';
    if (norm === 'extranjero') return 'extranjero';
    if (norm === 'otro' || norm === 'consumidor final') return 'otro';
    return String(val).trim();
}

function calculateIvaRetention({
    dteType,
    gravadoNeto,
    company,
    customer,
    retencionRate = 0.01,
    forceRetencion = false
}) {
    const type = String(dteType || '');
    const gravado = Number(gravadoNeto) || 0;
    const rate = Number(retencionRate);
    const effectiveRate = (Number.isFinite(rate) && rate > 0) ? rate : 0.01;

    if (!['01', '03', '05', '06'].includes(type)) return 0;
    if (!(gravado >= 100 || forceRetencion)) return 0;

    const nosAgenteRetencion = isCompanyGranContribuyente(company);
    const clienteGC = isCustomerGranContribuyente(customer);

    if ((!nosAgenteRetencion && clienteGC) || forceRetencion) {
        return round2(gravado * effectiveRate);
    }
    return 0;
}

module.exports = {
    isCompanyGranContribuyente,
    isCustomerGranContribuyente,
    normalizeCondicionFiscal,
    calculateIvaRetention
};
