/**
 * ============================================================================
 * CONECTOR LOCAL DE CÁMARAS CCTV - GO2RTC (NOVASAAS SIPE WEB)
 * ============================================================================
 * Se ejecuta en una PC dentro de la red LAN de la sucursal con acceso a los
 * DVR/NVR Hikvision/Dahua/XMEye. Abre una conexión saliente WSS hacia
 * sys.sipesv.com sin abrir puertos en el router y retransmite fMP4/MSE
 * (o MJPEG en fallback) bajo demanda: 0 KB/s cuando nadie está viendo.
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');

const AGENT_VERSION = '1.2.3';
const DEFAULT_MSE_CODECS = 'avc1.640033,avc1.640032,avc1.64002A,avc1.640029,avc1.640028,avc1.64001F,avc1.4D002A,avc1.4D0029,avc1.4D0028,avc1.4D001F,avc1.42E028,avc1.42E01F,avc1.42E01E,avc1.42001F,hvc1.1.6.L153.B0,hvc1.1.6.L150.B0,hvc1.1.6.L120.B0,mp4a.40.2,mp4a.40.5,opus,flac';
const MSE_HANDSHAKE_TIMEOUT_MS = 15000;
const AUDIO_CODEC_REGEX = /^(mp4a|opus|flac|mp3|vorbis|ec-3|ac-3)/i;
const FRAME_TYPE_MSE = 0x01;
const FRAME_TYPE_JPEG = 0x02;
const FRAME_TYPE_CLIP = 0x03;
const SESSION_ID_BYTES = 36;
const MAX_BACKPRESSURE_BYTES = 4 * 1024 * 1024;
const MAX_CLIP_BYTES = 60 * 1024 * 1024;
const CLIP_CHUNK_BYTES = 64 * 1024;
const AUTO_UPDATE_INTERVAL_MS = 15 * 60 * 1000;

function log(msg) {
    const t = new Date().toLocaleTimeString('es-SV', { hour12: false });
    console.log(`[${t}] ${msg}`);
}

function loadConfig() {
    const defaults = {
        serverUrl: 'https://sys.sipesv.com',
        companyId: 1,
        branchId: 1,
        agentKey: '',
        go2rtcPort: 1984,
        autoUpdate: true
    };
    const candidates = [
        path.join(__dirname, 'config.json'),
        path.join(__dirname, 'config.json.txt'),
        path.join(process.cwd(), 'config.json')
    ];
    for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        try {
            const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
            const parsed = JSON.parse(raw);
            return { ...defaults, ...parsed, _configPath: file };
        } catch (err) {
            log(`[ADVERTENCIA] No se pudo leer ${path.basename(file)}: ${err.message}`);
        }
    }
    return defaults;
}

const config = loadConfig();
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--server' && args[i + 1]) config.serverUrl = args[++i];
    if (args[i] === '--company' && args[i + 1]) config.companyId = parseInt(args[++i], 10);
    if (args[i] === '--branch' && args[i + 1]) config.branchId = parseInt(args[++i], 10);
    if (args[i] === '--key' && args[i + 1]) config.agentKey = args[++i];
    if (args[i] === '--port' && args[i + 1]) config.go2rtcPort = parseInt(args[++i], 10);
}

const WSClass = typeof WebSocket !== 'undefined' ? WebSocket : (() => {
    try { return require('ws'); } catch { return null; }
})();

if (!WSClass) {
    console.error('[ERROR FATAL] WebSocket no disponible. Use Node.js v22+ o instale ws: npm install ws');
    process.exit(1);
}

if (!config.agentKey) {
    console.error('[ERROR FATAL] Falta agentKey en config.json. Descargue el paquete preconfigurado desde SIPE Web.');
    process.exit(1);
}

const serverUrl = String(config.serverUrl || 'https://sys.sipesv.com').replace(/\/+$/, '');
const wsBase = serverUrl.replace(/^http/i, 'ws');
const go2rtcPort = Number(config.go2rtcPort) || 1984;

let cloudWs = null;
let go2rtcProc = null;
let go2rtcVersion = '';
let shuttingDown = false;
let reconnectDelayMs = 3000;
let reconnectTimer = null;
let pingTimer = null;
const activeStreams = new Map();
const activeClips = new Map();

function buildBinaryFrame(typeByte, sessionId, payloadBuf) {
    const header = Buffer.alloc(1 + SESSION_ID_BYTES);
    header.writeUInt8(typeByte, 0);
    header.write(String(sessionId).slice(0, SESSION_ID_BYTES).padEnd(SESSION_ID_BYTES, '\0'), 1, SESSION_ID_BYTES, 'ascii');
    return Buffer.concat([header, Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf)]);
}

function sendJson(obj) {
    if (cloudWs && cloudWs.readyState === 1) {
        try { cloudWs.send(JSON.stringify(obj)); } catch { /* ignore */ }
    }
}

function escapeXml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function unescapeXml(str) {
    return String(str || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

let ffmpegAvailable = null;

function checkFfmpegAvailable() {
    if (ffmpegAvailable !== null) return Promise.resolve(ffmpegAvailable);
    return new Promise((resolve) => {
        try {
            const p = spawn('ffmpeg', ['-version'], { windowsHide: true, stdio: 'ignore' });
            const timer = setTimeout(() => {
                try { p.kill(); } catch { /* ignore */ }
                ffmpegAvailable = false;
                resolve(false);
            }, 3000);
            p.on('error', () => {
                clearTimeout(timer);
                ffmpegAvailable = false;
                resolve(false);
            });
            p.on('exit', (code) => {
                clearTimeout(timer);
                ffmpegAvailable = code === 0;
                if (ffmpegAvailable) log('[Audio] ffmpeg detectado: transcodificación AAC para cámaras G.711 habilitada.');
                resolve(ffmpegAvailable);
            });
        } catch {
            ffmpegAvailable = false;
            resolve(false);
        }
    });
}

function filterVideoOnlyCodecs(codecsStr) {
    return String(codecsStr || DEFAULT_MSE_CODECS)
        .split(',')
        .map(c => c.trim())
        .filter(c => c && !AUDIO_CODEC_REGEX.test(c))
        .join(',');
}

function mimeHasAudio(mimeType) {
    return /\b(mp4a|opus|flac|mp3|vorbis)\b/i.test(String(mimeType || ''));
}

function stopStream(sessionId) {
    const entry = activeStreams.get(sessionId);
    if (!entry) return;
    activeStreams.delete(sessionId);
    if (entry.pollTimer) clearInterval(entry.pollTimer);
    if (entry.handshakeTimer) clearTimeout(entry.handshakeTimer);
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    if (entry.localWs) {
        try { entry.localWs.close(); } catch { /* ignore */ }
    }
}

function stopAllStreams() {
    for (const sid of Array.from(activeStreams.keys())) {
        stopStream(sid);
    }
}

function stopClip(clipId) {
    const entry = activeClips.get(clipId);
    if (!entry) return;
    entry.cancelled = true;
    activeClips.delete(clipId);
    if (entry.req) {
        try { entry.req.destroy(); } catch { /* ignore */ }
    }
    if (entry.timer) clearTimeout(entry.timer);
}

function stopAllClips() {
    for (const cid of Array.from(activeClips.keys())) {
        stopClip(cid);
    }
}

function fetchLocalBuffer(urlStr, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
        const mod = urlStr.startsWith('https') ? https : http;
        const req = mod.get(urlStr, { timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ buffer: Buffer.concat(chunks), contentType: res.headers['content-type'] || '' });
                } else {
                    reject(new Error(`HTTP ${res.statusCode}`));
                }
            });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Tiempo agotado')); });
        req.on('error', reject);
    });
}

