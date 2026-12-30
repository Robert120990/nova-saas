require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { initSentry, setupSentryErrorHandler } = require('./config/sentry');
const { logger, httpLogger } = require('./utils/logger');
const authRoutes = require('./routes/auth.routes');
const integrationContractRoutes = require('./routes/integrationContract.routes');
const apiRoutes = require('./routes/api.routes');
const { syncAllCrtCertificates } = require('./utils/certSync');
const { ensureGasCreditosSaleLinkSchema } = require('./services/gasCloseout/gasCreditoSaleLink.service');
const releaseStateService = require('./services/releaseState.service');
const { ensureRoleUpdatePolicyColumn } = require('./controllers/role.controller');
const { ensureCctvHealthSchema, startCctvHealthMonitor, stopCctvHealthMonitor } = require('./services/cctv/cctvHealthMonitor.service');

const app = express();
app.set('trust proxy', 1);

// Initialize Sentry tracking
initSentry(app);

// Ensure uploads directories exist
const uploadsDir = path.join(__dirname, '..', 'uploads');
const certsDir = path.join(__dirname, '..', 'certificados-p12pfx');
const crtsDir = path.join(__dirname, '..', 'certificados-crt');

[uploadsDir, certsDir, crtsDir].forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

// File logger fallback stream setup
const logsDir = path.join(__dirname, '..', 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
const logFile = fs.createWriteStream(path.join(logsDir, 'server.log'), { flags: 'a' });

const _log = console.log;
const _error = console.error;
const _warn = console.warn;

const serializeLogArg = (arg) => {
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message;
    try {
        const json = JSON.stringify(arg);
        return json !== undefined ? json : String(arg);
    } catch {
        try { return String(arg); } catch { return '[unserializable]'; }
    }
};

console.log = (...args) => { logFile.write(`[${new Date().toISOString()}] [LOG] ${args.map(serializeLogArg).join(' ')}\n`); _log.apply(console, args); };
console.error = (...args) => { logFile.write(`[${new Date().toISOString()}] [ERROR] ${args.map(serializeLogArg).join(' ')}\n`); _error.apply(console, args); };
console.warn = (...args) => { logFile.write(`[${new Date().toISOString()}] [WARN] ${args.map(serializeLogArg).join(' ')}\n`); _warn.apply(console, args); };

const gzipCompression = require('./middlewares/compression');

// Middlewares
app.use(httpLogger);
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
});
const configuredCorsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);
app.use(cors(configuredCorsOrigins.length > 0 ? {
    origin: (origin, callback) => {
        if (!origin || configuredCorsOrigins.includes(origin) || configuredCorsOrigins.includes('*')) {
            return callback(null, true);
        }
        return callback(new Error('Origen no permitido por CORS'));
    },
    credentials: true
} : {}));
app.use(gzipCompression);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));
const staticUploadsMiddleware = express.static(uploadsDir, {
    setHeaders: (res, filePath) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:;");
        if (/\.(html?|xml)$/i.test(filePath)) {
            res.setHeader('Content-Disposition', 'attachment');
        } else {
            res.setHeader('Content-Disposition', 'inline');
        }
    }
});
app.use('/uploads', staticUploadsMiddleware);
app.use('/api/uploads', staticUploadsMiddleware);

// Prevenir cache HTTP en respuestas dinámicas de la API (permitir caché corta privada en catálogos estáticos)
app.use('/api', (req, res, next) => {
    if (req.method === 'GET' && req.path.startsWith('/catalogs')) {
        res.set('Cache-Control', 'private, max-age=300');
    } else {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
    }
    next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/integration', integrationContractRoutes);

// Restart DTE API (usa DTE_API_URL configurado en .env)
app.post('/api/restart', express.json(), async (req, res) => {
    const expectedKey = process.env.RESTART_KEY;
    const key = req.body?.restart_key || req.body?.key || req.headers['x-restart-key'];
    if (!expectedKey || !key || key !== expectedKey) {
        return res.status(401).json({ message: 'restart_key inválida' });
    }
    try {
        const dteApiBase = (process.env.DTE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
        const response = await fetch(`${dteApiBase}/restart`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ restart_key: key })
        });
        const data = await response.json();
        res.json(data);
    } catch (e) {
        res.status(502).json({ message: 'Error conectando con dte-api: ' + e.message });
    }
});

