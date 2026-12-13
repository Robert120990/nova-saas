const zlib = require('zlib');

const COMPRESSIBLE_CONTENT_TYPE = /^(application\/(json|javascript|xml)|text\/|image\/svg\+xml)/i;
const MIN_COMPRESS_BYTES = 1024;

/**
 * Lightweight, dependency-free async gzip middleware for JSON/text API responses.
 * Uses libuv's threadpool via zlib.gzip so it does not block the main Event Loop,
 * and intentionally skips streams, SSE, PDFs, Excel files, and small payloads.
 */
function gzipCompression(req, res, next) {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/i.test(acceptEncoding) || req.method === 'HEAD') {
        return next();
    }

    const originalSend = res.send.bind(res);
    res.send = function compressedSend(body) {
        if (
            body === undefined ||
            body === null ||
            res.headersSent ||
            res.getHeader('Content-Encoding') ||
            res.statusCode === 204 ||
            res.statusCode === 304
        ) {
            return originalSend(body);
        }

        const contentType = String(res.getHeader('Content-Type') || '');
        if (!COMPRESSIBLE_CONTENT_TYPE.test(contentType)) {
            return originalSend(body);
        }

        if (!Buffer.isBuffer(body) && typeof body !== 'string') {
            return originalSend(body);
        }

        const rawBuf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
        if (rawBuf.length < MIN_COMPRESS_BYTES) {
            return originalSend(body);
        }

        zlib.gzip(rawBuf, { level: zlib.constants.Z_BEST_SPEED }, (err, compressed) => {
            if (res.writableEnded || res.destroyed || res.headersSent) {
                return;
            }
            if (err || !compressed || compressed.length >= rawBuf.length) {
                return originalSend(body);
            }
            res.setHeader('Content-Encoding', 'gzip');
            if (typeof res.vary === 'function') {
                res.vary('Accept-Encoding');
            } else {
                const existingVary = res.getHeader('Vary');
                res.setHeader('Vary', existingVary ? `${existingVary}, Accept-Encoding` : 'Accept-Encoding');
            }
            res.setHeader('Content-Length', compressed.length);
            return originalSend(compressed);
        });

        return res;
    };

    next();
}

module.exports = gzipCompression;
