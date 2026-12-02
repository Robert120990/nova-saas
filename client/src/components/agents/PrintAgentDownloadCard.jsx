import { useState } from 'react';
import axios from 'axios';
import {
    Download,
    FileArchive,
    Terminal,
    ShieldCheck,
    Loader2,
    CheckCircle2
} from 'lucide-react';
import { toast } from 'sonner';

const INDIVIDUAL_FILES = [
    { name: 'instalar-agente-impresion.bat', desc: 'Asistente de instalación y selección de impresora' },
    { name: 'print-agent.js', desc: 'Servicio ligero de impresión silenciosa' },
    { name: 'iniciar-agente.bat', desc: 'Modo consola para diagnóstico rápido' },
    { name: 'detener-agente.bat', desc: 'Detiene el proceso en segundo plano' },
    { name: 'desinstalar-agente.bat', desc: 'Quita el arranque automático de Windows' },
    { name: 'README.md', desc: 'Guía rápida paso a paso' }
];

const triggerBlobDownload = (blobData, filename) => {
    const blob = blobData instanceof Blob ? blobData : new Blob([blobData]);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
};

const PrintAgentDownloadCard = ({ serverMeta }) => {
    const [downloadingZip, setDownloadingZip] = useState(false);
    const [downloadingFile, setDownloadingFile] = useState('');

    const handleDownloadZip = async () => {
        setDownloadingZip(true);
        try {
            const res = await axios.get('/api/print-agent/package.zip', {
                params: { serverUrl: window.location.origin },
                responseType: 'blob'
            });
            const ver = serverMeta?.version || '1.0.0';
            triggerBlobDownload(res.data, `sipe-print-agent-v${ver}.zip`);
            toast.success('Paquete instalador descargado');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al descargar paquete ZIP');
        } finally {
            setDownloadingZip(false);
        }
    };

    const handleDownloadSingle = async (filename) => {
        setDownloadingFile(filename);
        try {
            const res = await axios.get(`/api/print-agent/file/${encodeURIComponent(filename)}`, {
                params: { serverUrl: window.location.origin },
                responseType: 'blob'
            });
            triggerBlobDownload(res.data, filename);
            toast.success(`${filename} descargado`);
        } catch (err) {
            toast.error(err.response?.data?.message || `Error al descargar ${filename}`);
        } finally {
            setDownloadingFile('');
        }
    };

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <FileArchive size={18} className="text-indigo-600" />
                        Instalador para Cajas POS (Auto-Actualizable)
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                        Versión disponible en el servidor: <strong className="text-indigo-700">v{serverMeta?.version || '1.0.0'}</strong> — Se actualiza automáticamente en todas las cajas sin perder el nombre de su impresora.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleDownloadZip}
                    disabled={downloadingZip}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-50 shrink-0"
                >
                    {downloadingZip ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                    <span>{downloadingZip ? 'Empaquetando...' : 'Descargar Paquete Completo (.zip)'}</span>
                </button>
            </div>

            <div className="p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-indigo-50/60 border border-indigo-100 rounded-2xl p-4 space-y-2">
                        <h4 className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider flex items-center gap-1.5">
                            <Terminal size={14} className="text-indigo-600" />
                            Instalación en Cada Caja (3 Pasos)
                        </h4>
                        <ol className="text-xs text-indigo-950/90 space-y-1.5 list-decimal list-inside leading-relaxed">
                            <li>
                                Descargue y descomprima el <strong>.zip</strong> en una carpeta fija, por ejemplo <code className="bg-white px-1.5 py-0.5 rounded border border-indigo-200 font-mono text-[11px]">C:\sipe-print-agent</code>.
                            </li>
                            <li>
                                Verifique que la PC tenga <strong>Node.js LTS</strong> (<a href="https://nodejs.org" target="_blank" rel="noreferrer" className="text-indigo-700 underline font-semibold">nodejs.org</a>) y Microsoft Edge o Chrome.
                            </li>
                            <li>
                                Ejecute <strong>instalar-agente-impresion.bat</strong>, elija el número de impresora de esa caja y quedará corriendo automático en segundo plano.
                            </li>
                        </ol>
                    </div>

                    <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl p-4 space-y-2">
                        <h4 className="text-[11px] font-bold text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                            <ShieldCheck size={14} className="text-emerald-600" />
                            Múltiples Puntos de Venta en la Misma Sucursal
                        </h4>
                        <ul className="text-xs text-emerald-950/90 space-y-1.5 leading-relaxed">
                            <li className="flex items-start gap-2">
                                <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                                <span>Cada PC guarda su propia impresora en <code className="bg-white px-1 rounded font-mono text-[11px]">config.json</code>; aunque haya 5 cajas en el mismo local, nunca se cruzan los tickets.</span>
                            </li>
                            <li className="flex items-start gap-2">
                                <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
                                <span>Al cobrar una venta en el POS, el ticket sale directo sin presionar <kbd className="bg-white px-1 rounded border text-[10px]">F10</kbd> ni <kbd className="bg-white px-1 rounded border text-[10px]">Enter</kbd>.</span>
                            </li>
                        </ul>
                    </div>
                </div>

                <div>
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5">
                        Archivos Individuales
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {INDIVIDUAL_FILES.map((file) => {
                            const isBusy = downloadingFile === file.name;
                            return (
                                <button
                                    key={file.name}
                                    type="button"
                                    onClick={() => handleDownloadSingle(file.name)}
                                    disabled={Boolean(downloadingFile)}
                                    className="text-left p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 transition-all flex items-start justify-between gap-2 group"
                                >
                                    <div className="min-w-0">
                                        <div className="text-xs font-bold font-mono text-slate-800 group-hover:text-indigo-700 truncate">
                                            {file.name}
                                        </div>
                                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                                            {file.desc}
                                        </div>
                                    </div>
                                    {isBusy
                                        ? <Loader2 size={15} className="animate-spin text-indigo-600 shrink-0 mt-0.5" />
                                        : <Download size={15} className="text-slate-400 group-hover:text-indigo-600 shrink-0 mt-0.5" />
                                    }
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PrintAgentDownloadCard;
