const pool = require('../config/db');
const telegramService = require('./telegram.service');
const {
    approveReopenRequest,
    rejectReopenRequest,
    getLatestPendingForCompany
} = require('./gasCloseoutReopenRequest.service');
const {
    approvePriceSyncRequest,
    rejectPriceSyncRequest,
    getLatestPendingPriceSyncForCompany
} = require('./gasCloseoutPriceSyncRequest.service');

/**
 * Maneja eventos de botones interactivos (Inline Keyboard) de Telegram.
 */
async function handleTelegramCallback(cb) {
    const data = cb.data || '';
    const chatId = cb.message?.chat?.id;
    const messageId = cb.message?.message_id;
    const userDisplayName = cb.from?.first_name || cb.from?.username || 'Administrador';

    // Responder callback a Telegram de inmediato para remover el estado de carga en la app
    telegramService.apiCall('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});

    if (data.startsWith('reopen_approve:') || data.startsWith('reopen_reject:')) {
        const isApprove = data.startsWith('reopen_approve:');
        const prefix = isApprove ? 'reopen_approve:' : 'reopen_reject:';
        const requestId = parseInt(data.replace(prefix, ''), 10);
        if (isNaN(requestId)) return;

        // 1. Validar que la solicitud existe
        const [reqRows] = await pool.query(
            'SELECT id, company_id, branch_id, status FROM gas_station_closeout_reopen_requests WHERE id = ?',
            [requestId]
        );
        if (reqRows.length === 0) {
            await telegramService.sendMessage(chatId, '⚠️ Solicitud de reapertura no encontrada.').catch(() => {});
            return;
        }
        const reopenReq = reqRows[0];

        // 2. Validar que el chat de Telegram está vinculado y cuenta con permiso de aprobación
        const [bindings] = await pool.query(
            'SELECT company_id, branch_id, can_approve_entries, receive_reopen_requests FROM telegram_chat_bindings WHERE chat_id = ?',
            [chatId]
        );
        if (bindings.length === 0) {
            await telegramService.sendMessage(chatId, '⛔ Tu cuenta de Telegram no está vinculada al sistema.').catch(() => {});
            return;
        }
        const hasApprovePermission = bindings.some(b => b.can_approve_entries || b.receive_reopen_requests);
        if (!hasApprovePermission) {
            await telegramService.sendMessage(chatId, '⛔ No tienes permiso para aprobar o rechazar reaperturas de turnos.').catch(() => {});
            return;
        }

        // 3. Aislamiento multi-empresa y sucursal estricto
        const reqRow = reopenReq;
        const authorizedBinding = bindings.find(b =>
            (b.can_approve_entries || b.receive_reopen_requests) &&
            (b.company_id === null || Number(b.company_id) === Number(reqRow.company_id)) &&
            (b.branch_id === null || Number(b.branch_id) === Number(reqRow.branch_id))
        );
        if (!authorizedBinding) {
            const sameCompany = bindings.some(b =>
                (b.can_approve_entries || b.receive_reopen_requests) &&
                (b.company_id === null || Number(b.company_id) === Number(reqRow.company_id))
            );
            const errorMsg = sameCompany
                ? '⛔ Esta solicitud pertenece a otra sucursal.'
                : '⛔ No tienes autorización para gestionar solicitudes de otra empresa.';
            await telegramService.sendMessage(chatId, errorMsg).catch(() => {});
            return;
        }

        // 4. Ejecutar la aprobación o rechazo
        const actionFn = isApprove ? approveReopenRequest : rejectReopenRequest;
        const res = await actionFn({
            requestId,
            resolvedBy: `${userDisplayName} (Telegram)`,
            chatId,
            messageId
        });
        if (!res.success && res.alreadyResolved) {
            await telegramService.sendMessage(chatId, `ℹ️ ${res.message}`).catch(() => {});
        }
        return;
    }

    if (data.startsWith('price_sync_approve:') || data.startsWith('price_sync_reject:')) {
        const isApprove = data.startsWith('price_sync_approve:');
        const prefix = isApprove ? 'price_sync_approve:' : 'price_sync_reject:';
        const requestId = parseInt(data.replace(prefix, ''), 10);
        if (isNaN(requestId)) return;

        // 1. Validate request exists
        const [reqRows] = await pool.query(
            'SELECT id, company_id, branch_id, status FROM gas_station_closeout_price_sync_requests WHERE id = ?',
            [requestId]
        );
        if (reqRows.length === 0) {
            await telegramService.sendMessage(chatId, '⚠️ Solicitud de actualización de precios no encontrada.').catch(() => {});
            return;
        }
        const priceReq = reqRows[0];

        // 2. Validate Telegram chat binding and approval permission
        const [bindings] = await pool.query(
            'SELECT company_id, branch_id, can_approve_entries, receive_reopen_requests FROM telegram_chat_bindings WHERE chat_id = ?',
            [chatId]
        );
        if (bindings.length === 0) {
            await telegramService.sendMessage(chatId, '⛔ Tu cuenta de Telegram no está vinculada al sistema.').catch(() => {});
            return;
        }
        const hasApprovePermission = bindings.some(b => b.can_approve_entries || b.receive_reopen_requests);
        if (!hasApprovePermission) {
            await telegramService.sendMessage(chatId, '⛔ No tienes permiso para aprobar o rechazar actualizaciones de precios.').catch(() => {});
            return;
        }

        // 3. Strict multi-tenant & branch isolation
        const authorizedBinding = bindings.find(b =>
            (b.can_approve_entries || b.receive_reopen_requests) &&
            (b.company_id === null || Number(b.company_id) === Number(priceReq.company_id)) &&
            (b.branch_id === null || Number(b.branch_id) === Number(priceReq.branch_id))
        );
        if (!authorizedBinding) {
            const sameCompany = bindings.some(b =>
                (b.can_approve_entries || b.receive_reopen_requests) &&
                (b.company_id === null || Number(b.company_id) === Number(priceReq.company_id))
            );
            const errorMsg = sameCompany
                ? '⛔ Esta solicitud pertenece a otra sucursal.'
                : '⛔ No tienes autorización para gestionar solicitudes de otra empresa.';
            await telegramService.sendMessage(chatId, errorMsg).catch(() => {});
            return;
        }

        // 4. Execute approval or rejection
        const actionFn = isApprove ? approvePriceSyncRequest : rejectPriceSyncRequest;
        const res = await actionFn({
            requestId,
            resolvedBy: `${userDisplayName} (Telegram)`,
            chatId,
            messageId
        });
        if (!res.success && !res.alreadyResolved && res.message) {
            await telegramService.sendMessage(chatId, `⚠️ ${res.message}`).catch(() => {});
        } else if (!res.success && res.alreadyResolved) {
            await telegramService.sendMessage(chatId, `ℹ️ ${res.message}`).catch(() => {});
        }
    }
}

/**
 * Maneja respuestas de texto enviadas por administradores en Telegram ("si", "sí", "aprobar" / "no", "rechazar").
 * Retorna true si el mensaje fue procesado como respuesta a una solicitud de reapertura.
 */
async function handleTelegramTextApproval(chatId, text, from, state) {
    const trimmed = (text || '').trim().toLowerCase();
    const isAffirmative = /^(si|sí|aprobar|apruebo|aprobado|reabrir|confirmar|ok|dale)$/i.test(trimmed);
    const isNegative = /^(no|rechazar|rechazo|cancelar|denegar)$/i.test(trimmed);

    if (!isAffirmative && !isNegative) return false;

    // Validar autorización del chat en BD
    const [bindings] = await pool.query(
        'SELECT company_id, branch_id, can_approve_entries, receive_reopen_requests FROM telegram_chat_bindings WHERE chat_id = ?',
        [chatId]
    );
    if (bindings.length === 0) return false;

    let authorizedBinding = null;
    for (const b of bindings) {
        if (b.can_approve_entries || b.receive_reopen_requests) {
            authorizedBinding = b;
            break;
        }
    }
    if (!authorizedBinding) {
        return false;
    }

    // Si company_id es NULL (Acceso Global a todas las empresas), buscar la última solicitud pendiente de cualquier empresa
    const companyId = authorizedBinding.company_id !== null
        ? authorizedBinding.company_id
        : null;
    const branchId = authorizedBinding.branch_id !== null
        ? authorizedBinding.branch_id
        : null;

    const [pendingReopen, pendingPriceSync] = await Promise.all([
        getLatestPendingForCompany(companyId, branchId),
        getLatestPendingPriceSyncForCompany(companyId, branchId)
    ]);

    if (!pendingReopen && !pendingPriceSync) return false;

    const userDisplayName = from?.first_name || from?.username || 'Administrador';
    const resolvedBy = `${userDisplayName} (Telegram)`;

    // Resolve whichever pending request is most recent
    let targetType = 'reopen';
    let targetReq = pendingReopen;
    if (pendingPriceSync && !pendingReopen) {
        targetType = 'price_sync';
        targetReq = pendingPriceSync;
    } else if (pendingPriceSync && pendingReopen) {
        const reopenTime = new Date(pendingReopen.created_at || 0).getTime();
        const priceTime = new Date(pendingPriceSync.created_at || 0).getTime();
        if (priceTime > reopenTime || (priceTime === reopenTime && pendingPriceSync.id >= pendingReopen.id)) {
            targetType = 'price_sync';
            targetReq = pendingPriceSync;
        }
    }

    if (targetType === 'price_sync') {
        if (isAffirmative) {
            await approvePriceSyncRequest({ requestId: targetReq.id, resolvedBy, chatId });
        } else {
            await rejectPriceSyncRequest({ requestId: targetReq.id, resolvedBy, chatId });
        }
        return true;
    }

    if (isAffirmative) {
        await approveReopenRequest({ requestId: targetReq.id, resolvedBy, chatId });
        return true;
    }
    await rejectReopenRequest({ requestId: targetReq.id, resolvedBy, chatId });
    return true;
}

module.exports = {
    handleTelegramCallback,
    handleTelegramTextApproval
};