function appendBackchannelZero(rtspUrl) {
    const raw = String(rtspUrl || '').trim();
    if (!/^rtsp:\/\//i.test(raw)) return raw;
    if (/#backchannel=/i.test(raw)) return raw;
    return `${raw}#backchannel=0`;
}

function sanitizeRtspError(raw) {
    const clean = String(raw || '').replace(/rtsp:\/\/[^@\s]+@/gi, 'rtsp://***@').replace(/dvrip:\/\/[^@\s]+@/gi, 'dvrip://***@');
    if (/401|unauthorized|auth/i.test(clean)) return 'Credenciales incorrectas del grabador DVR (HTTP/RTSP 401)';
    if (/timeout|timed out|deadline/i.test(clean)) return 'El grabador DVR no respondió (tiempo agotado)';
    if (/404|not found|stream not found/i.test(clean)) return 'Canal o ruta RTSP no encontrada en el DVR (404)';
    if (/forcibly closed|wsarecv|broken pipe|connection reset|refused|EOF/i.test(clean)) {
        return 'El grabador DVR cerró la conexión RTSP (límite de sesiones simultáneas, canal sin señal o backchannel no soportado).';
    }
    return clean.slice(0, 220) || 'Error en stream go2rtc';
}

function startStreamMse(sessionId, rtspUrl, codecs, opts = {}) {
    const useVideoOnly = Boolean(opts.videoOnly);
    const useAudioTranscode = Boolean(opts.audioTranscode) && !useVideoOnly && Boolean(ffmpegAvailable);
    const requestedCodecs = useVideoOnly
        ? filterVideoOnlyCodecs(codecs)
        : (codecs || DEFAULT_MSE_CODECS);
    const safeRtspUrl = appendBackchannelZero(rtspUrl);
    const effectiveSrc = useAudioTranscode && /^rtsp:\/\//i.test(rtspUrl)
        ? `ffmpeg:${safeRtspUrl}#video=copy#audio=aac`
        : safeRtspUrl;
    const targetUrl = `ws://127.0.0.1:${go2rtcPort}/api/ws?src=${encodeURIComponent(effectiveSrc)}`;
    let localWs;
    try {
        localWs = new WSClass(targetUrl);
        if ('binaryType' in localWs) localWs.binaryType = 'arraybuffer';
    } catch (err) {
        sendJson({ type: 'STREAM_ERROR', sessionId, error: `Error abriendo go2rtc: ${err.message}` });
        return;
    }

    let gotCodec = false;
    const handshakeTimer = setTimeout(() => {
        if (!activeStreams.has(sessionId) || gotCodec) return;
        log(`[go2rtc] Tiempo agotado esperando respuesta de stream (${sessionId.slice(0, 8)})`);
        sendJson({
            type: 'STREAM_ERROR',
            sessionId,
            error: 'El grabador DVR no respondió con video en 15s (verifique IP, puerto RTSP, usuario/clave o que go2rtc esté activo).'
        });
        stopStream(sessionId);
    }, MSE_HANDSHAKE_TIMEOUT_MS);

    const entry = { localWs, mode: 'mse', startedAt: Date.now(), handshakeTimer };
    activeStreams.set(sessionId, entry);

    const onOpen = () => {
        try {
            localWs.send(JSON.stringify({
                type: 'mse',
                value: requestedCodecs || DEFAULT_MSE_CODECS
            }));
        } catch (err) {
            sendJson({ type: 'STREAM_ERROR', sessionId, error: sanitizeRtspError(err.message) });
            stopStream(sessionId);
        }
    };

    const onMessage = (evt) => {
        if (!activeStreams.has(sessionId)) return;
        const data = evt && evt.data !== undefined ? evt.data : evt;
        if (typeof data === 'string') {
            try {
                const msg = JSON.parse(data);
                if (msg.type === 'mse' && msg.value) {
                    gotCodec = true;
                    if (entry.handshakeTimer) {
                        clearTimeout(entry.handshakeTimer);
                        entry.handshakeTimer = null;
                    }
                    sendJson({
                        type: 'STREAM_CODEC',
                        sessionId,
                        mimeType: msg.value,
                        hasAudio: mimeHasAudio(msg.value),
                        audioFallback: Boolean(opts.isAudioFallback),
                        audioTranscodeAvailable: Boolean(ffmpegAvailable)
                    });
                } else if (msg.type === 'error') {
                    const errRaw = String(msg.value || '');
                    const isCodecErr = /codecs?\s*not\s*matched|unsupported.*codec|audio/i.test(errRaw);
                    if (isCodecErr && !useVideoOnly) {
                        log(`[go2rtc] Reintentando solo video tras error de códec (${sessionId.slice(0, 8)}): ${errRaw}`);
                        stopStream(sessionId);
                        startStreamMse(sessionId, rtspUrl, codecs, { videoOnly: true, isAudioFallback: true });
                        return;
                    }
                    const isResetErr = /forcibly closed|wsarecv|connection reset|broken pipe|EOF/i.test(errRaw);
                    if (isResetErr) {
                        if (!opts.retriedReset) {
                            log(`[go2rtc] Conexión reiniciada por el DVR, reintentando en 700ms (${sessionId.slice(0, 8)})...`);
                            stopStream(sessionId);
                            const retryTimer = setTimeout(() => {
                                const cur = activeStreams.get(sessionId);
                                if (!cur || cur.retryTimer !== retryTimer) return;
                                activeStreams.delete(sessionId);
                                startStreamMse(sessionId, rtspUrl, codecs, { ...opts, retriedReset: true, videoOnly: true });
                            }, 700);
                            activeStreams.set(sessionId, { retryTimer, mode: 'mse', startedAt: Date.now() });
                            return;
                        }
                        const readableReset = sanitizeRtspError(errRaw);
                        log(`[go2rtc] Stream error tras reintento (${sessionId.slice(0, 8)}): ${readableReset}`);
                        sendJson({ type: 'STREAM_ERROR', sessionId, error: readableReset, fallbackMjpeg: true });
                        stopStream(sessionId);
                        return;
                    }
                    const readable = sanitizeRtspError(msg.value);
                    log(`[go2rtc] Stream error (${sessionId.slice(0, 8)}): ${readable}`);
                    sendJson({ type: 'STREAM_ERROR', sessionId, error: readable });
                    stopStream(sessionId);
                }
            } catch { /* ignore */ }
            return;
        }
        if (!gotCodec) {
            gotCodec = true;
            if (entry.handshakeTimer) {
                clearTimeout(entry.handshakeTimer);
                entry.handshakeTimer = null;
            }
        }
        if (!cloudWs || cloudWs.readyState !== 1) return;
        if (typeof cloudWs.bufferedAmount === 'number' && cloudWs.bufferedAmount > MAX_BACKPRESSURE_BYTES) {
            return;
        }
        const buf = data instanceof ArrayBuffer ? Buffer.from(data) : Buffer.from(data);
        if (buf.length > 0) {
            try { cloudWs.send(buildBinaryFrame(FRAME_TYPE_MSE, sessionId, buf)); } catch { /* ignore */ }
        }
    };

    const onClose = () => {
        if (entry.handshakeTimer) {
            clearTimeout(entry.handshakeTimer);
            entry.handshakeTimer = null;
        }
        if (activeStreams.has(sessionId)) {
            activeStreams.delete(sessionId);
            sendJson({ type: 'STREAM_ENDED', sessionId });
        }
    };

    const onError = (err) => {
        const readable = sanitizeRtspError(err?.message || 'Falla de conexión local con go2rtc');
        sendJson({ type: 'STREAM_ERROR', sessionId, error: readable });
        stopStream(sessionId);
    };

    if (typeof localWs.addEventListener === 'function') {
        localWs.addEventListener('open', onOpen);
        localWs.addEventListener('message', onMessage);
        localWs.addEventListener('close', onClose);
        localWs.addEventListener('error', onError);
    } else {
        localWs.on('open', onOpen);
        localWs.on('message', onMessage);
        localWs.on('close', onClose);
        localWs.on('error', onError);
    }
}

function isJpegBuffer(buf) {
    return Buffer.isBuffer(buf) && buf.length > 500 && buf[0] === 0xff && buf[1] === 0xd8;
}

async function fetchCameraSnapshotBuffer({ marca, ip, httpPort = 80, user = 'admin', password = '', channel = 1, profile = 'sub', rtspUrl }) {
    const brand = String(marca || 'hikvision').toLowerCase();
    if (ip && (brand === 'hikvision' || brand === 'epcom' || brand === 'hilook')) {
        const ch = Math.max(1, Number(channel) || 1);
        const streamSuffix = profile === 'main' ? '01' : '02';
        try {
            const res = await isapiBinaryRequest({
                ip,
                httpPort: Number(httpPort) || 80,
                uri: `/ISAPI/Streaming/channels/${ch}${streamSuffix}/picture`,
                user,
                password,
                timeoutMs: 6000
            });
            if (res.status >= 200 && res.status < 300 && isJpegBuffer(res.buffer)) {
                return { buffer: res.buffer, contentType: 'image/jpeg', source: 'isapi' };
            }
            if (res.status === 401) {
                throw new Error('Credenciales incorrectas del grabador DVR (ISAPI 401)');
            }
        } catch (err) {
            if (/401/.test(err.message)) throw err;
            // Fallback a go2rtc
        }
    }
    if (rtspUrl) {
        const out = await fetchLocalBuffer(
            `http://127.0.0.1:${go2rtcPort}/api/frame.jpeg?src=${encodeURIComponent(rtspUrl)}`,
            8000
        );
        if (isJpegBuffer(out.buffer)) {
            return { buffer: out.buffer, contentType: 'image/jpeg', source: 'go2rtc' };
        }
    }
    throw new Error('No se obtuvo imagen válida del canal');
}

function startStreamMjpeg(sessionId, msg) {
    let inFlight = false;
    let consecutiveErrors = 0;
    const poll = async () => {
        if (!activeStreams.has(sessionId) || inFlight) return;
        if (!cloudWs || cloudWs.readyState !== 1) return;
        if (typeof cloudWs.bufferedAmount === 'number' && cloudWs.bufferedAmount > MAX_BACKPRESSURE_BYTES) return;
        inFlight = true;
        try {
            const { buffer } = await fetchCameraSnapshotBuffer(msg);
            consecutiveErrors = 0;
            if (activeStreams.has(sessionId) && buffer.length > 0) {
                cloudWs.send(buildBinaryFrame(FRAME_TYPE_JPEG, sessionId, buffer));
            }
        } catch (err) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 5) {
                sendJson({ type: 'STREAM_ERROR', sessionId, error: sanitizeRtspError(err.message) });
                stopStream(sessionId);
            }
        } finally {
            inFlight = false;
        }
    };

    const pollTimer = setInterval(poll, 500);
    activeStreams.set(sessionId, { pollTimer, mode: 'mjpeg', startedAt: Date.now() });
    sendJson({ type: 'STREAM_CODEC', sessionId, mimeType: 'image/jpeg' });
    poll();
}

