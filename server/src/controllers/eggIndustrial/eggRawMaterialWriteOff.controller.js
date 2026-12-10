const writeOffService = require('../../services/eggIndustrial/eggRawMaterialWriteOff.service');

const getTarimaWriteOffs = async (req, res) => {
    try {
        const result = await writeOffService.listWriteOffs(req.company_id, req.query);
        res.json(result);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al listar bajas de tarimas.' });
    }
};

const getTarimaWriteOffMeta = async (req, res) => {
    try {
        const meta = await writeOffService.getWriteOffMetadata(req.company_id);
        res.json(meta);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al obtener configuración de bajas y contenedores.' });
    }
};

const searchTarimaWriteOffInvoices = async (req, res) => {
    try {
        const invoices = await writeOffService.searchAvailableInvoices(req.company_id, req.query);
        res.json({ data: invoices });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al buscar facturas disponibles.' });
    }
};

const uploadTarimaWriteOffEvidence = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'Debe adjuntar una imagen o PDF como evidencia.' });
        }
        res.status(201).json({
            url: `/uploads/${req.file.filename}`,
            filename: req.file.filename,
            originalname: req.file.originalname
        });
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al subir evidencia de merma.' });
    }
};

const createTarimaWriteOff = async (req, res) => {
    try {
        const branchId = req.body.branch_id || req.branch_id || req.user?.branch_id || null;
        const created = await writeOffService.createWriteOff(req.company_id, branchId, req.user, req.body);
        res.status(201).json(created);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al registrar la baja de tarimas.' });
    }
};

const revertTarimaWriteOff = async (req, res) => {
    try {
        const result = await writeOffService.revertWriteOff(
            req.company_id,
            req.params.id,
            req.user,
            req.body?.revert_reason || req.body?.reason || null
        );
        res.json(result);
    } catch (error) {
        res.status(error.status || 500).json({ message: error.message || 'Error al revertir la baja de tarimas.' });
    }
};

module.exports = {
    getTarimaWriteOffs,
    getTarimaWriteOffMeta,
    searchTarimaWriteOffInvoices,
    uploadTarimaWriteOffEvidence,
    createTarimaWriteOff,
    revertTarimaWriteOff
};
