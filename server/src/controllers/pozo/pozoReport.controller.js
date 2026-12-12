const excelService = require('../../services/excel.service');
const pozoCuotaService = require('../../services/pozoCuota.service');
const pozoReportService = require('../../services/pozoReport.service');

exports.getPozoReport = async (req, res) => {
    try {
        const todaySv = pozoCuotaService.getElSalvadorToday();
        const defaultStart = `${todaySv.slice(0, 7)}-01`;
        const startDate = pozoCuotaService.toIsoDate(req.query.fecha_inicio) || defaultStart;
        const endDate = pozoCuotaService.toIsoDate(req.query.fecha_fin) || todaySv;
        const format = String(req.query.format || 'pdf').toLowerCase();

        const report = await pozoReportService.fetchPozoReportData(
            req.company_id,
            req.user.branch_id,
            startDate,
            endDate
        );

        if (format === 'excel' || format === 'xlsx') {
            const buffer = await pozoReportService.buildPozoExcelBuffer(report);
            return excelService.sendExcelResponse(res, buffer, `reporte_pozo_${startDate}_${endDate}.xlsx`);
        }

        const pdfBuffer = await pozoReportService.buildPozoPdfBuffer(report);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="reporte_pozo_${startDate}_${endDate}.pdf"`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('Error getPozoReport:', error);
        res.status(500).json({ message: 'Error al generar el reporte de control de pozo' });
    }
};
