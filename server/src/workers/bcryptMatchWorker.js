/**
 * Worker Thread for CPU-bound bcrypt PIN/password comparison.
 * Keeps bcryptjs hashing off the main Node.js Event Loop.
 */
const { parentPort } = require('worker_threads');
const bcrypt = require('bcryptjs');

if (!parentPort) {
    throw new Error('bcryptMatchWorker must be run as a Worker Thread');
}

parentPort.on('message', (message) => {
    const { taskId, candidate, hashes } = message || {};
    try {
        if (typeof candidate !== 'string' || !Array.isArray(hashes)) {
            parentPort.postMessage({ taskId, matchedId: null });
            return;
        }

        let matchedId = null;
        for (let i = 0; i < hashes.length; i += 1) {
            const item = hashes[i];
            if (!item || typeof item.hash !== 'string' || item.hash.length === 0) {
                continue;
            }
            if (bcrypt.compareSync(candidate, item.hash)) {
                matchedId = item.id;
                break;
            }
        }

        parentPort.postMessage({ taskId, matchedId });
    } catch (err) {
        parentPort.postMessage({
            taskId,
            error: err?.message || 'Unexpected error in bcryptMatchWorker'
        });
    }
});
