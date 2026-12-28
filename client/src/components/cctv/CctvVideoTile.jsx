import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Play, Square, Camera, Maximize2, History, Circle, Download } from 'lucide-react';
import { toast } from 'sonner';
import CctvVideoPlayer from './CctvVideoPlayer';
import { triggerFileDownload, extractBlobErrorMessage } from '../../utils/cctvDownload';

const CctvVideoTile = ({
    camera,
    globalPlaying = false,
    isTabActive = true,
    playSignal = 0,
    startDelayMs = 0,
    onExpand,
    onGoPlayback
}) => {
    const playerRef = useRef(null);
    const [manualPlay, setManualPlay] = useState(null);
    const [profile, setProfile] = useState(camera.stream_profile || 'sub');
    const [forceMode, setForceMode] = useState('auto');
    const [activeStreamMode, setActiveStreamMode] = useState('mse');
    const [status, setStatus] = useState('idle');
    const [recording, setRecording] = useState(false);
    const [recSeconds, setRecSeconds] = useState(0);
    const [capturing, setCapturing] = useState(false);

    useEffect(() => {
        setManualPlay(null);
    }, [playSignal]);

    useEffect(() => {
        if (!recording) {
            setRecSeconds(0);
            return undefined;
        }
        const t = setInterval(() => setRecSeconds(s => s + 1), 1000);
        return () => clearInterval(t);
    }, [recording]);

    const isPlaying = isTabActive && (manualPlay !== null ? manualPlay : globalPlaying);

    const handleSnapshot = async () => {
        if (status === 'live') {
            const ok = playerRef.current?.captureSnapshot();
            if (ok) toast.success(`Captura guardada: ${camera.nombre}`);
            else toast.error('No se pudo capturar el cuadro actual');
            return;
        }
        setCapturing(true);
        try {
            const res = await axios.get(`/api/cctv/cameras/${camera.id}/snapshot`, {
                params: { profile },
                responseType: 'blob'
            });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'image/jpeg' }));
            const label = String(camera.nombre || `CH${camera.channel}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
            triggerFileDownload(url, `CCTV_${label}_${Date.now()}.jpg`, 30000);
            toast.success(`Captura directa guardada: ${camera.nombre}`);
        } catch (err) {
            const msg = await extractBlobErrorMessage(err, 'No se pudo obtener captura del DVR');
            toast.error(msg);
        } finally {
            setCapturing(false);
        }
    };

    const handleToggleRecord = () => {
        if (!recording) {
            const ok = playerRef.current?.startRecording();
            if (!ok) toast.warning('Inicie la cámara en modo video MSE antes de grabar');
            return;
        }
        const ok = playerRef.current?.stopAndDownloadRecording();
        if (ok) toast.success(`Clip MP4 guardado: ${camera.nombre}`);
        else toast.warning('No se acumularon suficientes datos de video');
    };

    const formatRec = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

    return (
        <div className="bg-slate-900 rounded-xl overflow-hidden border border-slate-800 shadow-sm flex flex-col">
            <div className="px-2.5 py-1.5 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <div className="min-w-0 flex-1 flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${
                        status === 'live' ? 'bg-emerald-400 animate-pulse' :
                        status === 'connecting' ? 'bg-amber-400' :
                        status === 'offline' || status === 'error' ? 'bg-rose-500' :
                        'bg-slate-600'
                    }`} />
                    <span className="text-[11px] font-bold text-slate-100 truncate">
                        {camera.device_name ? `${camera.device_name} · ` : ''}CH {camera.channel} · {camera.nombre}
                    </span>
                    {camera.last_health_status === 'offline' && status !== 'live' && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 shrink-0">
                            Sin señal
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        onClick={() => setForceMode(m => m === 'auto' ? 'mjpeg' : 'auto')}
                        className={`px-1.5 py-1 sm:py-0.5 rounded text-[9px] font-extrabold border transition-colors ${
                            forceMode === 'mjpeg' || activeStreamMode === 'mjpeg'
                                ? 'bg-amber-600 text-white border-amber-500'
                                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                        }`}
                        title="Alternar modo video (Auto MSE / IMG compatible)"
                    >
                        {forceMode === 'mjpeg' || activeStreamMode === 'mjpeg' ? 'IMG' : 'AUTO'}
                    </button>
                    <button
                        type="button"
                        onClick={() => setProfile(prev => prev === 'sub' ? 'main' : 'sub')}
                        className={`px-1.5 py-1 sm:py-0.5 rounded text-[9px] font-extrabold border transition-colors ${
                            profile === 'main'
                                ? 'bg-indigo-600 text-white border-indigo-500'
                                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                        }`}
                        title="Alternar calidad SD (mosaico) / HD (alta definición)"
                    >
                        {profile === 'main' ? 'HD' : 'SD'}
                    </button>
                    <button
                        type="button"
                        onClick={() => setManualPlay(!isPlaying)}
                        className="p-1.5 sm:p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
                        title={isPlaying ? 'Detener video' : 'Iniciar video'}
                    >
                        {isPlaying ? <Square size={12} /> : <Play size={12} />}
                    </button>
                    {status === 'live' && (
                        <button
                            type="button"
                            onClick={handleToggleRecord}
                            className={`px-1.5 py-1 sm:py-0.5 rounded text-[9px] font-bold inline-flex items-center gap-1 transition-colors ${
                                recording
                                    ? 'bg-rose-600 text-white animate-pulse'
                                    : 'hover:bg-slate-800 text-rose-400 hover:text-rose-300'
                            }`}
                            title={recording ? 'Detener y descargar clip MP4' : 'Grabar clip MP4'}
                        >
                            {recording ? <Download size={10} /> : <Circle size={10} className="fill-current" />}
                            {recording ? formatRec(recSeconds) : ''}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={handleSnapshot}
                        disabled={capturing}
                        className="p-1.5 sm:p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white disabled:opacity-50"
                        title={status === 'live' ? 'Capturar imagen PNG' : 'Capturar foto directa del DVR'}
                    >
                        <Camera size={12} />
                    </button>
                    {onGoPlayback && (
                        <button
                            type="button"
                            onClick={() => onGoPlayback(camera)}
                            className="p-1.5 sm:p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-indigo-300"
                            title="Ver grabaciones (Playback)"
                        >
                            <History size={12} />
                        </button>
                    )}
                    {onExpand && (
                        <button
                            type="button"
                            onClick={() => onExpand(camera)}
                            className="p-1.5 sm:p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-white"
                            title="Ampliar en HD"
                        >
                            <Maximize2 size={12} />
                        </button>
                    )}
                </div>
            </div>

            <div className="aspect-video w-full">
                <CctvVideoPlayer
                    ref={playerRef}
                    camera={camera}
                    mode="live"
                    profile={profile}
                    playing={isPlaying}
                    startDelayMs={startDelayMs}
                    forceMode={forceMode}
                    onStatusChange={setStatus}
                    onStreamModeChange={setActiveStreamMode}
                    onRecordingChange={setRecording}
                />
            </div>

            <div className="px-2.5 py-1 bg-slate-950/90 text-[10px] text-slate-400 flex items-center justify-between gap-2">
                <span className="truncate">{camera.device_name}{camera.ubicacion ? ` · ${camera.ubicacion}` : ''}</span>
                <span className="uppercase font-semibold shrink-0">
                    {recording ? `REC ${formatRec(recSeconds)}` : (status === 'live' ? `EN VIVO${activeStreamMode === 'mjpeg' ? ' · IMG' : ''}` : status)}
                </span>
            </div>
        </div>
    );
};

export default CctvVideoTile;
