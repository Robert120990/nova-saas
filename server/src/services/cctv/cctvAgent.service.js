const WebSocket = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const { checkSessionStatus } = require('../../middlewares/auth');
const { buildStreamUrl, decryptDevicePassword } = require('./rtspUrlBuilder.service');

const CAMERA_AGENT_SCRIPT_PATH = path.resolve(__dirname, '../../../../scripts/camera-agent/camera-agent.js');
let cachedCameraAgentMeta = null;

function getLatestCameraAgentMeta() {
    try {
        const stat = fs.statSync(CAMERA_AGENT_SCRIPT_PATH);
        if (cachedCameraAgentMeta && cachedCameraAgentMeta.mtimeMs === stat.mtimeMs) {
            return cachedCameraAgentMeta;
        }
        const buf = fs.readFileSync(CAMERA_AGENT_SCRIPT_PATH);
        const match = buf.toString('utf8').match(/const\s+AGENT_VERSION\s*=\s*['"]([^'"]+)['"]/);
        cachedCameraAgentMeta = {
            version: match ? match[1] : null,
            sha256: crypto.createHash('sha256').update(buf).digest('hex'),
            mtimeMs: stat.mtimeMs
        };
        return cachedCameraAgentMeta;
    } catch {
        return { version: null, sha256: null };
    }
}

const SESSION_ID_BYTES = 36;
const FRAME_TYPE_MSE = 0x01;
const FRAME_TYPE_CLIP = 0x03;
const MAX_VIEWER_STREAM_MS = 30 * 60 * 1000;
const MAX_SESSIONS_PER_BRANCH = 64;
const MAX_SESSIONS_PER_USER = 32;
const MAX_VIEWER_BUFFERED_BYTES = 2 * 1024 * 1024;
const MAX_CLIP_BYTES = 60 * 1024 * 1024;
const CLIP_TIMEOUT_MS = 120 * 1000;

let healthCallbacks = { onStreamFailure: null, onStreamOnline: null };

function setHealthCallbacks(cbs = {}) {
    healthCallbacks = {
        onStreamFailure: typeof cbs.onStreamFailure === 'function' ? cbs.onStreamFailure : null,
        onStreamOnline: typeof cbs.onStreamOnline === 'function' ? cbs.onStreamOnline : null
    };
}

function getConnectedBranchKeys() {
    const keys = [];
    for (const [k, entry] of connectedAgents.entries()) {
        if (entry?.ws?.readyState === WebSocket.OPEN) keys.push(k);
    }
    return keys;
}

const connectedAgents = new Map();
const pendingRpcs = new Map();
const activeSessions = new Map();
const activeClipStreams = new Map();

const agentWss = new WebSocket.Server({
    noServer: true,
    maxPayload: 16 * 1024 * 1024,
    handleProtocols: (protocols) => (protocols.has('sipe-cctv') ? 'sipe-cctv' : false)
});
const viewerWss = new WebSocket.Server({ noServer: true, maxPayload: 256 * 1024 });

function branchKey(companyId, branchId) {
    return `${Number(companyId)}:${Number(branchId)}`;
}

async function getOrGenerateAgentKey(companyId, branchId) {
    const [rows] = await pool.query(
        'SELECT agent_key FROM cctv_agents WHERE company_id = ? AND branch_id = ? LIMIT 1',
        [companyId, branchId]
    );
    if (rows.length > 0 && rows[0].agent_key) return rows[0].agent_key;

    const newKey = crypto.randomBytes(24).toString('hex');
    await pool.query(
        `INSERT INTO cctv_agents (company_id, branch_id, agent_key)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE agent_key = VALUES(agent_key), updated_at = NOW()`,
        [companyId, branchId, newKey]
    );
    return newKey;
}

