import { X, Fuel, Gauge, Hash } from 'lucide-react';
import Money from '../../ui/Money';
import { formatDateDMY } from '../../../utils/dateUtils';
import { getGradeStyle, fmtGal } from './fusionGradeUtils';

export default function FusionTransactionDetailModal({ isOpen, onClose, transaction }) {
    if (!isOpen || !transaction) return null;

    const gradeName = transaction.gradeName || transaction.gradeId || 'Sin identificar';
    const gradeStyle = getGradeStyle(gradeName);

    const rows = [
        { label: 'Sale ID', value: `#${transaction.saleId || '-'}` },
        { label: 'Fecha Finalización', value: formatDateDMY(transaction.endDateIso || transaction.endDate) || '-' },
        { label: 'Hora Finalización', value: transaction.endTimeFormatted || transaction.endTime || '-' },
        { label: 'Bomba (Pump ID)', value: transaction.pumpId || '-' },
        { label: 'Manguera (Hose ID)', value: transaction.hoseId || '-' },
        { label: 'Código de Grado', value: transaction.gradeId || '-' },
        { label: 'Volumen', value: `${fmtGal(transaction.volume)} Gal` },
        { label: 'Volumen TC', value: `${fmtGal(transaction.volumeTC)} Gal` },
        { label: 'Lectura Inicial', value: `${fmtGal(transaction.initialVolume)} Gal` },
        { label: 'Lectura Inicial TC', value: `${fmtGal(transaction.initialVolumeTC)} Gal` },
        { label: 'Lectura Final', value: `${fmtGal(transaction.finalVolume)} Gal` },
        { label: 'Lectura Final TC', value: `${fmtGal(transaction.finalVolumeTC)} Gal` },
        { label: 'Temperatura', value: transaction.temperature !== null && transaction.temperature !== undefined ? `${transaction.temperature} °` : '-' },
        { label: 'Tipo de Venta', value: transaction.saleType || '-' },
        { label: 'Tipo de Pago', value: transaction.paymentType || '-' },
        { label: 'ID Mercado Pago', value: transaction.mercadoPagoId || '-' }
    ];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-black/45 backdrop-blur-xs" onClick={onClose} />
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center">
                            <Fuel size={18} />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                Detalle de Transacción #{transaction.saleId}
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                Bomba {transaction.pumpId} • Manguera {transaction.hoseId}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">Monto Total</span>
                            <div className="text-xl font-black text-slate-900 mt-0.5">
                                <Money value={transaction.amount} />
                            </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">Volumen Despachado</span>
                            <div className="text-xl font-black text-indigo-700 mt-0.5 font-mono">
                                {fmtGal(transaction.volume)} <span className="text-xs font-bold">Gal</span>
                            </div>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                            <span className="block text-[10px] font-bold uppercase text-slate-500">Precio (PPU)</span>
                            <div className="text-xl font-black text-slate-900 mt-0.5">
                                <Money value={transaction.price} digits={3} />
                                <span className="text-[11px] font-bold text-slate-500 ml-1">/Gal</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${gradeStyle.badge}`}>
                            <Gauge size={13} />
                            {gradeName}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600">
                            <Hash size={12} />
                            Delta Totalizador: {fmtGal((parseFloat(transaction.finalVolume) || 0) - (parseFloat(transaction.initialVolume) || 0))} Gal
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {rows.map((item) => (
                            <div key={item.label} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-100 bg-slate-50/50 text-xs">
                                <span className="font-bold text-slate-500 uppercase text-[10px]">{item.label}</span>
                                <span className="font-semibold text-slate-800 font-mono text-right">{item.value}</span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors"
                    >
                        Cerrar
                    </button>
                </div>
            </div>
        </div>
    );
}
