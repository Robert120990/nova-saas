import { useState, useRef, useEffect } from 'react';
import { Printer, RefreshCw, Settings, RotateCcw, Play } from 'lucide-react';
import { toast } from 'sonner';
import { sendTestPrintViaLocalAgent } from '../../utils/localPrintAgent';

const PosPrinterStatusBadge = ({
    agentStatus,
    localAutoPrint,
    onToggleAutoPrint,
    onRefreshStatus,
    lastPrintedSale,
    onReprintLast,
    onOpenConfig
}) => {
    const [menuOpen, setMenuOpen] = useState(false);
    const [testing, setTesting] = useState(false);
    const containerRef = useRef(null);

    const isOnline = Boolean(agentStatus?.online);

    useEffect(() => {
        if (!menuOpen) return;
        const onClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onClickOutside);
        return () => document.removeEventListener('mousedown', onClickOutside);
    }, [menuOpen]);

    const handleTestPrint = async () => {
        setTesting(true);
        try {
            const res = await sendTestPrintViaLocalAgent();
            toast.success(`Prueba enviada a "${res.printer}"`);
        } catch (err) {
            toast.error(`Error al imprimir prueba: ${err.message}`);
        } finally {
            setTesting(false);
        }
    };

    return (
        <div className="relative" ref={containerRef}>
            <div className="flex items-center gap-1">
                {lastPrintedSale && (
                    <button
                        type="button"
                        onClick={() => onReprintLast?.(lastPrintedSale)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors"
                        title="Reimprimir último ticket emitido"
                    >
                        <RotateCcw size={10} />
                        <span>Reimprimir</span>
                    </button>
                )}

                <button
                    type="button"
                    onClick={() => setMenuOpen(prev => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                        isOnline
                            ? (localAutoPrint
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200')
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-500 border-slate-200'
                    }`}
                    title={
                        isOnline
                            ? `Impresora local: ${agentStatus.printerName || 'Predeterminada'} (v${agentStatus.version})`
                            : 'Agente local de impresión no detectado en esta PC'
                    }
                >
                    <span className={`w-1.5 h-1.5 rounded-full ${
                        isOnline ? (localAutoPrint ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500') : 'bg-slate-400'
                    }`} />
                    <Printer size={11} />
                    <span className="max-w-[115px] truncate">
                        {isOnline
                            ? (agentStatus.printerName || 'Impresora OK')
                            : 'Imp. Local: Off'}
                    </span>
                </button>
            </div>

            {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-72 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 z-40 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
                        <div className="min-w-0">
                            <div className="text-[10px] font-bold uppercase text-slate-400">Agente de Impresión POS</div>
                            <div className="font-bold text-slate-800 truncate">
                                {isOnline
                                    ? `${agentStatus.printerName || 'Predeterminada Windows'} (v${agentStatus.version})`
                                    : 'No detectado (127.0.0.1:18181)'}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => onRefreshStatus?.()}
                            className="p-1 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100"
                            title="Re-verificar conexión local"
                        >
                            <RefreshCw size={13} />
                        </button>
                    </div>

                    {isOnline ? (
                        <>
                            <label className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/70 cursor-pointer">
                                <div>
                                    <div className="text-[11px] font-bold text-slate-800">Imprimir al cobrar</div>
                                    <div className="text-[10px] text-slate-500">Deja POS listo sin F10+Enter</div>
                                </div>
                                <input
                                    type="checkbox"
                                    checked={localAutoPrint}
                                    onChange={(e) => onToggleAutoPrint?.(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                                />
                            </label>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleTestPrint}
                                    disabled={testing}
                                    className="flex-1 py-1.5 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-50"
                                >
                                    <Play size={12} />
                                    <span>{testing ? 'Enviando...' : 'Probar'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMenuOpen(false);
                                        onOpenConfig?.();
                                    }}
                                    className="flex-1 py-1.5 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1"
                                >
                                    <Settings size={12} />
                                    <span>Configurar</span>
                                </button>
                            </div>
                        </>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-[11px] text-slate-500 leading-snug">
                                Para imprimir directo sin presionar F10 y Enter en esta caja, configura o instala el Agente Local en esta PC.
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    setMenuOpen(false);
                                    onOpenConfig?.();
                                }}
                                className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                            >
                                <Settings size={12} />
                                <span>Configurar Impresora / Prueba</span>
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default PosPrinterStatusBadge;
