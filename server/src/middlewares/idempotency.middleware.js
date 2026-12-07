const pool = require('../config/db');

const inFlightRequests = new Map();
const IN_FLIGHT_TIMEOUT_MS = 60000;

/**
 * Normalizes and validates the idempotency key header from incoming requests.
 */
function extractIdempotencyKey(req) {
    const raw = req.headers['x-idempotency-key'] || req.headers['idempotency-key'];
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().slice(0, 64);
}

/**
 * Middleware for idempotency support on mutating endpoints (POST, PUT, PATCH, DELETE).
 * Deduplicates both sequential replays (via sys_idempotency_keys) and concurrent
 * in-flight requests carrying the same x-idempotency-key within the same company.
 */
const idempotencyMiddleware = async (req, res, next) => {
    const idempotencyKey = extractIdempotencyKey(req);

    // Skip when no key is sent or the HTTP method is safe/read-only
    if (!idempotencyKey || ['GET', 'OPTIONS', 'HEAD'].includes(req.method)) {
        return next();
    }

    const companyId = Number(req.company_id || req.user?.company_id || 0);
    const cacheKey = `${companyId}:${idempotencyKey}`;

    const queryStoredResponse = async () => {
        const [rows] = await pool.query(
            `SELECT status_code, response_body FROM sys_idempotency_keys 
             WHERE idempotency_key = ? AND company_id = ? 
             LIMIT 1`,
            [idempotencyKey, companyId]
        );
        return rows[0] || null;
    };

    try {
        const cached = await queryStoredResponse();
        if (cached) {
            res.setHeader('x-idempotent-replayed', 'true');
            res.setHeader('Content-Type', 'application/json');
            return res.status(cached.status_code).send(cached.response_body);
        }

        // Deduplicate concurrent requests with the same key while the first is in flight
        const existing = inFlightRequests.get(cacheKey);
        if (existing) {
            let timerId;
            try {
                await Promise.race([
                    existing.promise,
                    new Promise((_, reject) => {
                        timerId = setTimeout(() => reject(new Error('IDEMPOTENCY_WAIT_TIMEOUT')), IN_FLIGHT_TIMEOUT_MS);
                    })
                ]);
            } catch {
                // Fall through to DB check or 409 conflict
            } finally {
                if (timerId) clearTimeout(timerId);
            }

            if (existing.result) {
                res.setHeader('x-idempotent-replayed', 'true');
                res.setHeader('Content-Type', 'application/json');
                return res.status(existing.result.statusCode).send(existing.result.bodyStr);
            }

            const rechecked = await queryStoredResponse();
            if (rechecked) {
                res.setHeader('x-idempotent-replayed', 'true');
                res.setHeader('Content-Type', 'application/json');
                return res.status(rechecked.status_code).send(rechecked.response_body);
            }

            return res.status(409).json({
                message: 'Esta operación ya está en proceso. Verifique el resultado antes de reintentar.'
            });
        }

        let resolveInFlight;
        const promise = new Promise((resolve) => {
            resolveInFlight = resolve;
        });
        const entry = {
            promise,
            resolve: resolveInFlight,
            result: null
        };
        inFlightRequests.set(cacheKey, entry);

        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            if (inFlightRequests.get(cacheKey) === entry) {
                inFlightRequests.delete(cacheKey);
            }
            entry.resolve();
        };

        res.once('close', cleanup);
        res.once('finish', cleanup);

        // Intercept res.send to persist 2xx/3xx responses before sending to the client
        const originalSend = res.send.bind(res);
        let finalized = false;
        res.send = function (body) {
            if (finalized) {
                return originalSend(body);
            }
            finalized = true;

            if (res.statusCode >= 200 && res.statusCode < 400) {
                const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
                entry.result = { statusCode: res.statusCode, bodyStr };

                pool.query(
                    `INSERT INTO sys_idempotency_keys 
                     (idempotency_key, company_id, user_id, endpoint, method, status_code, response_body)
                     VALUES (?, ?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE status_code = VALUES(status_code), response_body = VALUES(response_body)`,
                    [idempotencyKey, companyId, req.user?.id || null, req.originalUrl || req.url || '', req.method, res.statusCode, bodyStr]
                )
                    .catch(err => {
                        console.error('[Idempotency] Error persisting key:', err.message);
                    })
                    .finally(() => {
                        cleanup();
                        if (!res.headersSent) {
                            originalSend(body);
                        }
                    });
                return res;
            }

            cleanup();
            return originalSend(body);
        };

        return next();
    } catch (error) {
        console.error('[Idempotency] Error checking idempotency key:', error.message);
        // On idempotency storage error, continue to avoid blocking normal operations
        return next();
    }
};

idempotencyMiddleware._inFlightRequests = inFlightRequests;

module.exports = idempotencyMiddleware;
