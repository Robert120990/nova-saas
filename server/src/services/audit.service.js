const pool = require('../config/db');

const BATCH_SIZE = 50;
const FLUSH_INTERVAL_MS = 3000;
const MAX_BUFFER_SIZE = 2000;

let auditBuffer = [];
let flushTimer = null;
let flushInFlight = null;

function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        flushAuditBuffer().catch((err) => {
            console.error('[AuditLog] Flush error:', err.message);
        });
    }, FLUSH_INTERVAL_MS);
    if (typeof flushTimer.unref === 'function') {
        flushTimer.unref();
    }
}

async function flushAuditBuffer() {
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
    if (flushInFlight) {
        await flushInFlight;
        if (auditBuffer.length === 0) return;
    }
    if (auditBuffer.length === 0) return;

    const batch = auditBuffer.splice(0, BATCH_SIZE);
    const run = (async () => {
        try {
            await pool.query(
                `INSERT INTO audit_log
                 (company_id, user_id, username, branch_id, entity_type, entity_id, action, description, payload, ip_address, duration_ms)
                 VALUES ?`,
                [batch]
            );
        } catch (error) {
            console.error('[AuditLog] Batch insert error:', error.message);
        }
    })();

    flushInFlight = run;
    try {
        await run;
    } finally {
        flushInFlight = null;
    }

    if (auditBuffer.length > 0) {
        if (auditBuffer.length >= BATCH_SIZE) {
            await flushAuditBuffer();
        } else {
            scheduleFlush();
        }
    }
}

async function logAudit({ company_id, user_id, username, branch_id, entity_type, entity_id, action, description, payload, ip_address, duration_ms }) {
    if (auditBuffer.length >= MAX_BUFFER_SIZE) {
        // Drop oldest entries if DB is persistently unreachable to bound memory usage
        auditBuffer.splice(0, auditBuffer.length - MAX_BUFFER_SIZE + 1);
    }

    auditBuffer.push([
        company_id || null,
        user_id || null,
        username || null,
        branch_id || null,
        entity_type,
        entity_id ? String(entity_id) : null,
        action,
        description || null,
        payload ? JSON.stringify(payload) : null,
        ip_address || null,
        duration_ms || null
    ]);

    if (auditBuffer.length >= BATCH_SIZE) {
        flushAuditBuffer().catch((err) => {
            console.error('[AuditLog] Immediate flush error:', err.message);
        });
    } else {
        scheduleFlush();
    }
}

module.exports = { logAudit, flushAuditBuffer };
