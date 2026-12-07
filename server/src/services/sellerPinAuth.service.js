/**
 * Non-blocking seller PIN authentication service.
 * Offloads bcryptjs hash matching to a dedicated Worker Thread pool,
 * adds bounded SHA-256 positive/negative caches, coalesces concurrent
 * lookups, and enforces a sliding-window rate limit for failed attempts.
 */
const { Worker } = require('worker_threads');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');

const WORKER_SCRIPT_PATH = path.resolve(__dirname, '..', 'workers', 'bcryptMatchWorker.js');
const POOL_SIZE = 2;
const TASK_TIMEOUT_MS = 15000;
const POSITIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 15 * 1000;
const MAX_CACHE_ENTRIES = 500;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 15;
const MAX_RATE_LIMIT_ENTRIES = 2000;

class SellerPinAuthService {
    constructor() {
        this.workers = [];
        this.queue = [];
        this.taskCounter = 0;
        this.isInitialized = false;
        this.isTerminating = false;
        this.positiveCache = new Map();
        this.negativeCache = new Map();
        this.inFlightLookups = new Map();
        this.failureHistory = new Map();
    }

    /**
     * Computes a SHA-256 hex digest without retaining plaintext PINs in memory.
     * @param {string} value
     * @returns {string}
     */
    sha256(value) {
        return crypto.createHash('sha256').update(String(value)).digest('hex');
    }

    /**
     * Inserts an entry into a Map while keeping its size bounded.
     * @param {Map} map
     * @param {string} key
     * @param {*} value
     * @param {number} maxEntries
     */
    setBoundedEntry(map, key, value, maxEntries) {
        if (map.has(key)) {
            map.delete(key);
        } else if (map.size >= maxEntries) {
            const oldestKey = map.keys().next().value;
            if (oldestKey !== undefined) {
                map.delete(oldestKey);
            }
        }
        map.set(key, value);
    }

    /**
     * Lazily initializes the worker thread pool.
     */
    initPool() {
        if (this.isInitialized || process.env.DISABLE_WORKER_THREADS === 'true') {
            return;
        }
        this.isInitialized = true;
        this.isTerminating = false;

        for (let i = 0; i < POOL_SIZE; i += 1) {
            this.spawnWorker(i);
        }

        process.once('beforeExit', () => {
            this.terminateWorkerPool().catch(() => {});
        });
    }

    /**
     * Spawns a worker thread and registers lifecycle handlers.
     * @param {number} index
     */
    spawnWorker(index) {
        try {
            const worker = new Worker(WORKER_SCRIPT_PATH);
            worker.unref();
            const workerObj = {
                id: index,
                worker,
                isBusy: false,
                currentTaskId: null,
                activeTaskCallback: null
            };

            worker.on('message', (result) => {
                if (!workerObj.activeTaskCallback) return;
                const cb = workerObj.activeTaskCallback;
                workerObj.activeTaskCallback = null;
                workerObj.isBusy = false;
                workerObj.currentTaskId = null;
                worker.unref();
                cb(result);
                this.processQueue();
            });

            worker.on('error', (err) => {
                console.error(`[SellerPinAuth] Worker ${index} error:`, err);
                if (!workerObj.activeTaskCallback) return;
                const cb = workerObj.activeTaskCallback;
                workerObj.activeTaskCallback = null;
                workerObj.isBusy = false;
                workerObj.currentTaskId = null;
                worker.unref();
                cb({ error: err?.message || 'Worker error' });
            });

            worker.on('exit', (code) => {
                if (workerObj.activeTaskCallback) {
                    const cb = workerObj.activeTaskCallback;
                    workerObj.activeTaskCallback = null;
                    workerObj.isBusy = false;
                    workerObj.currentTaskId = null;
                    cb({ error: `Worker exited unexpectedly with code ${code}` });
                }

                const existingIdx = this.workers.findIndex((w) => w.id === index);
                if (existingIdx !== -1) {
                    this.workers.splice(existingIdx, 1);
                }

                if (this.isTerminating || process.env.DISABLE_WORKER_THREADS === 'true') {
                    return;
                }

                if (code !== 0) {
                    console.warn(`[SellerPinAuth] Worker ${index} exited with code ${code}. Respawning...`);
                }
                this.spawnWorker(index);
                this.processQueue();
            });

            this.workers.push(workerObj);
        } catch (err) {
            console.error(`[SellerPinAuth] Failed to spawn worker ${index}:`, err);
        }
    }

