import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import {
    UtensilsCrossed,
    Search,
    X,
    Plus,
    Minus,
    Zap,
    ShoppingBag,
    Loader2,
    Trash2,
    Pin
} from 'lucide-react';
import { toast } from 'sonner';
import Money from '../ui/Money';
import { getComidaColor } from '../comidaVista/comidaVistaColors';

/**
 * PosComidaVistaModal Component
 * Menú rápido y visual de "Comida a la Vista" desplegable desde POS (F4 / Alt+M).
 * Permite seleccionar múltiples códigos/platillos con sus cantidades y jalarlos a la factura en un solo clic.
 */
const PosComidaVistaModal = ({
    isOpen,
    onClose,
    branchId,
    posId,
    onAddItems,
    getCustomerAgreedPrice,
    previewMode = false
}) => {
    const [activeSectionId, setActiveSectionId] = useState('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedQuantities, setSelectedQuantities] = useState({});
    const searchInputRef = useRef(null);
    const hasAppliedInitialPinRef = useRef(false);

    const { data, isLoading } = useQuery({
        queryKey: ['comida-vista-pos-menu', branchId || 'all', posId || 'all'],
        queryFn: async () => (await axios.get('/api/comida-vista/menu', {
            params: {
                branch_id: branchId || undefined,
                pos_id: posId || undefined
            }
        })).data,
        enabled: isOpen
    });

    const sections = useMemo(
        () => (Array.isArray(data?.sections) ? data.sections : []),
        [data]
    );

    const allItems = useMemo(() => {
        const list = [];
        for (const sec of sections) {
            const secItems = Array.isArray(sec.items) ? sec.items : [];
            for (const item of secItems) {
                list.push({
                    ...item,
                    section_name: sec.name,
                    section_color: sec.color
                });
            }
        }
        return list;
    }, [sections]);

    const itemById = useMemo(() => {
        const map = new Map();
        for (const it of allItems) {
            map.set(String(it.id), it);
        }
        return map;
    }, [allItems]);

    const getEffectivePrice = (item) => {
        if (!item.is_combo && typeof getCustomerAgreedPrice === 'function') {
            const agreed = getCustomerAgreedPrice({ ...item, id: item.product_id });
            if (agreed?.agreedUnitPrice !== undefined) {
                return Number(agreed.agreedUnitPrice) || 0;
            }
        }
        return Number(item.precio_unitario) || 0;
    };

    const visibleItems = useMemo(() => {
        const term = searchQuery.trim().toLowerCase();
        return allItems.filter((item) => {
            if (activeSectionId !== 'all' && String(item.section_id) !== String(activeSectionId)) {
                return false;
            }
            if (!term) return true;
            const dName = (item.display_name || '').toLowerCase();
            const rName = (item.nombre || '').toLowerCase();
            const code = (item.codigo || '').toLowerCase();
            const barcode = (item.codigo_barra || '').toLowerCase();
            return dName.includes(term) || rName.includes(term) || code.includes(term) || barcode.includes(term);
        });
    }, [allItems, activeSectionId, searchQuery]);

    const selectedEntries = useMemo(() => {
        const entries = [];
        for (const [idKey, qty] of Object.entries(selectedQuantities)) {
            const numQty = Number(qty);
            if (!Number.isFinite(numQty) || numQty <= 0) continue;
            const item = itemById.get(String(idKey));
            if (!item) continue;
            const unitPrice = getEffectivePrice(item);
            entries.push({
                id: item.id,
                item,
                cantidad: numQty,
                unitPrice,
                subtotal: numQty * unitPrice
            });
        }
        return entries;
    }, [selectedQuantities, itemById]);

    const totalSelectedUnits = useMemo(
        () => selectedEntries.reduce((acc, e) => acc + e.cantidad, 0),
        [selectedEntries]
    );
    const totalEstimatedAmount = useMemo(
        () => selectedEntries.reduce((acc, e) => acc + e.subtotal, 0),
        [selectedEntries]
    );

    const updateQty = (itemId, nextVal) => {
        setSelectedQuantities((prev) => {
            const next = { ...prev };
            if (nextVal === '' || nextVal === null || nextVal === undefined) {
                delete next[itemId];
                return next;
            }
            const parsed = Number(nextVal);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                delete next[itemId];
                return next;
            }
            next[itemId] = Math.round(parsed * 1000) / 1000;
            return next;
        });
    };

    const stepQty = (itemId, delta) => {
        setSelectedQuantities((prev) => {
            const current = Number(prev[itemId]) || 0;
            const updated = Math.round((current + delta) * 1000) / 1000;
            const next = { ...prev };
            if (updated <= 0) delete next[itemId];
            else next[itemId] = updated;
            return next;
        });
    };

    const handleConfirmSelection = () => {
        if (selectedEntries.length === 0) return;
        if (previewMode) {
            toast.info(`Vista previa: ${selectedEntries.length} ítem(s), ${totalSelectedUnits} unidad(es) listas para facturar.`);
            return;
        }
        const payload = selectedEntries.map(({ item, cantidad }) => ({
            isCombo: !!item.is_combo,
            cantidad,
            itemData: item.is_combo
                ? {
                    id: item.combo_id,
                    name: item.display_name || item.nombre,
                    nombre: item.display_name || item.nombre,
                    barcode: item.codigo,
                    price: item.precio_unitario
                }
                : {
                    id: item.product_id,
                    codigo: item.codigo,
                    codigo_barra: item.codigo_barra,
                    nombre: item.display_name || item.nombre,
                    precio_unitario: item.precio_unitario,
                    tipo_combustible: item.tipo_combustible || 0,
                    es_exento: item.es_exento || 0
                }
        }));
        onAddItems?.(payload);
    };

    useEffect(() => {
        if (!isOpen) {
            hasAppliedInitialPinRef.current = false;
            return;
        }
        hasAppliedInitialPinRef.current = false;
        setActiveSectionId('all');
        setSearchQuery('');
        setSelectedQuantities({});
        const timer = setTimeout(() => searchInputRef.current?.focus(), 60);
        return () => clearTimeout(timer);
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || isLoading || hasAppliedInitialPinRef.current) return;
        const pinnedId = data?.pinned_section_id || sections.find((s) => s.is_pinned)?.id || null;
        if (pinnedId && sections.some((s) => String(s.id) === String(pinnedId))) {
            setActiveSectionId(pinnedId);
        } else {
            setActiveSectionId('all');
        }
        hasAppliedInitialPinRef.current = true;
    }, [isOpen, isLoading, data, sections]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose?.();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                if (selectedEntries.length > 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    handleConfirmSelection();
                }
            } else if (
                e.key === 'Enter' &&
                !searchQuery.trim() &&
                selectedEntries.length > 0 &&
                document.activeElement?.dataset?.qtyInput !== 'true'
            ) {
                e.preventDefault();
                e.stopPropagation();
                handleConfirmSelection();
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    });

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs z-[105] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose?.();
            }}
        >
            <div className="bg-white rounded-2xl w-full max-w-6xl h-[92vh] sm:h-[88vh] overflow-hidden shadow-2xl flex flex-col border border-slate-200">
                {/* Cabecera de alto contraste */}
                <div className="px-4 py-3 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-2.5 border-b border-slate-800 shrink-0">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-400 shrink-0">
                                <UtensilsCrossed size={17} />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h3 className="text-sm sm:text-base font-black tracking-tight text-white">
                                        Comida a la Vista
                                    </h3>
                                    <kbd className="px-1.5 py-0.5 bg-white/10 text-amber-200 rounded text-[10px] font-mono font-bold border border-white/15">
                                        F4
                                    </kbd>
                                    <kbd className="px-1.5 py-0.5 bg-white/10 text-slate-300 rounded text-[10px] font-mono font-bold border border-white/15">
                                        Alt+M
                                    </kbd>
                                    {sections.some((s) => s.is_pinned && String(s.id) === String(activeSectionId)) && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30 text-[10px] font-black">
                                            <Pin size={10} className="fill-amber-300 text-amber-300" />
                                            Menú fijado
                                        </span>
                                    )}
                                    {previewMode && (
                                        <span className="px-2 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 text-[10px] font-black uppercase">
                                            Vista Previa
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] text-slate-400 hidden sm:block">
                                    Haz clic en un platillo o ajusta la cantidad para jalarlo directo a la factura
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="md:hidden p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                            title="Cerrar (ESC)"
                        >
                            <X size={18} />
                        </button>
                    </div>

                    <div className="flex items-center gap-2 w-full md:w-auto">
                        <div className="relative flex-1 md:w-80">
                            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Buscar código o platillo... (ESC cerrar)"
                                className="w-full pl-9 pr-8 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs font-semibold text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/40 focus:border-amber-400"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="hidden md:flex p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors"
                            title="Cerrar (ESC)"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Pestañas horizontales de secciones */}
                {sections.length > 0 && (
                    <div className="px-3 sm:px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                        <button
                            type="button"
                            onClick={() => setActiveSectionId('all')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-black shrink-0 border transition-all ${
                                activeSectionId === 'all'
                                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            Todas ({allItems.length})
                        </button>
                        {sections.map((sec) => {
                            const isSelected = String(activeSectionId) === String(sec.id);
                            const colorCfg = getComidaColor(sec.color);
                            const secCount = Array.isArray(sec.items) ? sec.items.length : 0;
                            return (
                                <button
                                    key={sec.id}
                                    type="button"
                                    onClick={() => setActiveSectionId(sec.id)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black shrink-0 border transition-all ${
                                        isSelected
                                            ? colorCfg.tabActive
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white' : colorCfg.dot}`} />
                                    {sec.is_pinned && (
                                        <Pin
                                            size={11}
                                            className={isSelected ? 'fill-white text-white shrink-0' : 'fill-amber-500 text-amber-600 shrink-0'}
                                        />
                                    )}
                                    <span>{sec.name}</span>
                                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                        {secCount}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Grilla visual ordenada */}
                <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-slate-100/70 custom-scrollbar">
                    {isLoading ? (
                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2 py-16">
                            <Loader2 size={28} className="animate-spin text-amber-500" />
                            <span className="text-xs font-bold">Cargando menú de comida a la vista...</span>
                        </div>
                    ) : sections.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center py-16 px-4">
                            <UtensilsCrossed size={44} className="text-amber-400/60 mb-3" />
                            <p className="text-sm font-black text-slate-700">No hay productos en Comida a la Vista</p>
                            <p className="text-xs text-slate-500 mt-1 max-w-md">
                                Configura las secciones y platillos desde el menú <strong>Ventas → Comida a la Vista</strong> para visualizarlos aquí durante la facturación.
                            </p>
                        </div>
                    ) : visibleItems.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center py-16 px-4 text-slate-400">
                            <Search size={36} className="mb-2 opacity-40" />
                            <p className="text-xs font-black text-slate-600 uppercase">Sin coincidencias</p>
                            <p className="text-xs mt-1">Prueba otro término de búsqueda o cambia de sección.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                            {visibleItems.map((item) => {
                                const qty = Number(selectedQuantities[item.id]) || 0;
                                const isSelected = qty > 0;
                                const colorCfg = getComidaColor(item.color || item.section_color);
                                const effectivePrice = getEffectivePrice(item);

                                return (
                                    <div
                                        key={item.id}
                                        onClick={() => stepQty(item.id, 1)}
                                        className={`relative rounded-2xl bg-white border overflow-hidden shadow-xs transition-all cursor-pointer select-none flex flex-col justify-between ${
                                            isSelected
                                                ? 'ring-2 ring-indigo-500 border-indigo-400 bg-indigo-50/30 shadow-md'
                                                : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'
                                        }`}
                                    >
                                        <div className={`h-2 w-full ${colorCfg.topBar}`} />

                                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                                            <div>
                                                <div className="flex items-start justify-between gap-1.5 mb-2">
                                                    <div className="flex flex-wrap items-center gap-1 min-w-0">
                                                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-xs font-mono font-black tracking-wide">
                                                            {item.codigo || 'S/C'}
                                                        </span>
                                                        {item.is_combo && (
                                                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase inline-flex items-center gap-0.5">
                                                                <Zap size={10} /> Combo
                                                            </span>
                                                        )}
                                                    </div>

                                                    {isSelected && (
                                                        <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-xs font-black shadow-xs shrink-0">
                                                            ×{qty}
                                                        </span>
                                                    )}
                                                </div>

                                                <h4 className="text-sm font-black text-slate-900 leading-snug line-clamp-2 min-h-[2.5rem]">
                                                    {item.display_name || item.nombre}
                                                </h4>
                                            </div>

                                            <div className="flex items-end justify-between gap-2 pt-1">
                                                {activeSectionId === 'all' ? (
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border truncate max-w-[130px] ${colorCfg.badge}`}>
                                                        {item.section_name}
                                                    </span>
                                                ) : <span />}
                                                <Money
                                                    value={effectivePrice}
                                                    className="text-base font-black text-indigo-700"
                                                />
                                            </div>
                                        </div>

                                        {/* Controles de cantidad */}
                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="px-3 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => stepQty(item.id, -1)}
                                                disabled={qty <= 0}
                                                className="w-8 h-8 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-35 flex items-center justify-center text-slate-700 font-bold active:scale-95 transition-all"
                                                title="Restar 1"
                                            >
                                                <Minus size={14} />
                                            </button>

                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                data-qty-input="true"
                                                value={qty > 0 ? qty : ''}
                                                placeholder="0"
                                                onFocus={(e) => e.target.select()}
                                                onChange={(e) => updateQty(item.id, e.target.value)}
                                                className="w-16 text-center py-1 bg-white border border-slate-200 rounded-lg text-sm font-black text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                            />

                                            <button
                                                type="button"
                                                onClick={() => stepQty(item.id, 1)}
                                                className="w-8 h-8 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center font-bold shadow-xs active:scale-95 transition-all"
                                                title="Sumar 1"
                                            >
                                                <Plus size={14} />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Barra inferior fija de selección */}
                <div className="px-4 py-3 bg-white border-t border-slate-200 flex flex-col gap-2.5 shrink-0 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
                    {selectedEntries.length > 0 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                            {selectedEntries.map(({ id, item, cantidad }) => (
                                <span
                                    key={id}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 shrink-0"
                                >
                                    <span className="font-black text-indigo-700">{cantidad}×</span>
                                    <span className="font-mono text-[10px] text-slate-500">{item.codigo}</span>
                                    <span className="max-w-[140px] truncate">{item.display_name || item.nombre}</span>
                                    <button
                                        type="button"
                                        onClick={() => updateQty(id, 0)}
                                        className="text-indigo-400 hover:text-rose-600 ml-0.5"
                                        title="Quitar selección"
                                    >
                                        <X size={12} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-3 text-xs">
                            <div className="flex items-center gap-1.5 font-bold text-slate-600">
                                <ShoppingBag size={15} className="text-indigo-600" />
                                <span>
                                    {selectedEntries.length === 0
                                        ? 'Ningún platillo seleccionado'
                                        : `${selectedEntries.length} ${selectedEntries.length === 1 ? 'ítem' : 'ítems'} (${totalSelectedUnits} uds.)`}
                                </span>
                            </div>
                            {selectedEntries.length > 0 && (
                                <div className="flex items-center gap-1 pl-3 border-l border-slate-200">
                                    <span className="text-slate-400 font-semibold">Total est.:</span>
                                    <Money value={totalEstimatedAmount} className="text-sm font-black text-slate-900" />
                                </div>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            {selectedEntries.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedQuantities({})}
                                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors"
                                >
                                    <Trash2 size={13} />
                                    <span>Limpiar</span>
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={selectedEntries.length === 0}
                                onClick={handleConfirmSelection}
                                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-black shadow-md shadow-indigo-600/20 disabled:shadow-none transition-all active:scale-95"
                            >
                                <span>
                                    {selectedEntries.length > 0
                                        ? `Agregar ${selectedEntries.length} ítems (${totalSelectedUnits} uds.) — Ctrl+Enter`
                                        : 'Selecciona cantidades para agregar'}
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PosComidaVistaModal;
