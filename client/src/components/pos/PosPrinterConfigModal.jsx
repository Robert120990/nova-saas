import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import Modal from '../ui/Modal';
import {
    Printer,
    RefreshCw,
    Play,
    Save,
    Download,
    AlertCircle,
    CheckCircle2,
    Loader2,
    ExternalLink
} from 'lucide-react';
import { toast } from 'sonner';
import {
    checkPrintAgentHealth,
    getLocalPrinters,
    updateLocalAgentConfig,
    sendTestPrintViaLocalAgent,
    getLocalAutoPrintPref,
    setLocalAutoPrintPref
} from '../../utils/localPrintAgent';
import { openBrowserTestPrint } from '../../utils/ticketBuilder';

const PosPrinterConfigModal = ({
    open,
    onClose,
    onSaved
}) => {
    const [loading, setLoading] = useState(false);
    const [health, setHealth] = useState({ online: false });
    const [printers, setPrinters] = useState([]);
    const [loadingPrinters, setLoadingPrinters] = useState(false);
    const [selectedPrinter, setSelectedPrinter] = useState('');
    const [paperWidthMm, setPaperWidthMm] = useState(80);
    const [copies, setCopies] = useState(1);
    const [localAutoPrint, setLocalAutoPrint] = useState(() => getLocalAutoPrintPref());
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [downloadingZip, setDownloadingZip] = useState(false);

    const loadAgentState = useCallback(async () => {
        setLoading(true);
        try {
            const status = await checkPrintAgentHealth({ timeoutMs: 2000 });
            setHealth(status);
            if (status.online) {
                setSelectedPrinter(status.printerName || '');
                setPaperWidthMm(Number(status.paperWidthMm || 80));
                setCopies(Number(status.copies || 1));
                setLocalAutoPrint(getLocalAutoPrintPref());

                setLoadingPrinters(true);
                try {
                    const res = await getLocalPrinters();
                    setPrinters(Array.isArray(res?.printers) ? res.printers : []);
                } catch (err) {
                    toast.error(`No se pudieron listar impresoras: ${err.message}`);
                } finally {
                    setLoadingPrinters(false);
                }
            } else {
                setPrinters([]);
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (open) {
            loadAgentState();
        }
    }, [open, loadAgentState]);

    if (!open) return null;

    const handleTestPrint = async () => {
        if (!health.online) {
            const ok = openBrowserTestPrint();
            if (!ok) {
                toast.error('El navegador bloqueó la ventana emergente de impresión');
            }
            return;
        }
        setTesting(true);
        try {
            const res = await sendTestPrintViaLocalAgent({
                printerName: selectedPrinter || undefined,
                overrideLocalPrinter: Boolean(selectedPrinter),
                paperWidthMm: Number(paperWidthMm)
            });
            toast.success(`Ticket de prueba impreso en "${res.printer}" (${res.durationMs || 0}ms)`);
        } catch (err) {
            toast.error(`Error al imprimir prueba: ${err.message}`);
        } finally {
            setTesting(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await updateLocalAgentConfig({
                printerName: selectedPrinter,
                paperWidthMm: Number(paperWidthMm),
                contentWidthMm: Number(paperWidthMm) <= 62 ? 52 : 72,
                copies: Number(copies),
                serverUrl: window.location.origin
            });
            setLocalAutoPrintPref(localAutoPrint);
            toast.success(`Impresora guardada para esta caja: ${selectedPrinter || 'Predeterminada Windows'}`);
            onSaved?.();
            onClose();
        } catch (err) {
            toast.error(`Error guardando configuración: ${err.message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDownloadInstaller = async () => {
        setDownloadingZip(true);
        try {
            const res = await axios.get('/api/print-agent/package.zip', {
                params: { serverUrl: window.location.origin },
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(res.data instanceof Blob ? res.data : new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'sipe-print-agent.zip';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => window.URL.revokeObjectURL(url), 1000);
            toast.success('Instalador del agente descargado');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al descargar paquete instalador');
        } finally {
            setDownloadingZip(false);
        }
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title="Configurar Impresora e Impresión de Prueba"
        >
            <div className="space-y-4 p-1">
                {/* Estado del agente en esta PC */}
                <div className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                    health.online
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-amber-50/70 border-amber-200 text-amber-950'
                }`}>
                    <div className="flex items-center gap-2.5 min-w-0">
                        {health.online
                            ? <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                            : <AlertCircle size={18} className="text-amber-600 shrink-0" />}
                        <div className="min-w-0">
                            <div className="text-xs font-bold truncate">
                                {loading
                                    ? 'Verificando agente local...'
                                    : health.online
                                        ? `Agente En Línea (v${health.version}) • ${health.hostname || 'Este Equipo'}`
                                        : 'Agente Local no detectado en esta PC'}
                            </div>
                            <div className="text-[11px] opacity-85">
                                {health.online
                                    ? `Puerto 127.0.0.1:${health.port || 18181} • Aislado por caja POS`
                                    : 'Instala el agente para imprimir directo sin diálogo ni F10 + Enter'}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={loadAgentState}
                        disabled={loading}
                        className="p-2 rounded-xl bg-white/80 hover:bg-white border border-slate-200 text-slate-600 shrink-0"
                        title="Re-verificar conexión"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin text-indigo-600' : ''} />
                    </button>
                </div>

                {health.online ? (
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                                    Impresora de esta Caja
                                </label>
                                <button
                                    type="button"
                                    onClick={loadAgentState}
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
                                <option value="">-- Predeterminada de Windows --</option>
                                {(Array.isArray(printers) ? printers : []).map((p) => (
                                    <option key={p.name} value={p.name}>
                                        {p.name}{p.isDefault ? ' (Predeterminada)' : ''}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                                    Ancho de Rollo
                                </label>
                                <select
                                    value={paperWidthMm}
                                    onChange={(e) => setPaperWidthMm(Number(e.target.value))}
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800"
                                >
                                    <option value={80}>80 mm (Ticket 72mm)</option>
                                    <option value={58}>58 mm (Compacto)</option>
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                                    Copias por Ticket
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={5}
                                    value={copies}
                                    onChange={(e) => setCopies(Math.max(1, Math.min(5, parseInt(e.target.value, 10) || 1)))}
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800"
                                />
                            </div>
                        </div>

                        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={localAutoPrint}
                                onChange={(e) => setLocalAutoPrint(e.target.checked)}
                                className="w-4 h-4 mt-0.5 rounded border-slate-300 text-indigo-600"
                            />
                            <div>
                                <span className="text-xs font-bold text-slate-800 block">
                                    Imprimir al cobrar y dejar POS listo (sin F10 + Enter)
                                </span>
                                <span className="text-[11px] text-slate-500 block">
                                    Envía el ticket directo en segundo plano y prepara la caja para la siguiente venta.
                                </span>
                            </div>
                        </label>

                        <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={handleTestPrint}
                                disabled={testing}
                                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                                {testing ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                                <span>{testing ? 'Imprimiendo...' : 'Impresión de Prueba'}</span>
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50"
                            >
                                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                <span>{saving ? 'Guardando...' : 'Guardar Configuración'}</span>
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="space-y-3">
                        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-600 space-y-1.5">
                            <p className="font-bold text-slate-800">¿Cómo activar impresión directa en esta caja?</p>
                            <p className="text-[11px] leading-relaxed">
                                Descargue el instalador, descomprímalo en <code className="bg-white px-1 rounded font-mono text-indigo-700">C:\sipe-print-agent</code> y ejecute <strong>instalar-agente-impresion.bat</strong> para elegir la impresora de este equipo.
                            </p>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                            <button
                                type="button"
                                onClick={handleDownloadInstaller}
                                disabled={downloadingZip}
                                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                                {downloadingZip ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                <span>{downloadingZip ? 'Descargando...' : 'Descargar Instalador (.zip)'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleTestPrint}
                                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                            >
                                <Printer size={14} />
                                <span>Prueba Navegador (72mm)</span>
                            </button>
                        </div>

                        <div className="pt-1 flex items-center justify-between">
                            <a
                                href="/configuracion/agentes"
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
                            >
                                <ExternalLink size={12} />
                                <span>Abrir Configuración → Agentes y Conectores</span>
                            </a>
                            <button
                                type="button"
                                onClick={onClose}
                                className="text-xs font-bold text-slate-500 hover:text-slate-700 px-3 py-1.5"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default PosPrinterConfigModal;