    /**
     * Dispatches queued bcrypt tasks to idle workers.
     */
    processQueue() {
        if (this.queue.length === 0) return;
        const idleWorker = this.workers.find((w) => !w.isBusy);
        if (!idleWorker) return;

        const nextItem = this.queue.shift();
        this.executeOnWorker(idleWorker, nextItem);
    }

    /**
     * Executes a bcrypt matching task on a specific worker.
     * @param {Object} workerObj
     * @param {Object} item
     */
    executeOnWorker(workerObj, item) {
        const { taskId, payload, resolve, reject } = item;
        workerObj.isBusy = true;
        workerObj.currentTaskId = taskId;
        workerObj.worker.ref();

        const timeoutId = setTimeout(() => {
            if (workerObj.currentTaskId !== taskId) return;
            workerObj.activeTaskCallback = null;
            workerObj.isBusy = false;
            workerObj.currentTaskId = null;
            workerObj.worker.unref();
            console.error(`[SellerPinAuth] Task ${taskId} timed out after ${TASK_TIMEOUT_MS}ms; terminating worker.`);
            workerObj.worker.terminate().catch(() => {});
            reject(new Error('PIN verification timed out'));
        }, TASK_TIMEOUT_MS);

        workerObj.activeTaskCallback = (result) => {
            clearTimeout(timeoutId);
            if (result?.error) {
                reject(new Error(result.error));
                return;
            }
            resolve(result?.matchedId ?? null);
        };

        try {
            workerObj.worker.postMessage({
                taskId,
                candidate: payload.candidate,
                hashes: payload.hashes
            });
        } catch (err) {
            clearTimeout(timeoutId);
            workerObj.activeTaskCallback = null;
            workerObj.isBusy = false;
            workerObj.currentTaskId = null;
            workerObj.worker.unref();
            reject(err);
        }
    }

    /**
     * Runs bcrypt matching against an array of `{ id, hash }` in the worker pool.
     * Falls back to main thread only when DISABLE_WORKER_THREADS=true.
     * @param {string} candidate
     * @param {Array<{id: number|string, hash: string}>} hashes
     * @returns {Promise<number|string|null>}
     */
    async matchCandidateInPool(candidate, hashes) {
        if (typeof candidate !== 'string' || !Array.isArray(hashes) || hashes.length === 0) {
            return null;
        }

        if (process.env.DISABLE_WORKER_THREADS === 'true') {
            for (const item of hashes) {
                if (!item?.hash) continue;
                if (await bcrypt.compare(candidate, item.hash)) {
                    return item.id;
                }
            }
            return null;
        }

        this.initPool();
        if (this.workers.length === 0) {
            throw new Error('No bcrypt worker threads available');
        }

        this.taskCounter += 1;
        const taskId = `pin-task-${this.taskCounter}`;

        return new Promise((resolve, reject) => {
            const item = {
                taskId,
                payload: { candidate, hashes },
                resolve,
                reject
            };
            const idleWorker = this.workers.find((w) => !w.isBusy);
            if (idleWorker) {
                this.executeOnWorker(idleWorker, item);
            } else {
                this.queue.push(item);
            }
        });
    }

    /**
     * Builds a fingerprint of active sellers and their current password hashes.
     * @param {Array<Object>} sellers
     * @returns {string}
     */
    buildSellersFingerprint(sellers) {
        const raw = sellers.map((s) => `${s.id}:${s.password || ''}`).join('|');
        return this.sha256(raw);
    }

