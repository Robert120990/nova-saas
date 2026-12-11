import { GROUP_MODULE_MAP, ITEM_MODULE_MAP } from '../../../hooks/useMenuItems';

/**
 * Parsea la lista de permisos del usuario autenticado de forma defensiva.
 */
export function parseUserPermissions(user) {
    if (!user?.permissions) return [];
    if (Array.isArray(user.permissions)) return user.permissions;
    try {
        const parsed = JSON.parse(user.permissions);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error('Error parsing permissions:', e);
        return [];
    }
}

/**
 * Evalúa si el usuario tiene permiso para visualizar una opción o contenedor del menú.
 */
export function hasMenuPermission(item, { isSuperAdmin, permissions, userRole }) {
    if (!item) return false;
    if (isSuperAdmin) return true;
    if (item.permission === 'view_tutorials' || item.path === '/tutoriales') {
        return true;
    }
    if (item.permission === 'manage_theme_appearance' || item.path === '/configuracion/tema') {
        return true;
    }
    if (!item.permission) {
        if (Array.isArray(item.children) && item.children.length > 0) {
            return item.children.some((child) =>
                hasMenuPermission(child, { isSuperAdmin, permissions, userRole })
            );
        }
        return true;
    }
    if (item.permission === 'manage_company_modules') {
        return permissions.includes('manage_company_modules') || permissions.includes('manage_system_settings');
    }
    if (item.permission === 'manage_cash_closure') {
        return (
            permissions.includes('manage_cash_closure') ||
            permissions.includes('manage_cash_open_close') ||
            permissions.includes('view_shifts_history') ||
            permissions.includes('process_shifts_arqueo')
        );
    }
    if (item.permission === 'view_dashboard') {
        return (
            permissions.includes('view_dashboard') ||
            permissions.includes('view_dashboard_general') ||
            permissions.includes('view_dashboard_pista') ||
            permissions.includes('view_dashboard_tienda') ||
            permissions.includes('view_dashboard_andelsa') ||
            permissions.includes('view_dashboard_server') ||
            permissions.includes('view_dashboard_energy') ||
            permissions.includes('manage_energy_system')
        );
    }

    const roleLower = String(userRole || '').toLowerCase();
    const isAdminRole = roleLower.includes('admin') || roleLower.includes('geren') || roleLower.includes('supervis');

    if (['manage_customer_agreements', 'view_crm', 'manage_crm_settings'].includes(item.permission)) {
        if (isAdminRole || permissions.includes('manage_sales') || permissions.includes('view_sales')) {
            return true;
        }
    }
    if (item.permission === 'manage_production' || item.permission === 'manage_production_calendar') {
        if (isAdminRole || roleLower.includes('operacion') || permissions.includes('view_industrial_dashboard')) {
            return true;
        }
    }
    if (item.permission === 'manage_ai_tasks') {
        if (isAdminRole || permissions.includes('ai_assistant_access')) {
            return true;
        }
    }
    if (item.permission === 'manage_rh_contratos_laborales') {
        if (
            isAdminRole ||
            permissions.includes('manage_rh_contratos_laborales') ||
            permissions.includes('manage_rh_empleados') ||
            permissions.includes('view_rh')
        ) {
            return true;
        }
    }
    return permissions.includes(item.permission);
}

const isAndelsaSession = (user) =>
    user?.company_id === 9 ||
    (typeof user?.company_name === 'string' && user.company_name.toUpperCase().includes('ANDELSA')) ||
    (typeof window !== 'undefined' && window.location.hostname.includes('andelsa'));

/**
 * Verifica si un módulo padre está habilitado para la empresa activa.
 */
export function isGroupModuleEnabled(group, user) {
    const reqModule = GROUP_MODULE_MAP[group?.label];
    if (!reqModule) return true;

    const isAndelsa = isAndelsaSession(user);
    if (isAndelsa && (reqModule === 'egg_industrial' || reqModule === 'crm')) {
        return true;
    }
    if (Array.isArray(user?.enabled_modules)) {
        return user.enabled_modules.includes(reqModule);
    }
    if (isAndelsa) {
        return ['sales', 'purchases', 'inventory', 'accounting', 'human_resources', 'egg_industrial', 'crm'].includes(reqModule);
    }
    return ['sales', 'purchases', 'inventory', 'accounting', 'human_resources', 'gas_station', 'pozo'].includes(reqModule);
}

/**
 * Verifica si un subítem específico está habilitado según los módulos de la empresa.
 */
export function isPathModuleEnabled(item, user) {
    if (!item?.path) return true;
    const reqMod = ITEM_MODULE_MAP[item.path];
    if (!reqMod) return true;
    if (Array.isArray(user?.enabled_modules)) {
        return user.enabled_modules.includes(reqMod);
    }
    if (reqMod === 'biometric') {
        return user?.company_id === 9 || (typeof user?.company_name === 'string' && user.company_name.toUpperCase().includes('ANDELSA'));
    }
    return true;
}

/**
 * Calcula posición fija a la derecha del botón evitando desbordes verticales del viewport.
 */
export function computeFlyoutPos(targetElement, childCount = 1, mode = 'menu') {
    const rect = targetElement.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    if (mode === 'tooltip') {
        return {
            top: Math.max(10, Math.min(rect.top + rect.height / 2 - 16, viewportHeight - 48)),
            bottom: null,
            left: rect.right + 8,
            maxHeight: 60,
        };
    }

    const estimatedHeight = childCount * 36 + 52;
    const spaceBelow = viewportHeight - rect.top - 16;

    if (spaceBelow >= estimatedHeight || rect.top < viewportHeight / 2) {
        const top = Math.max(10, Math.min(rect.top - 4, viewportHeight - 200));
        return {
            top,
            bottom: null,
            left: rect.right + 6,
            maxHeight: Math.min(viewportHeight - top - 16, viewportHeight - 24),
        };
    }

    const bottom = Math.max(10, viewportHeight - rect.bottom - 4);
    return {
        top: null,
        bottom,
        left: rect.right + 6,
        maxHeight: Math.min(viewportHeight - bottom - 16, viewportHeight - 24),
    };
}
