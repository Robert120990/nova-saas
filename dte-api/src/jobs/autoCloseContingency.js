/**
 * Background Job: Auto-Close Contingency Periods
 * Verifica periódicamente la estabilidad de conexión con el Ministerio de Hacienda.
 * Si Hacienda se encuentra operativa y el período ha cumplido el tiempo mínimo de enfriamiento,
 * cierra la contingencia automáticamente, transmite el informe oficial y dispara la retransmisión.
 */

const pool = require('../config/db');
const { authenticate } = require('../transmission/transmissionService');
const { resolveDteCredentials } = require('../utils/dteCredentials');
const { stopContingency, sendContingencyReport } = require('../contingency/contingencyService');
const { contingencyQueue } = require('../queue');

const MIN_OPEN_MINUTES = parseInt(process.env.CONTINGENCY_AUTO_CLOSE_MIN_MINUTES, 10) || 5;

async function checkAndAutoCloseContingencies(options = {}) {
    try {
        const { isSimulatedOutage } = require('../config/haciendaConfig');
        // Chequeo en memoria y chequeo directo en base de datos para máxima consistencia
        const [flagRows] = await pool.query('SELECT flag_value FROM system_runtime_flags WHERE flag_key = "simulated_outage" LIMIT 1');
        const dbOutage = flagRows.length > 0 && (flagRows[0].flag_value === 'true' || flagRows[0].flag_value === '1');

        if (isSimulatedOutage() || dbOutage) {
            console.log('[AutoContingencyCloser] Simulación de corte activa en el POS (verificada en BD/memoria). Se suspende auto-cierre.');
            return;
        }

        const { bypassCooldown = false } = options;
        // 1. Buscar contingencias abiertas que hayan sido originadas por activación automática (tipo 1 o motivo automático)
        // y con al menos MIN_OPEN_MINUTES de duración (salvo que bypassCooldown sea true en pruebas).
        const [openContingencies] = await pool.query(
            'SELECT dc.id, dc.company_id, dc.branch_id, dc.fecha_inicio, dc.ambiente AS contingency_ambiente, ' +
            'TIMESTAMPDIFF(MINUTE, dc.fecha_inicio, NOW()) as minutes_open, ' +
            'c.nit, c.api_user, c.api_password, c.sandbox_use_prod_api_password, c.api_password_test, c.ambiente, ' +
            'b.ambiente AS branch_ambiente ' +
            'FROM dte_contingencies dc ' +
            'JOIN companies c ON dc.company_id = c.id ' +
            'LEFT JOIN branches b ON dc.branch_id = b.id ' +
            'WHERE dc.estado = "OPEN" ' +
            'AND (dc.motivo LIKE "%activación automática%" OR dc.motivo LIKE "%auto%") ' +
            (bypassCooldown ? '' : 'AND TIMESTAMPDIFF(MINUTE, dc.fecha_inicio, NOW()) >= ' + pool.escape(MIN_OPEN_MINUTES))
        );

        if (openContingencies.length === 0) return;

        console.log(`[AutoContingencyCloser] Evaluando ${openContingencies.length} período(s) de contingencia abierto(s)...`);

        for (const task of openContingencies) {
            try {
                const ambiente = task.contingency_ambiente || task.branch_ambiente || task.ambiente;
                const creds = resolveDteCredentials(task, ambiente);

                // 2. Comprobar salud real de conexión y autenticación con Hacienda (forzando verificación sin token en caché)
                const auth = await authenticate(creds.apiUser, creds.apiPassword, creds.mhAmbiente, true);

                if (auth.success) {
                    // 3. Generar, validar, firmar y transmitir el reporte oficial del evento a Hacienda PRIMERO
                    const reportResult = await sendContingencyReport(task.id);
                    if (reportResult.success && reportResult.selloRecepcion) {
                        // 4. Cerrar el período en base de datos SOLO cuando el reporte fue aceptado por MH
                        await stopContingency(task.id);
                        console.log(`[AutoContingencyCloser] ✅ Reporte de contingencia ${task.id} enviado exitosamente a Hacienda. Período cerrado e iniciando retransmisión...`);
                        // 5. Disparar cola BullMQ de retransmisión solo cuando el evento ya fue registrado en Hacienda
                        contingencyQueue.enqueueContingencyDocuments(task.company_id).catch(err => {
                            console.error('[AutoContingencyCloser] Error encolando documentos en BullMQ:', err.message);
                        });
                    } else {
                        console.warn(`[AutoContingencyCloser] ⚠️ Reporte de contingencia ${task.id} no pudo enviarse a MH (${reportResult.message}). El período PERMANECE ABIERTO.`);
                    }
                } else {
                    console.log(`[AutoContingencyCloser] ⏳ Hacienda continúa no disponible para empresa ${task.company_id}: ${auth.message}`);
                }
            } catch (innerErr) {
                console.error(`[AutoContingencyCloser] Error evaluando contingencia ${task.id}:`, innerErr.message);
            }
        }
    } catch (err) {
        console.error('[AutoContingencyCloser] Error general en job:', err.message);
    }
}

let autoCloseWorker = null;

function startAutoCloseWorker(intervalMs = 300000) {
    if (autoCloseWorker) return;
    autoCloseWorker = setInterval(() => {
        checkAndAutoCloseContingencies().catch(err => {
            console.error('[AutoContingencyCloser] Error no capturado en worker:', err.message);
        });
    }, intervalMs);
    console.log(`[AutoContingencyCloser] Started (interval: ${intervalMs}ms, min cooldown: ${MIN_OPEN_MINUTES}m)`);
}

module.exports = {
    checkAndAutoCloseContingencies,
    startAutoCloseWorker
};
