import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Plus, Trash2, PackagePlus, AlertCircle } from 'lucide-react';
import Money, { MoneyInput } from '../../ui/Money';
import { unwrapList } from '../../../utils/apiUtils';

const CATEGORY_LABELS = {
    aditivo: 'Aditivo / Ingrediente',
    suministro: 'Suministro',
    empaque: 'Empaque',
    quimico_cip: 'Químico CIP'
};

export default function ProductionBatchSuppliesSection({ supplies = [], onChange }) {
    const [selectedSupplyId, setSelectedSupplyId] = useState('');
    const [manualName, setManualName] = useState('');
    const [manualCategory, setManualCategory] = useState('aditivo');
    const [unit, setUnit] = useState('lb');
    const [quantity, setQuantity] = useState('');
    const [unitCost, setUnitCost] = useState('');
    const [includeInCost, setIncludeInCost] = useState(true);
    const [notes, setNotes] = useState('');

    const { data: catalogSupplies = [] } = useQuery({
        queryKey: ['egg-industrial-supplies-catalog'],
        queryFn: async () => {
            const res = await axios.get('/api/egg-industrial/supplies');
            const list = res.data?.supplies ?? unwrapList(res);
            return Array.isArray(list) ? list : [];
        },
        staleTime: 60 * 1000
    });

    const selectedCatalog = useMemo(
        () => catalogSupplies.find((s) => String(s.id) === String(selectedSupplyId)) || null,
        [catalogSupplies, selectedSupplyId]
    );

    const handleSelectSupply = (val) => {
        setSelectedSupplyId(val);
        if (!val) {
            setManualName('');
            setManualCategory('aditivo');
            setUnit('lb');
            setUnitCost('');
            setIncludeInCost(true);
            return;
        }
        const item = catalogSupplies.find((s) => String(s.id) === String(val));
        if (item) {
            setUnit(item.unit_of_measure || 'lb');
            setUnitCost(item.unit_cost !== undefined && item.unit_cost !== null ? String(item.unit_cost) : '0');
            if (!quantity && item.dose_per_batch && Number(item.dose_per_batch) > 0) {
                setQuantity(String(item.dose_per_batch));
            }
            const cat = (item.category || 'aditivo').toLowerCase();
            setIncludeInCost(cat === 'aditivo' || cat === 'suministro');
        }
    };

    const handleAddRow = () => {
        const qtyNum = parseFloat(quantity);
        if (!(qtyNum > 0)) return;
        const resolvedName = selectedCatalog ? selectedCatalog.item_name : manualName.trim();
        if (!resolvedName) return;

        const resolvedCategory = selectedCatalog ? (selectedCatalog.category || 'aditivo') : manualCategory;
        const resolvedCost = Math.max(0, parseFloat(unitCost) || 0);
        const newRow = {
            local_id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            supply_id: selectedCatalog ? selectedCatalog.id : null,
            supply_code: selectedCatalog ? selectedCatalog.item_code : null,
            supply_name: resolvedName,
            category: resolvedCategory,
            unit: unit || 'lb',
            quantity: qtyNum,
            unit_cost: resolvedCost,
            total_cost: Math.round(qtyNum * resolvedCost * 100) / 100,
            include_in_cost: Boolean(includeInCost),
            catalog_stock: selectedCatalog ? Number(selectedCatalog.current_stock || 0) : null,
            notes: notes.trim() || null
        };

        onChange([...(Array.isArray(supplies) ? supplies : []), newRow]);
        setSelectedSupplyId('');
        setManualName('');
        setQuantity('');
        setUnitCost('');
        setNotes('');
        setIncludeInCost(true);
    };

    const handleRemoveRow = (localId) => {
        onChange((Array.isArray(supplies) ? supplies : []).filter((item) => item.local_id !== localId));
    };

    const totalIncludedCost = (Array.isArray(supplies) ? supplies : []).reduce(
        (sum, s) => sum + (s.include_in_cost ? (parseFloat(s.total_cost) || 0) : 0),
        0
    );

    const previewStockZero = selectedCatalog && Number(selectedCatalog.current_stock || 0) < (parseFloat(quantity) || 0.01);

    return (
        <div className="space-y-3 bg-indigo-50/40 p-3.5 sm:p-4 rounded-xl border border-indigo-200/80">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="text-[11px] font-bold text-indigo-800 uppercase tracking-wide flex items-center gap-1.5">
                    <PackagePlus size={14} className="text-indigo-600 shrink-0" />
                    Insumos y Aditivos del Catálogo Consumidos en Producción
                </label>
                {supplies.length > 0 && (
                    <span className="text-[11px] font-bold text-indigo-700">
                        Costo incluido: <Money value={totalIncludedCost} />
                    </span>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-end">
                <div className="lg:col-span-4">
                    <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">Insumo del Catálogo</label>
                    <select
                        value={selectedSupplyId}
                        onChange={(e) => handleSelectSupply(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-medium"
                    >
                        <option value="">-- Ingreso manual o seleccionar --</option>
                        {(Array.isArray(catalogSupplies) ? catalogSupplies : []).map((s) => (
                            <option key={s.id} value={s.id}>
                                [{s.item_code}] {s.item_name} (Stock: {Number(s.current_stock || 0)} {s.unit_of_measure})
                            </option>
                        ))}
                    </select>
                </div>

                {!selectedSupplyId && (
                    <>
                        <div className="lg:col-span-3">
                            <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">Nombre Manual</label>
                            <input
                                type="text"
                                value={manualName}
                                onChange={(e) => setManualName(e.target.value)}
                                placeholder="Ej. Sal refinada / Aditivo"
                                className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800"
                            />
                        </div>
                        <div className="lg:col-span-2">
                            <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">Categoría</label>
                            <select
                                value={manualCategory}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setManualCategory(val);
                                    setIncludeInCost(val === 'aditivo' || val === 'suministro');
                                }}
                                className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800"
                            >
                                <option value="aditivo">Aditivo</option>
                                <option value="suministro">Suministro</option>
                                <option value="empaque">Empaque</option>
                                <option value="quimico_cip">Químico CIP</option>
                            </select>
                        </div>
                    </>
                )}

                <div className={selectedSupplyId ? 'lg:col-span-2' : 'lg:col-span-1'}>
                    <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">Cantidad ({unit})</label>
                    <input
                        type="number"
                        step="any"
                        min="0"
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        placeholder="0.00"
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-bold text-right"
                    />
                </div>

                <div className="lg:col-span-2">
                    <label className="text-[10px] text-slate-600 font-bold uppercase block mb-1">Costo Unit. ($)</label>
                    <MoneyInput
                        step="0.0001"
                        value={unitCost}
                        onChange={(e) => setUnitCost(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 font-bold text-right"
                    />
                </div>

                <div className={selectedSupplyId ? 'lg:col-span-4 flex items-center justify-between gap-2' : 'lg:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1'}>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={includeInCost}
                            onChange={(e) => setIncludeInCost(e.target.checked)}
                            className="rounded border-slate-300 text-indigo-600"
                        />
                        <span>Sumar al costo real del lote</span>
                    </label>
                    <button
                        type="button"
                        onClick={handleAddRow}
                        disabled={!(parseFloat(quantity) > 0) || (!selectedCatalog && !manualName.trim())}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition-colors shrink-0"
                    >
                        <Plus size={13} />
                        Agregar
                    </button>
                </div>
            </div>

            {previewStockZero && (
                <div className="flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <AlertCircle size={13} className="text-amber-600 shrink-0" />
                    <span>
                        Stock actual en bodega de insumos: <strong>{Number(selectedCatalog.current_stock || 0)} {selectedCatalog.unit_of_measure}</strong>. Se registrará el uso y costo sin bloquear la producción.
                    </span>
                </div>
            )}

            {selectedCatalog && (selectedCatalog.category === 'empaque' || selectedCatalog.category === 'quimico_cip') && (
                <p className="text-[10px] text-slate-500 italic">
                    Nota de costeo unificado: los empaques estándar y químicos CIP ya se calculan en el motor por presentación/batch; déjalo desmarcado salvo consumo extraordinario adicional.
                </p>
            )}

            {Array.isArray(supplies) && supplies.length > 0 && (
                <div className="overflow-x-auto bg-white border border-indigo-100 rounded-lg">
                    <table className="w-full min-w-[520px] text-left text-xs">
                        <thead>
                            <tr className="border-b border-slate-100 text-[10px] font-bold uppercase text-slate-500 bg-slate-50">
                                <th className="py-1.5 px-2.5">Insumo</th>
                                <th className="py-1.5 px-2">Categoría</th>
                                <th className="py-1.5 px-2 text-right">Cantidad</th>
                                <th className="py-1.5 px-2 text-right">Costo Unit.</th>
                                <th className="py-1.5 px-2 text-right">Total</th>
                                <th className="py-1.5 px-2 text-center">En Costo</th>
                                <th className="py-1.5 px-2 text-center">Quitar</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {supplies.map((s) => (
                                <tr key={s.local_id} className="hover:bg-slate-50">
                                    <td className="py-1.5 px-2.5 font-semibold text-slate-800">
                                        {s.supply_code ? <span className="font-mono text-indigo-600 mr-1">[{s.supply_code}]</span> : null}
                                        {s.supply_name}
                                    </td>
                                    <td className="py-1.5 px-2 text-[11px] text-slate-600">
                                        {CATEGORY_LABELS[s.category] || s.category}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold text-slate-900">
                                        {Number(s.quantity).toLocaleString()} {s.unit}
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-slate-700">
                                        <Money value={s.unit_cost} digits={4} />
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold text-indigo-700">
                                        <Money value={s.total_cost} />
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${s.include_in_cost ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                            {s.include_in_cost ? 'Sí' : 'Solo stock'}
                                        </span>
                                    </td>
                                    <td className="py-1.5 px-2 text-center">
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveRow(s.local_id)}
                                            className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                                            title="Quitar insumo"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
