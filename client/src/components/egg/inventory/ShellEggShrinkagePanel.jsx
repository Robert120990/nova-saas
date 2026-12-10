import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, MapPin, User, Camera, Plus } from 'lucide-react';
import Money from '../../ui/Money';
import { formatDateTime } from '../../../utils/dateUtils';
import { WASTE_SUBTYPE_MAP } from '../rawMaterialWriteOff/constants';

export default function ShellEggShrinkagePanel({ logs = [], searchTerm = '', unitOfMeasure = 'lbs' }) {
    const navigate = useNavigate();

    const filtered = useMemo(() => {
        const list = Array.isArray(logs) ? logs : [];
        const q = searchTerm.trim().toLowerCase();
        if (!q) return list;
        return list.filter((item) =>
            String(item.batch_code_display || '').toLowerCase().includes(q) ||
            String(item.waste_subtype_label || '').toLowerCase().includes(q) ||
            String(item.container_location || '').toLowerCase().includes(q) ||
            String(item.reason || '').toLowerCase().includes(q) ||
            String(item.operator_name || '').toLowerCase().includes(q)
        );
    }, [logs, searchTerm]);

    const totalCost = useMemo(
        () => Math.round(filtered.reduce((acc, i) => acc + (parseFloat(i.estimated_cost_usd) || 0), 0) * 100) / 100,
        [filtered]
    );

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <AlertTriangle size={17} className="text-rose-600" />
                        Mermas de Huevo en Cáscara — Contenedor, Bodega y Venta ({filtered.length})
                    </h3>
                    {totalCost > 0 && (
                        <p className="text-xs text-slate-500 mt-0.5">
                            Pérdida económica estimada acumulada:{' '}
                            <Money value={totalCost} className="font-black text-rose-700" />
                        </p>
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => navigate('/industrial/baja-tarimas')}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                    <Plus size={14} /> Registrar Merma Cáscara
                </button>
            </div>

            {filtered.length === 0 ? (
                <div className="py-14 text-center text-slate-400 font-medium text-xs flex flex-col items-center gap-2 px-4">
                    <AlertTriangle size={30} className="text-slate-300" />
                    <p>No hay mermas de huevo en cáscara registradas.</p>
                    <p className="text-[11px] text-slate-400">
                        Use el botón &ldquo;Registrar Merma Cáscara&rdquo; para ingresar averías en contenedor, bodega o venta.
                    </p>
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left text-xs border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-bold uppercase text-[10px] tracking-wider">
                                <th className="p-3">Fecha y Hora</th>
                                <th className="p-3">Lote MP</th>
                                <th className="p-3">Sub-Causa</th>
                                <th className="p-3">Contenedor / Ubicación</th>
                                <th className="p-3 text-center">Cajas / Cart.</th>
                                <th className="p-3 text-right">
                                    {unitOfMeasure === 'kg' ? 'Merma (Kg)' : 'Merma (Lbs)'}
                                </th>
                                <th className="p-3 text-right">Costo Est.</th>
                                <th className="p-3">Detalle / Evidencia</th>
                                <th className="p-3">Operador</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                            {filtered.map((item) => {
                                const subInfo = WASTE_SUBTYPE_MAP[item.waste_subtype] || WASTE_SUBTYPE_MAP.otro_dano;
                                return (
                                    <tr key={item.id} className="hover:bg-rose-50/30 transition-colors">
                                        <td className="p-3 text-slate-700 whitespace-nowrap">
                                            {formatDateTime(item.created_at)}
                                        </td>
                                        <td className="p-3 font-bold text-slate-900 whitespace-nowrap">
                                            {item.batch_code_display}
                                            <span className="block text-[10px] font-medium text-slate-400">
                                                {item.provider_name}
                                            </span>
                                        </td>
                                        <td className="p-3 whitespace-nowrap">
                                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${subInfo.badgeClass}`}>
                                                {subInfo.shortLabel}
                                            </span>
                                        </td>
                                        <td className="p-3 text-slate-700 whitespace-nowrap">
                                            {item.container_location ? (
                                                <span className="inline-flex items-center gap-1">
                                                    <MapPin size={12} className="text-rose-500 shrink-0" />
                                                    {item.container_location}
                                                </span>
                                            ) : (
                                                <span className="text-slate-400">—</span>
                                            )}
                                        </td>
                                        <td className="p-3 text-center font-bold text-slate-800 whitespace-nowrap">
                                            {item.boxes_count || 0} cjs
                                            {item.cartons_count > 0 ? ` + ${item.cartons_count} ct` : ''}
                                        </td>
                                        <td className="p-3 text-right font-black text-rose-700 whitespace-nowrap">
                                            {unitOfMeasure === 'kg'
                                                ? `${parseFloat(item.quantity_kg || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Kg`
                                                : `${parseFloat(item.quantity_lbs || 0).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Lbs`}
                                        </td>
                                        <td className="p-3 text-right whitespace-nowrap">
                                            {item.estimated_cost_usd > 0 ? (
                                                <Money value={item.estimated_cost_usd} className="font-black text-rose-700" />
                                            ) : (
                                                <span className="text-slate-400">—</span>
                                            )}
                                        </td>
                                        <td className="p-3 text-slate-600 max-w-xs">
                                            <p className="truncate" title={item.reason}>{item.reason}</p>
                                            {item.evidence_url && (
                                                <a
                                                    href={item.evidence_url}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-bold text-sky-700 hover:underline"
                                                >
                                                    <Camera size={11} /> Ver evidencia
                                                </a>
                                            )}
                                        </td>
                                        <td className="p-3 text-slate-700 whitespace-nowrap">
                                            <span className="inline-flex items-center gap-1 text-slate-600">
                                                <User size={12} className="text-slate-400" />
                                                {item.operator_name}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
