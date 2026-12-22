import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Send, AlertTriangle, Loader2, X, RefreshCw, CheckCircle2, Clock } from 'lucide-react';
import { toast } from 'sonner';
import Money from '../ui/Money';
import { formatDate, formatDateTime } from '../../utils/dateUtils';

export default function GasFuelPriceRequestModal({
    open,
    onClose,
    onSuccess,
    closeoutId,
    numeroTurno,
    fechaTurno,
    sellerName,
}) {
    const [reason, setReason] = useState('');
    const queryClient = useQueryClient();

    const { data: preview, isLoading, error } = useQuery({
        queryKey: ['gas-closeout-price-sync-preview', closeoutId],
        queryFn: async () => (await axios.get(`/api/gas-station/closeouts/${closeoutId}/price-sync-preview`)).data,
        enabled: Boolean(open && closeoutId),
        staleTime: 0,
    });

    const requestMutation = useMutation({
        mutationFn: ({ id, reasonText }) =>
            axios.post(`/api/gas-station/closeouts/${id}/request-price-sync`, { reason: reasonText }),
        onSuccess: (res) => {
            toast.success(res.data?.message || 'Solicitud enviada a Telegram exitosamente');
            queryClient.invalidateQueries({ queryKey: ['gas-closeout-price-sync-status', closeoutId] });
            queryClient.invalidateQueries({ queryKey: ['gas-closeout-price-sync-preview', closeoutId] });
            if (onSuccess) onSuccess(res.data);
            setReason('');
            if (onClose) onClose();
        },
        onError: (err) => {
            toast.error(err.response?.data?.message || 'Error al enviar la solicitud de actualización de precios');
        }
    });

    if (!open || !closeoutId) return null;

    const products = Array.isArray(preview?.products) ? preview.products : [];
    const changedCount = Number(preview?.changedCount || 0);
    const pendingRequest = preview?.pendingRequest || null;
    const isClosed = preview?.closeout?.estado === 'cerrado';

    const handleClose = () => {
        if (requestMutation.isPending) return;
        setReason('');
        if (onClose) onClose();
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (changedCount === 0 || isClosed) return;
        requestMutation.mutate({
            id: closeoutId,
            reasonText: reason.trim()
        });
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/70 flex items-center justify-center text-amber-600 shadow-sm">
                            <RefreshCw className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
                                Solicitar Actualización de Precios
                            </h3>
                            <p className="text-[11px] text-slate-500 font-medium">
                                Aprobación exclusiva mediante solicitud en Telegram
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={requestMutation.isPending}
                        className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Body */}
                <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
                    {/* Shift summary */}
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/70 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                            <span className="block text-[10px] font-bold text-slate-400 uppercase">Turno</span>
                            <span className="font-bold text-slate-800">#{numeroTurno || preview?.closeout?.numero_turno || '—'}</span>
                        </div>
                        <div>
                            <span className="block text-[10px] font-bold text-slate-400 uppercase">Fecha</span>
                            <span className="font-medium text-slate-700">{formatDate(fechaTurno || preview?.closeout?.fecha_turno)}</span>
                        </div>
                        <div>
                            <span className="block text-[10px] font-bold text-slate-400 uppercase">Responsable</span>
                            <span className="font-medium text-slate-700 truncate block">{sellerName || preview?.closeout?.seller_name || '—'}</span>
                        </div>
                    </div>

                    {pendingRequest && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80 flex items-start gap-2.5 text-amber-800 text-xs">
                            <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                            <div>
                                <p className="font-bold">Solicitud pendiente de aprobación</p>
                                <p className="text-[11px] text-amber-700">
                                    Enviada el {formatDateTime(pendingRequest.created_at)} por <strong>{pendingRequest.requested_by_name}</strong>. Puedes reenviarla si necesitas recordar al administrador.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Price comparison */}
                    {isLoading ? (
                        <div className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
                            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                            Consultando precios vigentes...
                        </div>
                    ) : error ? (
                        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            {error.response?.data?.message || 'No se pudieron consultar los precios actuales.'}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                                    Comparativa de Precios por Producto
                                </span>
                                <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border ${
                                    changedCount > 0
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                }`}>
                                    {changedCount > 0 ? `${changedCount} pistola(s) con cambio` : 'Al día'}
                                </span>
                            </div>

                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase">
                                        <tr>
                                            <th className="px-3 py-2">Producto</th>
                                            <th className="px-3 py-2 text-right">Precio Turno</th>
                                            <th className="px-3 py-2 text-right">Precio Actual</th>
                                            <th className="px-3 py-2 text-right">Diferencia</th>
                                            <th className="px-3 py-2 text-center">Pistolas</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {products.map((p) => {
                                            const diff = Number(p.diferencia_precio || 0);
                                            return (
                                                <tr key={`${p.product_id}-${p.codigo_producto}`} className={p.changed ? 'bg-amber-50/40' : ''}>
                                                    <td className="px-3 py-2 font-medium text-slate-800">
                                                        {p.descripcion_producto || p.codigo_producto}
                                                    </td>
                                                    <td className="px-3 py-2 text-right font-mono text-slate-600 whitespace-nowrap">
                                                        <Money value={p.precio_anterior} digits={4} />
                                                    </td>
                                                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                                        <Money value={p.nuevo_precio} digits={4} />
                                                    </td>
                                                    <td className="px-3 py-2 text-right whitespace-nowrap">
                                                        {p.changed ? (
                                                            <span className={`inline-block px-1.5 py-0.5 rounded font-mono text-[10.5px] font-bold ${
                                                                diff > 0
                                                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                            }`}>
                                                                {diff > 0 ? '+' : ''}{diff.toFixed(4)}
                                                            </span>
                                                        ) : (
                                                            <span className="text-[10.5px] text-slate-400 font-medium">Igual</span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2 text-center font-mono text-slate-600">
                                                        {p.pistolas}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {changedCount === 0 && (
                                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-emerald-700 text-xs">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    Los precios de las pistolas ya coinciden con los precios vigentes actuales en Ventas.
                                </div>
                            )}
                        </div>
                    )}

                    {/* Justification */}
                    <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                            Motivo o Justificación <span className="text-red-500">*</span>
                        </label>
                        <textarea
                            rows={2}
                            required
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            disabled={changedCount === 0 || isClosed || isLoading}
                            placeholder="Ej: Cambio de precio de combustible aplicado durante el turno..."
                            className="w-full text-[13px] font-medium p-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all placeholder:text-slate-400 resize-none disabled:bg-slate-50 disabled:text-slate-400"
                        />
                        <p className="text-[11px] text-slate-400 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            Los precios se actualizarán automáticamente en cuanto un administrador apruebe la solicitud en Telegram.
                        </p>
                    </div>

                    {/* Actions */}
                    <div className="pt-2 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={requestMutation.isPending}
                            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={requestMutation.isPending || !reason.trim() || changedCount === 0 || isClosed || isLoading}
                            className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold rounded-xl shadow-md shadow-amber-500/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {requestMutation.isPending ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    Enviando a Telegram...
                                </>
                            ) : (
                                <>
                                    <Send className="w-3.5 h-3.5" />
                                    {pendingRequest ? 'Reenviar Solicitud a Telegram' : 'Enviar Solicitud a Telegram'}
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
