const WebSocket = require('ws');
const cctvAgent = require('../cctv/cctvAgent.service');
const fusionAgent = require('../fusionAgent.service');
const manifestService = require('./sipeAgentManifest.service');
const discoveryService = require('./sipeAgentDiscovery.service');

const SINGLETON_MODULES = ['cctv', 'fusion', 'biometric'];
const STALE_NODE_MS = 65 * 1000;
const RECONCILE_INTERVAL_MS = 30 * 1000;

// Map<branchKey, Map<machineId, NodeRecord>>
const connectedNodes = new Map();
// Map<branchKey, { cctv: machineId|null, fusion: machineId|null, biometric: machineId|null }>
const branchLeases = new Map();
// Map<branchKey, Promise> para evitar reconciliaciones concurrentes en la misma sucursal
const reconcilingLocks = new Map();

const hubWss = new WebSocket.Server({
    noServer: true,
    maxPayload: 512 * 1024,
    handleProtocols: (protocols) => (protocols.has('sipe-agent') ? 'sipe-agent' : false)
});

function branchKey(companyId, branchId) {
    return `${Number(companyId)}:${Number(branchId)}`;
}

function getBranchNodeMap(key) {
    if (!connectedNodes.has(key)) connectedNodes.set(key, new Map());
    return connectedNodes.get(key);
}

function getOnlineNodes(companyId, branchId) {
    const map = connectedNodes.get(branchKey(companyId, branchId));
    if (!map) return [];
    const list = [];
    for (const node of map.values()) {
        if (node.ws && node.ws.readyState === WebSocket.OPEN) {
            list.push(node);
        }
    }
    return list;
}

function safeSend(ws, obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(obj)); } catch { /* ignore */ }
    }
}

/**
 * Evita conflicto con agentes legados (camera-agent / fusion-agent) instalados aparte:
 * si ya hay un conector legado activo y ningún nodo unificado posee el lease todavía,
 * mantenemos los nodos unificados en STANDBY hasta que el legado se apague.
 */
function hasExternalLegacyAgent(moduleName, companyId, branchId, currentLeaseHolder) {
    if (currentLeaseHolder) return false;
    if (moduleName === 'cctv') {
        return Boolean(cctvAgent.getLiveAgentInfo(companyId, branchId)?.online);
    }
    if (moduleName === 'fusion') {
        return Boolean(fusionAgent.isAgentConnected(companyId, branchId));
    }
    return false;
}

function electLeaderForModule(onlineNodes, currentHolderId, preferredLeaderId) {
    if (!onlineNodes.length) return null;

    if (preferredLeaderId) {
        const preferred = onlineNodes.find(n => n.machineId === preferredLeaderId);
        if (preferred) return preferred.machineId;
    }

    // Sticky: conservar líder actual mientras siga en línea para evitar saltos innecesarios
    if (currentHolderId) {
        const current = onlineNodes.find(n => n.machineId === currentHolderId);
        if (current) return current.machineId;
    }

    // Determinista: la PC que lleva más tiempo conectada en línea asume automáticamente
    const sorted = [...onlineNodes].sort((a, b) => a.connectedAtMs - b.connectedAtMs);
    return sorted[0].machineId;
}

