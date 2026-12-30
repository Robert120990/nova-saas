import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Search, RefreshCw, FileText, FileSpreadsheet, Eye } from 'lucide-react';
import { toast } from 'sonner';
import Table from '../../../ui/Table';
import Pagination from '../../../ui/Pagination';
import Money from '../../../ui/Money';
import PdfViewerModal from '../../../ui/PdfViewerModal';
import { unwrapList } from '../../../../utils/apiUtils';
import { getTodayString, formatDateDMY } from '../../../../utils/dateUtils';
import { useTabActive } from '../../../../context/TabActivityContext';
import { getGradeStyle, fmtGal } from '../fusionGradeUtils';

export default function FusionTransactionsTab({
    branchId,
    refreshMs = 0,
    onSelectTransaction
}) {
    const { isActive: isTabActive } = useTabActive();
    const today = useMemo(() => getTodayString(), []);
    const [dateStart, setDateStart] = useState(today);
    const [dateEnd, setDateEnd] = useState(today);
    const [timeStart, setTimeStart] = useState('00:00:00');
    const [timeEnd, setTimeEnd] = useState('23:59:59');
    const [pumpId, setPumpId] = useState('');
    const [grade, setGrade] = useState('');
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(50);
    const [sortBy, setSortBy] = useState('timestampIso');
    const [sortDir, setSortDir] = useState('desc');

    const [pdfOpen, setPdfOpen] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [pdfLoading, setPdfLoading] = useState(false);
    const [pdfError, setPdfError] = useState(null);
    const [excelLoading, setExcelLoading] = useState(false);

    useEffect(() => {
        const t = setTimeout(() => {
            setSearch(searchInput.trim());
            setPage(1);
        }, 500);
        return () => clearTimeout(t);
    }, [searchInput]);

    const queryParams = useMemo(() => ({
        branch_id: branchId,
        dateStart,
        dateEnd,
        timeStart: timeStart.length === 5 ? `${timeStart}:00` : timeStart,
        timeEnd: timeEnd.length === 5 ? `${timeEnd}:59` : timeEnd,
        pumpId: pumpId || undefined,
        grade: grade || undefined,
        search: search || undefined,
        page,
        limit,
        sortBy,
        sortDir
    }), [branchId, dateStart, dateEnd, timeStart, timeEnd, pumpId, grade, search, page, limit, sortBy, sortDir]);

    const { data: resp, isLoading, isFetching, refetch, isError, error } = useQuery({
        queryKey: ['gas-fusion-transactions', queryParams],
        queryFn: async () => (await axios.get('/api/gas-station/fusion/transactions', { params: queryParams })).data,
        enabled: Boolean(branchId),
        refetchInterval: Boolean(branchId) && isTabActive && refreshMs > 0 ? refreshMs : false,
        placeholderData: (prev) => prev
    });

    const rows = useMemo(() => unwrapList(resp), [resp]);
    const summary = resp?.summary || { totalCount: 0, totalVolume: 0, totalAmount: 0, byGrade: [] };
    const availablePumps = Array.isArray(resp?.availablePumps) ? resp.availablePumps : [];
    const availableGrades = Array.isArray(resp?.availableGrades) ? resp.availableGrades : [];

    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        };
    }, [pdfUrl]);

    const handleSort = (key, dir) => {
        setSortBy(key);
        setSortDir(dir);
        setPage(1);
    };

    const handleOpenPdf = async () => {
        setPdfOpen(true);
        setPdfLoading(true);
        setPdfError(null);
        if (pdfUrl) {
            URL.revokeObjectURL(pdfUrl);
            setPdfUrl(null);
        }
        try {
            const res = await axios.get('/api/gas-station/fusion/transactions/export', {
                params: { ...queryParams, format: 'pdf' },
                responseType: 'blob'
            });
            setPdfUrl(URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' })));
        } catch (err) {
            setPdfError(err.response?.data?.message || err.message || 'No se pudo generar el PDF.');
        } finally {
            setPdfLoading(false);
        }
    };

    const handleExportExcel = async () => {
        setExcelLoading(true);
        try {
            const res = await axios.get('/api/gas-station/fusion/transactions/export', {
                params: { ...queryParams, format: 'excel' },
                responseType: 'blob'
            });
            const url = URL.createObjectURL(res.data);
            const a = document.createElement('a');
            a.href = url;
            a.download = `transacciones_fusion_${dateStart}_${dateEnd}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            toast.success('Excel descargado correctamente');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al exportar Excel');
        } finally {
            setExcelLoading(false);
        }
    };

    const inputCls = "w-full border border-slate-200 rounded-xl px-3 py-1.5 text-[12.5px] font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400";
    const lblCls = "block text-[10px] font-bold text-slate-500 uppercase mb-1";

    const headers = [
        { label: 'Sale ID', sortKey: 'saleId', sortType: 'number' },
        { label: 'Fecha', sortKey: 'timestampIso', sortType: 'date' },
        { label: 'Hora', sortKey: 'timestampIso', sortable: false },
        { label: 'Bomba', sortKey: 'pumpId', sortType: 'number' },
        { label: 'Manguera', sortKey: 'hoseId', sortType: 'number' },
        { label: 'Producto', sortKey: 'gradeName', sortType: 'string' },
        { label: 'Volumen (Gal)', sortKey: 'volume', sortType: 'number' },
        { label: 'Monto', sortKey: 'amount', sortType: 'number' },
        { label: 'PPU', sortKey: 'price', sortType: 'number' },
        { label: 'Vol. Inicial', sortKey: 'initialVolume', sortType: 'number' },
        { label: 'Vol. Final', sortKey: 'finalVolume', sortType: 'number' },
        { label: 'Acciones', sortable: false }
    ];

    return (
        <div className="space-y-4">
            {/* Filtros */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                    <div>
                        <label className={lblCls}>Fecha Inicio</label>
                        <input type="date" value={dateStart} onChange={(e) => { setDateStart(e.target.value); setPage(1); }} className={inputCls} />
                    </div>
                    <div>
                        <label className={lblCls}>Fecha Fin</label>
                        <input type="date" value={dateEnd} onChange={(e) => { setDateEnd(e.target.value); setPage(1); }} className={inputCls} />
                    </div>
                    <div>
                        <label className={lblCls}>Hora Inicio</label>
                        <input type="time" value={timeStart.slice(0, 5)} onChange={(e) => { setTimeStart(e.target.value ? `${e.target.value}:00` : '00:00:00'); setPage(1); }} className={inputCls} />
                    </div>
                    <div>
                        <label className={lblCls}>Hora Fin</label>
                        <input type="time" value={timeEnd.slice(0, 5)} onChange={(e) => { setTimeEnd(e.target.value ? `${e.target.value}:59` : '23:59:59'); setPage(1); }} className={inputCls} />
                    </div>
                    <div>
                        <label className={lblCls}>Bomba</label>
                        <select value={pumpId} onChange={(e) => { setPumpId(e.target.value); setPage(1); }} className={inputCls}>
                            <option value="">Todas</option>
                            {availablePumps.map(p => <option key={p} value={p}>Bomba {p}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className={lblCls}>Producto / Grado</label>
                        <select value={grade} onChange={(e) => { setGrade(e.target.value); setPage(1); }} className={inputCls}>
                            <option value="">Todos</option>
                            {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
                        </select>
                    </div>
                </div>

                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-1">
                    <div className="relative flex-1 max-w-md">
                        <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                        <input
                            type="text"
                            placeholder="Buscar Sale ID, bomba, producto, tipo pago..."
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            className={`${inputCls} pl-8`}
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => refetch()}
                            disabled={isFetching}
                            className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors flex items-center gap-1.5"
                        >
                            <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} />
                            Actualizar
                        </button>
                        <button
                            type="button"
                            onClick={handleOpenPdf}
                            disabled={pdfLoading || rows.length === 0}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-1.5"
                        >
                            <FileText size={13} />
                            PDF
                        </button>
                        <button
                            type="button"
                            onClick={handleExportExcel}
                            disabled={excelLoading || rows.length === 0}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-1.5"
                        >
                            <FileSpreadsheet size={13} />
                            {excelLoading ? 'Exportando...' : 'Excel'}
                        </button>
                    </div>
                </div>
            </div>

            {/* Resumen */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Transacciones</span>
                    <div className="text-xl font-black text-slate-900 mt-0.5">{summary.totalCount ?? 0}</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Galones Totales</span>
                    <div className="text-xl font-black text-indigo-700 mt-0.5 font-mono">{fmtGal(summary.totalVolume)} Gal</div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Monto Total</span>
                    <div className="text-xl font-black text-emerald-700 mt-0.5"><Money value={summary.totalAmount} /></div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs flex flex-wrap gap-1.5 items-center">
                    {(Array.isArray(summary.byGrade) ? summary.byGrade : []).length === 0 ? (
                        <span className="text-[11px] text-slate-400">Sin desglose por producto</span>
                    ) : summary.byGrade.map((g) => {
                        const gs = getGradeStyle(g.gradeName);
                        return (
                            <span key={g.gradeName} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold ${gs.badge}`}>
                                {gs.shortLabel}: {fmtGal(g.volume)} Gal
                            </span>
                        );
                    })}
                </div>
            </div>

            {isError && (
                <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 font-medium">
                    {error?.response?.data?.message || error?.message || 'Error consultando transacciones en Fusion FFC'}
                </div>
            )}

            {/* Tabla */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <Table
                    headers={headers}
                    data={rows}
                    isLoading={isLoading}
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={handleSort}
                    emptyMessage="No se encontraron transacciones en el rango seleccionado"
                    renderRow={(tx) => {
                        const gradeName = tx.gradeName || tx.gradeId || 'Sin identificar';
                        const gs = getGradeStyle(gradeName);
                        return (
                            <tr key={`${tx.saleId}-${tx.endDate}-${tx.endTime}`} className="hover:bg-slate-50/80 border-b border-slate-100 last:border-0 text-xs">
                                <td className="px-3 py-2.5 font-mono font-bold text-slate-800">{tx.saleId}</td>
                                <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{formatDateDMY(tx.endDateIso || tx.endDate)}</td>
                                <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{tx.endTimeFormatted || tx.endTime}</td>
                                <td className="px-3 py-2.5 text-center font-bold text-slate-900">{tx.pumpId}</td>
                                <td className="px-3 py-2.5 text-center font-semibold text-slate-600">{tx.hoseId}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10.5px] font-bold ${gs.badge}`}>
                                        {gradeName}
                                    </span>
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-indigo-700 whitespace-nowrap">{fmtGal(tx.volume)}</td>
                                <td className="px-3 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap"><Money value={tx.amount} /></td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap"><Money value={tx.price} digits={3} /></td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">{fmtGal(tx.initialVolume)}</td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">{fmtGal(tx.finalVolume)}</td>
                                <td className="px-3 py-2.5 text-center">
                                    <button
                                        type="button"
                                        onClick={() => onSelectTransaction(tx)}
                                        className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 transition-colors"
                                        title="Ver detalle completo"
                                    >
                                        <Eye size={15} />
                                    </button>
                                </td>
                            </tr>
                        );
                    }}
                />
                <div className="border-t border-slate-100 px-2">
                    <Pagination
                        page={resp?.page || page}
                        totalPages={resp?.totalPages || 1}
                        total={resp?.total || 0}
                        itemsOnPage={rows.length}
                        isLoading={isFetching}
                        limit={limit}
                        onLimitChange={(val) => { setLimit(val); setPage(1); }}
                        onPageChange={setPage}
                    />
                </div>
            </div>

            <PdfViewerModal
                isOpen={pdfOpen}
                onClose={() => setPdfOpen(false)}
                title="Reporte de Transacciones Fusion FFC"
                subtitle={`${formatDateDMY(dateStart)} — ${formatDateDMY(dateEnd)}`}
                pdfUrl={pdfUrl}
                isLoading={pdfLoading}
                error={pdfError}
                onRetry={handleOpenPdf}
                fileName={`transacciones_fusion_${dateStart}_${dateEnd}.pdf`}
            />
        </div>
    );
}
