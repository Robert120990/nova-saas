import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import { XCircle, PackagePlus, Plus, AlertCircle } from 'lucide-react';
import Money, { MoneyInput } from '../../ui/Money';
import { unwrapList } from '../../../utils/apiUtils';

export default function EggBatchSuppliesModal({ open, onClose, batch, onSuccess }) {
    const [selectedSupplyId, setSelectedSupplyId] = useState('');
    const [manualName, setManualName] = useState('');
    const [category, setCategory] = useState('aditivo');
    const [unit, setUnit] = useState('lb');
    const [quantity, setQuantity] = useState('');
    const [unitCost, setUnitCost] = useState('');
    const [includeInCost, setIncludeInCost] = useState(true);
    const [notes, setNotes] = useState('');
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (open) {
            setSelectedSupplyId('');
            setManualName('');
            setCategory('aditivo');
            setUnit('lb');
            setQuantity('');
            setUnitCost('');
            setIncludeInCost(true);
            setNotes('');
        }
    }, [open, batch?.id]);

    const { data: catalogSupplies = [] } = useQuery({
        queryKey: ['egg-industrial-supplies-catalog'],
        queryFn: async () => {
            const res = await axios.get('/api/egg-industrial/supplies');
            const list = res.data?.supplies ?? unwrapList(res);
            return Array.isArray(list) ? list : [];
        },
        enabled: Boolean(open)
    });

    const selectedCatalog = useMemo(
        () => catalogSupplies.find((s) => String(s.id) === String(selectedSupplyId)) || null,
        [catalogSupplies, selectedSupplyId]
    );

    if (!open || !batch) return null;

    const handleSelectSupply = (val) => {
        setSelectedSupplyId(val);
        if (!val) {
            setCategory('aditivo');
            setUnit('lb');
            setUnitCost('');
            setIncludeInCost(true);
            return;
        }
        const item = catalogSupplies.find((s) => String(s.id) === String(val));
        if (item) {
            const cat = (item.category || 'aditivo').toLowerCase();
            setCategory(cat);
            setUnit(item.unit_of_measure || 'lb');
            setUnitCost(item.unit_cost !== undefined && item.unit_cost !== null ? String(item.unit_cost) : '0');
            if (item.dose_per_batch && Number(item.dose_per_batch) > 0) {
                setQuantity(String(item.dose_per_batch));
            }
            setIncludeInCost(cat === 'aditivo' || cat === 'suministro');
        }
    };

    const qtyNum = parseFloat(quantity) || 0;
    const costNum = Math.max(0, parseFloat(unitCost) || 0);
    const totalEstimated = Math.round(qtyNum * costNum * 100) / 100;
    const stockShortage = selectedCatalog && Number(selectedCatalog.current_stock || 0) < (qtyNum || 0.01);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!(qtyNum > 0)) {
            return toast.error('La cantidad del insumo debe ser mayor a cero.');
        }
        const resolvedName = selectedCatalog ? selectedCatalog.item_name : manualName.trim();
        if (!resolvedName) {
            return toast.error('Seleccione un insumo del catálogo o ingrese un nombre.');
        }

        setSubmitting(true);
        try {
            const res = await axios.post(`/api/egg-industrial/batches/${batch.id}/supplies`, {
                items: [{
                    supply_id: selectedCatalog ? selectedCatalog.id : null,
                    supply_code: selectedCatalog ? selectedCatalog.item_code : null,
                    supply_name: resolvedName,
                    category,
                    unit: unit || 'lb',
                    quantity: qtyNum,
                    unit_cost: costNum,
                    include_in_cost: includeInCost,
                    notes: notes.trim() || null
                }]
            });
            toast.success('Insumo registrado en el lote y costo real actualizado.');
            if (Array.isArray(res.data?.warnings) && res.data.warnings.length > 0) {
                toast.warning(res.data.warnings.join(' | '));
            }
            if (onSuccess) onSuccess(res.data);
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al registrar el insumo en producción.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden text-slate-900">
                <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl shrink-0">
                            <PackagePlus size={18} />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold uppercase tracking-tight text-slate-900">
                                Agregar Insumo a Producción
                            </h3>
                            <p className="text-[11px] text-slate-500">
                                Lote: <strong className="text-indigo-700">{batch.batch_code_display || batch.batch_uuid}</strong>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                        <XCircle size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
                    <div>
                        <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                            Insumo del Catálogo Industrial
                        </label>
                        <select
                            value={selectedSupplyId}
                            onChange={(e) => handleSelectSupply(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-medium text-slate-800"
                        >
                            <option value="">-- Ingreso manual / fuera de catálogo --</option>
                            {(Array.isArray(catalogSupplies) ? catalogSupplies : []).map((s) => (
                                <option key={s.id} value={s.id}>
                                    [{s.item_code}] {s.item_name} (Stock: {Number(s.current_stock || 0)} {s.unit_of_measure})
                                </option>
                            ))}
                        </select>
                    </div>

                    {!selectedSupplyId && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Nombre del Insumo</label>
                                <input
                                    type="text"
                                    required
                                    value={manualName}
                                    onChange={(e) => setManualName(e.target.value)}
                                    placeholder="Ej. Sal Industrial"
                                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-medium"
                                />
                            </div>
                            <div>
                                <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Categoría</label>
                                <select
                                    value={category}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setCategory(val);
                                        setIncludeInCost(val === 'aditivo' || val === 'suministro');
                                    }}
                                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-medium"
                                >
                                    <option value="aditivo">Aditivo / Ingrediente</option>
                                    <option value="suministro">Suministro de Planta</option>
                                    <option value="empaque">Material de Empaque</option>
                                    <option value="quimico_cip">Químico CIP</option>
                                </select>
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Cantidad</label>
                            <input
                                type="number"
                                step="any"
                                min="0.0001"
                                required
                                value={quantity}
                                onChange={(e) => setQuantity(e.target.value)}
                                placeholder="0.00"
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-right"
                            />
                        </div>
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Unidad</label>
                            <input
                                type="text"
                                value={unit}
                                onChange={(e) => setUnit(e.target.value)}
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-[13px] font-medium text-center"
                            />
                        </div>
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Costo Unit. ($)</label>
                            <MoneyInput
                                step="0.0001"
                                value={unitCost}
                                onChange={(e) => setUnitCost(e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-right"
                            />
                        </div>
                    </div>

                    {stockShortage && (
                        <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                            <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>
                                Stock disponible: <strong>{Number(selectedCatalog.current_stock || 0)} {selectedCatalog.unit_of_measure}</strong>. Se descontará lo disponible y el lote no se bloqueará.
                            </span>
                        </div>
                    )}

                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeInCost}
                                onChange={(e) => setIncludeInCost(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600"
                            />
                            <span>Sumar al Costo Real del Lote</span>
                        </label>
                        <div className="text-xs font-bold text-indigo-700">
                            Subtotal: <Money value={totalEstimated} />
                        </div>
                    </div>

                    <div>
                        <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">Notas (Opcional)</label>
                        <input
                            type="text"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Ej. Dosificación extra para fórmula..."
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-medium"
                        />
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
                        >
                            <Plus size={14} />
                            {submitting ? 'Guardando...' : 'Registrar Insumo'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
