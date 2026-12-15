import { RotateCcw } from 'lucide-react';
import Money, { MoneyInput } from '../ui/Money';
import { DeltaBadge, ModifyDetectionBanner } from './ModifyDetectionBanner';

const round2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;

const CreditNoteItemsSection = ({
    mode = 'credit_note',
    effectiveDocType = '05',
    items,
    totals,
    modifyAnalysis = null,
    creditSummary,
    exceedsRemaining,
    applyRetencion,
    applyPercepcion,
    onToggleRetencion,
    onTogglePercepcion,
    returnToInventory,
    onToggleReturnToInventory,
    deductFromInventory = false,
    onToggleDeductFromInventory,
    onRestoreAll,
    onToggleItem,
    onQtyChange,
    onQtyBlur,
    onPriceChange,
    onPriceBlur
}) => {
    const isModify = mode === 'modify';
    const isDebit = effectiveDocType === '06';
    const safeItems = Array.isArray(items) ? items : [];
    const displayTotals = isModify ? (modifyAnalysis?.adjustmentTotals || totals) : totals;
    const itemDeltas = modifyAnalysis?.itemDeltas || {};
    const canMoveInventoryInModify = !isModify || Boolean(modifyAnalysis?.hasQtyChange);

    const calcSub = (item) => {
        if (!item.included) return 0;
        const gross = (parseFloat(item.precio) || 0) * (parseFloat(item.cantidad) || 0);
        const rawDisc = (isModify && (parseFloat(item.cantidad) || 0) >= item.originalQty)
            ? round2((item.unitDiscount || 0) * item.originalQty)
            : (parseFloat(item.descuento) || 0);
        const disc = Math.min(Math.max(0, rawDisc), round2(gross));
        return Math.max(0, gross - disc);
    };

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase text-slate-500">
                    {isModify ? 'Editar Cantidades o Precios del Documento' : 'Ítems a Acreditar (Total o Parcial)'}
                </span>
                <button
                    type="button"
                    onClick={onRestoreAll}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 font-bold text-[11px] border border-violet-200 transition-colors"
                >
                    <RotateCcw size={12} /> {isModify ? 'Restaurar valores originales' : 'NC Total (Restaurar todo)'}
                </button>
            </div>

            {/* Vista móvil (tarjetas táctiles < 640px) */}
            <div className="block sm:hidden space-y-2.5">
                {safeItems.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                        El documento no contiene ítems editables.
                    </div>
                ) : safeItems.map((item, idx) => (
                    <div
                        key={item.key}
                        className={`p-3 rounded-2xl border space-y-2.5 transition-opacity ${
                            item.included ? 'bg-white border-slate-200' : 'bg-slate-50/70 border-slate-200/60 opacity-60'
                        }`}
                    >
                        <div className="flex items-start justify-between gap-2.5">
                            <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={item.included}
                                    onChange={() => onToggleItem(idx)}
                                    className="w-5 h-5 mt-0.5 rounded text-violet-600 focus:ring-violet-500 shrink-0"
                                />
                                <div className="min-w-0">
                                    <p className="font-bold text-slate-800 text-xs leading-snug break-words">{item.nombre}</p>
                                    <span className="text-[10px] text-slate-400 font-mono block">
                                        {item.codigo || 'SIN-COD'} • Orig: {item.originalQty} x <Money value={item.originalPrice} />
                                        {item.exento ? ' • EXENTO' : ''}
                                    </span>
                                    {isModify && <div className="mt-1"><DeltaBadge delta={itemDeltas[item.key] || 0} /></div>}
                                </div>
                            </label>
                            <div className="text-right shrink-0">
                                <span className="block text-[9.5px] font-bold uppercase text-slate-400">Subtotal</span>
                                <Money value={calcSub(item)} className="font-black text-slate-900 text-xs" />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    {isModify ? `Cant. (orig ${item.originalQty})` : `Cant. (máx ${item.originalQty})`}
                                </label>
                                <input
                                    type="number"
                                    inputMode="decimal"
                                    min={isModify ? '0' : '0.0001'}
                                    max={isModify ? undefined : item.originalQty}
                                    step="any"
                                    disabled={!item.included}
                                    value={item.cantidad}
                                    onChange={(e) => onQtyChange(idx, e.target.value)}
                                    onBlur={() => onQtyBlur?.(idx)}
                                    onWheel={(e) => e.currentTarget.blur()}
                                    className="w-full min-h-[38px] px-2.5 py-1.5 text-right border border-slate-200 rounded-xl text-[13px] font-bold bg-white disabled:bg-slate-100"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                    Precio Unit.
                                </label>
                                <MoneyInput
                                    inputMode="decimal"
                                    min="0"
                                    max={isModify ? undefined : item.originalPrice}
                                    step="0.01"
                                    disabled={!item.included}
                                    value={item.precio}
                                    onChange={(e) => onPriceChange(idx, e.target.value)}
                                    onBlur={() => onPriceBlur?.(idx)}
                                    className="w-full min-h-[38px] px-2.5 py-1.5 text-right border border-slate-200 rounded-xl text-[13px] font-bold bg-white disabled:bg-slate-100"
                                />
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* Vista escritorio (>= 640px) */}
            <div className="hidden sm:block overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                        <tr>
                            <th className="py-2 px-2.5 w-8 text-center">Inc.</th>
                            <th className="py-2 px-2.5">Descripción</th>
                            <th className="py-2 px-2.5 w-24 text-right">{isModify ? 'Cantidad' : 'Cant. (Máx)'}</th>
                            <th className="py-2 px-2.5 w-28 text-right">Precio Unit.</th>
                            <th className="py-2 px-2.5 w-24 text-right">Subtotal</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {safeItems.length === 0 ? (
                            <tr>
                                <td colSpan={5} className="py-6 text-center text-xs text-slate-400">
                                    El documento no contiene ítems editables.
                                </td>
                            </tr>
                        ) : safeItems.map((item, idx) => (
                            <tr key={item.key} className={item.included ? 'bg-white' : 'bg-slate-50/60 opacity-55'}>
                                <td className="py-2 px-2.5 text-center">
                                    <input
                                        type="checkbox"
                                        checked={item.included}
                                        onChange={() => onToggleItem(idx)}
                                        className="w-4 h-4 rounded text-violet-600 focus:ring-violet-500"
                                    />
                                </td>
                                <td className="py-2 px-2.5">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="font-bold text-slate-800 leading-tight">{item.nombre}</p>
                                        {isModify && <DeltaBadge delta={itemDeltas[item.key] || 0} />}
                                    </div>
                                    <span className="text-[10px] text-slate-400 font-mono">
                                        {item.codigo || 'SIN-COD'} • Orig: {item.originalQty} x <Money value={item.originalPrice} />
                                        {item.exento ? ' • EXENTO' : ''}
                                    </span>
                                </td>
                                <td className="py-2 px-2.5 text-right">
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        min={isModify ? '0' : '0.0001'}
                                        max={isModify ? undefined : item.originalQty}
                                        step="any"
                                        disabled={!item.included}
                                        value={item.cantidad}
                                        onChange={(e) => onQtyChange(idx, e.target.value)}
                                        onBlur={() => onQtyBlur?.(idx)}
                                        onWheel={(e) => e.currentTarget.blur()}
                                        className="w-20 px-2 py-1 text-right border border-slate-200 rounded-lg text-[12px] font-bold bg-white disabled:bg-slate-100"
                                    />
                                </td>
                                <td className="py-2 px-2.5 text-right">
                                    <MoneyInput
                                        inputMode="decimal"
                                        min="0"
                                        max={isModify ? undefined : item.originalPrice}
                                        step="0.01"
                                        disabled={!item.included}
                                        value={item.precio}
                                        onChange={(e) => onPriceChange(idx, e.target.value)}
                                        onBlur={() => onPriceBlur?.(idx)}
                                        className="w-24 px-2 py-1 text-right border border-slate-200 rounded-lg text-[12px] font-bold bg-white disabled:bg-slate-100"
                                    />
                                </td>
                                <td className="py-2 px-2.5 text-right font-bold text-slate-800">
                                    <Money value={calcSub(item)} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {isModify && <ModifyDetectionBanner analysis={modifyAnalysis} />}

            {(displayTotals.canApplyRetencion || displayTotals.canApplyPercepcion) && (
                <div className="flex flex-wrap gap-4 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200">
                    {displayTotals.canApplyRetencion && (
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                            <input type="checkbox" checked={applyRetencion} onChange={(e) => onToggleRetencion(e.target.checked)} className="rounded text-violet-600" />
                            Aplicar Retención IVA 1%
                        </label>
                    )}
                    {displayTotals.canApplyPercepcion && (
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                            <input type="checkbox" checked={applyPercepcion} onChange={(e) => onTogglePercepcion(e.target.checked)} className="rounded text-violet-600" />
                            Aplicar Percepción IVA 1%
                        </label>
                    )}
                </div>
            )}

            {effectiveDocType === '05' && canMoveInventoryInModify && (
                <label className="flex items-start gap-2.5 p-3 bg-indigo-50/60 hover:bg-indigo-50 rounded-xl border border-indigo-200/80 cursor-pointer transition-colors">
                    <input
                        type="checkbox"
                        checked={Boolean(returnToInventory)}
                        onChange={(e) => onToggleReturnToInventory?.(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 shrink-0"
                    />
                    <div className="min-w-0">
                        <span className="block text-xs font-bold text-indigo-950">Reingresar mercadería al inventario (Devolución física)</span>
                        <span className="block text-[10.5px] font-medium text-indigo-800/80 leading-snug">
                            Active solo si el cliente devuelve el producto físicamente a bodega; déjelo desmarcado en ajustes de precio o correcciones administrativas.
                        </span>
                    </div>
                </label>
            )}

            {isDebit && canMoveInventoryInModify && (
                <label className="flex items-start gap-2.5 p-3 bg-amber-50/70 hover:bg-amber-50 rounded-xl border border-amber-200/80 cursor-pointer transition-colors">
                    <input
                        type="checkbox"
                        checked={Boolean(deductFromInventory)}
                        onChange={(e) => onToggleDeductFromInventory?.(e.target.checked)}
                        className="w-4 h-4 mt-0.5 rounded text-amber-600 focus:ring-amber-500 shrink-0"
                    />
                    <div className="min-w-0">
                        <span className="block text-xs font-bold text-amber-950">Descontar mercadería adicional del inventario (Despacho físico)</span>
                        <span className="block text-[10.5px] font-medium text-amber-800/90 leading-snug">
                            Active solo si entrega unidades físicas adicionales; déjelo desmarcado si es un ajuste de precio o recargo financiero.
                        </span>
                    </div>
                </label>
            )}

            <div className="p-3.5 bg-slate-900 text-white rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 text-[11px]">
                    <div><span className="text-slate-400">Gravado: </span><Money value={displayTotals.gravadoNeto} className="font-bold" /></div>
                    <div><span className="text-slate-400">IVA: </span><Money value={displayTotals.iva} className="font-bold" /></div>
                    {displayTotals.exento > 0 && <div><span className="text-slate-400">Exento: </span><Money value={displayTotals.exento} className="font-bold" /></div>}
                    {(displayTotals.fovial + displayTotals.cotrans) > 0 && (
                        <div><span className="text-slate-400">Fov/Cot: </span><Money value={displayTotals.fovial + displayTotals.cotrans} className="font-bold" /></div>
                    )}
                    {displayTotals.retencion > 0 && (
                        <div><span className="text-amber-300">Ret 1%: </span><Money value={-displayTotals.retencion} className="font-bold text-amber-300" /></div>
                    )}
                    {displayTotals.percepcion > 0 && (
                        <div><span className="text-sky-300">Perc 1%: </span><Money value={displayTotals.percepcion} className="font-bold text-sky-300" /></div>
                    )}
                </div>
                <div className="border-t border-white/10 pt-2.5 sm:border-t-0 sm:pt-0 flex items-center justify-between sm:block sm:text-right shrink-0">
                    <span className="block text-[10px] font-bold uppercase text-slate-400">
                        {isDebit ? 'Total Nota de Débito (DTE-06)' : 'Total Nota de Crédito (DTE-05)'}
                    </span>
                    <div>
                        <Money
                            value={displayTotals.total}
                            className={`text-lg sm:text-xl font-black ${
                                exceedsRemaining && !isDebit
                                    ? 'text-rose-400'
                                    : isDebit
                                        ? 'text-amber-400'
                                        : 'text-emerald-400'
                            }`}
                        />
                        {exceedsRemaining && !isDebit && (
                            <span className="block text-[10px] text-rose-300 font-bold">
                                Supera disponible (<Money value={creditSummary.remaining} />)
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
};

export default CreditNoteItemsSection;
