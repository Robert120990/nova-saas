import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import {
    Activity,
    Search,
    RefreshCw,
    Eye,
    Trash2,
    AlertTriangle,
    Database,
    Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import Table from '../ui/Table';
import { useTabActive } from '../../context/TabActivityContext';
import { formatDateTime } from '../../utils/dateUtils';
import SlowQueryDetailModal from './SlowQueryDetailModal';
import ResetSlowQueriesModal from './ResetSlowQueriesModal';

const WINDOWS = [
    { label: '1 h', value: '1h' },
    { label: '24 h', value: '24h' },
    { label: '7 días', value: '7d' },
    { label: 'Todo', value: 'all' },
];

const SORT_OPTIONS = [
    { label: 'Tiempo promedio', value: 'avg_ms' },
    { label: 'Tiempo máximo', value: 'max_ms' },
    { label: 'Total acumulado', value: 'total_s' },
    { label: 'Ejecuciones', value: 'execs' },
    { label: 'Filas examinadas', value: 'rows_ex' },
];

const POLL_OPTIONS = [
    { label: '15 s', value: 15000 },
    { label: '30 s', value: 30000 },
    { label: '60 s', value: 60000 },
    { label: 'Pausado', value: 0 },
];

const OP_BADGE_MAP = {
    SELECT: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
    INSERT: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    UPDATE: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    DELETE: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    COMMIT: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
};

function getLatencyBadgeClass(ms) {
    if (ms >= 1000) return 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-950/40 dark:border-rose-800';
    if (ms >= 300) return 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800';
    return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800';
}

export default function SlowQueriesPanel({ canManageServer = false }) {
    const { isActive: isTabActive } = useTabActive();
    const [windowVal, setWindowVal] = useState('24h');
    const [sortBy, setSortBy] = useState('avg_ms');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [pollMs, setPollMs] = useState(30000);
    const [selectedQuery, setSelectedQuery] = useState(null);
    const [showResetModal, setShowResetModal] = useState(false);
    const [isResetting, setIsResetting] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchInput.trim()), 400);
        return () => clearTimeout(timer);
    }, [searchInput]);

    const { data, isLoading, isFetching, refetch, error } = useQuery({
        queryKey: ['system-slow-queries', windowVal, sortBy, debouncedSearch],
        queryFn: async () => {
            const res = await axios.get('/api/system/slow-queries', {
                params: { window: windowVal, sortBy, search: debouncedSearch, limit: 30 },
            });
            return res.data;
        },
        refetchInterval: isTabActive && pollMs > 0 ? pollMs : false,
        refetchIntervalInBackground: false,
    });

    const queries = Array.isArray(data?.queries) ? data.queries : [];
    const activeQueries = Array.isArray(data?.active_queries) ? data.active_queries : [];
    const summary = data?.summary || {};

    const handleReset = async () => {
        setIsResetting(true);
        const toastId = toast.loading('Reiniciando contadores de MySQL...');
        try {
            await axios.post('/api/system/slow-queries/reset');
            toast.success('Contadores de consultas lentas reiniciados', { id: toastId });
            setShowResetModal(false);
            await refetch();
        } catch (err) {
            toast.error('Error al reiniciar contadores: ' + (err.response?.data?.message || err.message), { id: toastId });
        } finally {
            setIsResetting(false);
        }
    };

    const headers = [
        { label: 'Consulta SQL', sortKey: 'sql_preview', sortType: 'string' },
        { label: 'Promedio', sortKey: 'avg_ms', sortType: 'number', className: 'text-right' },
        { label: 'Máximo', sortKey: 'max_ms', sortType: 'number', className: 'text-right' },
        { label: 'Total (s)', sortKey: 'total_s', sortType: 'number', className: 'text-right' },
        { label: 'Ejecuciones', sortKey: 'execs', sortType: 'number', className: 'text-right' },
        { label: 'Filas Exam.', sortKey: 'avg_rows_examined', sortType: 'number', className: 'text-right' },
        { label: 'Última vez', sortKey: 'last_seen', sortType: 'date' },
        { label: 'Acciones', sortable: false, className: 'text-center' },
    ];

    return (
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs space-y-4">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/60">
                        <Zap className="w-4 h-4" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                            Consultas Más Lentas de MySQL
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Telemetría en vivo de <code>performance_schema</code> y procesos activos
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center bg-slate-100 dark:bg-slate-900/80 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700">
                        {POLL_OPTIONS.map((opt) => (
                            <button
                                key={opt.value}
                                type="button"
                                onClick={() => setPollMs(opt.value)}
                                className={`px-2 py-1 text-[10.5px] font-semibold rounded-lg transition-all ${
                                    pollMs === opt.value
                                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={() => refetch()}
                        disabled={isFetching}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin text-indigo-500' : ''}`} />
                        Actualizar
                    </button>

                    {canManageServer && (
                        <button
                            type="button"
                            onClick={() => setShowResetModal(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                            title="Limpiar contadores para medir desde cero"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                            Reiniciar contadores
                        </button>
                    )}
                </div>
            </div>

            {/* Active Running Queries */}
            {activeQueries.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/60 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase">
                            <Activity className="w-3.5 h-3.5 text-emerald-500 animate-pulse" />
                            Consultas activas en este momento ({activeQueries.length})
                        </span>
                        {summary.active_slow_count > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                                {summary.active_slow_count} ≥ 1 s
                            </span>
                        )}
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                        {activeQueries.map((aq) => (
                            <div
                                key={aq.id}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] bg-white dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-100 dark:border-slate-700/60"
                            >
                                <code className="text-slate-700 dark:text-slate-200 truncate max-w-full sm:max-w-[70%]" title={aq.info}>
                                    {aq.info || `${aq.command} (${aq.state || 'activo'})`}
                                </code>
                                <div className="flex items-center gap-2 shrink-0">
                                    <span className="text-slate-400">{aq.user}</span>
                                    <span className={`font-bold px-1.5 py-0.5 rounded border ${getLatencyBadgeClass(aq.time_s * 1000)}`}>
                                        {aq.time_s}s
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Mini Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                    <div className="text-[10.5px] font-bold text-slate-400 uppercase">Analizadas</div>
                    <div className="text-xl font-black text-slate-800 dark:text-white">{summary.total_returned ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/50">
                    <div className="text-[10.5px] font-bold text-rose-500 uppercase">Críticas (≥ 1 s)</div>
                    <div className="text-xl font-black text-rose-700 dark:text-rose-300">{summary.critical_count ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50">
                    <div className="text-[10.5px] font-bold text-amber-600 uppercase">Moderadas (300ms–1s)</div>
                    <div className="text-xl font-black text-amber-700 dark:text-amber-300">{summary.warning_count ?? 0}</div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50">
                    <div className="text-[10.5px] font-bold text-indigo-500 uppercase">Con Tmp en Disco</div>
                    <div className="text-xl font-black text-indigo-700 dark:text-indigo-300">{summary.tmp_disk_count ?? 0}</div>
                </div>
            </div>

            {/* Filters Bar */}
            <div className="flex flex-col md:flex-row flex-wrap items-stretch md:items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Filtrar por tabla o SQL (ej. sales_headers, dtes)..."
                        className="w-full pl-9 pr-3 py-2 text-[12.5px] font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                </div>

                <div className="flex items-center bg-slate-100 dark:bg-slate-900/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto">
                    {WINDOWS.map((w) => (
                        <button
                            key={w.value}
                            type="button"
                            onClick={() => setWindowVal(w.value)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg whitespace-nowrap transition-all ${
                                windowVal === w.value
                                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                            }`}
                        >
                            {w.label}
                        </button>
                    ))}
                </div>

                <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="px-3 py-2 text-[12px] font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                    {SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            Orden: {opt.label}
                        </option>
                    ))}
                </select>
            </div>

            {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-[12px] text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Error al consultar rendimiento de MySQL: {error.response?.data?.message || error.message}</span>
                </div>
            )}

            {/* Table */}
            <Table
                headers={headers}
                data={queries}
                isLoading={isLoading}
                compact
                emptyMessage="No hay consultas registradas para los filtros seleccionados."
                renderRow={(q) => {
                    const opClass = OP_BADGE_MAP[q.operation] || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600';
                    return (
                        <tr key={q.digest} className="hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors">
                            <td className="px-3 py-2 max-w-[380px]">
                                <div className="flex items-start gap-2">
                                    <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border shrink-0 mt-0.5 ${opClass}`}>
                                        {q.operation}
                                    </span>
                                    <div className="min-w-0">
                                        <code
                                            className="block text-[11px] text-slate-700 dark:text-slate-200 truncate"
                                            title={q.sql_text}
                                        >
                                            {q.sql_preview}
                                        </code>
                                        {(q.tmp_disk_tables > 0 || q.no_index_used > 0) && (
                                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[9.5px] font-bold">
                                                {q.tmp_disk_tables > 0 && (
                                                    <span className="text-indigo-600 dark:text-indigo-400">
                                                        TMP Disco: {q.tmp_disk_tables}
                                                    </span>
                                                )}
                                                {q.no_index_used > 0 && (
                                                    <span className="text-amber-600 dark:text-amber-400">
                                                        Sin índice: {q.no_index_used}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                                <span className={`inline-block px-2 py-0.5 rounded-lg text-[11px] font-black font-mono border ${getLatencyBadgeClass(q.avg_ms)}`}>
                                    {q.avg_ms.toLocaleString()} ms
                                </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap text-[11.5px] font-mono font-semibold text-slate-700 dark:text-slate-300">
                                {q.max_ms.toLocaleString()} ms
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap text-[11.5px] font-mono text-slate-600 dark:text-slate-300">
                                {q.total_s.toLocaleString()} s
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap text-[11.5px] font-mono text-slate-600 dark:text-slate-300">
                                {q.execs.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap text-[11.5px] font-mono text-slate-600 dark:text-slate-300">
                                {Math.round(q.avg_rows_examined).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                                {formatDateTime(q.last_seen)}
                            </td>
                            <td className="px-3 py-2 text-center">
                                <button
                                    type="button"
                                    onClick={() => setSelectedQuery(q)}
                                    className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
                                    title="Ver SQL completo y diagnóstico"
                                >
                                    <Eye className="w-4 h-4" />
                                </button>
                            </td>
                        </tr>
                    );
                }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400 pt-1">
                <span className="inline-flex items-center gap-1">
                    <Database className="w-3 h-3" />
                    Slow query log: <strong>{summary.slow_query_log || 'OFF'}</strong> (umbral {summary.long_query_time || 0}s)
                </span>
                <span>Semáforo: &lt; 300ms verde • 300ms–1s ámbar • ≥ 1s rojo</span>
            </div>

            <SlowQueryDetailModal
                open={Boolean(selectedQuery)}
                query={selectedQuery}
                onClose={() => setSelectedQuery(null)}
            />
            <ResetSlowQueriesModal
                open={showResetModal}
                onClose={() => setShowResetModal(false)}
                onConfirm={handleReset}
                isLoading={isResetting}
            />
        </div>
    );
}
