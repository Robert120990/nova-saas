import {
    Server,
    Database,
    Shield,
    CheckCircle2,
    XCircle,
    RotateCw,
    GitBranch,
    Zap,
} from 'lucide-react';
import { formatTime } from '../../utils/dateUtils';

function formatDuration(seconds) {
    if (!seconds || seconds <= 0) return '0 seg';
    const d = Math.floor(seconds / (3600 * 24));
    const h = Math.floor((seconds % (3600 * 24)) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    if (parts.length === 0 || s > 0) parts.push(`${s}s`);
    return parts.slice(0, 3).join(' ');
}

function ServiceRow({ icon, title, subtitle, latencyMs, online, statusLabel, action }) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/60">
            <div className="flex items-center gap-3 min-w-0">
                <div className={`p-2 rounded-lg shrink-0 ${
                    online
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                }`}>
                    {icon || (online ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />)}
                </div>
                <div className="min-w-0">
                    <div className="text-[13px] font-bold text-slate-800 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="truncate">{title}</span>
                        {latencyMs !== null && latencyMs !== undefined && (
                            <span className="text-[11px] font-normal text-slate-400">
                                ({latencyMs} ms)
                            </span>
                        )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {subtitle}
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                <span className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border ${
                    online
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                }`}>
                    {statusLabel || (online ? 'OPERATIVO' : 'SIN CONEXIÓN')}
                </span>
                {action}
            </div>
        </div>
    );
}

export default function ServerServicesAndInfo({
    metrics,
    canManageServer,
    isRestartingDte,
    isDeploying,
    onOpenRestartDte,
    onOpenDeploy,
}) {
    const services = metrics?.services || {};
    const db = metrics?.database || {};
    const release = metrics?.app_release || {};

    const statusList = [
        services.main_server?.online ?? true,
        Boolean(services.dte_api?.online),
        Boolean(services.mh_prod?.online),
        Boolean(services.mh_test?.online),
        Boolean(db.online),
        Boolean(services.redis?.online ?? true),
        Boolean(services.webhook?.online),
    ];
    const onlineCount = statusList.filter(Boolean).length;
    const connPct = Math.min(100, db.connection_usage_pct || 0);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Microservices */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2">
                        <Server className="w-4 h-4 text-indigo-500" />
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                            Salud de Microservicios y Firmadores MH
                        </h3>
                    </div>
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                        onlineCount === statusList.length
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                    }`}>
                        {onlineCount} / {statusList.length} Operativos
                    </span>
                </div>

                <div className="space-y-2.5">
                    <ServiceRow
                        title="Servidor Principal (Backend API)"
                        subtitle={`Puerto 4000 • Uptime proceso: ${formatDuration(services.main_server?.uptime_seconds)}`}
                        online={services.main_server?.online ?? true}
                    />

                    <ServiceRow
                        title="Microservicio DTE (Facturación Electrónica)"
                        subtitle={`Puerto ${services.dte_api?.port || 5000} • Firma digital y transmisión al Ministerio de Hacienda`}
                        latencyMs={services.dte_api?.latency_ms}
                        online={Boolean(services.dte_api?.online)}
                        action={canManageServer ? (
                            <button
                                onClick={onOpenRestartDte}
                                disabled={isRestartingDte}
                                className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors disabled:opacity-50"
                                title="Reiniciar microservicio DTE"
                            >
                                <RotateCw className={`w-3 h-3 ${isRestartingDte ? 'animate-spin' : ''}`} />
                                <span>Reiniciar</span>
                            </button>
                        ) : null}
                    />

                    <ServiceRow
                        title="Firmador MH Producción (Docker)"
                        subtitle={`Puerto ${services.mh_prod?.port || 8113} • Contenedor oficial de firma electrónica (producción)`}
                        latencyMs={services.mh_prod?.latency_ms}
                        online={Boolean(services.mh_prod?.online)}
                    />

                    <ServiceRow
                        title="Firmador MH Pruebas (Docker)"
                        subtitle={`Puerto ${services.mh_test?.port || 8114} • Contenedor oficial de firma electrónica (pruebas)`}
                        latencyMs={services.mh_test?.latency_ms}
                        online={Boolean(services.mh_test?.online)}
                    />

                    <ServiceRow
                        icon={<Database className="w-4 h-4" />}
                        title="Motor de Base de Datos (MySQL)"
                        subtitle={`${(db.total_queries || 0).toLocaleString()} consultas • ${db.qps || 0} QPS • Uptime: ${formatDuration(db.uptime_seconds)}`}
                        latencyMs={db.latency_ms}
                        online={Boolean(db.online)}
                        statusLabel={db.online ? 'CONECTADO' : 'SIN CONEXIÓN'}
                    />

                    <ServiceRow
                        icon={<Zap className="w-4 h-4" />}
                        title="Servicio de Caché de Aplicaciones"
                        subtitle={services.redis?.redis_connected
                            ? 'Redis conectado y acelerando dashboards y catálogos'
                            : 'Operando en modo respaldo (Memoria local)'}
                        online={true}
                        statusLabel={services.redis?.mode ? services.redis.mode.toUpperCase() : 'ACTIVO'}
                    />

                    <ServiceRow
                        title="Servicio de Auto-Despliegue (Webhook GitHub)"
                        subtitle={
                            <>
                                <span>Puerto {services.webhook?.port || 7777}</span>
                                <span>•</span>
                                <span className="inline-flex items-center gap-1 font-mono">
                                    <GitBranch className="w-3 h-3 text-indigo-500" />
                                    {services.webhook?.branch || 'main'}
                                </span>
                                {services.webhook?.uptime_seconds ? (
                                    <>
                                        <span>•</span>
                                        <span>Uptime: {formatDuration(services.webhook.uptime_seconds)}</span>
                                    </>
                                ) : null}
                            </>
                        }
                        latencyMs={services.webhook?.latency_ms}
                        online={Boolean(services.webhook?.online)}
                        action={canManageServer ? (
                            <button
                                onClick={onOpenDeploy}
                                disabled={isDeploying || !services.webhook?.online}
                                className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors disabled:opacity-50"
                                title="Sincronizar cambios desde GitHub y compilar en producción"
                            >
                                <RotateCw className={`w-3 h-3 ${isDeploying ? 'animate-spin' : ''}`} />
                                <span>Desplegar</span>
                            </button>
                        ) : null}
                    />
                </div>
            </div>

            {/* System & MySQL Engine Info */}
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs space-y-5">
                <div>
                    <div className="flex items-center gap-2 mb-3">
                        <Shield className="w-4 h-4 text-indigo-500" />
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                            Ficha del Servidor
                        </h3>
                    </div>

                    <div className="space-y-2 text-[12px]">
                        <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-700/60">
                            <span className="text-slate-500 dark:text-slate-400">SO / Host:</span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[160px]" title={metrics?.os?.hostname}>
                                {metrics?.os?.platform === 'win32' ? 'Windows' : metrics?.os?.platform || 'N/A'} ({metrics?.os?.arch || 'x64'})
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-700/60">
                            <span className="text-slate-500 dark:text-slate-400">Node.js:</span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                {metrics?.os?.node_version || 'N/A'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-700/60">
                            <span className="text-slate-500 dark:text-slate-400">Versión App:</span>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                {release.version || 'N/A'} {release.commit && release.commit !== 'unknown' ? `(#${release.commit.slice(0, 7)})` : ''}
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-700/60">
                            <span className="text-slate-500 dark:text-slate-400">Uptime SO:</span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {formatDuration(metrics?.os?.uptime_seconds)}
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-700/60">
                            <span className="text-slate-500 dark:text-slate-400">Proceso RSS / Heap:</span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {metrics?.memory?.node_process?.rss_mb || 0} / {metrics?.memory?.node_process?.heap_used_mb || 0} MB
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-1">
                            <span className="text-slate-500 dark:text-slate-400">Última lectura:</span>
                            <span className="text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                                {metrics?.timestamp ? formatTime(metrics.timestamp) : '--:--:--'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* MySQL / InnoDB Engine Health */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-700/60">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <Database className="w-4 h-4 text-emerald-500" />
                            <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                                Motor MySQL / InnoDB
                            </h3>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            db.slow_query_log === 'ON'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-700 dark:text-slate-300 dark:border-slate-600'
                        }`}>
                            SlowLog: {db.slow_query_log || 'OFF'} ({db.long_query_time || 0}s)
                        </span>
                    </div>

                    <div className="space-y-2.5 text-[11.5px]">
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-slate-500 dark:text-slate-400">Conexiones (pico {db.max_used_connections || 0}):</span>
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                    {db.threads_connected || 0} / {db.max_connections || 0} ({connPct}%)
                                </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full ${connPct >= 85 ? 'bg-rose-500' : connPct >= 65 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                    style={{ width: `${connPct}%` }}
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                                <div className="text-[10px] text-slate-400 uppercase font-bold">Buffer Pool</div>
                                <div className="font-bold text-slate-800 dark:text-white">{db.buffer_pool_size_gb || 0} GB</div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                                <div className="text-[10px] text-slate-400 uppercase font-bold">Redo Log</div>
                                <div className="font-bold text-slate-800 dark:text-white">{db.redo_log_capacity_mb || 0} MB</div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                                <div className="text-[10px] text-slate-400 uppercase font-bold">Tmp Memory</div>
                                <div className="font-bold text-slate-800 dark:text-white">{db.tmp_table_size_mb || 0} MB</div>
                            </div>
                            <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                                <div className="text-[10px] text-slate-400 uppercase font-bold">Tmp a Disco</div>
                                <div className="font-bold text-slate-800 dark:text-white">{(db.created_tmp_disk_tables || 0).toLocaleString()}</div>
                            </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Sort merge passes:</span>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                {(db.sort_merge_passes || 0).toLocaleString()}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Versión MySQL:</span>
                            <span className="font-mono text-[10.5px] text-slate-700 dark:text-slate-200">
                                {db.version || 'N/A'}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
