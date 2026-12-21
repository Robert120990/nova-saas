import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { FileMinus2, FilePlus2, Loader2, CheckCircle2, Info } from 'lucide-react';
import Modal from '../ui/Modal';
import CreditNoteItemsSection from './CreditNoteItemsSection';
import CreditNoteHeaderCards from './CreditNoteHeaderCards';
import DteAdditionalInfoSection from './DteAdditionalInfoSection';
import {
    buildCreditNoteItemsFromSale, calculateCreditNoteTotals, buildCreditNotePayload,
    validateCreditNoteSelection, normalizeOpenShifts, applyItemQtyInput,
    normalizeItemQtyBlur, applyItemPriceInput, normalizeItemPriceBlur
} from './creditNoteUtils';
import { computeModificationAdjustment } from './creditNoteModifyUtils';
import { evaluateCcfModificationEligibility } from './ccfAdjustmentEligibility';

const round2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;

const GenerateCreditNoteModal = ({ isOpen, onClose, sale, initialMode = 'credit_note', onSuccess }) => {
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [fullSale, setFullSale] = useState(null);
    const [taxSettings, setTaxSettings] = useState(null);
    const [openShifts, setOpenShifts] = useState([]);
    const [targetShiftId, setTargetShiftId] = useState('');
    const [mode, setMode] = useState('credit_note');
    const [items, setItems] = useState([]);
    const [condicionOperacion, setCondicionOperacion] = useState('1');
    const [applyRetencion, setApplyRetencion] = useState(false);
    const [applyPercepcion, setApplyPercepcion] = useState(false);
    const [returnToInventory, setReturnToInventory] = useState(false);
    const [deductFromInventory, setDeductFromInventory] = useState(false);
    const [observaciones, setObservaciones] = useState('');
    const [customObs, setCustomObs] = useState(false);
    const [vehiclePlate, setVehiclePlate] = useState('');
    const [transporterName, setTransporterName] = useState('');
    const [apendice, setApendice] = useState([]);

    useEffect(() => {
        if (!isOpen || !sale?.id) {
            setFullSale(null);
            setItems([]);
            setOpenShifts([]);
            setTargetShiftId('');
            setMode(initialMode === 'modify' ? 'modify' : 'credit_note');
            setReturnToInventory(false);
            setDeductFromInventory(false);
            setObservaciones('');
            setCustomObs(false);
            setVehiclePlate('');
            setTransporterName('');
            setApendice([]);
            return undefined;
        }
        setReturnToInventory(false);
        setDeductFromInventory(false);
        setCustomObs(false);
        let active = true;
        setLoading(true);

        const loadAll = async () => {
            try {
                const branchId = sale.branch_id;
                const currentShiftFallback = () => axios.get('/api/shifts/current', {
                    params: branchId ? { branch_id: branchId } : undefined
                }).catch(() => ({ data: [] }));

                const [detailRes, taxRes, shiftsRes] = await Promise.all([
                    axios.get(`/api/sales/${sale.id}`),
                    axios.get('/api/taxes').catch(() => ({ data: null })),
                    branchId
                        ? axios.get('/api/shifts', { params: { status: 'open', branch_id: branchId } }).catch(currentShiftFallback)
                        : currentShiftFallback()
                ]);
                if (!active) return;

                const detail = detailRes.data;
                setFullSale(detail);
                setTaxSettings(taxRes?.data || null);

                const validShifts = normalizeOpenShifts(shiftsRes, branchId);
                setOpenShifts(validShifts);
                const matchingShift = validShifts.find((s) => Number(s.pos_id) === Number(detail.pos_id)) || validShifts[0];
                setTargetShiftId(matchingShift ? String(matchingShift.id) : '');

                const origTot = Math.max(parseFloat(detail.total_pagar) || 0, parseFloat(detail.dte_total_pagar) || 0);
                const credited = parseFloat(detail.credit_note_total) || 0;
                const rem = Math.max(0, round2(origTot - credited));
                if (initialMode === 'modify') {
                    setMode('modify');
                } else {
                    setMode(rem <= 0 && origTot > 0 ? 'modify' : 'credit_note');
                }

                setItems(buildCreditNoteItemsFromSale(detail));
                setCondicionOperacion(String(detail.condicion_operacion || detail.payment_condition || '1'));
                setApplyRetencion((parseFloat(detail.iva_retenido) || 0) > 0);
                setApplyPercepcion((parseFloat(detail.iva_percibido) || 0) > 0);
                const refLabel = detail.numero_control || detail.codigo_generacion || `#${detail.id}`;
                setObservaciones(`Nota de Crédito sobre documento ${refLabel}`);
                setVehiclePlate(detail.vehicle_plate || '');
                setTransporterName(detail.transporter_name || '');
            } catch (err) {
                if (active) toast.error(err.response?.data?.message || 'Error al cargar el documento original');
            } finally {
                if (active) setLoading(false);
            }
        };

        loadAll();
        return () => { active = false; };
    }, [isOpen, sale?.id, sale?.branch_id, initialMode]);

    const customerObj = useMemo(() => (fullSale ? {
        id: fullSale.customer_id, nombre: fullSale.customer_name, nit: fullSale.customer_nit,
        nrc: fullSale.customer_nrc, exento_iva: fullSale.customer_exento_iva,
        condicion_fiscal: fullSale.customer_condicion_fiscal, aplica_fovial: fullSale.customer_aplica_fovial,
        aplica_cotrans: fullSale.customer_aplica_cotrans, dias_credito: fullSale.customer_dias_credito
    } : null), [fullSale]);

    const companyObj = useMemo(() => (
        fullSale ? { tipo_contribuyente: fullSale.company_tipo_contribuyente } : null
    ), [fullSale]);

    const totals = useMemo(() => calculateCreditNoteTotals({
        items, customer: customerObj, company: companyObj, taxSettings,
        referencingSale: fullSale, applyRetencion, applyPercepcion
    }), [items, customerObj, companyObj, taxSettings, fullSale, applyRetencion, applyPercepcion]);

    const modifyAnalysis = useMemo(() => (mode === 'modify' ? computeModificationAdjustment({
        items, customer: customerObj, company: companyObj, taxSettings,
        referencingSale: fullSale, applyRetencion, applyPercepcion
    }) : null), [mode, items, customerObj, companyObj, taxSettings, fullSale, applyRetencion, applyPercepcion]);

    const effectiveDocType = mode === 'modify' ? (modifyAnalysis?.detectedType || null) : '05';
    const effectiveTotals = mode === 'modify' ? (modifyAnalysis?.adjustmentTotals || totals) : totals;
    const isDebit = effectiveDocType === '06';

    useEffect(() => {
        if (!fullSale || customObs) return;
        const refLabel = fullSale.numero_control || fullSale.codigo_generacion || `#${fullSale.id}`;
        setObservaciones(`${isDebit ? 'Nota de Débito' : 'Nota de Crédito'} sobre documento ${refLabel}`);
    }, [isDebit, fullSale, customObs]);

    const ccfEligibility = useMemo(() => (
        fullSale && String(fullSale.tipo_documento || fullSale.dte_type || '').trim() === '03'
            ? evaluateCcfModificationEligibility(fullSale)
            : null
    ), [fullSale]);

    const creditSummary = useMemo(() => {
        const origTotal = Math.max(parseFloat(fullSale?.total_pagar) || 0, parseFloat(fullSale?.dte_total_pagar) || 0);
        const alreadyCredited = parseFloat(fullSale?.credit_note_total) || 0;
        return { origTotal, alreadyCredited, remaining: Math.max(0, round2(origTotal - alreadyCredited)) };
    }, [fullSale]);

    const fiscalWarnings = useMemo(() => {
        if (!fullSale) return [];
        const warns = [];
        if (String(fullSale.tipo_documento || fullSale.dte_type || '') === '03') {
            const cleanNit = String(fullSale.customer_nit || fullSale.customer_dui || '').replace(/\D/g, '');
            const cleanNrc = String(fullSale.customer_nrc || '').replace(/\D/g, '');
            if (!cleanNit || /^0+$/.test(cleanNit)) warns.push('El cliente no tiene NIT registrado válido (requerido por Hacienda para DTE-05 / DTE-06 sobre CCF).');
            if (!cleanNrc || /^0+$/.test(cleanNrc)) warns.push('El cliente no tiene NRC registrado válido (requerido para receptor de CCF).');
            if (!String(fullSale.customer_address || '').trim() || !fullSale.customer_departamento || !fullSale.customer_municipio) {
                warns.push('La dirección o ubicación (departamento/municipio) del cliente está incompleta.');
            }
        }
        return warns;
    }, [fullSale]);

    const handleRestoreAll = () => {
        if (!fullSale) return;
        setItems(buildCreditNoteItemsFromSale(fullSale));
        setApplyRetencion((parseFloat(fullSale.iva_retenido) || 0) > 0);
        setApplyPercepcion((parseFloat(fullSale.iva_percibido) || 0) > 0);
    };

    const handleSwitchMode = (nextMode) => {
        if (nextMode === mode) return;
        setMode(nextMode);
        setReturnToInventory(false);
        setDeductFromInventory(false);
        handleRestoreAll();
    };

    const handleToggleItem = (idx) => setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, included: !it.included } : it)));
    const handleQtyChange = (idx, val) => setItems((prev) => applyItemQtyInput(prev, idx, val, mode));
    const handleQtyBlur = (idx) => setItems((prev) => normalizeItemQtyBlur(prev, idx, mode));
    const handlePriceChange = (idx, val) => setItems((prev) => applyItemPriceInput(prev, idx, val, mode));
    const handlePriceBlur = (idx) => setItems((prev) => normalizeItemPriceBlur(prev, idx, mode));

    const handleSubmit = async () => {
        if (!fullSale || submitting) return;
        if (ccfEligibility && !ccfEligibility.eligible) {
            return toast.error(ccfEligibility.reason || 'Este Crédito Fiscal no es elegible para emitir Nota de Crédito ni Nota de Débito.');
        }
        if (mode === 'modify') {
            if (modifyAnalysis?.status === 'mixed') return toast.error('No puede mezclar aumentos y disminuciones entre distintos ítems en el mismo DTE.');
            if (!effectiveDocType || modifyAnalysis?.status === 'unchanged') return toast.error('Modifique al menos un ítem para emitir Nota de Crédito o Nota de Débito.');
        }

        const docTypeToEmit = effectiveDocType || '05';
        const itemsToEmit = mode === 'modify' ? (modifyAnalysis?.adjustmentItems || []) : items;
        const validationError = validateCreditNoteSelection({
            items: itemsToEmit, totals: effectiveTotals, taxSettings, customer: customerObj,
            creditSummary, docType: docTypeToEmit, skipOriginalCaps: mode === 'modify'
        });
        if (validationError) return toast.error(validationError);

        setSubmitting(true);
        try {
            const selectedShift = openShifts.find((s) => String(s.id) === String(targetShiftId));
            const docLabel = docTypeToEmit === '06' ? 'Nota de Débito' : 'Nota de Crédito';
            const payload = buildCreditNotePayload({
                fullSale, items: itemsToEmit, totals: effectiveTotals, taxSettings, customer: customerObj,
                shiftId: targetShiftId ? Number(targetShiftId) : null,
                posId: selectedShift?.pos_id || fullSale.pos_id || null,
                condicionOperacion, observaciones, applyRetencion,
                returnToInventory: docTypeToEmit === '05' && (mode !== 'modify' || modifyAnalysis?.hasQtyChange) ? returnToInventory : false,
                deductFromInventory: docTypeToEmit === '06' && modifyAnalysis?.hasQtyChange ? deductFromInventory : false,
                docType: docTypeToEmit,
                vehiclePlate,
                transporterName,
                apendice
            });
            const res = await axios.post('/api/sales', payload);
            const summary = res.data?.dteSummary;
            if (summary?.contingencia) toast.warning(`${docLabel} emitida en contingencia.`);
            else if (summary?.aprobado === false && summary?.dte_status === 'REJECTED') {
                toast.error(`${docLabel} registrada, pero rechazada por Hacienda. Revise el resumen.`);
            } else {
                toast.success(`${docLabel} emitida y aprobada exitosamente.`);
            }
            onSuccess?.(res.data);
            onClose?.();
        } catch (err) {
            const firstDetail = Array.isArray(err.response?.data?.details) && err.response.data.details[0]?.message
                ? ` (${err.response.data.details[0].message})`
                : '';
            const baseMsg = err.response?.data?.message || err.response?.data?.error || `Error al generar ${isDebit ? 'Nota de Débito' : 'Nota de Crédito'}`;
            toast.error(`${baseMsg}${firstDetail}`);
        } finally {
            setSubmitting(false);
        }
    };

    const ccfBlocked = Boolean(ccfEligibility && !ccfEligibility.eligible);
    const exceedsRemaining = effectiveDocType !== '06' && creditSummary.origTotal > 0 && effectiveTotals.total > (creditSummary.remaining + 0.02);
    const submitBlocked = submitting || ccfBlocked || exceedsRemaining
        || (mode === 'modify' ? (!effectiveDocType || modifyAnalysis?.hasMixedDirections) : creditSummary.remaining <= 0);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            maxWidth="max-w-3xl"
            title={
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className={`p-2 text-white rounded-xl shadow-sm shrink-0 ${isDebit ? 'bg-amber-600' : 'bg-violet-600'}`}>
                        {isDebit ? <FilePlus2 size={18} /> : <FileMinus2 size={18} />}
                    </div>
                    <div className="min-w-0 flex-1">
                        <span className="block text-sm sm:text-base font-black text-slate-900 truncate">
                            {isDebit ? 'Generar Nota de Débito (DTE-06)' : mode === 'modify' ? 'Modificar Documento (Auto NC / ND)' : 'Generar Nota de Crédito (DTE-05)'}
                        </span>
                        <span className="block text-[11px] font-semibold text-slate-500 truncate">
                            Ref.: {sale?.numero_control || sale?.dte_control || `#${sale?.id || ''}`}
                        </span>
                    </div>
                </div>
            }
        >
            {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs font-bold">
                    <Loader2 size={24} className="animate-spin text-violet-600" />
                    <span>Cargando documento fiscal original e ítems...</span>
                </div>
            ) : !fullSale ? (
                <div className="p-6 text-center text-xs text-slate-500">No se pudo cargar la información del documento.</div>
            ) : (
                <div className="space-y-4 text-xs">
                    <CreditNoteHeaderCards
                        fullSale={fullSale}
                        creditSummary={creditSummary}
                        mode={mode}
                        onSwitchMode={handleSwitchMode}
                        fiscalWarnings={fiscalWarnings}
                        ccfEligibility={ccfEligibility}
                    />

                    <CreditNoteItemsSection
                        mode={mode} effectiveDocType={effectiveDocType || '05'} items={items} totals={totals}
                        modifyAnalysis={modifyAnalysis} creditSummary={creditSummary} exceedsRemaining={exceedsRemaining}
                        applyRetencion={applyRetencion} applyPercepcion={applyPercepcion}
                        onToggleRetencion={setApplyRetencion} onTogglePercepcion={setApplyPercepcion}
                        returnToInventory={returnToInventory} onToggleReturnToInventory={setReturnToInventory}
                        deductFromInventory={deductFromInventory} onToggleDeductFromInventory={setDeductFromInventory}
                        onRestoreAll={handleRestoreAll} onToggleItem={handleToggleItem}
                        onQtyChange={handleQtyChange} onQtyBlur={handleQtyBlur}
                        onPriceChange={handlePriceChange} onPriceBlur={handlePriceBlur}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Condición de Operación</label>
                            <select value={condicionOperacion} onChange={(e) => setCondicionOperacion(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium">
                                <option value="1">1 - Contado</option>
                                <option value="2">2 - Crédito</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Turno de Caja (Sucursal)</label>
                            {openShifts.length > 0 ? (
                                <select value={targetShiftId} onChange={(e) => setTargetShiftId(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium">
                                    <option value="">Sin turno específico</option>
                                    {openShifts.map((sh) => <option key={sh.id} value={String(sh.id)}>Turno #{sh.id} {sh.pos_name ? `(${sh.pos_name})` : ''}</option>)}
                                </select>
                            ) : (
                                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                                    <Info size={13} className="shrink-0" /> Sin turno abierto en sucursal (se registrará sin turno)
                                </div>
                            )}
                        </div>
                        <div className="sm:col-span-2">
                            <DteAdditionalInfoSection
                                observaciones={observaciones}
                                onObservacionesChange={(val) => { setObservaciones(val); setCustomObs(true); }}
                                observacionesLabel="Motivo / Observaciones del Documento"
                                observacionesPlaceholder="Ej: Devolución de mercadería, ajuste de precio o cargo adicional..."
                                vehiclePlate={vehiclePlate}
                                onVehiclePlateChange={setVehiclePlate}
                                transporterName={transporterName}
                                onTransporterNameChange={setTransporterName}
                                apendice={apendice}
                                onApendiceChange={setApendice}
                                accentColor={isDebit ? 'amber' : 'violet'}
                            />
                        </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t border-slate-100">
                        <button type="button" onClick={onClose} disabled={submitting} className="w-full sm:w-auto min-h-[42px] px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl font-bold text-xs transition-colors">Cancelar</button>
                        <button type="button" onClick={handleSubmit} disabled={submitBlocked} className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-lg transition-all disabled:opacity-50 ${isDebit ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-200' : 'bg-violet-600 hover:bg-violet-700 shadow-violet-200'}`}>
                            {submitting ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                            <span>{submitting ? `Emitiendo DTE-${effectiveDocType || '05'}...` : isDebit ? 'Emitir Nota de Débito' : 'Emitir Nota de Crédito'}</span>
                        </button>
                    </div>
                </div>
            )}
        </Modal>
    );
};

export default GenerateCreditNoteModal;
