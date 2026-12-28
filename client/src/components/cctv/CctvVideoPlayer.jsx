import { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
import axios from 'axios';
import { Loader2, VideoOff, WifiOff } from 'lucide-react';
import { formatDateTime } from '../../utils/dateUtils';
import { triggerFileDownload } from '../../utils/cctvDownload';

const CODEC_CANDIDATES = [
    'avc1.640029',
    'avc1.4D0029',
    'avc1.42E01E',
    'hvc1.1.6.L153.B0',
    'mp4a.40.2'
];
const MAX_RECORD_BYTES = 80 * 1024 * 1024;

function getMediaSourceCtor() {
    if (typeof window === 'undefined') return null;
    return window.MediaSource || window.ManagedMediaSource || null;
}

function detectSupportedCodecs() {
    const MediaSourceCtor = getMediaSourceCtor();
    if (!MediaSourceCtor) return '';
    return CODEC_CANDIDATES.filter((c) => {
        const mime = c.startsWith('mp4a')
            ? `audio/mp4; codecs="${c}"`
            : `video/mp4; codecs="${c}"`;
        try { return MediaSourceCtor.isTypeSupported(mime); } catch { return false; }
    }).join(',');
}

const CctvVideoPlayer = forwardRef(({
    camera,
    mode = 'live',
    profile = 'sub',
    playbackStart = null,
    playbackEnd = null,
    playing = true,
    startDelayMs = 0,
    onStatusChange,
    onRecordingChange
}, ref) => {
    const videoRef = useRef(null);
    const imgRef = useRef(null);
    const wsRef = useRef(null);
    const mediaSourceRef = useRef(null);
    const sourceBufferRef = useRef(null);
    const queueRef = useRef([]);
    const initSegmentRef = useRef(null);
    const objectUrlRef = useRef(null);
    const mjpegUrlRef = useRef(null);
    const statusRef = useRef('idle');
    const recordingRef = useRef(false);
    const recordedChunksRef = useRef([]);
    const recordedBytesRef = useRef(0);
    const onStatusChangeRef = useRef(onStatusChange);
    const onRecordingChangeRef = useRef(onRecordingChange);

    onStatusChangeRef.current = onStatusChange;
    onRecordingChangeRef.current = onRecordingChange;

    const [status, setStatus] = useState('idle');
    const [errorMsg, setErrorMsg] = useState('');
    const [streamMode, setStreamMode] = useState('mse');

    const updateStatus = (next, msg = '') => {
        statusRef.current = next;
        setStatus(next);
        setErrorMsg(msg);
        if (onStatusChangeRef.current) onStatusChangeRef.current(next, msg);
    };

    const resetRecording = () => {
        const wasRecording = recordingRef.current;
        recordingRef.current = false;
        recordedChunksRef.current = [];
        recordedBytesRef.current = 0;
        if (wasRecording && onRecordingChangeRef.current) {
            onRecordingChangeRef.current(false);
        }
    };

    const cleanup = () => {
        resetRecording();
        initSegmentRef.current = null;
        if (wsRef.current) {
            try {
                if (wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({ type: 'stop' }));
                }
                wsRef.current.close();
            } catch { /* ignore */ }
            wsRef.current = null;
        }
        queueRef.current = [];
        sourceBufferRef.current = null;
        if (mediaSourceRef.current) {
            try {
                if (mediaSourceRef.current.readyState === 'open') {
                    mediaSourceRef.current.endOfStream();
                }
            } catch { /* ignore */ }
            mediaSourceRef.current = null;
        }
        if (objectUrlRef.current) {
            URL.revokeObjectURL(objectUrlRef.current);
            objectUrlRef.current = null;
        }
        if (mjpegUrlRef.current) {
            URL.revokeObjectURL(mjpegUrlRef.current);
            mjpegUrlRef.current = null;
        }
        if (videoRef.current) {
            try {
                videoRef.current.pause();
                videoRef.current.removeAttribute('src');
                videoRef.current.load();
            } catch { /* ignore */ }
        }
    };

    useImperativeHandle(ref, () => ({
        captureSnapshot() {
            const label = `${camera?.nombre || 'Camara'}_${mode}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
            const canvas = document.createElement('canvas');
            const sourceEl = streamMode === 'mjpeg' ? imgRef.current : videoRef.current;
            if (!sourceEl) return false;
            const w = streamMode === 'mjpeg' ? (sourceEl.naturalWidth || 1280) : (sourceEl.videoWidth || 0);
            const h = streamMode === 'mjpeg' ? (sourceEl.naturalHeight || 720) : (sourceEl.videoHeight || 0);
            if (!w || !h) return false;
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(sourceEl, 0, 0, w, h);

            const stamp = `${camera?.device_name || ''} • ${camera?.nombre || ''} • ${formatDateTime(new Date())}`;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.fillRect(10, h - 34, Math.min(w - 20, stamp.length * 7.8 + 20), 24);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 13px sans-serif';
            ctx.fillText(stamp, 18, h - 18);

            triggerFileDownload(canvas.toDataURL('image/png'), `CCTV_${label}_${Date.now()}.png`);
            return true;
        },
        startRecording() {
            if (streamMode !== 'mse' || !initSegmentRef.current || statusRef.current !== 'live') {
                return false;
            }
            recordedChunksRef.current = [];
            recordedBytesRef.current = 0;
            recordingRef.current = true;
            if (onRecordingChangeRef.current) onRecordingChangeRef.current(true);
            return true;
        },
        stopAndDownloadRecording() {
            if (!recordingRef.current || !initSegmentRef.current) {
                resetRecording();
                return false;
            }
            const chunks = recordedChunksRef.current;
            const initSeg = initSegmentRef.current;
            resetRecording();
            if (!chunks.length) return false;
            const label = `${camera?.nombre || 'Camara'}_${mode}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
            const blob = new Blob([initSeg, ...chunks], { type: 'video/mp4' });
            const url = URL.createObjectURL(blob);
            triggerFileDownload(url, `CCTV_${label}_${Date.now()}.mp4`, 30000);
            return true;
        }
    }));

    useEffect(() => {
        if (!playing || !camera?.id || (mode === 'playback' && (!playbackStart || !playbackEnd))) {
            cleanup();
            updateStatus('idle');
            return undefined;
        }

        let cancelled = false;
        let delayTimer = null;
        const MediaSourceCtor = getMediaSourceCtor();
        const codecs = detectSupportedCodecs();
        const useMse = Boolean(MediaSourceCtor && codecs);
        const chosenMode = useMse ? 'mse' : 'mjpeg';
        setStreamMode(chosenMode);
        updateStatus('connecting');

        const flushQueue = () => {
            const sb = sourceBufferRef.current;
            const video = videoRef.current;
            if (!sb || sb.updating || queueRef.current.length === 0) return;

            try {
                if (video && video.buffered.length > 0) {
                    const start = video.buffered.start(0);
                    const end = video.buffered.end(video.buffered.length - 1);
                    if (mode === 'live') {
                        if (end - start > 35 && video.currentTime - start > 20) {
                            sb.remove(start, video.currentTime - 10);
                            return;
                        }
                        if (end - video.currentTime > 2.5) {
                            video.currentTime = end - 0.4;
                        }
                    } else if (end - start > 240 && video.currentTime - start > 120) {
                        sb.remove(start, video.currentTime - 120);
                        return;
                    }
                }
                const nextChunk = queueRef.current.shift();
                sb.appendBuffer(nextChunk);
            } catch (err) {
                if (err?.name === 'QuotaExceededError' && video && video.buffered.length > 0) {
                    try {
                        const start = video.buffered.start(0);
                        const removeEnd = Math.max(start + 1, video.currentTime - 5);
                        if (removeEnd > start) sb.remove(start, removeEnd);
                    } catch { /* ignore */ }
                    return;
                }
                queueRef.current = [];
            }
        };

        const initMseBuffer = (mimeType) => {
            const video = videoRef.current;
            const Ctor = getMediaSourceCtor();
            if (!video || !Ctor) return;
            const isManaged = typeof window !== 'undefined' && Ctor === window.ManagedMediaSource;
            if (isManaged) {
                video.disableRemotePlayback = true;
            }
            const ms = new Ctor();
            mediaSourceRef.current = ms;
            objectUrlRef.current = URL.createObjectURL(ms);
            video.src = objectUrlRef.current;

            ms.addEventListener('sourceopen', () => {
                if (cancelled) return;
                try {
                    const safeMime = Ctor.isTypeSupported(mimeType)
                        ? mimeType
                        : 'video/mp4; codecs="avc1.42E01E"';
                    const sb = ms.addSourceBuffer(safeMime);
                    sb.mode = 'segments';
                    sourceBufferRef.current = sb;
                    sb.addEventListener('updateend', flushQueue);
                    flushQueue();
                    video.play().catch(() => {});
                } catch (err) {
                    updateStatus('error', `Códec no soportado: ${err.message}`);
                }
            }, { once: true });
        };

        const connect = async () => {
            if (cancelled) return;
            try {
                const { data } = await axios.post('/api/cctv/stream-token', {
                    camera_id: camera.id,
                    mode,
                    profile,
                    playback_start: playbackStart,
                    playback_end: playbackEnd
                });
                if (cancelled) return;
                if (!data.agentOnline) {
                    updateStatus('offline', 'Conector local de esta sucursal fuera de línea');
                    return;
                }

                const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
                const wsUrl = `${proto}//${window.location.host}${data.wsPath}?token=${encodeURIComponent(data.token)}`;
                const ws = new WebSocket(wsUrl);
                ws.binaryType = 'arraybuffer';
                wsRef.current = ws;

                ws.onopen = () => {
                    ws.send(JSON.stringify({ type: 'init', mode: chosenMode, codecs }));
                };

                ws.onmessage = (event) => {
                    if (cancelled) return;
                    if (typeof event.data === 'string') {
                        try {
                            const msg = JSON.parse(event.data);
                            if (msg.type === 'STREAM_CODEC') {
                                if (chosenMode === 'mse' && msg.mimeType && msg.mimeType !== 'image/jpeg') {
                                    initMseBuffer(msg.mimeType);
                                }
                                updateStatus('live');
                            } else if (msg.type === 'STREAM_ERROR') {
                                updateStatus('error', msg.error || 'Error en transmisión');
                            } else if (msg.type === 'STREAM_ENDED') {
                                resetRecording();
                                updateStatus('idle', 'Transmisión finalizada');
                            }
                        } catch { /* ignore */ }
                        return;
                    }

                    const bytes = new Uint8Array(event.data);
                    if (bytes.length <= 1) return;
                    const frameType = bytes[0];
                    const payload = bytes.subarray(1);

                    if (frameType === 0x02) {
                        const blob = new Blob([payload], { type: 'image/jpeg' });
                        const nextUrl = URL.createObjectURL(blob);
                        if (imgRef.current) imgRef.current.src = nextUrl;
                        if (mjpegUrlRef.current) URL.revokeObjectURL(mjpegUrlRef.current);
                        mjpegUrlRef.current = nextUrl;
                        if (statusRef.current !== 'live') updateStatus('live');
                    } else if (frameType === 0x01) {
                        const copy = payload.slice();
                        if (!initSegmentRef.current) {
                            initSegmentRef.current = copy;
                        } else if (recordingRef.current && recordedBytesRef.current + copy.byteLength <= MAX_RECORD_BYTES) {
                            recordedChunksRef.current.push(copy);
                            recordedBytesRef.current += copy.byteLength;
                        }
                        queueRef.current.push(copy);
                        if (queueRef.current.length > 60) {
                            const dropCount = queueRef.current.length - 20;
                            queueRef.current.splice(0, dropCount);
                        }
                        flushQueue();
                        if (statusRef.current !== 'live') updateStatus('live');
                    }
                };

                ws.onerror = () => {
                    if (!cancelled) updateStatus('error', 'Error de conexión de video');
                };
                ws.onclose = (evt) => {
                    if (!cancelled && evt.code !== 1000 && statusRef.current !== 'error' && statusRef.current !== 'offline') {
                        updateStatus('error', 'Conexión cerrada por el servidor');
                    }
                };
            } catch (err) {
                if (!cancelled) {
                    updateStatus('error', err.response?.data?.message || 'No se pudo iniciar la cámara');
                }
            }
        };

        const handleVisibilityChange = () => {
            if (mode !== 'live' || document.visibilityState !== 'visible') return;
            const video = videoRef.current;
            if (video && video.buffered.length > 0) {
                try {
                    const end = video.buffered.end(video.buffered.length - 1);
                    if (end - video.currentTime > 1.5) {
                        video.currentTime = Math.max(0, end - 0.4);
                    }
                    video.play().catch(() => {});
                } catch { /* ignore */ }
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        if (startDelayMs > 0) {
            delayTimer = setTimeout(connect, startDelayMs);
        } else {
            connect();
        }

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            if (delayTimer) clearTimeout(delayTimer);
            cleanup();
        };
    }, [camera?.id, mode, profile, playbackStart, playbackEnd, playing, startDelayMs]);

    return (
        <div className="relative w-full h-full bg-slate-950 flex items-center justify-center overflow-hidden">
            {streamMode === 'mjpeg' ? (
                <img
                    ref={imgRef}
                    alt={camera?.nombre || 'Cámara'}
                    className={`w-full h-full object-contain ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
                />
            ) : (
                <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    controls={mode === 'playback'}
                    className={`w-full h-full object-contain ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
                />
            )}

            {status === 'connecting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 bg-slate-950/80">
                    <Loader2 className="animate-spin text-indigo-400" size={24} />
                    <span className="text-[11px] font-medium">Conectando {mode === 'playback' ? 'grabación...' : 'en vivo...'}</span>
                </div>
            )}

            {status === 'idle' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-slate-500">
                    <VideoOff size={22} />
                    <span className="text-[11px] font-medium">Detenido (0 KB/s)</span>
                </div>
            )}

            {(status === 'error' || status === 'offline') && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-3 text-center bg-slate-950/90">
                    <WifiOff size={22} className={status === 'offline' ? 'text-amber-400' : 'text-rose-400'} />
                    <span className="text-[11px] font-semibold text-slate-200 leading-snug">
                        {errorMsg || 'Sin señal de video'}
                    </span>
                </div>
            )}
        </div>
    );
});

CctvVideoPlayer.displayName = 'CctvVideoPlayer';

export default CctvVideoPlayer;
