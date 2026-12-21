import { Cpu, Activity, HardDrive, Database } from 'lucide-react';
import MiniSparkline from './MiniSparkline';

const getProgressColor = (percent) => {
    if (percent >= 90) return 'bg-rose-500';
    if (percent >= 75) return 'bg-amber-500';
    return 'bg-emerald-500';
};

const getTextColor = (percent) => {
    if (percent >= 90) return 'text-rose-600 dark:text-rose-400';
    if (percent >= 75) return 'text-amber-600 dark:text-amber-400';
    return 'text-emerald-600 dark:text-emerald-400';
};

export default function ServerKpiCards({ metrics, history = {} }) {
    const cpuPercent = metrics?.cpu?.percent ?? 0;
    const ramPercent = metrics?.memory?.system?.percent_used ?? 0;
    const diskPercent = metrics?.disk?.percent_used ?? 0;
    const loadAvg = metrics?.os?.load_avg || [0, 0, 0];
    const hitRatio = metrics?.database?.buffer_pool_hit_ratio_pct ?? 0;
    const dbLatency = metrics?.database?.latency_ms;

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* CPU */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                            Uso de Procesador
                        </span>
                        <span className={`text-[12px] font-bold ${getTextColor(cpuPercent)}`}>
                            {cpuPercent}%
                        </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 mb-2">
                        <div className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">
                            {cpuPercent}%
                        </div>
                        <div className="w-24">
                            <MiniSparkline
                                data={history.cpu || []}
                                color={cpuPercent >= 90 ? '#f43f5e' : cpuPercent >= 75 ? '#f59e0b' : '#6366f1'}
                                maxVal={100}
                            />
                        </div>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-700/60 h-2 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-500 ${getProgressColor(cpuPercent)}`}
                            style={{ width: `${Math.min(cpuPercent, 100)}%` }}
                        />
                    </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Núcleos: <strong>{metrics?.cpu?.cores || 0}</strong></span>
                    <span className="font-mono text-[10.5px] truncate" title="Carga promedio (1m / 5m / 15m)">
                        Load: {loadAvg.join(' · ')}
                    </span>
                </div>
            </div>

            {/* RAM */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-blue-500" />
                            Memoria RAM
                        </span>
                        <span className={`text-[12px] font-bold ${getTextColor(ramPercent)}`}>
                            {ramPercent}%
                        </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 mb-2">
                        <div className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">
                            {metrics?.memory?.system?.used_gb || 0}{' '}
                            <span className="text-sm font-semibold text-slate-400">
                                / {metrics?.memory?.system?.total_gb || 0} GB
                            </span>
                        </div>
                        <div className="w-20 hidden xl:block">
                            <MiniSparkline
                                data={history.ram || []}
                                color={ramPercent >= 90 ? '#f43f5e' : ramPercent >= 75 ? '#f59e0b' : '#3b82f6'}
                                maxVal={100}
                            />
                        </div>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-700/60 h-2 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-500 ${getProgressColor(ramPercent)}`}
                            style={{ width: `${Math.min(ramPercent, 100)}%` }}
                        />
                    </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Libre: <strong>{metrics?.memory?.system?.free_gb || 0} GB</strong></span>
                    <span>Node Heap: <strong>{metrics?.memory?.node_process?.heap_used_mb || 0} MB</strong></span>
                </div>
            </div>

            {/* Disk */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <HardDrive className="w-3.5 h-3.5 text-purple-500" />
                            Disco del Servidor
                        </span>
                        <span className={`text-[12px] font-bold ${getTextColor(diskPercent)}`}>
                            {diskPercent}%
                        </span>
                    </div>
                    <div className="text-2xl font-black text-slate-800 dark:text-white tracking-tight mb-2">
                        {metrics?.disk?.used_gb || 0}{' '}
                        <span className="text-sm font-semibold text-slate-400">
                            / {metrics?.disk?.total_gb || 0} GB
                        </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-700/60 h-2 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-500 ${getProgressColor(diskPercent)}`}
                            style={{ width: `${Math.min(diskPercent, 100)}%` }}
                        />
                    </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Espacio libre:</span>
                    <span className={`font-bold ${diskPercent >= 90 ? 'text-rose-500' : 'text-slate-700 dark:text-slate-300'}`}>
                        {metrics?.disk?.free_gb || 0} GB
                    </span>
                </div>
            </div>

            {/* Database */}
            <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                            <Database className="w-3.5 h-3.5 text-emerald-500" />
                            Base de Datos MySQL
                        </span>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                            metrics?.database?.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${metrics?.database?.online ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {dbLatency !== null && dbLatency !== undefined ? `${dbLatency} ms` : (metrics?.database?.online ? 'Activa' : 'Caída')}
                        </span>
                    </div>
                    <div className="flex items-end justify-between gap-2 mb-1">
                        <div className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">
                            {metrics?.database?.total_mb || 0}{' '}
                            <span className="text-sm font-semibold text-slate-400">MB</span>
                        </div>
                        <div className="w-20 hidden xl:block">
                            <MiniSparkline data={history.dbLatency || []} color="#10b981" />
                        </div>
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                        {metrics?.database?.total_tables || 0} tablas • Hit Ratio:{' '}
                        <strong className={hitRatio >= 99 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {hitRatio}%
                        </strong>
                    </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Conexiones: <strong>{metrics?.database?.threads_connected || 0}</strong></span>
                    <span>Lentas: <strong>{metrics?.database?.slow_queries || 0}</strong></span>
                </div>
            </div>
        </div>
    );
}
