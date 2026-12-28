import { GROUP_MODULE_MAP, ITEM_MODULE_MAP } from '../../hooks/useMenuItems';

export const MAX_OPEN_TABS = 10;
export const MAX_ALIVE_TABS = 6;
export const STALE_REFETCH_THRESHOLD_MS = 15000;

export const STATIC_ROUTE_META = {
    '/dashboard': { label: 'Dashboard', icon: 'LayoutDashboard' },
    '/tutoriales': { label: 'Tutoriales', icon: 'GraduationCap' },
    '/seguridad/atajos': { label: 'Atajos de Teclado', icon: 'Keyboard' },
    '/soporte/tickets': { label: 'Tickets de Soporte', icon: 'Ticket' },
    '/notificaciones': { label: 'Notificaciones', icon: 'Bell' },
    '/changelog': { label: 'Novedades', icon: 'Sparkles' },
    '/ai-tasks': { label: 'Tareas IA', icon: 'Bot' },
    '/ventas/nueva': { label: 'Terminal POS', icon: 'ShoppingCart' },
    '/ventas': { label: 'Historial de Ventas', icon: 'History' },
    '/ventas/cierre': { label: 'Cierre de Caja', icon: 'Calculator' },
    '/compras': { label: 'Compras', icon: 'ShoppingCart' },
    '/compras/gastos': { label: 'Gastos', icon: 'Receipt' },
    '/products': { label: 'Productos', icon: 'Package' },
    '/customers': { label: 'Clientes', icon: 'Users' },
    '/providers': { label: 'Proveedores', icon: 'Truck' },
    '/users': { label: 'Usuarios', icon: 'Users' },
    '/roles': { label: 'Roles y Permisos', icon: 'Shield' },
    '/companies': { label: 'Empresas', icon: 'Building2' },
    '/branches': { label: 'Sucursales', icon: 'GitBranch' },
    '/pos': { label: 'Puntos de Venta', icon: 'Monitor' },
    '/gas-station/cierre-lecturas': { label: 'Cierre de Pista', icon: 'Fuel' },
    '/gas-station/pedidos': { label: 'Pedidos Combustible', icon: 'Fuel' },
    '/gas-station/historial-lecturas': { label: 'Historial Lecturas', icon: 'History' },
    '/contabilidad/partidas': { label: 'Partidas Contables', icon: 'BookOpen' },
    '/contabilidad/cuentas': { label: 'Catálogo de Cuentas', icon: 'Layers' },
    '/inventario/kardex': { label: 'Kardex', icon: 'ClipboardList' },
    '/inventario/traslados': { label: 'Traslados', icon: 'ArrowLeftRight' },
    '/inventario/movimientos': { label: 'Ajustes Inventario', icon: 'PackageCheck' },
    '/inventario/fisico': { label: 'Inventario Físico', icon: 'Boxes' },
    '/restaurant/comandas': { label: 'Comandas', icon: 'UtensilsCrossed' },
    '/restaurant/kds': { label: 'Cocina KDS', icon: 'Monitor' },
    '/restaurant/consultas': { label: 'Historial Comandas', icon: 'History' },
    '/restaurant/config': { label: 'Config. Restaurante', icon: 'Settings' },
    '/configuracion/tema': { label: 'Tema y Apariencia', icon: 'Palette' },
    '/seguridad/camaras': { label: 'Cámaras / Monitoreo', icon: 'Video' },
    '/pozo/servicios': { label: 'Servicios Pozo', icon: 'Wrench' },
    '/pozo/despachos': { label: 'Despachos Pozo', icon: 'Truck' },
    '/pozo/corte': { label: 'Corte de Pozo', icon: 'Calculator' },
    '/pozo/entregas-efectivo': { label: 'Entregas Efectivo Pozo', icon: 'Wallet' },
    '/pozo/cuotas': { label: 'Cuota Anual m³', icon: 'Gauge' },
    '/pozo/reporte': { label: 'Reporte de Pozo', icon: 'FileText' },
};

const RH_REPORT_LABELS = {
    isss: 'Reporte ISSS',
    afp: 'Reporte AFP',
    renta: 'Reporte Renta',
    planilla: 'Reporte Planilla',
    empleados: 'Reporte Empleados',
    acciones: 'Acciones Personal',
    rotacion: 'Rotación Personal',
    constancia: 'Constancia Sueldo',
};

export function normalizeTabId(pathname) {
    if (!pathname || pathname === '/') return '/dashboard';
    const clean = String(pathname).split('?')[0].split('#')[0].replace(/\/+$/, '');
    return clean || '/dashboard';
}

