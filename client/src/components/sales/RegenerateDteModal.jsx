import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { RefreshCcw, AlertCircle } from 'lucide-react';
import Modal from '../ui/Modal';
import { getTodayString } from '../../utils/dateUtils';
import { normalizeOpenShifts, sanitizeApendiceEntries } from './creditNoteUtils';
import RegenerateFiscalPreviewCard from './RegenerateFiscalPreviewCard';
import DteAdditionalInfoSection from './DteAdditionalInfoSection';

const RegenerateDteModal = ({ isOpen, onClose, sale, currentUser, onSuccess }) => {
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [preview, setPreview] = useState(null);
    const [updateDateTime, setUpdateDateTime] = useState(false);
    const [openShifts, setOpenShifts] = useState([]);
    const [targetShiftId, setTargetShiftId] = useState('');
    const [loadingShifts, setLoadingShifts] = useState(false);
    const [useCurrentCustomerState, setUseCurrentCustomerState] = useState(false);
    const [stripIvaOnExempt, setStripIvaOnExempt] = useState(true);
    const [addIvaFromExempt, setAddIvaFromExempt] = useState(false);
    const [observaciones, setObservaciones] = useState('');
    const [vehiclePlate, setVehiclePlate] = useState('');
    const [transporterName, setTransporterName] = useState('');
    const [apendice, setApendice] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const prefilledSaleIdRef = useRef(null);

    const isAccepted = Boolean(
        preview?.is_already_accepted ||
        sale?.dte_status === 'ACCEPTED' ||
        sale?.sello_recepcion
    );

    useEffect(() => {
        if (!isOpen || !sale?.id) {
            prefilledSaleIdRef.current = null;
            setPreview(null);
            setObservaciones('');
            setVehiclePlate('');
            setTransporterName('');
            setApendice([]);
            return;
        }
        const acceptedOrig = sale.dte_status === 'ACCEPTED' || Boolean(sale.sello_recepcion);
        setUseCurrentCustomerState(false);
        setStripIvaOnExempt(true);
        setAddIvaFromExempt(false);
        setOpenShifts([]);
        setTargetShiftId('');

        if (acceptedOrig) {
            setUpdateDateTime(true);
            setLoadingShifts(true);
            const fallbackShiftReq = () => axios.get('/api/shifts/current', {
                params: sale.branch_id ? { branch_id: sale.branch_id } : undefined
            }).catch(() => ({ data: [] }));

            axios.get('/api/shifts', { params: { status: 'open', branch_id: sale.branch_id, limit: 50 } })
                .catch(fallbackShiftReq)
                .then((res) => {
                    const shifts = normalizeOpenShifts(res, sale.branch_id);
                    setOpenShifts(shifts);
                    if (shifts.length === 1) {
                        setTargetShiftId(String(shifts[0].id));
                    } else if (shifts.length > 1) {
                        const myShift = shifts.find((s) => Number(s.seller_id) === Number(currentUser?.seller_id)) || shifts[0];
                        setTargetShiftId(myShift ? String(myShift.id) : '');
                    }
                })
                .catch(() => setOpenShifts([]))
                .finally(() => setLoadingShifts(false));
        } else {
            const today = getTodayString();
            const origDate = sale.fecha_emision ? String(sale.fecha_emision).slice(0, 10) : '';
            setUpdateDateTime(origDate !== today);
        }
    }, [isOpen, sale?.id, sale?.branch_id, sale?.dte_status, sale?.sello_recepcion, sale?.fecha_emision, currentUser?.seller_id]);

    useEffect(() => {
        if (!isOpen || !sale?.id) return;
        let active = true;
        setLoadingPreview(true);
        axios.get(`/api/sales/${sale.id}/regenerate-preview`, {
            params: { stripIvaOnExempt, addIvaFromExempt }
        })
            .then((res) => {
                if (!active) return;
                const data = res.data || null;
                setPreview(data);
                if (data?.existing_additional_info && prefilledSaleIdRef.current !== sale.id) {
                    prefilledSaleIdRef.current = sale.id;
                    const extra = data.existing_additional_info;
                    setObservaciones(extra.observaciones || '');
                    setVehiclePlate(extra.vehicle_plate || '');
                    setTransporterName(extra.transporter_name || '');
                    setApendice(Array.isArray(extra.apendice) ? extra.apendice : []);
                }
            })
            .catch(() => {
                if (active) setPreview(null);
            })
            .finally(() => {
                if (active) setLoadingPreview(false);
            });
        return () => { active = false; };
    }, [isOpen, sale?.id, stripIvaOnExempt, addIvaFromExempt]);

    const handleConfirm = async () => {
        if (!sale?.id) return;
        if (isAccepted) {
            if (openShifts.length === 0) {
                return toast.error('No hay ningún turno abierto en la sucursal. Debe abrir un turno antes de proceder.');
            }
            if (!targetShiftId) {
                return toast.error('Debe seleccionar el turno de caja al cual se ingresará la nueva venta.');
            }
        }
        setSubmitting(true);
        try {
            const cleanApendice = sanitizeApendiceEntries(apendice);
            const res = await axios.post(`/api/sales/${sale.id}/regenerate-dte`, {
                updateDateTime,
                target_shift_id: targetShiftId || null,
                useCurrentCustomerState,
                stripIvaOnExempt,
                addIvaFromExempt,
                observaciones: observaciones.trim(),
                vehicle_plate: vehiclePlate.trim() || null,
                transporter_name: transporterName.trim() || null,
                apendice: cleanApendice.length > 0 ? cleanApendice : null
            });
            if (res.data?.isNewSale) {
                toast.success(`Nueva venta #${res.data.newSaleId} creada y DTE emitido exitosamente`);
            } else {
                toast.success(`DTE regenerado exitosamente — Ambiente: ${res.data?.ambiente === 'produccion' ? 'Producción' : 'Pruebas'}`);
            }
            onSuccess?.(res.data);
            onClose?.();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Error al regenerar DTE');
            if (error.response?.data?.dteSummary) {
                onSuccess?.(error.response.data);
                onClose?.();
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isAccepted ? 'Regenerar DTE — Emisión de Nueva Venta' : 'Regenerar DTE'}
            maxWidth="max-w-2xl"
        >
            <div className="space-y-4">
                {isAccepted ? (
                    <div className="flex items-start gap-3 p-4 bg-indigo-50/80 text-indigo-950 rounded-2xl border border-indigo-100 text-xs">
                        <div className="p-2 bg-indigo-600 text-white rounded-xl shrink-0 mt-0.5 shadow-sm shadow-indigo-200">
                            <RefreshCcw size={16} />
                        </div>
                        <div className="space-y-1 flex-1">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <p className="font-black uppercase tracking-wider text-indigo-950 text-[11px]">
                                    DTE Original Aceptado por Hacienda
                                </p>
                                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-md text-[9px] font-bold">Aceptado</span>
                            </div>
                            <p className="text-slate-600 text-[11px] leading-relaxed">
                                Venta original con N° Control <span className="font-mono font-bold text-indigo-700">{sale?.numero_control || '---'}</span>. Se creará un nuevo registro de venta y emitirá un nuevo DTE.
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="flex items-start gap-3 p-4 bg-amber-50 text-amber-800 rounded-2xl border border-amber-100 text-xs">
                        <RefreshCcw size={18} className="shrink-0 text-amber-600 mt-0.5" />
                        <div>
                            <p className="font-black uppercase tracking-widest mb-1 text-amber-900">Confirmar Regeneración</p>
                            <p className="font-medium text-amber-800">
                                El DTE previo no fue aceptado por Hacienda. Se generará un nuevo código y número de control sobre esta misma venta.
                            </p>
                        </div>
                    </div>
                )}

                <RegenerateFiscalPreviewCard
                    loadingPreview={loadingPreview}
                    preview={preview}
                    useCurrentCustomerState={useCurrentCustomerState}
                    onChangeUseCurrentCustomerState={setUseCurrentCustomerState}
                    stripIvaOnExempt={stripIvaOnExempt}
                    onChangeStripIvaOnExempt={setStripIvaOnExempt}
                    addIvaFromExempt={addIvaFromExempt}
                    onChangeAddIvaFromExempt={setAddIvaFromExempt}
                />

                {isAccepted ? (
                    <div className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 rounded-2xl border border-slate-200">
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="text-xs font-bold text-slate-800">Actualizar fecha y hora actual</p>
                                <span className="px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-700 rounded shrink-0">Obligatorio MH</span>
                            </div>
                            <p className="text-[10px] text-slate-500">Se usará la fecha y hora actual del sistema en tiempo real para la nueva emisión legal.</p>
                        </div>
                        <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100 px-2 py-1 rounded-lg shrink-0">Activo</span>
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-50 rounded-2xl border border-slate-200">
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-700">Actualizar fecha y hora</p>
                            <p className="text-[10px] text-slate-400">
                                {updateDateTime ? 'Se usará la fecha y hora actual (hoy difiere del DTE original)' : 'Se preservará la fecha y hora original del DTE'}
                            </p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input type="checkbox" checked={updateDateTime} onChange={(e) => setUpdateDateTime(e.target.checked)} className="sr-only peer" />
                            <div className="w-9 h-5 bg-slate-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                        </label>
                    </div>
                )}

                {isAccepted && (
                    <div className="space-y-2">
                        <label className="block text-[11px] font-black uppercase tracking-widest text-slate-600">
                            Turno de Caja para la Nueva Venta <span className="text-rose-500">*</span>
                        </label>
                        {loadingShifts ? (
                            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 text-center text-xs text-slate-500">
                                Consultando turnos abiertos de la sucursal...
                            </div>
                        ) : openShifts.length > 0 ? (
                            <select
                                value={targetShiftId}
                                onChange={(e) => setTargetShiftId(e.target.value)}
                                className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold text-slate-800 outline-none focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all cursor-pointer"
                            >
                                <option value="">-- Seleccione el turno destino --</option>
                                {openShifts.map((s) => (
                                    <option key={s.id} value={s.id}>
                                        Turno #{s.shift_number || s.id} — {s.pos_name || 'POS'} — {s.seller_name || 'Cajero'} ({s.status === 'open' ? 'Abierto' : s.status})
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-800 space-y-1">
                                <div className="flex items-center gap-1.5 font-bold">
                                    <AlertCircle size={16} className="text-rose-600 shrink-0" />
                                    <span>No hay ningún turno abierto en esta sucursal</span>
                                </div>
                                <p className="text-[11px] text-rose-700">
                                    Para poder registrar esta nueva venta, <b>debe abrir un turno de caja</b> en <b>{sale?.branch_name || 'la sucursal actual'}</b>.
                                </p>
                            </div>
                        )}
                    </div>
                )}

                <DteAdditionalInfoSection
                    observaciones={observaciones}
                    onObservacionesChange={setObservaciones}
                    observacionesLabel="Observaciones / Información en Nuevo DTE"
                    observacionesPlaceholder="Agregue notas, referencia de pedido o detalle adicional para el nuevo DTE..."
                    vehiclePlate={vehiclePlate}
                    onVehiclePlateChange={setVehiclePlate}
                    transporterName={transporterName}
                    onTransporterNameChange={setTransporterName}
                    apendice={apendice}
                    onApendiceChange={setApendice}
                    accentColor="indigo"
                />

                <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="w-full sm:w-auto px-6 py-2.5 text-slate-600 font-bold text-xs uppercase tracking-widest hover:bg-slate-100 rounded-2xl transition-all"
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        disabled={submitting || loadingShifts || (isAccepted && (!targetShiftId || openShifts.length === 0))}
                        className="w-full sm:w-auto px-6 py-2.5 bg-indigo-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    >
                        <RefreshCcw size={15} className={submitting ? 'animate-spin' : ''} />
                        <span>{isAccepted ? 'Crear Nueva Venta y Emitir DTE' : 'Confirmar Regeneración'}</span>
                    </button>
                </div>
            </div>
        </Modal>
    );
};

export default RegenerateDteModal;
