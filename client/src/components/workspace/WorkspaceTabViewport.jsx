import { Suspense, useRef, useEffect, useState, useCallback } from 'react';
import { useOutlet } from 'react-router-dom';
import ErrorBoundary from '../ui/ErrorBoundary';
import { useWorkspaceTabs } from '../../context/WorkspaceTabsContext';
import { isTabDirty } from '../../store/dirtyState';
import { MAX_ALIVE_TABS } from './tabRouteMeta';
import SplitPaneFrame from './SplitPaneFrame';
import SplitScreenPicker from './SplitScreenPicker';

const DIVIDER_WIDTH_PX = 6;

const TabPaneLoader = () => (
    <div className="flex flex-col items-center justify-center min-h-[300px] p-8 space-y-3">
        <div className="w-8 h-8 border-2 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin" />
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest animate-pulse">
            Cargando sección...
        </span>
    </div>
);

/**
 * Renderizador Keep-Alive inteligente para Workspace Tabs con soporte Split Screen.
 * - Mantiene vivas en DOM hasta MAX_ALIVE_TABS (6) pestañas simultáneas sin desmontar estado.
 * - En Pantalla Dividida muestra dos paneles en paralelo, aislando eventos de teclado (`isActive`)
 *   y portales de modales exclusivamente al panel que posee el foco.
 */
