import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import {
    FileText, X, Download, FileSpreadsheet, Search, Loader2, WifiOff
} from 'lucide-react';
import Table from '../ui/Table';
import {
    getTodayString,
    getFirstDayOfMonth,
    formatDateTime,
    formatDecimalHours,
    normalizeDateRangeInput,
    getDateRangePreset
} from '../../utils/dateUtils';
import BiometricEditOvertimeModal from './BiometricEditOvertimeModal';
import BiometricReportRow from './BiometricReportRow';

const REPORT_PRESETS = [
    { id: 'quincena_actual', label: 'Quincena Actual' },
    { id: 'quincena_anterior', label: 'Quincena Anterior' },
    { id: 'mes_actual', label: 'Este Mes' }
];

const BiometricReportModal = ({ open, onClose }) => {
    const [startDate, setStartDate] = useState(getFirstDayOfMonth());
    const [endDate, setEndDate] = useState(getTodayString());
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [includeAllDays, setIncludeAllDays] = useState(true);
    const [isExporting, setIsExporting] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [selectedEntry, setSelectedEntry] = useState(null);

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
        return () => clearTimeout(timer);
    }, [search]);

    const { data: reportData = { rows: [], summary: {}, sync_status: null }, isLoading, refetch } = useQuery({
        queryKey: ['rh-biometric-attendance-report', startDate, endDate, debouncedSearch, includeAllDays],
        queryFn: async () => {
            const res = await axios.get('/api/rh/biometric/report', {
                params: {
                    startDate: startDate || undefined,
                    endDate: endDate || undefined,
                    search: debouncedSearch || undefined,
                    includeAllDays: includeAllDays ? 1 : 0
                }
            });
            return res.data || { rows: [], summary: {}, sync_status: null };
        },
        enabled: open
    });

    if (!open) return null;

    const rows = Array.isArray(reportData?.rows) ? reportData.rows : [];
    const summary = reportData?.summary || {};
    const syncStatus = reportData?.sync_status || null;
    const totalAusencias = Number(summary.total_ausencias_justificadas || 0)
        + Number(summary.total_ausencias_injustificadas || 0)
        + Number(summary.total_permisos_pendientes || 0);
    const totalHeNeto = Number(summary.total_horas_extra || 0);

    const handleOpenEdit = (r) => {
        setSelectedEntry({
            ...r,
            entrada: r.es_sin_marcacion ? '---' : r.entrada,
            salida: r.es_sin_marcacion ? '---' : r.salida,
            horas_extra_calculadas: r.horas_extra_calculadas !== undefined ? r.horas_extra_calculadas : r.horas_extra,
            horas_extra_aprobadas: r.horas_extra
        });
        setIsEditModalOpen(true);
    };

    const handleExport = async (format, template = '') => {
        try {
            setIsExporting(true);
            const res = await axios.get('/api/rh/biometric/report/export', {
                params: {
                    startDate: startDate || undefined,
                    endDate: endDate || undefined,
                    search: debouncedSearch || undefined,
                    includeAllDays: includeAllDays ? 1 : 0,
                    format,
                    template
                },
                responseType: 'blob'
            });
            const isExcel = format.includes('excel') || format === 'excel';
            const mimeType = isExcel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf';
            const ext = isExcel ? 'xlsx' : 'pdf';
            const url = URL.createObjectURL(new Blob([res.data], { type: mimeType }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', template === 'andelsa' || format === 'andelsa_excel'
                ? `Horas_Extras_Quincenal_${startDate}_al_${endDate}.${ext}`
                : `Reporte_Asistencia_${startDate}_al_${endDate}.${ext}`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            toast.success(`Reporte ${isExcel ? 'Excel' : 'PDF'} generado con éxito.`);
        } catch {
            toast.error('Error al exportar el reporte');
        } finally {
            setIsExporting(false);
        }
    };

    const headers = [
        { label: 'Fecha', sortKey: 'fecha', sortType: 'date' },
        { label: 'Empleado', sortKey: 'nombre', sortType: 'string' },
        { label: 'Entrada', sortKey: 'entrada', sortType: 'string' },
        { label: 'Sal. Alm.', sortKey: 'salida_almuerzo', sortType: 'string' },
        { label: 'Ent. Alm.', sortKey: 'entrada_almuerzo', sortType: 'string' },
        { label: 'Salida', sortKey: 'salida', sortType: 'string' },
        { label: 'Horas', sortKey: 'horas_trabajadas', sortType: 'number', className: 'text-right' },
        { label: 'Tardanza', sortKey: 'minutos_tardanza', sortType: 'number', className: 'text-right' },
        { label: 'H. Extra', sortKey: 'horas_extra', sortType: 'number', className: 'text-right' }
    ];

    return (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
                            <FileText className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-800">Reporte de Asistencia y Control Horario</h2>
                            <p className="text-xs text-slate-500 font-medium">Horas laboradas, tardanzas, horas extras (diurna/nocturna), permisos e inasistencias</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <button type="button" onClick={() => handleExport('andelsa_excel', 'andelsa')} disabled={isExporting} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-xl disabled:opacity-50">
                            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                            <span>Formato Quincenal (.xlsx)</span>
                        </button>
                        <button type="button" onClick={() => handleExport('excel', 'tabular')} disabled={isExporting} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl disabled:opacity-50">
                            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
                            <span>Listado Excel</span>
                        </button>
                        <button type="button" onClick={() => handleExport('pdf')} disabled={isExporting} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl disabled:opacity-50">
                            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                            <span>Descargar PDF</span>
                        </button>
                        <button type="button" onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg ml-1">
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                <div className="p-4 bg-slate-50/80 border-b border-slate-200/80 flex flex-col gap-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                        <div className="flex items-center gap-2 flex-wrap sm:col-span-2">
                            <span className="text-[11px] font-bold text-slate-500 uppercase whitespace-nowrap">Rango:</span>
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => {
                                    const next = normalizeDateRangeInput('start', e.target.value, startDate, endDate);
                                    setStartDate(next.startDate);
                                    setEndDate(next.endDate);
                                }}
                                className="min-h-[34px] text-xs font-semibold border border-slate-200 rounded-xl px-2.5 py-1.5 leading-normal bg-white"
                            />
                            <span className="text-slate-400 text-xs font-bold">a</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => {
                                    const next = normalizeDateRangeInput('end', e.target.value, startDate, endDate);
                                    setStartDate(next.startDate);
                                    setEndDate(next.endDate);
                                }}
                                className="min-h-[34px] text-xs font-semibold border border-slate-200 rounded-xl px-2.5 py-1.5 leading-normal bg-white"
                            />
                            {REPORT_PRESETS.map((p) => {
                                const pr = getDateRangePreset(p.id);
                                return (
                                    <button key={p.id} type="button" onClick={() => { setStartDate(pr.startDate); setEndDate(pr.endDate); }} className="px-2 py-1 rounded-lg text-[10.5px] font-bold bg-white text-slate-600 border border-slate-200 hover:bg-indigo-50 hover:text-indigo-700">
                                        {p.label}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="relative">
                            <input type="text" placeholder="Buscar por colaborador..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full min-h-[34px] text-xs font-medium border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 bg-white" />
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        </div>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={includeAllDays}
                                onChange={(e) => setIncludeAllDays(e.target.checked)}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Mostrar sáb., dom. y días sin marca</span>
                        </label>
                    </div>
                    {syncStatus?.range_exceeds_last_sync && (
                        <div className="flex items-start gap-2.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                            <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <p className="leading-snug">
                                <strong>Reloj sin sincronizar desde {formatDateTime(syncStatus.last_valid_punch_time)}.</strong>{' '}
                                {syncStatus.device_ip ? `(${syncStatus.device_ip}) ` : ''}
                                Los días posteriores no tienen marcaciones en el sistema. Verifique/reinicie el <strong>Conector LAN</strong> o use <strong>Cargar Archivos ZK</strong>.
                            </p>
                        </div>
                    )}
                </div>

                <div className="px-6 py-3 bg-white border-b border-slate-100 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Días Trabajados</span>
                        <span className="text-base font-black text-slate-800">{summary.total_dias_trabajados ?? summary.total_registros ?? 0}</span>
                        {includeAllDays && (
                            <span className="text-[10px] text-slate-400 font-medium block">de {summary.total_registros || 0} días en rango</span>
                        )}
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Horas Laboradas</span>
                        <span className="text-base font-black text-indigo-700">{formatDecimalHours(summary.total_horas_trabajadas, { short: true })}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className="text-[10px] font-bold text-rose-500 uppercase block">Llegadas Tarde</span>
                        <span className="text-base font-black text-rose-600">{summary.total_llegadas_tarde || 0}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70">
                        <span className={`text-[10px] font-bold uppercase block ${totalHeNeto < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>Horas Extra (Neto)</span>
                        <span className={`text-base font-black ${totalHeNeto < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {formatDecimalHours(totalHeNeto, { short: true })}
                        </span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70 col-span-2 sm:col-span-1">
                        <span className="text-[10px] font-bold text-amber-600 uppercase block">Permisos / Faltas</span>
                        <span className="text-base font-black text-amber-700">{totalAusencias}</span>
                    </div>
                </div>

                <div className="overflow-y-auto flex-1 p-4">
                    <Table
                        headers={headers}
                        data={rows}
                        isLoading={isLoading}
                        emptyMessage="No hay registros de asistencia para el rango seleccionado."
                        renderRow={(r, idx) => (
                            <BiometricReportRow
                                key={`${r.codigo}-${r.fecha}-${idx}`}
                                row={r}
                                onEdit={handleOpenEdit}
                            />
                        )}
                    />
                </div>

                <div className="flex items-center justify-end px-6 py-3 border-t border-slate-100 bg-slate-50/50">
                    <button type="button" onClick={onClose} className="px-5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 rounded-xl">Cerrar</button>
                </div>
            </div>

            <BiometricEditOvertimeModal
                open={isEditModalOpen}
                onClose={() => setIsEditModalOpen(false)}
                entry={selectedEntry}
                onSuccess={() => refetch()}
            />
        </div>
    );
};

export default BiometricReportModal;