// Health check, Versioning & Update Readiness Gate
const getAppVersionInfo = (forceFresh = false) => releaseStateService.getPublishedReleaseInfo(forceFresh);

const initialVersionInfo = getAppVersionInfo(true);

app.get(['/health', '/api/health'], (req, res) => {
    const current = getAppVersionInfo();
    res.json({
        status: 'OK',
        version: current.commit,
        commit: current.commit,
        appVersion: current.version,
        softCommit: current.softCommit || null,
        softVersion: current.softVersion || null,
        softCommits: Array.isArray(current.softCommits) ? current.softCommits : [],
        silent: Boolean(current.silent),
        summary: current.summary || '',
        notes: Array.isArray(current.notes) ? current.notes : [],
        publishedAt: current.publishedAt || null,
        ready: current.ready !== false,
        deployInProgress: Boolean(current.deployInProgress),
        deployStage: current.deployStage || null,
        environment: process.env.NODE_ENV,
        timestamp: new Date()
    });
});

app.get('/api/system/update-readiness', async (req, res) => {
    try {
        const readiness = await releaseStateService.checkUpdateReadiness();
        res.json(readiness);
    } catch (err) {
        res.status(500).json({
            ready: false,
            deployInProgress: true,
            reason: 'Error verificando estado de servicios del servidor.',
            error: err.message
        });
    }
});

app.use('/api', apiRoutes);

// Serve client built files in production with strict cache headers for SPA/PWA
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, {
        setHeaders: (res, filePath) => {
            const normalized = filePath.replace(/\\/g, '/');
            if (
                normalized.endsWith('index.html') ||
                normalized.endsWith('sw.js') ||
                normalized.endsWith('version.json') ||
                normalized.endsWith('manifest.webmanifest')
            ) {
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                res.setHeader('Pragma', 'no-cache');
                res.setHeader('Expires', '0');
            } else if (normalized.includes('/assets/')) {
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
        }
    }));
    app.get('*', (req, res) => {
        if (req.path.startsWith('/assets/') || req.path.startsWith('/uploads') || req.path.startsWith('/ws')) {
            return res.status(404).end();
        }
        if (req.path.startsWith('/api')) {
            return res.status(404).json({ message: 'Ruta API no encontrada' });
        }
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(path.join(clientDist, 'index.html'));
    });
}

// Setup Sentry express error handler
setupSentryErrorHandler(app);

// Error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    logger.error({ err, path: req.path, method: req.method }, `GLOBAL ERROR: ${err.message}`);
    const isProd = process.env.NODE_ENV === 'production';
    res.status(500).json({ 
        message: 'Error interno del servidor', 
        error: isProd ? undefined : err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
});

const http = require('http');
const { initWebSocket, setAppVersion } = require('./services/websocket.service');
const { startWorker } = require('./services/notificationWorker');
const { startBot: startTelegramBot, stopBot: stopTelegramBot } = require('./services/telegram.service');
const { startDailyBriefingCron } = require('./services/telegramDailyBriefing.service');
const { startSuspiciousSalesDetector } = require('./services/suspiciousSalesDetector');
const { startRrsAutoSyncCron } = require('./services/rrsVentasTiendaAutoSync.service');
const { startEnergyAutoSyncCron } = require('./services/energySystem.service');
const { startRetentionCleanupCron, stopRetentionCleanupCron } = require('./services/dbRetentionCleanup.service');
const { flushAuditBuffer } = require('./services/audit.service');
const { preloadHaciendaCatalogs } = require('./services/catalogCache.service');
const { mailQueue } = require('./queue');

// Evitar que un error no capturado (unhandledRejection) tumbe el servidor
// a mitad de una respuesta: se registra la causa y el proceso sigue vivo.
process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled Rejection (no tumba el server)');
});
process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught Exception (no tumba el server)');
});

const PORT = process.env.PORT || 4000;
const server = http.createServer(app);

