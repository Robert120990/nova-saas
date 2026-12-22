const pool = require('../config/db');
const telegramService = require('./telegram.service');
const { broadcastToCompany, sendToUser } = require('./websocket.service');
const { logCloseoutChange } = require('../controllers/gasCloseout/gasCloseoutUtils');
const {
    previewCloseoutFuelPrices,
    applyCloseoutFuelPrices
} = require('./gasCloseout/gasFuelPriceSync.service');

function escapeMd(str) {
    if (!str) return '';
    return String(str).replace(/([_*`[])/g, '\\$1');
}

function formatDateSV(dateVal) {
    if (!dateVal) return '';
    try {
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return String(dateVal).slice(0, 10);
        const day = String(d.getUTCDate()).padStart(2, '0');
        const month = String(d.getUTCMonth() + 1).padStart(2, '0');
        const year = d.getUTCFullYear();
        return `${day}/${month}/${year}`;
    } catch {
        return String(dateVal);
    }
}

function formatPriceLines(summaryByProduct = []) {
    const changed = summaryByProduct.filter((item) => item.changed);
    if (changed.length === 0) return '• Sin cambios detectados.';
    return changed
        .map((item) => {
            const label = escapeMd(item.descripcion_producto || item.codigo_producto || 'Combustible');
            const prev = Number(item.precio_anterior || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
            const next = Number(item.nuevo_precio || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
            const prevDisp = prev.includes('.') ? (prev.split('.')[1].length === 1 ? `${prev}0` : prev) : `${prev}.00`;
            const nextDisp = next.includes('.') ? (next.split('.')[1].length === 1 ? `${next}0` : next) : `${next}.00`;
            return `• ${label}: \`$${prevDisp}\` → \`$${nextDisp}\` (${item.pistolas} pistola${item.pistolas === 1 ? '' : 's'})`;
        })
        .join('\n');
}

/**
 * Notifies the requesting user (in-app, WebSocket and personal Telegram binding)
 * when their fuel price update request is approved or rejected.
 */
async function notifyPriceSyncResultToUser({ req, closeout, branchName, resolvedBy, isApproved, changedCount = 0 }) {
    if (!req?.requested_by) return;

    const turnoNum = closeout?.numero_turno || '';
    const actionCode = isApproved ? 'gas_closeout_price_sync_approved' : 'gas_closeout_price_sync_rejected';
    const title = isApproved
        ? `Actualización de Precios Turno #${turnoNum} Aprobada`
        : `Actualización de Precios Turno #${turnoNum} Rechazada`;
    const message = isApproved
        ? `Tu solicitud para actualizar precios del Turno #${turnoNum}${branchName ? ` (${branchName})` : ''} fue aprobada por ${resolvedBy}. Se actualizaron ${changedCount} pistola(s).`
        : `Tu solicitud para actualizar precios del Turno #${turnoNum} fue rechazada por ${resolvedBy}.`;
    const link = `/gas-station/cierre-lecturas?editId=${req.closeout_id}`;

    let notifId = null;
    try {
        const [insertRes] = await pool.query(
            `INSERT INTO notifications (company_id, user_id, rule_id, action_code, title, message, link)
             VALUES (?, ?, NULL, ?, ?, ?, ?)`,
            [req.company_id, req.requested_by, actionCode, title, message, link]
        );
        notifId = insertRes.insertId;
    } catch (err) {
        console.error('[PriceSyncRequest] Error guardando notificación in-app:', err.message);
    }

    try {
        sendToUser(req.requested_by, 'new_notification', {
            id: notifId,
            action_code: actionCode,
            title,
            message,
            link,
            is_read: false,
            created_at: new Date().toISOString()
        });

        sendToUser(req.requested_by, actionCode, {
            closeoutId: req.closeout_id,
            requestId: req.id,
            numeroTurno: turnoNum,
            branchId: req.branch_id,
            resolvedBy,
            isApproved,
            changedCount,
            title,
            message
        });
    } catch (err) {
        console.error('[PriceSyncRequest] Error enviando WS directo:', err.message);
    }

    try {
        const [userRows] = await pool.query('SELECT username, nombre FROM users WHERE id = ?', [req.requested_by]);
        const user = userRows[0];
        if (user) {
            const [userChats] = await pool.query(
                `SELECT DISTINCT chat_id FROM telegram_chat_bindings
                 WHERE ((username IS NOT NULL AND LOWER(username) = LOWER(?))
                    OR (nombre IS NOT NULL AND LOWER(nombre) = LOWER(?)))
                   AND (company_id = ? OR company_id IS NULL)
                   AND receive_alerts = 1`,
                [user.username || '', user.nombre || '', req.company_id]
            );

            const tgText = isApproved
                ? `✅ *ACTUALIZACIÓN DE PRECIOS APROBADA*\n\n` +
                  `Hola *${escapeMd(req.requested_by_name)}*, tu solicitud para actualizar precios del Turno *#${escapeMd(turnoNum)}*${branchName ? ` (${escapeMd(branchName)})` : ''} fue *APROBADA* por *${escapeMd(resolvedBy)}*.\n\n` +
                  `Los montos de las lecturas ya fueron recalculados en el sistema.`
                : `❌ *ACTUALIZACIÓN DE PRECIOS RECHAZADA*\n\n` +
                  `Hola *${escapeMd(req.requested_by_name)}*, tu solicitud para actualizar precios del Turno *#${escapeMd(turnoNum)}* fue *RECHAZADA* por *${escapeMd(resolvedBy)}*.`;

            for (const chat of userChats) {
                if (req.resolved_chat_id && String(chat.chat_id) === String(req.resolved_chat_id)) continue;
                await telegramService.sendMessage(chat.chat_id, tgText, { parse_mode: 'Markdown' }).catch(() => {});
            }
        }
    } catch (err) {
        console.error('[PriceSyncRequest] Error enviando Telegram personal al solicitante:', err.message);
    }
}

async function sendPriceSyncTelegramNotification({ requestId, closeout, companyId, branchId, userName, reason, summaryByProduct }) {
    const effectiveBranchId = closeout.branch_id || branchId || null;

    const [compRows] = await pool.query('SELECT razon_social FROM companies WHERE id = ?', [companyId]);
    const [brRows] = effectiveBranchId
        ? await pool.query('SELECT nombre FROM branches WHERE id = ?', [effectiveBranchId])
        : [[]];
    const companyName = compRows[0]?.razon_social || 'Empresa';
    const branchName = brRows[0]?.nombre || 'Sucursal';
    const fechaText = formatDateSV(closeout.fecha_turno);

    let chats = [];
    const [settingsRows] = await pool.query('SELECT reopen_requests_active FROM telegram_settings WHERE id = 1');
    const approvalsActive = settingsRows.length > 0 ? (settingsRows[0].reopen_requests_active !== 0) : true;

    if (approvalsActive) {
        const [activeChats] = await pool.query(
            `SELECT DISTINCT chat_id FROM telegram_chat_bindings
             WHERE (company_id = ? OR company_id IS NULL)
               AND (branch_id = ? OR branch_id IS NULL)
               AND receive_alerts = 1
               AND (receive_reopen_requests = 1 OR can_approve_entries = 1)`,
            [companyId, effectiveBranchId]
        );
        chats = activeChats;
    }

    const priceLines = formatPriceLines(summaryByProduct);
    const telegramText =
        `⛽ *SOLICITUD DE ACTUALIZACIÓN DE PRECIOS*\n\n` +
        `El usuario *${escapeMd(userName)}* solicita actualizar los precios de las pistolas al precio vigente actual:\n\n` +
        `🏢 *Empresa:* ${escapeMd(companyName)}\n` +
        `📍 *Sucursal:* ${escapeMd(branchName)}\n` +
        `📋 *Turno:* #${escapeMd(closeout.numero_turno)}\n` +
        `📅 *Fecha:* ${escapeMd(fechaText)}\n` +
        `👤 *Responsable:* ${escapeMd(closeout.seller_name || 'No especificado')}\n` +
        `💬 *Motivo:* ${escapeMd(reason || 'Sin motivo especificado')}\n\n` +
        `*Cambios propuestos:*\n${priceLines}\n\n` +
        `¿Apruebas actualizar estos precios?`;

    const inlineKeyboard = {
        inline_keyboard: [
            [
                { text: '✅ Sí, Actualizar Precios', callback_data: `price_sync_approve:${requestId}` },
                { text: '❌ Rechazar', callback_data: `price_sync_reject:${requestId}` }
            ]
        ]
    };

    let sentCount = 0;
    for (const chat of chats) {
        try {
            await telegramService.sendMessage(chat.chat_id, telegramText, {
                parse_mode: 'Markdown',
                reply_markup: inlineKeyboard
            });
            sentCount += 1;
        } catch (err) {
            console.error(`[PriceSyncRequest] Error enviando Telegram a chat ${chat.chat_id}:`, err.message);
        }
    }

    return sentCount;
}

async function createPriceSyncRequest({ closeoutId, companyId, branchId, userId, userName, reason }) {
    const preview = await previewCloseoutFuelPrices({
        closeoutId,
        companyId,
        fallbackBranchId: branchId
    });
    const { closeout, summaryByProduct, changedCount } = preview;

    if (closeout.estado === 'cerrado') {
        throw new Error('No se pueden actualizar los precios de un turno cerrado.');
    }

    if (changedCount === 0) {
        throw new Error('Los precios de las pistolas ya coinciden con los precios vigentes actuales en Ventas.');
    }

    const effectiveBranchId = closeout.branch_id || branchId || null;
    const effectiveUser = userName || 'Usuario';
    const snapshotJson = JSON.stringify(summaryByProduct);

    const [existing] = await pool.query(
        `SELECT id, reason, requested_by_name, created_at
         FROM gas_station_closeout_price_sync_requests
         WHERE closeout_id = ? AND status = 'pending'
         ORDER BY id DESC LIMIT 1`,
        [closeoutId]
    );

    if (existing.length > 0) {
        const effectiveReason = reason || existing[0].reason;
        await pool.query(
            `UPDATE gas_station_closeout_price_sync_requests
             SET reason = ?, price_snapshot = ?, requested_by = ?, requested_by_name = ?
             WHERE id = ?`,
            [effectiveReason || null, snapshotJson, userId, effectiveUser, existing[0].id]
        );

        const sentCount = await sendPriceSyncTelegramNotification({
            requestId: existing[0].id,
            closeout,
            companyId,
            branchId: effectiveBranchId,
            userName: effectiveUser,
            reason: effectiveReason,
            summaryByProduct
        });

        try {
            broadcastToCompany(companyId, 'gas_closeout_price_sync_requested', {
                closeoutId: Number(closeoutId),
                requestId: existing[0].id,
                numeroTurno: closeout.numero_turno,
                branchId: effectiveBranchId,
                requestedBy: effectiveUser,
                status: 'pending'
            });
        } catch {}

        return {
            alreadyPending: true,
            requestId: existing[0].id,
            sentToTelegram: sentCount > 0,
            message: sentCount > 0
                ? 'Solicitud reenviada a los administradores vía Telegram.'
                : 'Ya existe una solicitud pendiente de aprobación para este turno.'
        };
    }

    const [insertResult] = await pool.query(
        `INSERT INTO gas_station_closeout_price_sync_requests
         (company_id, branch_id, closeout_id, requested_by, requested_by_name, reason, price_snapshot, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [companyId, effectiveBranchId, closeoutId, userId, effectiveUser, reason || null, snapshotJson]
    );

    const requestId = insertResult.insertId;
    const sentCount = await sendPriceSyncTelegramNotification({
        requestId,
        closeout,
        companyId,
        branchId: effectiveBranchId,
        userName: effectiveUser,
        reason,
        summaryByProduct
    });

    try {
        broadcastToCompany(companyId, 'gas_closeout_price_sync_requested', {
            closeoutId: Number(closeoutId),
            requestId,
            numeroTurno: closeout.numero_turno,
            branchId: effectiveBranchId,
            requestedBy: effectiveUser,
            status: 'pending'
        });
    } catch {}

    return {
        success: true,
        requestId,
        sentToTelegram: sentCount > 0,
        message: sentCount > 0
            ? 'Solicitud de actualización de precios enviada a Telegram.'
            : 'Solicitud registrada. Notifique a su supervisor para su aprobación.'
    };
}

async function approvePriceSyncRequest({ requestId, resolvedBy = 'Administrador', chatId = null, messageId = null }) {
    const [requests] = await pool.query(
        `SELECT * FROM gas_station_closeout_price_sync_requests WHERE id = ?`,
        [requestId]
    );

    if (requests.length === 0) {
        return { success: false, message: 'Solicitud no encontrada.' };
    }
    const req = requests[0];
    if (req.status !== 'pending') {
        return {
            success: false,
            alreadyResolved: true,
            status: req.status,
            message: `Esta solicitud ya fue ${req.status === 'approved' ? 'aprobada' : 'rechazada'} anteriormente.`
        };
    }

    let applied;
    try {
        applied = await applyCloseoutFuelPrices({
            closeoutId: req.closeout_id,
            companyId: req.company_id,
            fallbackBranchId: req.branch_id
        });
    } catch (err) {
        return { success: false, message: err.message || 'No se pudieron aplicar los precios.' };
    }

    const { closeout, changedCount, updatedReadings, summaryByProduct } = applied;

    try {
        const cambios = summaryByProduct.filter((p) => p.changed);
        await logCloseoutChange(
            {
                company_id: req.company_id,
                branch_id: req.branch_id || closeout.branch_id || null,
                user: {
                    id: req.requested_by,
                    branch_id: req.branch_id || closeout.branch_id || null,
                    username: req.requested_by_name || '',
                    nombre: req.requested_by_name || '',
                    name: req.requested_by_name || ''
                }
            },
            req.closeout_id,
            'lecturas',
            'update',
            `Precios de combustible actualizados vía Telegram por ${resolvedBy} (${changedCount} pistola(s))`,
            { cambios }
        );
    } catch {}

    await pool.query(
        `UPDATE gas_station_closeout_price_sync_requests
         SET status = 'approved', resolved_by = ?, resolved_chat_id = ?, resolved_at = NOW()
         WHERE id = ?`,
        [resolvedBy, chatId, requestId]
    );

    const [brRows] = closeout.branch_id
        ? await pool.query('SELECT nombre FROM branches WHERE id = ?', [closeout.branch_id])
        : [[]];
    const branchName = brRows[0]?.nombre || 'Sucursal';

    await notifyPriceSyncResultToUser({
        req: { ...req, resolved_chat_id: chatId },
        closeout,
        branchName,
        resolvedBy,
        isApproved: true,
        changedCount
    });

    try {
        broadcastToCompany(req.company_id, 'gas_closeout_prices_updated', {
            closeoutId: req.closeout_id,
            requestId,
            readings: updatedReadings,
            changedCount,
            approvedBy: resolvedBy
        });
    } catch {}

    const priceLines = formatPriceLines(summaryByProduct);
    const updateText =
        `✅ *PRECIOS ACTUALIZADOS*\n\n` +
        `Los precios del Turno *#${escapeMd(closeout.numero_turno)}* (${escapeMd(branchName)}) fueron actualizados en el sistema (${changedCount} pistola(s)).\n\n` +
        `${priceLines}\n\n` +
        `🟢 *Aprobado por:* ${escapeMd(resolvedBy)}\n` +
        `👤 *Solicitante:* ${escapeMd(req.requested_by_name)}\n` +
        `⏰ *Hora:* ${new Date().toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' })}`;

    if (chatId && messageId) {
        try {
            await telegramService.apiCall('editMessageText', {
                chat_id: chatId,
                message_id: messageId,
                text: updateText,
                parse_mode: 'Markdown'
            });
        } catch {
            await telegramService.sendMessage(chatId, updateText, { parse_mode: 'Markdown' }).catch(() => {});
        }
    } else if (chatId) {
        await telegramService.sendMessage(chatId, updateText, { parse_mode: 'Markdown' }).catch(() => {});
    }

    return { success: true, changedCount, message: 'Precios actualizados exitosamente.' };
}

async function rejectPriceSyncRequest({ requestId, resolvedBy = 'Administrador', chatId = null, messageId = null }) {
    const [requests] = await pool.query(
        `SELECT * FROM gas_station_closeout_price_sync_requests WHERE id = ?`,
        [requestId]
    );

    if (requests.length === 0) return { success: false, message: 'Solicitud no encontrada.' };
    const req = requests[0];
    if (req.status !== 'pending') {
        return { success: false, alreadyResolved: true, message: 'La solicitud ya fue procesada anteriormente.' };
    }

    await pool.query(
        `UPDATE gas_station_closeout_price_sync_requests
         SET status = 'rejected', resolved_by = ?, resolved_chat_id = ?, resolved_at = NOW()
         WHERE id = ?`,
        [resolvedBy, chatId, requestId]
    );

    const [closeouts] = await pool.query(
        'SELECT id, numero_turno, branch_id FROM gas_station_closeouts WHERE id = ?',
        [req.closeout_id]
    );
    const closeout = closeouts[0] || { id: req.closeout_id, numero_turno: '', branch_id: req.branch_id };

    await notifyPriceSyncResultToUser({
        req: { ...req, resolved_chat_id: chatId },
        closeout,
        branchName: '',
        resolvedBy,
        isApproved: false
    });

    try {
        broadcastToCompany(req.company_id, 'gas_closeout_price_sync_rejected', {
            closeoutId: req.closeout_id,
            requestId,
            rejectedBy: resolvedBy
        });
    } catch {}

    const rejectText =
        `❌ *SOLICITUD RECHAZADA*\n\n` +
        `La actualización de precios del Turno *#${escapeMd(closeout.numero_turno)}* fue rechazada por *${escapeMd(resolvedBy)}*.\n\n` +
        `👤 *Solicitante:* ${escapeMd(req.requested_by_name)}`;

    if (chatId && messageId) {
        try {
            await telegramService.apiCall('editMessageText', {
                chat_id: chatId,
                message_id: messageId,
                text: rejectText,
                parse_mode: 'Markdown'
            });
        } catch {
            await telegramService.sendMessage(chatId, rejectText, { parse_mode: 'Markdown' }).catch(() => {});
        }
    } else if (chatId) {
        await telegramService.sendMessage(chatId, rejectText, { parse_mode: 'Markdown' }).catch(() => {});
    }

    return { success: true, message: 'Solicitud rechazada.' };
}

async function getLatestPendingPriceSyncForCompany(companyId = null, branchId = null) {
    let query = `SELECT * FROM gas_station_closeout_price_sync_requests WHERE status = 'pending'`;
    const params = [];
    if (companyId) {
        query += ` AND company_id = ?`;
        params.push(companyId);
    }
    if (branchId) {
        query += ` AND branch_id = ?`;
        params.push(branchId);
    }
    query += ` ORDER BY id DESC LIMIT 1`;
    const [rows] = await pool.query(query, params);
    return rows[0] || null;
}

async function getCloseoutPriceSyncStatus(closeoutId, companyId) {
    const [rows] = await pool.query(
        `SELECT id, status, requested_by_name, reason, price_snapshot, created_at, resolved_by, resolved_at
         FROM gas_station_closeout_price_sync_requests
         WHERE closeout_id = ? AND company_id = ?
         ORDER BY id DESC LIMIT 1`,
        [closeoutId, companyId]
    );
    return rows[0] || null;
}

module.exports = {
    createPriceSyncRequest,
    approvePriceSyncRequest,
    rejectPriceSyncRequest,
    getLatestPendingPriceSyncForCompany,
    getCloseoutPriceSyncStatus
};