async function rotateAgentKey(companyId, branchId) {
    const newKey = crypto.randomBytes(24).toString('hex');
    await pool.query(
        `INSERT INTO cctv_agents (company_id, branch_id, agent_key)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE agent_key = VALUES(agent_key), updated_at = NOW()`,
        [companyId, branchId, newKey]
    );
    const key = branchKey(companyId, branchId);
    const prev = connectedAgents.get(key);
    if (prev && prev.ws.readyState === WebSocket.OPEN) {
        try { prev.ws.close(4003, 'Clave del conector rotada'); } catch { /* ignore */ }
    }
    return newKey;
}

function getLiveAgentInfo(companyId, branchId) {
    const entry = connectedAgents.get(branchKey(companyId, branchId));
    if (!entry || entry.ws.readyState !== WebSocket.OPEN) {
        return { online: false };
    }
    return {
        online: true,
        connectedAt: entry.connectedAt,
        lastPing: entry.lastPing,
        remoteAddress: entry.remoteAddress,
        agentVersion: entry.agentVersion || null,
        go2rtcVersion: entry.go2rtcVersion || null
    };
}

async function getBranchAgentStatus(companyId, branchId) {
    const [rows] = await pool.query(
        `SELECT agent_key, last_seen_at, last_ip, agent_version, go2rtc_version
         FROM cctv_agents WHERE company_id = ? AND branch_id = ? LIMIT 1`,
        [companyId, branchId]
    );
    const live = getLiveAgentInfo(companyId, branchId);
    const row = rows[0] || null;
    return {
        online: live.online,
        connectedAt: live.connectedAt || null,
        lastSeenAt: live.online ? new Date(live.lastPing).toISOString() : (row?.last_seen_at || null),
        lastIp: live.remoteAddress || row?.last_ip || null,
        agentVersion: live.agentVersion || row?.agent_version || null,
        go2rtcVersion: live.go2rtcVersion || row?.go2rtc_version || null,
        hasKey: Boolean(row?.agent_key),
        agentKeyPreview: row?.agent_key ? `${row.agent_key.slice(0, 6)}...${row.agent_key.slice(-4)}` : null
    };
}

function stopSession(sessionId, notifyAgent = true) {
    const session = activeSessions.get(sessionId);
    if (!session) return;
    activeSessions.delete(sessionId);
    if (session.timer) clearTimeout(session.timer);
    if (notifyAgent) {
        const agent = connectedAgents.get(session.agentKey);
        if (agent && agent.ws.readyState === WebSocket.OPEN) {
            try { agent.ws.send(JSON.stringify({ type: 'STREAM_STOP', sessionId })); } catch { /* ignore */ }
        }
    }
}

function finishClipStream(clipId, errorMessage = null, notifyAgent = false) {
    const clip = activeClipStreams.get(clipId);
    if (!clip || clip.done) return;
    clip.done = true;
    activeClipStreams.delete(clipId);
    if (clip.timer) clearTimeout(clip.timer);

    if (notifyAgent) {
        const agent = connectedAgents.get(clip.agentKey);
        if (agent && agent.ws.readyState === WebSocket.OPEN) {
            try { agent.ws.send(JSON.stringify({ type: 'CLIP_STOP', clipId })); } catch { /* ignore */ }
        }
    }

    const { res } = clip;
    if (!res.writableEnded && !res.destroyed) {
        if (errorMessage && !clip.started && !res.headersSent) {
            res.status(503).json({ message: errorMessage });
        } else {
            res.end();
        }
    }
}

function parseBinaryFrame(buf) {
    const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    if (raw.length <= 1 + SESSION_ID_BYTES) return null;
    const type = raw.readUInt8(0);
    const sessionId = raw.subarray(1, 1 + SESSION_ID_BYTES).toString('ascii').replace(/\0+$/, '');
    const payload = raw.subarray(1 + SESSION_ID_BYTES);
    return { type, sessionId, payload };
}

