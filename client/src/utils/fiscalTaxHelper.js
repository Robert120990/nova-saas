/**
 * Utilidades fiscales en frontend para detección normalizada de Gran Contribuyente
 * y consistencia con el cálculo de retención/percepción 1% IVA del backend.
 */

const normalizeText = (val) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function isCompanyGranContribuyente(company) {
    const tipo = normalizeText(company?.tipo_contribuyente);
    return tipo === 'grande' || tipo === 'gran contribuyente';
}

export function isCustomerGranContribuyente(customer) {
    if (!customer) return false;
    const cond = normalizeText(customer.condicion_fiscal);
    if (cond === 'gran contribuyente' || cond === 'grande') return true;
    if (!cond) {
        const tipo = normalizeText(customer.tipo_contribuyente);
        if (tipo === 'gran contribuyente' || tipo === 'grande') return true;
    }
    return false;
}