    /**
     * Finds the first matching active seller for a PIN using cache, coalescing,
     * and non-blocking Worker Thread verification.
     * @param {number|string} companyId
     * @param {number|string} branchId
     * @param {string} rawPin
     * @param {Array<Object>} sellers
     * @returns {Promise<Object|null>}
     */
    async findMatchingSeller(companyId, branchId, rawPin, sellers = []) {
        if (typeof rawPin !== 'string' || rawPin.length === 0 || !Array.isArray(sellers) || sellers.length === 0) {
            return null;
        }

        const now = Date.now();
        const pinDigest = this.sha256(rawPin);
        const normalizedBranchId = branchId || 0;
        const positiveKey = `${companyId}:${normalizedBranchId}:${pinDigest}`;

        const cachedPositive = this.positiveCache.get(positiveKey);
        if (cachedPositive) {
            if (cachedPositive.expiresAt > now) {
                const matched = sellers.find(
                    (s) => s.id === cachedPositive.sellerId && s.password === cachedPositive.hashSnapshot
                );
                if (matched) {
                    return matched;
                }
            }
            this.positiveCache.delete(positiveKey);
        }

        const sellersFingerprint = this.buildSellersFingerprint(sellers);
        const negativeKey = `${companyId}:${pinDigest}:${sellersFingerprint}`;
        const negativeExpiresAt = this.negativeCache.get(negativeKey);
        if (negativeExpiresAt !== undefined) {
            if (negativeExpiresAt > now) {
                return null;
            }
            this.negativeCache.delete(negativeKey);
        }

        const inFlightKey = `${companyId}:${normalizedBranchId}:${pinDigest}:${sellersFingerprint}`;
        if (this.inFlightLookups.has(inFlightKey)) {
            return this.inFlightLookups.get(inFlightKey);
        }

        const lookupPromise = (async () => {
            const hashes = sellers
                .filter((s) => typeof s.password === 'string' && s.password.length > 0)
                .map((s) => ({ id: s.id, hash: s.password }));

            const matchedId = await this.matchCandidateInPool(rawPin, hashes);
            if (matchedId !== null && matchedId !== undefined) {
                const matchedSeller = sellers.find((s) => s.id === matchedId) || null;
                if (matchedSeller) {
                    this.setBoundedEntry(
                        this.positiveCache,
                        positiveKey,
                        {
                            sellerId: matchedSeller.id,
                            hashSnapshot: matchedSeller.password,
                            expiresAt: Date.now() + POSITIVE_CACHE_TTL_MS
                        },
                        MAX_CACHE_ENTRIES
                    );
                    this.negativeCache.delete(negativeKey);
                    return matchedSeller;
                }
            }

            this.setBoundedEntry(
                this.negativeCache,
                negativeKey,
                Date.now() + NEGATIVE_CACHE_TTL_MS,
                MAX_CACHE_ENTRIES
            );
            return null;
        })();

        this.inFlightLookups.set(inFlightKey, lookupPromise);
        try {
            return await lookupPromise;
        } finally {
            this.inFlightLookups.delete(inFlightKey);
        }
    }

    /**
     * Checks whether a PIN already exists among seller rows without blocking the Event Loop.
     * @param {string} rawPin
     * @param {Array<{id: number|string, password: string}>} rows
     * @returns {Promise<boolean>}
     */
    async hasDuplicatePin(rawPin, rows = []) {
        if (typeof rawPin !== 'string' || rawPin.length === 0 || !Array.isArray(rows) || rows.length === 0) {
            return false;
        }
        const hashes = rows
            .filter((r) => typeof r.password === 'string' && r.password.length > 0)
            .map((r) => ({ id: r.id, hash: r.password }));

        const matchedId = await this.matchCandidateInPool(rawPin, hashes);
        return matchedId !== null && matchedId !== undefined;
    }

