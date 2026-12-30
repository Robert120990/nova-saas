const crypto = require('crypto');
const pool = require('../../config/db');
const cctvAgent = require('../cctv/cctvAgent.service');
const fusionAgent = require('../fusionAgent.service');

let tablesEnsured = false;

async function ensureTables() {
    if (tablesEnsured) return;
    await pool.query(`
        CREATE TABLE IF NOT EXISTS sipe_branch_agents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            agent_key VARCHAR(128) NOT NULL,
            preferred_leader_machine_id VARCHAR(80) NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_sipe_branch_agent (company_id, branch_id),
            UNIQUE KEY uq_sipe_branch_agent_key (agent_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS sipe_branch_agent_nodes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            machine_id VARCHAR(80) NOT NULL,
            hostname VARCHAR(120) NULL,
            os_user VARCHAR(100) NULL,
            platform VARCHAR(40) NULL,
            local_ip VARCHAR(64) NULL,
            remote_ip VARCHAR(64) NULL,
            agent_version VARCHAR(32) NULL,
            node_version VARCHAR(32) NULL,
            modules_status_json JSON NULL,
            active_leases_json JSON NULL,
            last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_sipe_agent_node (company_id, branch_id, machine_id),
            INDEX idx_sipe_agent_node_branch (company_id, branch_id, last_seen_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    tablesEnsured = true;
}

async function getBranchAgentRow(companyId, branchId) {
    await ensureTables();
    const [rows] = await pool.query(
        'SELECT * FROM sipe_branch_agents WHERE company_id = ? AND branch_id = ? LIMIT 1',
        [Number(companyId), Number(branchId)]
    );
    return rows[0] || null;
}

async function getOrGenerateBranchKey(companyId, branchId) {
    await ensureTables();
    const existing = await getBranchAgentRow(companyId, branchId);
    if (existing?.agent_key) return existing.agent_key;

    const newKey = crypto.randomBytes(24).toString('hex');
    await pool.query(
        `INSERT INTO sipe_branch_agents (company_id, branch_id, agent_key)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE agent_key = VALUES(agent_key), updated_at = NOW()`,
        [Number(companyId), Number(branchId), newKey]
    );
    return newKey;
}

async function rotateBranchKey(companyId, branchId) {
    await ensureTables();
    const newKey = crypto.randomBytes(24).toString('hex');
    await pool.query(
        `INSERT INTO sipe_branch_agents (company_id, branch_id, agent_key)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE agent_key = VALUES(agent_key), updated_at = NOW()`,
        [Number(companyId), Number(branchId), newKey]
    );
    return newKey;
}

async function setPreferredLeader(companyId, branchId, machineId = null) {
    await ensureTables();
    await getOrGenerateBranchKey(companyId, branchId);
    const clean = machineId ? String(machineId).trim().slice(0, 80) : null;
    await pool.query(
        `UPDATE sipe_branch_agents
         SET preferred_leader_machine_id = ?, updated_at = NOW()
         WHERE company_id = ? AND branch_id = ?`,
        [clean, Number(companyId), Number(branchId)]
    );
    return clean;
}

async function authenticateByKey(providedKey) {
    await ensureTables();
    const [rows] = await pool.query(
        'SELECT company_id, branch_id, preferred_leader_machine_id FROM sipe_branch_agents WHERE agent_key = ? LIMIT 1',
        [String(providedKey || '').trim()]
    );
    if (!rows.length) return null;
    return {
        companyId: Number(rows[0].company_id),
        branchId: Number(rows[0].branch_id),
        preferredLeaderMachineId: rows[0].preferred_leader_machine_id || null
    };
}

async function upsertNodeHeartbeat(node) {
    await ensureTables();
    await pool.query(
        `INSERT INTO sipe_branch_agent_nodes (
            company_id, branch_id, machine_id, hostname, os_user, platform,
            local_ip, remote_ip, agent_version, node_version,
            modules_status_json, active_leases_json, last_seen_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
            hostname = VALUES(hostname),
            os_user = VALUES(os_user),
            platform = VALUES(platform),
            local_ip = VALUES(local_ip),
            remote_ip = VALUES(remote_ip),
            agent_version = VALUES(agent_version),
            node_version = VALUES(node_version),
            modules_status_json = VALUES(modules_status_json),
            active_leases_json = VALUES(active_leases_json),
            last_seen_at = NOW()`,
        [
            Number(node.companyId),
            Number(node.branchId),
            String(node.machineId).slice(0, 80),
            node.hostname ? String(node.hostname).slice(0, 120) : null,
            node.osUser ? String(node.osUser).slice(0, 100) : null,
            node.platform ? String(node.platform).slice(0, 40) : null,
            node.localIp ? String(node.localIp).slice(0, 64) : null,
            node.remoteIp ? String(node.remoteIp).slice(0, 64) : null,
            node.agentVersion ? String(node.agentVersion).slice(0, 32) : null,
            node.nodeVersion ? String(node.nodeVersion).slice(0, 32) : null,
            JSON.stringify(node.modulesStatus || {}),
            JSON.stringify(node.activeLeases || {})
        ]
    );
}

async function listBranchNodesFromDb(companyId, branchId) {
    await ensureTables();
    const [rows] = await pool.query(
        `SELECT machine_id, hostname, os_user, platform, local_ip, remote_ip,
                agent_version, node_version, modules_status_json, active_leases_json, last_seen_at
         FROM sipe_branch_agent_nodes
         WHERE company_id = ? AND branch_id = ?
         ORDER BY last_seen_at DESC
         LIMIT 50`,
        [Number(companyId), Number(branchId)]
    );
    return rows.map((r) => {
        let modulesStatus = {};
        let activeLeases = {};
        try {
            modulesStatus = typeof r.modules_status_json === 'string'
                ? JSON.parse(r.modules_status_json)
                : (r.modules_status_json || {});
        } catch { modulesStatus = {}; }
        try {
            activeLeases = typeof r.active_leases_json === 'string'
                ? JSON.parse(r.active_leases_json)
                : (r.active_leases_json || {});
        } catch { activeLeases = {}; }
        return {
            machineId: r.machine_id,
            hostname: r.hostname,
            osUser: r.os_user,
            platform: r.platform,
            localIp: r.local_ip,
            remoteIp: r.remote_ip,
            agentVersion: r.agent_version,
            nodeVersion: r.node_version,
            modulesStatus,
            activeLeases,
            lastSeenAt: r.last_seen_at
        };
    });
}

/**
 * Descubre automáticamente qué servicios de estación existen para (companyId, branchId).
 * Cero configuración manual en las PCs: el servidor consulta la BD y asigna roles.
 */
async function discoverBranchServices(companyId, branchId) {
    const cid = Number(companyId);
    const bid = Number(branchId);

    const services = {
        print: { enabled: true, scope: 'workstation' },
        cctv: { enabled: false, scope: 'branch_singleton', devicesCount: 0, config: null },
        fusion: { enabled: false, scope: 'branch_singleton', config: null },
        biometric: { enabled: false, scope: 'branch_singleton', devicesCount: 0, config: null }
    };

    // 1. CCTV (si hay al menos 1 grabador DVR/NVR activo en esta sucursal)
    try {
        const [cctvRows] = await pool.query(
            `SELECT COUNT(*) AS cnt FROM cctv_devices
             WHERE company_id = ? AND branch_id = ? AND status = 'activo'`,
            [cid, bid]
        );
        const cctvCount = Number(cctvRows[0]?.cnt || 0);
        if (cctvCount > 0) {
            const cctvKey = await cctvAgent.getOrGenerateAgentKey(cid, bid);
            services.cctv = {
                enabled: true,
                scope: 'branch_singleton',
                devicesCount: cctvCount,
                config: {
                    companyId: cid,
                    branchId: bid,
                    agentKey: cctvKey,
                    go2rtcPort: 1984
                }
            };
        }
    } catch { /* tabla opcional si no ha migrado */ }

    // 2. Wayne Fusion FFC (solo si la estación tiene fusion_host configurado en gas_station_settings)
    try {
        const [fRows] = await pool.query(
            `SELECT setting_key, setting_value
             FROM gas_station_settings
             WHERE company_id = ? AND branch_id = ?
               AND setting_key IN (
                   'fusion_host', 'fusion_user', 'fusion_password', 'fusion_agent_key',
                   'fusion_monitor_mode', 'fusion_live_endpoint', 'fusion_mrs_host', 'fusion_mrs_port'
               )`,
            [cid, bid]
        );
        const fMap = {};
        for (const row of fRows) fMap[row.setting_key] = row.setting_value;
        if (fMap.fusion_host && String(fMap.fusion_host).trim() !== '') {
            const fusionKey = fMap.fusion_agent_key || await fusionAgent.getOrGenerateAgentKey(cid, bid);
            services.fusion = {
                enabled: true,
                scope: 'branch_singleton',
                config: {
                    companyId: cid,
                    branchId: bid,
                    agentKey: fusionKey,
                    fusionHost: String(fMap.fusion_host).trim(),
                    fusionUser: fMap.fusion_user || '',
                    fusionPassword: fMap.fusion_password || '',
                    monitorMode: fMap.fusion_monitor_mode === 'mrs_tcp' ? 'mrs_tcp' : 'web_api',
                    liveEndpoint: fMap.fusion_live_endpoint ? String(fMap.fusion_live_endpoint).trim() : '',
                    mrsHost: fMap.fusion_mrs_host ? String(fMap.fusion_mrs_host).trim() : '',
                    mrsPort: fMap.fusion_mrs_port ? (parseInt(fMap.fusion_mrs_port, 10) || 3011) : 3011
                }
            };
        }
    } catch { /* tabla opcional */ }

    // 3. Relojes Biométricos ZKTeco activos en esta sucursal
    try {
        const [bRows] = await pool.query(
            `SELECT id, nombre, ip_address, port, comm_key, protocol, agent_key
             FROM rh_biometric_devices
             WHERE company_id = ? AND branch_id = ? AND is_active = 1
             ORDER BY id ASC`,
            [cid, bid]
        );
        const validDevices = bRows.filter(d => d.agent_key && d.ip_address);
        if (validDevices.length > 0) {
            services.biometric = {
                enabled: true,
                scope: 'branch_singleton',
                devicesCount: validDevices.length,
                config: {
                    companyId: cid,
                    branchId: bid,
                    devices: validDevices.map(d => ({
                        deviceId: d.id,
                        deviceName: d.nombre,
                        agentKey: d.agent_key,
                        deviceIp: d.ip_address,
                        devicePort: Number(d.port) || 4370,
                        commKey: Number(d.comm_key) || 0,
                        protocol: d.protocol || 'tcp',
                        syncIntervalSeconds: 60
                    }))
                }
            };
        }
    } catch { /* tabla opcional */ }

    return services;
}

module.exports = {
    ensureTables,
    getBranchAgentRow,
    getOrGenerateBranchKey,
    rotateBranchKey,
    setPreferredLeader,
    authenticateByKey,
    upsertNodeHeartbeat,
    listBranchNodesFromDb,
    discoverBranchServices
};