function probeTcp(host, port, timeoutMs = 4000) {
    return new Promise((resolve) => {
        const started = Date.now();
        const sock = new net.Socket();
        let done = false;
        const finish = (ok, error = null) => {
            if (done) return;
            done = true;
            try { sock.destroy(); } catch { /* ignore */ }
            resolve({ ok, ms: Date.now() - started, error });
        };
        sock.setTimeout(timeoutMs);
        sock.on('connect', () => finish(true, null));
        sock.on('timeout', () => finish(false, `Tiempo agotado (${timeoutMs}ms) conectando a ${host}:${port}`));
        sock.on('error', (err) => finish(false, err.message));
        sock.connect(Number(port) || 554, host);
    });
}

function parseDigestChallenge(header) {
    const out = {};
    const str = String(header || '').replace(/^Digest\s+/i, '');
    const regex = /(\w+)=(?:"([^"]*)"|([^\s,]+))/g;
    let m;
    while ((m = regex.exec(str)) !== null) {
        out[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
    }
    return out;
}

function hashAlgo(algName, value) {
    const normalized = String(algName || 'MD5').toUpperCase().includes('SHA-256') ? 'sha256' : 'md5';
    return crypto.createHash(normalized).update(value).digest('hex');
}

function buildDigestAuthHeader(challenge, method, uri, user, password) {
    const realm = challenge.realm || '';
    const nonce = challenge.nonce || '';
    const algorithm = challenge.algorithm || 'MD5';
    const qop = (challenge.qop || '').split(',').map(s => s.trim()).find(s => s === 'auth') || '';
    const cnonce = crypto.randomBytes(8).toString('hex');
    const nc = '00000001';
    const ha1 = hashAlgo(algorithm, `${user}:${realm}:${password}`);
    const ha2 = hashAlgo(algorithm, `${method}:${uri}`);
    const response = qop
        ? hashAlgo(algorithm, `${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
        : hashAlgo(algorithm, `${ha1}:${nonce}:${ha2}`);
    let hdr = `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
    if (qop) hdr += `, qop=${qop}, nc=${nc}, cnonce="${cnonce}"`;
    if (challenge.opaque) hdr += `, opaque="${challenge.opaque}"`;
    return hdr;
}

function rawHttpRequest(options, body = null, streamMode = false) {
    return new Promise((resolve, reject) => {
        const req = http.request(options, (res) => {
            if (streamMode) {
                return resolve({ status: res.statusCode, headers: res.headers, res, req });
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8')
            }));
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Tiempo agotado en ISAPI')); });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

async function isapiRequest({
    ip,
    httpPort = 80,
    method = 'POST',
    uri,
    user = 'admin',
    password = '',
    body = null,
    contentType = 'application/xml',
    timeoutMs = 12000,
    streamMode = false
}) {
    const baseHeaders = {};
    if (body !== null && body !== undefined) {
        baseHeaders['Content-Type'] = contentType;
        baseHeaders['Content-Length'] = Buffer.byteLength(body);
    }
    const baseOpts = {
        hostname: ip,
        port: Number(httpPort) || 80,
        path: uri,
        method,
        timeout: timeoutMs,
        headers: baseHeaders
    };

    let first = await rawHttpRequest(baseOpts, body, streamMode);
    if (first.status !== 401 || !first.headers['www-authenticate']) {
        return first;
    }

    const wwwAuth = String(first.headers['www-authenticate']);
    if (streamMode && first.res) {
        try { first.res.resume(); } catch { /* ignore */ }
    }

    if (/^Digest\s+/i.test(wwwAuth)) {
        const challenge = parseDigestChallenge(wwwAuth);
        const authHeader = buildDigestAuthHeader(challenge, method, uri, user || 'admin', password || '');
        return rawHttpRequest({ ...baseOpts, headers: { ...baseHeaders, Authorization: authHeader } }, body, streamMode);
    }
    if (/^Basic\s+/i.test(wwwAuth)) {
        const basic = Buffer.from(`${user || 'admin'}:${password || ''}`).toString('base64');
        return rawHttpRequest({ ...baseOpts, headers: { ...baseHeaders, Authorization: `Basic ${basic}` } }, body, streamMode);
    }
    return first;
}

function rawHttpBinaryRequest(options) {
    return new Promise((resolve, reject) => {
        const req = http.request(options, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({
                status: res.statusCode,
                headers: res.headers,
                buffer: Buffer.concat(chunks)
            }));
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Tiempo agotado en ISAPI')); });
        req.on('error', reject);
        req.end();
    });
}

async function isapiBinaryRequest({ ip, httpPort = 80, uri, user = 'admin', password = '', timeoutMs = 6000 }) {
    const baseOpts = { hostname: ip, port: Number(httpPort) || 80, path: uri, method: 'GET', timeout: timeoutMs, headers: {} };
    const first = await rawHttpBinaryRequest(baseOpts);
    if (first.status !== 401 || !first.headers['www-authenticate']) return first;
    const wwwAuth = String(first.headers['www-authenticate']);
    if (/^Digest\s+/i.test(wwwAuth)) {
        const challenge = parseDigestChallenge(wwwAuth);
        const authHeader = buildDigestAuthHeader(challenge, 'GET', uri, user || 'admin', password || '');
        return rawHttpBinaryRequest({ ...baseOpts, headers: { Authorization: authHeader } });
    }
    if (/^Basic\s+/i.test(wwwAuth)) {
        const basic = Buffer.from(`${user || 'admin'}:${password || ''}`).toString('base64');
        return rawHttpBinaryRequest({ ...baseOpts, headers: { Authorization: `Basic ${basic}` } });
    }
    return first;
}

async function checkBranchCamerasHealth(devices = []) {
    const results = [];
    for (const dev of Array.isArray(devices) ? devices : []) {
        const tcp = await probeTcp(dev.ip, dev.puerto_rtsp || 554, 3500);
        const channelMap = {};
        const chList = Array.isArray(dev.channels) ? dev.channels : [];
        if (!tcp.ok) {
            for (const ch of chList) {
                channelMap[ch] = { status: 'offline', reason: tcp.error || 'Grabador inaccesible en red local' };
            }
            results.push({ deviceId: dev.id, ok: false, ms: tcp.ms, error: tcp.error, channels: channelMap });
            continue;
        }

        const brand = String(dev.marca || 'hikvision').toLowerCase();
        let parsedAny = false;
        if (brand === 'hikvision' || brand === 'epcom' || brand === 'hilook') {
            try {
                const proxyRes = await isapiRequest({
                    ip: dev.ip, httpPort: dev.puerto_http || 80, method: 'GET',
                    uri: '/ISAPI/ContentMgmt/InputProxy/channels/status',
                    user: dev.usuario, password: dev.password, timeoutMs: 6000
                });
                if (proxyRes.status >= 200 && proxyRes.status < 300) {
                    const blockRe = /<InputProxyChannelStatus>([\s\S]*?)<\/InputProxyChannelStatus>/gi;
                    let m;
                    while ((m = blockRe.exec(proxyRes.body)) !== null) {
                        const idM = m[1].match(/<id>(\d+)<\/id>/i);
                        const onM = m[1].match(/<online>([^<]+)<\/online>/i);
                        if (idM && onM) {
                            const chNum = Number(idM[1]);
                            const online = onM[1].trim().toLowerCase() === 'true';
                            channelMap[chNum] = { status: online ? 'online' : 'offline', reason: online ? null : 'Cámara IP/PoE desconectada' };
                            parsedAny = true;
                        }
                    }
                }
            } catch { /* ignore */ }

            try {
                const analogRes = await isapiRequest({
                    ip: dev.ip, httpPort: dev.puerto_http || 80, method: 'GET',
                    uri: '/ISAPI/System/Video/inputs/channels',
                    user: dev.usuario, password: dev.password, timeoutMs: 6000
                });
                if (analogRes.status >= 200 && analogRes.status < 300) {
                    const blockRe = /<VideoInputChannel>([\s\S]*?)<\/VideoInputChannel>/gi;
                    let m;
                    while ((m = blockRe.exec(analogRes.body)) !== null) {
                        const idM = m[1].match(/<id>(\d+)<\/id>/i);
                        if (!idM) continue;
                        const chNum = Number(idM[1]);
                        if (channelMap[chNum]) continue;
                        const enabledM = m[1].match(/<videoInputEnabled>([^<]+)<\/videoInputEnabled>/i);
                        const resM = m[1].match(/<resDesc>([^<]+)<\/resDesc>/i);
                        const enabled = !enabledM || enabledM[1].trim().toLowerCase() === 'true';
                        const noVideo = Boolean(resM && /no\s*video/i.test(resM[1]));
                        if (!enabled || noVideo) {
                            channelMap[chNum] = { status: 'offline', reason: noVideo ? 'Sin señal de video (NO VIDEO)' : 'Entrada de video deshabilitada' };
                        } else {
                            channelMap[chNum] = { status: 'online', reason: null };
                        }
                        parsedAny = true;
                    }
                }
            } catch { /* ignore */ }
        }

        for (const ch of chList) {
            if (!channelMap[ch]) {
                channelMap[ch] = { status: parsedAny ? 'unknown' : 'online', reason: null };
            }
        }
        results.push({ deviceId: dev.id, ok: true, ms: tcp.ms, error: null, channels: channelMap });
    }
    return { checkedAt: new Date().toISOString(), devices: results };
}

async function runIsapiSearchPage({ ip, httpPort, user, password, trackId, startIso, endIso, position = 0, maxResults = 100 }) {
    const formatIsapi = (iso) => String(iso).replace(/Z$/i, '').slice(0, 19) + 'Z';
    const searchId = crypto.randomUUID().toUpperCase();
    const xmlBody =
        `<?xml version="1.0" encoding="UTF-8"?>` +
        `<CMSearchDescription><searchID>${searchId}</searchID>` +
        `<trackIDList><trackID>${trackId}</trackID></trackIDList>` +
        `<timeSpanList><timeSpan><startTime>${formatIsapi(startIso)}</startTime><endTime>${formatIsapi(endIso)}</endTime></timeSpan></timeSpanList>` +
        `<maxResults>${maxResults}</maxResults><searchResultPostion>${position}</searchResultPostion>` +
        `<metadataList><metadataDescriptor>//recordType.meta.std-cgi.com</metadataDescriptor></metadataList>` +
        `</CMSearchDescription>`;

    const res = await isapiRequest({
        ip, httpPort, method: 'POST', uri: '/ISAPI/ContentMgmt/search',
        user, password, body: xmlBody, timeoutMs: 12000
    });
    if (res.status < 200 || res.status >= 300) {
        return { ok: false, status: res.status, items: [], hasMore: false };
    }

    const items = [];
    const itemRegex = /<searchMatchItem>([\s\S]*?)<\/searchMatchItem>/gi;
    let match;
    while ((match = itemRegex.exec(res.body)) !== null) {
        const block = match[1];
        const sMatch = block.match(/<startTime>([^<]+)<\/startTime>/i);
        const eMatch = block.match(/<endTime>([^<]+)<\/endTime>/i);
        const uMatch = block.match(/<playbackURI>([^<]+)<\/playbackURI>/i);
        if (sMatch && eMatch) {
            items.push({
                startTime: sMatch[1].trim(),
                endTime: eMatch[1].trim(),
                playbackURI: uMatch && uMatch[1] ? unescapeXml(uMatch[1].trim()) : null
            });
        }
    }
    const statusMatch = res.body.match(/<responseStatusStrg>([^<]+)<\/responseStatusStrg>/i);
    const hasMore = Boolean(statusMatch && statusMatch[1].trim().toUpperCase() === 'MORE');
    return { ok: true, status: res.status, items, hasMore };
}

async function searchHikvisionRecordings({ ip, httpPort = 80, user, password, channel, startIso, endIso }, includeUri = false) {
    const trackId = `${Number(channel) || 1}01`;
    const allItems = [];
    let position = 0;
    let page = 0;

    while (page < 2 && allItems.length < 200) {
        const res = await runIsapiSearchPage({
            ip, httpPort, user, password, trackId, startIso, endIso, position, maxResults: 100
        });
        if (!res.ok) {
            if (page === 0) {
                return {
                    supported: false,
                    segments: [],
                    hint: `El DVR respondió HTTP ${res.status} en búsqueda ISAPI. Puede reproducir directamente por rango de fecha y hora.`
                };
            }
            break;
        }
        allItems.push(...res.items);
        if (!res.hasMore || res.items.length === 0) break;
        position += res.items.length;
        page += 1;
    }

    const segments = allItems.slice(0, 200).map((item) => (
        includeUri
            ? item
            : { startTime: item.startTime, endTime: item.endTime, hasUri: Boolean(item.playbackURI) }
    ));
    return { supported: true, segments };
}

async function getHikvisionRecordingDays({ ip, httpPort = 80, user, password, channel, year, month }) {
    const y = Number(year);
    const m = Number(month);
    const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const trackId = `${Number(channel) || 1}01`;

    // Intento 1: endpoint nativo rápido Hikvision dailyDistribution
    try {
        const xmlBody =
            `<?xml version="1.0" encoding="UTF-8"?>` +
            `<trackDailyParam><year>${y}</year><monthOfYear>${m}</monthOfYear></trackDailyParam>`;
        const res = await isapiRequest({
            ip,
            httpPort,
            method: 'POST',
            uri: `/ISAPI/ContentMgmt/record/tracks/${trackId}/dailyDistribution`,
            user,
            password,
            body: xmlBody,
            timeoutMs: 12000
        });
        if (res.status >= 200 && res.status < 300 && /<day>/i.test(res.body)) {
            const daysSet = new Set();
            const dayRegex = /<day>([\s\S]*?)<\/day>/gi;
            let match;
            while ((match = dayRegex.exec(res.body)) !== null) {
                const block = match[1];
                const dMatch = block.match(/<dayOfMonth>(\d+)<\/dayOfMonth>/i);
                const rMatch = block.match(/<record>([^<]+)<\/record>/i);
                if (dMatch && rMatch && rMatch[1].trim().toLowerCase() === 'true') {
                    const dayNum = Number(dMatch[1]);
                    if (dayNum >= 1 && dayNum <= totalDays) daysSet.add(dayNum);
                }
            }
            return {
                supported: true,
                year: y,
                month: m,
                totalDays,
                daysWithRecording: Array.from(daysSet).sort((a, b) => a - b),
                method: 'dailyDistribution'
            };
        }
    } catch {
        // Continúa con fallback de búsqueda semanal
    }

    // Intento 2: fallback para firmwares Hikvision antiguos sin dailyDistribution
    try {
        const daysSet = new Set();
        const ranges = [
            [1, Math.min(7, totalDays)],
            [8, Math.min(15, totalDays)],
            [16, Math.min(23, totalDays)],
            [24, totalDays]
        ].filter(([s, e]) => s <= totalDays && s <= e);

        let anyOk = false;
        for (const [startDay, endDay] of ranges) {
            const sIso = `${y}-${pad2(m)}-${pad2(startDay)}T00:00:00`;
            const eIso = `${y}-${pad2(m)}-${pad2(endDay)}T23:59:59`;
            const pageRes = await runIsapiSearchPage({
                ip, httpPort, user, password, trackId, startIso: sIso, endIso: eIso, position: 0, maxResults: 100
            });
            if (!pageRes.ok) continue;
            anyOk = true;
            for (const item of pageRes.items) {
                const sDate = String(item.startTime).slice(0, 10);
                const eDate = String(item.endTime).slice(0, 10);
                const prefix = `${y}-${pad2(m)}-`;
                if (sDate.startsWith(prefix)) {
                    const dNum = Number(sDate.slice(8, 10));
                    if (dNum >= 1 && dNum <= totalDays) daysSet.add(dNum);
                }
                if (eDate.startsWith(prefix)) {
                    const dNum = Number(eDate.slice(8, 10));
                    if (dNum >= 1 && dNum <= totalDays) daysSet.add(dNum);
                }
            }
        }
        if (anyOk) {
            return {
                supported: true,
                year: y,
                month: m,
                totalDays,
                daysWithRecording: Array.from(daysSet).sort((a, b) => a - b),
                method: 'search'
            };
        }
    } catch (err) {
        return {
            supported: false,
            year: y,
            month: m,
            totalDays,
            daysWithRecording: [],
            hint: `No se pudo consultar calendario ISAPI (${err.message}).`
        };
    }

    return {
        supported: false,
        year: y,
        month: m,
        totalDays,
        daysWithRecording: [],
        hint: 'El grabador no respondió al calendario de grabaciones ISAPI. Aún puede seleccionar fecha y hora directamente.'
    };
}

function sendChunkedBinary(clipId, buf, entry) {
    let offset = 0;
    while (offset < buf.length && !entry.cancelled) {
        if (!cloudWs || cloudWs.readyState !== 1) return false;
        if (entry.bytesSent >= MAX_CLIP_BYTES) return false;
        const end = Math.min(offset + CLIP_CHUNK_BYTES, buf.length);
        const remaining = MAX_CLIP_BYTES - entry.bytesSent;
        const sliceEnd = Math.min(end, offset + remaining);
        const chunk = buf.subarray(offset, sliceEnd);
        if (chunk.length > 0) {
            cloudWs.send(buildBinaryFrame(FRAME_TYPE_CLIP, clipId, chunk));
            entry.bytesSent += chunk.length;
        }
        offset = sliceEnd;
    }
    return true;
}

function streamResponseToCloud(clipId, res, req, entry) {
    return new Promise((resolve) => {
        entry.req = req;
        let finished = false;
        const finish = (ok, errMsg = null) => {
            if (finished) return;
            finished = true;
            resolve({ ok, bytesSent: entry.bytesSent, error: errMsg });
        };

        res.on('data', (chunk) => {
            if (entry.cancelled) {
                try { req.destroy(); } catch { /* ignore */ }
                return finish(false, 'Cancelado');
            }
            if (!cloudWs || cloudWs.readyState !== 1) {
                try { req.destroy(); } catch { /* ignore */ }
                return finish(false, 'Conexión cerrada');
            }
            if (typeof cloudWs.bufferedAmount === 'number' && cloudWs.bufferedAmount > MAX_BACKPRESSURE_BYTES) {
                res.pause();
                const waitTimer = setInterval(() => {
                    if (entry.cancelled || !cloudWs || cloudWs.readyState !== 1) {
                        clearInterval(waitTimer);
                        try { req.destroy(); } catch { /* ignore */ }
                        return;
                    }
                    if (cloudWs.bufferedAmount <= MAX_BACKPRESSURE_BYTES / 2) {
                        clearInterval(waitTimer);
                        res.resume();
                    }
                }, 80);
            }
            const ok = sendChunkedBinary(clipId, chunk, entry);
            if (!ok || entry.bytesSent >= MAX_CLIP_BYTES) {
                try { req.destroy(); } catch { /* ignore */ }
                finish(entry.bytesSent > 0, null);
            }
        });

        res.on('end', () => finish(entry.bytesSent > 0, null));
        res.on('error', (err) => finish(entry.bytesSent > 0, err.message));
        req.on('error', (err) => finish(entry.bytesSent > 0, err.message));
    });
}

async function handleDownloadClip(msg) {
    const { clipId, ip, httpPort = 80, user, password, channel, startIso, endIso, rtspUrl, maxSeconds = 60 } = msg;
    const entry = { cancelled: false, bytesSent: 0, req: null, timer: null };
    activeClips.set(clipId, entry);

    const maxWaitMs = Math.min(Number(maxSeconds) + 25, 110) * 1000;
    entry.timer = setTimeout(() => {
        if (!entry.cancelled && entry.req) {
            try { entry.req.destroy(); } catch { /* ignore */ }
        }
    }, maxWaitMs);

    try {
        // Intento 1: Descarga rápida nativa Hikvision ISAPI
        try {
            const found = await searchHikvisionRecordings(
                { ip, httpPort, user, password, channel, startIso, endIso },
                true
            );
            const firstWithUri = (found.segments || []).find(s => s.playbackURI);
            if (firstWithUri && !entry.cancelled) {
                const xmlBody = `<?xml version="1.0" encoding="UTF-8"?><downloadRequest><playbackURI>${escapeXml(firstWithUri.playbackURI)}</playbackURI></downloadRequest>`;
                const isapiRes = await isapiRequest({
                    ip, httpPort, method: 'POST', uri: '/ISAPI/ContentMgmt/download',
                    user, password, body: xmlBody, timeoutMs: 20000, streamMode: true
                });
                if (isapiRes.status >= 200 && isapiRes.status < 300) {
                    const out = await streamResponseToCloud(clipId, isapiRes.res, isapiRes.req, entry);
                    if (out.bytesSent > 0) {
                        sendJson({ type: 'CLIP_DONE', clipId, bytesSent: out.bytesSent });
                        return;
                    }
                } else if (isapiRes.res) {
                    try { isapiRes.res.resume(); } catch { /* ignore */ }
                }
            }
        } catch {
            // Continúa con fallback go2rtc MP4
        }

        if (entry.cancelled) return;

        // Intento 2: Fallback universal con go2rtc stream.mp4
        if (rtspUrl) {
            const mp4Url = `http://127.0.0.1:${go2rtcPort}/api/stream.mp4?src=${encodeURIComponent(rtspUrl)}`;
            const go2rtcOut = await new Promise((resolve) => {
                const req = http.get(mp4Url, { timeout: maxWaitMs }, (res) => {
                    if (res.statusCode < 200 || res.statusCode >= 300) {
                        try { res.resume(); } catch { /* ignore */ }
                        return resolve({ ok: false, bytesSent: 0, error: `go2rtc HTTP ${res.statusCode}` });
                    }
                    streamResponseToCloud(clipId, res, req, entry).then(resolve);
                });
                entry.req = req;
                req.on('timeout', () => {
                    try { req.destroy(); } catch { /* ignore */ }
                    resolve({ ok: entry.bytesSent > 0, bytesSent: entry.bytesSent, error: 'Tiempo agotado en descarga MP4' });
                });
                req.on('error', (err) => resolve({ ok: entry.bytesSent > 0, bytesSent: entry.bytesSent, error: err.message }));
            });

            if (go2rtcOut.bytesSent > 0) {
                sendJson({ type: 'CLIP_DONE', clipId, bytesSent: go2rtcOut.bytesSent });
                return;
            }
            sendJson({ type: 'CLIP_ERROR', clipId, error: go2rtcOut.error || 'El grabador no entregó datos para ese rango.' });
            return;
        }

        sendJson({ type: 'CLIP_ERROR', clipId, error: 'No se pudo descargar el clip desde el DVR.' });
    } finally {
        stopClip(clipId);
    }
}

async function handleCloudMessage(rawData) {
    let msg;
    try {
        msg = JSON.parse(typeof rawData === 'string' ? rawData : rawData.toString('utf8'));
    } catch {
        return;
    }

    switch (msg.type) {
        case 'CONNECTED':
            log(`[SaaS] ${msg.message || 'Conectado'}`);
            if (msg.latestAgentVersion && compareSemver(msg.latestAgentVersion, AGENT_VERSION) > 0) {
                checkForUpdate({ expectedSha256: msg.agentSha256, remoteVersion: msg.latestAgentVersion });
            }
            break;
        case 'PING':
            sendJson({ type: 'PONG', go2rtcVersion });
            break;
        case 'PONG':
            if (msg.latestAgentVersion && compareSemver(msg.latestAgentVersion, AGENT_VERSION) > 0) {
                checkForUpdate({ expectedSha256: msg.agentSha256, remoteVersion: msg.latestAgentVersion });
            }
            break;
        case 'UPDATE_AGENT':
            log('[AutoUpdate] Actualización solicitada remotamente por el servidor.');
            checkForUpdate({ force: true, expectedSha256: msg.agentSha256, remoteVersion: msg.latestAgentVersion });
            break;
        case 'STREAM_START':
            stopStream(msg.sessionId);
            if (msg.mode === 'mjpeg') startStreamMjpeg(msg.sessionId, msg);
            else {
                checkFfmpegAvailable().then(() => {
                    startStreamMse(msg.sessionId, msg.rtspUrl, msg.codecs, {
                        videoOnly: Boolean(msg.videoOnly),
                        audioTranscode: Boolean(msg.audioTranscode)
                    });
                });
            }
            break;
        case 'STREAM_STOP':
            stopStream(msg.sessionId);
            break;
        case 'DOWNLOAD_CLIP':
            handleDownloadClip(msg).catch((err) => {
                sendJson({ type: 'CLIP_ERROR', clipId: msg.clipId, error: err.message });
                stopClip(msg.clipId);
            });
            break;
        case 'CLIP_STOP':
            stopClip(msg.clipId);
            break;
        case 'PROBE_DEVICE': {
            const tcp = await probeTcp(msg.ip, msg.rtspPort || 554, 4000);
            let snapshotOk = null;
            if (tcp.ok) {
                try {
                    const snap = await fetchCameraSnapshotBuffer({
                        marca: msg.marca || 'hikvision',
                        ip: msg.ip,
                        httpPort: msg.httpPort || 80,
                        user: msg.user || 'admin',
                        password: msg.password || '',
                        channel: 1,
                        profile: 'sub',
                        rtspUrl: msg.rtspUrl
                    });
                    snapshotOk = isJpegBuffer(snap.buffer);
                } catch {
                    snapshotOk = false;
                }
            }
            sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: true, data: { ...tcp, snapshotOk } });
            break;
        }
        case 'SNAPSHOT': {
            try {
                const { buffer, contentType } = await fetchCameraSnapshotBuffer(msg);
                sendJson({
                    type: 'RPC_RESPONSE',
                    requestId: msg.requestId,
                    success: true,
                    data: { base64: buffer.toString('base64'), contentType: contentType || 'image/jpeg' }
                });
            } catch (err) {
                sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: false, error: sanitizeRtspError(err.message) });
            }
            break;
        }
        case 'HEALTH_CHECK_CAMERAS': {
            try {
                const data = await checkBranchCamerasHealth(msg.devices);
                sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: true, data });
            } catch (err) {
                sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: false, error: err.message });
            }
            break;
        }
        case 'SEARCH_RECORDINGS': {
            try {
                const result = await searchHikvisionRecordings(msg, false);
                sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: true, data: result });
            } catch (err) {
                sendJson({
                    type: 'RPC_RESPONSE',
                    requestId: msg.requestId,
                    success: true,
                    data: { supported: false, segments: [], hint: `Búsqueda ISAPI no disponible (${err.message}). Reproducción directa por rango habilitada.` }
                });
            }
            break;
        }
        case 'RECORDING_DAYS': {
            try {
                const result = await getHikvisionRecordingDays(msg);
                sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: true, data: result });
            } catch (err) {
                sendJson({
                    type: 'RPC_RESPONSE',
                    requestId: msg.requestId,
                    success: true,
                    data: {
                        supported: false,
                        year: msg.year,
                        month: msg.month,
                        totalDays: 31,
                        daysWithRecording: [],
                        hint: `Consulta de días no disponible (${err.message}).`
                    }
                });
            }
            break;
        }
        default:
            break;
    }
}

