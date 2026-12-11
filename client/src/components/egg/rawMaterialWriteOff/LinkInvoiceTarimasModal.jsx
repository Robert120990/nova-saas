import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import { X, Layers, AlertCircle, Send } from 'lucide-react';
import Money from '../../ui/Money';
import InvoicePickerSection from './InvoicePickerSection';
import ShrinkageDetailsSection from './ShrinkageDetailsSection';
import TarimaPickerSection from './TarimaPickerSection';
import {
    REASON_OPTIONS,
    UNITS_PER_CARTON,
    UNITS_PER_BOX,
    formatEggUnitsBreakdown,
    formatLbs,
    lbsToKg
} from './constants';
import { getApiErrorMessage } from '../../../utils/apiUtils';
import { formatDate } from '../../../utils/dateUtils';

function getTarimaAvailUnits(tarima) {
    if (tarima?.available_total_units !== undefined && tarima?.available_total_units !== null) {
        return Math.max(0, parseInt(tarima.available_total_units, 10) || 0);
    }
    return Math.max(0, ((parseInt(tarima?.available_boxes, 10) || 0) * UNITS_PER_BOX)
        + ((parseInt(tarima?.available_loose_cartons, 10) || 0) * UNITS_PER_CARTON)
        + (parseInt(tarima?.available_loose_units, 10) || 0));
}

function calcProportionalLbs(tarima, boxes, cartons, units = 0, fallbackLbsPerBox = 47.88) {
    const b = Math.max(0, parseInt(boxes, 10) || 0);
    const c = Math.max(0, parseInt(cartons, 10) || 0);
    const u = Math.max(0, parseInt(units, 10) || 0);
    const reqUnits = (b * UNITS_PER_BOX) + (c * UNITS_PER_CARTON) + u;
    const availUnits = getTarimaAvailUnits(tarima);
    if (reqUnits === availUnits && availUnits > 0) return tarima.available_lbs;
    if (availUnits > 0 && reqUnits > 0 && Number(tarima.available_lbs) > 0) {
        return Math.min(tarima.available_lbs, Math.round((tarima.available_lbs / availUnits) * reqUnits * 100) / 100);
    }
    const avgPerBox = tarima.avg_lbs_per_box || fallbackLbsPerBox || 47.88;
    const equivBoxes = reqUnits / UNITS_PER_BOX;
    return Math.min(tarima.available_lbs, Math.round(avgPerBox * equivBoxes * 100) / 100);
}