async function runReconcileBranch(companyId, branchId) {
    const key = branchKey(companyId, branchId);
    const onlineNodes = getOnlineNodes(companyId, branchId);
    const prevLeases = branchLeases.get(key) || { cctv: null, fusion: null, biometric: null };

    if (!onlineNodes.length) {
        branchLeases.set(key, { cctv: null, fusion: null, biometric: null });
        return;
    }

    const [agentRow, services] = await Promise.all([
        discoveryService.getBranchAgentRow(companyId, branchId),
        discoveryService.discoverBranchServices(companyId, branchId)
    ]);

    const preferredLeaderId = agentRow?.preferred_leader_machine_id || null;
    const nextLeases = { cctv: null, fusion: null, biometric: null };
    const legacyExternal = { cctv: false, fusion: false, biometric: false };

    for (const modName of SINGLETON_MODULES) {
        if (!services[modName]?.enabled) {
            nextLeases[modName] = null;
            continue;
        }
        const prevHolder = prevLeases[modName];
        const prevStillOnline = Boolean(prevHolder && onlineNodes.some(n => n.machineId === prevHolder));
        const activeHolder = prevStillOnline ? prevHolder : null;

        if (hasExternalLegacyAgent(modName, companyId, branchId, activeHolder)) {
            legacyExternal[modName] = true;
            nextLeases[modName] = null;
            continue;
        }
        nextLeases[modName] = electLeaderForModule(onlineNodes, activeHolder, preferredLeaderId);
    }

    branchLeases.set(key, nextLeases);
    const manifest = manifestService.getManifest();

    for (const node of onlineNodes) {
        const desiredModules = {
            print: { role: 'ACTIVE', enabled: true, scope: 'workstation' }
        };
        const nodeActiveLeases = { print: 'ACTIVE' };

        for (const modName of SINGLETON_MODULES) {
            if (!services[modName]?.enabled) {
                desiredModules[modName] = { role: 'DISABLED', enabled: false };
                nodeActiveLeases[modName] = 'DISABLED';
            } else if (legacyExternal[modName]) {
                desiredModules[modName] = { role: 'STANDBY', enabled: true, reason: 'legacy_active' };
                nodeActiveLeases[modName] = 'STANDBY_LEGACY';
            } else if (nextLeases[modName] === node.machineId) {
                desiredModules[modName] = {
                    role: 'ACTIVE',
                    enabled: true,
                    config: services[modName].config
                };
                nodeActiveLeases[modName] = 'ACTIVE';
            } else {
                desiredModules[modName] = {
                    role: 'STANDBY',
                    enabled: true,
                    leaderMachineId: nextLeases[modName]
                };
                nodeActiveLeases[modName] = 'STANDBY';
            }
        }

        node.activeLeases = nodeActiveLeases;
        safeSend(node.ws, {
            type: 'DESIRED_STATE',
            companyId: Number(companyId),
            branchId: Number(branchId),
            machineId: node.machineId,
            manifest,
            modules: desiredModules
        });

        discoveryService.upsertNodeHeartbeat(node).catch(() => {});
    }
}

function reconcileBranch(companyId, branchId) {
    const key = branchKey(companyId, branchId);
    const prev = reconcilingLocks.get(key) || Promise.resolve();
    const next = prev
        .catch(() => {})
        .then(() => runReconcileBranch(companyId, branchId))
        .catch((err) => {
            console.warn(`[SipeAgentHub] Error reconciliando sucursal ${key}:`, err.message);
        });
    reconcilingLocks.set(key, next);
    return next;
}

hubWss.on('connection', (ws, req) => {
    const ctx = req.sipeAgentContext;
    const key = branchKey(ctx.companyId, ctx.branchId);
    const nodeMap = getBranchNodeMap(key);

    // Si la MISMA PC (mismo machineId) reconecta, cerrar su socket anterior limpiamente
    const prevSameMachine = nodeMap.get(ctx.machineId);
    if (prevSameMachine && prevSameMachine.ws !== ws && prevSameMachine.ws.readyState === WebSocket.OPEN) {
        try { prevSameMachine.ws.close(1000, 'Reconexión de misma PC'); } catch { /* ignore */ }
    }

    const node = {
        ws,
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        machineId: ctx.machineId,
        hostname: ctx.hostname,
        osUser: ctx.osUser,
        platform: ctx.platform,
        localIp: ctx.localIp,
        remoteIp: ctx.remoteIp,
        agentVersion: ctx.agentVersion,
        nodeVersion: ctx.nodeVersion,
        connectedAt: new Date().toISOString(),
        connectedAtMs: Date.now(),
        lastPing: Date.now(),
        modulesStatus: {},
        activeLeases: {}
    };

    nodeMap.set(ctx.machineId, node);
    console.log(`[SipeAgentHub] PC conectada [${key}] ${node.hostname || node.machineId} (v${node.agentVersion || '?'}) · Total en sucursal: ${nodeMap.size}`);

    safeSend(ws, {
        type: 'CONNECTED',
        message: 'Conectado a SIPE Agent Hub Unificado',
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        machineId: ctx.machineId,
        manifest: manifestService.getManifest()
    });

    reconcileBranch(ctx.companyId, ctx.branchId);

    ws.on('message', (raw) => {
        try {
            const msg = JSON.parse(raw.toString('utf8'));
            if (msg.type === 'PING' || msg.type === 'STATUS_REPORT') {
                node.lastPing = Date.now();
                if (msg.modulesStatus && typeof msg.modulesStatus === 'object') {
                    node.modulesStatus = msg.modulesStatus;
                }
                if (msg.agentVersion) node.agentVersion = String(msg.agentVersion).slice(0, 32);
                if (msg.localIp) node.localIp = String(msg.localIp).slice(0, 64);
                if (msg.hostname) node.hostname = String(msg.hostname).slice(0, 120);

                if (msg.type === 'PING') {
                    safeSend(ws, {
                        type: 'PONG',
                        manifest: manifestService.getManifest()
                    });
                }
                discoveryService.upsertNodeHeartbeat(node).catch(() => {});
            }
        } catch { /* ignore invalid JSON */ }
    });

    ws.on('close', () => {
        const current = nodeMap.get(ctx.machineId);
        if (current && current.ws === ws) {
            nodeMap.delete(ctx.machineId);
            console.log(`[SipeAgentHub] PC desconectada [${key}] ${node.hostname || node.machineId} · Restantes: ${nodeMap.size}`);
            // Failover automático inmediato si esta PC era líder de algún módulo
            reconcileBranch(ctx.companyId, ctx.branchId);
        }
    });

    ws.on('error', () => {
        try { ws.close(); } catch { /* ignore */ }
    });
});

