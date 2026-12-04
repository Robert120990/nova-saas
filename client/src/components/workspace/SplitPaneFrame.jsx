import { useState, useRef, useEffect } from 'react';
import { ArrowLeftRight, Layers, RotateCw, Search, X } from 'lucide-react';
import iconMap from '../../config/iconMap';
import { TabActivityProvider } from '../../context/TabActivityContext';

/**
 * Envoltorio persistente por pestaña dentro de WorkspaceTabViewport.
 * - Mantiene el nodo DOM intacto al entrar/salir de Split Screen o intercambiar lados.
 * - Provee su propio portalContainer y contexto `isActive` / `isVisible` para aislar
 *   atajos de teclado (F3, F10, Esc, etc.) exclusivamente al panel enfocado.
 * - Conserva posición de scroll independiente por pestaña.
 */
const SplitPaneFrame = ({
    tabId,
    tabMeta,
    isVisible,
    isActive,
    isSplitActive,
    paneSide = 'single',
    widthStyle,
    order = 1,
    isDraggingSplit = false,
    activationCount = 1,
    isDirty = false,
    onFocusPane,
    onChangeScreen,
    onReload,
    onSwapPanes,
    onCloseSplit,
    children,
}) => {
    const scrollRef = useRef(null);
    const savedScrollTopRef = useRef(0);
    const [panePortalEl, setPanePortalEl] = useState(null);

    // Restaurar scroll cuando la pestaña vuelve a ser visible tras haber estado oculta
    useEffect(() => {
        const el = scrollRef.current;
        if (!el || !isVisible) return undefined;
        const target = savedScrollTopRef.current || 0;
        el.scrollTop = target;
        const rafId = requestAnimationFrame(() => {
            if (scrollRef.current) {
                scrollRef.current.scrollTop = target;
            }
        });
        return () => cancelAnimationFrame(rafId);
    }, [isVisible]);

    const handleScroll = () => {
        if (!scrollRef.current || !isVisible) return;
        savedScrollTopRef.current = scrollRef.current.scrollTop;
    };

    const IconComp = iconMap[tabMeta?.icon] || iconMap.FileText || Layers;
    const isLeft = paneSide === 'left';

    return (
        <section
            data-split-pane={paneSide}
            data-tab-id={tabId}
            aria-hidden={!isVisible}
            onMouseDownCapture={() => {
                if (isSplitActive && !isActive && (paneSide === 'left' || paneSide === 'right')) {
                    onFocusPane?.(paneSide);
                }
            }}
            onFocusCapture={() => {
                if (isSplitActive && !isActive && (paneSide === 'left' || paneSide === 'right')) {
                    onFocusPane?.(paneSide);
                }
            }}
            style={{
                ...(isSplitActive && widthStyle ? widthStyle : { width: '100%' }),
                order,
                transform: 'translateZ(0)',
            }}
            className={
                isVisible
                    ? `relative flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-slate-50 ${
                        isSplitActive
                            ? (isActive
                                ? 'ring-2 ring-inset ring-indigo-500/65 z-10'
                                : 'opacity-95 hover:opacity-100')
                            : 'flex-1'
                    }`
                    : 'hidden'
            }
        >
            {/* Barra superior de control del panel (visible solo en Pantalla Dividida) */}
            {isSplitActive && isVisible && (
                <div
                    onClick={() => (paneSide === 'left' || paneSide === 'right') && onFocusPane?.(paneSide)}
                    className={`px-2.5 py-1 border-b flex items-center justify-between gap-2 shrink-0 select-none cursor-pointer transition-colors ${
                        isActive
                            ? 'bg-slate-900 border-indigo-500/60 text-white'
                            : 'bg-slate-800/95 border-slate-700/80 text-slate-300 hover:bg-slate-900'
                    }`}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <span
                            title={
                                isActive
                                    ? 'Panel activo: los atajos de teclado (F3, F10, Esc, etc.) actúan en este lado'
                                    : 'Haz clic en este panel para activar sus atajos de teclado'
                            }
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0 ${
                                isActive
                                    ? 'bg-indigo-500 text-white shadow-xs'
                                    : 'bg-slate-700/80 text-slate-300'
                            }`}
                        >
                            {isActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />}
                            <span>{isLeft ? 'IZQ' : 'DER'}</span>
                            <span className="hidden sm:inline">· {isActive ? 'ACTIVO' : 'CLIC P/ ACTIVAR'}</span>
                        </span>

                        <IconComp size={13} className={isActive ? 'text-indigo-300 shrink-0' : 'text-slate-400 shrink-0'} />
                        <span className="text-[11px] font-bold truncate">
                            {tabMeta?.label || tabId}
                        </span>
                        {isDirty && (
                            <span
                                className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                                title="Cambios sin guardar"
                            />
                        )}
                    </div>

                    <div
                        className="flex items-center gap-0.5 shrink-0"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => onChangeScreen?.(paneSide)}
                            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                            title="Cambiar pantalla en este panel"
                        >
                            <Search size={12} />
                        </button>
                        <button
                            type="button"
                            onClick={() => onReload?.(tabId)}
                            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                            title="Recargar este panel (Alt+R)"
                        >
                            <RotateCw size={12} />
                        </button>
                        <button
                            type="button"
                            onClick={onSwapPanes}
                            className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                            title="Intercambiar izquierda / derecha"
                        >
                            <ArrowLeftRight size={12} />
                        </button>
                        <button
                            type="button"
                            onClick={() => onCloseSplit?.(paneSide)}
                            className="p-1 rounded-md text-slate-300 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                            title="Cerrar este panel y salir de pantalla dividida"
                        >
                            <X size={13} />
                        </button>
                    </div>
                </div>
            )}

            {/* Área scrollable independiente del panel */}
            <div
                ref={scrollRef}
                onScroll={handleScroll}
                className={`flex-1 min-h-0 min-w-0 overflow-y-auto touch-pan-y p-3 sm:p-5 md:p-6 ${
                    isDraggingSplit ? 'pointer-events-none select-none' : ''
                }`}
                style={{ WebkitOverflowScrolling: 'touch' }}
            >
                <div className={isSplitActive ? 'w-full min-h-0' : 'max-w-7xl mx-auto min-h-0'}>
                    <TabActivityProvider
                        tabId={tabId}
                        isActive={isActive}
                        isVisible={isVisible}
                        isSplitView={isSplitActive}
                        pane={paneSide}
                        activationCount={activationCount}
                        portalContainer={panePortalEl}
                    >
                        {children}
                    </TabActivityProvider>
                </div>
            </div>

            {/* Contenedor aislado para modales (<Modal />) dentro de este panel */}
            <div ref={setPanePortalEl} />
        </section>
    );
};

export default SplitPaneFrame;
