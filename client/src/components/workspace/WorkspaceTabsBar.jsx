import { useRef, useState, useEffect, useCallback } from 'react';
import {
    X,
    RotateCw,
    Pin,
    PinOff,
    ChevronLeft,
    ChevronRight,
    MoreHorizontal,
    Keyboard,
    Layers,
} from 'lucide-react';
import iconMap from '../../config/iconMap';
import { useWorkspaceTabs } from '../../context/WorkspaceTabsContext';

const WorkspaceTabsBar = () => {
    const ctx = useWorkspaceTabs();
    const scrollRef = useRef(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [contextMenu, setContextMenu] = useState(null); // { x, y, tab }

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

    // Auto-scroll hacia la pestaña activa cuando cambia
    useEffect(() => {
        if (!ctx?.activeTabId || !scrollRef.current) return;
        const activeBtn = scrollRef.current.querySelector('[data-tab-active="true"]');
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
            activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
    }, [ctx?.activeTabId]);

    // Cerrar menú contextual al hacer clic fuera o presionar Escape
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
        dirtyTabIds,
        showAltHints,
        maxOpenTabs,
        activateTab,
        closeTab,
        closeOtherTabs,
        closeAllTabs,
        togglePinTab,
        reloadTab,
    } = ctx;

    const scrollStrip = (delta) => {
        scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
    };

    const handleContextMenu = (e, tab) => {
        e.preventDefault();
        setMenuOpen(false);
        setContextMenu({
            x: Math.min(e.clientX, window.innerWidth - 210),
            y: Math.min(e.clientY, window.innerHeight - 210),
            tab,
        });
    };

    return (
        <div className="hidden md:flex items-end bg-[#0a1220] border-b border-slate-800/90 px-2 pt-1.5 gap-1 select-none shrink-0 z-30 relative">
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
                    const isActive = tab.id === activeTabId;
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
                            className={`group relative flex items-center gap-1.5 px-3 py-1.5 rounded-t-xl cursor-pointer transition-all shrink-0 max-w-[200px] border border-b-0 ${
                                isActive
                                    ? 'bg-indigo-600 text-white border-indigo-400/50 shadow-[0_-2px_12px_rgba(79,70,229,0.35)] z-10'
                                    : 'bg-slate-900/85 text-slate-300 border-slate-800/90 hover:bg-slate-800 hover:text-white'
                            }`}
                        >
                            {showAltHints && shortcutHint !== null ? (
                                <span
                                    className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-black font-mono shrink-0 ${
                                        isActive
                                            ? 'bg-white text-indigo-700'
                                            : 'bg-indigo-500 text-white'
                                    }`}
                                >
                                    {shortcutHint}
                                </span>
                            ) : (
                                <IconComp
                                    size={13}
                                    className={`shrink-0 ${
                                        isActive ? 'text-indigo-100' : 'text-slate-400 group-hover:text-indigo-400'
                                    }`}
                                />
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
                    onClick={() => reloadTab(activeTabId)}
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
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1.5 w-56 bg-[#0f172a] border border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-50 text-xs text-slate-200"
                    >
                        <button
                            type="button"
                            onClick={() => { reloadTab(activeTabId); setMenuOpen(false); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2"
                        >
                            <span className="flex items-center gap-2"><RotateCw size={13} className="text-indigo-400" /> Recargar actual</span>
                            <span className="text-[10px] text-slate-500 font-mono">Alt+R</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => { closeOtherTabs(activeTabId); setMenuOpen(false); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                        >
                            <X size={13} className="text-slate-400" /> Cerrar otras pestañas
                        </button>
                        <button
                            type="button"
                            onClick={() => { closeAllTabs(); setMenuOpen(false); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-rose-300 flex items-center gap-2"
                        >
                            <X size={13} className="text-rose-400" /> Cerrar todas
                        </button>
                        <div className="my-1 border-t border-slate-800" />
                        <button
                            type="button"
                            onClick={() => { activateTab('/seguridad/atajos'); setMenuOpen(false); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-indigo-300 flex items-center gap-2"
                        >
                            <Keyboard size={13} /> Atajos: Alt+1..9 · Alt+Q · Alt+W
                        </button>
                    </div>
                )}
            </div>

            {/* Menú contextual (clic derecho en cualquier pestaña) */}
            {contextMenu && (
                <div
                    onClick={(e) => e.stopPropagation()}
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    className="fixed w-52 bg-[#0f172a] border border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-50 text-xs text-slate-200"
                >
                    <button
                        type="button"
                        onClick={() => { reloadTab(contextMenu.tab.id); setContextMenu(null); }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                    >
                        <RotateCw size={13} className="text-indigo-400" /> Recargar pestaña
                    </button>
                    <button
                        type="button"
                        onClick={() => { togglePinTab(contextMenu.tab.id); setContextMenu(null); }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                    >
                        {contextMenu.tab.pinned
                            ? <><PinOff size={13} className="text-amber-400" /> Desfijar pestaña</>
                            : <><Pin size={13} className="text-amber-400" /> Fijar pestaña</>}
                    </button>
                    <div className="my-1 border-t border-slate-800" />
                    {!contextMenu.tab.pinned && (
                        <button
                            type="button"
                            onClick={() => { closeTab(contextMenu.tab.id); setContextMenu(null); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                        >
                            <X size={13} className="text-slate-400" /> Cerrar esta pestaña
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => { closeOtherTabs(contextMenu.tab.id); setContextMenu(null); }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                    >
                        <X size={13} className="text-slate-400" /> Cerrar las demás
                    </button>
                    <button
                        type="button"
                        onClick={() => { closeAllTabs(); setContextMenu(null); }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-rose-300 flex items-center gap-2"
                    >
                        <X size={13} className="text-rose-400" /> Cerrar todas
                    </button>
                </div>
            )}
        </div>
    );
};

export default WorkspaceTabsBar;
