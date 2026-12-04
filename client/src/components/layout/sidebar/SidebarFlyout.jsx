import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { hasActiveDescendant } from './sidebarMeta';

/**
 * Calcula las opciones visibles dentro de un nodo del menú manteniendo subcarpetas válidas.
 */
function collectVisibleEntries(children = [], isItemEnabled, hasPermission) {
    return (Array.isArray(children) ? children : []).reduce((acc, child) => {
        if (!child || child.hideInMenu || !isItemEnabled(child) || !hasPermission(child)) {
            return acc;
        }
        const nested = collectVisibleEntries(child.children || [], isItemEnabled, hasPermission);
        if (child.path || nested.length > 0) {
            acc.push({ ...child, visibleChildren: nested });
        }
        return acc;
    }, []);
}

function countLeafLinks(entries = []) {
    return entries.reduce((sum, entry) => {
        if (entry.path) return sum + 1;
        return sum + countLeafLinks(entry.visibleChildren || []);
    }, 0);
}

/**
 * Panel flotante portalizado del Sidebar (tooltip en accesos directos o menú desplegable a la derecha).
 */
const SidebarFlyout = ({
    flyout,
    pathname,
    onMouseEnter,
    onMouseLeave,
    onClose,
    onCloseMobile,
    handleSafeLinkClick,
    isItemEnabled,
    hasPermission,
}) => {
    const [expandedFolders, setExpandedFolders] = useState({});

    const entries = flyout?.mode === 'menu'
        ? collectVisibleEntries(flyout.children ?? flyout.item?.children, isItemEnabled, hasPermission)
        : [];

    // Auto-expandir subcarpetas internas cuando contienen la ruta activa
    useEffect(() => {
        if (!flyout || flyout.mode !== 'menu') return;
        const initial = {};
        entries.forEach((entry) => {
            if (!entry.path && entry.visibleChildren?.length > 0) {
                if (hasActiveDescendant(entry.visibleChildren, pathname)) {
                    initial[entry.id] = true;
                }
            }
        });
        setExpandedFolders(initial);
    }, [flyout?.item?.id, flyout?.mode, pathname]);

    // Permitir cerrar con Escape
    useEffect(() => {
        if (!flyout) return undefined;
        const handleKey = (e) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [flyout, onClose]);

    if (typeof document === 'undefined' || !flyout?.item || !flyout?.pos) {
        return null;
    }

    const { item, mode, pos, meta } = flyout;
    const HeaderIcon = meta?.icon || item.icon;

    if (mode === 'tooltip') {
        return createPortal(
            <div
                onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave}
                style={{ top: pos.top ?? undefined, bottom: pos.bottom ?? undefined, left: pos.left }}
                className="fixed z-[999] pointer-events-none bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-xl shadow-xl px-2.5 py-1.5 flex items-center gap-2 animate-in fade-in zoom-in-95 duration-100"
            >
                {HeaderIcon && <HeaderIcon size={14} className="text-indigo-400 shrink-0" />}
                <span className="text-[11px] font-bold text-white whitespace-nowrap">{item.label}</span>
            </div>,
            document.body
        );
    }

    const leafCount = countLeafLinks(entries);

    const renderLink = (node, compact = false) => (
        <NavLink
            key={node.path || node.id}
            to={node.path}
            end
            onClick={(e) => {
                handleSafeLinkClick(e, node.path, () => {
                    onClose();
                    if (onCloseMobile) onCloseMobile();
                });
            }}
            className={({ isActive }) =>
                `flex items-center gap-2.5 ${compact ? 'px-2.5 py-1.5' : 'px-2.5 py-1.5'} rounded-lg transition-all duration-150 ${
                    isActive
                        ? 'bg-indigo-600/25 text-indigo-200 font-semibold border border-indigo-500/40 shadow-xs'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white border border-transparent'
                }`
            }
        >
            {node.icon && <node.icon size={14} className="opacity-80 shrink-0" />}
            <span className="text-[12px] font-medium tracking-tight truncate">{node.label}</span>
        </NavLink>
    );

    return createPortal(
        <div
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            className="fixed bg-slate-900/95 backdrop-blur-md border border-slate-800 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.65)] p-2 z-[999] transition-all duration-150 animate-in fade-in zoom-in-95 before:absolute before:-left-3 before:top-0 before:bottom-0 before:w-4 before:content-['']"
            style={{
                top: pos.top !== null ? pos.top : undefined,
                bottom: pos.bottom !== null ? pos.bottom : undefined,
                left: pos.left,
                minWidth: '250px',
                maxWidth: '300px',
                maxHeight: pos.maxHeight,
            }}
        >
            <div className="px-2.5 py-1.5 mb-1 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    {HeaderIcon && <HeaderIcon size={15} className="text-indigo-400 shrink-0" />}
                    <span className="text-[11px] font-bold text-white uppercase tracking-wider truncate">
                        {item.label}
                    </span>
                </div>
                <span className="text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 px-1.5 py-0.5 rounded-full shrink-0">
                    {leafCount}
                </span>
            </div>

            <div
                className="space-y-0.5 overflow-y-auto custom-scrollbar pr-0.5"
                style={{ maxHeight: `calc(${pos.maxHeight}px - 50px)` }}
            >
                {entries.map((entry) => {
                    if (entry.path) {
                        return renderLink(entry);
                    }
                    const isOpen = !!expandedFolders[entry.id];
                    const hasActiveSub = hasActiveDescendant(entry.visibleChildren, pathname);
                    return (
                        <div key={entry.id} className="pt-0.5">
                            <button
                                type="button"
                                onClick={() => setExpandedFolders(prev => ({ ...prev, [entry.id]: !prev[entry.id] }))}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors ${
                                    isOpen || hasActiveSub
                                        ? 'bg-white/5 text-indigo-300 font-semibold'
                                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                }`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    {entry.icon && <entry.icon size={14} className="opacity-80 shrink-0" />}
                                    <span className="text-[12px] font-semibold tracking-tight truncate">{entry.label}</span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    <span className="text-[9px] font-bold text-slate-400 bg-slate-800 px-1.5 py-0.2 rounded">
                                        {entry.visibleChildren.length}
                                    </span>
                                    {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} className="opacity-60" />}
                                </div>
                            </button>
                            {isOpen && (
                                <div className="ml-3 pl-2 mt-0.5 space-y-0.5 border-l border-slate-700/70">
                                    {entry.visibleChildren.filter(sub => sub.path).map(sub => renderLink(sub, true))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>,
        document.body
    );
};

export default SidebarFlyout;
