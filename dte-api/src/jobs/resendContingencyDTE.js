/**
 * Background Job: Resend Contingency DTEs
 * Con retry logic y máximo de intentos
 */

const pool = require('../../config/db');
const axios = require('axios');
const { authenticate, transmitDTE } = require('../transmission/transmissionService');
const { getSchemaVersion } = require('../utils/versionMap');
const { getMHAmbiente } = require('../config/haciendaConfig');
const { resolveDteCredentials } = require('../utils/dteCredentials');
const { enrichAcceptedDTE } = require('../services/dte/dteEnricher');

const MAX_RETRIES = 5;

let isProcessingContingency = false;

async function processContingencyQueue() {
    if (isProcessingContingency) return;
    isProcessingContingency = true;
    try {
        const { isSimulatedOutage } = require('../config/haciendaConfig');
        const [flagRows] = await pool.query('SELECT flag_value FROM system_runtime_flags WHERE flag_key = "simulated_outage" LIMIT 1');
        const dbOutage = flagRows.length > 0 && (flagRows[0].flag_value === 'true' || flagRows[0].flag_value === '1');
        if (isSimulatedOutage() || dbOutage) {
            console.log('[ContingencyWorker] Simulación de corte activa. Se pospone procesamiento de cola.');
            return;
        }

        console.log('[ContingencyWorker] Processing queue...');

        // 1. Get pending contingency documents (solo de empresas cuya contingencia en ese mismo ambiente esté CERRADA)
        const [tasks] = await pool.query(
            'SELECT cd.*, c.nit, c.api_user, c.api_password, c.sandbox_use_prod_api_password, c.api_password_test, ' +
            'c.certificate_path, c.certificate_password, c.sandbox_use_prod_cert_password, c.certificate_password_test, ' +
            'c.certificate_crt_path, c.sandbox_use_prod_crt, c.certificate_crt_test_path, ' +
            'd.ambiente, d.id as dte_id, d.venta_id, d.company_id ' +
            'FROM dte_contingency_documents cd ' +
            'JOIN dtes d ON cd.codigo_generacion = d.codigo_generacion ' +
            'JOIN companies c ON d.company_id = c.id ' +
            'WHERE cd.estado_envio = "PENDING" AND (cd.retry_count IS NULL OR cd.retry_count < ?) ' +
            '  AND NOT EXISTS (' +
            '      SELECT 1 FROM dte_contingencies dc ' +
            '      WHERE dc.company_id = d.company_id AND dc.estado = "OPEN" ' +
            '        AND ((d.ambiente = "00" AND dc.ambiente = "00") OR (d.ambiente != "00" AND (dc.ambiente IS NULL OR dc.ambiente = "01")))' +
            '  ) ' +
            'ORDER BY cd.created_at ASC LIMIT 10',
            [MAX_RETRIES]
        );

        if (tasks.length === 0) return;

        console.log(`[ContingencyWorker] Processing ${tasks.length} pending documents`);

        for (const task of tasks) {
            try {
                // Validación de Normativa MH: Verificar que el Evento de Contingencia asociado haya sido RECIBIDO por Hacienda
                if (task.contingency_id) {
                    const [contEvent] = await pool.query(
                        'SELECT id, estado, sello_recepcion, respuesta_hacienda FROM dte_contingencies WHERE id = ?',
                        [task.contingency_id]
                    );
                    if (contEvent.length > 0 && !contEvent[0].sello_recepcion) {
                        console.log(`[ContingencyWorker] Evento #${task.contingency_id} sin confirmar ante Hacienda. Transmitiendo reporte de evento primero...`);
                        const { sendContingencyReport } = require('../contingency/contingencyService');
                        const reportResult = await sendContingencyReport(task.contingency_id);
                        if (!reportResult.success && !reportResult.selloRecepcion) {
                            console.warn(`[ContingencyWorker] Evento de contingencia #${task.contingency_id} no pudo ser confirmado por Hacienda: ${reportResult.message}. Intento de DTE pospuesto.`);
                            continue;
                        }
                    }
                }

                // 2. Authenticate (resolviendo credenciales Sandbox o Producción según ambiente del DTE)
                const creds = resolveDteCredentials(task, task.ambiente);
                const auth = await authenticate(creds.apiUser, creds.apiPassword, creds.mhAmbiente);
                if (!auth.success) throw new Error(auth.message);

            // 3. Transmit
            const version = getSchemaVersion(task.tipo_documento);
            const result = await transmitDTE(auth.token, task.json_firmado, {
                ambiente: creds.mhAmbiente,
                tipoDte: task.tipo_documento,
                codigoGeneracion: task.codigo_generacion,
                version: version,
                apiUser: creds.apiUser
            });

            const isAlreadyInMH = !result.success && (
                result.error?.descripcionMsg?.includes('YA EXISTE UN REGISTRO CON ESE VALOR') ||
                result.error?.codigoMsg === '004'
            );

            if ((result.success && result.status === 'PROCESADO') || isAlreadyInMH) {
                // Formatear fhProcesamiento si viene como DD/MM/YYYY HH:MM:SS
                let formattedDate = result.fhProcesamiento || result.error?.fhProcesamiento || null;
                if (formattedDate && formattedDate.includes('/')) {
                    const [datePart, timePart] = formattedDate.split(' ');
                    const [day, month, year] = datePart.split('/');
                    formattedDate = `${year}-${month}-${day} ${timePart}`;
                }

                const selloRecepcion = result.selloRecepcion || result.error?.selloRecibido || null;

                // 4a. Success
                await pool.query(
                    'UPDATE dte_contingency_documents SET estado_envio = "SENT", fecha_envio_hacienda = NOW() WHERE id = ?',
                    [task.id]
                );

                let updatedJsonStr = null;
                if (selloRecepcion) {
                    const [currRows] = await pool.query('SELECT json_original, json_firmado FROM dtes WHERE codigo_generacion = ?', [task.codigo_generacion]);
                    if (currRows.length > 0 && currRows[0].json_original) {
                        const enriched = enrichAcceptedDTE(currRows[0].json_original, currRows[0].json_firmado, selloRecepcion);
                        updatedJsonStr = JSON.stringify(enriched);
                    }
                }

                await pool.query(
                    'UPDATE dtes SET status = "ACCEPTED", sello_recepcion = COALESCE(?, sello_recepcion), fh_procesamiento = COALESCE(?, fh_procesamiento), json_original = COALESCE(?, json_original) WHERE codigo_generacion = ?',
                    [selloRecepcion, formattedDate, updatedJsonStr, task.codigo_generacion]
                );
                await pool.query(
                    'UPDATE sales_headers SET estado = IF(estado = "contingencia", "emitido", estado), sello_recepcion = COALESCE(?, sello_recepcion), fh_procesamiento = COALESCE(?, fh_procesamiento) WHERE codigo_generacion = ?',
                    [selloRecepcion, formattedDate, task.codigo_generacion]
                );
                await pool.query(
                    'INSERT INTO dte_events (dte_id, event_type, description) VALUES (?, "RETRANSMITTED", "Documento retransmitido y aceptado por MH post-contingencia")',
                    [task.dte_id]
                );
                console.log(`[ContingencyWorker] ✅ ${task.codigo_generacion} retransmitido y aceptado con sello ${selloRecepcion}`);

                // 4b. Disparar envío automático de correo al cliente con sello de Hacienda oficial
                if (task.venta_id) {
                    const mainServerUrl = process.env.MAIN_SERVER_URL || 'http://localhost:4000';
                    try {
                        await axios.post(`${mainServerUrl}/api/internal/dte/notify-accepted`, {
                            codigoGeneracion: task.codigo_generacion,
                            ventaId: task.venta_id,
                            companyId: task.company_id
                        }, { timeout: 10000 });
                        console.log(`[ContingencyWorker] 📧 Notificación de correo enviada al servidor para venta ${task.venta_id}`);
                    } catch (mailErr) {
                        console.warn(`[ContingencyWorker] ⚠️ Error notificando envío de correo: ${mailErr.message}`);
                    }
                }
            } else {
                // 4b. Hacienda rechazó o devolvió error
                const retries = (task.retry_count || 0) + 1;
                const lastErrorMsg = JSON.stringify(result.error || result.data || 'Rechazo MH sin detalle');
                if (retries >= MAX_RETRIES) {
                    await pool.query(
                        'UPDATE dte_contingency_documents SET estado_envio = "FAILED", retry_count = ?, last_error = ? WHERE id = ?',
                        [retries, lastErrorMsg, task.id]
                    );
                    await pool.query(
                        'UPDATE dtes SET status = "ERROR" WHERE codigo_generacion = ?',
                        [task.codigo_generacion]
                    );
                    await pool.query(
                        'INSERT INTO dte_errors (dte_id, codigo_error, mensaje_error) VALUES (?, "CONT_RETRY_ERR", ?)',
                        [task.dte_id, lastErrorMsg]
                    );
                    console.log(`[ContingencyWorker] ❌ ${task.codigo_generacion} FAILED after ${MAX_RETRIES} retries`);
                } else {
                    await pool.query(
                        'UPDATE dte_contingency_documents SET retry_count = ?, last_error = ? WHERE id = ?',
                        [retries, lastErrorMsg, task.id]
                    );
                }
            }
        } catch (error) {
            console.error(`[ContingencyWorker] Error ${task.codigo_generacion}:`, error.message);
            const retries = (task.retry_count || 0) + 1;
            if (retries >= MAX_RETRIES) {
                await pool.query(
                    'UPDATE dte_contingency_documents SET estado_envio = "FAILED", retry_count = ?, last_error = ? WHERE id = ?',
                    [retries, error.message, task.id]
                );
                await pool.query(
                    'UPDATE dtes SET status = "ERROR" WHERE codigo_generacion = ?',
                    [task.codigo_generacion]
                );
                await pool.query(
                    'INSERT INTO dte_errors (dte_id, codigo_error, mensaje_error) VALUES (?, "CONT_RETRY_ERR", ?)',
                    [task.dte_id, error.message]
                );
            } else {
                await pool.query(
                    'UPDATE dte_contingency_documents SET retry_count = ?, last_error = ? WHERE id = ?',
                    [retries, error.message, task.id]
                );
            }
        }
    }
} catch (err) {
    console.error('[ContingencyWorker] Error general en cola de contingencia:', err.message);
} finally {
    isProcessingContingency = false;
}
}

let contingencyWorker = null;

function startContingencyWorker(intervalMs = 300000) {
    if (contingencyWorker) return;
    contingencyWorker = setInterval(() => {
        processContingencyQueue().catch(err => {
            console.error('[ContingencyWorker] Error no capturado en worker:', err.message);
        });
    }, intervalMs);
    console.log(`[ContingencyWorker] Started (interval: ${intervalMs}ms, max retries: ${MAX_RETRIES})`);
}

module.exports = { processContingencyQueue, startContingencyWorker };
