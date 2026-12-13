/**
 * SQL-based Transmission Queue
 */

const pool = require('../../config/db');
const axios = require('axios');
const { authenticate, transmitDTE } = require('../transmission/transmissionService');
const { getSchemaVersion } = require('../utils/versionMap');
const { enrichAcceptedDTE } = require('../services/dte/dteEnricher');

async function addToQueue(dteId) {
    const nextAttemptAt = new Date();
    await pool.query(
        'INSERT INTO transmission_queue (dte_id, next_attempt_at) VALUES (?, ?) ON DUPLICATE KEY UPDATE status = "WAITING", next_attempt_at = ?',
        [dteId, nextAttemptAt, nextAttemptAt]
    );
}

let isProcessingQueue = false;

function formatMhDatetime(rawDate) {
    if (!rawDate || typeof rawDate !== 'string') return null;
    if (rawDate.includes('/')) {
        const [datePart, timePart] = rawDate.split(' ');
        const [day, month, year] = (datePart || '').split('/');
        if (year && month && day) {
            return `${year}-${month}-${day}${timePart ? ' ' + timePart : ''}`;
        }
    }
    return rawDate;
}

async function processQueue() {
    if (isProcessingQueue) return;
    isProcessingQueue = true;
    try {
        // Recuperar tareas que hayan quedado atoradas en PROCESSING por reinicio abrupto (> 5 min)
        await pool.query(
            'UPDATE transmission_queue SET status = "FAILED" WHERE status = "PROCESSING" AND updated_at < DATE_SUB(NOW(), INTERVAL 5 MINUTE)'
        ).catch(() => {});

        // 1. Get pending tasks
        const [tasks] = await pool.query(
            'SELECT tq.*, d.venta_id, d.company_id, d.codigo_generacion, d.tipo_dte, d.ambiente, d.json_original, d.json_firmado, c.nit, c.api_user, c.api_password ' +
            'FROM transmission_queue tq ' +
            'JOIN dtes d ON tq.dte_id = d.id ' +
            'JOIN companies c ON d.company_id = c.id ' +
            'WHERE tq.status IN ("WAITING", "FAILED") AND tq.attempts < tq.max_attempts AND tq.next_attempt_at <= NOW() ' +
            'LIMIT 10'
        );

        if (tasks.length === 0) return;

        for (const task of tasks) {
            try {
                const [claim] = await pool.query(
                    'UPDATE transmission_queue SET status = "PROCESSING" WHERE id = ? AND status IN ("WAITING", "FAILED")',
                    [task.id]
                );
                if (!claim.affectedRows) continue;

                const effectiveApiUser = (task.api_user || '').trim() || String(task.nit || '').replace(/\D/g, '');

                // 2. Authenticate (usar el ambiente del documento, que ya refleja sucursal → empresa)
                const auth = await authenticate(effectiveApiUser, task.api_password, task.ambiente);
                if (!auth.success) {
                    throw new Error(auth.message || 'Error de autenticación con Hacienda');
                }

                // 3. Transmit
                const version = getSchemaVersion(task.tipo_dte);
                const result = await transmitDTE(auth.token, task.json_firmado, {
                    ambiente: task.ambiente,
                    tipoDte: task.tipo_dte,
                    codigoGeneracion: task.codigo_generacion,
                    version: version,
                    apiUser: effectiveApiUser
                });

                if (result.success && result.status === 'PROCESADO') {
                    // 4. Update DTE with reception seal and signature
                    const [currRows] = await pool.query('SELECT json_original, json_firmado FROM dtes WHERE id = ?', [task.dte_id]);
                    let updatedJsonStr = null;
                    if (currRows.length > 0 && currRows[0].json_original) {
                        const enriched = enrichAcceptedDTE(currRows[0].json_original, currRows[0].json_firmado, result.selloRecepcion);
                        updatedJsonStr = JSON.stringify(enriched);
                    }
                    const formattedFh = formatMhDatetime(result.fhProcesamiento);

                    await pool.query(
                        'UPDATE dtes SET status = "ACCEPTED", sello_recepcion = ?, fh_procesamiento = COALESCE(?, fh_procesamiento), json_original = COALESCE(?, json_original) WHERE id = ?',
                        [result.selloRecepcion, formattedFh, updatedJsonStr, task.dte_id]
                    );
                    if (task.venta_id) {
                        await pool.query(
                            'UPDATE sales_headers SET sello_recepcion = ?, fh_procesamiento = COALESCE(?, fh_procesamiento) WHERE id = ?',
                            [result.selloRecepcion, formattedFh, task.venta_id]
                        );
                    }
                    await pool.query('UPDATE transmission_queue SET status = "COMPLETED", attempts = attempts + 1 WHERE id = ?', [task.id]);

                    // Create event
                    await pool.query('INSERT INTO dte_events (dte_id, event_type, description) VALUES (?, "TRANSMITTED", "Documento aceptado por MH")', [task.dte_id]);

                    // Notificar envío de correo si existe venta_id
                    if (task.venta_id) {
                        const mainServerUrl = process.env.MAIN_SERVER_URL || 'http://localhost:4000';
                        try {
                            await axios.post(`${mainServerUrl}/api/internal/dte/notify-accepted`, {
                                codigoGeneracion: task.codigo_generacion,
                                ventaId: task.venta_id,
                                companyId: task.company_id
                            }, { timeout: 10000 });
                            console.log(`[QueueWorker] 📧 Notificación de correo enviada para venta ${task.venta_id}`);
                        } catch (mailErr) {
                            console.warn(`[QueueWorker] ⚠️ Error notificando envío de correo: ${mailErr.message}`);
                        }
                    }
                } else {
                    throw new Error(JSON.stringify(result.error || result.data || 'Rechazo MH sin detalle'));
                }

            } catch (error) {
                const errMsg = String(error?.message || 'Error desconocido en transmisión');
                console.error(`Error processing task ${task.id}:`, errMsg);

                const attempts = (task.attempts || 0) + 1;

                // Check if it's a connectivity error to Hacienda
                const isConnectivityError = ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN', 'timeout', '502', '503', '504']
                    .some(pattern => errMsg.toLowerCase().includes(pattern.toLowerCase()));

                // Solo desviar a contingencia si ya se agotaron los reintentos permitidos de la cola
                if (isConnectivityError && attempts >= task.max_attempts) {
                    const contingencyService = require('../contingency/contingencyService');
                    await contingencyService.addToContingencyQueue({
                        companyId: task.company_id,
                        codigoGeneracion: task.codigo_generacion,
                        tipoDocumento: task.tipo_dte,
                        jsonDte: task.json_original,
                        jsonFirmado: task.json_firmado
                    });

                    await pool.query('UPDATE transmission_queue SET status = "FAILED", last_error = "CONTINGENCIA", attempts = ? WHERE id = ?', [attempts, task.id]);
                    await pool.query('UPDATE dtes SET status = "CONTINGENCIA_PENDIENTE" WHERE id = ?', [task.dte_id]);
                    continue;
                }
                const backoffMinutes = [1, 5, 15, 60, 360][attempts - 1] || 1440;
                const nextAttemptAt = new Date(Date.now() + backoffMinutes * 60000);

                await pool.query(
                    'UPDATE transmission_queue SET status = "FAILED", attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?',
                    [attempts, nextAttemptAt, errMsg, task.id]
                );

                if (attempts >= task.max_attempts) {
                    await pool.query('UPDATE dtes SET status = "REJECTED", respuesta_hacienda = ? WHERE id = ?', [errMsg, task.dte_id]);
                }

                await pool.query('INSERT INTO dte_errors (dte_id, codigo_error, mensaje_error) VALUES (?, "TRANS_ERR", ?)', [task.dte_id, errMsg]);
            }
        }
    } catch (queueErr) {
        console.error('[TransmissionQueue] Error al procesar cola de transmisión:', queueErr.message);
    } finally {
        isProcessingQueue = false;
    }
}

let queueInterval = null;

function startQueueWorker(intervalMs = 60000) {
    if (queueInterval) return;
    queueInterval = setInterval(() => {
        processQueue().catch(err => {
            console.error('[TransmissionQueue] Error no capturado en worker:', err.message);
        });
    }, intervalMs);
    console.log(`Queue worker started (interval: ${intervalMs}ms)`);
}

function stopQueueWorker() {
    if (queueInterval) {
        clearInterval(queueInterval);
        queueInterval = null;
    }
}

module.exports = { addToQueue, processQueue, startQueueWorker, stopQueueWorker };
