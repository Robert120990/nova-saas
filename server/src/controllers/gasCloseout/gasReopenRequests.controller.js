const reopenService = require('../../services/gasCloseoutReopenRequest.service');
const priceSyncRequestService = require('../../services/gasCloseoutPriceSyncRequest.service');
const { previewCloseoutFuelPrices } = require('../../services/gasCloseout/gasFuelPriceSync.service');

/**
 * Solicita la reapertura de un turno cerrado enviando una alerta con botones a Telegram.
 */
const requestReopen = async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body || {};

        const result = await reopenService.createReopenRequest({
            closeoutId: id,
            companyId: req.company_id,
            branchId: req.branch_id || req.user?.branch_id,
            userId: req.user.id,
            userName: req.user.name || req.user.username || 'Usuario',
            reason: (reason || '').trim()
        });

        res.json(result);
    } catch (error) {
        console.error('Error requestReopen:', error);
        res.status(400).json({ message: error.message || 'Error al procesar la solicitud de apertura' });
    }
};

/**
 * Consulta el estado actual de solicitud de reapertura de un cierre.
 */
const getReopenStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const status = await reopenService.getCloseoutReopenStatus(id, req.company_id);
        res.json({
            hasPending: status?.status === 'pending',
            request: status
        });
    } catch (error) {
        console.error('Error getReopenStatus:', error);
        res.status(500).json({ message: 'Error al consultar estado de solicitud' });
    }
};

/**
 * Previsualiza los cambios de precio vigentes frente a las lecturas de un cierre.
 */
const getPriceSyncPreview = async (req, res) => {
    try {
        const { id } = req.params;
        const preview = await previewCloseoutFuelPrices({
            closeoutId: id,
            companyId: req.company_id,
            fallbackBranchId: req.branch_id || req.user?.branch_id || null
        });
        const pendingStatus = await priceSyncRequestService.getCloseoutPriceSyncStatus(id, req.company_id);

        res.json({
            closeout: preview.closeout,
            changedCount: preview.changedCount,
            products: preview.summaryByProduct,
            hasPending: pendingStatus?.status === 'pending',
            pendingRequest: pendingStatus?.status === 'pending' ? pendingStatus : null
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error('Error getPriceSyncPreview:', error);
        res.status(500).json({ message: 'Error al previsualizar precios de combustible' });
    }
};

/**
 * Solicita actualización de precios de pistolas al precio actual mediante aprobación en Telegram.
 */
const requestPriceSync = async (req, res) => {
    try {
        const { id } = req.params;
        const { reason } = req.body || {};

        const result = await priceSyncRequestService.createPriceSyncRequest({
            closeoutId: id,
            companyId: req.company_id,
            branchId: req.branch_id || req.user?.branch_id || null,
            userId: req.user.id,
            userName: req.user.name || req.user.username || 'Usuario',
            reason: (reason || '').trim()
        });

        res.json(result);
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ message: error.message });
        }
        console.error('Error requestPriceSync:', error);
        res.status(400).json({ message: error.message || 'Error al solicitar actualización de precios' });
    }
};

/**
 * Consulta el estado actual de la solicitud de actualización de precios de un cierre.
 */
const getPriceSyncStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const status = await priceSyncRequestService.getCloseoutPriceSyncStatus(id, req.company_id);
        res.json({
            hasPending: status?.status === 'pending',
            request: status
        });
    } catch (error) {
        console.error('Error getPriceSyncStatus:', error);
        res.status(500).json({ message: 'Error al consultar estado de solicitud de precios' });
    }
};

module.exports = {
    requestReopen,
    getReopenStatus,
    getPriceSyncPreview,
    requestPriceSync,
    getPriceSyncStatus
};
