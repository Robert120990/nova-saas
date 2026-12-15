import { ArrowDownCircle, ArrowUpCircle, AlertTriangle, Info } from 'lucide-react';
import Money from '../ui/Money';

const round2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;

export const DeltaBadge = ({ delta }) => {
    const val = round2(delta);
    if (Math.abs(val) < 0.005) {
        return <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9.5px] font-bold">Sin cambio</span>;
    }
    const isNeg = val < 0;
    return (
        <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border inline-flex items-center gap-0.5 ${
            isNeg
                ? 'bg-violet-50 text-violet-700 border-violet-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
        }`}>
            {isNeg ? '-' : '+'}<Money value={Math.abs(val)} /> {isNeg ? 'NC' : 'ND'}
        </span>
    );
};

export const ModifyDetectionBanner = ({ analysis }) => {
    if (!analysis) return null;
    const { status, originalTotals, targetTotals, displayTargetTotal, diffTotal, adjustmentTotals } = analysis;
    const shownTargetTotal = displayTargetTotal !== undefined ? displayTargetTotal : (targetTotals?.total || 0);

    return (
        <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between sm:block">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Monto Original</span>
                    <Money value={originalTotals?.total || 0} className="text-xs font-black text-slate-700" />
                </div>
                <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between sm:block">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Nuevo Monto</span>
                    <Money value={shownTargetTotal} className="text-xs font-black text-slate-900" />
                </div>
                <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between sm:block">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Diferencia Neta</span>
                    <span className={`text-xs font-black ${
                        diffTotal < -0.005 ? 'text-violet-700' : diffTotal > 0.005 ? 'text-amber-700' : 'text-slate-500'
                    }`}>
                        {diffTotal < -0.005 ? '-' : diffTotal > 0.005 ? '+' : ''}
                        <Money value={Math.abs(diffTotal || 0)} />
                    </span>
                </div>
            </div>

            {status === 'credit_note' && (
                <div className="flex items-start gap-2.5 p-3 bg-violet-50 border border-violet-200 rounded-xl text-violet-950">
                    <ArrowDownCircle size={16} className="text-violet-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug">
                        <p className="font-black">Detectado: Nota de Crédito (DTE-05)</p>
                        <p className="font-medium text-violet-800">
                            El monto disminuyó. Se emitirá una Nota de Crédito por <Money value={adjustmentTotals?.total || 0} className="font-black" />.
                        </p>
                    </div>
                </div>
            )}

            {status === 'debit_note' && (
                <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-950">
                    <ArrowUpCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug">
                        <p className="font-black">Detectado: Nota de Débito (DTE-06)</p>
                        <p className="font-medium text-amber-900">
                            El monto aumentó. Se emitirá una Nota de Débito por el cargo adicional de <Money value={adjustmentTotals?.total || 0} className="font-black" />.
                        </p>
                    </div>
                </div>
            )}

            {status === 'mixed' && (
                <div className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-950">
                    <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                    <p className="text-[11px] font-semibold leading-snug">
                        No mezcle aumentos y disminuciones entre distintos ítems en un mismo DTE. Emita primero la Nota de Crédito o la Nota de Débito por separado.
                    </p>
                </div>
            )}

            {status === 'unchanged' && (
                <div className="flex items-start gap-2.5 p-3 bg-slate-100 border border-slate-200 rounded-xl text-slate-700">
                    <Info size={15} className="text-slate-500 shrink-0 mt-0.5" />
                    <p className="text-[11px] font-semibold">
                        Modifique la cantidad o el precio de algún ítem: si disminuye generará Nota de Crédito (DTE-05) y si aumenta generará Nota de Débito (DTE-06).
                    </p>
                </div>
            )}
        </div>
    );
};
