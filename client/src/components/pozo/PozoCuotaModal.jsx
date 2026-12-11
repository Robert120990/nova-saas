import { useState, useEffect } from 'react';
import { Loader2, Save, Calculator } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../ui/Modal';

const inputCls =
    'w-full bg-white border border-slate-200 rounded-xl text-[13px] font-medium py-2 px-3 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all';
const labelCls = 'text-[11px] font-bold text-slate-500 uppercase';

/**
 * Modal controlado para crear o editar una cuota anual (m³) y su tope mensual.
 */
const PozoCuotaModal = ({ isOpen, onClose, initialData = null, onSave, isSaving = false }) => {
    const currentYear = new Date().getFullYear();
    const isEditing = Boolean(initialData?.id);

    const [anio, setAnio] = useState(String(currentYear));
    const [nombrePeriodo, setNombrePeriodo] = useState(`Permiso ${currentYear}`);
    const [fechaInicio, setFechaInicio] = useState(`${currentYear}-01-01`);
    const [fechaFin, setFechaFin] = useState(`${currentYear}-12-31`);
    const [cuotaAnualM3, setCuotaAnualM3] = useState('');
    const [limiteMensualM3, setLimiteMensualM3] = useState('');
    const [manualMonthly, setManualMonthly] = useState(false);
    const [porcentajeAlerta, setPorcentajeAlerta] = useState('80');
    const [activo, setActivo] = useState(true);
    const [notas, setNotas] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        if (initialData?.id) {
            setAnio(String(initialData.anio || currentYear));
            setNombrePeriodo(initialData.nombre_periodo || `Permiso ${initialData.anio || currentYear}`);
            setFechaInicio(initialData.fecha_inicio || `${currentYear}-01-01`);
            setFechaFin(initialData.fecha_fin || `${currentYear}-12-31`);
            setCuotaAnualM3(initialData.cuota_anual_m3 != null ? String(initialData.cuota_anual_m3) : '');
            setLimiteMensualM3(initialData.limite_mensual_m3 != null ? String(initialData.limite_mensual_m3) : '');
            setManualMonthly(true);
            setPorcentajeAlerta(String(initialData.porcentaje_alerta ?? 80));
            setActivo(initialData.activo !== false);
            setNotas(initialData.notas || '');
        } else {
            setAnio(String(currentYear));
            setNombrePeriodo(`Permiso ${currentYear}`);
            setFechaInicio(`${currentYear}-01-01`);
            setFechaFin(`${currentYear}-12-31`);
            setCuotaAnualM3('');
            setLimiteMensualM3('');
            setManualMonthly(false);
            setPorcentajeAlerta('80');
            setActivo(true);
            setNotas('');
        }
    }, [isOpen, initialData, currentYear]);

    const handleYearChange = (val) => {
        setAnio(val);
        const y = parseInt(val, 10);
        if (!isEditing && y >= 2000 && y <= 2100) {
            setNombrePeriodo(`Permiso ${y}`);
            setFechaInicio(`${y}-01-01`);
            setFechaFin(`${y}-12-31`);
        }
    };

    const handleAnualChange = (val) => {
        setCuotaAnualM3(val);
        if (!manualMonthly) {
            const n = parseFloat(val);
            setLimiteMensualM3(n > 0 ? (n / 12).toFixed(2) : '');
        }
    };

    const handleRecalcMonthly = () => {
        const n = parseFloat(cuotaAnualM3);
        if (!(n > 0)) {
            toast.error('Ingrese primero una cuota anual válida');
            return;
        }
        setManualMonthly(false);
        setLimiteMensualM3((n / 12).toFixed(2));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const yearNum = parseInt(anio, 10);
        if (!(yearNum >= 2000 && yearNum <= 2100)) {
            toast.error('Ingrese un año válido (2000–2100)');
            return;
        }
        if (!fechaInicio || !fechaFin) {
            toast.error('Las fechas de inicio y fin son obligatorias');
            return;
        }
        if (fechaFin < fechaInicio) {
            toast.error('La fecha de fin debe ser posterior o igual a la fecha de inicio');
            return;
        }
        const anualVal = parseFloat(cuotaAnualM3);
        if (!(anualVal > 0)) {
            toast.error('La cuota anual en m³ debe ser mayor a cero');
            return;
        }
        const mensualVal = parseFloat(limiteMensualM3);
        if (!(mensualVal > 0)) {
            toast.error('El tope mensual en m³ debe ser mayor a cero');
            return;
        }
        const alertaVal = parseFloat(porcentajeAlerta);
        if (isNaN(alertaVal) || alertaVal < 1 || alertaVal > 100) {
            toast.error('El porcentaje de alerta debe estar entre 1 y 100');
            return;
        }

        onSave?.({
            nombre_periodo: nombrePeriodo.trim() || `Permiso ${yearNum}`,
            anio: yearNum,
            fecha_inicio: fechaInicio,
            fecha_fin: fechaFin,
            cuota_anual_m3: anualVal,
            limite_mensual_m3: mensualVal,
            porcentaje_alerta: alertaVal,
            activo,
            notas: notas.trim(),
        });
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => { if (!isSaving) onClose?.(); }}
            title={isEditing ? 'Editar Cuota Anual de Pozo' : 'Nueva Cuota Anual de Pozo'}
            maxWidth="max-w-2xl"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                        <label className={`${labelCls} block mb-1`}>Año <span className="text-red-400">*</span></label>
                        <input
                            type="number"
                            min="2000"
                            max="2100"
                            value={anio}
                            onChange={(e) => handleYearChange(e.target.value)}
                            className={inputCls}
                            onWheel={(e) => { e.preventDefault(); e.currentTarget.blur(); }}
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <label className={`${labelCls} block mb-1`}>Nombre del Período</label>
                        <input
                            type="text"
                            value={nombrePeriodo}
                            onChange={(e) => setNombrePeriodo(e.target.value)}
                            placeholder="Ej. Concesión ANDA 2026"
                            className={inputCls}
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className={`${labelCls} block mb-1`}>Fecha Inicio Vigencia <span className="text-red-400">*</span></label>
                        <input
                            type="date"
                            value={fechaInicio}
                            onChange={(e) => setFechaInicio(e.target.value)}
                            className={inputCls}
                        />
                    </div>
                    <div>
                        <label className={`${labelCls} block mb-1`}>Fecha Fin Vigencia <span className="text-red-400">*</span></label>
                        <input
                            type="date"
                            value={fechaFin}
                            onChange={(e) => setFechaFin(e.target.value)}
                            className={inputCls}
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                        <label className={`${labelCls} block mb-1`}>Cuota Anual (m³) <span className="text-red-400">*</span></label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={cuotaAnualM3}
                            onChange={(e) => handleAnualChange(e.target.value)}
                            placeholder="Ej. 12000"
                            className={inputCls}
                            onWheel={(e) => { e.preventDefault(); e.currentTarget.blur(); }}
                        />
                    </div>
                    <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                            <label className={labelCls}>Tope Mensual (m³) <span className="text-red-400">*</span></label>
                            <button
                                type="button"
                                onClick={handleRecalcMonthly}
                                className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                                title="Calcular automáticamente cuota anual ÷ 12"
                            >
                                <Calculator size={11} /> ÷ 12
                            </button>
                        </div>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={limiteMensualM3}
                            onChange={(e) => {
                                setManualMonthly(true);
                                setLimiteMensualM3(e.target.value);
                            }}
                            placeholder="Ej. 1000"
                            className={inputCls}
                            onWheel={(e) => { e.preventDefault(); e.currentTarget.blur(); }}
                        />
                    </div>
                    <div>
                        <label className={`${labelCls} block mb-1`}>Alerta Preventiva (%)</label>
                        <input
                            type="number"
                            min="1"
                            max="100"
                            step="1"
                            value={porcentajeAlerta}
                            onChange={(e) => setPorcentajeAlerta(e.target.value)}
                            className={inputCls}
                            onWheel={(e) => { e.preventDefault(); e.currentTarget.blur(); }}
                        />
                    </div>
                </div>

                <div>
                    <label className={`${labelCls} block mb-1`}>Notas / Observaciones</label>
                    <textarea
                        rows={2}
                        value={notas}
                        onChange={(e) => setNotas(e.target.value)}
                        placeholder="Referencia del permiso o comentarios..."
                        className={inputCls}
                    />
                </div>

                <div className="flex items-center gap-2 pt-1">
                    <input
                        id="pozo-cuota-activo"
                        type="checkbox"
                        checked={activo}
                        onChange={(e) => setActivo(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <label htmlFor="pozo-cuota-activo" className="text-xs font-semibold text-slate-700 cursor-pointer">
                        Período activo para monitoreo y alertas mensuales en Despachos y Cortes
                    </label>
                </div>

                <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSaving}
                        className="px-4 py-2 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isSaving}
                        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                    >
                        {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                        {isSaving ? 'Guardando...' : (isEditing ? 'Actualizar Cuota' : 'Guardar Cuota')}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default PozoCuotaModal;
