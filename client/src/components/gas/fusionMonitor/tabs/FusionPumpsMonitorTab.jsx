import { useState, useEffect, useMemo } from 'react';
import { Fuel, Radio, Info, Loader2, AlertCircle, Clock, Droplets } from 'lucide-react';
import Money from '../../../ui/Money';
import { getGradeStyle, getPumpStatusMeta, formatRelativeSeconds, fmtGal } from '../fusionGradeUtils';

export default function FusionPumpsMonitorTab({
    snapshot,
    isLoading,
    isError,
    errorMessage,
    onSelectTransaction,
    onRefresh
}) {
    const pumps = useMemo(() => (Array.isArray(snapshot?.pumps) ? snapshot.pumps : []), [snapshot]);
    const [selectedPumpId, setSelectedPumpId] = useState(null);

    useEffect(() => {
        if (pumps.length === 0) return;
        const exists = pumps.some(p => Number(p.pumpId) === Number(selectedPumpId));
        if (!exists) {
            const firstActive = pumps.find(p => ['fueling', 'calling', 'recent_sale'].includes(p.status)) || pumps[0];
            setSelectedPumpId(firstActive.pumpId);
        }
    }, [pumps, selectedPumpId]);

    const selectedPump = useMemo(
        () => pumps.find(p => Number(p.pumpId) === Number(selectedPumpId)) || pumps[0] || null,
        [pumps, selectedPumpId]
    );

    const summary = snapshot?.summary || {};
    const isRealTimeActive = Boolean(snapshot?.liveCapabilities?.supportsRealTimeNozzle);
    const activeSource = snapshot?.activeSource || 'web_api';

    if (isLoading && pumps.length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                <Loader2 size={28} className="animate-spin text-indigo-600" />
                <span className="text-xs font-semibold">Consultando surtidores del controlador Fusion...</span>
            </div>
        );
    }

    if (isError && pumps.length === 0) {
        return (
            <div className="bg-rose-50 rounded-2xl border border-rose-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                    <AlertCircle size={20} className="text-rose-600 shrink-0 mt-0.5" />
                    <div>
                        <p className="text-sm font-bold text-rose-900">No se pudo leer el estado de los surtidores</p>
                        <p className="text-xs text-rose-700 mt-0.5">{errorMessage || 'Verifique que el Conector Local Fusion esté encendido en la estación.'}</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onRefresh}
                    className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors shrink-0"
                >
                    Reintentar
                </button>
            </div>
        );
    }

    const displaySale = selectedPump?.status === 'fueling'
        ? {
            amount: selectedPump.liveAmount,
            volume: selectedPump.liveVolume,
            price: selectedPump.livePpu,
            hoseId: selectedPump.activeNozzle,
            gradeName: selectedPump.activeGradeName || selectedPump.activeGradeId || 'En curso',
            isLive: true
        }
        : selectedPump?.lastSale
            ? {
                amount: selectedPump.lastSale.amount,
                volume: selectedPump.lastSale.volume,
                price: selectedPump.lastSale.price,
                hoseId: selectedPump.lastSale.hoseId,
                gradeName: selectedPump.lastSale.gradeName || selectedPump.lastSale.gradeId || 'Sin identificar',
                endTimeFormatted: selectedPump.lastSale.endTimeFormatted,
                saleId: selectedPump.lastSale.saleId,
                isLive: false
            }
            : null;

    const displayGradeStyle = getGradeStyle(displaySale?.gradeName || '');

    return (
        <div className="space-y-4">
            {/* Banner de modo */}
            <div className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${isRealTimeActive ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-indigo-50/70 border-indigo-200 text-indigo-950'}`}>
                <div className="flex items-start gap-2.5">
                    {isRealTimeActive ? (
                        <Radio size={16} className="text-emerald-600 shrink-0 mt-0.5 animate-pulse" />
                    ) : (
                        <Info size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                    )}
                    <p className="leading-relaxed">
                        {isRealTimeActive ? (
                            <>
                                <strong>Tiempo Real Activo ({activeSource === 'mrs_tcp' ? 'Opción B TCP/MRS' : 'Opción A Endpoint Live'}):</strong>{' '}
                                Mostrando mangueras levantadas, dispensación en vivo y producto activo directamente desde Fusion.
                            </>
                        ) : (
                            <>
                                <strong>Modo Web API (Opción A):</strong>{' '}
                                Mostrando actividad y últimas ventas de pista en vivo desde <code className="font-mono text-[11px]">allTransactions</code>. Compatible con actualización directa a estado instantáneo de manguera dispensando (Opción B TCP/MRS o endpoint live).
                            </>
                        )}
                    </p>
                </div>
                {snapshot?.mrsStatus === 'standby_fallback' && (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold uppercase shrink-0">
                        MRS en espera (fallback Web API)
                    </span>
                )}
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Surtidores Detectados</span>
                    <div className="text-2xl font-black text-slate-900 mt-0.5">{summary.pumpCount ?? pumps.length}</div>
                    <span className="text-[11px] text-slate-500">
                        {(summary.activeCount || 0) > 0
                            ? `${summary.activeCount} activos en curso`
                            : `${summary.recentCount || 0} con despacho reciente`}
                    </span>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Despachos Hoy</span>
                    <div className="text-2xl font-black text-slate-900 mt-0.5">{summary.transactionCount ?? 0}</div>
                    <span className="text-[11px] text-slate-500">Transacciones leídas</span>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Galones Hoy</span>
                    <div className="text-2xl font-black text-indigo-700 mt-0.5 font-mono">{fmtGal(summary.totalVolume)}</div>
                    <span className="text-[11px] text-slate-500">Galones totales</span>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Total Hoy</span>
                    <div className="text-2xl font-black text-emerald-700 mt-0.5">
                        <Money value={summary.totalAmount} />
                    </div>
                    <span className="text-[11px] text-slate-500">Monto acumulado</span>
                </div>
            </div>

            {/* Grilla de surtidores */}
            {pumps.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                    No hay surtidores con actividad registrada todavía para esta estación.
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {pumps.map((pump) => {
                        const isSelected = Number(selectedPump?.pumpId) === Number(pump.pumpId);
                        const meta = getPumpStatusMeta(pump.status);
                        const activeGrade = pump.status === 'fueling'
                            ? (pump.activeGradeName || pump.activeGradeId)
                            : (pump.lastSale?.gradeName || pump.lastSale?.gradeId || '');
                        const gradeStyle = getGradeStyle(activeGrade);
                        const cardAmount = pump.status === 'fueling' ? pump.liveAmount : pump.lastSale?.amount;
                        const cardVol = pump.status === 'fueling' ? pump.liveVolume : pump.lastSale?.volume;

                        return (
                            <button
                                key={pump.pumpId}
                                type="button"
                                onClick={() => setSelectedPumpId(pump.pumpId)}
                                className={`text-left rounded-2xl border p-3 transition-all shadow-xs hover:shadow-md flex flex-col justify-between gap-2 ${meta.cardBorder} ${isSelected ? 'ring-2 ring-indigo-500 border-indigo-500' : ''}`}
                            >
                                <div className="flex items-start justify-between gap-1">
                                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-900 text-white text-sm font-black font-mono">
                                        {pump.pumpId}
                                    </span>
                                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-extrabold uppercase ${meta.badge}`}>
                                        <span className={`w-1.5 h-1.5 rounded-full ${meta.animated ? meta.dot : meta.staticDot}`} />
                                        {meta.label === 'Manguera levantada' ? 'Levantada' : meta.label === 'Despacho reciente' ? 'Reciente' : meta.label}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2.5">
                                    <div className={`w-10 h-10 rounded-xl bg-white border ${gradeStyle.ring} flex items-center justify-center shrink-0`}>
                                        <Fuel size={22} className={`${gradeStyle.iconColor} ${pump.status === 'fueling' ? 'animate-pulse' : ''}`} />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-base font-black text-slate-900 leading-tight truncate">
                                            {cardAmount !== undefined && cardAmount !== null ? <Money value={cardAmount} /> : <span className="text-slate-300">—</span>}
                                        </div>
                                        <div className="text-[11px] font-bold font-mono text-slate-600">
                                            {cardVol !== undefined && cardVol !== null ? `${fmtGal(cardVol)} Gal` : '0.000 Gal'}
                                        </div>
                                    </div>
                                </div>

                                <div className="pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-1">
                                    <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border truncate ${gradeStyle.badge}`}>
                                        {activeGrade ? gradeStyle.shortLabel : 'Sin producto'}
                                    </span>
                                    <span className="text-[9.5px] font-semibold text-slate-500 flex items-center gap-0.5 shrink-0">
                                        <Clock size={9} />
                                        {formatRelativeSeconds(pump.secondsSinceLastSale)}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Panel inferior del surtidor seleccionado */}
            {selectedPump && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                        <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between">
                            <span className="text-xs font-black uppercase tracking-wider">Surtidor #{selectedPump.pumpId}</span>
                            <span className="text-[10px] font-bold text-slate-300">
                                {displaySale?.isLive ? 'DESPACHO EN CURSO' : displaySale?.saleId ? `Sale #${displaySale.saleId}` : 'Sin ventas'}
                            </span>
                        </div>
                        <div className="p-4 space-y-3 flex-1">
                            <div className="rounded-xl bg-slate-100 border border-slate-200 p-3">
                                <span className="block text-[10px] font-bold uppercase text-slate-500">
                                    {displaySale?.isLive ? 'Despacho en Curso' : 'Última Venta'}
                                </span>
                                <div className="text-3xl font-black text-slate-900 font-mono mt-0.5">
                                    {displaySale ? <Money value={displaySale.amount} /> : '$0.00'}
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                                <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-2.5">
                                    <span className="block text-[10px] font-bold uppercase text-indigo-700">Volumen</span>
                                    <div className="text-lg font-black text-indigo-900 font-mono">{displaySale ? fmtGal(displaySale.volume) : '0.000'}</div>
                                    <span className="text-[10px] font-semibold text-indigo-600">Gal</span>
                                </div>
                                <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                                    <span className="block text-[10px] font-bold uppercase text-slate-500">PPU</span>
                                    <div className="text-lg font-black text-slate-900 font-mono">
                                        {displaySale ? <Money value={displaySale.price} digits={3} /> : '$0.000'}
                                    </div>
                                    <span className="text-[10px] font-semibold text-slate-500">por galón</span>
                                </div>
                            </div>

                            {displaySale && (
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold ${displayGradeStyle.badge}`}>
                                        <Droplets size={12} />
                                        {displaySale.gradeName}
                                    </span>
                                    <span className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                                        Manguera #{displaySale.hoseId || '-'}
                                    </span>
                                </div>
                            )}

                            {(Array.isArray(selectedPump.nozzles) ? selectedPump.nozzles : []).length > 0 && (
                                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Mangueras detectadas</span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {selectedPump.nozzles.map((n) => {
                                            const ns = getGradeStyle(n.gradeName || n.gradeId);
                                            return (
                                                <span key={n.hoseId} className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${ns.badge}`}>
                                                    M{n.hoseId}: {ns.shortLabel}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
                        <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 uppercase">
                                Últimas 12 Transacciones — Surtidor #{selectedPump.pumpId}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                                Clic para ver totalizadores
                            </span>
                        </div>
                        <div className="p-4 flex-1">
                            {(Array.isArray(selectedPump.recentSales) ? selectedPump.recentSales : []).length === 0 ? (
                                <div className="py-10 text-center text-xs text-slate-400">
                                    No hay transacciones recientes registradas para este surtidor.
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                                    {selectedPump.recentSales.map((tx) => {
                                        const ts = getGradeStyle(tx.gradeName || tx.gradeId);
                                        return (
                                            <button
                                                key={`${tx.saleId}-${tx.endTime}`}
                                                type="button"
                                                onClick={() => onSelectTransaction(tx)}
                                                className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 hover:bg-white hover:border-indigo-400 hover:shadow-md transition-all text-left flex flex-col"
                                            >
                                                <div className="px-2.5 py-2 flex items-center justify-between gap-1">
                                                    <span className="text-[10px] font-bold text-slate-500 font-mono">
                                                        {tx.endTimeFormatted || tx.endTime || '-'}
                                                    </span>
                                                    <span className="text-[9px] font-bold text-slate-400">M{tx.hoseId}</span>
                                                </div>
                                                <div className="px-2.5 pb-1.5 text-sm font-black text-slate-900">
                                                    <Money value={tx.amount} />
                                                </div>
                                                <div className={`px-2 py-1 text-[10.5px] font-extrabold font-mono flex items-center justify-between ${ts.solidBand}`}>
                                                    <span>Gal {fmtGal(tx.volume)}</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
