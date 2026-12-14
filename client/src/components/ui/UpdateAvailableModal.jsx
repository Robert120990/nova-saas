import { useEffect, useState } from 'react';
import { Sparkles, RotateCw, X, CheckCircle2, Clock, ShieldCheck, ChevronDown, FileText } from 'lucide-react';

const NOTE_BADGE_STYLES = {
    'Nuevo': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    'Corrección': 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    'Mejora': 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    'Actualización': 'bg-slate-500/20 text-slate-300 border-slate-600/40',
};

/**
 * Modal / Card flotante de actualización disponible.
 * Muestra un resumen breve de los cambios, estado de preparación de servicios
 * y soporte para política automática segmentada por rol.
 */
const UpdateAvailableModal = ({
    open = false,
    onClose,
    onUpdate,
    onPostponeAuto,
    version = 'v2.08.02',
    commit = '',
    summary = '',
    notes = [],
    updatePolicy = 'prompt',
    autoCountdown = null,
    readinessStatus = null,
    isUpdating = false
}) => {
    const [visible, setVisible] = useState(open);
    const [showChanges, setShowChanges] = useState(false);

    useEffect(() => {
        setVisible(open);
        if (!open) {
            setShowChanges(false);
        }
    }, [open]);

    useEffect(() => {
        setShowChanges(false);
    }, [version, commit]);

    if (!visible) return null;

    const formattedCommit = commit ? (commit.startsWith('#') ? commit : `#${commit}`) : '';
    const displayVersion = version?.startsWith('v') ? version : `v${version || '2.08'}`;
    const visibleNotes = Array.isArray(notes) ? notes.filter(Boolean) : [];
    const hasChanges = Boolean(summary || visibleNotes.length > 0);
    const isAutoCountdownActive = updatePolicy === 'auto' && typeof autoCountdown === 'number' && autoCountdown > 0 && !isUpdating;

    const renderServiceChip = (label, ok) => (
        <span
            key={label}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                ok === true
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : ok === false
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : 'bg-slate-700/40 text-slate-300 border-slate-600/40'
            }`}
        >
            {ok === true ? <CheckCircle2 size={10} /> : <RotateCw size={10} className="animate-spin" />}
            {label}
        </span>
    );

    return (
        <div
            className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 left-4 sm:left-auto z-[99999] max-w-[460px] w-auto sm:w-[440px] animate-in fade-in slide-in-from-bottom-5 duration-300 pointer-events-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-dialog-title"
        >
            <div className="relative overflow-hidden rounded-[22px] bg-[#14161d] border-[1.5px] border-[#f95700] p-5 sm:p-6 shadow-2xl shadow-black/80 backdrop-blur-md">
                {/* Glow decorativo */}
                <div
                    className="absolute -top-16 -left-16 w-36 h-36 bg-[#f95700]/15 rounded-full blur-2xl pointer-events-none"
                    aria-hidden="true"
                />

                {/* Cabecera: Badge de versión y Botón Cerrar */}
                <div className="relative flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0a0f1d] border border-slate-700/70 shadow-inner">
                            <Sparkles size={13} className="text-[#f95700] shrink-0 fill-[#f95700]/20" />
                            <span className="text-white text-xs font-mono font-bold tracking-wide">
                                {displayVersion}
                            </span>
                        </div>
                        {updatePolicy === 'auto' && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 text-indigo-300 text-[10px] font-bold uppercase tracking-wider">
                                Auto-actualización segura
                            </span>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isUpdating}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50 cursor-pointer"
                        title="Cerrar notificación"
                        aria-label="Cerrar"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Título y descripción */}
                <div className="relative">
                    <h3
                        id="update-dialog-title"
                        className="text-white font-bold text-lg sm:text-xl tracking-tight mb-1"
                    >
                        Actualización disponible
                    </h3>

                    <p className="text-slate-300 text-xs sm:text-[13px] leading-relaxed mb-3 font-normal">
                        Se ha publicado una nueva versión verificada en el servidor
                        {formattedCommit ? ` (${formattedCommit})` : ''}.
                    </p>
                </div>

                {/* Bloque desplegable: Resumen y lista de cambios ocultos por defecto */}
                {hasChanges && (
                    <div className="relative mb-4 space-y-2">
                        <button
                            type="button"
                            onClick={() => setShowChanges(prev => !prev)}
                            aria-expanded={showChanges}
                            aria-controls="update-version-changes"
                            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0c0f17] hover:bg-[#111623] border border-slate-800/90 text-left transition-colors cursor-pointer group"
                        >
                            <span className="flex items-center gap-2 min-w-0">
                                <FileText size={14} className="text-[#f95700] shrink-0" />
                                <span className="text-xs font-semibold text-slate-200 group-hover:text-white truncate">
                                    {showChanges
                                        ? `Ocultar cambios (${displayVersion})`
                                        : `Ver cambios de ${displayVersion}`}
                                </span>
                                {visibleNotes.length > 0 && (
                                    <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-slate-800/90 text-slate-300 text-[10px] font-mono font-bold">
                                        {visibleNotes.length}
                                    </span>
                                )}
                            </span>
                            <ChevronDown
                                size={15}
                                className={`text-slate-400 group-hover:text-white shrink-0 transition-transform duration-200 ${
                                    showChanges ? 'rotate-180' : ''
                                }`}
                            />
                        </button>

                        {showChanges && (
                            <div
                                id="update-version-changes"
                                className="rounded-xl bg-[#0c0f17] border border-slate-800/90 p-3.5 space-y-2"
                            >
                                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Cambios incluidos en {displayVersion}
                                </div>

                                {summary && (
                                    <p className="text-xs text-slate-200 font-medium leading-snug break-words">
                                        {summary}
                                    </p>
                                )}

                                {visibleNotes.length > 0 && (
                                    <ul className="space-y-1.5 pt-1 border-t border-slate-800/80 max-h-44 overflow-y-auto pr-1">
                                        {visibleNotes.map((item, idx) => {
                                            const badgeCls = NOTE_BADGE_STYLES[item?.type] || NOTE_BADGE_STYLES['Actualización'];
                                            return (
                                                <li key={idx} className="flex items-start gap-2 text-[11px] text-slate-300 leading-snug">
                                                    <span className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold border uppercase ${badgeCls}`}>
                                                        {item?.type || 'Cambio'}
                                                    </span>
                                                    <span className="min-w-0 break-words">
                                                        {item?.scope ? <strong className="text-slate-100">{item.scope}: </strong> : null}
                                                        {item?.text || ''}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* Estado de cuenta regresiva en modo automático */}
                {isAutoCountdownActive && (
                    <div className="relative mb-4 rounded-xl bg-indigo-950/50 border border-indigo-500/30 px-3.5 py-2.5 flex items-center gap-2.5 text-indigo-200 text-xs">
                        <Clock size={15} className="text-indigo-400 shrink-0" />
                        <span className="leading-snug">
                            Actualizando automáticamente en <strong className="font-mono text-white">{autoCountdown}s</strong>. Tu sesión y borradores se conservarán.
                        </span>
                    </div>
                )}

                {/* Estado de Readiness Gate (cuando espera por MySQL / DTE / Backend / Compilación) */}
                {readinessStatus?.waiting && (
                    <div className="relative mb-4 rounded-xl bg-amber-950/40 border border-amber-500/40 p-3 space-y-2">
                        <div className="flex items-center gap-2 text-amber-200 text-xs font-medium">
                            <ShieldCheck size={15} className="text-amber-400 shrink-0" />
                            <span>{readinessStatus.reason}</span>
                        </div>
                        {readinessStatus.checks && (
                            <div className="flex flex-wrap gap-1.5">
                                {renderServiceChip('MySQL', readinessStatus.checks.mysql?.ok)}
                                {renderServiceChip('Backend', readinessStatus.checks.backend?.ok)}
                                {renderServiceChip('DTE API', readinessStatus.checks.dteApi?.ok)}
                                {renderServiceChip('Compilación', readinessStatus.checks.frontend?.ok)}
                            </div>
                        )}
                    </div>
                )}

                {/* Acciones */}
                <div className="relative flex flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        onClick={onUpdate}
                        disabled={isUpdating}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm text-white bg-[#f95700] hover:bg-[#ea4e00] active:scale-95 shadow-lg shadow-[#f95700]/25 transition-all disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                    >
                        <RotateCw
                            size={16}
                            className={`shrink-0 ${isUpdating ? 'animate-spin' : ''}`}
                        />
                        <span>
                            {readinessStatus?.waiting
                                ? 'Esperando servicios...'
                                : isUpdating
                                    ? 'Actualizando...'
                                    : 'Actualizar Ahora'}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={isAutoCountdownActive && onPostponeAuto ? onPostponeAuto : onClose}
                        disabled={isUpdating}
                        className="px-4 py-2.5 rounded-xl font-medium text-xs sm:text-sm text-slate-300 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                        {isAutoCountdownActive ? 'Esperar 5 min' : 'Más tarde'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default UpdateAvailableModal;