    /**
     * Invalidates all cached positive and negative PIN lookups for a company.
     * @param {number|string} companyId
     */
    invalidateCompanySellerPinCache(companyId) {
        const prefix = `${companyId}:`;
        for (const key of this.positiveCache.keys()) {
            if (key.startsWith(prefix)) {
                this.positiveCache.delete(key);
            }
        }
        for (const key of this.negativeCache.keys()) {
            if (key.startsWith(prefix)) {
                this.negativeCache.delete(key);
            }
        }
    }

    /**
     * Checks whether a client IP has exceeded failed loginPos attempts for a company.
     * @param {number|string} companyId
     * @param {string} clientIp
     * @returns {{ blocked: boolean, retryAfterSeconds: number }}
     */
    checkLoginPosRateLimit(companyId, clientIp) {
        const key = `${companyId}:${clientIp || 'unknown'}`;
        const timestamps = this.failureHistory.get(key);
        if (!timestamps || timestamps.length === 0) {
            return { blocked: false, retryAfterSeconds: 0 };
        }

        const now = Date.now();
        const cutoff = now - RATE_LIMIT_WINDOW_MS;
        const recent = timestamps.filter((ts) => ts > cutoff);

        if (recent.length === 0) {
            this.failureHistory.delete(key);
            return { blocked: false, retryAfterSeconds: 0 };
        }

        if (recent.length !== timestamps.length) {
            this.failureHistory.set(key, recent);
        }

        if (recent.length >= RATE_LIMIT_MAX_FAILURES) {
            const oldestValid = recent[0];
            const retryAfterSeconds = Math.max(1, Math.ceil((oldestValid + RATE_LIMIT_WINDOW_MS - now) / 1000));
            return { blocked: true, retryAfterSeconds };
        }

        return { blocked: false, retryAfterSeconds: 0 };
    }

    /**
     * Records a failed loginPos attempt in the sliding window.
     * @param {number|string} companyId
     * @param {string} clientIp
     */
    recordLoginPosFailure(companyId, clientIp) {
        const key = `${companyId}:${clientIp || 'unknown'}`;
        const now = Date.now();
        const cutoff = now - RATE_LIMIT_WINDOW_MS;
        const existing = this.failureHistory.get(key) || [];
        const recent = existing.filter((ts) => ts > cutoff);
        recent.push(now);
        this.setBoundedEntry(this.failureHistory, key, recent, MAX_RATE_LIMIT_ENTRIES);
    }

    /**
     * Clears failed loginPos history after a successful authentication.
     * @param {number|string} companyId
     * @param {string} clientIp
     */
    clearLoginPosFailures(companyId, clientIp) {
        const key = `${companyId}:${clientIp || 'unknown'}`;
        this.failureHistory.delete(key);
    }

    /**
     * Terminates all worker threads gracefully (used during shutdown or tests).
     * @returns {Promise<void>}
     */
    async terminateWorkerPool() {
        this.isTerminating = true;
        while (this.queue.length > 0) {
            const item = this.queue.shift();
            item.reject(new Error('SellerPinAuth worker pool terminated'));
        }
        const workersToStop = [...this.workers];
        this.workers = [];
        this.isInitialized = false;
        await Promise.all(
            workersToStop.map((w) => w.worker.terminate().catch(() => {}))
        );
    }
}

const sellerPinAuthService = new SellerPinAuthService();

module.exports = {
    findMatchingSeller: (...args) => sellerPinAuthService.findMatchingSeller(...args),
    hasDuplicatePin: (...args) => sellerPinAuthService.hasDuplicatePin(...args),
    invalidateCompanySellerPinCache: (...args) => sellerPinAuthService.invalidateCompanySellerPinCache(...args),
    checkLoginPosRateLimit: (...args) => sellerPinAuthService.checkLoginPosRateLimit(...args),
    recordLoginPosFailure: (...args) => sellerPinAuthService.recordLoginPosFailure(...args),
    clearLoginPosFailures: (...args) => sellerPinAuthService.clearLoginPosFailures(...args),
    terminateWorkerPool: () => sellerPinAuthService.terminateWorkerPool()
};