let go2rtcRetryTimer = null;
let go2rtcDownloading = false;

function findGo2rtcBinary() {
    const names = process.platform === 'win32'
        ? [
            'go2rtc.exe',
            'go2rtc_windows_amd64.exe',
            'go2rtc_windows_386.exe',
            'go2rtc_windows_arm64.exe',
            'go2rtc_win64.exe',
            'go2rtc_win32.exe'
        ]
        : ['go2rtc'];
    for (const n of names) {
        const candidate = path.join(__dirname, n);
        if (fs.existsSync(candidate)) return candidate;
    }
    if (process.platform === 'win32') {
        try {
            const match = fs.readdirSync(__dirname).find(f => /^go2rtc.*\.exe$/i.test(f));
            if (match) return path.join(__dirname, match);
        } catch { /* ignore */ }
    }
    return null;
}

function downloadBufferWithRedirects(urlStr, maxRedirects = 8, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
        if (maxRedirects < 0) return reject(new Error('Demasiadas redirecciones descargando go2rtc'));
        let parsed;
        try {
            parsed = new URL(urlStr);
        } catch (err) {
            return reject(err);
        }
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(parsed, {
            timeout: timeoutMs,
            headers: { 'User-Agent': `SIPE-Camera-Agent/${AGENT_VERSION}` }
        }, (res) => {
            const code = res.statusCode || 0;
            if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
                res.resume();
                const nextUrl = new URL(res.headers.location, parsed).toString();
                return downloadBufferWithRedirects(nextUrl, maxRedirects - 1, timeoutMs).then(resolve, reject);
            }
            if (code < 200 || code >= 300) {
                res.resume();
                return reject(new Error(`HTTP ${code} descargando ${parsed.hostname}${parsed.pathname}`));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        });
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Tiempo agotado descargando go2rtc'));
        });
        req.on('error', reject);
    });
}

