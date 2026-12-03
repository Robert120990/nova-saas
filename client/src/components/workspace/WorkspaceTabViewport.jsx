import { Suspense, useRef, useEffect } from 'react';
import { useOutlet } from 'react-router-dom';
import ErrorBoundary from '../ui/ErrorBoundary';
import { TabActivityProvider } from '../../context/TabActivityContext';
import { useWorkspaceTabs } from '../../context/WorkspaceTabsContext';
import { isTabDirty } from '../../store/dirtyState';
import { MAX_ALIVE_TABS } from './tabRouteMeta';

const TabPaneLoader = () => (
    <div className="flex flex-col items-center justify-center min-h-[300px] p-8 space-y-3">
        <div className="w-8 h-8 border-2 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin" />
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest animate-pulse">
            Cargando sección...
        </span>
    </div>
);

/**
 * Renderizador Keep-Alive inteligente para Workspace Tabs.
 * - Mantiene vivas en DOM hasta MAX_ALIVE_TABS (6) pestañas simultáneas.
 * - Hiberna automáticamente (LRU) la pestaña inactiva más antigua que no esté fijada ni sucia.
 * - Aísla cada pestaña con TabActivityProvider y preserva posición de scroll individual.
 */
const WorkspaceTabViewport = ({ scrollContainerRef }) => {
    const currentOutlet = useOutlet();
    const ctx = useWorkspaceTabs();

    const panesRef = useRef(new Map()); // Map<tabId, { element, nonce, lastUsedAt }>
    const contextKeyRef = useRef(ctx?.contextKey);
    const scrollPositionsRef = useRef(new Map());
    const activeTabIdRef = useRef(ctx?.activeTabId);
    const isRestoringScrollRef = useRef(false);

    const contextKey = ctx?.contextKey || 'anon';
    const tabs = ctx?.tabs || [];
    const activeTabId = ctx?.activeTabId;
    activeTabIdRef.current = activeTabId;

    // Reset completo al cambiar de usuario, empresa o sucursal
    if (contextKeyRef.current !== contextKey) {
        contextKeyRef.current = contextKey;
        panesRef.current.clear();
        scrollPositionsRef.current.clear();
    }

    const activeTabMeta = tabs.find((t) => t.id === activeTabId);
    const activeNonce = activeTabMeta?.reloadNonce || 0;

    // Capturar o actualizar el outlet de la pestaña activa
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

    // Purgar pestañas cerradas o con reloadNonce obsoleto (en pestañas inactivas)
    const openTabMap = new Map(tabs.map((t) => [t.id, t]));
    for (const [id, entry] of panesRef.current.entries()) {
        if (id === activeTabId) continue;
        const meta = openTabMap.get(id);
        if (!meta || (meta.reloadNonce || 0) !== entry.nonce) {
            panesRef.current.delete(id);
            scrollPositionsRef.current.delete(id);
        }
    }

    // Política LRU: hibernar pestañas inactivas más antiguas si se excede MAX_ALIVE_TABS
    if (panesRef.current.size > MAX_ALIVE_TABS) {
        const candidates = [];
        for (const [id, entry] of panesRef.current.entries()) {
            if (id === activeTabId) continue;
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

    // Rastrear scroll en vivo ANTES de que React oculte la pestaña saliente
    useEffect(() => {
        const container = scrollContainerRef?.current;
        if (!container) return undefined;
        const handleScroll = () => {
            if (isRestoringScrollRef.current || !activeTabIdRef.current) return;
            scrollPositionsRef.current.set(activeTabIdRef.current, container.scrollTop);
        };
        container.addEventListener('scroll', handleScroll, { passive: true });
        return () => container.removeEventListener('scroll', handleScroll);
    }, [scrollContainerRef]);

    // Restaurar scroll por pestaña y desenfocar solo si el foco pertenece al contenedor principal
    useEffect(() => {
        const container = scrollContainerRef?.current;
        if (
            container &&
            document.activeElement instanceof HTMLElement &&
            container.contains(document.activeElement)
        ) {
            document.activeElement.blur();
        }

        if (!container || !activeTabId) return undefined;

        const targetScroll = scrollPositionsRef.current.get(activeTabId) || 0;
        isRestoringScrollRef.current = true;
        container.scrollTop = targetScroll;
        const rafId = requestAnimationFrame(() => {
            if (scrollContainerRef?.current) {
                scrollContainerRef.current.scrollTop = targetScroll;
            }
            isRestoringScrollRef.current = false;
        });
        return () => {
            cancelAnimationFrame(rafId);
            isRestoringScrollRef.current = false;
        };
    }, [activeTabId, scrollContainerRef]);

    const entries = Array.from(panesRef.current.entries());

    return (
        <div className="max-w-7xl mx-auto min-h-0">
            {entries.map(([tabId, pane]) => {
                const isActive = tabId === activeTabId;
                const tabMeta = openTabMap.get(tabId);
                return (
                    <div
                        key={`${contextKey}:${tabId}:${pane.nonce}`}
                        className={isActive ? 'block' : 'hidden'}
                        aria-hidden={!isActive}
                    >
                        <TabActivityProvider
                            tabId={tabId}
                            isActive={isActive}
                            activationCount={tabMeta?.activationCount || 1}
                            portalContainer={ctx?.portalContainer || null}
                        >
                            <ErrorBoundary showDetails>
                                <Suspense fallback={<TabPaneLoader />}>
                                    {pane.element}
                                </Suspense>
                            </ErrorBoundary>
                        </TabActivityProvider>
                    </div>
                );
            })}
        </div>
    );
};

export default WorkspaceTabViewport;
