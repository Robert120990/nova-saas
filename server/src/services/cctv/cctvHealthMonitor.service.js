const pool = require('../../config/db');
const notificationService = require('../notification.service');
const telegramService = require('../telegram.service');
const { decryptDevicePassword } = require('./rtspUrlBuilder.service');
const cctvAgent = require('./cctvAgent.service');

const ALERT_COOLDOWN_MS = 30 * 60 * 1000;
const HEALTH_POLL_INTERVAL_MS = 5 * 60 * 1000;

let monitorTimer = null;
let checkInFlight = false;

function getWsHelpers() {
    try {
        return require('../websocket.service');
    } catch {
        return { sendToUser: () => {}, broadcastToCompany: () => {} };
    }
}

async function ensureColumn(table, column, definition) {
    const [rows] = await pool.query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
        [table, column]
    );
    if (rows.length === 0) {
        await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

async function ensureCctvHealthSchema() {
    await ensureColumn('cctv_cameras', 'last_health_status', "ENUM('unknown','online','offline') NOT NULL DEFAULT 'unknown'");
    await ensureColumn('cctv_cameras', 'last_health_at', 'DATETIME NULL');
    await ensureColumn('cctv_cameras', 'last_health_error', 'VARCHAR(255) NULL');
    await ensureColumn('cctv_cameras', 'last_alert_at', 'DATETIME NULL');

    const [actExists] = await pool.query(
        "SELECT id FROM notification_actions WHERE code = 'cctv_camera_offline' LIMIT 1"
    );
    if (actExists.length === 0) {
        await pool.query(
            `INSERT INTO notification_actions
             (code, name, description, category, icon, color, available_variables, default_title_template, default_body_template, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
                'cctv_camera_offline',
                'Cámara CCTV sin señal / fuera de línea',
                'Notifica cuando una cámara o grabador DVR/NVR deja de responder o pierde señal.',
                'seguridad',
                'VideoOff',
                '#e11d48',
                JSON.stringify(['sucursal', 'grabador', 'camara', 'canal', 'motivo', 'fecha']),
                '⚠️ Cámara sin señal: {{camara}}',
                'La cámara {{camara}} (CH {{canal}} - {{grabador}}) en {{sucursal}} dejó de funcionar. Motivo: {{motivo}}'
            ]
        );
    }

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Seguridad' AND parent_id IS NULL LIMIT 1"
    );
    const parentId = parentRows[0]?.id || 114;
    const [viewRows] = await pool.query(
        "SELECT id FROM menu_items WHERE permission_key = 'view_cctv_cameras' LIMIT 1"
    );
    if (viewRows.length === 0) {
        await pool.query(
            `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, hide_in_menu, is_active)
             VALUES (?, 'Ver Cámaras / Monitoreo', '/seguridad/camaras', 'Video', 'view_cctv_cameras', 8, 0, 1)`,
            [parentId]
        );
    }
    await pool.query(
        "UPDATE menu_items SET is_active = 0, hide_in_menu = 1 WHERE permission_key = 'manage_cctv_cameras'"
    );
}

function parsePerms(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const p = JSON.parse(raw);
            return Array.isArray(p) ? p : [];
        } catch {
            return [];
        }
    }
    return [];
}

async function resolveAlertRecipients(companyId, branchId) {
    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
    const allowedRoleIds = new Set();
    for (const r of roles) {
        if (r.name === 'SuperAdmin' || r.name === 'Admin' || parsePerms(r.permissions).includes('view_cctv_cameras')) {
            allowedRoleIds.add(Number(r.id));
        }
    }
    if (allowedRoleIds.size === 0) return [];

    const [users] = await pool.query(
        `SELECT DISTINCT u.id, ue.role_id, r.name AS role_name
         FROM users u
         JOIN usuario_empresa ue ON ue.usuario_id = u.id AND ue.empresa_id = ? AND ue.has_access = 1
         JOIN roles r ON r.id = ue.role_id
         LEFT JOIN usuario_sucursal us ON us.usuario_id = u.id AND us.sucursal_id = ?
         WHERE u.status = 'activo'
           AND (r.name = 'SuperAdmin' OR us.sucursal_id IS NOT NULL)`,
        [companyId, branchId]
    );
    return users
        .filter(u => allowedRoleIds.has(Number(u.role_id)) || u.role_name === 'SuperAdmin' || u.role_name === 'Admin')
        .map(u => Number(u.id));
}

async function notifyCameraOffline({ companyId, branchId, branchName, deviceName, cameraId, cameraName, channel, reason }) {
    const safeReason = String(reason || 'Sin señal de video').slice(0, 240);
    const [camRows] = await pool.query(
        'SELECT last_alert_at FROM cctv_cameras WHERE id = ? AND company_id = ? LIMIT 1',
        [cameraId, companyId]
    );
    if (!camRows.length) return false;

    const lastAlert = camRows[0].last_alert_at ? new Date(camRows[0].last_alert_at).getTime() : 0;
    const withinCooldown = lastAlert > 0 && (Date.now() - lastAlert) < ALERT_COOLDOWN_MS;

    await pool.query(
        `UPDATE cctv_cameras
         SET last_health_status = 'offline', last_health_at = NOW(), last_health_error = ?
         ${withinCooldown ? '' : ', last_alert_at = NOW()'}
         WHERE id = ? AND company_id = ?`,
        [safeReason, cameraId, companyId]
    );

    if (withinCooldown) return false;

    const title = `⚠️ Cámara sin señal: ${cameraName}`;
    const message = `${deviceName} · CH ${channel} (${branchName || `Sucursal ${branchId}`}) dejó de funcionar. Motivo: ${safeReason}`;
    const link = '/seguridad/camaras';
    const { sendToUser, broadcastToCompany } = getWsHelpers();

    try {
        const recipients = await resolveAlertRecipients(companyId, branchId);
        for (const uid of recipients) {
            const [res] = await pool.query(
                `INSERT INTO notifications (company_id, user_id, rule_id, action_code, title, message, link)
                 VALUES (?, ?, NULL, 'cctv_camera_offline', ?, ?, ?)`,
                [companyId, uid, title, message, link]
            );
            sendToUser(uid, 'new_notification', {
                id: res.insertId,
                action_code: 'cctv_camera_offline',
                title,
                message,
                link,
                is_read: false,
                created_at: new Date().toISOString()
            });
        }
    } catch (err) {
        console.error('[CctvHealth] Error enviando notificaciones internas:', err.message);
    }

    try {
        broadcastToCompany(companyId, 'cctv_camera_alert', {
            cameraId, branchId, deviceName, cameraName, channel,
            status: 'offline', reason: safeReason, at: new Date().toISOString()
        });
    } catch { /* ignore */ }

    notificationService.notify('cctv_camera_offline', companyId, branchId, {
        sucursal: branchName || `Sucursal ${branchId}`,
        grabador: deviceName,
        camara: cameraName,
        canal: String(channel),
        motivo: safeReason,
        fecha: new Date().toLocaleString('es-SV'),
        link
    }).catch(() => {});

    try {
        const [chats] = await pool.query(
            `SELECT chat_id FROM telegram_chat_bindings
             WHERE (company_id = ? OR company_id IS NULL)
               AND (branch_id = ? OR branch_id IS NULL)
               AND receive_alerts = 1`,
            [companyId, branchId]
        );
        for (const chat of chats) {
            telegramService.sendMessage(chat.chat_id, `⚠️ *${title}*\n${message}`).catch(() => {});
        }
    } catch { /* ignore */ }

    return true;
}

async function markCameraOnline(companyId, cameraId) {
    if (!companyId || !cameraId) return;
    await pool.query(
        `UPDATE cctv_cameras
         SET last_health_status = 'online', last_health_at = NOW(), last_health_error = NULL
         WHERE id = ? AND company_id = ?`,
        [cameraId, companyId]
    );
}

async function reportStreamFailure({ companyId, branchId, cameraId, error }) {
    if (!companyId || !cameraId || !error) return;
    if (/detenido por usuario|cerrada|reemplazad/i.test(String(error))) return;
    const [rows] = await pool.query(
        `SELECT c.id, c.nombre, c.channel, d.nombre AS device_name, b.nombre AS branch_name
         FROM cctv_cameras c
         JOIN cctv_devices d ON d.id = c.device_id
         JOIN branches b ON b.id = c.branch_id
         WHERE c.id = ? AND c.company_id = ? LIMIT 1`,
        [cameraId, companyId]
    );
    if (!rows.length) return;
    const r = rows[0];
    await notifyCameraOffline({
        companyId,
        branchId,
        branchName: r.branch_name,
        deviceName: r.device_name,
        cameraId: r.id,
        cameraName: r.nombre,
        channel: r.channel,
        reason: error
    });
}

async function checkBranchHealth(companyId, branchId) {
    const [devices] = await pool.query(
        `SELECT d.*, b.nombre AS branch_name
         FROM cctv_devices d
         JOIN branches b ON b.id = d.branch_id
         WHERE d.company_id = ? AND d.branch_id = ? AND d.status = 'activo'`,
        [companyId, branchId]
    );
    if (!devices.length) return { checked: 0, online: 0, offline: 0, unknown: 0, alertsSent: 0 };

    const [cameras] = await pool.query(
        `SELECT id, device_id, channel, nombre
         FROM cctv_cameras
         WHERE company_id = ? AND branch_id = ? AND activa = 1`,
        [companyId, branchId]
    );

    const payloadDevices = devices.map(d => ({
        id: d.id,
        nombre: d.nombre,
        marca: d.marca,
        ip: d.ip,
        puerto_rtsp: d.puerto_rtsp,
        puerto_http: d.puerto_http,
        usuario: d.usuario,
        password: decryptDevicePassword(d.password_enc),
        channels: cameras.filter(c => Number(c.device_id) === Number(d.id)).map(c => Number(c.channel))
    }));

    const rpcData = await cctvAgent.sendRpcToBranch(companyId, branchId, 'HEALTH_CHECK_CAMERAS', { devices: payloadDevices }, 20000);
    const devResultMap = new Map((rpcData?.devices || []).map(r => [Number(r.deviceId), r]));
    const devInfoMap = new Map(devices.map(d => [Number(d.id), d]));

    let online = 0, offline = 0, unknown = 0, alertsSent = 0;
    for (const devRes of rpcData?.devices || []) {
        await pool.query(
            `UPDATE cctv_devices
             SET last_probe_at = NOW(), last_probe_ok = ?, last_probe_ms = ?, last_probe_error = ?
             WHERE id = ? AND company_id = ?`,
            [devRes.ok ? 1 : 0, devRes.ms || null, devRes.error ? String(devRes.error).slice(0, 250) : null, devRes.deviceId, companyId]
        );
    }

    for (const cam of cameras) {
        const devRes = devResultMap.get(Number(cam.device_id));
        const devInfo = devInfoMap.get(Number(cam.device_id));
        const chState = devRes?.channels?.[cam.channel] || { status: 'unknown', reason: null };

        if (chState.status === 'online') {
            online += 1;
            await markCameraOnline(companyId, cam.id);
        } else if (chState.status === 'offline') {
            offline += 1;
            const sent = await notifyCameraOffline({
                companyId,
                branchId,
                branchName: devInfo?.branch_name,
                deviceName: devInfo?.nombre || 'DVR',
                cameraId: cam.id,
                cameraName: cam.nombre,
                channel: cam.channel,
                reason: chState.reason || devRes?.error || 'Sin señal'
            });
            if (sent) alertsSent += 1;
        } else {
            unknown += 1;
        }
    }

    return { checked: cameras.length, online, offline, unknown, alertsSent, checkedAt: rpcData?.checkedAt || new Date().toISOString() };
}

async function runPeriodicHealthChecks() {
    if (checkInFlight) return;
    checkInFlight = true;
    try {
        const keys = cctvAgent.getConnectedBranchKeys();
        for (const key of keys) {
            const [companyId, branchId] = key.split(':').map(Number);
            if (!companyId || !branchId) continue;
            try {
                await checkBranchHealth(companyId, branchId);
            } catch (err) {
                console.warn(`[CctvHealth] Error verificando sucursal ${key}:`, err.message);
            }
        }
    } finally {
        checkInFlight = false;
    }
}

function startCctvHealthMonitor() {
    cctvAgent.setHealthCallbacks({
        onStreamFailure: (info) => reportStreamFailure(info).catch(() => {}),
        onStreamOnline: ({ companyId, cameraId }) => markCameraOnline(companyId, cameraId).catch(() => {})
    });
    if (monitorTimer) return;
    monitorTimer = setInterval(runPeriodicHealthChecks, HEALTH_POLL_INTERVAL_MS);
    if (typeof monitorTimer.unref === 'function') monitorTimer.unref();
}

function stopCctvHealthMonitor() {
    if (monitorTimer) {
        clearInterval(monitorTimer);
        monitorTimer = null;
    }
}

module.exports = {
    ensureCctvHealthSchema,
    notifyCameraOffline,
    markCameraOnline,
    reportStreamFailure,
    checkBranchHealth,
    startCctvHealthMonitor,
    stopCctvHealthMonitor
};