export default function LinkInvoiceTarimasModal({
    open,
    onClose,
    onSuccess,
    lots = [],
    initialLot = null,
    initialTarimaNumber = null,
    initialReasonType = 'venta_factura'
}) {
    const [reasonType, setReasonType] = useState('venta_factura');
    const [wasteSubtype, setWasteSubtype] = useState('averia_contenedor');
    const [containerLocation, setContainerLocation] = useState('');
    const [unitCostPerLb, setUnitCostPerLb] = useState('');
    const [referenceDoc, setReferenceDoc] = useState('');
    const [evidenceUrl, setEvidenceUrl] = useState('');
    const [invoiceMode, setInvoiceMode] = useState('system');
    const [selectedInvoice, setSelectedInvoice] = useState(null);
    const [manualInvoice, setManualInvoice] = useState({ invoice_number: '', customer_name: '' });
    const [selectedLotId, setSelectedLotId] = useState('');
    const [tarimaFilter, setTarimaFilter] = useState('');
    const [selectedTarimas, setSelectedTarimas] = useState({});
    const [notes, setNotes] = useState('');
    const costPrefilledRef = useRef(false);
    const wasOpenRef = useRef(false);

    const { data: meta = {} } = useQuery({
        queryKey: ['egg-tarima-writeoff-meta'],
        queryFn: async () => (await axios.get('/api/egg-industrial/tarima-writeoffs/meta')).data || {},
        enabled: open,
        staleTime: 5 * 60 * 1000
    });

    const availableLots = useMemo(() => {
        const list = Array.isArray(lots) ? lots : [];
        return list.filter(
            (l) => !l.is_depleted && !['anulado', 'cancelado'].includes(String(l.status || '').toLowerCase()) && parseFloat(l.stock_lbs || 0) > 0.01
        );
    }, [lots]);

    useEffect(() => {
        if (!open) {
            wasOpenRef.current = false;
            costPrefilledRef.current = false;
            return;
        }
        if (wasOpenRef.current) return;
        wasOpenRef.current = true;

        const startReason = initialReasonType || 'venta_factura';
        setReasonType(startReason);
        setWasteSubtype('averia_contenedor');
        setContainerLocation('');
        setUnitCostPerLb('');
        setReferenceDoc('');
        setEvidenceUrl('');
        setInvoiceMode('system');
        setSelectedInvoice(null);
        setManualInvoice({ invoice_number: '', customer_name: '' });
        setTarimaFilter('');
        setNotes('');

        const defaultLot = initialLot || availableLots[0] || null;
        if (defaultLot) {
            setSelectedLotId(String(defaultLot.id));
            if (initialTarimaNumber) {
                const list = Array.isArray(defaultLot.tarimas_available) ? defaultLot.tarimas_available : [];
                const target = list.find((t) => Number(t.tarima_number) === Number(initialTarimaNumber) && !t.is_depleted);
                if (target) {
                    const isMerma = startReason === 'merma_dano';
                    const initBoxes = isMerma ? Math.min(1, target.available_boxes) : target.available_boxes;
                    const initCartons = isMerma ? 0 : (target.available_loose_cartons || 0);
                    const initUnits = isMerma ? 0 : (target.available_loose_units || 0);
                    const fallbackAvg = Number(meta?.avg_lbs_per_box || defaultLot?.avg_lbs_per_box || 47.88);
                    const initLbs = getTarimaAvailUnits(target) > 0
                        ? calcProportionalLbs(target, initBoxes, initCartons, initUnits, fallbackAvg)
                        : target.available_lbs;
                    setSelectedTarimas({
                        [target.tarima_number]: {
                            tarima_number: target.tarima_number,
                            boxes_count: initBoxes,
                            cartons_count: initCartons,
                            units_count: initUnits,
                            sale_unit_mode: isMerma ? 'tarima_parcial' : 'tarima_completa',
                            quantity_lbs: initLbs
                        }
                    });
                    return;
                }
            }
        } else {
            setSelectedLotId('');
        }
        setSelectedTarimas({});
    }, [open, initialLot, initialTarimaNumber, initialReasonType, availableLots]);

    useEffect(() => {
        if (open && !costPrefilledRef.current && meta.default_cost_per_lb > 0) {
            costPrefilledRef.current = true;
            setUnitCostPerLb(String(meta.default_cost_per_lb));
        }
    }, [open, meta.default_cost_per_lb]);

    const currentLot = useMemo(
        () => availableLots.find((l) => String(l.id) === String(selectedLotId)) || null,
        [availableLots, selectedLotId]
    );

    const availTarimas = useMemo(() => {
        if (!currentLot || !Array.isArray(currentLot.tarimas_available)) return [];
        const q = tarimaFilter.trim().toLowerCase();
        return currentLot.tarimas_available.filter((t) => {
            if (t.is_depleted) return false;
            if (!q) return true;
            return (
                String(t.tarima_number).includes(q) ||
                String(t.barcode || '').toLowerCase().includes(q) ||
                String(t.storage_location || '').toLowerCase().includes(q)
            );
        });
    }, [currentLot, tarimaFilter]);

    const toggleTarima = (t) => {
        setSelectedTarimas((prev) => {
            const next = { ...prev };
            if (next[t.tarima_number]) {
                delete next[t.tarima_number];
            } else {
                const initBoxes = reasonType === 'merma_dano' ? Math.min(1, t.available_boxes) : t.available_boxes;
                const initCartons = reasonType === 'merma_dano' ? 0 : (t.available_loose_cartons || 0);
                const initUnits = reasonType === 'merma_dano' ? 0 : (t.available_loose_units || 0);
                const fallbackAvg = Number(meta?.avg_lbs_per_box || currentLot?.avg_lbs_per_box || 47.88);
                const initLbs = getTarimaAvailUnits(t) > 0
                    ? calcProportionalLbs(t, initBoxes, initCartons, initUnits, fallbackAvg)
                    : t.available_lbs;
                next[t.tarima_number] = {
                    tarima_number: t.tarima_number,
                    boxes_count: initBoxes,
                    cartons_count: initCartons,
                    units_count: initUnits,
                    sale_unit_mode: reasonType === 'merma_dano' ? 'tarima_parcial' : 'tarima_completa',
                    quantity_lbs: initLbs
                };
            }
            return next;
        });
    };

    const selectFullTarima = (t) => {
        setSelectedTarimas((prev) => ({
            ...prev,
            [t.tarima_number]: {
                tarima_number: t.tarima_number,
                boxes_count: t.available_boxes || 0,
                cartons_count: t.available_loose_cartons || 0,
                units_count: t.available_loose_units || 0,
                sale_unit_mode: 'tarima_completa',
                quantity_lbs: t.available_lbs
            }
        }));
    };

    const selectAllVisible = () => {
        const next = { ...selectedTarimas };
        availTarimas.forEach((t) => {
            next[t.tarima_number] = {
                tarima_number: t.tarima_number,
                boxes_count: t.available_boxes || 0,
                cartons_count: t.available_loose_cartons || 0,
                units_count: t.available_loose_units || 0,
                sale_unit_mode: 'tarima_completa',
                quantity_lbs: t.available_lbs
            };
        });
        setSelectedTarimas(next);
    };

    const updateTarimaField = (t, field, rawVal) => {
        const fallbackAvg = Number(meta?.avg_lbs_per_box || currentLot?.avg_lbs_per_box || 47.88);
        const availUnits = getTarimaAvailUnits(t);

        if (field === 'sale_unit_mode') {
            setSelectedTarimas((prev) => {
                const existing = prev[t.tarima_number];
                if (!existing) return prev;
                if (rawVal === 'tarima_completa') {
                    return {
                        ...prev,
                        [t.tarima_number]: {
                            ...existing,
                            sale_unit_mode: 'tarima_completa',
                            boxes_count: t.available_boxes || 0,
                            cartons_count: t.available_loose_cartons || 0,
                            units_count: t.available_loose_units || 0,
                            quantity_lbs: t.available_lbs
                        }
                    };
                }
                if (rawVal === 'tarima_parcial') {
                    const b = Math.min(1, t.available_boxes || 0);
                    return {
                        ...prev,
                        [t.tarima_number]: {
                            ...existing,
                            sale_unit_mode: 'tarima_parcial',
                            boxes_count: b,
                            cartons_count: 0,
                            units_count: 0,
                            quantity_lbs: calcProportionalLbs(t, b, 0, 0, fallbackAvg)
                        }
                    };
                }
                if (rawVal === 'carton') {
                    const c = availUnits >= UNITS_PER_CARTON ? 1 : 0;
                    return {
                        ...prev,
                        [t.tarima_number]: {
                            ...existing,
                            sale_unit_mode: 'carton',
                            boxes_count: 0,
                            cartons_count: c,
                            units_count: 0,
                            quantity_lbs: calcProportionalLbs(t, 0, c, 0, fallbackAvg)
                        }
                    };
                }
                if (rawVal === 'unidad') {
                    const u = availUnits >= 1 ? 1 : 0;
                    return {
                        ...prev,
                        [t.tarima_number]: {
                            ...existing,
                            sale_unit_mode: 'unidad',
                            boxes_count: 0,
                            cartons_count: 0,
                            units_count: u,
                            quantity_lbs: calcProportionalLbs(t, 0, 0, u, fallbackAvg)
                        }
                    };
                }
                return {
                    ...prev,
                    [t.tarima_number]: { ...existing, sale_unit_mode: rawVal }
                };
            });
            return;
        }

        const numVal = rawVal === '' ? '' : Number(rawVal);
        setSelectedTarimas((prev) => {
            const existing = prev[t.tarima_number];
            if (!existing) return prev;

            if (field === 'boxes_count' || field === 'cartons_count' || field === 'units_count') {
                let b = field === 'boxes_count' ? (numVal === '' ? '' : Math.max(0, Math.floor(numVal))) : (existing.boxes_count || 0);
                let c = field === 'cartons_count' ? (numVal === '' ? '' : Math.max(0, Math.floor(numVal))) : (existing.cartons_count || 0);
                let u = field === 'units_count' ? (numVal === '' ? '' : Math.max(0, Math.floor(numVal))) : (existing.units_count || 0);

                if (availUnits > 0) {
                    const reqU = ((parseInt(b, 10) || 0) * UNITS_PER_BOX)
                        + ((parseInt(c, 10) || 0) * UNITS_PER_CARTON)
                        + (parseInt(u, 10) || 0);
                    if (reqU > availUnits) {
                        if (field === 'boxes_count') b = Math.floor(availUnits / UNITS_PER_BOX);
                        if (field === 'cartons_count') {
                            const rem = Math.max(0, availUnits - ((parseInt(b, 10) || 0) * UNITS_PER_BOX) - (parseInt(u, 10) || 0));
                            c = Math.floor(rem / UNITS_PER_CARTON);
                        }
                        if (field === 'units_count') {
                            const rem = Math.max(0, availUnits - ((parseInt(b, 10) || 0) * UNITS_PER_BOX) - ((parseInt(c, 10) || 0) * UNITS_PER_CARTON));
                            u = rem;
                        }
                    }
                }

                return {
                    ...prev,
                    [t.tarima_number]: {
                        ...existing,
                        boxes_count: b,
                        cartons_count: c,
                        units_count: u,
                        quantity_lbs: calcProportionalLbs(t, b, c, u, fallbackAvg)
                    }
                };
            }

            const lbs = numVal === '' ? '' : Math.max(0, Math.min(t.available_lbs, numVal));
            return {
                ...prev,
                [t.tarima_number]: { ...existing, quantity_lbs: lbs }
            };
        });
    };

    const selectedList = useMemo(() => Object.values(selectedTarimas), [selectedTarimas]);

    const totals = useMemo(() => {
        const agg = selectedList.reduce(
            (acc, t) => {
                const b = parseInt(t.boxes_count, 10) || 0;
                const c = parseInt(t.cartons_count, 10) || 0;
                const u = parseInt(t.units_count, 10) || 0;
                return {
                    tarimas: acc.tarimas + 1,
                    totalUnitsSum: acc.totalUnitsSum + (b * UNITS_PER_BOX) + (c * UNITS_PER_CARTON) + u,
                    lbs: Math.round((acc.lbs + (parseFloat(t.quantity_lbs) || 0)) * 100) / 100
                };
            },
            { tarimas: 0, totalUnitsSum: 0, lbs: 0 }
        );
        return {
            tarimas: agg.tarimas,
            boxes: Math.floor(agg.totalUnitsSum / UNITS_PER_BOX),
            cartons: Math.floor((agg.totalUnitsSum % UNITS_PER_BOX) / UNITS_PER_CARTON),
            units: agg.totalUnitsSum % UNITS_PER_CARTON,
            lbs: agg.lbs
        };
    }, [selectedList]);

    const estimatedCostUsd = Math.round(totals.lbs * (parseFloat(unitCostPerLb) || 0) * 100) / 100;

    const createMutation = useMutation({
        mutationFn: async (payload) => (await axios.post('/api/egg-industrial/tarima-writeoffs', payload)).data,
        onSuccess: (data) => {
            const qtyLabel = formatEggUnitsBreakdown({
                boxes: data.boxes_count,
                cartons: data.cartons_count,
                units: data.units_count
            });
            toast.success(
                `Movimiento registrado: ${data.tarimas_count} tarima(s) (${qtyLabel} / ${formatLbs(data.quantity_lbs)} lbs).`
            );
            onSuccess?.(data);
            onClose();
        },
        onError: (err) => toast.error(getApiErrorMessage(err, 'No se pudo registrar la baja de tarimas.'))
    });

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!currentLot) return toast.error('Seleccione un lote de huevo con existencias.');
        if (selectedList.length === 0) return toast.error('Seleccione al menos una tarima.');
        if (reasonType === 'venta_factura') {
            if (invoiceMode === 'system' && !selectedInvoice) return toast.error('Seleccione una factura del sistema o cambie a Referencia Manual.');
            if (invoiceMode === 'manual' && !manualInvoice.invoice_number.trim()) return toast.error('Ingrese el número de factura o DTE.');
        }

        const isMerma = reasonType === 'merma_dano';
        createMutation.mutate({
            raw_material_id: currentLot.id,
            reason_type: reasonType,
            waste_subtype: isMerma ? wasteSubtype : null,
            container_location: isMerma ? (containerLocation || null) : null,
            unit_cost_per_lb: isMerma && unitCostPerLb !== '' ? parseFloat(unitCostPerLb) : undefined,
            evidence_url: isMerma ? (evidenceUrl || null) : null,
            sale_id: reasonType === 'venta_factura' && invoiceMode === 'system' ? selectedInvoice?.id : null,
            invoice_number:
                reasonType === 'venta_factura' && invoiceMode === 'manual'
                    ? manualInvoice.invoice_number.trim()
                    : (isMerma && referenceDoc.trim() ? referenceDoc.trim() : undefined),
            customer_name:
                reasonType === 'venta_factura' && invoiceMode === 'manual'
                    ? manualInvoice.customer_name.trim() || null
                    : undefined,
            tarimas: selectedList.map((t) => ({
                tarima_number: t.tarima_number,
                boxes_count: parseInt(t.boxes_count, 10) || 0,
                cartons_count: parseInt(t.cartons_count, 10) || 0,
                units_count: parseInt(t.units_count, 10) || 0,
                sale_unit_mode: t.sale_unit_mode || undefined,
                quantity_lbs: parseFloat(t.quantity_lbs) || 0
            })),
            notes: notes.trim() || null
        });
    };

    if (!open) return null;

    const isMerma = reasonType === 'merma_dano';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
            <form
                onSubmit={handleSubmit}
                className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[93vh] flex flex-col overflow-hidden"
            >
                <div className="px-4 sm:px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className={`p-2.5 rounded-xl shrink-0 ${isMerma ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700'}`}>
                            <Layers size={20} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base sm:text-lg font-black text-slate-900 truncate">
                                {isMerma ? 'Registrar Merma de Huevo en Cáscara' : 'Vincular Factura y Dar de Baja Tarimas'}
                            </h2>
                            <p className="text-xs text-slate-500 font-medium">
                                {isMerma
                                    ? 'Descuenta cajas, cartones (30 u.) o libras dañadas en contenedor, bodega o venta y consolida en Reporte de Mermas'
                                    : 'Descuenta tarimas no utilizadas en producción del inventario de materia prima'}
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors">
                        <X size={18} />
                    </button>
                </div>

                <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5">
                    <div>
                        <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                            1. Tipo de Baja / Movimiento
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {REASON_OPTIONS.map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => setReasonType(opt.value)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                                        reasonType === opt.value
                                            ? opt.value === 'merma_dano'
                                                ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                                                : 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {reasonType === 'venta_factura' && (
                        <InvoicePickerSection
                            mode={invoiceMode}
                            setMode={setInvoiceMode}
                            selectedInvoice={selectedInvoice}
                            onSelectInvoice={setSelectedInvoice}
                            manualInvoice={manualInvoice}
                            setManualInvoice={setManualInvoice}
                        />
                    )}

                    {isMerma && (
                        <ShrinkageDetailsSection
                            wasteSubtype={wasteSubtype}
                            setWasteSubtype={setWasteSubtype}
                            containerLocation={containerLocation}
                            setContainerLocation={setContainerLocation}
                            unitCostPerLb={unitCostPerLb}
                            setUnitCostPerLb={setUnitCostPerLb}
                            referenceDoc={referenceDoc}
                            setReferenceDoc={setReferenceDoc}
                            evidenceUrl={evidenceUrl}
                            setEvidenceUrl={setEvidenceUrl}
                            totalLbs={totals.lbs}
                            meta={meta}
                        />
                    )}

                    <div>
                        <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                            2. Lote de Huevo (Materia Prima)
                        </label>
                        {availableLots.length === 0 ? (
                            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                                <AlertCircle size={16} /> No hay lotes de materia prima con tarimas disponibles en este momento.
                            </div>
                        ) : (
                            <select
                                value={selectedLotId}
                                onChange={(e) => { setSelectedLotId(e.target.value); setSelectedTarimas({}); setTarimaFilter(''); }}
                                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-[13px] font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                            >
                                {availableLots.map((lot) => (
                                    <option key={lot.id} value={lot.id}>
                                        {lot.provider_lot || `Lote #${lot.id}`} — {lot.provider_name || 'Proveedor'} ({lot.egg_type} {lot.egg_size || ''}) · {lot.available_tarimas_count ?? 0} tarimas · {lot.stock_boxes ?? lot.total_boxes} cjs · {formatLbs(lot.stock_lbs)} lbs ({formatDate(lot.fecha || lot.created_at)})
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {currentLot && (
                        <TarimaPickerSection
                            availTarimas={availTarimas}
                            selectedTarimas={selectedTarimas}
                            tarimaFilter={tarimaFilter}
                            setTarimaFilter={setTarimaFilter}
                            onToggleTarima={toggleTarima}
                            onSelectFullTarima={selectFullTarima}
                            onSelectAllVisible={selectAllVisible}
                            onClearSelection={() => setSelectedTarimas({})}
                            onUpdateTarimaField={updateTarimaField}
                            isMerma={isMerma}
                            showUnitControls={true}
                        />
                    )}

                    <div>
                        <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Observaciones / Detalle del Incidente (Opcional)
                        </label>
                        <textarea
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder={isMerma ? 'Ej. Se quebraron 4 cartones al mover tarima en contenedor #3...' : 'Ej. Venta directa en cáscara retirada por cliente...'}
                            className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none resize-none"
                        />
                    </div>
                </div>

                <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap text-xs">
                        <span className={`px-2.5 py-1 rounded-lg font-black ${isMerma ? 'bg-rose-100 text-rose-800' : 'bg-indigo-100 text-indigo-800'}`}>
                            {totals.tarimas} tarima(s)
                        </span>
                        <span className="font-bold text-slate-700">
                            {formatEggUnitsBreakdown({ boxes: totals.boxes, cartons: totals.cartons, units: totals.units })}
                        </span>
                        <span className="font-bold text-slate-700">
                            {formatLbs(totals.lbs)} Lbs <span className="text-slate-400 font-medium">({lbsToKg(totals.lbs)} Kg)</span>
                        </span>
                        {isMerma && estimatedCostUsd > 0 && (
                            <span className="px-2 py-0.5 rounded-lg bg-white border border-rose-200 font-black text-rose-700">
                                <Money value={estimatedCostUsd} />
                            </span>
                        )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-colors">
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={createMutation.isPending || selectedList.length === 0}
                            className={`px-4 py-2 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm transition-all inline-flex items-center gap-1.5 ${
                                isMerma ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
                            }`}
                        >
                            <Send size={14} />
                            {createMutation.isPending ? 'Registrando...' : isMerma ? 'Confirmar Merma Cáscara' : 'Confirmar Baja de Tarimas'}
                        </button>
                    </div>
                </div>
            </form>
        </div>
    );
}