// Inicializar el WebSocket acoplado al servidor HTTP con la versión del servidor
initWebSocket(server, {
    version: initialVersionInfo.version,
    commit: initialVersionInfo.commit,
    softCommit: initialVersionInfo.softCommit || null,
    softVersion: initialVersionInfo.softVersion || null,
    softCommits: Array.isArray(initialVersionInfo.softCommits) ? initialVersionInfo.softCommits : [],
    silent: Boolean(initialVersionInfo.silent),
    summary: initialVersionInfo.summary || '',
    notes: initialVersionInfo.notes || [],
    publishedAt: initialVersionInfo.publishedAt || null,
    ready: initialVersionInfo.ready !== false
});

// Monitoreo de nuevas versiones publicadas y verificadas para difusión vía WebSocket
let lastBroadcastCommit = initialVersionInfo.commit;
const versionWatcherInterval = setInterval(() => {
    const current = getAppVersionInfo();
    if (
        !current.deployInProgress &&
        current.ready !== false &&
        current.commit &&
        current.commit !== 'unknown' &&
        current.commit !== lastBroadcastCommit
    ) {
        lastBroadcastCommit = current.commit;
        console.log(`[VersionWatcher] Nueva versión lista y verificada: ${current.version} (#${current.commit}), notificando a clientes...`);
        setAppVersion({
            version: current.version,
            commit: current.commit,
            softCommit: current.softCommit || null,
            softVersion: current.softVersion || null,
            softCommits: Array.isArray(current.softCommits) ? current.softCommits : [],
            silent: Boolean(current.silent),
            summary: current.summary || '',
            notes: current.notes || [],
            publishedAt: current.publishedAt || null,
            ready: true
        });
    }
}, 8000);

let isShuttingDown = false;
const gracefulShutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, 'Iniciando cierre ordenado (Graceful Shutdown) del servidor...');

    const forceExitTimer = setTimeout(() => {
        logger.error('Cierre forzado por exceder tiempo límite de 10s');
        process.exit(1);
    }, 10000);
    forceExitTimer.unref();

    clearInterval(versionWatcherInterval);
    try { stopRetentionCleanupCron(); } catch { /* ignore */ }
    try { stopTelegramBot(); } catch { /* ignore */ }
    try { stopCctvHealthMonitor(); } catch { /* ignore */ }

    // 1. Dejar de aceptar nuevas conexiones HTTP pero drenar las activas
    if (server.listening) {
        if (typeof server.closeIdleConnections === 'function') {
            server.closeIdleConnections();
        }
        await new Promise((resolve) => {
            server.close((err) => {
                if (err) logger.error({ err }, 'Error al cerrar servidor HTTP');
                else logger.info('Servidor HTTP cerró recepción de nuevas conexiones. Peticiones activas drenadas.');
                resolve();
            });
        });
    }

    // 2. Cerrar colas y workers
    try {
        await mailQueue.close();
    } catch (e) {
        logger.error({ err: e.message }, 'Error cerrando mailQueue');
    }

    // 3. Flush pending audit logs and close database pool
    try {
        await flushAuditBuffer();
    } catch (e) {
        logger.error({ err: e.message }, 'Error drenando buffer de auditoría');
    }
    try {
        const pool = require('./config/db');
        await pool.end();
        logger.info('Pool de conexiones MySQL cerrado exitosamente.');
    } catch (e) {
        logger.error({ err: e.message }, 'Error cerrando pool MySQL');
    }

    clearTimeout(forceExitTimer);
    logger.info('Servidor apagado ordenadamente sin pérdida de datos.');
    process.exit(0);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Inicializar worker de notificaciones en segundo plano
startWorker();

ensureGasCreditosSaleLinkSchema().catch(err => {
    console.error('[Startup] Error verifying gas_station_closeout_creditos sale_id schema:', err.message);
});

ensureRoleUpdatePolicyColumn().catch(err => {
    console.error('[Startup] Error verifying roles.update_policy schema:', err.message);
});

ensureCctvHealthSchema().catch(err => {
    console.error('[Startup] Error verifying CCTV health schema:', err.message);
});

server.listen(PORT, () => {
    console.log(`Servidor SaaS corriendo en puerto ${PORT}`);
    startTelegramBot();
    startDailyBriefingCron();
    startSuspiciousSalesDetector();
    startRrsAutoSyncCron();
    startEnergyAutoSyncCron();
    startRetentionCleanupCron();
    startCctvHealthMonitor();
    preloadHaciendaCatalogs();
    syncAllCrtCertificates();
    if (typeof process.send === 'function') {
        process.send('ready');
    }
});
