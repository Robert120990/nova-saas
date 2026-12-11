export const LBS_TO_KG = 0.453592;
export const CARTONS_PER_BOX = 12;
export const UNITS_PER_CARTON = 30;
export const UNITS_PER_BOX = CARTONS_PER_BOX * UNITS_PER_CARTON;

export const SALE_UNIT_MODES = [
    { value: 'tarima_completa', label: 'Completa' },
    { value: 'tarima_parcial', label: 'Cajas' },
    { value: 'carton', label: 'Cartones (30u)' },
    { value: 'unidad', label: 'Unidades' },
    { value: 'mixto', label: 'Mixto' }
];

export const SALE_UNIT_MODE_MAP = SALE_UNIT_MODES.reduce((acc, m) => {
    acc[m.value] = m.label;
    return acc;
}, {});

export function formatEggUnitsBreakdown({ boxes = 0, cartons = 0, units = 0 } = {}) {
    const b = parseInt(boxes, 10) || 0;
    const c = parseInt(cartons, 10) || 0;
    const u = parseInt(units, 10) || 0;
    const parts = [];
    if (b > 0) parts.push(`${b} cjs`);
    if (c > 0) parts.push(`${c} cart.`);
    if (u > 0) parts.push(`${u} u.`);
    return parts.length > 0 ? parts.join(' + ') : '0 cjs';
}

export const REASON_OPTIONS = [
    {
        value: 'venta_factura',
        label: 'Venta Directa (Factura)',
        shortLabel: 'Venta / Factura',
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
    },
    {
        value: 'merma_dano',
        label: 'Merma / Daño / Quebrado',
        shortLabel: 'Merma Cáscara',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
    },
    {
        value: 'donacion',
        label: 'Donación / Muestra',
        shortLabel: 'Donación',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
    },
    {
        value: 'ajuste_inventario',
        label: 'Ajuste de Inventario',
        shortLabel: 'Ajuste Inv.',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200'
    },
    {
        value: 'otro',
        label: 'Otro Motivo No Productivo',
        shortLabel: 'Otro',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200'
    }
];

export const REASON_MAP = REASON_OPTIONS.reduce((acc, opt) => {
    acc[opt.value] = opt;
    return acc;
}, {});

export const WASTE_SUBTYPE_OPTIONS = [
    {
        value: 'averia_contenedor',
        label: 'Avería en Contenedor / Frío',
        shortLabel: 'Avería Contenedor',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
    },
    {
        value: 'mal_manejo_bodega',
        label: 'Mal Manejo en Bodega / Estiba',
        shortLabel: 'Mal Manejo Bodega',
        badgeClass: 'bg-orange-50 text-orange-700 border-orange-200'
    },
    {
        value: 'averia_venta_despacho',
        label: 'Avería en Carga / Venta / Despacho',
        shortLabel: 'Avería Venta',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
    },
    {
        value: 'mal_manejo_preproceso',
        label: 'Mal Manejo Pre-Proceso / Traslado',
        shortLabel: 'Pre-Proceso',
        badgeClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200'
    },
    {
        value: 'vencimiento_calidad',
        label: 'Vencimiento / Deterioro de Calidad',
        shortLabel: 'Vencimiento / Cal.',
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200'
    },
    {
        value: 'defecto_proveedor',
        label: 'Defecto de Origen (Proveedor)',
        shortLabel: 'Defecto Proveedor',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200'
    },
    {
        value: 'otro_dano',
        label: 'Otro Daño / Quebrado',
        shortLabel: 'Otro Daño',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200'
    }
];

export const WASTE_SUBTYPE_MAP = WASTE_SUBTYPE_OPTIONS.reduce((acc, opt) => {
    acc[opt.value] = opt;
    return acc;
}, {});

export const LOT_STATUS_STYLES = {
    aprobado: { label: 'Aprobado', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    pendiente_aprobacion: { label: 'Pendiente Calidad', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    rechazado: { label: 'Rechazado', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
    cuarentena: { label: 'Cuarentena', cls: 'bg-orange-50 text-orange-700 border-orange-200' }
};

export const formatLbs = (val) => {
    const n = parseFloat(val) || 0;
    return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
};

export const lbsToKg = (val) => {
    const n = (parseFloat(val) || 0) * LBS_TO_KG;
    return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
};
