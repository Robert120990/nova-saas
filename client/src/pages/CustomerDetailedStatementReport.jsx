import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { GitBranch, Calendar, User, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import ReportLayout from '../components/ui/ReportLayout';
import SearchableSelect from '../components/ui/SearchableSelect';
import { getTodayString, getFirstDayOfMonth } from '../utils/dateUtils';
import { unwrapList } from '../utils/apiUtils';

const CustomerDetailedStatementReport = ({ defaultMode = 'detallado' }) => {
    const { user } = useAuth();
    const today = getTodayString();
    const firstDayOfMonth = getFirstDayOfMonth();

    // Filters State
    const [mode, setMode] = useState(defaultMode); // 'detallado' | 'consumo_periodo'
    const [selectedBranch, setSelectedBranch] = useState(user?.branch_id || '');
    const [selectedCustomer, setSelectedCustomer] = useState('');
    const [selectedCustomerName, setSelectedCustomerName] = useState('');
    const [startDate, setStartDate] = useState(firstDayOfMonth);
    const [endDate, setEndDate] = useState(today);
    const [isGenerating, setIsGenerating] = useState(false);
    const [includePayments, setIncludePayments] = useState(true);
    const [showLinkedVouchers, setShowLinkedVouchers] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);

    useEffect(() => {
        setMode(defaultMode);
    }, [defaultMode]);

    // Queries
    const { data: rawBranches = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => unwrapList((await axios.get('/api/branches')).data)
    });
    const branches = Array.isArray(rawBranches) ? rawBranches : [];

    // Searchable customer options loader
    const loadCustomersOptions = async (search, page) => {
        const res = await axios.get('/api/customers', {
            params: { search: search || undefined, page, limit: 50, es_credito: 1 }
        });
        return res.data;
    };

    // Revoke object URL on unmount or change
    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        };
    }, [pdfUrl]);

    const handleModeChange = (newMode) => {
        if (newMode !== mode) {
            setMode(newMode);
            if (pdfUrl) {
                URL.revokeObjectURL(pdfUrl);
                setPdfUrl(null);
            }
        }
    };

    const getExtraParams = () => {
        const voucherParam = { show_linked_vouchers: showLinkedVouchers ? '1' : '0' };
        if (mode === 'consumo_periodo') return { all_consumptions: '1', ...voucherParam };
        return { include_payments: includePayments ? '1' : '0', ...voucherParam };
    };

    const handleGenerateReport = async () => {
        if (!selectedBranch) {
            toast.error('Debe seleccionar una sucursal');
            return;
        }
        if (!selectedCustomer) {
            toast.error('Debe seleccionar un cliente');
            return;
        }

        setIsGenerating(true);
        try {
            const response = await axios.get('/api/cxc/reports/detailed-statement/pdf', {
                params: {
                    customer_id: selectedCustomer,
                    branch_id: selectedBranch,
                    start_date: startDate || undefined,
                    end_date: endDate || undefined,
                    ...getExtraParams()
                },
                responseType: 'blob'
            });

            if (response.data.type !== 'application/pdf') {
                const text = await response.data.text();
                const error = JSON.parse(text);
                throw new Error(error.message || 'Error en el formato del reporte');
            }

            const blob = new Blob([response.data], { type: 'application/pdf' });
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
            const url = URL.createObjectURL(blob);
            setPdfUrl(url);
            toast.success('Reporte generado exitosamente');
        } catch (error) {
            console.error('Error generating detailed statement report:', error);
            toast.error(error.message || 'Error al generar el reporte');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleDownload = () => {
        if (!pdfUrl) return;
        const cleanName = (selectedCustomerName || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_');
        const prefix = mode === 'consumo_periodo' ? 'Consumo_Detallado_Periodo' : 'Estado_Cuenta_Detallado';
        const link = document.createElement('a');
        link.href = pdfUrl;
        link.setAttribute('download', `${prefix}_${cleanName}_${endDate || 'corte'}.pdf`);
        document.body.appendChild(link);
        link.click();
        link.remove();
    };

    const handleExportExcel = async () => {
        if (!selectedBranch || !selectedCustomer) {
            toast.error('Debe seleccionar sucursal y cliente');
            return;
        }

        const toastId = toast.loading('Generando archivo Excel...');
        try {
            const response = await axios.get('/api/cxc/reports/detailed-statement/pdf', {
                params: {
                    customer_id: selectedCustomer,
                    branch_id: selectedBranch,
                    start_date: startDate || undefined,
                    end_date: endDate || undefined,
                    ...getExtraParams(),
                    format: 'excel'
                },
                responseType: 'blob'
            });

            const blob = new Blob([response.data], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
            const cleanName = (selectedCustomerName || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_');
            const prefix = mode === 'consumo_periodo' ? 'Consumo_Detallado_Periodo' : 'Estado_Cuenta_Detallado';
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `${prefix}_${cleanName}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            toast.success('Reporte exportado a Excel correctamente', { id: toastId });
        } catch (error) {
            console.error('Error exporting detailed statement to Excel:', error);
            toast.error('Error al exportar a Excel', { id: toastId });
        }
    };

    return (
        <ReportLayout
            title={mode === 'consumo_periodo' ? 'Consumo Detallado por Período' : 'Estado de Cuenta Detallado'}
            subtitle="Detalle de consumos y movimientos con productos, placas, odómetro, galonaje, pagaré legal y firmas."
            category="Cuentas por Cobrar"
            pdfUrl={pdfUrl}
            isGenerating={isGenerating}
            onGenerate={handleGenerateReport}
            onDownload={handleDownload}
            onExportExcel={handleExportExcel}
            canGenerate={Boolean(selectedBranch && selectedCustomer)}
            fileName={`${mode === 'consumo_periodo' ? 'Consumo_Detallado_Periodo' : 'Estado_Cuenta_Detallado'}_${(selectedCustomerName || 'Cliente').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`}
        >
            {/* Modalidad */}
            <div className="space-y-2">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <FileText size={12} className="text-indigo-500" /> Tipo de Reporte
                </label>
                <select
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-black text-slate-700 outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all cursor-pointer"
                    value={mode}
                    onChange={(e) => handleModeChange(e.target.value)}
                >
                    <option value="detallado">ESTADO DE CUENTA DETALLADO</option>
                    <option value="consumo_periodo">CONSUMO POR PERÍODO (INCLUYE CANCELADOS)</option>
                </select>
            </div>

            {/* Sucursal */}
            <div className="space-y-2">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <GitBranch size={12} className="text-indigo-500" /> Sucursal
                </label>
                <select
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-black text-slate-700 outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all"
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                >
                    <option value="">Seleccionar Sucursal...</option>
                    {(Array.isArray(branches) ? branches : []).map(b => (
                        <option key={b.id} value={b.id}>{b.nombre}</option>
                    ))}
                </select>
            </div>

            {/* Cliente */}
            <div className="space-y-2">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <User size={12} className="text-indigo-500" /> Cliente
                </label>
                <SearchableSelect
                    loadOptions={loadCustomersOptions}
                    value={selectedCustomer}
                    onChange={(e, option) => {
                        setSelectedCustomer(e.target.value);
                        if (option) {
                            setSelectedCustomerName(option.nombre || option.name || '');
                        } else if (!e.target.value) {
                            setSelectedCustomerName('');
                        }
                    }}
                    placeholder="BUSCAR CLIENTE POR NOMBRE O NIT..."
                    valueKey="id"
                    labelKey="nombre"
                    displayKey="nombre"
                    codeKey="nit"
                    codeLabel="NIT/DOC"
                    dropdownWidth={420}
                />
            </div>

            {/* Fecha Inicio */}
            <div className="space-y-2">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <Calendar size={12} className="text-indigo-500" /> Fecha Inicio
                </label>
                <input
                    type="date"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                />
            </div>

            {/* Fecha Fin */}
            <div className="space-y-2">
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                    <Calendar size={12} className="text-indigo-500" /> Fecha Fin
                </label>
                <input
                    type="date"
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-4 focus:ring-indigo-500/5 transition-all"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                />
            </div>

            {mode === 'detallado' ? (
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between gap-3 shadow-xs">
                    <div className="space-y-0.5">
                        <span className="block text-[11px] font-black text-slate-700 uppercase tracking-wider">
                            Consultar Abonos
                        </span>
                        <span className="block text-[10px] font-medium text-slate-500">
                            {includePayments ? 'Incluye facturas, créditos y recibos de abono' : 'Solo muestra documentos con saldo pendiente'}
                        </span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                            type="checkbox"
                            checked={includePayments}
                            onChange={(e) => setIncludePayments(e.target.checked)}
                            className="sr-only peer"
                        />
                        <div className="relative w-9 h-5 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-indigo-500/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                    </label>
                </div>
            ) : (
                <div className="p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl space-y-0.5">
                    <span className="block text-[11px] font-black text-indigo-800 uppercase tracking-wider">
                        Consumo del Período
                    </span>
                    <span className="block text-[10px] font-medium text-indigo-600">
                        Muestra todos los consumos del rango de fechas sin importar si están cancelados.
                    </span>
                </div>
            )}

            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5">
                    <span className="block text-[11px] font-black text-slate-700 uppercase tracking-wider">
                        Mostrar vales incluidos en DTE
                    </span>
                    <span className="block text-[10px] font-medium text-slate-500">
                        Muestra placas y odómetro de vales vinculados bajo cada DTE sin duplicar saldo
                    </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                    <input
                        type="checkbox"
                        checked={showLinkedVouchers}
                        onChange={(e) => setShowLinkedVouchers(e.target.checked)}
                        className="sr-only peer"
                    />
                    <div className="relative w-9 h-5 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-indigo-500/20 rounded-full peer peer-checked:after:translate-x-full peer-checked:bg-indigo-600 after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                </label>
            </div>

            {/* Accesos Rápidos de Fecha */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                    type="button"
                    onClick={() => {
                        setStartDate(getFirstDayOfMonth());
                        setEndDate(getTodayString());
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                >
                    Este Mes
                </button>
                <button
                    type="button"
                    onClick={() => {
                        const now = new Date();
                        const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                        const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
                        setStartDate(getTodayString(prevMonthStart));
                        setEndDate(getTodayString(prevMonthEnd));
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                >
                    Mes Anterior
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setStartDate('');
                        setEndDate('');
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 rounded-lg text-[10px] font-bold transition-all cursor-pointer"
                >
                    Historial Completo
                </button>
            </div>
        </ReportLayout>
    );
};

export default CustomerDetailedStatementReport;