function sendRpcToBranch(companyId, branchId, type, payload = {}, timeoutMs = 12000) {
    const agent = connectedAgents.get(branchKey(companyId, branchId));
    if (!agent || agent.ws.readyState !== WebSocket.OPEN) {
        return Promise.reject(new Error('El conector local de cámaras de esta sucursal no está conectado.'));
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            pendingRpcs.delete(requestId);
            reject(new Error('Tiempo de espera agotado esperando respuesta del conector local de cámaras.'));
        }, timeoutMs);

        pendingRpcs.set(requestId, { resolve, reject, timer });
        try {
            agent.ws.send(JSON.stringify({ type, requestId, ...payload }));
        } catch (err) {
            clearTimeout(timer);
            pendingRpcs.delete(requestId);
            reject(err);
        }
    });
}

function streamClipFromBranch(companyId, branchId, payload, res, filename) {
    const key = branchKey(companyId, branchId);
    const agent = connectedAgents.get(key);
    if (!agent || agent.ws.readyState !== WebSocket.OPEN) {
        return res.status(503).json({ message: 'El conector local de cámaras de esta sucursal no está conectado.' });
    }

    const clipId = crypto.randomUUID();
    const timer = setTimeout(() => {
        finishClipStream(clipId, 'Tiempo máximo de descarga de clip agotado.', true);
    }, CLIP_TIMEOUT_MS);

    activeClipStreams.set(clipId, {
        res,
        filename,
        agentKey: key,
        bytesSent: 0,
        started: false,
        timer,
        done: false
    });

    res.on('close', () => {
        if (!res.writableEnded) {
            finishClipStream(clipId, null, true);
        }
    });

    try {
        agent.ws.send(JSON.stringify({ type: 'DOWNLOAD_CLIP', clipId, ...payload }));
    } catch (err) {
        finishClipStream(clipId, err.message, false);
    }
}

