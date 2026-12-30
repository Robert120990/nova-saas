import { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { X, Download, RefreshCw, ShieldCheck, CheckCircle2, WifiOff, Loader2 } from 'lucide-react';
import { formatDateTime } from '../../utils/dateUtils';
import { triggerFileDownload, extractBlobErrorMessage } from '../../utils/cctvDownload';
import { useConfirm } from '../../context/ConfirmContext';

const CctvAgentSetupModal = ({ open, onClose, branch, status, onRefresh }) => {
    const [downloading, setDownloading] = useState(false);
    const [rotating, setRotating] = useState(false);
    const { confirm } = useConfirm();

    if (!open || !branch) return null;

    const handleDownload = async () => {
        setDownloading(true);
        try {
            const res = await axios.get('/api/cctv/agent/package.zip', {
                params: { branch_id: branch.id },
                responseType: 'blob'
            });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'application/zip' }));
            const safeName = `SIPE-Camera-Agent-${String(branch.nombre || branch.id).replace(/[^a-zA-Z0-9_-]+/g, '_')}.zip`;
            triggerFileDownload(url, safeName, 30000);
            toast.success('Paquete preconfigurado descargado');
        } catch (err) {
            const msg = await extractBlobErrorMessage(err, 'Error al descargar paquete');
            toast.error(msg);
        } finally {
            setDownloading(false);
        }
    };

    const handleRotateKey = async () => {
        const ok = await confirm({
            title: '¿Rotar clave del conector?',
            message: 'El conector instalado en la estación se desconectará hasta que descargue e instale el nuevo paquete ZIP.',
            confirmText: 'Sí, rotar clave',
            variant: 'danger'
        });
        if (!ok) return;
        setRotating(true);
        try {
            await axios.post('/api/cctv/agent/rotate-key', { branch_id: branch.id });
            toast.success('Clave rotada. Descargue el nuevo paquete ZIP.');
            if (onRefresh) onRefresh();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al rotar clave');
        } finally {
            setRotating(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto border border-slate-200">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <h2 className="text-base font-bold text-slate-900">Conector Local CCTV · {branch.nombre}</h2>
                        <p className="text-[11px] text-slate-500">Agente saliente go2rtc sin abrir puertos ni usar IE/ActiveX</p>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                        <X size={18} />
                    </button>
                </div>

                <div className="p-5 space-y-4">
                    <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                        status?.online ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'
                    }`}>
                        <div className="flex items-center gap-2.5">
                            {status?.online
                                ? <CheckCircle2 className="text-emerald-600 shrink-0" size={20} />
                                : <WifiOff className="text-amber-600 shrink-0" size={20} />}
                            <div>
                                <div className={`text-xs font-bold ${status?.online ? 'text-emerald-800' : 'text-amber-800'}`}>
                                    {status?.online ? 'Conector en línea' : 'Conector desconectado'}
                                </div>
                                <div className="text-[11px] text-slate-600">
                                    {status?.online
                                        ? `v${status.agentVersion || '1.0.0'} · go2rtc ${status.go2rtcVersion || 'activo'}`
                                        : (status?.lastSeenAt ? `Última conexión: ${formatDateTime(status.lastSeenAt)}` : 'Nunca conectado en esta sucursal')}
                                </div>
                            </div>
                        </div>
                        <button type="button" onClick={onRefresh} className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600">
                            <RefreshCw size={14} />
                        </button>
                    </div>

                    <div className="space-y-2 text-xs text-slate-600 bg-slate-50 p-4 rounded-xl border border-slate-200">
                        <p className="font-bold text-slate-800">Pasos de instalación en la PC de la sucursal:</p>
                        <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                            <li>Verifique que la PC esté en la misma red local que los DVR (ej. <code>192.168.1.x</code>) y tenga <strong>Node.js 22 LTS</strong>.</li>
                            <li>Descargue el paquete <strong>.ZIP preconfigurado</strong> abajo (ya incluye <code>config.json</code> con su clave segura).</li>
                            <li>Extraiga y ejecute <code>instalar-agente-camaras.bat</code>. Descarga automáticamente <code>go2rtc.exe</code> y configura el arranque automático.</li>
                            <li>Al ver el estado <strong>Conector en línea</strong>, podrá visualizar en vivo y reproducir grabaciones desde cualquier navegador o móvil.</li>
                        </ol>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                            type="button"
                            onClick={handleDownload}
                            disabled={downloading}
                            className="flex-1 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                            {downloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                            {downloading ? 'Generando ZIP...' : 'Descargar Paquete Preconfigurado (.ZIP)'}
                        </button>
                        <button
                            type="button"
                            onClick={handleRotateKey}
                            disabled={rotating}
                            className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                            <ShieldCheck size={14} />
                            {rotating ? 'Rotando...' : 'Rotar Clave'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CctvAgentSetupModal;
