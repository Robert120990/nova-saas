import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import UpdateAvailableModal from '../components/ui/UpdateAvailableModal';
import { useAuth } from './AuthContext';
import { isAnyDirty, getDirtyPages, subscribeDirty, allowControlledReload } from '../store/dirtyState';

const UpdateContext = createContext(null);

const AUTO_COUNTDOWN_SECONDS = 8;
const AUTO_POSTPONE_MS = 5 * 60 * 1000;
const READINESS_MAX_ATTEMPTS = 20;
const READINESS_RETRY_MS = 3000;

export const useUpdate = () => {
    const context = useContext(UpdateContext);
    if (!context) {
        throw new Error('useUpdate debe usarse dentro de un UpdateProvider');
    }
    return context;
};

export const UpdateProvider = ({ children }) => {
    const { user } = useAuth();
    const rawPolicy = ['auto', 'prompt', 'manual'].includes(user?.update_policy) ? user.update_policy : 'prompt';
    const updatePolicy = user?.id ? rawPolicy : 'prompt';

    // Versión semántica autoincrementable y commit compilados en el frontend actual
    const buildCommit = typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__).trim() : 'unknown';
    const buildVersion = typeof __APP_SEMANTIC_VERSION__ !== 'undefined' ? String(__APP_SEMANTIC_VERSION__).trim() : 'unknown';

    const [updateAvailable, setUpdateAvailable] = useState(false);
    const [updateInfo, setUpdateInfo] = useState({
        version: buildVersion !== 'unknown' ? buildVersion : 'v2.08.02',
        commit: buildCommit !== 'unknown' ? buildCommit : '',
        rawVersion: '',
        summary: '',
        notes: [],
        publishedAt: null
    });
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isUpdating, setIsUpdating] = useState(false);
    const [waitingForCleanState, setWaitingForCleanState] = useState(false);
    const [autoCountdown, setAutoCountdown] = useState(null);
    const [readinessStatus, setReadinessStatus] = useState(null);

    const isUpdatingRef = useRef(false);
    const updateInfoRef = useRef(updateInfo);
    updateInfoRef.current = updateInfo;
    const updatePolicyRef = useRef(updatePolicy);
    updatePolicyRef.current = updatePolicy;
    const prevPolicyRef = useRef(updatePolicy);
    const autoCountdownRef = useRef(autoCountdown);
    autoCountdownRef.current = autoCountdown;
    const waitingForCleanStateRef = useRef(waitingForCleanState);
    waitingForCleanStateRef.current = waitingForCleanState;

    const getAutoPostponeUntil = useCallback((info) => {
        const target = info?.commit || info?.rawVersion || info?.version;
        if (!target) return 0;
        return Number(sessionStorage.getItem(`update_auto_postpone_${target}`) || 0);
    }, []);

    // Ejecutar recarga controlada verificando primero el Readiness Gate del servidor
    const applyUpdate = useCallback(async ({ isAuto = false } = {}) => {
        if (isUpdatingRef.current) return;

        if (!isAuto && isAnyDirty()) {
            const pages = getDirtyPages().join(', ');
            const proceed = window.confirm(
                `Hay datos pendientes de guardar en las pantallas: ${pages}.\n` +
                `Los borradores activos están preservados, pero se recomienda completar o guardar antes de recargar.\n\n` +
                `¿Desea continuar con la actualización ahora?`
            );
            if (!proceed) return;
        }

        if (isAuto && isAnyDirty()) {
            try { window.dispatchEvent(new CustomEvent('sipe:flush-drafts')); } catch {}
            setWaitingForCleanState(true);
            setAutoCountdown(null);
            setIsModalOpen(false);
            return;
        }

        isUpdatingRef.current = true;
        setIsUpdating(true);
        setAutoCountdown(null);
        setReadinessStatus({
            waiting: true,
            attempt: 1,
            maxAttempts: READINESS_MAX_ATTEMPTS,
            reason: 'Verificando que MySQL, Backend y DTE API estén listos...',
            stage: null,
            checks: null
        });

        // 1. Puerta de preparación (Readiness Gate): espera a que MySQL, Backend, DTE API y Frontend dist terminen
        let serverReady = false;
        let lastReason = 'Los servicios del servidor aún se están reiniciando o compilando.';
        for (let attempt = 1; attempt <= READINESS_MAX_ATTEMPTS; attempt++) {
            if (isAuto && isAnyDirty()) {
                isUpdatingRef.current = false;
                setIsUpdating(false);
                setReadinessStatus(null);
                setWaitingForCleanState(true);
                setIsModalOpen(false);
                return;
            }

            try {
                const { data } = await axios.get('/api/system/update-readiness', {
                    headers: { 'Cache-Control': 'no-cache' },
                    timeout: 5000
                });

                if (data?.ready === true) {
                    serverReady = true;
                    if (data.summary || (Array.isArray(data.notes) && data.notes.length > 0)) {
                        setUpdateInfo(prev => ({
                            ...prev,
                            summary: data.summary || prev.summary,
                            notes: Array.isArray(data.notes) && data.notes.length > 0 ? data.notes : prev.notes,
                            publishedAt: data.publishedAt || prev.publishedAt
                        }));
                    }
                    break;
                }

                lastReason = data?.reason || lastReason;
                setReadinessStatus({
                    waiting: true,
                    attempt,
                    maxAttempts: READINESS_MAX_ATTEMPTS,
                    reason: lastReason,
                    stage: data?.deployStage || null,
                    checks: data?.checks || null
                });
            } catch {
                lastReason = 'El backend o las APIs están terminando de reiniciar. Esperando reconexión...';
                setReadinessStatus({
                    waiting: true,
                    attempt,
                    maxAttempts: READINESS_MAX_ATTEMPTS,
                    reason: lastReason,
                    stage: 'restarting_apis',
                    checks: null
                });
            }

            if (attempt < READINESS_MAX_ATTEMPTS) {
                await new Promise(resolve => setTimeout(resolve, READINESS_RETRY_MS));
            }
        }

        if (!serverReady) {
            isUpdatingRef.current = false;
            setIsUpdating(false);
            setReadinessStatus(null);
            toast.warning('El servidor aún está completando el reinicio o compilación. Intenta nuevamente en unos segundos.');
            return;
        }

        if (isAuto && isAnyDirty()) {
            isUpdatingRef.current = false;
            setIsUpdating(false);
            setReadinessStatus(null);
            setWaitingForCleanState(true);
            setIsModalOpen(false);
            return;
        }

        setReadinessStatus(null);

        // 2. Volcar sincrónicamente todos los borradores y snapshots POS antes de recargar
        try {
            window.dispatchEvent(new CustomEvent('sipe:flush-drafts'));
        } catch (e) {
            console.warn('[UpdateContext] Error guardando borradores:', e);
        }
        await new Promise(resolve => setTimeout(resolve, 120));

        // Desactivar temporalmente diálogo nativo beforeunload para recarga controlada
        allowControlledReload();

        if (isAuto) {
            toast.info('Aplicando actualización del sistema (tu sesión y pestañas se conservarán)...', {
                id: 'auto-update-running',
                duration: 3000
            });
        }

        const current = updateInfoRef.current;
        const targetCommit = current.commit || current.rawVersion || '';
        const targetVersion = current.version || '';

        if (targetCommit) {
            localStorage.setItem('app_commit', targetCommit);
            localStorage.setItem('app_version', targetCommit);
            localStorage.setItem('last_applied_commit', targetCommit);
            sessionStorage.setItem(`update_snooze_${targetCommit}`, String(Date.now() + 30 * 60 * 1000));
        }
        if (targetVersion) {
            localStorage.setItem('app_semantic_version', targetVersion);
            localStorage.setItem('last_applied_version', targetVersion);
            sessionStorage.setItem(`update_snooze_${targetVersion}`, String(Date.now() + 30 * 60 * 1000));
        }

        // 3. Activar nuevo Service Worker si está en espera
        try {
            if (typeof window.__triggerSWUpdate === 'function') {
                await window.__triggerSWUpdate();
            }
        } catch (e) {
            console.warn('[UpdateContext] Error activando nuevo Service Worker:', e);
        }

        // 4. Limpiar caches de recursos estáticos si la API de CacheStorage está disponible
        try {
            if ('caches' in window) {
                const keys = await window.caches.keys();
                await Promise.all(keys.map(k => window.caches.delete(k)));
            }
        } catch (e) {
            console.warn('[UpdateContext] Error limpiando cache de navegador:', e);
        }

        // 5. Recarga con cache-busting para pedir el nuevo index.html compilado
        setTimeout(() => {
            try {
                const url = new URL(window.location.href);
                url.searchParams.set('_v', Date.now().toString());
                window.location.replace(url.toString());
            } catch {
                window.location.reload();
            }
        }, 250);
    }, []);

    // Comprobar y gestionar la detección de actualizaciones según la política del rol
    const handleUpdateDetected = useCallback(({
        version,
        commit,
        rawVersion,
        softCommit = null,
        softVersion = null,
        softCommits = [],
        silent = false,
        summary = '',
        notes = [],
        publishedAt = null,
        ready = true,
        deployInProgress = false,
        isSimulated = false
    }) => {
        if (window.location.pathname.startsWith('/scan-dte')) return;
        if (!isSimulated && (deployInProgress || ready === false)) return;

        const serverVersion = (version ? String(version).trim() : '').replace(/^#/, '');
        const serverCommit = (commit ? String(commit).trim() : (rawVersion ? String(rawVersion).trim() : '')).replace(/^#/, '');
        const serverSoftCommit = (softCommit ? String(softCommit).trim() : '').replace(/^#/, '');
        const serverSoftVersion = (softVersion ? String(softVersion).trim() : '').replace(/^#/, '');
        const serverSoftCommits = Array.from(new Set([
            serverSoftCommit,
            ...(Array.isArray(softCommits) ? softCommits.map(c => (c ? String(c).trim() : '').replace(/^#/, '')) : []),
        ].filter(c => c && c !== 'unknown')));

        if (!serverCommit || serverCommit === 'unknown') return;

        const lastAppliedCommit = localStorage.getItem('last_applied_commit');
        const lastAppliedVersion = localStorage.getItem('last_applied_version');

        const commitMatch = (a, b) => {
            if (!a || !b || a === 'unknown' || b === 'unknown') return false;
            const ca = a.trim().toLowerCase();
            const cb = b.trim().toLowerCase();
            if (ca === cb) return true;
            if (ca.length >= 7 && cb.length >= 7 && ca.slice(0, 7) === cb.slice(0, 7)) return true;
            return false;
        };

        const matchesSoftBuild = serverSoftCommits.some(c => commitMatch(c, buildCommit)) ||
                                 (buildVersion !== 'unknown' && serverSoftVersion && serverSoftVersion === buildVersion);
        const matchesBuild = commitMatch(serverCommit, buildCommit) ||
                             (buildVersion !== 'unknown' && serverVersion && serverVersion === buildVersion) ||
                             matchesSoftBuild;
        const matchesApplied = commitMatch(serverCommit, lastAppliedCommit) ||
                               (lastAppliedVersion && serverVersion && serverVersion === lastAppliedVersion) ||
                               serverSoftCommits.some(c => commitMatch(c, lastAppliedCommit));

        if (!isSimulated && (matchesBuild || matchesApplied || silent === true && matchesSoftBuild)) {
            setUpdateAvailable(false);
            setIsModalOpen(false);
            setWaitingForCleanState(false);
            setAutoCountdown(null);
            return;
        }

        const displayCommit = serverCommit.startsWith('v') ? '' : serverCommit;
        const displayVersion = serverVersion || (displayCommit ? `v2.08.${displayCommit.slice(0, 4)}` : 'v2.08.02');

        const newInfo = {
            version: displayVersion,
            commit: displayCommit,
            rawVersion: serverCommit || displayVersion,
            summary: typeof summary === 'string' ? summary.trim() : '',
            notes: Array.isArray(notes) ? notes : [],
            publishedAt: publishedAt || null
        };

        setUpdateInfo(newInfo);
        setUpdateAvailable(true);

        const activePolicy = updatePolicyRef.current;

        // Política 'manual': mostrar solo indicador en Navbar sin pop-up intrusivo
        if (activePolicy === 'manual' && !isSimulated) {
            setIsModalOpen(false);
            setWaitingForCleanState(false);
            setAutoCountdown(null);
            return;
        }

        // Política 'auto': actualizar automáticamente sin perder trabajo activo
        if (activePolicy === 'auto') {
            const autoPostponedUntil = getAutoPostponeUntil(newInfo);
            if (!isSimulated && Date.now() < autoPostponedUntil) {
                setWaitingForCleanState(false);
                setAutoCountdown(null);
                setIsModalOpen(false);
                return;
            }

            if (isAnyDirty()) {
                try { window.dispatchEvent(new CustomEvent('sipe:flush-drafts')); } catch {}
                setWaitingForCleanState(true);
                setAutoCountdown(null);
                setIsModalOpen(false);
                return;
            }

            setWaitingForCleanState(false);
            setIsModalOpen(true);
            setAutoCountdown(prev => (prev === null ? AUTO_COUNTDOWN_SECONDS : prev));
            return;
        }

        // Política 'prompt': mostrar pop-up con detalle si no ha sido pospuesta en esta sesión
        const targetCommit = displayCommit || serverCommit;
        const snoozeKey1 = `update_snooze_${targetCommit}`;
        const snoozeKey2 = `update_snooze_${displayVersion}`;
        const snoozedUntil = Math.max(
            Number(sessionStorage.getItem(snoozeKey1) || 0),
            Number(sessionStorage.getItem(snoozeKey2) || 0)
        );

        if (isSimulated || Date.now() > snoozedUntil) {
            setIsModalOpen(true);
        }
    }, [buildCommit, buildVersion, getAutoPostponeUntil]);

    // Posponer actualización ("Más tarde" en prompt, o "Esperar 5 min" en auto)
    const postponeAutoUpdate = useCallback(() => {
        const current = updateInfoRef.current;
        const target = current.commit || current.rawVersion || current.version;
        if (target) {
            sessionStorage.setItem(`update_auto_postpone_${target}`, String(Date.now() + AUTO_POSTPONE_MS));
        }
        setAutoCountdown(null);
        setWaitingForCleanState(false);
        setIsModalOpen(false);
    }, []);

    const dismissModal = useCallback(() => {
        if (updatePolicyRef.current === 'auto') {
            postponeAutoUpdate();
            return;
        }
        setIsModalOpen(false);
        const current = updateInfoRef.current;
        const targetCommit = current.commit || current.rawVersion;
        if (targetCommit) {
            sessionStorage.setItem(`update_snooze_${targetCommit}`, String(Date.now() + 60 * 60 * 1000));
        }
        if (current.version) {
            sessionStorage.setItem(`update_snooze_${current.version}`, String(Date.now() + 60 * 60 * 1000));
        }
    }, [postponeAutoUpdate]);

    const openModal = useCallback(() => {
        setAutoCountdown(null);
        setIsModalOpen(true);
    }, []);

    // Cuenta regresiva automática para roles con política 'auto' cuando están inactivos (!isAnyDirty)
    useEffect(() => {
        if (autoCountdown === null || isUpdatingRef.current) return undefined;
        if (updatePolicy !== 'auto') {
            setAutoCountdown(null);
            return undefined;
        }

        if (isAnyDirty()) {
            try { window.dispatchEvent(new CustomEvent('sipe:flush-drafts')); } catch {}
            setAutoCountdown(null);
            setWaitingForCleanState(true);
            setIsModalOpen(false);
            return undefined;
        }

        if (autoCountdown <= 0) {
            setAutoCountdown(null);
            applyUpdate({ isAuto: true });
            return undefined;
        }

        const timer = setTimeout(() => {
            setAutoCountdown(c => (typeof c === 'number' ? c - 1 : null));
        }, 1000);
        return () => clearTimeout(timer);
    }, [autoCountdown, updatePolicy, applyUpdate]);

    // Escuchar dirtyState: si un rol 'auto' terminó su venta/operación pendiente, actualizar en 2s de forma segura
    useEffect(() => {
        if (!updateAvailable || updatePolicy !== 'auto') return undefined;

        let deferTimer = null;
        const evaluateAutoState = () => {
            if (isUpdatingRef.current) return;
            const current = updateInfoRef.current;
            if (Date.now() < getAutoPostponeUntil(current)) return;

            if (isAnyDirty()) {
                if (deferTimer) {
                    clearTimeout(deferTimer);
                    deferTimer = null;
                }
                setWaitingForCleanState(true);
                if (autoCountdownRef.current !== null) {
                    setAutoCountdown(null);
                    setIsModalOpen(false);
                }
            } else if (waitingForCleanStateRef.current) {
                if (deferTimer) clearTimeout(deferTimer);
                deferTimer = setTimeout(() => {
                    if (!isAnyDirty() && !isUpdatingRef.current && updatePolicyRef.current === 'auto') {
                        setWaitingForCleanState(false);
                        applyUpdate({ isAuto: true });
                    }
                }, 2000);
            }
        };

        evaluateAutoState();
        const unsubscribe = subscribeDirty(evaluateAutoState);
        return () => {
            unsubscribe();
            if (deferTimer) clearTimeout(deferTimer);
        };
    }, [updateAvailable, updatePolicy, applyUpdate, getAutoPostponeUntil]);

    // Re-evaluar únicamente cuando cambia la política del rol en caliente (heartbeat o cambio de contexto)
    useEffect(() => {
        const prev = prevPolicyRef.current;
        prevPolicyRef.current = updatePolicy;
        if (prev === updatePolicy) return;
        if (!updateAvailable || isUpdatingRef.current) return;

        const current = updateInfoRef.current;
        if (updatePolicy === 'auto') {
            if (Date.now() < getAutoPostponeUntil(current)) return;
            if (isAnyDirty()) {
                setWaitingForCleanState(true);
                setAutoCountdown(null);
                setIsModalOpen(false);
            } else {
                setWaitingForCleanState(false);
                setIsModalOpen(true);
                setAutoCountdown(AUTO_COUNTDOWN_SECONDS);
            }
        } else {
            setAutoCountdown(null);
            setWaitingForCleanState(false);
            if (updatePolicy === 'manual') {
                setIsModalOpen(false);
            }
        }
    }, [updatePolicy, updateAvailable, getAutoPostponeUntil]);

    // Escuchador global para WebSocket, Service Worker y simulaciones
    useEffect(() => {
        window.__notifyAppUpdate = (data) => {
            handleUpdateDetected(data || {});
        };

        if (window.__pendingAppUpdate) {
            const pending = window.__pendingAppUpdate;
            delete window.__pendingAppUpdate;
            handleUpdateDetected(pending);
        }

        window.__simulateUpdate = (customVersion, customCommit, customSummary, customNotes) => {
            sessionStorage.clear();
            handleUpdateDetected({
                version: customVersion || 'v2.08.99',
                commit: customCommit || '44e35d6',
                rawVersion: customCommit || '44e35d6',
                summary: customSummary || 'Actualización segura con verificación de APIs y respaldo automático de borradores.',
                notes: Array.isArray(customNotes) ? customNotes : [
                    { type: 'Nuevo', scope: 'Actualizaciones', text: 'Verificación de MySQL, Backend y DTE API antes de recargar.' },
                    { type: 'Mejora', scope: 'POS Ventas', text: 'Preservación automática del carrito y sesión activa al actualizar.' }
                ],
                isSimulated: true
            });
        };

        return () => {
            delete window.__notifyAppUpdate;
            delete window.__simulateUpdate;
        };
    }, [handleUpdateDetected]);

    // Consulta periódica al endpoint /api/health del servidor
    useEffect(() => {
        const checkServerVersion = async () => {
            if (isUpdatingRef.current || document.visibilityState !== 'visible') return;
            try {
                const { data } = await axios.get('/api/health', {
                    headers: { 'Cache-Control': 'no-cache' }
                });

                if (data?.deployInProgress || data?.ready === false) return;

                const serverCommit = data.commit || data.version || '';
                const serverAppVersion = data.appVersion || '';

                if (serverCommit && serverCommit !== 'unknown') {
                    handleUpdateDetected({
                        version: serverAppVersion,
                        commit: serverCommit,
                        rawVersion: serverCommit,
                        softCommit: data.softCommit || null,
                        softVersion: data.softVersion || null,
                        softCommits: Array.isArray(data.softCommits) ? data.softCommits : [],
                        silent: Boolean(data.silent),
                        summary: data.summary || '',
                        notes: Array.isArray(data.notes) ? data.notes : [],
                        publishedAt: data.publishedAt || null,
                        ready: data.ready !== false,
                        deployInProgress: Boolean(data.deployInProgress)
                    });
                }
            } catch {
                // Silencioso ante desconexión de red temporal
            }
        };

        const initialTimer = setTimeout(checkServerVersion, 5000);
        const interval = setInterval(checkServerVersion, 3 * 60 * 1000);

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                checkServerVersion();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            clearTimeout(initialTimer);
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [handleUpdateDetected]);

    return (
        <UpdateContext.Provider
            value={{
                updateAvailable,
                updateInfo,
                updatePolicy,
                waitingForCleanState,
                autoCountdown,
                readinessStatus,
                isModalOpen,
                isUpdating,
                openModal,
                closeModal: dismissModal,
                postponeAutoUpdate,
                applyUpdate: () => applyUpdate({ isAuto: false })
            }}
        >
            {children}

            <UpdateAvailableModal
                open={isModalOpen}
                onClose={dismissModal}
                onUpdate={() => applyUpdate({ isAuto: false })}
                onPostponeAuto={postponeAutoUpdate}
                version={updateInfo.version}
                commit={updateInfo.commit}
                summary={updateInfo.summary}
                notes={updateInfo.notes}
                updatePolicy={updatePolicy}
                autoCountdown={autoCountdown}
                readinessStatus={readinessStatus}
                isUpdating={isUpdating}
            />
        </UpdateContext.Provider>
    );
};

export default UpdateContext;
