import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Search,
    RefreshCw,
    Printer,
    FileSpreadsheet,
    Eye,
    Truck,
    Factory,
    PackageCheck,
    ShoppingBag,
    X,
    Calendar,
    Loader2
} from 'lucide-react';
import { formatDate } from '../../../../utils/dateUtils';
import { unwrapList } from '../../../../utils/apiUtils';
import Pagination from '../../../ui/Pagination';
import Table from '../../../ui/Table';

export default function TraceabilityRawLotsTab({ model }) {
    const {
        activeTab,
        handleOpenRawLotDetail,
        handlePrintRawLotReportPdf,
        handleExportRawLotReportExcel,
        exportingRawLotExcelId
    } = model;

    const [lots, setLots] = useState([]);
    const [summary, setSummary] = useState(null);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'en_stock' | 'agotado' | 'con_venta'
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [total, setTotal] = useState(0);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
            setPage(1);
        }, 400);
        return () => clearTimeout(timer);
    }, [search]);

    const fetchLots = useCallback(async () => {
        setLoading(true);
        try {
            const res = await axios.get('/api/egg-industrial/traceability-360/raw-lots', {
                params: {
                    search: debouncedSearch || undefined,
                    status: statusFilter,
                    start_date: startDate || undefined,
                    end_date: endDate || undefined,
                    page,
                    limit: 20
                }
            });
            setLots(unwrapList(res));
            setSummary(res.data?.summary || null);
            setTotal(res.data?.total || 0);
            setTotalPages(res.data?.totalPages || 1);
        } catch (err) {
            console.error('Error fetching raw lots traceability:', err);
            toast.error('Error al cargar trazabilidad por lote de materia prima.');
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, statusFilter, startDate, endDate, page]);

    useEffect(() => {
        if (activeTab === 'raw_lots') {
            fetchLots();
        }
    }, [activeTab, fetchLots]);

    if (activeTab !== 'raw_lots') return null;

    return (
        <div className="space-y-5">
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-2">
                    <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Lotes Materia Prima</span>
                        <h3 className="text-xl font-black text-slate-900 mt-1">{summary?.total_lots ?? '—'}</h3>
                        <span className="text-[11px] text-slate-500 font-medium">
                            {summary ? `${summary.lots_in_stock} con stock · ${summary.lots_depleted} agotados` : 'Cargando...'}
                        </span>
                    </div>
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                        <Truck size={20} />
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-2">
                    <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Consumido Producción</span>
                        <h3 className="text-xl font-black text-indigo-700 mt-1">
                            {summary ? `${summary.total_production_boxes.toLocaleString()} cjs` : '—'}
                        </h3>
                        <span className="text-[11px] text-slate-500 font-medium">
                            De {summary ? summary.total_received_boxes.toLocaleString() : 0} cajas recibidas
                        </span>
                    </div>
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                        <Factory size={20} />
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-2">
                    <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Vendido Huevo Cáscara</span>
                        <h3 className="text-xl font-black text-emerald-700 mt-1">
                            {summary ? `${summary.total_sold_boxes.toLocaleString()} cjs` : '—'}
                        </h3>
                        <span className="text-[11px] text-slate-500 font-medium">
                            {summary?.total_shrinkage_boxes > 0 ? `+${summary.total_shrinkage_boxes} cjs merma` : 'Salidas comerciales cáscara'}
                        </span>
                    </div>
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                        <ShoppingBag size={20} />
                    </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-2">
                    <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Saldo Actual Stock</span>
                        <h3 className="text-xl font-black text-teal-700 mt-1">
                            {summary ? `${summary.total_stock_boxes.toLocaleString()} cjs` : '—'}
                        </h3>
                        <span className="text-[11px] text-slate-500 font-medium">
                            {summary ? `${(summary.total_stock_lbs || 0).toLocaleString()} lbs disponibles` : 'Cargando...'}
                        </span>
                    </div>
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center shrink-0">
                        <PackageCheck size={20} />
                    </div>
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3.5">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar por N° lote MP (ej. 25931), proveedor, lote de producción (ej. 01-334-26) o cliente..."
                            className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X size={14} />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                        <Calendar size={14} className="text-indigo-600 shrink-0" />
                        <input
                            type="date"
                            value={startDate}
                            onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-medium text-slate-700"
                        />
                        <span className="text-xs text-slate-400">a</span>
                        <input
                            type="date"
                            value={endDate}
                            onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-medium text-slate-700"
                        />
                        {(startDate || endDate) && (
                            <button
                                type="button"
                                onClick={() => { setStartDate(''); setEndDate(''); setPage(1); }}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                title="Limpiar fechas"
                            >
                                <X size={13} />
                            </button>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap scrollbar-none">
                        {[
                            { id: 'all', label: 'Todos los Lotes' },
                            { id: 'en_stock', label: 'Con Stock Disponible' },
                            { id: 'agotado', label: 'Agotados / Stock 0' },
                            { id: 'con_venta', label: 'Con Venta Cáscara' }
                        ].map((st) => (
                            <button
                                key={st.id}
                                type="button"
                                onClick={() => { setStatusFilter(st.id); setPage(1); }}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                                    statusFilter === st.id
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                            >
                                {st.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={fetchLots}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-all"
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        <span>Actualizar</span>
                    </button>
                </div>
            </div>

            {/* Table with standard column sorting */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <Table
                    headers={[
                        { label: 'Lote MP & Proveedor', sortKey: 'provider_lot', sortType: 'string' },
                        { label: 'Fecha Recepción', sortKey: 'reception_date', sortType: 'date' },
                        { label: 'Recibido', sortKey: 'received_boxes', sortType: 'number', className: 'text-right' },
                        { label: 'Producciones donde se Utilizó', sortKey: 'production_boxes', sortType: 'number' },
                        { label: 'Venta Cáscara / Merma', sortKey: 'sold_boxes', sortType: 'number', className: 'text-right' },
                        { label: 'Stock Actual', sortKey: 'stock_boxes', sortType: 'number', className: 'text-center' },
                        { label: 'Reporte PRO-002', sortable: false, className: 'text-center w-52' }
                    ]}
                    data={lots}
                    isLoading={loading}
                    emptyMessage="No se encontraron lotes de materia prima con los filtros seleccionados."
                    renderRow={(lot) => (
                        <tr key={lot.id} className="hover:bg-slate-50/80 transition-colors align-top">
                            {/* Lote MP */}
                            <td className="p-3.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-black text-xs text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                        {lot.provider_lot}
                                    </span>
                                    {lot.egg_classification && (
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                            {lot.egg_classification}
                                        </span>
                                    )}
                                </div>
                                <div className="font-bold text-slate-800 text-[11px] mt-1">{lot.provider_name}</div>
                                {lot.remission_note && (
                                    <div className="text-[10px] text-slate-500 mt-0.5">Rem: {lot.remission_note}</div>
                                )}
                            </td>

                            {/* Fecha */}
                            <td className="p-3.5 text-[11px] text-slate-700 font-semibold whitespace-nowrap">
                                {formatDate(lot.reception_date)}
                                {lot.expiration_date && (
                                    <span className="block text-[10px] text-slate-400 font-normal">Vence: {formatDate(lot.expiration_date)}</span>
                                )}
                            </td>

                            {/* Recibido */}
                            <td className="p-3.5 text-right whitespace-nowrap">
                                <div className="font-black text-slate-900">{lot.received_boxes.toLocaleString()} cjs</div>
                                <div className="text-[11px] text-slate-500">{lot.received_lbs.toLocaleString()} lbs</div>
                                <div className="text-[10px] text-slate-400">{lot.tarimas_count} tarimas</div>
                            </td>

                            {/* Producciones donde se utilizó */}
                            <td className="p-3.5 max-w-sm">
                                {lot.productions.length === 0 ? (
                                    <span className="text-[11px] text-slate-400 italic">Sin consumo en producción</span>
                                ) : (
                                    <div className="space-y-1.5">
                                        <div className="flex flex-wrap gap-1">
                                            {lot.productions.map((p) => (
                                                <span
                                                    key={p.root_batch_id}
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200/80 text-[10px] font-bold text-indigo-800"
                                                    title={`${p.product_types} · ${formatDate(p.date)} · ${p.lbs_used} lbs`}
                                                >
                                                    <span className="font-mono">{p.batch_code}</span>
                                                    <span className="text-indigo-500">({p.boxes_used}c)</span>
                                                </span>
                                            ))}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-semibold">
                                            Total producción: <strong className="text-indigo-700">{lot.production_boxes.toLocaleString()} cjs</strong> ({lot.production_lbs.toLocaleString()} lbs)
                                        </div>
                                    </div>
                                )}
                            </td>

                            {/* Ventas Cáscara / Merma */}
                            <td className="p-3.5 text-right whitespace-nowrap">
                                {lot.sold_boxes > 0 || lot.shrinkage_lbs > 0 ? (
                                    <div className="space-y-1">
                                        {lot.sold_boxes > 0 && (
                                            <div className="inline-flex flex-col items-end px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200">
                                                <span className="font-bold text-emerald-800 text-[11px]">{lot.sold_boxes.toLocaleString()} cjs vendidas</span>
                                                <span className="text-[10px] text-emerald-700">{lot.sold_lbs.toLocaleString()} lbs</span>
                                            </div>
                                        )}
                                        {lot.shrinkage_lbs > 0 && (
                                            <div className="inline-flex flex-col items-end px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200">
                                                <span className="font-bold text-rose-800 text-[11px]">
                                                    {lot.shrinkage_boxes} cjs{lot.shrinkage_cartons > 0 ? ` +${lot.shrinkage_cartons}c` : ''} merma
                                                </span>
                                                <span className="text-[10px] text-rose-700">{lot.shrinkage_lbs.toLocaleString()} lbs</span>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <span className="text-slate-400 text-[11px]">—</span>
                                )}
                            </td>

                            {/* Stock Actual */}
                            <td className="p-3.5 text-center whitespace-nowrap">
                                {lot.is_depleted ? (
                                    <div className="inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-slate-600">
                                        <span className="font-black text-xs">0 cajas</span>
                                        <span className="text-[9px] font-bold uppercase text-emerald-700">
                                            {lot.sold_boxes > 0 ? 'Vendido / Agotado' : 'Agotado'}
                                        </span>
                                    </div>
                                ) : (
                                    <div className="inline-flex flex-col items-center px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                                        <span className="font-black text-xs">{lot.stock_boxes.toLocaleString()} cajas</span>
                                        <span className="text-[10px] font-semibold text-amber-700">{lot.stock_lbs.toLocaleString()} lbs</span>
                                    </div>
                                )}
                            </td>

                            {/* Acciones PRO-002 */}
                            <td className="p-3.5">
                                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={() => handleOpenRawLotDetail(lot)}
                                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 transition-all"
                                        title="Ver detalle de salidas por tarima"
                                    >
                                        <Eye size={13} />
                                        <span>Detalle</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handlePrintRawLotReportPdf(lot)}
                                        className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] inline-flex items-center gap-1 shadow-xs transition-all"
                                        title="Vista previa e impresión del Reporte PRO-002 (PDF)"
                                    >
                                        <Printer size={13} />
                                        <span>PDF</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={exportingRawLotExcelId === lot.id}
                                        onClick={() => handleExportRawLotReportExcel(lot)}
                                        className="p-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-all disabled:opacity-50"
                                        title="Exportar PRO-002 a Excel"
                                    >
                                        {exportingRawLotExcelId === lot.id ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
                                    </button>
                                </div>
                            </td>
                        </tr>
                    )}
                />

                {total > 0 && (
                    <div className="p-3 border-t border-slate-100 bg-slate-50/60">
                        <Pagination
                            currentPage={page}
                            totalPages={totalPages}
                            totalItems={total}
                            itemsPerPage={20}
                            onPageChange={setPage}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
