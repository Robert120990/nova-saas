import { Zap, Building2, X, ShieldCheck, Sparkles, CheckCircle2 } from 'lucide-react';

export default function CompanyDteTestHeader({ comp, mandatory, total, isRunning, isProdEnv, onClose }) {
    const isProduction = Boolean(
        isProdEnv ?? (comp?.isTestEnv === false || comp?.effectiveAmbiente === '2' || comp?.ambiente === '2')
    );

    return (
        <>
            {/* Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-2 bg-gradient-to-r from-slate-50 to-white">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
                            <Zap className="text-amber-500 fill-amber-500 shrink-0" size={20} />
                            <span>Pruebas de Acreditación DTE — Hacienda</span>
                        </h3>
                        {isProduction ? (
                            <>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-slate-100 text-slate-700 border-slate-200">
                                    Empresa: Producción (01)
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-emerald-50 text-emerald-700 border-emerald-200">
                                    Simulador: Sandbox (00)
                                </span>
                            </>
                        ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border bg-emerald-50 text-emerald-700 border-emerald-200">
                                Ambiente: Pruebas (Sandbox 00)
                            </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1 font-medium">
                        <span className="flex items-center gap-1 text-slate-700 font-bold">
                            <Building2 size={13} className="text-indigo-600 shrink-0" />
                            {comp?.razon_social}
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <span>NIT: <strong className="font-mono text-slate-700">{comp?.nit}</strong></span>
                        <span className="hidden sm:inline">•</span>
                        <span>NRC: <strong className="font-mono text-slate-700">{comp?.nrc}</strong></span>
                    </div>
                </div>

                <button
                    onClick={onClose}
                    disabled={isRunning}
                    className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-30 shrink-0"
                >
                    <X size={18} />
                </button>
            </div>

            {/* Dual-Mode Sandbox Info Banner */}
            {isProduction && (
                <div className="px-4 sm:px-6 py-2.5 bg-emerald-50/90 border-b border-emerald-200/80 flex items-start sm:items-center gap-2 text-emerald-900 text-xs">
                    <ShieldCheck size={16} className="text-emerald-600 flex-shrink-0 mt-0.5 sm:mt-0" />
                    <span>
                        <strong>Modo Sandbox (00) independiente activo:</strong> Esta empresa opera en <strong>Producción (01)</strong>, pero todas las pruebas de esta ventana se transmiten exclusivamente al ambiente de <strong>Pruebas (00 / apitest)</strong> con correlativos aislados, sin afectar la facturación real.
                    </span>
                </div>
            )}

            {/* Summary KPIs Banner */}
            <div className="p-4 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Mandatory Progress */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <Sparkles size={14} className="text-amber-500" />
                            Pruebas Obligatorias (*)
                        </span>
                        <span className="text-xs font-black text-indigo-600">
                            {mandatory.completed} / {mandatory.required} ({mandatory.percentage}%)
                        </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                        <div
                            className="h-full bg-gradient-to-r from-amber-500 to-indigo-600 rounded-full transition-all duration-500"
                            style={{ width: `${mandatory.percentage}%` }}
                        />
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                        Factura (90), Crédito Fiscal (75), Nota de Crédito (50)
                    </div>
                </div>

                {/* Total Progress */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <CheckCircle2 size={14} className="text-emerald-500" />
                            Total del Catálogo (15 Pruebas)
                        </span>
                        <span className="text-xs font-black text-emerald-600">
                            {total.completed} / {total.required} ({total.percentage}%)
                        </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                        <div
                            className="h-full bg-gradient-to-r from-emerald-500 to-teal-600 rounded-full transition-all duration-500"
                            style={{ width: `${total.percentage}%` }}
                        />
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                        Incluye 11 tipos DTE + 4 eventos especiales
                    </div>
                </div>
            </div>
        </>
    );
}
