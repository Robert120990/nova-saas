import { useState, useEffect } from 'react';
import {
    Printer,
    AlertCircle,
    RefreshCw,
    Save,
    Play,
    ArrowUpCircle,
    Laptop
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDateTime } from '../../utils/dateUtils';
import {
    getLocalPrinters,
    updateLocalAgentConfig,
    sendTestPrintViaLocalAgent,
    triggerLocalAgentUpdate,
    getLocalAutoPrintPref,
    setLocalAutoPrintPref
} from '../../utils/localPrintAgent';
import { openBrowserTestPrint } from '../../utils/ticketBuilder';

const PrintAgentStatusCard = ({
    agentHealth,
    serverMeta,
    isCheckingHealth,
    onRefreshHealth
}) => {
    const [printers, setPrinters] = useState([]);
    const [loadingPrinters, setLoadingPrinters] = useState(false);
    const [selectedPrinter, setSelectedPrinter] = useState('');
    const [paperWidthMm, setPaperWidthMm] = useState(80);
    const [copies, setCopies] = useState(1);
    const [autoUpdate, setAutoUpdate] = useState(true);
    const [localAutoPrint, setLocalAutoPrint] = useState(() => getLocalAutoPrintPref());
    const [savingConfig, setSavingConfig] = useState(false);
    const [testingPrint, setTestingPrint] = useState(false);
    const [checkingUpdate, setCheckingUpdate] = useState(false);

    const isOnline = Boolean(agentHealth?.online);

    useEffect(() => {
        if (!isOnline) {
            setPrinters([]);
            return;
        }
        setSelectedPrinter(agentHealth.printerName || '');
        setPaperWidthMm(Number(agentHealth.paperWidthMm || 80));
        setCopies(Number(agentHealth.copies || 1));
        setAutoUpdate(agentHealth.autoUpdate !== false);
        loadPrinters();
    }, [isOnline, agentHealth?.printerName, agentHealth?.paperWidthMm, agentHealth?.copies, agentHealth?.autoUpdate]);

    const loadPrinters = async () => {
        setLoadingPrinters(true);
        try {
            const res = await getLocalPrinters();
            setPrinters(Array.isArray(res?.printers) ? res.printers : []);
        } catch (err) {
            toast.error(`No se pudieron listar las impresoras de esta PC: ${err.message}`);
        } finally {
            setLoadingPrinters(false);
        }
    };

    const handleSaveConfig = async (e) => {
        e.preventDefault();
        setSavingConfig(true);
        try {
            await updateLocalAgentConfig({
                printerName: selectedPrinter,
                paperWidthMm: Number(paperWidthMm),
                contentWidthMm: Number(paperWidthMm) <= 62 ? 52 : 72,
                copies: Number(copies),
                autoUpdate,
                serverUrl: window.location.origin
            });
            setLocalAutoPrintPref(localAutoPrint);
            toast.success('Configuración local de impresora guardada');
            onRefreshHealth();
        } catch (err) {
            toast.error(`Error guardando configuración local: ${err.message}`);
        } finally {
            setSavingConfig(false);
        }
    };

    const handleTestPrint = async () => {
        setTestingPrint(true);
        try {
            const res = await sendTestPrintViaLocalAgent({
                printerName: selectedPrinter || undefined,
                overrideLocalPrinter: Boolean(selectedPrinter),
                paperWidthMm: Number(paperWidthMm)
            });
            toast.success(`Ticket de prueba enviado a "${res.printer}" (${res.durationMs || 0}ms)`);
        } catch (err) {
            toast.error(`Error al imprimir prueba: ${err.message}`);
        } finally {
            setTestingPrint(false);
        }
    };

    const handleCheckUpdate = async () => {
        setCheckingUpdate(true);
        try {
            const res = await triggerLocalAgentUpdate();
            if (res?.updated) {
                toast.success(res.message || 'Agente actualizado. Reiniciando en segundo plano...');
                setTimeout(() => onRefreshHealth(), 2500);
            } else {
                toast.info(res?.message || 'El agente ya está en la última versión');
                onRefreshHealth();
            }
        } catch (err) {
            toast.error(`Error verificando actualización: ${err.message}`);
        } finally {
            setCheckingUpdate(false);
        }
    };

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isOnline ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-200 text-slate-600'
                    }`}>
                        <Printer size={20} />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-sm font-bold text-slate-900">
                                Agente Local de Impresión Directa (Este Equipo)
                            </h2>
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                isOnline
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                                {isOnline ? `En Línea v${agentHealth.version}` : 'No Detectado en esta PC'}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                            Se comunica únicamente con <code className="font-mono text-indigo-700">127.0.0.1:18181</code> en esta caja para aislar impresoras entre múltiples POS.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {isOnline && (
                        <button
                            type="button"
                            onClick={handleCheckUpdate}
                            disabled={checkingUpdate}
                            className="px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <ArrowUpCircle size={14} className={checkingUpdate ? 'animate-spin' : ''} />
                            <span>{checkingUpdate ? 'Buscando...' : 'Buscar Actualización'}</span>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onRefreshHealth}
                        disabled={isCheckingHealth}
                        className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors flex items-center gap-1.5"
                    >
                        <RefreshCw size={14} className={isCheckingHealth ? 'animate-spin text-indigo-600' : ''} />
                        <span>Verificar</span>
                    </button>
                </div>
            </div>

            <div className="p-5">
                {!isOnline ? (
                    <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                            <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                            <div className="text-xs text-amber-900 space-y-1">
                                <p className="font-bold">El agente de impresión no está corriendo en esta computadora.</p>
                                <p className="text-[11px] leading-relaxed opacity-90">
                                    Descarga el paquete instalador abajo, descomprímelo en una carpeta fija (ej: <code className="font-mono bg-white px-1 rounded">C:\sipe-print-agent</code>) y ejecuta <strong>instalar-agente-impresion.bat</strong>. Si usas el sistema desde otra PC de administración, es normal que aquí aparezca desconectado.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                const ok = openBrowserTestPrint();
                                if (!ok) toast.error('El navegador bloqueó la ventana de prueba');
                            }}
                            className="px-3.5 py-2 bg-white hover:bg-amber-100/70 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                        >
                            <Play size={13} />
                            <span>Probar Ticket (Navegador)</span>
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleSaveConfig} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 text-xs">
                            <div className="flex items-center gap-2">
                                <Laptop size={15} className="text-indigo-500 shrink-0" />
                                <div className="min-w-0">
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Equipo Local</div>
                                    <div className="font-bold text-slate-800 truncate">{agentHealth.hostname || 'Windows PC'}</div>
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] font-bold uppercase text-slate-400">Versión Agente / Servidor</div>
                                <div className="font-bold text-slate-800">
                                    v{agentHealth.version} / v{serverMeta?.version || agentHealth.version}
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] font-bold uppercase text-slate-400">Motor Render Ticket</div>
                                <div className="font-bold text-slate-700 truncate" title={agentHealth.browserPath || ''}>
                                    {agentHealth.browserPath ? 'Edge / Chrome OK' : 'Navegador no detectado'}
                                </div>
                            </div>
                            <div>
                                <div className="text-[10px] font-bold uppercase text-slate-400">Última Revisión Update</div>
                                <div className="font-medium text-slate-600">
                                    {agentHealth.lastUpdateCheck ? formatDateTime(agentHealth.lastUpdateCheck) : 'Pendiente'}
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="md:col-span-2 space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        Impresora Asignada a esta Caja
                                    </label>
                                    <button
                                        type="button"
                                        onClick={loadPrinters}
                                        disabled={loadingPrinters}
                                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
                                    >
                                        <RefreshCw size={11} className={loadingPrinters ? 'animate-spin' : ''} />
                                        Recargar lista
                                    </button>
                                </div>
                                <select
                                    value={selectedPrinter}
                                    onChange={(e) => setSelectedPrinter(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                                >
                                    <option value="">-- Usar impresora predeterminada de Windows --</option>
                                    {(Array.isArray(printers) ? printers : []).map((p) => (
                                        <option key={p.name} value={p.name}>
                                            {p.name}{p.isDefault ? ' (Predeterminada)' : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        Rollo (mm)
                                    </label>
                                    <select
                                        value={paperWidthMm}
                                        onChange={(e) => setPaperWidthMm(Number(e.target.value))}
                                        className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    >
                                        <option value={80}>80 mm (Ticket 72mm)</option>
                                        <option value={58}>58 mm (Compacto)</option>
                                    </select>
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        Copias
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={5}
                                        value={copies}
                                        onChange={(e) => setCopies(Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 1)))}
                                        className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={localAutoPrint}
                                    onChange={(e) => {
                                        setLocalAutoPrint(e.target.checked);
                                        setLocalAutoPrintPref(e.target.checked);
                                    }}
                                    className="w-4 h-4 mt-0.5 rounded border-slate-300 text-indigo-600"
                                />
                                <div>
                                    <span className="text-xs font-bold text-slate-800 block">
                                        Imprimir al cobrar y dejar POS listo (sin F10 + Enter)
                                    </span>
                                    <span className="text-[11px] text-slate-500 block">
                                        Al facturar, envía el ticket directo y limpia la caja para el siguiente cliente.
                                    </span>
                                </div>
                            </label>

                            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={autoUpdate}
                                    onChange={(e) => setAutoUpdate(e.target.checked)}
                                    className="w-4 h-4 mt-0.5 rounded border-slate-300 text-indigo-600"
                                />
                                <div>
                                    <span className="text-xs font-bold text-slate-800 block">
                                        Auto-actualización desde servidor SIPE
                                    </span>
                                    <span className="text-[11px] text-slate-500 block">
                                        Descarga mejoras automáticamente sin borrar tu impresora configurada.
                                    </span>
                                </div>
                            </label>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={handleTestPrint}
                                disabled={testingPrint}
                                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                                <Play size={14} />
                                <span>{testingPrint ? 'Imprimiendo...' : 'Imprimir Ticket de Prueba'}</span>
                            </button>
                            <button
                                type="submit"
                                disabled={savingConfig}
                                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
                            >
                                <Save size={14} />
                                <span>{savingConfig ? 'Guardando...' : 'Guardar en esta Caja'}</span>
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
};

export default PrintAgentStatusCard;
