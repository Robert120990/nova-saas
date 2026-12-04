import { useState, useEffect, useMemo } from 'react';
import { Plus, History } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useDirtyTracker } from '../hooks/useDirtyTracker';
import {
    CxcDocDetailsModal,
    CxcPaymentReceiptModal,
    CxcPendingDocumentsTable,
    CxcTotalsSidebar,
    CxcHistoryTab,
    CxcFiltersBar,
} from '../components/cxc';

const AddPayment = () => {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    
    // State
    const [activeTab, setActiveTab] = useState('nuevo');
    const [selectedBranchId, setSelectedBranchId] = useState(user?.branch_id || '');
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [docRows, setDocRows] = useState([]);
    const [detailsModal, setDetailsModal] = useState(null);
    const [viewPaymentId, setViewPaymentId] = useState(null);
    const [histSearch, setHistSearch] = useState('');
    const [histPage, setHistPage] = useState(1);
    const [histLimit, setHistLimit] = useState(15);
    const [montoManual, setMontoManual] = useState('');
    const [formData, setFormData] = useState({
        fecha: new Date().toISOString().split('T')[0],
        metodo: 'Efectivo',
        comentario: '',
        user_id: user?.id
    });

    useDirtyTracker('pagos', docRows.some(r => parseFloat(r.abono || 0) > 0) || (parseFloat(montoManual || 0) > 0));

    const totalAbonado = useMemo(() => {
        const total = docRows.reduce((acc, r) => acc + (parseFloat(r.abono || 0) || 0), 0);
        return Math.round(total * 100) / 100;
    }, [docRows]);

    // Queries
    const { data: branches = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => (await axios.get('/api/branches')).data,
    });

    const loadCustomersOptions = async (search, page) => {
        const { data } = await axios.get('/api/customers', { params: { search: search || undefined, page, limit: 50, es_credito: 1 } });
        return data;
    };

    const { data: statementData } = useQuery({
        queryKey: ['customer-summary-balance', selectedCustomerId, selectedBranchId],
        queryFn: async () => (await axios.get('/api/cxc/statement', { params: { customer_id: selectedCustomerId, branch_id: selectedBranchId, limit: 1 } })).data,
        enabled: Boolean(selectedCustomerId && selectedBranchId)
    });

    const { data: pendingDocs = [], isSuccess: loadSuccess, isLoading: isPendingDocsLoading } = useQuery({
        queryKey: ['pending-documents', selectedCustomerId, selectedBranchId],
        queryFn: async () => (await axios.get('/api/cxc/pending-documents', { params: { customer_id: selectedCustomerId, branch_id: selectedBranchId } })).data,
        enabled: Boolean(selectedCustomerId && selectedBranchId)
    });

    const { data: histData = { payments: [], pagination: {} }, isLoading: isHistLoading } = useQuery({
        queryKey: ['payment-history', selectedCustomerId, selectedBranchId, histSearch, histPage, histLimit],
        queryFn: async () => (await axios.get('/api/cxc/payments', { 
            params: { 
                customer_id: selectedCustomerId, 
                branch_id: selectedBranchId, 
                limit: histLimit, 
                page: histPage,
                search: histSearch 
            } 
        })).data,
        enabled: activeTab === 'historial' && Boolean(selectedCustomerId),
    });

    // Sincronización de documentos pendientes (preservando abonos digitados si hay refetch en segundo plano)
    useEffect(() => {
        if (!loadSuccess || !Array.isArray(pendingDocs)) return;
        setDocRows((prev) => {
            const currentIds = prev.map(r => r.sale_id ? `s_${r.sale_id}` : `g_${r.gas_credito_id || r.id}`).sort().join(',');
            const nextIds = pendingDocs.map(r => r.sale_id ? `s_${r.sale_id}` : `g_${r.gas_credito_id || r.id}`).sort().join(',');
            if (currentIds === nextIds && prev.length > 0) return prev;

            const prevMap = new Map(prev.map(r => [r.id, r]));
            if (prev.length === 0) {
                setMontoManual('');
            }
            return pendingDocs.map(d => {
                const rowId = d.sale_id ? `s_${d.sale_id}` : `g_${d.gas_credito_id}`;
                return {
                    ...d,
                    id: rowId,
                    sale_id: d.sale_id || null,
                    gas_credito_id: d.gas_credito_id || null,
                    abono: prevMap.get(rowId)?.abono || '',
                    originalSaldo: d.saldo_pendiente
                };
            });
        });
    }, [pendingDocs, loadSuccess]);

    useEffect(() => {
        setHistSearch('');
        setHistPage(1);
        setDocRows([]);
        setMontoManual('');
    }, [selectedCustomerId, selectedBranchId]);

    const paymentMutation = useMutation({
        mutationFn: async (data) => (await axios.post('/api/cxc/payments', data)).data,
        onSuccess: async () => {
            toast.success('Abono registrado correctamente');
            setDocRows(prev => prev.map(d => ({ ...d, abono: '' })));
            setMontoManual('');
            setFormData(prev => ({ ...prev, comentario: '' }));
            queryClient.invalidateQueries(['pending-documents']);
            queryClient.invalidateQueries(['payment-history']);
            queryClient.invalidateQueries(['customer-summary-balance']);
            setActiveTab('historial');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al abonar')
    });

    // Auto-distribución manual desde la barra lateral
    const handleMontoManualChange = (val) => {
        const cleanVal = String(val).replace(',', '.');
        if (!/^\d*\.?\d{0,2}$/.test(cleanVal)) return;

        setMontoManual(cleanVal);
        let rem = cleanVal === '' ? 0 : Math.round(parseFloat(cleanVal) * 100) / 100;

        setDocRows(prev => prev.map(d => {
            const s = Math.round(parseFloat(d.originalSaldo || d.saldo_pendiente || 0) * 100) / 100;
            const p = Math.round(Math.min(rem, s) * 100) / 100;
            rem = Math.round(Math.max(0, rem - p) * 100) / 100;
            return { ...d, abono: p > 0 ? p.toFixed(2) : '' };
        }));
    };

    // Edición manual de cada abono en la tabla
    const handleAbonoChange = (target, val) => {
        const cleanVal = String(val).replace(',', '.');
        if (!/^\d*\.?\d{0,2}$/.test(cleanVal)) return;

        setDocRows(prev => {
            const next = [...prev];
            const idx = next.findIndex(r => r.id === target);
            const targetIdx = idx !== -1 ? idx : (typeof target === 'number' ? target : -1);
            if (targetIdx === -1 || !next[targetIdx]) return next;
            const s = Math.round(parseFloat(next[targetIdx].originalSaldo || next[targetIdx].saldo_pendiente || 0) * 100) / 100;
            next[targetIdx] = { ...next[targetIdx], abono: (cleanVal !== '' && parseFloat(cleanVal) > s) ? s.toFixed(2) : cleanVal };
            return next;
        });
    };

    const handleAbonoBlur = (target) => {
        setDocRows(prev => {
            const next = [...prev];
            const idx = next.findIndex(r => r.id === target);
            const targetIdx = idx !== -1 ? idx : (typeof target === 'number' ? target : -1);
            if (targetIdx === -1 || !next[targetIdx]) return next;
            const s = Math.round(parseFloat(next[targetIdx].originalSaldo || next[targetIdx].saldo_pendiente || 0) * 100) / 100;
            const num = parseFloat(next[targetIdx].abono);
            next[targetIdx] = { ...next[targetIdx], abono: (!isNaN(num) && num > 0) ? Math.min(num, s).toFixed(2) : '' };
            return next;
        });
    };

    const handleFillAllSaldo = (target, saldo) => {
        setDocRows(prev => {
            const next = [...prev];
            const idx = next.findIndex(r => r.id === target);
            const targetIdx = idx !== -1 ? idx : (typeof target === 'number' ? target : -1);
            if (targetIdx === -1 || !next[targetIdx]) return next;
            const currentAbono = parseFloat(next[targetIdx].abono || 0);
            next[targetIdx] = { ...next[targetIdx], abono: currentAbono === saldo ? '' : saldo.toFixed(2) };
            return next;
        });
    };

    const handleClearAllAbonos = () => {
        setDocRows(prev => prev.map(d => ({ ...d, abono: '' })));
        setMontoManual('');
    };

    const handleFormDataChange = (field, value) => setFormData(prev => ({ ...prev, [field]: value }));

    const handlePrintPDF = async (id) => {
        try {
            const res = await axios.get(`/api/cxc/payments/${id}/pdf`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            window.open(url, '_blank') || Object.assign(document.createElement('a'), { href: url, download: `Recibo_${id}.pdf` }).click();
            toast.success('Comprobante generado');
        } catch (e) { toast.error('Error al descargar PDF'); }
    };

    const handleSendEmail = async (id) => {
        toast.promise(axios.post(`/api/cxc/payments/${id}/send-email`), {
            loading: 'Enviando comprobante...',
            success: 'Comprobante enviado al cliente',
            error: 'Error al enviar correo'
        });
    };

    const handleDelete = async (id) => {
        const ok = await confirm({
            title: '¿Eliminar abono?',
            message: 'Los saldos de los documentos afectados serán restaurados automáticamente.',
            confirmLabel: 'Sí, eliminar',
            variant: 'danger',
        });
        if (!ok) return;
        try {
            await axios.delete(`/api/cxc/payments/${id}`);
            toast.success('Abono eliminado');
            queryClient.invalidateQueries(['payment-history']);
            queryClient.invalidateQueries(['pending-documents']);
            queryClient.invalidateQueries(['customer-summary-balance']);
        } catch (e) { toast.error('Error al eliminar abono'); }
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!selectedCustomerId) return toast.error('Seleccione un cliente');
        const abs = docRows
            .filter(r => parseFloat(r.abono || 0) > 0)
            .map(r => ({
                sale_id: r.sale_id || null,
                gas_credito_id: r.gas_credito_id || null,
                monto: parseFloat(r.abono).toFixed(2)
            }));
        if (abs.length === 0) return toast.error('Ingrese un monto mayor a 0');
        paymentMutation.mutate({ 
            customer_id: selectedCustomerId, 
            branch_id: selectedBranchId, 
            fecha_pago: formData.fecha,
            metodo_pago: formData.metodo,
            notas: formData.comentario,
            documentos: abs 
        });
    };

    return (
        <div className="max-w-7xl mx-auto space-y-4 pb-16 animate-in fade-in duration-300">
            {/* Cabecera Principal */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 uppercase">
                        Abonos de Clientes
                    </h2>
                    <p className="text-slate-500 text-xs uppercase tracking-wider mt-0.5">
                        Distribución de saldos y gestión de CXC
                    </p>
                </div>
                <div className="flex bg-slate-100 p-1 rounded-xl shadow-inner w-fit">
                    <button 
                        onClick={() => setActiveTab('nuevo')}
                        className={`px-3.5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                            activeTab === 'nuevo' 
                                ? 'bg-white text-indigo-600 shadow-xs' 
                                : 'text-slate-500 hover:text-slate-800'
                        }`}
                    >
                        <Plus size={14} />
                        Nuevo Abono
                    </button>
                    <button 
                        onClick={() => setActiveTab('historial')}
                        className={`px-3.5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                            activeTab === 'historial' 
                                ? 'bg-white text-indigo-600 shadow-xs' 
                                : 'text-slate-500 hover:text-slate-800'
                        }`}
                    >
                        <History size={14} />
                        Historial
                    </button>
                </div>
            </div>

            {/* Barra de Filtros y Saldo */}
            <CxcFiltersBar 
                branches={branches}
                selectedBranchId={selectedBranchId}
                onBranchChange={setSelectedBranchId}
                selectedCustomerId={selectedCustomerId}
                onCustomerChange={setSelectedCustomerId}
                loadCustomersOptions={loadCustomersOptions}
                totalBalance={statementData?.total_balance ?? 0}
            />

            {/* Contenido Principal */}
            {activeTab === 'nuevo' ? (
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
                    <div className="lg:col-span-3">
                        <CxcPendingDocumentsTable 
                            docRows={docRows}
                            isLoading={isPendingDocsLoading}
                            onAbonoChange={handleAbonoChange}
                            onAbonoBlur={handleAbonoBlur}
                            onFillAllSaldo={handleFillAllSaldo}
                            onClearAllAbonos={handleClearAllAbonos}
                            onViewDetails={setDetailsModal}
                        />
                    </div>

                    <div className="lg:col-span-1">
                        <CxcTotalsSidebar 
                            totalAbonado={totalAbonado}
                            montoManual={montoManual}
                            onMontoManualChange={handleMontoManualChange}
                            formData={formData}
                            onFormDataChange={handleFormDataChange}
                            onSubmit={handleSubmit}
                            isSubmitting={paymentMutation.isPending}
                        />
                    </div>
                </div>
            ) : (
                <CxcHistoryTab 
                    histData={histData}
                    histSearch={histSearch}
                    onHistSearchChange={(v) => { setHistSearch(v); setHistPage(1); }}
                    onViewPayment={setViewPaymentId}
                    onPrintPDF={handlePrintPDF}
                    onSendEmail={handleSendEmail}
                    onDeletePayment={handleDelete}
                    currentPage={histPage}
                    onPageChange={setHistPage}
                    limit={histLimit}
                    onLimitChange={(l) => { setHistLimit(l); setHistPage(1); }}
                    isLoading={isHistLoading}
                />
            )}
            {/* Modales Desacoplados */}
            <CxcDocDetailsModal doc={detailsModal} onClose={() => setDetailsModal(null)} />
            <CxcPaymentReceiptModal paymentId={viewPaymentId} onClose={() => setViewPaymentId(null)} onPrintPDF={handlePrintPDF} />
        </div>
    );
};

export default AddPayment;
