import Table from '../ui/Table';

const MONTH_NAMES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const formatYearMonth = (ym) => {
    if (!ym || !String(ym).includes('-')) return ym || '—';
    const [year, monthStr] = String(ym).split('-');
    const idx = parseInt(monthStr, 10) - 1;
    return `${MONTH_NAMES[idx] || monthStr} ${year}`;
};

const fmtM3 = (val) =>
    Number(val || 0).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });

/**
 * Tabla con el desglose mensual de consumo en m³ dentro de un período anual configurado.
 */
const PozoCuotaMonthlyBreakdown = ({ meses = [], currentMonth = '', isLoading = false }) => {
    const safeMeses = Array.isArray(meses) ? meses : [];

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                    <h3 className="text-sm font-bold text-slate-900">Desglose Mensual de Consumo (m³)</h3>
                    <p className="text-[11px] text-slate-500">
                        Calculado por diferencia de odómetro (Final − Inicial) en despachos registrados dentro del rango.
                    </p>
                </div>
                <span className="text-[11px] font-bold text-slate-500">{safeMeses.length} mes(es)</span>
            </div>

            <Table
                headers={['Mes', 'Despachos', 'Consumo (m³)', 'Tope Mensual (m³)', 'Disponible / Exceso', '% Uso', 'Estado']}
                data={safeMeses}
                isLoading={isLoading}
                emptyMessage="No hay meses en el rango seleccionado."
                renderRow={(item) => {
                    const isCurrent = item.mes === currentMonth;
                    const barColor =
                        item.status === 'exceeded'
                            ? 'bg-red-500'
                            : item.status === 'warning'
                                ? 'bg-amber-500'
                                : 'bg-emerald-500';

                    const badge =
                        item.status === 'exceeded'
                            ? { cls: 'bg-red-100 text-red-700', label: item.exceso_m3 > 0 ? 'Excedido' : 'Al límite' }
                            : item.status === 'warning'
                                ? { cls: 'bg-amber-100 text-amber-800', label: 'Preventiva' }
                                : { cls: 'bg-emerald-100 text-emerald-700', label: 'Normal' };

                    return (
                        <tr
                            key={item.mes}
                            className={`border-b border-slate-100 last:border-0 transition-colors ${
                                isCurrent ? 'bg-indigo-50/40 hover:bg-indigo-50/70' : 'hover:bg-slate-50'
                            }`}
                        >
                            <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-800">{formatYearMonth(item.mes)}</span>
                                    {isCurrent && (
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                                            Actual
                                        </span>
                                    )}
                                </div>
                            </td>
                            <td className="px-3 py-2 text-xs font-mono text-slate-600">{item.despachos}</td>
                            <td className="px-3 py-2 text-xs font-bold font-mono text-slate-900">{fmtM3(item.consumo_m3)} m³</td>
                            <td className="px-3 py-2 text-xs font-mono text-slate-600">{fmtM3(item.limite_mensual_m3)} m³</td>
                            <td className="px-3 py-2 text-xs font-mono">
                                {item.exceso_m3 > 0 ? (
                                    <span className="font-bold text-red-600">+{fmtM3(item.exceso_m3)} m³ exceso</span>
                                ) : (
                                    <span className="text-emerald-700 font-semibold">{fmtM3(item.disponible_m3)} m³ disp.</span>
                                )}
                            </td>
                            <td className="px-3 py-2">
                                <div className="flex items-center gap-2 min-w-[110px]">
                                    <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                        <div
                                            className={`h-full ${barColor}`}
                                            style={{ width: `${Math.min(100, Math.max(0, Number(item.porcentaje || 0)))}%` }}
                                        />
                                    </div>
                                    <span className="text-[11px] font-bold font-mono text-slate-700 w-12 text-right">
                                        {item.porcentaje}%
                                    </span>
                                </div>
                            </td>
                            <td className="px-3 py-2">
                                <span className={`inline-flex items-center text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${badge.cls}`}>
                                    {badge.label}
                                </span>
                            </td>
                        </tr>
                    );
                }}
            />
        </div>
    );
};

export default PozoCuotaMonthlyBreakdown;
