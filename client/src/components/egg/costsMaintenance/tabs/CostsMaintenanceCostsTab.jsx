import { formatDate } from '../../../../utils/dateUtils';
import Money from '../../../ui/Money';
import {
    Plus,
    DollarSign,
    Calendar,
    RefreshCw,
    Calculator
} from 'lucide-react';

function resolveBatchCost(batch, fallbackFixedCost) {
    const cs = batch.cost_summary;
    if (cs && (parseFloat(cs.grand_total_cost) > 0 || cs.last_recalculated_at)) {
        const netSellableLbs = parseFloat(cs.net_sellable_lbs) || parseFloat(batch.packaged_weight_lbs) || parseFloat(batch.yield_liquid_lbs) || 0;
        const mpCost = parseFloat(cs.raw_material_cost) || 0;
        const pkgCost = parseFloat(cs.packaging_materials_cost) || 0;
        const suppliesCost = parseFloat(cs.supplies_cost) || 0;
        const plantCost = (parseFloat(cs.plant_services_cost) || 0)
            + suppliesCost
            + (parseFloat(cs.labor_cost) || 0)
            + (parseFloat(cs.gif_allocated_cost) || 0)
            + (parseFloat(cs.extra_variable_cost) || 0);
        const shrinkageCost = parseFloat(cs.shell_shrinkage_cost) || 0;
        const shrinkageLbs = parseFloat(cs.shell_shrinkage_lbs) || 0;
        const grandTotal = parseFloat(cs.grand_total_cost) || 0;
        const realCostPerLb = parseFloat(cs.real_cost_per_lb) || (netSellableLbs > 0 ? grandTotal / netSellableLbs : 0);
        const shrinkageImpactPerLb = parseFloat(cs.shrinkage_impact_per_lb) || 0;
        return {
            netSellableLbs,
            mpCost,
            pkgCost,
            suppliesCost,
            plantCost,
            shrinkageCost,
            shrinkageLbs,
            grandTotal,
            realCostPerLb,
            shrinkageImpactPerLb,
            isUnified: true
        };
    }

    const yieldLbs = parseFloat(batch.packaged_weight_lbs || batch.yield_liquid_lbs || 0);
    const varTotal = (batch.variable_costs || []).reduce((s, c) => s + parseFloat(c.amount || 0), 0);
    const totalCost = fallbackFixedCost + varTotal;
    return {
        netSellableLbs: yieldLbs,
        mpCost: varTotal,
        pkgCost: 0,
        suppliesCost: 0,
        plantCost: fallbackFixedCost,
        shrinkageCost: 0,
        shrinkageLbs: 0,
        grandTotal: totalCost,
        realCostPerLb: yieldLbs > 0 ? totalCost / yieldLbs : 0,
        shrinkageImpactPerLb: 0,
        isUnified: false
    };
}

