import { useState, useEffect } from 'react';
import axios from 'axios';
import {
    Search,
    Plus,
    Trash2,
    Sparkles,
    Layers,
    Loader2,
    Barcode as BarcodeIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { unwrapList } from '../../../utils/apiUtils';
import { MoneyInput } from '../../ui/Money';
import { detectBarcodeType, resolveProductPrice } from './labelConstants';

const createUid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * Multi-product / multi-barcode batch builder for A4 manual-cut label printing.
 */
const LabelBatchBuilder = ({
    batchItems = [],
    onChangeBatchItems,
    currentProduct,
    products = [],
    selectedBranchId = '',
    templateFormat = 'professional',
    a4Layout,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [isSearching, setIsSearching] = useState(false);

    useEffect(() => {
        const trimmed = searchQuery.trim();
        if (trimmed.length < 2) {
            setSearchResults([]);
            setIsSearching(false);
            return undefined;
        }

        let cancelled = false;
        setIsSearching(true);
        const timer = setTimeout(async () => {
            try {
                const res = await axios.get('/api/products', {
                    params: { search: trimmed, limit: 20 },
                });
                if (!cancelled) {
                    setSearchResults(unwrapList(res));
                }
            } catch (err) {
                console.error('Error buscando productos para etiquetas:', err);
                if (!cancelled) setSearchResults([]);
            } finally {
                if (!cancelled) setIsSearching(false);
            }
        }, 350);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [searchQuery]);

    const addProductToBatch = (prod, overrideBarcode = null) => {
        if (!prod) return;
        const bcValue = String(
            overrideBarcode !== null ? overrideBarcode : prod.codigo_barra || prod.codigo || ''
        ).trim();
        const bcType = detectBarcodeType(bcValue, templateFormat);
        const price = resolveProductPrice(prod, selectedBranchId);

        const list = Array.isArray(batchItems) ? batchItems : [];
        const existingIdx = list.findIndex(
            (entry) => String(entry.productId) === String(prod.id) && entry.barcodeValue === bcValue
        );

        if (existingIdx >= 0) {
            const updated = list.map((entry, idx) =>
                idx === existingIdx
                    ? { ...entry, copies: Math.min(500, (Number(entry.copies) || 1) + 1) }
                    : entry
            );
            onChangeBatchItems(updated);
            toast.success(`+1 copia de ${prod.nombre}`);
            return;
        }

        const newItem = {
            uid: createUid(),
            productId: prod.id,
            nombre: prod.nombre || '',
            codigo: prod.codigo || '',
            category_name: prod.category_name || '',
            unidad_medida: prod.unidad_medida || '',
            barcodeValue: bcValue,
            barcodeType: bcType,
            price,
            copies: 1,
            additional_barcodes: Array.isArray(prod.additional_barcodes) ? prod.additional_barcodes : [],
        };

        onChangeBatchItems([...list, newItem]);
        toast.success(`Agregado: ${prod.nombre}`);
    };

    const handleAddAllCurrentCodes = () => {
        if (!currentProduct) return;
        const mainCode = String(currentProduct.codigo_barra || currentProduct.codigo || '').trim();
        const extras = (Array.isArray(currentProduct.additional_barcodes)
            ? currentProduct.additional_barcodes
            : []
        )
            .map((b) => (typeof b === 'string' ? b : b?.barcode))
            .filter(Boolean);

        const uniqueCodes = Array.from(new Set([mainCode, ...extras].filter(Boolean)));
        if (uniqueCodes.length === 0) {
            toast.error('Este producto no tiene códigos configurados');
            return;
        }

        let nextList = [...(Array.isArray(batchItems) ? batchItems : [])];
        let addedCount = 0;

        uniqueCodes.forEach((code) => {
            const exists = nextList.some(
                (entry) =>
                    String(entry.productId) === String(currentProduct.id) &&
                    entry.barcodeValue === code
            );
            if (!exists) {
                nextList.push({
                    uid: createUid(),
                    productId: currentProduct.id,
                    nombre: currentProduct.nombre || '',
                    codigo: currentProduct.codigo || '',
                    category_name: currentProduct.category_name || '',
                    unidad_medida: currentProduct.unidad_medida || '',
                    barcodeValue: code,
                    barcodeType: detectBarcodeType(code, templateFormat),
                    price: resolveProductPrice(currentProduct, selectedBranchId),
                    copies: 1,
                    additional_barcodes: Array.isArray(currentProduct.additional_barcodes)
                        ? currentProduct.additional_barcodes
                        : [],
                });
                addedCount += 1;
            }
        });

        onChangeBatchItems(nextList);
        if (addedCount > 0) {
            toast.success(`${addedCount} código(s) agregados a la hoja`);
        } else {
            toast.info('Todos los códigos de este producto ya están en la lista');
        }
    };

    const updateItem = (uid, patch) => {
        const list = Array.isArray(batchItems) ? batchItems : [];
        onChangeBatchItems(
            list.map((entry) => (entry.uid === uid ? { ...entry, ...patch } : entry))
        );
    };

    const removeItem = (uid) => {
        const list = Array.isArray(batchItems) ? batchItems : [];
        onChangeBatchItems(list.filter((entry) => entry.uid !== uid));
    };

    const totalLabels = (Array.isArray(batchItems) ? batchItems : []).reduce(
        (acc, item) => acc + Math.max(1, parseInt(item.copies, 10) || 1),
        0
    );
    const perPage = Math.max(1, a4Layout?.perPage || 1);
    const totalPages = Math.max(1, Math.ceil(Math.max(1, totalLabels) / perPage));
    const remainder = totalLabels % perPage;
    const emptySlots = totalLabels === 0 ? perPage : remainder === 0 ? 0 : perPage - remainder;

    const handleFillLastPage = () => {
        const list = Array.isArray(batchItems) ? batchItems : [];
        if (list.length === 0 || emptySlots <= 0) return;

        const baseExtra = Math.floor(emptySlots / list.length);
        const remExtra = emptySlots % list.length;
        const updated = list.map((entry, idx) => ({
            ...entry,
            copies: (parseInt(entry.copies, 10) || 1) + baseExtra + (idx < remExtra ? 1 : 0),
        }));
        onChangeBatchItems(updated);
        toast.success(`Se agregaron ${emptySlots} etiqueta(s) para completar la hoja A4`);
    };

    const quickProducts = (Array.isArray(products) ? products : []).slice(0, 8);
    const safeBatch = Array.isArray(batchItems) ? batchItems : [];

    return (
        <div className="space-y-3 pt-1">
            {/* Search input */}
            <div className="space-y-2">
                <div className="relative">
                    <Search
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar producto por nombre, SKU o código de barras..."
                        className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                    />
                    {isSearching && (
                        <Loader2
                            size={14}
                            className="animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-indigo-500"
                        />
                    )}
                </div>

                {/* Search dropdown results */}
                {searchQuery.trim().length >= 2 && (
                    <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm">
                        {!isSearching && searchResults.length === 0 ? (
                            <div className="p-3 text-center text-[11px] text-slate-400">
                                No se encontraron productos con &ldquo;{searchQuery.trim()}&rdquo;
                            </div>
                        ) : (
                            (Array.isArray(searchResults) ? searchResults : []).map((prod) => (
                                <button
                                    key={prod.id}
                                    type="button"
                                    onClick={() => {
                                        addProductToBatch(prod);
                                        setSearchQuery('');
                                    }}
                                    className="w-full px-3 py-2 text-left hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-800 truncate">
                                            {prod.nombre}
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-500 truncate">
                                            SKU: {prod.codigo || '-'} • Barra:{' '}
                                            {prod.codigo_barra || prod.codigo || '-'}
                                        </div>
                                    </div>
                                    <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                        <Plus size={11} />
                                        Agregar
                                    </span>
                                </button>
                            ))
                        )}
                    </div>
                )}

                {/* Quick-add chips from loaded products */}
                {searchQuery.trim().length < 2 && quickProducts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">
                            Agregar rápido:
                        </span>
                        {quickProducts.map((prod) => (
                            <button
                                key={prod.id}
                                type="button"
                                onClick={() => addProductToBatch(prod)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 text-[10px] font-semibold transition-colors max-w-[175px]"
                                title={`${prod.codigo || ''} - ${prod.nombre || ''}`}
                            >
                                <Plus size={10} className="shrink-0" />
                                <span className="truncate">{prod.nombre}</span>
                            </button>
                        ))}
                    </div>
                )}

                {/* 1-click button for additional barcodes of active product */}
                {currentProduct?.additional_barcodes?.length > 0 && (
                    <button
                        type="button"
                        onClick={handleAddAllCurrentCodes}
                        className="w-full py-1.5 px-3 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/70 text-indigo-700 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                        <BarcodeIcon size={13} />
                        Agregar todos los códigos del producto actual (
                        {1 + currentProduct.additional_barcodes.length})
                    </button>
                )}
            </div>

            {/* Queued items list */}
            {safeBatch.length === 0 ? (
                <div className="p-4 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 text-center text-xs text-slate-500">
                    Busque y agregue uno o varios productos para armar su hoja A4 de recorte manual.
                </div>
            ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {safeBatch.map((entry) => {
                        const addCodes = (Array.isArray(entry.additional_barcodes)
                            ? entry.additional_barcodes
                            : []
                        )
                            .map((b) =>
                                typeof b === 'string'
                                    ? { code: b, desc: '' }
                                    : { code: b?.barcode, desc: b?.description || '' }
                            )
                            .filter((x) => x.code);

                        return (
                            <div
                                key={entry.uid}
                                className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-900 truncate">
                                            {entry.nombre}
                                        </div>
                                        <span className="text-[10px] font-mono text-slate-500">
                                            SKU: {entry.codigo || 'N/A'}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => removeItem(entry.uid)}
                                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                                        title="Quitar de la lista"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                    {/* Barcode value */}
                                    <div className="sm:col-span-5">
                                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                            Código
                                        </label>
                                        <input
                                            type="text"
                                            value={entry.barcodeValue}
                                            onChange={(e) =>
                                                updateItem(entry.uid, {
                                                    barcodeValue: e.target.value,
                                                })
                                            }
                                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-mono font-bold text-slate-800 outline-none focus:border-indigo-400"
                                        />
                                    </div>

                                    {/* Barcode type */}
                                    <div className="sm:col-span-3">
                                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                            Tipo
                                        </label>
                                        <select
                                            value={entry.barcodeType}
                                            onChange={(e) =>
                                                updateItem(entry.uid, {
                                                    barcodeType: e.target.value,
                                                })
                                            }
                                            className="w-full px-1.5 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700"
                                        >
                                            <option value="CODE128">Code 128</option>
                                            <option value="EAN13">EAN-13</option>
                                            <option value="EAN8">EAN-8</option>
                                            <option value="UPC">UPC-A</option>
                                            <option value="QR">QR</option>
                                        </select>
                                    </div>

                                    {/* Price */}
                                    <div className="sm:col-span-2">
                                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                            Precio ($)
                                        </label>
                                        <MoneyInput
                                            value={entry.price}
                                            onChange={(e) =>
                                                updateItem(entry.uid, { price: e.target.value })
                                            }
                                            className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none focus:border-indigo-400"
                                        />
                                    </div>

                                    {/* Copies stepper */}
                                    <div className="sm:col-span-2">
                                        <label className="text-[9.5px] font-bold text-slate-500 uppercase block mb-0.5">
                                            Cant.
                                        </label>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateItem(entry.uid, {
                                                        copies: Math.max(
                                                            1,
                                                            (parseInt(entry.copies, 10) || 1) - 1
                                                        ),
                                                    })
                                                }
                                                className="w-6 h-6 rounded-md bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100"
                                            >
                                                -
                                            </button>
                                            <input
                                                type="number"
                                                min="1"
                                                max="500"
                                                value={entry.copies}
                                                onChange={(e) =>
                                                    updateItem(entry.uid, {
                                                        copies: Math.max(
                                                            1,
                                                            Math.min(
                                                                500,
                                                                parseInt(e.target.value, 10) || 1
                                                            )
                                                        ),
                                                    })
                                                }
                                                className="w-10 text-center py-0.5 bg-white border border-slate-200 rounded-md text-[11px] font-black text-slate-900"
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateItem(entry.uid, {
                                                        copies: Math.min(
                                                            500,
                                                            (parseInt(entry.copies, 10) || 1) + 1
                                                        ),
                                                    })
                                                }
                                                className="w-6 h-6 rounded-md bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100"
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {addCodes.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                        <span className="text-[9.5px] font-bold text-slate-400">
                                            Códigos:
                                        </span>
                                        {addCodes.map((c, cIdx) => (
                                            <button
                                                key={cIdx}
                                                type="button"
                                                onClick={() =>
                                                    updateItem(entry.uid, {
                                                        barcodeValue: c.code,
                                                        barcodeType: detectBarcodeType(
                                                            c.code,
                                                            templateFormat
                                                        ),
                                                    })
                                                }
                                                className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded border ${
                                                    entry.barcodeValue === c.code
                                                        ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold'
                                                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                                }`}
                                            >
                                                {c.code}
                                                {c.desc ? ` (${c.desc})` : ''}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Footer summary & sheet utility buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1.5 flex-wrap">
                    <Layers size={13} className="text-indigo-600" />
                    <span>
                        {safeBatch.length} código(s) • <strong>{totalLabels}</strong> etiqueta(s) •{' '}
                        <strong>{totalPages}</strong> hoja(s) A4
                    </span>
                    {safeBatch.length > 0 && emptySlots > 0 && (
                        <span className="text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded text-[10px] font-bold">
                            Espacios libres: {emptySlots}
                        </span>
                    )}
                </div>

                {safeBatch.length > 0 && (
                    <div className="flex items-center gap-1.5">
                        {emptySlots > 0 && (
                            <button
                                type="button"
                                onClick={handleFillLastPage}
                                className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold flex items-center gap-1 transition-colors"
                            >
                                <Sparkles size={11} />
                                Completar última hoja
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => onChangeBatchItems([])}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 text-[10px] font-bold transition-colors"
                        >
                            Limpiar lista
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default LabelBatchBuilder;
