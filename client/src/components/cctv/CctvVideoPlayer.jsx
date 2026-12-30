import { useEffect, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react';
import axios from 'axios';
import { Loader2, VideoOff, WifiOff, RefreshCw, Volume2, VolumeX, Radio } from 'lucide-react';
import { formatDateTime } from '../../utils/dateUtils';
import { triggerFileDownload } from '../../utils/cctvDownload';
import CctvPlaybackControlsBar from './CctvPlaybackControlsBar';

const VIDEO_CODEC_CANDIDATES = [
    'avc1.640033',
    'avc1.640032',
    'avc1.64002A',
    'avc1.640029',
    'avc1.640028',
    'avc1.64001F',
    'avc1.4D002A',
    'avc1.4D0029',
    'avc1.4D0028',
    'avc1.4D001F',
    'avc1.42E028',
    'avc1.42E01F',
    'avc1.42E01E',
    'avc1.42001F',
    'hvc1.1.6.L153.B0',
    'hvc1.1.6.L150.B0',
    'hvc1.1.6.L120.B0'
];

const AUDIO_CODEC_CANDIDATES = [
    'mp4a.40.2',
    'mp4a.40.5',
    'opus',
    'flac'
];

const MAX_RECORD_BYTES = 80 * 1024 * 1024;
const CONNECT_TIMEOUT_MS = 15000;

function getMediaSourceCtor() {
    if (typeof window === 'undefined') return null;
    return window.MediaSource || window.ManagedMediaSource || null;
}

function detectSupportedCodecs(videoOnly = false) {
    const MediaSourceCtor = getMediaSourceCtor();
    if (!MediaSourceCtor) return '';
    const list = videoOnly
        ? VIDEO_CODEC_CANDIDATES
        : [...VIDEO_CODEC_CANDIDATES, ...AUDIO_CODEC_CANDIDATES];
    return list.filter((c) => {
        const isAudio = AUDIO_CODEC_CANDIDATES.includes(c);
        const mime = isAudio
            ? `audio/mp4; codecs="${c}"`
            : `video/mp4; codecs="${c}"`;
        try { return MediaSourceCtor.isTypeSupported(mime); } catch { return false; }
    }).join(',');
}

function mimeHasAudio(mimeType) {
    return /\b(mp4a|opus|flac|mp3|vorbis)\b/i.test(String(mimeType || ''));
}

function applyVideoPlaybackRate(video, rate) {
    if (!video) return rate;
    const numeric = Number(rate) || 1;
    try {
        video.playbackRate = numeric;
        return video.playbackRate;
    } catch {
        const fallback = numeric > 4 ? 4 : 1;
        try { video.playbackRate = fallback; } catch { /* ignore */ }
        return fallback;
    }
}

const CctvVideoPlayer = forwardRef(({
    camera,
    mode = 'live',
    profile = 'sub',
    playbackStart = null,
    playbackEnd = null,
    playing = true,
    startDelayMs = 0,
    forceMode = 'auto',
    videoContainerClassName = '',
    onStatusChange,
    onRecordingChange,
    onStreamModeChange
}, ref) => {
    const videoRef = useRef(null);
    const imgRef = useRef(null);
    const wsRef = useRef(null);
    const mediaSourceRef = useRef(null);
    const sourceBufferRef = useRef(null);
    const queueRef = useRef([]);
    const initSegmentRef = useRef(null);
    const initAppendedRef = useRef(false);
    const objectUrlRef = useRef(null);
    const mjpegUrlRef = useRef(null);
    const statusRef = useRef('idle');
    const hasFrameRef = useRef(false);
    const userPausedRef = useRef(false);
    const activeMimeRef = useRef('');
    const receivedChunksRef = useRef(0);
    const lastProgressAtRef = useRef(0);
    const lastTimeRef = useRef(0);
    const triedStallSkipRef = useRef(false);
    const recordingRef = useRef(false);
    const recordedChunksRef = useRef([]);
    const recordedBytesRef = useRef(0);
    const hasPlayedFirstChunkRef = useRef(false);
    const mseInitializedRef = useRef(false);
    const appendErrorCountRef = useRef(0);
    const onStatusChangeRef = useRef(onStatusChange);
    const onRecordingChangeRef = useRef(onRecordingChange);
    const onStreamModeChangeRef = useRef(onStreamModeChange);
    const playbackRateRef = useRef(1);

    onStatusChangeRef.current = onStatusChange;
    onRecordingChangeRef.current = onRecordingChange;
    onStreamModeChangeRef.current = onStreamModeChange;

    const [status, setStatus] = useState('idle');
    const [errorMsg, setErrorMsg] = useState('');
    const [streamMode, setStreamMode] = useState('mse');
    const [forceVideoOnly, setForceVideoOnly] = useState(false);
    const [forceMjpeg, setForceMjpeg] = useState(false);
    const [audioTranscode, setAudioTranscode] = useState(false);
    const [audioTranscodeAvailable, setAudioTranscodeAvailable] = useState(false);
    const [hasAudio, setHasAudio] = useState(false);
    const [muted, setMuted] = useState(true);
    const [volume, setVolume] = useState(1);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [retryKey, setRetryKey] = useState(0);

    const updateStatus = useCallback((next, msg = '') => {
        statusRef.current = next;
        setStatus(next);
        setErrorMsg(msg);
        if (onStatusChangeRef.current) onStatusChangeRef.current(next, msg);
    }, []);

    const resetRecording = useCallback(() => {
        const wasRecording = recordingRef.current;
        recordingRef.current = false;
        recordedChunksRef.current = [];
        recordedBytesRef.current = 0;
        if (wasRecording && onRecordingChangeRef.current) {
            onRecordingChangeRef.current(false);
        }
    }, []);

    const cleanup = useCallback(() => {
        resetRecording();
        initSegmentRef.current = null;
        initAppendedRef.current = false;
        hasFrameRef.current = false;
        userPausedRef.current = false;
        activeMimeRef.current = '';
        receivedChunksRef.current = 0;
        lastProgressAtRef.current = 0;
        lastTimeRef.current = 0;
        triedStallSkipRef.current = false;
        hasPlayedFirstChunkRef.current = false;
        mseInitializedRef.current = false;
        appendErrorCountRef.current = 0;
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
    }, [resetRecording]);

    // Reiniciar fallbacks al cambiar cámara, modo o forceMode
    useEffect(() => {
        setForceVideoOnly(false);
        setForceMjpeg(false);
        setAudioTranscode(false);
        setHasAudio(false);
    }, [camera?.id, mode, playbackStart, playbackEnd, forceMode]);

    // Aplicar volumen / silencio al elemento <video>
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.muted = muted;
        video.volume = volume;
    }, [muted, volume]);

    // Mantener playbackRate sincronizado incluso después de buffering
    useEffect(() => {
        playbackRateRef.current = playbackRate;
        const video = videoRef.current;
        if (!video || mode !== 'playback') return;
        applyVideoPlaybackRate(video, playbackRate);
    }, [playbackRate, mode]);

    const handleChangePlaybackRate = useCallback((rate) => {
        const video = videoRef.current;
        const applied = applyVideoPlaybackRate(video, rate);
        playbackRateRef.current = applied;
        setPlaybackRate(applied);
    }, []);

    const handleToggleMute = useCallback(() => {
        setMuted((prev) => {
            const next = !prev;
            if (!next && videoRef.current) {
                videoRef.current.muted = false;
                videoRef.current.volume = volume;
                videoRef.current.play().catch(() => {});
            }
            return next;
        });
    }, [volume]);

    const handleRetry = useCallback(() => {
        setForceMjpeg(false);
        setForceVideoOnly(false);
        setRetryKey((k) => k + 1);
    }, []);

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
        },
        setPlaybackRate: handleChangePlaybackRate,
        setMuted: (val) => setMuted(Boolean(val))
    }));

    useEffect(() => {
        if (!playing || !camera?.id || (mode === 'playback' && (!playbackStart || !playbackEnd))) {
            cleanup();
            updateStatus('idle');
            return undefined;
        }

        let cancelled = false;
        let delayTimer = null;
        let connectTimer = null;
        let watchdogInterval = null;
        const MediaSourceCtor = getMediaSourceCtor();
        const codecs = detectSupportedCodecs(forceVideoOnly);
        const useMse = forceMode !== 'mjpeg' && !forceMjpeg && Boolean(MediaSourceCtor && codecs);
        const chosenMode = useMse ? 'mse' : 'mjpeg';
        setStreamMode(chosenMode);
        if (onStreamModeChangeRef.current) onStreamModeChangeRef.current(chosenMode);
        setHasAudio(false);
        updateStatus('connecting');

        const clearConnectTimer = () => {
            if (connectTimer) {
                clearTimeout(connectTimer);
                connectTimer = null;
            }
        };

        const markFrameReady = () => {
            if (cancelled) return;
            hasFrameRef.current = true;
            clearConnectTimer();
            if (statusRef.current !== 'live') updateStatus('live');
        };

        const syncMediaPlayback = (allowJumpGap = false) => {
            const video = videoRef.current;
            if (!video) return;
            if (video.videoWidth > 0 && !hasFrameRef.current) {
                markFrameReady();
            }
            if (video.buffered.length === 0) return;
            try {
                const start = video.buffered.start(0);
                const end = video.buffered.end(video.buffered.length - 1);
                if (video.currentTime < start - 0.01) {
                    video.currentTime = mode === 'live' ? Math.max(start, end - 0.3) : start + 0.02;
                } else if (mode === 'live' && end - video.currentTime > 2.5) {
                    video.currentTime = Math.max(start, end - 0.35);
                } else if (allowJumpGap && video.buffered.length > 1 && video.readyState < 3) {
                    for (let i = 0; i < video.buffered.length; i++) {
                        const rStart = video.buffered.start(i);
                        const rEnd = video.buffered.end(i);
                        if (video.currentTime >= rStart && video.currentTime < rEnd - 0.15) {
                            break;
                        }
                        if (rStart > video.currentTime) {
                            video.currentTime = rStart + 0.02;
                            break;
                        }
                    }
                }
                if (!userPausedRef.current && video.paused) {
                    if (mode === 'playback') {
                        applyVideoPlaybackRate(video, playbackRateRef.current);
                    }
                    video.play().catch(() => {});
                }
            } catch { /* ignore */ }
        };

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
                    } else if (end - start > 360 && video.currentTime - start > 180) {
                        sb.remove(start, video.currentTime - 180);
                        return;
                    }
                }
                const nextChunk = queueRef.current.shift();
                sb.appendBuffer(nextChunk);
                initAppendedRef.current = true;
                appendErrorCountRef.current = 0;
                syncMediaPlayback(false);
                if (video && !hasPlayedFirstChunkRef.current) {
                    hasPlayedFirstChunkRef.current = true;
                    if (mode === 'playback') {
                        applyVideoPlaybackRate(video, playbackRateRef.current);
                    }
                    if (!userPausedRef.current) video.play().catch(() => {});
                }
            } catch (err) {
                if (err?.name === 'QuotaExceededError' && video && video.buffered.length > 0) {
                    try {
                        const start = video.buffered.start(0);
                        const removeEnd = Math.max(start + 1, video.currentTime - 5);
                        if (removeEnd > start) sb.remove(start, removeEnd);
                    } catch { /* ignore */ }
                    return;
                }
                appendErrorCountRef.current += 1;
                if (appendErrorCountRef.current >= 3 && !forceVideoOnly) {
                    setForceVideoOnly(true);
                    return;
                }
                queueRef.current = [];
            }
        };

        const initMseBuffer = (mimeType) => {
            if (mseInitializedRef.current) return;
            const video = videoRef.current;
            const Ctor = getMediaSourceCtor();
            if (!video || !Ctor) return;
            mseInitializedRef.current = true;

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
                if (!Ctor.isTypeSupported(mimeType)) {
                    if (!forceVideoOnly && mimeHasAudio(mimeType)) {
                        setForceVideoOnly(true);
                        return;
                    }
                    if (mode === 'live' && !forceMjpeg) {
                        setForceMjpeg(true);
                        return;
                    }
                    updateStatus('error', `Códec no compatible con este navegador: ${mimeType}`);
                    return;
                }
                try {
                    const sb = ms.addSourceBuffer(mimeType);
                    sb.mode = 'segments';
                    sourceBufferRef.current = sb;
                    sb.addEventListener('updateend', flushQueue);
                    sb.addEventListener('error', () => {
                        if (!cancelled && !forceVideoOnly && mimeHasAudio(mimeType)) {
                            setForceVideoOnly(true);
                        }
                    });
                    flushQueue();
                    if (mode === 'playback') {
                        applyVideoPlaybackRate(video, playbackRateRef.current);
                    }
                    video.play().catch(() => {});
                } catch (err) {
                    if (!forceVideoOnly && mimeHasAudio(mimeType)) {
                        setForceVideoOnly(true);
                        return;
                    }
                    updateStatus('error', `Códec no soportado: ${err.message}`);
                }
            }, { once: true });
        };

        const connect = async () => {
            if (cancelled) return;
            connectTimer = setTimeout(() => {
                if (cancelled || statusRef.current === 'live') return;
                if (chosenMode === 'mse' && mode === 'live' && !forceMjpeg) {
                    setForceMjpeg(true);
                    return;
                }
                updateStatus(
                    'error',
                    'Tiempo agotado esperando señal de video. Verifique que el conector local y go2rtc estén activos.'
                );
                if (wsRef.current) {
                    try { wsRef.current.close(); } catch { /* ignore */ }
                    wsRef.current = null;
                }
            }, CONNECT_TIMEOUT_MS);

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
                    clearConnectTimer();
                    updateStatus('offline', 'Conector local de esta sucursal fuera de línea');
                    return;
                }

                const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
                const wsUrl = `${proto}//${window.location.host}${data.wsPath}?token=${encodeURIComponent(data.token)}`;
                const ws = new WebSocket(wsUrl);
                ws.binaryType = 'arraybuffer';
                wsRef.current = ws;

                ws.onopen = () => {
                    ws.send(JSON.stringify({
                        type: 'init',
                        mode: chosenMode,
                        codecs,
                        videoOnly: forceVideoOnly,
                        audioTranscode
                    }));
                };

                ws.onmessage = (event) => {
                    if (cancelled) return;
                    if (typeof event.data === 'string') {
                        try {
                            const msg = JSON.parse(event.data);
                            if (msg.type === 'STREAM_CODEC') {
                                activeMimeRef.current = msg.mimeType || '';
                                const detectedAudio = typeof msg.hasAudio === 'boolean'
                                    ? msg.hasAudio
                                    : mimeHasAudio(msg.mimeType);
                                setHasAudio(detectedAudio);
                                if (typeof msg.audioTranscodeAvailable === 'boolean') {
                                    setAudioTranscodeAvailable(msg.audioTranscodeAvailable);
                                }
                                if (chosenMode === 'mse' && msg.mimeType && msg.mimeType !== 'image/jpeg') {
                                    initMseBuffer(msg.mimeType);
                                }
                                if (lastProgressAtRef.current === 0) {
                                    lastProgressAtRef.current = Date.now();
                                }
                            } else if (msg.type === 'STREAM_ERROR') {
                                clearConnectTimer();
                                if (
                                    mode === 'live' &&
                                    !forceMjpeg &&
                                    (msg.fallbackMjpeg || /forcibly closed|wsarecv|connection reset|cerró la conexión RTSP/i.test(msg.error || ''))
                                ) {
                                    setForceMjpeg(true);
                                    return;
                                }
                                updateStatus('error', msg.error || 'Error en transmisión');
                            } else if (msg.type === 'STREAM_ENDED') {
                                clearConnectTimer();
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
                    } else if (frameType === 0x01) {
                        receivedChunksRef.current += 1;
                        if (lastProgressAtRef.current === 0) {
                            lastProgressAtRef.current = Date.now();
                        }
                        const copy = payload.slice();
                        if (!initSegmentRef.current) {
                            initSegmentRef.current = copy;
                        } else if (recordingRef.current && recordedBytesRef.current + copy.byteLength <= MAX_RECORD_BYTES) {
                            recordedChunksRef.current.push(copy);
                            recordedBytesRef.current += copy.byteLength;
                        }
                        queueRef.current.push(copy);
                        if (mode === 'live' && queueRef.current.length > 60) {
                            const startIdx = initAppendedRef.current ? 0 : 1;
                            const dropCount = Math.max(0, queueRef.current.length - 20);
                            if (dropCount > 0) queueRef.current.splice(startIdx, dropCount);
                        }
                        flushQueue();
                    }
                };

                ws.onerror = () => {
                    clearConnectTimer();
                    if (!cancelled) updateStatus('error', 'Error de conexión de video');
                };
                ws.onclose = (evt) => {
                    clearConnectTimer();
                    if (!cancelled && evt.code !== 1000 && statusRef.current !== 'error' && statusRef.current !== 'offline') {
                        updateStatus('error', 'Conexión cerrada por el servidor');
                    }
                };
            } catch (err) {
                clearConnectTimer();
                if (!cancelled) {
                    updateStatus('error', err.response?.data?.message || 'No se pudo iniciar la cámara');
                }
            }
        };

        const handleVisibilityChange = () => {
            if (mode !== 'live' || document.visibilityState !== 'visible') return;
            syncMediaPlayback(true);
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        if (chosenMode === 'mse') {
            watchdogInterval = setInterval(() => {
                if (cancelled || userPausedRef.current) return;
                syncMediaPlayback(true);

                const video = videoRef.current;
                if (!video) return;

                if (Math.abs(video.currentTime - lastTimeRef.current) > 0.02) {
                    lastTimeRef.current = video.currentTime;
                    lastProgressAtRef.current = Date.now();
                    triedStallSkipRef.current = false;
                    return;
                }

                if (receivedChunksRef.current <= 2 || lastProgressAtRef.current === 0) return;
                const stalledMs = Date.now() - lastProgressAtRef.current;

                if (stalledMs >= 3500 && !forceVideoOnly && mimeHasAudio(activeMimeRef.current)) {
                    setForceVideoOnly(true);
                    return;
                }
                if (
                    stalledMs >= 5500 &&
                    forceVideoOnly &&
                    video.videoWidth === 0 &&
                    mode === 'live' &&
                    forceMode === 'auto' &&
                    !forceMjpeg
                ) {
                    setForceMjpeg(true);
                    return;
                }
                if (
                    stalledMs >= 3500 &&
                    mode === 'playback' &&
                    video.videoWidth > 0 &&
                    forceVideoOnly &&
                    !triedStallSkipRef.current &&
                    video.buffered.length > 0
                ) {
                    triedStallSkipRef.current = true;
                    lastProgressAtRef.current = Date.now();
                    try {
                        const end = video.buffered.end(video.buffered.length - 1);
                        video.currentTime = Math.min(end - 0.1, video.currentTime + 0.25);
                        video.play().catch(() => {});
                    } catch { /* ignore */ }
                }
            }, 500);
        }

        if (startDelayMs > 0) {
            delayTimer = setTimeout(connect, startDelayMs);
        } else {
            connect();
        }

        return () => {
            cancelled = true;
            clearConnectTimer();
            if (watchdogInterval) clearInterval(watchdogInterval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            if (delayTimer) clearTimeout(delayTimer);
            cleanup();
        };
    }, [camera?.id, mode, profile, playbackStart, playbackEnd, playing, startDelayMs, forceMode, forceVideoOnly, forceMjpeg, audioTranscode, retryKey, cleanup, resetRecording, updateStatus]);

    const handleVideoReady = () => {
        const video = videoRef.current;
        if (!video) return;
        if (video.videoWidth > 0) {
            hasFrameRef.current = true;
            if (statusRef.current !== 'live') updateStatus('live');
        }
        if (mode === 'playback') {
            applyVideoPlaybackRate(video, playbackRateRef.current);
        }
    };

    const handleVideoPlay = () => {
        userPausedRef.current = false;
        handleVideoReady();
    };

    const handleVideoPause = () => {
        const video = videoRef.current;
        if (mode === 'playback' && video && video.currentTime > 0.25 && !video.ended) {
            userPausedRef.current = true;
        }
    };

    const handleImgLoad = () => {
        const img = imgRef.current;
        if (img && img.naturalWidth > 0) {
            hasFrameRef.current = true;
            if (statusRef.current !== 'live') updateStatus('live');
        }
    };

    return (
        <div className={`w-full flex flex-col bg-slate-950 ${videoContainerClassName ? '' : 'h-full'}`}>
            <div className={`relative bg-slate-950 flex items-center justify-center overflow-hidden ${videoContainerClassName || 'flex-1 min-h-0 w-full'}`}>
                {streamMode === 'mjpeg' ? (
                    <img
                        ref={imgRef}
                        alt={camera?.nombre || 'Cámara'}
                        onLoad={handleImgLoad}
                        className={`w-full h-full object-contain ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
                    />
                ) : (
                    <video
                        ref={videoRef}
                        autoPlay
                        muted={muted}
                        playsInline
                        controls={mode === 'playback'}
                        onLoadedMetadata={handleVideoReady}
                        onLoadedData={handleVideoReady}
                        onCanPlay={handleVideoReady}
                        onPlaying={handleVideoReady}
                        onTimeUpdate={handleVideoReady}
                        onPlay={handleVideoPlay}
                        onPause={handleVideoPause}
                        className={`w-full h-full object-contain ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
                    />
                )}

                {/* Control compacto de audio flotante en modo vivo */}
                {mode === 'live' && streamMode === 'mse' && status === 'live' && (
                    <div className="absolute bottom-1.5 left-1.5 z-10 flex items-center gap-1">
                        <button
                            type="button"
                            onClick={handleToggleMute}
                            className={`px-1.5 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 backdrop-blur-xs border transition-colors ${
                                !muted && hasAudio
                                    ? 'bg-emerald-600/85 text-white border-emerald-400/60'
                                    : hasAudio
                                        ? 'bg-slate-900/75 text-slate-100 border-slate-600/70 hover:bg-slate-800/90'
                                        : 'bg-slate-900/65 text-slate-400 border-slate-700/60'
                            }`}
                            title={hasAudio ? (muted ? 'Activar audio' : 'Silenciar audio') : 'Sin audio compatible'}
                        >
                            {muted || !hasAudio ? <VolumeX size={11} /> : <Volume2 size={11} />}
                            {hasAudio && <span>{muted ? 'Silencio' : 'Audio'}</span>}
                        </button>
                        {!hasAudio && audioTranscodeAvailable && (
                            <button
                                type="button"
                                onClick={() => {
                                    setForceVideoOnly(false);
                                    setAudioTranscode((v) => !v);
                                }}
                                className={`px-1.5 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 backdrop-blur-xs border transition-colors ${
                                    audioTranscode
                                        ? 'bg-indigo-600/90 text-white border-indigo-400/60'
                                        : 'bg-slate-900/75 text-indigo-300 border-slate-600/70 hover:bg-slate-800'
                                }`}
                                title="Transcodificar audio G.711 (PCMA/PCMU) a AAC con ffmpeg"
                            >
                                <Radio size={10} />
                                <span>G.711</span>
                            </button>
                        )}
                    </div>
                )}

                {status === 'connecting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 bg-slate-950/80">
                        <Loader2 className="animate-spin text-indigo-400" size={24} />
                        <span className="text-[11px] font-medium">
                            Conectando {mode === 'playback' ? 'grabación...' : (forceMjpeg ? 'vista alternativa...' : 'en vivo...')}
                        </span>
                    </div>
                )}

                {status === 'idle' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-slate-500">
                        <VideoOff size={22} />
                        <span className="text-[11px] font-medium">Detenido (0 KB/s)</span>
                    </div>
                )}

                {(status === 'error' || status === 'offline') && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center bg-slate-950/90">
                        <WifiOff size={22} className={status === 'offline' ? 'text-amber-400' : 'text-rose-400'} />
                        <span className="text-[11px] font-semibold text-slate-200 leading-snug max-w-xs">
                            {errorMsg || 'Sin señal de video'}
                        </span>
                        <button
                            type="button"
                            onClick={handleRetry}
                            className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                        >
                            <RefreshCw size={11} />
                            <span>Reintentar</span>
                        </button>
                    </div>
                )}
            </div>

            {mode === 'playback' && (
                <div className="shrink-0">
                    <CctvPlaybackControlsBar
                        mode={mode}
                        status={status}
                        streamMode={streamMode}
                        playbackRate={playbackRate}
                        onChangePlaybackRate={handleChangePlaybackRate}
                        muted={muted}
                        onToggleMute={handleToggleMute}
                        hasAudio={hasAudio}
                        audioTranscodeAvailable={audioTranscodeAvailable}
                        audioTranscode={audioTranscode}
                        onToggleAudioTranscode={() => {
                            setForceVideoOnly(false);
                            setAudioTranscode((v) => !v);
                        }}
                        volume={volume}
                        onChangeVolume={setVolume}
                    />
                </div>
            )}
        </div>
    );
});

CctvVideoPlayer.displayName = 'CctvVideoPlayer';

export default CctvVideoPlayer;
