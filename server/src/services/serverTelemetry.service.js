const os = require('os');
const fs = require('fs');
const net = require('net');
const pool = require('../config/db');
const cache = require('../config/cache');
const releaseStateService = require('./releaseState.service');

// In-memory cache for CPU delta calculations
let prevCpuTimes = null;

function calculateCpuUsage() {
    const cpus = os.cpus();
    if (!cpus || cpus.length === 0) {
        return { percent: 0, cores: 1, model: 'N/A', speed_mhz: 0 };
    }

    let user = 0, nice = 0, sys = 0, idle = 0, irq = 0;
    for (const cpu of cpus) {
        user += cpu.times.user;
        nice += cpu.times.nice;
        sys += cpu.times.sys;
        idle += cpu.times.idle;
        irq += cpu.times.irq;
    }
    const total = user + nice + sys + idle + irq;

    if (!prevCpuTimes) {
        prevCpuTimes = { total, idle };
        return {
            percent: 0,
            cores: cpus.length,
            model: cpus[0]?.model || 'N/A',
            speed_mhz: cpus[0]?.speed || 0,
        };
    }

    const deltaTotal = total - prevCpuTimes.total;
    const deltaIdle = idle - prevCpuTimes.idle;
    prevCpuTimes = { total, idle };

    const percent = deltaTotal > 0 ? Math.max(0, Math.min(100, ((deltaTotal - deltaIdle) / deltaTotal) * 100)) : 0;

    return {
        percent: parseFloat(percent.toFixed(1)),
        cores: cpus.length,
        model: cpus[0]?.model || 'N/A',
        speed_mhz: cpus[0]?.speed || 0,
    };
}

function checkTcpPort(host, port, timeoutMs = 900) {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        const t0 = Date.now();
        let resolved = false;
        const finish = (online) => {
            if (resolved) return;
            resolved = true;
            socket.destroy();
            resolve({ online, latency_ms: online ? Date.now() - t0 : null, port });
        };
        socket.setTimeout(timeoutMs);
        socket.once('connect', () => finish(true));
        socket.once('timeout', () => finish(false));
        socket.once('error', () => finish(false));
        try {
            socket.connect(port, host);
        } catch {
            finish(false);
        }
    });
}

async function pingHttpService(url, timeoutMs = 1200) {
    const t0 = Date.now();
    const ctrl = new AbortController();
    const timeoutId = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timeoutId);
        const latency_ms = Date.now() - t0;
        return { res, latency_ms };
    } catch (err) {
        clearTimeout(timeoutId);
        throw err;
    }
}

