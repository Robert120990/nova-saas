import { useState, useMemo, useEffect } from 'react';
import { Loader2, Egg, Package, Plus, CheckCircle2, ArrowLeft } from 'lucide-react';
import Money, { MoneyInput } from '../ui/Money';
import { formatDate } from '../../utils/dateUtils';

const UNITS_PER_CARTON = 30;
const CARTONS_PER_BOX = 12;
const UNITS_PER_BOX = 360;

const MODE_OPTIONS = [
    { key: 'tarima_completa', label: 'Tarima Completa' },
    { key: 'tarima_parcial', label: 'Tarima Parcial (Cajas)' },
    { key: 'carton', label: 'Por Cartón (30 u.)' },
    { key: 'unidad', label: 'Por Unidad (Huevo)' },
    { key: 'mixto', label: 'Mixto (Cj + Ct + U.)' }
];

function formatAvailSummary(t) {
    const parts = [];
    if ((t.available_boxes || 0) > 0) parts.push(`${t.available_boxes} cjs`);
    if ((t.available_loose_cartons || 0) > 0) parts.push(`${t.available_loose_cartons} cart.`);
    if ((t.available_loose_units || 0) > 0) parts.push(`${t.available_loose_units} u.`);
    return parts.length > 0 ? parts.join(' + ') : '0 u.';
}

