import { AlertCircle, Ban } from 'lucide-react';
import Modal from '../ui/Modal';

/**
 * Compact modal for voiding/invalidating a sale and its DTE without vertical scroll on desktop.
 */
const VoidSaleModal = ({
    isOpen,
    onClose,
    voidForm,
    onChangeForm,
    onIdentificationChange,
    onSubmit,
    isSubmitting = false
}) => {
    if (!isOpen) return null;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Anular Documento"
            maxWidth="max-w-3xl"
            bodyClassName="px-4 sm:px-5 py-3.5 sm:py-4"
        >
            <form onSubmit={onSubmit} className="space-y-3">
                <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-rose-50/90 text-rose-800 rounded-xl border border-rose-200/70 text-[11.5px] leading-snug">
                    <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
                    <div>
                        <p className="font-extrabold uppercase tracking-wider text-[10.5px] mb-0.5">Advertencia Crítica</p>
                        <p className="font-medium">
                            Esta acción revertirá el inventario, anulará el registro contable y, si es un DTE, enviará un Evento de Invalidación al Ministerio de Hacienda.{' '}
                            <strong className="font-extrabold">Esta acción no se puede deshacer.</strong>
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-5">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                            Motivo de Anulación (Normativa MH)
                        </label>
                        <select
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all cursor-pointer"
                            value={voidForm.motivo}
                            onChange={(e) => onChangeForm({ ...voidForm, motivo: e.target.value })}
                            required
                        >
                            <option value="2">Rescisión de la Operación (Anulación Total)</option>
                        </select>
                    </div>

                    <div className="md:col-span-7">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                            Descripción Detallada
                        </label>
                        <textarea
                            rows={2}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all resize-none min-h-[60px]"
                            placeholder="Indique la razón técnica o comercial de la anulación..."
                            value={voidForm.descripcion}
                            onChange={(e) => onChangeForm({ ...voidForm, descripcion: e.target.value })}
                            required
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 bg-slate-50/70 border border-slate-200/70 rounded-xl space-y-2">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                            Responsable (Quien anula)
                        </label>
                        <input
                            type="text"
                            className="w-full px-3 py-1.5 bg-slate-100/80 border border-slate-200/80 rounded-lg text-[13px] font-medium text-slate-500"
                            value={voidForm.nombreResponsable}
                            readOnly
                            placeholder="Nombre del Usuario"
                        />
                        <div className="flex gap-2">
                            <select
                                className="w-20 px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-indigo-500"
                                value={voidForm.tipDocResponsable}
                                onChange={(e) => onChangeForm({ ...voidForm, tipDocResponsable: e.target.value, numDocResponsable: '' })}
                            >
                                <option value="36">NIT</option>
                                <option value="13">DUI</option>
                            </select>
                            <input
                                type="text"
                                className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                value={voidForm.numDocResponsable}
                                onChange={(e) => onIdentificationChange('numDocResponsable', 'tipDocResponsable', e.target.value)}
                                placeholder={voidForm.tipDocResponsable === '36' ? '0000-000000-000-0' : '00000000-0'}
                                required
                            />
                        </div>
                    </div>

                    <div className="p-3 bg-slate-50/70 border border-slate-200/70 rounded-xl space-y-2">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                            Solicitante (Cliente)
                        </label>
                        <input
                            type="text"
                            className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                            value={voidForm.nombreSolicita}
                            onChange={(e) => onChangeForm({ ...voidForm, nombreSolicita: e.target.value })}
                            placeholder="Nombre de quien solicita"
                            required
                        />
                        <div className="flex gap-2">
                            <select
                                className="w-20 px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold outline-none focus:border-indigo-500"
                                value={voidForm.tipDocSolicita}
                                onChange={(e) => onChangeForm({ ...voidForm, tipDocSolicita: e.target.value, numDocSolicita: '' })}
                            >
                                <option value="36">NIT</option>
                                <option value="13">DUI</option>
                            </select>
                            <input
                                type="text"
                                className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[13px] font-medium outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                value={voidForm.numDocSolicita}
                                onChange={(e) => onIdentificationChange('numDocSolicita', 'tipDocSolicita', e.target.value)}
                                placeholder={voidForm.tipDocSolicita === '36' ? '0000-000000-000-0' : '00000000-0'}
                                required
                            />
                        </div>
                    </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-3 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="px-4 py-2 text-slate-600 font-bold text-xs uppercase tracking-wider hover:bg-slate-100 rounded-xl transition-all"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="px-5 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-sm transition-all flex items-center justify-center gap-2"
                    >
                        <Ban size={14} /> {isSubmitting ? 'Anulando...' : 'Confirmar Anulación'}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default VoidSaleModal;
