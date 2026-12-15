import { useState } from 'react';
import {
    CheckCircle2, Clock, XCircle, FileCheck2, Copy, Check,
    FileText, Printer, Eye, Send, ShieldCheck, AlertTriangle, Link2
} from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../ui/Modal';
import Money from '../ui/Money';
import { formatDate, formatDateTime } from '../../utils/dateUtils';

const copyWithFallback = async (text) => {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // fallback para entornos HTTP móviles sin contexto seguro
        }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    return ok;
};

const CopyChip = ({ value, label }) => {
    const [copied, setCopied] = useState(false);
    if (!value) return null;

    const handleCopy = async () => {
        const ok = await copyWithFallback(String(value));
        if (ok) {
            setCopied(true);
            toast.success(`${label} copiado`);
            setTimeout(() => setCopied(false), 1800);
        } else {
            toast.error('No se pudo copiar al portapapeles');
        }
    };

    return (
        <button type="button" onClick={handleCopy} title={`Copiar ${label}`} className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 text-[10px] font-bold transition-colors shrink-0">
            {copied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
    );
};

const formatFhProcesamiento = (raw) => {
    if (!raw) return 'Pendiente / Sin sello';
    const clean = String(raw).trim();
    if (/^\d{2}\/\d{2}\/\d{4}/.test(clean)) return clean;
    return formatDateTime(clean, clean);
};

const DteResultSummaryModal = ({
    isOpen,
    onClose,
    summary,
    onViewPDF,
    onPrintTicket,
    onViewDetail,
    onResendEmail
}) => {
    if (!isOpen || !summary) return null;

    const isApproved = Boolean(summary.aprobado);
    const isContingency = Boolean(summary.contingencia);
    const isRejected = !isApproved && !isContingency && summary.dte_status === 'REJECTED';

    const statusConfig = isApproved
        ? {
            bg: 'bg-emerald-50 border-emerald-200 text-emerald-950',
            iconBg: 'bg-emerald-600 text-white shadow-emerald-200',
            badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
            Icon: CheckCircle2,
            headline: 'DTE Aprobado por Ministerio de Hacienda',
            subtext: 'El documento tributario electrónico fue firmado, transmitido y aceptado con sello de recepción.'
        }
        : isContingency
            ? {
                bg: 'bg-amber-50 border-amber-200 text-amber-950',
                iconBg: 'bg-amber-600 text-white shadow-amber-200',
                badge: 'bg-amber-100 text-amber-800 border-amber-200',
                Icon: Clock,
                headline: 'DTE Emitido en Contingencia',
                subtext: 'El documento quedó firmado localmente y en cola para transmisión diferida a Hacienda.'
            }
            : isRejected
                ? {
                    bg: 'bg-rose-50 border-rose-200 text-rose-950',
                    iconBg: 'bg-rose-600 text-white shadow-rose-200',
                    badge: 'bg-rose-100 text-rose-800 border-rose-200',
                    Icon: XCircle,
                    headline: 'DTE Rechazado por Ministerio de Hacienda',
                    subtext: summary.descripcion_msg || 'Revise las observaciones reportadas por Hacienda antes de reintentar.'
                }
                : {
                    bg: 'bg-slate-50 border-slate-200 text-slate-900',
                    iconBg: 'bg-slate-700 text-white shadow-slate-200',
                    badge: 'bg-slate-200 text-slate-700 border-slate-300',
                    Icon: FileCheck2,
                    headline: 'Documento Registrado',
                    subtext: 'Operación registrada en el sistema.'
                };

    const StatusIcon = statusConfig.Icon;
    const operationLabel = summary.operation === 'credit_note'
        ? 'Nota de Crédito Generada'
        : summary.operation === 'debit_note'
            ? 'Nota de Débito Generada'
            : summary.is_new_sale
                ? `DTE Regenerado — Nueva Venta #${summary.sale_id}`
                : 'DTE Regenerado';

    const isProd = summary.ambiente === 'produccion';
    const canOperateOnSale = Boolean(summary.sale_id);
    const ticketStub = {
        id: summary.sale_id,
        codigo_generacion: summary.codigo_generacion,
        numero_control: summary.numero_control,
        dte_control: summary.numero_control
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            maxWidth="max-w-2xl"
            title={
                <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-sm shrink-0">
                        <ShieldCheck size={18} />
                    </div>
                    <div className="min-w-0">
                        <span className="block text-sm sm:text-base font-black text-slate-900 truncate">
                            Resumen de Emisión DTE
                        </span>
                        <span className="block text-[11px] font-semibold text-slate-500">
                            {operationLabel} • {summary.tipo_documento_nombre} ({summary.tipo_documento || '--'})
                        </span>
                    </div>
                </div>
            }
        >
            <div className="space-y-4 text-xs">
                {/* Banner principal de estado MH */}
                <div className={`p-3.5 sm:p-4 rounded-2xl border flex items-start gap-3 ${statusConfig.bg}`}>
                    <div className={`p-2 rounded-xl shadow-sm shrink-0 mt-0.5 ${statusConfig.iconBg}`}>
                        <StatusIcon size={18} />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <p className="font-black text-xs sm:text-sm tracking-tight">{statusConfig.headline}</p>
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${statusConfig.badge}`}>
                                    {summary.estado_mh}
                                </span>
                                <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase border ${
                                    isProd
                                        ? 'bg-emerald-600 text-white border-emerald-700'
                                        : 'bg-amber-500 text-white border-amber-600'
                                }`}>
                                    {isProd ? 'PRODUCCIÓN' : 'PRUEBAS'}
                                </span>
                            </div>
                        </div>
                        <p className="text-[11px] font-medium leading-relaxed opacity-90 break-words">{statusConfig.subtext}</p>
                    </div>
                </div>

                {/* Pormenores tributarios del DTE */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase text-slate-400">Número de Control</span>
                            <CopyChip value={summary.numero_control} label="Número de Control" />
                        </div>
                        <p className="font-mono font-bold text-slate-800 text-[12px] break-all">
                            {summary.numero_control || '---'}
                        </p>
                    </div>

                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">Fecha y Hora Procesamiento</span>
                        <p className="font-bold text-slate-800 text-[12px]">
                            {formatFhProcesamiento(summary.fh_procesamiento)}
                        </p>
                    </div>

                    <div className="sm:col-span-2 p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase text-slate-400">Código de Generación (UUID)</span>
                            <CopyChip value={summary.codigo_generacion} label="Código de Generación" />
                        </div>
                        <p className="font-mono font-bold text-indigo-700 text-[12px] break-all">
                            {summary.codigo_generacion || '---'}
                        </p>
                    </div>

                    <div className="sm:col-span-2 p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase text-slate-400">Sello de Recepción MH</span>
                            <CopyChip value={summary.sello_recepcion} label="Sello de Recepción" />
                        </div>
                        <p className="font-mono font-bold text-emerald-700 text-[12px] break-all">
                            {summary.sello_recepcion || (isContingency ? 'Pendiente de transmisión a Hacienda' : 'Sin sello asignado')}
                        </p>
                    </div>
                </div>

                {/* Cliente y documento relacionado */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1">
                        <span className="block text-[10px] font-bold uppercase text-slate-400">Receptor / Cliente</span>
                        <p className="font-bold text-slate-800 text-xs break-words">{summary.cliente_nombre || 'Consumidor Final'}</p>
                        {(summary.cliente_nit || summary.cliente_nrc) && (
                            <p className="text-[11px] font-mono text-slate-500">
                                {summary.cliente_nit ? `NIT: ${summary.cliente_nit}` : ''}
                                {summary.cliente_nit && summary.cliente_nrc ? ' • ' : ''}
                                {summary.cliente_nrc ? `NRC: ${summary.cliente_nrc}` : ''}
                            </p>
                        )}
                    </div>

                    {summary.documento_relacionado ? (
                        <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-1">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-indigo-500">
                                <Link2 size={11} /> Documento Relacionado
                            </span>
                            <p className="font-bold text-indigo-950 text-[11px] font-mono break-all">
                                {summary.documento_relacionado.control_number || summary.documento_relacionado.doc_number}
                            </p>
                            {summary.documento_relacionado.emission_date && (
                                <p className="text-[10px] text-indigo-700 font-medium">
                                    Fecha doc. origen: {formatDate(summary.documento_relacionado.emission_date)}
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1">
                            <span className="block text-[10px] font-bold uppercase text-slate-400">Venta / Registro ID</span>
                            <p className="font-bold text-slate-800 text-xs">
                                {summary.sale_id ? `#${summary.sale_id}` : '---'}
                                {summary.recalculated_with_current_customer ? ' • Recalculado con cliente actual' : ''}
                            </p>
                        </div>
                    )}
                </div>

                {/* Resumen financiero */}
                <div className="p-3.5 bg-slate-900 text-white rounded-2xl space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div>
                            <span className="block text-[9.5px] uppercase text-slate-400 font-bold">Gravado Neto</span>
                            <Money value={summary.total_gravado} className="font-bold text-slate-100" />
                        </div>
                        {summary.total_exento > 0 && (
                            <div>
                                <span className="block text-[9.5px] uppercase text-slate-400 font-bold">Exento</span>
                                <Money value={summary.total_exento} className="font-bold text-slate-100" />
                            </div>
                        )}
                        <div>
                            <span className="block text-[9.5px] uppercase text-slate-400 font-bold">IVA 13%</span>
                            <Money value={summary.total_iva} className="font-bold text-slate-100" />
                        </div>
                        {(summary.fovial > 0 || summary.cotrans > 0) && (
                            <div>
                                <span className="block text-[9.5px] uppercase text-slate-400 font-bold">FOVIAL + COTRANS</span>
                                <Money value={(summary.fovial || 0) + (summary.cotrans || 0)} className="font-bold text-slate-100" />
                            </div>
                        )}
                        {summary.iva_retenido > 0 && (
                            <div>
                                <span className="block text-[9.5px] uppercase text-amber-300 font-bold">Retención 1%</span>
                                <Money value={-summary.iva_retenido} className="font-bold text-amber-300" />
                            </div>
                        )}
                        {summary.iva_percibido > 0 && (
                            <div>
                                <span className="block text-[9.5px] uppercase text-sky-300 font-bold">Percepción 1%</span>
                                <Money value={summary.iva_percibido} className="font-bold text-sky-300" />
                            </div>
                        )}
                    </div>
                    <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Total del Documento</span>
                        <Money value={summary.total_pagar} className="text-lg font-black text-emerald-400" />
                    </div>
                </div>

                {/* Observaciones MH */}
                {(summary.observaciones?.length > 0 || (summary.codigo_msg && summary.descripcion_msg && isRejected)) && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5">
                        <p className="flex items-center gap-1.5 text-[10px] font-black uppercase text-amber-800">
                            <AlertTriangle size={13} /> Respuesta / Observaciones de Hacienda
                        </p>
                        {summary.codigo_msg && (
                            <p className="text-[11px] font-bold text-amber-900 break-words">
                                Código {summary.codigo_msg}: {summary.descripcion_msg}
                            </p>
                        )}
                        {summary.observaciones?.map((obs, i) => (
                            <p key={i} className="text-[11px] font-medium text-amber-900 break-words">• {obs}</p>
                        ))}
                    </div>
                )}

                {/* Acciones rápidas */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-slate-100">
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                        {canOperateOnSale && onViewPDF && (
                            <button type="button" onClick={() => onViewPDF(summary.sale_id)} className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-bold text-xs transition-colors">
                                <FileText size={14} /> Ver PDF
                            </button>
                        )}
                        {canOperateOnSale && onPrintTicket && (
                            <button type="button" onClick={() => onPrintTicket(ticketStub)} className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-colors">
                                <Printer size={14} /> Imprimir Ticket
                            </button>
                        )}
                        {canOperateOnSale && onViewDetail && (
                            <button type="button" onClick={() => onViewDetail(summary.sale_id)} className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs transition-colors">
                                <Eye size={14} /> Ver Detalle
                            </button>
                        )}
                        {canOperateOnSale && onResendEmail && (isApproved || summary.dte_status === 'ACCEPTED') && (
                            <button type="button" onClick={() => onResendEmail({ id: summary.sale_id })} className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-bold text-xs transition-colors">
                                <Send size={14} /> Reenviar Correo
                            </button>
                        )}
                    </div>
                    <button type="button" onClick={onClose} className="w-full sm:w-auto sm:ml-auto min-h-[40px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-black text-xs uppercase tracking-wider transition-colors">
                        Cerrar
                    </button>
                </div>
            </div>
        </Modal>
    );
};

export default DteResultSummaryModal;