agentWss.on('connection', (ws, req) => {
    const { companyId, branchId, remoteAddress, agentVersion, go2rtcVersion } = req.cctvAgentContext;
    const key = branchKey(companyId, branchId);

    const prev = connectedAgents.get(key);
    if (prev && prev.ws !== ws && prev.ws.readyState === WebSocket.OPEN) {
        try { prev.ws.close(1000, 'Reemplazado por nueva conexión de conector CCTV'); } catch { /* ignore */ }
    }

    const record = {
        ws, companyId, branchId, remoteAddress, agentVersion, go2rtcVersion,
        connectedAt: new Date().toISOString(),
        lastPing: Date.now()
    };
    connectedAgents.set(key, record);

    pool.query(
        `UPDATE cctv_agents
         SET last_seen_at = NOW(), last_ip = ?, agent_version = ?, go2rtc_version = NULLIF(?, '')
         WHERE company_id = ? AND branch_id = ?`,
        [remoteAddress, agentVersion || null, go2rtcVersion || '', companyId, branchId]
    ).catch(() => {});

    const latestMeta = getLatestCameraAgentMeta();
    ws.send(JSON.stringify({
        type: 'CONNECTED',
        message: 'Conectado a SIPE Web como Conector CCTV',
        companyId,
        branchId,
        latestAgentVersion: latestMeta.version,
        agentSha256: latestMeta.sha256
    }));

    ws.on('message', (data, isBinary) => {
        if (isBinary) {
            const parsed = parseBinaryFrame(data);
            if (!parsed) return;

            if (parsed.type === FRAME_TYPE_CLIP) {
                const clip = activeClipStreams.get(parsed.sessionId);
                if (!clip || clip.agentKey !== key || clip.done) return;
                if (clip.bytesSent + parsed.payload.length > MAX_CLIP_BYTES) {
                    finishClipStream(parsed.sessionId, null, true);
                    return;
                }
                if (!clip.started && !clip.res.headersSent) {
                    clip.started = true;
                    clip.res.setHeader('Content-Type', 'video/mp4');
                    clip.res.setHeader('Content-Disposition', `attachment; filename="${clip.filename}"`);
                    clip.res.setHeader('Cache-Control', 'no-store');
                }
                if (!clip.res.writableEnded && !clip.res.destroyed) {
                    clip.res.write(parsed.payload);
                    clip.bytesSent += parsed.payload.length;
                }
                return;
            }

            const session = activeSessions.get(parsed.sessionId);
            if (session && session.agentKey === key && session.viewerWs.readyState === WebSocket.OPEN) {
                const isInitFrame = parsed.type === FRAME_TYPE_MSE && !session.sentInit;
                if (!isInitFrame && session.viewerWs.bufferedAmount > MAX_VIEWER_BUFFERED_BYTES) {
                    return;
                }
                try {
                    const outHeader = Buffer.from([parsed.type]);
                    session.viewerWs.send(Buffer.concat([outHeader, parsed.payload]), { binary: true });
                    if (parsed.type === FRAME_TYPE_MSE) session.sentInit = true;
                } catch {
                    stopSession(parsed.sessionId, true);
                }
            }
            return;
        }

        try {
            const msg = JSON.parse(data.toString('utf8'));
            if (msg.type === 'PING' || msg.type === 'PONG') {
                record.lastPing = Date.now();
                const incomingGo2rtc = msg.go2rtcVersion ? String(msg.go2rtcVersion).trim() : '';
                if (incomingGo2rtc && incomingGo2rtc !== record.go2rtcVersion) {
                    record.go2rtcVersion = incomingGo2rtc;
                    pool.query(
                        `UPDATE cctv_agents
                         SET last_seen_at = NOW(), go2rtc_version = ?
                         WHERE company_id = ? AND branch_id = ?`,
                        [incomingGo2rtc, companyId, branchId]
                    ).catch(() => {});
                }
                if (msg.type === 'PING') {
                    const meta = getLatestCameraAgentMeta();
                    ws.send(JSON.stringify({
                        type: 'PONG',
                        latestAgentVersion: meta.version,
                        agentSha256: meta.sha256
                    }));
                }
                return;
            }
            if (msg.type === 'RPC_RESPONSE') {
                const pending = pendingRpcs.get(msg.requestId);
                if (!pending) return;
                clearTimeout(pending.timer);
                pendingRpcs.delete(msg.requestId);
                if (msg.success) pending.resolve(msg.data);
                else pending.reject(new Error(msg.error || 'Error en conector CCTV local'));
                return;
            }
            if (msg.type === 'CLIP_DONE') {
                finishClipStream(msg.clipId, null, false);
                return;
            }
            if (msg.type === 'CLIP_ERROR') {
                finishClipStream(msg.clipId, msg.error || 'Error descargando grabación desde el DVR', false);
                return;
            }
            if (msg.type === 'STREAM_CODEC' || msg.type === 'STREAM_ERROR' || msg.type === 'STREAM_ENDED') {
                const session = activeSessions.get(msg.sessionId);
                if (session && session.agentKey === key && session.viewerWs.readyState === WebSocket.OPEN) {
                    session.viewerWs.send(JSON.stringify(msg));
                }
                if (session && session.agentKey === key) {
                    if (msg.type === 'STREAM_CODEC' && healthCallbacks.onStreamOnline) {
                        healthCallbacks.onStreamOnline({ companyId: session.companyId, branchId: session.branchId, cameraId: session.cameraId });
                    }
                    if (msg.type === 'STREAM_ERROR' && healthCallbacks.onStreamFailure) {
                        healthCallbacks.onStreamFailure({
                            companyId: session.companyId,
                            branchId: session.branchId,
                            cameraId: session.cameraId,
                            error: msg.error || 'Error de stream en cámara'
                        });
                    }
                }
                if (msg.type === 'STREAM_ERROR' || msg.type === 'STREAM_ENDED') {
                    stopSession(msg.sessionId, false);
                }
            }
        } catch (err) {
            console.warn('[CctvAgent] Mensaje inválido:', err.message);
        }
    });

    ws.on('close', () => {
        if (connectedAgents.get(key)?.ws === ws) {
            connectedAgents.delete(key);
            for (const [sid, s] of activeSessions.entries()) {
                if (s.agentKey === key) {
                    if (s.viewerWs.readyState === WebSocket.OPEN) {
                        try { s.viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: 'Conector local desconectado.' })); } catch { /* ignore */ }
                    }
                    stopSession(sid, false);
                }
            }
            for (const [cid, c] of activeClipStreams.entries()) {
                if (c.agentKey === key) {
                    finishClipStream(cid, 'Conector local desconectado durante la descarga.', false);
                }
            }
        }
    });

    ws.on('error', () => {
        try { ws.close(); } catch { /* ignore */ }
    });
});

