import { useState, useMemo, useRef, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Plus, Trash2, Search, Edit, Handshake, Send, Undo2, Save, Loader2, PlusCircle, Eye
} from 'lucide-react';
import SearchableSelect from '../components/ui/SearchableSelect';
import Table from '../components/ui/Table';
import Pagination from '../components/ui/Pagination';
import Modal from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import { useConfirm } from '../context/ConfirmContext';
import Money from '../components/ui/Money';
import { useDirtyTracker } from '../hooks/useDirtyTracker';
import ProviderModal from '../components/providers/ProviderModal';
import { getTodayString, formatDate } from '../utils/dateUtils';
import { handleEnterKeyNavigation, focusFieldDeferred } from '../utils/enterNavigation';

const today = () => getTodayString();


const Quedan = () => {
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    const queryClient = useQueryClient();
    const confirm = useConfirm();

    const [listSearch, setListSearch] = useState('');
    const [listPage, setListPage] = useState(1);
    const [branchFilter, setBranchFilter] = useState(user?.branch_id || '');
    const [destinoFilter, setDestinoFilter] = useState('');

    const [showFormModal, setShowFormModal] = useState(false);
    const [editId, setEditId] = useState(null);
    const [showDetailModal, setShowDetailModal] = useState(false);
    const [viewId, setViewId] = useState(null);
    const [formBranchId, setFormBranchId] = useState(user?.branch_id || '');
    const [formNumQuedan, setFormNumQuedan] = useState('');
    const [formProviderId, setFormProviderId] = useState('');
    const [formDestino, setFormDestino] = useState('T');
    const [isProviderModalOpen, setIsProviderModalOpen] = useState(false);
    const [editingProvider, setEditingProvider] = useState(null);
    const [formProviderDias, setFormProviderDias] = useState(0);
    const [formFecha, setFormFecha] = useState(today());
    const [formFechaVenc, setFormFechaVenc] = useState('');
    const [formItems, setFormItems] = useState([]);

    useDirtyTracker('quedan', formItems.length > 0 || formProviderId);

    const [showDeliverModal, setShowDeliverModal] = useState(false);
    const [deliverId, setDeliverId] = useState(null);
    const [deliverFecha, setDeliverFecha] = useState(today());

    const [showItemModal, setShowItemModal] = useState(false);
    const [editingItemKey, setEditingItemKey] = useState(null);
    const [itemForm, setItemForm] = useState({ fecha: today(), documento: '', tipo: 'CCF', gravadas: '', iva: '', retencion: '', percepcion: '', exentas: '' });

    const quedanFormRef = useRef(null);
    const providerDiasInputRef = useRef(null);
    const itemFormRef = useRef(null);
    const itemFechaInputRef = useRef(null);
    const deliverFormRef = useRef(null);

    const focusProviderDias = () => focusFieldDeferred(providerDiasInputRef);

    useEffect(() => {
        if (showItemModal) {
            focusFieldDeferred(itemFechaInputRef);
        }
    }, [showItemModal]);

    const isEditing = editId !== null;

    const { data: listData, isLoading: listLoading } = useQuery({
        queryKey: ['purchase-quedans', listSearch, listPage, branchFilter, destinoFilter],
        queryFn: async () => (await axios.get('/api/purchases/quedans', {
            params: {
                search: listSearch || undefined,
                page: listPage,
                limit: 15,
                branch_id: branchFilter || undefined,
                destino: destinoFilter || undefined
            }
        })).data
    });

    const quedans = listData?.data || [];
    const total = listData?.total || 0;
    const totalPages = listData?.totalPages || 0;

    const { data: rrsNumChequeMap = {} } = useQuery({
        queryKey: ['purchase-quedans-rrs-num', quedans.map(c => c.id)],
        queryFn: async () => {
            const ids = quedans.filter(c => c.status === 'SOLICITADO' || c.status === 'ENTREGADO').map(c => c.id);
            if (ids.length === 0) return {};
            const res = await axios.post('/api/purchases/quedans/rrs-num-cheque', { ids });
            return res.data;
        },
        enabled: quedans.length > 0 && quedans.some(c => c.status === 'SOLICITADO' || c.status === 'ENTREGADO'),
        refetchInterval: isTabActive ? 30000 : false,
    });

    const [creditProvidersCache, setCreditProvidersCache] = useState({});

    const loadCreditProviders = async (search, page) => {
        const params = { search: search || undefined, page, limit: 50 };
        // Si no hay búsqueda por texto, filtrar por defecto los de crédito; si el usuario busca, buscar entre todos
        if (!search) {
            params.es_credito = '1';
        }
        const { data } = await axios.get('/api/providers', { params });
        if (data?.data?.length) {
            setCreditProvidersCache(prev => {
                const next = { ...prev };
                data.data.forEach(p => { next[p.id] = p; });
                return next;
            });
        }
        return data;
    };

    const { data: branches = [] } = useQuery({
        queryKey: ['branches', user?.company_id],
        queryFn: async () => (await axios.get('/api/branches')).data
    });

    const { data: editData } = useQuery({
        queryKey: ['purchase-quedan-edit', editId],
        queryFn: async () => (await axios.get(`/api/purchases/quedans/${editId}`)).data,
        enabled: !!editId && showFormModal,
    });

    const { data: detailData, isLoading: detailLoading } = useQuery({
        queryKey: ['purchase-quedan-detail', viewId],
        queryFn: async () => (await axios.get(`/api/purchases/quedans/${viewId}`)).data,
        enabled: !!viewId && showDetailModal,
    });

    useMemo(() => {
        if (editData) {
            setFormBranchId(editData.branch_id || user?.branch_id || '');
            setFormNumQuedan(editData.num_quedan || '');
            setFormProviderId(String(editData.provider_id || ''));
            setFormDestino(editData.destino || 'T');
            if (editData.provider_nombre && editData.provider_id) {
                setCreditProvidersCache(prev => ({ ...prev, [editData.provider_id]: { id: editData.provider_id, nombre: editData.provider_nombre, dias_credito: editData.dias_credito } }));
            }
            setFormProviderDias(editData.dias_credito || 0);
            setFormFecha(editData.fecha ? editData.fecha.split('T')[0] : today());
            setFormFechaVenc(editData.fecha_vencimiento ? editData.fecha_vencimiento.split('T')[0] : '');
            if (editData.items && editData.items.length > 0) {
                setFormItems(editData.items.map(item => ({
                    _key: item.id || Date.now() + Math.random(),
                    id: item.id,
                    fecha: item.fecha ? item.fecha.split('T')[0] : today(),
                    documento: item.documento || '',
                    tipo: item.tipo || 'CCF',
                    gravadas: String(item.gravadas || ''),
                    iva: String(item.iva || ''),
                    retencion: String(item.retencion || ''),
                    percepcion: String(item.percepcion || ''),
                    exentas: String(item.exentas || ''),
                    total: String(item.total || '')
                })));
            } else {
                setFormItems([]);
            }
        }
    }, [editData, user?.branch_id]);

    const recalcVenc = (fecha, dias) => {
        if (!fecha || dias === '' || dias === undefined || isNaN(dias)) return '';
        const parts = String(fecha).split('T')[0].split('-');
        if (parts.length < 3) return '';
        const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
        d.setDate(d.getDate() + parseInt(dias || 0, 10));
        return getTodayString(d);
    };

    const handleProviderChange = (e, option) => {
        const val = String(e.target.value);
        setFormProviderId(val);
        const provider = option || creditProvidersCache[parseInt(val)];
        const dias = provider ? (provider.dias_credito != null ? Number(provider.dias_credito) : 0) : 0;
        setFormProviderDias(dias);
        setFormFechaVenc(recalcVenc(formFecha, dias));
    };

    const handleDiasChange = (val) => {
        const dias = val === '' ? '' : Math.max(0, parseInt(val, 10) || 0);
        setFormProviderDias(dias);
        setFormFechaVenc(recalcVenc(formFecha, dias));
        if (formProviderId) {
            setCreditProvidersCache(prev => ({
                ...prev,
                [parseInt(formProviderId)]: {
                    ...prev[parseInt(formProviderId)],
                    dias_credito: dias === '' ? 0 : dias
                }
            }));
        }
    };

    const handleFechaChange = (val) => {
        setFormFecha(val);
        setFormFechaVenc(recalcVenc(val, formProviderDias));
    };

    const getItemSign = (tipo) => (tipo === 'NCR' ? -1 : 1);

    const recalcItemTotal = (item) => {
        const g = parseFloat(item.gravadas) || 0;
        const i = parseFloat(item.iva) || 0;
        const e = parseFloat(item.exentas) || 0;
        const r = parseFloat(item.retencion) || 0;
        const p = parseFloat(item.percepcion) || 0;
        return getItemSign(item.tipo) * Math.round((g + i + e - r + p) * 100) / 100;
    };

    const removeItem = (key) => {
        setFormItems(prev => prev.filter(item => item._key !== key));
    };

    const resetItemForm = () => {
        setItemForm({ fecha: today(), documento: '', tipo: 'CCF', gravadas: '', iva: '', retencion: '', percepcion: '', exentas: '' });
        setEditingItemKey(null);
    };

    const openAddItem = () => {
        resetItemForm();
        setShowItemModal(true);
    };

    const openEditItem = (key) => {
        const item = formItems.find(i => i._key === key);
        if (!item) return;
        setItemForm({
            fecha: item.fecha,
            documento: item.documento,
            tipo: item.tipo,
            gravadas: item.gravadas,
            iva: item.iva,
            retencion: item.retencion,
            percepcion: item.percepcion,
            exentas: item.exentas
        });
        setEditingItemKey(key);
        setShowItemModal(true);
    };

    const saveItem = () => {
        const total = recalcItemTotal(itemForm);
        if (editingItemKey) {
            setFormItems(prev => prev.map(item =>
                item._key === editingItemKey ? { ...item, ...itemForm, total } : item
            ));
        } else {
            setFormItems(prev => [...prev, { _key: Date.now() + Math.random(), ...itemForm, total }]);
        }
        setShowItemModal(false);
        resetItemForm();
    };

    const updateItemForm = (field, value) => {
        setItemForm(prev => {
            const next = { ...prev, [field]: value };
            if (next.tipo === 'CCF' && (field === 'gravadas' || field === 'tipo')) {
                const gravadas = parseFloat(field === 'gravadas' ? value : next.gravadas) || 0;
                next.iva = (gravadas * 0.13).toFixed(2);
            }
            return next;
        });
    };

    const calcTotals = () => {
        let g = 0, i = 0, r = 0, p = 0, e = 0, t = 0;
        for (const item of formItems) {
            const sign = getItemSign(item.tipo);
            g += sign * (parseFloat(item.gravadas) || 0);
            i += sign * (parseFloat(item.iva) || 0);
            r += sign * (parseFloat(item.retencion) || 0);
            p += sign * (parseFloat(item.percepcion) || 0);
            e += sign * (parseFloat(item.exentas) || 0);
            t += recalcItemTotal(item);
        }
        return { gravadas: g, iva: i, retencion: r, percepcion: p, exentas: e, total: t };
    };

    const autoSyncProviderDias = async (providerId, dias) => {
        if (!providerId || dias === '' || dias === undefined || isNaN(dias)) return;
        const diasNum = parseInt(dias, 10) || 0;
        try {
            await axios.patch(`/api/providers/${providerId}/credit-days`, { dias_credito: diasNum });
            queryClient.invalidateQueries({ queryKey: ['providers'] });
            setCreditProvidersCache(prev => ({
                ...prev,
                [parseInt(providerId)]: {
                    ...(prev[parseInt(providerId)] || {}),
                    dias_credito: diasNum
                }
            }));
        } catch (err) {
            console.warn('Error al auto-actualizar días en proveedor:', err);
        }
    };

    const createMutation = useMutation({
        mutationFn: (data) => axios.post('/api/purchases/quedans', data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            queryClient.invalidateQueries({ queryKey: ['providers'] });
            toast.success('Quedan registrado con éxito');
            closeForm();
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al registrar quedan'),
    });

    const updateMutation = useMutation({
        mutationFn: (data) => axios.put(`/api/purchases/quedans/${editId}`, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            queryClient.invalidateQueries({ queryKey: ['providers'] });
            toast.success('Quedan actualizado con éxito');
            closeForm();
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al actualizar quedan'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/purchases/quedans/${id}`),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            toast.success('Quedan eliminado');
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al eliminar quedan'),
    });

    const deliverMutation = useMutation({
        mutationFn: ({ id, data }) => axios.post(`/api/purchases/quedans/${id}/deliver`, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            toast.success('Quedan marcado como entregado');
            setShowDeliverModal(false);
            setDeliverId(null);
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al entregar quedan'),
    });

    const requestMutation = useMutation({
        mutationFn: (id) => axios.post(`/api/purchases/quedans/${id}/request`),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            toast.success('Quedan enviado a RRS con éxito');
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al solicitar quedan'),
    });

    const revertMutation = useMutation({
        mutationFn: (id) => axios.post(`/api/purchases/quedans/${id}/revert`),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: ['purchase-quedans'] });
            toast.success(res.data.message);
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al revertir quedan'),
    });

    const isSaving = createMutation.isPending || updateMutation.isPending;

    const handleRevert = async (id) => {
        const ok = await confirm({
            title: '¿Revertir solicitud?',
            message: 'Se eliminará el registro de RRS y el quedan volverá a estado PENDIENTE.',
            confirmLabel: 'Sí, revertir',
            variant: 'warning',
        });
        if (ok) revertMutation.mutate(id);
    };

    const handleRequest = async (id) => {
        const ok = await confirm({
            title: '¿Enviar solicitud a RRS?',
            message: 'Se creará la emisión del quedan en el sistema RRS.',
            confirmLabel: 'Sí, solicitar',
            variant: 'info',
        });
        if (ok) requestMutation.mutate(id);
    };

    const closeForm = () => {
        setShowFormModal(false);
        setEditId(null);
        resetForm();
    };

    const resetForm = () => {
        setFormBranchId(user?.branch_id || '');
        setFormNumQuedan('');
        setFormProviderId('');
        setFormDestino('T');
        setFormProviderDias(0);
        setFormFecha(today());
        setFormFechaVenc('');
        setFormItems([]);
    };

    const openNewForm = () => {
        setEditId(null);
        resetForm();
        setShowFormModal(true);
    };

    const openEditForm = (id) => {
        setEditId(id);
        setShowFormModal(true);
    };

    const openDetailModal = (id) => {
        setViewId(id);
        setShowDetailModal(true);
    };

    const closeDetailModal = () => {
        setShowDetailModal(false);
        setViewId(null);
    };

    const openDeliverModal = (id) => {
        setDeliverId(id);
        setDeliverFecha(today());
        setShowDeliverModal(true);
    };

    const handleSave = () => {
        if (!formNumQuedan) { toast.error('El N. Quedan es requerido'); return; }
        if (!formProviderId) { toast.error('El proveedor es requerido'); return; }
        if (!formFecha) { toast.error('La fecha es requerida'); return; }

        const payload = {
            branch_id: formBranchId,
            num_quedan: formNumQuedan,
            provider_id: formProviderId,
            dias_credito: parseInt(formProviderDias) || 0,
            destino: formDestino,
            fecha: formFecha,
            fecha_vencimiento: formFechaVenc,
            items: formItems.map(item => ({
                fecha: item.fecha,
                documento: item.documento,
                tipo: item.tipo,
                gravadas: parseFloat(item.gravadas) || 0,
                iva: parseFloat(item.iva) || 0,
                retencion: parseFloat(item.retencion) || 0,
                percepcion: parseFloat(item.percepcion) || 0,
                exentas: parseFloat(item.exentas) || 0,
                total: recalcItemTotal(item)
            }))
        };

        if (isEditing) {
            updateMutation.mutate(payload);
        } else {
            createMutation.mutate(payload);
        }
    };

    const handleDelete = async (id) => {
        const ok = await confirm({
            title: '¿Eliminar quedan?',
            message: 'Esta acción no se puede deshacer.',
            confirmLabel: 'Sí, eliminar',
            variant: 'danger',
        });
        if (ok) deleteMutation.mutate(id);
    };

    const targetQuedanForDeliver = useMemo(() => {
        return quedans.find(c => c.id === deliverId);
    }, [quedans, deliverId]);

    const numChequeForDeliver = useMemo(() => {
        if (!deliverId) return '';
        return rrsNumChequeMap[deliverId] || targetQuedanForDeliver?.rrs_num_cheque || '';
    }, [deliverId, rrsNumChequeMap, targetQuedanForDeliver]);

    const handleDeliver = () => {
        if (!deliverFecha) { toast.error('La fecha de entrega es requerida'); return; }
        deliverMutation.mutate({ 
            id: deliverId, 
            data: { 
                fecha_entrega: deliverFecha,
                rrs_num_cheque: numChequeForDeliver || undefined 
            } 
        });
    };

    const inputCls = "w-full h-11 bg-white border border-slate-200 rounded-xl text-[13px] font-medium px-4 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all";
    const labelCls = "text-[11px] font-bold text-slate-500 uppercase";
    const totals = calcTotals();

    return (
        <div className="max-w-7xl mx-auto pb-20 space-y-3">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-black tracking-tighter text-slate-900 uppercase leading-none">Quedan</h2>
                    <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[8px] font-black text-indigo-500 bg-indigo-50 px-2 py-0.5 rounded-full uppercase tracking-widest leading-none">
                            Documentos de Crédito
                        </span>
                        {user?.branch_name && (
                            <span className="text-[8px] font-black text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full uppercase tracking-widest leading-none">
                                {user.branch_name}
                            </span>
                        )}
                    </div>
                </div>
                <button
                    onClick={openNewForm}
                    className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
                >
                    <Plus size={20} />
                    <span>Agregar</span>
                </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                    <input
                        type="text"
                        placeholder="Buscar por proveedor o N. Quedan..."
                        value={listSearch}
                        onChange={(e) => { setListSearch(e.target.value); setListPage(1); }}
                        className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-[11px] font-bold uppercase tracking-tight shadow-sm"
                    />
                </div>
                <div className="w-48">
                    <select
                        value={branchFilter}
                        onChange={(e) => { setBranchFilter(e.target.value); setListPage(1); }}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-[11px] font-bold uppercase tracking-tight"
                    >
                        <option value="">Todas las Sucursales</option>
                        {branches.map(b => (
                            <option key={b.id} value={b.id}>{b.nombre}</option>
                        ))}
                    </select>
                </div>
                <div className="w-40">
                    <select
                        value={destinoFilter}
                        onChange={(e) => { setDestinoFilter(e.target.value); setListPage(1); }}
                        className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-[11px] font-bold uppercase tracking-tight"
                    >
                        <option value="">Todos los Destinos</option>
                        <option value="T">TIENDA</option>
                        <option value="P">PISTA</option>
                    </select>
                </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <Table
                    headers={['N. Quedan', 'Fecha', 'Vencimiento', 'Días', 'Proveedor', 'Destino', 'Total', 'Estado', 'N. Cheque', 'Fecha Entrega', 'Acciones']}
                    data={quedans}
                    isLoading={listLoading}
                    renderCard={(c) => (
                        <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">{formatDate(c.fecha)}</span>
                                    <button
                                        type="button"
                                        onClick={() => openDetailModal(c.id)}
                                        className="font-bold text-slate-800 text-xs uppercase leading-tight truncate hover:text-indigo-600 text-left block"
                                        title={c.provider_nombre}
                                    >
                                        {c.provider_nombre}
                                    </button>
                                </div>
                                <div className="text-right shrink-0">
                                    <span className="text-sm font-black text-slate-900 block">
                                        <Money value={c.total || 0} />
                                    </span>
                                    <span className="text-[10px] font-black text-indigo-600 font-mono">
                                        #{c.num_quedan || '—'}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-[10px]">
                                <div>
                                    <span className="text-slate-400 block font-bold uppercase">Destino</span>
                                    <span className={`inline-block px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest mt-0.5 ${c.destino === 'P' ? 'bg-blue-50 text-blue-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                        {c.destino === 'P' ? 'PISTA' : 'TIENDA'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-slate-400 block font-bold uppercase">Estado</span>
                                    <span className={`inline-block px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest mt-0.5 ${c.status === 'ENTREGADO' ? 'bg-emerald-50 text-emerald-600' : c.status === 'SOLICITADO' ? 'bg-violet-50 text-violet-600' : 'bg-amber-50 text-amber-600'}`}>
                                        {c.status}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1 text-[10px]">
                                <div>
                                    <span className="text-slate-400 block font-bold uppercase">N. Cheque</span>
                                    <span className="text-[11px] font-black text-indigo-600 font-mono tracking-tight">
                                        {rrsNumChequeMap[c.id] || c.rrs_num_cheque || '—'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-slate-400 block font-bold uppercase">F. Entrega</span>
                                    <span className={`text-[10px] font-bold ${c.fecha_entrega ? 'text-slate-600' : 'text-slate-300'}`}>
                                        {formatDate(c.fecha_entrega)}
                                    </span>
                                </div>
                            </div>

                            <div className="flex justify-end gap-1 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => openDetailModal(c.id)}
                                    className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                    title="Ver detalle"
                                >
                                    <Eye size={14} />
                                </button>
                                {c.status === 'PENDIENTE' && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => openEditForm(c.id)}
                                            className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                            title="Editar"
                                        >
                                            <Edit size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleRequest(c.id)}
                                            disabled={requestMutation.isPending}
                                            className="p-1.5 text-slate-600 hover:text-violet-600 hover:bg-violet-50 rounded-lg transition-all disabled:opacity-40"
                                            title="Solicitar a RRS"
                                        >
                                            <Send size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(c.id)}
                                            className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                                            title="Eliminar"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </>
                                )}
                                {c.status === 'SOLICITADO' && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => openDeliverModal(c.id)}
                                            className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                                            title="Entregar"
                                        >
                                            <Handshake size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleRevert(c.id)}
                                            disabled={revertMutation.isPending}
                                            className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all disabled:opacity-40"
                                            title="Revertir"
                                        >
                                            <Undo2 size={14} />
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                    renderRow={(c) => (
                        <tr key={c.id} className="hover:bg-slate-50 transition-colors border-b border-slate-50 last:border-0">
                            <td className="px-5 py-1 text-[10px] font-black text-slate-700 font-mono">
                                <button
                                    type="button"
                                    onClick={() => openDetailModal(c.id)}
                                    className="hover:text-indigo-600 hover:underline transition-colors text-left font-mono font-black"
                                    title="Ver detalle del quedan"
                                >
                                    {c.num_quedan || '—'}
                                </button>
                            </td>
                            <td className="px-5 py-1 text-[9px] font-bold text-slate-400">
                                {formatDate(c.fecha)}
                            </td>
                            <td className="px-5 py-1 text-[9px] font-bold text-slate-400">
                                {formatDate(c.fecha_vencimiento)}
                            </td>
                            <td className="px-5 py-1 text-[9px] font-bold text-slate-500">
                                {c.dias_credito || 0}
                            </td>
                            <td className="px-5 py-1 text-[10px] font-bold text-slate-600 uppercase max-w-[160px] truncate" title={c.provider_nombre}>
                                {c.provider_nombre}
                            </td>
                            <td className="px-5 py-1">
                                <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest ${c.destino === 'P' ? 'bg-blue-50 text-blue-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                    {c.destino === 'P' ? 'PISTA' : 'TIENDA'}
                                </span>
                            </td>
                            <td className="px-5 py-1 font-black text-slate-900 text-[10px]">
                                <Money value={c.total || 0} />
                            </td>
                            <td className="px-5 py-1">
                                <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest ${c.status === 'ENTREGADO' ? 'bg-emerald-50 text-emerald-600' : c.status === 'SOLICITADO' ? 'bg-violet-50 text-violet-600' : 'bg-amber-50 text-amber-600'}`}>
                                    {c.status}
                                </span>
                            </td>
                            <td className="px-5 py-1 text-[10px] font-black text-indigo-600 font-mono tracking-tight">
                                {rrsNumChequeMap[c.id] || c.rrs_num_cheque || '—'}
                            </td>
                            <td className="px-5 py-1 text-[9px] font-bold">
                                <span className={c.fecha_entrega ? 'text-slate-600' : 'text-slate-300'}>
                                    {formatDate(c.fecha_entrega)}
                                </span>
                            </td>
                            <td className="px-5 py-1">
                                <div className="flex justify-end gap-1">
                                    <button
                                        type="button"
                                        onClick={() => openDetailModal(c.id)}
                                        className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                        title="Ver detalle"
                                    >
                                        <Eye size={14} />
                                    </button>
                                    {c.status === 'PENDIENTE' && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => openEditForm(c.id)}
                                                className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                                title="Editar"
                                            >
                                                <Edit size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRequest(c.id)}
                                                disabled={requestMutation.isPending}
                                                className="p-1.5 text-slate-600 hover:text-violet-600 hover:bg-violet-50 rounded-lg transition-all disabled:opacity-40"
                                                title="Solicitar a RRS"
                                            >
                                                <Send size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleDelete(c.id)}
                                                className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                                                title="Eliminar"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </>
                                    )}
                                    {c.status === 'SOLICITADO' && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => openDeliverModal(c.id)}
                                                className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                                                title="Entregar"
                                            >
                                                <Handshake size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRevert(c.id)}
                                                disabled={revertMutation.isPending}
                                                className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all disabled:opacity-40"
                                                title="Revertir"
                                            >
                                                <Undo2 size={14} />
                                            </button>
                                        </>
                                    )}
                                </div>
                            </td>
                        </tr>
                    )}
                />
                {totalPages > 1 && (
                    <div className="px-2">
                        <Pagination
                            currentPage={listPage}
                            totalPages={totalPages}
                            totalItems={total}
                            itemsOnPage={quedans.length}
                            onPageChange={setListPage}
                            limit={15}
                            compact={true}
                        />
                    </div>
                )}
            </div>

            <Modal
                isOpen={showFormModal}
                onClose={() => { if (!isSaving) closeForm(); }}
                title={isEditing ? 'Editar Quedan' : 'Nuevo Quedan'}
                maxWidth="max-w-5xl"
            >
                <div
                    ref={quedanFormRef}
                    onKeyDown={(e) => handleEnterKeyNavigation(e, quedanFormRef)}
                    className="space-y-5"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>N. Quedan</label>
                            </div>
                            <input type="text" value={formNumQuedan}
                                onChange={(e) => setFormNumQuedan(e.target.value)}
                                placeholder="0001" className={inputCls} />
                        </div>
                        <div>
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>Sucursal</label>
                            </div>
                            <select value={formBranchId} onChange={(e) => setFormBranchId(e.target.value)} className={inputCls}>
                                {branches.map(b => <option key={b.id} value={b.id}>{b.nombre.toUpperCase()}</option>)}
                            </select>
                        </div>
                        <div>
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>Destino</label>
                            </div>
                            <select value={formDestino} onChange={(e) => setFormDestino(e.target.value)} className={inputCls}>
                                <option value="T">TIENDA</option>
                                <option value="P">PISTA</option>
                            </select>
                        </div>
                        <div>
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>Fecha</label>
                            </div>
                            <input type="date" value={formFecha} onChange={(e) => handleFechaChange(e.target.value)} className={inputCls} />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                        <div className="md:col-span-6">
                            <div className="h-6 flex items-center justify-between mb-1">
                                <label className={`${labelCls} block`}>Proveedor</label>
                                <div className="flex items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingProvider(null);
                                            setIsProviderModalOpen(true);
                                        }}
                                        className="text-indigo-600 hover:bg-indigo-50 px-1.5 py-0.5 rounded-lg transition-all flex items-center gap-1 text-[9px] font-black uppercase tracking-tight"
                                        title="Nuevo Proveedor"
                                    >
                                        <Plus size={11} />
                                        <span className="hidden sm:inline">Nuevo</span>
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => {
                                            const p = creditProvidersCache[parseInt(formProviderId)];
                                            if (!p) return;
                                            setEditingProvider(p);
                                            setIsProviderModalOpen(true);
                                        }}
                                        disabled={!formProviderId}
                                        className="text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 px-1.5 py-0.5 rounded-lg transition-all disabled:opacity-20 flex items-center gap-1 text-[9px] font-black uppercase tracking-tight"
                                        title="Editar Proveedor Seleccionado"
                                    >
                                        <Edit size={11} />
                                        <span className="hidden sm:inline">Editar</span>
                                    </button>
                                </div>
                            </div>
                            <SearchableSelect
                                loadOptions={loadCreditProviders}
                                value={formProviderId}
                                onChange={handleProviderChange}
                                onSelect={focusProviderDias}
                                onPressEnter={focusProviderDias}
                                valueKey="id"
                                labelKey="nombre"
                                placeholder="BUSCAR PROVEEDOR CRÉDITO..."
                                codeKey="nrc"
                                codeLabel="NRC"
                                selectedLabel={creditProvidersCache[parseInt(formProviderId)]?.nombre}
                                dropdownWidth={420}
                                className="!h-11 !min-h-[44px]"
                            />
                        </div>
                        <div className="md:col-span-3">
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>Días Crédito</label>
                            </div>
                            <input
                                ref={providerDiasInputRef}
                                type="number"
                                min="0"
                                max="365"
                                value={formProviderDias}
                                onChange={(e) => handleDiasChange(e.target.value)}
                                onBlur={() => {
                                    if (formProviderId && formProviderDias !== '') {
                                        autoSyncProviderDias(formProviderId, formProviderDias);
                                    }
                                }}
                                placeholder="0"
                                className={inputCls}
                            />
                        </div>
                        <div className="md:col-span-3">
                            <div className="h-6 flex items-center mb-1">
                                <label className={`${labelCls} block`}>Fecha Vencimiento</label>
                            </div>
                            <input
                                type="date"
                                value={formFechaVenc}
                                className={`${inputCls} bg-slate-50 text-slate-500 cursor-not-allowed`}
                                readOnly
                            />
                        </div>
                    </div>
                    <hr className="border-slate-200" />
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <span className={labelCls}>Detalle de Documentos</span>
                            <button
                                type="button"
                                data-enter-target="true"
                                onClick={openAddItem}
                                className="flex items-center gap-1 text-indigo-600 hover:text-indigo-700 text-[10px] font-bold uppercase tracking-wider"
                            >
                                <PlusCircle size={14} />
                                Agregar Documento
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead>
                                    <tr className="border-b border-slate-200">
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Fecha</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Documento</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Tipo</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Gravadas</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">IVA</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Retención</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Percepción</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Exentas</th>
                                        <th className="text-[9px] font-bold text-slate-400 uppercase py-2 px-2">Total</th>
                                        <th className="py-2 px-2"></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {formItems.length === 0 && (
                                        <tr>
                                            <td colSpan="10" className="text-center py-8 text-[10px] text-slate-400 font-medium">
                                                Sin documentos. Presione "Agregar Documento" para añadir.
                                            </td>
                                        </tr>
                                    )}
                                    {formItems.map((item) => (
                                        <tr key={item._key} className="border-b border-slate-50 hover:bg-slate-50/50">
                                            <td className="py-2 px-2 text-[10px] font-bold text-slate-600">{formatDate(item.fecha)}</td>
                                            <td className="py-2 px-2 text-[10px] font-mono font-bold text-slate-700">{item.documento || '—'}</td>
                                            <td className="py-2 px-2">
                                                <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${item.tipo === 'CCF' ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'}`}>
                                                    {item.tipo}
                                                </span>
                                            </td>
                                            <td className="py-2 px-2 text-[10px] text-right"><Money value={getItemSign(item.tipo) * (parseFloat(item.gravadas) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} /></td>
                                            <td className="py-2 px-2 text-[10px] text-right"><Money value={getItemSign(item.tipo) * (parseFloat(item.iva) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} /></td>
                                            <td className="py-2 px-2 text-[10px] text-right"><Money value={getItemSign(item.tipo) * (parseFloat(item.retencion) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} /></td>
                                            <td className="py-2 px-2 text-[10px] text-right"><Money value={getItemSign(item.tipo) * (parseFloat(item.percepcion) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} /></td>
                                            <td className="py-2 px-2 text-[10px] text-right"><Money value={getItemSign(item.tipo) * (parseFloat(item.exentas) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} /></td>
                                            <td className="py-2 px-2 text-[11px] font-black text-right">
                                                <Money value={recalcItemTotal(item)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-800'} />
                                            </td>
                                            <td className="py-2 px-2">
                                                <div className="flex gap-1">
                                                    <button onClick={() => openEditItem(item._key)}
                                                        className="p-1 text-slate-600 hover:text-indigo-600 transition-colors" title="Editar">
                                                        <Edit size={13} />
                                                    </button>
                                                    <button onClick={() => removeItem(item._key)}
                                                        className="p-1 text-slate-600 hover:text-rose-500 transition-colors" title="Eliminar">
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                {formItems.length > 0 && (
                                    <tfoot>
                                        <tr className="border-t-2 border-slate-300 bg-slate-50">
                                            <td colSpan="3" className="py-2 px-2 text-[10px] font-black text-slate-600 uppercase">Totales</td>
                                            <td className="py-2 px-2 text-[11px] font-black text-slate-800 text-right"><Money value={totals.gravadas} /></td>
                                            <td className="py-2 px-2 text-[11px] font-black text-slate-800 text-right"><Money value={totals.iva} /></td>
                                            <td className="py-2 px-2 text-[11px] font-black text-slate-800 text-right"><Money value={totals.retencion} /></td>
                                            <td className="py-2 px-2 text-[11px] font-black text-slate-800 text-right"><Money value={totals.percepcion} /></td>
                                            <td className="py-2 px-2 text-[11px] font-black text-slate-800 text-right"><Money value={totals.exentas} /></td>
                                            <td className="py-2 px-2 text-[12px] font-black text-indigo-600 text-right"><Money value={totals.total} /></td>
                                            <td></td>
                                        </tr>
                                    </tfoot>
                                )}
                            </table>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                        <span className="text-[11px] text-slate-400">
                            Presiona <kbd className="px-1 py-0.5 bg-slate-100 font-mono font-bold rounded border text-[10px] text-slate-600">Enter ↵</kbd> para pasar al siguiente campo.
                        </span>
                        <div className="flex justify-end gap-3 ml-auto">
                            <button type="button" onClick={closeForm}
                                className="px-4 py-2 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm">
                                Cancelar
                            </button>
                            <button
                                onClick={handleSave}
                                disabled={isSaving}
                                className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                            >
                                {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                                {isSaving ? 'Guardando...' : (isEditing ? 'Actualizar' : 'Guardar')}
                            </button>
                        </div>
                    </div>
                </div>
            </Modal>

            <Modal
                isOpen={showItemModal}
                onClose={() => { setShowItemModal(false); resetItemForm(); }}
                title={editingItemKey ? 'Editar Documento' : 'Agregar Documento'}
                maxWidth="max-w-lg"
            >
                <div
                    ref={itemFormRef}
                    onKeyDown={(e) => handleEnterKeyNavigation(e, itemFormRef)}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className={`${labelCls} block mb-1`}>Fecha</label>
                            <input ref={itemFechaInputRef} type="date" value={itemForm.fecha}
                                onChange={(e) => updateItemForm('fecha', e.target.value)}
                                className={inputCls} />
                        </div>
                        <div>
                            <label className={`${labelCls} block mb-1`}>Documento</label>
                            <input type="text" value={itemForm.documento}
                                onChange={(e) => updateItemForm('documento', e.target.value)}
                                placeholder="No. documento" className={inputCls} />
                        </div>
                    </div>
                    <div>
                        <label className={`${labelCls} block mb-1`}>Tipo</label>
                        <select value={itemForm.tipo}
                            onChange={(e) => updateItemForm('tipo', e.target.value)}
                            className={inputCls}>
                            <option value="CCF">CCF</option>
                            <option value="NCR">NCR</option>
                        </select>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className={`${labelCls} block mb-1`}>Gravadas</label>
                            <input type="number" step="0.01" min="0" value={itemForm.gravadas}
                                onChange={(e) => updateItemForm('gravadas', e.target.value)}
                                onFocus={(e) => e.target.select()}
                                className={inputCls} />
                        </div>
                        <div>
                            <label className={`${labelCls} block mb-1`}>IVA</label>
                            <input type="number" step="0.01" min="0" value={itemForm.iva}
                                onChange={(e) => updateItemForm('iva', e.target.value)}
                                onFocus={(e) => e.target.select()}
                                className={inputCls} />
                        </div>
                        <div>
                            <label className={`${labelCls} block mb-1`}>Retención</label>
                            <input type="number" step="0.01" min="0" value={itemForm.retencion}
                                onChange={(e) => updateItemForm('retencion', e.target.value)}
                                onFocus={(e) => e.target.select()}
                                className={inputCls} />
                        </div>
                        <div>
                            <label className={`${labelCls} block mb-1`}>Percepción</label>
                            <input type="number" step="0.01" min="0" value={itemForm.percepcion}
                                onChange={(e) => updateItemForm('percepcion', e.target.value)}
                                onFocus={(e) => e.target.select()}
                                className={inputCls} />
                        </div>
                    </div>
                    <div>
                        <label className={`${labelCls} block mb-1`}>Exentas</label>
                        <input type="number" step="0.01" min="0" value={itemForm.exentas}
                            onChange={(e) => updateItemForm('exentas', e.target.value)}
                            onFocus={(e) => e.target.select()}
                            className={inputCls} />
                    </div>
                    <div className="bg-slate-50 rounded-xl px-4 py-3 border border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-500 uppercase">Total</span>
                        <span className="text-lg font-black text-indigo-600">
                            <Money value={recalcItemTotal(itemForm)} />
                        </span>
                    </div>
                    <div className="flex justify-end gap-3 pt-2">
                        <button type="button" onClick={() => { setShowItemModal(false); resetItemForm(); }}
                            className="px-4 py-2 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm">
                            Cancelar
                        </button>
                        <button data-enter-target="true" onClick={saveItem}
                            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20">
                            <Save size={16} />
                            {editingItemKey ? 'Actualizar' : 'Agregar'}
                        </button>
                    </div>
                </div>
            </Modal>

            <Modal
                isOpen={showDeliverModal}
                onClose={() => { setShowDeliverModal(false); setDeliverId(null); }}
                title="Entregar Quedan"
                maxWidth="max-w-md"
            >
                <div
                    ref={deliverFormRef}
                    onKeyDown={(e) => handleEnterKeyNavigation(e, deliverFormRef)}
                    className="space-y-5"
                >
                    {numChequeForDeliver && (
                        <div className="bg-indigo-50 border border-indigo-100 rounded-2xl p-3.5 flex items-center justify-between">
                            <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest">No. Cheque Asignado</span>
                            <span className="text-xs font-black font-mono text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-100 shadow-sm">
                                #{numChequeForDeliver}
                            </span>
                        </div>
                    )}
                    <div>
                        <label className={`${labelCls} block mb-1`}>Fecha de Entrega</label>
                        <input type="date" value={deliverFecha} onChange={(e) => setDeliverFecha(e.target.value)} className={inputCls} />
                    </div>
                    <div className="flex justify-end gap-3 pt-2">
                        <button type="button" onClick={() => { setShowDeliverModal(false); setDeliverId(null); }}
                            className="px-4 py-2 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm">
                            Cancelar
                        </button>
                        <button
                            data-enter-target="true"
                            onClick={handleDeliver}
                            disabled={deliverMutation.isPending}
                            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2 rounded-xl font-bold text-sm transition-all shadow-lg shadow-emerald-600/20 disabled:opacity-50"
                        >
                            {deliverMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Handshake size={16} />}
                            {deliverMutation.isPending ? 'Procesando...' : 'Entregar'}
                        </button>
                    </div>
                </div>
            </Modal>
            <Modal
                isOpen={showDetailModal}
                onClose={closeDetailModal}
                title={`Detalle de Quedan ${detailData?.num_quedan ? '#' + detailData.num_quedan : ''}`}
                maxWidth="max-w-4xl"
            >
                {detailLoading ? (
                    <div className="flex flex-col items-center justify-center py-16">
                        <Loader2 className="animate-spin text-indigo-600 mb-3" size={32} />
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cargando detalle del quedan...</span>
                    </div>
                ) : detailData ? (
                    <div className="space-y-6">
                        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 sm:p-5">
                            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/60">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-400 uppercase">Quedan No.</span>
                                        <span className="text-lg font-black font-mono text-slate-800 tracking-tight">
                                            {detailData.num_quedan || '—'}
                                        </span>
                                    </div>
                                    <p className="text-[11px] font-bold text-slate-500 uppercase mt-0.5">
                                        {detailData.branch_nombre || 'Sucursal no asignada'}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    {(rrsNumChequeMap[detailData.id] || detailData.rrs_num_cheque) && (
                                        <span className="px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border bg-indigo-50 text-indigo-700 border-indigo-200 font-mono shadow-sm">
                                            Cheque #{rrsNumChequeMap[detailData.id] || detailData.rrs_num_cheque}
                                        </span>
                                    )}
                                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                                        detailData.destino === 'P'
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}>
                                        {detailData.destino === 'P' ? 'PISTA' : 'TIENDA'}
                                    </span>
                                    <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                                        detailData.status === 'ENTREGADO'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : detailData.status === 'SOLICITADO'
                                            ? 'bg-violet-50 text-violet-700 border-violet-200'
                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}>
                                        {detailData.status}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-4">
                                <div className="col-span-2 sm:col-span-1">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Proveedor</span>
                                    <p className="text-[12px] font-black text-slate-800 uppercase mt-0.5 truncate" title={detailData.provider_nombre}>
                                        {detailData.provider_nombre || '—'}
                                    </p>
                                    {(detailData.provider_nrc || detailData.provider_nit) && (
                                        <p className="text-[10px] font-bold text-slate-500 font-mono mt-0.5">
                                            {detailData.provider_nrc ? `NRC: ${detailData.provider_nrc}` : ''}
                                            {detailData.provider_nrc && detailData.provider_nit ? ' | ' : ''}
                                            {detailData.provider_nit ? `NIT: ${detailData.provider_nit}` : ''}
                                        </p>
                                    )}
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">No. Cheque</span>
                                    <p className="text-[13px] font-black text-indigo-600 font-mono mt-0.5 tracking-tight">
                                        {rrsNumChequeMap[detailData.id] || detailData.rrs_num_cheque || '—'}
                                    </p>
                                    {detailData.status === 'SOLICITADO' && !(rrsNumChequeMap[detailData.id] || detailData.rrs_num_cheque) && (
                                        <span className="text-[9px] font-bold text-amber-500 italic block mt-0.5">Pendiente en RRS</span>
                                    )}
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Fecha Emisión</span>
                                    <p className="text-[12px] font-bold text-slate-700 mt-0.5">
                                        {formatDate(detailData.fecha)}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Fecha Vencimiento</span>
                                    <p className="text-[12px] font-bold text-slate-700 mt-0.5">
                                        {formatDate(detailData.fecha_vencimiento)}
                                    </p>
                                    <span className="text-[10px] font-semibold text-slate-400">
                                        {detailData.dias_credito || 0} días de crédito
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Fecha de Entrega</span>
                                    <p className="text-[12px] font-bold text-slate-700 mt-0.5">
                                        {detailData.fecha_entrega ? formatDate(detailData.fecha_entrega) : 'No entregado'}
                                    </p>
                                    {detailData.usuario_nombre && (
                                        <span className="text-[10px] font-semibold text-slate-400 block truncate" title={`Registrado por: ${detailData.usuario_nombre}`}>
                                            Por: {detailData.usuario_nombre}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                    Documentos Asociados ({detailData.items?.length || 0})
                                </h4>
                            </div>

                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                                <table className="w-full text-left">
                                    <thead>
                                        <tr className="bg-slate-50 border-b border-slate-200">
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3">Fecha</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3">Documento</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3">Tipo</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">Gravadas</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">IVA</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">Retención</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">Percepción</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">Exentas</th>
                                            <th className="text-[9px] font-bold text-slate-500 uppercase py-2.5 px-3 text-right">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 bg-white">
                                        {(!detailData.items || detailData.items.length === 0) ? (
                                            <tr>
                                                <td colSpan="9" className="text-center py-8 text-xs text-slate-400 font-medium">
                                                    Sin documentos registrados en este quedan.
                                                </td>
                                            </tr>
                                        ) : (
                                            detailData.items.map((item) => (
                                                <tr key={item.id || item._key} className="hover:bg-slate-50/70 transition-colors">
                                                    <td className="py-2.5 px-3 text-[11px] font-bold text-slate-600 whitespace-nowrap">
                                                        {formatDate(item.fecha)}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] font-mono font-bold text-slate-700 whitespace-nowrap">
                                                        {item.documento || '—'}
                                                    </td>
                                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                                        <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${
                                                            item.tipo === 'CCF'
                                                                ? 'bg-blue-50 text-blue-600 border border-blue-100'
                                                                : 'bg-rose-50 text-rose-600 border border-rose-100'
                                                        }`}>
                                                            {item.tipo}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] text-right whitespace-nowrap">
                                                        <Money value={getItemSign(item.tipo) * (parseFloat(item.gravadas) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} />
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] text-right whitespace-nowrap">
                                                        <Money value={getItemSign(item.tipo) * (parseFloat(item.iva) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} />
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] text-right whitespace-nowrap">
                                                        <Money value={getItemSign(item.tipo) * (parseFloat(item.retencion) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} />
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] text-right whitespace-nowrap">
                                                        <Money value={getItemSign(item.tipo) * (parseFloat(item.percepcion) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} />
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] text-right whitespace-nowrap">
                                                        <Money value={getItemSign(item.tipo) * (parseFloat(item.exentas) || 0)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-600'} />
                                                    </td>
                                                    <td className="py-2.5 px-3 text-[11px] font-black text-right whitespace-nowrap">
                                                        <Money value={recalcItemTotal(item)} className={getItemSign(item.tipo) === -1 ? 'text-rose-500' : 'text-slate-800'} />
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                    {detailData.items && detailData.items.length > 0 && (
                                        <tfoot>
                                            <tr className="border-t-2 border-slate-200 bg-slate-50">
                                                <td colSpan="3" className="py-2.5 px-3 text-[10px] font-black text-slate-600 uppercase">
                                                    Totales
                                                </td>
                                                <td className="py-2.5 px-3 text-[11px] font-black text-slate-800 text-right whitespace-nowrap">
                                                    <Money value={detailData.total_gravadas || 0} />
                                                </td>
                                                <td className="py-2.5 px-3 text-[11px] font-black text-slate-800 text-right whitespace-nowrap">
                                                    <Money value={detailData.total_iva || 0} />
                                                </td>
                                                <td className="py-2.5 px-3 text-[11px] font-black text-slate-800 text-right whitespace-nowrap">
                                                    <Money value={detailData.total_retencion || 0} />
                                                </td>
                                                <td className="py-2.5 px-3 text-[11px] font-black text-slate-800 text-right whitespace-nowrap">
                                                    <Money value={detailData.total_percepcion || 0} />
                                                </td>
                                                <td className="py-2.5 px-3 text-[11px] font-black text-slate-800 text-right whitespace-nowrap">
                                                    <Money value={detailData.total_exentas || 0} />
                                                </td>
                                                <td className="py-2.5 px-3 text-[13px] font-black text-indigo-600 text-right whitespace-nowrap">
                                                    <Money value={detailData.total || 0} />
                                                </td>
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={closeDetailModal}
                                className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors text-xs uppercase tracking-wider"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="text-center py-10 text-slate-400 text-sm">
                        No se encontró información del quedan.
                    </div>
                )}
            </Modal>
            <ProviderModal 
                isOpen={isProviderModalOpen}
                onClose={() => {
                    setIsProviderModalOpen(false);
                    setEditingProvider(null);
                }}
                provider={editingProvider}
                onSuccess={(savedProvider) => {
                    if (savedProvider && savedProvider.id) {
                        setCreditProvidersCache(prev => ({ ...prev, [savedProvider.id]: savedProvider }));
                        setFormProviderId(String(savedProvider.id));
                        const dias = Number(savedProvider.dias_credito) || 0;
                        setFormProviderDias(dias);
                        setFormFechaVenc(recalcVenc(formFecha, dias));
                    }
                }}
            />
        </div>
    );
};

export default Quedan;
