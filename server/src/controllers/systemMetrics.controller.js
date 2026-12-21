const { collectServerMetrics } = require('../services/serverTelemetry.service');
const { getSlowQueriesReport, resetSlowQueryStats } = require('../services/slowQueriesMonitor.service');

const getSystemMetrics = async (req, res) => {
    try {
        const metricsPayload = await collectServerMetrics();
        res.json(metricsPayload);
    } catch (err) {
        console.error('[SystemMetrics] Error in getSystemMetrics:', err);
        res.status(500).json({ message: 'Error obteniendo métricas del sistema', error: err.message });
    }
};

const getSlowQueries = async (req, res) => {
    try {
        const { window = '24h', sortBy = 'avg_ms', limit = 30, search = '' } = req.query || {};
        const report = await getSlowQueriesReport({ window, sortBy, limit, search });
        res.json(report);
    } catch (err) {
        console.error('[SystemMetrics] Error in getSlowQueries:', err);
        res.status(500).json({ message: 'Error obteniendo consultas lentas de MySQL', error: err.message });
    }
};

const resetSlowQueries = async (req, res) => {
    try {
        const result = await resetSlowQueryStats();
        res.json({ message: 'Contadores de consultas lentas reiniciados', ...result });
    } catch (err) {
        console.error('[SystemMetrics] Error in resetSlowQueries:', err);
        res.status(500).json({ message: 'Error reiniciando contadores de consultas lentas', error: err.message });
    }
};

const triggerDeploy = async (req, res) => {
    try {
        const webhookPort = parseInt(process.env.WEBHOOK_PORT || '7777', 10);
        const ctrl = new AbortController();
        const timeoutId = setTimeout(() => ctrl.abort(), 3000);
        const resp = await fetch(`http://127.0.0.1:${webhookPort}/deploy`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                force: true,
                triggered_by: req.user?.username || 'admin',
                release_note: typeof req.body?.release_note === 'string' ? req.body.release_note.trim() : ''
            }),
            signal: ctrl.signal,
        });
        clearTimeout(timeoutId);
        const data = await resp.json().catch(() => ({}));
        res.json({ success: true, message: 'Despliegue iniciado correctamente', ...data });
    } catch (err) {
        res.status(502).json({
            success: false,
            message: 'No se pudo contactar al servicio de auto-despliegue en puerto 7777: ' + err.message
        });
    }
};

module.exports = {
    getSystemMetrics,
    getSlowQueries,
    resetSlowQueries,
    triggerDeploy,
};
