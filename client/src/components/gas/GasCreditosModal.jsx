import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { CreditCard, X, Plus, Trash2, Save, Loader2, Link2, Unlink, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import SearchableSelect from '../ui/SearchableSelect';
import Money, { MoneyInput } from '../ui/Money';
import { unwrapList } from '../../utils/apiUtils';
import GasCreditoLinkSaleModal from './GasCreditoLinkSaleModal';

const GasCreditosModal = ({
    isOpen,
    onClose,
    isDirty,
    estado,
    creditos = [],
    fuelProducts = [],
    lubricantProducts = [],
    branchId,
    closeoutId,
    creditosAfectanCxc = false,
    creditosDesdeFecha,
    toDateStrDDMMYYYY,
    loadCustomers,
    despachadoresOptions = [],
    handleCreditoChange,
    handleRemoveCredito,
    handleAddCreditoRow,
    creditosTotal = 0,
    handleSaveSection,
    isSaving = false,
    onSyncCreditoRow
}) => {
    const queryClient = useQueryClient();
    const { data: fetchedLubricants = [] } = useQuery({
        queryKey: ['products-lubricants-modal', branchId, closeoutId],
        queryFn: async () => unwrapList(await axios.get('/api/products/lubricants', {
            params: {
                branch_id: branchId || undefined,
                closeout_id: closeoutId || undefined
            }
        })),
        enabled: isOpen && (!lubricantProducts || lubricantProducts.length === 0)
    });

    const allLubricants = useMemo(() => {
        if (lubricantProducts && lubricantProducts.length > 0) return lubricantProducts;
        return (Array.isArray(fetchedLubricants) ? fetchedLubricants : []).map(p => ({
            id: p.id,
            codigo: p.codigo,
            descripcion: p.descripcion || p.nombre,
            precio: parseFloat(p.precio_unitario) || 0
        }));
    }, [lubricantProducts, fetchedLubricants]);

    const [productType, setProductType] = useState('combustible');
    const [linkingCredito, setLinkingCredito] = useState(null);
    const [unlinkingId, setUnlinkingId] = useState(null);

    const hasLinkedRows = useMemo(
        () => (Array.isArray(creditos) ? creditos : []).some(c => Boolean(c.sale_id)),
        [creditos]
    );
    const showDteColumn = Boolean(creditosAfectanCxc || hasLinkedRows);

    const isPersistedRowId = (rowId) => {
        if (!rowId || typeof rowId === 'string') return /^\d+$/.test(String(rowId || '')) && Number(rowId) < 1000000000000;
        return Number.isInteger(rowId) && rowId > 0 && rowId < 1000000000000;
    };

    const handleUnlinkCredito = async (credito) => {
        if (!closeoutId || !isPersistedRowId(credito?.id)) return;
        const sameSaleCount = credito?.sale_id
            ? creditos.filter(c => Number(c.sale_id) === Number(credito.sale_id)).length
            : 1;
        let unlinkGroup = false;
        if (sameSaleCount > 1) {
            unlinkGroup = window.confirm(
                `Este DTE (${credito.linked_numero_control || '#' + credito.sale_id}) está vinculado a ${sameSaleCount} vales en este cierre.\n\n` +
                `Aceptar: Desvincular los ${sameSaleCount} vales.\nCancelar: Desvincular solo el vale actual.`
            );
        }
        setUnlinkingId(credito.id);
        try {
            const res = await axios.delete(
                `/api/gas-station/closeouts/${closeoutId}/creditos/${credito.id}/link-sale`,
                { params: unlinkGroup ? { group: '1' } : undefined }
            );
            toast.success(res.data?.message || 'Vínculo con DTE eliminado');
            queryClient.invalidateQueries({ queryKey: ['gas-credito-linkable-sales'] });
            if (Array.isArray(res.data?.creditos)) {
                onSyncCreditoRow?.(res.data.creditos);
            } else if (res.data?.credito) {
                onSyncCreditoRow?.(res.data.credito);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Error al desvincular DTE');
        } finally {
            setUnlinkingId(null);
        }
    };

    const handleToggleProductType = () => {
        if (estado === 'cerrado') return;
        setProductType(prev => prev === 'lubricante' ? 'combustible' : 'lubricante');
    };

    const currentProducts = productType === 'lubricante' ? allLubricants : fuelProducts;

    if (!isOpen) return null;

    const handleRowEnter = (index) => {
        if (estado === 'cerrado') return;
        if (index === creditos.length - 1) {
            handleAddCreditoRow();
            setTimeout(() => {
                const inputs = document.querySelectorAll('[data-credito-first="true"]');
                const target = inputs[inputs.length - 1];
                if (target) {
                    target.focus();
                    target.select?.();
                    target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
                }
            }, 60);
        } else {
            const inputs = document.querySelectorAll('[data-credito-first="true"]');
            const target = inputs[index + 1];
            if (target) {
                target.focus();
                target.select?.();
                target.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
            }
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-8 pb-8">
                        <div className="fixed inset-0 bg-black/40" onClick={onClose} />
                        <div className="relative bg-white rounded-2xl shadow-2xl w-[95%] max-w-6xl min-h-[50vh] max-h-[95vh] flex flex-col">
                            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 shrink-0">
                                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                                    <CreditCard size={16} className="text-indigo-600" />
                                    Créditos del Turno
                                    {creditosAfectanCxc ? (
                                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                            ✓ Afecta CxC {creditosDesdeFecha ? `(desde ${toDateStrDDMMYYYY(creditosDesdeFecha)})` : ''}
                                        </span>
                                    ) : (
                                        <span className="text-[10px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">
                                            Solo control de turno (no afecta CxC)
                                        </span>
                                    )}
                                    {isDirty && estado !== 'cerrado' && (
                                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-full flex items-center gap-1 animate-pulse">
                                            ● Cambios sin guardar
                                        </span>
                                    )}
                                    {estado === 'cerrado' && (
                                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">Solo lectura</span>
                                    )}
                                </h3>
                                <button
                                    onClick={onClose}
                                    className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors"
                                >
                                    <X size={16} className="text-slate-400" />
                                </button>
                            </div>
                            <div className="overflow-auto px-4 pb-4 flex-1">
                                <table className="w-full text-left border-collapse table-cards">
                                    <thead>
                                        <tr className="text-[9px] font-bold text-slate-500 uppercase tracking-wider bg-slate-50 sticky top-0 z-10">
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-24">Documento</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-16">Tipo</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-36">Cliente</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 min-w-[210px]">
                                                <div className="flex items-center justify-between gap-1.5">
                                                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                                                        Producto <span className={productType === 'lubricante' ? 'text-amber-600' : 'text-indigo-600'}>({productType === 'lubricante' ? 'Lubricantes' : 'Combustibles'})</span>
                                                    </span>
                                                    {estado !== 'cerrado' && (
                                                        <button
                                                            type="button"
                                                            onClick={handleToggleProductType}
                                                            className="text-[9px] font-bold text-indigo-600 hover:text-indigo-800 underline normal-case cursor-pointer whitespace-nowrap"
                                                            title={`Cambiar catálogo a ${productType === 'lubricante' ? 'combustibles' : 'lubricantes'}`}
                                                        >
                                                            Cambiar a {productType === 'lubricante' ? 'Combustibles' : 'Lubricantes'}
                                                        </button>
                                                    )}
                                                </div>
                                            </th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-44">Despachador</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-20 text-right">Cantidad</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-20 text-right">Precio</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-20 text-right">Monto</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-20">Placa</th>
                                            <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-20">Kilometraje</th>
                                            {showDteColumn && <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-28">DTE</th>}
                                            {estado !== 'cerrado' && <th className="px-1.5 py-1 bg-slate-50 border-b border-slate-100 w-6"></th>}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50 text-[11px]">
                                        {creditos.length === 0 && (
                                            <tr>
                                                <td colSpan={11 + (showDteColumn ? 1 : 0) + (estado !== 'cerrado' ? 1 : 0)} className="px-2 py-3 text-center text-[10px] text-slate-400">
                                                    Sin registros de créditos
                                                </td>
                                            </tr>
                                        )}
                                        {creditos.map((c, index) => {
                                            const isLinkedToDte = Boolean(c.sale_id);
                                            const persisted = isPersistedRowId(c.id);
                                            const shortCtrl = c.linked_numero_control
                                                ? String(c.linked_numero_control).slice(-8)
                                                : `#${c.sale_id}`;
                                            return (
                                                <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                                                    <td className="px-1.5 py-1" data-label="Documento">
                                                        <input
                                                            type="text"
                                                            data-credito-first="true"
                                                            value={c.documento}
                                                            placeholder="Documento"
                                                            onChange={(e) => handleCreditoChange(c.id, 'documento', e.target.value)}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        />
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Tipo">
                                                        <select
                                                            value={c.tipo_documento || 'FAC'}
                                                            onChange={(e) => handleCreditoChange(c.id, 'tipo_documento', e.target.value)}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        >
                                                            <option value="FAC">FAC</option>
                                                            <option value="CCF">CCF</option>
                                                        </select>
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Cliente">
                                                        <SearchableSelect
                                                            loadOptions={loadCustomers({ es_credito: 1 })}
                                                            value={c.cliente_id}
                                                            onChange={(e, opt) => {
                                                                handleCreditoChange(c.id, 'cliente_id', e.target.value);
                                                                handleCreditoChange(c.id, 'cliente_nombre', opt ? opt.nombre : '');
                                                            }}
                                                            disabled={estado === 'cerrado' || isLinkedToDte}
                                                            placeholder="Buscar cliente..."
                                                            valueKey="id"
                                                            labelKey="nombre"
                                                            displayKey="nombre"
                                                            codeKey="nrc"
                                                            codeLabel="NRC"
                                                            selectedLabel={c.cliente_nombre}
                                                            dropdownWidth={420}
                                                        />
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Producto">
                                                        <select
                                                            value={c.producto_codigo || ''}
                                                            onChange={(e) => {
                                                                const cod = e.target.value;
                                                                const prod = currentProducts.find(p => p.codigo === cod)
                                                                    || allLubricants.find(p => p.codigo === cod)
                                                                    || fuelProducts.find(p => p.codigo === cod);
                                                                handleCreditoChange(c.id, 'producto_codigo', cod);
                                                                handleCreditoChange(c.id, 'producto_descripcion', prod ? prod.descripcion : '');
                                                                handleCreditoChange(c.id, 'producto_tipo', productType);
                                                            }}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        >
                                                            <option value="">Seleccionar {productType === 'lubricante' ? 'lubricante' : 'combustible'}...</option>
                                                            {(Array.isArray(currentProducts) ? currentProducts : []).map(p => (
                                                                <option key={p.codigo} value={p.codigo}>{p.codigo} — {p.descripcion}</option>
                                                            ))}
                                                            {c.producto_codigo && !currentProducts.some(p => p.codigo === c.producto_codigo) && (
                                                                <option value={c.producto_codigo}>{c.producto_codigo} — {c.producto_descripcion || c.producto_codigo}</option>
                                                            )}
                                                        </select>
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Despachador">
                                                        <select
                                                            value={c.despachador_id || ''}
                                                            onChange={(e) => handleCreditoChange(c.id, 'despachador_id', e.target.value)}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        >
                                                            {despachadoresOptions.length === 0 && <option value="">Sin despachador</option>}
                                                            {despachadoresOptions.map(d => (
                                                                <option key={d.id} value={d.id}>{d.label}</option>
                                                            ))}
                                                        </select>
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Cantidad">
                                                        <input
                                                            type="number"
                                                            step="0.00001"
                                                            min="0"
                                                            value={c.cantidad}
                                                            onChange={(e) => {
                                                                const cant = parseFloat(e.target.value) || 0;
                                                                handleCreditoChange(c.id, 'cantidad', cant);
                                                                const monto = parseFloat(c.monto) || 0;
                                                                handleCreditoChange(c.id, 'precio', cant > 0 ? monto / cant : 0);
                                                            }}
                                                            onFocus={(e) => e.target.select()}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    const next = e.currentTarget.closest('tr')?.querySelector('[data-credito-monto="true"]');
                                                                    next?.focus();
                                                                    next?.select?.();
                                                                }
                                                            }}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20 text-right font-mono"
                                                        />
                                                    </td>
                                                    <td className="px-1.5 py-1 text-right font-mono font-bold text-indigo-600" data-label="Precio">
                                                        {parseFloat(c.cantidad) > 0 ? <Money value={parseFloat(c.monto) / parseFloat(c.cantidad)} /> : <Money value={0} />}
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Monto">
                                                    <MoneyInput
                                                        data-credito-monto="true"
                                                        step="0.01"
                                                        min="0"
                                                        value={c.monto}
                                                        onChange={(e) => {
                                                            const monto = parseFloat(e.target.value) || 0;
                                                            handleCreditoChange(c.id, 'monto', monto);
                                                            const cant = parseFloat(c.cantidad) || 0;
                                                            handleCreditoChange(c.id, 'precio', cant > 0 ? monto / cant : 0);
                                                        }}
                                                        onFocus={(e) => e.target.select()}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                                e.preventDefault();
                                                                if (e.ctrlKey || e.metaKey) return handleRowEnter(index);
                                                                const next = e.currentTarget.closest('tr')?.querySelector('[data-credito-placa="true"]');
                                                                next?.focus(); next?.select?.();
                                                            }
                                                        }}
                                                        disabled={estado === 'cerrado' || isLinkedToDte}
                                                        className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20 text-right font-mono disabled:bg-slate-100"
                                                    />
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Placa">
                                                        <input
                                                            type="text"
                                                            data-credito-placa="true"
                                                            value={c.placa}
                                                            placeholder="Placa"
                                                            onChange={(e) => handleCreditoChange(c.id, 'placa', e.target.value)}
                                                            onFocus={(e) => e.target.select()}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    if (e.ctrlKey || e.metaKey) return handleRowEnter(index);
                                                                    const next = e.currentTarget.closest('tr')?.querySelector('[data-credito-km="true"]');
                                                                    next?.focus(); next?.select?.();
                                                                }
                                                            }}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        />
                                                    </td>
                                                    <td className="px-1.5 py-1" data-label="Kilometraje">
                                                        <input
                                                            type="text"
                                                            data-credito-km="true"
                                                            value={c.kilometraje}
                                                            placeholder="KM"
                                                            onChange={(e) => handleCreditoChange(c.id, 'kilometraje', e.target.value)}
                                                            onFocus={(e) => e.target.select()}
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    handleRowEnter(index);
                                                                }
                                                            }}
                                                            disabled={estado === 'cerrado'}
                                                            className="w-full bg-white border border-slate-200 rounded text-[11px] py-0.5 px-1 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                        />
                                                    </td>
                                                    {showDteColumn && (
                                                        <td className="px-1.5 py-1 whitespace-nowrap" data-label="DTE">
                                                            {isLinkedToDte ? (
                                                                <div className="inline-flex items-center gap-1">
                                                                    <span
                                                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                                        title={
                                                                            Number(c.linked_sale_payment_condition) === 1
                                                                                ? `Vinculado a DTE de Contado ${c.linked_numero_control || 'DTE #' + c.sale_id} (ya facturado).`
                                                                                : `Vinculado a DTE al Crédito ${c.linked_numero_control || 'DTE #' + c.sale_id}. En CxC se muestra este vale y se oculta el DTE duplicado.`
                                                                        }
                                                                    >
                                                                        <CheckCircle2 size={10} />
                                                                        DTE {shortCtrl}
                                                                    </span>
                                                                    {estado !== 'cerrado' && persisted && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleUnlinkCredito(c)}
                                                                            disabled={unlinkingId === c.id}
                                                                            className="p-0.5 text-slate-400 hover:text-rose-600 transition-colors"
                                                                            title="Desvincular de DTE"
                                                                        >
                                                                            {unlinkingId === c.id ? <Loader2 size={11} className="animate-spin" /> : <Unlink size={11} />}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <div className="inline-flex items-center gap-1">
                                                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                                        Pendiente
                                                                    </span>
                                                                    {estado !== 'cerrado' && persisted && c.cliente_id && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setLinkingCredito(c)}
                                                                            className="p-0.5 text-indigo-500 hover:text-indigo-700 transition-colors"
                                                                            title="Vincular manualmente a un DTE existente"
                                                                        >
                                                                            <Link2 size={11} />
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </td>
                                                    )}
                                                    {estado !== 'cerrado' && (
                                                        <td className="px-1.5 py-1 text-center" data-label="">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    if (isLinkedToDte) {
                                                                        toast.error('Desvincule el DTE antes de eliminar este crédito');
                                                                        return;
                                                                    }
                                                                    handleRemoveCredito(c.id);
                                                                }}
                                                                className={`p-0.5 transition-colors ${isLinkedToDte ? 'text-slate-300 cursor-not-allowed' : 'text-slate-600 hover:text-red-500'}`}
                                                                title={isLinkedToDte ? 'Desvincule el DTE primero' : 'Eliminar'}
                                                            >
                                                                <Trash2 size={11} />
                                                            </button>
                                                        </td>
                                                    )}
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    {estado !== 'cerrado' && (
                                        <tfoot className="bg-slate-50 border-t border-slate-100">
                                            <tr>
                                                <td colSpan={12 + (showDteColumn ? 1 : 0)} className="px-2 py-1">
                                                    <div className="flex items-center justify-between">
                                                        <button
                                                            onClick={handleAddCreditoRow}
                                                            className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
                                                        >
                                                            <Plus size={14} />
                                                            Agregar Crédito
                                                        </button>
                                                        <div className="flex items-center gap-4">
                                                            <span className="text-xs text-slate-500">
                                                                Total Créditos: <strong className="text-red-600 font-mono text-sm"><Money value={creditosTotal} /></strong>
                                                            </span>
                                                            <button
                                                                onClick={() => handleSaveSection('creditos')}
                                                                disabled={isSaving}
                                                                className={`flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-xl transition-all disabled:opacity-50 ${
                                                                    isDirty
                                                                        ? 'text-white bg-amber-600 hover:bg-amber-700 shadow-md shadow-amber-500/20 ring-2 ring-amber-400/50 animate-pulse'
                                                                        : 'text-white bg-indigo-600 hover:bg-indigo-700'
                                                                }`}
                                                            >
                                                                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                                                {isSaving ? 'Guardando...' : (isDirty ? 'Guardar Créditos (Pendiente)' : 'Guardar Créditos')}
                                                            </button>
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>
                        </div>
                    <GasCreditoLinkSaleModal
                        open={Boolean(linkingCredito)}
                        onClose={() => setLinkingCredito(null)}
                        closeoutId={closeoutId}
                        credito={linkingCredito}
                        allCreditos={creditos}
                        onLinked={(resData) => {
                            if (Array.isArray(resData?.creditos)) {
                                onSyncCreditoRow?.(resData.creditos);
                            } else if (resData?.credito) {
                                onSyncCreditoRow?.(resData.credito);
                            }
                        }}
                    />
                    </div>
    );
};

export default GasCreditosModal;
