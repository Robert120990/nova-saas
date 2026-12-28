import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { printTicket } from '../utils/qzPrint';
import { 
    Calculator, 
    History, 
    Clock,
    Search,
    AlertCircle,
    CheckCircle2,
    Calendar,
    ArrowUpRight,
    ArrowDownRight,
    Printer,
    Trash2,
    Users,
    Pencil,
    RefreshCw,
    CloudUpload,
    AlertTriangle,
    FileText,
    Layers
} from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../components/ui/Modal';
import { ShiftSalesByCategoryModal } from '../components/sales';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import Money, { MoneyInput } from '../components/ui/Money';
import Pagination from '../components/ui/Pagination';
import { useDirtyTracker } from '../hooks/useDirtyTracker';
import { formatDate, formatDateTime, formatTime } from '../utils/dateUtils';

const CashClosing = () => {
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const confirm = useConfirm();
    const perms = Array.isArray(user?.permissions) ? user.permissions : [];
    const isSuperAdmin = user?.role === 'SuperAdmin';
    const canEditShift = isSuperAdmin || perms.includes('manage_shifts_edit');
    const canSendSalesRrs = isSuperAdmin || perms.includes('send_sales_rrs');
    const canOpenCloseShift = isSuperAdmin || perms.includes('manage_cash_open_close');
    const canViewShiftsHistory = isSuperAdmin || perms.includes('view_shifts_history') || perms.includes('process_shifts_arqueo');
    const canProcessShiftsArqueo = isSuperAdmin || perms.includes('process_shifts_arqueo');
    
    // UI State
    const [openingBalance, setOpeningBalance] = useState('');
    
    // History Filters State
    const [historySearch, setHistorySearch] = useState('');
    const [historyPage, setHistoryPage] = useState(1);
    const [historyLimit, setHistoryLimit] = useState(15);
    const [historyStartDate, setHistoryStartDate] = useState('');
    const [historyEndDate, setHistoryEndDate] = useState('');
    const [showHistorySearch, setShowHistorySearch] = useState(false);
    const [showHistoryDates, setShowHistoryDates] = useState(false);
    const [isOpeningModalOpen, setIsOpeningModalOpen] = useState(false);
    const [selectedShiftId, setSelectedShiftId] = useState(null);
    const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);
    const [isRefreshingSummary, setIsRefreshingSummary] = useState(false);
    const [actualCash, setActualCash] = useState('');
    const [actualCashError, setActualCashError] = useState(false);
    const actualCashInputRef = useRef(null);
    const [arqueoOpeningBalance, setArqueoOpeningBalance] = useState('');
    const [closingBalance, setClosingBalance] = useState('');
    const [shiftSummary, setShiftSummary] = useState(null);
    const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [expenses, setExpenses] = useState([{ description: '', amount: '' }]);
    const [incomes, setIncomes] = useState([{ description: '', amount: '', payment_method: '01' }]);
    const [remesas, setRemesas] = useState([{ description: '', amount: '' }]);
    const [puntos, setPuntos] = useState([{ description: '', amount: '' }]);
    const [tarjetas, setTarjetas] = useState([{ description: '', amount: '' }]);
    const [arqueoActiveTab, setArqueoActiveTab] = useState('incomes');
    const [selectedResponsibleId, setSelectedResponsibleId] = useState('');
    const [selectedSellers, setSelectedSellers] = useState([]);
    const [isEditSellersModalOpen, setIsEditSellersModalOpen] = useState(false);
    const [editingShiftSellers, setEditingShiftSellers] = useState(null);
    const [shiftSellersList, setShiftSellersList] = useState([]);
    const [isEditShiftModalOpen, setIsEditShiftModalOpen] = useState(false);
    const [editingShift, setEditingShift] = useState(null);
    const [editForm, setEditForm] = useState({ seller_id: '', pos_id: '', opening_balance: '', closing_balance: '', shift_number: '' });

    // Ventas Tienda por fecha (Envío a RRS)
    const [isTiendaVentasModalOpen, setIsTiendaVentasModalOpen] = useState(false);
    const [tiendaStartDate, setTiendaStartDate] = useState('');
    const [tiendaEndDate, setTiendaEndDate] = useState('');
    const [sendingTiendaFecha, setSendingTiendaFecha] = useState(null);

    useDirtyTracker('arqueo', actualCash || expenses.some(e => e.amount) || tarjetas.some(t => t.amount));

    const formatFechaEs = (fecha) => {
        if (!fecha) return '';
        const [y, m, d] = String(fecha).substring(0, 10).split('-');
        return `${d}/${m}/${y}`;
    };

    const updateShiftMutation = useMutation({
        mutationFn: async ({ id, data }) => (await axios.put(`/api/shifts/${id}`, data)).data,
        onSuccess: () => {
            toast.success('Turno actualizado correctamente');
            setIsEditShiftModalOpen(false);
            setEditingShift(null);
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al actualizar el turno');
        }
    });

    const deleteShiftMutation = useMutation({
        mutationFn: async (id) => (await axios.delete(`/api/shifts/${id}`)).data,
        onSuccess: () => {
            toast.success('Turno eliminado correctamente');
            setIsEditShiftModalOpen(false);
            setEditingShift(null);
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al eliminar el turno');
        }
    });

    const sendTiendaVentasMutation = useMutation({
        mutationFn: async ({ fecha, monto }) => (await axios.post('/api/sales/tienda/ventas/rrs', { 
            fecha: String(fecha).substring(0, 10), 
            monto,
            branch_id: user?.branch_id 
        })).data,
        onMutate: (variables) => setSendingTiendaFecha(variables.fecha),
        onSuccess: (_, variables) => {
            toast.success(`Ventas del ${formatFechaEs(variables.fecha)} sincronizadas con RRS`);
            queryClient.invalidateQueries({ queryKey: ['sales', 'tienda-ventas'] });
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al enviar ventas a RRS');
        },
        onSettled: () => setSendingTiendaFecha(null)
    });

    // Queries
    const { data: currentShiftStatus, isLoading: isLoadingStatus } = useQuery({
        queryKey: ['shifts', 'current'],
        queryFn: async () => (await axios.get('/api/shifts/current', {
                params: { branch_id: user.branch_id }
            })).data,
    });

    // Ventas Tienda por fecha (Envío a RRS)
    const { data: tiendaVentasData, isLoading: isLoadingTiendaVentas, isFetching: isFetchingTiendaVentas } = useQuery({
        queryKey: ['sales', 'tienda-ventas', tiendaStartDate, tiendaEndDate, user?.branch_id],
        queryFn: async () => (await axios.get('/api/sales/tienda/ventas', {
                params: { 
                    start_date: tiendaStartDate, 
                    end_date: tiendaEndDate,
                    branch_id: user?.branch_id 
                }
            })).data,
        enabled: !!tiendaStartDate && !!tiendaEndDate,
    });

    // Summary query for the current active shift
    const { data: activeSummary } = useQuery({
        queryKey: ['shifts', 'summary', selectedShiftId || currentShiftStatus?.shift?.id],
        queryFn: async () => {
            const shiftId = selectedShiftId || currentShiftStatus?.shift?.id;
            if (!shiftId) return null;
            return (await axios.get(`/api/shifts/${shiftId}/summary`)).data;
        },
        enabled: !!currentShiftStatus?.shift?.id,
    });

    const { data: shiftsHistoryData = { data: [], total: 0, totalPages: 0 }, isLoading: isLoadingHistory } = useQuery({
        queryKey: ['shifts', 'history', historySearch, historyStartDate, historyEndDate, historyPage, historyLimit],
        queryFn: async () => (await axios.get('/api/shifts', {
            params: {
                search: historySearch,
                start_date: historyStartDate,
                end_date: historyEndDate,
                branch_id: user.branch_id,
                page: historyPage,
                limit: historyLimit
            }
        })).data,
        enabled: canViewShiftsHistory,
    });
    const shiftsHistory = shiftsHistoryData.data || [];

    const { data: sellers = [] } = useQuery({
        queryKey: ['sellers'],
        queryFn: async () => (await axios.get('/api/sellers', { params: { limit: 1000 } })).data?.data || []
    });

    const { data: posList = [] } = useQuery({
        queryKey: ['pos', user.branch_id],
        queryFn: async () => (await axios.get(`/api/pos?branch_id=${user.branch_id}`)).data,
    });

    // Filtrar por sucursal actual y solo vendedores activos
    const branchSellers = sellers.filter(s => s.branch_id == user.branch_id && s.status === 'activo');
    // Vendedores no asignados a ningún turno activo
    const availableSellers = branchSellers.filter(s => !s.assigned_shift_id);
    const branchPOS = posList.filter(p => p.branch_id == user.branch_id && p.status === 'activo');

    const { data: paymentMethods = [] } = useQuery({
        queryKey: ['catalogs', 'cat_017_forma_pago'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_017_forma_pago')).data,
    });

    // Mutations
    const openShiftMutation = useMutation({
        mutationFn: async (data) => (await axios.post('/api/shifts/open', data)).data,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
            setIsOpeningModalOpen(false);
            setSelectedSellers([]);
            setSelectedResponsibleId('');
            toast.success('Turno abierto correctamente');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al abrir turno')
    });

    const closeShiftMutation = useMutation({
        mutationFn: async ({ id, actualCash, openingBalance, closingBalance, expenses, incomes, remesas, puntos, tarjetas }) => (await axios.post(`/api/shifts/${id}/close`, { actual_cash: actualCash, opening_balance: openingBalance, closing_balance: closingBalance, expenses, incomes, remesas, puntos, tarjetas })).data,
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
            setShiftSummary(data.summary);
            setIsClosingModalOpen(false);
            setIsSummaryModalOpen(true);
            setExpenses([{ description: '', amount: '' }]); // Reset
            setIncomes([{ description: '', amount: '', payment_method: '01' }]); // Reset
            setRemesas([{ description: '', amount: '' }]); // Reset
            setPuntos([{ description: '', amount: '' }]); // Reset
            setTarjetas([{ description: '', amount: '' }]); // Reset
            toast.success('Turno finalizado correctamente');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al finalizar turno')
    });

    const arqueoMutation = useMutation({
        mutationFn: async ({ id, actualCash, openingBalance, closingBalance, expenses, incomes, remesas, puntos, tarjetas }) => (await axios.post(`/api/shifts/${id}/arqueo`, { actual_cash: actualCash, opening_balance: openingBalance, closing_balance: closingBalance, expenses, incomes, remesas, puntos, tarjetas })).data,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
            setIsClosingModalOpen(false);
            setExpenses([{ description: '', amount: '' }]); // Reset
            setIncomes([{ description: '', amount: '', payment_method: '01' }]); // Reset
            setRemesas([{ description: '', amount: '' }]); // Reset
            setPuntos([{ description: '', amount: '' }]); // Reset
            setTarjetas([{ description: '', amount: '' }]); // Reset
            toast.success('Arqueo guardado correctamente');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al guardar arqueo')
    });

    const updateSellersMutation = useMutation({
        mutationFn: async ({ id, seller_ids }) => (await axios.put(`/api/shifts/${id}/sellers`, { seller_ids })).data,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
            setIsEditSellersModalOpen(false);
            setEditingShiftSellers(null);
            setShiftSellersList([]);
            toast.success('Vendedores actualizados correctamente');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al actualizar vendedores')
    });

    const loadSummary = async (shiftId) => {
        if (!shiftId) return;
        setActualCashError(false);
        try {
            const { data } = await axios.get(`/api/shifts/${shiftId}/summary`);
            setShiftSummary(data);
            setArqueoOpeningBalance(data.opening_balance !== undefined && data.opening_balance !== null ? parseFloat(data.opening_balance).toString() : '0');
            if (data.arqueado) {
                setActualCash(data.actual !== undefined && data.actual !== null ? String(data.actual) : '0');
                setClosingBalance(data.closing_balance !== undefined && data.closing_balance !== null && parseFloat(data.closing_balance) !== 0 ? parseFloat(data.closing_balance).toString() : '');
                setExpenses(data.expenses?.length
                    ? data.expenses.map(e => ({ description: e.description, amount: e.amount ? e.amount.toString() : '' }))
                    : [{ description: '', amount: '' }]);
                setIncomes(data.incomes?.length
                    ? data.incomes.map(i => ({ description: i.description, amount: i.amount ? i.amount.toString() : '', payment_method: i.payment_method || '01' }))
                    : [{ description: '', amount: '', payment_method: '01' }]);
                setRemesas(data.remesas?.length
                    ? data.remesas.map(r => ({ description: r.description, amount: r.amount ? r.amount.toString() : '' }))
                    : [{ description: '', amount: '' }]);
                setPuntos(data.puntos?.length
                    ? data.puntos.map(p => ({ description: p.description, amount: p.amount ? p.amount.toString() : '' }))
                    : [{ description: '', amount: '' }]);
                setTarjetas(data.tarjetas?.length
                    ? data.tarjetas.map(t => ({
                        description: t.description || '',
                        amount: t.amount ? t.amount.toString() : ''
                    }))
                    : [{ description: '', amount: '' }]);
            } else {
                setActualCash('');
                setClosingBalance('');
                setExpenses([{ description: '', amount: '' }]);
                setIncomes([{ description: '', amount: '', payment_method: '01' }]);
                setRemesas([{ description: '', amount: '' }]);
                setPuntos([{ description: '', amount: '' }]);
                setTarjetas([{ description: '', amount: '' }]);
            }
        } catch (err) {
            toast.error('Error al cargar el resumen del turno');
            return;
        }
        setIsClosingModalOpen(true);
    };

    const handleRefreshSummary = async () => {
        const shiftId = shiftSummary?.id || selectedShiftId || currentShiftStatus?.shift?.id;
        if (!shiftId) return;
        setIsRefreshingSummary(true);
        try {
            const { data } = await axios.get(`/api/shifts/${shiftId}/summary`);
            setShiftSummary(data);
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
            toast.success('Totales de ventas actualizados');
        } catch (err) {
            toast.error('Error al actualizar los totales de ventas');
        } finally {
            setIsRefreshingSummary(false);
        }
    };

    const handleViewHistoryReport = async (shiftId) => {
        try {
            const res = await axios.get(`/api/shifts/${shiftId}/summary`);
            setShiftSummary(res.data);
            setIsSummaryModalOpen(true);
        } catch (err) {
            toast.error('Error al cargar el reporte del turno');
        }
    };

    const handleOpenShift = (e) => {
        e.preventDefault();
        const formData = new FormData(e.target);
        openShiftMutation.mutate({
            seller_id: formData.get('seller_id'),
            pos_id: formData.get('pos_id'),
            branch_id: user.branch_id || formData.get('branch_id'),
            opening_balance: parseFloat(openingBalance),
            assigned_sellers: selectedSellers
        });
    };

    const handleOpenEditSellers = async (shift) => {
        try {
            const { data } = await axios.get(`/api/shifts/${shift.id}/sellers`);
            setEditingShiftSellers(shift);
            setShiftSellersList(data);
            setIsEditSellersModalOpen(true);
        } catch (err) {
            toast.error('Error al cargar vendedores del turno');
        }
    };

    const handleSaveEditSellers = () => {
        if (!editingShiftSellers) return;
        const sellerIds = shiftSellersList.map(s => s.seller_id);
        updateSellersMutation.mutate({
            id: editingShiftSellers.id,
            seller_ids: sellerIds
        });
    };

    if (isLoadingStatus) return <div className="p-8 text-center text-slate-500 font-bold">Cargando gestión de caja...</div>;

    const currentShift = currentShiftStatus?.shift;
    const activeShifts = currentShiftStatus?.shifts || (currentShift ? [currentShift] : []);

    const cardSalesPos = shiftSummary
        ? (shiftSummary.card !== undefined
            ? parseFloat(shiftSummary.card || 0)
            : (shiftSummary.methods?.filter(m => m.code === '02' || m.code === '03').reduce((acc, m) => acc + (parseFloat(m.total) || 0), 0) || 0))
        : 0;
    const cashIncomesTotal = incomes
        .filter(i => !i.payment_method || i.payment_method === '01')
        .reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
    const totalExpensesPreview = expenses.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
    const totalRemesasPreview = remesas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
    const totalPuntosPreview = puntos.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
    const totalTarjetasPreview = tarjetas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0);
    const expectedCashPreview = shiftSummary
        ? Number((
            (parseFloat(arqueoOpeningBalance) || 0) +
            (parseFloat(shiftSummary.cash) || 0) +
            cardSalesPos +
            cashIncomesTotal -
            totalExpensesPreview -
            totalRemesasPreview -
            totalPuntosPreview -
            totalTarjetasPreview -
            (parseFloat(closingBalance) || 0)
        ).toFixed(2))
        : 0;
    const hasActualCashInput = actualCash !== '' && actualCash !== null && actualCash !== undefined;
    const differencePreview = hasActualCashInput ? Number((parseFloat(actualCash) - expectedCashPreview).toFixed(2)) : 0;
    const hasBreakdownEntries = (parseFloat(closingBalance) || 0) > 0
        || totalExpensesPreview > 0
        || totalRemesasPreview > 0
        || totalPuntosPreview > 0
        || totalTarjetasPreview > 0;
    const canAutoZeroActualCash = expectedCashPreview <= 0.01 && (hasBreakdownEntries || Math.abs(expectedCashPreview) <= 0.01);

    const handleSaveArqueo = async () => {
        let effectiveActualCash = actualCash;
        if (hasActualCashInput) {
            const parsed = parseFloat(actualCash);
            if (Number.isNaN(parsed) || parsed < 0) {
                setActualCashError(true);
                toast.error('Ingresa un monto válido (0 o mayor) en Efectivo Contado (Físico)');
                actualCashInputRef.current?.focus();
                return;
            }
        } else if (canAutoZeroActualCash) {
            effectiveActualCash = '0';
        } else {
            setActualCashError(true);
            toast.warning('Ingresa el Efectivo Contado (Físico) o usa "Sin efectivo (0)" / "= Esperado" para guardar el arqueo.');
            actualCashInputRef.current?.focus();
            return;
        }

        const numericActual = parseFloat(effectiveActualCash) || 0;
        const projectedDiff = Number((numericActual - expectedCashPreview).toFixed(2));
        if (
            (totalRemesasPreview > 0 || totalTarjetasPreview > 0 || totalExpensesPreview > 0 || totalPuntosPreview > 0) &&
            expectedCashPreview <= 1 &&
            numericActual >= 20 &&
            projectedDiff >= Math.max(20, (totalRemesasPreview + totalTarjetasPreview) * 0.5)
        ) {
            const okDoubleCheck = await confirm({
                title: 'Posible doble conteo de efectivo',
                message: `Ya descontaste remesas/tarjetas/gastos y el Efectivo Físico Esperado en caja es $${expectedCashPreview.toFixed(2)}. Si guardas $${numericActual.toFixed(2)} como efectivo físico restante, quedará un sobrante de +$${projectedDiff.toFixed(2)}. ¿Deseas guardar así de todas formas?`,
                confirmLabel: 'Sí, guardar así',
                variant: 'warning',
            });
            if (!okDoubleCheck) {
                actualCashInputRef.current?.focus();
                return;
            }
        }

        setActualCashError(false);
        arqueoMutation.mutate({
            id: shiftSummary?.id || selectedShiftId || activeShifts[0]?.id,
            actualCash: effectiveActualCash,
            openingBalance: parseFloat(arqueoOpeningBalance) || 0,
            closingBalance: parseFloat(closingBalance) || 0,
            expenses: expenses.filter(e => parseFloat(e.amount) > 0),
            incomes: incomes.filter(i => parseFloat(i.amount) > 0),
            remesas: remesas.filter(r => parseFloat(r.amount) > 0),
            puntos: puntos.filter(p => parseFloat(p.amount) > 0),
            tarjetas: tarjetas.filter(t => parseFloat(t.amount) > 0)
        });
    };

    return (
        <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-8 animate-in fade-in duration-700">
            {/* Header section */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-4xl font-black text-slate-900 tracking-tight flex items-center gap-3">
                        Corte de Caja
                        <span className="text-sm font-black uppercase px-3 py-1 bg-indigo-50 text-indigo-600 rounded-full border border-indigo-100">Administración</span>
                    </h1>
                    <p className="text-slate-500 font-medium mt-1">Gestión de turnos, arqueos y trazabilidad financiera.</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                    {canOpenCloseShift && (
                        <button 
                            onClick={() => setIsOpeningModalOpen(true)}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-4 rounded-2xl font-black uppercase text-xs tracking-[0.2em] shadow-xl shadow-indigo-200 transition-all active:scale-95 flex items-center gap-3 justify-center"
                        >
                            <Calculator size={18} />
                            Nueva Apertura
                        </button>
                    )}
                    {canSendSalesRrs && (
                        <button 
                            onClick={() => setIsTiendaVentasModalOpen(true)}
                            className="bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-600 px-6 py-4 rounded-2xl font-black uppercase text-xs tracking-[0.2em] shadow-sm transition-all active:scale-95 flex items-center gap-3 justify-center"
                        >
                            <CloudUpload size={18} />
                            Ventas Tienda
                        </button>
                    )}
                </div>
            </div>

            {!canOpenCloseShift && !canViewShiftsHistory && !canSendSalesRrs && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center text-amber-900">
                    <p className="font-bold text-sm">No tiene permisos asignados para abrir turnos ni consultar el historial.</p>
                    <p className="text-xs text-amber-700 mt-1">Solicite a un administrador habilitar los permisos de Corte de Caja en Configuración de Roles.</p>
                </div>
            )}

            {/* Active Shifts */}
            {canOpenCloseShift && activeShifts.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeShifts.map(shift => (
                <div key={shift.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-shadow p-5">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></div>
                            <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Turno Activo</span>
                        </div>
                        <span className="text-[10px] font-bold text-slate-500">{shift.pos_name || 'Sin terminal'}</span>
                            {shift.shift_number && <span className="text-[10px] font-black text-indigo-500">#{shift.shift_number}</span>}
                    </div>
                    <div className="grid grid-cols-2 gap-2 mb-3">
                        <div>
                            <span className="text-[9px] font-black uppercase text-slate-400">Vendedor Responsable</span>
                            <p className="text-xs font-bold text-slate-700 truncate">{shift.seller_name || 'Sin asignar'}</p>
                        </div>
                        <div className="text-right">
                            <span className="text-[9px] font-black uppercase text-slate-400">Fondo Inicial</span>
                            <p className="text-sm font-black text-slate-900"><Money value={shift.opening_balance} /></p>
                        </div>
                    </div>
                    <div className="text-xs font-bold text-slate-600 mb-2">
                        {formatDate(shift.start_time)}
                        {' — '}
                        {formatTime(shift.start_time)}
                    </div>
                    {activeSummary && activeShifts[0]?.id === shift.id && (
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 mb-3">
                            <div>
                                <span className="text-[9px] font-black uppercase text-slate-400">Ventas Totales</span>
                                <p className="text-sm font-black text-slate-900"><Money value={activeSummary.total_sales || 0} /></p>
                            </div>
                            <div className="text-right">
                                <span className="text-[9px] font-black uppercase text-slate-400">Efectivo en Caja</span>
                                <p className="text-sm font-black text-emerald-600">
                                    <Money value={(parseFloat(activeSummary.opening_balance) || 0) + (parseFloat(activeSummary.cash) || 0)} />
                                </p>
                            </div>
                        </div>
                    )}
                    <div className="flex items-center justify-between mb-3 pt-2 border-t border-slate-100">
                        <div>
                            <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest">Vendedores</span>
                            <button
                                onClick={() => handleOpenEditSellers(shift)}
                                className="flex items-center gap-1.5 text-[10px] font-bold text-indigo-500 hover:text-indigo-700 hover:bg-indigo-50 px-2 py-1 rounded-lg transition-all"
                            >
                                <Users size={12} />
                                {shift.seller_name ? `${shift.seller_name} y más` : 'Gestionar'}
                            </button>
                        </div>
                    </div>
                    <button 
                        onClick={async () => {
                            const ok = await confirm({
                                title: '¿Finalizar turno?',
                                message: 'Una vez finalizado el turno no podrá registrar más ventas en esta terminal. Recuerde que el arqueo se realiza desde el historial de turnos.',
                                confirmLabel: 'Sí, finalizar turno',
                                variant: 'info',
                            });
                            if (ok) closeShiftMutation.mutate({ id: shift.id });
                        }}
                        disabled={closeShiftMutation.isPending}
                        className="w-full bg-slate-900 hover:bg-black text-white py-3 rounded-xl font-black uppercase text-[10px] tracking-wider flex items-center justify-center gap-2 transition-all disabled:opacity-40"
                    >
                        {closeShiftMutation.isPending ? 'Finalizando...' : 'Finalizar Turno'}
                        <CheckCircle2 size={14} />
                    </button>
                </div>
                    ))}
                </div>
            )}
            {canOpenCloseShift && activeShifts.length === 0 && (
                <div className="bg-slate-50 rounded-[2.5rem] border-2 border-dashed border-slate-200 p-16 text-center">
                    <div className="w-20 h-20 bg-slate-100 rounded-[2rem] flex items-center justify-center text-slate-400 mx-auto mb-6">
                        <AlertCircle size={40} />
                    </div>
                    <h2 className="text-2xl font-black text-slate-400 tracking-tight">No hay turnos activos</h2>
                    <p className="text-slate-400 font-medium mt-2 max-w-md mx-auto">Debe abrir un turno para comenzar a registrar ventas en la terminal.</p>
                </div>
            )}

            {/* History Table */}
            {canViewShiftsHistory && (
            <div className="space-y-6">
                <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-3">
                        <History size={24} className="text-indigo-600" />
                        Historial de Turnos
                    </h3>
                    <div className="flex flex-col items-end gap-3">
                        <div className="flex gap-2">
                            <button 
                                onClick={() => setShowHistorySearch(!showHistorySearch)}
                                className={`p-3 rounded-2xl transition-all border ${showHistorySearch ? 'bg-indigo-50 border-indigo-200 text-indigo-600' : 'bg-white border-slate-100 text-slate-400 hover:text-indigo-600'}`}
                                title="Buscar por nombre o terminal"
                            >
                                <Search size={18} />
                            </button>
                            <button 
                                onClick={() => setShowHistoryDates(!showHistoryDates)}
                                className={`p-3 rounded-2xl transition-all border ${showHistoryDates ? 'bg-indigo-50 border-indigo-200 text-indigo-600' : 'bg-white border-slate-100 text-slate-400 hover:text-indigo-600'}`}
                                title="Filtrar por fecha"
                            >
                                <Calendar size={18} />
                            </button>
                        </div>

                        {/* Expandable Filter UI */}
                        <div className="flex flex-wrap gap-2 justify-end">
                            {showHistorySearch && (
                                <div className="animate-in fade-in slide-in-from-right-4 duration-300">
                                    <input 
                                        type="text"
                                        placeholder="Buscar cajero o terminal..."
                                        value={historySearch}
                                        onChange={(e) => { setHistorySearch(e.target.value); setHistoryPage(1); }}
                                        className="px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none w-64 shadow-sm"
                                    />
                                </div>
                            )}
                            {showHistoryDates && (
                                <div className="flex gap-2 animate-in fade-in slide-in-from-right-4 duration-300">
                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-xl shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 uppercase">Desde</span>
                                        <input 
                                            type="date"
                                            value={historyStartDate}
                                            onChange={(e) => { setHistoryStartDate(e.target.value); setHistoryPage(1); }}
                                            className="text-sm text-slate-600 border-none p-0 focus:ring-0 outline-none"
                                        />
                                    </div>
                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 rounded-xl shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 uppercase">Hasta</span>
                                        <input 
                                            type="date"
                                            value={historyEndDate}
                                            onChange={(e) => { setHistoryEndDate(e.target.value); setHistoryPage(1); }}
                                            className="text-sm text-slate-600 border-none p-0 focus:ring-0 outline-none"
                                        />
                                    </div>
                                    {(historyStartDate || historyEndDate) && (
                                        <button 
                                            onClick={() => { setHistoryStartDate(''); setHistoryEndDate(''); setHistoryPage(1); }}
                                            className="p-2.5 text-slate-400 hover:text-red-500 transition-colors"
                                            title="Limpiar fechas"
                                        >
                                            <AlertCircle size={18} />
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="bg-white rounded-[2rem] border border-slate-100 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="bg-slate-50/50 border-b border-slate-100">
                                    <th className="px-2 py-3 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest min-w-[125px]">Inicio / Fin</th>
                                    <th className="px-2 py-3 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest">Turno</th>
                                    <th className="px-2 py-3 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest min-w-[140px]">Responsable</th>
                                    <th className="px-2 py-3 text-left text-[10px] font-black uppercase text-slate-400 tracking-widest min-w-[105px]">POS</th>
                                    <th className="px-2 py-3 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Ventas</th>
                                    <th className="px-2 py-3 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Esperado</th>
                                    <th className="px-2 py-3 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Contado</th>
                                    <th className="px-2 py-3 text-right text-[10px] font-black uppercase text-slate-400 tracking-widest">Diferencia</th>
                                    <th className="px-2 py-3 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest">Arqueo</th>
                                    <th className="px-2 py-3 text-center text-[10px] font-black uppercase text-slate-400 tracking-widest sticky right-0 bg-slate-50/95">Acciones</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {shiftsHistory.length > 0 ? shiftsHistory.map((shift) => (
                                    <tr key={shift.id} className="hover:bg-slate-50 transition-colors group">
                                        <td className="px-2 py-3 min-w-[125px]">
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-xs font-black text-slate-900">{formatDate(shift.start_time)}</span>
                                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${shift.status === 'closed' ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-600'}`}>
                                                        {shift.status === 'closed' ? 'Finalizado' : 'Abierto'}
                                                    </span>
                                                </div>
                                                <span className="text-[9px] font-bold text-slate-400 tabular-nums">
                                                    {formatTime(shift.start_time)} - {shift.end_time ? formatTime(shift.end_time) : 'Abierto'}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-2 py-3 text-center">
                                            <span className="text-[11px] font-black text-indigo-600">#{shift.shift_number || '-'}</span>
                                        </td>
                                        <td className="px-2 py-3 min-w-[140px]">
                                            <div className="flex items-center gap-2">
                                                <div className="w-6 h-6 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-600 text-[9px] font-black">
                                                    {shift.seller_name?.charAt(0)}
                                                </div>
                                                <span className="text-xs font-bold text-slate-700 whitespace-nowrap">{shift.seller_name}</span>
                                            </div>
                                        </td>
                                        <td className="px-2 py-3 min-w-[105px]">
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">{shift.pos_name}</span>
                                                {Array.isArray(shift.complementarias_closeouts) && shift.complementarias_closeouts.length > 0 && (
                                                    <div className="flex flex-col gap-0.5">
                                                        {shift.complementarias_closeouts.map((cc, idx) => (
                                                            <span
                                                                key={cc.closeout_id || idx}
                                                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[9px] font-bold w-fit"
                                                                title={`Complementarias de Lectura Turno #${cc.numero_turno} (${formatDate(cc.fecha_turno)})${cc.seller_name ? ` — ${cc.seller_name}` : ''}`}
                                                            >
                                                                + Comp. Lectura #{cc.numero_turno} · {formatDate(cc.fecha_turno)} · <Money value={cc.total_monto} />
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-2 py-3 text-right tabular-nums">
                                            <div className="flex flex-col items-end">
                                                <span className="text-xs font-bold text-indigo-600"><Money value={shift.total_sales || 0} /></span>
                                            </div>
                                        </td>
                                        <td className="px-2 py-3 text-right tabular-nums">
                                            <span className="text-xs font-bold text-slate-700"><Money value={shift.expected_cash || 0} /></span>
                                        </td>
                                        <td className="px-2 py-3 text-right tabular-nums">
                                            <span className="text-xs font-bold text-slate-700">
                                                {shift.arqueado ? <Money value={shift.actual_cash || 0} /> : <span className="text-slate-400">—</span>}
                                            </span>
                                        </td>
                                        <td className="px-2 py-3 text-right tabular-nums">
                                            {shift.arqueado ? (() => {
                                                const shiftDiff = shift.difference !== undefined && shift.difference !== null
                                                    ? parseFloat(shift.difference)
                                                    : parseFloat((shift.actual_cash || 0) - (shift.expected_cash || 0));
                                                return (
                                                    <span className={`text-xs font-black flex items-center justify-end gap-1 ${shiftDiff >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                                        <Money value={shiftDiff} />
                                                        {shiftDiff >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                                                    </span>
                                                );
                                            })() : (
                                                <span className="text-xs font-bold text-slate-400">—</span>
                                            )}
                                        </td>
                                        <td className="px-2 py-3 text-center">
                                            {shift.arqueado ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-100 text-emerald-700 font-bold text-[9px] rounded-lg"><CheckCircle2 size={10} /> Realizado</span>
                                            ) : canProcessShiftsArqueo ? (
                                                <button
                                                    type="button"
                                                    onClick={() => { setSelectedShiftId(shift.id); loadSummary(shift.id); }}
                                                    title={shift.status === 'closed' ? 'Turno finalizado — clic para realizar arqueo' : 'Turno abierto — clic para realizar arqueo'}
                                                    className="inline-flex items-center gap-1 px-2 py-1 bg-amber-100 hover:bg-amber-200/80 text-amber-700 font-bold text-[9px] rounded-lg cursor-pointer transition-colors"
                                                >
                                                    <Clock size={10} /> Arqueo Pendiente
                                                </button>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 px-2 py-1 bg-amber-100 text-amber-700 font-bold text-[9px] rounded-lg"><Clock size={10} /> Pendiente</span>
                                            )}
                                        </td>
                                        <td className="px-2 py-3 text-center sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.12)]">
                                            <div className="flex items-center justify-center gap-1">
                                                {canProcessShiftsArqueo && (
                                                    <button 
                                                        title="Realizar Arqueo"
                                                        onClick={() => { setSelectedShiftId(shift.id); loadSummary(shift.id); }}
                                                        className="p-2.5 bg-slate-100 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                                                    >
                                                        <Calculator size={16} />
                                                    </button>
                                                )}
                                                <button 
                                                    title="Ver Arqueo / Reporte"
                                                    onClick={() => handleViewHistoryReport(shift.id)}
                                                    className="p-2.5 bg-slate-100 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all"
                                                >
                                                    <Printer size={16} />
                                                </button>
                                                {canEditShift && (
                                                    <button 
                                                        title="Editar / Eliminar Turno"
                                                        onClick={() => { 
                                                            setEditingShift(shift); 
                                                            setEditForm({ 
                                                                seller_id: shift.seller_id || '', 
                                                                pos_id: shift.pos_id || '', 
                                                                opening_balance: shift.opening_balance?.toString() || '', 
                                                                closing_balance: shift.closing_balance?.toString() || '', 
                                                                shift_number: shift.shift_number?.toString() || '' 
                                                            }); 
                                                            setIsEditShiftModalOpen(true); 
                                                        }}
                                                        className="p-2.5 bg-slate-100 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition-all"
                                                    >
                                                        <Pencil size={16} />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan="9" className="px-8 py-12 text-center text-slate-400 font-medium italic">No hay historial de turnos disponible.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <Pagination
                        currentPage={historyPage}
                        totalPages={shiftsHistoryData.totalPages}
                        totalItems={shiftsHistoryData.total}
                        itemsOnPage={shiftsHistory.length}
                        onPageChange={(p) => setHistoryPage(p)}
                        limit={historyLimit}
                        onLimitChange={(l) => { setHistoryLimit(l); setHistoryPage(1); }}
                        isLoading={isLoadingHistory}
                    />
                </div>
            </div>
            )}

            {/* Modal: Apertura de Caja */}
            <Modal
                isOpen={isOpeningModalOpen}
                onClose={() => { setIsOpeningModalOpen(false); setSelectedSellers([]); setSelectedResponsibleId(''); }}
                title="Apertura de Turno"
                maxWidth="max-w-md"
            >
                <form onSubmit={handleOpenShift} className="space-y-6 pt-4">
                    <div className="space-y-4">
                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-2 px-1">Vendedor Responsable</label>
                            <select name="seller_id" required className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-400 transition-all"
                                value={selectedResponsibleId}
                                onChange={(e) => {
                                    setSelectedResponsibleId(e.target.value);
                                    // Limpiar seleccionados si ya no son elegibles
                                    setSelectedSellers(prev => prev.filter(id => id !== Number(e.target.value)));
                                }}
                            >
                                <option value="">Seleccione vendedor</option>
                                {availableSellers.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                            </select>
                        </div>
                        {selectedResponsibleId && (
                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-2 px-1">Vendedores Adicionales</label>
                            <div className="max-h-40 overflow-y-auto space-y-0.5 px-1 custom-scrollbar border border-slate-100 rounded-2xl p-2 bg-slate-50/50">
                                {availableSellers.filter(s => s.id != selectedResponsibleId).length > 0 ? availableSellers
                                    .filter(s => s.id != selectedResponsibleId)
                                    .map(s => (
                                        <label key={s.id} className={`flex items-center gap-3 p-2 rounded-xl transition-colors cursor-pointer ${selectedSellers.includes(s.id) ? 'bg-indigo-50' : 'hover:bg-slate-100'}`}>
                                            <input 
                                                type="checkbox" 
                                                checked={selectedSellers.includes(s.id)}
                                                onChange={(e) => {
                                                    if (e.target.checked) {
                                                        setSelectedSellers([...selectedSellers, s.id]);
                                                    } else {
                                                        setSelectedSellers(selectedSellers.filter(id => id !== s.id));
                                                    }
                                                }}
                                                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span className="text-xs font-bold text-slate-700">{s.nombre}</span>
                                        </label>
                                    )) : (
                                    <p className="text-[10px] text-slate-400 italic text-center py-3">No hay otros vendedores disponibles en esta sucursal</p>
                                )}
                            </div>
                        </div>
                        )}
                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-2 px-1">Punto de Venta (Terminal)</label>
                            <select name="pos_id" required className="w-full px-4 py-3 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-400 transition-all">
                                <option value="">Seleccione terminal</option>
                                {branchPOS.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-2 px-1">Fondo Inicial (Efectivo)</label>
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-black text-slate-400">$</span>
                                <input 
                                    type="number"
                                    step="0.01"
                                    value={openingBalance}
                                    onChange={(e) => setOpeningBalance(e.target.value)}
                                    className="w-full pl-10 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl text-xl font-black outline-none focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-400 transition-all"
                                    required
                                />
                            </div>
                        </div>
                    </div>
                    <div className="flex gap-3 pt-4">
                        <button type="button" onClick={() => setIsOpeningModalOpen(false)} className="flex-1 py-4 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-slate-600 transition-colors">Cancelar</button>
                        <button 
                            type="submit" 
                            disabled={openShiftMutation.isPending}
                            className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-black uppercase text-xs tracking-widest flex items-center justify-center gap-2"
                        >
                            {openShiftMutation.isPending ? 'Abriendo...' : 'Abrir Turno'}
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Modal: Editar Vendedores del Turno */}
            <Modal
                isOpen={isEditSellersModalOpen}
                onClose={() => { setIsEditSellersModalOpen(false); setEditingShiftSellers(null); setShiftSellersList([]); }}
                title={`Vendedores — Turno #${editingShiftSellers?.shift_number || ''}`}
                maxWidth="max-w-md"
            >
                {editingShiftSellers && (
                    <div className="space-y-6 pt-4">
                        <p className="text-xs font-bold text-slate-500 px-1">
                            Responsable: <span className="text-indigo-600">{editingShiftSellers.seller_name}</span>
                        </p>
                        <div>
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-2 px-1">Vendedores Asignados</label>
                            <div className="max-h-60 overflow-y-auto space-y-0.5 px-1 custom-scrollbar border border-slate-100 rounded-2xl p-2 bg-slate-50/50">
                                {branchSellers.filter(s => s.id != editingShiftSellers.seller_id && (!s.assigned_shift_id || s.assigned_shift_id === editingShiftSellers.id)).length > 0 ? branchSellers
                                    .filter(s => s.id != editingShiftSellers.seller_id && (!s.assigned_shift_id || s.assigned_shift_id === editingShiftSellers.id))
                                    .map(s => {
                                        const isAssigned = shiftSellersList.some(sl => sl.seller_id === s.id);
                                        return (
                                            <label key={s.id} className={`flex items-center gap-3 p-2 rounded-xl transition-colors cursor-pointer ${isAssigned ? 'bg-indigo-50' : 'hover:bg-slate-100'}`}>
                                                <input 
                                                    type="checkbox" 
                                                    checked={isAssigned}
                                                    onChange={(e) => {
                                                        if (e.target.checked) {
                                                            setShiftSellersList([...shiftSellersList, {
                                                                seller_id: s.id,
                                                                seller_name: s.nombre
                                                            }]);
                                                        } else {
                                                            setShiftSellersList(shiftSellersList.filter(sl => sl.seller_id !== s.id));
                                                        }
                                                    }}
                                                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                />
                                                <span className="text-xs font-bold text-slate-700">{s.nombre}</span>
                                            </label>
                                        );
                                    }) : (
                                    <p className="text-[10px] text-slate-400 italic text-center py-3">No hay otros vendedores disponibles en esta sucursal</p>
                                )}
                            </div>
                        </div>
                        <div className="flex gap-3 pt-2">
                            <button 
                                type="button" 
                                onClick={() => { setIsEditSellersModalOpen(false); setEditingShiftSellers(null); setShiftSellersList([]); }} 
                                className="flex-1 py-4 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-slate-600 transition-colors"
                            >
                                Cancelar
                            </button>
                            <button 
                                onClick={handleSaveEditSellers}
                                disabled={updateSellersMutation.isPending}
                                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-black uppercase text-xs tracking-widest flex items-center justify-center gap-2 disabled:opacity-30"
                            >
                                {updateSellersMutation.isPending ? 'Guardando...' : 'Guardar'}
                            </button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal: Arqueo de Caja (Cierre) */}
            <Modal
                isOpen={isClosingModalOpen}
                onClose={() => setIsClosingModalOpen(false)}
                title="Realizar Arqueo de Caja"
                maxWidth="max-w-6xl"
            >
                {shiftSummary && (
                    <div className="flex flex-col gap-6 py-2">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                            {/* Resumen de Valores Esperados */}
                            <div className="lg:col-span-5 bg-slate-50 p-6 rounded-[2rem] border border-slate-100 space-y-6 flex flex-col justify-between">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-4">
                                        <h4 className="text-[10px] font-black uppercase text-indigo-600 tracking-widest">Desglose Detallado de Ventas</h4>
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setIsCategoryModalOpen(true)}
                                                title="Ver venta por categoría de producto"
                                                className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                                            >
                                                <Layers size={13} className="text-indigo-500" />
                                                Categorías
                                            </button>
                                            <button
                                                onClick={handleRefreshSummary}
                                                disabled={isRefreshingSummary}
                                                title="Actualizar totales de ventas"
                                                className="p-2 bg-white border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                                            >
                                                <RefreshCw size={14} className={isRefreshingSummary ? 'animate-spin' : ''} />
                                            </button>
                                        </div>
                                    </div>
                                    <div className="space-y-3">
                                        {/* Fondos de Caja (Inicial y Final en una sola fila compacta) */}
                                        <div className="grid grid-cols-2 gap-2.5 pb-2 border-b border-slate-200/80">
                                            <div>
                                                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1">
                                                    Fondo Inicial
                                                </label>
                                                <div className="relative">
                                                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-black text-slate-400">+$</span>
                                                    <MoneyInput
                                                        value={arqueoOpeningBalance}
                                                        onChange={(e) => setArqueoOpeningBalance(e.target.value)}
                                                        className="w-full pl-7 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-right text-sm font-black text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all tabular-nums"
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>

                                            <div>
                                                <div className="flex items-center justify-between gap-1 mb-1">
                                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider truncate">
                                                        Fondo Final
                                                    </label>
                                                    {(parseFloat(arqueoOpeningBalance) || 0) > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setClosingBalance(arqueoOpeningBalance)}
                                                            title="Usar el mismo monto del fondo inicial"
                                                            className="text-[9px] font-black uppercase tracking-tight text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-1.5 py-0.5 rounded-md transition-colors shrink-0"
                                                        >
                                                            = Inicial
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="relative">
                                                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-black text-rose-400">-$</span>
                                                    <MoneyInput
                                                        value={closingBalance}
                                                        onChange={(e) => setClosingBalance(e.target.value)}
                                                        className="w-full pl-7 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-right text-sm font-black text-rose-600 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all tabular-nums"
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                        
                                        {/* Detalle Dinámico de Métodos (No efectivo) */}
                                        {shiftSummary.methods?.filter(method => method.code !== '01').map(method => (
                                            <div key={method.code} className="flex justify-between items-center text-sm font-bold text-slate-400 italic">
                                                <span>{method.name}</span>
                                                <span className="text-indigo-400">
                                                    +<Money value={method.total || 0} />
                                                </span>
                                            </div>
                                        ))}

                                        {/* Sección de Otros Ingresos (Resumen) */}
                                        {incomes.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0) > 0 && (
                                            <div className="flex justify-between items-center text-sm font-bold text-emerald-600 italic pt-2 border-t border-slate-200">
                                                <span>Otros Ingresos</span>
                                                <span>+<Money value={incomes.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0)} /></span>
                                            </div>
                                        )}
                                        
                                        {/* Sección de Gastos (Resumen) */}
                                        {expenses.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0) > 0 && (
                                            <div className="flex justify-between items-center text-sm font-bold text-rose-500 italic">
                                                <span>Total Gastos</span>
                                                <span>-<Money value={expenses.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0)} /></span>
                                            </div>
                                        )}

                                        {/* Sección de Remesas (Resumen) */}
                                        {remesas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0) > 0 && (
                                            <div className="flex justify-between items-center text-sm font-bold text-amber-600 italic">
                                                <span>Total Remesas</span>
                                                <span>-<Money value={remesas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0)} /></span>
                                            </div>
                                        )}

                                        {/* Sección de Puntos (Resumen) */}
                                        {puntos.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0) > 0 && (
                                            <div className="flex justify-between items-center text-sm font-bold text-violet-600 italic">
                                                <span>Total Puntos</span>
                                                <span>-<Money value={puntos.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0)} /></span>
                                            </div>
                                        )}

                                        {/* Sección de Tarjetas (Resumen) */}
                                        {tarjetas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0) > 0 && (
                                            <div className="flex justify-between items-center text-sm font-bold text-blue-600 italic pt-2 border-t border-slate-200">
                                                <span>Tarjetas Ingresadas</span>
                                                <span>-<Money value={tarjetas.reduce((acc, e) => acc + (parseFloat(e.amount) || 0), 0)} /></span>
                                            </div>
                                        )}

                                        {/* Venta de Contado (Última línea) */}
                                        {shiftSummary.methods?.filter(method => method.code === '01').map(method => (
                                            <div key={method.code} className="flex justify-between items-center text-sm font-bold text-slate-500 italic pt-2 border-t border-slate-200/80">
                                                <span>Venta de Contado</span>
                                                <span className="text-emerald-500">
                                                    +<Money value={method.total || 0} />
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="h-px bg-slate-200 my-4"></div>
                                <div className="flex justify-between items-center bg-white p-5 rounded-2xl border border-slate-100 shadow-sm">
                                    <div className="flex flex-col">
                                        <span className="text-xs font-black uppercase text-slate-900 tracking-widest">Efectivo Físico Esperado</span>
                                        <span className="text-[10px] text-slate-400 font-bold italic">(Fondo Inicial + Ventas Contado + Ingresos - Gastos - Remesas - Puntos - Tarjetas - Fondo Final)</span>
                                    </div>
                                    <span className="text-3xl font-black text-emerald-600">
                                        <Money value={expectedCashPreview} />
                                    </span>
                                </div>
                            </div>

                            {/* Formularios de Ajuste - Tabs */}
                            <div className="lg:col-span-7 space-y-4 min-w-0">
                                {/* Tab Bar */}
                                <div className="flex gap-1 bg-slate-100 p-1.5 rounded-2xl overflow-x-auto no-scrollbar">
                                    {[
                                        { key: 'incomes', label: 'Ingresos', color: 'emerald', total: incomes.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0) },
                                        { key: 'tarjetas', label: 'Tarjetas', color: 'blue', total: tarjetas.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0) },
                                        { key: 'remesas', label: 'Remesas', color: 'amber', total: remesas.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0) },
                                        { key: 'puntos', label: 'Puntos', color: 'violet', total: puntos.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0) },
                                        { key: 'expenses', label: 'Gastos', color: 'rose', total: expenses.reduce((a, e) => a + (parseFloat(e.amount) || 0), 0) },
                                    ].map(tab => (
                                        <button key={tab.key} onClick={() => setArqueoActiveTab(tab.key)}
                                            className={`flex-1 min-w-[65px] py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap text-center ${arqueoActiveTab === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                                            <span>{tab.label}</span>
                                            {tab.total > 0 && <span className="ml-1 tabular-nums text-slate-500 font-bold">(<Money value={tab.total} />)</span>}
                                        </button>
                                    ))}
                                </div>

                                {/* Tab Content: Ingresos */}
                                {arqueoActiveTab === 'incomes' && (
                                    <div className="bg-white p-5 rounded-[2rem] border border-slate-100 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h5 className="text-[10px] font-black uppercase text-emerald-500 tracking-widest">Otros Ingresos</h5>
                                            <button onClick={() => setIncomes([...incomes, { description: '', amount: '', payment_method: '01' }])}
                                                className="text-[10px] font-black text-emerald-600 hover:text-emerald-700 uppercase">+ Agregar</button>
                                        </div>
                                        <div className="space-y-2 max-h-48 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                                            {incomes.map((inc, idx) => (
                                                <div key={idx} className="flex gap-2 items-center w-full min-w-0">
                                                    <input className="flex-[2] min-w-0 px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-emerald-300 uppercase"
                                                        placeholder="MOTIVO" value={inc.description}
                                                        onChange={(e) => { const n = [...incomes]; n[idx].description = e.target.value.toUpperCase(); setIncomes(n); }} />
                                                    <select className="flex-1 min-w-0 px-2 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none"
                                                        value={inc.payment_method}
                                                        onChange={(e) => { const n = [...incomes]; n[idx].payment_method = e.target.value; setIncomes(n); }}>
                                                        {paymentMethods.map(m => <option key={m.code} value={m.code}>{m.description}</option>)}
                                                    </select>
                                                    <MoneyInput className="w-24 px-2.5 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-emerald-300 text-right shrink-0"
                                                        placeholder="0.00" value={inc.amount}
                                                        onChange={(e) => { const n = [...incomes]; n[idx].amount = e.target.value; setIncomes(n); }} />
                                                    <button onClick={() => {
                                                        if (incomes.length > 1) {
                                                             setIncomes(incomes.filter((_, i) => i !== idx));
                                                        } else {
                                                            const n = [...incomes];
                                                            n[idx] = { description: '', amount: '', payment_method: '01' };
                                                            setIncomes(n);
                                                        }
                                                    }} className="p-1.5 text-rose-300 hover:text-rose-500 shrink-0"><Trash2 size={14} /></button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Tab Content: Tarjetas */}
                                {arqueoActiveTab === 'tarjetas' && (
                                    <div className="bg-white p-5 rounded-[2rem] border border-slate-100 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between">
                                            <div>
                                                <h5 className="text-[10px] font-black uppercase text-blue-600 tracking-widest">Comprobantes de Tarjetas (Vouchers)</h5>
                                                <p className="text-[10px] text-slate-400 font-medium">Vouchers y lotes cobrados con terminal POS</p>
                                            </div>
                                            <button 
                                                type="button"
                                                onClick={() => setTarjetas([...tarjetas, { description: '', amount: '' }])}
                                                className="text-[10px] font-black text-blue-600 hover:text-blue-700 uppercase"
                                            >
                                                + Agregar
                                            </button>
                                        </div>
                                        <div className="space-y-2 max-h-48 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                                            {tarjetas.map((tar, idx) => (
                                                <div key={idx} className="flex gap-2 items-center w-full min-w-0">
                                                    <span className="w-4 text-[10px] font-black text-blue-600 text-center shrink-0">#{idx + 1}</span>
                                                    <input 
                                                        className="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-blue-300 uppercase"
                                                        placeholder="DESCRIPCIÓN" 
                                                        value={tar.description}
                                                        onChange={(e) => { const n = [...tarjetas]; n[idx].description = e.target.value.toUpperCase(); setTarjetas(n); }} 
                                                    />
                                                    <MoneyInput 
                                                        className="w-24 px-2.5 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-blue-300 text-right shrink-0"
                                                        placeholder="0.00" 
                                                        value={tar.amount}
                                                        onChange={(e) => { const n = [...tarjetas]; n[idx].amount = e.target.value; setTarjetas(n); }} 
                                                    />
                                                    <button 
                                                        type="button"
                                                        onClick={() => {
                                                            if (tarjetas.length > 1) {
                                                                setTarjetas(tarjetas.filter((_, i) => i !== idx));
                                                            } else {
                                                                setTarjetas([{ description: '', amount: '' }]);
                                                            }
                                                        }} 
                                                        className="p-1.5 text-rose-300 hover:text-rose-500 shrink-0"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Tab Content: Remesas */}
                                {arqueoActiveTab === 'remesas' && (
                                    <div className="bg-white p-5 rounded-[2rem] border border-slate-100 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h5 className="text-[10px] font-black uppercase text-amber-500 tracking-widest">Remesas / Entregas</h5>
                                            <button onClick={() => setRemesas([...remesas, { description: '', amount: '' }])}
                                                className="text-[10px] font-black text-amber-600 hover:text-amber-700 uppercase">+ Agregar</button>
                                        </div>
                                        <div className="space-y-2 max-h-48 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                                            {remesas.map((rem, idx) => (
                                                <div key={idx} className="flex gap-2 items-center w-full min-w-0">
                                                    <span className="w-4 text-[10px] font-black text-amber-600 text-center shrink-0">#{idx + 1}</span>
                                                    <input className="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-amber-300 uppercase"
                                                        placeholder="DESCRIPCIÓN" value={rem.description}
                                                        onChange={(e) => { const n = [...remesas]; n[idx].description = e.target.value.toUpperCase(); setRemesas(n); }} />
                                                    <MoneyInput className="w-24 px-2.5 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-amber-300 text-right shrink-0"
                                                        placeholder="0.00" value={rem.amount}
                                                        onChange={(e) => { const n = [...remesas]; n[idx].amount = e.target.value; setRemesas(n); }} />
                                                    <button onClick={() => {
                                                        if (remesas.length > 1) {
                                                            setRemesas(remesas.filter((_, i) => i !== idx));
                                                        } else {
                                                            const n = [...remesas];
                                                            n[idx] = { description: '', amount: '' };
                                                            setRemesas(n);
                                                        }
                                                    }} className="p-1.5 text-rose-300 hover:text-rose-500 shrink-0"><Trash2 size={14} /></button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Tab Content: Puntos */}
                                {arqueoActiveTab === 'puntos' && (
                                    <div className="bg-white p-5 rounded-[2rem] border border-slate-100 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h5 className="text-[10px] font-black uppercase text-violet-500 tracking-widest">Canje de Puntos</h5>
                                            <button onClick={() => setPuntos([...puntos, { description: '', amount: '' }])}
                                                className="text-[10px] font-black text-violet-600 hover:text-violet-700 uppercase">+ Agregar</button>
                                        </div>
                                        <div className="space-y-2 max-h-48 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                                            {puntos.map((pto, idx) => (
                                                <div key={idx} className="flex gap-2 items-center w-full min-w-0">
                                                    <input className="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-violet-300 uppercase"
                                                        placeholder="DESCRIPCIÓN" value={pto.description}
                                                        onChange={(e) => { const n = [...puntos]; n[idx].description = e.target.value.toUpperCase(); setPuntos(n); }} />
                                                    <MoneyInput className="w-24 px-2.5 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-violet-300 text-right shrink-0"
                                                        placeholder="0.00" value={pto.amount}
                                                        onChange={(e) => { const n = [...puntos]; n[idx].amount = e.target.value; setPuntos(n); }} />
                                                    <button onClick={() => {
                                                        if (puntos.length > 1) {
                                                            setPuntos(puntos.filter((_, i) => i !== idx));
                                                        } else {
                                                            const n = [...puntos];
                                                            n[idx] = { description: '', amount: '' };
                                                            setPuntos(n);
                                                        }
                                                    }} className="p-1.5 text-rose-300 hover:text-rose-500 shrink-0"><Trash2 size={14} /></button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Tab Content: Gastos */}
                                {arqueoActiveTab === 'expenses' && (
                                    <div className="bg-white p-5 rounded-[2rem] border border-slate-100 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h5 className="text-[10px] font-black uppercase text-rose-500 tracking-widest">Gastos Caja Chica</h5>
                                            <button onClick={() => setExpenses([...expenses, { description: '', amount: '' }])}
                                                className="text-[10px] font-black text-rose-600 hover:text-rose-700 uppercase">+ Agregar</button>
                                        </div>
                                        <div className="space-y-2 max-h-48 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                                            {expenses.map((exp, idx) => (
                                                <div key={idx} className="flex gap-2 items-center w-full min-w-0">
                                                    <input className="flex-1 min-w-0 px-3 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-rose-300 uppercase"
                                                        placeholder="DESCRIPCIÓN" value={exp.description}
                                                        onChange={(e) => { const n = [...expenses]; n[idx].description = e.target.value.toUpperCase(); setExpenses(n); }} />
                                                    <MoneyInput className="w-24 px-2.5 py-2 bg-slate-50 border border-slate-100 rounded-xl text-[10px] font-bold outline-none focus:border-rose-300 text-right shrink-0"
                                                        placeholder="0.00" value={exp.amount}
                                                        onChange={(e) => { const n = [...expenses]; n[idx].amount = e.target.value; setExpenses(n); }} />
                                                    <button onClick={() => {
                                                        if (expenses.length > 1) {
                                                            setExpenses(expenses.filter((_, i) => i !== idx));
                                                        } else {
                                                            const n = [...expenses];
                                                            n[idx] = { description: '', amount: '' };
                                                            setExpenses(n);
                                                        }
                                                    }} className="p-1.5 text-rose-300 hover:text-rose-500 shrink-0"><Trash2 size={14} /></button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Entrada de Efectivo Contado */}
                                <div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
                                        <div>
                                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block">Efectivo Físico Restante en Caja</label>
                                            <span className="text-[9px] font-medium text-slate-400">Solo efectivo que queda en caja después de remesas, tarjetas, puntos, gastos y fondo final</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => { setActualCash('0'); setActualCashError(false); }}
                                                className="text-[9px] font-black uppercase tracking-tight text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded-md transition-colors"
                                            >
                                                Sin efectivo (0)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => { setActualCash(Math.max(0, expectedCashPreview).toFixed(2)); setActualCashError(false); }}
                                                className="text-[9px] font-black uppercase tracking-tight text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-md transition-colors"
                                            >
                                                = Esperado
                                            </button>
                                        </div>
                                    </div>
                                    <div className="relative">
                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-black text-slate-300">$</span>
                                        <MoneyInput 
                                            ref={actualCashInputRef}
                                            value={actualCash}
                                            onChange={(e) => { setActualCash(e.target.value); setActualCashError(false); }}
                                            className={`w-full pl-12 pr-4 py-6 bg-slate-50 border rounded-3xl text-4xl font-black outline-none transition-all tabular-nums ${actualCashError ? 'border-amber-400 ring-4 ring-amber-500/10' : 'border-slate-100 focus:ring-8 focus:ring-emerald-500/5 focus:border-emerald-400'}`}
                                            placeholder="0.00"
                                        />
                                    </div>
                                    {!hasActualCashInput && (
                                        <p className="mt-1.5 px-1 text-[10px] font-semibold text-amber-600">
                                            {canAutoZeroActualCash
                                                ? 'El efectivo esperado ya es 0 o menor; puedes guardar directamente (se registrará 0 en efectivo físico) o digitar un monto.'
                                                : 'Digita el efectivo físico contado en caja o usa «Sin efectivo (0)» / «= Esperado».'}
                                        </p>
                                    )}
                                    
                                    {hasActualCashInput && (
                                        <div className={`mt-4 p-4 rounded-2xl flex justify-between items-center ${differencePreview >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                                            <span className="text-[10px] font-black uppercase tracking-widest">Diferencia</span>
                                            <span className="text-xl font-black tabular-nums">
                                                <Money value={differencePreview} />
                                            </span>
                                        </div>
                                    )}
                                </div>

                                <button 
                                    type="button"
                                    onClick={handleSaveArqueo}
                                    disabled={arqueoMutation.isPending}
                                    className="w-full bg-slate-900 hover:bg-black text-white py-6 rounded-3xl font-black uppercase text-xs tracking-[0.2em] shadow-xl disabled:opacity-30 transition-all flex items-center justify-center gap-3"
                                >
                                    {arqueoMutation.isPending ? 'Guardando...' : 'Guardar Arqueo'}
                                    <CheckCircle2 size={18} />
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal: Resumen Final (Corte X) */}
            <Modal
                isOpen={isSummaryModalOpen}
                onClose={() => setIsSummaryModalOpen(false)}
                title={shiftSummary?.status === 'active' ? "Resumen de Turno en Curso" : "Reporte de Arqueo (Corte X)"}
                maxWidth="max-w-lg"
            >
                {shiftSummary && (
                    <div className="text-center py-6 space-y-6">
                        <div className="flex flex-col items-center gap-4">
                            <div className={`w-20 h-20 ${shiftSummary.status === 'active' ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-50 text-emerald-600'} rounded-[2.5rem] flex items-center justify-center shadow-sm`}>
                                {shiftSummary.status === 'active' ? <Clock size={40} /> : <CheckCircle2 size={40} />}
                            </div>
                            <div>
                                <h4 className="text-2xl font-black text-slate-900 tracking-tight">
                                    {shiftSummary.status === 'active' ? 'Turno en Curso' : 'Turno Cerrado'}
                                </h4>
                                <p className="text-slate-500 font-medium font-mono text-[10px] uppercase tracking-widest mt-1">Turno: #{shiftSummary.shift_number || shiftSummary.id}</p>
                            </div>
                        </div>

                        <div id="arqueo-print-area" className="bg-slate-50 rounded-[2.5rem] p-8 border border-slate-100 space-y-6">
                            {/* Bloque de Fondos (Inicial y Final) */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm text-left">
                                    <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fondo Inicial</span>
                                    <span className="text-base font-black text-slate-700"><Money value={shiftSummary.opening_balance || 0} /></span>
                                </div>
                                <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm text-left">
                                    <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fondo Final (En Caja)</span>
                                    <span className="text-base font-black text-slate-700"><Money value={shiftSummary.closing_balance || 0} /></span>
                                </div>
                            </div>

                            {/* Bloque de Totales de Arqueo */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-left">
                                    <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest block mb-1">Esperado en Caja</span>
                                    <span className="text-lg font-black text-slate-900"><Money value={shiftSummary.expected || 0} /></span>
                                </div>
                                <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm text-left border-l-4 border-l-indigo-500">
                                    <span className="text-[8px] font-black uppercase text-slate-400 tracking-widest block mb-1">Contado Físico</span>
                                    <span className="text-lg font-black text-slate-900"><Money value={shiftSummary.actual || 0} /></span>
                                </div>
                            </div>

                            {/* Diferencia Destacada */}
                            <div className={`p-4 rounded-2xl flex justify-between items-center ${parseFloat(shiftSummary.difference) >= 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-rose-50 text-rose-700 border border-rose-100'}`}>
                                <span className="text-xs font-black uppercase tracking-[0.2em]">Diferencia</span>
                                <span className="text-2xl font-black tabular-nums">
                                    {parseFloat(shiftSummary.difference) > 0 ? '+' : ''}<Money value={shiftSummary.difference || 0} />
                                </span>
                            </div>

                            <div className="h-px bg-slate-200"></div>

                            {/* Desglose de Ventas por Método */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between px-1">
                                    <h5 className="text-[10px] font-black uppercase text-slate-400 tracking-widest text-left">Ventas por Método</h5>
                                    <button
                                        type="button"
                                        onClick={() => setIsCategoryModalOpen(true)}
                                        className="text-[10px] font-black uppercase tracking-wider text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-colors"
                                    >
                                        <Layers size={12} />
                                        Ver por Categoría
                                    </button>
                                </div>
                                <div className="space-y-2">
                                    {shiftSummary.methods?.map(m => (
                                        <div key={m.code} className="flex justify-between items-center text-sm font-bold">
                                            <span className="text-slate-500 italic">{m.name}</span>
                                            <span className="text-slate-900"><Money value={m.total || 0} /></span>
                                        </div>
                                    ))}
                                    {(!shiftSummary.methods || shiftSummary.methods.length === 0) && <p className="text-[10px] text-slate-300 italic">No se registraron ventas</p>}
                                </div>
                            </div>

                            <div className="h-px bg-slate-200"></div>

                            {/* Otros Ingresos y Gastos Detallados */}
                            <div className="space-y-4">
                                {parseFloat(shiftSummary.total_incomes || 0) > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-black text-emerald-600 uppercase tracking-widest bg-emerald-50 p-2 rounded-lg">
                                            <span>Otros Ingresos</span>
                                            <span>+<Money value={shiftSummary.total_incomes || 0} /></span>
                                        </div>
                                        <div className="px-1 space-y-1">
                                            {shiftSummary.incomes?.map((inc, i) => (
                                                <div key={i} className="flex justify-between text-[10px] font-bold text-slate-400">
                                                    <span className="truncate pr-4">{inc.description} <span className="opacity-50 font-normal">({inc.method || 'Efectivo'})</span></span>
                                                    <span className="shrink-0">+<Money value={inc.amount} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {parseFloat(shiftSummary.total_expenses || 0) > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-black text-rose-500 uppercase tracking-widest bg-rose-50 p-2 rounded-lg">
                                            <span>Gastos Administrativos</span>
                                            <span>-<Money value={shiftSummary.total_expenses || 0} /></span>
                                        </div>
                                        <div className="px-1 space-y-1">
                                            {shiftSummary.expenses?.map((exp, i) => (
                                                <div key={i} className="flex justify-between text-[10px] font-bold text-slate-400">
                                                    <span className="truncate pr-4">{exp.description}</span>
                                                    <span className="shrink-0">-<Money value={exp.amount} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {parseFloat(shiftSummary.total_remesas || 0) > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-black text-amber-600 uppercase tracking-widest bg-amber-50 p-2 rounded-lg">
                                            <span>Remesas / Entregas</span>
                                            <span>-<Money value={shiftSummary.total_remesas || 0} /></span>
                                        </div>
                                        <div className="px-1 space-y-1">
                                            {shiftSummary.remesas?.map((rem, i) => (
                                                <div key={i} className="flex justify-between text-[10px] font-bold text-slate-400">
                                                    <span className="truncate pr-4">#{rem.numero} {rem.description}</span>
                                                    <span className="shrink-0">-<Money value={rem.amount} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {parseFloat(shiftSummary.total_puntos || 0) > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-black text-violet-600 uppercase tracking-widest bg-violet-50 p-2 rounded-lg">
                                            <span>Canje de Puntos</span>
                                            <span>-<Money value={shiftSummary.total_puntos || 0} /></span>
                                        </div>
                                        <div className="px-1 space-y-1">
                                            {shiftSummary.puntos?.map((pto, i) => (
                                                <div key={i} className="flex justify-between text-[10px] font-bold text-slate-400">
                                                    <span className="truncate pr-4">{pto.description}</span>
                                                    <span className="shrink-0">-<Money value={pto.amount} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {parseFloat(shiftSummary.total_tarjetas || 0) > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center text-[10px] font-black text-blue-600 uppercase tracking-widest bg-blue-50 p-2 rounded-lg">
                                            <span>Comprobantes de Tarjetas (Vouchers)</span>
                                            <span><Money value={shiftSummary.total_tarjetas || 0} /></span>
                                        </div>
                                        <div className="px-1 space-y-1">
                                            {shiftSummary.tarjetas?.map((tar, i) => (
                                                <div key={i} className="flex justify-between text-[10px] font-bold text-slate-400">
                                                    <span className="truncate pr-4">
                                                        {tar.num_autorizacion ? `Aut: #${tar.num_autorizacion} ` : ''}
                                                        {tar.num_tarjeta ? `(•••• ${tar.num_tarjeta}) ` : ''}
                                                        {tar.description || 'Tarjeta'}
                                                    </span>
                                                    <span className="shrink-0 text-slate-700 font-black"><Money value={tar.amount} /></span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-col gap-3">
                            <button 
                                onClick={async () => {
                                    const s = shiftSummary;
                                    if (!s) return;
                                    // Abrir ventana síncronamente dentro del evento de clic para evitar bloqueo de popups
                                    const pw = window.open('', '_blank', 'width=380,height=620');
                                    const totalSales = parseFloat(s.total_sales || 0);
                                    const catsHtml = (s.salesByCategory || []).map(c => {
                                        const catTotal = parseFloat(c.total || 0);
                                        const pct = totalSales > 0 ? ((catTotal / totalSales) * 100).toFixed(1) : 0;
                                        return `<div class="row"><span>${c.categoria}</span><span>$${catTotal.toFixed(2)} (${pct}%)</span></div>`;
                                    }).join('');
                                    const methodsHtml = (s.methods || []).map(m => 
                                        `<div class="row"><span>${m.name}</span><span>$${parseFloat(m.total || 0).toFixed(2)}</span></div>`
                                    ).join('');
                                    const expensesHtml = (s.expenses || []).map(e =>
                                        `<div class="row"><span>${e.description}</span><span>-$${parseFloat(e.amount || 0).toFixed(2)}</span></div>`
                                    ).join('');
                                    const incomesHtml = (s.incomes || []).map(i =>
                                        `<div class="row"><span>Ingreso: ${i.description}</span><span>+$${parseFloat(i.amount || 0).toFixed(2)}</span></div>`
                                    ).join('');
                                    const remesasHtml = (s.remesas || []).map(r =>
                                        `<div class="row"><span>#${r.numero} ${r.description}</span><span>-$${parseFloat(r.amount || 0).toFixed(2)}</span></div>`
                                    ).join('');
                                    const puntosHtml = (s.puntos || []).map(p =>
                                        `<div class="row"><span>Puntos: ${p.description}</span><span>-$${parseFloat(p.amount || 0).toFixed(2)}</span></div>`
                                    ).join('');
                                    const tarjetasHtml = (s.tarjetas || []).map(t =>
                                        `<div class="row"><span>${t.num_autorizacion ? `Aut #${t.num_autorizacion} ` : ''}${t.description || 'Tarjeta'}${t.num_tarjeta ? ` (*${t.num_tarjeta})` : ''}</span><span>$${parseFloat(t.amount || 0).toFixed(2)}</span></div>`
                                    ).join('');

                                    const now = new Date();
                                    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Arqueo de Turno</title>
                                    <style>
                                        * { box-sizing: border-box; }
                                        @page { size: 80mm auto; margin: 0; }
                                        html, body {
                                            margin: 0;
                                            padding: 0;
                                            width: 100%;
                                            background: #fff;
                                            color: #000;
                                            font-family: 'Courier New', Courier, monospace;
                                            font-size: 10.5px;
                                            font-weight: 600;
                                            line-height: 1.3;
                                        }
                                        .ticket {
                                            width: 100%;
                                            max-width: 70mm;
                                            margin: 0;
                                            padding: 2mm 2.5mm 4mm 2mm;
                                        }
                                        @media screen {
                                            body { background: #f1f5f9; padding: 8px 0; }
                                            .ticket { margin: 0 auto; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,0.12); }
                                        }
                                        @media print {
                                            html, body { width: 100%; max-width: 70mm; background: #fff; }
                                            .ticket { width: 100%; max-width: 70mm; margin: 0; padding: 2mm 2.5mm 4mm 2mm; box-shadow: none; }
                                        }
                                        .center { text-align: center; }
                                        .bold { font-weight: bold; }
                                        .dashed { border-top: 1px dashed #000; margin: 5px 0; }
                                        .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 4px; }
                                        .row > span:first-child { flex: 1; min-width: 0; word-break: break-word; padding-right: 4px; }
                                        .row > span:last-child { white-space: nowrap; flex-shrink: 0; text-align: right; }
                                    </style></head><body>
                                    <div class="ticket">
                                        <div class="center bold" style="font-size:13px;">ARQUEO DE TURNO</div>
                                        <div class="center" style="font-size:9px;">${s.status === 'closed' ? 'CERRADO' : 'ACTIVO'}</div>
                                        <div class="center" style="font-size:9px; margin-top:3px;">${s.pos_name || 'Sin terminal'} — ${s.branch_name || ''}</div>
                                        <div class="center" style="font-size:8px; margin-top:2px;">Vendedor: ${s.seller_name || 'Sin asignar'}</div>
                                        <div class="center" style="font-size:8px;">Apertura: ${formatDateTime(s.start_time)}</div>
                                        ${s.end_time ? `<div class="center" style="font-size:8px;">Cierre: ${formatDateTime(s.end_time)}</div>` : ''}
                                        <div class="center" style="font-size:9px; margin-top:3px;">${formatDate(now)} — ${formatTime(now)}</div>
                                        <div class="dashed"></div>
                                        <div class="row bold"><span>Fondo Inicial</span><span>$${parseFloat(s.opening_balance || 0).toFixed(2)}</span></div>
                                        ${parseFloat(s.closing_balance || 0) > 0 ? `<div class="row bold"><span>Fondo Final (En Caja)</span><span>-$${parseFloat(s.closing_balance || 0).toFixed(2)}</span></div>` : ''}
                                        <div class="dashed"></div>
                                        <div class="bold" style="margin-bottom:2px;">VENTAS POR MÉTODO</div>${methodsHtml}
                                        <div class="row bold" style="margin-top:4px;"><span>TOTAL VENTAS</span><span>$${totalSales.toFixed(2)}</span></div>
                                        <div class="dashed"></div>
                                        ${catsHtml ? `<div class="bold" style="margin-bottom:2px;">VENTAS POR CATEGORÍA</div>${catsHtml}<div class="dashed"></div>` : ''}
                                        ${incomesHtml ? `<div class="bold" style="margin-bottom:2px;">INGRESOS</div>${incomesHtml}<div class="dashed"></div>` : ''}
                                        ${tarjetasHtml ? `<div class="bold" style="margin-bottom:2px;">TARJETAS / VOUCHERS</div>${tarjetasHtml}<div class="row bold"><span>Total Tarjetas</span><span>$${parseFloat(s.total_tarjetas || 0).toFixed(2)}</span></div><div class="dashed"></div>` : ''}
                                        ${remesasHtml ? `<div class="bold" style="margin-bottom:2px;">REMESAS</div>${remesasHtml}<div class="dashed"></div>` : ''}
                                        ${puntosHtml ? `<div class="bold" style="margin-bottom:2px;">PUNTOS</div>${puntosHtml}<div class="dashed"></div>` : ''}
                                        ${expensesHtml ? `<div class="bold" style="margin-bottom:2px;">GASTOS</div>${expensesHtml}<div class="dashed"></div>` : ''}
                                        <div class="row bold"><span>Esperado en Caja</span><span>$${parseFloat(s.expected || 0).toFixed(2)}</span></div>
                                        <div class="row bold"><span>Contado Físico</span><span>$${parseFloat(s.actual || 0).toFixed(2)}</span></div>
                                        <div class="row bold"><span>Diferencia</span><span>$${parseFloat(s.difference || 0).toFixed(2)}</span></div>
                                        <div class="dashed"></div>
                                        <div class="center" style="font-size:8px; margin-top:6px;">Impreso ${formatDateTime(now)}</div>
                                        <div style="height: 10mm;"></div>
                                    </div>
                                    </body></html>`;

                                    // Verificar si el POS tiene QZ Tray con impresora configurada
                                    let qzSuccess = false;
                                    if (s.pos_id) {
                                        try {
                                            const { data: posList } = await axios.get('/api/pos');
                                            const pos = Array.isArray(posList) ? posList.find(p => p.id == s.pos_id) : null;
                                            if (pos?.auto_print && pos?.printer_name) {
                                                const qzResult = await printTicket(html, pos.printer_name);
                                                qzSuccess = qzResult?.success;
                                            }
                                        } catch { /* fallback a ventana emergente */ }
                                    }

                                    if (qzSuccess) {
                                        if (pw && !pw.closed) pw.close();
                                        return;
                                    }

                                    if (!pw) {
                                        toast.error('Permita ventanas emergentes para imprimir la tirilla térmica');
                                        return;
                                    }

                                    pw.document.open();
                                    pw.document.write(html);
                                    pw.document.close();
                                    pw.focus();
                                    pw.onafterprint = () => {
                                        try { pw.close(); } catch { /* noop */ }
                                    };
                                    setTimeout(() => {
                                        try {
                                            if (!pw.closed) {
                                                pw.focus();
                                                pw.print();
                                            }
                                        } catch { /* noop */ }
                                    }, 250);
                                }}
                                className="w-full bg-slate-900 hover:bg-black text-white py-4 rounded-2xl font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg transition-all"
                            >
                                <Printer size={16} />
                                Imprimir Tirilla Térmica
                            </button>
                            <button 
                                type="button"
                                onClick={async () => {
                                    if (!shiftSummary?.id) return;
                                    try {
                                        const response = await axios.get(`/api/shifts/reports/arqueos/pdf?shift_id=${shiftSummary.id}`, { responseType: 'blob' });
                                        const blob = new Blob([response.data], { type: 'application/pdf' });
                                        const url = URL.createObjectURL(blob);
                                        window.open(url, '_blank');
                                    } catch (err) {
                                        toast.error('Error al generar el PDF del arqueo');
                                    }
                                }}
                                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 transition-all"
                            >
                                <FileText size={16} />
                                Ver Reporte PDF Oficial (Corte de Tienda)
                            </button>
                            <button onClick={() => setIsSummaryModalOpen(false)} className="w-full py-3 text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-slate-600 transition-colors">Cerrar Detalle</button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal: Editar / Eliminar Turno */}
            <Modal
                isOpen={isEditShiftModalOpen}
                onClose={() => { setIsEditShiftModalOpen(false); setEditingShift(null); }}
                title={`Editar Turno #${editingShift?.shift_number || ''}`}
                maxWidth="max-w-md"
            >
                {editingShift && (
                    <div className="space-y-5 pt-4">
                        <div className="bg-slate-50 rounded-2xl p-5 space-y-4">
                            <div className="flex justify-between items-center">
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Sucursal</span>
                                <span className="text-sm font-bold text-slate-900">{editingShift.branch_name}</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Inicio</span>
                                <span className="text-sm font-bold text-slate-900">
                                    {new Date(editingShift.start_time).toLocaleString('es-SV', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </span>
                            </div>
                            {editingShift.end_time && (
                                <div className="flex justify-between items-center">
                                    <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Fin</span>
                                    <span className="text-sm font-bold text-slate-900">
                                        {new Date(editingShift.end_time).toLocaleString('es-SV', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                </div>
                            )}
                            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Estado</span>
                                <span className={`text-xs font-black uppercase px-3 py-1 rounded-full ${editingShift.status === 'open' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
                                    {editingShift.status === 'open' ? 'Abierto' : 'Cerrado'}
                                </span>
                            </div>
                            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Total Ventas</span>
                                <span className="text-sm font-black text-slate-900">
                                    <Money value={editingShift.total_sales || 0} />
                                </span>
                            </div>

                            <div className="space-y-3 pt-2">
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">N° Turno</label>
                                    <input type="number" value={editForm.shift_number}
                                        onChange={(e) => setEditForm({ ...editForm, shift_number: e.target.value })}
                                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Vendedor Responsable</label>
                                    <select value={editForm.seller_id}
                                        onChange={(e) => setEditForm({ ...editForm, seller_id: e.target.value })}
                                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20 appearance-none">
                                        {branchSellers.filter(s => !s.assigned_shift_id || s.assigned_shift_id === editingShift.id).map(s => (
                                            <option key={s.id} value={s.id}>{s.nombre}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">POS / Terminal</label>
                                    <select value={editForm.pos_id}
                                        onChange={(e) => setEditForm({ ...editForm, pos_id: e.target.value })}
                                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20 appearance-none">
                                        {posList.filter(p => p.status === 'activo' || p.id == editingShift.pos_id).map(p => (
                                            <option key={p.id} value={p.id}>{p.nombre}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fondo Inicial</label>
                                        <MoneyInput value={editForm.opening_balance}
                                            onChange={(e) => setEditForm({ ...editForm, opening_balance: e.target.value })}
                                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fondo Final</label>
                                        <MoneyInput value={editForm.closing_balance}
                                            onChange={(e) => setEditForm({ ...editForm, closing_balance: e.target.value })}
                                            className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col gap-3">
                            <button
                                onClick={() => updateShiftMutation.mutate({ id: editingShift.id, data: editForm })}
                                disabled={updateShiftMutation.isPending}
                                className="w-full py-4 bg-slate-900 hover:bg-black text-white rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 transition-all disabled:opacity-30"
                            >
                                {updateShiftMutation.isPending ? 'Guardando...' : 'Guardar Cambios'}
                                <CheckCircle2 size={16} />
                            </button>
                            <button
                                onClick={() => {
                                    if (window.confirm('¿Está seguro de eliminar este turno? Esta acción no se puede deshacer.')) {
                                        deleteShiftMutation.mutate(editingShift.id);
                                    }
                                }}
                                disabled={deleteShiftMutation.isPending}
                                className="w-full py-4 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 transition-all disabled:opacity-30"
                            >
                                {deleteShiftMutation.isPending ? 'Eliminando...' : 'Eliminar Turno'}
                                <Trash2 size={16} />
                            </button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal: Ventas Tienda por fecha (Envío a RRS) */}
            <Modal
                isOpen={isTiendaVentasModalOpen}
                onClose={() => setIsTiendaVentasModalOpen(false)}
                title="Ventas Tienda por Fecha (Envío a RRS)"
                maxWidth="max-w-4xl"
            >
                <div className="space-y-5 pt-4">
                    <div className="flex flex-col md:flex-row gap-3 items-end">
                        <div className="flex-1 w-full">
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fecha Inicio</label>
                            <input type="date" value={tiendaStartDate}
                                onChange={(e) => setTiendaStartDate(e.target.value)}
                                className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20" />
                        </div>
                        <div className="flex-1 w-full">
                            <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Fecha Fin</label>
                            <input type="date" value={tiendaEndDate}
                                onChange={(e) => setTiendaEndDate(e.target.value)}
                                className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500/20" />
                        </div>
                    </div>

                    <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200/60">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                            <div className="flex items-center gap-3">
                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Resultado por fecha</span>
                                {tiendaVentasData?.rrs_empresa && (
                                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-lg border border-indigo-100">
                                        Empresa RRS: #{tiendaVentasData.rrs_empresa}
                                    </span>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                {isFetchingTiendaVentas && <RefreshCw size={14} className="animate-spin text-slate-400" />}
                            </div>
                        </div>
                        {!tiendaStartDate || !tiendaEndDate ? (
                            <p className="text-sm text-slate-400 font-medium text-center py-8">Seleccione un rango de fechas para consultar las ventas.</p>
                        ) : isLoadingTiendaVentas ? (
                            <p className="text-sm text-slate-500 font-bold text-center py-8">Consultando ventas y estado en RRS...</p>
                        ) : tiendaVentasData?.data?.length === 0 ? (
                            <p className="text-sm text-slate-400 font-medium text-center py-8">No hay registros de ventas en el rango seleccionado.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[620px]">
                                    <thead>
                                        <tr className="border-b border-slate-200">
                                            <th className="text-left text-[10px] font-black uppercase text-slate-400 tracking-widest pb-2.5">Fecha</th>
                                            <th className="text-right text-[10px] font-black uppercase text-slate-400 tracking-widest pb-2.5">Venta Sistema</th>
                                            <th className="text-right text-[10px] font-black uppercase text-slate-400 tracking-widest pb-2.5">Monto en RRS</th>
                                            <th className="text-center text-[10px] font-black uppercase text-slate-400 tracking-widest pb-2.5">Estado RRS</th>
                                            <th className="text-right text-[10px] font-black uppercase text-slate-400 tracking-widest pb-2.5">Acción</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {(tiendaVentasData?.data || []).map((row) => {
                                            const sending = sendingTiendaFecha === row.fecha;
                                            return (
                                                <tr key={row.fecha} className="hover:bg-slate-100/50 transition-colors">
                                                    <td className="py-3 text-sm font-bold text-slate-700">
                                                        {formatFechaEs(row.fecha)}
                                                    </td>
                                                    <td className="py-3 text-right text-sm font-black text-slate-900">
                                                        <Money value={row.monto} />
                                                    </td>
                                                    <td className="py-3 text-right text-sm font-bold text-slate-600">
                                                        {row.enviado_rrs ? (
                                                            <Money value={row.monto_rrs} />
                                                        ) : (
                                                            <span className="text-slate-300 font-normal">—</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 text-center">
                                                        {row.enviado_rrs ? (
                                                            row.tiene_diferencia ? (
                                                                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200/60"
                                                                      title={`Diferencia de $${Math.abs(row.diferencia).toFixed(2)} entre sistema y RRS`}>
                                                                    <AlertTriangle size={12} className="text-amber-500" />
                                                                    Dif: {row.diferencia > 0 ? '+' : ''}<Money value={row.diferencia} />
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200/60">
                                                                    <CheckCircle2 size={12} className="text-emerald-500" /> Enviado
                                                                </span>
                                                            )
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-slate-500 bg-slate-200/60 px-2.5 py-1 rounded-lg">
                                                                <Clock size={12} className="text-slate-400" /> Pendiente
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 text-right">
                                                        {sending ? (
                                                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 animate-pulse px-3 py-1.5">
                                                                <RefreshCw size={12} className="animate-spin" /> Enviando...
                                                            </span>
                                                        ) : row.enviado_rrs ? (
                                                            row.tiene_diferencia ? (
                                                                <button
                                                                    onClick={() => sendTiendaVentasMutation.mutate({ fecha: row.fecha, monto: row.monto })}
                                                                    disabled={sendingTiendaFecha !== null}
                                                                    className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase text-white bg-amber-600 hover:bg-amber-700 px-3 py-1.5 rounded-xl transition-all shadow-sm active:scale-95 disabled:opacity-40"
                                                                    title="Actualizar registro en RRS con el monto actual de ventas"
                                                                >
                                                                    <RefreshCw size={12} /> Sincronizar
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    onClick={() => sendTiendaVentasMutation.mutate({ fecha: row.fecha, monto: row.monto })}
                                                                    disabled={sendingTiendaFecha !== null}
                                                                    className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-slate-500 hover:text-indigo-600 hover:bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 transition-all active:scale-95 disabled:opacity-40"
                                                                    title="Reenviar venta a RRS"
                                                                >
                                                                    <RefreshCw size={12} /> Reenviar
                                                                </button>
                                                            )
                                                        ) : (
                                                            <button
                                                                onClick={() => sendTiendaVentasMutation.mutate({ fecha: row.fecha, monto: row.monto })}
                                                                disabled={sendingTiendaFecha !== null}
                                                                className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase text-white bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 rounded-xl transition-all shadow-sm active:scale-95 disabled:opacity-40"
                                                            >
                                                                <CloudUpload size={13} /> Enviar a RRS
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            </Modal>
            {/* Modal: Venta por Categoría de Producto */}
            <ShiftSalesByCategoryModal
                isOpen={isCategoryModalOpen}
                onClose={() => setIsCategoryModalOpen(false)}
                shiftSummary={shiftSummary}
            />
        </div>
    );
};

export default CashClosing;
