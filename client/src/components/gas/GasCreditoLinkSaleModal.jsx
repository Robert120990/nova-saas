import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Link2, Search, X, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import Money from '../ui/Money';
import { unwrapList } from '../../utils/apiUtils';
import { formatDate } from '../../utils/dateUtils';

/**
 * Modal for manually linking an unlinked closeout credit voucher to an existing credit DTE sale.
 */
const GasCreditoLinkSaleModal = ({
    open,
    onClose,
    closeoutId,
    credito,
    onLinked
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [submittingSaleId, setSubmittingSaleId] = useState(null);

    useEffect(() => {
        if (!open) {
            setSearchTerm('');
            setDebouncedSearch('');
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

    const { data: salesList = [], isLoading } = useQuery({
        queryKey: ['gas-credito-linkable-sales', closeoutId, customerId, debouncedSearch],
        queryFn: async () => unwrapList(
            await axios.get(`/api/gas-station/closeouts/${closeoutId}/creditos/linkable-sales`, {
                params: {
                    customer_id: customerId || undefined,
                    search: debouncedSearch || undefined
                }
            })
        ),
        enabled: Boolean(open && closeoutId && customerId)
    });

    if (!open || !credito) return null;

    const handleSelectSale = async (sale) => {
        setSubmittingSaleId(sale.id);
        try {
            const res = await axios.post(
                `/api/gas-station/closeouts/${closeoutId}/creditos/${credito.id}/link-sale`,
                { sale_id: sale.id }
            );
            toast.success(res.data?.message || 'Crédito vinculado correctamente');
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
                            Vincular Vale de Cierre a DTE al Crédito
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

                <div className="p-4 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="relative flex-1">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Buscar por N° de control DTE o ID de venta..."
                                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                            />
                        </div>
                        <span className="text-[11px] text-slate-500 font-medium">
                            Mostrando DTEs al crédito emitidos a este cliente
                        </span>
                    </div>
                </div>

                <div className="flex-1 overflow-auto p-4">
                    {isLoading ? (
                        <div className="flex items-center justify-center py-10 text-slate-400 gap-2 text-xs font-bold">
                            <Loader2 size={16} className="animate-spin text-indigo-500" />
                            <span>Buscando DTEs disponibles...</span>
                        </div>
                    ) : safeSales.length === 0 ? (
                        <div className="text-center py-10 text-xs text-slate-400 font-medium">
                            No se encontraron DTEs al crédito para este cliente en esta sucursal.
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="text-[10px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 border-b border-slate-200">
                                        <th className="px-2.5 py-2">Fecha</th>
                                        <th className="px-2.5 py-2">N° Control / Doc</th>
                                        <th className="px-2.5 py-2">Productos</th>
                                        <th className="px-2.5 py-2 text-right">Cantidad</th>
                                        <th className="px-2.5 py-2 text-right">Total</th>
                                        <th className="px-2.5 py-2 text-center">Acción</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {safeSales.map(sale => {
                                        const isSubmitting = submittingSaleId === sale.id;
                                        return (
                                            <tr key={sale.id} className="hover:bg-slate-50/80">
                                                <td className="px-2.5 py-2 whitespace-nowrap font-medium text-slate-700">
                                                    {formatDate(sale.fecha_emision)}
                                                </td>
                                                <td className="px-2.5 py-2 font-mono text-[11px] text-slate-800">
                                                    <div>{sale.numero_control}</div>
                                                    {Number(sale.linked_vales_count) > 0 && (
                                                        <span className="inline-flex items-center gap-1 text-[9px] font-sans font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full mt-0.5">
                                                            <CheckCircle2 size={10} />
                                                            {sale.linked_vales_count} vale(s) vinculados
                                                        </span>
                                                    )}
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
                                                        <span>Vincular</span>
                                                    </button>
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
