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
const { spawn } = require('child_process');

const AGENT_VERSION = '1.1.0';
const FRAME_TYPE_MSE = 0x01;
const FRAME_TYPE_JPEG = 0x02;
const FRAME_TYPE_CLIP = 0x03;
const SESSION_ID_BYTES = 36;
const MAX_BACKPRESSURE_BYTES = 4 * 1024 * 1024;
const MAX_CLIP_BYTES = 60 * 1024 * 1024;
const CLIP_CHUNK_BYTES = 64 * 1024;
const AUTO_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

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

function stopStream(sessionId) {
    const entry = activeStreams.get(sessionId);
    if (!entry) return;
    activeStreams.delete(sessionId);
    if (entry.pollTimer) clearInterval(entry.pollTimer);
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

function startStreamMse(sessionId, rtspUrl, codecs) {
    const targetUrl = `ws://127.0.0.1:${go2rtcPort}/api/ws?src=${encodeURIComponent(rtspUrl)}`;
    let localWs;
    try {
        localWs = new WSClass(targetUrl);
        if ('binaryType' in localWs) localWs.binaryType = 'arraybuffer';
    } catch (err) {
        sendJson({ type: 'STREAM_ERROR', sessionId, error: `Error abriendo go2rtc: ${err.message}` });
        return;
    }

    const entry = { localWs, mode: 'mse', startedAt: Date.now() };
    activeStreams.set(sessionId, entry);

    const onOpen = () => {
        try {
            localWs.send(JSON.stringify({
                type: 'mse',
                value: codecs || 'avc1.640029,avc1.42E01E,hvc1.1.6.L153.B0,mp4a.40.2'
            }));
        } catch (err) {
            sendJson({ type: 'STREAM_ERROR', sessionId, error: err.message });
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
                    sendJson({ type: 'STREAM_CODEC', sessionId, mimeType: msg.value });
                } else if (msg.type === 'error') {
                    sendJson({ type: 'STREAM_ERROR', sessionId, error: msg.value || 'Error en stream go2rtc' });
                    stopStream(sessionId);
                }
            } catch { /* ignore */ }
            return;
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
        if (activeStreams.has(sessionId)) {
            activeStreams.delete(sessionId);
            sendJson({ type: 'STREAM_ENDED', sessionId });
        }
    };

    const onError = (err) => {
        sendJson({ type: 'STREAM_ERROR', sessionId, error: err?.message || 'Falla de conexión local con go2rtc' });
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

function startStreamMjpeg(sessionId, rtspUrl) {
    let inFlight = false;
    const poll = async () => {
        if (!activeStreams.has(sessionId) || inFlight) return;
        if (!cloudWs || cloudWs.readyState !== 1) return;
        if (typeof cloudWs.bufferedAmount === 'number' && cloudWs.bufferedAmount > MAX_BACKPRESSURE_BYTES) return;
        inFlight = true;
        try {
            const { buffer } = await fetchLocalBuffer(
                `http://127.0.0.1:${go2rtcPort}/api/frame.jpeg?src=${encodeURIComponent(rtspUrl)}`,
                6000
            );
            if (activeStreams.has(sessionId) && buffer.length > 0) {
                cloudWs.send(buildBinaryFrame(FRAME_TYPE_JPEG, sessionId, buffer));
            }
        } catch {
            // Reintenta en el siguiente ciclo
        } finally {
            inFlight = false;
        }
    };

    const pollTimer = setInterval(poll, 450);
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
            break;
        case 'PING':
            sendJson({ type: 'PONG' });
            break;
        case 'PONG':
            break;
        case 'STREAM_START':
            stopStream(msg.sessionId);
            if (msg.mode === 'mjpeg') startStreamMjpeg(msg.sessionId, msg.rtspUrl);
            else startStreamMse(msg.sessionId, msg.rtspUrl, msg.codecs);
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
            if (tcp.ok && msg.rtspUrl) {
                try {
                    const snap = await fetchLocalBuffer(
                        `http://127.0.0.1:${go2rtcPort}/api/frame.jpeg?src=${encodeURIComponent(msg.rtspUrl)}`,
                        7000
                    );
                    snapshotOk = snap.buffer.length > 500;
                } catch {
                    snapshotOk = false;
                }
            }
            sendJson({ type: 'RPC_RESPONSE', requestId: msg.requestId, success: true, data: { ...tcp, snapshotOk } });
            break;
        }
        case 'SNAPSHOT': {
            try {
                const { buffer } = await fetchLocalBuffer(
                    `http://127.0.0.1:${go2rtcPort}/api/frame.jpeg?src=${encodeURIComponent(msg.rtspUrl)}`,
                    9000
                );
                sendJson({
                    type: 'RPC_RESPONSE',
                    requestId: msg.requestId,
                    success: true,
                    data: { base64: buffer.toString('base64'), contentType: 'image/jpeg' }
                });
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

function findGo2rtcBinary() {
    const names = process.platform === 'win32' ? ['go2rtc.exe', 'go2rtc_win64.exe'] : ['go2rtc'];
    for (const n of names) {
        const candidate = path.join(__dirname, n);
        if (fs.existsSync(candidate)) return candidate;
    }
    return null;
}

function ensureGo2rtcRunning() {
    if (shuttingDown) return;
    const bin = findGo2rtcBinary();
    if (!bin) {
        log('[ADVERTENCIA] No se encontró go2rtc.exe en scripts/camera-agent/. Ejecute instalar-agente-camaras.bat para descargarlo.');
        return;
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
        } catch { /* ignore */ }
    }, 2000);
}

async function checkForUpdate() {
    if (!config.autoUpdate) return;
    try {
        const { buffer } = await fetchLocalBuffer(`${serverUrl}/api/cctv/agent/version`, 8000);
        const remote = JSON.parse(buffer.toString('utf8'));
        const localContent = fs.readFileSync(__filename);
        const localSha = crypto.createHash('sha256').update(localContent).digest('hex');
        if (remote?.sha256 && remote.sha256 !== localSha && remote.version !== AGENT_VERSION) {
            log(`[AutoUpdate] Nueva versión disponible v${remote.version} (actual v${AGENT_VERSION}). Descargando...`);
            const dl = await fetchLocalBuffer(`${serverUrl}/api/cctv/agent/script`, 15000);
            const dlSha = crypto.createHash('sha256').update(dl.buffer).digest('hex');
            if (dlSha === remote.sha256) {
                const tmpPath = `${__filename}.new`;
                fs.writeFileSync(tmpPath, dl.buffer);
                fs.renameSync(tmpPath, __filename);
                log('[AutoUpdate] Actualización aplicada. Reiniciando conector...');
                shutdown(0);
            }
        }
    } catch {
        // Silencioso si el servidor no responde temporalmente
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