viewerWss.on('connection', async (viewerWs, req) => {
    const ctx = req.cctvViewerContext;
    const key = branchKey(ctx.companyId, ctx.branchId);
    const userId = Number(ctx.userId || 0);

    let branchCount = 0;
    let userCount = 0;
    for (const s of activeSessions.values()) {
        if (s.agentKey === key) branchCount += 1;
        if (userId > 0 && s.userId === userId) userCount += 1;
    }
    if (branchCount >= MAX_SESSIONS_PER_BRANCH) {
        viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: 'Límite de transmisiones simultáneas alcanzado en esta sucursal.' }));
        return viewerWs.close(1013, 'Límite de sucursal alcanzado');
    }
    if (userId > 0 && userCount >= MAX_SESSIONS_PER_USER) {
        viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: 'Límite máximo de 32 cámaras simultáneas por usuario.' }));
        return viewerWs.close(1013, 'Límite de usuario alcanzado');
    }

    const sessionId = crypto.randomUUID();
    const timer = setTimeout(() => {
        if (viewerWs.readyState === WebSocket.OPEN) {
            try { viewerWs.close(1000, 'Tiempo máximo de visualización alcanzado'); } catch { /* ignore */ }
        }
        stopSession(sessionId, true);
    }, MAX_VIEWER_STREAM_MS);

    activeSessions.set(sessionId, {
        viewerWs, agentKey: key, companyId: ctx.companyId, branchId: ctx.branchId,
        userId, cameraId: ctx.cameraId, mode: ctx.mode, sentInit: false, timer
    });

    let streamStarted = false;
    const startStreamWithCodecs = async (modeOverride, codecs, opts = {}) => {
        if (streamStarted) return;
        streamStarted = true;
        const agent = connectedAgents.get(key);
        if (!agent || agent.ws.readyState !== WebSocket.OPEN) {
            viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: 'Conector local de esta sucursal desconectado.' }));
            return viewerWs.close(1011, 'Conector desconectado');
        }
        try {
            const [rows] = await pool.query(
                `SELECT c.channel, c.activa, c.rtsp_path_main, c.rtsp_path_sub,
                        d.marca, d.ip, d.puerto_rtsp, d.puerto_http, d.usuario, d.password_enc, d.status
                 FROM cctv_cameras c
                 JOIN cctv_devices d ON d.id = c.device_id
                 WHERE c.id = ? AND c.company_id = ? AND c.branch_id = ? LIMIT 1`,
                [ctx.cameraId, ctx.companyId, ctx.branchId]
            );
            if (!rows.length || Number(rows[0].activa) !== 1 || rows[0].status !== 'activo') {
                viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: 'Cámara o grabador no disponible.' }));
                return viewerWs.close(1011, 'No disponible');
            }
            const r = rows[0];
            const plainPassword = decryptDevicePassword(r.password_enc);
            const rtspUrl = buildStreamUrl({
                marca: r.marca, ip: r.ip, puerto_rtsp: r.puerto_rtsp, usuario: r.usuario,
                password: plainPassword,
                channel: r.channel, profile: ctx.profile || 'sub', mode: ctx.mode || 'live',
                playbackStart: ctx.playbackStart || null, playbackEnd: ctx.playbackEnd || null,
                rtsp_path_main: r.rtsp_path_main, rtsp_path_sub: r.rtsp_path_sub
            });
            agent.ws.send(JSON.stringify({
                type: 'STREAM_START',
                sessionId,
                rtspUrl,
                mode: modeOverride === 'mjpeg' ? 'mjpeg' : 'mse',
                codecs: codecs || undefined,
                videoOnly: Boolean(opts.videoOnly),
                audioTranscode: Boolean(opts.audioTranscode),
                marca: r.marca,
                ip: r.ip,
                httpPort: r.puerto_http || 80,
                user: r.usuario,
                password: plainPassword,
                channel: r.channel,
                profile: ctx.profile || 'sub'
            }));
        } catch (err) {
            viewerWs.send(JSON.stringify({ type: 'STREAM_ERROR', error: err.message }));
            stopSession(sessionId, false);
            try { viewerWs.close(1011, 'Error iniciando stream'); } catch { /* ignore */ }
        }
    };

    viewerWs.on('message', (raw) => {
        try {
            const msg = JSON.parse(raw.toString('utf8'));
            if (msg.type === 'init') {
                startStreamWithCodecs(msg.mode, msg.codecs, {
                    videoOnly: msg.videoOnly,
                    audioTranscode: msg.audioTranscode
                });
            } else if (msg.type === 'stop') { stopSession(sessionId, true); viewerWs.close(1000, 'Detenido por usuario'); }
        } catch { /* ignore */ }
    });
    viewerWs.on('close', () => stopSession(sessionId, true));
    viewerWs.on('error', () => stopSession(sessionId, true));
});

