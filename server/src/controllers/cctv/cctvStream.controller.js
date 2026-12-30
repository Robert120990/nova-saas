const jwt = require('jsonwebtoken');
const pool = require('../../config/db');
const auditService = require('../../services/audit.service');
const { ensureBranchAccess } = require('./cctvCore.controller');
const {
    buildStreamUrl,
    decryptDevicePassword,
    validatePlaybackRange
} = require('../../services/cctv/rtspUrlBuilder.service');
const {
    getLiveAgentInfo,
    sendRpcToBranch,
    streamClipFromBranch
} = require('../../services/cctv/cctvAgent.service');
const { checkBranchHealth } = require('../../services/cctv/cctvHealthMonitor.service');

const MAX_CLIP_DURATION_MS = 10 * 60 * 1000;

async function loadCameraWithDevice(cameraId, companyId) {
    const [rows] = await pool.query(
        `SELECT c.*, d.nombre AS device_name, d.marca, d.ip, d.puerto_rtsp, d.puerto_http,
                d.usuario, d.password_enc, d.status AS device_status
         FROM cctv_cameras c
         JOIN cctv_devices d ON d.id = c.device_id
         WHERE c.id = ? AND c.company_id = ? LIMIT 1`,
        [cameraId, companyId]
    );
    return rows[0] || null;
}

