import { useState, useMemo } from 'react';
import {
    Plus,
    FolderDown,
    Search,
    ArrowUp,
    ArrowDown,
    Edit3,
    Trash2,
    UtensilsCrossed,
    Zap,
    Eye,
    EyeOff
} from 'lucide-react';
import Money from '../ui/Money';
import { getComidaColor } from './comidaVistaColors';

const ComidaVistaItemsPanel = ({
    section,
    onOpenAddItems,
    onOpenImportCategory,
    onEditItem,
    onDeleteItem,
    onToggleItemActive,
    onMoveItem
}) => {
    const [search, setSearch] = useState('');

    const items = useMemo(() => {
        const raw = Array.isArray(section?.items) ? section.items : [];
        const term = search.trim().toLowerCase();
        if (!term) return raw;
        return raw.filter((it) => {
            const name = (it.display_name || it.nombre || '').toLowerCase();
            const realName = (it.nombre || '').toLowerCase();
            const code = (it.codigo || '').toLowerCase();
            return name.includes(term) || realName.includes(term) || code.includes(term);
        });
    }, [section?.items, search]);

    if (!section) {
        return (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-10 text-center text-slate-400 flex flex-col items-center justify-center min-h-[360px]">
                <UtensilsCrossed size={36} className="mb-3 opacity-30" />
                <p className="text-sm font-black text-slate-600">Selecciona o crea una sección</p>
                <p className="text-xs mt-1 max-w-sm">
                    Cada sección agrupa los platillos o combos visibles en el panel rápido del POS.
                </p>
            </div>
        );
    }

    const sectionColor = getComidaColor(section.color);
    const totalCount = Array.isArray(section.items) ? section.items.length : 0;

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${sectionColor.dot}`} />
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-black text-slate-900 truncate">{section.name}</h3>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700">
                                {totalCount} {totalCount === 1 ? 'ítem' : 'ítems'}
                            </span>
                        </div>
                        <p className="text-[10px] font-medium text-slate-500">
                            Orden de aparición y disponibilidad en el menú del POS
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onOpenImportCategory}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition-all active:scale-95"
                    >
                        <FolderDown size={14} />
                        <span>Importar Categoría</span>
                    </button>
                    <button
                        type="button"
                        onClick={onOpenAddItems}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95"
                    >
                        <Plus size={14} />
                        <span>Agregar Productos / Combos</span>
                    </button>
                </div>
            </div>

            <div className="px-4 py-2.5 border-b border-slate-100 bg-white">
                <div className="relative max-w-md">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Filtrar ítems en esta sección por código o nombre..."
                        className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-indigo-400 transition-all"
                    />
                </div>
            </div>

            <div className="p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[520px] overflow-y-auto custom-scrollbar">
                {items.length === 0 ? (
                    <div className="col-span-full py-12 text-center text-slate-400">
                        <UtensilsCrossed size={30} className="mx-auto mb-2 opacity-30" />
                        <p className="text-xs font-bold text-slate-600">
                            {search ? 'No hay coincidencias con tu búsqueda' : 'Esta sección aún no tiene productos'}
                        </p>
                        {!search && (
                            <p className="text-[11px] mt-1">
                                Usa &quot;Agregar Productos / Combos&quot; o &quot;Importar Categoría&quot; para poblarla rápido.
                            </p>
                        )}
                    </div>
                ) : (
                    items.map((item, idx) => {
                        const colorCfg = getComidaColor(item.color || section.color);
                        const titleText = item.display_name || item.nombre;
                        const hasCustomAlias = Boolean(item.display_name && item.display_name !== item.nombre);

                        return (
                            <div
                                key={item.id}
                                className={`relative rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs transition-all hover:border-slate-300 ${
                                    !item.is_active || !item.source_active ? 'opacity-60 bg-slate-50/50' : ''
                                }`}
                            >
                                <div className={`h-1.5 w-full ${colorCfg.topBar}`} />
                                <div className="p-3 flex flex-col gap-2">
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                                <span className="px-1.5 py-0.5 bg-slate-900 text-white rounded text-[10px] font-mono font-bold">
                                                    {item.codigo || 'S/C'}
                                                </span>
                                                {item.is_combo && (
                                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black uppercase inline-flex items-center gap-0.5">
                                                        <Zap size={9} /> Combo
                                                    </span>
                                                )}
                                                {!item.source_active && (
                                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-black uppercase">
                                                        Catálogo Inactivo
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs font-black text-slate-900 leading-snug line-clamp-2">
                                                {titleText}
                                            </p>
                                            {hasCustomAlias && (
                                                <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                                    Original: {item.nombre}
                                                </p>
                                            )}
                                        </div>

                                        <div className="text-right shrink-0">
                                            <Money
                                                value={item.precio_unitario || 0}
                                                className="text-sm font-black text-indigo-700"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => onToggleItemActive?.(item)}
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                                                item.is_active
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                                    : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                                            }`}
                                            title={item.is_active ? 'Visible en POS (clic para pausar)' : 'Oculto/Agotado en POS'}
                                        >
                                            {item.is_active ? <Eye size={11} /> : <EyeOff size={11} />}
                                            <span>{item.is_active ? 'Disponible' : 'Pausado'}</span>
                                        </button>

                                        <div className="flex items-center gap-1">
                                            {!search && (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={idx === 0}
                                                        onClick={() => onMoveItem?.(item, -1)}
                                                        className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30"
                                                        title="Mover antes"
                                                    >
                                                        <ArrowUp size={13} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={idx === items.length - 1}
                                                        onClick={() => onMoveItem?.(item, 1)}
                                                        className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30"
                                                        title="Mover después"
                                                    >
                                                        <ArrowDown size={13} />
                                                    </button>
                                                </>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => onEditItem?.(item)}
                                                className="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                                                title="Editar etiqueta o color"
                                            >
                                                <Edit3 size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeleteItem?.(item)}
                                                className="p-1 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                                                title="Quitar del menú"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
};

export default ComidaVistaItemsPanel;
