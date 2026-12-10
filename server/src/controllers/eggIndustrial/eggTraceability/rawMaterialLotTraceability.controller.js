const rawTraceService = require('../../../services/eggIndustrial/rawMaterialTraceability.service');
const rawReportService = require('../../../services/eggIndustrial/rawMaterialTraceabilityReport.service');
const excelService = require('../../../services/excel.service');
const { executePdfInWorker } = require('../../../services/reportWorkerPool.service');

const getRawMaterialLotsTraceability = async (req, res) => {
    try {
        const companyId = req.company_id || req.user?.company_id;
        const result = await rawTraceService.listRawMaterialLotsTraceability(companyId, req.query || {});
        res.json(result);
    } catch (error) {
        console.error('Error in getRawMaterialLotsTraceability:', error);
        res.status(error.status || 500).json({ message: error.message });
    }
};

const getRawMaterialLotDetail = async (req, res) => {
    try {
        const companyId = req.company_id || req.user?.company_id;
        const detail = await rawTraceService.getRawMaterialLotTraceabilityDetail(companyId, req.params.id);
        if (!detail) {
            return res.status(404).json({ message: 'Lote de materia prima no encontrado.' });
        }
        res.json(detail);
    } catch (error) {
        console.error('Error in getRawMaterialLotDetail:', error);
        res.status(error.status || 500).json({ message: error.message });
    }
};

const exportRawMaterialLotReport = async (req, res) => {
    try {
        const companyId = req.company_id || req.user?.company_id;
        const format = String(req.query.format || 'pdf').toLowerCase();
        const detail = await rawTraceService.getRawMaterialLotTraceabilityDetail(companyId, req.params.id);
        if (!detail) {
            return res.status(404).json({ message: 'Lote de materia prima no encontrado.' });
        }

        const safeLot = String(detail.lot.provider_lot || `LOTE_${detail.lot.id}`).replace(/[^a-zA-Z0-9_-]/g, '_');

        if (format === 'excel' || format === 'xlsx') {
            const buffer = await rawReportService.generateRawMaterialLotTraceabilityExcel(detail);
            return excelService.sendExcelResponse(res, buffer, `PRO-002_Trazabilidad_${safeLot}.xlsx`);
        }

        const pdfBuffer = await executePdfInWorker(
            {
                serviceRelativePath: 'services/eggIndustrial/rawMaterialTraceabilityReport.service',
                methodName: 'generateRawMaterialLotTraceabilityPdf',
                args: [detail]
            },
            () => rawReportService.generateRawMaterialLotTraceabilityPdf(detail)
        );

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="PRO-002_Trazabilidad_${safeLot}.pdf"`);
        return res.send(pdfBuffer);
    } catch (error) {
        console.error('Error in exportRawMaterialLotReport:', error);
        res.status(error.status || 500).json({ message: error.message });
    }
};

module.exports = {
    getRawMaterialLotsTraceability,
    getRawMaterialLotDetail,
    exportRawMaterialLotReport
};