async function collectDatabaseMetrics() {
    const dbMetrics = {
        online: false,
        latency_ms: null,
        version: 'N/A',
        total_mb: 0,
        data_mb: 0,
        index_mb: 0,
        total_tables: 0,
        threads_connected: 0,
        threads_running: 0,
        max_used_connections: 0,
        max_connections: 0,
        connection_usage_pct: 0,
        slow_queries: 0,
        total_queries: 0,
        qps: 0,
        uptime_seconds: 0,
        buffer_pool_size_gb: 0,
        buffer_pool_hit_ratio_pct: 0,
        redo_log_capacity_mb: 0,
        tmp_table_size_mb: 0,
        created_tmp_disk_tables: 0,
        sort_merge_passes: 0,
        slow_query_log: 'OFF',
        long_query_time: 0,
        top_tables: [],
    };

    try {
        const dbT0 = Date.now();
        await pool.query('SELECT 1');
        const dbLatency = Date.now() - dbT0;

        const [[statusRows], [varRows], [sizeRows], [topTables]] = await Promise.all([
            pool.query(`
                SHOW GLOBAL STATUS WHERE Variable_name IN (
                    'Threads_connected', 'Threads_running', 'Uptime', 'Queries',
                    'Slow_queries', 'Max_used_connections',
                    'Innodb_buffer_pool_reads', 'Innodb_buffer_pool_read_requests',
                    'Created_tmp_disk_tables', 'Sort_merge_passes'
                )
            `),
            pool.query(`
                SHOW GLOBAL VARIABLES WHERE Variable_name IN (
                    'version', 'max_connections', 'innodb_buffer_pool_size',
                    'innodb_redo_log_capacity', 'tmp_table_size',
                    'slow_query_log', 'long_query_time'
                )
            `),
            pool.query(`
                SELECT
                    ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS total_mb,
                    ROUND(SUM(data_length) / 1024 / 1024, 2) AS data_mb,
                    ROUND(SUM(index_length) / 1024 / 1024, 2) AS index_mb,
                    COUNT(*) AS total_tables
                FROM information_schema.tables
                WHERE table_schema = DATABASE()
            `),
            pool.query(`
                SELECT
                    table_name AS name,
                    table_rows AS rows_count,
                    ROUND(data_length / 1024 / 1024, 2) AS data_mb,
                    ROUND(index_length / 1024 / 1024, 2) AS index_mb,
                    ROUND((data_length + index_length) / 1024 / 1024, 2) AS size_mb
                FROM information_schema.tables
                WHERE table_schema = DATABASE()
                ORDER BY (data_length + index_length) DESC
                LIMIT 10
            `)
        ]);

        const statusMap = {};
        (statusRows || []).forEach((r) => { statusMap[r.Variable_name] = r.Value; });
        const varMap = {};
        (varRows || []).forEach((r) => { varMap[r.Variable_name] = r.Value; });

        const threadsConnected = parseInt(statusMap.Threads_connected || 0, 10);
        const maxConnections = parseInt(varMap.max_connections || 0, 10);
        const totalQueries = parseInt(statusMap.Queries || 0, 10);
        const uptimeSeconds = parseInt(statusMap.Uptime || 0, 10);
        const bpReads = parseFloat(statusMap.Innodb_buffer_pool_reads || 0);
        const bpReadReq = parseFloat(statusMap.Innodb_buffer_pool_read_requests || 0);
        const bpHitRatio = bpReadReq > 0
            ? parseFloat(Math.max(0, Math.min(100, (1 - (bpReads / bpReadReq)) * 100)).toFixed(2))
            : 100;

        return {
            online: true,
            latency_ms: dbLatency,
            version: varMap.version || 'N/A',
            total_mb: parseFloat(sizeRows[0]?.total_mb || 0),
            data_mb: parseFloat(sizeRows[0]?.data_mb || 0),
            index_mb: parseFloat(sizeRows[0]?.index_mb || 0),
            total_tables: parseInt(sizeRows[0]?.total_tables || 0, 10),
            threads_connected: threadsConnected,
            threads_running: parseInt(statusMap.Threads_running || 0, 10),
            max_used_connections: parseInt(statusMap.Max_used_connections || 0, 10),
            max_connections: maxConnections,
            connection_usage_pct: maxConnections > 0
                ? parseFloat(((threadsConnected / maxConnections) * 100).toFixed(1))
                : 0,
            slow_queries: parseInt(statusMap.Slow_queries || 0, 10),
            total_queries: totalQueries,
            qps: uptimeSeconds > 0 ? parseFloat((totalQueries / uptimeSeconds).toFixed(1)) : 0,
            uptime_seconds: uptimeSeconds,
            buffer_pool_size_gb: parseFloat((parseFloat(varMap.innodb_buffer_pool_size || 0) / (1024 ** 3)).toFixed(2)),
            buffer_pool_hit_ratio_pct: bpHitRatio,
            redo_log_capacity_mb: Math.round(parseFloat(varMap.innodb_redo_log_capacity || 0) / (1024 ** 2)),
            tmp_table_size_mb: Math.round(parseFloat(varMap.tmp_table_size || 0) / (1024 ** 2)),
            created_tmp_disk_tables: parseInt(statusMap.Created_tmp_disk_tables || 0, 10),
            sort_merge_passes: parseInt(statusMap.Sort_merge_passes || 0, 10),
            slow_query_log: varMap.slow_query_log || 'OFF',
            long_query_time: parseFloat(varMap.long_query_time || 0),
            top_tables: (topTables || []).map((t) => ({
                name: t.name,
                rows: parseInt(t.rows_count || 0, 10),
                data_mb: parseFloat(t.data_mb || 0),
                index_mb: parseFloat(t.index_mb || 0),
                size_mb: parseFloat(t.size_mb || 0),
            })),
        };
    } catch (dbErr) {
        console.warn('[ServerTelemetry] Error querying database metrics:', dbErr.message);
        dbMetrics.error = dbErr.message;
        return dbMetrics;
    }
}

