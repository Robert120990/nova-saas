const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const { getAccess, hasPermission } = require('./eggAccess.service');
const telemetry = require('./eggTelemetry.service');
const { checkSessionStatus } = require('../middlewares/auth');
const releaseStateService = require('./releaseState.service');
const companyClients = new Map();
const userClients = new Map();
let currentAppVersion = 'unknown';
function add(map, key, socket) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(socket);
}
function remove(map, key, socket) {
    map.get(key)?.delete(socket);
    if (map.get(key)?.size === 0) map.delete(key);
}
function send(clients, event, data) {
    const payload = JSON.stringify({ event, data });
    for (const socket of clients || []) if (socket.readyState === WebSocket.OPEN) socket.send(payload);
}
const fusionAgent = require('./fusionAgent.service');
const cctvAgent = require('./cctv/cctvAgent.service');
const sipeAgentHub = require('./sipeAgent/sipeAgentHub.service');
const forecourtWatchers = new Map();
const FUSION_MONITOR_PERMS = [
    'view_gas_fusion_monitor',
    'manage_fusion_settings',
    'manage_gas_readings_closure',
    'view_gas_readings_history',
    'manage_gas_closeouts',
    'manage_gas_settings'
];

function addForecourtWatcher(companyId, branchId, socket) {
    if (!branchId) return 0;
    const key = `${Number(companyId)}:${Number(branchId)}`;
    add(forecourtWatchers, key, socket);
    return forecourtWatchers.get(key)?.size || 0;
}

function removeForecourtWatcher(companyId, branchId, socket) {
    if (!branchId) return 0;
    const key = `${Number(companyId)}:${Number(branchId)}`;
    remove(forecourtWatchers, key, socket);
    return forecourtWatchers.get(key)?.size || 0;
}

function initWebSocket(server, appVersion = 'unknown') {
    currentAppVersion = appVersion;
    fusionAgent.setEventHandler((companyId, branchId, eventName, data) => {
        if (eventName === 'forecourt_pumps_update' || eventName === 'forecourt_transaction_new') {
            broadcastToCompany(companyId, eventName, { ...data, branchId: Number(branchId) });
        }
    });
    const wss = new WebSocket.Server({ noServer: true, maxPayload: 16 * 1024, handleProtocols: () => 'sipe' });
    server.on('upgrade', async (request, socket, head) => {
        try {
            const url = new URL(request.url, `http://${request.headers.host}`);
            if (url.pathname === '/ws/fusion-agent') {
                return await fusionAgent.handleUpgrade(request, socket, head);
            }
            if (url.pathname === '/ws/camera-agent') {
                return await cctvAgent.handleAgentUpgrade(request, socket, head);
            }
            if (url.pathname === '/ws/cctv-stream') {
                return await cctvAgent.handleViewerUpgrade(request, socket, head);
            }
            if (url.pathname === '/ws/sipe-agent') {
                return await sipeAgentHub.handleUpgrade(request, socket, head);
            }
            if (!['/ws/egg-industrial', '/ws/inventory', '/ws/notifications', '/ws/restaurant', '/ws/gas-forecourt'].includes(url.pathname)) return socket.destroy();
            const protocols = String(request.headers['sec-websocket-protocol'] || '').split(',').map(p => p.trim());
            const token = protocols.find(p => p.startsWith('auth.'))?.slice(5);
            if (!token || !protocols.includes('sipe')) throw new Error('Sesión requerida.');
            const user = jwt.verify(token, process.env.JWT_SECRET);
            if (user.session_id) {
                const sessionStatus = await checkSessionStatus(user.session_id, user.id);
                if (!sessionStatus.valid) throw new Error('Sesión finalizada.');
            }
            const companyId = Number(url.searchParams.get('company_id'));
            if (!Number.isInteger(companyId) || companyId <= 0) throw new Error('Empresa inválida.');
            const access = await getAccess(user, companyId);
            if (url.pathname === '/ws/egg-industrial' && !hasPermission(access, 'view_industrial_dashboard')) throw new Error('Sin permiso de panel.');
            if (url.pathname === '/ws/gas-forecourt' && !FUSION_MONITOR_PERMS.some(p => hasPermission(access, p))) throw new Error('Sin permiso de monitor de pista.');
            const branchId = Number(url.searchParams.get('branch_id')) || null;
            request.wsContext = { companyId, branchId, user, path: url.pathname };
            wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
        } catch {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy();
        }
    });
    wss.on('connection', (ws, req) => {
        const { companyId, branchId, user, path } = req.wsContext;
        ws.sessionId = user?.session_id ? Number(user.session_id) : null;
        add(companyClients, companyId, ws);
        if (user?.id) add(userClients, Number(user.id), ws);
        if (path === '/ws/gas-forecourt' && branchId) {
            const count = addForecourtWatcher(companyId, branchId, ws);
            if (count === 1) {
                const fusionFfc = require('./fusionFfc.service');
                fusionFfc.getFusionConfig(companyId, branchId)
                    .then(cfg => fusionAgent.notifyForecourtWatchers(companyId, branchId, count, cfg))
                    .catch(() => fusionAgent.notifyForecourtWatchers(companyId, branchId, count, {}));
            }
        }
        const versionPayload = releaseStateService.enrichVersionPayload(currentAppVersion);
        send([ws], 'app_version', versionPayload);
        if (path === '/ws/egg-industrial') send([ws], 'telemetry_initial', telemetry.stateFor(companyId));
        const expiry = setTimeout(() => ws.close(1008, 'Sesión expirada'), Math.min(Math.max(0, (user.exp * 1000) - Date.now()), 2147483647));
        ws.on('message', async message => {
            try {
                if (path !== '/ws/egg-industrial') return;
                const access = await getAccess(user, companyId);
                if (!hasPermission(access, 'manage_egg_telemetry_simulation')) return ws.close(1008, 'Sin permiso de simulación');
                const { event, data } = JSON.parse(message);
                send([ws], 'telemetry_update', telemetry.command(companyId, event, data));
            } catch { send([ws], 'command_error', { message: 'Comando inválido o no autorizado.' }); }
        });
        ws.on('close', () => {
            clearTimeout(expiry);
            remove(companyClients, companyId, ws);
            remove(userClients, Number(user.id), ws);
            if (path === '/ws/gas-forecourt' && branchId) {
                const remaining = removeForecourtWatcher(companyId, branchId, ws);
                if (remaining === 0) {
                    fusionAgent.notifyForecourtWatchers(companyId, branchId, 0);
                }
            }
        });
        ws.on('error', () => ws.close());
    });
}
const broadcastToCompany = (companyId, event, data) => send(companyClients.get(Number(companyId)), event, data);
const sendToUser = (userId, event, data) => send(userClients.get(Number(userId)), event, data);

