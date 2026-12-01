import { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Search, Check, Package, Zap, FolderDown, Loader2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Money from '../ui/Money';
import { unwrapList } from '../../utils/apiUtils';

const ComidaVistaAddItemsModal = ({
    isOpen,
    onClose,
    section,
    branchId,
    initialTab = 'select',
    categories = [],
    onAddSelected,
    onImportCategory,
    isSubmitting
}) => {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('');
    const [sourceType, setSourceType] = useState('products');
    const [selectedMap, setSelectedMap] = useState({});
    const [importCategoryId, setImportCategoryId] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setActiveTab(initialTab);
        setSearch('');
        setDebouncedSearch('');
        setSelectedMap({});
        setImportCategoryId('');
    }, [isOpen, initialTab]);

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search), 350);
        return () => clearTimeout(timer);
    }, [search]);

    const existingProdIds = useMemo(() => {
        const list = Array.isArray(section?.items) ? section.items : [];
        return new Set(list.map((i) => i.product_id).filter(Boolean).map(Number));
    }, [section?.items]);

    const existingComboIds = useMemo(() => {
        const list = Array.isArray(section?.items) ? section.items : [];
        return new Set(list.map((i) => i.combo_id).filter(Boolean).map(Number));
    }, [section?.items]);

    const { data: products = [], isLoading: isLoadingProducts } = useQuery({
        queryKey: ['comida-vista-pick-products', debouncedSearch, categoryFilter, branchId],
        queryFn: async () => unwrapList(await axios.get('/api/products', {
            params: {
                search: debouncedSearch || undefined,
                category_id: categoryFilter || undefined,
                branch_id: branchId || undefined,
                status: 'activo',
                limit: 80,
                page: 1
            }
        })),
        enabled: isOpen && activeTab === 'select' && sourceType === 'products'
    });

    const { data: combos = [], isLoading: isLoadingCombos } = useQuery({
        queryKey: ['comida-vista-pick-combos', branchId],
        queryFn: async () => unwrapList(await axios.get('/api/combos', {
            params: { branch_id: branchId || undefined }
        })),
        enabled: isOpen && activeTab === 'select' && sourceType === 'combos'
    });

    const filteredCombos = useMemo(() => {
        const list = Array.isArray(combos) ? combos : [];
        const term = search.trim().toLowerCase();
        return list.filter((c) => {
            if (c.status && c.status !== 'active') return false;
            if (!term) return true;
            return (c.name || '').toLowerCase().includes(term) || (c.barcode || '').toLowerCase().includes(term);
        });
    }, [combos, search]);

    const toggleSelect = (type, item) => {
        const key = `${type}-${item.id}`;
        setSelectedMap((prev) => {
            const next = { ...prev };
            if (next[key]) delete next[key];
            else next[key] = type === 'combo' ? { combo_id: item.id } : { product_id: item.id };
            return next;
        });
    };

    const selectedEntries = Object.values(selectedMap);
    const safeCategories = Array.isArray(categories) ? categories : [];

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={`Agregar ítems a "${section?.name || ''}"`}
            maxWidth="max-w-3xl"
        >
            <div className="space-y-4">
                <div className="flex gap-2 border-b border-slate-200 pb-2">
                    <button
                        type="button"
                        onClick={() => setActiveTab('select')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                            activeTab === 'select'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                    >
                        <Package size={14} />
                        <span>Seleccionar Productos / Combos</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('import')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                            activeTab === 'import'
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                    >
                        <FolderDown size={14} />
                        <span>Importar Categoría Completa</span>
                    </button>
                </div>

                {activeTab === 'select' ? (
                    <>
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Buscar por nombre o código..."
                                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none focus:border-indigo-500"
                                />
                            </div>

                            <div className="flex items-center gap-2">
                                <div className="inline-flex bg-slate-100 p-0.5 rounded-xl">
                                    <button
                                        type="button"
                                        onClick={() => setSourceType('products')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                            sourceType === 'products' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'
                                        }`}
                                    >
                                        Productos
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setSourceType('combos')}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1 ${
                                            sourceType === 'combos' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-600'
                                        }`}
                                    >
                                        <Zap size={12} /> Combos
                                    </button>
                                </div>

                                {sourceType === 'products' && (
                                    <select
                                        value={categoryFilter}
                                        onChange={(e) => setCategoryFilter(e.target.value)}
                                        className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 max-w-[180px]"
                                    >
                                        <option value="">Todas las categorías</option>
                                        {safeCategories.map((c) => (
                                            <option key={c.id} value={c.id}>{c.name}</option>
                                        ))}
                                    </select>
                                )}
                            </div>
                        </div>

                        <div className="max-h-[340px] overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                            {(sourceType === 'products' ? isLoadingProducts : isLoadingCombos) ? (
                                <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
                                    <Loader2 size={18} className="animate-spin text-indigo-500" />
                                    <span>Cargando catálogo...</span>
                                </div>
                            ) : (sourceType === 'products' ? products : filteredCombos).length === 0 ? (
                                <div className="py-10 text-center text-xs font-medium text-slate-400">
                                    No se encontraron registros activos.
                                </div>
                            ) : (
                                (sourceType === 'products' ? products : filteredCombos).map((item) => {
                                    const isCombo = sourceType === 'combos';
                                    const alreadyInSection = isCombo
                                        ? existingComboIds.has(Number(item.id))
                                        : existingProdIds.has(Number(item.id));
                                    const key = `${isCombo ? 'combo' : 'prod'}-${item.id}`;
                                    const isChecked = !!selectedMap[key];

                                    return (
                                        <div
                                            key={key}
                                            onClick={() => !alreadyInSection && toggleSelect(isCombo ? 'combo' : 'prod', item)}
                                            className={`px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                                                alreadyInSection
                                                    ? 'bg-slate-50 opacity-55 cursor-not-allowed'
                                                    : isChecked
                                                        ? 'bg-indigo-50/70 cursor-pointer'
                                                        : 'hover:bg-slate-50 cursor-pointer'
                                            }`}
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div
                                                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                                                        alreadyInSection
                                                            ? 'bg-slate-200 border-slate-300 text-slate-500'
                                                            : isChecked
                                                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                                                : 'border-slate-300 bg-white'
                                                    }`}
                                                >
                                                    {(isChecked || alreadyInSection) && <Check size={12} />}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="px-1.5 py-0.5 bg-slate-900 text-white rounded text-[10px] font-mono font-bold">
                                                            {isCombo ? (item.barcode || `COMBO-${item.id}`) : item.codigo}
                                                        </span>
                                                        <p className="text-xs font-bold text-slate-800 truncate">
                                                            {isCombo ? item.name : item.nombre}
                                                        </p>
                                                    </div>
                                                    {alreadyInSection && (
                                                        <span className="text-[10px] font-bold text-indigo-600">Ya incluido en esta sección</span>
                                                    )}
                                                </div>
                                            </div>
                                            <Money
                                                value={isCombo ? (item.price || 0) : (item.precio_unitario || 0)}
                                                className="text-xs font-black text-slate-700 shrink-0"
                                            />
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        <div className="flex items-center justify-between gap-3 pt-1">
                            <span className="text-xs font-bold text-slate-500">
                                {selectedEntries.length} seleccionado(s)
                            </span>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    disabled={selectedEntries.length === 0 || isSubmitting}
                                    onClick={() => onAddSelected?.(selectedEntries)}
                                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                                >
                                    {isSubmitting ? 'Agregando...' : `Agregar ${selectedEntries.length} seleccionado(s)`}
                                </button>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="space-y-4">
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                            Importa automáticamente todos los productos <strong>activos</strong> de una categoría a la sección <strong>{section?.name}</strong> (omitiendo los que ya están agregados).
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                                Categoría de Producto
                            </label>
                            <select
                                value={importCategoryId}
                                onChange={(e) => setImportCategoryId(e.target.value)}
                                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-500"
                            >
                                <option value="">Seleccionar categoría...</option>
                                {safeCategories.map((c) => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                disabled={!importCategoryId || isSubmitting}
                                onClick={() => onImportCategory?.(Number(importCategoryId))}
                                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50"
                            >
                                {isSubmitting ? 'Importando...' : 'Importar activos a esta sección'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default ComidaVistaAddItemsModal;
