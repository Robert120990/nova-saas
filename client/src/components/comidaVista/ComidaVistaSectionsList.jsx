import { Plus, ArrowUp, ArrowDown, Edit3, Trash2, UtensilsCrossed, Pin } from 'lucide-react';
import { getComidaColor } from './comidaVistaColors';

const ComidaVistaSectionsList = ({
    sections = [],
    selectedSectionId,
    onSelectSection,
    onNewSection,
    onEditSection,
    onDeleteSection,
    onToggleSectionActive,
    onToggleSectionPin,
    onMoveSection
}) => {
    const safeSections = Array.isArray(sections) ? sections : [];

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                <div>
                    <h3 className="text-sm font-black text-slate-900">Secciones del Menú</h3>
                    <p className="text-[10px] font-medium text-slate-500">Agrupa tus platillos por tiempo o tipo</p>
                </div>
                <button
                    type="button"
                    onClick={onNewSection}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 shrink-0"
                >
                    <Plus size={14} />
                    <span>Nueva Sección</span>
                </button>
            </div>

            <div className="p-2.5 space-y-2 max-h-[540px] overflow-y-auto custom-scrollbar">
                {safeSections.length === 0 ? (
                    <div className="py-10 px-4 text-center text-slate-400">
                        <UtensilsCrossed size={28} className="mx-auto mb-2 opacity-40" />
                        <p className="text-xs font-bold text-slate-600">Sin secciones configuradas</p>
                        <p className="text-[11px] mt-1">Crea una sección como Desayunos, Almuerzos o Bebidas para empezar.</p>
                    </div>
                ) : (
                    safeSections.map((sec, idx) => {
                        const isSelected = String(sec.id) === String(selectedSectionId);
                        const colorCfg = getComidaColor(sec.color);
                        const itemsCount = Array.isArray(sec.items) ? sec.items.length : 0;

                        return (
                            <div
                                key={sec.id}
                                onClick={() => onSelectSection?.(sec.id)}
                                className={`group rounded-xl border p-3 cursor-pointer transition-all ${
                                    isSelected
                                        ? 'border-indigo-500 bg-indigo-50/50 ring-1 ring-indigo-500/30 shadow-xs'
                                        : sec.is_pinned
                                            ? 'border-amber-300 bg-amber-50/35 hover:border-amber-400'
                                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                } ${!sec.is_active ? 'opacity-65' : ''}`}
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${colorCfg.dot}`} />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <p className="text-xs font-black text-slate-900 truncate">{sec.name}</p>
                                                {sec.is_pinned && (
                                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-black shrink-0">
                                                        <Pin size={9} className="fill-amber-500 text-amber-700" />
                                                        Fijado POS
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                                <span className="text-[10px] font-bold text-slate-500">
                                                    {itemsCount} {itemsCount === 1 ? 'ítem' : 'ítems'}
                                                </span>
                                                <span className="text-[10px] text-slate-300">•</span>
                                                <span className="text-[10px] font-semibold text-slate-500 truncate">
                                                    {sec.branch_name || 'Todas las sucursales'}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onToggleSectionActive?.(sec);
                                        }}
                                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase border shrink-0 transition-colors ${
                                            sec.is_active
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                                : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                                        }`}
                                        title={sec.is_active ? 'Ocultar sección en POS' : 'Activar sección en POS'}
                                    >
                                        {sec.is_active ? 'Activa' : 'Inactiva'}
                                    </button>
                                </div>

                                <div
                                    className="flex items-center justify-end gap-1 mt-2 pt-2 border-t border-slate-100"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <button
                                        type="button"
                                        onClick={() => onToggleSectionPin?.(sec)}
                                        className={`p-1 rounded-lg transition-colors border ${
                                            sec.is_pinned
                                                ? 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200/70'
                                                : 'border-transparent text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                                        }`}
                                        title={sec.is_pinned ? 'Menú fijado en POS (clic para desfijar)' : 'Fijar menú en POS (Alt+M / F4)'}
                                    >
                                        <Pin size={13} className={sec.is_pinned ? 'fill-amber-500 text-amber-700' : ''} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => onMoveSection?.(sec, -1)}
                                        className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30 transition-colors"
                                        title="Subir sección"
                                    >
                                        <ArrowUp size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={idx === safeSections.length - 1}
                                        onClick={() => onMoveSection?.(sec, 1)}
                                        className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30 transition-colors"
                                        title="Bajar sección"
                                    >
                                        <ArrowDown size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onEditSection?.(sec)}
                                        className="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                                        title="Editar sección"
                                    >
                                        <Edit3 size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onDeleteSection?.(sec)}
                                        className="p-1 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                        title="Eliminar sección"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
};

export default ComidaVistaSectionsList;
