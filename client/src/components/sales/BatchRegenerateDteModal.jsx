import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import { RefreshCcw, Mail, CheckCircle2, AlertTriangle, XCircle, Loader2, Filter } from 'lucide-react';
import Modal from '../ui/Modal';
import Money from '../ui/Money';
import { formatDateTime } from '../../utils/dateUtils';
import { unwrapList } from '../../utils/apiUtils';

/**
 * Modal for batch regenerating rejected/non-accepted DTEs in-place (preserving sales & shifts)
 * and optionally sending customer email notifications.
 */
const BATCH_CHUNK_SIZE = 5;

const BatchRegenerateDteModal = ({
    isOpen,
    onClose,
    initialFilters = {},
    onCompleted
}) => {
    const [selectedIds, setSelectedIds] = useState([]);
    const [updateDateTime, setUpdateDateTime] = useState(true);
    const [notifyEmail, setNotifyEmail] = useState(true);
    const [useCurrentCustomerState, setUseCurrentCustomerState] = useState(false);
    const [codigoFilter, setCodigoFilter] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [progress, setProgress] = useState({ processed: 0, total: 0 });
    const [batchResult, setBatchResult] = useState(null);

    const { data: candidates = [], isLoading, refetch } = useQuery({
        queryKey: ['batch-regenerate-candidates', initialFilters, codigoFilter, isOpen],
        queryFn: async () => unwrapList(
            await axios.get('/api/sales/batch-regenerate/candidates', {
                params: {
                    start_date: initialFilters.startDate || undefined,
                    end_date: initialFilters.endDate || undefined,
                    tipo_documento: initialFilters.tipoDocumento || undefined,
                    search: initialFilters.search || undefined,
                    codigo_msg: codigoFilter || undefined,
                    limit: 100
                }
            })
        ),
        enabled: isOpen
    });

    const safeCandidates = useMemo(() => (Array.isArray(candidates) ? candidates : []), [candidates]);

    useEffect(() => {
        if (!isOpen) {
            setSelectedIds([]);
            setBatchResult(null);
            setSubmitting(false);
            setProgress({ processed: 0, total: 0 });
            return;
        }
        setBatchResult(null);
        setUpdateDateTime(true);
        setNotifyEmail(true);
        setUseCurrentCustomerState(false);
        setProgress({ processed: 0, total: 0 });
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || batchResult) return;
        const autoEligible = safeCandidates
            .filter(c => !c.needs_customer_fix)
            .map(c => c.id);
        setSelectedIds(autoEligible);
    }, [safeCandidates, isOpen, batchResult]);

    const toggleId = (id) => {
        setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
    };

    const toggleAll = () => {
        if (selectedIds.length === safeCandidates.length) {
            setSelectedIds([]);
        } else {
            setSelectedIds(safeCandidates.map(c => c.id));
        }
    };

    const selectedWithEmailCount = useMemo(
        () => safeCandidates.filter(c => selectedIds.includes(c.id) && Boolean(c.customer_email)).length,
        [safeCandidates, selectedIds]
    );

    const handleSubmit = async () => {
        if (selectedIds.length === 0) {
            toast.error('Selecciona al menos un documento para regenerar');
            return;
        }
        setSubmitting(true);
        setProgress({ processed: 0, total: selectedIds.length });
        const acc = {
            totalRequested: selectedIds.length,
            acceptedCount: 0,
            failedCount: 0,
            skippedCount: 0,
            emailQueuedCount: 0,
            noEmailCount: 0,
            results: []
        };
        try {
            for (let i = 0; i < selectedIds.length; i += BATCH_CHUNK_SIZE) {
                const chunk = selectedIds.slice(i, i + BATCH_CHUNK_SIZE);
                const res = await axios.post('/api/sales/batch-regenerate-dte', {
                    sale_ids: chunk,
                    updateDateTime,
                    notifyEmail,
                    useCurrentCustomerState
                });
                const d = res.data || {};
                acc.acceptedCount += Number(d.acceptedCount || 0);
                acc.failedCount += Number(d.failedCount || 0);
                acc.skippedCount += Number(d.skippedCount || 0);
                acc.emailQueuedCount += Number(d.emailQueuedCount || 0);
                acc.noEmailCount += Number(d.noEmailCount || 0);
                if (Array.isArray(d.results)) acc.results.push(...d.results);
                setProgress({ processed: Math.min(i + chunk.length, selectedIds.length), total: selectedIds.length });
                setBatchResult({ ...acc });
            }
            if (acc.acceptedCount > 0) {
                toast.success(`${acc.acceptedCount} DTE(s) regenerados y aceptados en Hacienda`);
                onCompleted?.();
                refetch();
            }
            if (acc.failedCount > 0) {
                toast.warning(`${acc.failedCount} DTE(s) continuaron rechazados; revisa el detalle.`);
            }
        } catch (err) {
            if (acc.acceptedCount > 0) {
                onCompleted?.();
                refetch();
            }
            toast.error(err.response?.data?.message || 'Error al regenerar DTEs en lote');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => { if (!submitting) onClose(); }}
            title="Regenerar Lote de DTEs Rechazados"
            maxWidth="max-w-4xl"
        >
            <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-indigo-900">
                    <div>
                        <p className="font-bold">Regeneración in-situ sin duplicar ventas ni alterar el corte de caja</p>
                        <p className="text-[11px] text-indigo-700 mt-0.5">
                            Asigna un nuevo número de control y código de generación a la misma venta, conserva el turno original y envía el DTE por correo cuando el cliente tiene email.
                        </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Filter size={13} className="text-indigo-500" />
                        <select
                            value={codigoFilter}
                            onChange={(e) => setCodigoFilter(e.target.value)}
                            disabled={submitting}
                            className="px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-[11px] font-semibold text-slate-700 outline-none"
                        >
                            <option value="">Todos los códigos MH</option>
                            <option value="004">Cód. 004 (N° Control duplicado)</option>
                            <option value="009">Cód. 009 (NIT inválido)</option>
                        </select>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={notifyEmail}
                                onChange={(e) => setNotifyEmail(e.target.checked)}
                                disabled={submitting}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <Mail size={13} className="text-indigo-600" />
                            <span>Notificar por correo ({selectedWithEmailCount} con email)</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={updateDateTime}
                                onChange={(e) => setUpdateDateTime(e.target.checked)}
                                disabled={submitting}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Actualizar fecha y hora a hoy</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none" title="Recalcula montos e impuestos usando la configuración fiscal actual del cliente">
                            <input
                                type="checkbox"
                                checked={useCurrentCustomerState}
                                onChange={(e) => setUseCurrentCustomerState(e.target.checked)}
                                disabled={submitting}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Usar datos fiscales actuales</span>
                        </label>
                    </div>
                    <button
                        type="button"
                        onClick={toggleAll}
                        disabled={submitting || safeCandidates.length === 0}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 disabled:opacity-40 self-start sm:self-auto"
                    >
                        {selectedIds.length === safeCandidates.length && safeCandidates.length > 0
                            ? 'Deseleccionar todos'
                            : `Seleccionar todos (${safeCandidates.length})`}
                    </button>
                </div>

                {batchResult && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                            <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                <CheckCircle2 size={13} /> {batchResult.acceptedCount} Aceptados
                            </span>
                            <span className="inline-flex items-center gap-1 text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-full">
                                <Mail size={13} /> {batchResult.emailQueuedCount} Correos encolados
                            </span>
                            {batchResult.noEmailCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-slate-600 bg-white border border-slate-200 px-2.5 py-1 rounded-full">
                                    {batchResult.noEmailCount} Sin correo registrado
                                </span>
                            )}
                            {batchResult.failedCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full">
                                    <XCircle size={13} /> {batchResult.failedCount} Fallidos
                                </span>
                            )}
                        </div>
                        {Array.isArray(batchResult.results) && batchResult.results.some(r => r.status !== 'accepted') && (
                            <div className="max-h-32 overflow-y-auto text-[11px] space-y-1 pt-1 border-t border-slate-200">
                                {batchResult.results.filter(r => r.status !== 'accepted').map(r => (
                                    <div key={r.saleId} className="text-rose-700 font-medium">
                                        Venta #{r.saleId}: {r.message}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                <div className="border border-slate-200 rounded-2xl overflow-hidden max-h-[46vh] overflow-y-auto">
                    {isLoading ? (
                        <div className="flex items-center justify-center py-10 gap-2 text-xs font-bold text-slate-400">
                            <Loader2 size={16} className="animate-spin text-indigo-500" />
                            <span>Cargando DTEs rechazados...</span>
                        </div>
                    ) : safeCandidates.length === 0 ? (
                        <div className="text-center py-10 text-xs text-slate-400 font-medium">
                            No hay DTEs rechazados pendientes con los filtros actuales.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                                    <tr className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                        <th className="px-3 py-2 w-8"></th>
                                        <th className="px-2.5 py-2">Venta / Fecha</th>
                                        <th className="px-2.5 py-2">Control / Motivo MH</th>
                                        <th className="px-2.5 py-2">Cliente / Correo</th>
                                        <th className="px-2.5 py-2 text-right">Total</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {safeCandidates.map(c => {
                                        const checked = selectedIds.includes(c.id);
                                        return (
                                            <tr
                                                key={c.id}
                                                onClick={() => !submitting && toggleId(c.id)}
                                                className={`cursor-pointer transition-colors ${checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}`}
                                            >
                                                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleId(c.id)}
                                                        disabled={submitting}
                                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                    />
                                                </td>
                                                <td className="px-2.5 py-2 whitespace-nowrap">
                                                    <div className="font-bold text-slate-800">#{c.id} • DTE-{c.tipo_documento}</div>
                                                    <div className="text-[10px] text-slate-400">
                                                        {formatDateTime(c.fecha_emision ? `${String(c.fecha_emision).slice(0, 10)}T${c.hora_emision || '00:00:00'}` : '')}
                                                    </div>
                                                </td>
                                                <td className="px-2.5 py-2">
                                                    <div className="font-mono text-[10.5px] font-bold text-slate-700">{c.numero_control || 'Sin control'}</div>
                                                    <div className="text-[10px] text-rose-600 font-medium line-clamp-1" title={c.descripcion_msg}>
                                                        {c.codigo_msg ? `[${c.codigo_msg}] ` : ''}{c.descripcion_msg || c.dte_status}
                                                    </div>
                                                    {c.needs_customer_fix && (
                                                        <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-bold">
                                                            <AlertTriangle size={9} /> Requiere corregir cliente/NIT antes
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-2.5 py-2">
                                                    <div className="font-semibold text-slate-700 truncate max-w-[190px]">{c.customer_name}</div>
                                                    {c.customer_email ? (
                                                        <div className="text-[10px] text-emerald-700 font-medium truncate max-w-[190px]">{c.customer_email}</div>
                                                    ) : (
                                                        <div className="text-[10px] text-slate-400">Sin correo</div>
                                                    )}
                                                </td>
                                                <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                                    <Money value={c.total_pagar} />
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <span className="text-[11px] text-slate-500 font-medium">
                        {selectedIds.length} seleccionado(s) • Máximo 100 por lote
                    </span>
                    <div className="flex items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={submitting}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors disabled:opacity-50"
                        >
                            Cerrar
                        </button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={submitting || selectedIds.length === 0}
                            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-500/20 transition-all disabled:opacity-50"
                        >
                            {submitting ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                            <span>{submitting ? `Regenerando (${progress.processed}/${progress.total})...` : `Regenerar (${selectedIds.length})`}</span>
                        </button>
                    </div>
                </div>
            </div>
        </Modal>
    );
};

export default BatchRegenerateDteModal;