function extractSingleFileFromZip(zipBuf, predicate) {
    if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
        throw new Error('Archivo ZIP inválido o incompleto');
    }
    const minOffset = Math.max(0, zipBuf.length - 65557);
    let eocdOffset = -1;
    for (let i = zipBuf.length - 22; i >= minOffset; i--) {
        if (zipBuf.readUInt32LE(i) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) {
        throw new Error('No se encontró el directorio central del archivo ZIP');
    }

    const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
    let offset = zipBuf.readUInt32LE(eocdOffset + 16);

    for (let idx = 0; idx < totalEntries; idx++) {
        if (offset + 46 > zipBuf.length || zipBuf.readUInt32LE(offset) !== 0x02014b50) {
            break;
        }
        const method = zipBuf.readUInt16LE(offset + 10);
        const compressedSize = zipBuf.readUInt32LE(offset + 20);
        const fileNameLen = zipBuf.readUInt16LE(offset + 28);
        const extraLen = zipBuf.readUInt16LE(offset + 30);
        const commentLen = zipBuf.readUInt16LE(offset + 32);
        const localHeaderOffset = zipBuf.readUInt32LE(offset + 42);
        const fileName = zipBuf.subarray(offset + 46, offset + 46 + fileNameLen).toString('utf8');

        offset += 46 + fileNameLen + extraLen + commentLen;

        if (!predicate(fileName)) continue;
        if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            throw new Error(`Encabezado local inválido para ${fileName}`);
        }
        const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
        const dataOffset = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const compressedData = zipBuf.subarray(dataOffset, dataOffset + compressedSize);

        if (method === 0) return { fileName, data: Buffer.from(compressedData) };
        if (method === 8) return { fileName, data: zlib.inflateRawSync(compressedData) };
        throw new Error(`Método de compresión ZIP no soportado (${method})`);
    }
    throw new Error('No se encontró el ejecutable go2rtc dentro del ZIP');
}