export default function PosShellEggTab({
    shellLots = [],
    isLoading = false,
    search = '',
    onSelectShellEgg
}) {
    const [selectedTarimaCtx, setSelectedTarimaCtx] = useState(null);
    const [saleMode, setSaleMode] = useState('tarima_parcial');
    const [qtyBoxes, setQtyBoxes] = useState('1');
    const [qtyCartons, setQtyCartons] = useState('1');
    const [qtyUnits, setQtyUnits] = useState('1');
    const [unitPrice, setUnitPrice] = useState('');

    const filteredLots = useMemo(() => {
        const list = Array.isArray(shellLots) ? shellLots : [];
        const q = search.trim().toLowerCase();
        if (!q) return list;
        return list.filter((lot) => {
            const hay = [
                lot.provider_lot,
                lot.provider_name,
                lot.egg_type,
                lot.egg_size,
                lot.egg_color,
                ...(Array.isArray(lot.tarimas) ? lot.tarimas.map((t) => `${t.barcode} #${t.tarima_number}`) : [])
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return hay.includes(q);
        });
    }, [shellLots, search]);

    useEffect(() => {
        if (!selectedTarimaCtx) return;
        const { tarima, lot } = selectedTarimaCtx;
        const refBoxPrice = Number(lot?.unit_cost_per_box || 0);
        if (saleMode === 'tarima_completa') {
            setQtyBoxes(String(tarima.available_boxes || 0));
            setQtyCartons(String(tarima.available_loose_cartons || 0));
            setQtyUnits(String(tarima.available_loose_units || 0));
            if (!unitPrice && refBoxPrice > 0) {
                const equivBoxes = (tarima.available_total_units || 0) / UNITS_PER_BOX;
                setUnitPrice((refBoxPrice * equivBoxes).toFixed(2));
            }
        } else if (saleMode === 'tarima_parcial') {
            const defB = tarima.available_boxes > 0 ? Math.min(1, tarima.available_boxes) : 0;
            setQtyBoxes(String(defB));
            setQtyCartons('0');
            setQtyUnits('0');
            if (!unitPrice && refBoxPrice > 0) setUnitPrice(refBoxPrice.toFixed(2));
        } else if (saleMode === 'carton') {
            setQtyBoxes('0');
            setQtyCartons(String(tarima.available_total_cartons > 0 ? 1 : 0));
            setQtyUnits('0');
            if (refBoxPrice > 0 && (!unitPrice || parseFloat(unitPrice) === refBoxPrice)) {
                setUnitPrice((refBoxPrice / CARTONS_PER_BOX).toFixed(2));
            }
        } else if (saleMode === 'unidad') {
            setQtyBoxes('0');
            setQtyCartons('0');
            setQtyUnits(String(tarima.available_total_units > 0 ? 1 : 0));
            if (refBoxPrice > 0 && (!unitPrice || parseFloat(unitPrice) === refBoxPrice)) {
                setUnitPrice((refBoxPrice / UNITS_PER_BOX).toFixed(4));
            }
        }
    }, [saleMode, selectedTarimaCtx]);

    const openTarimaConfig = (lot, tarima) => {
        const defaultMode = (tarima.available_boxes || 0) > 0
            ? 'tarima_parcial'
            : ((tarima.available_total_cartons || 0) > 0 ? 'carton' : 'unidad');
        setSelectedTarimaCtx({ lot, tarima });
        setSaleMode(defaultMode);
        setQtyBoxes(defaultMode === 'tarima_parcial' ? '1' : '0');
        setQtyCartons(defaultMode === 'carton' ? '1' : '0');
        setQtyUnits(defaultMode === 'unidad' ? '1' : '0');
        const baseBoxCost = Number(lot?.unit_cost_per_box || 0);
        if (baseBoxCost > 0) {
            if (defaultMode === 'tarima_parcial') setUnitPrice(baseBoxCost.toFixed(2));
            else if (defaultMode === 'carton') setUnitPrice((baseBoxCost / CARTONS_PER_BOX).toFixed(2));
            else setUnitPrice((baseBoxCost / UNITS_PER_BOX).toFixed(4));
        } else {
            setUnitPrice('');
        }
    };

    if (isLoading) {
        return (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-3">
                <Loader2 size={32} className="animate-spin text-amber-500" />
                <span className="text-xs font-bold uppercase tracking-wider">Cargando tarimas de huevo en cáscara...</span>
            </div>
        );
    }

    if (selectedTarimaCtx) {
        const { lot, tarima } = selectedTarimaCtx;
        const maxUnits = tarima.available_total_units || 0;
        const rawB = saleMode === 'tarima_completa' ? (tarima.available_boxes || 0) : (parseInt(qtyBoxes, 10) || 0);
        const rawC = saleMode === 'tarima_completa' ? (tarima.available_loose_cartons || 0) : (parseInt(qtyCartons, 10) || 0);
        const rawU = saleMode === 'tarima_completa' ? (tarima.available_loose_units || 0) : (parseInt(qtyUnits, 10) || 0);

        let requestedUnits = 0;
        if (saleMode === 'tarima_completa') requestedUnits = maxUnits;
        else if (saleMode === 'tarima_parcial') requestedUnits = Math.max(0, rawB) * UNITS_PER_BOX;
        else if (saleMode === 'carton') requestedUnits = Math.max(0, rawC) * UNITS_PER_CARTON;
        else if (saleMode === 'unidad') requestedUnits = Math.max(0, rawU);
        else requestedUnits = (Math.max(0, rawB) * UNITS_PER_BOX) + (Math.max(0, rawC) * UNITS_PER_CARTON) + Math.max(0, rawU);

        const canonBoxes = Math.floor(requestedUnits / UNITS_PER_BOX);
        const canonLooseCartons = Math.floor((requestedUnits % UNITS_PER_BOX) / UNITS_PER_CARTON);
        const canonLooseUnits = requestedUnits % UNITS_PER_CARTON;

        const estLbs = maxUnits > 0 && requestedUnits > 0
            ? (requestedUnits === maxUnits
                ? tarima.available_lbs
                : Math.min(tarima.available_lbs, Math.round((tarima.available_lbs / maxUnits) * requestedUnits * 100) / 100))
            : 0;

        const isExceeding = requestedUnits <= 0 || requestedUnits > maxUnits;
        const priceNum = parseFloat(unitPrice) || 0;

        let billingQty = 1;
        let billingUnitLabel = 'Tarima';
        if (saleMode === 'tarima_parcial') {
            billingQty = rawB || 0;
            billingUnitLabel = 'Caja';
        } else if (saleMode === 'carton') {
            billingQty = rawC || 0;
            billingUnitLabel = 'Cartón (30u)';
        } else if (saleMode === 'unidad') {
            billingQty = rawU || 0;
            billingUnitLabel = 'Unidad (Huevo)';
        } else if (saleMode === 'tarima_completa') {
            billingQty = 1;
            billingUnitLabel = 'Tarima completa';
        } else {
            billingQty = 1;
            billingUnitLabel = 'Lote mixto';
        }

        const lineSubtotal = Math.round(billingQty * priceNum * 100) / 100;

        const handleConfirm = () => {
            if (isExceeding) return;
            const breakdownParts = [];
            if (canonBoxes > 0) breakdownParts.push(`${canonBoxes} cjs`);
            if (canonLooseCartons > 0) breakdownParts.push(`${canonLooseCartons} cart.`);
            if (canonLooseUnits > 0) breakdownParts.push(`${canonLooseUnits} u.`);
            const breakdownLabel = breakdownParts.join(' + ');

            const descPrefix = saleMode === 'tarima_completa'
                ? `HUEVO EN CÁSCARA (${lot.egg_size || ''} ${lot.egg_color || ''}) · Tarima #${tarima.tarima_number} Completa (${breakdownLabel})`
                : saleMode === 'mixto'
                    ? `HUEVO EN CÁSCARA (${lot.egg_size || ''} ${lot.egg_color || ''}) · T#${tarima.tarima_number} (${breakdownLabel})`
                    : `HUEVO EN CÁSCARA (${lot.egg_size || ''} ${lot.egg_color || ''}) · ${billingUnitLabel} [Lote ${lot.provider_lot} · T#${tarima.tarima_number}]`;

            onSelectShellEgg?.({
                nombre: descPrefix.replace(/\s+/g, ' ').trim(),
                codigo: tarima.barcode || lot.provider_lot,
                cantidad: billingQty,
                precio: priceNum,
                egg_shell_sale: {
                    raw_material_id: lot.raw_material_id,
                    provider_lot: lot.provider_lot,
                    tarima_number: tarima.tarima_number,
                    barcode: tarima.barcode,
                    boxes_count: canonBoxes,
                    cartons_count: canonLooseCartons,
                    units_count: canonLooseUnits,
                    total_units: requestedUnits,
                    max_avail_units: maxUnits,
                    max_avail_lbs: tarima.available_lbs,
                    quantity_lbs: estLbs,
                    sale_unit_mode: saleMode,
                    unit_label: billingUnitLabel,
                    breakdown_label: breakdownLabel
                }
            });
        };

        return (
            <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <button
                        type="button"
                        onClick={() => setSelectedTarimaCtx(null)}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                        <ArrowLeft size={14} /> Volver a Tarimas
                    </button>
                    <div className="text-right">
                        <p className="text-xs font-black text-slate-900">
                            {lot.provider_lot} · Tarima #{String(tarima.tarima_number).padStart(2, '0')}
                        </p>
                        <p className="text-[11px] font-semibold text-emerald-700">
                            Disponible: {formatAvailSummary(tarima)} ({tarima.available_total_units.toLocaleString()} huevos · {tarima.available_lbs} Lbs)
                        </p>
                    </div>
                </div>

                <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase block mb-2">
                        1. Modalidad de Venta
                    </label>
                    <div className="flex flex-wrap gap-2">
                        {MODE_OPTIONS.map((m) => (
                            <button
                                key={m.key}
                                type="button"
                                onClick={() => setSaleMode(m.key)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                    saleMode === m.key
                                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    {(saleMode === 'tarima_parcial' || saleMode === 'mixto') && (
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                Cajas (Máx: {tarima.available_boxes})
                            </label>
                            <input
                                type="number"
                                min="0"
                                max={tarima.available_boxes}
                                value={qtyBoxes}
                                onChange={(e) => setQtyBoxes(e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-slate-900"
                            />
                        </div>
                    )}
                    {(saleMode === 'carton' || saleMode === 'mixto') && (
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                Cartones 30u (Máx: {tarima.available_total_cartons})
                            </label>
                            <input
                                type="number"
                                min="0"
                                max={tarima.available_total_cartons}
                                value={qtyCartons}
                                onChange={(e) => setQtyCartons(e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-slate-900"
                            />
                        </div>
                    )}
                    {(saleMode === 'unidad' || saleMode === 'mixto') && (
                        <div>
                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                Unidades / Huevos (Máx: {maxUnits})
                            </label>
                            <input
                                type="number"
                                min="0"
                                max={maxUnits}
                                value={qtyUnits}
                                onChange={(e) => setQtyUnits(e.target.value)}
                                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-slate-900"
                            />
                        </div>
                    )}
                    <div>
                        <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                            Precio por {billingUnitLabel} ($)
                        </label>
                        <MoneyInput
                            step="0.0001"
                            value={unitPrice}
                            onChange={(e) => setUnitPrice(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-[13px] font-bold text-right text-slate-900"
                        />
                    </div>
                </div>

                <div className={`rounded-2xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isExceeding ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50/70 border-amber-200 text-slate-800'
                }`}>
                    <div className="space-y-0.5 text-xs">
                        <p className="font-bold">
                            Descuento de inventario: <span className="text-amber-800">{canonBoxes} cjs + {canonLooseCartons} cart. + {canonLooseUnits} u.</span>
                        </p>
                        <p className="text-[11px] text-slate-600">
                            Total huevos: <strong>{requestedUnits.toLocaleString()} u.</strong> · Peso est.: <strong>{estLbs} Lbs</strong>
                            {isExceeding && <span className="ml-2 text-rose-700 font-bold">La cantidad debe estar entre 1 y {maxUnits} huevos disponibles.</span>}
                        </p>
                    </div>
                    <div className="flex items-center gap-4">
                        <div className="text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Subtotal Línea</span>
                            <span className="text-base font-black text-indigo-700">
                                <Money value={lineSubtotal} />
                            </span>
                        </div>
                        <button
                            type="button"
                            disabled={isExceeding || billingQty <= 0}
                            onClick={handleConfirm}
                            className="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm"
                        >
                            <Plus size={14} /> Agregar al Carrito
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (filteredLots.length === 0) {
        return (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2 text-center">
                <Package size={40} className="text-slate-300 mb-2" />
                <p className="text-sm font-bold text-slate-600">No hay tarimas de huevo en cáscara disponibles</p>
                <p className="text-xs text-slate-400 max-w-sm">
                    Verifique que los lotes de materia prima estén aprobados y cuenten con saldo disponible.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {filteredLots.map((lot) => (
                <div key={lot.raw_material_id} className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                        <div className="flex items-center gap-2.5">
                            <div className="p-2 bg-amber-100 text-amber-700 rounded-xl shrink-0">
                                <Egg size={18} />
                            </div>
                            <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono text-sm font-black text-slate-900">{lot.provider_lot}</span>
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold flex items-center gap-1">
                                        <CheckCircle2 size={10} /> Aprobado · {lot.available_tarimas_count} tarimas
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500">
                                    {lot.provider_name} · {lot.egg_size || ''} {lot.egg_color || ''} · Ingreso: {lot.fecha ? formatDate(lot.fecha) : '-'}
                                </p>
                            </div>
                        </div>
                        <div className="text-left sm:text-right text-xs font-bold text-slate-700">
                            <span>{lot.available_boxes} cjs disp.</span>
                            <span className="block text-[11px] text-slate-400">{lot.available_lbs} Lbs totales</span>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {(Array.isArray(lot.tarimas) ? lot.tarimas : []).map((t) => (
                            <div
                                key={t.tarima_number}
                                className="border border-slate-200 hover:border-amber-400 rounded-xl p-3 bg-slate-50/50 hover:bg-amber-50/30 transition-all flex flex-col justify-between gap-2"
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-black text-slate-900">
                                            Tarima #{String(t.tarima_number).padStart(2, '0')}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-600 text-[10px] font-bold uppercase">
                                            {t.storage_location || 'abajo'}
                                        </span>
                                    </div>
                                    <p className="text-[10px] font-mono text-slate-500 mt-0.5">{t.barcode}</p>
                                    <p className="text-xs font-bold text-emerald-700 mt-1.5">{formatAvailSummary(t)}</p>
                                    <p className="text-[10px] text-slate-500">
                                        {t.available_total_cartons} cart. ({t.available_total_units.toLocaleString()} huevos) · {t.available_lbs} Lbs
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => openTarimaConfig(lot, t)}
                                    className="w-full py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-colors"
                                >
                                    <Plus size={12} /> Vender Tarima / Cartón / Unid.
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