async function handleUpgrade(request, socket, head) {
    try {
        const url = new URL(request.url, `http://${request.headers.host}`);
        const protocols = String(request.headers['sec-websocket-protocol'] || '').split(',').map(p => p.trim());
        const protoKey = protocols.find(p => p.startsWith('key.'))?.slice(4) || '';
        const providedKey = String(protoKey || request.headers['x-agent-key'] || url.searchParams.get('key') || '').trim();
        if (!providedKey) {
            socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
            return socket.destroy();
        }
        const auth = await discoveryService.authenticateByKey(providedKey);
        if (!auth) {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return socket.destroy();
        }
        const machineId = String(url.searchParams.get('machine_id') || '').trim().slice(0, 80);
        if (!machineId) {
            socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
            return socket.destroy();
        }

        request.sipeAgentContext = {
            companyId: auth.companyId,
            branchId: auth.branchId,
            machineId,
            hostname: String(url.searchParams.get('hostname') || '').trim().slice(0, 120) || 'PC-Local',
            osUser: String(url.searchParams.get('os_user') || '').trim().slice(0, 100),
            platform: String(url.searchParams.get('platform') || '').trim().slice(0, 40),
            localIp: String(url.searchParams.get('local_ip') || '').trim().slice(0, 64),
            agentVersion: String(url.searchParams.get('version') || '').trim().slice(0, 32),
            nodeVersion: String(url.searchParams.get('node_version') || '').trim().slice(0, 32),
            remoteIp: String(request.headers['x-forwarded-for'] || request.socket.remoteAddress || '').split(',')[0].trim()
        };

        hubWss.handleUpgrade(request, socket, head, (ws) => hubWss.emit('connection', ws, request));
    } catch (err) {
        console.error('[SipeAgentHub] Error en upgrade:', err.message);
        socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
        socket.destroy();
    }
}