async function downloadGo2rtcIfMissing() {
    const existing = findGo2rtcBinary();
    if (existing) return existing;
    if (process.platform !== 'win32') {
        log(`[ADVERTENCIA] No se encontró el binario go2rtc en ${__dirname}. Instálelo manualmente en esa ruta.`);
        return null;
    }
    if (go2rtcDownloading) return null;
    go2rtcDownloading = true;

    const arch = process.arch;
    const zipName = arch === 'ia32'
        ? 'go2rtc_win32.zip'
        : (arch === 'arm64' ? 'go2rtc_win_arm64.zip' : 'go2rtc_win64.zip');
    const url = `https://github.com/AlexxIT/go2rtc/releases/latest/download/${zipName}`;
    const targetPath = path.join(__dirname, 'go2rtc.exe');
    const tmpPath = path.join(__dirname, 'go2rtc.exe.tmp');

    try {
        log(`[go2rtc] No se encontró go2rtc.exe. Descargando automáticamente ${zipName}...`);
        const zipBuf = await downloadBufferWithRedirects(url, 8, 60000);
        const extracted = extractSingleFileFromZip(zipBuf, (name) => name.toLowerCase().endsWith('.exe'));
        if (!extracted?.data || extracted.data.length < 100000) {
            throw new Error('El ejecutable extraído parece inválido');
        }
        fs.writeFileSync(tmpPath, extracted.data);
        fs.renameSync(tmpPath, targetPath);
        log(`[go2rtc] ✅ Descargado y extraído correctamente en ${targetPath} (${Math.round(extracted.data.length / 1024 / 1024)} MB).`);
        return targetPath;
    } catch (err) {
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        log(`[ADVERTENCIA] No se pudo descargar go2rtc.exe automáticamente (${err.message}).`);
        log(`[ADVERTENCIA] Descárguelo de ${url} y coloque go2rtc.exe en: ${__dirname}`);
        return null;
    } finally {
        go2rtcDownloading = false;
    }
}

