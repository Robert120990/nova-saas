import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Activity, RefreshCw, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import {
    ServerKpiCards,
    ServerServicesAndInfo,
    SlowQueriesPanel,
    DatabaseTablesPanel,
    RestartDteModal,
    TriggerDeployModal,
} from '../components/server';

const REFRESH_INTERVALS = [
    { label: '3 seg', value: 3000 },
    { label: '5 seg', value: 5000 },
    { label: '10 seg', value: 10000 },
    { label: 'Pausado', value: 0 },
];

const MAX_HISTORY_POINTS = 20;

const parsePermissions = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export default function ServerMetrics({ embedded = false }) {
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    const permissions = parsePermissions(user?.permissions);
    const canManageServer = user?.role === 'SuperAdmin' || permissions.includes('manage_server_terminal');

    const [refreshInterval, setRefreshInterval] = useState(5000);
    const [history, setHistory] = useState({ cpu: [], ram: [], dbLatency: [] });
    const [isRestartingDte, setIsRestartingDte] = useState(false);
    const [showRestartConfirm, setShowRestartConfirm] = useState(false);
    const [isDeploying, setIsDeploying] = useState(false);
    const [showDeployConfirm, setShowDeployConfirm] = useState(false);
    const [releaseNote, setReleaseNote] = useState('');

    const {
        data: metrics,
        isLoading,
        isFetching,
        refetch,
        error,
    } = useQuery({
        queryKey: ['system-metrics'],
        queryFn: async () => {
            const res = await axios.get('/api/system/metrics');
            return res.data;
        },
        refetchInterval: isTabActive && refreshInterval > 0 ? refreshInterval : false,
        refetchIntervalInBackground: false,
    });

    useEffect(() => {
        if (!metrics?.timestamp) return;
        setHistory((prev) => ({
            cpu: [...prev.cpu.slice(-(MAX_HISTORY_POINTS - 1)), metrics?.cpu?.percent ?? 0],
            ram: [...prev.ram.slice(-(MAX_HISTORY_POINTS - 1)), metrics?.memory?.system?.percent_used ?? 0],
            dbLatency: [...prev.dbLatency.slice(-(MAX_HISTORY_POINTS - 1)), metrics?.database?.latency_ms ?? 0],
        }));
    }, [metrics?.timestamp, metrics?.cpu?.percent, metrics?.memory?.system?.percent_used, metrics?.database?.latency_ms]);

    const handleManualRefresh = async () => {
        try {
            await refetch();
            toast.success('Métricas actualizadas');
        } catch {
            toast.error('Error al actualizar métricas');
        }
    };

    const handleRestartDte = async () => {
        setShowRestartConfirm(false);
        setIsRestartingDte(true);
        const toastId = toast.loading('Reiniciando microservicio DTE...');
        try {
            const res = await axios.post('/api/restart', { restart_key: 'novarestart2026' });
            if (res.data?.success || res.status === 200) {
                toast.success('Microservicio DTE reiniciado correctamente', { id: toastId });
            } else {
                toast.warning('Solicitud enviada al microservicio DTE', { id: toastId });
            }
            setTimeout(() => refetch(), 2000);
        } catch (err) {
            toast.error('Error al reiniciar DTE: ' + (err.response?.data?.message || err.message), { id: toastId });
        } finally {
            setIsRestartingDte(false);
        }
    };

    const handleTriggerDeploy = async () => {
        setShowDeployConfirm(false);
        setIsDeploying(true);
        const toastId = toast.loading('Iniciando auto-despliegue y compilación...');
        try {
            const res = await axios.post('/api/system/trigger-deploy', {
                release_note: releaseNote.trim(),
            });
            if (res.data?.success || res.status === 200) {
                setReleaseNote('');
                toast.success('Despliegue iniciado en segundo plano. Se publicará cuando MySQL y las APIs estén listas.', { id: toastId, duration: 6000 });
            } else {
                toast.warning('Solicitud enviada al servicio de auto-despliegue', { id: toastId });
            }
            setTimeout(() => refetch(), 3000);
        } catch (err) {
            toast.error('Error al iniciar despliegue: ' + (err.response?.data?.message || err.message), { id: toastId });
        } finally {
            setIsDeploying(false);
        }
    };

    const ramPercent = metrics?.memory?.system?.percent_used ?? 0;
    const diskPercent = metrics?.disk?.percent_used ?? 0;
    const dteOffline = metrics && metrics.services?.dte_api && !metrics.services.dte_api.online;
    const mhProdOffline = metrics && metrics.services?.mh_prod && !metrics.services.mh_prod.online;

    return (
        <div className={`space-y-5 ${embedded ? 'pb-6 animate-in fade-in duration-300' : 'pb-10'}`}>
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 rounded-xl border border-indigo-100 dark:border-indigo-900/60 text-indigo-600 dark:text-indigo-400">
                        <Activity className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className={`${embedded ? 'text-base' : 'text-lg'} font-bold text-slate-800 dark:text-white`}>
                                Monitor del Servidor
                            </h1>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                                EN VIVO
                            </span>
                        </div>
                        <p className="text-[12px] text-slate-500 dark:text-slate-400">
                            Hardware, firmadores MH, motor MySQL, consultas lentas y estado de microservicios
                        </p>
                    </div>
                </div>

                {/* Refresh controls */}
                <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                    <div className="flex items-center bg-slate-100 dark:bg-slate-900/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                        {REFRESH_INTERVALS.map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                onClick={() => setRefreshInterval(item.value)}
                                className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-all ${
                                    refreshInterval === item.value
                                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs font-semibold'
                                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                                }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={handleManualRefresh}
                        disabled={isFetching}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-xs disabled:opacity-50"
                        title="Actualizar métricas ahora"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-indigo-500' : ''}`} />
                        <span>Actualizar</span>
                    </button>
                </div>
            </div>

            {isLoading && !metrics && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
                    {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="h-36 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 p-4" />
                    ))}
                </div>
            )}

            {error && (
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-start gap-3 text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
                    <div>
                        <h4 className="text-sm font-semibold">Error al cargar métricas del servidor</h4>
                        <p className="text-xs opacity-90">{error.message || 'No se pudo conectar con el endpoint de métricas.'}</p>
                    </div>
                </div>
            )}

            {/* Proactive Alerts */}
            {(dteOffline || mhProdOffline) && (
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex items-start gap-3 text-rose-800 dark:text-rose-300">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="text-[13px] font-medium">
                        <span className="text-xs font-bold uppercase tracking-wider bg-rose-200/70 dark:bg-rose-900/60 px-2 py-0.5 rounded-md mr-2">
                            Alerta Crítica
                        </span>
                        Servicio(s) sin respuesta:{' '}
                        <strong>{[dteOffline ? 'Microservicio DTE' : null, mhProdOffline ? 'Firmador MH Producción' : null].filter(Boolean).join(', ')}</strong>.
                    </div>
                </div>
            )}

            {(diskPercent >= 90 || ramPercent >= 90) && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="text-[13px] font-medium space-y-1">
                        {diskPercent >= 90 && (
                            <p>
                                El almacenamiento en disco está al <strong>{diskPercent}%</strong> ({metrics?.disk?.free_gb} GB libres de {metrics?.disk?.total_gb} GB).
                            </p>
                        )}
                        {ramPercent >= 90 && (
                            <p>
                                La memoria RAM está al <strong>{ramPercent}%</strong> ({metrics?.memory?.system?.free_gb} GB libres).
                            </p>
                        )}
                    </div>
                </div>
            )}

            <ServerKpiCards metrics={metrics} history={history} />

            <ServerServicesAndInfo
                metrics={metrics}
                canManageServer={canManageServer}
                isRestartingDte={isRestartingDte}
                isDeploying={isDeploying}
                onOpenRestartDte={() => setShowRestartConfirm(true)}
                onOpenDeploy={() => setShowDeployConfirm(true)}
            />

            <SlowQueriesPanel canManageServer={canManageServer} />

            <DatabaseTablesPanel metrics={metrics} isLoading={isLoading} />

            <RestartDteModal
                open={showRestartConfirm}
                onClose={() => setShowRestartConfirm(false)}
                onConfirm={handleRestartDte}
                isLoading={isRestartingDte}
            />

            <TriggerDeployModal
                open={showDeployConfirm}
                onClose={() => setShowDeployConfirm(false)}
                onConfirm={handleTriggerDeploy}
                releaseNote={releaseNote}
                setReleaseNote={setReleaseNote}
                branch={metrics?.services?.webhook?.branch || 'main'}
                isLoading={isDeploying}
            />
        </div>
    );
}
