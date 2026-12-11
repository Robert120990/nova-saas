const eggBatchSuppliesService = require('../../../services/eggIndustrial/eggBatchSupplies.service');

const getBatchSuppliesHandler = async (req, res) => {
    try {
        const data = await eggBatchSuppliesService.getBatchSupplies(req.company_id, req.params.id);
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const addBatchSuppliesHandler = async (req, res) => {
    try {
        const payloadItems = Array.isArray(req.body?.items)
            ? req.body.items
            : (Array.isArray(req.body?.supplies) ? req.body.supplies : [req.body]);
        const result = await eggBatchSuppliesService.addBatchSupplies(
            req.company_id,
            req.params.id,
            payloadItems,
            req.user
        );
        res.status(201).json(result);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

const deleteBatchSupplyHandler = async (req, res) => {
    try {
        const result = await eggBatchSuppliesService.removeBatchSupply(
            req.company_id,
            req.params.id,
            req.params.supplyUsageId,
            req.user
        );
        res.json(result);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message });
    }
};

module.exports = {
    getBatchSuppliesHandler,
    addBatchSuppliesHandler,
    deleteBatchSupplyHandler
};
