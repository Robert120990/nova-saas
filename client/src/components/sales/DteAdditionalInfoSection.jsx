import { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, Truck, FilePlus } from 'lucide-react';

const QUICK_FIELDS = [
    { campo: 'OrdenCompra', etiqueta: 'Orden de Compra' },
    { campo: 'Referencia', etiqueta: 'Referencia Interna' },
    { campo: 'Proyecto', etiqueta: 'Proyecto / Sucursal' },
    { campo: 'NotaAdicional', etiqueta: 'Nota Adicional' }
];

const ACCENT_RING = {
    indigo: 'focus:ring-indigo-500/20 focus:border-indigo-400',
    violet: 'focus:ring-violet-500/20 focus:border-violet-400',
    amber: 'focus:ring-amber-500/20 focus:border-amber-400'
};

const DteAdditionalInfoSection = ({
    observaciones = '',
    onObservacionesChange,
    observacionesLabel = 'Motivo / Observaciones del DTE',
    observacionesPlaceholder = 'Ej: Detalle adicional, referencia de pedido, motivo de ajuste...',
    vehiclePlate = '',
    onVehiclePlateChange,
    transporterName = '',
    onTransporterNameChange,
    apendice = [],
    onApendiceChange,
    accentColor = 'indigo'
}) => {
    const safeApendice = Array.isArray(apendice) ? apendice : [];
    const filledExtrasCount =
        (String(vehiclePlate || '').trim() ? 1 : 0) +
        (String(transporterName || '').trim() ? 1 : 0) +
        safeApendice.filter((a) => String(a?.valor || '').trim()).length;

    const [expanded, setExpanded] = useState(filledExtrasCount > 0);
    const ringCls = ACCENT_RING[accentColor] || ACCENT_RING.indigo;

    const handleAddField = (preset = null) => {
        if (safeApendice.length >= 8) return;
        const nextIdx = safeApendice.length + 1;
        onApendiceChange?.([
            ...safeApendice,
            preset
                ? { campo: preset.campo, etiqueta: preset.etiqueta, valor: '' }
                : { campo: `Dato${nextIdx}`, etiqueta: `Dato adicional ${nextIdx}`, valor: '' }
        ]);
        setExpanded(true);
    };

    const handleUpdateField = (idx, key, val) => {
        onApendiceChange?.(
            safeApendice.map((row, i) => {
                if (i !== idx) return row;
                const updated = { ...row, [key]: val };
                if (key === 'etiqueta' && (!row.campo || row.campo.startsWith('Dato'))) {
                    const slug = String(val || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
                    if (slug.length >= 2) updated.campo = slug;
                }
                return updated;
            })
        );
    };

    const handleRemoveField = (idx) => {
        onApendiceChange?.(safeApendice.filter((_, i) => i !== idx));
    };

    return (
        <div className="space-y-2.5">
            <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-bold text-slate-500 uppercase">
                        {observacionesLabel}
                    </label>
                    <span className="text-[10px] font-semibold text-slate-400">
                        {(observaciones || '').length}/500
                    </span>
                </div>
                <textarea
                    rows={2}
                    maxLength={500}
                    value={observaciones || ''}
                    onChange={(e) => onObservacionesChange?.(e.target.value)}
                    placeholder={observacionesPlaceholder}
                    className={`w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:ring-2 transition-all resize-y ${ringCls}`}
                />
            </div>

            <div className="border border-slate-200/90 rounded-2xl bg-slate-50/70 overflow-hidden">
                <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition-colors"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <FilePlus size={14} className="text-indigo-600 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-700 truncate">
                            Agregar información adicional al DTE (Placa, Motorista, Apéndice)
                        </span>
                        {filledExtrasCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[9.5px] font-black shrink-0">
                                {filledExtrasCount}
                            </span>
                        )}
                    </div>
                    {expanded ? <ChevronUp size={15} className="text-slate-400 shrink-0" /> : <ChevronDown size={15} className="text-slate-400 shrink-0" />}
                </button>

                {expanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200/80 space-y-3 bg-white/70">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                                <label className="flex items-center gap-1 text-[10.5px] font-bold text-slate-500 uppercase mb-1">
                                    <Truck size={11} /> Placa de Vehículo (opcional)
                                </label>
                                <input
                                    type="text"
                                    maxLength={20}
                                    value={vehiclePlate || ''}
                                    onChange={(e) => onVehiclePlateChange?.(e.target.value)}
                                    placeholder="Ej: P123-456"
                                    className={`w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:ring-2 ${ringCls}`}
                                />
                            </div>
                            <div>
                                <label className="block text-[10.5px] font-bold text-slate-500 uppercase mb-1">
                                    Motorista / Transporte (opcional)
                                </label>
                                <input
                                    type="text"
                                    maxLength={100}
                                    value={transporterName || ''}
                                    onChange={(e) => onTransporterNameChange?.(e.target.value)}
                                    placeholder="Nombre de quien entrega/retira"
                                    className={`w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:ring-2 ${ringCls}`}
                                />
                            </div>
                        </div>

                        <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[10.5px] font-bold text-slate-500 uppercase">
                                    Campos en Apéndice DTE ({safeApendice.length}/8)
                                </span>
                                <div className="flex flex-wrap items-center gap-1">
                                    {QUICK_FIELDS.map((preset) => (
                                        <button
                                            key={preset.campo}
                                            type="button"
                                            disabled={safeApendice.length >= 8}
                                            onClick={() => handleAddField(preset)}
                                            className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold border border-indigo-200/70 disabled:opacity-40 transition-colors"
                                        >
                                            + {preset.etiqueta}
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        disabled={safeApendice.length >= 8}
                                        onClick={() => handleAddField(null)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold disabled:opacity-40 transition-colors"
                                    >
                                        <Plus size={11} /> Libre
                                    </button>
                                </div>
                            </div>

                            {safeApendice.map((row, idx) => (
                                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2 bg-white rounded-xl border border-slate-200/90 items-center">
                                    <input
                                        type="text"
                                        maxLength={50}
                                        value={row.etiqueta || ''}
                                        onChange={(e) => handleUpdateField(idx, 'etiqueta', e.target.value)}
                                        placeholder="Etiqueta (ej. Orden Compra)"
                                        className={`sm:col-span-5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-semibold outline-none focus:ring-2 ${ringCls}`}
                                    />
                                    <input
                                        type="text"
                                        maxLength={150}
                                        value={row.valor || ''}
                                        onChange={(e) => handleUpdateField(idx, 'valor', e.target.value)}
                                        placeholder="Valor / dato a mostrar en DTE y PDF"
                                        className={`sm:col-span-6 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[12px] font-medium outline-none focus:ring-2 ${ringCls}`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => handleRemoveField(idx)}
                                        title="Quitar campo"
                                        className="sm:col-span-1 justify-self-end p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default DteAdditionalInfoSection;
