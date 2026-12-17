import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Link2, Search, X, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import Money from '../ui/Money';
import { unwrapList } from '../../utils/apiUtils';
import { formatDate } from '../../utils/dateUtils';

const isPersistedRowId = (rowId) => {
    if (!rowId || typeof rowId === 'string') return /^\d+$/.test(String(rowId || '')) && Number(rowId) < 1000000000000;
    return Number.isInteger(rowId) && rowId > 0 && rowId < 1000000000000;
};

/**
 * Modal for manually linking one or more unlinked closeout credit vouchers to an issued DTE sale.
 */
const GasCreditoLinkSaleModal = ({
    open,
    onClose,
    closeoutId,
    credito,
    allCreditos = [],
    onLinked
}) => {
    const queryClient = useQueryClient();
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [includeContado, setIncludeContado] = useState(true);
    const [linkAllCustomerVales, setLinkAllCustomerVales] = useState(false);
    const [submittingSaleId, setSubmittingSaleId] = useState(null);

    useEffect(() => {
        if (!open) {
            setSearchTerm('');
            setDebouncedSearch('');
            setIncludeContado(true);
            setLinkAllCustomerVales(false);
            setSubmittingSaleId(null);
        }
    }, [open]);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm.trim());
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const customerId = credito?.cliente_id;

    const unlinkedCustomerVales = useMemo(() => {
        if (!customerId || !Array.isArray(allCreditos)) return [];
        return allCreditos.filter(
            c => isPersistedRowId(c?.id) && !c.sale_id && Number(c.cliente_id) === Number(customerId)
        );
    }, [allCreditos, customerId]);

    const customerGroupSummary = useMemo(() => {
        const sumMonto = unlinkedCustomerVales.reduce((acc, c) => acc + (parseFloat(c.monto) || 0), 0);
        const sumQty = unlinkedCustomerVales.reduce((acc, c) => acc + (parseFloat(c.cantidad) || 0), 0);
        return {
            count: unlinkedCustomerVales.length,
            sumMonto: Math.round(sumMonto * 100) / 100,
            sumQty: Math.round(sumQty * 10000) / 10000,
            ids: unlinkedCustomerVales.map(c => Number(c.id))
        };
    }, [unlinkedCustomerVales]);

    const { data: salesList = [], isLoading } = useQuery({
        queryKey: ['gas-credito-linkable-sales', closeoutId, customerId, debouncedSearch, includeContado],
        queryFn: async () => unwrapList(
            await axios.get(`/api/gas-station/closeouts/${closeoutId}/creditos/linkable-sales`, {
                params: {
                    customer_id: customerId || undefined,
                    search: debouncedSearch || undefined,
                    include_contado: includeContado ? '1' : '0'
                }
            })
        ),
        enabled: Boolean(open && closeoutId && customerId)
    });

    if (!open || !credito) return null;

    const handleSelectSale = async (sale, forceAllGroup = null) => {
        const useAll = forceAllGroup !== null ? forceAllGroup : (linkAllCustomerVales && customerGroupSummary.count > 1);
        const targetIds = useAll ? customerGroupSummary.ids : [Number(credito.id)];
        setSubmittingSaleId(sale.id);
        try {
            const res = await axios.post(
                `/api/gas-station/closeouts/${closeoutId}/creditos/${credito.id}/link-sale`,
                {
                    sale_id: sale.id,
                    credito_ids: targetIds
                }
            );
            toast.success(res.data?.message || 'Crédito vinculado correctamente');
            queryClient.invalidateQueries({ queryKey: ['gas-credito-linkable-sales'] });
            onLinked?.(res.data);
            onClose?.();
        } catch (error) {
            toast.error(error.response?.data?.message || 'No se pudo vincular el DTE');
        } finally {
            setSubmittingSaleId(null);
        }
    };

    const safeSales = Array.isArray(salesList) ? salesList : [];

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col border border-slate-200">
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
                    <div>
                        <h4 className="text-sm font-black text-slate-800 flex items-center gap-2">
                            <Link2 size={16} className="text-indigo-600" />
                            Vincular Vale de Cierre a DTE
                        </h4>
                        <p className="text-xs text-slate-500 mt-1">
                            Vale #{credito.documento || credito.id} • {credito.cliente_nombre || 'Cliente'} •{' '}
                            <span className="font-bold text-slate-700">
                                {Number(credito.cantidad || 0).toFixed(2)} gal
                            </span>{' '}
                            •{' '}
                            <span className="font-bold text-slate-700">
                                <Money value={credito.monto || 0} />
                            </span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                        <X size={16} />
                    </button>
                </div>

                <div className="p-4 border-b border-slate-100 bg-slate-50/70 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Buscar por N° control DTE, producto, monto o ID..."
                                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                            />
                        </div>
                        <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 px-3 py-2 rounded-xl cursor-pointer select-none shrink-0">
                            <input
                                type="checkbox"
                                checked={includeContado}
                                onChange={(e) => setIncludeContado(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Incluir DTEs de Contado</span>
                        </label>
                    </div>

                    {customerGroupSummary.count > 1 && (
                        <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200/80 cursor-pointer select-none">
                            <span className="flex items-center gap-2 text-[11px] font-semibold text-indigo-900">
                                <input
                                    type="checkbox"
                                    checked={linkAllCustomerVales}
                                    onChange={(e) => setLinkAllCustomerVales(e.target.checked)}
                                    className="rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                                />
                                <span>
                                    Vincular todos los <strong>{customerGroupSummary.count} vales</strong> pendientes de este cliente en el cierre ({customerGroupSummary.sumQty.toFixed(2)} gal)
                                </span>
                            </span>
                            <span className="text-[11px] font-mono font-bold text-indigo-700 shrink-0">
                                <Money value={customerGroupSummary.sumMonto} />
                            </span>
                        </label>
                    )}
                </div>

                <div className="flex-1 overflow-auto p-4">
                    {isLoading ? (
                        <div className="flex items-center justify-center py-10 text-slate-400 gap-2 text-xs font-bold">
                            <Loader2 size={16} className="animate-spin text-indigo-500" />
                            <span>Buscando DTEs disponibles...</span>
                        </div>
                    ) : safeSales.length === 0 ? (
                        <div className="text-center py-10 text-xs text-slate-400 font-medium">
                            No se encontraron DTEs disponibles para este cliente en esta sucursal.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 border-b border-slate-200">
                                        <th className="px-2.5 py-2">Fecha</th>
                                        <th className="px-2.5 py-2">N° Control / Condición</th>
                                        <th className="px-2.5 py-2">Productos</th>
                                        <th className="px-2.5 py-2 text-right">Cantidad</th>
                                        <th className="px-2.5 py-2 text-right">Total</th>
                                        <th className="px-2.5 py-2 text-center">Acción</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {safeSales.map(sale => {
                                        const isSubmitting = submittingSaleId === sale.id;
                                        const isCredit = Number(sale.payment_condition) === 2 || Number(sale.condicion_operacion) === 2;
                                        const matchesGroupTotal = customerGroupSummary.count > 1 &&
                                            Math.abs(Number(sale.total_pagar || 0) - customerGroupSummary.sumMonto) <= 0.15;
                                        return (
                                            <tr key={sale.id} className="hover:bg-slate-50/80">
                                                <td className="px-2.5 py-2 whitespace-nowrap font-medium text-slate-700">
                                                    {formatDate(sale.fecha_emision)}
                                                </td>
                                                <td className="px-2.5 py-2 font-mono text-[11px] text-slate-800">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span>{sale.numero_control}</span>
                                                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-sans font-bold border ${
                                                            isCredit
                                                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                                                : 'bg-amber-50 text-amber-700 border-amber-200'
                                                        }`}>
                                                            {isCredit ? 'Crédito' : 'Contado'}
                                                        </span>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1 mt-0.5">
                                                        {matchesGroupTotal && (
                                                            <span className="inline-flex items-center gap-1 text-[9px] font-sans font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-full">
                                                                Coincide suma ({customerGroupSummary.count} vales)
                                                            </span>
                                                        )}
                                                        {Number(sale.linked_vales_count) > 0 && (
                                                            <span className="inline-flex items-center gap-1 text-[9px] font-sans font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                                                                <CheckCircle2 size={10} />
                                                                {sale.linked_vales_count} vale(s) vinculados
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-2.5 py-2 text-slate-600 max-w-[200px] truncate" title={sale.productos || ''}>
                                                    {sale.productos || '—'}
                                                </td>
                                                <td className="px-2.5 py-2 text-right font-mono text-slate-700">
                                                    {Number(sale.total_cantidad || 0).toFixed(2)}
                                                </td>
                                                <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                                                    <Money value={sale.total_pagar || 0} />
                                                </td>
                                                <td className="px-2.5 py-2 text-center">
                                                    <div className="flex flex-col items-center gap-1">
                                                        <button
                                                            type="button"
                                                            disabled={Boolean(submittingSaleId)}
                                                            onClick={() => handleSelectSale(sale)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors disabled:opacity-50"
                                                        >
                                                            {isSubmitting ? (
                                                                <Loader2 size={12} className="animate-spin" />
                                                            ) : (
                                                                <Link2 size={12} />
                                                            )}
                                                            <span>{linkAllCustomerVales && customerGroupSummary.count > 1 ? `Vincular (${customerGroupSummary.count})` : 'Vincular'}</span>
                                                        </button>
                                                        {matchesGroupTotal && !linkAllCustomerVales && (
                                                            <button
                                                                type="button"
                                                                disabled={Boolean(submittingSaleId)}
                                                                onClick={() => handleSelectSale(sale, true)}
                                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold transition-colors disabled:opacity-50 whitespace-nowrap"
                                                            >
                                                                Vincular los {customerGroupSummary.count} vales
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default GasCreditoLinkSaleModal;