async function getBranchOverview(companyId, branchId) {
    const key = branchKey(companyId, branchId);
    const [agentRow, dbNodes, services] = await Promise.all([
        discoveryService.getBranchAgentRow(companyId, branchId),
        discoveryService.listBranchNodesFromDb(companyId, branchId),
        discoveryService.discoverBranchServices(companyId, branchId)
    ]);
    const onlineNodes = getOnlineNodes(companyId, branchId);
    const onlineMap = new Map(onlineNodes.map(n => [n.machineId, n]));
    const leases = branchLeases.get(key) || { cctv: null, fusion: null, biometric: null };

    const mergedNodes = [];
    const seen = new Set();

    for (const live of onlineNodes) {
        seen.add(live.machineId);
        mergedNodes.push({
            machineId: live.machineId,
            hostname: live.hostname,
            osUser: live.osUser,
            platform: live.platform,
            localIp: live.localIp,
            remoteIp: live.remoteIp,
            agentVersion: live.agentVersion,
            nodeVersion: live.nodeVersion,
            online: true,
            connectedAt: live.connectedAt,
            lastSeenAt: new Date(live.lastPing).toISOString(),
            modulesStatus: live.modulesStatus || {},
            activeLeases: live.activeLeases || {}
        });
    }

    for (const row of dbNodes) {
        if (seen.has(row.machineId)) continue;
        mergedNodes.push({
            ...row,
            online: false,
            connectedAt: null
        });
    }

    return {
        companyId: Number(companyId),
        branchId: Number(branchId),
        hasKey: Boolean(agentRow?.agent_key),
        agentKeyPreview: agentRow?.agent_key
            ? `${agentRow.agent_key.slice(0, 6)}...${agentRow.agent_key.slice(-4)}`
            : null,
        preferredLeaderMachineId: agentRow?.preferred_leader_machine_id || null,
        onlineCount: onlineNodes.length,
        totalRegisteredCount: mergedNodes.length,
        leases,
        services: {
            print: { enabled: true, scope: 'workstation', onlineNodes: onlineNodes.length },
            cctv: {
                enabled: services.cctv.enabled,
                devicesCount: services.cctv.devicesCount || 0,
                leaderMachineId: leases.cctv,
                leaderHostname: onlineMap.get(leases.cctv)?.hostname || null,
                liveConnected: Boolean(cctvAgent.getLiveAgentInfo(companyId, branchId)?.online)
            },
            fusion: {
                enabled: services.fusion.enabled,
                leaderMachineId: leases.fusion,
                leaderHostname: onlineMap.get(leases.fusion)?.hostname || null,
                liveConnected: Boolean(fusionAgent.isAgentConnected(companyId, branchId))
            },
            biometric: {
                enabled: services.biometric.enabled,
                devicesCount: services.biometric.devicesCount || 0,
                leaderMachineId: leases.biometric,
                leaderHostname: onlineMap.get(leases.biometric)?.hostname || null
            }
        },
        nodes: mergedNodes,
        manifest: manifestService.getManifest()
    };
}

function getBranchOnlineSummary(companyId, branchId) {
    const key = branchKey(companyId, branchId);
    const online = getOnlineNodes(companyId, branchId);
    const leases = branchLeases.get(key) || { cctv: null, fusion: null, biometric: null };
    return {
        onlineCount: online.length,
        leases
    };
}

function forceUpdateBranch(companyId, branchId) {
    const onlineNodes = getOnlineNodes(companyId, branchId);
    const manifest = manifestService.getManifest();
    for (const node of onlineNodes) {
        safeSend(node.ws, { type: 'FORCE_UPDATE', manifest });
    }
    return onlineNodes.length;
}

async function rotateKeyAndDisconnect(companyId, branchId) {
    const newKey = await discoveryService.rotateBranchKey(companyId, branchId);
    const onlineNodes = getOnlineNodes(companyId, branchId);
    for (const node of onlineNodes) {
        try { node.ws.close(4003, 'Clave del agente unificado rotada'); } catch { /* ignore */ }
    }
    connectedNodes.delete(branchKey(companyId, branchId));
    branchLeases.delete(branchKey(companyId, branchId));
    return newKey;
}

// Watchdog periódico: detecta PCs colgadas (>65s sin ping) y re-reconcilia cambios en BD o agentes legados
const watchdogTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, nodeMap] of connectedNodes.entries()) {
        if (!nodeMap || nodeMap.size === 0) continue;
        const [cidStr, bidStr] = key.split(':');
        for (const [mid, node] of Array.from(nodeMap.entries())) {
            if (!node.ws || node.ws.readyState !== WebSocket.OPEN || (now - node.lastPing > STALE_NODE_MS)) {
                try { node.ws?.close(1001, 'Timeout de heartbeat'); } catch { /* ignore */ }
                nodeMap.delete(mid);
            }
        }
        reconcileBranch(Number(cidStr), Number(bidStr));
    }
}, RECONCILE_INTERVAL_MS);
if (watchdogTimer.unref) watchdogTimer.unref();

module.exports = {
    handleUpgrade,
    reconcileBranch,
    getBranchOverview,
    getBranchOnlineSummary,
    forceUpdateBranch,
    rotateKeyAndDisconnect,
    _internal: { connectedNodes, branchLeases, electLeaderForModule }
};
