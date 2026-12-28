import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { 
    Search, 
    Plus, 
    Minus,
    Trash2, 
    CreditCard, 
    Banknote, 
    ChevronRight, 
    X, 
    Calculator,
    Tag,
    History,
    Barcode,
    Edit,
    UserPlus,
    Handshake,
    Loader2,
    Layers,
    Sparkles,
    AlertTriangle,
    Truck,
    RotateCcw,
    UtensilsCrossed
} from 'lucide-react';
import { toast } from 'sonner';
import SearchableSelect from '../components/ui/SearchableSelect';
import { printTicket } from '../utils/qzPrint';
import {
    checkPrintAgentHealth,
    printViaLocalAgent,
    getLocalAutoPrintPref,
    setLocalAutoPrintPref
} from '../utils/localPrintAgent';
import { buildTicketHtml } from '../utils/ticketBuilder';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import Money, { MoneyInput } from '../components/ui/Money';
import { useDirtyTracker } from '../hooks/useDirtyTracker';
import { validateDocumentNumber, isValidDocumentNumber, formatNRC } from '../utils/svfeValidators';
import { unwrapList } from '../utils/apiUtils';
import { resolveFeIdLimit, formatFeIdLimit } from '../utils/dteFeLimit';
import { getCashBalanceDue, normalizeTerminalPayments } from '../utils/salesPaymentUtils';
import { isCompanyGranContribuyente, isCustomerGranContribuyente } from '../utils/fiscalTaxHelper';

import ItemDiscountDialog from '../components/pos/ItemDiscountDialog';
import GeneralDiscountDialog from '../components/pos/GeneralDiscountDialog';
import PosSuccessModal from '../components/pos/PosSuccessModal';
import PosLotSelectionModal from '../components/pos/PosLotSelectionModal';
import DteTransmittingOverlay from '../components/pos/DteTransmittingOverlay';
import PosProductCatalogModal from '../components/pos/PosProductCatalogModal';
import PosCustomerSearchModal from '../components/pos/PosCustomerSearchModal';
import PosLinkedDocModal from '../components/pos/PosLinkedDocModal';
import PosSupervisorAuthModal from '../components/pos/PosSupervisorAuthModal';
import PosCustomerModal from '../components/pos/PosCustomerModal';
import PosFuelEntryModal from '../components/pos/PosFuelEntryModal';
import PosRemisionesModal from '../components/pos/PosRemisionesModal';
import PosComidaVistaModal from '../components/pos/PosComidaVistaModal';
import PosPrinterStatusBadge from '../components/pos/PosPrinterStatusBadge';
import PosPrinterConfigModal from '../components/pos/PosPrinterConfigModal';
import PosTaxRetentionControls from '../components/pos/PosTaxRetentionControls';
import PosExemptBanner from '../components/pos/PosExemptBanner';

import { isPromoApplicableNow, computePromotionDiscount } from '../utils/posCalculations';

// Tipos de DTE que requieren seleccionar primero al cliente/contribuyente antes de agregar ítems
const DTE_TYPES_FOCUS_CUSTOMER = new Set(['03', '05', '07', '11']);

// Tipos de documento relacionado permitidos por normativa MH según el DTE emitido
const ALLOWED_LINKED_DOC_TYPES_BY_DTE = {
    '01': new Set(['04', '09']), // Factura: solo NR (04) o Liquidación (09)
    '03': new Set(['04', '09']), // CCF: solo NR (04) o Liquidación (09)
    '05': new Set(['03', '07']), // NC: solo CCF (03) o CR (07)
    '06': new Set(['03', '07'])  // ND: solo CCF (03) o CR (07)
};

const filterCompatibleLinkedDocs = (docs, targetTipoDte) => {
    if (!Array.isArray(docs) || docs.length === 0) return [];
    const allowedSet = ALLOWED_LINKED_DOC_TYPES_BY_DTE[String(targetTipoDte || '').padStart(2, '0')];
    if (!allowedSet) return docs;
    return docs.filter((d) => {
        const dt = String(d?.doc_type || d?.tipoDocumento || '').trim().padStart(2, '0');
        return allowedSet.has(dt);
    });
};

const stripIncompatibleItemRefs = (items, keptDocs, targetTipoDte) => {
    if (!Array.isArray(items) || items.length === 0) return items;
    const normTipo = String(targetTipoDte || '').padStart(2, '0');
    if (normTipo !== '01' && normTipo !== '03' && normTipo !== '05' && normTipo !== '06') return items;
    const allowedNums = new Set(
        (keptDocs || [])
            .map((d) => String(d?.doc_number || d?.numeroDocumento || '').trim().toUpperCase())
            .filter(Boolean)
    );
    let changed = false;
    const next = items.map((it) => {
        if (!it?.referencedDoc) return it;
        const refUpper = String(it.referencedDoc).trim().toUpperCase();
        if (allowedNums.has(refUpper)) return it;
        changed = true;
        return { ...it, referencedDoc: null };
    });
    return changed ? next : items;
};

/**
 * Generates an RFC-4122 v4 UUID for sale idempotency across HTTPS and plain HTTP origins.
 */
