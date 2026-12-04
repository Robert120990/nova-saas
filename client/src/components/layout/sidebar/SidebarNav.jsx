import { NavLink } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
    getGroupVisualMeta,
    getTopItemVisualMeta,
    isRouteActive,
    hasActiveDescendant,
} from './sidebarMeta';

/**
 * Renderiza la lista de accesos directos y módulos del Sidebar
 * tanto en modo rail contraído (con etiquetas cortas) como en modo expandido.
 */
const SidebarNav = ({
    effectiveCollapsed,
    isMobileOpen,
    pathname,
    visibleTopItems,
    visibleGroups,
    expandedGroups,
    expandedItems,
    setExpandedItems,
    flyout,
    onOpenFlyout,
    onScheduleCloseFlyout,
    onCloseFlyoutNow,
    onExpandedGroupClick,
    onCollapsedGroupClick,
    onCloseMobile,
    handleSafeLinkClick,
    isItemEnabled,
    hasPermission,
}) => {
    const renderExpandedChild = (item, groupMeta) => {
        const visibleChildren =
            item.children?.filter((c) => !c.hideInMenu && isItemEnabled(c) && hasPermission(c)) || [];

        if (visibleChildren.length > 0) {
            const isChildActive = hasActiveDescendant(visibleChildren, pathname);
            if (isMobileOpen) {
                const isOpen = !!expandedItems[item.id];
                return (
                    <div key={item.id}>
                        <button
                            type="button"
                            onClick={() => setExpandedItems((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors text-left ${
                                isOpen || isChildActive
                                    ? 'bg-white/5 text-indigo-300 font-semibold'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-white'
                            }`}
                        >
                            <div className="flex items-center gap-2 min-w-0">
                                <item.icon size={14} className="opacity-75 shrink-0" />
                                <span className="text-[12px] truncate">{item.label}</span>
                            </div>
                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} className="opacity-50" />}
                        </button>
                        {isOpen && (
                            <div className="ml-3 pl-2 mt-0.5 space-y-0.5 border-l border-slate-800">
                                {visibleChildren
                                    .filter((c) => c.path)
                                    .map((sub) => (
                                        <NavLink
                                            key={sub.path}
                                            to={sub.path}
                                            end
                                            onClick={(e) =>
                                                handleSafeLinkClick(e, sub.path, () => onCloseMobile && onCloseMobile())
                                            }
                                            className={({ isActive }) =>
                                                `flex items-center gap-2 px-2 py-1 rounded-lg text-[11.5px] transition-colors ${
                                                    isActive
                                                        ? 'bg-indigo-600/20 text-indigo-300 font-semibold'
                                                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                                                }`
                                            }
                                        >
                                            {sub.icon && <sub.icon size={13} className="opacity-75 shrink-0" />}
                                            <span className="truncate">{sub.label}</span>
                                        </NavLink>
                                    ))}
                            </div>
                        )}
                    </div>
                );
            }

            const isFlyoutOpen = flyout?.item?.id === item.id && flyout?.mode === 'menu';
            return (
                <div
                    key={item.id}
                    onMouseEnter={(e) =>
                        onOpenFlyout(e.currentTarget, item, { mode: 'menu', children: visibleChildren, meta: groupMeta })
                    }
                    onMouseLeave={onScheduleCloseFlyout}
                >
                    <button
                        type="button"
                        onClick={(e) => {
                            if (isFlyoutOpen) onCloseFlyoutNow();
                            else
                                onOpenFlyout(e.currentTarget, item, {
                                    mode: 'menu',
                                    children: visibleChildren,
                                    meta: groupMeta,
                                });
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg transition-colors group ${
                            isFlyoutOpen || isChildActive
                                ? 'bg-indigo-600/15 text-indigo-300 font-semibold'
                                : 'text-slate-400 hover:bg-white/5 hover:text-white'
                        }`}
                    >
                        <div className="flex items-center gap-2 min-w-0">
                            <item.icon
                                size={14}
                                className={`shrink-0 ${
                                    isFlyoutOpen || isChildActive ? 'text-indigo-400' : 'opacity-75 group-hover:opacity-100'
                                }`}
                            />
                            <span className="text-[12px] truncate">{item.label}</span>
                        </div>
                        <ChevronRight
                            size={13}
                            className={`shrink-0 transition-transform ${
                                isFlyoutOpen ? 'translate-x-0.5 text-indigo-400' : 'opacity-45 group-hover:opacity-100'
                            }`}
                        />
                    </button>
                </div>
            );
        }

        if (!item.path) return null;

        return (
            <NavLink
                key={item.path || item.id}
                to={item.path}
                end
                onClick={(e) => {
                    handleSafeLinkClick(e, item.path, () => {
                        onCloseFlyoutNow();
                        if (onCloseMobile) onCloseMobile();
                    });
                }}
                className={({ isActive }) =>
                    `flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-colors ${
                        isActive
                            ? 'bg-indigo-600/15 text-indigo-300 font-semibold border border-indigo-500/30'
                            : 'text-slate-400 hover:bg-white/5 hover:text-slate-100 border border-transparent'
                    }`
                }
            >
                <item.icon size={14} className="opacity-80 shrink-0" />
                <span className="text-[12px] truncate">{item.label}</span>
            </NavLink>
        );
    };

    return (
        <nav
            onScroll={onCloseFlyoutNow}
            className={`flex-1 overflow-y-auto custom-scrollbar ${
                effectiveCollapsed ? 'px-1.5 py-2 space-y-1' : 'px-2 py-1.5 space-y-1'
            }`}
        >
            {/* Accesos directos superiores */}
            {visibleTopItems.length > 0 && (
                <div
                    className={`pb-2 mb-1.5 border-b border-slate-800/70 ${
                        effectiveCollapsed ? 'space-y-1' : 'space-y-0.5'
                    }`}
                >
                    {visibleTopItems.map((item) => {
                        const meta = getTopItemVisualMeta(item);
                        const TopIcon = meta.icon;
                        const active = isRouteActive(pathname, item.path);

                        if (effectiveCollapsed) {
                            return (
                                <NavLink
                                    key={item.path || item.id}
                                    to={item.path}
                                    end
                                    onMouseEnter={(e) => onOpenFlyout(e.currentTarget, item, { mode: 'tooltip', meta })}
                                    onMouseLeave={onScheduleCloseFlyout}
                                    onClick={(e) => handleSafeLinkClick(e, item.path, onCloseFlyoutNow)}
                                    aria-label={item.label}
                                    className={`relative w-full py-1.5 px-1 rounded-xl flex flex-col items-center gap-1 transition-colors group ${
                                        active
                                            ? 'bg-indigo-600/15 text-indigo-300'
                                            : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                                    }`}
                                >
                                    {active && (
                                        <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-indigo-400" />
                                    )}
                                    <TopIcon
                                        size={18}
                                        className={`transition-transform group-hover:scale-110 shrink-0 ${
                                            active ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white'
                                        }`}
                                    />
                                    <span
                                        className={`text-[9px] font-bold leading-tight truncate max-w-full ${
                                            active ? 'text-indigo-300' : 'text-slate-400 group-hover:text-slate-200'
                                        }`}
                                    >
                                        {meta.shortLabel}
                                    </span>
                                </NavLink>
                            );
                        }

                        return (
                            <NavLink
                                key={item.path || item.id}
                                to={item.path}
                                end
                                onClick={(e) =>
                                    handleSafeLinkClick(e, item.path, () => onCloseMobile && onCloseMobile())
                                }
                                className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl transition-colors group ${
                                    active
                                        ? 'bg-indigo-600/15 text-indigo-300 font-semibold border border-indigo-500/30'
                                        : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                                }`}
                            >
                                <TopIcon
                                    size={15}
                                    className={`shrink-0 transition-transform group-hover:scale-105 ${
                                        active ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white'
                                    }`}
                                />
                                <span className="text-[12px] font-semibold tracking-tight truncate">{item.label}</span>
                            </NavLink>
                        );
                    })}
                </div>
            )}

            {/* Módulos del sistema */}
            {visibleGroups.map(({ group, children }) => {
                const meta = getGroupVisualMeta(group);
                const GroupIcon = meta.icon;
                const hasActive = hasActiveDescendant(children, pathname);
                const isExpanded = !!expandedGroups[group.id];
                const isRailOpen = flyout?.item?.id === group.id && flyout?.mode === 'menu';

                if (effectiveCollapsed) {
                    return (
                        <button
                            key={group.id}
                            type="button"
                            onMouseEnter={(e) =>
                                onOpenFlyout(e.currentTarget, group, { mode: 'menu', children, meta })
                            }
                            onMouseLeave={onScheduleCloseFlyout}
                            onClick={(e) => onCollapsedGroupClick(e, group, children, meta)}
                            aria-label={group.label}
                            className={`relative w-full py-1.5 px-1 rounded-xl flex flex-col items-center gap-1 transition-colors group ${
                                isRailOpen || hasActive
                                    ? 'bg-indigo-600/15 text-indigo-300'
                                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                            }`}
                        >
                            {(hasActive || isRailOpen) && (
                                <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-indigo-400" />
                            )}
                            <GroupIcon
                                size={18}
                                className={`transition-transform group-hover:scale-110 shrink-0 ${
                                    hasActive || isRailOpen ? 'text-indigo-400' : 'text-slate-400 group-hover:text-white'
                                }`}
                            />
                            <span
                                className={`text-[9px] font-bold leading-tight truncate max-w-full ${
                                    hasActive || isRailOpen
                                        ? 'text-indigo-300'
                                        : 'text-slate-400 group-hover:text-slate-200'
                                }`}
                            >
                                {meta.shortLabel}
                            </span>
                        </button>
                    );
                }

                return (
                    <div key={group.id} className="mb-0.5">
                        <button
                            type="button"
                            onClick={() => onExpandedGroupClick(group, children)}
                            className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 transition-colors group ${
                                hasActive && !isExpanded
                                    ? 'bg-white/5 text-indigo-300'
                                    : 'text-indigo-400 hover:bg-white/5 hover:text-indigo-300'
                            }`}
                        >
                            <div className="flex items-center gap-2 min-w-0">
                                <GroupIcon
                                    size={14}
                                    className={`shrink-0 transition-opacity ${
                                        hasActive ? 'text-indigo-400 opacity-100' : 'text-indigo-400/80 opacity-80 group-hover:opacity-100'
                                    }`}
                                />
                                <span className="text-[10.5px] font-bold uppercase tracking-wider truncate">
                                    {group.label}
                                </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                {hasActive && !isExpanded && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                                )}
                                {isExpanded ? (
                                    <ChevronDown size={13} className="text-slate-400" />
                                ) : (
                                    <ChevronRight size={13} className="text-slate-500 group-hover:text-slate-300" />
                                )}
                            </div>
                        </button>

                        {isExpanded && (
                            <div className="ml-4 pl-2 mt-0.5 mb-1.5 space-y-0.5 border-l border-slate-800/90">
                                {children.map((item) => renderExpandedChild(item, meta))}
                            </div>
                        )}
                    </div>
                );
            })}
        </nav>
    );
};

export default SidebarNav;
