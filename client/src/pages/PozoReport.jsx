import { useState, useEffect } from 'react';
import axios from 'axios';
import { Calendar } from 'lucide-react';
import { toast } from 'sonner';
import ReportLayout from '../components/ui/ReportLayout';
import { getTodayString } from '../utils/dateUtils';

const PozoReport = () => {
    const todayStr = getTodayString();
    const [fechaInicio, setFechaInicio] = useState(() => `${todayStr.slice(0, 7)}-01`);
    const [fechaFin, setFechaFin] = useState(todayStr);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isGenerating, setIsGenerating] = useState(false);

    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        };
    }, [pdfUrl]);

    const applyPreset = (preset) => {
        const now = getTodayString();
        const [y, m] = now.split('-').map(Number);
        if (preset === 'mes_actual') {
            setFechaInicio(`${y}-${String(m).padStart(2, '0')}-01`);
            setFechaFin(now);
        } else if (preset === 'mes_anterior') {
            const prevMonth = m === 1 ? 12 : m - 1;
            const prevYear = m === 1 ? y - 1 : y;
            const lastDay = new Date(prevYear, prevMonth, 0).getDate();
            setFechaInicio(`${prevYear}-${String(prevMonth).padStart(2, '0')}-01`);
            setFechaFin(`${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
        } else if (preset === 'anio_actual') {
            setFechaInicio(`${y}-01-01`);
            setFechaFin(now);
        }
    };

    const handleGenerate = async () => {
        if (!fechaInicio || !fechaFin) {
            toast.error('Seleccione el rango de fechas');
            return;
        }
        if (fechaFin < fechaInicio) {
            toast.error('La fecha fin debe ser posterior o igual a la fecha inicio');
            return;
        }
        setIsGenerating(true);
        try {
            const res = await axios.get('/api/pozo/reporte', {
                params: { fecha_inicio: fechaInicio, fecha_fin: fechaFin },
                responseType: 'blob',
            });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            setPdfUrl((prev) => {
                if (prev) URL.revokeObjectURL(prev);
                return url;
            });
            toast.success('Reporte de pozo generado');
        } catch (error) {
            toast.error(error?.response?.data?.message || 'Error al generar el reporte de pozo');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleDownload = () => {
        if (!pdfUrl) return;
        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = `reporte_pozo_${fechaInicio}_${fechaFin}.pdf`;
        a.click();
    };

    const handleExportExcel = async () => {
        if (!fechaInicio || !fechaFin) {
            toast.error('Seleccione el rango de fechas');
            return;
        }
        try {
            const res = await axios.get('/api/pozo/reporte', {
                params: { fecha_inicio: fechaInicio, fecha_fin: fechaFin, format: 'excel' },
                responseType: 'blob',
            });
            const url = URL.createObjectURL(new Blob([res.data]));
            const a = document.createElement('a');
            a.href = url;
            a.download = `reporte_pozo_${fechaInicio}_${fechaFin}.xlsx`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success('Excel exportado correctamente');
        } catch (error) {
            toast.error(error?.response?.data?.message || 'Error al exportar Excel');
        }
    };

    return (
        <ReportLayout
            title="Reporte de Control de Pozo"
            subtitle="Consumo de m³, ventas, gastos, entregas de efectivo y estado de cuota"
            category="Control de Pozo"
            pdfUrl={pdfUrl}
            isGenerating={isGenerating}
            onGenerate={handleGenerate}
            onDownload={handleDownload}
            onExportExcel={handleExportExcel}
            fileName={`reporte_pozo_${fechaInicio}_${fechaFin}.pdf`}
            footerNote="Consumo calculado por diferencia de odómetro (Final − Inicial) en despachos registrados."
        >
            <div className="space-y-4">
                <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1.5 mb-1.5">
                        <Calendar size={13} className="text-indigo-500" />
                        Fecha Inicio
                    </label>
                    <input
                        type="date"
                        value={fechaInicio}
                        onChange={(e) => setFechaInicio(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl text-[13px] font-medium py-2 px-3 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all"
                    />
                </div>

                <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1.5 mb-1.5">
                        <Calendar size={13} className="text-indigo-500" />
                        Fecha Fin
                    </label>
                    <input
                        type="date"
                        value={fechaFin}
                        onChange={(e) => setFechaFin(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl text-[13px] font-medium py-2 px-3 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all"
                    />
                </div>

                <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase block mb-1.5">Rangos Rápidos</span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-1.5">
                        <button
                            type="button"
                            onClick={() => applyPreset('mes_actual')}
                            className="px-3 py-1.5 text-left text-xs font-bold text-slate-700 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 rounded-xl transition-colors"
                        >
                            Mes Actual
                        </button>
                        <button
                            type="button"
                            onClick={() => applyPreset('mes_anterior')}
                            className="px-3 py-1.5 text-left text-xs font-bold text-slate-700 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 rounded-xl transition-colors"
                        >
                            Mes Anterior
                        </button>
                        <button
                            type="button"
                            onClick={() => applyPreset('anio_actual')}
                            className="px-3 py-1.5 text-left text-xs font-bold text-slate-700 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 rounded-xl transition-colors"
                        >
                            Año Actual
                        </button>
                    </div>
                </div>
            </div>
        </ReportLayout>
    );
};

export default PozoReport;
