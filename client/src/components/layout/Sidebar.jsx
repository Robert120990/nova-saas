import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react';
import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { useMenuItems } from '../../hooks/useMenuItems';
import { useSafeNavigate } from '../../hooks/useSafeNavigate';
import {
    SidebarFlyout,
    SidebarNav,
    hasActiveDescendant,
    parseUserPermissions,
    hasMenuPermission,
    isGroupModuleEnabled,
    isPathModuleEnabled,
    computeFlyoutPos,
} from './sidebar/index.js';

const Sidebar = ({ onOpenSearch, isMobileOpen = false, onCloseMobile }) => {
    const { user } = useAuth();
    const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem('sidebar-collapsed') === 'true');
    const effectiveCollapsed = isMobileOpen ? false : isCollapsed;

    useEffect(() => {
        localStorage.setItem('sidebar-collapsed', isCollapsed);
    }, [isCollapsed]);

    const permissions = useMemo(() => parseUserPermissions(user), [user]);
    const isSuperAdmin = user?.role === 'SuperAdmin';
    const location = useLocation();
    const { handleSafeLinkClick, safeNavigate } = useSafeNavigate();

    const [expandedGroups, setExpandedGroups] = useState({});
    const [expandedItems, setExpandedItems] = useState({});
    const [flyout, setFlyout] = useState(null);
    const hoverTimeoutRef = useRef(null);

    const hasPermission = useCallback(
        (item) => hasMenuPermission(item, { isSuperAdmin, permissions, userRole: user?.role }),
        [isSuperAdmin, permissions, user?.role]
    );
    const isGroupEnabled = useCallback((group) => isGroupModuleEnabled(group, user), [user]);
    const isItemEnabled = useCallback((item) => isPathModuleEnabled(item, user), [user]);

    const { data: settings } = useQuery({
        queryKey: ['system-settings'],
        queryFn: async () => (await axios.get('/api/settings')).data,
    });
    const { syncCompanyDefault } = useTheme();
    useEffect(() => {
        if (settings?.theme_preset) {
            syncCompanyDefault(settings.theme_preset, settings.theme_custom_json);
        }
    }, [settings?.theme_preset, settings?.theme_custom_json, syncCompanyDefault]);
    const { topLevelItems, menuConfig } = useMenuItems();

    const [versionInfo, setVersionInfo] = useState(() => ({
        commit: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '...',
        version: typeof __APP_SEMANTIC_VERSION__ !== 'undefined' ? __APP_SEMANTIC_VERSION__ : '',
    }));

    useEffect(() => {
        fetch('/api/health', { headers: { 'Cache-Control': 'no-cache' } })
            .then((r) => r.json())
            .then((d) => {
                if (d && (d.commit || d.version)) {
                    setVersionInfo({ commit: d.commit || d.version || '?', version: d.appVersion || '' });
                }
            })
            .catch(() => {});
    }, []);

    // Auto-expandir únicamente el grupo/subcarpeta que contiene la ruta activa
    useEffect(() => {
        if (!menuConfig) return;
        menuConfig.forEach((group) => {
            if (!isGroupEnabled(group)) return;
            if (hasActiveDescendant(group.children, location.pathname)) {
                setExpandedGroups((prev) => (prev[group.id] ? prev : { ...prev, [group.id]: true }));
            }
            group.children?.forEach((child) => {
                if (!child.path && hasActiveDescendant(child.children, location.pathname)) {
                    setExpandedItems((prev) => (prev[child.id] ? prev : { ...prev, [child.id]: true }));
                }
            });
        });
    }, [location.pathname, menuConfig, isGroupEnabled]);

    useEffect(() => {
        setFlyout(null);
    }, [effectiveCollapsed, location.pathname]);

    useEffect(() => () => {
        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    }, []);

    const cancelCloseFlyout = useCallback(() => {
        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    }, []);

    const scheduleCloseFlyout = useCallback(() => {
        cancelCloseFlyout();
        hoverTimeoutRef.current = setTimeout(() => setFlyout(null), 150);
    }, [cancelCloseFlyout]);

    const closeFlyoutNow = useCallback(() => {
        cancelCloseFlyout();
        setFlyout(null);
    }, [cancelCloseFlyout]);

    const openFlyout = (targetEl, item, { mode = 'menu', children = null, meta = null } = {}) => {
        if (!targetEl || !item) return;
        const list = children ?? item.children ?? [];
        if (mode === 'menu' && list.length === 0) return;
        cancelCloseFlyout();
        setFlyout({
            item,
            children: list,
            mode,
            meta,
            pos: computeFlyoutPos(targetEl, list.length, mode),
        });
    };

    const handleExpandedGroupClick = async (group, children) => {
        setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }));
        if (children.length === 1 && children[0].path && !(children[0].children?.length > 0)) {
            const ok = await safeNavigate(children[0].path);
            if (ok && isMobileOpen && onCloseMobile) onCloseMobile();
        }
    };

    const handleCollapsedGroupClick = async (e, group, children, meta) => {
        if (children.length === 1 && children[0].path && !(children[0].children?.length > 0)) {
            const ok = await safeNavigate(children[0].path);
            if (ok) closeFlyoutNow();
            return;
        }
        if (flyout?.item?.id === group.id && flyout?.mode === 'menu') {
            closeFlyoutNow();
        } else {
            openFlyout(e.currentTarget, group, { mode: 'menu', children, meta });
        }
    };

    const visibleTopItems = useMemo(
        () => topLevelItems.filter(hasPermission),
        [topLevelItems, hasPermission]
    );

    const visibleGroups = useMemo(() => {
        return menuConfig.reduce((acc, group) => {
            if (group.hideInMenu || !isGroupEnabled(group)) return acc;
            const children = group.children.filter(
                (c) => !c.hideInMenu && hasPermission(c) && isItemEnabled(c)
            );
            if (children.length > 0) acc.push({ group, children });
            return acc;
        }, []);
    }, [menuConfig, isGroupEnabled, hasPermission, isItemEnabled]);

    const sidebarContent = (
        <aside
            data-theme-shell="sidebar"
            onMouseLeave={scheduleCloseFlyout}
            className={`${effectiveCollapsed ? 'w-[66px]' : 'w-[228px]'} bg-slate-900 text-slate-300 flex flex-col h-full border-r border-slate-800 transition-all duration-200 ease-in-out relative`}
        >
            {/* Header */}
            <div className={`border-b border-slate-800/70 ${effectiveCollapsed ? 'px-1.5 py-2.5 flex flex-col items-center gap-2' : 'px-3 py-2.5 flex items-center justify-between gap-2'}`}>
                <div className={`flex items-center gap-2.5 min-w-0 ${effectiveCollapsed ? 'justify-center' : ''}`}>
                    {settings?.logo_url ? (
                        <img src={settings.logo_url} alt="Logo" className="h-7 w-7 object-contain rounded-md shrink-0" />
                    ) : (
                        <div className="w-7 h-7 bg-indigo-600 rounded-lg flex items-center justify-center text-white text-xs font-extrabold shadow-md shadow-indigo-600/25 shrink-0">
                            {(settings?.system_name || 'SAAS').charAt(0).toUpperCase()}
                        </div>
                    )}
                    {!effectiveCollapsed && (
                        <h1 className="text-xs font-extrabold text-white tracking-wider uppercase truncate">
                            {settings?.system_name || 'SAAS SV'}
                        </h1>
                    )}
                </div>

                {effectiveCollapsed ? (
                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setIsCollapsed(false)}
                            className="p-1.5 rounded-lg bg-slate-800/70 border border-slate-700/60 text-slate-300 hover:text-white hover:bg-indigo-600/25 hover:border-indigo-500/40 transition-colors"
                            title="Expandir menú lateral"
                            aria-label="Expandir menú lateral"
                        >
                            <PanelLeftOpen size={14} />
                        </button>
                        <button
                            type="button"
                            onClick={onOpenSearch}
                            className="p-1.5 rounded-lg bg-slate-800/70 border border-slate-700/60 text-slate-300 hover:text-white hover:bg-indigo-600/25 hover:border-indigo-500/40 transition-colors"
                            title="Buscar en menú (Ctrl+K)"
                            aria-label="Buscar en menú"
                        >
                            <Search size={14} />
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => (isMobileOpen && onCloseMobile ? onCloseMobile() : setIsCollapsed(true))}
                        className="p-1.5 rounded-lg bg-slate-800/60 border border-slate-700/60 text-slate-400 hover:text-white hover:bg-indigo-600/20 hover:border-indigo-500/40 transition-colors shrink-0"
                        title={isMobileOpen ? 'Cerrar menú' : 'Contraer a barra compacta'}
                        aria-label={isMobileOpen ? 'Cerrar menú' : 'Contraer menú'}
                    >
                        <span className="md:hidden"><X size={16} /></span>
                        <span className="hidden md:block"><PanelLeftClose size={15} /></span>
                    </button>
                )}
            </div>

            {/* Buscador rápido en modo expandido */}
            {!effectiveCollapsed && (
                <div className="px-2.5 pt-2 pb-1.5">
                    <button
                        type="button"
                        onClick={onOpenSearch}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/60 hover:border-indigo-500/40 text-slate-400 hover:text-slate-200 transition-colors"
                        title="Buscar módulo o pantalla (Ctrl+K)"
                    >
                        <span className="flex items-center gap-2 text-[11px] font-medium truncate">
                            <Search size={13} className="shrink-0 text-slate-400" />
                            <span>Buscar menú...</span>
                        </span>
                        <kbd className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-900/90 text-slate-400 border border-slate-700/70 shrink-0">
                            Ctrl K
                        </kbd>
                    </button>
                </div>
            )}

            <SidebarNav
                effectiveCollapsed={effectiveCollapsed}
                isMobileOpen={isMobileOpen}
                pathname={location.pathname}
                visibleTopItems={visibleTopItems}
                visibleGroups={visibleGroups}
                expandedGroups={expandedGroups}
                expandedItems={expandedItems}
                setExpandedItems={setExpandedItems}
                flyout={flyout}
                onOpenFlyout={openFlyout}
                onScheduleCloseFlyout={scheduleCloseFlyout}
                onCloseFlyoutNow={closeFlyoutNow}
                onExpandedGroupClick={handleExpandedGroupClick}
                onCollapsedGroupClick={handleCollapsedGroupClick}
                onCloseMobile={onCloseMobile}
                handleSafeLinkClick={handleSafeLinkClick}
                isItemEnabled={isItemEnabled}
                hasPermission={hasPermission}
            />

            {/* Footer compacto de versión */}
            <div className="border-t border-slate-800/70 bg-slate-950/35 px-2.5 py-1.5 shrink-0">
                <NavLink
                    to="/changelog"
                    title={`Historial de cambios · Commit ${versionInfo.commit}${versionInfo.version ? ` (${versionInfo.version})` : ''}`}
                    onClick={(e) => handleSafeLinkClick(e, '/changelog', () => onCloseMobile && onCloseMobile())}
                    className={`flex items-center ${effectiveCollapsed ? 'justify-center' : 'justify-between'} text-[10px] font-mono text-slate-400 hover:text-indigo-300 transition-colors`}
                >
                    {effectiveCollapsed ? (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 font-bold text-[9px]">
                            {versionInfo.version ? versionInfo.version.split('.').slice(0, 2).join('.') : versionInfo.commit.slice(0, 4)}
                        </span>
                    ) : (
                        <>
                            <span className="truncate">v {versionInfo.commit}</span>
                            {versionInfo.version && (
                                <span className="text-indigo-300 font-bold bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.5 rounded text-[9.5px]">
                                    {versionInfo.version}
                                </span>
                            )}
                        </>
                    )}
                </NavLink>
            </div>

            {!isMobileOpen && (
                <SidebarFlyout
                    flyout={flyout}
                    pathname={location.pathname}
                    onMouseEnter={cancelCloseFlyout}
                    onMouseLeave={scheduleCloseFlyout}
                    onClose={closeFlyoutNow}
                    onCloseMobile={onCloseMobile}
                    handleSafeLinkClick={handleSafeLinkClick}
                    isItemEnabled={isItemEnabled}
                    hasPermission={hasPermission}
                />
            )}
        </aside>
    );

    return (
        <>
            <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>

            {isMobileOpen && (
                <div className="fixed inset-0 z-50 md:hidden flex">
                    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={onCloseMobile} />
                    <div className="relative z-50 h-full w-[260px] max-w-[82vw]">{sidebarContent}</div>
                </div>
            )}
        </>
    );
};

export default Sidebar;