async function handleAgentUpgrade(request, socket, head) {
    try {
        const url = new URL(request.url, `http://${request.headers.host}`);
        const protocols = String(request.headers['sec-websocket-protocol'] || '').split(',').map(p => p.trim());
        const protoKey = protocols.find(p => p.startsWith('key.'))?.slice(4) || '';
        const providedKey = String(protoKey || request.headers['x-agent-key'] || url.searchParams.get('key') || '').trim();
        if (!providedKey) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            return socket.destroy();
        }
        const [rows] = await pool.query(
            'SELECT company_id, branch_id FROM cctv_agents WHERE agent_key = ? LIMIT 1',
            [providedKey]
        );
        if (!rows.length) {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return socket.destroy();
        }
        request.cctvAgentContext = {
            companyId: Number(rows[0].company_id),
            branchId: Number(rows[0].branch_id),
            agentVersion: url.searchParams.get('version') || null,
            go2rtcVersion: url.searchParams.get('go2rtc_version') || null,
            remoteAddress: request.headers['x-forwarded-for'] || request.socket.remoteAddress || ''
        };
        agentWss.handleUpgrade(request, socket, head, (ws) => agentWss.emit('connection', ws, request));
    } catch {
        socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
        socket.destroy();
    }
}

async function handleViewerUpgrade(request, socket, head) {
    try {
        const url = new URL(request.url, `http://${request.headers.host}`);
        const token = url.searchParams.get('token');
        if (!token) throw new Error('Token requerido');
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        if (payload.purpose !== 'cctv_stream' || !payload.cameraId || !payload.companyId || !payload.branchId) {
            throw new Error('Token inválido');
        }
        if (payload.sessionId) {
            const sessionStatus = await checkSessionStatus(payload.sessionId, payload.userId);
            if (!sessionStatus.valid) throw new Error('Sesión finalizada');
        }
        request.cctvViewerContext = payload;
        viewerWss.handleUpgrade(request, socket, head, (ws) => viewerWss.emit('connection', ws, request));
    } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
    }
}

module.exports = {
    getOrGenerateAgentKey,
    rotateAgentKey,
    getLiveAgentInfo,
    getBranchAgentStatus,
    getConnectedBranchKeys,
    setHealthCallbacks,
    sendRpcToBranch,
    streamClipFromBranch,
    parseBinaryFrame,
    handleAgentUpgrade,
    handleViewerUpgrade,
    _internal: { connectedAgents, activeSessions, activeClipStreams, stopSession, branchKey, MAX_SESSIONS_PER_USER, MAX_SESSIONS_PER_BRANCH }
};
