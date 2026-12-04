import { Circle } from 'lucide-react';

const normalizeLabel = (text) =>
    String(text || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ');

const GROUP_SHORT_LABEL_MAP = {
    sistema: 'Sistema',
    catalogos: 'Catál.',
    ventas: 'Ventas',
    crm: 'CRM',
    'cuentas por cobrar': 'CxC',
    'cuentas por pagar': 'CxP',
    compras: 'Compras',
    inventario: 'Invent.',
    contabilidad: 'Contab.',
    'libros de iva': 'IVA',
    gasolinera: 'Gasol.',
    'control de pozo': 'Pozo',
    'huevo industrial': 'Planta',
    industrial: 'Planta',
    'planta de huevo': 'Planta',
    'recursos humanos': 'RRHH',
    seguridad: 'Segur.',
    configuracion: 'Config.',
    'inteligencia artificial': 'IA',
};

const TOP_ITEM_SHORT_LABEL_MAP = {
    '/dashboard': 'Inicio',
    dashboard: 'Inicio',
    '/tutoriales': 'Guías',
    'centro de tutoriales': 'Guías',
};

const buildFallbackShortLabel = (label) => {
    const firstWord = String(label || 'Módulo').trim().split(/\s+/)[0] || 'Módulo';
    return firstWord.length > 7 ? `${firstWord.slice(0, 6)}.` : firstWord;
};

/**
 * Devuelve el icono original del módulo y su etiqueta corta para la barra contraída.
 */
export function getGroupVisualMeta(group) {
    const key = normalizeLabel(group?.label);
    return {
        icon: group?.icon || Circle,
        shortLabel: GROUP_SHORT_LABEL_MAP[key] || buildFallbackShortLabel(group?.label),
    };
}

/**
 * Devuelve el icono original del acceso directo y su etiqueta corta para la barra contraída.
 */
export function getTopItemVisualMeta(item) {
    const pathKey = String(item?.path || '').trim().toLowerCase();
    const labelKey = normalizeLabel(item?.label);
    return {
        icon: item?.icon || Circle,
        shortLabel: TOP_ITEM_SHORT_LABEL_MAP[pathKey] || TOP_ITEM_SHORT_LABEL_MAP[labelKey] || buildFallbackShortLabel(item?.label),
    };
}

/**
 * Determina si una ruta coincide exactamente o como segmento padre de `pathname`.
 */
export function isRouteActive(pathname, path) {
    if (!path || !pathname) return false;
    if (path === '/') return pathname === '/';
    return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * Evalúa recursivamente si algún descendiente del árbol está activo para la ruta actual.
 */
export function hasActiveDescendant(items, pathname) {
    if (!Array.isArray(items) || items.length === 0) return false;
    return items.some((node) => {
        if (!node) return false;
        if (node.path && isRouteActive(pathname, node.path)) return true;
        if (Array.isArray(node.children) && node.children.length > 0) {
            return hasActiveDescendant(node.children, pathname);
        }
        return false;
    });
}