async function ensureGo2rtcRunning() {
    if (shuttingDown || go2rtcProc) return;
    let bin = findGo2rtcBinary();
    if (!bin) {
        bin = await downloadGo2rtcIfMissing();
    }
    if (!bin) {
        if (!go2rtcRetryTimer && !shuttingDown) {
            go2rtcRetryTimer = setTimeout(() => {
                go2rtcRetryTimer = null;
                ensureGo2rtcRunning();
            }, 60000);
        }
        return;
    }
    if (go2rtcRetryTimer) {
        clearTimeout(go2rtcRetryTimer);
        go2rtcRetryTimer = null;
    }
    const cfgFile = path.join(__dirname, 'go2rtc.yaml');
    const yamlContent = `api:\n  listen: "127.0.0.1:${go2rtcPort}"\nrtsp:\n  listen: ""\nwebrtc:\n  listen: ""\nlog:\n  level: warn\n`;
    try { fs.writeFileSync(cfgFile, yamlContent, 'utf8'); } catch { /* ignore */ }

    log(`[go2rtc] Iniciando ${path.basename(bin)} en 127.0.0.1:${go2rtcPort}...`);
    go2rtcProc = spawn(bin, ['-config', cfgFile], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    go2rtcProc.stdout.on('data', d => {
        const txt = String(d).trim();
        if (txt) log(`[go2rtc] ${txt}`);
    });
    go2rtcProc.stderr.on('data', d => {
        const txt = String(d).trim();
        if (txt) log(`[go2rtc] ${txt}`);
    });
    go2rtcProc.on('exit', (code) => {
        go2rtcProc = null;
        if (!shuttingDown) {
            log(`[go2rtc] Proceso terminó (código ${code}). Reiniciando en 5s...`);
            setTimeout(ensureGo2rtcRunning, 5000);
        }
    });

    setTimeout(async () => {
        try {
            const { buffer } = await fetchLocalBuffer(`http://127.0.0.1:${go2rtcPort}/api`, 3000);
            const info = JSON.parse(buffer.toString('utf8'));
            go2rtcVersion = info.version || 'activo';
            log(`[go2rtc] Listo (versión ${go2rtcVersion})`);
            sendJson({ type: 'PING', go2rtcVersion });
        } catch { /* ignore */ }
    }, 2000);
}

let updateInProgress = false;

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

async function checkForUpdate({ force = false, expectedSha256 = null, remoteVersion = null } = {}) {
    if (updateInProgress || (!force && !config.autoUpdate)) return;
    updateInProgress = true;
    try {
        let targetVersion = remoteVersion;
        let targetSha = expectedSha256;
        if (!targetVersion || !targetSha) {
            const { buffer } = await fetchLocalBuffer(`${serverUrl}/api/cctv/agent/version`, 8000);
            const remote = JSON.parse(buffer.toString('utf8'));
            targetVersion = remote?.version || targetVersion;
            targetSha = remote?.sha256 || targetSha;
        }
        if (!targetSha || !targetVersion) return;

        const localContent = fs.readFileSync(__filename);
        const localSha = crypto.createHash('sha256').update(localContent).digest('hex');
        if (localSha === targetSha) return;

        const isNewer = compareSemver(targetVersion, AGENT_VERSION) > 0;
        if (!force && !isNewer) return;

        log(`[AutoUpdate] Nueva versión disponible v${targetVersion} (actual v${AGENT_VERSION}). Descargando...`);
        const dl = await fetchLocalBuffer(`${serverUrl}/api/cctv/agent/script`, 20000);
        if (!dl?.buffer || !dl.buffer.toString('utf8').includes('AGENT_VERSION')) {
            throw new Error('Script descargado inválido');
        }
        const dlSha = crypto.createHash('sha256').update(dl.buffer).digest('hex');
        if (dlSha !== targetSha) {
            throw new Error('Hash SHA-256 no coincide; actualización abortada por seguridad');
        }

        // Extensión .cjs para compatibilidad con node --check en Node.js v22+/v24+
        const tmpPath = path.join(path.dirname(__filename), 'camera-agent.update.tmp.cjs');
        const bakPath = `${__filename}.bak`;
        fs.writeFileSync(tmpPath, dl.buffer);
        const check = spawnSync(process.execPath, ['--check', tmpPath], { encoding: 'utf8' });
        if (check.status !== 0) {
            try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
            throw new Error(`Error de sintaxis en nueva versión: ${check.stderr || check.stdout}`);
        }

        try { fs.copyFileSync(__filename, bakPath); } catch { /* backup best-effort */ }
        fs.renameSync(tmpPath, __filename);
        log(`[AutoUpdate] ✅ Actualizado a v${targetVersion} (respaldo en .bak). Reiniciando conector...`);
        shutdown(0);
    } catch (err) {
        log(`[AutoUpdate] No se pudo completar la actualización: ${err.message}`);
    } finally {
        updateInProgress = false;
    }
}

function connectToCloud() {
    if (shuttingDown) return;
    const qs = new URLSearchParams({
        company_id: String(config.companyId || 1),
        branch_id: String(config.branchId || 1),
        version: AGENT_VERSION,
        go2rtc_version: go2rtcVersion || ''
    });
    const url = `${wsBase}/ws/camera-agent?${qs.toString()}`;
    log(`Conectando con ${serverUrl} (Empresa ${config.companyId} | Sucursal ${config.branchId})...`);

    const ws = new WSClass(url, ['sipe-cctv', `key.${config.agentKey}`]);
    if ('binaryType' in ws) ws.binaryType = 'arraybuffer';
    cloudWs = ws;

    const onOpen = () => {
        reconnectDelayMs = 3000;
        log('✅ Canal seguro de video activo. En espera de solicitudes (0 KB/s en reposo).');
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
            sendJson({ type: 'PING', go2rtcVersion });
        }, 20000);
    };

    const onMessage = (evt) => {
        const data = evt && evt.data !== undefined ? evt.data : evt;
        handleCloudMessage(data);
    };

    const onClose = (evt) => {
        stopAllStreams();
        stopAllClips();
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
        cloudWs = null;
        if (!shuttingDown) {
            const code = evt?.code ?? '?';
            log(`⚠️ Conexión cerrada (Código ${code}). Reintentando en ${Math.round(reconnectDelayMs / 1000)}s...`);
            reconnectTimer = setTimeout(connectToCloud, reconnectDelayMs);
            reconnectDelayMs = Math.min(15000, Math.round(reconnectDelayMs * 1.5));
        }
    };

    const onError = (err) => {
        log(`[WebSocket Error] ${err?.message || 'Error de red'}`);
    };

    if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);
    } else {
        ws.on('open', onOpen);
        ws.on('message', onMessage);
        ws.on('close', onClose);
        ws.on('error', onError);
    }
}

function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    stopAllStreams();
    stopAllClips();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (go2rtcRetryTimer) clearTimeout(go2rtcRetryTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (cloudWs) {
        try { cloudWs.close(); } catch { /* ignore */ }
    }
    if (go2rtcProc) {
        try { go2rtcProc.kill(); } catch { /* ignore */ }
    }
    process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('================================================================');
console.log(`  CONECTOR LOCAL CCTV - SIPE WEB NOVASAAS (v${AGENT_VERSION})`);
console.log('================================================================');
ensureGo2rtcRunning();
setTimeout(() => {
    connectToCloud();
    checkForUpdate();
}, 1500);
setInterval(checkForUpdate, AUTO_UPDATE_INTERVAL_MS);
