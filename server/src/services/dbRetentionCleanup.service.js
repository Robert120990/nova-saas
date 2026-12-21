const pool = require('../config/db');

const BATCH_DELETE_LIMIT = 2000;
const BATCH_PAUSE_MS = 100;
const DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const INITIAL_DELAY_MS = 10 * 60 * 1000;

const RETENTION_POLICIES = [
    {
        name: 'notification_queue',
        sql: `DELETE FROM notification_queue WHERE status = 'done' AND created_at < NOW() - INTERVAL 30 DAY LIMIT ${BATCH_DELETE_LIMIT}`
    },
    {
        name: 'sys_idempotency_keys',
        sql: `DELETE FROM sys_idempotency_keys WHERE created_at < NOW() - INTERVAL 7 DAY LIMIT ${BATCH_DELETE_LIMIT}`
    },
    {
        name: 'user_sessions',
        sql: `DELETE FROM user_sessions WHERE is_active = 0 AND logged_in_at < NOW() - INTERVAL 60 DAY LIMIT ${BATCH_DELETE_LIMIT}`
    },
    {
        name: 'audit_log_api_request',
        sql: `DELETE FROM audit_log WHERE entity_type = 'api_request' AND created_at < NOW() - INTERVAL 90 DAY LIMIT ${BATCH_DELETE_LIMIT}`
    }
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let isRunning = false;
let initialTimer = null;
let intervalHandle = null;

async function runRetentionCleanup({ maxBatchesPerTable = 50 } = {}) {
    if (isRunning) {
        console.log('[DBRetention] Limpieza ya en ejecución, omitiendo corrida duplicada.');
        return { skipped: true, results: {} };
    }

    isRunning = true;
    const results = {};
    const startedAt = Date.now();

    try {
        for (const policy of RETENTION_POLICIES) {
            let deletedTotal = 0;
            let batches = 0;

            try {
                while (batches < maxBatchesPerTable) {
                    const [res] = await pool.query(policy.sql);
                    const affected = Number(res?.affectedRows || 0);
                    deletedTotal += affected;
                    batches += 1;

                    if (affected < BATCH_DELETE_LIMIT) {
                        break;
                    }
                    await sleep(BATCH_PAUSE_MS);
                }

                results[policy.name] = { deleted: deletedTotal, batches };
                if (deletedTotal > 0) {
                    console.log(`[DBRetention] ${policy.name}: ${deletedTotal} filas eliminadas en ${batches} lote(s).`);
                }
            } catch (err) {
                results[policy.name] = { deleted: deletedTotal, batches, error: err.message };
                console.error(`[DBRetention] Error limpiando ${policy.name}:`, err.message);
            }
        }
    } finally {
        isRunning = false;
    }

    const durationMs = Date.now() - startedAt;
    return { skipped: false, durationMs, results };
}

function startRetentionCleanupCron() {
    if (initialTimer || intervalHandle) return;
    console.log('[DBRetention] Limpieza automática programada (cada 24h, inicio diferido 10 min).');
    initialTimer = setTimeout(() => {
        initialTimer = null;
        runRetentionCleanup().catch((err) => {
            console.error('[DBRetention] Error en corrida inicial:', err.message);
        });
        intervalHandle = setInterval(() => {
            runRetentionCleanup().catch((err) => {
                console.error('[DBRetention] Error en corrida diaria:', err.message);
            });
        }, DAILY_INTERVAL_MS);
        if (typeof intervalHandle.unref === 'function') {
            intervalHandle.unref();
        }
    }, INITIAL_DELAY_MS);
    if (typeof initialTimer.unref === 'function') {
        initialTimer.unref();
    }
}

function stopRetentionCleanupCron() {
    if (initialTimer) {
        clearTimeout(initialTimer);
        initialTimer = null;
    }
    if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
    }
}

module.exports = {
    runRetentionCleanup,
    startRetentionCleanupCron,
    stopRetentionCleanupCron
};
