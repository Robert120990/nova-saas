import {
    X,
    Printer,
    FileSpreadsheet,
    Loader2,
    Layers,
    Factory,
    Truck,
    PackageCheck,
    AlertTriangle
} from 'lucide-react';
import { formatDate } from '../../../utils/dateUtils';

export default function RawLotTraceabilityDetailModal({
    open,
    onClose,
    loading = false,
    detail = null,
    onPrintPdf,
    onExportExcel,
    exportingExcel = false
}) {
    if (!open) return null;

    const lot = detail?.lot;
    const totals = detail?.totals;
    const movements = Array.isArray(detail?.movements) ? detail.movements : [];
    const productions = Array.isArray(detail?.productions_summary) ? detail.productions_summary : [];
    const tarimasMatrix = Array.isArray(detail?.tarimas_matrix) ? detail.tarimas_matrix : [];

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl sm:rounded-3xl w-full max-w-6xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[92vh]">
                {/* Header */}
                <div className="p-3.5 sm:px-6 sm:py-4 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
                    <div className="flex items-start gap-3">
                        <div className="p-2 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100 shrink-0">
                            <Layers size={20} />
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 uppercase tracking-tight">
                                    Control de Salidas de Materia Prima
                                </h3>
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                                    PRO-002
                                </span>
                                {lot && (
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                        {lot.provider_lot}
                                    </span>
                                )}
                            </div>
                            {lot && (
                                <p className="text-xs text-slate-500 font-medium mt-0.5">
                                    {lot.provider_name} · Recibido: {formatDate(lot.reception_date)} · {lot.egg_classification || lot.egg_size || 'Huevo Cáscara'}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                        {lot && onPrintPdf && (
                            <button
                                type="button"
                                onClick={() => onPrintPdf(lot)}
                                className="flex-1 md:flex-none justify-center px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                            >
                                <Printer size={14} />
                                <span>Imprimir / PDF PRO-002</span>
                            </button>
                        )}
                        {lot && onExportExcel && (
                            <button
                                type="button"
                                disabled={exportingExcel}
                                onClick={() => onExportExcel(lot)}
                                className="flex-1 md:flex-none justify-center px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                            >
                                {exportingExcel ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
                                <span>Excel</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
                            title="Cerrar"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="overflow-y-auto p-3.5 sm:p-6 space-y-5 flex-1">
                    {loading ? (
                        <div className="py-20 text-center space-y-2.5">
                            <Loader2 className="h-9 w-9 text-indigo-600 animate-spin mx-auto" />
                            <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                                Cargando trazabilidad por tarima y producciones del lote...
                            </p>
                        </div>
                    ) : !lot ? (
                        <div className="py-16 text-center text-slate-400">
                            <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto mb-2" />
                            <p className="text-sm font-bold text-slate-700">No se encontró la información del lote solicitado.</p>
                        </div>
                    ) : (
                        <>
                            {/* 5 KPI Cards */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                                <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs">
                                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Recibido Lote</span>
                                    <div className="text-lg font-black text-slate-900 mt-0.5">{totals.received_boxes.toLocaleString()} cjs</div>
                                    <span className="text-[11px] text-slate-500">{totals.received_lbs.toLocaleString()} lbs · {lot.tarimas_total} tarimas</span>
                                </div>
                                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 shadow-2xs">
                                    <span className="text-[10px] font-bold text-indigo-700 uppercase block">A Producción</span>
                                    <div className="text-lg font-black text-indigo-900 mt-0.5">{totals.production_boxes.toLocaleString()} cjs</div>
                                    <span className="text-[11px] text-indigo-700">{totals.production_lbs.toLocaleString()} lbs ({totals.production_pct}%)</span>
                                </div>
                                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 shadow-2xs">
                                    <span className="text-[10px] font-bold text-emerald-700 uppercase block">Venta Cáscara</span>
                                    <div className="text-lg font-black text-emerald-900 mt-0.5">{totals.sold_boxes.toLocaleString()} cjs</div>
                                    <span className="text-[11px] text-emerald-700">{totals.sold_lbs.toLocaleString()} lbs ({totals.sold_pct}%)</span>
                                </div>
                                <div className={`border rounded-xl p-3.5 shadow-2xs ${totals.shrinkage_lbs > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-white border-slate-200'}`}>
                                    <span className={`text-[10px] font-bold uppercase block ${totals.shrinkage_lbs > 0 ? 'text-rose-700' : 'text-slate-500'}`}>Merma / Bajas</span>
                                    <div className={`text-lg font-black mt-0.5 ${totals.shrinkage_lbs > 0 ? 'text-rose-800' : 'text-slate-600'}`}>
                                        {(totals.shrinkage_boxes + totals.other_out_boxes).toLocaleString()} cjs
                                        {totals.shrinkage_cartons > 0 ? ` +${totals.shrinkage_cartons} cart.` : ''}
                                    </div>
                                    <span className="text-[11px] text-slate-500">{(totals.shrinkage_lbs + totals.other_out_lbs).toLocaleString()} lbs</span>
                                </div>
                                <div className={`border rounded-xl p-3.5 shadow-2xs ${totals.is_depleted ? 'bg-teal-50/80 border-teal-200' : 'bg-amber-50/80 border-amber-200'}`}>
                                    <span className={`text-[10px] font-bold uppercase block ${totals.is_depleted ? 'text-teal-700' : 'text-amber-700'}`}>
                                        {totals.is_depleted ? 'Saldo (Agotado)' : 'Saldo en Stock'}
                                    </span>
                                    <div className={`text-lg font-black mt-0.5 ${totals.is_depleted ? 'text-teal-900' : 'text-amber-900'}`}>
                                        {totals.stock_boxes.toLocaleString()} cjs
                                    </div>
                                    <span className={`text-[11px] font-semibold ${totals.is_depleted ? 'text-teal-700' : 'text-amber-700'}`}>
                                        {totals.is_depleted ? '0 lbs · Lote cerrado' : `${totals.stock_lbs.toLocaleString()} lbs disp.`}
                                    </span>
                                </div>
                            </div>

                            {/* Producciones donde se utilizó */}
                            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                                        <Factory size={15} className="text-indigo-600" />
                                        <span>Producciones Alimentadas por este Lote ({productions.length})</span>
                                    </h4>
                                </div>
                                {productions.length === 0 ? (
                                    <p className="text-xs text-slate-400 italic py-2">Este lote no ha ingresado a producción.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full text-left text-xs border-collapse min-w-[680px]">
                                            <thead>
                                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                                                    <th className="py-2.5 px-3">Lote Producción</th>
                                                    <th className="py-2.5 px-3">Fecha</th>
                                                    <th className="py-2.5 px-3">Producto Elaborado</th>
                                                    <th className="py-2.5 px-3">Tarimas Utilizadas</th>
                                                    <th className="py-2.5 px-3 text-right">Cajas</th>
                                                    <th className="py-2.5 px-3 text-right">Lbs MP</th>
                                                    <th className="py-2.5 px-3 text-center">Estado</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                                                {productions.map((p) => (
                                                    <tr key={p.root_batch_id} className="hover:bg-slate-50">
                                                        <td className="py-2.5 px-3 font-mono font-bold text-indigo-700">{p.batch_code}</td>
                                                        <td className="py-2.5 px-3 text-slate-600">{formatDate(p.date_iso)}</td>
                                                        <td className="py-2.5 px-3">{p.product_types}</td>
                                                        <td className="py-2.5 px-3 text-[11px] text-slate-600">
                                                            {p.tarimas_numbers.length > 0
                                                                ? p.tarimas_numbers.map((n) => `#${n}`).join(', ')
                                                                : `${p.boxes_used} cajas`}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right font-black text-slate-900">{p.boxes_used}</td>
                                                        <td className="py-2.5 px-3 text-right text-slate-700">{p.lbs_used.toLocaleString()} lbs</td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                {String(p.status || '').replace(/_/g, ' ')}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* Tabla detallada por tarima (PRO-002) */}
                            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                                        <Truck size={15} className="text-teal-600" />
                                        <span>Detalle Cronológico de Salidas por Tarima — PRO-002 ({movements.length})</span>
                                    </h4>
                                </div>
                                {movements.length === 0 ? (
                                    <p className="text-xs text-slate-400 italic py-4 text-center">No hay movimientos de salida registrados para este lote.</p>
                                ) : (
                                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                                        <table className="w-full text-left text-xs border-collapse min-w-[740px]">
                                            <thead>
                                                <tr className="bg-slate-900 text-white font-bold uppercase text-[10px]">
                                                    <th className="py-2.5 px-3 text-center">Tarima #</th>
                                                    <th className="py-2.5 px-3">Fecha</th>
                                                    <th className="py-2.5 px-3 text-center">Tipo</th>
                                                    <th className="py-2.5 px-3">Lote Producción / Destino</th>
                                                    <th className="py-2.5 px-3">Producto / Cliente</th>
                                                    <th className="py-2.5 px-3 text-right">Cajas</th>
                                                    <th className="py-2.5 px-3 text-right">Libras</th>
                                                    <th className="py-2.5 px-3">Responsable</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                                                {movements.map((m, idx) => (
                                                    <tr key={idx} className="hover:bg-slate-50/80">
                                                        <td className="py-2 px-3 text-center font-mono font-black text-slate-900">{m.tarima_label}</td>
                                                        <td className="py-2 px-3 text-slate-600">{formatDate(m.date)}</td>
                                                        <td className="py-2 px-3 text-center">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                m.type === 'produccion'
                                                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                                                    : m.type === 'venta_cascara'
                                                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                            }`}>
                                                                {m.type_label}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 px-3 font-mono font-bold text-slate-900">{m.destination_code}</td>
                                                        <td className="py-2 px-3 text-slate-600">{m.destination_detail}</td>
                                                        <td className="py-2 px-3 text-right font-black text-slate-900">
                                                            {m.boxes}{m.cartons > 0 ? ` +${m.cartons}c` : ''}
                                                        </td>
                                                        <td className="py-2 px-3 text-right text-slate-700">{Number(m.lbs || 0).toLocaleString()} lbs</td>
                                                        <td className="py-2 px-3 text-slate-500 text-[11px]">{m.operator_name}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* Mapa Visual de Tarimas */}
                            {tarimasMatrix.length > 0 && (
                                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                                            <PackageCheck size={15} className="text-emerald-600" />
                                            <span>Mapa de Tarimas del Lote ({tarimasMatrix.length})</span>
                                        </h4>
                                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">Producción</span>
                                            <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">Venta Cáscara</span>
                                            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">Merma</span>
                                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">En Stock</span>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2">
                                        {tarimasMatrix.map((t) => {
                                            const tone = t.status === 'produccion'
                                                ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                                                : t.status === 'venta_cascara' || t.status === 'mixto'
                                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                                    : t.status === 'merma'
                                                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                                                        : t.status === 'en_stock' || t.status === 'parcial'
                                                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                                                            : 'bg-slate-100 border-slate-200 text-slate-600';
                                            return (
                                                <div key={t.tarima_number} className={`rounded-xl border p-2 text-center ${tone}`}>
                                                    <div className="text-xs font-black">T#{t.tarima_number} · {t.initial_boxes}c</div>
                                                    <div className="text-[10px] font-semibold truncate mt-0.5" title={t.label}>
                                                        {String(t.label || '').replace(/^LOTE\s*/i, '')}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