const generateSaleIdempotencyKey = () => {
    if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
        return window.crypto.randomUUID();
    }
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const SalesTerminal = () => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    // Claves de persistencia de borrador y sesión de vendedor por usuario, empresa y sucursal
    const DRAFT_KEY = `sipe_pos_sale_draft_${user?.id || '0'}_${user?.company_id || '0'}_${user?.branch_id || '0'}`;
    const SELLER_KEY = `sipe_pos_seller_session_${user?.id || '0'}_${user?.company_id || '0'}_${user?.branch_id || '0'}`;
    const UPDATE_SNAPSHOT_KEY = `sipe_pos_update_snapshot_${user?.id || '0'}_${user?.company_id || '0'}_${user?.branch_id || '0'}`;

    // Snapshot temporal creado justo antes de una recarga controlada por actualización (solo lectura en init)
    const getFreshUpdateSnapshot = () => {
        try {
            const raw = sessionStorage.getItem(UPDATE_SNAPSHOT_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.savedAt && (Date.now() - parsed.savedAt) < 2 * 60 * 1000) {
                return parsed;
            }
            sessionStorage.removeItem(UPDATE_SNAPSHOT_KEY);
            return null;
        } catch {
            return null;
        }
    };

    const [activeView, setActiveView] = useState(() => {
        const snap = getFreshUpdateSnapshot();
        return snap?.activeView === 'pago' ? 'pago' : 'pos';
    }); // 'pos' o 'pago'

    // Helper para obtener y validar un borrador guardado en localStorage
    // Regla de Negocio: Un borrador SOLO es válido si contiene productos en el carrito.
    // Si no contiene productos, se descarta y limpia inmediatamente para evitar que queden clientes o tipos de DTE precargados.
    const getValidStoredDraft = () => {
        try {
            const raw = localStorage.getItem(DRAFT_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.cart) && parsed.cart.length > 0) {
                return parsed;
            }
            // Borrador residual sin ítems: eliminarlo inmediatamente del almacenamiento
            localStorage.removeItem(DRAFT_KEY);
            return null;
        } catch {
            try { localStorage.removeItem(DRAFT_KEY); } catch {}
            return null;
        }
    };

    const getInitialStateDraft = () => getFreshUpdateSnapshot() || getValidStoredDraft();

    // Logistic/Seller Auth State
    const [sellerSession, setSellerSession] = useState(() => {
        try {
            const snap = getFreshUpdateSnapshot();
            if (snap?.sellerSession && Number(snap.sellerSession.branch_id) === Number(user?.branch_id)) {
                return snap.sellerSession;
            }
            const validDraft = getValidStoredDraft();
            const rawSeller = sessionStorage.getItem(SELLER_KEY);
            if (!rawSeller || !validDraft) return null;
            const parsed = JSON.parse(rawSeller);
            // Solo restaurar la sesión del vendedor si existe un borrador activo con productos en la misma sucursal
            if (Number(parsed.branch_id) === Number(user?.branch_id)) {
                return parsed;
            }
        } catch {}
        try { sessionStorage.removeItem(SELLER_KEY); } catch {}
        return null;
    });
    const [isAuthModalOpen, setIsAuthModalOpen] = useState(() => {
        try {
            const snap = getFreshUpdateSnapshot();
            if (snap?.sellerSession && Number(snap.sellerSession.branch_id) === Number(user?.branch_id)) {
                return false;
            }
            const validDraft = getValidStoredDraft();
            const rawSeller = sessionStorage.getItem(SELLER_KEY);
            if (validDraft && rawSeller) {
                const parsedSeller = JSON.parse(rawSeller);
                // Si hay un borrador con partidas activo para este vendedor en esta sucursal, no mostrar modal
                if (Number(parsedSeller.branch_id) === Number(user?.branch_id)) {
                    return false;
                }
            }
        } catch {}
        return true;
    });
    const [authPassword, setAuthPassword] = useState('');
    
    // Header State
    const [customerId, setCustomerId] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.customerId || '';
    });
    const [customerBranchId, setCustomerBranchId] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.customerBranchId || '';
    });
    const [customerFleetId, setCustomerFleetId] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.customerFleetId || '';
    });
    const [customerExemptOverride, setCustomerExemptOverride] = useState(null);
    const [applyRetencion, setApplyRetencion] = useState(() => {
        const draft = getInitialStateDraft();
        return Boolean(draft?.applyRetencion);
    });
    const [applyPercepcion, setApplyPercepcion] = useState(() => {
        const draft = getInitialStateDraft();
        return Boolean(draft?.applyPercepcion);
    });
    const userDisabledRetencionRef = useRef(false);
    const userEnabledRetencionRef = useRef(false);
    const userDisabledPercepcionRef = useRef(false);
    const authRedirectTimerRef = useRef(null);

    useEffect(() => () => {
        if (authRedirectTimerRef.current) {
            clearTimeout(authRedirectTimerRef.current);
            authRedirectTimerRef.current = null;
        }
    }, []);
    const [sellerId, setSellerId] = useState(() => {
        const snap = getFreshUpdateSnapshot();
        if (snap?.sellerId !== undefined) return snap.sellerId || '';
        const draft = getValidStoredDraft();
        if (draft) {
            try {
                const rawSeller = sessionStorage.getItem(SELLER_KEY);
                if (rawSeller) {
                    const parsed = JSON.parse(rawSeller);
                    if (Number(parsed.branch_id) === Number(user?.branch_id)) return parsed.seller_id || '';
                }
            } catch {}
            return draft.sellerId || '';
        }
        return '';
    });
    const [tipoDte, setTipoDte] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.tipoDte || '01';
    });
    const [condicionPago, setCondicionPago] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.condicionPago || '1';
    });
    const [manualCustomerName, setManualCustomerName] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.manualCustomerName || '';
    });
    
    // Linked Documents (NC, NR)
    const [linkedDocs, setLinkedDocs] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.linkedDocs || [];
    });
    const [isLinkedDocModalOpen, setIsLinkedDocModalOpen] = useState(false);
    const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
    const [saleResult, setSaleResult] = useState(null);
    const [printAgentStatus, setPrintAgentStatus] = useState({ online: false });
    const [localAutoPrint, setLocalAutoPrint] = useState(() => getLocalAutoPrintPref());
    const [lastPrintedSale, setLastPrintedSale] = useState(null);
    const [isPrinterConfigModalOpen, setIsPrinterConfigModalOpen] = useState(false);

    const refreshPrintAgentStatus = useCallback(async () => {
        const status = await checkPrintAgentHealth({ timeoutMs: 1500 });
        setPrintAgentStatus(status);
        return status;
    }, []);

    useEffect(() => {
        if (!isTabActive) return undefined;
        refreshPrintAgentStatus();
        const timer = setInterval(() => {
            refreshPrintAgentStatus();
        }, 30000);
        return () => clearInterval(timer);
    }, [isTabActive, refreshPrintAgentStatus]);

    const handleToggleLocalAutoPrint = (enabled) => {
        setLocalAutoPrint(enabled);
        setLocalAutoPrintPref(enabled);
        toast.info(enabled
            ? 'Impresión directa automática activada (listo tras cobrar)'
            : 'Impresión automática desactivada (mostrará resumen de venta)');
    };

    // Export Data (FEX)
    const [fexData, setFexData] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.fexData || { itemType: 1, enclosure: '', country: '' };
    });

    // Remission Data (NR)
    const [nrData, setNrData] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.nrData || { type: '02', transporterName: '', vehiclePlate: '' };
    });
    
    // Items State
    const [cart, setCart] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.cart || [];
    });
    const [generalDiscount, setGeneralDiscount] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.generalDiscount || 0;
    });
    const [generalDiscountPercentage, setGeneralDiscountPercentage] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.generalDiscountPercentage ?? null;
    });
    const [isGeneralDiscountModalOpen, setIsGeneralDiscountModalOpen] = useState(false);
    const [selectedDiscountItem, setSelectedDiscountItem] = useState(null);

    // Payment State
    const [payments, setPayments] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.payments || [];
    });
    const [currentPayment, setCurrentPayment] = useState({
        metodo_pago: '01',
        monto: '',
        referencia: '',
        num_cheque: '',
        last_digits: ''
    });
    const [entregado, setEntregado] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.entregado || '';
    });
    
    // UI State
    const [isProductModalOpen, setIsProductModalOpen] = useState(false);
    const [productSearch, setProductSearch] = useState('');
    const [debouncedProductSearch, setDebouncedProductSearch] = useState('');
    const [modalPage, setModalPage] = useState(1);
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('');
    const [productViewMode, setProductViewMode] = useState('grid'); // 'grid' | 'list'
    
    // Lot Selection Modal State (Alt + Shift + L)
    const [isLotModalOpen, setIsLotModalOpen] = useState(false);
    const [lotSearch, setLotSearch] = useState('');
    const [showAllLots, setShowAllLots] = useState(false);
    const [lotWarningTarget, setLotWarningTarget] = useState(null);

    // Remisiones Pendientes Modal State
    const [isRemisionesModalOpen, setIsRemisionesModalOpen] = useState(false);

    // Comida a la Vista Modal State (F4 / Alt + M)
    const [isComidaVistaModalOpen, setIsComidaVistaModalOpen] = useState(false);
    
    // Quick Add State (Like Purchases)
    const [quickBarcode, setQuickBarcode] = useState('');
    const [quickProd, setQuickProd] = useState(null);
    const [quickCant, setQuickCant] = useState('1');
    const [quickPrecio, setQuickPrecio] = useState('0');
    const [quickDesc, setQuickDesc] = useState('');
    
    // Customer Management State
    const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
    const [editingCustomer, setEditingCustomer] = useState(null);
    const [docNumberValue, setDocNumberValue] = useState('');
    const [docType, setDocType] = useState('DUI');
    const [nrcValue, setNrcValue] = useState('');
    const [condicionFiscal, setCondicionFiscal] = useState('contribuyente');
    const [selectedDept, setSelectedDept] = useState('');
    const [selectedMun, setSelectedMun] = useState('');
    const [selectedDistrito, setSelectedDistrito] = useState('');
    const [selectedActivity, setSelectedActivity] = useState('');
    const [selectedPais, setSelectedPais] = useState('9579');

    // Customer Search Modal State
    const [isCustomerSearchOpen, setIsCustomerSearchOpen] = useState(false);
    const [customerName, setCustomerName] = useState('');
    const [customerNit, setCustomerNit] = useState('');
    const [customerNrc, setCustomerNrc] = useState('');
    const [debouncedCustomerName, setDebouncedCustomerName] = useState('');
    const [debouncedCustomerNit, setDebouncedCustomerNit] = useState('');
    const [debouncedCustomerNrc, setDebouncedCustomerNrc] = useState('');
    const [customerSearchPage, setCustomerSearchPage] = useState(1);

    // Shift Management State
    const [currentShift, setCurrentShift] = useState(null);
    const [isLoadingShift, setIsLoadingShift] = useState(false);

    // Fuel Modal State
    const [isFuelModalOpen, setIsFuelModalOpen] = useState(false);
    const [fuelProd, setFuelProd] = useState(null);
    const [fuelAmount, setFuelAmount] = useState('');
    const [fuelQty, setFuelQty] = useState('');

    // Reference Management State
    const [referencingSale, setReferencingSale] = useState(() => {
        const draft = getInitialStateDraft();
        return draft?.referencingSale || null;
    });

    // Refs for Keyboard Navigation
    const customerSelectRef = useRef(null);
    const barcodeInputRef = useRef(null);
    const qtyInputRef = useRef(null);
    const priceInputRef = useRef(null);
    const descInputRef = useRef(null);
    const barcodeLookupInFlightRef = useRef(false);
    const scanEntryRef = useRef(null);
    const quickAddFocusRef = useRef(false);
    const posFocusTimerRef = useRef(null);
    const latestTipoDteRef = useRef(tipoDte);
    latestTipoDteRef.current = tipoDte;
    const latestCustomerIdRef = useRef(customerId);
    latestCustomerIdRef.current = customerId;
    const latestCartLengthRef = useRef(cart.length);
    latestCartLengthRef.current = cart.length;
    const isSubmittingSaleRef = useRef(false);
    const saleIdempotencyKeyRef = useRef(null);
    const isSuccessModalOpenRef = useRef(isSuccessModalOpen);
    isSuccessModalOpenRef.current = isSuccessModalOpen;
    const saleResultRef = useRef(saleResult);
    saleResultRef.current = saleResult;
    const activeViewRef = useRef(activeView);
    activeViewRef.current = activeView;

    const schedulePosFocus = useCallback((target, delay = 50) => {
        if (posFocusTimerRef.current) {
            clearTimeout(posFocusTimerRef.current);
            posFocusTimerRef.current = null;
        }
        const applyFocus = () => {
            if (target === 'customer') {
                customerSelectRef.current?.focus();
            } else {
                barcodeInputRef.current?.focus();
            }
        };
        if (delay <= 0) {
            applyFocus();
            return;
        }
        posFocusTimerRef.current = setTimeout(() => {
            posFocusTimerRef.current = null;
            applyFocus();
        }, delay);
    }, []);

    useEffect(() => {
        return () => {
            if (posFocusTimerRef.current) {
                clearTimeout(posFocusTimerRef.current);
                posFocusTimerRef.current = null;
            }
        };
    }, []);

    useDirtyTracker('terminal', (Array.isArray(cart) && cart.length > 0) || isSuccessModalOpen);

    // Snapshot sincrónico para preservar todo el contexto POS ante una recarga controlada de actualización
    const updateSnapshotRef = useRef(null);
    updateSnapshotRef.current = {
        activeView,
        sellerSession,
        cart,
        customerId,
        customerBranchId,
        customerFleetId,
        manualCustomerName,
        sellerId,
        tipoDte,
        condicionPago,
        linkedDocs,
        referencingSale: referencingSale || null,
        fexData,
        nrData,
        generalDiscount,
        generalDiscountPercentage,
        applyRetencion,
        applyPercepcion,
        payments,
        entregado,
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            try { sessionStorage.removeItem(UPDATE_SNAPSHOT_KEY); } catch {}
        }, 1500);
        return () => clearTimeout(timer);
    }, [UPDATE_SNAPSHOT_KEY]);

    useEffect(() => {
        const handleFlushDrafts = () => {
            const snap = updateSnapshotRef.current;
            if (!snap) return;
            const now = Date.now();
            try {
                sessionStorage.setItem(UPDATE_SNAPSHOT_KEY, JSON.stringify({ ...snap, savedAt: now }));
                if (snap.sellerSession) {
                    sessionStorage.setItem(SELLER_KEY, JSON.stringify(snap.sellerSession));
                }
                if (Array.isArray(snap.cart) && snap.cart.length > 0 && user?.id && user?.company_id) {
                    localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...snap, savedAt: now }));
                }
            } catch (e) {
                console.warn('Error guardando snapshot POS previo a actualización:', e);
            }
        };
        window.addEventListener('sipe:flush-drafts', handleFlushDrafts);
        return () => window.removeEventListener('sipe:flush-drafts', handleFlushDrafts);
    }, [UPDATE_SNAPSHOT_KEY, SELLER_KEY, DRAFT_KEY, user?.id, user?.company_id]);

    // Auto-guardado dinámico de borrador de venta en localStorage
    useEffect(() => {
        if (!user?.id || !user?.company_id) return;
        // Regla: Un borrador SOLO se guarda si el usuario ha agregado productos reales al carrito
        const hasValidDraft = Array.isArray(cart) && cart.length > 0;
        if (hasValidDraft) {
            try {
                const draft = {
                    cart,
                    customerId,
                    customerBranchId,
                    customerFleetId,
                    manualCustomerName,
                    sellerId,
                    tipoDte,
                    condicionPago,
                    linkedDocs,
                    referencingSale: referencingSale || null,
                    fexData,
                    nrData,
                    generalDiscount,
                    generalDiscountPercentage,
                    applyRetencion,
                    applyPercepcion,
                    payments,
                    entregado,
                    savedAt: Date.now()
                };
                localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
            } catch (e) {
                console.warn('Error guardando borrador de venta:', e);
            }
        } else {
            // Si el carrito está vacío, no existe borrador a retener
            localStorage.removeItem(DRAFT_KEY);
        }
    }, [cart, customerId, customerBranchId, customerFleetId, manualCustomerName, sellerId, tipoDte, condicionPago, linkedDocs, referencingSale, fexData, nrData, generalDiscount, generalDiscountPercentage, applyRetencion, applyPercepcion, payments, entregado, DRAFT_KEY, user?.id, user?.company_id]);

    // Notificar al montar si se recuperó un borrador previo válido
    useEffect(() => {
        try {
            const raw = localStorage.getItem(DRAFT_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed?.cart) && parsed.cart.length > 0) {
                    toast.info('Borrador de venta recuperado automáticamente', {
                        id: 'pos-draft-restored',
                        duration: 3500
                    });
                } else {
                    localStorage.removeItem(DRAFT_KEY);
                }
            }
        } catch {}
    }, [DRAFT_KEY]);

    // Queries
    const { data: currentCompany } = useQuery({
        queryKey: ['company', user?.company_id],
        queryFn: async () => unwrapList(await axios.get('/api/companies')).find(c => String(c.id) === String(user?.company_id)),
        enabled: !!user?.company_id
    });
    const feIdLimit = resolveFeIdLimit(currentCompany);

    const { data: taxSettings } = useQuery({
        queryKey: ['tax-settings'],
        queryFn: async () => (await axios.get('/api/taxes')).data,
    });

    const { data: contingencyData } = useQuery({
        queryKey: ['contingency', 'status'],
        queryFn: async () => (await axios.get('/api/contingency/status')).data,
        refetchInterval: isTabActive ? 5000 : false,
    });
    const activeContingency = (contingencyData?.history || []).find(c => c.estado === 'OPEN');

    const [customersCache, setCustomersCache] = useState({});

    // Asegurar que el cliente seleccionado (por borrador o remisión) esté cargado en caché
    useEffect(() => {
        const cid = parseInt(customerId, 10);
        if (!cid || customersCache[cid]) return;
        let cancelled = false;
        axios.get(`/api/customers/${cid}`)
            .then(res => {
                if (!cancelled && res.data?.id) {
                    setCustomersCache(prev => ({ ...prev, [res.data.id]: res.data }));
                }
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [customerId, customersCache]);

    const loadCustomersOptions = useCallback(async (search, page) => {
        const { data } = await axios.get('/api/customers', {
            params: { search: search || undefined, page, limit: 50 }
        });
        if (data?.data?.length) {
            setCustomersCache(prev => {
                const next = { ...prev };
                data.data.forEach(c => { next[c.id] = c; });
                return next;
            });
        }
        return data;
    }, []);

    const { data: customerSearchData = { data: [], total: 0, totalPages: 0 }, isLoading: isLoadingCustomerSearch } = useQuery({
        queryKey: ['terminal-customers', debouncedCustomerName, debouncedCustomerNit, debouncedCustomerNrc, customerSearchPage],
        queryFn: async () => (await axios.get('/api/customers', {
            params: {
                nombre: debouncedCustomerName || undefined,
                nit: debouncedCustomerNit || undefined,
                nrc: debouncedCustomerNrc || undefined,
                page: customerSearchPage,
                limit: 50
            }
        })).data,
        enabled: isCustomerSearchOpen
    });

    React.useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedCustomerName(customerName);
            setDebouncedCustomerNit(customerNit);
            setDebouncedCustomerNrc(customerNrc);
            setCustomerSearchPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [customerName, customerNit, customerNrc]);

    // Categorías de productos para filtro en modal F3
    const { data: productCategoriesData } = useQuery({
        queryKey: ['categories-terminal'],
        queryFn: async () => (await axios.get('/api/categories', { params: { limit: 1000 } })).data,
        enabled: isProductModalOpen,
        staleTime: 1000 * 60 * 5
    });
    const categoriesList = useMemo(() => {
        if (!productCategoriesData) return [];
        return Array.isArray(productCategoriesData.data) ? productCategoriesData.data : (Array.isArray(productCategoriesData) ? productCategoriesData : []);
    }, [productCategoriesData]);

    const { data: modalProductsData = { data: [], total: 0, totalPages: 0 }, isLoading: isLoadingModalProducts, isFetching: isFetchingModalProducts } = useQuery({
        queryKey: ['terminal-products', debouncedProductSearch, sellerSession?.branch_id, sellerSession?.pos_id, selectedCategoryFilter, modalPage],
        queryFn: async () => (await axios.get('/api/products', {
            params: {
                search: debouncedProductSearch || undefined,
                branch_id: sellerSession?.branch_id,
                pos_id: sellerSession?.pos_id,
                category_id: (selectedCategoryFilter && selectedCategoryFilter !== 'combos') ? selectedCategoryFilter : undefined,
                status: 'activo',
                limit: 24,
                page: modalPage
            }
        })).data,
        enabled: !!sellerSession?.branch_id && isProductModalOpen
    });

    React.useEffect(() => {
        const timer = setTimeout(() => { setDebouncedProductSearch(productSearch); setModalPage(1); }, 250);
        return () => clearTimeout(timer);
    }, [productSearch]);

    const handleFlushProductSearch = useCallback((val) => {
        setDebouncedProductSearch(val);
        setModalPage(1);
    }, []);

    const { data: combos = [] } = useQuery({
        queryKey: ['combos-all', sellerSession?.branch_id],
        queryFn: async () => (await axios.get('/api/combos', { params: { limit: 1000, branch_id: sellerSession?.branch_id } })).data?.data || [],
        enabled: !!sellerSession?.branch_id
    });

    // POS & Branch info for policies and discount controls
    const { data: posList = [] } = useQuery({
        queryKey: ['pos'],
        queryFn: async () => (await axios.get('/api/pos')).data,
        staleTime: 60000,
    });

    const currentPos = useMemo(() => {
        if (!sellerSession?.pos_id || !posList.length) return null;
        return posList.find(p => String(p.id) === String(sellerSession.pos_id)) || null;
    }, [sellerSession?.pos_id, posList]);

    const { data: branchList = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => (await axios.get('/api/branches')).data,
        staleTime: 60000,
    });

    const currentBranch = useMemo(() => {
        const bId = sellerSession?.branch_id || user?.branch_id;
        if (!bId || !branchList.length) return null;
        return branchList.find(b => String(b.id) === String(bId)) || null;
    }, [sellerSession?.branch_id, user?.branch_id, branchList]);

    const remisionConValores = useMemo(() => {
        return Boolean(currentBranch?.remision_con_valores === 1 || currentBranch?.remision_con_valores === true || currentBranch?.remision_con_valores === '1');
    }, [currentBranch?.remision_con_valores]);

    const userPermissions = useMemo(() => {
        if (!user) return [];
        if (user.role === 'SuperAdmin') return ['ALL'];
        let p = user.permissions;
        if (typeof p === 'string') {
            try { p = JSON.parse(p); } catch { p = []; }
        }
        return Array.isArray(p) ? p : [];
    }, [user]);

    const hasPerm = useCallback((key) => {
        if (!user) return false;
        if (user.role === 'SuperAdmin') return true;
        return userPermissions.includes(key);
    }, [user, userPermissions]);

    const posAllowsDiscounts = Boolean(currentPos && currentPos.allow_discounts && Number(currentPos.allow_discounts) !== 0);
    const canApplyItemDiscount = posAllowsDiscounts && hasPerm('apply_item_discount');
    const canApplyGeneralDiscount = posAllowsDiscounts && hasPerm('apply_general_discount');

    const hasItemDiscounts = useMemo(() => cart.some(item => (parseFloat(item.descuento) || 0) > 0), [cart]);
    const hasGeneralDiscount = (parseFloat(generalDiscount) || 0) > 0;

    const branchPercentages = useMemo(() => {
        const raw = currentBranch?.discount_percentages;
        if (!raw) return [5, 10, 15, 20];
        if (Array.isArray(raw)) return raw.map(Number).filter(n => !isNaN(n) && n > 0);
        if (typeof raw === 'string') {
            try {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed.map(Number).filter(n => !isNaN(n) && n > 0);
            } catch {
                return raw.split(',').map(s => parseFloat(s.trim())).filter(n => !isNaN(n) && n > 0);
            }
        }
        return [5, 10, 15, 20];
    }, [currentBranch]);

    const maxDiscountAmount = currentBranch?.max_discount_amount ? parseFloat(currentBranch.max_discount_amount) : null;
    const maxDiscountPercentage = currentBranch?.max_discount_percentage ? parseFloat(currentBranch.max_discount_percentage) : null;

    // Lotes Ovoproductos para selección rápida (Alt + Shift + L)
    const { 
        data: companyEggLots = [], 
        isLoading: isLoadingLots,
        refetch: refetchLots 
    } = useQuery({
        queryKey: ['sales-company-egg-lots', user?.company_id],
        queryFn: async () => {
            try {
                const res = await axios.get('/api/egg-industrial/traceability-360/available-lots', {
                    params: { all_lots: 'true' }
                });
                return Array.isArray(res.data) ? res.data : [];
            } catch {
                return [];
            }
        },
        staleTime: 60 * 1000,
        retry: false
    });

    const {
        data: companyShellEggLots = [],
        isLoading: isLoadingShellLots,
        refetch: refetchShellLots
    } = useQuery({
        queryKey: ['sales-company-shell-egg-lots', user?.company_id],
        queryFn: async () => {
            try {
                const res = await axios.get('/api/egg-industrial/traceability-360/available-shell-lots');
                return Array.isArray(res.data?.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
            } catch {
                return [];
            }
        },
        staleTime: 60 * 1000,
        retry: false
    });

    const hasEggLots = companyEggLots.length > 0 || companyShellEggLots.length > 0;

    const availableLots = useMemo(() => {
        if (!companyEggLots || companyEggLots.length === 0) return [];
        let list = companyEggLots;
        if (!showAllLots) {
            list = list.filter(l => l.has_stock);
        }
        if (lotSearch && lotSearch.trim()) {
            const q = lotSearch.trim().toLowerCase();
            list = list.filter(l => 
                (l.lot_code && l.lot_code.toLowerCase().includes(q)) ||
                (l.product_type && l.product_type.toLowerCase().includes(q)) ||
                (l.presentation && l.presentation.toLowerCase().includes(q)) ||
                (l.barcode && l.barcode.includes(q))
            );
        }
        return list;
    }, [companyEggLots, showAllLots, lotSearch]);

    useEffect(() => {
        if (isLotModalOpen && hasEggLots) {
            refetchLots();
            refetchShellLots();
        }
    }, [isLotModalOpen, hasEggLots, refetchLots, refetchShellLots]);

    const { data: customerDiscounts = [] } = useQuery({
        queryKey: ['customer-discounts', sellerSession?.branch_id],
        queryFn: async () => (await axios.get('/api/customer-discounts', { params: { branch_id: sellerSession?.branch_id } })).data,
        enabled: !!sellerSession?.branch_id
    });

    // Helper to get specific customer discount
    const getCustomerDiscount = (productId) => {
        if (!selectedCustomerData?.id || !productId) return null;
        return customerDiscounts.find(d => d.product_id === productId && d.customer_id === selectedCustomerData.id);
    };

    // Acuerdos de precios pactados con cliente (Multi-empresa: si no tiene acuerdos activos, continúa normal)
    const { data: customerAgreements = [] } = useQuery({
        queryKey: ['customer-agreements-sales', customerId],
        queryFn: async () => {
            const res = await axios.get(`/api/crm/customer-agreements/active-by-customer/${customerId}`);
            return Array.isArray(res.data) ? res.data : (res.data?.data || []);
        },
        enabled: !!customerId,
        staleTime: 60000
    });

    // Helper para verificar y obtener el precio pactado de un producto para el cliente actual
    const getCustomerAgreedPrice = useCallback((itemData) => {
        if (!customerId || !customerAgreements || customerAgreements.length === 0 || !itemData) {
            return null;
        }
        const prodId = Number(itemData.id);
        const prodName = (itemData.nombre || itemData.name || '').toUpperCase();
        const prodCode = (itemData.codigo || itemData.barcode || '').toUpperCase();

        // 1. Coincidencia directa por product_id vinculado
        let agreement = customerAgreements.find(a => a.status === 'activo' && Number(a.product_id) === prodId);

        // 2. Coincidencia por regla heurística (tipo de producto + presentación en nombre/código)
        if (!agreement) {
            agreement = customerAgreements.find(a => {
                if (a.status !== 'activo') return false;
                const typeMatches = (
                    (a.product_type === 'Huevo Entero' && (prodName.includes('ENTERO') || prodCode.startsWith('HE'))) ||
                    (a.product_type === 'Clara' && (prodName.includes('CLARA') || prodCode.startsWith('CL'))) ||
                    (a.product_type === 'Yema' && (prodName.includes('YEMA') || prodCode.startsWith('YM')))
                );
                if (!typeMatches) return false;

                const pres = (a.presentation || '').toUpperCase().replace(/\s+/g, '');
                const normName = prodName.replace(/\s+/g, '');
                const normCode = prodCode.replace(/\s+/g, '');
                return normName.includes(pres) || normCode.includes(pres);
            });
        }

        if (agreement) {
            let unitPrice = parseFloat(agreement.agreed_unit_price);
            if (!unitPrice || isNaN(unitPrice) || unitPrice <= 0) {
                const priceLb = parseFloat(agreement.agreed_price_per_lb) || 0;
                let weight = 1;
                const presMatch = (agreement.presentation || '').match(/(\d+)/);
                if (presMatch) weight = parseFloat(presMatch[1]);
                unitPrice = priceLb * weight;
            }
            return {
                agreementId: agreement.id,
                agreedUnitPrice: unitPrice,
                pricePerLb: parseFloat(agreement.agreed_price_per_lb),
                presentation: agreement.presentation,
                productType: agreement.product_type
            };
        }
        return null;
    }, [customerId, customerAgreements]);

    // Recalcular ítems del carrito si se cambia o asigna cliente con acuerdos comerciales
    useEffect(() => {
        if (!customerId || !customerAgreements.length || !cart.length) return;
        let anyUpdated = false;
        const newCart = cart.map(item => {
            if (item.isManual || item.combo_id || !item.id) return item;
            const agreed = getCustomerAgreedPrice(item);
            if (agreed && Math.abs(parseFloat(item.precio || 0) - agreed.agreedUnitPrice) > 0.0001) {
                anyUpdated = true;
                return {
                    ...item,
                    precio: agreed.agreedUnitPrice,
                    isAgreedPrice: true,
                    agreedPriceInfo: agreed
                };
            }
            return item;
        });
        if (anyUpdated) {
            setCart(newCart);
            toast.info('Se actualizaron los precios del carrito según los acuerdos pactados con el cliente.');
        }
    }, [customerAgreements, customerId, getCustomerAgreedPrice]);

    // Product discount rules (independientes del cliente)
    const { data: productDiscountRules = [] } = useQuery({
        queryKey: ['discount-rules', 'active'],
        queryFn: async () => (await axios.get('/api/discount-rules?active=1')).data,
        staleTime: 60000,
    });

    const getProductDiscountRule = (productId) => {
        if (!productId) return null;
        return productDiscountRules.find(r => r.product_id == productId && r.active);
    };

    // Promociones comerciales de tienda activas (2x1, 2da al 50%, paquetes fijos, escala volumen)
    const { data: activePromotions = [] } = useQuery({
        queryKey: ['active-promotions-pos', sellerSession?.branch_id || user?.branch_id],
        queryFn: async () => {
            const bId = sellerSession?.branch_id || user?.branch_id;
            const res = await axios.get('/api/promotions/active-pos', {
                params: bId ? { branch_id: bId } : undefined
            });
            return Array.isArray(res.data) ? res.data : [];
        },
        staleTime: 60000,
    });

    const findPromotionForProduct = useCallback((productId) => {
        if (!productId || !activePromotions?.length) return null;
        const numId = Number(productId);
        return activePromotions.find(promo => {
            if (!isPromoApplicableNow(promo)) return false;
            return Array.isArray(promo.product_ids) && promo.product_ids.some(id => Number(id) === numId);
        }) || null;
    }, [activePromotions]);

    const computeItemDiscount = useCallback((item, newQty, newPrice = null) => {
        const qty = parseFloat(newQty) || 0;
        const price = newPrice !== null ? parseFloat(newPrice) : (parseFloat(item.precio) || 0);
        const lineGross = qty * price;
        const isFuel = item.tipo_combustible > 0;
        const fovial = isFuel ? Math.round(qty * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100 : 0;
        const cotrans = isFuel ? Math.round(qty * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100 : 0;
        const fuelTaxes = fovial + cotrans;
        const discountableBase = Math.max(0, lineGross - fuelTaxes);

        if (qty <= 0 || discountableBase <= 0) {
            return { descuento: 0, unitDiscount: 0, promoApplied: null, upsellPromo: null, discountApplied: false };
        }

        // 1. Evaluar promoción comercial activa de tienda si no tiene descuento manual explícito
        if (!item.isManual && !item.combo_id && item.id && !item.isManualDiscount) {
            const promo = findPromotionForProduct(item.id);
            if (promo) {
                const promoRes = computePromotionDiscount(promo, qty, price, discountableBase);
                if (promoRes.discount > 0 || promoRes.upsellPromo) {
                    const unitDiscount = qty > 0 ? (promoRes.discount / qty) : 0;
                    return {
                        descuento: promoRes.discount,
                        unitDiscount,
                        promoApplied: promoRes.promoApplied,
                        upsellPromo: promoRes.upsellPromo,
                        discountApplied: promoRes.discount > 0
                    };
                }
            }
        }

        // 2. Regla de descuento de producto si fue aplicada
        if (item.discountRule && item.discountApplied) {
            const rule = item.discountRule;
            let discountAmount = 0;
            if (rule.discount_type === 'percentage') {
                const pct = parseFloat(rule.discount_value) || 0;
                discountAmount = Math.round((discountableBase * (pct / 100)) * 100) / 100;
            } else {
                const fixedUnit = parseFloat(rule.discount_value) || 0;
                const fixedTotal = Math.round((fixedUnit * qty) * 100) / 100;
                discountAmount = Math.min(fixedTotal, discountableBase);
            }
            discountAmount = Math.min(discountAmount, discountableBase);
            const unitDiscount = qty > 0 ? (discountAmount / qty) : 0;
            return { descuento: discountAmount, unitDiscount, promoApplied: null, upsellPromo: null, discountApplied: true };
        }

        // 3. Descuento manual previo por unidad
        if (item.unitDiscount > 0) {
            const discountAmount = Math.min(Math.round((item.unitDiscount * qty) * 100) / 100, discountableBase);
            return { descuento: discountAmount, unitDiscount: item.unitDiscount, promoApplied: null, upsellPromo: null, discountApplied: discountAmount > 0 };
        }

        if (item.descuento > 0 && item.cantidad > 0) {
            const prevUnit = item.descuento / item.cantidad;
            const discountAmount = Math.min(Math.round((prevUnit * qty) * 100) / 100, discountableBase);
            return { descuento: discountAmount, unitDiscount: prevUnit, promoApplied: null, upsellPromo: null, discountApplied: discountAmount > 0 };
        }

        return { descuento: 0, unitDiscount: 0, promoApplied: null, upsellPromo: null, discountApplied: false };
    }, [taxSettings, findPromotionForProduct]);

    // Re-evaluar promociones del carrito cuando se carguen o cambien las promociones activas
    useEffect(() => {
        if (!activePromotions?.length || !cart.length) return;
        setCart(prevCart => {
            let anyChanged = false;
            const updated = prevCart.map(item => {
                if (item.isManual || item.combo_id || item.isManualDiscount) return item;
                const res = computeItemDiscount(item, item.cantidad, item.precio);
                if (
                    res.descuento !== (item.descuento || 0) ||
                    JSON.stringify(res.promoApplied) !== JSON.stringify(item.promoApplied || null) ||
                    JSON.stringify(res.upsellPromo) !== JSON.stringify(item.upsellPromo || null)
                ) {
                    anyChanged = true;
                    return {
                        ...item,
                        descuento: res.descuento,
                        unitDiscount: res.unitDiscount,
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.descuento > 0
                    };
                }
                return item;
            });
            return anyChanged ? updated : prevCart;
        });
    }, [activePromotions, computeItemDiscount]);

    const applyDiscountRule = (itemId) => {
        if (!posAllowsDiscounts) {
            toast.error('Los descuentos están inhabilitados en este punto de venta.');
            return;
        }
        if (hasGeneralDiscount) {
            toast.error('No se puede aplicar descuento por producto: ya existe un descuento general activo en la venta.');
            return;
        }
        const item = cart.find(i => i.id === itemId || i.combo_id === itemId);
        if (!item || !item.discountRule) return;

        const qty = parseFloat(item.cantidad) || 0;
        const price = parseFloat(item.precio) || 0;
        const lineGross = qty * price;
        const isFuel = item.tipo_combustible > 0;
        const fovial = isFuel ? Math.round(qty * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100 : 0;
        const cotrans = isFuel ? Math.round(qty * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100 : 0;
        const fuelTaxes = fovial + cotrans;
        const discountableBase = Math.max(0, lineGross - fuelTaxes);

        if (discountableBase <= 0) {
            toast.error('Este producto no cuenta con base gravada descontable.');
            return;
        }

        const rule = item.discountRule;
        let discountAmount = 0;
        if (rule.discount_type === 'percentage') {
            const pct = parseFloat(rule.discount_value) || 0;
            discountAmount = Math.round((discountableBase * (pct / 100)) * 100) / 100;
        } else {
            const fixedUnit = parseFloat(rule.discount_value) || 0;
            const fixedTotal = Math.round((fixedUnit * qty) * 100) / 100;
            discountAmount = Math.min(fixedTotal, discountableBase);
        }

        const unitDiscount = qty > 0 ? (discountAmount / qty) : 0;

        setCart(cart.map(i =>
            (i.id === itemId || i.combo_id === itemId)
                ? { ...i, descuento: discountAmount, unitDiscount, discountApplied: true }
                : i
        ));
        toast.success(`${item.nombre}: descuento de $${discountAmount.toFixed(2)} aplicado (${rule.discount_type === 'percentage' ? `${rule.discount_value}%` : `$${rule.discount_value}/u`})`);
    };

    const calculateDiscountedPrice = (originalPrice, discount) => {
        if (!discount) return originalPrice;
        if (discount.discount_type === 'PORCENTAJE') {
            return originalPrice * (1 - parseFloat(discount.discount_value) / 100);
        }
        return Math.max(0, originalPrice - parseFloat(discount.discount_value));
    };

    const handleApplyItemDiscount = (itemId, discountAmount) => {
        if (discountAmount > 0 && hasGeneralDiscount) {
            toast.error('No se puede aplicar descuento por producto: ya existe un descuento general activo en la venta.');
            return;
        }
        setCart(prev => prev.map(item => {
            if (item.id === itemId || item.combo_id === itemId) {
                const qty = parseFloat(item.cantidad) || 1;
                return { 
                    ...item, 
                    descuento: discountAmount, 
                    discountApplied: discountAmount > 0,
                    isManualDiscount: discountAmount > 0,
                    promoApplied: null,
                    upsellPromo: null,
                    unitDiscount: qty > 0 ? (discountAmount / qty) : 0
                };
            }
            return item;
        }));
        toast.success(`Descuento de $${discountAmount.toFixed(2)} aplicado al producto`);
    };

    const handleRemoveItemDiscount = (itemId) => {
        setCart(prev => prev.map(item => {
            if (item.id === itemId || item.combo_id === itemId) {
                const cleanItem = { ...item, descuento: 0, unitDiscount: 0, discountApplied: false, isManualDiscount: false, promoApplied: null, upsellPromo: null };
                const recomputed = computeItemDiscount(cleanItem, cleanItem.cantidad, cleanItem.precio);
                return { ...cleanItem, ...recomputed };
            }
            return item;
        }));
        toast.info('Descuento de producto removido');
    };

    const handleApplyGeneralDiscount = (discountAmount, discountPercentage = null) => {
        if (hasItemDiscounts) {
            toast.error('No se puede aplicar descuento general: ya existen productos con descuento individual en la venta.');
            return;
        }
        setGeneralDiscount(discountAmount);
        setGeneralDiscountPercentage(discountPercentage);
        toast.success(`Descuento general de $${discountAmount.toFixed(2)} aplicado a la venta`);
    };

    const handleRemoveGeneralDiscount = () => {
        setGeneralDiscount(0);
        setGeneralDiscountPercentage(null);
        toast.info('Descuento general removido');
    };

    // Catalogs for Customer Modal
    const { data: departments = [] } = useQuery({
        queryKey: ['catalogs', 'departments'],
        queryFn: async () => (await axios.get('/api/catalogs/departments')).data
    });

    const { data: municipalities = [] } = useQuery({
        queryKey: ['catalogs', 'municipalities', selectedDept],
        queryFn: async () => (await axios.get(`/api/catalogs/municipalities?dep_code=${selectedDept}`)).data,
        enabled: !!selectedDept
    });

    const { data: activities = [] } = useQuery({
        queryKey: ['catalogs', 'actividades'],
        queryFn: async () => (await axios.get('/api/catalogs/actividades')).data
    });

    const { data: distritos = [] } = useQuery({
        queryKey: ['catalogs', 'distritos', selectedDept],
        queryFn: async () => (await axios.get(`/api/catalogs/districts?dep_code=${selectedDept}`)).data,
        enabled: !!selectedDept
    });

    const { data: personTypes = [] } = useQuery({
        queryKey: ['catalogs', 'cat_029_tipo_persona'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_029_tipo_persona')).data
    });

    const { data: countries = [] } = useQuery({
        queryKey: ['catalogs', 'cat_020_pais'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_020_pais')).data
    });

    const { data: paymentMethods = [] } = useQuery({
        queryKey: ['catalogs', 'cat_017_forma_pago'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_017_forma_pago')).data
    });

    const { data: condiciones = [] } = useQuery({
        queryKey: ['catalogs', 'cat_016_condicion_operacion'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_016_condicion_operacion')).data
    });

    // Helper: Format Document Number (DUI / NIT)
    const formatDocumentNumber = (value, type = 'DUI') => {
        if (!value) return '';
        const digits = value.replace(/\D/g, '');
        if (type === 'DUI') {
            if (digits.length <= 8) return digits;
            return `${digits.slice(0, 8)}-${digits.slice(8, 9)}`;
        } else if (type === 'NIT') {
            if (digits.length <= 4) return digits;
            if (digits.length <= 10) return `${digits.slice(0, 4)}-${digits.slice(4, 10)}`;
            if (digits.length <= 13) return `${digits.slice(0, 4)}-${digits.slice(4, 10)}-${digits.slice(10, 13)}`;
            return `${digits.slice(0, 4)}-${digits.slice(4, 10)}-${digits.slice(10, 13)}-${digits.slice(13, 14)}`;
        }
        return value;
    };

    // Helper: Find selected customer data
    const selectedCustomerData = useMemo(() => {
        if (!customerId) return null;
        return customersCache[parseInt(customerId)] || null;
    }, [customerId, customersCache]);

    const { data: customerBranches = [] } = useQuery({
        queryKey: ['customer-branches', customerId],
        queryFn: async () => unwrapList(await axios.get('/api/customer-branches', { params: { customer_id: customerId } })),
        enabled: !!customerId
    });

    const customerBranchOptions = useMemo(() => {
        return (Array.isArray(customerBranches) ? customerBranches : []).map(b => {
            const ubicacion = [
                (b.distrito_nombre || b.distrito) ? `Dist. ${b.distrito_nombre || b.distrito}` : '',
                b.municipio_nombre || b.municipio || '',
                b.departamento_nombre || b.departamento || ''
            ].filter(Boolean).join(', ');
            const nombre = b.nombre || `Sucursal #${b.id}`;
            return {
                id: String(b.id),
                nombre,
                ubicacion,
                direccion: b.direccion || '',
                label: ubicacion ? `${nombre} — ${ubicacion}` : nombre
            };
        });
    }, [customerBranches]);

    // Helper: Find selected branch data if any
    const selectedBranchData = useMemo(() => {
        if (!customerBranchId || !Array.isArray(customerBranches) || !customerBranches.length) return null;
        return customerBranches.find(b => String(b.id) === String(customerBranchId)) || null;
    }, [customerBranchId, customerBranches]);

    // Fetch fleets for selected customer
    const { data: customerFleets = [] } = useQuery({
        queryKey: ['customer-fleets', customerId, 'active'],
        queryFn: async () => unwrapList(await axios.get('/api/customer-fleets', { params: { customer_id: customerId, only_active: '1' } })),
        enabled: !!customerId
    });

    // Helper: Find selected fleet data if any
    const selectedFleetData = useMemo(() => {
        if (!customerFleetId || !Array.isArray(customerFleets) || !customerFleets.length) return null;
        return customerFleets.find(f => String(f.id) === String(customerFleetId)) || null;
    }, [customerFleetId, customerFleets]);

    const handleFleetChange = (newFleetId) => {
        setCustomerFleetId(newFleetId);
        const fleetObj = newFleetId
            ? (Array.isArray(customerFleets) ? customerFleets : []).find(f => String(f.id) === String(newFleetId))
            : null;
        if (tipoDte === '04' && fleetObj) {
            setNrData(prev => ({
                ...prev,
                transporterName: fleetObj.motorista || prev.transporterName,
                vehiclePlate: fleetObj.placa || prev.vehiclePlate
            }));
        }
        if (tipoDte !== '05' && tipoDte !== '07') {
            if (fleetObj) {
                const vehicleInfo = [fleetObj.tipo_vehiculo, fleetObj.marca, fleetObj.modelo, fleetObj.anio].filter(Boolean).join(' ').trim();
                const descParts = [
                    fleetObj.placa ? `Placa: ${fleetObj.placa}` : '',
                    fleetObj.motorista ? `Motorista: ${fleetObj.motorista}` : '',
                    vehicleInfo ? `Unidad: ${vehicleInfo}` : ''
                ].filter(Boolean);
                const transportName = `TRANSPORTE — ${descParts.join(' | ')}`;
                setCart(prev => {
                    const hasExisting = prev.some(it => it.isTransportItem || it.id === 'transport-fleet-item');
                    if (hasExisting) {
                        return prev.map(it => (it.isTransportItem || it.id === 'transport-fleet-item')
                            ? { ...it, nombre: transportName }
                            : it);
                    }
                    return [...prev, {
                        id: 'transport-fleet-item',
                        product_id: null,
                        codigo: 'TRANSP',
                        nombre: transportName,
                        precio: 0,
                        cantidad: 1,
                        descuento: 0,
                        exento: false,
                        tipo_combustible: 0,
                        isManual: true,
                        isTransportItem: true
                    }];
                });
            } else {
                setCart(prev => prev.filter(it => !it.isTransportItem && it.id !== 'transport-fleet-item'));
            }
        }
    };

    // Active customer address info (resolving branch address when selected)
    const activeAddressInfo = useMemo(() => {
        if (!selectedCustomerData) return null;
        if (selectedBranchData) {
            return {
                isBranch: true,
                branchName: selectedBranchData.nombre,
                departamento: (selectedBranchData.departamento && String(selectedBranchData.departamento).trim()) || selectedCustomerData.departamento,
                municipio: (selectedBranchData.municipio && String(selectedBranchData.municipio).trim()) || selectedCustomerData.municipio,
                distrito: (selectedBranchData.distrito && String(selectedBranchData.distrito).trim()) || selectedCustomerData.distrito,
                departamento_nombre: selectedBranchData.departamento_nombre || selectedCustomerData.departamento_nombre,
                municipio_nombre: selectedBranchData.municipio_nombre || selectedCustomerData.municipio_nombre,
                distrito_nombre: selectedBranchData.distrito_nombre || selectedCustomerData.distrito_nombre,
                direccion: (selectedBranchData.direccion && String(selectedBranchData.direccion).trim()) || selectedCustomerData.direccion || 'Dirección s/n'
            };
        }
        return {
            isBranch: false,
            branchName: 'Principal',
            departamento: selectedCustomerData.departamento,
            municipio: selectedCustomerData.municipio,
            distrito: selectedCustomerData.distrito,
            departamento_nombre: selectedCustomerData.departamento_nombre,
            municipio_nombre: selectedCustomerData.municipio_nombre,
            distrito_nombre: selectedCustomerData.distrito_nombre,
            direccion: selectedCustomerData.direccion || 'Dirección s/n'
        };
    }, [selectedCustomerData, selectedBranchData]);

    // Campos de ubicación obligatorios para facturar (DTE)
    const getMissingLocationFields = (loc) => {
        if (!loc) return [];
        const missing = [];
        if (!loc.departamento) missing.push('Departamento');
        if (!loc.municipio) missing.push('Municipio');
        if (!loc.distrito) missing.push('Distrito');
        return missing;
    };

    const selectedCustomerMissing = activeAddressInfo ? getMissingLocationFields(activeAddressInfo) : [];

    const handleCustomerSelect = (value, option) => {
        setCustomerId(value);
        latestCustomerIdRef.current = value;
        setCustomerExemptOverride(null);
        if (option) {
            setCustomersCache(prev => ({ ...prev, [option.id]: option }));
        }
        if (value) {
            const cust = option || customersCache[parseInt(value)];
            if (cust) {
                const missing = getMissingLocationFields(cust);
                // Solo alertar si no es Factura (01) o si la venta es >= límite configurado por empresa
                if (missing.length > 0 && (tipoDte !== '01' || (totals?.total || 0) >= feIdLimit)) {
                    toast.warning(`El cliente "${cust.nombre}" no tiene ${missing.join(', ')}. Complételos para facturar.`);
                }
            }
            if (isPosReady) {
                // Trasladar el foco de inmediato antes de desmontar el portal del selector y reforzar tras el re-render
                barcodeInputRef.current?.focus();
                schedulePosFocus('barcode', 40);
            }
        } else if (isPosReady) {
            schedulePosFocus(
                DTE_TYPES_FOCUS_CUSTOMER.has(latestTipoDteRef.current) ? 'customer' : 'barcode',
                40
            );
        }
    };

    const handleTipoDteChange = (nextTipoDte) => {
        const prevTipoDte = latestTipoDteRef.current;
        setTipoDte(nextTipoDte);
        latestTipoDteRef.current = nextTipoDte;
        if (String(nextTipoDte) !== String(prevTipoDte)) {
            const keptDocs = filterCompatibleLinkedDocs(linkedDocs, nextTipoDte);
            const droppedCount = linkedDocs.length - keptDocs.length;
            if (droppedCount > 0) {
                setLinkedDocs(keptDocs);
                setCart(prev => stripIncompatibleItemRefs(prev, keptDocs, nextTipoDte));
                toast.info('Se limpiaron documentos vinculados incompatibles con el nuevo tipo de DTE');
            }
            if (!['05', '06'].includes(String(nextTipoDte))) {
                setReferencingSale(null);
            }
        }
        if (DTE_TYPES_FOCUS_CUSTOMER.has(nextTipoDte) && !latestCustomerIdRef.current) {
            schedulePosFocus('customer', 50);
        } else {
            schedulePosFocus('barcode', 50);
        }
    };

    const prevCustomerIdRef = useRef(customerId);
    useEffect(() => {
        if (prevCustomerIdRef.current !== customerId) {
            setCustomerBranchId('');
            setCustomerFleetId('');
            prevCustomerIdRef.current = customerId;
        }
    }, [customerId]);
    
    // Búsqueda optimizada (F3) para evitar lentitud con miles de ítems
    const { filteredProducts, filteredCombos } = useMemo(() => {
        if (!isProductModalOpen) return { filteredProducts: [], filteredCombos: [] };
        
        const search = productSearch.toLowerCase().trim();
        const tokens = search ? search.split(/\s+/).filter(Boolean) : [];

        let fCombos = [];
        if (!selectedCategoryFilter || selectedCategoryFilter === 'combos') {
            const activeCombos = combos.filter(c => c.status !== 'inactive');
            if (tokens.length === 0) {
                fCombos = activeCombos.slice(0, 24);
            } else {
                fCombos = activeCombos.filter(c => {
                    const haystack = `${c.name || ''} ${c.barcode || ''}`.toLowerCase();
                    return tokens.every(tok => haystack.includes(tok));
                }).slice(0, 24);
            }
        }

        const fProducts = selectedCategoryFilter === 'combos' ? [] : (modalProductsData?.data || []);

        return {
            filteredCombos: fCombos,
            filteredProducts: fProducts
        };
    }, [modalProductsData, combos, productSearch, isProductModalOpen, selectedCategoryFilter]);

    const handleEditCustomer = () => {
        if (!selectedCustomerData) return;
        setEditingCustomer(selectedCustomerData);
        setSelectedDept(selectedCustomerData.departamento || '');
        setSelectedMun(selectedCustomerData.municipio || '');
        setSelectedDistrito(selectedCustomerData.distrito || '');
        setSelectedActivity(selectedCustomerData.codigo_actividad || '');
        setCondicionFiscal(selectedCustomerData.condicion_fiscal || (selectedCustomerData.nrc ? 'contribuyente' : 'otro'));
        
        // Carga transparente de documento histórico (si solo tenía nit, lo carga en el campo único)
        const rawDoc = selectedCustomerData.numero_documento || selectedCustomerData.nit || '';
        const cleanDigits = rawDoc.replace(/\D/g, '');
        let inferredType = selectedCustomerData.tipo_documento || 'DUI';
        if (!selectedCustomerData.tipo_documento && selectedCustomerData.nit) {
            inferredType = cleanDigits.length === 14 ? 'NIT' : 'DUI';
        }
        setDocType(inferredType);
        setDocNumberValue(formatDocumentNumber(rawDoc, inferredType));
        setNrcValue(formatNRC(selectedCustomerData.nrc || ''));
        setSelectedPais(selectedCustomerData.pais || '9579');
        setIsCustomerModalOpen(true);
    };

    const isCustomerForeign = docType === 'Pasaporte' || docType === 'Carnet Resident' || docType === 'Otro' || condicionFiscal === 'extranjero';

    const handleCustomerSubmit = async (e) => {
        e.preventDefault();
        const formData = new FormData(e.target);
        const data = Object.fromEntries(formData);
        data.exento_iva = formData.get('exento_iva') === 'on';
        data.aplica_fovial = formData.get('aplica_fovial') === 'on';
        data.aplica_cotrans = formData.get('aplica_cotrans') === 'on';
        data.codigo_actividad = selectedActivity || null;
        data.tipo_documento = docType;
        data.condicion_fiscal = condicionFiscal;

        // Documento unificado y homologación automática DUI = NIT
        const rawDoc = (docNumberValue || '').trim();
        data.numero_documento = rawDoc || null;
        data.nit = rawDoc || null;
        data.nrc = (nrcValue || data.nrc || '').trim() || null;

        // Normalización de condición fiscal: sin NRC no puede ser contribuyente de IVA (es consumidor final / 'otro')
        if (!data.nrc && data.condicion_fiscal === 'contribuyente') {
            data.condicion_fiscal = 'otro';
        } else if (data.nrc && data.condicion_fiscal === 'otro') {
            data.condicion_fiscal = 'contribuyente';
        }

        // Inferencia automática de tipo de persona (2: Jurídica si tiene NIT o NRC, 1: Natural)
        data.tipo_persona = (docType === 'NIT' || data.nrc) ? '2' : (editingCustomer?.tipo_persona || '1');

        // País: si no es extranjero, se asigna El Salvador (9579)
        data.pais = isCustomerForeign ? (data.pais || selectedPais || '9579') : (editingCustomer?.pais || '9579');

        const correoTrimmed = (data.correo || '').trim();
        if (correoTrimmed) {
            const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
            if (!emailRegex.test(correoTrimmed)) {
                toast.error('El correo electrónico no tiene un formato válido (ejemplo: cliente@dominio.com)');
                return;
            }
            data.correo = correoTrimmed;
        } else {
            data.correo = null;
        }

        data.departamento = (data.departamento || '').trim() || null;
        data.distrito = (data.distrito || '').trim() || null;
        data.municipio = (data.municipio || '').trim() || null;
        data.direccion = (data.direccion || '').trim() || null;

        if (data.distrito) {
            const distritoSel = distritos.find(d => d.code === data.distrito);
            if (distritoSel && data.municipio && data.municipio !== distritoSel.muni_code) {
                toast.error('El municipio seleccionado no corresponde al distrito');
                return;
            }
        }

        if (data.numero_documento) {
            const docCheck = validateDocumentNumber(data.numero_documento, docType);
            if (!docCheck.isValid) {
                toast.error(`Documento no válido: ${docCheck.error}`);
                return;
            }
        }

        try {
            let res;
            if (editingCustomer) {
                res = await axios.put(`/api/customers/${editingCustomer.id}`, data);
                toast.success('Cliente actualizado');
                if (res.data?.data) {
                    setCustomersCache(prev => ({ ...prev, [editingCustomer.id]: res.data.data }));
                }
            } else {
                res = await axios.post('/api/customers', data);
                toast.success('Cliente registrado');
                setCustomerId(res.data.id); // Auto-select new customer
                latestCustomerIdRef.current = res.data.id;
                setCustomersCache(prev => ({ ...prev, [res.data.id]: res.data }));
            }
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-customers'] });
            setIsCustomerModalOpen(false);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Error al guardar cliente');
        }
    };

    // Keyboard Shortcuts
    useEffect(() => {
        if (!isTabActive) return undefined;
        const handleKeyDown = (e) => {
            if (hasEggLots && e.altKey && e.shiftKey && (e.key === 'l' || e.key === 'L')) {
                e.preventDefault();
                setIsLotModalOpen(prev => !prev);
            }
            if (e.key === 'F3') {
                e.preventDefault();
                setIsProductModalOpen(true);
            }
            if (!isAuthModalOpen && activeView === 'pos' && (
                (e.key === 'F4' && !e.altKey && !e.ctrlKey && !e.metaKey) ||
                (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'm' || e.key === 'M' || e.code === 'KeyM'))
            )) {
                e.preventDefault();
                setIsComidaVistaModalOpen(prev => !prev);
            }
            if (e.key === 'F8') {
                e.preventDefault();
                if (!posAllowsDiscounts) {
                    toast.error('Los descuentos están inhabilitados en este punto de venta.');
                } else if (!canApplyGeneralDiscount) {
                    toast.error('No tiene permisos para aplicar descuentos globales.');
                } else if (cart.length === 0) {
                    toast.error('Agregue productos al carrito antes de aplicar un descuento.');
                } else if (hasItemDiscounts) {
                    toast.error('No se puede aplicar descuento general: ya existen productos con descuento individual en la venta.');
                } else {
                    setIsGeneralDiscountModalOpen(true);
                }
            }
            if (e.key === 'F9') {
                e.preventDefault();
                setIsLinkedDocModalOpen(true);
            }
            if (e.key === 'F10') {
                e.preventDefault();
                if (e.repeat) return;
                if (isSuccessModalOpenRef.current && saleResultRef.current) {
                    handlePrintTicketRef.current(saleResultRef.current);
                } else if (isSubmittingSaleRef.current) {
                    return;
                } else if (activeViewRef.current === 'pago') {
                    handleProcessSaleRef.current();
                } else if (tipoDte === '07' ? linkedDocs.length > 0 : (tipoDte === '05' ? (cart.length > 0 && linkedDocs.length > 0) : cart.length > 0)) {
                    goToPaymentRef.current();
                }
            }
            if (e.key === 'Enter' && isSuccessModalOpenRef.current) {
                e.preventDefault();
                if (e.repeat) return;
                handleCloseSuccessRef.current();
            }
            if (e.key === 'Escape' && isProductModalOpen) {
                e.preventDefault();
                setIsProductModalOpen(false);
            }
            if (e.key === 'Escape' && isComidaVistaModalOpen) {
                e.preventDefault();
                setIsComidaVistaModalOpen(false);
            }
            if (e.key === 'Escape' && isFuelModalOpen) {
                e.preventDefault();
                setIsFuelModalOpen(false);
            }
            if (e.key === 'Escape' && isAuthModalOpen) {
                navigate('/dashboard');
            }
            if (e.key === 'Escape' && isSuccessModalOpen) {
                e.preventDefault();
                navigate('/dashboard');
            }

            // Document Type Switching (Up/Down Arrows) - ONLY in Auth Modal
            if (isAuthModalOpen) {
                const allowedTypes = ['01', '03', '04', '05', '07', '11'];
                const currentIndex = allowedTypes.indexOf(tipoDte);

                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const nextIndex = (currentIndex + 1) % allowedTypes.length;
                    const nextType = allowedTypes[nextIndex];
                    setTipoDte(nextType);
                    latestTipoDteRef.current = nextType;
                    setLinkedDocs(prev => {
                        const kept = filterCompatibleLinkedDocs(prev, nextType);
                        if (kept.length !== prev.length) {
                            setCart(curr => stripIncompatibleItemRefs(curr, kept, nextType));
                        }
                        return kept;
                    });
                    if (!['05', '06'].includes(nextType)) setReferencingSale(null);
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prevIndex = (currentIndex - 1 + allowedTypes.length) % allowedTypes.length;
                    const prevType = allowedTypes[prevIndex];
                    setTipoDte(prevType);
                    latestTipoDteRef.current = prevType;
                    setLinkedDocs(prev => {
                        const kept = filterCompatibleLinkedDocs(prev, prevType);
                        if (kept.length !== prev.length) {
                            setCart(curr => stripIncompatibleItemRefs(curr, kept, prevType));
                        }
                        return kept;
                    });
                    if (!['05', '06'].includes(prevType)) setReferencingSale(null);
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isTabActive, cart.length, customerId, isProductModalOpen, isComidaVistaModalOpen, isAuthModalOpen, isSuccessModalOpen, isFuelModalOpen, tipoDte, navigate, activeView, saleResult, linkedDocs.length, posAllowsDiscounts, canApplyGeneralDiscount, hasItemDiscounts, hasEggLots]);

    // Detect if any modal or overlay dialog is active to prevent stealing focus
    const isAnyModalOpen = Boolean(
        isAuthModalOpen || 
        isProductModalOpen || 
        isComidaVistaModalOpen ||
        isLinkedDocModalOpen || 
        isFuelModalOpen || 
        isCustomerModalOpen || 
        isCustomerSearchOpen || 
        isLotModalOpen || 
        isRemisionesModalOpen || 
        isSuccessModalOpen || 
        isPrinterConfigModalOpen ||
        isGeneralDiscountModalOpen || 
        selectedDiscountItem
    );

    const isPosReady = activeView === 'pos' && !isAnyModalOpen && (!sellerSession || (!isLoadingShift && Boolean(currentShift)));

    // Auto-focus Cliente (03/05/07/11 sin cliente) o Código (01/04 o con cliente ya seleccionado) al iniciar/volver al POS
    useEffect(() => {
        if (!isPosReady) return undefined;
        if (quickAddFocusRef.current) {
            quickAddFocusRef.current = false;
            return undefined;
        }
        const shouldFocusCustomer =
            DTE_TYPES_FOCUS_CUSTOMER.has(latestTipoDteRef.current) &&
            !latestCustomerIdRef.current &&
            latestCartLengthRef.current === 0;
        schedulePosFocus(shouldFocusCustomer ? 'customer' : 'barcode', 120);
        return () => {
            if (posFocusTimerRef.current) {
                clearTimeout(posFocusTimerRef.current);
                posFocusTimerRef.current = null;
            }
        };
    }, [isPosReady, schedulePosFocus]);

    // Check shift status on mount or when seller session changes
    useEffect(() => {
        const checkStatus = async () => {
            if (sellerSession) {
                console.log('[DEBUG-POS-SHIFT] Iniciando verificación para:', {
                    pos_id: sellerSession.pos_id,
                    seller_id: sellerSession.seller_id
                });
                setIsLoadingShift(true);
                try {
                    const params = new URLSearchParams();
                    if (sellerSession.pos_id && sellerSession.pos_id !== 'null' && sellerSession.pos_id !== 'undefined') {
                        params.append('pos_id', sellerSession.pos_id);
                    }
                    if (sellerSession.seller_id && sellerSession.seller_id !== 'null' && sellerSession.seller_id !== 'undefined') {
                        params.append('seller_id', sellerSession.seller_id);
                    }
                    const branchId = sellerSession.branch_id || user?.branch_id;
                    if (branchId) {
                        params.append('branch_id', branchId);
                    }

                    const res = await axios.get(`/api/shifts/current?${params.toString()}`);
                    console.log('[DEBUG-POS-SHIFT] Respuesta:', res.data);
                    
                    if (res.data.open && res.data.shift) {
                        if (res.data.isAssigned === false) {
                            setCurrentShift(null);
                            sessionStorage.removeItem(SELLER_KEY);
                            setSellerSession(null);
                            setIsAuthModalOpen(true);
                            toast.error(`No está asignado al turno activo (#${res.data.shift.shift_number}, responsable: ${res.data.responsable_name || 'Desconocido'}). Inicie sesión con un vendedor asignado.`);
                        } else {
                            setCurrentShift(res.data.shift);
                            // Si el turno activo tiene un POS diferente o actualizado, sincronizar sellerSession
                            if (res.data.shift.pos_id && res.data.shift.pos_id !== sellerSession.pos_id) {
                                const updated = {
                                    ...sellerSession,
                                    pos_id: res.data.shift.pos_id,
                                    pos_name: res.data.shift.pos_name || sellerSession.pos_name
                                };
                                setSellerSession(updated);
                                try {
                                    sessionStorage.setItem(SELLER_KEY, JSON.stringify(updated));
                                } catch {}
                            }
                        }
                    } else {
                        setCurrentShift(null);
                        sessionStorage.removeItem(SELLER_KEY);
                        setSellerSession(null);
                        setIsAuthModalOpen(true);
                        toast.error('Debe abrir un turno para vender o iniciar sesión con un vendedor asignado al turno activo.');
                    }
                } catch (error) {
                    console.error('[DEBUG-POS-SHIFT] Error:', error);
                    setCurrentShift(null);
                    sessionStorage.removeItem(SELLER_KEY);
                    setSellerSession(null);
                    setIsAuthModalOpen(true);
                    toast.error('Error al verificar turno. Inicie sesión nuevamente.');
                } finally {
                    setIsLoadingShift(false);
                }
            } else {
                setIsLoadingShift(false);
                setCurrentShift(null);
            }
        };
        checkStatus();
    }, [sellerSession?.seller_id, sellerSession?.pos_id, sellerSession?.branch_id, user?.branch_id, SELLER_KEY]);

    const validateCustomerData = () => {
        // Si no hay cliente seleccionado, solo permitimos Factura (01) y Nota Remisión (04) como Consumidor Final
        if (!customerId) {
            if (tipoDte === '03' || tipoDte === '05' || tipoDte === '11' || tipoDte === '07') {
                toast.error(`El cliente es obligatorio para el tipo de documento: ${tipoDte}`);
                return false;
            }
            
            // Si es Nota de Remisión (04) sin cliente, validar transporte
            if (tipoDte === '04') {
                if (!nrData.transporterName || !nrData.vehiclePlate) {
                    toast.error('Nombre del transportista y Placa son obligatorios para Nota de Remisión');
                    return false;
                }
            }
            return true; 
        }

        // Si hay cliente seleccionado, validar según tipo de DTE
        const customer = selectedCustomerData;
        if (!customer) {
            toast.error('Cargando datos del cliente seleccionado, intente nuevamente.');
            return false;
        }
        const missing = [];

        const rawActividad = customer.codigo_actividad ? String(customer.codigo_actividad).trim() : '';
        const normalizedActividad = (rawActividad.length === 4 && /^\d+$/.test(rawActividad)) ? rawActividad.padStart(5, '0') : rawActividad;

        if (tipoDte === '03') { // Crédito Fiscal
            const rawNit = customer.nit || customer.numero_documento;
            const nitVal = validateDocumentNumber(rawNit, 'NIT');
            if (!nitVal.isValid) {
                missing.push(`NIT inválido: ${nitVal.error}`);
            }
            const cleanNrc = String(customer.nrc || '').replace(/\D/g, '');
            if (!cleanNrc || /^0+$/.test(cleanNrc)) {
                missing.push('NRC inválido');
            }
            if (!normalizedActividad || normalizedActividad.length < 5) missing.push('Giro/Actividad');
            if (!customer.departamento) missing.push('Departamento');
            if (!customer.municipio) missing.push('Municipio');
            if (!customer.distrito) missing.push('Distrito');
            if (!customer.direccion) missing.push('Dirección');
        } else if (tipoDte === '01') { // Factura
            const isOverLimit = (totals?.total || 0) >= feIdLimit;
            const rawDoc = customer.numero_documento || customer.nit;
            const cleanDoc = String(rawDoc || '').replace(/[-\s]/g, '');
            const hasDoc = cleanDoc.length > 0;
            const docVal = hasDoc ? validateDocumentNumber(cleanDoc, customer.tipo_documento) : null;
            const hasValidDoc = docVal && docVal.isValid;

            if (isOverLimit) {
                if (!hasDoc) {
                    missing.push(`DUI o NIT (obligatorio para ventas ≥ ${formatFeIdLimit(feIdLimit)})`);
                } else if (!hasValidDoc) {
                    missing.push(`DUI/NIT inválido: ${docVal.error}`);
                }
            }

            // Para Factura (01), la dirección solo es obligatoria si la venta >= límite configurado por empresa
            if (isOverLimit) {
                if (!customer.departamento) missing.push('Departamento');
                if (!customer.municipio) missing.push('Municipio');
                if (!customer.distrito) missing.push('Distrito');
                if (!customer.direccion) missing.push('Dirección');
            }
        } else if (tipoDte === '11') { // FEX
            if (!customer.numero_documento) missing.push('Doc. Identidad');
            if (!customer.pais || customer.pais === '059') missing.push('País de Destino (Extranjero)');
            if (!customer.direccion) missing.push('Dirección');
        } else if (tipoDte === '05') { // Nota de Crédito
            const isReferencingCCF = referencingSale?.tipo_documento === '03' || 
                                     linkedDocs.some(d => d.doc_type === '03' || d.tipoDte === '03');
            if (isReferencingCCF) {
                const rawNit = customer.nit || customer.numero_documento;
                const nitVal = validateDocumentNumber(rawNit, 'NIT');
                if (!nitVal.isValid) {
                    missing.push(`NIT inválido para NC sobre Crédito Fiscal: ${nitVal.error}`);
                }
                const cleanNrc = String(customer.nrc || '').replace(/\D/g, '');
                if (!cleanNrc || /^0+$/.test(cleanNrc)) {
                    missing.push('NRC inválido');
                }
            } else {
                const rawDoc = customer.numero_documento || customer.nit;
                const cleanDoc = String(rawDoc || '').replace(/[-\s]/g, '');
                if (cleanDoc.length > 0) {
                    const docVal = validateDocumentNumber(cleanDoc, customer.tipo_documento);
                    if (!docVal.isValid) {
                        missing.push(`Documento inválido: ${docVal.error}`);
                    }
                }
            }
            if (!customer.departamento) missing.push('Departamento');
            if (!customer.municipio) missing.push('Municipio');
            if (!customer.distrito) missing.push('Distrito');
            if (!customer.direccion) missing.push('Dirección');
        } else if (tipoDte === '07') { // Comprobante de Retención
            if (!customer.tipo_documento || (customer.tipo_documento !== 'NIT' && customer.tipo_documento !== '36')) {
                missing.push('Tipo Documento debe ser NIT');
            }
            const nitVal = validateDocumentNumber(customer.nit, 'NIT');
            if (!nitVal.isValid) {
                missing.push(`NIT inválido: ${nitVal.error}`);
            }
            const cleanNrc = String(customer.nrc || '').replace(/\D/g, '');
            if (!cleanNrc || /^0+$/.test(cleanNrc)) {
                missing.push('NRC inválido');
            }
            if (!normalizedActividad || normalizedActividad.length < 5) missing.push('Giro/Actividad');
            if (!customer.departamento) missing.push('Departamento');
            if (!customer.municipio) missing.push('Municipio');
            if (!customer.distrito) missing.push('Distrito');
            if (!customer.direccion) missing.push('Dirección');
            if (!customer.telefono) missing.push('Teléfono');
            if (!customer.correo) missing.push('Correo');
        } else if (tipoDte === '04') { // Nota de Remisión con Cliente
            if (!nrData.transporterName) missing.push('Nombre Chofer');
            if (!nrData.vehiclePlate) missing.push('Placa Vehículo');
            if (!customer.departamento) missing.push('Depto Destino');
            if (!customer.municipio) missing.push('Munic. Destino');
            if (!customer.distrito) missing.push('Distrito Destino');
            if (!customer.direccion) missing.push('Dirección Destino');
        }

        if (missing.length > 0) {
            const docName = tipoDte === '03' ? 'Crédito Fiscal' : 
                            tipoDte === '07' ? 'Retención' : 
                            tipoDte === '05' ? 'Nota de Crédito' : 
                            tipoDte === '04' ? 'Nota de Remisión' : 'el DTE';
            toast.error(`Faltan datos obligatorios para ${docName}: ${missing.join(', ')}`);
            return false;
        }

        if (customer.distrito) {
            const distritoSel = distritos.find(d => d.code === customer.distrito);
            if (distritoSel && customer.municipio && customer.municipio !== distritoSel.muni_code) {
                toast.error('El municipio del cliente no corresponde al distrito seleccionado');
                return false;
            }
        }

        return true;
    };

    const validateNcLinkedDocs = () => {
        if (tipoDte !== '05') return true;
        if (linkedDocs.length === 0) {
            toast.error('Debe seleccionar el documento original a referenciar para la Nota de Crédito');
            return false;
        }
        const refSaleType = referencingSale ? String(referencingSale.tipo_documento || referencingSale.dte_type || '').trim() : null;
        const hasInvalidDoc = (refSaleType && !['03', '07'].includes(refSaleType)) ||
            linkedDocs.some(d => {
                const dt = String(d.doc_type || d.tipoDte || '').trim();
                const dn = String(d.doc_number || '').trim().toUpperCase();
                return !['03', '07'].includes(dt) || dn.startsWith('DTE-01-');
            });
        if (hasInvalidDoc) {
            toast.error('Normativa MH: La Nota de Crédito (05) solo puede referenciar un Crédito Fiscal (03) o Comprobante de Retención (07). No se permite referenciar Facturas (01).');
            return false;
        }
        return true;
    };

    const goToPayment = () => {
        if (tipoDte === '07' || tipoDte === '05') {
            if (!validateCustomerData()) return;
            if (!validateNcLinkedDocs()) return;
            handleProcessSale();
            return;
        }
        if (cart.length === 0) return;
        if (validateCustomerData()) {
            if (!isSubmittingSaleRef.current && !isSuccessModalOpenRef.current) {
                saleIdempotencyKeyRef.current = null;
            }
            setActiveView('pago');
            activeViewRef.current = 'pago';
            // Sugerir pago total en efectivo por defecto (Solicitado por usuario para agilidad)
            setPayments([{ 
                metodo_pago: '01', 
                monto: totals.total.toFixed(2),
                referencia: '',
                extra: '',
                methodName: 'Efectivo'
            }]);
            setEntregado(totals.total.toFixed(2));
            
            setCurrentPayment({
                metodo_pago: '01',
                monto: '',
                referencia: '',
                num_cheque: '',
                last_digits: ''
            });
        }
    };

    // Mutation
    const processSale = useMutation({
        mutationFn: async (input) => {
            const saleData = input?.saleData || input;
            const idempotencyKey = input?.idempotencyKey;
            return (await axios.post('/api/sales', saleData, {
                headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined
            })).data;
        },
        onSuccess: (data) => {
            const hasCashPayment = payments.some(p => p.metodo_pago === '01');
            const deliveredNum = hasCashPayment ? (parseFloat(entregado || 0) || 0) : 0;
            const cashDueNum = hasCashPayment ? getCashBalanceDue(payments, totals?.total || 0) : 0;
            const vueltoNum = hasCashPayment && deliveredNum > cashDueNum ? (deliveredNum - cashDueNum) : 0;

            const completedSale = {
                ...data,
                items: [...cart],
                totals: { ...totals },
                descuento_general: generalDiscount,
                entregado: deliveredNum,
                vuelto: vueltoNum,
                customer: selectedCustomerData ? {
                    ...selectedCustomerData,
                    branch_name: selectedBranchData?.nombre || null,
                    branch_address: selectedBranchData?.direccion || null,
                    active_address: activeAddressInfo?.direccion || selectedCustomerData.direccion
                } : { nombre: manualCustomerName || 'Consumidor Final' },
                fleet: selectedFleetData || null,
                vehicle_plate: selectedFleetData?.placa || (tipoDte === '04' ? nrData.vehiclePlate : null),
                transporter_name: selectedFleetData?.motorista || (tipoDte === '04' ? nrData.transporterName : null),
                tipoDteName: tipoDte === '01' ? 'Factura' : tipoDte === '03' ? 'Crédito Fiscal' : tipoDte === '04' ? 'Nota Remisión' : tipoDte === '05' ? 'Nota Crédito' : tipoDte === '07' ? 'Comprobante Retención' : tipoDte === '11' ? 'Factura Exportación' : 'Documento',
                seller: sellerSession?.seller_name,
                sellerSessionSnapshot: sellerSession ? { ...sellerSession } : null,
                branchAddrSnapshot: currentBranch?.direccion || '',
                contingency: Boolean(data?.dte?.contingency || activeContingency)
            };

            setLastPrintedSale(completedSale);
            saleResultRef.current = completedSale;

            const shouldAutoPrint = Boolean(printAgentStatus?.online && localAutoPrint);
            if (shouldAutoPrint) {
                // Dejar la caja limpia y lista para el siguiente cliente de inmediato
                handleCloseSuccess();
                handlePrintTicketRef.current(completedSale, { silentOnly: true })
                    .then((printRes) => {
                        if (printRes?.success) {
                            const ctrl = completedSale.dte?.numero_control ? ` • ${completedSale.dte.numero_control}` : '';
                            const cambioMsg = vueltoNum > 0 ? ` • Cambio: $${vueltoNum.toFixed(2)}` : '';
                            toast.success(`Ticket impreso${ctrl}${cambioMsg}`, {
                                duration: 6000,
                                action: {
                                    label: 'Reimprimir',
                                    onClick: () => handlePrintTicketRef.current(completedSale)
                                }
                            });
                        } else {
                            toast.error(`Venta guardada, pero falló la impresión directa: ${printRes?.error || 'Error de impresora'}`);
                            saleResultRef.current = completedSale;
                            isSuccessModalOpenRef.current = true;
                            isSubmittingSaleRef.current = true;
                            setSaleResult(completedSale);
                            setIsSuccessModalOpen(true);
                        }
                    })
                    .catch((printErr) => {
                        toast.error(`Error imprimiendo ticket: ${printErr.message}`);
                        saleResultRef.current = completedSale;
                        isSuccessModalOpenRef.current = true;
                        isSubmittingSaleRef.current = true;
                        setSaleResult(completedSale);
                        setIsSuccessModalOpen(true);
                    });
            } else {
                isSuccessModalOpenRef.current = true;
                toast.success('Venta procesada correctamente');
                setSaleResult(completedSale);
                setIsSuccessModalOpen(true);
            }

            localStorage.removeItem(DRAFT_KEY);
            queryClient.invalidateQueries({ queryKey: ['sales'] });
            queryClient.invalidateQueries({ queryKey: ['sales-history'] });
            queryClient.invalidateQueries({ queryKey: ['sales-company-egg-lots'] });
            queryClient.invalidateQueries({ queryKey: ['sales-company-shell-egg-lots'] });
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            queryClient.invalidateQueries({ queryKey: ['cash-closing'] });
            queryClient.invalidateQueries({ queryKey: ['shiftDtes'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-general-stats'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-tienda-stats'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-dte-stats'] });
        },
        onError: (error) => {
            isSubmittingSaleRef.current = false;
            const status = error.response?.status;
            if (status >= 400 && status < 500) {
                saleIdempotencyKeyRef.current = null;
            }
            const data = error.response?.data;
            if (data?.code === 'SHIFT_CLOSED') {
                setCurrentShift(null);
                setSellerSession(null);
                setSellerId('');
                try { sessionStorage.removeItem(SELLER_KEY); } catch {}
                setIsAuthModalOpen(true);
            }
            const baseMsg = data?.error || data?.message || error.message;
            const details = data?.details;
            let fullMsg = baseMsg;
            if (details && Array.isArray(details) && details.length > 0) {
                fullMsg = `${baseMsg}: ` + details.map(d => d.message || d).join('; ');
            } else if (data?.message && data?.error && data.message !== data.error) {
                fullMsg = `${data.message}: ${data.error}`;
            }
            toast.error(fullMsg, { duration: 8000 });
        }
    });

    const handleCloseSuccess = () => {
        isSubmittingSaleRef.current = false;
        isSuccessModalOpenRef.current = false;
        saleResultRef.current = null;
        saleIdempotencyKeyRef.current = null;
        activeViewRef.current = 'pos';
        setIsSuccessModalOpen(false);
        setSaleResult(null);
        setCart([]);
        setGeneralDiscount(0);
        setGeneralDiscountPercentage(null);
        setCustomerId('');
        setCustomerBranchId('');
        setCustomerFleetId('');
        setCustomerExemptOverride(null);
        setApplyRetencion(false);
        setApplyPercepcion(false);
        userDisabledRetencionRef.current = false;
        userEnabledRetencionRef.current = false;
        userDisabledPercepcionRef.current = false;
        setManualCustomerName('');
        setLinkedDocs([]);
        setPayments([]);
        setEntregado('');
        setActiveView('pos');
        setTipoDte('01'); // Restablecer a Factura (01) por defecto para la siguiente venta
        setCondicionPago('1'); // Restablecer a Contado (1) por defecto
        setSellerSession(null);
        setSellerId('');
        setReferencingSale(null);
        setIsAuthModalOpen(true);
        localStorage.removeItem(DRAFT_KEY);
        sessionStorage.removeItem(SELLER_KEY);
    };

    const handleDiscardDraft = () => {
        isSubmittingSaleRef.current = false;
        isSuccessModalOpenRef.current = false;
        saleResultRef.current = null;
        saleIdempotencyKeyRef.current = null;
        activeViewRef.current = 'pos';
        setCart([]);
        setGeneralDiscount(0);
        setGeneralDiscountPercentage(null);
        setCustomerId('');
        setCustomerBranchId('');
        setCustomerFleetId('');
        setCustomerExemptOverride(null);
        setApplyRetencion(false);
        setApplyPercepcion(false);
        userDisabledRetencionRef.current = false;
        userEnabledRetencionRef.current = false;
        userDisabledPercepcionRef.current = false;
        setManualCustomerName('');
        setLinkedDocs([]);
        setReferencingSale(null);
        setPayments([]);
        setEntregado('');
        setTipoDte('01');
        setCondicionPago('1');
        setSellerSession(null);
        setSellerId('');
        setAuthPassword('');
        localStorage.removeItem(DRAFT_KEY);
        try { sessionStorage.removeItem(SELLER_KEY); } catch {}
        setIsAuthModalOpen(true);
        toast.info('Borrador descartado correctamente');
    };

    const handlePrintTicket = async (sale, options = {}) => {
        const { silentOnly = false } = options;
        const effectiveSellerSession = sale?.sellerSessionSnapshot || sellerSession;
        const branchAddr = sale?.branchAddrSnapshot ?? currentBranch?.direccion ?? '';
        const origin = window.location.origin;

        const ticketHtml = buildTicketHtml({
            sale,
            currentCompany,
            user,
            sellerSession: effectiveSellerSession,
            branchAddr,
            origin,
            autoBrowserPrint: false
        });

        // 1. Prioridad maxima: Agente Local de Impresion Directa POS (127.0.0.1:18181)
        // Skip local agent request when offline for manual browser printing to avoid TCP RST latency
        let localRes = null;
        if (silentOnly || printAgentStatus?.online) {
            localRes = await printViaLocalAgent({
                html: ticketHtml,
                printerName: currentPos?.printer_name || undefined,
                title: `Ticket ${sale?.dte?.numero_control || 'POS'}`
            });
            if (localRes?.success) {
                return { success: true, mode: 'local-agent', printer: localRes.printer };
            }
        }

        // 2. Segundo intento: QZ Tray legado si el POS lo tiene configurado
        try {
            if (currentPos?.auto_print && currentPos?.printer_name) {
                const qzResult = await printTicket(ticketHtml, currentPos.printer_name);
                if (qzResult?.success) {
                    return { success: true, mode: 'qz', printer: currentPos.printer_name };
                }
            }
        } catch {
            // fallback a navegador si no se pidio silentOnly
        }

        if (silentOnly) {
            return {
                success: false,
                error: localRes?.error || 'Agente local de impresión no disponible'
            };
        }

        // 3. Fallback clasico del navegador (solo si no hubo impresion silenciosa)
        const browserHtml = buildTicketHtml({
            sale,
            currentCompany,
            user,
            sellerSession: effectiveSellerSession,
            branchAddr,
            origin,
            autoBrowserPrint: true
        });
        const printContainer = window.open('', '_blank', 'width=400,height=600');
        if (!printContainer) {
            toast.error('El navegador bloqueó la ventana emergente de impresión');
            return { success: false, error: 'Ventana emergente bloqueada' };
        }
        printContainer.document.write(browserHtml);
        printContainer.document.close();
        return { success: true, mode: 'browser' };
    };

    const handleProcessSale = () => {
        if (
            isSubmittingSaleRef.current ||
            processSale.isPending ||
            isSuccessModalOpenRef.current ||
            saleResultRef.current
        ) {
            return;
        }

        // 1. Validaciones Básicas
        if (tipoDte !== '07' && cart.length === 0) {
            return toast.error('El carrito está vacío');
        }
        if (tipoDte === '07' && linkedDocs.length === 0) {
            return toast.error('Debe agregar al menos un documento relacionado');
        }
        if (tipoDte === '05' && !validateNcLinkedDocs()) {
            return;
        }

        if (tipoDte !== '04' && tipoDte !== '07') {
            const appliesFovial = selectedCustomerData ? (selectedCustomerData.aplica_fovial !== 0 && selectedCustomerData.aplica_fovial !== false) : true;
            const appliesCotrans = selectedCustomerData ? (selectedCustomerData.aplica_cotrans !== 0 && selectedCustomerData.aplica_cotrans !== false) : true;
            const fovialRate = parseFloat(taxSettings?.fovial_rate || 0.20);
            const cotransRate = parseFloat(taxSettings?.cotrans_rate || 0.10);

            for (const item of cart) {
                const qty = parseFloat(item.cantidad) || 0;
                const price = parseFloat(item.precio) || 0;
                const disc = parseFloat(item.descuento) || 0;
                const isFuel = Number(item.tipo_combustible) > 0;

                if (qty <= 0) {
                    return toast.error(`La cantidad de "${item.nombre}" debe ser mayor a 0`);
                }
                if (price < 0) {
                    return toast.error(`El precio de "${item.nombre}" no puede ser negativo`);
                }
                if (isFuel) {
                    if (price <= 0) {
                        return toast.error(`El combustible "${item.nombre}" debe tener un precio unitario mayor a $0.00`);
                    }
                    const itemFovial = appliesFovial ? Math.round(qty * fovialRate * 100) / 100 : 0;
                    const itemCotrans = appliesCotrans ? Math.round(qty * cotransRate * 100) / 100 : 0;
                    if (((price * qty) - disc) <= (itemFovial + itemCotrans + 0.001)) {
                        return toast.error(`El subtotal del combustible "${item.nombre}" debe ser mayor a los impuestos FOVIAL y COTRANS`);
                    }
                }
            }
        }

        if (!validateCustomerData()) {
            return; // Detener si faltan datos requeridos por el DTE
        }

        // 2. Validaciones adicionales de negocio
        if (tipoDte === '01') { // Factura
            if (totals.total >= feIdLimit && !customerId && !manualCustomerName) {
                return toast.error(`Facturas mayores o iguales a ${formatFeIdLimit(feIdLimit)} requieren identificación del cliente`);
            }
        }

        if (tipoDte === '05' && referencingSale) {
            const maxAllowedTotal = Math.max(
                parseFloat(referencingSale.total_pagar) || 0,
                parseFloat(referencingSale.dte_total_pagar) || 0
            );
            if (totals.total > (maxAllowedTotal + 0.01)) {
                return toast.error(`El monto de la Nota de Crédito ($${totals.total.toFixed(2)}) no puede ser mayor al documento original ($${maxAllowedTotal.toFixed(2)})`);
            }
        }

        // 2b. Validaciones de límites de descuento de la sucursal (Margen y Tope Ticket)
        if (maxDiscountAmount && totals.totalDescuentos > (maxDiscountAmount + 0.01)) {
            const hasManualGeneral = generalDiscount > 0;
            const hasManualItemDiscount = cart.some(item => parseFloat(item.descuento || 0) > 0 && !item.discountRule && !item.promoApplied);
            if (hasManualGeneral || hasManualItemDiscount) {
                return toast.error(`El total de descuentos aplicados ($${totals.totalDescuentos.toFixed(2)}) excede el monto máximo permitido por ticket en esta sucursal ($${maxDiscountAmount.toFixed(2)})`);
            }
        }

        if (maxDiscountPercentage) {
            for (const item of cart) {
                const disc = parseFloat(item.descuento) || 0;
                if (disc > 0 && !item.discountRule && !item.promoApplied) {
                    const price = parseFloat(item.precio) || 0;
                    const qty = parseFloat(item.cantidad) || 0;
                    const lineGross = price * qty;
                    let discountableBase = lineGross;
                    if (item.tipo_combustible > 0 && tipoDte !== '04') {
                        const itemFovial = Math.round(qty * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100;
                        const itemCotrans = Math.round(qty * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100;
                        discountableBase = Math.max(0, lineGross - itemFovial - itemCotrans);
                    }
                    if (discountableBase > 0) {
                        const itemPct = (disc / discountableBase) * 100;
                        if (itemPct > (maxDiscountPercentage + 0.01)) {
                            return toast.error(`El producto "${item.nombre}" tiene un descuento de ${itemPct.toFixed(1)}%, que supera el porcentaje máximo permitido (${maxDiscountPercentage}%)`);
                        }
                    }
                }
            }

            if (generalDiscount > 0 && totals.gravadoBruto > 0) {
                const genPct = (generalDiscount / totals.gravadoBruto) * 100;
                if (genPct > (maxDiscountPercentage + 0.01)) {
                    return toast.error(`El descuento general representa un ${genPct.toFixed(1)}%, que supera el porcentaje máximo permitido (${maxDiscountPercentage}%)`);
                }
            }
        }

        // 3. Validar que el total pagado cubra la venta (excepto crédito, CR, NC y Nota de Remisión)
        if (tipoDte !== '07' && tipoDte !== '05' && tipoDte !== '04') {
            const totalPaid = payments.reduce((acc, p) => acc + parseFloat(p.monto), 0);
            if (condicionPago === '1' && totalPaid < (totals.total - 0.01)) {
                return toast.error('El monto pagado es insuficiente para una venta al contado');
            }
        }



        if (tipoDte === '01' && (totals.total || 0) < feIdLimit && selectedCustomerData?.id) {
            const rawDoc = selectedCustomerData.numero_documento || selectedCustomerData.nit;
            const cleanDoc = String(rawDoc || '').replace(/[-\s]/g, '');
            if (cleanDoc.length > 0 && !isValidDocumentNumber(cleanDoc, selectedCustomerData.tipo_documento)) {
                setCustomersCache(prev => ({
                    ...prev,
                    [selectedCustomerData.id]: {
                        ...prev[selectedCustomerData.id],
                        numero_documento: null,
                        nit: null
                    }
                }));
            }
        }

        const saleData = {
            header: {
                customer_id: customerId || null,
                customer_branch_id: customerBranchId || null,
                customer_fleet_id: customerFleetId || null,
                seller_id: sellerId || null,
                pos_id: sellerSession?.pos_id || null,
                shift_id: currentShift?.id || null,
                dte_type: tipoDte,
                tipo_documento: tipoDte, 
                payment_condition: condicionPago,
                condicion_operacion: condicionPago,
                dias_credito: selectedCustomerData?.dias_credito || 15,
                total_iva: totals.iva,
                total_retencion: totals.retencion,
                total_percepcion: totals.percepcion,
                retencion_manual_disabled: Boolean(totals.canApplyRetencion && !applyRetencion),
                total_nosujetas: totals.noSujeto,
                total_exento: totals.exento,
                total_gravado: totals.gravadoNeto,
                descuento_general: generalDiscount,
                porcentaje_descuento: generalDiscountPercentage,
                fovial: totals.fovial,
                cotrans: totals.cotrans,
                total_pagar: tipoDte === '07' ? totals.totalIVAretenido : totals.total,
                export_item_type: tipoDte === '11' ? fexData.itemType : null,
                fiscal_enclosure: tipoDte === '11' ? (fexData.enclosure || '00') : null,
                export_regime: tipoDte === '11' ? 'EX-1' : null,
                dest_country_code: tipoDte === '11' ? fexData.country : null,
                remission_type: tipoDte === '04' ? nrData.type : null,
                transporter_name: (tipoDte === '04' ? nrData.transporterName : null) || selectedFleetData?.motorista?.slice(0, 100) || null,
                vehicle_plate: (tipoDte === '04' ? nrData.vehiclePlate : null) || selectedFleetData?.placa?.slice(0, 20) || null,
                cliente_nombre: !customerId ? manualCustomerName : null,
            },
            items: tipoDte === '07' ? linkedDocs.map((doc, idx) => ({
                num_item: idx + 1,
                product_id: null,
                descripcion: doc.descripcion || `RETENCION DOC ${doc.doc_number}`,
                cantidad: 1,
                precio_unitario: parseFloat(doc.montoSujeto) || 0,
                monto_descuento: 0,
                venta_gravada: parseFloat(doc.montoSujeto) || 0,
                venta_exenta: 0,
                tributos: []
            })) : cart.map((item, idx) => {
                const isCustomerExento = customerExemptOverride !== null
                    ? customerExemptOverride
                    : Boolean(
                        selectedCustomerData?.exento_iva === 1 ||
                        selectedCustomerData?.exento_iva === true ||
                        selectedCustomerData?.condicion_fiscal === 'exento IVA'
                    );
                const appliesFovial = selectedCustomerData ? (selectedCustomerData.aplica_fovial !== 0 && selectedCustomerData.aplica_fovial !== false) : true;
                const appliesCotrans = selectedCustomerData ? (selectedCustomerData.aplica_cotrans !== 0 && selectedCustomerData.aplica_cotrans !== false) : true;
                const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;
                const isItemExento = tipoDte === '11' ? false : Boolean(item.exento || isCustomerExento);

                const subtotal = Math.max(0, (item.precio * item.cantidad) - item.descuento);
                const itemFovial = (item.tipo_combustible > 0 && appliesFovial && subtotal > 0) ? Math.round(item.cantidad * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100 : 0;
                const itemCotrans = (item.tipo_combustible > 0 && appliesCotrans && subtotal > 0) ? Math.round(item.cantidad * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100 : 0;

                let itemVentaGravada = 0;
                let itemVentaExenta = 0;
                let itemPrecioUnitario = item.precio;

                if (tipoDte === '11') {
                    itemVentaGravada = subtotal;
                    itemVentaExenta = 0;
                } else if (isItemExento) {
                    itemVentaGravada = 0;
                    if (item.tipo_combustible > 0) {
                        const baseSinFuel = Math.max(0, subtotal - itemFovial - itemCotrans);
                        itemVentaExenta = Math.round((baseSinFuel / (1 + ivaRate)) * 100) / 100;
                        const unitFuelTaxes = item.cantidad > 0 ? (itemFovial + itemCotrans) / item.cantidad : 0;
                        itemPrecioUnitario = Math.round(((item.precio - unitFuelTaxes) / (1 + ivaRate)) * 1000000) / 1000000;
                    } else {
                        // En ventas exentas de mercadería general o servicios, el precio ingresado no se divide entre 1.13
                        itemVentaExenta = subtotal;
                        itemPrecioUnitario = item.precio;
                    }
                } else if (!item.no_sujeto) {
                    itemVentaGravada = Math.max(0, subtotal - itemFovial - itemCotrans);
                    itemVentaExenta = 0;
                }

                const fuelTributos = [];
                if (item.tipo_combustible > 0 && tipoDte !== '04') {
                    if (appliesFovial && itemFovial > 0) fuelTributos.push({ codigo: "D1", descripcion: "FOVIAL", valor: itemFovial });
                    if (appliesCotrans && itemCotrans > 0) fuelTributos.push({ codigo: "C8", descripcion: "COTRANS", valor: itemCotrans });
                }
                
                return {
                    num_item: idx + 1,
                    product_id: (item.isManual || item.isTransportItem || typeof item.id === 'string') ? null : item.id,
                    codigo: item.codigo || null,
                    descripcion: item.nombre,
                    cantidad: item.cantidad,
                    precio_unitario: itemPrecioUnitario,
                    monto_descuento: item.descuento,
                    venta_gravada: itemVentaGravada,
                    venta_exenta: itemVentaExenta,
                    tributos: fuelTributos,
                    exento: isItemExento,
                    referencedDoc: (() => {
                        const compatibleDocs = filterCompatibleLinkedDocs(linkedDocs, tipoDte);
                        if (tipoDte === '05' && compatibleDocs.length > 0) return compatibleDocs[0].doc_number;
                        if (item.referencedDoc && (tipoDte === '01' || tipoDte === '03')) {
                            const refUp = String(item.referencedDoc).trim().toUpperCase();
                            const isAllowed = compatibleDocs.some(d => String(d?.doc_number || '').trim().toUpperCase() === refUp);
                            return isAllowed ? item.referencedDoc : null;
                        }
                        return item.referencedDoc || null;
                    })(),
                    egg_shell_sale: item.egg_shell_sale || null
                };
            }),
            payments: (tipoDte === '05' || tipoDte === '07') ? [] : normalizeTerminalPayments(payments, totals.total),
            linkedDocuments: (tipoDte === '01' || tipoDte === '03' || tipoDte === '04' || tipoDte === '05' || tipoDte === '07')
                ? filterCompatibleLinkedDocs(linkedDocs, tipoDte)
                : []
        };
        isSubmittingSaleRef.current = true;
        if (!saleIdempotencyKeyRef.current) {
            saleIdempotencyKeyRef.current = generateSaleIdempotencyKey();
        }
        processSale.mutate({
            saleData,
            idempotencyKey: saleIdempotencyKeyRef.current
        });
    };

    const goToPaymentRef = useRef(goToPayment);
    goToPaymentRef.current = goToPayment;
    const handleProcessSaleRef = useRef(handleProcessSale);
    handleProcessSaleRef.current = handleProcessSale;
    const handleCloseSuccessRef = useRef(handleCloseSuccess);
    handleCloseSuccessRef.current = handleCloseSuccess;
    const handlePrintTicketRef = useRef(handlePrintTicket);
    handlePrintTicketRef.current = handlePrintTicket;

    // Totals Calculation
    const totals = useMemo(() => {
        let gravadoBruto = 0; // Precio con IVA incluido
        let nonFuelGravadoBruto = 0; // Base gravada con IVA excluyendo combustibles (combustible no genera percepción)
        let exento = 0;
        let exemptFuelIvaRemoved = 0;
        let noSujeto = 0;
        let fovial = 0;
        let cotrans = 0;
        let totalItemDiscounts = 0;

        const isCustomerMarkedExento = Boolean(
            selectedCustomerData?.exento_iva === 1 ||
            selectedCustomerData?.exento_iva === true ||
            selectedCustomerData?.condicion_fiscal === 'exento IVA'
        );
        const isCustomerExento = customerExemptOverride !== null
            ? customerExemptOverride
            : isCustomerMarkedExento;
        const appliesFovial = selectedCustomerData ? (selectedCustomerData.aplica_fovial !== 0 && selectedCustomerData.aplica_fovial !== false) : true;
        const appliesCotrans = selectedCustomerData ? (selectedCustomerData.aplica_cotrans !== 0 && selectedCustomerData.aplica_cotrans !== false) : true;
        const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;

        cart.forEach(item => {
            const price = parseFloat(item.precio) || 0;
            const qty = parseFloat(item.cantidad) || 0;
            const disc = parseFloat(item.descuento) || 0;
            totalItemDiscounts += disc;
            const subtotal = Math.max(0, (price * qty) - disc);

            const isItemExento = tipoDte === '11' ? false : Boolean(item.exento || isCustomerExento);

            if (item.no_sujeto) {
                noSujeto += subtotal;
            } else if (isItemExento) {
                if (item.tipo_combustible > 0 && tipoDte !== '04') {
                    const itemFovial = (appliesFovial && subtotal > 0) ? Math.round(qty * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100 : 0;
                    const itemCotrans = (appliesCotrans && subtotal > 0) ? Math.round(qty * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100 : 0;
                    fovial += itemFovial;
                    cotrans += itemCotrans;
                    const fuelBaseConIva = Math.max(0, subtotal - itemFovial - itemCotrans);
                    const fuelBaseSinIva = Math.round((fuelBaseConIva / (1 + ivaRate)) * 100) / 100;
                    exento += fuelBaseSinIva;
                    exemptFuelIvaRemoved += Math.max(0, Math.round((fuelBaseConIva - fuelBaseSinIva) * 100) / 100);
                } else {
                    // En ventas exentas generales, el subtotal se toma íntegro sin deducir IVA
                    exento += subtotal;
                }
            } else if (tipoDte === '11') {
                gravadoBruto += subtotal;
                if (!(item.tipo_combustible > 0)) {
                    nonFuelGravadoBruto += subtotal;
                }
            } else {
                // FOVIAL/COTRANS only for non-Remission notes
                if (item.tipo_combustible > 0 && tipoDte !== '04') {
                    const itemFovial = (appliesFovial && subtotal > 0) ? Math.round(qty * parseFloat(taxSettings?.fovial_rate || 0.20) * 100) / 100 : 0;
                    const itemCotrans = (appliesCotrans && subtotal > 0) ? Math.round(qty * parseFloat(taxSettings?.cotrans_rate || 0.10) * 100) / 100 : 0;
                    fovial += itemFovial;
                    cotrans += itemCotrans;
                    gravadoBruto += Math.max(0, subtotal - itemFovial - itemCotrans);
                } else {
                    gravadoBruto += subtotal;
                    nonFuelGravadoBruto += subtotal;
                }
            }
        });

        // Aplicar descuento general exclusivamente a operaciones gravadas (sin tocar combustibles ni exentos/no sujetos)
        const safeGeneralDiscount = Math.min(generalDiscount, Math.max(0, gravadoBruto));

        let iva = 0;
        let gravadoNeto = 0;
        let nonFuelGravadoNeto = 0;
        let viewGravadas = 0;
        let viewIva = 0;
        let subtotalGeneral = 0;

        if (tipoDte === '01') {
            const gravadoFinalConIva = Math.max(0, gravadoBruto - safeGeneralDiscount);
            iva = gravadoFinalConIva - (gravadoFinalConIva / (1 + ivaRate));
            gravadoNeto = gravadoFinalConIva - iva;
            const nonFuelConIva = Math.max(0, nonFuelGravadoBruto - safeGeneralDiscount);
            nonFuelGravadoNeto = nonFuelConIva / (1 + ivaRate);
            viewGravadas = gravadoFinalConIva;
            viewIva = 0;
            subtotalGeneral = gravadoFinalConIva + exento + noSujeto + fovial + cotrans;
        } else if (tipoDte === '11') {
            gravadoNeto = Math.max(0, gravadoBruto - safeGeneralDiscount);
            nonFuelGravadoNeto = Math.max(0, nonFuelGravadoBruto - safeGeneralDiscount);
            iva = 0;
            viewGravadas = gravadoNeto;
            viewIva = 0;
            subtotalGeneral = gravadoNeto + exento + noSujeto + fovial + cotrans;
        } else {
            // CCF (03) y otros comprobantes
            const gravadoNetoAntes = gravadoBruto / (1 + ivaRate);
            const netGeneralDisc = safeGeneralDiscount / (1 + ivaRate);
            gravadoNeto = Math.max(0, gravadoNetoAntes - netGeneralDisc);
            nonFuelGravadoNeto = Math.max(0, (nonFuelGravadoBruto / (1 + ivaRate)) - netGeneralDisc);
            iva = gravadoNeto * ivaRate;
            viewGravadas = gravadoNeto;
            viewIva = iva;
            subtotalGeneral = gravadoNeto + iva + exento + noSujeto + fovial + cotrans;
        }
        
        // Retención y Percepción (auto-activación al cumplir requisitos; combustible no genera percepción)
        const nosAgenteRetencion = isCompanyGranContribuyente(currentCompany);
        const clienteGC = isCustomerGranContribuyente(selectedCustomerData);

        const retencionRatePercent = parseFloat(taxSettings?.retencion_rate || 1);
        const percepcionRatePercent = parseFloat(taxSettings?.percepcion_rate || 1);
        const retencionRate = retencionRatePercent / 100;
        const percepcionRate = percepcionRatePercent / 100;

        const origHadRetencion = (tipoDte === '05' || tipoDte === '06') && (
            parseFloat(referencingSale?.iva_retenido || 0) > 0 ||
            linkedDocs.some(d => parseFloat(d.orig_iva_retenido || 0) > 0)
        );
        const origHadPercepcion = (tipoDte === '05' || tipoDte === '06') && (
            parseFloat(referencingSale?.iva_percibido || 0) > 0 ||
            linkedDocs.some(d => parseFloat(d.orig_iva_percibido || 0) > 0)
        );

        const isRetDocType = tipoDte === '03' || tipoDte === '01' || tipoDte === '05' || tipoDte === '06';
        const isPercDocType = tipoDte === '03' || tipoDte === '05' || tipoDte === '06';
        const meetsMinGravado = gravadoNeto >= 100;
        const meetsMinNonFuelForPerc = nonFuelGravadoNeto >= 100;
        const hasOnlyFuel = gravadoNeto > 0 && nonFuelGravadoNeto <= 0;

        const shouldAutoApplyRetencion = isRetDocType && (
            (meetsMinGravado && !nosAgenteRetencion && clienteGC) ||
            (origHadRetencion && gravadoNeto > 0)
        );
        // Allow manual 1% retention activation below $100 for Gran Contribuyente customers
        const canApplyRetencion = isRetDocType && gravadoNeto > 0 && (
            (!nosAgenteRetencion && clienteGC) ||
            origHadRetencion
        );
        const isManualBelowMinRetencion = canApplyRetencion && !shouldAutoApplyRetencion;
        const canApplyPercepcion = isPercDocType && (
            (meetsMinNonFuelForPerc && nosAgenteRetencion && !clienteGC) ||
            (origHadPercepcion && nonFuelGravadoNeto > 0)
        );

        const retencionDisabledReason = !isRetDocType
            ? 'No aplica para este tipo de documento'
            : nosAgenteRetencion
                ? 'Tu empresa es Gran Contribuyente (no te retienen)'
                : (!clienteGC && !origHadRetencion)
                    ? 'Requiere cliente Gran Contribuyente'
                    : !(gravadoNeto > 0)
                        ? 'Requiere monto gravado mayor a $0.00'
                        : '';

        const percepcionDisabledReason = !isPercDocType
            ? 'Solo aplica en CCF, Nota de Crédito o Nota de Débito'
            : !nosAgenteRetencion
                ? 'Requiere que tu empresa sea Gran Contribuyente'
                : clienteGC
                    ? 'No aplica percepción a cliente Gran Contribuyente'
                    : hasOnlyFuel
                        ? 'Combustible no genera percepción'
                        : !meetsMinNonFuelForPerc
                            ? 'Requiere ≥ $100.00 gravado (sin combustible)'
                            : '';

        const retencion = (applyRetencion && canApplyRetencion) ? gravadoNeto * retencionRate : 0;
        const percepcion = (applyPercepcion && canApplyPercepcion) ? nonFuelGravadoNeto * percepcionRate : 0;

        const totalFinal = subtotalGeneral - retencion + percepcion;

        // CR: totales de retención desde documentos vinculados
        const totalSujetoRetencion = linkedDocs.reduce((s, d) => s + parseFloat(d.montoSujeto || 0), 0);
        const totalIVAretenido = linkedDocs.reduce((s, d) => s + parseFloat(d.ivaRetenido || 0), 0);

        return {
            gravadoBruto,
            gravadoNeto,
            iva,
            viewIva,
            viewGravadas,
            exento,
            exemptFuelIvaRemoved: Math.round(exemptFuelIvaRemoved * 100) / 100,
            isCustomerMarkedExento,
            isCustomerExentoActive: isCustomerExento,
            noSujeto,
            fovial,
            cotrans,
            retencion,
            percepcion,
            canApplyRetencion,
            shouldAutoApplyRetencion,
            isManualBelowMinRetencion,
            canApplyPercepcion,
            retencionDisabledReason,
            percepcionDisabledReason,
            retencionRatePercent,
            percepcionRatePercent,
            totalItemDiscounts,
            safeGeneralDiscount,
            totalDescuentos: totalItemDiscounts + safeGeneralDiscount,
            subtotal: subtotalGeneral,
            montoOperacion: subtotalGeneral,
            total: Math.max(0, totalFinal),
            totalSujetoRetencion,
            totalIVAretenido
        };
    }, [cart, generalDiscount, currentCompany, selectedCustomerData, tipoDte, taxSettings, linkedDocs, referencingSale, customerExemptOverride, applyRetencion, applyPercepcion]);

    // Sync entregado to cash payment (topado al saldo pendiente para que el vuelto nunca se guarde como cobro)
    useEffect(() => {
        if (activeView !== 'pago') return;
        const amount = parseFloat(entregado) || 0;
        if (amount <= 0) return;
        setPayments(prev => {
            const idx = prev.findIndex(p => p.metodo_pago === '01');
            if (idx < 0) return prev;
            const cashDue = getCashBalanceDue(prev, totals.total);
            const applied = Math.min(amount, cashDue);
            if (Math.abs(parseFloat(prev[idx].monto || 0) - applied) < 0.001) return prev;
            const next = [...prev];
            next[idx] = { ...next[idx], monto: applied.toFixed(2) };
            return next;
        });
    }, [entregado, activeView, totals.total]);

    // Auto-activar retención/percepción al cumplir requisitos (respetando overrides manuales) y desactivar si pierde elegibilidad.
    // Al cambiar de cliente o tipo de DTE, restablece los overrides manuales ANTES de reevaluar para evitar sobrescribir la auto-activación.
    const prevTaxTargetRef = useRef({ customerId, tipoDte });
    useEffect(() => {
        const prev = prevTaxTargetRef.current;
        if (prev.customerId !== customerId || prev.tipoDte !== tipoDte) {
            prevTaxTargetRef.current = { customerId, tipoDte };
            userDisabledRetencionRef.current = false;
            userEnabledRetencionRef.current = false;
            userDisabledPercepcionRef.current = false;
        }

        if (totals.shouldAutoApplyRetencion) {
            if (!applyRetencion && !userDisabledRetencionRef.current) {
                setApplyRetencion(true);
                setApplyPercepcion(false);
            }
        } else if (!totals.canApplyRetencion) {
            if (applyRetencion) setApplyRetencion(false);
            userDisabledRetencionRef.current = false;
            userEnabledRetencionRef.current = false;
        } else if (applyRetencion && !userEnabledRetencionRef.current) {
            setApplyRetencion(false);
        }

        if (totals.canApplyPercepcion) {
            if (!applyPercepcion && !userDisabledPercepcionRef.current) {
                setApplyPercepcion(true);
                setApplyRetencion(false);
            }
        } else {
            if (applyPercepcion) setApplyPercepcion(false);
            userDisabledPercepcionRef.current = false;
        }
    }, [customerId, tipoDte, applyRetencion, applyPercepcion, totals.canApplyRetencion, totals.shouldAutoApplyRetencion, totals.canApplyPercepcion]);

    const handleToggleRetencion = () => {
        if (!totals.canApplyRetencion) return;
        const next = !applyRetencion;
        userEnabledRetencionRef.current = next;
        userDisabledRetencionRef.current = !next;
        setApplyRetencion(next);
        if (next) {
            setApplyPercepcion(false);
            toast.info(
                totals.isManualBelowMinRetencion
                    ? `Retención (${totals.retencionRatePercent}%) activada manualmente (< $100.00)`
                    : `Retención (${totals.retencionRatePercent}%) activada`
            );
        } else {
            toast.info('Retención desactivada');
        }
    };

    const handleTogglePercepcion = () => {
        if (!totals.canApplyPercepcion) return;
        const next = !applyPercepcion;
        userDisabledPercepcionRef.current = !next;
        setApplyPercepcion(next);
        if (next) {
            setApplyRetencion(false);
            toast.info(`Percepción (${totals.percepcionRatePercent}%) activada`);
        } else {
            toast.info('Percepción desactivada');
        }
    };

    const addToCart = (itemData, isCombo = false) => {
        const itemName = itemData.nombre || itemData.name;
        const agreedPriceInfo = !isCombo ? getCustomerAgreedPrice(itemData) : null;
        let itemPrice = agreedPriceInfo ? agreedPriceInfo.agreedUnitPrice : (itemData.precio_unitario || itemData.price || 0);

        // Combustible siempre va a su modal dedicado
        if (itemData.tipo_combustible > 0 && !isCombo) {
            setFuelProd(itemData);
            setFuelAmount(itemData.precio_unitario || itemData.price);
            setFuelQty('1');
            setIsFuelModalOpen(true);
            setIsProductModalOpen(false);
            setProductSearch('');
            return;
        }

        // Si el vendedor puede editar precio, pausar para edición antes de agregar
        if (sellerSession?.allow_price_edit) {
            const prodData = isCombo
                ? { ...itemData, nombre: itemData.name, precio_unitario: itemData.price, isCombo: true }
                : itemData;
            let finalPrice;
            if (agreedPriceInfo) {
                finalPrice = agreedPriceInfo.agreedUnitPrice;
            } else {
                const discountRule = getCustomerDiscount(prodData.id);
                const basePrice = prodData.precio_unitario || prodData.price || 0;
                finalPrice = discountRule ? calculateDiscountedPrice(basePrice, discountRule) : basePrice;
            }

            setQuickProd(prodData);
            setQuickPrecio(tipoDte === '04' && !remisionConValores ? '0.00001' : finalPrice.toString());
            setQuickCant('1');
            setQuickDesc(prodData.nombre || prodData.name || '');
            quickAddFocusRef.current = true;
            setIsProductModalOpen(false);
            setProductSearch('');

            if (agreedPriceInfo) {
                toast.info(`Precio pactado aplicado: $${agreedPriceInfo.agreedUnitPrice.toFixed(2)}`);
            }

            setTimeout(() => {
                qtyInputRef.current?.focus();
            }, 100);
            return;
        }

        // Regla de Negocio: Nota de Remisión tiene precio simbólico si no está valorizada
        if (tipoDte === '04' && !remisionConValores) {
            itemPrice = 0.00001;
        }

        // Validación de precio 0 cuando no se permite editar
        if (!sellerSession?.allow_price_edit && itemPrice <= 0) {
            return toast.error('No se permite agregar productos con precio 0 sin autorización de edición.');
        }
        const existing = cart.find(item => 
            isCombo ? (item.combo_id === itemData.id) : (item.id === itemData.id && !item.isManual && !item.combo_id)
        );

        if (existing) {
            setCart(cart.map(item => {
                if (isCombo ? item.combo_id === itemData.id : (item.id === itemData.id && !item.isManual && !item.combo_id)) {
                    const newQty = item.cantidad + 1;
                    const res = computeItemDiscount(item, newQty, itemPrice);
                    return { 
                        ...item, 
                        cantidad: newQty, 
                        precio: itemPrice, 
                        descuento: res.descuento, 
                        unitDiscount: res.unitDiscount, 
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied,
                        isAgreedPrice: !!agreedPriceInfo || item.isAgreedPrice 
                    };
                }
                return item;
            }));
        } else {
            // Verificar regla de descuento de producto (solo marcar, no aplicar)
            const productRule = getProductDiscountRule(itemData.id);
            const tempItem = {
                id: isCombo ? null : itemData.id,
                combo_id: isCombo ? itemData.id : null,
                nombre: itemName,
                codigo: itemData.codigo || itemData.barcode,
                tipo_combustible: itemData.tipo_combustible || 0,
                precio: itemPrice,
                cantidad: 1,
                descuento: 0,
                exento: false,
                isManual: false,
                referencedDoc: itemData.referencedDoc || null,
                discountRule: productRule || null,
                isAgreedPrice: !!agreedPriceInfo,
                agreedPriceInfo: agreedPriceInfo || null
            };
            const res = computeItemDiscount(tempItem, 1, itemPrice);
            setCart([...cart, {
                ...tempItem,
                descuento: res.descuento,
                unitDiscount: res.unitDiscount,
                promoApplied: res.promoApplied,
                upsellPromo: res.upsellPromo,
                discountApplied: res.discountApplied
            }]);
        }
        setIsProductModalOpen(false);
        setProductSearch('');
        if (agreedPriceInfo) {
            toast.success(`${itemName} añadido con precio pactado: $${agreedPriceInfo.agreedUnitPrice.toFixed(2)}`);
        } else {
            toast.success(`${isCombo ? 'Combo' : 'Producto'} añadido: ${itemName}`);
        }
        // Devolver foco al buscador de código
        setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const handleAddComidaVistaItems = (entries = []) => {
        if (!Array.isArray(entries) || entries.length === 0) return;

        let skippedZeroPrice = 0;
        let addedLines = 0;
        let addedUnits = 0;

        setCart(prevCart => {
            const nextCart = [...prevCart];

            for (const entry of entries) {
                const { itemData, isCombo = false, cantidad = 1 } = entry || {};
                const qtyToAdd = Number(cantidad) || 0;
                if (!itemData || qtyToAdd <= 0) continue;

                const itemName = itemData.nombre || itemData.name;
                const agreedPriceInfo = !isCombo ? getCustomerAgreedPrice(itemData) : null;
                let itemPrice = agreedPriceInfo
                    ? agreedPriceInfo.agreedUnitPrice
                    : Number(itemData.precio_unitario || itemData.price || 0);

                if (tipoDte === '04' && !remisionConValores) {
                    itemPrice = 0.00001;
                }

                if (!sellerSession?.allow_price_edit && itemPrice <= 0) {
                    skippedZeroPrice += 1;
                    continue;
                }

                const existingIdx = nextCart.findIndex(item =>
                    isCombo
                        ? item.combo_id === itemData.id
                        : (item.id === itemData.id && !item.isManual && !item.combo_id)
                );

                if (existingIdx >= 0) {
                    const existing = nextCart[existingIdx];
                    const newQty = Math.round((Number(existing.cantidad) + qtyToAdd) * 1000) / 1000;
                    const res = computeItemDiscount(existing, newQty, itemPrice);
                    nextCart[existingIdx] = {
                        ...existing,
                        cantidad: newQty,
                        precio: itemPrice,
                        descuento: res.descuento,
                        unitDiscount: res.unitDiscount,
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied,
                        isAgreedPrice: !!agreedPriceInfo || existing.isAgreedPrice
                    };
                } else {
                    const productRule = !isCombo && itemData.id ? getProductDiscountRule(itemData.id) : null;
                    const tempItem = {
                        id: isCombo ? null : itemData.id,
                        combo_id: isCombo ? itemData.id : null,
                        nombre: itemName,
                        codigo: itemData.codigo || itemData.barcode,
                        tipo_combustible: itemData.tipo_combustible || 0,
                        precio: itemPrice,
                        cantidad: qtyToAdd,
                        descuento: 0,
                        exento: !!itemData.es_exento,
                        isManual: false,
                        referencedDoc: itemData.referencedDoc || null,
                        discountRule: productRule || null,
                        isAgreedPrice: !!agreedPriceInfo,
                        agreedPriceInfo: agreedPriceInfo || null
                    };
                    const res = computeItemDiscount(tempItem, qtyToAdd, itemPrice);
                    nextCart.push({
                        ...tempItem,
                        descuento: res.descuento,
                        unitDiscount: res.unitDiscount,
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied
                    });
                }

                addedLines += 1;
                addedUnits = Math.round((addedUnits + qtyToAdd) * 1000) / 1000;
            }

            return nextCart;
        });

        setIsComidaVistaModalOpen(false);
        if (skippedZeroPrice > 0) {
            toast.warning(`${skippedZeroPrice} ítem(s) con precio $0.00 omitidos por falta de permiso de edición de precio.`);
        }
        if (addedLines > 0) {
            toast.success(`Se agregaron ${addedLines} ítem(s) (${addedUnits} uds.) desde Comida a la Vista`);
        }
        setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const handleSelectLot = (lot) => {
        if (lot.release_status === 'bloqueado_haccp' || lot.quality_status === 'bloqueado_haccp' || lot.status === 'bloqueado_haccp') {
            return toast.error(`BLOQUEO HACCP: El lote ${lot.lot_code} está bloqueado por calidad y no puede ser facturado.`);
        }
        if (lot.release_status === 'cuarentena' || lot.quality_status === 'cuarentena') {
            toast.warning(`Lote ${lot.lot_code} en CUARENTENA: Pendiente de aprobación microbiológica oficial.`);
        }
        if (!lot.has_stock || lot.units_in_stock <= 0) {
            setLotWarningTarget(lot);
            return;
        }
        executeAddLot(lot);
    };

    const executeAddLot = (lot) => {
        const matched = modalProductsData?.data?.find(p => 
            (lot.barcode && (p.codigo === lot.barcode || p.barcode === lot.barcode)) ||
            (p.nombre && p.nombre.toLowerCase().includes(lot.product_type.toLowerCase()))
        );

        let unitPrice = matched?.precio_unitario 
            ? parseFloat(matched.precio_unitario) 
            : (lot.weight_per_unit_lbs ? parseFloat(lot.weight_per_unit_lbs) * 1.5 : 30.00);

        if (tipoDte === '04' && !remisionConValores) unitPrice = 0.00001;

        const productRule = matched?.id ? getProductDiscountRule(matched.id) : null;
        setCart(prev => [...prev, {
            id: matched?.id || null,
            combo_id: null,
            nombre: `${lot.product_type} - ${lot.presentation} [Lote: ${lot.lot_code}]`,
            codigo: lot.barcode || lot.lot_code,
            tipo_combustible: 0,
            precio: unitPrice,
            cantidad: 1,
            descuento: 0,
            exento: false,
            isManual: !matched,
            discountRule: productRule || null,
            lot_code: lot.lot_code,
            batch_id: lot.batch_id,
            packaging_id: lot.packaging_id,
            expiry_date: lot.expiry_date
        }]);

        setIsLotModalOpen(false);
        setLotWarningTarget(null);
        toast.success(`Lote ${lot.lot_code} agregado al carrito.`);
        setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const handleSelectShellEgg = (selection) => {
        if (!selection || !selection.egg_shell_sale) return;
        let finalPrice = parseFloat(selection.precio) || 0;
        if (tipoDte === '04' && !remisionConValores) finalPrice = 0.00001;

        setCart(prev => [...prev, {
            id: `egg-shell-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            combo_id: null,
            nombre: selection.nombre,
            codigo: selection.codigo,
            tipo_combustible: 0,
            precio: finalPrice,
            cantidad: Math.max(1, parseInt(selection.cantidad, 10) || 1),
            descuento: 0,
            exento: false,
            isManual: true,
            isEggShellSale: true,
            discountRule: null,
            egg_shell_sale: selection.egg_shell_sale
        }]);

        setIsLotModalOpen(false);
        setLotWarningTarget(null);
        toast.success(`Huevo en cáscara agregado (${selection.egg_shell_sale.breakdown_label}).`);
        setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const handleAddFuelToCart = () => {
        const qty = parseFloat(fuelQty);
        const discountRule = getCustomerDiscount(fuelProd?.id);
        const price = calculateDiscountedPrice(parseFloat(fuelProd?.precio_unitario || 0), discountRule);
        
        // Validación de precio 0 cuando no se permite editar
        if (!sellerSession?.allow_price_edit && price <= 0) {
            return toast.error('No se permite agregar combustible con precio 0 sin autorización de edición.');
        }

        if (qty > 0) {
            let finalPrice = price;
            if (tipoDte === '04' && !remisionConValores) finalPrice = 0.00001;

            setCart([...cart, {
                id: fuelProd.id,
                nombre: fuelProd.nombre,
                codigo: fuelProd.codigo,
                tipo_combustible: fuelProd.tipo_combustible,
                precio: finalPrice,
                cantidad: qty,
                descuento: 0,
                exento: false,
                isManual: false
            }]);
            setIsFuelModalOpen(false);
            setFuelAmount('');
            setFuelQty('');
            toast.success('Combustible añadido');
            setTimeout(() => barcodeInputRef.current?.focus(), 100);
        } else {
            toast.error('Ingrese un monto o cantidad válida');
        }
    };

    const handleLoadRemisiones = useCallback((selectedList) => {
        if (!selectedList || selectedList.length === 0) return;

        // Si hay cliente en la remisión, asociarlo
        const firstRem = selectedList[0];
        if (firstRem.customer_id) {
            setCustomerId(firstRem.customer_id);
            if (firstRem.customer_nrc) {
                setTipoDte('03'); // CCF si tiene NRC
            } else {
                setTipoDte('01'); // Factura
            }
        } else if (firstRem.cliente_nombre) {
            setManualCustomerName(firstRem.cliente_nombre);
            setTipoDte('01');
        }

        const loadedItems = [];
        selectedList.forEach(rem => {
            const refDoc = rem.codigo_generacion || rem.numero_control || rem.doc_number || `REM-${rem.id}`;
            (rem.items || []).forEach(item => {
                const qty = parseFloat(item.cantidad) || 1;
                const rawPrice = parseFloat(item.precio_unitario);
                const price = (!isNaN(rawPrice) && rawPrice > 0.0001)
                    ? rawPrice
                    : (parseFloat(item.producto_precio_actual) || (!isNaN(rawPrice) ? rawPrice : 0));
                const discount = parseFloat(item.monto_descuento) || 0;

                loadedItems.push({
                    id: item.product_id,
                    nombre: item.descripcion || item.producto_nombre || 'Producto',
                    codigo: item.codigo || '',
                    precio: price,
                    originalPrice: price,
                    cantidad: qty,
                    originalQty: qty,
                    descuento: discount,
                    unitDiscount: qty > 0 ? (discount / qty) : 0,
                    exento: (parseFloat(item.venta_exenta) || 0) > 0,
                    no_sujeto: (parseFloat(item.venta_no_sujeta) || 0) > 0,
                    tipo_combustible: item.tipo_combustible || 0,
                    isManual: !item.product_id,
                    referencedDoc: refDoc
                });
            });
        });

        // Vincular en linkedDocs para que se guarde en sales_linked_documents y se reporte a Hacienda
        const newLinked = selectedList.map(rem => {
            const refDoc = rem.codigo_generacion || rem.numero_control || rem.doc_number || rem.id.toString();
            const isElectronic = !!(rem.codigo_generacion || (rem.numero_control && rem.numero_control.startsWith('DTE-04-')));
            return {
                doc_type: '04',
                doc_number: refDoc,
                control_number: rem.numero_control || null,
                emission_date: (rem.fecha_emision || rem.created_at || new Date().toISOString()).split('T')[0],
                generation_type: isElectronic ? 1 : 2
            };
        });

        setCart(prev => (prev.length === 0 ? loadedItems : [...prev, ...loadedItems]));
        setLinkedDocs(prev => {
            const existing = new Set(prev.map(p => p.doc_number));
            const toAdd = newLinked.filter(d => !existing.has(d.doc_number));
            return [...prev, ...toAdd];
        });

        toast.success(`${loadedItems.length} ítem(s) cargado(s) desde ${selectedList.length} Nota(s) de Remisión`);
    }, []);

    const handleCancelSale = () => {
        isSubmittingSaleRef.current = false;
        isSuccessModalOpenRef.current = false;
        saleResultRef.current = null;
        saleIdempotencyKeyRef.current = null;
        activeViewRef.current = 'pos';
        // Limpiar completamente el carrito y datos de la venta actual
        setCart([]);
        setGeneralDiscount(0);
        setGeneralDiscountPercentage(null);
        setCustomerId('');
        setCustomerBranchId('');
        setCustomerFleetId('');
        setManualCustomerName('');
        setApplyRetencion(false);
        setApplyPercepcion(false);
        userDisabledRetencionRef.current = false;
        userEnabledRetencionRef.current = false;
        userDisabledPercepcionRef.current = false;
        setLinkedDocs([]);
        setPayments([]);
        setEntregado('');
        setReferencingSale(null);
        setTipoDte('01');
        setActiveView('pos');

        // Limpiar sesión de vendedor y borrador
        setSellerSession(null);
        setSellerId('');
        setAuthPassword('');
        localStorage.removeItem(DRAFT_KEY);
        try { sessionStorage.removeItem(SELLER_KEY); } catch {}

        // Cargar directamente el modal para seleccionar tipo de factura y poner PIN
        setIsAuthModalOpen(true);
        toast.info('Facturación cancelada. Seleccione el documento e ingrese su PIN.');
    };

    const autoAddScannedProduct = (product, isCombo = false, price = 0, isAgreed = false) => {
        let finalPrice = price;

        // Regla de Negocio: Nota de Remisión tiene precio simbólico si no está valorizada
        if (tipoDte === '04' && !remisionConValores) {
            finalPrice = 0.00001;
        }

        // Validación de precio 0 cuando no se permite editar
        if (!sellerSession?.allow_price_edit && finalPrice <= 0) {
            setQuickBarcode('');
            return toast.error('No se permite agregar productos con precio 0 sin autorización de edición.');
        }

        const existing = cart.find(item => 
            isCombo ? (item.combo_id === product.id) : (item.id === product.id && !item.isManual && !item.combo_id)
        );

        if (existing) {
            setCart(cart.map(item => {
                if (isCombo ? item.combo_id === product.id : (item.id === product.id && !item.isManual && !item.combo_id)) {
                    const newQty = item.cantidad + 1;
                    const res = computeItemDiscount(item, newQty, finalPrice);
                    return { 
                        ...item, 
                        cantidad: newQty, 
                        precio: finalPrice, 
                        descuento: res.descuento, 
                        unitDiscount: res.unitDiscount, 
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied,
                        isAgreedPrice: isAgreed || item.isAgreedPrice 
                    };
                }
                return item;
            }));
        } else {
            const productRule = getProductDiscountRule(product.id);
            const tempItem = {
                id: isCombo ? null : product.id,
                combo_id: isCombo ? product.id : null,
                nombre: (product.nombre || product.name),
                codigo: (product.codigo || product.barcode),
                tipo_combustible: product.tipo_combustible || 0,
                precio: finalPrice,
                cantidad: 1,
                descuento: 0,
                exento: false,
                isManual: false,
                discountRule: productRule || null,
                isAgreedPrice: isAgreed
            };
            const res = computeItemDiscount(tempItem, 1, finalPrice);
            setCart([...cart, {
                ...tempItem,
                descuento: res.descuento,
                unitDiscount: res.unitDiscount,
                promoApplied: res.promoApplied,
                upsellPromo: res.upsellPromo,
                discountApplied: res.discountApplied
            }]);
        }

        toast.success(`${isCombo ? 'Combo' : 'Producto'} añadido: ${product.nombre || product.name}`);
        setQuickBarcode('');
        setQuickProd(null);
        setQuickDesc('');
        setQuickCant('1');
        setQuickPrecio('0');
        setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const recordBarcodeKeystroke = () => {
        const now = Date.now();
        if (!scanEntryRef.current || (now - scanEntryRef.current.last) > 500) {
            scanEntryRef.current = { start: now, last: now, count: 1 };
        } else {
            scanEntryRef.current.last = now;
            scanEntryRef.current.count += 1;
        }
    };

    const classifyScanEntry = () => {
        const entry = scanEntryRef.current;
        if (!entry || entry.count < 4) return false;
        const avgGap = (entry.last - entry.start) / Math.max(1, entry.count - 1);
        return avgGap < 60;
    };

    const finishBarcodeLookup = (product, isCombo, autoAdd) => {
        if (!isCombo && product.tipo_combustible > 0) {
            setFuelProd(product);
            setFuelAmount(product.precio_unitario || '0');
            setFuelQty('1');
            setIsFuelModalOpen(true);
            setQuickBarcode('');
            return;
        }

        const agreedPriceInfo = !isCombo ? getCustomerAgreedPrice(product) : null;
        let finalPrice;
        if (agreedPriceInfo) {
            finalPrice = agreedPriceInfo.agreedUnitPrice;
            toast.info(`Precio pactado aplicado: $${finalPrice.toFixed(2)}`);
        } else {
            const discountRule = getCustomerDiscount(product.id);
            finalPrice = calculateDiscountedPrice(product.precio_unitario || product.price || 0, discountRule);
            if (discountRule) toast.info('Descuento de cliente aplicado');
        }

        if (autoAdd) {
            autoAddScannedProduct(product, isCombo, finalPrice, !!agreedPriceInfo);
        } else {
            setQuickProd(isCombo
                ? { ...product, nombre: product.name, precio_unitario: product.price, isCombo: true }
                : { ...product, isAgreedPrice: !!agreedPriceInfo, agreedPriceInfo });
            setQuickPrecio(finalPrice.toFixed(2));
            setQuickDesc(product.nombre || product.name);
            setQuickCant('1');
            qtyInputRef.current?.focus();
        }
    };

    const performBarcodeLookup = async (autoAdd = true, overrideRawCode = null) => {
        // eslint-disable-next-line no-control-regex
        const rawCode = String(overrideRawCode !== null ? overrideRawCode : (quickBarcode || '')).replace(/[\r\n\t\x00-\x1F\x7F]/g, '').trim();
        if (!rawCode) return;
        if (barcodeLookupInFlightRef.current) return;
        barcodeLookupInFlightRef.current = true;

        try {
            // Buscar en el servidor con resolución inteligente (exacto, ceros iniciales, dígito verificador y alias)
            try {
                const res = await axios.get('/api/products/lookup', {
                    params: {
                        code: rawCode,
                        branch_id: sellerSession?.branch_id,
                        pos_id: sellerSession?.pos_id,
                        omit_check_digit: sellerSession?.omitir_digito_verificador ? 1 : 0
                    }
                });
                const product = res.data;
                if (product.status === 'inactivo') {
                    setQuickBarcode('');
                    return toast.error('El producto se encuentra inactivo');
                }
                finishBarcodeLookup(product, false, autoAdd);
            } catch {
                // Si no es producto, buscar en combos (exacto primero; variantes numéricas >= 6 como respaldo)
                const normalizedExact = rawCode.toUpperCase();
                let combo = combos.find(c => String(c.barcode || '').trim().toUpperCase() === normalizedExact);
                if (!combo && /^\d{6,14}$/.test(rawCode)) {
                    const fallbackCodes = [];
                    if (sellerSession?.omitir_digito_verificador && rawCode.length >= 7) {
                        fallbackCodes.push(rawCode.slice(0, -1));
                    }
                    if (rawCode.startsWith('0') && rawCode.length >= 7) {
                        fallbackCodes.push(rawCode.slice(1));
                    }
                    fallbackCodes.push(`0${rawCode}`);
                    combo = combos.find(c => {
                        const bc = String(c.barcode || '').trim().toUpperCase();
                        return bc && fallbackCodes.includes(bc);
                    });
                }
                if (combo) {
                    if (combo.status === 'inactive') {
                        setQuickBarcode('');
                        return toast.error('El combo se encuentra inactivo');
                    }
                    finishBarcodeLookup(combo, true, autoAdd);
                } else {
                    toast.error('El código no corresponde a un producto asignado a este punto de venta');
                    setQuickBarcode('');
                }
            }
        } finally {
            barcodeLookupInFlightRef.current = false;
            scanEntryRef.current = null;
        }
    };

    const handleOpenProductSearchFromBar = () => {
        const term = String(quickBarcode || '').trim();
        setProductSearch(term);
        setModalPage(1);
        if (term) setQuickBarcode('');
        setIsProductModalOpen(true);
    };

    const handleBarcodeSubmit = async (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            await performBarcodeLookup(classifyScanEntry(), e.currentTarget.value);
            return;
        }
        if (e.key && e.key.length === 1) {
            recordBarcodeKeystroke();
        }
    };

    const handleAddQuick = () => {
        const qty = parseFloat(quickCant);
        let price = parseFloat(quickPrecio);

        // Regla de Negocio: Nota de Remisión tiene precio simbólico si no está valorizada
        if (tipoDte === '04' && !remisionConValores) {
            price = 0.00001;
        }

        // Validación de precio 0 cuando no se permite editar
        if (!sellerSession?.allow_price_edit && price <= 0 && quickProd) {
            return toast.error('No se permite agregar productos con precio 0 sin autorización de edición.');
        }

        if (quickProd) {
            if (qty <= 0) return toast.error('Cantidad inválida');
            const isCombo = quickProd.isCombo === true;
            const agreedPriceInfo = !isCombo ? getCustomerAgreedPrice(quickProd) : null;
            const isAgreed = !!agreedPriceInfo || quickProd.isAgreedPrice === true;
            
            const existing = cart.find(item => 
                isCombo ? (item.combo_id === quickProd.id) : (item.id === quickProd.id && !item.isManual && !item.combo_id)
            );

            if (existing) {
                setCart(cart.map(item => {
                    if (isCombo ? item.combo_id === quickProd.id : (item.id === quickProd.id && !item.isManual && !item.combo_id)) {
                        const newQty = item.cantidad + qty;
                        const res = computeItemDiscount(item, newQty, price);
                        return { 
                            ...item, 
                            cantidad: newQty, 
                            precio: price, 
                            descuento: res.descuento, 
                            unitDiscount: res.unitDiscount, 
                            promoApplied: res.promoApplied,
                            upsellPromo: res.upsellPromo,
                            discountApplied: res.discountApplied,
                            isAgreedPrice: isAgreed || item.isAgreedPrice 
                        };
                    }
                    return item;
                }));
            } else {
                const productRule = !isCombo ? getProductDiscountRule(quickProd.id) : null;
                const tempItem = {
                    id: isCombo ? null : quickProd.id,
                    combo_id: isCombo ? quickProd.id : null,
                    nombre: (quickProd.nombre || quickProd.name),
                    codigo: (quickProd.codigo || quickProd.barcode),
                    tipo_combustible: quickProd.tipo_combustible || 0,
                    precio: price,
                    cantidad: qty,
                    descuento: 0,
                    exento: false,
                    isManual: false,
                    discountRule: productRule || null,
                    isAgreedPrice: isAgreed,
                    agreedPriceInfo: agreedPriceInfo || quickProd.agreedPriceInfo || null
                };
                const res = computeItemDiscount(tempItem, qty, price);
                setCart([...cart, {
                    ...tempItem,
                    descuento: res.descuento,
                    unitDiscount: res.unitDiscount,
                    promoApplied: res.promoApplied,
                    upsellPromo: res.upsellPromo,
                    discountApplied: res.discountApplied
                }]);
            }
            toast.success(`${isCombo ? 'Combo' : 'Producto'} añadido al carrito`);
        } else if (quickDesc.trim()) {
            // Nota Manual
            const id = Date.now();
            setCart([...cart, {
                id,
                nombre: quickDesc.trim().toUpperCase(),
                codigo: '',
                precio: 0,
                cantidad: 1,
                descuento: 0,
                isManual: true
            }]);
            toast.success('Nota añadida');
        } else {
            return;
        }

        setQuickBarcode('');
        setQuickProd(null);
        setQuickDesc('');
        setQuickCant('1');
        setQuickPrecio('0');
        barcodeInputRef.current?.focus();
    };

    const removeFromCart = (id) => {
        const nextCart = cart.filter(item => item.id !== id);
        setCart(nextCart);
        if (nextCart.length === 0) {
            setGeneralDiscount(0);
            setGeneralDiscountPercentage(null);
        }
    };

    const updateItem = (id, field, value) => {
        setCart(cart.map(item => {
            if (item.id === id) {
                if (field === 'nombre') {
                    return { ...item, nombre: value };
                }
                // Validación para Nota de Crédito (05)
                if (tipoDte === '05') {
                    if (field === 'cantidad') {
                        const numVal = parseFloat(value) || 0;
                        if (item.originalQty !== undefined && numVal > item.originalQty) {
                            toast.error(`La cantidad no puede superar el original (${item.originalQty})`);
                            return item;
                        }
                        const unitDisc = (item.unitDiscount !== undefined) 
                            ? item.unitDiscount 
                            : (item.originalQty > 0 ? (parseFloat(item.descuento || 0) / item.originalQty) : 0);
                        const newDescuento = Math.round((unitDisc * numVal) * 100) / 100;
                        return { ...item, cantidad: value, descuento: newDescuento, unitDiscount: unitDisc };
                    }
                    if (field === 'precio' && item.originalPrice !== undefined && value > item.originalPrice) {
                        toast.error(`El precio no puede superar el original ($${item.originalPrice})`);
                        return item;
                    }
                }

                // Validación para Nota de Remisión (04) sin valorizar - Precio bloqueado
                if (tipoDte === '04' && !remisionConValores && field === 'precio') {
                    return item;
                }

                if (field === 'cantidad') {
                    const newQty = parseFloat(value) || 0;
                    if (item.isEggShellSale && item.egg_shell_sale) {
                        const shell = item.egg_shell_sale;
                        if (shell.sale_unit_mode === 'mixto' || shell.sale_unit_mode === 'tarima_completa') {
                            toast.info('Para modificar tarima completa o desglose mixto, vuelve a seleccionarlo en Lotes.');
                            return item;
                        }
                        const intQty = Math.max(1, Math.floor(newQty));
                        const unitMult = shell.sale_unit_mode === 'carton' ? 30 : (shell.sale_unit_mode === 'unidad' ? 1 : 360);
                        const newTotalUnits = intQty * unitMult;
                        if (shell.max_avail_units > 0 && newTotalUnits > shell.max_avail_units) {
                            toast.error(`Solo hay ${shell.max_avail_units} huevos disponibles en la tarima #${shell.tarima_number}.`);
                            return item;
                        }
                        const newBoxes = Math.floor(newTotalUnits / 360);
                        const newCartons = Math.floor((newTotalUnits % 360) / 30);
                        const newUnits = newTotalUnits % 30;
                        const newLbs = shell.max_avail_units > 0
                            ? Math.min(shell.max_avail_lbs || 0, Math.round(((shell.max_avail_lbs || 0) / shell.max_avail_units) * newTotalUnits * 100) / 100)
                            : shell.quantity_lbs;
                        const bParts = [];
                        if (newBoxes > 0) bParts.push(`${newBoxes} cjs`);
                        if (newCartons > 0) bParts.push(`${newCartons} cart.`);
                        if (newUnits > 0) bParts.push(`${newUnits} u.`);
                        return {
                            ...item,
                            cantidad: intQty,
                            egg_shell_sale: {
                                ...shell,
                                boxes_count: newBoxes,
                                cartons_count: newCartons,
                                units_count: newUnits,
                                total_units: newTotalUnits,
                                quantity_lbs: newLbs,
                                breakdown_label: bParts.join(' + ')
                            }
                        };
                    }
                    const res = computeItemDiscount(item, newQty);
                    return { 
                        ...item, 
                        cantidad: value, 
                        descuento: res.descuento, 
                        unitDiscount: res.unitDiscount,
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied
                    };
                }

                if (field === 'precio') {
                    const newPrice = parseFloat(value) || 0;
                    const res = computeItemDiscount(item, item.cantidad, newPrice);
                    return { 
                        ...item, 
                        precio: value, 
                        descuento: res.descuento, 
                        unitDiscount: res.unitDiscount,
                        promoApplied: res.promoApplied,
                        upsellPromo: res.upsellPromo,
                        discountApplied: res.discountApplied
                    };
                }

                return { ...item, [field]: value };
            }
            return item;
        }));
    };

    const handleSellerAuth = async (e) => {
        e.preventDefault();
        const trimmedPass = authPassword.trim();
        if (!trimmedPass) {
            toast.error('La contraseña es obligatoria');
            return;
        }

        try {
            const { data } = await axios.post('/api/sellers/login-pos', { password: trimmedPass });

            // Verificar que la sucursal del vendedor coincida con la sucursal del usuario
            console.log('[DEBUG-POS-AUTH]', { 
                sellerBranchId: data.branch_id, 
                userContextBranchId: user?.branch_id,
                sellerBranchName: data.branch_name 
            });

            if (Number(data.branch_id) !== Number(user?.branch_id)) {
                toast.error(`El vendedor (${data.seller_name}) pertenece a la sucursal "${data.branch_name || 'Desconocida'}", no a la actual.`);
                return;
            }

            setSellerSession(data);
            setSellerId(data.seller_id);
            setIsAuthModalOpen(false);
            setAuthPassword('');
            try {
                sessionStorage.setItem(SELLER_KEY, JSON.stringify(data));
            } catch {}
            toast.success(`Bienvenido, ${data.seller_name}`);
        } catch (error) {
            console.error('[DEBUG-AUTH-DETAILED]', {
                status: error.response?.status,
                data: error.response?.data,
                message: error.message,
                url: error.config?.url
            });

            const msg = error.response?.data?.message || `Error: ${error.message}`;
            toast.error(msg);

            // Solo redirigir a /login si la sesión del usuario expiró (401), nunca por 403 (permiso/restricción)
            if (error.response?.status === 401) {
                const isSellerError = error.response.data?.message?.toLowerCase().includes('contraseña') ||
                                    error.response.data?.message?.toLowerCase().includes('vendedor');
                if (isSellerError) return;

                toast.error('Sesión no válida o expirada. Redirigiendo...', { id: 'session-expired' });
                if (authRedirectTimerRef.current) clearTimeout(authRedirectTimerRef.current);
                authRedirectTimerRef.current = setTimeout(() => navigate('/login'), 2000);
            }
        }
    };

    if (sellerSession && (isLoadingShift || !currentShift)) {
        return (
            <div className="fixed inset-0 bg-slate-50/80 backdrop-blur-sm z-[300] flex flex-col items-center justify-center p-4">
                <div className="w-16 h-16 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-6"></div>
                <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                    {isLoadingShift ? 'Verificando Turno...' : 'Redirigiendo a apertura...'}
                </h3>
                <p className="text-slate-500 font-medium mt-2">
                    {isLoadingShift 
                        ? 'Espere un momento mientras validamos el estado de caja.' 
                        : 'No se detectó un turno activo para este terminal.'}
                </p>
            </div>
        );
    }

    return (
        <div className="min-h-0 flex flex-col gap-4 pb-20 overflow-y-auto custom-scrollbar pr-2 -mt-6 md:-mt-8">
            {activeView === 'pos' ? (
                <>
                    {/* Header: Cliente, Tipo DTE, Vendedor */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-white p-5 rounded-3xl shadow-sm border border-slate-100 items-start">
                        {/* Cliente Section (Col 1-6) */}
                        <div className="md:col-span-6 flex flex-col gap-2">
                            <div className="flex items-center justify-between px-1">
                                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Cliente / Contribuyente</label>
                                <div className="flex gap-2">
                                    <button 
                                        onClick={() => setIsCustomerSearchOpen(true)}
                                        className="text-indigo-600 hover:bg-indigo-50 p-1 rounded-lg transition-all"
                                        title="Buscar Cliente"
                                    >
                                        <Search size={16} />
                                    </button>
                                    <button 
                                        onClick={() => {
                                            setEditingCustomer(null);
                                            setDocNumberValue('');
                                            setNrcValue('');
                                            setDocType('DUI');
                                            setCondicionFiscal('otro');
                                            setSelectedDept('');
                                            setSelectedMun('');
                                            setSelectedDistrito('');
                                            setSelectedActivity('');
                                            setSelectedPais('9579');
                                            setIsCustomerModalOpen(true);
                                        }}
                                        className="text-indigo-600 hover:bg-indigo-50 p-1 rounded-lg transition-all"
                                        title="Nuevo Cliente"
                                    >
                                        <UserPlus size={16} />
                                    </button>
                                    <button 
                                        onClick={handleEditCustomer}
                                        disabled={!customerId}
                                        className="text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 p-1 rounded-lg transition-all disabled:opacity-20"
                                        title="Editar Seleccionado"
                                    >
                                        <Edit size={16} />
                                    </button>
                                </div>
                            </div>
                            <div className="relative">
                                <SearchableSelect 
                                    ref={customerSelectRef}
                                    loadOptions={loadCustomersOptions}
                                    value={customerId}
                                    onChange={(e, opt) => handleCustomerSelect(e.target.value, opt)}
                                    placeholder="Consumidor Final (General)"
                                    valueKey="id"
                                    labelKey="nombre"
                                    displayKey="nombre"
                                    codeKey={['nit', 'numero_documento']}
                                    codeLabel="NIT/DOC"
                                    secondaryCodeKey="nrc"
                                    secondaryCodeLabel="NRC"
                                    highlightMatches={true}
                                    showNitFocusHint={true}
                                    selectedLabel={selectedCustomerData?.nombre}
                                    dropdownWidth={460}
                                />
                            </div>
                            {!customerId && (
                                <div className="animate-in fade-in slide-in-from-top-1 duration-300">
                                    <input 
                                        type="text"
                                        value={manualCustomerName}
                                        onChange={(e) => setManualCustomerName(e.target.value)}
                                        placeholder="Nombre del cliente (Opcional)"
                                        className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-300 transition-all"
                                    />
                                </div>
                            )}
                            {selectedCustomerData && (
                                <div className="relative p-3 bg-indigo-50/30 rounded-2xl border border-indigo-100/50 flex flex-col gap-1.5 animate-in fade-in zoom-in-95 duration-200 shadow-inner">
                                    <button
                                        type="button"
                                        onClick={() => handleCustomerSelect('', null)}
                                        className="absolute top-2 right-2 p-1 rounded-lg text-slate-600 hover:text-red-500 hover:bg-red-50 transition-all"
                                        title="Quitar Cliente"
                                    >
                                        <X size={14} />
                                    </button>
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1 pr-8">
                                        <div className="flex flex-col">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter">Documentos</span>
                                            <span className="text-[10px] font-bold text-indigo-600 font-mono break-words">
                                                {(selectedCustomerData.nit || selectedCustomerData.numero_documento) ? `NIT/DOC: ${selectedCustomerData.nit || selectedCustomerData.numero_documento}` : ''}
                                                {(selectedCustomerData.nit || selectedCustomerData.numero_documento) && selectedCustomerData.nrc ? ' | ' : ''}
                                                {selectedCustomerData.nrc ? `NRC: ${selectedCustomerData.nrc}` : ''}
                                                {!selectedCustomerData.nit && !selectedCustomerData.numero_documento && !selectedCustomerData.nrc ? 'S/D' : ''}
                                            </span>
                                        </div>
                                        <div className="flex flex-col text-right">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter">Tipo Persona</span>
                                            <span className="text-[10px] font-bold text-slate-600 uppercase">
                                                {personTypes.find(t => t.code === selectedCustomerData.tipo_persona)?.description || 'NATURAL'}
                                            </span>
                                        </div>

                                        <div className="flex flex-col col-span-2 sm:col-span-1 border-t border-indigo-100/30 pt-1">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter">Actividad Económica</span>
                                            <span className="text-[10px] font-bold text-slate-700 truncate" title={selectedCustomerData.actividad_nombre || 'Sin Giro'}>
                                                {selectedCustomerData.actividad_nombre || 'GIRO NO ASIGNADO'}
                                            </span>
                                        </div>

                                        <div className="flex flex-col col-span-2 sm:col-span-1 border-t border-indigo-100/30 pt-1">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter">Condición Fiscal</span>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-[10px] font-bold truncate uppercase" title={selectedCustomerData.condicion_fiscal || (selectedCustomerData.nrc ? 'contribuyente' : 'otro')}
                                                    style={{ color: isCustomerGranContribuyente(selectedCustomerData) ? '#d97706' : '#334155' }}>
                                                    {selectedCustomerData.condicion_fiscal === 'otro' 
                                                        ? 'CONSUMIDOR FINAL' 
                                                        : (selectedCustomerData.condicion_fiscal || (selectedCustomerData.nrc ? 'CONTRIBUYENTE' : 'CONSUMIDOR FINAL')).toUpperCase()}
                                                </span>
                                                {(selectedCustomerData?.exento_iva === 1 || selectedCustomerData?.exento_iva === true || selectedCustomerData?.condicion_fiscal === 'exento IVA') && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setCustomerExemptOverride(prev => prev === false ? null : false)}
                                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-extrabold border transition-all cursor-pointer ${
                                                            customerExemptOverride === false
                                                                ? 'bg-amber-50 text-amber-700 border-amber-300 hover:bg-amber-100'
                                                                : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                                        }`}
                                                        title={customerExemptOverride === false 
                                                            ? "Exención desactivada para esta venta (Liquidando como GRAVADA). Clic para volver a Exenta."
                                                            : "Cliente con Exento de IVA activo. Clic para liquidar como GRAVADA en esta venta."}
                                                    >
                                                        {customerExemptOverride === false ? '⚡ VENTA GRAVADA' : '🛡️ EXENTO IVA'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-col border-t border-indigo-100/30 pt-1">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter flex items-center gap-1">
                                                Ubicación {activeAddressInfo?.isBranch && (
                                                    <span className="px-1 py-0.2 bg-amber-100 text-amber-700 text-[7px] font-black rounded-sm truncate max-w-[80px]">
                                                        {activeAddressInfo.branchName}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-600 truncate uppercase">
                                                Dist. {activeAddressInfo?.distrito_nombre || activeAddressInfo?.distrito || '01'}, {activeAddressInfo?.municipio_nombre || 'MUNIC.'}, {activeAddressInfo?.departamento_nombre || 'DEPTO.'}
                                            </span>
                                        </div>
                                        <div className="flex flex-col border-t border-indigo-100/30 pt-1 text-right">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-tighter">Dirección</span>
                                            <span className="text-[10px] font-medium text-slate-500 line-clamp-1 italic text-right" title={activeAddressInfo?.direccion}>
                                                {activeAddressInfo?.direccion || 'Dirección s/n'}
                                            </span>
                                        </div>
                                    </div>
                                    {selectedCustomerMissing.length > 0 && (tipoDte !== '01' || (totals?.total || 0) >= feIdLimit) && (
                                        <div className="mt-2 px-3 py-2 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between gap-2 animate-in fade-in zoom-in-95 duration-200">
                                            <span className="text-[10px] font-bold text-amber-700">
                                                Faltan: {selectedCustomerMissing.join(', ')} — obligatorio para facturar
                                            </span>
                                            <button
                                                type="button"
                                                onClick={handleEditCustomer}
                                                className="text-[10px] font-black text-amber-700 bg-amber-100 hover:bg-amber-200 px-2 py-1 rounded-lg uppercase transition-all"
                                            >
                                                Editar
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            {selectedCustomerData && Array.isArray(customerBranches) && customerBranches.length > 0 && (
                                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 p-2 bg-amber-50/50 rounded-xl border border-amber-100/50">
                                    <label className="text-[10px] font-black text-amber-600 uppercase whitespace-nowrap">Sucursal</label>
                                    <div className="flex-1 min-w-0">
                                        <SearchableSelect
                                            options={customerBranchOptions}
                                            value={customerBranchId ? String(customerBranchId) : ''}
                                            onChange={(e) => {
                                                setCustomerBranchId(e.target.value || '');
                                                schedulePosFocus('barcode', 40);
                                            }}
                                            placeholder="Principal (Buscar sucursal...)"
                                            valueKey="id"
                                            labelKey="label"
                                            displayKey="nombre"
                                            codeKey="ubicacion"
                                            codeLabel="UBICACIÓN"
                                            searchKeys={['nombre', 'ubicacion', 'direccion', 'label']}
                                            isClearable={true}
                                            dropdownWidth={380}
                                            className="border-amber-200 focus:border-amber-400"
                                        />
                                    </div>
                                </div>
                            )}
                            {selectedCustomerData && Array.isArray(customerFleets) && customerFleets.length > 0 && (
                                <div className="p-2 bg-sky-50/60 rounded-xl border border-sky-100 space-y-1.5">
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                                        <label className="text-[10px] font-black text-sky-700 uppercase whitespace-nowrap flex items-center gap-1">
                                            <Truck size={12} />
                                            Flota
                                        </label>
                                        <select
                                            value={customerFleetId}
                                            onChange={(e) => handleFleetChange(e.target.value)}
                                            className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-sky-200 rounded-lg text-[11px] font-medium text-slate-700 outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-400 transition-all"
                                        >
                                            <option value="">Sin flota seleccionada</option>
                                            {customerFleets.map((f) => {
                                                const vehicleInfo = [f.marca, f.modelo].filter(Boolean).join(' ');
                                                const labelParts = [
                                                    f.placa,
                                                    f.codigo_interno ? `[${f.codigo_interno}]` : '',
                                                    f.motorista ? `- ${f.motorista}` : '',
                                                    vehicleInfo ? `(${vehicleInfo})` : ''
                                                ].filter(Boolean);
                                                return (
                                                    <option key={f.id} value={f.id}>
                                                        {labelParts.join(' ')}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                    </div>
                                    {selectedFleetData && (
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-1 text-[10px] font-semibold text-sky-800">
                                            <span>Placa: <span className="font-mono font-bold">{selectedFleetData.placa}</span></span>
                                            {selectedFleetData.motorista && <span>Motorista: {selectedFleetData.motorista}</span>}
                                            {selectedFleetData.telefono_motorista && <span>Tel: {selectedFleetData.telefono_motorista}</span>}
                                            {(selectedFleetData.marca || selectedFleetData.modelo || selectedFleetData.tipo_vehiculo) && (
                                                <span>
                                                    Unidad: {[selectedFleetData.tipo_vehiculo, selectedFleetData.marca, selectedFleetData.modelo, selectedFleetData.anio].filter(Boolean).join(' ')}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Tipo DTE + Vendedor Section (Col 7-11) */}
                        <div className="md:col-span-5 flex flex-col gap-3 pt-1">
                            <div className="flex flex-col gap-1.5">
                                <div className="flex items-center justify-between ml-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Tipo Documento</label>
                                    <div className="flex items-center gap-2">
                                        {activeContingency && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white animate-pulse shadow-sm">
                                                <AlertTriangle size={11} /> CONTINGENCIA ACTIVA
                                            </span>
                                        )}
                                        <PosPrinterStatusBadge
                                            agentStatus={printAgentStatus}
                                            localAutoPrint={localAutoPrint}
                                            onToggleAutoPrint={handleToggleLocalAutoPrint}
                                            onRefreshStatus={refreshPrintAgentStatus}
                                            lastPrintedSale={lastPrintedSale}
                                            onReprintLast={(s) => handlePrintTicket(s)}
                                            onOpenConfig={() => setIsPrinterConfigModalOpen(true)}
                                        />
                                    </div>
                                </div>
                                <select 
                                    value={tipoDte}
                                    onChange={(e) => handleTipoDteChange(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-100 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-400 appearance-none transition-all cursor-pointer"
                                >
                                    <option value="01">Factura (01)</option>
                                    <option value="03">Crédito Fiscal (03)</option>
                                    <option value="04">Nota Remisión (04)</option>
                                    <option value="05">Nota Crédito (05)</option>
                                    <option value="07">Comprobante Retención (07)</option>
                                    <option value="11">FEX (11)</option>
                                </select>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider ml-1">Vendedor</label>
                                <div 
                                    onClick={() => {
                                        setAuthPassword('');
                                        setIsAuthModalOpen(true);
                                    }}
                                    className="px-4 py-2.5 bg-indigo-50/50 hover:bg-indigo-100/70 border border-indigo-100 rounded-2xl text-sm font-bold text-indigo-600 flex items-center gap-2 cursor-pointer transition-colors group"
                                    title="Clic para cambiar vendedor o reautenticar"
                                >
                                    <div className={`w-2 h-2 rounded-full ${currentShift ? 'bg-green-500 animate-pulse' : 'bg-rose-500'}`}></div>
                                    {sellerSession ? `${sellerSession.seller_name} — ${sellerSession.pos_name || 'Sin POS'}` : 'Acceso Limitado (Clic para ingresar)'}
                                    {currentShift?.shift_number && <span className="text-[10px] font-black text-indigo-400 ml-auto">#{currentShift.shift_number}</span>}
                                </div>
                            </div>
                        </div>

                        {/* History / Refs & Lotes Section (Col 12) */}
                        <div className="md:col-span-1 flex flex-wrap items-end justify-end h-full py-1 gap-1.5">
                            <button
                                type="button"
                                onClick={() => setIsComidaVistaModalOpen(true)}
                                className="bg-amber-50 hover:bg-amber-100 text-amber-700 p-3 rounded-2xl transition-all shadow-sm border border-amber-200/80 relative group"
                                title="Comida a la Vista (F4 o Alt+M)"
                            >
                                <UtensilsCrossed size={20} className="text-amber-600" />
                                <span className="hidden group-hover:block absolute -top-8 right-0 bg-slate-900 text-white text-[9px] font-black px-2 py-0.5 rounded whitespace-nowrap z-30 shadow">
                                    Comida a la Vista (F4 / Alt+M)
                                </span>
                            </button>
                            {hasEggLots && (
                                <button 
                                    type="button"
                                    onClick={() => setIsLotModalOpen(true)}
                                    className="bg-amber-50 hover:bg-amber-100 text-amber-700 p-3 rounded-2xl transition-all shadow-sm border border-amber-200/60 relative group"
                                    title="Selección de Lotes Ovoproductos (Alt + Shift + L)"
                                >
                                    <Layers size={20} className="text-amber-600" />
                                    <span className="hidden group-hover:block absolute -top-8 right-0 bg-slate-900 text-white text-[9px] font-black px-2 py-0.5 rounded whitespace-nowrap z-30 shadow">
                                        Lotes (Alt+Shift+L)
                                    </span>
                                </button>
                            )}
                            <button 
                                type="button"
                                onClick={() => setIsRemisionesModalOpen(true)}
                                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 p-3 rounded-2xl transition-all shadow-sm border border-emerald-200/60 relative group"
                                title="Cargar Notas de Remisión Pendientes (Facturar DTE-04)"
                            >
                                <Truck size={20} className="text-emerald-600" />
                                <span className="hidden group-hover:block absolute -top-8 right-0 bg-slate-900 text-white text-[9px] font-black px-2 py-0.5 rounded whitespace-nowrap z-30 shadow">
                                    Remisiones
                                </span>
                            </button>
                            <button 
                                type="button"
                                onClick={() => setIsLinkedDocModalOpen(true)}
                                className={`bg-indigo-50 hover:bg-indigo-100 text-indigo-600 p-3 rounded-2xl transition-all shadow-sm ${linkedDocs.length > 0 ? 'ring-2 ring-indigo-500 ring-offset-2' : ''}`}
                                title="Referencias / Historial (F9)"
                            >
                                <History size={20} />
                            </button>
                        </div>
                    </div>

                    {/* Paneles Dinámicos DTE (FEX/NR) */}
                    {(tipoDte === '11' || tipoDte === '04') && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-indigo-50/50 p-4 rounded-3xl border border-indigo-100 animate-in fade-in slide-in-from-top-4 duration-500">
                            {tipoDte === '11' ? (
                                <>
                                    {/* Tipo de ítem de exportación — CAT-011 */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-black uppercase text-indigo-400 tracking-wider ml-1">Tipo de ítem</label>
                                        <select
                                            className="bg-white rounded-xl px-4 py-2 text-sm font-bold border-0 outline-none"
                                            value={fexData.itemType}
                                            onChange={e => setFexData({...fexData, itemType: parseInt(e.target.value)})}
                                        >
                                            <option value={1}>Bienes</option>
                                            <option value={2}>Servicios</option>
                                            <option value={3}>Bienes y Servicios</option>
                                            <option value={4}>Otro</option>
                                        </select>
                                    </div>
                                    {/* Recinto fiscal — opcional, solo si aplica zona franca */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-black uppercase text-indigo-400 tracking-wider ml-1">Recinto fiscal <span className="normal-case font-normal text-slate-400">(opcional)</span></label>
                                        <input
                                            className="bg-white rounded-xl px-4 py-2 text-sm font-bold"
                                            placeholder="Cód. 2 dígitos"
                                            maxLength={2}
                                            value={fexData.enclosure}
                                            onChange={e => setFexData({...fexData, enclosure: e.target.value})}
                                        />
                                    </div>
                                    {/* País de destino */}
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-black uppercase text-indigo-400 tracking-wider ml-1">País destino (ISO)</label>
                                        <input
                                            className="bg-white rounded-xl px-4 py-2 text-sm font-bold"
                                            placeholder="Ej: US, HN, GT"
                                            maxLength={2}
                                            value={fexData.country}
                                            onChange={e => setFexData({...fexData, country: e.target.value.toUpperCase()})}
                                        />
                                    </div>
                                </>
                            ) : tipoDte === '04' ? (
                                <>
                                    <input className="bg-white rounded-xl px-4 py-2 text-sm font-bold" placeholder="Transportista" value={nrData.transporterName} onChange={e => setNrData({...nrData, transporterName: e.target.value})} />
                                    <input className="bg-white rounded-xl px-4 py-2 text-sm font-bold" placeholder="Placa" value={nrData.vehiclePlate} onChange={e => setNrData({...nrData, vehiclePlate: e.target.value})} />
                                    <select className="bg-white rounded-xl px-4 py-2 text-sm font-bold" value={nrData.type} onChange={e => setNrData({...nrData, type: e.target.value})}>
                                        <option value="02">Traslado</option>
                                        <option value="01">Venta</option>
                                    </select>
                                </>
                            ) : null}
                        </div>
                    )}

                    {/* Área Principal (Carrito y Totales) */}
                    <div className="flex-none flex flex-col lg:flex-row gap-4 mb-6">
                        <div className="flex-[8] bg-white rounded-3xl shadow-sm border border-slate-100 flex flex-col">
                            {/* Quick Add Bar (Like Purchases) */}
                            <div className="p-3 bg-slate-50 border-b border-slate-100 grid grid-cols-2 md:grid-cols-[120px_1fr_80px_100px_100px_40px] gap-2 items-end">
                                <div className="col-span-2 md:col-span-1">
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1">Cód. Producto</label>
                                    <div className="relative">
                                        <Barcode className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-300" size={12} />
                                        <input 
                                            ref={barcodeInputRef}
                                            type="text" 
                                            value={quickBarcode} 
                                            onChange={(e) => setQuickBarcode(e.target.value.toUpperCase())} 
                                            onKeyDown={handleBarcodeSubmit} 
                                            placeholder="SCAN..." 
                                            className="w-full pl-7 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 font-mono text-[10px] font-bold transition-all" 
                                        />
                                        <button 
                                            type="button"
                                            onClick={handleOpenProductSearchFromBar} 
                                            title="Buscar productos en catálogo (F3)"
                                            aria-label="Buscar productos"
                                            className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                        >
                                            <Search size={14} />
                                        </button>
                                    </div>
                                </div>
                                <div className="col-span-2 md:col-span-1">
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1">Descripción / Nota</label>
                                    <input 
                                        ref={descInputRef}
                                        type="text" 
                                        value={quickDesc} 
                                        onChange={(e) => setQuickDesc(e.target.value.toUpperCase())} 
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                if (!quickProd) {
                                                    handleAddQuick();
                                                } else {
                                                    qtyInputRef.current?.focus();
                                                }
                                            }
                                        }} 
                                        enterKeyHint={quickProd ? "next" : "done"}
                                        placeholder={quickProd ? "DESCRIPCIÓN BLOQUEADA" : "ESCRIBIR NOTA..."} 
                                        disabled={!!quickProd}
                                        className={`w-full px-3 py-1.5 rounded-lg text-[10px] font-black h-[30px] flex items-center transition-all outline-none ${quickProd ? 'bg-slate-100 text-slate-500 border border-slate-200 unselectable' : 'bg-white border border-indigo-200 text-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400'}`}
                                    />
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-center">Cant.</label>
                                    <input 
                                        ref={qtyInputRef}
                                        type="number" 
                                        value={quickCant} 
                                        onChange={(e) => setQuickCant(e.target.value)} 
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                if (sellerSession?.allow_price_edit) {
                                                    priceInputRef.current?.focus();
                                                } else {
                                                    handleAddQuick();
                                                }
                                            }
                                        }} 
                                        onFocus={(e) => e.target.select()} 
                                        className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 text-[10px] font-black text-center h-[30px] transition-all" 
                                    />
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-right">Precio U.</label>
                                    <div className="relative">
                                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-300 font-bold text-[9px]">$</span>
                                        <input 
                                            ref={priceInputRef}
                                            type="number" 
                                            value={quickPrecio} 
                                            onChange={(e) => setQuickPrecio(e.target.value)} 
                                            onKeyDown={(e) => e.key === 'Enter' && handleAddQuick()} 
                                            onFocus={(e) => e.target.select()} 
                                            disabled={!sellerSession?.allow_price_edit || !!getCustomerDiscount(quickProd?.id)}
                                            tabIndex={(!sellerSession?.allow_price_edit || !!getCustomerDiscount(quickProd?.id)) ? -1 : 0}
                                            className={`w-full pl-5 pr-2 py-1.5 border rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 text-[10px] font-black text-right h-[30px] transition-all ${(!sellerSession?.allow_price_edit || !!getCustomerDiscount(quickProd?.id)) ? 'bg-slate-100 cursor-not-allowed text-slate-400 border-slate-200' : 'bg-white border-slate-200 text-slate-900'}`} 
                                        />
                                        {getCustomerDiscount(quickProd?.id) && (
                                            <div className="absolute -bottom-4 right-0 flex items-center gap-1 text-[7px] font-black text-indigo-500 uppercase italic">
                                                <Tag size={8} /> Especial
                                            </div>
                                        )}
                                        {getCustomerAgreedPrice(quickProd) && (
                                            <div className="absolute -bottom-4 right-0 flex items-center gap-1 text-[7px] font-black text-indigo-600 uppercase italic">
                                                <Handshake size={8} /> Pactado
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[8px] font-black text-slate-400 uppercase ml-1 block mb-1 text-right pr-2">Subtotal</label>
                                    <div className="w-full px-3 py-1.5 bg-indigo-50 border border-indigo-100 rounded-lg text-[10px] font-black text-indigo-600 text-right h-[30px] flex items-center justify-end">
                                        ${(parseFloat(quickCant || 0) * parseFloat(quickPrecio || 0)).toFixed(2)}
                                    </div>
                                </div>
                                <button 
                                    onClick={handleAddQuick} 
                                    disabled={!quickProd && !quickDesc.trim()} 
                                    className="h-10 md:h-[30px] w-full bg-slate-900 text-white rounded-lg flex items-center justify-center hover:bg-black disabled:opacity-20 active:scale-95 transition-all shadow-sm"
                                >
                                    <Plus size={16} />
                                </button>
                            </div>

                            <div className="flex-1 overflow-x-auto custom-scrollbar">
                                <table className="w-full text-left table-cards">
                                    <thead className="sticky top-0 bg-white/80 backdrop-blur-md border-b text-[10px] font-black text-slate-400 uppercase tracking-widest z-10">
                                        <tr>
                                            <th className="pl-6 py-4">Ítem</th>
                                            <th className="px-4 py-4 text-center">Cant.</th>
                                            <th className="px-4 py-4 text-right">Precio</th>
                                            <th className="px-4 py-4 text-right">Desc.</th>
                                            <th className="px-4 py-4 text-right">Subtotal</th>
                                            <th className="pr-6 py-4 text-right">
                                                {(cart.length > 0 || customerId || (tipoDte && tipoDte !== '01') || manualCustomerName) && (
                                                    <button
                                                        type="button"
                                                        onClick={handleDiscardDraft}
                                                        className="text-[9px] font-bold text-rose-500 hover:text-rose-700 uppercase tracking-wider transition-colors hover:underline"
                                                        title="Limpiar y descartar borrador"
                                                    >
                                                        Limpiar
                                                    </button>
                                                )}
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {cart.map((item) => (
                                            <tr key={item.id} className="group hover:bg-slate-50/50 transition-colors">
                                                <td className="pl-6 py-4" data-label="Ítem">
                                                    {(item.isTransportItem || (item.isManual && parseFloat(item.precio) === 0)) ? (
                                                        <div className="space-y-1">
                                                            <input
                                                                type="text"
                                                                value={item.nombre}
                                                                onChange={(e) => updateItem(item.id, 'nombre', e.target.value)}
                                                                className="w-full min-w-[200px] px-2 py-1 bg-sky-50/70 border border-sky-200 rounded-lg font-bold text-slate-800 text-xs outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-400"
                                                                placeholder="Detalle de transporte / nota..."
                                                            />
                                                        </div>
                                                    ) : (
                                                        <div className="font-bold text-slate-800 text-xs">{item.nombre}</div>
                                                    )}
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                        <span className="text-[9px] font-mono text-indigo-400">{item.codigo}</span>
                                                        {item.isTransportItem && (
                                                            <span className="inline-flex items-center gap-1 text-[8px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded-full">
                                                                <Truck size={9} className="text-sky-600" />
                                                                Transporte editable
                                                            </span>
                                                        )}
                                                        {item.isAgreedPrice && (
                                                            <span className="inline-flex items-center gap-1 text-[8px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded-full" title={`Precio pactado en acuerdo con cliente: $${parseFloat(item.precio || 0).toFixed(2)}`}>
                                                                <Handshake size={9} className="text-indigo-600" />
                                                                Pactado
                                                            </span>
                                                        )}
                                                        {item.isEggShellSale && item.egg_shell_sale && (
                                                            <span className="inline-flex items-center gap-1 text-[8px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
                                                                <Layers size={9} className="text-amber-600" />
                                                                T#{item.egg_shell_sale.tarima_number} ({item.egg_shell_sale.breakdown_label})
                                                            </span>
                                                        )}
                                                    </div>
                                                    {item.promoApplied && (
                                                        <div className="mt-1 flex items-center gap-1.5 text-[9px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded-md inline-flex shadow-xs">
                                                            <Sparkles size={10} className="text-emerald-600" />
                                                            <span>↳ 🏷️ PROMO {item.promoApplied.name.toUpperCase()}: -${parseFloat(item.descuento || 0).toFixed(2)}</span>
                                                        </div>
                                                    )}
                                                    {item.upsellPromo && (
                                                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                                                            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded-md shadow-xs">
                                                                <Sparkles size={10} className="text-amber-600" />
                                                                {item.upsellPromo.hint}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => updateItem(item.id, 'cantidad', item.upsellPromo.targetQty)}
                                                                className="text-[9px] font-black uppercase text-indigo-700 hover:text-white bg-indigo-50 hover:bg-indigo-600 border border-indigo-200 hover:border-indigo-600 px-2 py-0.5 rounded transition-all shadow-xs active:scale-95"
                                                                title={`Aumentar a ${item.upsellPromo.targetQty} unidades para completar la promoción`}
                                                            >
                                                                + Aplicar ({item.upsellPromo.targetQty}u)
                                                            </button>
                                                        </div>
                                                    )}
                                                    {!item.promoApplied && item.discountRule && !item.discountApplied && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                if (hasGeneralDiscount) {
                                                                    toast.error('No se puede aplicar descuento por producto: ya existe un descuento general activo en la venta.');
                                                                    return;
                                                                }
                                                                if (!posAllowsDiscounts) {
                                                                    toast.error('Los descuentos están inhabilitados en este punto de venta.');
                                                                    return;
                                                                }
                                                                applyDiscountRule(item.id);
                                                            }}
                                                            className={`mt-1 flex items-center gap-1 text-[8px] font-bold border px-2 py-0.5 rounded-full transition-all ${
                                                                hasGeneralDiscount || !posAllowsDiscounts
                                                                    ? 'text-slate-400 bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                                                                    : 'text-amber-700 bg-amber-50 hover:bg-amber-100 border-amber-300 shadow-sm'
                                                            }`}
                                                            title={hasGeneralDiscount ? "Inhabilitado: descuento general activo" : !posAllowsDiscounts ? "Inhabilitado en este POS" : "Aplicar regla de descuento configurada"}
                                                        >
                                                            <Tag size={10} />
                                                            {item.discountRule.discount_type === 'percentage'
                                                                ? `Aplicar Regla: -${parseFloat(item.discountRule.discount_value)}%`
                                                                : `Aplicar Regla: -$${parseFloat(item.discountRule.discount_value).toFixed(2)}/u`
                                                            }
                                                        </button>
                                                    )}
                                                    {!item.promoApplied && item.discountRule && item.discountApplied && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveItemDiscount(item.id)}
                                                            className="mt-1 flex items-center gap-1 text-[8px] font-bold border px-2 py-0.5 rounded-full transition-all text-emerald-700 bg-emerald-50 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 border-emerald-200 group/disc shadow-sm"
                                                            title="Regla aplicada. Clic para remover el descuento"
                                                        >
                                                            <Tag size={10} />
                                                            <span>
                                                                {item.discountRule.discount_type === 'percentage'
                                                                    ? `Regla: -${parseFloat(item.discountRule.discount_value)}% (-$${parseFloat(item.descuento || 0).toFixed(2)})`
                                                                    : `Regla: -$${parseFloat(item.discountRule.discount_value).toFixed(2)}/u (-$${parseFloat(item.descuento || 0).toFixed(2)})`
                                                                }
                                                            </span>
                                                            <X size={9} className="opacity-60 group-hover/disc:opacity-100" />
                                                        </button>
                                                    )}
                                                </td>
                                                <td className="px-2 sm:px-4 py-4 text-center" data-label="Cant.">
                                                    <div className="inline-flex items-center justify-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 shadow-sm">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const current = parseFloat(item.cantidad) || 0;
                                                                if (current > 1) {
                                                                    updateItem(item.id, 'cantidad', Math.round((current - 1) * 100) / 100);
                                                                } else if (current > 0.01 && current <= 1) {
                                                                    updateItem(item.id, 'cantidad', Math.max(0.01, Math.round((current - 0.1) * 100) / 100));
                                                                }
                                                            }}
                                                            disabled={parseFloat(item.cantidad) <= 0.01}
                                                            className="w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-slate-600 hover:text-indigo-600 hover:bg-white active:scale-90 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                                            title="Disminuir cantidad"
                                                        >
                                                            <Minus size={13} strokeWidth={2.5} />
                                                        </button>
                                                        <input 
                                                            type="number"
                                                            step="any"
                                                            min="0.01"
                                                            className="w-10 sm:w-12 text-center bg-transparent font-black text-xs py-1 outline-none text-slate-800"
                                                            value={item.cantidad}
                                                            onChange={(e) => updateItem(item.id, 'cantidad', parseFloat(e.target.value) || 0)}
                                                            onFocus={(e) => e.target.select()}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const current = parseFloat(item.cantidad) || 0;
                                                                if (tipoDte === '05' && item.originalQty !== undefined && current >= item.originalQty) {
                                                                    toast.error(`La cantidad no puede superar el original (${item.originalQty})`);
                                                                    return;
                                                                }
                                                                updateItem(item.id, 'cantidad', Math.round((current + 1) * 100) / 100);
                                                            }}
                                                            disabled={tipoDte === '05' && item.originalQty !== undefined && parseFloat(item.cantidad) >= item.originalQty}
                                                            className="w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-slate-600 hover:text-indigo-600 hover:bg-white active:scale-90 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                                                            title="Aumentar cantidad"
                                                        >
                                                            <Plus size={13} strokeWidth={2.5} />
                                                        </button>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-4 text-right" data-label="Precio">
                                                    {tipoDte === '05' ? (
                                                        <div className="flex items-center justify-end gap-1">
                                                            <MoneyInput 
                                                                step="any"
                                                                className="w-24 text-right bg-indigo-50 border border-indigo-100 rounded-lg font-black text-xs py-1 px-2 focus:ring-2 focus:ring-indigo-500/20"
                                                                value={item.precio}
                                                                onChange={(e) => updateItem(item.id, 'precio', parseFloat(e.target.value) || 0)}
                                                                onFocus={(e) => e.target.select()}
                                                            />
                                                        </div>
                                                    ) : (
                                                        <div className="font-bold text-xs text-slate-700">
                                                            <Money value={item.precio} />
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-4 py-4 text-right" data-label="Desc.">
                                                    {canApplyItemDiscount ? (
                                                        <button
                                                             type="button"
                                                             onClick={() => {
                                                                 if (hasGeneralDiscount && (parseFloat(item.descuento) || 0) <= 0) {
                                                                     toast.error('No se puede aplicar descuento por producto: ya existe un descuento general activo en la venta.');
                                                                     return;
                                                                 }
                                                                 setSelectedDiscountItem(item);
                                                             }}
                                                             className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold transition-all ${
                                                                 (item.descuento || 0) > 0 
                                                                     ? 'bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 shadow-sm' 
                                                                     : hasGeneralDiscount
                                                                         ? 'text-slate-300 border border-transparent cursor-not-allowed opacity-60'
                                                                         : 'text-slate-400 hover:text-indigo-600 hover:bg-slate-100 border border-transparent'
                                                             }`}
                                                             title={hasGeneralDiscount && (parseFloat(item.descuento) || 0) <= 0 ? "Inhabilitado: descuento general activo" : "Editar o aplicar descuento a este producto"}
                                                         >
                                                             <Tag size={11} />
                                                             <span>{(item.descuento || 0) > 0 ? <Money value={-item.descuento} /> : <Money value={0} />}</span>
                                                         </button>
                                                    ) : (
                                                        <span className="text-rose-500 font-bold text-xs">
                                                            {(item.descuento || 0) > 0 ? <Money value={-item.descuento} /> : <Money value={0} />}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-4 text-right font-black text-slate-900 text-xs" data-label="Subtotal">
                                                    <Money value={((parseFloat(item.precio || 0) * (parseFloat(item.cantidad || 0))) - (parseFloat(item.descuento || 0)))} />
                                                </td>
                                                <td className="pr-6 py-4 text-right">
                                                    <button onClick={() => removeFromCart(item.id)} className="text-rose-300 hover:text-rose-600"><Trash2 size={16} /></button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="flex-[3] flex flex-col gap-4">
                            <div className="bg-slate-900 rounded-[2rem] p-5 text-white shadow-xl">
                                <div className="space-y-1.5 mb-4 opacity-80 text-[10px] font-bold uppercase tracking-wider">
                                    {tipoDte === '07' ? (
                                        <>
                                            <div className="flex justify-between border-b border-white/10 pb-1"><span>Docs. Vinculados</span><span>{linkedDocs.length}</span></div>
                                            <div className="flex justify-between border-b border-white/10 pb-1 text-blue-300"><span>Sujeto a Retención</span><Money value={totals.totalSujetoRetencion} /></div>
                                            <div className="flex justify-between border-b border-white/10 pb-1 text-rose-300"><span>IVA Retenido (1%)</span><Money value={totals.totalIVAretenido} /></div>
                                        </>
                                    ) : (
                                        <>
                                    <div className="flex justify-between border-b border-white/10 pb-1"><span>Gravadas</span><Money value={totals.viewGravadas} /></div>
                                    <div className="flex justify-between border-b border-white/10 pb-1"><span>IVA ({(taxSettings?.iva_rate || 13)}%)</span><Money value={totals.viewIva} /></div>
                                    <div className="flex justify-between items-center border-b border-white/10 pb-1 text-orange-200">
                                        <span>FOVIAL <Money value={totals.fovial} /></span>
                                        <span className="opacity-40 font-normal">|</span>
                                        <span>COTRANS <Money value={totals.cotrans} /></span>
                                    </div>
                                    <div className="flex justify-between items-center border-b border-white/10 pb-1 text-blue-300">
                                        <span>EXENTAS <Money value={totals.exento} /></span>
                                        <span className="opacity-40 font-normal">|</span>
                                        <span className="text-slate-400">NO SUJETAS <Money value={totals.noSujeto} /></span>
                                    </div>
                                    <div className="flex justify-between border-b border-white/10 pb-1 font-black text-indigo-300"><span>Subtotal s/Impuestos</span><Money value={totals.subtotal} /></div>
                                    <div className="flex justify-between items-center border-b border-white/10 pb-1 text-rose-300">
                                        <span>RETENCIÓN <Money value={-totals.retencion} /></span>
                                        <span className="opacity-40 font-normal">|</span>
                                        <span>PERCEPCIÓN +<Money value={totals.percepcion} /></span>
                                    </div>
                                    <div className={`flex justify-between border-b border-white/10 pb-1 items-center ${totals.totalItemDiscounts > 0 ? 'text-rose-300 font-bold' : 'text-slate-400'}`}>
                                        <span className="flex items-center gap-1"><Tag size={10} /> Desc. Ítems</span>
                                        <span className="font-mono text-[10px]"><Money value={-totals.totalItemDiscounts} /></span>
                                    </div>
                                    <div className={`flex justify-between border-b border-white/10 pb-1 items-center ${generalDiscount > 0 ? 'text-rose-300 font-bold' : 'text-slate-400'}`}>
                                        <span className="flex items-center gap-1"><Tag size={10} /> Desc. General</span>
                                        <span className="font-mono text-[10px]"><Money value={-generalDiscount} /></span>
                                    </div>
                                    <div className="flex justify-between border-b border-white/10 pb-1 text-indigo-400"><span>Monto Operación</span><Money value={totals.montoOperacion} /></div>
                                        </>
                                    )}
                                </div>
                                <div className="text-4xl font-black mb-3 tracking-tighter">
                                    <Money value={tipoDte === '07' ? totals.totalIVAretenido : totals.total} />
                                </div>

                                <PosExemptBanner
                                    isCustomerMarkedExento={totals.isCustomerMarkedExento}
                                    isCustomerExentoActive={totals.isCustomerExentoActive}
                                    customerExemptOverride={customerExemptOverride}
                                    exemptFuelIvaRemoved={totals.exemptFuelIvaRemoved}
                                    tipoDte={tipoDte}
                                    onOverrideChange={setCustomerExemptOverride}
                                    variant="dark"
                                />

                                <PosTaxRetentionControls
                                    tipoDte={tipoDte}
                                    retencionRate={totals.retencionRatePercent}
                                    percepcionRate={totals.percepcionRatePercent}
                                    retencionAmount={totals.retencion}
                                    percepcionAmount={totals.percepcion}
                                    applyRetencion={applyRetencion}
                                    applyPercepcion={applyPercepcion}
                                    canApplyRetencion={totals.canApplyRetencion}
                                    isManualBelowMinRetencion={totals.isManualBelowMinRetencion}
                                    canApplyPercepcion={totals.canApplyPercepcion}
                                    retencionDisabledReason={totals.retencionDisabledReason}
                                    percepcionDisabledReason={totals.percepcionDisabledReason}
                                    onToggleRetencion={handleToggleRetencion}
                                    onTogglePercepcion={handleTogglePercepcion}
                                />
                                
                                {canApplyGeneralDiscount && cart.length > 0 && tipoDte !== '07' && tipoDte !== '05' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (hasItemDiscounts && !hasGeneralDiscount) {
                                                toast.error('No se puede aplicar descuento general: ya existen productos con descuento individual en la venta.');
                                                return;
                                            }
                                            setIsGeneralDiscountModalOpen(true);
                                        }}
                                        className={`w-full mb-3 px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-between border ${
                                            generalDiscount > 0 
                                                ? 'bg-rose-500/20 text-rose-200 border-rose-500/40 hover:bg-rose-500/30' 
                                                : hasItemDiscounts
                                                    ? 'bg-white/5 text-slate-400 border-white/5 cursor-not-allowed opacity-60'
                                                    : 'bg-white/10 text-slate-200 border-white/10 hover:bg-white/15'
                                        }`}
                                        title={hasItemDiscounts && !hasGeneralDiscount ? "Inhabilitado: ya existen productos con descuento individual" : "Descuento general"}
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <Tag size={13} className={generalDiscount > 0 ? 'text-rose-300' : 'text-slate-300'} />
                                            <span>{generalDiscount > 0 ? `Desc. General: -$${generalDiscount.toFixed(2)}` : 'Descuento General'}</span>
                                        </span>
                                        <div className="flex items-center gap-1">
                                            {generalDiscount > 0 && (
                                                <span 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setGeneralDiscount(0);
                                                        setGeneralDiscountPercentage(null);
                                                        toast.info('Descuento general eliminado');
                                                    }}
                                                    className="p-1 text-rose-300 hover:text-white hover:bg-rose-600/40 rounded transition-colors"
                                                    title="Quitar descuento"
                                                >
                                                    <X size={12} />
                                                </span>
                                            )}
                                            <span className="text-[10px] font-mono bg-white/10 px-1.5 py-0.5 rounded text-slate-300">F8</span>
                                        </div>
                                    </button>
                                )}

                                <button 
                                    disabled={tipoDte === '07' ? linkedDocs.length === 0 : (tipoDte === '05' ? (cart.length === 0 || linkedDocs.length === 0) : cart.length === 0)}
                                    onClick={goToPayment}
                                    className="w-full bg-indigo-600 text-white py-3 rounded-2xl font-black uppercase text-xs hover:bg-indigo-700 active:scale-95 transition-all shadow-lg shadow-indigo-200"
                                >
                                    {tipoDte === '07' ? 'Emitir Retención (F10)' : tipoDte === '05' ? 'Emitir Nota de Crédito (F10)' : 'Pagar (F10)'}
                                </button>

                                <button 
                                    type="button"
                                    onClick={handleCancelSale}
                                    className="w-full mt-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/80 py-2.5 rounded-2xl font-black uppercase text-[11px] transition-all flex items-center justify-center gap-1.5 shadow-xs active:scale-95"
                                    title="Cancelar facturación y abrir selector de documento / PIN"
                                >
                                    <RotateCcw size={14} className="text-rose-600" />
                                    <span>Cancelar Facturación</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            ) : (
                <div className="flex-1 flex flex-col gap-2 bg-white rounded-[3rem] pt-4 pb-5 px-4 md:px-6 shadow-sm border border-slate-100 animate-in zoom-in-95 duration-300">
                    <div className="flex items-center justify-between mb-0">
                        <h2 className="text-2xl font-black text-slate-900 tracking-tight">Caja de Cobro</h2>
                        <button
                            onClick={() => {
                                if (!isSubmittingSaleRef.current) {
                                    saleIdempotencyKeyRef.current = null;
                                }
                                setActiveView('pos');
                                activeViewRef.current = 'pos';
                            }}
                            className="bg-slate-100 p-4 rounded-2xl"
                        >
                            <X size={24} className="text-slate-600" />
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-0">
                        {/* Columna de Resumen */}
                        <div className="bg-slate-50 p-4 rounded-[3rem] flex flex-col border border-slate-100 overflow-y-auto custom-scrollbar">
                            <span className="text-indigo-500 font-black uppercase text-[10px] tracking-[0.2em] mb-2">Resumen de Operación</span>
                            <div className="space-y-1 mb-4 text-[11px] font-bold text-slate-500 uppercase">
                                <div className="flex justify-between border-b border-slate-100 pb-0.5"><span>Gravadas</span><span>${totals.viewGravadas.toFixed(2)}</span></div>
                                <div className="flex justify-between border-b border-slate-100 pb-0.5"><span>IVA ({(taxSettings?.iva_rate || 13)}%)</span><span>${totals.viewIva.toFixed(2)}</span></div>
                                <div className="flex justify-between items-center border-b border-slate-100 pb-0.5 text-orange-600">
                                    <span>FOVIAL ${totals.fovial.toFixed(2)}</span>
                                    <span className="opacity-40 font-normal">|</span>
                                    <span>COTRANS ${totals.cotrans.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center border-b border-slate-100 pb-0.5 text-blue-600">
                                    <span>EXENTAS ${totals.exento.toFixed(2)}</span>
                                    <span className="opacity-40 font-normal">|</span>
                                    <span className="text-slate-400">NO SUJETAS ${totals.noSujeto.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between border-b border-slate-100 pb-0.5 font-black text-indigo-600"><span>Subtotal s/Impuestos</span><span>${totals.subtotal.toFixed(2)}</span></div>
                                <div className="flex justify-between items-center border-b border-slate-100 pb-0.5 text-slate-700">
                                    <span>RETENCIÓN <Money value={-totals.retencion} /></span>
                                    <span className="opacity-40 font-normal">|</span>
                                    <span>PERCEPCIÓN +<Money value={totals.percepcion} /></span>
                                </div>
                                <div className={`flex justify-between border-b border-slate-100 pb-0.5 items-center ${totals.totalItemDiscounts > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                                    <span className="flex items-center gap-1"><Tag size={10} /> Desc. Ítems</span>
                                    <span className="font-mono text-[10px]">-${totals.totalItemDiscounts.toFixed(2)}</span>
                                </div>
                                <div className={`flex justify-between border-b border-slate-100 pb-0.5 items-center ${generalDiscount > 0 ? 'text-rose-600 font-bold' : 'text-slate-400'}`}>
                                    <span className="flex items-center gap-1"><Tag size={10} /> Desc. General</span>
                                    <span className="font-mono text-[10px]">-${generalDiscount.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between font-black text-slate-900 pt-1 text-xs italic"><span>Monto Operación</span><span>${totals.montoOperacion.toFixed(2)}</span></div>
                            </div>

                            <div className="mt-auto space-y-3">
                                <PosExemptBanner
                                    isCustomerMarkedExento={totals.isCustomerMarkedExento}
                                    isCustomerExentoActive={totals.isCustomerExentoActive}
                                    customerExemptOverride={customerExemptOverride}
                                    exemptFuelIvaRemoved={totals.exemptFuelIvaRemoved}
                                    tipoDte={tipoDte}
                                    onOverrideChange={setCustomerExemptOverride}
                                    variant="light"
                                />
                                <div className="flex justify-between items-end">
                                    <span className="text-slate-400 font-black uppercase text-[10px] tracking-widest">Total Documento</span>
                                    <span className="text-3xl font-black text-slate-900 tracking-tighter">${totals.total.toFixed(2)}</span>
                                </div>

                                {/* Entregado y Vuelto */}
                                <div className="bg-white rounded-2xl p-3 border border-slate-200 shadow-sm space-y-2">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block">Entregado</label>
                                        <MoneyInput 
                                            value={entregado}
                                            onChange={(e) => setEntregado(e.target.value)}
                                            className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xl font-black outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-400 transition-all tabular-nums text-right"
                                            placeholder="0.00"
                                        />
                                    </div>
                                    {/* Quick Amount Buttons */}
                                    <div className="flex flex-wrap gap-1">
                                        <button onClick={() => setEntregado(getCashBalanceDue(payments, totals.total).toFixed(2))}
                                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all">
                                            Exacto
                                        </button>
                                        {['+1', '+5', '10', '20', '50', '100'].map(val => (
                                            <button key={val} onClick={() => {
                                                const current = parseFloat(entregado) || 0;
                                                if (val.startsWith('+')) {
                                                    setEntregado((current + parseFloat(val.slice(1))).toFixed(2));
                                                } else {
                                                    setEntregado(val);
                                                }
                                            }}
                                                className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-[9px] font-black transition-all">
                                                {val.startsWith('+') ? val : `$${val}`}
                                            </button>
                                        ))}
                                    </div>
                                    {/* Vuelto */}
                                    {(() => {
                                        const hasCash = payments.some(p => p.metodo_pago === '01');
                                        const cashDue = hasCash ? getCashBalanceDue(payments, totals.total) : 0;
                                        const v = hasCash ? Math.max(0, parseFloat(entregado || 0) - cashDue) : 0;
                                        return v > 0.01 ? (
                                            <div className="flex justify-between items-center pt-1.5 border-t border-slate-100">
                                                <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Vuelto</span>
                                                <span className="text-lg font-black text-emerald-600 tabular-nums">${v.toFixed(2)}</span>
                                            </div>
                                        ) : null;
                                    })()}
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div className="flex flex-col justify-between p-3.5 bg-indigo-600 rounded-2xl text-white shadow-md">
                                        <span className="font-black uppercase text-[10px] tracking-widest opacity-80">Total Cobrado</span>
                                        <span className="text-xl font-black tracking-tight mt-1">
                                            <Money value={payments.reduce((acc, p) => acc + parseFloat(p.monto || 0), 0)} />
                                        </span>
                                    </div>
                                    <div className="flex flex-col justify-between p-3.5 bg-white rounded-2xl border border-slate-200 shadow-sm">
                                        <span className="text-slate-400 font-black uppercase text-[10px] tracking-widest">Saldo Pendiente</span>
                                        <span className={`text-xl font-black tracking-tight mt-1 ${condicionPago === '1' && (totals.total - payments.reduce((acc, p) => acc + parseFloat(p.monto || 0), 0) > 0.01) ? 'text-rose-500' : 'text-emerald-500'}`}>
                                            <Money value={condicionPago === '1' ? Math.max(0, totals.total - payments.reduce((acc, p) => acc + parseFloat(p.monto || 0), 0)) : 0} />
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Columna de Pagos */}
                        <div className="flex flex-col gap-3">
                            {/* Condición de Operación */}
                            <div className="bg-white p-4 rounded-[2.5rem] border border-slate-100 shadow-sm flex flex-col gap-1">
                                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider ml-1">Condición de la Operación (DTE)</label>
                                <select 
                                    value={condicionPago}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setCondicionPago(val);
                                        // Si cambia a CRÉDITO (2) y hay un pago por el total sugerido, limpiarlo para que sea prima opcional
                                        if (val === '2' && payments.length === 1 && Math.abs(parseFloat(payments[0].monto) - totals.total) < 0.01) {
                                            setPayments([]);
                                            toast.info('Venta al crédito: los pagos ahora son opcionales (Prima)');
                                        }
                                    }}
                                    className="w-full px-5 py-2 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-indigo-500/5 focus:border-indigo-400 appearance-none transition-all"
                                >
                                    {condiciones.length > 0 ? condiciones.map(c => (
                                        <option key={c.code} value={c.code} disabled={c.code === '2' && !selectedCustomerData?.es_credito}>{c.description.toUpperCase()}</option>
                                    )) : (
                                        <>
                                            <option value="1">CONTADO</option>
                                            <option value="2" disabled={!selectedCustomerData?.es_credito}>CRÉDITO</option>
                                        </>
                                    )}
                                </select>
                            </div>

                            {/* Formulario de Abono */}
                            <div className="bg-white p-4 rounded-[2.5rem] border border-slate-100 shadow-sm space-y-3">
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block ml-1">Forma de Pago</label>
                                        <select 
                                            value={currentPayment.metodo_pago}
                                            onChange={(e) => setCurrentPayment({...currentPayment, metodo_pago: e.target.value})}
                                            className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        >
                                            {paymentMethods.length > 0 ? paymentMethods.map(m => (
                                                <option key={m.code} value={m.code}>{m.description}</option>
                                            )) : (
                                                <>
                                                    <option value="01">Billetes y Monedas</option>
                                                    <option value="02">Tarjeta de Débito</option>
                                                    <option value="03">Tarjeta de Crédito</option>
                                                    <option value="04">Cheque</option>
                                                    <option value="05">Transferencia - Depósito Bancario</option>
                                                    <option value="99">Otros</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block ml-1">Monto a Recibir</label>
                                        <MoneyInput 
                                            value={currentPayment.monto}
                                            onChange={(e) => setCurrentPayment({...currentPayment, monto: e.target.value})}
                                            placeholder="0.00"
                                            className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                    </div>
                                </div>

                                {['02', '03', '04', '05', '08', '09', '11', '12', '13', '14', '99'].includes(currentPayment.metodo_pago) && (
                                    <div className="grid grid-cols-2 gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
                                        <div className="col-span-1">
                                            <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block ml-1">Referencia / Auth</label>
                                            <input 
                                                type="text"
                                                value={currentPayment.referencia}
                                                onChange={(e) => setCurrentPayment({...currentPayment, referencia: e.target.value})}
                                                placeholder="Nro. Transacción"
                                                className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                            />
                                        </div>
                                        {currentPayment.metodo_pago === '04' ? (
                                            <div>
                                                <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block ml-1">Nro. de Cheque</label>
                                                <input 
                                                    type="text"
                                                    value={currentPayment.num_cheque}
                                                    onChange={(e) => setCurrentPayment({...currentPayment, num_cheque: e.target.value})}
                                                    placeholder="CH-0000"
                                                    className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                />
                                            </div>
                                        ) : ['02', '03'].includes(currentPayment.metodo_pago) && (
                                            <div>
                                                <label className="text-[10px] font-black uppercase text-slate-400 mb-1 block ml-1">Últimos 4 Dígitos</label>
                                                <input 
                                                    type="text"
                                                    value={currentPayment.last_digits}
                                                    onChange={(e) => setCurrentPayment({...currentPayment, last_digits: e.target.value})}
                                                    placeholder="0000"
                                                    maxLength={4}
                                                    className="w-full px-4 py-2 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                />
                                            </div>
                                        )}
                                    </div>
                                )}

                                <button 
                                    onClick={() => {
                                        const monto = parseFloat(currentPayment.monto);
                                        if (isNaN(monto) || monto <= 0) return toast.error('Monto inválido');
                                        
                                        // Validar que no supere el total (en efectivo se topa al saldo y el excedente queda como vuelto en Entregado)
                                        const alreadyPaid = payments.reduce((acc, p) => acc + parseFloat(p.monto || 0), 0);
                                        const remainingBefore = Math.max(0, Math.round((totals.total - alreadyPaid) * 100) / 100);
                                        if (remainingBefore <= 0.009) {
                                            return toast.info('El total de la venta ya fue cubierto');
                                        }
                                        if (currentPayment.metodo_pago !== '01' && alreadyPaid + monto > totals.total + 0.01) {
                                            return toast.error('El monto total de los pagos no puede superar el total de la venta');
                                        }

                                        const appliedMonto = currentPayment.metodo_pago === '01'
                                            ? Math.min(monto, remainingBefore)
                                            : monto;
                                        if (currentPayment.metodo_pago === '01') {
                                            setEntregado(monto.toFixed(2));
                                        }

                                        const method = paymentMethods.find(m => m.code === currentPayment.metodo_pago) || { description: 'Pago' };
                                        setPayments([...payments, { ...currentPayment, monto: appliedMonto.toFixed(2), methodName: method.description }]);
                                        
                                        // Auto-sugerir restante
                                        const newTotalPaid = alreadyPaid + appliedMonto;
                                        const remaining = Math.max(0, totals.total - newTotalPaid);
                                        setCurrentPayment({ metodo_pago: '01', monto: remaining > 0.009 ? remaining.toFixed(2) : '', referencia: '', num_cheque: '', last_digits: '' });
                                        toast.success('Abono registrado');
                                    }}
                                    className="w-full py-2.5 bg-slate-900 text-white rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-black active:scale-95 transition-all shadow-md"
                                >
                                    Agregar Abono
                                </button>
                            </div>

                            {/* Listado de Abonos */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between px-2">
                                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                        {condicionPago === '2' ? 'Primas / Abonos Iniciales' : 'Registro de Abonos'}
                                    </span>
                                </div>
                                {payments.map((p, idx) => (
                                    <div key={idx} className="flex items-center justify-between p-4 bg-white rounded-3xl border border-slate-100 shadow-sm group hover:border-indigo-200 transition-all">
                                        <div className="flex items-center gap-4">
                                            <div className="p-3 bg-indigo-50 rounded-2xl text-indigo-600 group-hover:scale-110 transition-transform">
                                                {p.metodo_pago === '01' ? <Banknote size={20} /> : <CreditCard size={20} />}
                                            </div>
                                            <div>
                                                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{p.methodName}</div>
                                                <div className="text-sm font-black text-slate-900">
                                                    {p.referencia ? `Ref: ${p.referencia}` : (p.num_cheque ? `Cheque: ${p.num_cheque}` : 'Sín Referencia')}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 sm:gap-6">
                                            <span className="text-xl font-black text-slate-900 tracking-tight"><Money value={p.monto} /></span>
                                            <button onClick={() => setPayments(payments.filter((_, i) => i !== idx))} className="p-2 text-rose-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"><Trash2 size={20} /></button>
                                        </div>
                                    </div>
                                ))}
                                {payments.length === 0 && (
                                    <div className="flex flex-col items-center justify-center py-8 text-slate-300 gap-3 border-2 border-dashed border-slate-100 rounded-[2.5rem]">
                                        <Calculator size={40} className="opacity-20" />
                                        <span className="font-bold uppercase text-[10px] tracking-[0.2em] italic">Esperando abonos...</span>
                                    </div>
                                )}
                            </div>

                            <div className="space-y-3 py-2">
                                <button 
                                    onClick={handleProcessSale}
                                    disabled={processSale.isPending || (tipoDte !== '04' && tipoDte !== '05' && tipoDte !== '07' && condicionPago === '1' && payments.reduce((acc, p) => acc + parseFloat(p.monto || 0), 0) < (totals.total - 0.01))}
                                    className={`w-full text-white py-5 rounded-[2.5rem] font-black uppercase text-sm tracking-[0.2em] shadow-2xl transition-all active:scale-95 flex items-center justify-center gap-3 ${
                                        processSale.isPending 
                                            ? 'bg-indigo-700 cursor-wait shadow-indigo-500/30' 
                                            : 'bg-indigo-600 hover:bg-indigo-700 disabled:opacity-30 disabled:grayscale disabled:cursor-not-allowed'
                                    }`}
                                >
                                    {processSale.isPending ? (
                                        <>
                                            <Loader2 size={20} className="animate-spin text-white" />
                                            <span>{activeContingency ? 'Emitiendo DTE en Contingencia...' : 'Transmitiendo DTE a Hacienda...'}</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>{activeContingency ? 'Emitir en Contingencia' : 'Finalizar y Facturar'}</span>
                                            <span className="px-2 py-0.5 bg-white/20 hover:bg-white/30 rounded-lg text-xs font-mono font-bold tracking-normal border border-white/30">
                                                F10
                                            </span>
                                            {activeContingency ? (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-400 text-amber-950 uppercase tracking-tight shadow-xs">
                                                    <AlertTriangle size={11} /> Contingencia
                                                </span>
                                            ) : (
                                                <ChevronRight size={20} />
                                            )}
                                        </>
                                    )}
                                </button>
                                <p className="text-center text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                                    {activeContingency ? (
                                        <span className="text-amber-600 font-black inline-flex items-center gap-1">
                                            <AlertTriangle size={11} /> El DTE se emitirá localmente en contingencia y se enviará a @HaciendaSV al reanudar conexión
                                        </span>
                                    ) : (
                                        'Al confirmar, el documento será enviado a @HaciendaSV'
                                    )}
                                </p>
                                <button 
                                    type="button"
                                    onClick={handleCancelSale}
                                    className="w-full text-rose-600 hover:text-rose-700 hover:bg-rose-50 py-2 rounded-2xl font-black uppercase text-[11px] transition-all flex items-center justify-center gap-1.5 border border-dashed border-rose-200 active:scale-95"
                                >
                                    <RotateCcw size={14} />
                                    <span>Cancelar Facturación y Reiniciar</span>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modals */}
            {/* Modal de Catálogo de Productos (F3) */}
            <PosProductCatalogModal
                isOpen={isProductModalOpen}
                onClose={() => setIsProductModalOpen(false)}
                productSearch={productSearch}
                setProductSearch={setProductSearch}
                selectedCategoryFilter={selectedCategoryFilter}
                setSelectedCategoryFilter={setSelectedCategoryFilter}
                setModalPage={setModalPage}
                categoriesList={categoriesList}
                combos={combos}
                productViewMode={productViewMode}
                setProductViewMode={setProductViewMode}
                isLoadingModalProducts={isLoadingModalProducts}
                isFetchingModalProducts={isFetchingModalProducts}
                debouncedProductSearch={debouncedProductSearch}
                onFlushSearch={handleFlushProductSearch}
                modalProductsData={modalProductsData}
                filteredCombos={filteredCombos}
                filteredProducts={filteredProducts}
                addToCart={addToCart}
                getCustomerAgreedPrice={getCustomerAgreedPrice}
                modalPage={modalPage}
            />

            {/* Modal Visual Comida a la Vista (F4 / Alt+M) */}
            <PosComidaVistaModal
                isOpen={isComidaVistaModalOpen}
                onClose={() => setIsComidaVistaModalOpen(false)}
                branchId={sellerSession?.branch_id || user?.branch_id}
                posId={sellerSession?.pos_id}
                onAddItems={handleAddComidaVistaItems}
                getCustomerAgreedPrice={getCustomerAgreedPrice}
            />

            {/* Modal de Búsqueda Avanzada de Clientes */}
            <PosCustomerSearchModal
                isOpen={isCustomerSearchOpen}
                onClose={() => setIsCustomerSearchOpen(false)}
                customerName={customerName}
                setCustomerName={setCustomerName}
                customerNit={customerNit}
                setCustomerNit={setCustomerNit}
                customerNrc={customerNrc}
                setCustomerNrc={setCustomerNrc}
                handleCustomerSelect={handleCustomerSelect}
                isLoadingCustomerSearch={isLoadingCustomerSearch}
                customerSearchData={customerSearchData}
                customerSearchPage={customerSearchPage}
                setCustomerSearchPage={setCustomerSearchPage}
                personTypes={personTypes}
            />

            {/* Modal de Referencias Documentales DTE (F9) */}
            <PosLinkedDocModal
                isOpen={isLinkedDocModalOpen}
                onClose={() => setIsLinkedDocModalOpen(false)}
                tipoDte={tipoDte}
                customerId={customerId}
                linkedDocs={linkedDocs}
                setLinkedDocs={setLinkedDocs}
                setReferencingSale={setReferencingSale}
                setCart={setCart}
                setGeneralDiscount={setGeneralDiscount}
                setGeneralDiscountPercentage={setGeneralDiscountPercentage}
            />

            {/* Modal de Notas de Remisión Pendientes (Facturar DTE-04) */}
            <PosRemisionesModal
                isOpen={isRemisionesModalOpen}
                onClose={() => setIsRemisionesModalOpen(false)}
                currentCustomerId={customerId}
                onLoadRemisiones={handleLoadRemisiones}
            />

            {/* Modal de Autenticación Logística */}
            <PosSupervisorAuthModal
                isOpen={isAuthModalOpen}
                onSubmit={handleSellerAuth}
                tipoDte={tipoDte}
                setTipoDte={handleTipoDteChange}
                authPassword={authPassword}
                setAuthPassword={setAuthPassword}
                onExit={() => navigate('/dashboard')}
            />

            {/* Modal de Gestión de Clientes */}
            <PosCustomerModal
                isOpen={isCustomerModalOpen}
                onClose={() => setIsCustomerModalOpen(false)}
                editingCustomer={editingCustomer}
                handleCustomerSubmit={handleCustomerSubmit}
                condicionFiscal={condicionFiscal}
                setCondicionFiscal={setCondicionFiscal}
                nrcValue={nrcValue}
                setNrcValue={setNrcValue}
                docType={docType}
                setDocType={setDocType}
                docNumberValue={docNumberValue}
                setDocNumberValue={setDocNumberValue}
                formatDocumentNumber={formatDocumentNumber}
                formatNRC={formatNRC}
                isCustomerForeign={isCustomerForeign}
                selectedPais={selectedPais}
                setSelectedPais={setSelectedPais}
                countries={countries}
                activities={activities}
                selectedActivity={selectedActivity}
                setSelectedActivity={setSelectedActivity}
                selectedDept={selectedDept}
                setSelectedDept={setSelectedDept}
                selectedMun={selectedMun}
                setSelectedMun={setSelectedMun}
                selectedDistrito={selectedDistrito}
                setSelectedDistrito={setSelectedDistrito}
                departments={departments}
                distritos={distritos}
                municipalities={municipalities}
            />

            {/* Modal de Ingreso de Combustible */}
            <PosFuelEntryModal
                isOpen={isFuelModalOpen}
                onClose={() => {
                    setIsFuelModalOpen(false);
                    setTimeout(() => barcodeInputRef.current?.focus(), 100);
                }}
                fuelProd={fuelProd}
                getCustomerDiscount={getCustomerDiscount}
                calculateDiscountedPrice={calculateDiscountedPrice}
                fuelAmount={fuelAmount}
                setFuelAmount={setFuelAmount}
                fuelQty={fuelQty}
                setFuelQty={setFuelQty}
                handleAddFuelToCart={handleAddFuelToCart}
            />

            {/* Modal de Éxito de Venta */}
            <PosSuccessModal
                isOpen={isSuccessModalOpen}
                saleResult={saleResult}
                onPrintTicket={handlePrintTicket}
                onNewSale={handleCloseSuccess}
            />

            {/* Modal de Configuración de Impresora Local e Impresión de Prueba */}
            <PosPrinterConfigModal
                open={isPrinterConfigModalOpen}
                onClose={() => setIsPrinterConfigModalOpen(false)}
                onSaved={() => {
                    refreshPrintAgentStatus();
                    setLocalAutoPrint(getLocalAutoPrintPref());
                }}
            />

            {/* Modal de Selección de Lotes Ovoproductos y Huevo en Cáscara (Alt + Shift + L) */}
            <PosLotSelectionModal
                isOpen={isLotModalOpen && hasEggLots}
                onClose={() => { setIsLotModalOpen(false); setLotWarningTarget(null); }}
                lotSearch={lotSearch}
                setLotSearch={setLotSearch}
                showAllLots={showAllLots}
                setShowAllLots={setShowAllLots}
                isLoadingLots={isLoadingLots}
                availableLots={availableLots}
                handleSelectLot={handleSelectLot}
                lotWarningTarget={lotWarningTarget}
                setLotWarningTarget={setLotWarningTarget}
                executeAddLot={executeAddLot}
                shellEggLots={companyShellEggLots}
                isLoadingShellLots={isLoadingShellLots}
                onSelectShellEgg={handleSelectShellEgg}
            />

            {/* Modal de Descuento por Ítem */}
            {selectedDiscountItem && (
                <ItemDiscountDialog
                    item={selectedDiscountItem}
                    onClose={() => setSelectedDiscountItem(null)}
                    onApply={handleApplyItemDiscount}
                    onRemove={handleRemoveItemDiscount}
                    branchPercentages={branchPercentages}
                    maxDiscountAmount={maxDiscountAmount}
                    maxDiscountPercentage={maxDiscountPercentage}
                    currentCartTotalDiscounts={totals.totalItemDiscounts}
                    currentGeneralDiscount={generalDiscount}
                />
            )}

            {/* Modal de Descuento General */}
            {isGeneralDiscountModalOpen && (
                <GeneralDiscountDialog
                    isOpen={isGeneralDiscountModalOpen}
                    onClose={() => setIsGeneralDiscountModalOpen(false)}
                    currentDiscount={generalDiscount}
                    currentDiscountPercentage={generalDiscountPercentage}
                    onApply={handleApplyGeneralDiscount}
                    onRemove={handleRemoveGeneralDiscount}
                    gravadoBruto={totals.gravadoBruto}
                    branchPercentages={branchPercentages}
                    maxDiscountAmount={maxDiscountAmount}
                    maxDiscountPercentage={maxDiscountPercentage}
                    currentCartTotalDiscounts={totals.totalItemDiscounts}
                />
            )}

            {/* Overlay de Procesamiento y Transmisión de DTE a Hacienda */}
            <DteTransmittingOverlay 
                isVisible={processSale.isPending} 
                isContingency={Boolean(activeContingency)}
            />
        </div>
    );
};

export default SalesTerminal;
