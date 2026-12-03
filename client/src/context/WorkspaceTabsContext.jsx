import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from './AuthContext';
import { useConfirm } from './ConfirmContext';
import { useMenuItems } from '../hooks/useMenuItems';
import { useWorkspaceTabShortcuts } from '../hooks/useWorkspaceTabShortcuts';
import {
    isTabDirty,
    isAnyDirty,
    clearTabDirty,
    clearAllDirty,
    getDirtyTabIds,
    subscribeDirty,
} from '../store/dirtyState';
import {
    MAX_OPEN_TABS,
    STALE_REFETCH_THRESHOLD_MS,
    normalizeTabId,
    resolveTabMeta,
    isPathAllowedForUser,
    getTabsStorageKey,
} from '../components/workspace/tabRouteMeta';

const WorkspaceTabsContext = createContext(null);

export const WorkspaceTabsProvider = ({ enabled = false, portalContainer = null, children }) => {
    const { user } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const confirm = useConfirm();
    const queryClient = useQueryClient();
    const { flatItems = [] } = useMenuItems();

    const activeTabId = normalizeTabId(location.pathname);
    const currentFullPath = `${location.pathname}${location.search || ''}`;
    const contextKey = user ? `${user.id}:${user.company_id || 0}:${user.branch_id || 0}` : 'anon';

    const [tabs, setTabs] = useState([]);
    const [hydratedContextKey, setHydratedContextKey] = useState(null);
    const [showAltHints, setShowAltHints] = useState(false);
    const [dirtyVersion, setDirtyVersion] = useState(0);

    const tabsRef = useRef(tabs);
    tabsRef.current = tabs;
    const historyStackRef = useRef([]);
    const lastHiddenAtRef = useRef(new Map());
    const prevActiveRef = useRef(null);
    const hydratedContextRef = useRef(null);

    // Suscribirse a cambios de dirtyState para actualizar los indicadores visuales en la barra
    useEffect(() => {
        if (!enabled) return undefined;
        return subscribeDirty(() => setDirtyVersion((v) => v + 1));
    }, [enabled]);

    const dirtyTabIds = useMemo(() => {
        void dirtyVersion;
        return getDirtyTabIds();
    }, [dirtyVersion]);

    // 1. Hidratar o reiniciar pestañas al cambiar de usuario/empresa/sucursal
    useEffect(() => {
        if (!enabled || !user?.id) {
            if (!user?.id) {
                clearAllDirty();
            } else if (hydratedContextRef.current) {
                for (const id of getDirtyTabIds()) {
                    if (id !== activeTabId) {
                        clearTabDirty(id);
                    }
                }
            }
            hydratedContextRef.current = null;
            setHydratedContextKey(null);
            historyStackRef.current = [];
            lastHiddenAtRef.current.clear();
            prevActiveRef.current = null;
            setTabs([]);
            return;
        }
        if (hydratedContextRef.current === contextKey) return;

        // Si venimos de otro contexto de empresa/sucursal, limpiar estado sucio previo
        if (hydratedContextRef.current && hydratedContextRef.current !== contextKey) {
            clearAllDirty();
        }
        hydratedContextRef.current = contextKey;
        setHydratedContextKey(contextKey);
        lastHiddenAtRef.current.clear();
        prevActiveRef.current = activeTabId;

        const storageKey = getTabsStorageKey(user);
        let restored = [];
        try {
            const raw = storageKey ? localStorage.getItem(storageKey) : null;
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    restored = parsed
                        .filter((t) => t?.id && isPathAllowedForUser(t.id, user, flatItems))
                        .slice(0, MAX_OPEN_TABS)
                        .map((t) => {
                            const meta = resolveTabMeta(t.id, flatItems);
                            return {
                                id: meta.id,
                                fullPath: t.fullPath || meta.id,
                                label: meta.label,
                                icon: meta.icon,
                                pinned: Boolean(t.pinned),
                                reloadNonce: 0,
                                activationCount: 0,
                            };
                        });
                }
            }
        } catch {
            restored = [];
        }

        const currentMeta = resolveTabMeta(activeTabId, flatItems);
        const hasCurrent = restored.some((t) => t.id === activeTabId);
        const initialTabs = hasCurrent
            ? restored.map((t) => (t.id === activeTabId ? { ...t, fullPath: currentFullPath, activationCount: 1 } : t))
            : [...restored, {
                id: currentMeta.id,
                fullPath: currentFullPath,
                label: currentMeta.label,
                icon: currentMeta.icon,
                pinned: activeTabId === '/dashboard',
                reloadNonce: 0,
                activationCount: 1,
            }].slice(-MAX_OPEN_TABS);

        historyStackRef.current = [activeTabId];
        setTabs(initialTabs);
    }, [enabled, contextKey, user?.id]);

    // 2. Sincronizar títulos e íconos y depurar permisos cuando flatItems termine de cargar
    useEffect(() => {
        if (!enabled || !flatItems.length || !user?.id) return;
        const removedIds = [];
        setTabs((prev) => {
            const next = [];
            for (const t of prev) {
                if (t.id !== activeTabId && !isPathAllowedForUser(t.id, user, flatItems)) {
                    removedIds.push(t.id);
                    continue;
                }
                const meta = resolveTabMeta(t.id, flatItems);
                if (meta.label === t.label && meta.icon === t.icon) {
                    next.push(t);
                } else {
                    next.push({ ...t, label: meta.label, icon: meta.icon });
                }
            }
            return next;
        });
        if (removedIds.length > 0) {
            const removedSet = new Set(removedIds);
            historyStackRef.current = historyStackRef.current.filter((id) => !removedSet.has(id));
            removedIds.forEach((id) => clearTabDirty(id));
        }
    }, [enabled, flatItems, user, activeTabId]);

    // 3. Registrar navegación de ruta activa en tabs, MRU y caché stale-while-revalidate
    useEffect(() => {
        if (!enabled || !user?.id || hydratedContextRef.current !== contextKey) return;

        const prevId = prevActiveRef.current;
        if (prevId && prevId !== activeTabId) {
            lastHiddenAtRef.current.set(prevId, Date.now());
            const hiddenSince = lastHiddenAtRef.current.get(activeTabId);
            if (hiddenSince && (Date.now() - hiddenSince) >= STALE_REFETCH_THRESHOLD_MS && !isAnyDirty()) {
                queryClient.refetchQueries({ type: 'active', stale: true }).catch(() => {});
            }
        }
        prevActiveRef.current = activeTabId;

        // Actualizar pila MRU (para Alt + Q)
        historyStackRef.current = [
            ...historyStackRef.current.filter((id) => id !== activeTabId),
            activeTabId,
        ];

        setTabs((prev) => {
            const existsIdx = prev.findIndex((t) => t.id === activeTabId);
            if (existsIdx !== -1) {
                const existing = prev[existsIdx];
                const next = [...prev];
                next[existsIdx] = {
                    ...existing,
                    fullPath: currentFullPath,
                    activationCount: (existing.activationCount || 0) + (prevId !== activeTabId ? 1 : 0),
                };
                return next;
            }

            const meta = resolveTabMeta(activeTabId, flatItems);
            const newTab = {
                id: meta.id,
                fullPath: currentFullPath,
                label: meta.label,
                icon: meta.icon,
                pinned: false,
                reloadNonce: 0,
                activationCount: 1,
            };

            if (prev.length < MAX_OPEN_TABS) {
                return [...prev, newTab];
            }

            // Si alcanzó el límite de 10 pestañas, cerrar la más antigua inactiva sin cambios ni pin
            const victim = prev.find((t) => t.id !== activeTabId && !t.pinned && !isTabDirty(t.id));
            if (!victim) {
                toast.warning(`Límite de ${MAX_OPEN_TABS} pestañas alcanzado. Se abrió temporalmente para no descartar pestañas fijadas o con cambios sin guardar.`);
                return [...prev, newTab];
            }

            historyStackRef.current = historyStackRef.current.filter((id) => id !== victim.id);
            return [...prev.filter((t) => t.id !== victim.id), newTab];
        });
    }, [enabled, activeTabId, currentFullPath, contextKey, user?.id]);

    // 4. Persistir metadata ligera de pestañas en localStorage
    useEffect(() => {
        if (!enabled || !user?.id || hydratedContextKey !== contextKey || tabs.length === 0) return;
        const storageKey = getTabsStorageKey(user);
        if (!storageKey) return;
        try {
            const compact = tabs.map((t) => ({
                id: t.id,
                fullPath: t.fullPath,
                pinned: Boolean(t.pinned),
            }));
            localStorage.setItem(storageKey, JSON.stringify(compact));
        } catch {
            /* ignore storage quota errors */
        }
    }, [enabled, tabs, contextKey, user]);

    const activateTab = useCallback((tabId) => {
        const target = tabs.find((t) => t.id === tabId);
        const dest = target?.fullPath || tabId;
        if (!dest) return;
        if (normalizeTabId(dest) === activeTabId && dest === currentFullPath) return;
        navigate(dest);
    }, [tabs, activeTabId, currentFullPath, navigate]);

    const activateTabByIndex = useCallback((idx) => {
        if (idx < 0 || idx >= tabs.length) return;
        activateTab(tabs[idx].id);
    }, [tabs, activateTab]);

    const activateLastTab = useCallback(() => {
        if (tabs.length === 0) return;
        activateTab(tabs[tabs.length - 1].id);
    }, [tabs, activateTab]);

    const toggleLastUsedTab = useCallback(() => {
        const validIds = new Set(tabs.map((t) => t.id));
        const cleanStack = historyStackRef.current.filter((id) => validIds.has(id));
        historyStackRef.current = cleanStack;
        if (cleanStack.length < 2) {
            if (tabs.length >= 2) {
                const other = tabs.find((t) => t.id !== activeTabId);
                if (other) activateTab(other.id);
            }
            return;
        }
        const previousTabId = cleanStack[cleanStack.length - 2];
        if (previousTabId && previousTabId !== activeTabId) {
            activateTab(previousTabId);
        }
    }, [tabs, activeTabId, activateTab]);

    const activateAdjacentTab = useCallback((delta) => {
        if (tabs.length <= 1) return;
        const currentIdx = tabs.findIndex((t) => t.id === activeTabId);
        if (currentIdx === -1) return;
        const nextIdx = (currentIdx + delta + tabs.length) % tabs.length;
        activateTab(tabs[nextIdx].id);
    }, [tabs, activeTabId, activateTab]);

    const closeTab = useCallback(async (tabId, { force = false } = {}) => {
        const target = tabsRef.current.find((t) => t.id === tabId);
        if (!target) return false;
        if (target.pinned && !force) {
            toast.info('Desfija la pestaña antes de cerrarla');
            return false;
        }

        if (!force && isTabDirty(tabId)) {
            const ok = await confirm({
                title: `¿Cerrar "${target.label}" sin guardar?`,
                message: 'Esta pestaña tiene cambios pendientes que aún no han sido guardados. Si la cierras ahora, esos datos se perderán.',
                confirmLabel: 'Descartar y cerrar',
                cancelLabel: 'Permanecer',
                variant: 'warning',
            });
            if (!ok) return false;
            clearTabDirty(tabId);
        }

        const remaining = tabsRef.current.filter((t) => t.id !== tabId);
        historyStackRef.current = historyStackRef.current.filter((id) => id !== tabId);
        lastHiddenAtRef.current.delete(tabId);

        if (remaining.length === 0) {
            const dashMeta = resolveTabMeta('/dashboard', flatItems);
            setTabs([{
                id: '/dashboard',
                fullPath: '/dashboard',
                label: dashMeta.label,
                icon: dashMeta.icon,
                pinned: false,
                reloadNonce: activeTabId === '/dashboard' ? Date.now() : 0,
                activationCount: 1,
            }]);
            historyStackRef.current = ['/dashboard'];
            if (activeTabId !== '/dashboard') {
                navigate('/dashboard');
            }
            return true;
        }

        setTabs(remaining);
        if (tabId === activeTabId) {
            const mruNext = [...historyStackRef.current].reverse().find((id) => remaining.some((t) => t.id === id));
            const fallback = remaining.find((t) => t.id === mruNext) || remaining[remaining.length - 1];
            if (fallback) {
                navigate(fallback.fullPath || fallback.id);
            }
        }
        return true;
    }, [activeTabId, confirm, navigate, flatItems]);

    const closeActiveTab = useCallback(() => {
        if (!activeTabId) return;
        closeTab(activeTabId);
    }, [activeTabId, closeTab]);

    const closeOtherTabs = useCallback(async (keepTabId) => {
        const candidates = tabsRef.current.filter((t) => t.id !== keepTabId && !t.pinned);
        if (candidates.length === 0) return;

        const dirtyCandidates = candidates.filter((t) => isTabDirty(t.id));
        if (dirtyCandidates.length > 0) {
            const ok = await confirm({
                title: '¿Cerrar otras pestañas con cambios sin guardar?',
                message: `Hay ${dirtyCandidates.length} pestaña(s) con datos sin guardar (${dirtyCandidates.map((t) => t.label).join(', ')}). Si continúas, se perderán esos cambios.`,
                confirmLabel: 'Descartar y cerrar',
                cancelLabel: 'Cancelar',
                variant: 'warning',
            });
            if (!ok) return;
            dirtyCandidates.forEach((t) => clearTabDirty(t.id));
        }

        const kept = tabsRef.current.filter((t) => t.id === keepTabId || t.pinned);
        const keptIds = new Set(kept.map((t) => t.id));
        historyStackRef.current = historyStackRef.current.filter((id) => keptIds.has(id));
        setTabs(kept);
        if (!keptIds.has(activeTabId)) {
            const dest = kept.find((t) => t.id === keepTabId) || kept[0];
            if (dest) navigate(dest.fullPath || dest.id);
        }
    }, [activeTabId, confirm, navigate]);

    const closeAllTabs = useCallback(async () => {
        const candidates = tabsRef.current.filter((t) => !t.pinned);
        const dirtyCandidates = candidates.filter((t) => isTabDirty(t.id));
        if (dirtyCandidates.length > 0) {
            const ok = await confirm({
                title: '¿Cerrar todas las pestañas?',
                message: `Hay ${dirtyCandidates.length} pestaña(s) con datos sin guardar. Si cierras todas, esos datos se perderán.`,
                confirmLabel: 'Descartar y cerrar todas',
                cancelLabel: 'Cancelar',
                variant: 'warning',
            });
            if (!ok) return;
            dirtyCandidates.forEach((t) => clearTabDirty(t.id));
        }

        const pinnedTabs = tabsRef.current.filter((t) => t.pinned);
        if (pinnedTabs.length > 0) {
            setTabs(pinnedTabs);
            historyStackRef.current = pinnedTabs.map((t) => t.id);
            if (!pinnedTabs.some((t) => t.id === activeTabId)) {
                navigate(pinnedTabs[0].fullPath || pinnedTabs[0].id);
            }
            return;
        }

        const dashMeta = resolveTabMeta('/dashboard', flatItems);
        setTabs([{
            id: '/dashboard',
            fullPath: '/dashboard',
            label: dashMeta.label,
            icon: dashMeta.icon,
            pinned: false,
            reloadNonce: Date.now(),
            activationCount: 1,
        }]);
        historyStackRef.current = ['/dashboard'];
        navigate('/dashboard');
    }, [activeTabId, confirm, navigate, flatItems]);

    const togglePinTab = useCallback((tabId) => {
        setTabs((prev) => {
            const updated = prev.map((t) => (t.id === tabId ? { ...t, pinned: !t.pinned } : t));
            return [
                ...updated.filter((t) => t.pinned),
                ...updated.filter((t) => !t.pinned),
            ];
        });
    }, []);

    const reloadTab = useCallback(async (tabId) => {
        const targetId = tabId || activeTabId;
        const target = tabs.find((t) => t.id === targetId);
        if (isTabDirty(targetId)) {
            const ok = await confirm({
                title: `¿Recargar "${target?.label || 'esta pestaña'}"?`,
                message: 'Esta pestaña tiene cambios sin guardar. Si la recargas ahora, esos datos se descartarán.',
                confirmLabel: 'Descartar y recargar',
                cancelLabel: 'Cancelar',
                variant: 'warning',
            });
            if (!ok) return;
        }
        clearTabDirty(targetId);
        setTabs((prev) => prev.map((t) => (
            t.id === targetId ? { ...t, reloadNonce: (t.reloadNonce || 0) + 1 } : t
        )));
        queryClient.invalidateQueries({ type: 'active' }).catch(() => {});
        toast.success('Pestaña recargada', { id: 'workspace-tab-reloaded', duration: 1800 });
    }, [activeTabId, tabs, confirm, queryClient]);

    const reloadActiveTab = useCallback(() => {
        reloadTab(activeTabId);
    }, [activeTabId, reloadTab]);

    useWorkspaceTabShortcuts({
        enabled,
        activateTabByIndex,
        activateLastTab,
        toggleLastUsedTab,
        activateAdjacentTab,
        closeActiveTab,
        reloadActiveTab,
        setShowAltHints,
    });

    const value = useMemo(() => ({
        enabled,
        portalContainer,
        contextKey,
        tabs,
        activeTabId,
        dirtyTabIds,
        showAltHints,
        maxOpenTabs: MAX_OPEN_TABS,
        activateTab,
        activateTabByIndex,
        activateLastTab,
        toggleLastUsedTab,
        activateAdjacentTab,
        closeTab,
        closeActiveTab,
        closeOtherTabs,
        closeAllTabs,
        togglePinTab,
        reloadTab,
        reloadActiveTab,
    }), [
        enabled,
        portalContainer,
        contextKey,
        tabs,
        activeTabId,
        dirtyTabIds,
        showAltHints,
        activateTab,
        activateTabByIndex,
        activateLastTab,
        toggleLastUsedTab,
        activateAdjacentTab,
        closeTab,
        closeActiveTab,
        closeOtherTabs,
        closeAllTabs,
        togglePinTab,
        reloadTab,
        reloadActiveTab,
    ]);

    return (
        <WorkspaceTabsContext.Provider value={value}>
            {children}
        </WorkspaceTabsContext.Provider>
    );
};

export const useWorkspaceTabs = () => useContext(WorkspaceTabsContext);
