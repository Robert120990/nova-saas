import {
    Layers, XCircle, FileText, FileSpreadsheet, FileCheck,
    Plus, AlertOctagon, CheckCircle2, ChevronRight, Pencil, Trash2, Scale,
    Lock, Boxes, FlaskConical, Thermometer, PackagePlus
} from 'lucide-react';
import { formatDate, formatTime } from '../../utils/dateUtils';
import Money from '../ui/Money';
import BatchRealCostCard from './BatchRealCostCard';

const EggBatchStagesModal = ({
    isOpen,
    onClose,
    stagesModal,
    canManageLots = true,
    onClosePasteurization,
    onReopenPasteurization,
    onReopenPackaging,
    onOpenAddTarimas,
    onOpenPasteurize,
    onOpenBalance,
    onOpenRemanente,
    onOpenEditRemanente,
    onDeleteRemanente,
    onNavigateEmpaque,
    onOpenWastes,
    onOpenEditWaste,
    handleDeleteWaste,
    onDeleteWaste,
    onExportSummary,
    onOpenQualityEvaluation,
    onOpenSupplies,
    onDeleteSupply
}) => {
    if (!isOpen || !stagesModal) return null;

    const tarimasUsedList = stagesModal.data?.tarimasUsed || stagesModal.data?.tarimas || [];
    const suppliesList = Array.isArray(stagesModal.data?.supplies) ? stagesModal.data.supplies : [];
    const suppliesSummary = stagesModal.data?.supplies_summary || {};
    const remanentesUsedList = stagesModal.data?.remanentes_used || stagesModal.data?.remanentesUsed || [];
    const remanentesGeneratedList = stagesModal.data?.remanentes || [];
    const wastesList = stagesModal.data?.wastes || [];
    const packagingList = stagesModal.data?.packaging_records || stagesModal.data?.packagingRecords || [];
    const pasteurizeLogsList = stagesModal.data?.pasteurization_logs || (stagesModal.data?.pasteurize_log ? [stagesModal.data.pasteurize_log] : []);
    const isPastClosed = stagesModal.data?.batch?.pasteurization_status === 'cerrado';
    const isPkgClosed = stagesModal.data?.batch?.packaging_status === 'cerrado';

    const packagedWeightLbs = parseFloat(
        stagesModal.data?.batch?.packaged_weight_lbs ??
        stagesModal.data?.totals?.packagedWeight ??
        stagesModal.batch?.packaged_weight_lbs ??
        packagingList.reduce((acc, p) => acc + (parseFloat(p.total_batch_weight_lbs) || 0), 0) ??
        0
    );

    return (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 z-50 animate-in fade-in duration-150">
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-6xl w-full max-h-[92vh] sm:max-h-[90vh] flex flex-col text-slate-900 overflow-hidden">
                {/* Header */}
                <div className="p-3.5 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                        <div className="p-2 sm:p-2.5 bg-indigo-100 text-indigo-700 rounded-xl shrink-0">
                            <Layers size={20} className="sm:w-[22px] sm:h-[22px]" />
                        </div>
                        <div>
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 uppercase tracking-tight">
                                Visualizador y Control de Etapas de Producción
                            </h3>
                            <div className="flex items-center gap-1.5 sm:gap-2 mt-0.5 text-xs text-slate-500 font-medium flex-wrap">
                                <span>Lote: <b className="text-indigo-600">{stagesModal.batch?.batch_code_display || stagesModal.batch?.batch_uuid}</b></span>
                                <span>•</span>
                                <span className="capitalize">{stagesModal.batch?.product_type} ({stagesModal.batch?.presentation})</span>
                                <span>•</span>
                                <span className="font-bold text-teal-700">{parseFloat(stagesModal.data?.totals?.totalInputWeight ?? stagesModal.data?.batch?.total_input_weight_lbs ?? stagesModal.batch?.input_weight_lbs ?? 0).toLocaleString()} Lbs Entrantes</span>
                                {stagesModal.batch?.pasteurization_lot && (
                                    <>
                                        <span>•</span>
                                        <span className="font-mono text-amber-700 font-bold">Past: {stagesModal.batch.pasteurization_lot}</span>
                                    </>
                                )}
                                {Boolean(stagesModal.batch?.is_coproduct || stagesModal.data?.batch?.is_coproduct) && (
                                    <>
                                        <span>•</span>
                                        <span className="bg-teal-50 border border-teal-200 text-teal-800 font-bold text-[10px] px-2 py-0.5 rounded-md flex items-center gap-1">
                                            🔗 Co-Producto Compartido
                                            {(stagesModal.batch?.parent_batch_code || stagesModal.data?.batch?.parent_batch_code) && (
                                                <span className="font-mono text-teal-600">({stagesModal.batch?.parent_batch_code || stagesModal.data?.batch?.parent_batch_code})</span>
                                            )}
                                        </span>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                        <XCircle size={20} />
                    </button>
                </div>

                {/* Content */}
                <div className="p-3.5 sm:p-6 overflow-y-auto space-y-4 sm:space-y-6 flex-1">
                    {stagesModal.loading ? (
                        <div className="p-12 text-center text-slate-500 text-xs font-medium animate-pulse">
                            Cargando flujo y balance de etapas...
                        </div>
                    ) : (
                        <>
                            {/* Resumen de Costo Real Consolidado del Lote */}
                            <BatchRealCostCard costBreakdown={stagesModal.data?.cost_breakdown} />

                            {/* 5 Etapas Stepper / Timeline */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                                {/* ETAPA 1: QUEBRAJE */}
                                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded-md text-[10px] font-bold uppercase">
                                                Etapa 1: Quebraje
                                            </span>
                                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" title="Activa / Procesada" />
                                        </div>
                                        <h4 className="font-bold text-xs text-slate-800">Entrada & Quebrado</h4>
                                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                                            <div>Total: <b className="text-slate-900">{parseFloat(stagesModal.data?.totals?.totalInputWeight ?? stagesModal.data?.batch?.total_input_weight_lbs ?? stagesModal.data?.batch?.input_weight_lbs ?? 0).toLocaleString()} Lbs</b></div>
                                            <div>Materia Prima: <span className="font-medium">{stagesModal.data?.raw_materials?.length || 0} ingresos</span></div>
                                            <div>Tarimas: <span className="font-medium text-indigo-700">{tarimasUsedList.length} tarimas</span></div>
                                            {(stagesModal.data?.batch?.quebraje_inicio || stagesModal.batch?.quebraje_inicio) && (
                                                <div className="text-[11px] text-amber-950 font-bold bg-amber-50 border border-amber-200 px-2 py-1 rounded-md mt-1">
                                                    Horario: {stagesModal.data?.batch?.quebraje_inicio || stagesModal.batch?.quebraje_inicio} - {stagesModal.data?.batch?.quebraje_fin || stagesModal.batch?.quebraje_fin || 'En proceso'}
                                                    {(stagesModal.data?.batch?.egg_condition || stagesModal.batch?.egg_condition) && (
                                                        <span className="block text-[10px] text-amber-800 font-semibold mt-0.5">
                                                            Condición: {stagesModal.data?.batch?.egg_condition || stagesModal.batch?.egg_condition}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                            {Boolean(stagesModal.batch?.is_coproduct || stagesModal.data?.batch?.is_coproduct) && (
                                                <div className="text-[10px] text-teal-800 bg-teal-50 border border-teal-200 rounded px-1.5 py-1 font-medium mt-1">
                                                    🔗 Materia prima compartida con corrida origen.
                                                </div>
                                            )}
                                            {isPastClosed && (
                                                <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1 pt-1">
                                                    <Lock size={10} /> Quebraje cerrado por pasteurización
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={isPastClosed && !canManageLots}
                                        onClick={() => {
                                            if (isPastClosed && !canManageLots) return;
                                            onOpenAddTarimas && onOpenAddTarimas(stagesModal.batch);
                                        }}
                                        className={`mt-4 w-full py-1.5 px-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shadow-xs ${
                                            isPastClosed && !canManageLots
                                                ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                                                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                        }`}
                                    >
                                        <Plus size={13} />
                                        + Agregar Tarimas {isPastClosed ? '(Bloqueado)' : ''}
                                    </button>
                                </div>

                                {/* ETAPA 2: PASTEURIZADO & BALANCE */}
                                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="px-2 py-0.5 bg-amber-100 text-amber-800 rounded-md text-[10px] font-bold uppercase">
                                                Etapa 2: Pasteurización
                                            </span>
                                            <span className={`w-2.5 h-2.5 rounded-full ${stagesModal.data?.batch?.status === 'pasteurizado' || stagesModal.data?.batch?.status === 'empaquetado' || stagesModal.data?.batch?.status === 'aprobado_calidad' ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'}`} />
                                        </div>
                                        <h4 className="font-bold text-xs text-slate-800">Tratamiento Térmico</h4>
                                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                                            <div>Estado: <b className="capitalize text-slate-900">{stagesModal.data?.batch?.status?.replace('_', ' ')}</b></div>
                                            {stagesModal.data?.batch?.pasteurization_lot && (
                                                <div className="font-mono text-amber-800 font-bold text-[11px]">
                                                    Lote: {stagesModal.data.batch.pasteurization_lot}
                                                </div>
                                            )}
                                            {isPastClosed ? (
                                                <div className="text-[10px] text-emerald-700 font-bold flex items-center gap-1">
                                                    <Lock size={10} /> Past. Cerrada Oficial
                                                </div>
                                            ) : (
                                                <div className="text-[10px] text-amber-700 font-medium">Abierto a modificaciones</div>
                                            )}
                                            {stagesModal.data?.pasteurize_log ? (
                                                <>
                                                    <div>Temp: <b>{stagesModal.data.pasteurize_log.temperature_c}°C</b></div>
                                                    <div>Tiempo: <b>{stagesModal.data.pasteurize_log.holding_time_seconds}s</b></div>
                                                    {(stagesModal.data.pasteurize_log.start_time || stagesModal.data.pasteurize_log.end_time) && (
                                                        <div className="text-[11px] text-amber-950 font-bold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded mt-1">
                                                            Horario: {stagesModal.data.pasteurize_log.start_time || '-'} a {stagesModal.data.pasteurize_log.end_time || '-'}
                                                        </div>
                                                    )}
                                                    {(stagesModal.data.pasteurize_log.temp_huevo_inicio || stagesModal.data.pasteurize_log.temp_agua_inicio) && (
                                                        <div className="grid grid-cols-2 gap-1 text-[10px] bg-white border border-amber-100 rounded p-1.5 mt-1 font-mono">
                                                            <div>T° Huevo: <b className="text-amber-800">{stagesModal.data.pasteurize_log.temp_huevo_inicio || '-'} / {stagesModal.data.pasteurize_log.temp_huevo_fin || '-'}</b></div>
                                                            <div>T° Agua: <b className="text-blue-800">{stagesModal.data.pasteurize_log.temp_agua_inicio || '-'} / {stagesModal.data.pasteurize_log.temp_agua_fin || '-'}</b></div>
                                                            <div>Flujo: <b>{stagesModal.data.pasteurize_log.flujo_inicio || '-'} / {stagesModal.data.pasteurize_log.flujo_fin || '-'}</b></div>
                                                            <div>V.B. T: <b>{stagesModal.data.pasteurize_log.vb_tiempo_inicio || '-'} / {stagesModal.data.pasteurize_log.vb_tiempo_fin || '-'}</b></div>
                                                        </div>
                                                    )}
                                                </>
                                            ) : (
                                                <div className="text-amber-700 text-[11px] font-medium italic">Sin registro térmico</div>
                                            )}
                                            {parseFloat(stagesModal.data?.batch?.yield_liquid_lbs || 0) > 0 && (
                                                <div className="text-teal-700 font-bold text-[11px]">
                                                    Líquido: {parseFloat(stagesModal.data.batch.yield_liquid_lbs).toLocaleString()} Lbs
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-4 flex flex-col gap-1.5">
                                        <div className="flex gap-1.5">
                                            {(stagesModal.data?.batch?.status === 'en_proceso' || stagesModal.data?.batch?.status === 'creado') ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenPasteurize && onOpenPasteurize(stagesModal.batch)}
                                                    className="flex-1 py-1.5 px-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                                >
                                                    <CheckCircle2 size={13} />
                                                    Pasteurizar
                                                </button>
                                            ) : (
                                                <div className="flex-1 py-1 text-center text-[11px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-center">
                                                    ✓ Pasteurizado
                                                </div>
                                            )}
                                            {onOpenBalance && (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenBalance(stagesModal.batch || stagesModal.data?.batch)}
                                                    className="py-1.5 px-2.5 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 shadow-2xs"
                                                    title="Editar Balance de Masas (Rendimiento Líquido, Cáscara, Merma)"
                                                >
                                                    <Scale size={12} />
                                                    Balance
                                                </button>
                                            )}
                                        </div>
                                        {/* Cerrar / Reabrir Pasteurización */}
                                        {isPastClosed ? (
                                            canManageLots && onReopenPasteurization && (
                                                <button
                                                    type="button"
                                                    onClick={() => onReopenPasteurization(stagesModal.batch || stagesModal.data?.batch)}
                                                    className="w-full py-1 px-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 rounded-lg text-[10px] font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                                >
                                                    <Lock size={11} className="text-amber-600" />
                                                    Reabrir Pasteurización
                                                </button>
                                            )
                                        ) : (
                                            onClosePasteurization && (
                                                <button
                                                    type="button"
                                                    onClick={() => onClosePasteurization(stagesModal.batch || stagesModal.data?.batch)}
                                                    className="w-full py-1 px-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                                >
                                                    <Lock size={11} />
                                                    Cerrar Pasteurización
                                                </button>
                                            )
                                        )}
                                    </div>
                                </div>

                                {/* ETAPA 3: REMANENTES & SOBRANTES */}
                                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="px-2 py-0.5 bg-teal-100 text-teal-800 rounded-md text-[10px] font-bold uppercase">
                                                Etapa 3: Remanentes
                                            </span>
                                            <span className={`w-2.5 h-2.5 rounded-full ${remanentesGeneratedList.length > 0 ? 'bg-teal-500' : 'bg-slate-300'}`} />
                                        </div>
                                        <h4 className="font-bold text-xs text-slate-800">Sobrantes / Tanque</h4>
                                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                                            <div>Generados: <b className="text-teal-700">{remanentesGeneratedList.length} reg</b></div>
                                            <div>Total Sobrante: <b>{remanentesGeneratedList.reduce((acc, r) => acc + (parseFloat(r.weight_lbs || r.quantity_lbs || 0)), 0).toFixed(1)} Lbs</b></div>
                                            <div>De otras prod.: <b className="text-indigo-700">{remanentesUsedList.length} reg</b></div>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onOpenRemanente && onOpenRemanente(stagesModal.batch)}
                                        className="mt-4 w-full py-1.5 px-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                    >
                                        <Plus size={13} />
                                        + Registrar Remanente
                                    </button>
                                </div>

                                {/* ETAPA 4: EMPAQUE FINAL & BALANCE */}
                                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="px-2 py-0.5 bg-purple-100 text-purple-800 rounded-md text-[10px] font-bold uppercase">
                                                Etapa 4: Empaque
                                            </span>
                                            <span className={`w-2.5 h-2.5 rounded-full ${packagedWeightLbs > 0 ? 'bg-purple-600' : 'bg-slate-300'}`} />
                                        </div>
                                        <h4 className="font-bold text-xs text-slate-800">Envasado</h4>
                                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                                            <div>Rendimiento: <b>{parseFloat(stagesModal.data?.batch?.yield_liquid_lbs || 0).toLocaleString()} Lbs</b></div>
                                            <div>Envasado: <b className="text-purple-700">{packagedWeightLbs.toLocaleString()} Lbs</b></div>
                                            <div>Estado: <b className={`capitalize font-bold ${isPkgClosed ? 'text-emerald-700' : 'text-slate-800'}`}>{stagesModal.data?.batch?.packaging_status || (packagedWeightLbs > 0 ? 'en_envasado' : 'pendiente')}</b></div>
                                            {Number(stagesModal.data?.batch?.packaging_efficiency_pct) > 0 ? (
                                                <div className="text-[11px] font-bold text-emerald-700">
                                                    Eficiencia: {stagesModal.data.batch.packaging_efficiency_pct}%
                                                </div>
                                            ) : null}
                                            {(stagesModal.data?.batch?.empaque_inicio || stagesModal.batch?.empaque_inicio) && (
                                                <div className="text-[11px] text-purple-950 font-bold bg-purple-50 border border-purple-200 px-2 py-0.5 rounded mt-1">
                                                    Horario: {stagesModal.data?.batch?.empaque_inicio || stagesModal.batch?.empaque_inicio} a {stagesModal.data?.batch?.empaque_fin || stagesModal.batch?.empaque_fin || 'En proceso'}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-4 flex flex-col gap-1.5">
                                        <div className="flex gap-1.5">
                                            <button
                                                type="button"
                                                onClick={onNavigateEmpaque}
                                                className="flex-1 py-1.5 px-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                            >
                                                Ir a Empaque
                                                <ChevronRight size={13} />
                                            </button>
                                            {onOpenBalance && (
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenBalance(stagesModal.batch || stagesModal.data?.batch)}
                                                    className="py-1.5 px-2.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 shadow-2xs"
                                                    title="Editar Balance de Masas"
                                                >
                                                    <Scale size={12} />
                                                    Balance
                                                </button>
                                            )}
                                        </div>
                                        {isPkgClosed && onReopenPackaging && (
                                            <button
                                                type="button"
                                                onClick={() => onReopenPackaging(stagesModal.batch || stagesModal.data?.batch)}
                                                className="w-full py-1 px-2 bg-purple-50 hover:bg-purple-100 border border-purple-300 text-purple-800 rounded-lg text-[10px] font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                                title="Reabrir empaque del lote para modificaciones o nuevos envasados"
                                            >
                                                <Lock size={11} className="text-purple-600" />
                                                Reabrir Empaque
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* ETAPA 5: CALIDAD E INOCUIDAD (FQ & MB) */}
                                <div className="border border-slate-200 rounded-xl p-4 bg-teal-50/40 border-teal-200/80 relative flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="px-2 py-0.5 bg-teal-100 text-teal-800 rounded-md text-[10px] font-bold uppercase">
                                                Etapa 5: Calidad (LAB-004)
                                            </span>
                                            <span
                                                className={`w-2.5 h-2.5 rounded-full ${
                                                    stagesModal.data?.batch?.status === 'aprobado_calidad'
                                                        ? 'bg-emerald-500'
                                                        : stagesModal.data?.batch?.status === 'bloqueado_haccp'
                                                        ? 'bg-rose-500'
                                                        : 'bg-amber-400 animate-pulse'
                                                }`}
                                                title={stagesModal.data?.batch?.status === 'aprobado_calidad' ? 'Liberado para Venta' : 'En Cuarentena / Evaluación'}
                                            />
                                        </div>
                                        <h4 className="font-bold text-xs text-slate-800">FQ & Microbiología</h4>
                                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                                            <div>
                                                Dictamen:{' '}
                                                <b className={`capitalize font-bold ${
                                                    stagesModal.data?.batch?.status === 'aprobado_calidad'
                                                        ? 'text-emerald-700'
                                                        : stagesModal.data?.batch?.status === 'bloqueado_haccp'
                                                        ? 'text-rose-700'
                                                        : 'text-amber-700'
                                                }`}>
                                                    {stagesModal.data?.batch?.status === 'aprobado_calidad'
                                                        ? 'Liberado'
                                                        : stagesModal.data?.batch?.status === 'bloqueado_haccp'
                                                        ? 'Bloqueado HACCP'
                                                        : 'En Cuarentena'}
                                                </b>
                                            </div>
                                            {stagesModal.data?.batch?.measured_solids_pct && (
                                                <div>Sólidos: <b>{stagesModal.data.batch.measured_solids_pct}%</b></div>
                                            )}
                                            {stagesModal.data?.batch?.measured_brix && (
                                                <div>Brix: <b>{stagesModal.data.batch.measured_brix}°Bx</b></div>
                                            )}
                                            <div className="text-[10px] text-slate-500 pt-1">
                                                {stagesModal.data?.batch?.status === 'aprobado_calidad'
                                                    ? '✓ Lote 100% conforme para despacho'
                                                    : '⏳ Medición FQ / Incubación MB 48h'}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="mt-4">
                                        <button
                                            type="button"
                                            onClick={() => onOpenQualityEvaluation && onOpenQualityEvaluation(stagesModal.batch || stagesModal.data?.batch)}
                                            className="w-full py-1.5 px-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1 shadow-xs"
                                        >
                                            <FlaskConical size={13} />
                                            Evaluar Calidad FQ / MB
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* DETALLE DE TARIMAS UTILIZADAS */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                        <Layers size={14} className="text-indigo-600 shrink-0" />
                                        Tarimas Utilizadas en esta Producción ({tarimasUsedList.length})
                                    </h4>
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 text-left sm:text-right">
                                        <span className="text-[11px] font-bold text-indigo-700">
                                            Total: {tarimasUsedList.reduce((acc, t) => acc + (parseFloat(t.quantity_lbs) || 0), 0).toLocaleString()} Lbs • {tarimasUsedList.reduce((acc, t) => acc + (parseInt(t.boxes_count) || 0), 0)} Cajas
                                        </span>
                                        {tarimasUsedList.some(t => t.is_initial) && tarimasUsedList.some(t => t.is_added) && (
                                            <span className="text-[10px] text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-md self-start sm:self-auto">
                                                ({tarimasUsedList.filter(t => t.is_initial).length} inicial • {tarimasUsedList.filter(t => t.is_added).length} agregadas)
                                            </span>
                                        )}
                                    </div>
                                </div>
                                {tarimasUsedList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[580px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Tarima #</th>
                                                    <th className="py-1.5">Ingreso / Tipo</th>
                                                    <th className="py-1.5">Lote Prov.</th>
                                                    <th className="py-1.5">Proveedor</th>
                                                    <th className="py-1.5">Tipo Huevo</th>
                                                    <th className="py-1.5 text-center">Cajas</th>
                                                    <th className="py-1.5 text-right">Peso (Lbs)</th>
                                                    <th className="py-1.5 text-center">Ubicación</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(tarimasUsedList) ? tarimasUsedList : []).map((t, ti) => (
                                                    <tr key={ti} className="hover:bg-slate-50">
                                                        <td className="py-2 font-mono font-bold text-indigo-700">
                                                            #{t.tarima_number || (ti + 1)}
                                                            {t.is_partial && <span className="ml-1 text-[9px] text-amber-600 bg-amber-50 px-1 py-0.2 rounded font-normal">Parcial</span>}
                                                        </td>
                                                        <td className="py-2">
                                                            {t.is_initial ? (
                                                                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1 shadow-2xs">
                                                                    ⭐ Inicial
                                                                </span>
                                                            ) : t.is_added ? (
                                                                <span className="text-[10px] font-bold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1 shadow-2xs">
                                                                    ➕ Agregada
                                                                </span>
                                                            ) : (
                                                                <span className="text-[10px] text-slate-500 font-medium">Estándar</span>
                                                            )}
                                                        </td>
                                                        <td className="py-2 font-mono font-semibold text-slate-800">{t.provider_lot || '-'}</td>
                                                        <td className="py-2 text-slate-600">{t.provider_name || 'HUEVO EN CASCARÓN'}</td>
                                                        <td className="py-2 capitalize font-medium text-slate-700">{t.egg_type || 'comercial'}</td>
                                                        <td className="py-2 text-center font-bold text-slate-900">{t.boxes_count || 0} cjs</td>
                                                        <td className="py-2 text-right font-black text-slate-900">{parseFloat(t.quantity_lbs || 0).toLocaleString()} Lbs</td>
                                                        <td className="py-2 text-center">
                                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${(t.storage_location || 'abajo') === 'abajo' ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
                                                                {t.storage_location || 'abajo'}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No hay detalle individual de tarimas disponible para este lote.</p>
                                )}
                            </div>

                            {/* REGISTROS TÉRMICOS DE PASTEURIZACIÓN (PRO:006) */}
                            {pasteurizeLogsList.length > 0 && (
                                <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                            <Thermometer size={14} className="text-amber-600 shrink-0" />
                                            Registros de Pasteurización PRO:006 ({pasteurizeLogsList.length})
                                        </h4>
                                        <span className="text-[11px] font-bold text-amber-800">
                                            {stagesModal.data?.batch?.pasteurization_lot ? `Lote: ${stagesModal.data.batch.pasteurization_lot}` : ''}
                                        </span>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[680px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Horario</th>
                                                    <th className="py-1.5 text-center">T° Huevo (Ini / Fin)</th>
                                                    <th className="py-1.5 text-center">T° Agua (Ini / Fin)</th>
                                                    <th className="py-1.5 text-center">V.B. Tiempo</th>
                                                    <th className="py-1.5 text-center">V.B. Booster</th>
                                                    <th className="py-1.5 text-center">Flujo</th>
                                                    <th className="py-1.5 text-center">Empaque #1</th>
                                                    <th className="py-1.5 text-center">T° Efectiva / Sostén</th>
                                                    <th className="py-1.5">Operador</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(pasteurizeLogsList) ? pasteurizeLogsList : []).map((log, li) => (
                                                    <tr key={log.id || li} className="hover:bg-slate-50">
                                                        <td className="py-2 font-mono font-bold text-amber-800">
                                                            {(log.start_time || log.end_time) ? `${log.start_time || '-'} a ${log.end_time || '-'}` : (log.created_at ? formatTime(log.created_at) : `Ciclo #${li + 1}`)}
                                                        </td>
                                                        <td className="py-2 text-center font-mono font-bold text-amber-900">
                                                            {(log.temp_huevo_inicio || log.temp_huevo_fin) ? `${log.temp_huevo_inicio || '-'} / ${log.temp_huevo_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-mono text-blue-700">
                                                            {(log.temp_agua_inicio || log.temp_agua_fin) ? `${log.temp_agua_inicio || '-'} / ${log.temp_agua_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-mono text-slate-700">
                                                            {(log.vb_tiempo_inicio || log.vb_tiempo_fin) ? `${log.vb_tiempo_inicio || '-'} / ${log.vb_tiempo_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-mono text-slate-700">
                                                            {(log.vb_booster_inicio || log.vb_booster_fin) ? `${log.vb_booster_inicio || '-'} / ${log.vb_booster_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-mono text-slate-700">
                                                            {(log.flujo_inicio || log.flujo_fin) ? `${log.flujo_inicio || '-'} / ${log.flujo_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-mono text-purple-700">
                                                            {(log.empaque_inicio || log.empaque_fin) ? `${log.empaque_inicio || '-'} / ${log.empaque_fin || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center font-medium">
                                                            <span className="bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                                                {log.temperature_c}°C • {log.holding_time_seconds}s
                                                            </span>
                                                        </td>
                                                        <td className="py-2 text-slate-600 text-[11px]">
                                                            {log.operator_name || '-'}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {/* INSUMOS Y ADITIVOS UTILIZADOS EN ESTA PRODUCCIÓN */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                            <PackagePlus size={14} className="text-indigo-600 shrink-0" />
                                            Insumos y Aditivos Consumidos ({suppliesList.length})
                                        </h4>
                                        {suppliesList.length > 0 && (
                                            <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                                En costo real: <Money value={suppliesSummary.included_cost || 0} />
                                            </span>
                                        )}
                                    </div>
                                    {onOpenSupplies && (
                                        <button
                                            type="button"
                                            onClick={() => onOpenSupplies(stagesModal.batch)}
                                            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 self-start sm:self-auto"
                                        >
                                            <Plus size={12} />
                                            Agregar Insumo
                                        </button>
                                    )}
                                </div>
                                {suppliesList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[600px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Insumo</th>
                                                    <th className="py-1.5">Categoría</th>
                                                    <th className="py-1.5 text-right">Cantidad</th>
                                                    <th className="py-1.5 text-right">Costo Unit.</th>
                                                    <th className="py-1.5 text-right">Total</th>
                                                    <th className="py-1.5 text-center">Impacto Costeo</th>
                                                    <th className="py-1.5 text-center">Acción</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {suppliesList.map((s) => (
                                                    <tr key={s.id} className="hover:bg-slate-50">
                                                        <td className="py-2 font-semibold text-slate-800">
                                                            {s.supply_code ? <span className="font-mono text-indigo-600 mr-1">[{s.supply_code}]</span> : null}
                                                            {s.supply_name}
                                                            {s.notes ? <span className="block text-[10px] text-slate-400 italic">{s.notes}</span> : null}
                                                        </td>
                                                        <td className="py-2 capitalize text-slate-600 text-[11px]">{String(s.category || '').replace('_', ' ')}</td>
                                                        <td className="py-2 text-right font-bold text-slate-900">
                                                            {Number(s.quantity || 0).toLocaleString()} {s.unit}
                                                        </td>
                                                        <td className="py-2 text-right text-slate-700">
                                                            <Money value={s.unit_cost || 0} digits={4} />
                                                        </td>
                                                        <td className="py-2 text-right font-black text-indigo-700">
                                                            <Money value={s.total_cost || 0} />
                                                        </td>
                                                        <td className="py-2 text-center">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${s.include_in_cost ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                                                {s.include_in_cost ? 'Incluido' : 'Solo inventario'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 text-center">
                                                            {onDeleteSupply && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => onDeleteSupply(stagesModal.batch, s.id)}
                                                                    className="p-1 hover:bg-rose-100 text-rose-600 rounded transition-colors"
                                                                    title="Eliminar insumo del lote"
                                                                >
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No se han registrado insumos ni aditivos adicionales en este lote.</p>
                                )}
                            </div>

                            {/* REMANENTES DE OTRAS PRODUCCIONES UTILIZADOS */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                        <Boxes size={14} className="text-teal-600 shrink-0" />
                                        Remanentes de Otras Producciones Utilizados en este Lote ({remanentesUsedList.length})
                                    </h4>
                                    <span className="text-[11px] font-bold text-teal-700">
                                        Total: {remanentesUsedList.reduce((acc, r) => acc + (parseFloat(r.quantity_lbs || r.weight_lbs) || 0), 0).toFixed(1)} Lbs
                                    </span>
                                </div>
                                {remanentesUsedList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[580px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Lote Origen</th>
                                                    <th className="py-1.5">Fecha Origen</th>
                                                    <th className="py-1.5">Código Rem.</th>
                                                    <th className="py-1.5">Producto</th>
                                                    <th className="py-1.5 text-right">Peso Utilizado (Lbs)</th>
                                                    <th className="py-1.5 text-center">Térmico</th>
                                                    <th className="py-1.5">Notas</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(remanentesUsedList) ? remanentesUsedList : []).map((r, ri) => (
                                                    <tr key={ri} className="hover:bg-slate-50">
                                                        <td className="py-2 font-mono font-bold text-indigo-700">{r.source_batch_code || `Lote #${r.batch_id}`}</td>
                                                        <td className="py-2 text-slate-600">{r.source_batch_date ? formatDate(r.source_batch_date) : '-'}</td>
                                                        <td className="py-2 font-mono font-medium text-teal-800">{r.remanente_code || `REM-${r.id}`}</td>
                                                        <td className="py-2 capitalize font-medium">{r.product_type}</td>
                                                        <td className="py-2 text-right font-black text-teal-700">{parseFloat(r.quantity_lbs || r.weight_lbs || 0).toFixed(1)} Lbs</td>
                                                        <td className="py-2 text-center">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${r.is_pasteurized ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                                                {r.is_pasteurized ? 'Pasteurizado' : 'Crudo'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 text-slate-500 italic text-[11px]">{r.notes || '-'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No se consumieron remanentes de producciones anteriores en este lote.</p>
                                )}
                            </div>

                            {/* Detalle de Remanentes Registrados (Generados en este lote) */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-teal-500 shrink-0" />
                                        Materia Prima Remanente Generada en este Lote ({remanentesGeneratedList.length})
                                    </h4>
                                    <button
                                        type="button"
                                        onClick={() => onOpenRemanente && onOpenRemanente(stagesModal.batch)}
                                        className="px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 self-start sm:self-auto"
                                    >
                                        <Plus size={12} />
                                        + Registrar Remanente
                                    </button>
                                </div>
                                {remanentesGeneratedList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[580px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Código</th>
                                                    <th className="py-1.5">Producto</th>
                                                    <th className="py-1.5 text-right">Peso (Lbs)</th>
                                                    <th className="py-1.5 text-center">Térmico</th>
                                                    <th className="py-1.5">Destino</th>
                                                    <th className="py-1.5">Notas</th>
                                                    <th className="py-1.5 text-center">Acciones</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(remanentesGeneratedList) ? remanentesGeneratedList : []).map(r => (
                                                    <tr key={r.id} className="hover:bg-slate-50">
                                                        <td className="py-2 font-mono font-bold text-teal-800">{r.remanente_code || `REM-${r.id}`}</td>
                                                        <td className="py-2 capitalize font-medium">{r.product_type}</td>
                                                        <td className="py-2 text-right font-bold text-teal-700">{parseFloat(r.weight_lbs || r.quantity_lbs || 0).toFixed(1)} Lbs</td>
                                                        <td className="py-2 text-center">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${r.is_pasteurized ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                                                {r.is_pasteurized ? 'Pasteurizado' : 'Sin Pasteurizar'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 capitalize text-slate-700">{(r.destination || r.storage_location || '-').replace('_', ' ')}</td>
                                                        <td className="py-2 text-slate-500 italic text-[11px]">{r.notes || '-'}</td>
                                                        <td className="py-2 text-center">
                                                            <div className="flex items-center justify-center gap-1">
                                                                {onOpenEditRemanente && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenEditRemanente(r)}
                                                                        className="p-1 hover:bg-teal-100 text-teal-700 rounded transition-colors"
                                                                        title="Editar remanente"
                                                                    >
                                                                        <Pencil size={13} />
                                                                    </button>
                                                                )}
                                                                {onDeleteRemanente && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onDeleteRemanente(r.id)}
                                                                        className="p-1 hover:bg-rose-100 text-rose-600 rounded transition-colors"
                                                                        title="Eliminar remanente"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No se han registrado remanentes ni sobrantes para este lote.</p>
                                )}
                            </div>

                            {/* Resumen de Mermas de Producción */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                        <AlertOctagon size={14} className="text-rose-600 shrink-0" />
                                        Mermas y Pérdidas del Lote ({wastesList.length})
                                    </h4>
                                    <button
                                        type="button"
                                        onClick={() => onOpenWastes && onOpenWastes(stagesModal.batch)}
                                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 self-start sm:self-auto"
                                    >
                                        <Plus size={12} />
                                        + Registrar Merma
                                    </button>
                                </div>
                                {wastesList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[560px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Etapa</th>
                                                    <th className="py-1.5">Tipo Merma</th>
                                                    <th className="py-1.5 text-right">Peso (Lbs)</th>
                                                    <th className="py-1.5">Registrado Por</th>
                                                    <th className="py-1.5">Notas</th>
                                                    <th className="py-1.5 text-center">Acciones</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(wastesList) ? wastesList : []).map(w => (
                                                    <tr key={w.id} className="hover:bg-slate-50">
                                                        <td className="py-2 capitalize font-semibold text-slate-800">{w.stage}</td>
                                                        <td className="py-2 capitalize text-rose-700 font-bold">{w.waste_type?.replace('_', ' ')}</td>
                                                        <td className="py-2 text-right font-black text-slate-900">{parseFloat(w.weight_lbs || w.quantity_lbs || 0).toFixed(1)} Lbs</td>
                                                        <td className="py-2 text-slate-600">{w.operator_name || '-'}</td>
                                                        <td className="py-2 text-slate-500 italic text-[11px]">{w.notes || w.reason || '-'}</td>
                                                        <td className="py-2 text-center">
                                                            <div className="flex items-center justify-center gap-1">
                                                                {onOpenEditWaste && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => onOpenEditWaste(w)}
                                                                        className="p-1 hover:bg-rose-100 text-rose-700 rounded transition-colors"
                                                                        title="Editar merma"
                                                                    >
                                                                        <Pencil size={13} />
                                                                    </button>
                                                                )}
                                                                {(handleDeleteWaste || onDeleteWaste) && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => (handleDeleteWaste || onDeleteWaste)(w.id)}
                                                                        className="p-1 hover:bg-rose-100 text-rose-600 rounded transition-colors"
                                                                        title="Eliminar registro de merma"
                                                                    >
                                                                        <Trash2 size={13} />
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No se han registrado mermas extraordinarias para este lote.</p>
                                )}
                            </div>

                            {/* REGISTROS DE ENVASADO COMERCIAL */}
                            <div className="border border-slate-200 rounded-xl p-3.5 sm:p-4 bg-white space-y-2">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                                        <Boxes size={14} className="text-purple-600 shrink-0" />
                                        Registros de Envasado del Lote ({packagingList.length})
                                    </h4>
                                    <span className="text-[11px] font-bold text-purple-700">
                                        Total: {packagedWeightLbs.toLocaleString()} Lbs • {packagingList.reduce((acc, p) => acc + (parseInt(p.units_packaged, 10) || 0), 0)} Unidades
                                    </span>
                                </div>
                                {packagingList.length > 0 ? (
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[680px] text-left text-xs">
                                            <thead>
                                                <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px]">
                                                    <th className="py-1.5">Lote Empaque</th>
                                                    <th className="py-1.5">Presentación</th>
                                                    <th className="py-1.5 text-center">Unidades</th>
                                                    <th className="py-1.5 text-right">Peso Unit.</th>
                                                    <th className="py-1.5 text-right">Peso Total (Lbs)</th>
                                                    <th className="py-1.5 text-center">Horario</th>
                                                    <th className="py-1.5 text-center">Zona / Temp</th>
                                                    <th className="py-1.5 text-center">Calidad</th>
                                                    <th className="py-1.5">Fecha</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                                {(Array.isArray(packagingList) ? packagingList : []).map(p => (
                                                    <tr key={p.id} className="hover:bg-slate-50">
                                                        <td className="py-2 font-mono font-bold text-purple-700">{p.lot_code}</td>
                                                        <td className="py-2 capitalize font-medium">{p.presentation || p.product_type}</td>
                                                        <td className="py-2 text-center font-bold text-slate-900">{p.units_packaged} u.</td>
                                                        <td className="py-2 text-right text-slate-600">{parseFloat(p.weight_per_unit_lbs || 0).toFixed(1)} Lbs</td>
                                                        <td className="py-2 text-right font-black text-purple-800">{parseFloat(p.total_batch_weight_lbs || 0).toLocaleString()} Lbs</td>
                                                        <td className="py-2 text-center font-mono text-purple-900 text-[10px]">
                                                            {(p.packaging_start_time || p.packaging_end_time) ? `${p.packaging_start_time || '-'} a ${p.packaging_end_time || '-'}` : '-'}
                                                        </td>
                                                        <td className="py-2 text-center">
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-slate-100 text-slate-700">
                                                                {p.warehouse_zone || 'COOLER'} ({p.product_state || 'líquido'})
                                                            </span>
                                                        </td>
                                                        <td className="py-2 text-center">
                                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${p.quality_status === 'liberado' ? 'bg-emerald-100 text-emerald-800' : p.quality_status === 'bloqueado_haccp' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                                                                {p.quality_status || 'pendiente'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2 text-slate-500 text-[11px]">{p.created_at ? formatDate(p.created_at) : '-'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400 italic">No hay registros de envasado comercial para este lote todavía.</p>
                                )}
                            </div>
                        </>
                    )}
                </div>

                {/* Footer */}
                <div className="p-3 sm:p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="text-[11px] sm:text-xs font-bold text-slate-500 uppercase shrink-0">Exportar:</span>
                        <button
                            type="button"
                            onClick={() => onExportSummary && onExportSummary(stagesModal.batch?.id, 'pdf')}
                            className="px-2.5 sm:px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1 shadow-xs"
                        >
                            <FileText size={13} />
                            PDF
                        </button>
                        <button
                            type="button"
                            onClick={() => onExportSummary && onExportSummary(stagesModal.batch?.id, 'excel')}
                            className="px-2.5 sm:px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1 shadow-xs"
                        >
                            <FileSpreadsheet size={13} />
                            Excel
                        </button>
                        <button
                            type="button"
                            onClick={() => onExportSummary && onExportSummary(stagesModal.batch?.id, 'word')}
                            className="px-2.5 sm:px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1 shadow-xs"
                        >
                            <FileCheck size={13} />
                            Word
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full sm:w-auto px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold transition-colors text-center"
                    >
                        Cerrar
                    </button>
                </div>
            </div>
        </div>
    );
};

export default EggBatchStagesModal;
