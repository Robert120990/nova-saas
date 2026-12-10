import { useTraceabilityModel, TraceabilitySolidsTab, TraceabilityIsEmailModalOpenModal, TraceabilityIsParamModalOpenModal, TraceabilityParamsTab, TraceabilityIsQualityLetterModalOpenModal, TraceabilityLabTab, TraceabilityTraceTab, TraceabilityRawLotsTab, RawLotTraceabilityDetailModal, TraceabilityIsDetailModalOpenModal, TraceabilityHeader } from '../../components/egg/traceability';
import PdfViewerModal from '../../components/ui/PdfViewerModal';


import { EggQualityFinishedProductModal } from '../../components/egg/quality';
export default function EggTraceability() {
 const model = useTraceabilityModel();
 const {
     qualityModal,
     setQualityModal,
     fetchBatchesAndLab,
     fetchTrace360List,
     fetchTrace360Stats,
     rawLotDetailModal,
     setRawLotDetailModal,
     rawLotPdfModal,
     handlePrintRawLotReportPdf,
     handleCloseRawLotPdf,
     handleExportRawLotReportExcel,
     exportingRawLotExcelId
 } = model;
 return (<div className="space-y-4 sm:space-y-6 text-slate-900">
            {/* Header */}
            <TraceabilityHeader model={model} />

            {/* TAB 1: TRAZABILIDAD 360° */}
            <TraceabilityTraceTab model={model} />

            {/* TAB 1.5: TRAZABILIDAD POR LOTE DE MATERIA PRIMA (PRO-002) */}
            <TraceabilityRawLotsTab model={model} />

            {/* TAB 2: CONTROL MICROBIOLÓGICO (LAB-004) & EMISIÓN/DESPACHO DE COA */}
            <TraceabilityLabTab model={model} />

            {/* TAB 3: PARÁMETROS & NORMAS COA */}
            <TraceabilityParamsTab model={model} />

            {/* TAB 4: CALCULADORA DE SÓLIDOS HE PLUS */}
            <TraceabilitySolidsTab model={model} />

            {/* MODAL CONTROL DE CALIDAD OFICIAL MARIO 2025 (FQ / MB / LIBERACIÓN) */}
            <EggQualityFinishedProductModal
                open={qualityModal.isOpen}
                onClose={() => setQualityModal({ isOpen: false, batch: null, logId: null })}
                batch={qualityModal.batch}
                logId={qualityModal.logId}
                onSuccess={() => {
                    fetchBatchesAndLab();
                    fetchTrace360List();
                    fetchTrace360Stats();
                }}
            />

            {/* MODAL ENVIAR CORREO UNIFICADO AL CLIENTE (MULTI-LOTE) */}
            <TraceabilityIsEmailModalOpenModal model={model} />

            {/* MODAL CREAR / EDITAR PARÁMETRO DE CALIDAD */}
            <TraceabilityIsParamModalOpenModal model={model} />

            {/* MODAL: INSPECCIÓN FORENSE 360° (LUPA) */}
            <TraceabilityIsDetailModalOpenModal model={model} />

            {/* MODAL: DETALLE DE SALIDAS POR LOTE MP (PRO-002) */}
            <RawLotTraceabilityDetailModal
                open={rawLotDetailModal.open}
                loading={rawLotDetailModal.loading}
                detail={rawLotDetailModal.data}
                onClose={() => setRawLotDetailModal({ open: false, loading: false, data: null })}
                onPrintPdf={handlePrintRawLotReportPdf}
                onExportExcel={handleExportRawLotReportExcel}
                exportingExcel={exportingRawLotExcelId === rawLotDetailModal.data?.lot?.id}
            />

            {/* VISOR PDF MODAL PARA IMPRIMIR / DESCARGAR REPORTE PRO-002 */}
            <PdfViewerModal
                isOpen={rawLotPdfModal.open}
                onClose={handleCloseRawLotPdf}
                title={rawLotPdfModal.title || 'Reporte de Trazabilidad PRO-002'}
                subtitle={rawLotPdfModal.subtitle}
                badge="PRO-002"
                pdfUrl={rawLotPdfModal.url}
                isLoading={rawLotPdfModal.loading}
                loadingText="Generando reporte de trazabilidad PRO-002..."
                error={rawLotPdfModal.error}
                onRetry={rawLotPdfModal.lot ? () => handlePrintRawLotReportPdf(rawLotPdfModal.lot) : null}
                fileName={rawLotPdfModal.fileName || 'PRO-002_Trazabilidad.pdf'}
                footerNote="Formato oficial PRO-002 • Control de Salidas y Trazabilidad de Materia Prima"
            />

            {/* MODAL: CARTA DE CALIDAD MULTI-FORMATO (PDF, WORD, EXCEL) */}
            <TraceabilityIsQualityLetterModalOpenModal model={model} />
        </div>);
}