function prettifySegment(pathname) {
    const clean = normalizeTabId(pathname);
    if (clean.startsWith('/rh/reportes/')) {
        const key = clean.split('/').pop();
        return RH_REPORT_LABELS[key] || `Reporte RRHH (${key})`;
    }
    const last = clean.split('/').filter(Boolean).pop() || 'Inicio';
    return last
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function resolveTabMeta(pathname, flatItems = []) {
    const id = normalizeTabId(pathname);
    const matched = Array.isArray(flatItems)
        ? flatItems.find((item) => item?.path && normalizeTabId(item.path) === id)
        : null;

    if (matched) {
        return {
            id,
            label: matched.label || STATIC_ROUTE_META[id]?.label || prettifySegment(id),
            icon: typeof matched.icon === 'string'
                ? matched.icon
                : (STATIC_ROUTE_META[id]?.icon || 'FileText'),
        };
    }

    if (STATIC_ROUTE_META[id]) {
        return { id, ...STATIC_ROUTE_META[id] };
    }

    if (id.startsWith('/rh/reportes/')) {
        return { id, label: prettifySegment(id), icon: 'BarChart3' };
    }

    return { id, label: prettifySegment(id), icon: 'FileText' };
}

function parseUserPermissions(user) {
    if (!user?.permissions) return [];
    if (Array.isArray(user.permissions)) return user.permissions;
    try {
        const parsed = JSON.parse(user.permissions);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function isPathAllowedForUser(pathname, user, flatItems = []) {
    if (!user) return false;
    const id = normalizeTabId(pathname);
    if (id === '/dashboard' || id === '/tutoriales' || id === '/seguridad/atajos') return true;
    if (user.role === 'SuperAdmin') return true;

    const permissions = parseUserPermissions(user);
    const matched = Array.isArray(flatItems)
        ? flatItems.find((item) => item?.path && normalizeTabId(item.path) === id)
        : null;

    if (!matched) return true;

    if (matched.permission_key) {
        const perm = matched.permission_key;
        const userRole = (user?.role || '').toLowerCase();
        const isAdminRole = userRole.includes('admin') || userRole.includes('geren') || userRole.includes('supervis');

        if (
            perm === 'view_tutorials' ||
            id === '/tutoriales' ||
            perm === 'manage_theme_appearance' ||
            id === '/configuracion/tema'
        ) {
            // Siempre visible para todos los roles
        } else if (perm === 'manage_company_modules') {
            if (!permissions.includes('manage_company_modules') && !permissions.includes('manage_system_settings')) {
                return false;
            }
        } else if (perm === 'manage_cash_closure') {
            const hasCash = permissions.includes('manage_cash_closure') ||
                permissions.includes('manage_cash_open_close') ||
                permissions.includes('view_shifts_history') ||
                permissions.includes('process_shifts_arqueo');
            if (!hasCash) return false;
        } else if (perm === 'view_dashboard') {
            const hasDash = permissions.includes('view_dashboard') ||
                permissions.includes('view_dashboard_general') ||
                permissions.includes('view_dashboard_pista') ||
                permissions.includes('view_dashboard_tienda') ||
                permissions.includes('view_dashboard_andelsa') ||
                permissions.includes('view_dashboard_server') ||
                permissions.includes('view_dashboard_energy') ||
                permissions.includes('manage_energy_system');
            if (!hasDash) return false;
        } else if (perm === 'manage_customer_agreements' || perm === 'view_crm' || perm === 'manage_crm_settings') {
            if (!isAdminRole && !permissions.includes(perm) && !permissions.includes('manage_sales') && !permissions.includes('view_sales')) {
                return false;
            }
        } else if (perm === 'manage_production' || perm === 'manage_production_calendar') {
            if (!isAdminRole && !userRole.includes('operacion') && !permissions.includes(perm) && !permissions.includes('view_industrial_dashboard')) {
                return false;
            }
        } else if (perm === 'manage_ai_tasks') {
            if (!isAdminRole && !permissions.includes(perm) && !permissions.includes('ai_assistant_access')) {
                return false;
            }
        } else if (perm === 'manage_rh_contratos_laborales') {
            if (!isAdminRole && !permissions.includes(perm) && !permissions.includes('manage_rh_empleados') && !permissions.includes('view_rh')) {
                return false;
            }
        } else if (!permissions.includes(perm)) {
            return false;
        }
    }

    // Validar módulo habilitado en la empresa
    const isAndelsaContext = user?.company_id === 9 ||
        (typeof user?.company_name === 'string' && user.company_name.toUpperCase().includes('ANDELSA')) ||
        (typeof window !== 'undefined' && Boolean(window?.location?.hostname?.includes('andelsa')));
    const enabledModules = Array.isArray(user.enabled_modules) ? user.enabled_modules : null;
    if (enabledModules) {
        const itemMod = ITEM_MODULE_MAP[id];
        if (itemMod) {
            const andelsaExempt = isAndelsaContext && (itemMod === 'egg_industrial' || itemMod === 'crm');
            if (!andelsaExempt && !enabledModules.includes(itemMod)) {
                return false;
            }
        }
        if (matched.parent_id) {
            let curr = matched;
            const visited = new Set();
            while (curr?.parent_id && !visited.has(curr.id)) {
                visited.add(curr.id);
                const parent = flatItems.find((f) => f.id === curr.parent_id);
                if (!parent) break;
                curr = parent;
            }
            const reqMod = curr?.label ? GROUP_MODULE_MAP[curr.label] : null;
            const andelsaExempt = isAndelsaContext && (reqMod === 'egg_industrial' || reqMod === 'crm');
            if (reqMod && !andelsaExempt && !enabledModules.includes(reqMod)) {
                return false;
            }
        }
    }

    return true;
}

export function getTabsStorageKey(user) {
    if (!user?.id) return null;
    return `workspace_tabs_v1:${user.id}:${user.company_id || 0}:${user.branch_id || 0}`;
}