function hasActiveSocketForSession(userId, sessionId) {
    const clients = userClients.get(Number(userId));
    if (!clients || !sessionId) return false;
    const targetId = Number(sessionId);
    for (const socket of clients) {
        if (socket.readyState === WebSocket.OPEN && socket.sessionId === targetId) {
            return true;
        }
    }
    return false;
}

function disconnectUserSessions(userId, { excludeSessionId = null, targetSessionIds = null, payload = null } = {}) {
    const clients = userClients.get(Number(userId));
    if (!clients || clients.size === 0) return 0;

    const targets = Array.isArray(targetSessionIds) ? new Set(targetSessionIds.map(Number)) : null;
    const excluded = excludeSessionId !== null && excludeSessionId !== undefined ? Number(excludeSessionId) : null;
    const rawPayload = payload ? JSON.stringify({ event: 'session_terminated', data: payload }) : null;
    let count = 0;

    for (const socket of Array.from(clients)) {
        const matches = targets
            ? targets.has(socket.sessionId)
            : (excluded === null || socket.sessionId !== excluded);
        if (!matches) continue;

        count += 1;
        if (socket.readyState === WebSocket.OPEN) {
            if (rawPayload) {
                try {
                    socket.send(rawPayload, () => {
                        try { socket.close(4001, 'Session terminated'); } catch { /* ignore */ }
                    });
                } catch {
                    try { socket.close(4001, 'Session terminated'); } catch { /* ignore */ }
                }
            } else {
                try { socket.close(4001, 'Session terminated'); } catch { /* ignore */ }
            }
        } else {
            try { socket.close(4001, 'Session terminated'); } catch { /* ignore */ }
        }
    }
    return count;
}

function broadcastToAll(event, data) { for (const clients of companyClients.values()) send(clients, event, data); }
function setAppVersion(version) { 
    currentAppVersion = version; 
    const payload = releaseStateService.enrichVersionPayload(version);
    broadcastToAll('app_version', payload); 
}
module.exports = {
    initWebSocket,
    broadcastToCompany,
    broadcastToAll,
    sendToUser,
    hasActiveSocketForSession,
    disconnectUserSessions,
    setAppVersion
};
