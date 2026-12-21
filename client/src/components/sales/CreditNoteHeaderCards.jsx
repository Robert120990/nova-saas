import { FileMinus2, SlidersHorizontal, AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import Money from '../ui/Money';
import { formatDate } from '../../utils/dateUtils';

const CreditNoteHeaderCards = ({
    fullSale,
    creditSummary,
    mode,
    onSwitchMode,
    fiscalWarnings,
    ccfEligibility = null
}) => (
    <>
        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
                <span className="text-[10px] font-bold uppercase text-slate-400">Documento Original</span>
                <p className="font-black text-slate-900">{fullSale.tipo_documento_name || 'Crédito Fiscal'} ({fullSale.tipo_documento})</p>
                <p className="font-mono text-[11px] text-indigo-700 break-all">{fullSale.numero_control || '---'}</p>
                <p className="font-mono text-[10px] text-slate-500 break-all">{fullSale.codigo_generacion || '---'}</p>
            </div>
            <div className="space-y-1 min-w-0">
                <span className="text-[10px] font-bold uppercase text-slate-400">Cliente y Totales</span>
                <p className="font-bold text-slate-900 break-words">{fullSale.customer_name || 'Cliente'}</p>
                <p className="text-[11px] text-slate-600">
                    Fecha: <span className="font-bold">{formatDate(fullSale.fecha_emision)}</span>
                    {fullSale.customer_nit ? ` • NIT: ${fullSale.customer_nit}` : ''}
                </p>
                <p className="text-[11px] text-slate-700 font-bold">
                    Orig.: <Money value={creditSummary.origTotal} /> • Disp. NC: <Money value={creditSummary.remaining} className="text-emerald-700" />
                </p>
            </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl border border-slate-200">
            <button
                type="button"
                onClick={() => onSwitchMode('credit_note')}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left transition-all ${
                    mode === 'credit_note' ? 'bg-white text-violet-800 shadow-sm border border-violet-200/80' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
                <FileMinus2 size={15} className="shrink-0" />
                <div className="min-w-0">
                    <span className="block text-[11px] font-black leading-tight">Nota de Crédito Directa</span>
                    <span className="block text-[10px] font-medium opacity-75 truncate">Devolución total o parcial (DTE-05)</span>
                </div>
            </button>
            <button
                type="button"
                onClick={() => onSwitchMode('modify')}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left transition-all ${
                    mode === 'modify' ? 'bg-white text-indigo-800 shadow-sm border border-indigo-200/80' : 'text-slate-600 hover:text-slate-900'
                }`}
            >
                <SlidersHorizontal size={15} className="shrink-0" />
                <div className="min-w-0">
                    <span className="block text-[11px] font-black leading-tight">Modificar Documento</span>
                    <span className="block text-[10px] font-medium opacity-75 truncate">Disminuye → NC • Aumenta → ND</span>
                </div>
            </button>
        </div>

        {ccfEligibility && !ccfEligibility.eligible && (
            <div className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-950">
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-0.5 text-[11px] leading-snug break-words">
                    <p className="font-black uppercase tracking-wide text-rose-800">
                        Modificación bloqueada ({ccfEligibility.badge || 'No elegible'})
                    </p>
                    <p className="font-semibold text-rose-900">{ccfEligibility.reason}</p>
                </div>
            </div>
        )}

        {ccfEligibility && ccfEligibility.eligible && ccfEligibility.deadlineYmd && (
            <div className="flex items-start gap-2.5 p-2.5 bg-emerald-50 border border-emerald-200/90 rounded-xl text-emerald-950">
                <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-[11px] font-semibold leading-snug break-words">
                    CCF dentro de período válido para modificación (auto NC / ND). Plazo legal de 3 meses vigente hasta el{' '}
                    <span className="font-black">{formatDate(ccfEligibility.deadlineYmd)}</span>.
                </p>
            </div>
        )}

        {!ccfEligibility && fullSale.has_credit_note && (
            <div className="flex items-start gap-2.5 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
                <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[11px] font-semibold break-words">
                    Este documento ya posee {fullSale.credit_note_count} Nota(s) de Crédito previa(s) por <Money value={creditSummary.alreadyCredited} className="font-black" />. Saldo máximo acreditable en NC: <Money value={creditSummary.remaining} className="font-black" />.
                </p>
            </div>
        )}

        {fiscalWarnings.length > 0 && (
            <div className="flex items-start gap-2.5 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-900">
                <AlertTriangle size={15} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-[11px] font-semibold break-words">
                    {fiscalWarnings.map((w, i) => <p key={i}>{w}</p>)}
                </div>
            </div>
        )}
    </>
);

export default CreditNoteHeaderCards;
