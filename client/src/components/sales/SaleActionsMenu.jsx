import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
    Terminal,
    Code,
    Send,
    FileText,
    FileMinus2,
    Wrench,
    RefreshCcw,
    User,
    Printer,
    Ban
} from 'lucide-react';

/**
 * Portal-rendered floating action menu for SalesHistory rows.
 * Renders directly into document.body to escape CSS transform/overflow containers
 * (e.g. .workspace-tab-stage) and measures its real height before painting.
 */
const SaleActionsMenu = ({
    sale,
    anchorRect,
    onClose,
    canRegenerateDTE,
    isVoidable,
    onViewJSON,
    onViewResponse,
    onResendEmail,
    onEditDTEItems,
    onCorregirDte,
    onRetransmit,
    onEditCustomer,
    onRegenerateDTE,
    onGenerateCreditNote,
    onPrintTicket,
    onVoid
}) => {
    const menuRef = useRef(null);

    useLayoutEffect(() => {
        const menuEl = menuRef.current;
        if (!menuEl || !anchorRect) return;

        const margin = 10;
        const gap = 6;
        const viewportH = window.innerHeight;
        const viewportW = document.documentElement.clientWidth;

        // Measure unconstrained natural dimensions before clamping
        menuEl.style.maxHeight = 'none';
        const menuH = menuEl.scrollHeight || 280;
        const menuW = menuEl.offsetWidth || 224;

        const spaceBelow = viewportH - anchorRect.bottom - margin - gap;
        const spaceAbove = anchorRect.top - margin - gap;

        let top;
        let maxHeight;

        if (menuH <= spaceBelow) {
            top = anchorRect.bottom + gap;
            maxHeight = Math.max(140, spaceBelow);
        } else if (menuH <= spaceAbove || spaceAbove > spaceBelow) {
            const fitHeight = Math.min(menuH, Math.max(140, spaceAbove));
            top = Math.max(margin, anchorRect.top - gap - fitHeight);
            maxHeight = Math.max(140, spaceAbove);
        } else {
            maxHeight = Math.max(140, viewportH - margin * 2);
            top = margin;
        }

        const rightAlignedLeft = anchorRect.right - menuW;
        const left = Math.max(margin, Math.min(rightAlignedLeft, viewportW - menuW - margin));

        menuEl.style.top = `${Math.round(top)}px`;
        menuEl.style.left = `${Math.round(left)}px`;
        menuEl.style.maxHeight = `${Math.round(maxHeight)}px`;
        menuEl.style.visibility = 'visible';
    }, [anchorRect, sale?.id]);

    useEffect(() => {
        if (!sale || !anchorRect) return undefined;

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };

        const handleResize = () => {
            onClose();
        };

        const handleScroll = (event) => {
            // Keep menu open if the user scrolls inside the menu itself
            if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) {
                return;
            }
            onClose();
        };

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('resize', handleResize);
        window.addEventListener('scroll', handleScroll, true);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('scroll', handleScroll, true);
        };
    }, [sale, anchorRect, onClose]);

    if (!sale || !anchorRect || typeof document === 'undefined') {
        return null;
    }

    const dteStatusUpper = String(sale.dte_status || '').toUpperCase();
    const isInvalidated = (
        sale.dte_status === 'INVALIDADO' ||
        sale.estado === 'invalidado' ||
        sale.estado === 'anulada' ||
        sale.estado === 'anulado'
    );
    const canResendEmail = sale.dte_status === 'ACCEPTED' || isInvalidated;
    const canResolveDte = ['REJECTED', 'RECHAZADO', 'ERROR', 'ERROR_ENVIO', 'PENDING', 'PENDIENTE'].includes(dteStatusUpper);
    const isRejected = sale.dte_status === 'REJECTED' || sale.dte_status === 'RECHAZADO';
    const isAlreadyVoided = sale.estado === 'anulado' || sale.estado === 'invalidado' || sale.dte_status === 'INVALIDADO';
    const voidDisabled = isAlreadyVoided || !isVoidable;
    const docType = String(sale.tipo_documento || sale.dte_type || '').trim();
    const canGenerateCreditNote = sale.dte_status === 'ACCEPTED' && !isInvalidated && ['03', '07'].includes(docType);
    const isFullyCredited = Boolean(sale.is_fully_credited);
    const isPartiallyCredited = Boolean(sale.has_credit_note && !isFullyCredited);

    return createPortal(
        <>
            <div className="fixed inset-0 z-[1000]" onClick={onClose} />
            <div
                ref={menuRef}
                role="menu"
                aria-label="Más opciones de venta y DTE"
                className="fixed z-[1001] bg-white rounded-xl shadow-xl border border-slate-200/80 overflow-y-auto animate-in fade-in duration-150"
                style={{
                    top: `${Math.round(anchorRect.bottom + 6)}px`,
                    left: `${Math.max(10, Math.round(anchorRect.right - 224))}px`,
                    visibility: 'hidden'
                }}
            >
                <div className="p-1 grid grid-cols-1 gap-0.5 w-56 text-left">
                    <button
                        type="button"
                        onClick={() => { onViewJSON(sale.id); onClose(); }}
                        className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-slate-600 hover:text-slate-900 group"
                    >
                        <div className="p-1 bg-slate-100 text-slate-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                            <Code size={12} />
                        </div>
                        <span className="text-[11.5px] font-semibold">Ver JSON DTE</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => { onViewResponse(sale.id); onClose(); }}
                        className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-slate-600 hover:text-slate-900 group"
                    >
                        <div className="p-1 bg-amber-50 text-amber-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                            <Terminal size={12} />
                        </div>
                        <span className="text-[11.5px] font-semibold">Respuesta MH</span>
                    </button>

                    {canResendEmail && (
                        <button
                            type="button"
                            onClick={() => { onResendEmail(sale); onClose(); }}
                            className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-slate-600 hover:text-slate-900 group"
                        >
                            <div className={`p-1 rounded-md group-hover:scale-105 transition-transform shrink-0 ${
                                isInvalidated ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-blue-600'
                            }`}>
                                <Send size={12} />
                            </div>
                            <span className="text-[11.5px] font-semibold">
                                {isInvalidated ? 'Reenviar Invalidación' : 'Reenviar Correo'}
                            </span>
                        </button>
                    )}

                    {sale.dte_status === 'ACCEPTED' && (
                        <button
                            type="button"
                            onClick={() => { onEditDTEItems(sale); onClose(); }}
                            className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-slate-600 hover:text-slate-900 group"
                        >
                            <div className="p-1 bg-sky-50 text-sky-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                                <FileText size={12} />
                            </div>
                            <span className="text-[11.5px] font-semibold">Editar Items</span>
                        </button>
                    )}

                    {canResolveDte && (
                        <button
                            type="button"
                            onClick={() => { onCorregirDte(sale.id); onClose(); }}
                            className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-emerald-50 rounded-lg transition-all text-emerald-700 group"
                        >
                            <div className="p-1 bg-emerald-50 text-emerald-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                                <Wrench size={12} />
                            </div>
                            <span className="text-[11.5px] font-bold">Solventar / Corregir DTE</span>
                        </button>
                    )}

                    {isRejected && (
                        <>
                            <button
                                type="button"
                                onClick={() => { onRetransmit(sale); onClose(); }}
                                className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-rose-600 group"
                            >
                                <div className="p-1 bg-rose-50 text-rose-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                                    <RefreshCcw size={12} />
                                </div>
                                <span className="text-[11.5px] font-semibold">Reintentar Envío</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => { onEditCustomer(sale); onClose(); }}
                                className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-blue-600 group"
                            >
                                <div className="p-1 bg-blue-50 text-blue-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                                    <User size={12} />
                                </div>
                                <span className="text-[11.5px] font-semibold">Corregir Cliente</span>
                            </button>
                        </>
                    )}

                    {sale.codigo_generacion && canRegenerateDTE && (
                        <button
                            type="button"
                            onClick={() => { onRegenerateDTE(sale); onClose(); }}
                            className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-indigo-600 group"
                        >
                            <div className="p-1 bg-indigo-50 text-indigo-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                                <RefreshCcw size={12} />
                            </div>
                            <span className="text-[11.5px] font-semibold">Regenerar DTE</span>
                        </button>
                    )}

                    {canGenerateCreditNote && onGenerateCreditNote && (
                        <button
                            type="button"
                            onClick={() => { onGenerateCreditNote(sale); onClose(); }}
                            title={
                                isFullyCredited
                                    ? 'Documento acreditado al 100%; abra para modificar monto y emitir Nota de Débito (DTE-06)'
                                    : 'Generar Nota de Crédito (DTE-05) o modificar monto (Auto NC / Nota de Débito DTE-06)'
                            }
                            className="flex items-center gap-2 w-full px-2 py-1.5 text-left rounded-lg transition-all group hover:bg-violet-50 text-violet-700"
                        >
                            <div className="p-1 rounded-md group-hover:scale-105 transition-transform shrink-0 bg-violet-50 text-violet-600">
                                <FileMinus2 size={12} />
                            </div>
                            <span className="text-[11.5px] font-semibold flex-1 truncate">Generar Nota de Crédito</span>
                            {isFullyCredited && (
                                <span className="px-1 py-0.2 bg-slate-100 text-slate-500 rounded text-[8.5px] font-extrabold shrink-0">100%</span>
                            )}
                            {isPartiallyCredited && (
                                <span className="px-1 py-0.2 bg-amber-100 text-amber-700 rounded text-[8.5px] font-extrabold shrink-0">Parcial</span>
                            )}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => { onPrintTicket(sale); onClose(); }}
                        className="flex items-center gap-2 w-full px-2 py-1 text-left hover:bg-slate-50 rounded-lg transition-all text-slate-600 hover:text-slate-900 group"
                    >
                        <div className="p-1 bg-slate-100 text-slate-600 rounded-md group-hover:scale-105 transition-transform shrink-0">
                            <Printer size={12} />
                        </div>
                        <span className="text-[11.5px] font-semibold">Reimprimir Ticket</span>
                    </button>

                    <div className="h-px bg-slate-100 my-0.5" />

                    <button
                        type="button"
                        onClick={() => { onVoid(sale); onClose(); }}
                        disabled={voidDisabled}
                        title={
                            isAlreadyVoided
                                ? 'Esta venta ya se encuentra anulada'
                                : !isVoidable
                                    ? 'Plazo legal de anulación/invalidación vencido según normativa MH'
                                    : 'Anular esta operación y generar evento de invalidación DTE'
                        }
                        className={`flex items-center gap-2 w-full px-2 py-1 text-left rounded-lg transition-all group ${
                            voidDisabled ? 'opacity-30 cursor-not-allowed' : 'hover:bg-rose-50 text-rose-600'
                        }`}
                    >
                        <div className={`p-1 rounded-md group-hover:scale-105 transition-transform shrink-0 ${
                            voidDisabled ? 'bg-slate-100 text-slate-400' : 'bg-rose-100 text-rose-600'
                        }`}>
                            <Ban size={12} />
                        </div>
                        <span className="text-[11.5px] font-bold">Anular Operación</span>
                    </button>
                </div>
            </div>
        </>,
        document.body
    );
};

export default SaleActionsMenu;
