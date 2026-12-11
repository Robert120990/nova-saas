import { DollarSign, AlertTriangle, Package, Flame, Users, BarChart3, Layers } from 'lucide-react';
import Money from '../ui/Money';

export default function BatchRealCostCard({ costBreakdown }) {
    if (!costBreakdown) return null;

    const totalCost = parseFloat(costBreakdown.grand_total_cost) || 0;
    const realPerLb = parseFloat(costBreakdown.real_cost_per_lb) || 0;
    const basePerLb = parseFloat(costBreakdown.cost_per_lb_base) || 0;
    const shrinkagePerLb = parseFloat(costBreakdown.shrinkage_impact_per_lb) || 0;
    const sellableLbs = parseFloat(costBreakdown.net_sellable_lbs) || 0;
    const shrinkageCost = parseFloat(costBreakdown.shell_shrinkage_cost) || 0;
    const shrinkageLbs = parseFloat(costBreakdown.shell_shrinkage_lbs) || 0;
    const extraVar = parseFloat(costBreakdown.extra_variable_cost) || 0;

    const items = [
        {
            label: 'Materia Prima',
            value: costBreakdown.raw_material_cost || 0,
            icon: Package,
            tone: 'bg-amber-50 border-amber-200/80 text-amber-800'
        },
        {
            label: 'Empaque Real',
            value: costBreakdown.packaging_materials_cost || 0,
            icon: Layers,
            tone: 'bg-blue-50 border-blue-200/80 text-blue-800'
        },
        {
            label: 'Planta / CIP / Lab',
            value: costBreakdown.plant_services_cost || 0,
            icon: Flame,
            tone: 'bg-orange-50 border-orange-200/80 text-orange-800'
        },
        {
            label: 'Insumos / Aditivos',
            value: costBreakdown.supplies_cost || 0,
            icon: Layers,
            tone: 'bg-teal-50 border-teal-200/80 text-teal-800'
        },
        {
            label: 'Mano de Obra (MOD)',
            value: costBreakdown.labor_cost || 0,
            icon: Users,
            tone: 'bg-purple-50 border-purple-200/80 text-purple-800'
        },
        {
            label: 'GIF + Extras',
            value: (parseFloat(costBreakdown.gif_allocated_cost) || 0) + extraVar,
            icon: BarChart3,
            tone: 'bg-indigo-50 border-indigo-200/80 text-indigo-800'
        },
        {
            label: 'Merma Cáscara',
            value: shrinkageCost,
            sub: shrinkageLbs > 0 ? `${shrinkageLbs.toLocaleString()} lbs` : 'Sin impacto',
            icon: AlertTriangle,
            tone: shrinkageCost > 0
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-slate-50 border-slate-200 text-slate-600'
        }
    ];

    return (
        <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-4 sm:p-5 text-white border border-indigo-800/40 shadow-sm space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-emerald-500/20 text-emerald-300 rounded-xl border border-emerald-400/30 shrink-0">
                        <DollarSign size={18} />
                    </div>
                    <div>
                        <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-white">
                            Costo Real Consolidado de Esta Producción
                        </h4>
                        <p className="text-[11px] text-indigo-200/80">
                            Base neta vendible: <strong className="text-white">{sellableLbs.toLocaleString()} lbs</strong>
                            {shrinkagePerLb > 0 && (
                                <span className="ml-2 text-rose-300 font-semibold">
                                    • Incluye +<Money value={shrinkagePerLb} digits={4} />/lb por merma de huevo en cáscara
                                </span>
                            )}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-3 sm:gap-5 flex-wrap">
                    <div className="text-left sm:text-right">
                        <span className="text-[10px] font-bold uppercase text-indigo-300 block">Costo Total Real</span>
                        <span className="text-base sm:text-lg font-black text-white">
                            <Money value={totalCost} />
                        </span>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-left sm:text-right">
                        <span className="text-[10px] font-bold uppercase text-emerald-300 block">Costo Real / Lb</span>
                        <span className="text-lg sm:text-xl font-black text-emerald-300">
                            <Money value={realPerLb} digits={4} />
                        </span>
                        {shrinkagePerLb > 0 && (
                            <span className="text-[10px] text-indigo-200 block">
                                Base sin merma: <Money value={basePerLb} digits={4} />
                            </span>
                        )}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
                {items.map((item) => {
                    const Icon = item.icon;
                    return (
                        <div key={item.label} className={`rounded-xl border px-3 py-2.5 ${item.tone}`}>
                            <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[10px] font-bold uppercase truncate">{item.label}</span>
                                <Icon size={12} className="shrink-0 opacity-75" />
                            </div>
                            <div className="text-xs sm:text-sm font-black">
                                <Money value={item.value} />
                            </div>
                            {item.sub && (
                                <span className="text-[10px] opacity-80 block mt-0.5 truncate">{item.sub}</span>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
