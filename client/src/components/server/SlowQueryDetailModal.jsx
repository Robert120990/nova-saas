import { useState } from 'react';
import { X, Copy, Check, AlertTriangle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { formatDateTime } from '../../utils/dateUtils';

const OP_BADGE_MAP = {
    SELECT: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
    INSERT: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    UPDATE: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    DELETE: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    COMMIT: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
};

function buildDiagnostics(query) {
    const tips = [];
    if (query.tmp_disk_tables > 0) {
        tips.push(`Creó ${query.tmp_disk_tables.toLocaleString()} tabla(s) temporal(es) en disco; conviene revisar índices de ordenamiento/GROUP BY o reducir columnas en el SELECT.`);
    }
    if (query.no_index_used > 0) {
        tips.push(`Se ejecutó ${query.no_index_used.toLocaleString()} vez/veces sin usar índice óptimo.`);
    }
    if (query.avg_rows_examined >= 10000 && query.avg_rows_sent < 200) {
        tips.push(`Examina en promedio ${query.avg_rows_examined.toLocaleString()} filas para devolver solo ${query.avg_rows_sent.toLocaleString()} (alta probabilidad de índice faltante o función sobre columna).`);
    }
    if (query.avg_ms >= 1000) {
        tips.push('Latencia promedio crítica (≥ 1,000 ms). Priorizar revisión con EXPLAIN.');
    }
    return tips;
}

export default function SlowQueryDetailModal({ open, query, onClose }) {
    const [copied, setCopied] = useState(false);

    if (!open || !query) return null;

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(query.sql_text || '');
            setCopied(true);
            toast.success('Consulta SQL copiada al portapapeles');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            toast.error('No se pudo copiar la consulta');
        }
    };

    const tips = buildDiagnostics(query);
    const opClass = OP_BADGE_MAP[query.operation] || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-700/60">
                    <div className="flex items-center gap-2.5">
                        <span className={`px-2 py-0.5 rounded-md text-[10.5px] font-black border ${opClass}`}>
                            {query.operation}
                        </span>
                        <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                            Detalle de Consulta Lenta
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4">
                    {/* Metrics grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Promedio</div>
                            <div className="text-base font-black text-slate-800 dark:text-white">{query.avg_ms.toLocaleString()} ms</div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Máximo</div>
                            <div className="text-base font-black text-rose-600 dark:text-rose-400">{query.max_ms.toLocaleString()} ms</div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Total Acumulado</div>
                            <div className="text-base font-black text-slate-800 dark:text-white">{query.total_s.toLocaleString()} s</div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Ejecuciones</div>
                            <div className="text-base font-black text-indigo-600 dark:text-indigo-400">{query.execs.toLocaleString()}</div>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11.5px]">
                        <div className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Filas Exam. (prom)</div>
                            <div className="font-bold text-slate-700 dark:text-slate-200">{query.avg_rows_examined.toLocaleString()}</div>
                        </div>
                        <div className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Filas Enviadas (prom)</div>
                            <div className="font-bold text-slate-700 dark:text-slate-200">{query.avg_rows_sent.toLocaleString()}</div>
                        </div>
                        <div className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Tmp en Disco</div>
                            <div className="font-bold text-slate-700 dark:text-slate-200">{query.tmp_disk_tables.toLocaleString()}</div>
                        </div>
                        <div className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60">
                            <div className="text-[10px] font-bold text-slate-400 uppercase">Sin Índice</div>
                            <div className="font-bold text-slate-700 dark:text-slate-200">{query.no_index_used.toLocaleString()}</div>
                        </div>
                    </div>

                    {tips.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 uppercase">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Diagnóstico Rápido
                            </div>
                            <ul className="list-disc list-inside text-[12px] text-amber-900/90 dark:text-amber-200 space-y-1">
                                {tips.map((tip, idx) => (
                                    <li key={idx}>{tip}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* SQL text */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                Consulta Normalizada (Digest)
                            </span>
                            <button
                                type="button"
                                onClick={handleCopy}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/60 rounded-lg hover:bg-indigo-100 transition-colors"
                            >
                                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                {copied ? 'Copiado' : 'Copiar SQL'}
                            </button>
                        </div>
                        <pre className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-[11.5px] font-mono overflow-x-auto whitespace-pre-wrap break-words leading-relaxed max-h-60">
                            {query.sql_text}
                        </pre>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                        <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Primera vez: <strong>{formatDateTime(query.first_seen)}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Última vez: <strong>{formatDateTime(query.last_seen)}</strong>
                        </span>
                        <span>
                            Mínimo: <strong>{query.min_ms} ms</strong> • Errores: <strong>{query.errors}</strong>
                        </span>
                    </div>
                </div>

                <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-700/60 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-[12px] font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl transition-colors"
                    >
                        Cerrar
                    </button>
                </div>
            </div>
        </div>
    );
}