const WorkspaceTabViewport = () => {
    const currentOutlet = useOutlet();
    const ctx = useWorkspaceTabs();

    const panesRef = useRef(new Map()); // Map<tabId, { element, nonce, lastUsedAt }>
    const contextKeyRef = useRef(ctx?.contextKey);
    const viewportRef = useRef(null);
    const [isDraggingSplit, setIsDraggingSplit] = useState(false);

    const contextKey = ctx?.contextKey || 'anon';
    const tabs = ctx?.tabs || [];
    const activeTabId = ctx?.activeTabId;
    const focusedTabId = ctx?.focusedTabId;
    const dirtyTabIds = ctx?.dirtyTabIds;
    const split = ctx?.split || { enabled: false, leftTabId: null, rightTabId: null, focusedPane: 'left', ratio: 50 };

    const {
        focusSplitPane,
        openTabInSplit,
        clearSplitPane,
        closeSplitPane,
        swapSplitPanes,
        reloadTab,
        setSplitRatio,
    } = ctx || {};

    // Reset completo al cambiar de usuario, empresa o sucursal
    if (contextKeyRef.current !== contextKey) {
        contextKeyRef.current = contextKey;
        panesRef.current.clear();
    }

    const openTabMap = new Map(tabs.map((t) => [t.id, t]));
    const activeTabMeta = openTabMap.get(activeTabId);
    const activeNonce = activeTabMeta?.reloadNonce || 0;

    // Capturar o actualizar el outlet de la pestaña correspondiente a la ruta actual
    if (activeTabId && currentOutlet) {
        const existing = panesRef.current.get(activeTabId);
        if (!existing || existing.nonce !== activeNonce) {
            panesRef.current.set(activeTabId, {
                element: currentOutlet,
                nonce: activeNonce,
                lastUsedAt: Date.now(),
            });
        } else {
            existing.lastUsedAt = Date.now();
        }
    }

    // Purgar pestañas cerradas o con reloadNonce obsoleto
    for (const [id, entry] of panesRef.current.entries()) {
        if (id === activeTabId) continue;
        const meta = openTabMap.get(id);
        if (!meta || (meta.reloadNonce || 0) !== entry.nonce) {
            panesRef.current.delete(id);
        }
    }

    // Política LRU: proteger pestaña activa y ambos paneles visibles en Split Screen
    const protectedIds = new Set();
    if (activeTabId) protectedIds.add(activeTabId);
    if (split.enabled) {
        if (split.leftTabId) protectedIds.add(split.leftTabId);
        if (split.rightTabId) protectedIds.add(split.rightTabId);
    }

    if (panesRef.current.size > MAX_ALIVE_TABS) {
        const candidates = [];
        for (const [id, entry] of panesRef.current.entries()) {
            if (protectedIds.has(id)) continue;
            const meta = openTabMap.get(id);
            if (meta?.pinned || isTabDirty(id)) continue;
            candidates.push({ id, lastUsedAt: entry.lastUsedAt });
        }
        candidates.sort((a, b) => a.lastUsedAt - b.lastUsedAt);
        while (panesRef.current.size > MAX_ALIVE_TABS && candidates.length > 0) {
            const victim = candidates.shift();
            panesRef.current.delete(victim.id);
        }
    }

    // Desenfocar elemento activo únicamente si pertenece a un panel que perdió el foco
    useEffect(() => {
        const container = viewportRef.current;
        const activeEl = document.activeElement;
        if (!container || !(activeEl instanceof HTMLElement) || !container.contains(activeEl)) {
            return;
        }
        let targetEl = null;
        if (focusedTabId) {
            for (const node of container.querySelectorAll('[data-tab-id]')) {
                if (node.getAttribute('data-tab-id') === focusedTabId) {
                    targetEl = node;
                    break;
                }
            }
        } else if (split.enabled) {
            for (const node of container.querySelectorAll('[data-split-pane]')) {
                if (node.getAttribute('data-split-pane') === split.focusedPane) {
                    targetEl = node;
                    break;
                }
            }
        }
        if (!targetEl || !targetEl.contains(activeEl)) {
            activeEl.blur();
        }
    }, [focusedTabId, split.enabled, split.focusedPane]);

    // Arrastre de separador en Pantalla Dividida
    const handleStartDrag = useCallback((e) => {
        e.preventDefault();
        setIsDraggingSplit(true);
    }, []);

    useEffect(() => {
        if (!isDraggingSplit) return undefined;
        const handleMouseMove = (e) => {
            const rect = viewportRef.current?.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const pct = ((e.clientX - rect.left) / rect.width) * 100;
            setSplitRatio?.(pct);
        };
        const handleMouseUp = () => setIsDraggingSplit(false);

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDraggingSplit, setSplitRatio]);

    const leftWidthStyle = {
        width: `calc(${split.ratio}% - ${DIVIDER_WIDTH_PX / 2}px)`,
        flexShrink: 0,
    };
    const rightWidthStyle = {
        width: `calc(${100 - split.ratio}% - ${DIVIDER_WIDTH_PX / 2}px)`,
        flexShrink: 0,
    };

    const entries = Array.from(panesRef.current.entries());

    return (
        <div
            ref={viewportRef}
            className={`flex-1 min-h-0 min-w-0 flex overflow-hidden ${isDraggingSplit ? 'cursor-col-resize select-none' : ''}`}
        >
            {entries.map(([tabId, pane]) => {
                const tabMeta = openTabMap.get(tabId);
                let isVisible = false;
                let isActive = false;
                let paneSide = 'single';
                let widthStyle;
                let order = 4;

                if (split.enabled) {
                    if (tabId === split.leftTabId) {
                        isVisible = true;
                        paneSide = 'left';
                        isActive = split.focusedPane === 'left';
                        widthStyle = leftWidthStyle;
                        order = 1;
                    } else if (tabId === split.rightTabId) {
                        isVisible = true;
                        paneSide = 'right';
                        isActive = split.focusedPane === 'right';
                        widthStyle = rightWidthStyle;
                        order = 3;
                    }
                } else if (tabId === activeTabId) {
                    isVisible = true;
                    isActive = true;
                    paneSide = 'single';
                    order = 1;
                }

                return (
                    <SplitPaneFrame
                        key={`${contextKey}:${tabId}:${pane.nonce}`}
                        tabId={tabId}
                        tabMeta={tabMeta}
                        isVisible={isVisible}
                        isActive={isActive}
                        isSplitActive={split.enabled}
                        paneSide={paneSide}
                        widthStyle={widthStyle}
                        order={order}
                        isDraggingSplit={isDraggingSplit}
                        activationCount={tabMeta?.activationCount || 1}
                        isDirty={Boolean(dirtyTabIds?.has(tabId))}
                        onFocusPane={focusSplitPane}
                        onChangeScreen={clearSplitPane}
                        onReload={reloadTab}
                        onSwapPanes={swapSplitPanes}
                        onCloseSplit={closeSplitPane}
                    >
                        <ErrorBoundary showDetails>
                            <Suspense fallback={<TabPaneLoader />}>
                                {pane.element}
                            </Suspense>
                        </ErrorBoundary>
                    </SplitPaneFrame>
                );
            })}

            {split.enabled && !split.leftTabId && (
                <SplitScreenPicker
                    side="left"
                    otherTabId={split.rightTabId}
                    tabs={tabs}
                    isFocused={split.focusedPane === 'left'}
                    widthStyle={leftWidthStyle}
                    order={1}
                    onFocusPane={focusSplitPane}
                    onSelectTab={openTabInSplit}
                    onCancel={() => closeSplitPane?.('left')}
                />
            )}

            {split.enabled && (
                <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Redimensionar pantalla dividida"
                    onMouseDown={handleStartDrag}
                    onDoubleClick={() => setSplitRatio?.(50)}
                    style={{ order: 2, width: `${DIVIDER_WIDTH_PX}px` }}
                    title="Arrastra para ajustar ancho · Doble clic para restablecer 50/50"
                    className={`shrink-0 h-full cursor-col-resize flex items-center justify-center transition-colors group ${
                        isDraggingSplit ? 'bg-indigo-500' : 'bg-slate-200 hover:bg-indigo-400'
                    }`}
                >
                    <span className="w-0.5 h-8 rounded-full bg-slate-400/80 group-hover:bg-white transition-colors" />
                </div>
            )}

            {split.enabled && !split.rightTabId && (
                <SplitScreenPicker
                    side="right"
                    otherTabId={split.leftTabId}
                    tabs={tabs}
                    isFocused={split.focusedPane === 'right'}
                    widthStyle={rightWidthStyle}
                    order={3}
                    onFocusPane={focusSplitPane}
                    onSelectTab={openTabInSplit}
                    onCancel={() => closeSplitPane?.('right')}
                />
            )}
        </div>
    );
};

export default WorkspaceTabViewport;
