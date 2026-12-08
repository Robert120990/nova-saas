import { useState, useRef, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import PdfViewerModal from '../components/ui/PdfViewerModal';
import { 
    Plus, 
    Trash2, 
    History, 
    Search, 
    X,
    Barcode,
    Package,
    Eye,
    XCircle,
    FileSpreadsheet,
    Truck,
    Calculator,
    AlertCircle,
    FileText as FilePdf,
    Settings,
    Edit,
    Zap,
    Calendar,
    Sparkles,
    Loader2,
    QrCode,
    Code,
    Send,
} from 'lucide-react';
import { exportJsonToExcel } from '../utils/excelExport';
import SearchableSelect from '../components/ui/SearchableSelect';
import Table from '../components/ui/Table';
import Pagination from '../components/ui/Pagination';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import { useConfirm } from '../context/ConfirmContext';
import Money, { MoneyInput } from '../components/ui/Money';
import { useDirtyTracker } from '../hooks/useDirtyTracker';
import { unwrapList } from '../utils/apiUtils';
import ProviderModal from '../components/providers/ProviderModal';
import ProductSearchModal from '../components/products/ProductSearchModal';
import QrScanModal from '../components/purchases/QrScanModal';
import PurchaseDetailModal from '../components/purchases/PurchaseDetailModal';
import { getTodayString, formatDate } from '../utils/dateUtils';
import { handleEnterKeyNavigation, focusFieldDeferred } from '../utils/enterNavigation';



const MONTHS = [
    { value: 1, label: '01 - ENE' },
    { value: 2, label: '02 - FEB' },
    { value: 3, label: '03 - MAR' },
    { value: 4, label: '04 - ABR' },
    { value: 5, label: '05 - MAY' },
    { value: 6, label: '06 - JUN' },
    { value: 7, label: '07 - JUL' },
    { value: 8, label: '08 - AGO' },
    { value: 9, label: '09 - SEP' },
    { value: 10, label: '10 - OCT' },
    { value: 11, label: '11 - NOV' },
    { value: 12, label: '12 - DIC' },
];
const currentYearVal = new Date().getFullYear();
const YEARS = Array.from({ length: 9 }, (_, i) => currentYearVal - 4 + i);

const getShortDocType = (name, code) => {
    if (code === '03' || /cr[eé]dito\s+fiscal/i.test(name)) return 'Crédito Fiscal';
    if (code === '01' || /^factura/i.test(name)) return 'Factura';
    if (code === '05' || /nota\s+de\s+cr[eé]dito/i.test(name)) return 'Nota Crédito';
    if (code === '06' || /nota\s+de\s+d[eé]bito/i.test(name)) return 'Nota Débito';
    if (code === '14' || /sujeto\s+excluido/i.test(name)) return 'Sujeto Excluido';
    if (code === '11' || /exportaci[oó]n/i.test(name)) return 'Exportación';
    if (code === '07' || /retenci[oó]n/i.test(name)) return 'Retención';
    if (code === '08' || /liquidaci[oó]n/i.test(name)) return 'Liquidación';
    if (!name) return 'Documento';
    return name.replace(/\s+electr[oó]nic[oa]/gi, '').replace(/^comprobante\s+de\s+/gi, '').trim();
};

const Purchases = () => {
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const DRAFT_KEY = `sipe_purchase_draft_${user?.id || '0'}_${user?.company_id || '0'}_${user?.branch_id || '0'}`;

    const getInitialDraft = () => {
        try {
            const raw = localStorage.getItem(DRAFT_KEY);
            if (!raw) return null;
            return JSON.parse(raw);
        } catch { return null; }
    };
    const initialDraft = getInitialDraft();
    const hasInitialDraft = Boolean(initialDraft && ((initialDraft.selectedItems && initialDraft.selectedItems.length > 0) || initialDraft.providerId || initialDraft.numeroDoc));

    const [activeTab, setActiveTab] = useState(hasInitialDraft ? 'nuevo' : 'historial');
    const [isEditing, setIsEditing] = useState(false);
    const [editingId, setEditingId] = useState(null);
    
    // Header State
    const [branchId, setBranchId] = useState(() => initialDraft?.branchId || (user?.branch_id ? String(user.branch_id) : ''));
    const [providerId, setProviderId] = useState(() => initialDraft?.providerId || '');
    const [isProviderModalOpen, setIsProviderModalOpen] = useState(false);
    const [editingProvider, setEditingProvider] = useState(null);
    const [tipoDocId, setTipoDocId] = useState(() => initialDraft?.tipoDocId || '03'); // Default CCF
    const [emitirDte, setEmitirDte] = useState(false);
    const [condicionId, setCondicionId] = useState(() => initialDraft?.condicionId || '1'); // Default Contado
    const [numeroDoc, setNumeroDoc] = useState(() => initialDraft?.numeroDoc || '');
    const [numControl, setNumControl] = useState(() => initialDraft?.numControl || '');
    const [selloRecepcion, setSelloRecepcion] = useState(() => initialDraft?.selloRecepcion || '');
    const [fecha, setFecha] = useState(() => initialDraft?.fecha || getTodayString());
    const [periodYear, setPeriodYear] = useState(() => initialDraft?.periodYear || new Date().getFullYear());
    const [periodMonth, setPeriodMonth] = useState(() => initialDraft?.periodMonth || (new Date().getMonth() + 1));
    const [observaciones, setObservaciones] = useState(() => initialDraft?.observaciones || '');
    const [numQuedan, setNumQuedan] = useState(() => initialDraft?.numQuedan || '');

    const handleFechaChange = (e) => {
        const val = e.target.value;
        setFecha(val);
        if (val) {
            const parts = val.split('-');
            if (parts.length === 3) {
                const y = parseInt(parts[0], 10);
                const m = parseInt(parts[1], 10);
                if (!isNaN(y) && !isNaN(m)) {
                    setPeriodYear(y);
                    setPeriodMonth(m);
                }
            }
        }
    };

    // Credit Note Specific
    const [docAfectado, setDocAfectado] = useState(() => initialDraft?.docAfectado || '');
    const [fechaAfectada, setFechaAfectada] = useState(() => initialDraft?.fechaAfectada || '');

    // Credit Terms
    const [diasCredito, setDiasCredito] = useState(() => initialDraft?.diasCredito || 0);
    const [fechaVencimiento, setFechaVencimiento] = useState(() => initialDraft?.fechaVencimiento || '');

    // Items State
    const [selectedItems, setSelectedItems] = useState(() => (initialDraft && Array.isArray(initialDraft.selectedItems) ? initialDraft.selectedItems : []));
    
    // Quick Add State
    const [quickBarcode, setQuickBarcode] = useState('');
    const [quickDesc, setQuickDesc] = useState('');
    const [quickCant, setQuickCant] = useState('1');
    const [quickCosto, setQuickCosto] = useState('0');
    const [quickProd, setQuickProd] = useState(null);
    const [isProductModalOpen, setIsProductModalOpen] = useState(false);

    const barcodeInputRef = useRef(null);
    const descInputRef = useRef(null);
    const purchaseFormRef = useRef(null);
    const condicionSelectRef = useRef(null);
    const jsonFileInputRef = useRef(null);
    const aiFileInputRef = useRef(null);

    const focusCondicionPago = () => focusFieldDeferred(condicionSelectRef);
    const [isScanningDte, setIsScanningDte] = useState(false);
    const [recognizeProducts, setRecognizeProducts] = useState(false);

    // QR Mobile Scan State
    const [isQrModalOpen, setIsQrModalOpen] = useState(false);
    const [qrSessionId, setQrSessionId] = useState(null);
    const [qrLanIp, setQrLanIp] = useState(null);
    const [qrLoading, setQrLoading] = useState(false);
    const [qrError, setQrError] = useState(null);
    const [qrStatus, setQrStatus] = useState('pending'); // 'pending' | 'processing' | 'completed' | 'expired' | 'error'

    useEffect(() => {
        if (!isTabActive) return undefined;
        const handleKeyDown = (e) => {
            if (e.key === 'F3') {
                e.preventDefault();
                if (activeTab === 'nuevo') {
                    if (!branchId) {
                        toast.error('Seleccione primero una sucursal');
                    } else {
                        setIsProductModalOpen(true);
                    }
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isTabActive, branchId, activeTab]);
    const qtyInputRef = useRef(null);
    const costInputRef = useRef(null);

    // Summary/Totals State
    const [totals, setTotals] = useState({
        nosujeta: 0,
        exenta: 0,
        gravada: 0,
        iva: 0,
        retencion: 0,
        percepcion: 0,
        fovial: 0,
        cotrans: 0,
        total: 0
    });

    const [manualRetencion, setManualRetencion] = useState('');
    const [manualPercepcion, setManualPercepcion] = useState('');
    const [manualNosujeta, setManualNosujeta] = useState('');
    const [manualExenta, setManualExenta] = useState('');
    const [manualFovial, setManualFovial] = useState('');
    const [manualCotrans, setManualCotrans] = useState('');
    const [isRetDirty, setIsRetDirty] = useState(false);
    const [isPercDirty, setIsPercDirty] = useState(false);
    const [isFovialDirty, setIsFovialDirty] = useState(false);
    const [isCotransDirty, setIsCotransDirty] = useState(false);

    const [historySearch, setHistorySearch] = useState('');
    const [historyPage, setHistoryPage] = useState(1);
    const [viewingPurchase, setViewingPurchase] = useState(null);
    const limit = 10;

    // PDF Report Modal State
    const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
    const [pdfUrl, setPdfUrl] = useState(null);
    const [isLoadingPdf, setIsLoadingPdf] = useState(false);
    const [pdfError, setPdfError] = useState(null);

    useEffect(() => {
        return () => {
            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        };
    }, [pdfUrl]);

    useDirtyTracker('compras', selectedItems.length > 0 || providerId || numeroDoc || numControl || selloRecepcion || numQuedan);

    // Auto-guardado de borrador de compra en localStorage
    useEffect(() => {
        if (!user?.id || !user?.company_id || isEditing) return;
        const hasData = (selectedItems && selectedItems.length > 0) || providerId || numeroDoc || numControl || selloRecepcion || numQuedan;
        if (hasData) {
            try {
                const draft = {
                    branchId,
                    providerId,
                    tipoDocId,
                    condicionId,
                    numeroDoc,
                    numControl,
                    selloRecepcion,
                    fecha,
                    periodYear,
                    periodMonth,
                    observaciones,
                    numQuedan,
                    docAfectado,
                    fechaAfectada,
                    diasCredito,
                    fechaVencimiento,
                    selectedItems,
                    savedAt: Date.now()
                };
                localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
            } catch (e) {
                console.warn('Error guardando borrador de compra:', e);
            }
        } else {
            localStorage.removeItem(DRAFT_KEY);
        }
    }, [selectedItems, providerId, numeroDoc, numControl, selloRecepcion, numQuedan, branchId, tipoDocId, condicionId, fecha, periodYear, periodMonth, observaciones, docAfectado, fechaAfectada, diasCredito, fechaVencimiento, DRAFT_KEY, user?.id, user?.company_id, isEditing]);

    // Notificar al montar si se restauró borrador de compra
    useEffect(() => {
        if (hasInitialDraft) {
            toast.info('Borrador de compra recuperado automáticamente', {
                id: 'purchase-draft-restored',
                duration: 3500
            });
        }
    }, []);

    // Queries
    const { data: currentCompany } = useQuery({
        queryKey: ['company', user?.company_id],
        queryFn: async () => unwrapList(await axios.get(`/api/companies`)).find(c => c.id == user?.company_id),
        enabled: !!user?.company_id
    });

    const [providersCache, setProvidersCache] = useState({});

    const loadProvidersOptions = async (search, page) => {
        const { data } = await axios.get('/api/providers', {
            params: { search: search || undefined, page, limit: 50 }
        });
        if (data?.data?.length) {
            setProvidersCache(prev => {
                const next = { ...prev };
                data.data.forEach(p => { next[p.id] = p; });
                return next;
            });
        }
        return data;
    };

    const selectedProvider = useMemo(() => {
        if (!providerId) return null;
        return providersCache[parseInt(providerId)] || null;
    }, [providersCache, providerId]);

    useEffect(() => {
        if (!selectedProvider) return;
        if (selectedProvider.es_credito) {
            setCondicionId('2');
        } else {
            setCondicionId(prev => prev === '2' ? '1' : prev);
        }
    }, [selectedProvider]);

    useEffect(() => {
        if (condicionId === '2' && fecha && selectedProvider) {
            const dias = Number(selectedProvider.dias_credito) || 0;
            setDiasCredito(dias);
            if (dias > 0) {
                const d = new Date(fecha);
                d.setDate(d.getDate() + dias);
                setFechaVencimiento(d.toISOString().split('T')[0]);
            } else {
                setFechaVencimiento('');
            }
        } else if (condicionId !== '2') {
            setDiasCredito(0);
            setFechaVencimiento('');
        }
    }, [condicionId, fecha, selectedProvider]);

    const { data: branches = [] } = useQuery({
        queryKey: ['branches', user?.company_id],
        queryFn: async () => unwrapList(await axios.get('/api/branches'))
    });

    const { data: tipoDocs = [] } = useQuery({
        queryKey: ['catalog', '002'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/cat_002_tipo_dte'))
    });

    const { data: condiciones = [] } = useQuery({
        queryKey: ['catalog', '016'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/cat_016_condicion_operacion'))
    });

    const applyExtractedDteData = (data) => {
        if (!data) return;

        let filledFields = [];

        // 1. Código de Generación / Documento
        if (data.codigo_generacion) {
            setNumeroDoc(data.codigo_generacion.toUpperCase().trim());
            filledFields.push('Cód. Generación');
        }

        // 2. Número de Control
        if (data.numero_control) {
            setNumControl(data.numero_control.toUpperCase().trim());
            filledFields.push('Núm. Control');
        }

        // 3. Sello de Recepción
        if (data.sello_recepcion) {
            setSelloRecepcion(data.sello_recepcion.toUpperCase().trim());
            filledFields.push('Sello');
        }

        // 4. Tipo de Documento
        if (data.tipo_documento_id && tipoDocs?.length) {
            const foundType = tipoDocs.find(t => t.code === data.tipo_documento_id);
            if (foundType) {
                setTipoDocId(data.tipo_documento_id);
                filledFields.push('Tipo Doc');
            }
        }

        // 5. Fecha de Emisión
        if (data.fecha_emision) {
            setFecha(data.fecha_emision);
            handleFechaChange({ target: { value: data.fecha_emision } });
            filledFields.push('Fecha');
        }

        // 6. Proveedor
        if (data.matchedProvider) {
            setProviderId(String(data.matchedProvider.id));
            setProvidersCache(prev => ({ ...prev, [data.matchedProvider.id]: data.matchedProvider }));
            if (data.matchedProvider.isNewlyCreated) {
                filledFields.push(`Proveedor Creado (${data.matchedProvider.nombre})`);
                toast.success(`Proveedor registrado automáticamente en el catálogo: ${data.matchedProvider.nombre}`, { duration: 6000 });
            } else {
                filledFields.push(`Proveedor (${data.matchedProvider.nombre})`);
            }
        } else if (data.emisor?.nombre) {
            toast.info(`Emisor detectado: ${data.emisor.nombre}${data.emisor.nit ? ` (NIT: ${data.emisor.nit})` : ''}.`);
        }

        // 7. Productos / Líneas de detalle de la compra
        if (data.items && Array.isArray(data.items) && data.items.length > 0) {
            const newItems = data.items.map(it => {
                const prod = it.matchedProduct;
                const cant = parseFloat(it.cantidad || 1);
                const precio = parseFloat(it.precio_unitario || (it.total ? it.total / cant : 0));
                const tot = parseFloat(it.total || (cant * precio));
                if (prod) {
                    return {
                        uid: `prod_${prod.id}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        product_id: prod.id,
                        nombre: prod.nombre,
                        codigo: prod.codigo,
                        tipo_combustible: prod.tipo_combustible || 0,
                        cantidad: cant,
                        precio_unitario: precio,
                        total: tot
                    };
                } else {
                    return {
                        uid: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                        product_id: null,
                        nombre: (it.descripcion || 'ÍTEM').toUpperCase(),
                        codigo: it.codigo || '—',
                        tipo_combustible: 0,
                        cantidad: cant,
                        precio_unitario: precio,
                        total: tot
                    };
                }
            });
            setSelectedItems(newItems);
            filledFields.push(`${newItems.length} Producto(s)`);
        }

        // 8. Impuestos especiales de combustible (FOVIAL / COTRANS)
        if (data.totales?.fovial) {
            const fov = parseFloat(data.totales.fovial) || 0;
            if (fov > 0) {
                setManualFovial(String(fov));
                setIsFovialDirty(true);
                filledFields.push(`FOVIAL ($${fov.toFixed(2)})`);
            }
        }
        if (data.totales?.cotrans) {
            const cot = parseFloat(data.totales.cotrans) || 0;
            if (cot > 0) {
                setManualCotrans(String(cot));
                setIsCotransDirty(true);
                filledFields.push(`COTRANS ($${cot.toFixed(2)})`);
            }
        }

        if (filledFields.length > 0) {
            toast.success(`Datos detectados: ${filledFields.join(', ')}`, { duration: 6000 });
        } else {
            toast.info('No se detectaron campos de DTE legibles en la imagen.');
        }
    };

    const handleScanDteFile = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        e.target.value = '';
        setIsScanningDte(true);
        const loadingToast = toast.loading('Analizando factura / DTE con Inteligencia Artificial...');

        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('recognizeItems', recognizeProducts ? 'true' : 'false');

            const res = await axios.post('/api/purchases/scan-dte', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            const data = res.data?.data;
            if (!data) throw new Error('No se pudieron extraer datos del documento');

            applyExtractedDteData(data);
            toast.dismiss(loadingToast);

        } catch (err) {
            console.error('Error al escanear DTE:', err);
            toast.dismiss(loadingToast);
            toast.error(err.response?.data?.message || 'Error al procesar la imagen con IA');
        } finally {
            setIsScanningDte(false);
        }
    };

    const handleOpenQrModal = async () => {
        setIsQrModalOpen(true);
        setQrLoading(true);
        setQrError(null);
        setQrStatus('pending');
        setQrSessionId(null);

        try {
            const res = await axios.post('/api/purchases/scan-session', { branch_id: branchId });
            if (res.data.success && res.data.sessionId) {
                setQrSessionId(res.data.sessionId);
                setQrLanIp(res.data.lanIp || null);
            } else {
                throw new Error(res.data.message || 'Error al generar sesión');
            }
        } catch (err) {
            console.error('Error al crear sesión QR:', err);
            setQrError(err.response?.data?.message || err.message || 'Error al generar código QR');
        } finally {
            setQrLoading(false);
        }
    };

    const handleCloseQrModal = () => {
        setIsQrModalOpen(false);
        setQrSessionId(null);
        setQrStatus('pending');
        setQrError(null);
    };

    useEffect(() => {
        let intervalId;
        if (isQrModalOpen && qrSessionId) {
            intervalId = setInterval(async () => {
                try {
                    const res = await axios.get(`/api/purchases/scan-session/${qrSessionId}`);
                    const { status, data, error } = res.data;
                    setQrStatus(status);

                    if (status === 'completed' && data) {
                        clearInterval(intervalId);
                        setIsQrModalOpen(false);
                        setQrSessionId(null);
                        applyExtractedDteData(data);
                        toast.success('¡DTE recibido y procesado desde el teléfono con éxito!');
                    } else if (status === 'error') {
                        setQrError(error || 'Error al procesar la imagen con IA. Puedes reintentar desde el teléfono.');
                    } else if (status === 'expired') {
                        clearInterval(intervalId);
                        setQrError('La sesión de escaneo ha expirado');
                    }
                } catch (err) {
                    if (err.response?.status === 404 || err.response?.status === 410) {
                        clearInterval(intervalId);
                        setQrStatus('expired');
                        setQrError('La sesión de escaneo ha expirado o no es válida.');
                    }
                }
            }, 2000);
        }

        return () => {
            if (intervalId) clearInterval(intervalId);
        };
    }, [isQrModalOpen, qrSessionId, tipoDocs]);

    const { data: purchasesData = { data: [], total: 0, totalItems: 0, totalPages: 0 }, isLoading: loadingHistory } = useQuery({
        queryKey: ['purchases', historySearch, historyPage, branchId],
        queryFn: async () => (await axios.get('/api/purchases', { 
            params: { search: historySearch, page: historyPage, limit, branch_id: branchId || undefined }
        })).data,
        enabled: activeTab === 'historial'
    });

    const { data: purchaseDetail, isLoading: loadingDetail } = useQuery({
        queryKey: ['purchase-detail', viewingPurchase?.id],
        queryFn: async () => (await axios.get(`/api/purchases/${viewingPurchase.id}`)).data,
        enabled: !!viewingPurchase?.id
    });

    const { data: activePeriod } = useQuery({
        queryKey: ['active-period', user?.company_id],
        queryFn: async () => {
            const resp = await axios.get('/api/period-purchases');
            return resp.data;
        },
        retry: false
    });

    const { data: taxSettings = [] } = useQuery({
        queryKey: ['tax-settings'],
        queryFn: async () => unwrapList(await axios.get('/api/taxes')),
    });

    // Mutations
    const createMutation = useMutation({
        mutationFn: (data) => axios.post('/api/purchases', data),
        onSuccess: () => {
            toast.success('Compra registrada correctamente');
            resetForm();
            setActiveTab('historial');
            try { localStorage.removeItem(DRAFT_KEY); } catch {}
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['purchase-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            queryClient.invalidateQueries({ queryKey: ['cxp'] });
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al procesar')
    });
    
    const updateMutation = useMutation({
        mutationFn: ({ id, data }) => axios.put(`/api/purchases/${id}`, data),
        onSuccess: () => {
            toast.success('Compra actualizada correctamente');
            resetForm();
            setActiveTab('historial');
            try { localStorage.removeItem(DRAFT_KEY); } catch {}
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['purchase-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            queryClient.invalidateQueries({ queryKey: ['cxp'] });
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al actualizar')
    });

    const voidMutation = useMutation({
        mutationFn: (id) => axios.post(`/api/purchases/${id}/void`),
        onSuccess: () => {
            toast.success('Compra anulada correctamente');
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['purchase-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            queryClient.invalidateQueries({ queryKey: ['cxp'] });
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al anular')
    });

    const handleVoidPurchase = async (id) => {
        const ok = await confirm({
            title: '¿Anular compra?',
            message: 'El stock afectado será revertido automáticamente. Esta acción no se puede deshacer.',
            confirmLabel: 'Sí, anular',
            variant: 'warning',
        });
        if (ok) voidMutation.mutate(id);
    };

    // Tax Logic SV
    useEffect(() => {
        let gravada = 0;
        let autoFovial = 0;
        let autoCotrans = 0;

        selectedItems.forEach(item => {
            const qty = parseFloat(item.cantidad) || 0;
            const cost = parseFloat(item.precio_unitario) || 0;
            gravada += qty * cost;

            if (item.tipo_combustible > 0) {
                autoFovial += qty * parseFloat(taxSettings?.fovial_rate || 0.20);
                autoCotrans += qty * parseFloat(taxSettings?.cotrans_rate || 0.10);
            }
        });
        gravada = Math.round(gravada * 100) / 100;
        autoFovial = Math.round(autoFovial * 100) / 100;
        autoCotrans = Math.round(autoCotrans * 100) / 100;

        const esFactura = tipoDocId === '01';
        const esSujetoExcluido = tipoDocId === '14';
        const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;
        const iva = (selectedProvider?.exento_iva || esFactura || esSujetoExcluido) ? 0 : Math.round(gravada * ivaRate * 100) / 100;

        // Auto Retención y Percepción
        let autoRetencion = 0;
        if (esSujetoExcluido) {
            // Sujeto Excluido aplica retención del 10% de Impuesto sobre la Renta (ISR)
            autoRetencion = Math.round(gravada * 0.10 * 100) / 100;
        } else {
            const nosAgenteRetencion = currentCompany?.tipo_contribuyente === 'Grande';
            const proveedNoGC = !selectedProvider?.es_gran_contribuyente;
            const retencionRate = parseFloat(taxSettings?.retencion_rate || 1) / 100;
            if (nosAgenteRetencion && proveedNoGC && gravada >= 100 && (tipoDocId === '03' || tipoDocId === '05')) {
                autoRetencion = Math.round(gravada * retencionRate * 100) / 100;
            }
        }

        let autoPercepcion = 0;
        const proveedAgentePerc = selectedProvider?.es_gran_contribuyente;
        const nosNoGC = currentCompany?.tipo_contribuyente !== 'Grande';
        const percepcionRate = parseFloat(taxSettings?.percepcion_rate || 1) / 100;
        if (proveedAgentePerc && nosNoGC && (tipoDocId === '03' || tipoDocId === '05')) {
            autoPercepcion = Math.round(gravada * percepcionRate * 100) / 100;
        }

        // Si no han sido editados manualmente, sincronizar con el cálculo automático
        if (!isFovialDirty) {
            setManualFovial(autoFovial > 0 ? String(autoFovial) : '');
        }
        if (!isCotransDirty) {
            setManualCotrans(autoCotrans > 0 ? String(autoCotrans) : '');
        }
        if (!isRetDirty) {
            setManualRetencion(autoRetencion > 0 ? String(autoRetencion) : '');
        }
        if (!isPercDirty) {
            setManualPercepcion(autoPercepcion > 0 ? String(autoPercepcion) : '');
        }

        const effectiveFovial = isFovialDirty ? (parseFloat(manualFovial) || 0) : autoFovial;
        const effectiveCotrans = isCotransDirty ? (parseFloat(manualCotrans) || 0) : autoCotrans;
        const effectiveRetencion = isRetDirty ? (parseFloat(manualRetencion) || 0) : autoRetencion;
        const effectivePercepcion = isPercDirty ? (parseFloat(manualPercepcion) || 0) : autoPercepcion;
        const effectiveNosujeta = parseFloat(manualNosujeta) || 0;
        const effectiveExenta = parseFloat(manualExenta) || 0;

        const isExentoProv = Boolean(selectedProvider?.exento_iva);
        const baseGravada = isExentoProv ? 0 : gravada;
        const baseExenta = isExentoProv ? (effectiveExenta + gravada) : effectiveExenta;

        const finalTotal = baseGravada + iva + effectiveFovial + effectiveCotrans + effectiveNosujeta + baseExenta - effectiveRetencion + effectivePercepcion;

        setTotals({
            gravada: baseGravada,
            iva,
            retencion: effectiveRetencion,
            percepcion: effectivePercepcion,
            fovial: effectiveFovial,
            cotrans: effectiveCotrans,
            nosujeta: effectiveNosujeta,
            exenta: baseExenta,
            total: Math.round(finalTotal * 100) / 100
        });

    }, [selectedItems, tipoDocId, selectedProvider, currentCompany, manualRetencion, manualPercepcion, manualNosujeta, manualExenta, manualFovial, manualCotrans, isFovialDirty, isCotransDirty, isRetDirty, isPercDirty, taxSettings]);

    const handleSelectProduct = (product) => {
        setQuickProd(product);
        setQuickBarcode(product.codigo || '');
        setQuickDesc(product.nombre || '');
        setQuickCosto(product.costo || '0');
        setIsProductModalOpen(false);
        setTimeout(() => qtyInputRef.current?.focus(), 100);
    };

    const handleClearQuickProduct = () => {
        setQuickProd(null);
        setQuickBarcode('');
        setQuickDesc('');
        setQuickCosto('0');
        setQuickCant('1');
        setTimeout(() => descInputRef.current?.focus(), 100);
    };

    const performBarcodeLookup = async () => {
        if (!quickBarcode) return;
        if (!branchId) return toast.error('Seleccione primero una sucursal');

        try {
            const { data } = await axios.get(`/api/products/lookup/${encodeURIComponent(quickBarcode.trim())}`, { params: { branch_id: branchId } });
            if (data.status !== 'activo') {
                setQuickBarcode('');
                return toast.error('El producto seleccionado se encuentra inactivo');
            }
            setQuickProd(data);
            setQuickDesc(data.nombre || '');
            setQuickCosto(data.costo || '0');
            qtyInputRef.current?.focus();
        } catch {
            toast.error('Producto no encontrado');
            setQuickBarcode('');
        }
    };

    const handleBarcodeSubmit = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (quickBarcode.trim()) {
                performBarcodeLookup();
            } else if (!quickProd && descInputRef.current) {
                descInputRef.current.focus();
            } else {
                qtyInputRef.current?.focus();
            }
        }
    };

    const handleAddQuick = () => {
        const qty = parseFloat(quickCant);
        const cost = parseFloat(quickCosto);
        const desc = (quickProd ? quickProd.nombre : quickDesc).trim();

        if (!desc && !quickProd) return toast.error('Ingrese una descripción o seleccione un producto');
        if (isNaN(qty) || qty <= 0) return toast.error('Cantidad inválida');
        if (isNaN(cost) || cost < 0) return toast.error('Costo inválido');

        if (quickProd) {
            const existing = selectedItems.find(i => i.product_id === quickProd.id);
            if (existing) {
                setSelectedItems(selectedItems.map(i => i.uid === existing.uid ? { 
                    ...i, 
                    cantidad: i.cantidad + qty,
                    precio_unitario: cost,
                    total: Math.round((i.cantidad + qty) * cost * 100) / 100
                } : i));
            } else {
                setSelectedItems([...selectedItems, {
                    uid: `prod_${quickProd.id}_${Date.now()}`,
                    product_id: quickProd.id,
                    nombre: quickProd.nombre,
                    codigo: quickProd.codigo,
                    tipo_combustible: quickProd.tipo_combustible || 0,
                    cantidad: qty,
                    precio_unitario: cost,
                    total: Math.round(qty * cost * 100) / 100
                }]);
            }
        } else {
            // Ítem sin código (solo descripción, cantidad y costo)
            setSelectedItems([...selectedItems, {
                uid: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                product_id: null,
                nombre: desc.toUpperCase(),
                codigo: '—',
                tipo_combustible: 0,
                cantidad: qty,
                precio_unitario: cost,
                total: Math.round(qty * cost * 100) / 100
            }]);
        }

        setQuickBarcode(''); 
        setQuickProd(null); 
        setQuickDesc(''); 
        setQuickCant('1'); 
        setQuickCosto('0');
        barcodeInputRef.current?.focus();
    };

    const updateItem = (uid, field, value) => {
        setSelectedItems(selectedItems.map(item => {
            if (item.uid === uid) {
                const updated = { ...item, [field]: value };
                if (field === 'cantidad' || field === 'precio_unitario') {
                    const c = parseFloat(updated.cantidad) || 0;
                    const p = parseFloat(updated.precio_unitario) || 0;
                    updated.total = Math.round(c * p * 100) / 100;
                }
                return updated;
            }
            return item;
        }));
    };

    const removeItem = (uid) => {
        setSelectedItems(selectedItems.filter(item => item.uid !== uid));
    };

    const resetForm = () => {
        setSelectedItems([]); setNumeroDoc(''); setNumControl(''); setSelloRecepcion(''); setNumQuedan(''); setObservaciones('');
        setDocAfectado(''); setFechaAfectada('');
        setDiasCredito(0); setFechaVencimiento('');
        setManualRetencion(''); setManualPercepcion(''); setManualNosujeta(''); setManualExenta('');
        setManualFovial(''); setManualCotrans('');
        setIsRetDirty(false); setIsPercDirty(false); setIsFovialDirty(false); setIsCotransDirty(false);
        setEmitirDte(false);
        setQuickBarcode(''); setQuickProd(null); setQuickDesc(''); setQuickCant('1'); setQuickCosto('0');
        const today = getTodayString();
        setFecha(today);
        const [y, m] = today.split('-').map(Number);
        setPeriodYear(y);
        setPeriodMonth(m);
        setIsEditing(false); setEditingId(null);
        try { localStorage.removeItem(DRAFT_KEY); } catch {}
    };

    const handleFileChange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                let json = JSON.parse(event.target.result);
                
                // Support both direct DTE and wrapped structures
                if (!json.identificacion && json.dte) json = json.dte;
                if (!json.identificacion && json.data) json = json.data;

                if (!json.identificacion) {
                    return toast.error("El archivo no parece ser un DTE válido de El Salvador.");
                }

                toast.info("Procesando DTE...");

                // 1. Basic Metadata
                if (json.identificacion) {
                    setFecha(json.identificacion.fecEmi || new Date().toISOString().split('T')[0]);
                    setNumeroDoc(json.identificacion.codigoGeneracion || json.identificacion.numeroControl || '');
                    setNumControl(json.identificacion.numeroControl || '');
                    if (json.identificacion.tipoDte) setTipoDocId(json.identificacion.tipoDte);
                }

                const importedSello = json.respuestaHacienda?.selloRecibido || json.selloRecepcion || json.selloRecibido || '';
                if (importedSello) {
                    setSelloRecepcion(importedSello);
                }

                // 2. Identify Provider
                if (json.emisor) {
                    const nit = json.emisor.nit?.replace(/\D/g, '');
                    const nrc = json.emisor.nrc?.replace(/\D/g, '');
                    
                    const found = await (async () => {
                        if (!nit && !nrc) return null;
                        try {
                            const { data: res } = await axios.get('/api/providers', {
                                params: { search: nit || nrc, limit: 50 }
                            });
                            const match = (res.data || []).find(p => {
                                const pNit = p.nit?.replace(/\D/g, '');
                                const pNrc = p.nrc?.replace(/\D/g, '');
                                return (nit && pNit === nit) || (nrc && pNrc === nrc);
                            });
                            if (match) setProvidersCache(prev => ({ ...prev, [match.id]: match }));
                            return match || null;
                        } catch { return null; }
                    })();

                    if (found) {
                        setProviderId(found.id);
                        toast.success(`Proveedor: ${found.nombre}`);
                    } else {
                        toast.error(`Proveedor NO encontrado: NIT ${json.emisor.nit || 'desconocido'}. Debe seleccionarlo o crearlo.`, { duration: 6000 });
                        setProviderId('');
                    }
                } else {
                    toast.warning("No se encontró información del emisor en el DTE.");
                }

                // 3. Process Items
                const body = json.cuerpoDocumento;
                if (body && Array.isArray(body)) {
                    const newItems = [];
                    const missingProducts = [];
                    let matchedCount = 0;

                    for (const item of body) {
                        const code = (item.codigo || '').trim().toUpperCase();
                        const desc = (item.descripcion || '').trim();
                        let prod = null;
                        if (code && branchId) {
                            try {
                                const { data } = await axios.get(`/api/products/lookup/${encodeURIComponent(code)}`, { params: { branch_id: branchId } });
                                prod = data;
                            } catch { prod = null; }
                        }

                        // Búsqueda secundaria por descripción en catálogo si no hubo coincidencia por código
                        if (!prod && desc && desc.length > 2 && branchId) {
                            try {
                                const { data: searchRes } = await axios.get('/api/products', {
                                    params: { search: desc, limit: 5, branch_id: branchId, status: 'activo' }
                                });
                                const exactMatch = (searchRes?.data || []).find(p => 
                                    (p.nombre || '').trim().toLowerCase() === desc.toLowerCase() ||
                                    (p.descripcion || '').trim().toLowerCase() === desc.toLowerCase()
                                );
                                if (exactMatch) {
                                    prod = exactMatch;
                                }
                            } catch { prod = null; }
                        }
                        
                        if (prod) {
                            newItems.push({
                                uid: `prod_${prod.id}_${Date.now()}_${Math.random()}`,
                                product_id: prod.id,
                                nombre: prod.nombre,
                                codigo: prod.codigo,
                                tipo_combustible: prod.tipo_combustible || 0,
                                cantidad: parseFloat(item.cantidad || 0),
                                precio_unitario: parseFloat(item.precioUni || 0),
                                total: (parseFloat(item.cantidad || 0) * parseFloat(item.precioUni || 0))
                            });
                            matchedCount++;
                        } else {
                            newItems.push({
                                uid: `custom_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                                product_id: null,
                                nombre: (item.descripcion || 'ÍTEM SIN CÓDIGO').toUpperCase(),
                                codigo: code || '—',
                                tipo_combustible: 0,
                                cantidad: parseFloat(item.cantidad || 0),
                                precio_unitario: parseFloat(item.precioUni || 0),
                                total: (parseFloat(item.cantidad || 0) * parseFloat(item.precioUni || 0))
                            });
                            missingProducts.push(code || item.descripcion);
                        }
                    }

                    if (newItems.length > 0) {
                        setSelectedItems(newItems);
                        setActiveTab('nuevo');
                        if (missingProducts.length > 0) {
                            toast.success(`Se cargaron ${matchedCount} productos del catálogo y ${missingProducts.length} ítems sin código.`, { duration: 6000 });
                        } else {
                            toast.success(`Se cargaron ${matchedCount} productos.`);
                        }
                    }

                    if (missingProducts.length > 0) {
                        toast.error(`Atención: ${missingProducts.length} ítems no coinciden con su catálogo: ${missingProducts.join(', ')}`, { duration: 8000 });
                    }
                } else {
                    toast.warning("El DTE no contiene una lista de ítems válida.");
                }

                // 4. Totals (Override with fiscal precision)
                if (json.resumen) {
                    const ret = parseFloat(json.resumen.retencionValue || json.resumen.totalRetencion || 0);
                    const nos = parseFloat(json.resumen.totalNoSuj || 0);
                    const exe = parseFloat(json.resumen.totalExenta || 0);
                    if (ret > 0) { setManualRetencion(String(ret)); setIsRetDirty(true); }
                    if (nos > 0) { setManualNosujeta(String(nos)); }
                    if (exe > 0) { setManualExenta(String(exe)); }

                    if (json.resumen.tributos && Array.isArray(json.resumen.tributos)) {
                        const fov = json.resumen.tributos.find(t => String(t.codigo).toUpperCase() === 'D1')?.valor || 0;
                        const cot = json.resumen.tributos.find(t => String(t.codigo).toUpperCase() === 'C8')?.valor || 0;
                        if (parseFloat(fov) > 0) {
                            setManualFovial(String(parseFloat(fov)));
                            setIsFovialDirty(true);
                        }
                        if (parseFloat(cot) > 0) {
                            setManualCotrans(String(parseFloat(cot)));
                            setIsCotransDirty(true);
                        }
                    }
                }

                toast.info("Importación completada.");
            } catch (err) {
                console.error("DTE Import Error:", err);
                toast.error("Error crítico al leer el archivo. Verifique el formato JSON.");
            }
        };
        reader.readAsText(file);
        e.target.value = null; 
    };

    const handleSubmit = async () => {
        if (!branchId) return toast.error('Seleccione una sucursal');
        if (!providerId) return toast.error('Seleccione un proveedor');
        const isSujetoExcluido = tipoDocId === '14';
        if (!numeroDoc && !(isSujetoExcluido && emitirDte)) return toast.error('Ingrese el número de documento o factura');
        if (tipoDocId === '06' && !docAfectado) return toast.error('Documento afectado es requerido para Notas de Crédito');
        if (selectedItems.length === 0) return toast.error('Agregue productos');

        // Validar si existen productos sin vincular al catálogo de inventario
        const unlinkedItems = selectedItems.filter(it => !it.product_id);
        if (unlinkedItems.length > 0) {
            const sampleNames = unlinkedItems.slice(0, 3).map(it => `«${it.nombre}»`).join(', ');
            const more = unlinkedItems.length > 3 ? ` y ${unlinkedItems.length - 3} más` : '';
            const ok = await confirm({
                title: 'Productos sin vincular al catálogo',
                message: `Atención: Hay ${unlinkedItems.length} producto(s) sin código vinculado al inventario (${sampleNames}${more}).\n\nEstos ítems se guardarán como detalle contable de la compra, pero NO generarán entradas en el Kárdex ni aumentarán las existencias de inventario.\n\n¿Desea registrar la compra de todas formas?`,
                confirmLabel: 'Sí, guardar sin inventario',
                cancelLabel: 'Revisar y vincular',
                variant: 'warning'
            });
            if (!ok) return;
        }

        const d = fecha ? new Date(fecha) : new Date();
        const docYear = !isNaN(d.getTime()) ? d.getFullYear() : new Date().getFullYear();
        const docMonth = !isNaN(d.getTime()) ? d.getMonth() + 1 : new Date().getMonth() + 1;
        let finalPeriodYear = periodYear || activePeriod?.year || docYear;
        let finalPeriodMonth = periodMonth || activePeriod?.month || docMonth;

        if (finalPeriodYear < docYear || (finalPeriodYear === docYear && finalPeriodMonth < docMonth)) {
            finalPeriodYear = docYear;
            finalPeriodMonth = docMonth;
        }

        const docNumCalculated = (numeroDoc || '').trim().toUpperCase() || (isSujetoExcluido && emitirDte ? 'DTE-14-PENDIENTE' : '');

        const payload = {
            branch_id: branchId, provider_id: providerId, fecha, numero_documento: docNumCalculated,
            numero_control: (numControl || '').trim().toUpperCase() || null,
            sello_recepcion: (selloRecepcion || '').trim().toUpperCase() || null,
            num_quedan: (numQuedan || '').trim().toUpperCase() || null,
            tipo_documento_id: tipoDocId, condicion_operacion_id: condicionId, observaciones,
            emitir_dte: isSujetoExcluido && emitirDte && !isEditing,
            dias_credito: diasCredito, fecha_vencimiento: fechaVencimiento || null,
            total_nosujeta: totals.nosujeta, total_exenta: totals.exenta, total_gravada: totals.gravada,
            iva: totals.iva, retencion: totals.retencion, percepcion: totals.percepcion, 
            fovial: totals.fovial, cotrans: totals.cotrans, monto_total: totals.total,
            documento_afectado: docAfectado, fecha_afectada: fechaAfectada,
            period_year: finalPeriodYear, period_month: finalPeriodMonth,
            items: selectedItems.map(it => ({
                product_id: it.product_id || null,
                codigo: it.codigo && it.codigo !== '—' ? it.codigo : null,
                nombre: it.nombre,
                descripcion: it.nombre,
                tipo_item: it.tipo_item || 1,
                cantidad: it.cantidad,
                precio_unitario: it.precio_unitario,
                total: it.total
            }))
        };

        if (isEditing && editingId) {
            updateMutation.mutate({ id: editingId, data: payload });
        } else {
            createMutation.mutate(payload);
        }
    };

    const handleViewPurchaseDtePdf = async (purchaseId) => {
        try {
            const response = await axios.get(`/api/purchases/${purchaseId}/dte-pdf`, {
                responseType: 'blob'
            });
            const blob = new Blob([response.data], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            window.open(url, '_blank');
        } catch (error) {
            toast.error('Error al visualizar la Representación Gráfica del DTE-14');
        }
    };

    const handleDownloadPurchaseJson = async (purchaseId, docNumero) => {
        try {
            const response = await axios.get(`/api/purchases/${purchaseId}/dte-json`);
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(response.data, null, 2));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            downloadAnchor.setAttribute("download", `DTE-14-${docNumero || purchaseId}.json`);
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();
            toast.success('JSON descargado correctamente');
        } catch (error) {
            toast.error('Error al descargar JSON DTE');
        }
    };

    const handleEmitPurchaseDte = async (purchaseId) => {
        const loadingToast = toast.loading('Transmitiendo DTE-14 a Hacienda...');
        try {
            const res = await axios.post(`/api/purchases/${purchaseId}/emit-dte`);
            toast.dismiss(loadingToast);
            if (res.data?.success || res.data?.data) {
                toast.success(`DTE-14 emitido con éxito. Estado: ${res.data?.data?.estado || 'PROCESADO'}`);
                queryClient.invalidateQueries({ queryKey: ['purchases'] });
            } else {
                toast.error(res.data?.message || 'Error al emitir DTE');
            }
        } catch (error) {
            toast.dismiss(loadingToast);
            toast.error(error.response?.data?.message || 'Error al transmitir DTE-14');
        }
    };

    const handleDownloadPDF = async (id, numero) => {
        try {
            const response = await axios.get(`/api/purchases/pdf/${id}`, {
                responseType: 'blob'
            });
            const url = window.URL.createObjectURL(response.data);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Compra_${numero || id}.pdf`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Error al descargar PDF:', error);
            toast.error('Error al descargar PDF');
        }
    };

    const handleEdit = async (purchase) => {
        const loadToast = toast.loading('Cargando datos de compra...');
        try {
            const { data: detail } = await axios.get(`/api/purchases/${purchase.id}`);
            
            setEditingId(purchase.id);
            setIsEditing(true);
            setBranchId(detail.branch_id);
            setProviderId(detail.provider_id);
            if (detail.provider_nombre) {
                setProvidersCache(prev => ({ ...prev, [detail.provider_id]: { id: detail.provider_id, nombre: detail.provider_nombre } }));
            }
            setTipoDocId(detail.tipo_documento_id);
            setEmitirDte(false);
            setCondicionId(detail.condicion_operacion_id);
            setNumeroDoc(detail.numero_documento);
            setNumControl(detail.numero_control || detail.num_control || '');
            setSelloRecepcion(detail.sello_recepcion || '');
            setFecha(new Date(detail.fecha).toISOString().split('T')[0]);
            if (detail.period_year && detail.period_month) {
                setPeriodYear(parseInt(detail.period_year, 10));
                setPeriodMonth(parseInt(detail.period_month, 10));
            } else {
                const d = new Date(detail.fecha);
                setPeriodYear(d.getFullYear());
                setPeriodMonth(d.getMonth() + 1);
            }
            setDiasCredito(parseInt(detail.dias_credito) || 0);
            setFechaVencimiento(detail.fecha_vencimiento ? new Date(detail.fecha_vencimiento).toISOString().split('T')[0] : '');
            setObservaciones(detail.observaciones || '');
            setNumQuedan(detail.num_quedan || '');
            setDocAfectado(detail.documento_afectado || '');
            setFechaAfectada(detail.fecha_afectada ? new Date(detail.fecha_afectada).toISOString().split('T')[0] : '');
            
            // Totals
            setManualNosujeta(detail.total_nosujeta != null && parseFloat(detail.total_nosujeta) !== 0 ? String(detail.total_nosujeta) : '');
            setManualExenta(detail.total_exenta != null && parseFloat(detail.total_exenta) !== 0 ? String(detail.total_exenta) : '');
            setManualRetencion(detail.retencion != null && parseFloat(detail.retencion) !== 0 ? String(detail.retencion) : '');
            setManualPercepcion(detail.percepcion != null && parseFloat(detail.percepcion) !== 0 ? String(detail.percepcion) : '');
            setManualFovial(detail.fovial != null && parseFloat(detail.fovial) !== 0 ? String(detail.fovial) : '');
            setManualCotrans(detail.cotrans != null && parseFloat(detail.cotrans) !== 0 ? String(detail.cotrans) : '');
            setIsRetDirty(true);
            setIsPercDirty(true);
            setIsFovialDirty(true);
            setIsCotransDirty(true);

            setSelectedItems(detail.items.map((it, idx) => ({
                uid: `item_${it.id || idx}_${Date.now()}`,
                product_id: it.product_id || null,
                nombre: it.nombre || it.descripcion || 'Sin descripción',
                codigo: it.codigo || '—',
                tipo_combustible: it.tipo_combustible || 0,
                cantidad: parseFloat(it.cantidad),
                precio_unitario: parseFloat(it.precio_unitario),
                total: parseFloat(it.total)
            })));

            setActiveTab('nuevo');
            toast.dismiss(loadToast);
        } catch (error) {
            toast.error('Error al cargar detalle');
            toast.dismiss(loadToast);
        }
    };

    const handleExportExcel = () => {
        if (!purchasesData?.data || purchasesData.data.length === 0) {
            return toast.warning('No hay compras para exportar');
        }

        const dataToExport = purchasesData.data.map(p => ({
            'FECHA': new Date(p.fecha).toLocaleDateString(),
            'PROVEEDOR': p.provider_nombre || '---',
            'NRC': p.provider_nrc || '---',
            'TIPO DOC.': p.tipo_doc_nombre || '---',
            'NÚMERO': p.numero_documento || '---',
            'N° CONTROL': p.numero_control || '---',
            'N° QUEDAN': p.num_quedan || '---',
            'SELLO RECEPCIÓN': p.sello_recepcion || '---',
            'SUCURSAL': p.branch_nombre || '---',
            'GRAVADA': parseFloat(p.total_gravada || 0),
            'IVA': parseFloat(p.iva || 0),
            'RETENCIÓN': parseFloat(p.retencion || 0),
            'PERCEPCIÓN': parseFloat(p.percepcion || 0),
            'FOVIAL': parseFloat(p.fovial || 0),
            'COTRANS': parseFloat(p.cotrans || 0),
            'TOTAL': parseFloat(p.monto_total || 0),
            'ESTADO': p.status === 'voided' ? 'ANULADO' : 'ACTIVO'
        }));

        exportJsonToExcel(dataToExport, `Reporte_Compras_${new Date().toISOString().split('T')[0]}`, 'COMPRAS');
    };

    const handleOpenPdfModal = async () => {
        setIsPdfModalOpen(true);
        setIsLoadingPdf(true);
        setPdfError(null);

        try {
            const params = {
                branch_id: branchId && branchId !== 'all' ? branchId : undefined,
                search: historySearch?.trim() ? historySearch.trim() : undefined
            };

            const response = await axios.get('/api/purchases/reports/pdf', {
                params,
                responseType: 'blob'
            });

            if (response.data.type !== 'application/pdf') {
                const text = await response.data.text();
                let errorMsg = 'Error al generar el reporte en formato PDF';
                try {
                    const errObj = JSON.parse(text);
                    errorMsg = errObj.message || errorMsg;
                } catch {}
                throw new Error(errorMsg);
            }

            if (pdfUrl) URL.revokeObjectURL(pdfUrl);
            const url = URL.createObjectURL(response.data);
            setPdfUrl(url);
        } catch (err) {
            console.error('Error fetching purchases PDF:', err);
            setPdfError(err.message || 'Ocurrió un error al generar el PDF');
        } finally {
            setIsLoadingPdf(false);
        }
    };

    const inputCls = "w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-[11px] font-bold uppercase tracking-tight";
    const labelCls = "block text-[9px] font-black text-slate-400 uppercase tracking-[0.1em] mb-1 ml-1";

    return (
        <div className="max-w-7xl mx-auto pb-20 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-black tracking-tighter text-slate-900 uppercase leading-none">
                        {activeTab === 'historial' ? 'Gestión de Compras' : (isEditing ? 'Modificar Compra' : 'Nueva Compra')}
                    </h2>
                    <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[8px] font-black text-indigo-500 bg-indigo-50 px-2 py-0.5 rounded-full uppercase tracking-widest leading-none">
                            {activeTab === 'historial' 
                                ? 'Historial y auditoría de documentos de compras' 
                                : (isEditing ? `Modificando comprobante ${numeroDoc || ''}` : 'Formulario de registro de compra')}
                        </span>
                    </div>
                </div>
                
                <div className="flex items-center gap-2">
                    <input 
                        type="file" 
                        ref={jsonFileInputRef} 
                        onChange={handleFileChange} 
                        accept=".json" 
                        className="hidden" 
                    />

                    {activeTab === 'historial' ? (
                        <>
                            <button 
                                onClick={() => jsonFileInputRef.current?.click()}
                                className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/60 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                                title="Importar desde archivo JSON oficial (Hacienda SV)"
                            >
                                <Zap size={13} className="fill-amber-500 text-amber-500" /> Importar DTE
                            </button>
                            <button 
                                onClick={() => {
                                    resetForm();
                                    setActiveTab('nuevo');
                                }} 
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-indigo-600/20 active:scale-95"
                            >
                                <Plus size={14} /> Nueva Compra
                            </button>
                        </>
                    ) : (
                        <>
                            {!isEditing && (
                                <button 
                                    onClick={() => jsonFileInputRef.current?.click()}
                                    className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/60 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                                    title="Importar desde archivo JSON oficial (Hacienda SV)"
                                >
                                    <Zap size={13} className="fill-amber-500 text-amber-500" /> Importar DTE
                                </button>
                            )}
                            <button 
                                onClick={() => {
                                    resetForm();
                                    setActiveTab('historial');
                                }} 
                                className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 shadow-sm active:scale-95"
                            >
                                <History size={13} /> Volver al Listado
                            </button>
                        </>
                    )}
                </div>
            </div>

            {activeTab === 'nuevo' ? (
                <div
                    ref={purchaseFormRef}
                    onKeyDown={(e) => handleEnterKeyNavigation(e, purchaseFormRef)}
                    className="grid grid-cols-1 lg:grid-cols-4 gap-4 animate-in fade-in duration-300"
                >
                    <div className="lg:col-span-3 space-y-4">
                        {/* Cabecera */}
                        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                <div className="flex items-center gap-2">
                                    <Truck size={16} className="text-indigo-600" />
                                    <h3 className="font-black text-slate-800 text-[10px] uppercase tracking-widest text-[Spanish]">Datos del Comprobante</h3>
                                    {tipoDocId === '06' && (
                                        <div className="flex items-center gap-1.5 animate-pulse ml-2">
                                            <AlertCircle size={14} className="text-rose-500" />
                                            <span className="text-[9px] font-black text-rose-500 uppercase tracking-widest text-[Spanish]">Requiere Referencia</span>
                                        </div>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {/* Botón de Escaneo con IA */}
                                    <input 
                                        type="file" 
                                        ref={aiFileInputRef} 
                                        onChange={handleScanDteFile} 
                                        accept="image/*,.pdf" 
                                        className="hidden" 
                                    />
                                    <button
                                        type="button"
                                        onClick={() => aiFileInputRef.current?.click()}
                                        disabled={isScanningDte}
                                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-bold text-violet-700 bg-violet-50 hover:bg-violet-100/80 border border-violet-200/80 transition-all shadow-2xs active:scale-95 disabled:opacity-50 cursor-pointer"
                                        title="Subir foto o PDF del DTE para auto-completar los datos con Inteligencia Artificial"
                                    >
                                        {isScanningDte ? (
                                            <>
                                                <Loader2 size={13} className="animate-spin text-violet-600" />
                                                <span>Escaneando con IA...</span>
                                            </>
                                        ) : (
                                            <>
                                                <Sparkles size={13} className="text-violet-600" />
                                                <span>Escanear DTE (IA)</span>
                                            </>
                                        )}
                                    </button>

                                    {/* Botón de Escaneo con Teléfono Móvil mediante QR */}
                                    <button
                                        type="button"
                                        onClick={handleOpenQrModal}
                                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100/80 border border-indigo-200/80 transition-all shadow-2xs active:scale-95 cursor-pointer"
                                        title="Escanear factura física con la cámara de tu smartphone mediante código QR"
                                    >
                                        <QrCode size={13} className="text-indigo-600" />
                                        <span>Escanear con Teléfono (QR)</span>
                                    </button>

                                    {/* Toggle Reconocer productos con IA */}
                                    <label 
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all shadow-2xs cursor-pointer select-none ${
                                            recognizeProducts 
                                                ? 'bg-indigo-50 border-indigo-200 text-indigo-700' 
                                                : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
                                        }`}
                                        title="Al activar, el escáner con IA extraerá la lista de productos, cantidades y precios para llenar la tabla de la compra"
                                    >
                                        <input 
                                            type="checkbox" 
                                            checked={recognizeProducts} 
                                            onChange={(e) => setRecognizeProducts(e.target.checked)} 
                                            className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        <Package size={13} className={recognizeProducts ? 'text-indigo-600' : 'text-slate-400'} />
                                        <span>Productos IA</span>
                                    </label>

                                    <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-xl border border-slate-200 shadow-2xs">
                                    <span className="text-[9px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1">
                                        <Calendar size={12} className="text-indigo-500" />
                                        Período:
                                    </span>
                                    <select 
                                        value={periodMonth} 
                                        onChange={(e) => setPeriodMonth(parseInt(e.target.value, 10))}
                                        className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer shadow-2xs"
                                        title="Mes del Período"
                                    >
                                        {MONTHS.map(m => (
                                            <option key={m.value} value={m.value}>{m.label}</option>
                                        ))}
                                    </select>
                                    <select 
                                        value={periodYear} 
                                        onChange={(e) => setPeriodYear(parseInt(e.target.value, 10))}
                                        className="w-20 bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-800 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer shadow-2xs"
                                        title="Año del Período"
                                    >
                                        {YEARS.map(y => (
                                            <option key={y} value={y}>{y}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-x-4 gap-y-3">
                                <div className="md:col-span-1">
                                    <label className={labelCls}>Sucursal Receptor</label>
                                    <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className={inputCls}>
                                        <option value="">---</option>
                                        {branches.map(b => <option key={b.id} value={b.id}>{b.nombre.toUpperCase()}</option>)}
                                    </select>
                                </div>
                                <div className="md:col-span-2">
                                    <div className="flex items-center justify-between mb-1">
                                        <div className="flex items-center gap-1.5">
                                            <label className={labelCls}>Proveedor / Emisor</label>
                                            {selectedProvider?.es_gran_contribuyente && (
                                                <span className="text-[8px] font-black text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100 uppercase tracking-tight">
                                                    Gran Contribuyente
                                                </span>
                                            )}
                                        </div>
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
                                                    if (!selectedProvider) return;
                                                    setEditingProvider(selectedProvider);
                                                    setIsProviderModalOpen(true);
                                                }}
                                                disabled={!selectedProvider}
                                                className="text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 px-1.5 py-0.5 rounded-lg transition-all disabled:opacity-20 flex items-center gap-1 text-[9px] font-black uppercase tracking-tight"
                                                title="Editar Proveedor Seleccionado"
                                            >
                                                <Edit size={11} />
                                                <span className="hidden sm:inline">Editar</span>
                                            </button>
                                        </div>
                                    </div>
                                    <div className="relative">
                                        <SearchableSelect 
                                            loadOptions={loadProvidersOptions} value={providerId} 
                                            onChange={(e, opt) => {
                                                setProviderId(e.target.value);
                                                if (opt) setProvidersCache(prev => ({ ...prev, [opt.id]: opt }));
                                            }}
                                            onSelect={focusCondicionPago}
                                            onPressEnter={focusCondicionPago}
                                            valueKey="id" labelKey="nombre" placeholder="BUSCAR PROVEEDOR..."
                                            codeKey="nrc" codeLabel="NRC"
                                            selectedLabel={selectedProvider?.nombre}
                                            dropdownWidth={420}
                                        />
                                    </div>
                                </div>
                                <div className="md:col-span-1">
                                    <label className={labelCls}>Condición Pago</label>
                                    <select ref={condicionSelectRef} value={condicionId} onChange={(e) => setCondicionId(e.target.value)} className={inputCls}>
                                        {condiciones.map(c => <option key={c.code} value={c.code} disabled={c.code === '2' && !selectedProvider?.es_credito}>{c.description.toUpperCase()}</option>)}
                                    </select>
                                </div>

                                <div className="md:col-span-2">
                                    <label className={labelCls}>Tipo Documento</label>
                                    <select 
                                        value={tipoDocId} 
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setTipoDocId(val);
                                            setEmitirDte(val === '14');
                                        }} 
                                        className={inputCls}
                                    >
                                        {tipoDocs.map(t => <option key={t.code} value={t.code}>{t.description.toUpperCase()}</option>)}
                                    </select>
                                </div>
                                <div className={condicionId === '2' ? 'md:col-span-1' : 'md:col-span-2'}>
                                    <label className={labelCls}>
                                        {tipoDocId === '14' && emitirDte ? 'Código de Generación (MH)' : 'Documento / Cód. Generación'}
                                    </label>
                                    <input 
                                        type="text" 
                                        value={tipoDocId === '14' && emitirDte && !isEditing ? (numeroDoc || 'GENERACIÓN AUTOMÁTICA MH') : numeroDoc} 
                                        onChange={(e) => setNumeroDoc(e.target.value.toUpperCase())} 
                                        disabled={tipoDocId === '14' && emitirDte && !isEditing}
                                        placeholder={tipoDocId === '14' && emitirDte ? 'GENERADO POR MH AL GUARDAR' : 'NO. FACTURA O CÓDIGO GENERACIÓN DTE'} 
                                        className={`${inputCls} font-mono ${tipoDocId === '14' && emitirDte && !isEditing ? 'bg-teal-50/60 text-teal-800 font-bold border-teal-200 cursor-not-allowed' : ''}`} 
                                    />
                                </div>

                                {tipoDocId === '14' && !isEditing && (
                                    <div className="md:col-span-4 p-3 bg-teal-50 border border-teal-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in slide-in-from-top-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="p-2 bg-teal-600 text-white rounded-lg shrink-0 shadow-xs">
                                                <Sparkles size={16} />
                                            </div>
                                            <div>
                                                <p className="text-xs font-black text-teal-900 uppercase">
                                                    Emisión Electrónica de Sujeto Excluido (DTE-14)
                                                </p>
                                                <p className="text-[11px] text-teal-700 font-medium">
                                                    Transmitir y certificar automáticamente ante el Ministerio de Hacienda al guardar esta compra.
                                                </p>
                                            </div>
                                        </div>
                                        <label className="flex items-center gap-2 cursor-pointer shrink-0 bg-white px-3 py-1.5 rounded-lg border border-teal-200 shadow-2xs hover:bg-teal-50/50 transition-colors">
                                            <span className="text-[11px] font-black text-teal-900 uppercase">
                                                {emitirDte ? 'Transmitir a Hacienda' : 'Solo Guardar Local'}
                                            </span>
                                            <input
                                                type="checkbox"
                                                checked={emitirDte}
                                                onChange={(e) => setEmitirDte(e.target.checked)}
                                                className="w-4 h-4 rounded text-teal-600 focus:ring-teal-500 border-teal-300 cursor-pointer"
                                            />
                                        </label>
                                    </div>
                                )}

                                {condicionId === '2' && (
                                    <div className="md:col-span-1">
                                        <div className="flex items-center justify-between mb-1 ml-1">
                                            <label className="block text-[9px] font-black text-slate-400 uppercase tracking-[0.1em]">Vencimiento</label>
                                            {diasCredito > 0 && (
                                                <span className="text-[8px] font-black text-indigo-500 uppercase tracking-tight">+{diasCredito} DÍAS CRÉDITO</span>
                                            )}
                                        </div>
                                        <input 
                                            type="date" 
                                            value={fechaVencimiento} 
                                            readOnly 
                                            className={`${inputCls} bg-slate-50 cursor-not-allowed`} 
                                        />
                                    </div>
                                )}

                                <div className="md:col-span-1">
                                    <label className={labelCls}>Fecha de Emisión</label>
                                    <input 
                                        type="date" 
                                        value={fecha} 
                                        onChange={handleFechaChange} 
                                        className={inputCls} 
                                    />
                                </div>
                                <div className="md:col-span-1">
                                    <label className={labelCls}>
                                        {tipoDocId === '14' && emitirDte ? 'Número de Control (MH)' : 'Número de Control (DTE)'}{' '}
                                        <span className="text-[8px] font-normal text-slate-400 lowercase tracking-normal">(opcional)</span>
                                    </label>
                                    <input 
                                        type="text" 
                                        value={tipoDocId === '14' && emitirDte && !isEditing ? (numControl || 'ASIGNACIÓN AUTOMÁTICA MH') : numControl} 
                                        onChange={(e) => setNumControl(e.target.value.toUpperCase())} 
                                        disabled={tipoDocId === '14' && emitirDte && !isEditing}
                                        placeholder={tipoDocId === '14' && emitirDte ? 'ASIGNADO POR MH AL GUARDAR' : 'DTE-03-M001P001-00001 (OPCIONAL)'} 
                                        className={`${inputCls} uppercase font-mono text-[11px] ${tipoDocId === '14' && emitirDte && !isEditing ? 'bg-teal-50/60 text-teal-800 font-bold border-teal-200 cursor-not-allowed' : ''}`} 
                                    />
                                </div>
                                <div className="md:col-span-2">
                                    <label className={labelCls}>
                                        Sello de Recepción (MH) <span className="text-[8px] font-normal text-slate-400 lowercase tracking-normal">(opcional)</span>
                                    </label>
                                    <input 
                                        type="text" 
                                        value={tipoDocId === '14' && emitirDte && !isEditing ? (selloRecepcion || 'SELLO DE HACIENDA AL CERTIFICAR') : selloRecepcion} 
                                        onChange={(e) => setSelloRecepcion(e.target.value.toUpperCase())} 
                                        disabled={tipoDocId === '14' && emitirDte && !isEditing}
                                        placeholder={tipoDocId === '14' && emitirDte ? 'CERTIFICADO POR MH AL GUARDAR' : 'SELLO OFICIAL DE HACIENDA (OPCIONAL)'} 
                                        className={`${inputCls} uppercase font-mono text-[11px] ${tipoDocId === '14' && emitirDte && !isEditing ? 'bg-teal-50/60 text-teal-800 font-bold border-teal-200 cursor-not-allowed' : ''}`} 
                                    />
                                </div>

                                {tipoDocId === '06' && (
                                    <>
                                        <div className="md:col-span-1 bg-rose-50/50 p-2 rounded-xl border border-rose-100 animate-in slide-in-from-top-2">
                                            <label className="block text-[8px] font-black text-rose-400 uppercase tracking-widest mb-1 text-[Spanish]">Doc. Afectado</label>
                                            <input type="text" value={docAfectado} onChange={(e) => setDocAfectado(e.target.value)} placeholder="NO. FACTURA" className={`${inputCls} border-rose-100`} />
                                        </div>
                                        <div className="md:col-span-1 bg-rose-50/50 p-2 rounded-xl border border-rose-100 animate-in slide-in-from-top-2">
                                            <label className="block text-[8px] font-black text-rose-400 uppercase tracking-widest mb-1 text-[Spanish]">Fecha Afectada</label>
                                            <input type="date" value={fechaAfectada} onChange={(e) => setFechaAfectada(e.target.value)} className={`${inputCls} border-rose-100`} />
                                        </div>
                                    </>
                                )}

                                <div className={tipoDocId === '06' ? 'md:col-span-2' : 'md:col-span-3'}>
                                    <label className={labelCls}>Observaciones / Notas</label>
                                    <input type="text" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="OPCIONAL..." className={inputCls} />
                                </div>

                                <div className={tipoDocId === '06' ? 'md:col-span-2' : 'md:col-span-1'}>
                                    <label className={labelCls}>
                                        N° Quedan <span className="text-[8px] font-normal text-slate-400 lowercase tracking-normal">(opcional)</span>
                                    </label>
                                    <input 
                                        type="text" 
                                        value={numQuedan} 
                                        onChange={(e) => setNumQuedan(e.target.value.toUpperCase())} 
                                        placeholder="QD-0001 (OPCIONAL)" 
                                        className={`${inputCls} uppercase font-mono ${
                                            condicionId === '2' 
                                                ? '!border-amber-400 focus:!border-amber-500 focus:!ring-amber-400/20' 
                                                : ''
                                        }`} 
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Items Section */}
                        <div
                            data-enter-disabled={(!branchId || !providerId || !tipoDocId) ? 'true' : undefined}
                            className={`bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col transition-all duration-300 ${(!branchId || !providerId || !tipoDocId) ? 'opacity-50 grayscale pointer-events-none select-none' : ''}`}
                        >
                            {(!branchId || !providerId || !tipoDocId) && (
                                <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 z-10 text-center px-10">
                                    <div className="bg-white/80 backdrop-blur-sm p-4 rounded-2xl border border-slate-100 shadow-xl inline-block">
                                        <AlertCircle size={24} className="mx-auto mb-2 text-rose-500" />
                                        <p className="text-[10px] font-black text-slate-800 uppercase tracking-widest">Complete la cabecera para agregar productos</p>
                                        <p className="text-[9px] text-slate-400 font-medium mt-1 uppercase italic">(Sucursal, Proveedor y Documento requeridos)</p>
                                    </div>
                                </div>
                            )}
                            {/* Quick Add Bar */}
                            <div className="p-3 bg-slate-50 border-b border-slate-100 grid grid-cols-2 md:grid-cols-[120px_1fr_80px_100px_100px_44px] gap-2 items-end">
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1">Cód. Producto</label>
                                    <div className="relative">
                                        <Barcode className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-300" size={12} />
                                        <input 
                                            ref={barcodeInputRef} 
                                            type="text" 
                                            value={quickBarcode} 
                                            onChange={(e) => setQuickBarcode(e.target.value.toUpperCase())} 
                                            onKeyDown={handleBarcodeSubmit} 
                                            placeholder="SCAN / F3..." 
                                            className="w-full pl-7 pr-8 py-1 bg-white border border-slate-200 rounded-lg outline-none focus:ring-1 focus:ring-indigo-500 font-mono text-[10px] font-bold" 
                                        />
                                        <button 
                                            type="button"
                                            onClick={performBarcodeLookup} 
                                            className="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-slate-600 hover:text-indigo-600 transition-colors"
                                            title="Buscar producto"
                                        >
                                            <Search size={14} />
                                        </button>
                                    </div>
                                </div>
                                <div>
                                    <div className="flex justify-between items-center mb-1 ml-1">
                                        <label className="text-[8px] font-black text-slate-400 uppercase">
                                            {quickProd ? 'Producto (Catálogo)' : 'Descripción (Libre o Catálogo)'}
                                        </label>
                                        {quickProd && (
                                            <button
                                                type="button"
                                                onClick={handleClearQuickProduct}
                                                className="text-[7px] text-rose-500 hover:text-rose-700 font-black uppercase flex items-center gap-0.5"
                                                title="Quitar producto y escribir descripción libre"
                                            >
                                                <X size={10} /> Quitar Cód.
                                            </button>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <input
                                            ref={descInputRef}
                                            type="text"
                                            value={quickProd ? quickProd.nombre : quickDesc}
                                            disabled={Boolean(quickProd)}
                                            onChange={(e) => setQuickDesc(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    qtyInputRef.current?.focus();
                                                }
                                            }}
                                            placeholder={quickProd ? quickProd.nombre : "ESCRIBA DESCRIPCIÓN DEL ÍTEM..."}
                                            className={`w-full px-2 py-1 border rounded-lg text-[10px] font-black outline-none h-[26px] ${
                                                quickProd 
                                                    ? 'bg-slate-100 text-slate-700 border-slate-200 cursor-not-allowed uppercase' 
                                                    : 'bg-white text-slate-800 border-slate-200 focus:ring-1 focus:ring-indigo-500 uppercase placeholder:text-slate-300'
                                            }`}
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-center">Cant.</label>
                                    <input 
                                        ref={qtyInputRef} 
                                        type="number" 
                                        step="0.01"
                                        value={quickCant} 
                                        onChange={(e) => setQuickCant(e.target.value)} 
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                costInputRef.current?.focus();
                                            }
                                        }} 
                                        onFocus={(e) => e.target.select()} 
                                        className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg outline-none text-[10px] font-black text-center h-[26px]" 
                                    />
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-right">Costo Neto</label>
                                    <div className="relative">
                                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-300 font-bold text-[9px]">$</span>
                                        <input 
                                            ref={costInputRef} 
                                            type="number" 
                                            step="0.0001"
                                            value={quickCosto} 
                                            onChange={(e) => setQuickCosto(e.target.value)} 
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    handleAddQuick();
                                                }
                                            }} 
                                            onFocus={(e) => e.target.select()} 
                                            className="w-full pl-5 pr-2 py-1 bg-white border border-slate-200 rounded-lg outline-none text-[10px] font-black text-right h-[26px]" 
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-right pr-2">Total</label>
                                    <div className="w-full px-2 py-1 bg-indigo-50 border border-indigo-100 rounded-lg text-[10px] font-black text-indigo-600 text-right h-[26px] flex items-center justify-end">
                                        ${(parseFloat(quickCant || 0) * parseFloat(quickCosto || 0)).toFixed(2)}
                                    </div>
                                </div>
                                <button 
                                    type="button"
                                    onClick={handleAddQuick} 
                                    disabled={!quickProd && (!quickDesc || !quickDesc.trim())} 
                                    title="Agregar ítem a la compra"
                                    className="h-[26px] w-full bg-slate-900 text-white rounded-lg flex items-center justify-center hover:bg-slate-800 disabled:opacity-20 active:scale-95 transition-all"
                                >
                                    <Plus size={14} />
                                </button>
                            </div>

                            {/* Table */}
                            <div className="min-h-[250px]">
                                <table className="w-full text-left border-collapse table-cards">
                                    <thead className="bg-slate-50/50 border-b border-slate-100 font-bold text-[9px] text-slate-400 uppercase tracking-[0.2em]">
                                        <tr>
                                            <th className="px-5 py-2">Código</th>
                                            <th className="px-5 py-2">Producto / Descripción</th>
                                            <th className="px-5 py-2 text-center w-20">Cant.</th>
                                            <th className="px-5 py-2 text-right w-24">Costo U.</th>
                                            <th className="px-5 py-2 text-right w-24">Subtotal</th>
                                            <th className="px-5 py-2 text-right w-12"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {selectedItems.length === 0 ? (
                                            <tr><td colSpan="6" className="px-5 py-16 text-center text-[9px] font-black text-slate-200 uppercase tracking-widest">Esperando Productos o Ítems...</td></tr>
                                        ) : selectedItems.map(item => (
                                            <tr key={item.uid} className="hover:bg-slate-50 transition-colors">
                                                <td className="px-5 py-1.5 font-mono text-[9px] font-bold text-indigo-600" data-label="Código">
                                                    {item.codigo || '—'}
                                                </td>
                                                <td className="px-5 py-1.5 text-[10px] font-bold text-slate-600 uppercase" data-label="Producto">
                                                    {item.product_id ? (
                                                        <span>{item.nombre}</span>
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            value={item.nombre}
                                                            onChange={(e) => updateItem(item.uid, 'nombre', e.target.value.toUpperCase())}
                                                            className="w-full bg-slate-50 border border-slate-200 focus:border-indigo-400 rounded px-2 py-0.5 text-[10px] font-bold outline-none uppercase"
                                                            placeholder="DESCRIPCIÓN..."
                                                        />
                                                    )}
                                                </td>
                                                <td className="px-5 py-1.5" data-label="Cant.">
                                                    <input 
                                                        type="number" 
                                                        step="0.01" 
                                                        value={item.cantidad} 
                                                        onChange={(e) => updateItem(item.uid, 'cantidad', e.target.value)} 
                                                        onFocus={(e) => e.target.select()} 
                                                        className="w-full bg-slate-50 text-center font-black py-0.5 rounded text-[10px]" 
                                                    />
                                                </td>
                                                <td className="px-5 py-1.5" data-label="Costo U.">
                                                    <MoneyInput 
                                                        step="0.0001" 
                                                        value={item.precio_unitario} 
                                                        onChange={(e) => updateItem(item.uid, 'precio_unitario', e.target.value)} 
                                                        onFocus={(e) => e.target.select()} 
                                                        className="w-full bg-slate-50 text-right pr-1 font-bold py-0.5 rounded text-[10px]" 
                                                    />
                                                </td>
                                                <td className="px-5 py-1.5 text-right font-black text-slate-900 text-[10px]" data-label="Subtotal">
                                                    <Money value={item.total} />
                                                </td>
                                                <td className="px-5 py-1.5 text-right" data-label="">
                                                    <button onClick={() => removeItem(item.uid)} className="p-1 text-slate-600 hover:text-rose-500">
                                                        <Trash2 size={12} />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    {/* Summary Sidebar */}
                    <div className="lg:col-span-1 space-y-4">
                        <div className="bg-slate-900 p-5 rounded-[2rem] text-white shadow-xl space-y-5 sticky top-4">
                            <div className="flex items-center gap-2 border-b border-white/10 pb-3">
                                <Calculator size={16} className="text-indigo-400" />
                                <h3 className="font-black text-[9px] uppercase tracking-widest text-[Spanish]">Resumen de Operaciones</h3>
                            </div>

                            <div className="space-y-3">
                                <div className="space-y-0.5">
                                    <div className="text-[8px] opacity-40 font-black uppercase text-[Spanish]">Ventas Gravadas</div>
                                    <div className="text-lg font-black text-right">${(selectedProvider?.exento_iva ? 0 : totals.gravada).toFixed(2)}</div>
                                </div>
                                <div className="space-y-0.5 border-t border-white/5 pt-2">
                                    <div className="flex justify-between items-center">
                                        <span className="text-[8px] opacity-40 font-black uppercase text-[Spanish]">IVA ({(taxSettings?.iva_rate || 13)}%)</span>
                                    </div>
                                    <div className="text-sm font-black text-right text-white/90">${totals.iva.toFixed(2)}</div>
                                </div>
                                
                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                                    <div className="space-y-1">
                                        <div className="flex justify-between items-center">
                                            <span className="text-[8px] font-black text-amber-400 uppercase tracking-tight">FOVIAL ($)</span>
                                            {isFovialDirty ? (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsFovialDirty(false)}
                                                    className="text-[7px] text-amber-300 hover:text-white uppercase font-bold transition-colors"
                                                    title="Recalcular automáticamente según galonaje"
                                                >
                                                    Auto ↺
                                                </button>
                                            ) : (
                                                <span className="text-[7px] text-white/30 uppercase font-bold">Auto</span>
                                            )}
                                        </div>
                                        <div className="relative group">
                                            <MoneyInput
                                                step="0.01"
                                                value={manualFovial}
                                                onChange={(e) => {
                                                    setManualFovial(e.target.value);
                                                    setIsFovialDirty(true);
                                                }}
                                                onFocus={(e) => e.target.select()}
                                                className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-amber-500 group-hover:bg-white/10 text-white font-mono"
                                                placeholder="0.00"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-1">
                                        <div className="flex justify-between items-center">
                                            <span className="text-[8px] font-black text-cyan-400 uppercase tracking-tight">COTRANS ($)</span>
                                            {isCotransDirty ? (
                                                <button
                                                    type="button"
                                                    onClick={() => setIsCotransDirty(false)}
                                                    className="text-[7px] text-cyan-300 hover:text-white uppercase font-bold transition-colors"
                                                    title="Recalcular automáticamente según galonaje"
                                                >
                                                    Auto ↺
                                                </button>
                                            ) : (
                                                <span className="text-[7px] text-white/30 uppercase font-bold">Auto</span>
                                            )}
                                        </div>
                                        <div className="relative group">
                                            <MoneyInput
                                                step="0.01"
                                                value={manualCotrans}
                                                onChange={(e) => {
                                                    setManualCotrans(e.target.value);
                                                    setIsCotransDirty(true);
                                                }}
                                                onFocus={(e) => e.target.select()}
                                                className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-cyan-500 group-hover:bg-white/10 text-white font-mono"
                                                placeholder="0.00"
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5">
                                    <div>
                                        <div className="flex flex-col gap-1">
                                            <div className="flex justify-between items-center">
                                                <span className="text-[8px] font-black text-rose-400 uppercase text-[Spanish]">
                                                    {tipoDocId === '14' ? 'Retención ISR (10%)' : `Retención (${(taxSettings?.retencion_rate || 1)}%)`}
                                                </span>
                                                {isRetDirty ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsRetDirty(false)}
                                                        className="text-[7px] text-rose-300 hover:text-white uppercase font-bold transition-colors"
                                                        title="Recalcular automáticamente el 1%"
                                                    >
                                                        Auto ↺
                                                    </button>
                                                ) : (
                                                    <span className="text-[7px] text-white/30 uppercase font-bold">Auto</span>
                                                )}
                                            </div>
                                            <div className="relative group">
                                                <MoneyInput
                                                    step="0.01"
                                                    value={manualRetencion}
                                                    onChange={(e) => {
                                                        setManualRetencion(e.target.value);
                                                        setIsRetDirty(true);
                                                    }}
                                                    onFocus={(e) => e.target.select()}
                                                    className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-rose-500 group-hover:bg-white/10 text-white font-mono"
                                                    placeholder="0.00"
                                                />
                                                <Settings size={8} className="absolute left-1.5 top-1/2 -translate-y-1/2 text-white/20 group-hover:text-rose-400 pointer-events-none" />
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex flex-col gap-1">
                                            <div className="flex justify-between items-center">
                                                <span className="text-[8px] font-black text-emerald-400 uppercase text-[Spanish]">Percepción ({(taxSettings?.percepcion_rate || 1)}%)</span>
                                                {isPercDirty ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => setIsPercDirty(false)}
                                                        className="text-[7px] text-emerald-300 hover:text-white uppercase font-bold transition-colors"
                                                        title="Recalcular automáticamente el 1%"
                                                    >
                                                        Auto ↺
                                                    </button>
                                                ) : (
                                                    <span className="text-[7px] text-white/30 uppercase font-bold">Auto</span>
                                                )}
                                            </div>
                                            <div className="relative group">
                                                <MoneyInput
                                                    step="0.01"
                                                    value={manualPercepcion}
                                                    onChange={(e) => {
                                                        setManualPercepcion(e.target.value);
                                                        setIsPercDirty(true);
                                                    }}
                                                    onFocus={(e) => e.target.select()}
                                                    className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-emerald-500 group-hover:bg-white/10 text-white font-mono"
                                                    placeholder="0.00"
                                                />
                                                <Settings size={8} className="absolute left-1.5 top-1/2 -translate-y-1/2 text-white/20 group-hover:text-emerald-400 pointer-events-none" />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                        <span className="text-[8px] font-black text-slate-400 uppercase text-[Spanish]">No Sujeta</span>
                                        <MoneyInput
                                            step="0.01"
                                            value={manualNosujeta}
                                            onChange={(e) => setManualNosujeta(e.target.value)}
                                            onFocus={(e) => e.target.select()}
                                            placeholder="0.00"
                                            className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-indigo-500 group-hover:bg-white/10 text-white font-mono"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-[8px] font-black text-slate-400 uppercase text-[Spanish]">Exenta</span>
                                        <MoneyInput
                                            step="0.01"
                                            value={manualExenta}
                                            onChange={(e) => setManualExenta(e.target.value)}
                                            onFocus={(e) => e.target.select()}
                                            placeholder="0.00"
                                            className="w-full bg-white/5 border border-white/10 rounded-lg py-1 px-2 text-[10px] font-black text-right outline-none focus:ring-1 focus:ring-indigo-500 group-hover:bg-white/10 text-white font-mono"
                                        />
                                    </div>
                                </div>

                                <div className="pt-4 border-t border-white/10 mt-4 text-[Spanish]">
                                    <div className="flex justify-between items-end mb-4">
                                        <div className="flex flex-col">
                                            <span className="text-[9px] font-black uppercase tracking-widest text-indigo-400 leading-none">Total</span>
                                            <span className="text-[7px] font-black opacity-30 uppercase tracking-[0.1em] mt-1 leading-none">Neto a Liquidar</span>
                                        </div>
                                        <span className="text-2xl font-black text-white leading-none">${totals.total.toFixed(2)}</span>
                                    </div>
                                    <button data-enter-target="true" onClick={handleSubmit} disabled={createMutation.isPending || updateMutation.isPending} className="w-full bg-indigo-500 hover:bg-indigo-600 text-white py-3 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-indigo-500/20 active:scale-95 transition-all disabled:opacity-50">
                                        {(createMutation.isPending || updateMutation.isPending) ? 'PROCESANDO...' : (isEditing ? 'ACTUALIZAR COMPRA' : 'GUARDAR COMPRA')}
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => { resetForm(); setActiveTab('historial'); }} 
                                        className="w-full mt-2 py-2 text-[9px] font-black text-slate-400 uppercase tracking-widest hover:text-rose-400 hover:bg-white/5 rounded-xl transition-all"
                                    >
                                        {isEditing ? 'Cancelar Edición' : 'Volver al Listado'}
                                    </button>
                                    <p className="mt-3 text-[10px] text-slate-400 text-center">
                                        Presiona <kbd className="px-1 py-0.5 bg-white/10 font-mono font-bold rounded border border-white/10 text-[9px] text-slate-200">Enter ↵</kbd> para pasar al siguiente campo.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="space-y-3 animate-in fade-in duration-300">
                    <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[180px] relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                            <input 
                                type="text"
                                value={historySearch}
                                onChange={(e) => setHistorySearch(e.target.value.toUpperCase())}
                                placeholder="BUSCAR POR FACTURA, PROVEEDOR..." 
                                className="w-full pl-9 pr-4 py-1.5 bg-slate-50 border-none rounded-xl outline-none text-[10px] font-bold uppercase tracking-tight" 
                            />
                        </div>
                        <div className="flex items-center gap-2">
                             <button onClick={handleExportExcel} className="h-8 px-3 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-xl text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5 hover:bg-emerald-100 transition-all">
                                <FileSpreadsheet size={14} /> EXCEL
                            </button>
                            <button onClick={handleOpenPdfModal} className="h-8 px-3 bg-rose-50 text-rose-700 border border-rose-100 rounded-xl text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5 hover:bg-rose-100 transition-all">
                                <FilePdf size={14} /> PDF
                            </button>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden min-h-[400px]">
                        <Table 
                            headers={['No. Doc', 'Tipo', 'Fecha', 'Proveedor', 'Total', 'Estado', 'Acciones']}
                            data={purchasesData?.data || []} isLoading={loadingHistory}
                            compact={true}
                            renderRow={(c) => (
                                <tr key={c.id} className="hover:bg-slate-50 border-b border-slate-50 last:border-0 grow">
                                    <td className="px-5 py-1.5 font-black text-slate-800 text-[10px] uppercase tracking-tighter whitespace-nowrap">
                                        <div 
                                            className="whitespace-nowrap font-mono text-[9.5px] leading-tight flex items-center gap-1.5"
                                            title={[
                                                `Doc: ${c.numero_documento}`,
                                                c.numero_control ? `Control: ${c.numero_control}` : null,
                                                c.sello_recepcion ? `Sello: ${c.sello_recepcion}` : null,
                                                c.num_quedan ? `Quedan: ${c.num_quedan}` : null
                                            ].filter(Boolean).join('\n')}
                                        >
                                            <span>{c.numero_documento}</span>
                                            {c.documento_afectado && (
                                                <span className="text-[7px] font-sans font-bold text-rose-500 bg-rose-50 px-1 py-0.5 rounded" title={`Doc afectado: ${c.documento_afectado}`}>
                                                    REF: {c.documento_afectado}
                                                </span>
                                            )}
                                        </div>
                                        {c.numero_control && (
                                            <div className="text-[8px] font-mono text-indigo-600 font-bold tracking-tight whitespace-nowrap mt-0.5">
                                                CTRL: {c.numero_control}
                                            </div>
                                        )}
                                        {c.tipo_documento_id === '14' && (
                                            <div className="mt-0.5">
                                                {c.estado_dte === 'PROCESADO' ? (
                                                    <span className="px-1.5 py-0.2 rounded text-[7.5px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                        DTE PROCESADO
                                                    </span>
                                                ) : c.estado_dte === 'CONTINGENCIA' ? (
                                                    <span className="px-1.5 py-0.2 rounded text-[7.5px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-300">
                                                        DTE CONTINGENCIA
                                                    </span>
                                                ) : c.estado_dte === 'RECHAZADO' ? (
                                                    <span className="px-1.5 py-0.2 rounded text-[7.5px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-300">
                                                        DTE RECHAZADO
                                                    </span>
                                                ) : (
                                                    <span className="px-1.5 py-0.2 rounded text-[7.5px] font-black uppercase bg-slate-100 text-slate-600 border border-slate-200">
                                                        DTE PENDIENTE
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-5 py-1.5 whitespace-nowrap">
                                        <div className="flex flex-col items-start">
                                            <span 
                                                className="text-[8px] font-black text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded uppercase whitespace-nowrap"
                                                title={c.tipo_documento_nombre}
                                            >
                                                {getShortDocType(c.tipo_documento_nombre, c.tipo_documento_id)}
                                            </span>
                                            <div className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap">
                                                {c.condicion_operacion_nombre && (
                                                    <span className="text-[7px] font-bold text-slate-400 uppercase">
                                                        {c.condicion_operacion_nombre}{String(c.condicion_operacion_id) === '2' && c.dias_credito ? ` (${c.dias_credito}d)` : ''}
                                                    </span>
                                                )}
                                                {c.num_quedan && (
                                                    <span className="text-[7px] font-bold font-mono text-amber-600 bg-amber-50 px-1 rounded" title={`No. Quedan: ${c.num_quedan}`}>
                                                        QD: {c.num_quedan}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-5 py-1.5 text-[9px] font-bold text-slate-400 whitespace-nowrap">{formatDate(c.fecha)}</td>
                                    <td className="px-5 py-1.5 text-[10px] font-bold text-slate-700 uppercase whitespace-nowrap" title={c.provider_nombre}>
                                        {c.provider_nombre}
                                    </td>
                                    <td className="px-5 py-1.5 font-black text-slate-900 text-[10px] whitespace-nowrap"><Money value={c.monto_total} /></td>
                                    <td className="px-5 py-1.5 whitespace-nowrap">
                                        <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest whitespace-nowrap ${c.status === 'COMPLETADO' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                                            {c.status}
                                        </span>
                                    </td>
                                    <td className="px-5 py-1.5 text-right whitespace-nowrap">
                                        <div className="flex justify-end gap-1">
                                            <button 
                                                onClick={() => setViewingPurchase(c)} 
                                                className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                                title="Ver Detalle"
                                            >
                                                <Eye size={14} />
                                            </button>
                                            {c.tipo_documento_id === '14' && (
                                                <>
                                                    <button 
                                                        onClick={() => handleViewPurchaseDtePdf(c.id)} 
                                                        className="p-1.5 text-slate-600 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-all"
                                                        title="Ver Representación Gráfica DTE-14 (PDF)"
                                                    >
                                                        <FilePdf size={14} />
                                                    </button>
                                                    <button 
                                                        onClick={() => handleDownloadPurchaseJson(c.id, c.numero_documento)} 
                                                        className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all"
                                                        title="Descargar JSON DTE"
                                                    >
                                                        <Code size={14} />
                                                    </button>
                                                    {c.estado_dte !== 'PROCESADO' && c.status !== 'ANULADO' && (
                                                        <button 
                                                            onClick={() => handleEmitPurchaseDte(c.id)} 
                                                            className="p-1.5 text-teal-600 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-all"
                                                            title="Transmitir DTE-14 a Hacienda"
                                                        >
                                                            <Send size={14} />
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                            <button 
                                                onClick={() => handleEdit(c)} 
                                                className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                                title="Editar"
                                            >
                                                <Edit size={14} />
                                            </button>
                                            <button 
                                                onClick={() => handleDownloadPDF(c.id, c.numero_documento)} 
                                                className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                                                title="Exportar PDF"
                                            >
                                                <FilePdf size={14} />
                                            </button>
                                            {c.status !== 'ANULADO' && (
                                                <button 
                                                    onClick={() => handleVoidPurchase(c.id)} 
                                                    className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                                                    title="Anular"
                                                >
                                                    <XCircle size={14} />
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            )}
                        />
                         <Pagination 
                            currentPage={historyPage}
                            totalPages={purchasesData.totalPages}
                            totalItems={purchasesData.total ?? purchasesData.totalItems ?? 0}
                            onPageChange={setHistoryPage}
                            itemsOnPage={purchasesData?.data?.length || 0}
                            isLoading={loadingHistory}
                            compact={true}
                        />
                    </div>
                </div>
            )}

            <PurchaseDetailModal
                isOpen={Boolean(viewingPurchase)}
                onClose={() => setViewingPurchase(null)}
                purchase={viewingPurchase}
                detail={purchaseDetail}
                loading={loadingDetail}
            />
            <ProviderModal 
                isOpen={isProviderModalOpen}
                onClose={() => {
                    setIsProviderModalOpen(false);
                    setEditingProvider(null);
                }}
                provider={editingProvider}
                onSuccess={(savedProvider) => {
                    if (savedProvider && savedProvider.id) {
                        setProvidersCache(prev => ({ ...prev, [savedProvider.id]: savedProvider }));
                        setProviderId(String(savedProvider.id));
                    }
                }}
            />
            <ProductSearchModal 
                isOpen={isProductModalOpen}
                onClose={() => setIsProductModalOpen(false)}
                onSelectProduct={handleSelectProduct}
                branchId={branchId}
                mode="purchase"
            />

            {/* Modal de Visualización Interactiva de Reporte PDF */}
            <PdfViewerModal
                isOpen={isPdfModalOpen}
                onClose={() => setIsPdfModalOpen(false)}
                title="Reporte de Compras"
                subtitle={historySearch ? `Búsqueda: "${historySearch}"` : (branchId && branchId !== 'all' ? `Sucursal: ${branches.find(b => String(b.id) === String(branchId))?.nombre || ''}` : 'Historial general de compras')}
                badge="Formato Oficial"
                pdfUrl={pdfUrl}
                isLoading={isLoadingPdf}
                loadingText="Generando reporte de compras en formato contable oficial..."
                error={pdfError}
                onRetry={handleOpenPdfModal}
                fileName={`Reporte_Compras_${new Date().toISOString().split('T')[0]}.pdf`}
                footerNote="Formato contable estándar oficial • Presentación Carta sin firmas"
            />

            {/* Modal de Escaneo con Cámara Móvil vía Código QR */}
            <QrScanModal
                isOpen={isQrModalOpen}
                onClose={handleCloseQrModal}
                sessionId={qrSessionId}
                lanIp={qrLanIp}
                isLoading={qrLoading}
                error={qrError}
                status={qrStatus}
                onRetry={handleOpenQrModal}
                recognizeProducts={recognizeProducts}
                onToggleRecognizeProducts={setRecognizeProducts}
            />
        </div>
    );
};

export default Purchases;
