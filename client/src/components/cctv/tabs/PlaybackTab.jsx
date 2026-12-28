import { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Search, Play, Square, Camera, Maximize2, Clock, Loader2, Download, Circle, Crosshair
} from 'lucide-react';
import CctvVideoPlayer from '../CctvVideoPlayer';
import CctvRecordingCalendar from '../CctvRecordingCalendar';
import CctvPlaybackTimeline from '../CctvPlaybackTimeline';
import { formatDateTime } from '../../../utils/dateUtils';
import { triggerFileDownload, extractBlobErrorMessage } from '../../../utils/cctvDownload';

const pad2 = n => String(n).padStart(2, '0');
const toLocalDateStr = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const toLocalTimeSec = d => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

function normalizeTimeSec(val) {
    const parts = String(val || '00:00:00').split(':');
    return `${pad2(Number(parts[0]) || 0)}:${pad2(Number(parts[1]) || 0)}:${pad2(Number(parts[2]) || 0)}`;
}

function addMinutesToTime(hhmmss, minutes) {
    const [h, m, s] = normalizeTimeSec(hhmmss).split(':').map(Number);
    const total = Math.min(86399, h * 3600 + m * 60 + s + Math.round(minutes * 60));
    return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
}

const PlaybackTab = ({
    branches = [],
    selectedBranchId,
    onBranchChange,
    cameras = [],
    initialCameraId = '',
    isTabActive = true,
    onExpandPlayback
}) => {
    const playerRef = useRef(null);
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const [cameraId, setCameraId] = useState(initialCameraId ? String(initialCameraId) : '');
    const [dateStr, setDateStr] = useState(toLocalDateStr(now));
    const [startTime, setStartTime] = useState(toLocalTimeSec(oneHourAgo));
    const [endTime, setEndTime] = useState(toLocalTimeSec(now));
    const [exactTime, setExactTime] = useState(toLocalTimeSec(oneHourAgo));
    const [exactDuration, setExactDuration] = useState(15);

    const [segments, setSegments] = useState([]);
    const [searchHint, setSearchHint] = useState('');
    const [searching, setSearching] = useState(false);
    const [downloading, setDownloading] = useState(false);

    const [activeRange, setActiveRange] = useState(null);
    const [playing, setPlaying] = useState(false);
    const [recording, setRecording] = useState(false);
    const [recSeconds, setRecSeconds] = useState(0);

    useEffect(() => { if (initialCameraId) setCameraId(String(initialCameraId)); }, [initialCameraId]);
    useEffect(() => { if (!cameraId && cameras.length > 0) setCameraId(String(cameras[0].id)); }, [cameras, cameraId]);
    useEffect(() => { if (!isTabActive) setPlaying(false); }, [isTabActive]);
    useEffect(() => {
        if (!recording) { setRecSeconds(0); return undefined; }
        const t = setInterval(() => setRecSeconds(s => s + 1), 1000);
        return () => clearInterval(t);
    }, [recording]);

    const selectedCamera = cameras.find(c => String(c.id) === String(cameraId)) || null;

    const searchForRange = useCallback(async (camId, targetDate, sTime = '00:00:00', eTime = '23:59:59') => {
        if (!camId) return;
        setSearching(true);
        setSearchHint('');
        try {
            const { data } = await axios.post(`/api/cctv/cameras/${camId}/recordings`, {
                start: `${targetDate}T${normalizeTimeSec(sTime)}`,
                end: `${targetDate}T${normalizeTimeSec(eTime)}`
            });
            setSegments(Array.isArray(data.segments) ? data.segments : []);
            if (data.hint) setSearchHint(data.hint);
            else if (!data.segments?.length) setSearchHint('Sin segmentos encontrados en ese rango (puede reproducir directo).');
        } catch (err) {
            setSegments([]);
            setSearchHint(err.response?.data?.hint || 'Búsqueda ISAPI no disponible. Reproducción directa habilitada.');
        } finally {
            setSearching(false);
        }
    }, []);

    const handleCalendarSelect = (newDate) => {
        setDateStr(newDate);
        if (selectedCamera) searchForRange(selectedCamera.id, newDate, '00:00:00', '23:59:59');
    };

    const applyPreset = (minutesAgo, fixedHour = null) => {
        const end = new Date();
        if (fixedHour !== null) {
            const s = `${pad2(fixedHour)}:00:00`;
            const e = `${pad2(fixedHour + 1)}:00:00`;
            setDateStr(toLocalDateStr(end));
            setStartTime(s);
            setEndTime(e);
            setExactTime(s);
            return;
        }
        const start = new Date(end.getTime() - minutesAgo * 60 * 1000);
        const s = toLocalTimeSec(start);
        setDateStr(toLocalDateStr(start));
        setStartTime(s);
        setEndTime(toLocalTimeSec(end));
        setExactTime(s);
    };

    const handlePlayRange = (startOverride = null, endOverride = null) => {
        if (!selectedCamera) return toast.warning('Seleccione una cámara');
        const pStart = startOverride || `${dateStr}T${normalizeTimeSec(startTime)}`;
        const pEnd = endOverride || `${dateStr}T${normalizeTimeSec(endTime)}`;
        if (pEnd <= pStart) return toast.warning('La hora de fin debe ser posterior a la hora de inicio');
        setActiveRange({ start: pStart, end: pEnd });
        setPlaying(true);
    };

    const handleJumpExact = (timeOverride = null) => {
        const t = normalizeTimeSec(timeOverride || exactTime);
        const e = addMinutesToTime(t, exactDuration);
        setExactTime(t);
        setStartTime(t);
        setEndTime(e);
        if (selectedCamera) handlePlayRange(`${dateStr}T${t}`, `${dateStr}T${e}`);
    };

    const handleSnapshot = () => {
        const ok = playerRef.current?.captureSnapshot();
        if (ok) toast.success('Evidencia PNG capturada');
        else toast.error('Espere a que haya imagen activa para capturar');
    };

    const handleToggleRecord = () => {
        if (!recording) {
            const ok = playerRef.current?.startRecording();
            if (!ok) toast.warning('Inicie la reproducción MSE antes de grabar un clip');
            return;
        }
        const ok = playerRef.current?.stopAndDownloadRecording();
        if (ok) toast.success('Clip MP4 descargado');
        else toast.warning('No se acumularon datos de video');
    };

    const handleDownloadClip = async () => {
        if (!selectedCamera) return toast.warning('Seleccione una cámara');
        const pStart = `${dateStr}T${normalizeTimeSec(startTime)}`;
        const pEnd = `${dateStr}T${normalizeTimeSec(endTime)}`;
        if (pEnd <= pStart) return toast.warning('La hora de fin debe ser posterior a la de inicio');
        const diffMs = new Date(`${pEnd}Z`).getTime() - new Date(`${pStart}Z`).getTime();
        if (diffMs > 10 * 60 * 1000) {
            return toast.warning('Para descarga directa seleccione un rango de máximo 10 minutos.');
        }
        setDownloading(true);
        try {
            const res = await axios.post(`/api/cctv/cameras/${selectedCamera.id}/download-clip`, {
                start: pStart,
                end: pEnd
            }, { responseType: 'blob' });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'video/mp4' }));
            const safeCam = String(selectedCamera.nombre || `CH${selectedCamera.channel}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
            triggerFileDownload(url, `CCTV_${safeCam}_${dateStr}_${startTime.replace(/:/g, '')}.mp4`, 30000);
            toast.success('Video MP4 descargado correctamente');
        } catch (err) {
            const msg = await extractBlobErrorMessage(err, 'No se pudo descargar el clip del grabador');
            toast.error(msg);
        } finally {
            setDownloading(false);
        }
    };

    const formatRec = s => `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
    const labelCls = 'block text-[11px] font-bold text-slate-500 uppercase mb-1';
    const inputCls = 'w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium bg-slate-50 focus:ring-2 focus:ring-indigo-500 outline-none';

    return (
        <div className="space-y-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                        <label className={labelCls}>Sucursal</label>
                        <select value={selectedBranchId || ''} onChange={e => onBranchChange(e.target.value)} className={inputCls}>
                            {(Array.isArray(branches) ? branches : []).map(b => (
                                <option key={b.id} value={b.id}>
                                    {b.nombre}{Number(b.devices_count) > 0 ? ` (${b.devices_count} DVR)` : ''}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={labelCls}>Cámara</label>
                        <select value={cameraId} onChange={e => { setCameraId(e.target.value); setPlaying(false); setSegments([]); }} className={inputCls}>
                            <option value="">Seleccione cámara...</option>
                            {(Array.isArray(cameras) ? cameras : []).map(c => (
                                <option key={c.id} value={c.id}>{c.device_name} · CH {c.channel} - {c.nombre}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={labelCls}>Fecha</label>
                        <input type="date" value={dateStr} onChange={e => setDateStr(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                        <label className={labelCls}>Hora Inicio (HH:MM:SS)</label>
                        <input type="time" step="1" value={startTime} onChange={e => setStartTime(normalizeTimeSec(e.target.value))} className={inputCls} />
                    </div>
                    <div>
                        <label className={labelCls}>Hora Fin (HH:MM:SS)</label>
                        <input type="time" step="1" value={endTime} onChange={e => setEndTime(normalizeTimeSec(e.target.value))} className={inputCls} />
                    </div>
                </div>

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 flex-wrap pt-1 border-t border-slate-100">
                    <div className="w-full lg:w-auto flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold text-slate-400 uppercase inline-flex items-center gap-1">
                            <Crosshair size={12} /> Ir a hora exacta:
                        </span>
                        <input type="time" step="1" value={exactTime} onChange={e => setExactTime(normalizeTimeSec(e.target.value))}
                            className="px-2 py-1.5 sm:py-1 border border-slate-200 rounded-lg text-xs font-mono font-semibold bg-slate-50 outline-none" />
                        <select value={exactDuration} onChange={e => setExactDuration(Number(e.target.value))}
                            className="px-2 py-1.5 sm:py-1 border border-slate-200 rounded-lg text-xs font-semibold bg-slate-50 outline-none">
                            <option value={5}>+5 min</option>
                            <option value={15}>+15 min</option>
                            <option value={30}>+30 min</option>
                            <option value={60}>+1 hora</option>
                        </select>
                        <button type="button" onClick={() => handleJumpExact()} disabled={!selectedCamera}
                            className="px-3 py-1.5 sm:py-1 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 disabled:opacity-50">
                            Ir
                        </button>
                        <button type="button" onClick={() => applyPreset(15)} className="px-2 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">15 min</button>
                        <button type="button" onClick={() => applyPreset(60)} className="px-2 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">1 hora</button>
                        <button type="button" onClick={() => applyPreset(0, 8)} className="px-2 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700">08:00</button>
                    </div>

                    <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:items-center gap-2 flex-wrap">
                        <button type="button" onClick={() => searchForRange(selectedCamera?.id, dateStr, startTime, endTime)} disabled={searching || !selectedCamera}
                            className="w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white inline-flex items-center gap-1.5 disabled:opacity-50">
                            {searching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} Buscar
                        </button>
                        <button type="button" onClick={handleDownloadClip} disabled={downloading || !selectedCamera}
                            className="w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                            title="Descargar rango seleccionado en MP4 (máx. 10 min)">
                            {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                            <span className="sm:hidden">Descargar</span>
                            <span className="hidden sm:inline">Descargar MP4</span>
                        </button>
                        <button type="button" onClick={() => playing ? setPlaying(false) : handlePlayRange()} disabled={!selectedCamera}
                            className={`w-full sm:w-auto justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50 ${playing ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
                            {playing ? <Square size={13} /> : <Play size={13} />} {playing ? 'Detener' : 'Reproducir'}
                        </button>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 shadow-sm flex flex-col">
                    <div className="px-3 sm:px-3.5 py-2 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                        <div className="min-w-0 flex-1 text-xs font-bold text-white truncate">
                            {selectedCamera ? `${selectedCamera.device_name} · CH ${selectedCamera.channel} · ${selectedCamera.nombre}` : 'Seleccione una cámara para reproducción'}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <button type="button" onClick={handleToggleRecord}
                                className={`px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${recording ? 'bg-rose-600 text-white animate-pulse' : 'bg-slate-800 hover:bg-slate-700 text-rose-300'}`}>
                                {recording ? <Download size={12} /> : <Circle size={10} className="fill-current" />}
                                {recording ? `Guardar (${formatRec(recSeconds)})` : (
                                    <>
                                        <span className="sm:hidden">Grabar</span>
                                        <span className="hidden sm:inline">Grabar Clip (.mp4)</span>
                                    </>
                                )}
                            </button>
                            <button type="button" onClick={handleSnapshot} className="px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1">
                                <Camera size={12} />
                                <span className="sm:hidden">PNG</span>
                                <span className="hidden sm:inline">Evidencia PNG</span>
                            </button>
                            {selectedCamera && activeRange && onExpandPlayback && (
                                <button type="button" onClick={() => onExpandPlayback(selectedCamera, activeRange.start, activeRange.end)}
                                    className="px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1">
                                    <Maximize2 size={12} /> Ampliar
                                </button>
                            )}
                        </div>
                    </div>
                    <div className="w-full">
                        <CctvVideoPlayer ref={playerRef} camera={selectedCamera} mode="playback" profile="main"
                            videoContainerClassName="aspect-video w-full"
                            playbackStart={activeRange?.start || null} playbackEnd={activeRange?.end || null}
                            playing={playing && isTabActive} onRecordingChange={setRecording} />
                    </div>
                    <CctvPlaybackTimeline segments={segments} activeStart={activeRange?.start} activeEnd={activeRange?.end}
                        onSelectTime={(hhmmss) => handleJumpExact(hhmmss)} />
                </div>

                <div className="lg:col-span-4 space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
                        <CctvRecordingCalendar cameraId={selectedCamera?.id || null} selectedDate={dateStr} onSelectDate={handleCalendarSelect} />
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col max-h-[300px]">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 pb-2 border-b border-slate-100">
                            <Clock size={14} className="text-indigo-600" />
                            <span>Segmentos del día ({segments.length})</span>
                        </div>
                        {searchHint && <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2 mt-2">{searchHint}</p>}
                        <div className="mt-2 space-y-1.5 overflow-y-auto flex-1">
                            {segments.length === 0 ? (
                                <p className="text-[11px] text-slate-400 text-center py-4">
                                    Seleccione un día en el calendario o presione <strong>Buscar</strong>.
                                </p>
                            ) : segments.map((seg, idx) => (
                                <button key={`${seg.startTime}-${idx}`} type="button"
                                    onClick={() => handlePlayRange(seg.startTime.replace(/Z$/i, ''), seg.endTime.replace(/Z$/i, ''))}
                                    className="w-full text-left p-2 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors">
                                    <div className="text-[11px] font-bold text-slate-800">{formatDateTime(seg.startTime)}</div>
                                    <div className="text-[10px] text-slate-500">Hasta: {formatDateTime(seg.endTime)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PlaybackTab;
