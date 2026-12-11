import { useRef, useState, useEffect, useCallback } from 'react';
import {
    X,
    RotateCw,
    Pin,
    ChevronLeft,
    ChevronRight,
    MoreHorizontal,
    Columns2,
    Layers,
} from 'lucide-react';
import iconMap from '../../config/iconMap';
import { useWorkspaceTabs } from '../../context/WorkspaceTabsContext';
import { TabBarOptionsMenu, TabContextMenu } from './TabContextMenu';

const WorkspaceTabsBar = () => {
    const ctx = useWorkspaceTabs();
    const scrollRef = useRef(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [contextMenu, setContextMenu] = useState(null);

    const updateScrollState = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        updateScrollState();
        const el = scrollRef.current;
        if (!el) return undefined;
        const onResize = () => updateScrollState();
        el.addEventListener('scroll', updateScrollState, { passive: true });
        window.addEventListener('resize', onResize);
        return () => {
            el.removeEventListener('scroll', updateScrollState);
            window.removeEventListener('resize', onResize);
        };
    }, [ctx?.tabs?.length, updateScrollState]);

    useEffect(() => {
        if (!ctx?.focusedTabId && !ctx?.activeTabId) return;
        const activeBtn = scrollRef.current?.querySelector('[data-tab-active="true"]');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
            activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
    }, [ctx?.focusedTabId, ctx?.activeTabId]);

    useEffect(() => {
        if (!contextMenu && !menuOpen) return undefined;
        const closeMenus = () => {
            setContextMenu(null);
            setMenuOpen(false);
        };
        const onEsc = (e) => {
            if (e.key === 'Escape') closeMenus();
        };
        window.addEventListener('click', closeMenus);
        window.addEventListener('keydown', onEsc);
        return () => {
            window.removeEventListener('click', closeMenus);
            window.removeEventListener('keydown', onEsc);
        };
    }, [contextMenu, menuOpen]);

    if (!ctx?.enabled) return null;

    const {
        tabs,
        activeTabId,
        focusedTabId,
        split,
        dirtyTabIds,
        showAltHints,
        maxOpenTabs,
        activateTab,
        closeTab,
        closeOtherTabs,
        closeAllTabs,
        togglePinTab,
        reloadTab,
        toggleSplitScreen,
        openTabInSplit,
        toggleFocusedPane,
    } = ctx;

    const currentFocusTabId = focusedTabId || activeTabId;
    const scrollStrip = (delta) => scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });

    const handleContextMenu = (e, tab) => {
        e.preventDefault();
        setMenuOpen(false);
        setContextMenu({
            x: Math.min(e.clientX, window.innerWidth - 230),
            y: Math.min(e.clientY, window.innerHeight - 280),
            tab,
        });
    };

    return (
        <div data-theme-shell="tabs-bar" className="hidden md:flex items-end bg-[#0a1220] border-b border-slate-800/90 px-2 pt-1.5 gap-1 select-none shrink-0 z-30 relative">
            {canScrollLeft && (
                <button
                    type="button"
                    onClick={() => scrollStrip(-220)}
                    className="mb-1 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
                    title="Desplazar pestañas a la izquierda"
                >
                    <ChevronLeft size={14} />
                </button>
            )}

            <div
                ref={scrollRef}
                className="flex-1 flex items-end gap-1 overflow-x-auto min-w-0 pb-0"
                style={{ scrollbarWidth: 'thin', scrollbarColor: '#334155 transparent' }}
            >
                {tabs.map((tab, index) => {
                    const isActive = split?.enabled ? tab.id === focusedTabId : tab.id === activeTabId;
                    const splitSide = split?.enabled
                        ? (tab.id === split.leftTabId ? 'IZQ' : (tab.id === split.rightTabId ? 'DER' : null))
                        : null;
                    const isSecondaryVisible = Boolean(splitSide && !isActive);
                    const isDirty = dirtyTabIds?.has(tab.id);
                    const IconComp = iconMap[tab.icon] || iconMap.FileText || Layers;
                    const shortcutHint = index < 8 ? index + 1 : (index === tabs.length - 1 ? 9 : null);

                    return (
                        <div
                            key={tab.id}
                            role="tab"
                            aria-selected={isActive}
                            data-tab-active={isActive ? 'true' : 'false'}
                            onClick={() => activateTab(tab.id)}
                            onAuxClick={(e) => {
                                if (e.button === 1) {
                                    e.preventDefault();
                                    closeTab(tab.id);
                                }
                            }}
                            onContextMenu={(e) => handleContextMenu(e, tab)}
                            title={`${tab.label}${shortcutHint ? ` (Alt+${shortcutHint})` : ''}${isDirty ? ' — Cambios sin guardar' : ''}`}
                            className={`group relative flex items-center gap-1.5 px-3 py-1.5 rounded-t-xl cursor-pointer transition-all shrink-0 max-w-[210px] border border-b-0 ${
                                isActive
                                    ? 'bg-indigo-600 text-white border-indigo-400/50 shadow-[0_-2px_12px_rgba(79,70,229,0.35)] z-10'
                                    : isSecondaryVisible
                                        ? 'bg-indigo-950/90 text-indigo-100 border-indigo-500/45 hover:bg-indigo-900/90'
                                        : 'bg-slate-900/85 text-slate-300 border-slate-800/90 hover:bg-slate-800 hover:text-white'
                            }`}
                        >
                            {showAltHints && shortcutHint !== null ? (
                                <span
                                    className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-black font-mono shrink-0 ${
                                        isActive ? 'bg-white text-indigo-700' : 'bg-indigo-500 text-white'
                                    }`}
                                >
                                    {shortcutHint}
                                </span>
                            ) : (
                                <IconComp
                                    size={13}
                                    className={`shrink-0 ${
                                        isActive
                                            ? 'text-indigo-100'
                                            : isSecondaryVisible
                                                ? 'text-indigo-300'
                                                : 'text-slate-400 group-hover:text-indigo-400'
                                    }`}
                                />
                            )}

                            {splitSide && (
                                <span
                                    className={`px-1 py-0.2 rounded text-[8.5px] font-black uppercase tracking-wider shrink-0 ${
                                        isActive ? 'bg-white/20 text-white' : 'bg-indigo-500/25 text-indigo-200'
                                    }`}
                                >
                                    {splitSide}
                                </span>
                            )}

                            {tab.pinned && (
                                <Pin
                                    size={10}
                                    className={`shrink-0 ${isActive ? 'text-amber-200' : 'text-amber-400/80'}`}
                                />
                            )}

                            <span className="text-[12px] font-semibold truncate leading-none">
                                {tab.label}
                            </span>

                            {isDirty && (
                                <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 animate-pulse ${
                                        isActive ? 'bg-amber-300' : 'bg-amber-400'
                                    }`}
                                    title="Cambios sin guardar"
                                />
                            )}

                            {!tab.pinned && (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        closeTab(tab.id);
                                    }}
                                    className={`ml-0.5 p-0.5 rounded-md transition-colors shrink-0 ${
                                        isActive
                                            ? 'text-indigo-100/80 hover:text-white hover:bg-indigo-500/70'
                                            : 'text-slate-500 opacity-70 group-hover:opacity-100 hover:text-rose-300 hover:bg-slate-700/80'
                                    }`}
                                    title="Cerrar pestaña (Alt+W)"
                                    aria-label={`Cerrar ${tab.label}`}
                                >
                                    <X size={12} />
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>

            {canScrollRight && (
                <button
                    type="button"
                    onClick={() => scrollStrip(220)}
                    className="mb-1 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors shrink-0"
                    title="Desplazar pestañas a la derecha"
                >
                    <ChevronRight size={14} />
                </button>
            )}

            {/* Acciones rápidas de barra de pestañas */}
            <div className="flex items-center gap-1 mb-1 pl-1 border-l border-slate-800 shrink-0 relative">
                <button
                    type="button"
                    onClick={() => toggleSplitScreen()}
                    className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 ${
                        split?.enabled
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80'
                    }`}
                    title={split?.enabled ? 'Salir de pantalla dividida (Alt+S)' : 'Pantalla dividida (Alt+S)'}
                >
                    <Columns2 size={13} />
                </button>
                <button
                    type="button"
                    onClick={() => reloadTab(currentFocusTabId)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80 transition-colors"
                    title="Recargar pestaña activa (Alt+R)"
                >
                    <RotateCw size={13} />
                </button>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        setContextMenu(null);
                        setMenuOpen((prev) => !prev);
                    }}
                    className="px-2 py-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors flex items-center gap-1 text-[10px] font-bold font-mono"
                    title="Opciones de pestañas"
                >
                    <span>{tabs.length}/{maxOpenTabs}</span>
                    <MoreHorizontal size={13} />
                </button>

                {menuOpen && (
                    <TabBarOptionsMenu
                        splitEnabled={Boolean(split?.enabled)}
                        onReloadActive={() => { reloadTab(currentFocusTabId); setMenuOpen(false); }}
                        onToggleSplit={() => { toggleSplitScreen(); setMenuOpen(false); }}
                        onToggleFocusedPane={() => { toggleFocusedPane(); setMenuOpen(false); }}
                        onCloseOthers={() => { closeOtherTabs(currentFocusTabId); setMenuOpen(false); }}
                        onCloseAll={() => { closeAllTabs(); setMenuOpen(false); }}
                        onOpenShortcuts={() => { activateTab('/seguridad/atajos'); setMenuOpen(false); }}
                    />
                )}
            </div>

            <TabContextMenu
                contextMenu={contextMenu}
                split={split}
                onReloadTab={reloadTab}
                onTogglePin={togglePinTab}
                onOpenInSplit={openTabInSplit}
                onExitSplit={() => toggleSplitScreen()}
                onCloseTab={closeTab}
                onCloseOtherTabs={closeOtherTabs}
                onCloseAllTabs={closeAllTabs}
                onCloseMenu={() => setContextMenu(null)}
            />
        </div>
    );
};

export default WorkspaceTabsBar;
