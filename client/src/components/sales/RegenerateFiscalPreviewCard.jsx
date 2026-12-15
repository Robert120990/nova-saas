import { AlertCircle, UserCheck, ArrowRight, Info } from 'lucide-react';
import Money from '../ui/Money';

const RegenerateFiscalPreviewCard = ({
    loadingPreview,
    preview,
    useCurrentCustomerState,
    onChangeUseCurrentCustomerState,
    stripIvaOnExempt,
    onChangeStripIvaOnExempt,
    addIvaFromExempt,
    onChangeAddIvaFromExempt
}) => {
    const fiscalDiffs = Array.isArray(preview?.fiscal_diffs) ? preview.fiscal_diffs : [];
    const receptorDiffs = Array.isArray(preview?.receptor_diffs) ? preview.receptor_diffs : [];
    const warnings = Array.isArray(preview?.warnings) ? preview.warnings : [];

    return (
        <>
            {loadingPreview ? (
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-500 animate-pulse text-center">
                    Verificando estado fiscal actual del cliente...
                </div>
            ) : preview?.has_customer && preview?.fiscal_recalc_supported && (
                <div className={`p-3.5 rounded-2xl border space-y-3 ${preview.has_fiscal_changes ? 'bg-indigo-50/50 border-indigo-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <UserCheck size={16} className="text-indigo-600 shrink-0" />
                            <div>
                                <p className="text-xs font-black uppercase text-slate-800">Estado Actual del Cliente</p>
                                <p className="text-[11px] text-slate-600">
                                    {preview.customer_current?.nombre} — <strong className="text-indigo-700 uppercase">{preview.customer_current?.condicion_label}</strong>
                                    {preview.customer_current?.exento_iva ? ' • Exento IVA' : ''}
                                </p>
                            </div>
                        </div>
                        {preview.has_fiscal_changes && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-300 self-start sm:self-auto">
                                Cambio Fiscal Detectado
                            </span>
                        )}
                    </div>

                    {preview.has_fiscal_changes ? (
                        <div className="space-y-2.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => onChangeUseCurrentCustomerState(false)}
                                    className={`p-2.5 rounded-xl border text-left transition-all ${!useCurrentCustomerState ? 'bg-white border-indigo-600 ring-2 ring-indigo-500/20' : 'bg-white/70 border-slate-200 hover:bg-white'}`}
                                >
                                    <p className="text-xs font-black text-slate-800">Conservar estado original</p>
                                    <p className="text-[10px] text-slate-500 mt-0.5">Mantiene montos, exención y retenciones exactos de la venta original.</p>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onChangeUseCurrentCustomerState(true)}
                                    className={`p-2.5 rounded-xl border text-left transition-all ${useCurrentCustomerState ? 'bg-white border-indigo-600 ring-2 ring-indigo-500/20' : 'bg-white/70 border-slate-200 hover:bg-white'}`}
                                >
                                    <p className="text-xs font-black text-indigo-800">Aplicar estado actual del cliente</p>
                                    <p className="text-[10px] text-slate-500 mt-0.5">Recalcula gravado, exento, IVA, retención/percepción y total del DTE.</p>
                                </button>
                            </div>

                            {useCurrentCustomerState && (
                                <div className="space-y-2 pt-1">
                                    {preview.options_applicable?.can_strip_iva_on_exempt && (
                                        <label className="flex items-center gap-2 text-xs text-slate-700 bg-white px-3 py-2 rounded-xl border border-slate-200 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={stripIvaOnExempt}
                                                onChange={(e) => onChangeStripIvaOnExempt(e.target.checked)}
                                                className="rounded border-slate-300 text-indigo-600"
                                            />
                                            <span>Descontar 13% de IVA del precio unitario al convertir a Exento</span>
                                        </label>
                                    )}
                                    {preview.options_applicable?.can_add_iva_from_exempt && (
                                        <label className="flex items-center gap-2 text-xs text-slate-700 bg-white px-3 py-2 rounded-xl border border-slate-200 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={addIvaFromExempt}
                                                onChange={(e) => onChangeAddIvaFromExempt(e.target.checked)}
                                                className="rounded border-slate-300 text-indigo-600"
                                            />
                                            <span>Sumar 13% de IVA sobre el precio exento original</span>
                                        </label>
                                    )}

                                    <div className="overflow-x-auto bg-white rounded-xl border border-indigo-200">
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-indigo-50 text-[10px] font-black uppercase text-indigo-900 border-b border-indigo-100">
                                                <tr>
                                                    <th className="px-3 py-1.5">Concepto</th>
                                                    <th className="px-3 py-1.5 text-right">Original</th>
                                                    <th className="px-3 py-1.5 text-right">Con Estado Actual</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {fiscalDiffs.map((d) => (
                                                    <tr key={d.field}>
                                                        <td className="px-3 py-1.5 font-semibold text-slate-700">{d.label}</td>
                                                        <td className="px-3 py-1.5 text-right font-mono text-slate-500"><Money value={d.before} /></td>
                                                        <td className="px-3 py-1.5 text-right font-mono font-bold text-indigo-700 flex items-center justify-end gap-1">
                                                            <ArrowRight size={11} className="text-indigo-400" />
                                                            <Money value={d.after} />
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                            <Info size={13} className="text-slate-400 shrink-0" />
                            <span>Sin diferencias fiscales (IVA / Exento / Retención) respecto a la venta original. Los datos de identificación del receptor se toman del registro vigente.</span>
                        </p>
                    )}

                    {receptorDiffs.length > 0 && (
                        <div className="bg-white rounded-xl border border-slate-200 p-2.5 space-y-1 text-[11px]">
                            <p className="font-bold text-slate-700 uppercase text-[10px]">Datos de identificación actualizados del receptor:</p>
                            {receptorDiffs.map((rd) => (
                                <div key={rd.field} className="flex flex-wrap items-center gap-1 text-slate-600">
                                    <strong className="text-slate-800">{rd.label}:</strong>
                                    <span className="line-through text-slate-400">{rd.before}</span>
                                    <ArrowRight size={11} className="text-indigo-500" />
                                    <strong className="text-indigo-700">{rd.after}</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {useCurrentCustomerState && warnings.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-1">
                    {warnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                            <AlertCircle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>{w}</span>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
};

export default RegenerateFiscalPreviewCard;
