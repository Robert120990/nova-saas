import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AlertTriangle, CheckCircle2, Droplets, Gauge, Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils/dateUtils';

const fmtM3 = (val) =>
    Number(val || 0).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });

const getStatusStyle = (status, excessM3 = 0) => {
    if (status === 'exceeded') {
        return {
            container: 'bg-red-50/90 border-red-200',
            bar: 'bg-red-500',
            badge: 'bg-red-100 text-red-700 border-red-200',
            text: 'text-red-700',
            label: excessM3 > 0 ? 'Tope excedido' : 'Al límite',
        };
    }
    if (status === 'warning') {
        return {
            container: 'bg-amber-50/90 border-amber-200',
            bar: 'bg-amber-500',
            badge: 'bg-amber-100 text-amber-800 border-amber-200',
            text: 'text-amber-800',
            label: 'Alerta preventiva',
        };
    }
    return {
        container: 'bg-white border-slate-200',
        bar: 'bg-emerald-500',
        badge: 'bg-emerald-100 text-emerald-700 border-emerald-200',
        text: 'text-emerald-700',
        label: 'Normal',
    };
};

/**
 * Banner de control de consumo mensual y anual (m³) para Despachos y Cortes de Pozo.
 */
const PozoQuotaBanner = ({ fecha, compact = false, showConfigLink = true }) => {
    const navigate = useNavigate();
    const { user } = useAuth();

    const { data, isLoading } = useQuery({
        queryKey: ['pozo-cuota-resumen', user?.company_id, user?.branch_id, fecha || 'today'],
        queryFn: async () =>
            (await axios.get('/api/pozo/cuotas/resumen', {
                params: fecha ? { fecha } : undefined,
            })).data,
    });

    if (isLoading) return null;

    if (!data?.configured) {
        return (
            <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Droplets size={16} className="text-slate-400 shrink-0" />
                    <span>Sin cuota anual de m³ configurada para este pozo.</span>
                </div>
                {showConfigLink && (
                    <button
                        type="button"
                        onClick={() => navigate('/pozo/cuotas')}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors shrink-0"
                    >
                        <Settings size={13} />
                        Configurar Cuota m³
                    </button>
                )}
            </div>
        );
    }

    const { cuota, mes_actual: mesActual, anual } = data;
    const mesStyle = getStatusStyle(mesActual?.status, mesActual?.exceso_m3);
    const anualStyle = getStatusStyle(anual?.status, anual?.exceso_m3);
    const mesPctWidth = Math.min(100, Math.max(0, Number(mesActual?.porcentaje || 0)));
    const anualPctWidth = Math.min(100, Math.max(0, Number(anual?.porcentaje || 0)));

    return (
        <div className={`rounded-2xl border shadow-sm transition-colors ${mesStyle.container} ${compact ? 'p-3' : 'p-4'}`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                {/* Bloque Mensual */}
                <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            {mesActual?.status === 'ok' ? (
                                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                            ) : (
                                <AlertTriangle
                                    size={16}
                                    className={`${mesActual?.status === 'exceeded' ? 'text-red-600' : 'text-amber-600'} shrink-0`}
                                />
                            )}
                            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider truncate">
                                Consumo Mes ({mesActual?.mes || data.mes_referencia})
                            </span>
                        </div>
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${mesStyle.badge}`}>
                            {mesActual?.porcentaje ?? 0}% · {mesStyle.label}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 font-mono">
                            {fmtM3(mesActual?.consumo_m3)} <span className="text-xs font-semibold text-slate-500">/ {fmtM3(mesActual?.limite_mensual_m3)} m³</span>
                        </p>
                        {mesActual?.status === 'exceeded' ? (
                            mesActual?.exceso_m3 > 0 ? (
                                <span className="text-[11px] font-bold text-red-700 font-mono">
                                    Exceso: +{fmtM3(mesActual?.exceso_m3)} m³
                                </span>
                            ) : (
                                <span className="text-[11px] font-bold text-red-700 font-mono">
                                    Límite alcanzado (0 m³ disp.)
                                </span>
                            )
                        ) : (
                            <span className="text-[11px] font-semibold text-slate-600 font-mono">
                                Disponible: {fmtM3(mesActual?.disponible_m3)} m³
                            </span>
                        )}
                    </div>

                    <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-300 ${mesStyle.bar}`}
                            style={{ width: `${mesPctWidth}%` }}
                        />
                    </div>

                    {mesActual?.status === 'exceeded' && (
                        <p className="text-[11px] font-bold text-red-700">
                            {mesActual?.exceso_m3 > 0
                                ? `¡Tope mensual excedido por ${fmtM3(mesActual.exceso_m3)} m³! (Puede continuar registrando despachos)`
                                : '¡Se alcanzó el 100% del tope mensual! (Puede continuar registrando despachos)'}
                        </p>
                    )}
                    {mesActual?.status === 'warning' && (
                        <p className="text-[11px] font-bold text-amber-800">
                            Alerta preventiva: consumo alcanzó el umbral del {cuota.porcentaje_alerta}% del tope mensual.
                        </p>
                    )}
                    {mesActual && mesActual.dentro_de_vigencia === false && (
                        <p className="text-[11px] font-semibold text-amber-700">
                            Nota: la fecha consultada está fuera de la vigencia de este período ({formatDate(cuota.fecha_inicio)} – {formatDate(cuota.fecha_fin)}).
                        </p>
                    )}
                </div>

                {/* Bloque Anual */}
                <div className="space-y-1.5 md:border-l md:border-slate-200/80 md:pl-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <Gauge size={15} className="text-indigo-600 shrink-0" />
                            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider truncate">
                                {cuota.nombre_periodo}
                            </span>
                        </div>
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${anualStyle.badge}`}>
                            Anual {anual?.porcentaje ?? 0}%
                        </span>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 font-mono">
                            {fmtM3(anual?.consumo_m3)} <span className="text-xs font-semibold text-slate-500">/ {fmtM3(cuota.cuota_anual_m3)} m³</span>
                        </p>
                        <span className="text-[11px] font-medium text-slate-500">
                            {formatDate(cuota.fecha_inicio)} – {formatDate(cuota.fecha_fin)}
                        </span>
                    </div>

                    <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                        <div
                            className={`h-full transition-all duration-300 ${anualStyle.bar}`}
                            style={{ width: `${anualPctWidth}%` }}
                        />
                    </div>

                    {showConfigLink && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                            <span className="text-[11px] text-slate-500">
                                Restante anual: <strong className="font-mono text-slate-700">{fmtM3(anual?.disponible_m3)} m³</strong>
                            </span>
                            <button
                                type="button"
                                onClick={() => navigate('/pozo/cuotas')}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                            >
                                <Settings size={12} />
                                Control m³
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default PozoQuotaBanner;
