import { useEffect, useState } from 'react';
import { Wallet, Plus, Edit, Trash2, AlertTriangle, Infinity as InfinityIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useConfirm } from '../../context/ConfirmContext';
import Money, { MoneyInput } from '../ui/Money';

const FIELD_CLS = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-sm';
const LABEL_CLS = 'block text-xs font-semibold text-slate-500 mb-1';

const INITIAL_FORM = {
    descuento_id: '',
    quincena: 'primera',
    valor: 0,
    es_permanente: false,
    numero_cuotas: '1',
    cuotas_restantes: '1',
    numero_credito: '',
    activo: true
};

const EmpleadoDescuentosTab = ({
    visible,
    selected,
    descuentosAsignados = [],
    descuentosCatalogo = [],
    descuentoMutation,
    deleteDescuentoMutation
}) => {
    const confirm = useConfirm();
    const [showForm, setShowForm] = useState(false);
    const [editDescuento, setEditDescuento] = useState(null);
    const [restantesTouched, setRestantesTouched] = useState(false);
    const [formData, setFormData] = useState(INITIAL_FORM);

    const resetForm = () => {
        setFormData(INITIAL_FORM);
        setEditDescuento(null);
        setRestantesTouched(false);
        setShowForm(false);
    };

    useEffect(() => {
        resetForm();
    }, [selected?.id]);

    const handleEdit = (item) => {
        const isPerm = Boolean(item.es_permanente);
        setEditDescuento(item);
        setRestantesTouched(true);
        setFormData({
            descuento_id: item.descuento_id,
            quincena: item.quincena || 'primera',
            valor: item.valor ?? 0,
            es_permanente: isPerm,
            numero_cuotas: isPerm ? '' : String(item.numero_cuotas ?? 1),
            cuotas_restantes: isPerm ? '' : String(item.cuotas_restantes ?? 0),
            numero_credito: item.numero_credito || '',
            activo: item.activo !== 0 && item.activo !== false
        });
        setShowForm(true);
    };

    const handleNumeroCuotasChange = (val) => {
        setFormData((prev) => ({
            ...prev,
            numero_cuotas: val,
            cuotas_restantes: (!editDescuento && !restantesTouched) ? val : prev.cuotas_restantes
        }));
    };

    const handleCuotasRestantesChange = (val) => {
        setRestantesTouched(true);
        const parsed = parseInt(val, 10);
        setFormData((prev) => ({
            ...prev,
            cuotas_restantes: val,
            // Si reactiva manualmente cuotas > 0 sobre un registro inactivo, habilitar activo automáticamente
            activo: (!isNaN(parsed) && parsed > 0 && prev.activo === false && editDescuento && Number(editDescuento.cuotas_restantes) <= 0)
                ? true
                : prev.activo
        }));
    };

    const handleSubmit = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (!formData.descuento_id) {
            toast.error('Selecciona un tipo de descuento');
            return;
        }
        const valorNum = parseFloat(formData.valor);
        if (!valorNum || valorNum <= 0) {
            toast.error('Ingresa un valor válido para el descuento');
            return;
        }

        let numCuotas = null;
        let restCuotas = null;
        if (!formData.es_permanente) {
            numCuotas = parseInt(formData.numero_cuotas, 10);
            if (isNaN(numCuotas) || numCuotas < 1) {
                toast.error('El N° de cuotas debe ser al menos 1');
                return;
            }
            if (formData.cuotas_restantes === '' || formData.cuotas_restantes === null || formData.cuotas_restantes === undefined) {
                restCuotas = numCuotas;
            } else {
                restCuotas = parseInt(formData.cuotas_restantes, 10);
                if (isNaN(restCuotas) || restCuotas < 0) {
                    toast.error('Las cuotas restantes deben ser 0 o mayor');
                    return;
                }
            }
        }

        const payload = {
            descuento_id: Number(formData.descuento_id),
            quincena: formData.quincena,
            valor: valorNum,
            es_permanente: Boolean(formData.es_permanente),
            numero_cuotas: numCuotas,
            cuotas_restantes: restCuotas,
            numero_credito: formData.numero_credito || '',
            activo: formData.es_permanente ? (formData.activo ? 1 : 0) : (restCuotas > 0 && formData.activo ? 1 : 0)
        };

        descuentoMutation.mutate({ data: payload, editId: editDescuento?.id }, { onSuccess: () => resetForm() });
    };

    const handleDelete = async (item) => {
        const ok = await confirm({
            title: '¿Eliminar descuento?',
            message: 'Se quitará este descuento del empleado.',
            confirmLabel: 'Sí, eliminar',
            variant: 'danger'
        });
        if (ok) deleteDescuentoMutation.mutate(item.id);
    };

    if (!visible) return null;

    if (!selected) {
        return (
            <div className="py-16 text-center border-2 border-dashed border-slate-200 rounded-2xl">
                <Wallet size={32} className="mx-auto text-slate-300 mb-2" />
                <p className="text-xs font-bold text-slate-400">Guarda el empleado primero para asignar descuentos</p>
            </div>
        );
    }

    const safeCatalog = Array.isArray(descuentosCatalogo) ? descuentosCatalogo : [];
    const safeAssigned = Array.isArray(descuentosAsignados) ? descuentosAsignados : [];

    const editingWasFinalized = editDescuento && (
        Number(editDescuento.activo) === 0 ||
        (!editDescuento.es_permanente && Number(editDescuento.cuotas_restantes) <= 0)
    );

    return (
        <div className="space-y-4 animate-in fade-in slide-in-from-left-2 duration-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                    <Wallet size={16} className="text-indigo-600" />
                    <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Descuentos Programados</h3>
                </div>
                {!showForm && (
                    <button
                        type="button"
                        onClick={() => { resetForm(); setShowForm(true); }}
                        className="flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700"
                    >
                        <Plus size={14} /> Agregar Descuento
                    </button>
                )}
            </div>

            {showForm && (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                    {editingWasFinalized && (
                        <div className="flex items-start gap-2 p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                            <span>
                                Este descuento figura como <strong>Finalizado</strong> (0 cuotas restantes o inactivo) y no se aplicará en nuevas planillas hasta asignar cuotas pendientes o marcarlo como permanente y activo.
                            </span>
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className={LABEL_CLS}>Descuento</label>
                            <select
                                value={formData.descuento_id}
                                onChange={(e) => setFormData({ ...formData, descuento_id: e.target.value })}
                                required
                                className={FIELD_CLS}
                            >
                                <option value="">Seleccionar...</option>
                                {safeCatalog.map((d) => (
                                    <option key={d.id} value={d.id}>{d.codigo} - {d.descripcion}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={LABEL_CLS}>Quincena</label>
                            <select
                                value={formData.quincena}
                                onChange={(e) => setFormData({ ...formData, quincena: e.target.value })}
                                className={FIELD_CLS}
                            >
                                <option value="primera">Primera</option>
                                <option value="segunda">Segunda</option>
                                <option value="ambas">Ambas</option>
                            </select>
                        </div>
                        <div>
                            <label className={LABEL_CLS}>Valor</label>
                            <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">$</span>
                                <MoneyInput
                                    step="0.01"
                                    value={formData.valor}
                                    onChange={(e) => setFormData({ ...formData, valor: parseFloat(e.target.value) || 0 })}
                                    required
                                    className={`${FIELD_CLS} pl-7`}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-slate-200">
                        <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-slate-700">
                            <input
                                type="checkbox"
                                checked={Boolean(formData.es_permanente)}
                                onChange={(e) => setFormData((prev) => ({
                                    ...prev,
                                    es_permanente: e.target.checked,
                                    numero_cuotas: e.target.checked ? '' : (prev.numero_cuotas || '1'),
                                    cuotas_restantes: e.target.checked ? '' : (prev.cuotas_restantes || prev.numero_cuotas || '1')
                                }))}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className="inline-flex items-center gap-1">
                                <InfinityIcon size={14} className="text-indigo-600" />
                                Descuento permanente (sin límite de cuotas)
                            </span>
                        </label>

                        {editDescuento && (
                            <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-slate-700">
                                <input
                                    type="checkbox"
                                    checked={Boolean(formData.activo)}
                                    onChange={(e) => setFormData({ ...formData, activo: e.target.checked })}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span>Activo en planilla</span>
                            </label>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                            <label className={LABEL_CLS}>N° Cuotas</label>
                            <input
                                type="number"
                                min="1"
                                disabled={formData.es_permanente}
                                value={formData.es_permanente ? '' : formData.numero_cuotas}
                                placeholder={formData.es_permanente ? '∞ Permanente' : '1'}
                                onChange={(e) => handleNumeroCuotasChange(e.target.value)}
                                className={`${FIELD_CLS} ${formData.es_permanente ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : ''}`}
                            />
                        </div>
                        <div>
                            <label className={LABEL_CLS}>Cuotas Restantes</label>
                            <input
                                type="number"
                                min="0"
                                disabled={formData.es_permanente}
                                value={formData.es_permanente ? '' : formData.cuotas_restantes}
                                placeholder={formData.es_permanente ? '∞ Permanente' : '1'}
                                onChange={(e) => handleCuotasRestantesChange(e.target.value)}
                                className={`${FIELD_CLS} ${formData.es_permanente ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : ''}`}
                            />
                        </div>
                        <div>
                            <label className={LABEL_CLS}>N° Crédito</label>
                            <input
                                type="text"
                                value={formData.numero_credito}
                                onChange={(e) => setFormData({ ...formData, numero_credito: e.target.value })}
                                placeholder="N° crédito"
                                className={FIELD_CLS}
                            />
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={resetForm} className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-700">Cancelar</button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={descuentoMutation.isPending}
                            className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold disabled:opacity-50"
                        >
                            {descuentoMutation.isPending ? 'Guardando...' : (editDescuento ? 'Actualizar' : 'Agregar')}
                        </button>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs min-w-[640px]">
                    <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                            <th className="text-left px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Descuento</th>
                            <th className="text-left px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Quincena</th>
                            <th className="text-right px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Valor</th>
                            <th className="text-center px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Cuotas</th>
                            <th className="text-center px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Restantes</th>
                            <th className="text-left px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">N° Crédito</th>
                            <th className="text-center px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Estado</th>
                            <th className="px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {safeAssigned.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="text-center py-8 text-slate-400 italic">Sin descuentos asignados</td>
                            </tr>
                        ) : safeAssigned.map((d) => {
                            const isPerm = Boolean(d.es_permanente);
                            const rest = Number(d.cuotas_restantes ?? 0);
                            const isFinalized = Number(d.activo) === 0 || (!isPerm && rest <= 0);
                            const isLastCuota = !isFinalized && !isPerm && rest === 1;

                            return (
                                <tr
                                    key={d.id}
                                    className={`border-b border-slate-100 ${isFinalized ? 'bg-red-50/40 hover:bg-red-50/60' : 'hover:bg-slate-50'}`}
                                >
                                    <td className="px-3 py-2 font-bold text-slate-700">
                                        {d.descuento_nombre || d.descuento_codigo}
                                    </td>
                                    <td className="px-3 py-2 text-slate-500 capitalize">{d.quincena}</td>
                                    <td className="px-3 py-2 text-right font-bold text-slate-700">
                                        <Money value={d.valor} />
                                    </td>
                                    <td className="px-3 py-2 text-center text-slate-600">
                                        {isPerm ? <span className="font-bold text-indigo-600">∞</span> : d.numero_cuotas}
                                    </td>
                                    <td className="px-3 py-2 text-center text-slate-600">
                                        {isPerm ? <span className="font-bold text-indigo-600">∞</span> : d.cuotas_restantes}
                                    </td>
                                    <td className="px-3 py-2 text-slate-500">
                                        {d.numero_credito || <span className="text-slate-300">-</span>}
                                    </td>
                                    <td className="px-3 py-2 text-center">
                                        <div className="inline-flex flex-col items-center gap-0.5">
                                            {isFinalized ? (
                                                <span className="text-[9px] font-extrabold uppercase tracking-wide text-red-700 bg-red-100 border border-red-200 px-1.5 py-0.5 rounded">
                                                    Finalizado
                                                </span>
                                            ) : isPerm ? (
                                                <span className="text-[9px] font-extrabold uppercase tracking-wide text-indigo-700 bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 rounded">
                                                    Permanente
                                                </span>
                                            ) : (
                                                <span className="text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded">
                                                    Activo
                                                </span>
                                            )}
                                            {isLastCuota && (
                                                <span className="text-[8.5px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.2 rounded">
                                                    Última cuota
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-3 py-2">
                                        <div className="flex items-center justify-center gap-1">
                                            <button type="button" onClick={() => handleEdit(d)} title="Editar" className="p-1 text-slate-600 hover:text-indigo-600 rounded">
                                                <Edit size={13} />
                                            </button>
                                            <button type="button" onClick={() => handleDelete(d)} title="Eliminar" className="p-1 text-slate-600 hover:text-red-600 rounded">
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default EmpleadoDescuentosTab;