async function collectServerMetrics() {
    const cpu = calculateCpuUsage();

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsage = process.memoryUsage();

    let disk = null;
    try {
        const stats = fs.statfsSync(process.cwd());
        const totalBytes = stats.blocks * stats.bsize;
        const freeBytes = stats.bfree * stats.bsize;
        const usedBytes = totalBytes - freeBytes;
        const percentUsed = totalBytes > 0 ? parseFloat(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
        disk = {
            total_bytes: totalBytes,
            free_bytes: freeBytes,
            used_bytes: usedBytes,
            total_gb: parseFloat((totalBytes / (1024 ** 3)).toFixed(2)),
            free_gb: parseFloat((freeBytes / (1024 ** 3)).toFixed(2)),
            used_gb: parseFloat((usedBytes / (1024 ** 3)).toFixed(2)),
            percent_used: percentUsed,
            is_warning: percentUsed >= 80,
            is_critical: percentUsed >= 90,
        };
    } catch (diskErr) {
        console.warn('[ServerTelemetry] Error reading disk:', diskErr.message);
        disk = { error: diskErr.message };
    }

    const dteBaseUrl = (process.env.DTE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
    let dtePort = 5000;
    try {
        const parsedDteUrl = new URL(dteBaseUrl);
        dtePort = parseInt(parsedDteUrl.port, 10) || (parsedDteUrl.protocol === 'https:' ? 443 : 80);
    } catch {
        dtePort = 5000;
    }

    const webhookPort = parseInt(process.env.WEBHOOK_PORT || '7777', 10);

    const [dbMetrics, dteStatus, webhookStatus, mhProdStatus, mhTestStatus] = await Promise.all([
        collectDatabaseMetrics(),
        (async () => {
            try {
                const { res: dteRes, latency_ms } = await pingHttpService(dteBaseUrl, 1200);
                return {
                    online: dteRes.ok || dteRes.status < 500,
                    latency_ms,
                    status_code: dteRes.status,
                    port: dtePort,
                };
            } catch (dteErr) {
                return { online: false, latency_ms: null, error: dteErr.message, port: dtePort };
            }
        })(),
        (async () => {
            try {
                const { res: whRes, latency_ms } = await pingHttpService(`http://127.0.0.1:${webhookPort}/health`, 1200);
                if (whRes.ok) {
                    const whData = await whRes.json().catch(() => ({}));
                    return {
                        online: true,
                        latency_ms,
                        port: webhookPort,
                        branch: whData.branch || 'main',
                        uptime_seconds: whData.uptime_seconds || null,
                    };
                }
                return { online: false, latency_ms: null, port: webhookPort };
            } catch (whErr) {
                return { online: false, latency_ms: null, port: webhookPort, error: whErr.message };
            }
        })(),
        checkTcpPort('127.0.0.1', 8113, 900),
        checkTcpPort('127.0.0.1', 8114, 900),
    ]);

    const redisActive = typeof cache.isRedisActive === 'function' ? cache.isRedisActive() : false;

    return {
        os: {
            platform: os.platform(),
            release: os.release(),
            arch: os.arch(),
            hostname: os.hostname(),
            node_version: process.version,
            uptime_seconds: Math.floor(os.uptime()),
            load_avg: os.loadavg().map((v) => parseFloat((v || 0).toFixed(2))),
        },
        cpu,
        memory: {
            system: {
                total_bytes: totalMem,
                free_bytes: freeMem,
                used_bytes: usedMem,
                total_gb: parseFloat((totalMem / (1024 ** 3)).toFixed(2)),
                free_gb: parseFloat((freeMem / (1024 ** 3)).toFixed(2)),
                used_gb: parseFloat((usedMem / (1024 ** 3)).toFixed(2)),
                percent_used: parseFloat(((usedMem / totalMem) * 100).toFixed(1)),
            },
            node_process: {
                rss_mb: parseFloat((memUsage.rss / 1024 / 1024).toFixed(2)),
                heap_total_mb: parseFloat((memUsage.heapTotal / 1024 / 1024).toFixed(2)),
                heap_used_mb: parseFloat((memUsage.heapUsed / 1024 / 1024).toFixed(2)),
                external_mb: parseFloat((memUsage.external / 1024 / 1024).toFixed(2)),
                uptime_seconds: Math.floor(process.uptime()),
            },
        },
        disk,
        database: dbMetrics,
        services: {
            main_server: {
                name: 'Servidor Principal (API)',
                online: true,
                port: 4000,
                uptime_seconds: Math.floor(process.uptime()),
            },
            dte_api: {
                name: 'Microservicio DTE',
                ...dteStatus,
            },
            mh_prod: {
                name: 'Firmador MH Producción (Docker)',
                ...mhProdStatus,
            },
            mh_test: {
                name: 'Firmador MH Pruebas (Docker)',
                ...mhTestStatus,
            },
            database: {
                name: 'Base de Datos MySQL',
                online: dbMetrics.online,
                latency_ms: dbMetrics.latency_ms,
            },
            redis: {
                name: 'Servicio de Caché',
                online: true,
                redis_connected: redisActive,
                mode: redisActive ? 'Redis' : 'Memoria local',
            },
            webhook: {
                name: 'Servicio de Auto-Despliegue (Webhook)',
                ...webhookStatus,
            },
        },
        app_release: releaseStateService.getPublishedReleaseInfo(),
        deploy: releaseStateService.getDeployState(),
        timestamp: new Date().toISOString(),
    };
}

module.exports = {
    collectServerMetrics,
};
