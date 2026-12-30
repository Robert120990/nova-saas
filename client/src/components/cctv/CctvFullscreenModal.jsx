import { useRef, useState, useEffect } from 'react';
import { X, Camera, History, Circle, Download } from 'lucide-react';
import { toast } from 'sonner';
import CctvVideoPlayer from './CctvVideoPlayer';

const CctvFullscreenModal = ({ open, onClose, camera, mode = 'live', playbackStart = null, playbackEnd = null, onGoPlayback }) => {
    const playerRef = useRef(null);
    const [profile, setProfile] = useState('main');
    const [recording, setRecording] = useState(false);
    const [recSeconds, setRecSeconds] = useState(0);

    useEffect(() => {
        if (!recording) {
            setRecSeconds(0);
            return undefined;
        }
        const t = setInterval(() => setRecSeconds(s => s + 1), 1000);
        return () => clearInterval(t);
    }, [recording]);

    if (!open || !camera) return null;

    const handleSnapshot = () => {
        const ok = playerRef.current?.captureSnapshot();
        if (ok) toast.success('Captura PNG guardada');
        else toast.error('Espere a que haya imagen activa');
    };

    const handleToggleRecord = () => {
        if (!recording) {
            const ok = playerRef.current?.startRecording();
            if (!ok) toast.warning('Espere a que el video MSE esté activo para grabar');
            return;
        }
        const ok = playerRef.current?.stopAndDownloadRecording();
        if (ok) toast.success('Clip MP4 descargado');
        else toast.warning('No se acumularon datos de video');
    };

    const formatRec = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-1.5 sm:p-2 md:p-4">
            <div className="bg-slate-900 rounded-2xl w-full max-w-6xl h-[94dvh] md:h-[92vh] flex flex-col overflow-hidden border border-slate-700 shadow-2xl">
                <div className="px-3 sm:px-4 py-2.5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start justify-between gap-2 min-w-0 flex-1">
                        <div className="min-w-0">
                            <h3 className="text-sm font-bold text-white truncate">
                                {camera.device_name} · CH {camera.channel} · {camera.nombre}
                            </h3>
                            <p className="text-[11px] text-slate-400 truncate">
                                {mode === 'playback'
                                    ? `Reproducción: ${playbackStart} → ${playbackEnd}`
                                    : `Vista en vivo (${profile === 'main' ? 'HD' : 'SD'})`}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="sm:hidden p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 shrink-0"
                            aria-label="Cerrar vista ampliada"
                        >
                            <X size={18} />
                        </button>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        {mode === 'live' && (
                            <button
                                type="button"
                                onClick={() => setProfile(p => p === 'main' ? 'sub' : 'main')}
                                className="px-2.5 py-2 sm:py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white hover:bg-indigo-700"
                            >
                                {profile === 'main' ? 'HD' : 'SD'}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleToggleRecord}
                            className={`px-2.5 py-2 sm:py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                                recording
                                    ? 'bg-rose-600 text-white animate-pulse'
                                    : 'bg-slate-800 text-rose-300 hover:bg-slate-700'
                            }`}
                        >
                            {recording ? <Download size={13} /> : <Circle size={11} className="fill-current" />}
                            {recording ? `Guardar (${formatRec(recSeconds)})` : 'Grabar Clip (.mp4)'}
                        </button>
                        <button
                            type="button"
                            onClick={handleSnapshot}
                            className="px-2.5 py-2 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 inline-flex items-center gap-1"
                        >
                            <Camera size={13} /> Capturar
                        </button>
                        {mode === 'live' && onGoPlayback && (
                            <button
                                type="button"
                                onClick={() => { onClose(); onGoPlayback(camera); }}
                                className="px-2.5 py-2 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-indigo-300 hover:bg-slate-700 inline-flex items-center gap-1"
                            >
                                <History size={13} /> Playback
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="hidden sm:inline-flex p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700"
                            aria-label="Cerrar vista ampliada"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>
                <div className="flex-1 min-h-0">
                    <CctvVideoPlayer
                        ref={playerRef}
                        camera={camera}
                        mode={mode}
                        profile={profile}
                        playbackStart={playbackStart}
                        playbackEnd={playbackEnd}
                        playing
                        onRecordingChange={setRecording}
                    />
                </div>
            </div>
        </div>
    );
};

export default CctvFullscreenModal;