export default function CostsMaintenanceCostsTab({ model }) {
    const {
        batches,
        activeTab,
        profitMarginPercent,
        dateStart,
        setDateStart,
        dateEnd,
        setDateEnd,
        openVariableCosts,
        getTotalFixedCost,
        isSyncingCosts,
        syncSystemCosts,
        isRecalculatingCosts,
        recalculateBatchCosts
    } = model;

    const getBatchEffectiveDate = (b) => b.completed_at || b.packaging_closed_at || b.started_at || '';
    const filteredBatches = (Array.isArray(batches) ? batches : [])
        .filter(b => {
            if (b.status === 'cancelado') return false;
            const dStr = String(getBatchEffectiveDate(b)).split('T')[0];
            if (!dStr) return false;
            if (dateStart && dStr < dateStart) return false;
            if (dateEnd && dStr > dateEnd) return false;
            return true;
        })
        .sort((a, b) => new Date(getBatchEffectiveDate(b)) - new Date(getBatchEffectiveDate(a)));

    const fallbackFixed = getTotalFixedCost();
    const rows = filteredBatches.map((b) => ({ batch: b, cost: resolveBatchCost(b, fallbackFixed) }));

    const totalSellableLbs = rows.reduce((s, r) => s + r.cost.netSellableLbs, 0);
    const totalMpAndPkg = rows.reduce((s, r) => s + r.cost.mpCost + r.cost.pkgCost, 0);
    const totalShrinkageCost = rows.reduce((s, r) => s + r.cost.shrinkageCost, 0);
    const totalShrinkageLbs = rows.reduce((s, r) => s + r.cost.shrinkageLbs, 0);
    const totalRealCost = rows.reduce((s, r) => s + r.cost.grandTotal, 0);
    const avgRealCostPerLb = totalSellableLbs > 0 ? totalRealCost / totalSellableLbs : 0;
    const avgShrinkageImpact = totalSellableLbs > 0 ? totalShrinkageCost / totalSellableLbs : 0;

    return (<>{activeTab === 'costs' && (
        <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col md:flex-row gap-3 items-start md:items-center justify-between">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                            <DollarSign className="h-4 w-4 text-teal-600" />
                            <span>Centro de Costos Reales por Producción</span>
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            Consolida MP real, empaque envasado, servicios de planta/CIP, insumos/aditivos, MOD, GIF y merma de huevo en cáscara absorbida por lote.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                        {recalculateBatchCosts && (
                            <button
                                type="button"
                                onClick={recalculateBatchCosts}
                                disabled={isRecalculatingCosts || isSyncingCosts}
                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                            >
                                <Calculator size={13} className={isRecalculatingCosts ? 'animate-spin' : ''} />
                                <span>{isRecalculatingCosts ? 'Recalculando...' : 'Recalcular Costos'}</span>
                            </button>
                        )}
                        {syncSystemCosts && (
                            <button
                                type="button"
                                onClick={syncSystemCosts}
                                disabled={isSyncingCosts || isRecalculatingCosts}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                            >
                                <RefreshCw size={13} className={isSyncingCosts ? 'animate-spin' : ''} />
                                <span>{isSyncingCosts ? 'Sincronizando...' : 'Sincronizar Datos Reales'}</span>
                            </button>
                        )}
                        <div className="flex items-center gap-1.5">
                            <Calendar size={14} className="text-slate-500 shrink-0" />
                            <input
                                type="date"
                                value={dateStart}
                                onChange={(e) => setDateStart(e.target.value)}
                                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                            <span className="text-slate-400 text-xs">a</span>
                            <input
                                type="date"
                                value={dateEnd}
                                onChange={(e) => setDateEnd(e.target.value)}
                                className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block truncate">Lotes Procesados</span>
                        <span className="text-sm font-black text-slate-900 block mt-1">{rows.length}</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block truncate">Libras Vendibles</span>
                        <span className="text-sm font-black text-teal-700 block mt-1">{Math.round(totalSellableLbs).toLocaleString()} Lbs</span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block truncate">MP + Empaque Real</span>
                        <span className="text-sm font-black text-slate-800 block mt-1">
                            <Money value={totalMpAndPkg} />
                        </span>
                    </div>
                    <div className={`border rounded-xl p-3.5 text-center ${totalShrinkageCost > 0 ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
                        <span className="text-[10px] font-bold text-rose-700 uppercase block truncate">Merma Cáscara ($)</span>
                        <span className="text-sm font-black text-rose-700 block mt-1">
                            <Money value={totalShrinkageCost} />
                        </span>
                        <span className="text-[10px] text-rose-600 font-semibold block">
                            {totalShrinkageLbs > 0 ? `${totalShrinkageLbs.toLocaleString()} lbs` : '0 lbs'}
                        </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-center">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block truncate">Costo Total Real</span>
                        <span className="text-sm font-black text-amber-700 block mt-1">
                            <Money value={totalRealCost} />
                        </span>
                    </div>
                    <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3.5 text-center">
                        <span className="text-[10px] font-bold text-indigo-700 uppercase block truncate">Costo Prom. Real / Lb</span>
                        <span className="text-sm font-black text-indigo-800 block mt-1">
                            <Money value={avgRealCostPerLb} digits={4} />
                        </span>
                        {avgShrinkageImpact > 0 && (
                            <span className="text-[9px] text-rose-600 font-bold block">
                                +<Money value={avgShrinkageImpact} digits={4} /> merma
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {rows.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500 text-xs font-semibold shadow-sm">
                    No hay lotes procesados en el rango de fechas seleccionado.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <table className="w-full text-left text-xs border-collapse min-w-[920px]">
                        <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                                <th className="px-4 py-3">Producto / Lote</th>
                                <th className="px-3 py-3">Fecha Lote</th>
                                <th className="px-3 py-3 text-right">Lbs Vendibles</th>
                                <th className="px-3 py-3 text-right">MP + Empaque</th>
                                <th className="px-3 py-3 text-right">Planta / Insumos / GIF</th>
                                <th className="px-3 py-3 text-right">Merma Cáscara</th>
                                <th className="px-3 py-3 text-right">Costo Total Real</th>
                                <th className="px-3 py-3 text-right">Costo Real / Lb</th>
                                <th className="px-3 py-3 text-right">Precio Sugerido</th>
                                <th className="px-3 py-3 text-center w-24">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-semibold text-slate-800">
                            {rows.map(({ batch: b, cost }) => {
                                const suggestedPrice = cost.realCostPerLb / (1 - (profitMarginPercent / 100));
                                return (
                                    <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                                        <td className="px-4 py-3">
                                            <div className="flex flex-col">
                                                <span className="font-bold text-slate-900 text-xs capitalize">{b.product_type}</span>
                                                <span className="text-[10px] text-slate-500">{b.batch_code_display || b.batch_uuid || b.presentation}</span>
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-[11px] text-slate-600 font-medium">
                                            {formatDate(getBatchEffectiveDate(b))}
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            <div className="flex flex-col items-end">
                                                <span className="font-bold text-teal-700 text-xs">{cost.netSellableLbs.toLocaleString()} Lbs</span>
                                                {parseFloat(b.packaged_weight_lbs || 0) > 0 && (
                                                    <span className="text-[9px] text-slate-500">Envasado real</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            <div className="flex flex-col items-end">
                                                <span className="font-bold text-slate-800 text-xs">
                                                    <Money value={cost.mpCost + cost.pkgCost} />
                                                </span>
                                                <span className="text-[9px] text-slate-500">
                                                    MP <Money value={cost.mpCost} /> · Emp <Money value={cost.pkgCost} />
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right text-slate-700">
                                            <div className="flex flex-col items-end">
                                                <Money value={cost.plantCost} />
                                                {cost.suppliesCost > 0 && (
                                                    <span className="text-[9px] text-teal-700 font-semibold">
                                                        Insumos <Money value={cost.suppliesCost} />
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            {cost.shrinkageCost > 0 ? (
                                                <div className="flex flex-col items-end">
                                                    <span className="font-bold text-rose-700 text-xs">
                                                        <Money value={cost.shrinkageCost} />
                                                    </span>
                                                    <span className="text-[9px] text-rose-500 font-semibold">
                                                        {cost.shrinkageLbs.toLocaleString()} lbs
                                                    </span>
                                                </div>
                                            ) : (
                                                <span className="text-[11px] text-slate-400">—</span>
                                            )}
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            <span className="font-black text-amber-700 text-xs">
                                                <Money value={cost.grandTotal} />
                                            </span>
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            <div className="flex flex-col items-end">
                                                <span className="font-black text-indigo-700 text-xs">
                                                    <Money value={cost.realCostPerLb} digits={4} />
                                                </span>
                                                {cost.shrinkageImpactPerLb > 0 && (
                                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold mt-0.5">
                                                        +<Money value={cost.shrinkageImpactPerLb} digits={4} /> merma
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3 text-right">
                                            <span className="font-bold text-teal-700 text-xs">
                                                <Money value={suggestedPrice} />
                                            </span>
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <button
                                                type="button"
                                                onClick={() => openVariableCosts(b)}
                                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                                                title="Ver y agregar costos variables del lote"
                                            >
                                                <Plus size={11} />
                                                <span>Variables</span>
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
    )}</>);
}