const createStreamToken = async (req, res) => {
    try {
        const {
            camera_id,
            mode = 'live',
            profile = 'sub',
            playback_start = null,
            playback_end = null
        } = req.body || {};

        const camera = await loadCameraWithDevice(Number(camera_id), req.company_id);
        if (!camera) return res.status(404).json({ message: 'Cámara no encontrada' });
        if (!camera.activa || camera.device_status !== 'activo') {
            return res.status(400).json({ message: 'La cámara o grabador está inactivo' });
        }

        const access = await ensureBranchAccess(req, camera.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const cleanMode = mode === 'playback' ? 'playback' : 'live';
        const cleanProfile = profile === 'main' ? 'main' : 'sub';

        if (cleanMode === 'playback') {
            const rangeCheck = validatePlaybackRange(playback_start, playback_end);
            if (!rangeCheck.valid) {
                return res.status(400).json({ message: rangeCheck.error });
            }
        }

        const agent = getLiveAgentInfo(req.company_id, camera.branch_id);
        const token = jwt.sign(
            {
                purpose: 'cctv_stream',
                companyId: Number(req.company_id),
                branchId: Number(camera.branch_id),
                deviceId: Number(camera.device_id),
                cameraId: Number(camera.id),
                channel: Number(camera.channel),
                mode: cleanMode,
                profile: cleanProfile,
                playbackStart: cleanMode === 'playback' ? playback_start : null,
                playbackEnd: cleanMode === 'playback' ? playback_end : null,
                userId: Number(req.user?.id || 0),
                sessionId: req.user?.session_id || null
            },
            process.env.JWT_SECRET,
            { expiresIn: '5m' }
        );

        auditService.logAudit({
            company_id: req.company_id,
            user_id: req.user?.id || null,
            username: req.user?.username || req.user?.nombre || 'usuario',
            branch_id: camera.branch_id,
            entity_type: 'cctv_camera',
            entity_id: camera.id,
            action: cleanMode === 'playback' ? 'VIEW_PLAYBACK' : 'VIEW_LIVE',
            description: cleanMode === 'playback'
                ? `Reproducción grabación ${camera.device_name} - ${camera.nombre} (${playback_start} a ${playback_end})`
                : `Vista en vivo ${camera.device_name} - ${camera.nombre} (${cleanProfile.toUpperCase()})`,
            ip_address: req.ip
        });

        return res.json({
            token,
            wsPath: '/ws/cctv-stream',
            agentOnline: agent.online,
            mode: cleanMode,
            profile: cleanProfile,
            camera: {
                id: camera.id,
                nombre: camera.nombre,
                channel: camera.channel,
                device_name: camera.device_name,
                branch_id: camera.branch_id
            }
        });
    } catch (error) {
        console.error('[CCTV createStreamToken]:', error);
        return res.status(500).json({ message: 'Error al autorizar transmisión CCTV' });
    }
};

const probeDevice = async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT * FROM cctv_devices WHERE id = ? AND company_id = ? LIMIT 1',
            [deviceId, req.company_id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Grabador no encontrado' });
        const dev = rows[0];

        const access = await ensureBranchAccess(req, dev.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const password = decryptDevicePassword(dev.password_enc);
        const rtspUrl = buildStreamUrl({
            marca: dev.marca, ip: dev.ip, puerto_rtsp: dev.puerto_rtsp,
            usuario: dev.usuario, password, channel: 1, profile: 'sub', mode: 'live'
        });

        try {
            const result = await sendRpcToBranch(req.company_id, dev.branch_id, 'PROBE_DEVICE', {
                marca: dev.marca, ip: dev.ip, rtspPort: dev.puerto_rtsp, httpPort: dev.puerto_http || 80,
                user: dev.usuario, password, rtspUrl
            }, 14000);

            await pool.query(
                `UPDATE cctv_devices
                 SET last_probe_at = NOW(), last_probe_ok = ?, last_probe_ms = ?, last_probe_error = ?
                 WHERE id = ? AND company_id = ?`,
                [result.ok ? 1 : 0, result.ms || null, result.error ? String(result.error).slice(0, 250) : null, deviceId, req.company_id]
            );
            return res.json(result);
        } catch (rpcErr) {
            await pool.query(
                `UPDATE cctv_devices
                 SET last_probe_at = NOW(), last_probe_ok = 0, last_probe_ms = NULL, last_probe_error = ?
                 WHERE id = ? AND company_id = ?`,
                [String(rpcErr.message).slice(0, 250), deviceId, req.company_id]
            );
            return res.status(503).json({ ok: false, error: rpcErr.message });
        }
    } catch (error) {
        console.error('[CCTV probeDevice]:', error);
        return res.status(500).json({ message: 'Error al probar conexión con el grabador' });
    }
};

const captureSnapshot = async (req, res) => {
    try {
        const camera = await loadCameraWithDevice(Number(req.params.id), req.company_id);
        if (!camera) return res.status(404).json({ message: 'Cámara no encontrada' });
        const access = await ensureBranchAccess(req, camera.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const password = decryptDevicePassword(camera.password_enc);
        const profile = req.query.profile === 'main' ? 'main' : 'sub';
        const rtspUrl = buildStreamUrl({
            marca: camera.marca, ip: camera.ip, puerto_rtsp: camera.puerto_rtsp,
            usuario: camera.usuario, password, channel: camera.channel,
            profile, mode: 'live',
            rtsp_path_main: camera.rtsp_path_main, rtsp_path_sub: camera.rtsp_path_sub
        });

        const result = await sendRpcToBranch(req.company_id, camera.branch_id, 'SNAPSHOT', {
            marca: camera.marca, ip: camera.ip, httpPort: camera.puerto_http || 80,
            user: camera.usuario, password, channel: camera.channel, profile, rtspUrl
        }, 12000);
        const buffer = Buffer.from(result.base64, 'base64');

        auditService.logAudit({
            company_id: req.company_id,
            user_id: req.user?.id || null,
            username: req.user?.username || req.user?.nombre || 'usuario',
            branch_id: camera.branch_id,
            entity_type: 'cctv_camera',
            entity_id: camera.id,
            action: 'SNAPSHOT',
            description: `Captura snapshot de ${camera.device_name} - ${camera.nombre}`,
            ip_address: req.ip
        });

        res.setHeader('Content-Type', result.contentType || 'image/jpeg');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(buffer);
    } catch (error) {
        console.error('[CCTV captureSnapshot]:', error);
        return res.status(503).json({ message: error.message || 'No se pudo obtener captura' });
    }
};

const searchRecordings = async (req, res) => {
    try {
        const camera = await loadCameraWithDevice(Number(req.params.id), req.company_id);
        if (!camera) return res.status(404).json({ message: 'Cámara no encontrada' });
        const access = await ensureBranchAccess(req, camera.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const { start, end } = req.body || {};
        const rangeCheck = validatePlaybackRange(start, end);
        if (!rangeCheck.valid) {
            return res.status(400).json({ message: rangeCheck.error });
        }

        const password = decryptDevicePassword(camera.password_enc);
        const result = await sendRpcToBranch(req.company_id, camera.branch_id, 'SEARCH_RECORDINGS', {
            ip: camera.ip, httpPort: camera.puerto_http || 80, user: camera.usuario, password,
            channel: camera.channel, startIso: rangeCheck.start.iso, endIso: rangeCheck.end.iso
        }, 18000);

        return res.json(result);
    } catch (error) {
        console.error('[CCTV searchRecordings]:', error);
        return res.status(503).json({ supported: false, segments: [], hint: error.message });
    }
};

const getRecordingDays = async (req, res) => {
    try {
        const camera = await loadCameraWithDevice(Number(req.params.id), req.company_id);
        if (!camera) return res.status(404).json({ message: 'Cámara no encontrada' });
        if (!camera.activa || camera.device_status !== 'activo') {
            return res.status(400).json({ message: 'La cámara o grabador está inactivo' });
        }
        const access = await ensureBranchAccess(req, camera.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const year = Number(req.query.year);
        const month = Number(req.query.month);
        if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
            return res.status(400).json({ message: 'Año o mes inválido (year: 2000-2100, month: 1-12).' });
        }

        const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const password = decryptDevicePassword(camera.password_enc);
        const result = await sendRpcToBranch(req.company_id, camera.branch_id, 'RECORDING_DAYS', {
            ip: camera.ip, httpPort: camera.puerto_http || 80, user: camera.usuario, password,
            channel: camera.channel, year, month
        }, 20000);

        return res.json({
            supported: Boolean(result?.supported),
            year,
            month,
            totalDays: result?.totalDays || totalDays,
            daysWithRecording: Array.isArray(result?.daysWithRecording) ? result.daysWithRecording : [],
            method: result?.method || null,
            hint: result?.hint || null
        });
    } catch (error) {
        console.error('[CCTV getRecordingDays]:', error);
        return res.status(503).json({
            supported: false,
            year: Number(req.query.year) || null,
            month: Number(req.query.month) || null,
            totalDays: 31,
            daysWithRecording: [],
            hint: error.message
        });
    }
};

const downloadClip = async (req, res) => {
    try {
        const camera = await loadCameraWithDevice(Number(req.params.id), req.company_id);
        if (!camera) return res.status(404).json({ message: 'Cámara no encontrada' });
        if (!camera.activa || camera.device_status !== 'activo') {
            return res.status(400).json({ message: 'La cámara o grabador está inactivo' });
        }
        const access = await ensureBranchAccess(req, camera.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const { start, end } = req.body || {};
        const rangeCheck = validatePlaybackRange(start, end);
        if (!rangeCheck.valid) {
            return res.status(400).json({ message: rangeCheck.error });
        }
        const durationMs = rangeCheck.end.dt.getTime() - rangeCheck.start.dt.getTime();
        if (durationMs > MAX_CLIP_DURATION_MS) {
            return res.status(400).json({
                message: 'El rango máximo para descarga directa es de 10 minutos. Seleccione un intervalo más corto.'
            });
        }

        const password = decryptDevicePassword(camera.password_enc);
        const rtspUrl = buildStreamUrl({
            marca: camera.marca, ip: camera.ip, puerto_rtsp: camera.puerto_rtsp,
            usuario: camera.usuario, password, channel: camera.channel,
            profile: 'main', mode: 'playback',
            playbackStart: rangeCheck.start.iso, playbackEnd: rangeCheck.end.iso
        });
        const maxSeconds = Math.max(5, Math.ceil(durationMs / 1000));
        const safeCam = String(camera.nombre || `CH${camera.channel}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
        const stamp = rangeCheck.start.iso.replace(/[-:]/g, '').replace('T', '_');
        const filename = `CCTV_${safeCam}_${stamp}.mp4`;

        auditService.logAudit({
            company_id: req.company_id,
            user_id: req.user?.id || null,
            username: req.user?.username || req.user?.nombre || 'usuario',
            branch_id: camera.branch_id,
            entity_type: 'cctv_camera',
            entity_id: camera.id,
            action: 'DOWNLOAD_CLIP',
            description: `Descarga clip MP4 ${camera.device_name} - ${camera.nombre} (${rangeCheck.start.iso} a ${rangeCheck.end.iso})`,
            ip_address: req.ip
        });

        return streamClipFromBranch(req.company_id, camera.branch_id, {
            ip: camera.ip,
            httpPort: camera.puerto_http || 80,
            user: camera.usuario,
            password,
            channel: camera.channel,
            startIso: rangeCheck.start.iso,
            endIso: rangeCheck.end.iso,
            rtspUrl,
            maxSeconds
        }, res, filename);
    } catch (error) {
        console.error('[CCTV downloadClip]:', error);
        if (!res.headersSent) {
            return res.status(503).json({ message: error.message || 'No se pudo descargar el clip' });
        }
        return res.end();
    }
};

const runBranchHealthCheck = async (req, res) => {
    try {
        const branchId = Number(req.params.branchId);
        if (!branchId) return res.status(400).json({ message: 'branchId requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const summary = await checkBranchHealth(req.company_id, branchId);
        return res.json(summary);
    } catch (error) {
        console.error('[CCTV runBranchHealthCheck]:', error);
        return res.status(503).json({ message: error.message || 'No se pudo verificar el estado de las cámaras' });
    }
};

module.exports = {
    createStreamToken,
    probeDevice,
    captureSnapshot,
    searchRecordings,
    getRecordingDays,
    downloadClip,
    runBranchHealthCheck
};
