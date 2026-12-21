import { Edit3, AlertTriangle } from 'lucide-react';
import { formatDate, formatDecimalHours } from '../../utils/dateUtils';

const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const getWeekdayShort = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(`${String(dateStr).slice(0, 10)}T12:00:00Z`);
    return isNaN(d.getTime()) ? '' : WEEKDAYS_SHORT[d.getUTCDay()];
};

const BiometricReportRow = ({ row: r, onEdit }) => {
    const weekday = getWeekdayShort(r.fecha);
    const rowBg = r.es_dia_compensacion
        ? 'bg-rose-50/30 hover:bg-rose-50/60'
        : r.es_sin_marcacion
            ? 'bg-slate-50/70 hover:bg-slate-100/70'
            : 'hover:bg-slate-50/70';
    const heVal = Number(r.horas_extra || 0);

    return (
        <tr className={`transition-colors text-xs ${rowBg}`}>
            <td className="py-2 px-3 whitespace-nowrap font-mono font-medium">
                <span className="block">
                    {formatDate(r.fecha)}
                    {weekday ? <span className="ml-1 text-[10px] font-sans font-bold text-slate-400">{weekday}</span> : null}
                </span>
                <div className="flex items-center gap-1 flex-wrap mt-0.5">
                    {r.es_festivo && <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1 py-0.5 rounded">Festivo</span>}
                    {r.es_sabado && <span className="text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1 py-0.5 rounded">Sáb</span>}
                    {r.es_domingo && <span className="text-[9px] font-bold bg-sky-100 text-sky-800 px-1 py-0.5 rounded">Dom</span>}
                    {r.es_dia_compensacion && <span className="text-[9px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-1 py-0.5 rounded">Comp.</span>}
                    {r.es_marcacion_incompleta && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-300 px-1 py-0.5 rounded" title={r.alerta_marcacion}>
                            <AlertTriangle className="w-2.5 h-2.5" />Incompleta
                        </span>
                    )}
                </div>
            </td>
            <td className="py-2 px-3">
                <span className="font-bold text-slate-800 block">{r.nombre}</span>
                <span className="text-[10px] text-slate-400">[{r.codigo}] {r.departamento}</span>
                {!r.es_ausencia && r.ausencia_label && <span className="block text-[10px] font-semibold text-indigo-600 mt-0.5">{r.ausencia_label}</span>}
            </td>
            {r.es_ausencia ? (
                <td colSpan={4} className="py-2 px-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                        r.ausencia_estado === 'pendiente' ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : r.ausencia_goce ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}>
                        {r.observacion || r.entrada}
                    </span>
                </td>
            ) : r.es_sin_marcacion ? (
                <td colSpan={4} className="py-2 px-3">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                        r.es_dia_compensacion
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : r.es_domingo
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}>
                        {r.observacion || r.entrada}
                    </span>
                </td>
            ) : (
                <>
                    <td className="py-2 px-3 font-mono">{r.entrada}</td>
                    <td className="py-2 px-3 font-mono text-slate-500">{r.salida_almuerzo}</td>
                    <td className="py-2 px-3 font-mono text-slate-500">{r.entrada_almuerzo}</td>
                    <td className="py-2 px-3 font-mono">{r.salida}</td>
                </>
            )}
            <td className="py-2 px-3 font-mono font-bold text-right text-slate-800">
                {r.horas_trabajadas > 0 ? formatDecimalHours(r.horas_trabajadas, { short: true }) : '—'}
            </td>
            <td className="py-2 px-3 font-mono text-right whitespace-nowrap">
                {r.es_llegada_tarde ? (
                    <span className="text-rose-600 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">{r.minutos_tardanza} m</span>
                ) : <span className="text-slate-300">—</span>}
            </td>
            <td className="py-2 px-3 font-mono text-right whitespace-nowrap">
                <div className="flex items-center justify-end gap-1.5">
                    {heVal > 0 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200" title={`Diurnas: ${r.horas_extra_diurnas || 0}h | Nocturnas: ${r.horas_extra_nocturnas || 0}h`}>
                            +{formatDecimalHours(heVal, { short: true })}
                            {r.es_editado && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="Editado manualmente" />}
                        </span>
                    ) : heVal < 0 ? (
                        <span className="inline-flex items-center gap-1 text-rose-700 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200" title={r.observacion || 'Déficit / compensación'}>
                            {formatDecimalHours(heVal, { short: true })}
                            {r.es_editado && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="Editado manualmente" />}
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1 text-slate-300">
                            —
                            {r.es_editado && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" title="Editado manualmente" />}
                        </span>
                    )}
                    {!r.es_ausencia && (
                        <button
                            type="button"
                            onClick={() => onEdit(r)}
                            className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded"
                            title="Editar horas extra"
                        >
                            <Edit3 className="w-3 h-3" />
                        </button>
                    )}
                </div>
            </td>
        </tr>
    );
};

export default BiometricReportRow;
