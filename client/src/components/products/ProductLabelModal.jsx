import { useState, useEffect, useRef, useMemo } from 'react';
import {
    Printer,
    Download,
    ZoomIn,
    ZoomOut,
    RotateCcw,
    Barcode as BarcodeIcon,
    Tag,
    Building2,
    DollarSign,
    Layers,
    Copy,
    Sliders,
    Eye,
    X,
    Sparkles,
    FileText,
    Store,
    LayoutTemplate,
    Calendar,
    Scissors,
    RotateCw,
    AlertTriangle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { formatDateDMY } from '../../utils/dateUtils';
import { MoneyInput } from '../ui/Money';
import LabelCardContent from './labels/LabelCardContent';
import LabelA4Preview from './labels/LabelA4Preview';
import LabelBatchBuilder from './labels/LabelBatchBuilder';
import {
    PRESET_SIZES,
    CUT_GUIDE_OPTIONS,
    PX_PER_MM,
    detectBarcodeType,
    resolveProductPrice,
    calculateEffectiveDimensions,
    calculateDirectPage,
    calculateA4Grid,
} from './labels/labelConstants';
import {
    printLabelsDirect,
    printLabelsA4,
    downloadLabelsPdf,
} from './labels/labelExportEngine';

const ProductLabelModal = ({
    isOpen,
    onClose,
    product,
    products = [],
    branches = [],
    onSelectProduct,
}) => {
    const { user } = useAuth();

    // Active tab in mobile view: 'settings' or 'preview'
    const [mobileTab, setMobileTab] = useState('settings');

    // Template selection: 'professional' | 'simple'
    const [templateFormat, setTemplateFormat] = useState('professional');

    // Print Mode & A4 / Direct Orientation settings
    const [printMode, setPrintMode] = useState('direct'); // 'direct' | 'a4'
    const [directOrientation, setDirectOrientation] = useState('horizontal'); // 'horizontal' | 'vertical'
    const [a4Orientation, setA4Orientation] = useState('portrait'); // 'portrait' | 'landscape'
    const [a4SourceMode, setA4SourceMode] = useState('single'); // 'single' | 'multi'
    const [a4MarginMm, setA4MarginMm] = useState(6);
    const [a4GapMm, setA4GapMm] = useState(2);
    const [a4CutGuides, setA4CutGuides] = useState('dashed'); // 'dashed' | 'corners' | 'none'
    const [batchItems, setBatchItems] = useState([]);
    const [a4PreviewView, setA4PreviewView] = useState('sheet'); // 'sheet' | 'single'
    const [a4PreviewPage, setA4PreviewPage] = useState(0);

    // Selected product & branch price
    const [currentProduct, setCurrentProduct] = useState(product || null);
    const [selectedBranchId, setSelectedBranchId] = useState('');
    const [customPrice, setCustomPrice] = useState('');

    // Label dimensions & shape orientation
    const [sizePreset, setSizePreset] = useState('50x30');
    const [widthMm, setWidthMm] = useState(50);
    const [heightMm, setHeightMm] = useState(30);
    const [orientation, setOrientation] = useState('horizontal'); // 'horizontal' | 'vertical'

    // Fields to print
    const [showCompany, setShowCompany] = useState(true);
    const [companyName, setCompanyName] = useState(user?.company_name || 'MI EMPRESA');

    const [showProductName, setShowProductName] = useState(true);
    const [productNameSize, setProductNameSize] = useState('sm');
    const [productNameBold, setProductNameBold] = useState(true);

    const [showInternalCode, setShowInternalCode] = useState(true);
    const [internalCodePrefix, setInternalCodePrefix] = useState('COD: ');

    const [showBarcode, setShowBarcode] = useState(true);
    const [barcodeType, setBarcodeType] = useState('CODE128');
    const [barcodeValue, setBarcodeValue] = useState('');
    const [showBarcodeText, setShowBarcodeText] = useState(true);

    const [showPrice, setShowPrice] = useState(true);
    const [pricePrefix, setPricePrefix] = useState('$');
    const [priceSize, setPriceSize] = useState('large');

    const [showCategory, setShowCategory] = useState(false);
    const [showUnit, setShowUnit] = useState(false);

    const [showCustomNote, setShowCustomNote] = useState(false);
    const [customNoteText, setCustomNoteText] = useState('IVA Incluido');

    const [showBorder, setShowBorder] = useState(false);
    const [textAlignment, setTextAlignment] = useState('center');

    // Simple template specific date field (DD/MM/YYYY via central dateUtils)
    const [showDate, setShowDate] = useState(true);
    const [labelDate, setLabelDate] = useState(() => formatDateDMY(new Date()));

    // Copies & Preview Zoom
    const [copies, setCopies] = useState(1);
    const [zoomLevel, setZoomLevel] = useState(120);
    const [isExporting, setIsExporting] = useState(false);

    // Refs for QR offscreen capture
    const qrContainerRef = useRef(null);

    // Sync product data whenever the modal opens or product changes
    useEffect(() => {
        if (!isOpen) {
            setBatchItems([]);
            setA4PreviewPage(0);
            return;
        }

        const activeProd = product || (products.length > 0 ? products[0] : null);
        if (activeProd) {
            setCurrentProduct(activeProd);
            if (activeProd.branches && activeProd.branches.length > 0) {
                const firstBranch = activeProd.branches[0];
                setSelectedBranchId(String(firstBranch));
                setCustomPrice(resolveProductPrice(activeProd, firstBranch));
            } else {
                setSelectedBranchId('');
                setCustomPrice(resolveProductPrice(activeProd, ''));
            }
            const code = activeProd.codigo_barra || activeProd.codigo || '';
            setBarcodeValue(code);
        }
    }, [isOpen, product, products]);

    // Auto-detect barcode symbology on template or product change
    useEffect(() => {
        if (!isOpen || !currentProduct) return;
        const code = currentProduct.codigo_barra || currentProduct.codigo || '';
        setBarcodeType(detectBarcodeType(code, templateFormat));
    }, [isOpen, templateFormat, currentProduct]);

    useEffect(() => {
        if (user?.company_name && !companyName) {
            setCompanyName(user.company_name);
        }
    }, [user, companyName]);

    // Handle preset size changes
    const handleSizePresetChange = (presetId) => {
        setSizePreset(presetId);
        const found = PRESET_SIZES.find((p) => p.id === presetId);
        if (found && presetId !== 'custom') {
            setWidthMm(found.width);
            setHeightMm(found.height);
        }
    };

    const handleShapeOrientationChange = (newOri) => {
        setOrientation(newOri);
        setDirectOrientation(newOri);
    };

    // Label shape dimensions
    const { effectiveWidth, effectiveHeight } = useMemo(
        () => calculateEffectiveDimensions(widthMm, heightMm, orientation),
        [widthMm, heightMm, orientation]
    );

    // Direct Print output page geometry (Horizontal vs Vertical)
    const directPage = useMemo(
        () => calculateDirectPage({ effectiveWidth, effectiveHeight, directOrientation }),
        [effectiveWidth, effectiveHeight, directOrientation]
    );

    // A4 grid layout geometry
    const a4Layout = useMemo(
        () =>
            calculateA4Grid({
                a4Orientation,
                effectiveWidth,
                effectiveHeight,
                marginMm: a4MarginMm,
                gapMm: a4GapMm,
                centerGrid: true,
            }),
        [a4Orientation, effectiveWidth, effectiveHeight, a4MarginMm, a4GapMm]
    );

    // Current active single-product label item
    const currentLabelItem = useMemo(
        () => ({
            productId: currentProduct?.id || 'current',
            nombre: currentProduct?.nombre || '',
            codigo: currentProduct?.codigo || '',
            category_name: currentProduct?.category_name || '',
            unidad_medida: currentProduct?.unidad_medida || '',
            barcodeValue: barcodeValue || currentProduct?.codigo || '',
            barcodeType,
            price: customPrice,
        }),
        [currentProduct, barcodeValue, barcodeType, customPrice]
    );

    // Switch to multi-code mode: auto-seed with current product if empty
    const handleSwitchA4SourceMode = (mode) => {
        setA4SourceMode(mode);
        if (mode === 'multi' && batchItems.length === 0 && currentProduct) {
            setBatchItems([
                {
                    uid: `seed_${Date.now()}`,
                    productId: currentProduct.id,
                    nombre: currentProduct.nombre || '',
                    codigo: currentProduct.codigo || '',
                    category_name: currentProduct.category_name || '',
                    unidad_medida: currentProduct.unidad_medida || '',
                    barcodeValue: barcodeValue || currentProduct.codigo_barra || currentProduct.codigo || '',
                    barcodeType,
                    price: customPrice || resolveProductPrice(currentProduct, selectedBranchId),
                    copies: Math.max(1, copies),
                    additional_barcodes: Array.isArray(currentProduct.additional_barcodes)
                        ? currentProduct.additional_barcodes
                        : [],
                },
            ]);
        }
    };

    // Expanded flat array of labels to print/preview
    const expandedLabels = useMemo(() => {
        if (printMode === 'a4' && a4SourceMode === 'multi') {
            const list = [];
            (Array.isArray(batchItems) ? batchItems : []).forEach((item) => {
                const count = Math.max(1, parseInt(item.copies, 10) || 1);
                for (let i = 0; i < count; i++) {
                    list.push(item);
                }
            });
            return list;
        }

        if (!currentProduct) return [];
        const count = Math.max(1, parseInt(copies, 10) || 1);
        return Array.from({ length: count }, () => currentLabelItem);
    }, [printMode, a4SourceMode, batchItems, currentProduct, copies, currentLabelItem]);

    const totalPages = useMemo(() => {
        if (printMode === 'direct') return expandedLabels.length;
        return Math.max(1, Math.ceil(expandedLabels.length / Math.max(1, a4Layout.perPage)));
    }, [printMode, expandedLabels.length, a4Layout.perPage]);

    // Clamp preview page when totalPages shrinks
    useEffect(() => {
        if (a4PreviewPage >= totalPages) {
            setA4PreviewPage(Math.max(0, totalPages - 1));
        }
    }, [a4PreviewPage, totalPages]);

    // Unique QR values needed for offscreen SVG serialization
    const uniqueQrValues = useMemo(() => {
        if (!showBarcode) return [];
        const vals = new Set();
        expandedLabels.forEach((item) => {
            if (item?.barcodeType === 'QR') {
                vals.add(String(item.barcodeValue || item.codigo || '0000'));
            }
        });
        return Array.from(vals);
    }, [expandedLabels, showBarcode]);

    // Shared style & visibility config
    const labelConfig = useMemo(
        () => ({
            templateFormat,
            effectiveWidth,
            effectiveHeight,
            showCompany,
            companyName,
            showProductName,
            productNameSize,
            productNameBold,
            showInternalCode,
            internalCodePrefix,
            showBarcode,
            showBarcodeText,
            showPrice,
            pricePrefix,
            priceSize,
            showCategory,
            showUnit,
            showCustomNote,
            customNoteText,
            showBorder,
            textAlignment,
            showDate,
            labelDate,
        }),
        [
            templateFormat,
            effectiveWidth,
            effectiveHeight,
            showCompany,
            companyName,
            showProductName,
            productNameSize,
            productNameBold,
            showInternalCode,
            internalCodePrefix,
            showBarcode,
            showBarcodeText,
            showPrice,
            pricePrefix,
            priceSize,
            showCategory,
            showUnit,
            showCustomNote,
            customNoteText,
            showBorder,
            textAlignment,
            showDate,
            labelDate,
        ]
    );

    if (!isOpen) return null;

    const collectQrSvgMap = () => {
        const map = {};
        if (!qrContainerRef.current) return map;
        const nodes = qrContainerRef.current.querySelectorAll('[data-qr-value]');
        nodes.forEach((node) => {
            const val = node.getAttribute('data-qr-value');
            const svgEl = node.querySelector('svg');
            if (val && svgEl) {
                map[val] = new XMLSerializer().serializeToString(svgEl);
            }
        });
        return map;
    };

    const handlePrint = async () => {
        if (expandedLabels.length === 0) {
            toast.error(
                printMode === 'a4' && a4SourceMode === 'multi'
                    ? 'Agregue al menos un código a la lista para imprimir'
                    : 'Seleccione un producto para imprimir'
            );
            return;
        }

        setIsExporting(true);
        try {
            const qrSvgMap = collectQrSvgMap();
            if (printMode === 'a4') {
                await printLabelsA4({
                    items: expandedLabels,
                    config: labelConfig,
                    a4Layout,
                    cutGuides: a4CutGuides,
                    qrSvgMap,
                });
            } else {
                await printLabelsDirect({
                    items: expandedLabels,
                    config: labelConfig,
                    directPage,
                    qrSvgMap,
                });
            }
        } catch (err) {
            console.error('Error al imprimir etiquetas:', err);
            toast.error('No se pudo abrir el cuadro de impresión');
        } finally {
            setIsExporting(false);
        }
    };

    const handleDownloadPdf = async () => {
        if (expandedLabels.length === 0) {
            toast.error(
                printMode === 'a4' && a4SourceMode === 'multi'
                    ? 'Agregue al menos un código a la lista para exportar'
                    : 'Seleccione un producto para exportar'
            );
            return;
        }

        setIsExporting(true);
        try {
            const qrSvgMap = collectQrSvgMap();
            const fileBase =
                printMode === 'a4' && a4SourceMode === 'multi'
                    ? 'lote_multiple'
                    : currentProduct?.nombre || 'etiqueta';

            const result = await downloadLabelsPdf({
                printMode,
                items: expandedLabels,
                config: labelConfig,
                directPage,
                a4Layout,
                cutGuides: a4CutGuides,
                qrSvgMap,
                fileNameBase: fileBase,
            });

            if (printMode === 'a4') {
                toast.success(
                    `PDF A4 generado con ${result.totalLabels} etiqueta(s) en ${result.totalPages} hoja(s)`
                );
            } else {
                toast.success(
                    `PDF generado (${templateFormat === 'simple' ? 'Simple Góndola' : 'Profesional'}) con ${result.totalLabels} etiqueta(s)`
                );
            }
        } catch (err) {
            console.error('Error al generar PDF de etiqueta:', err);
            toast.error('Error al generar archivo PDF');
        } finally {
            setIsExporting(false);
        }
    };

    const isMultiA4 = printMode === 'a4' && a4SourceMode === 'multi';
    const previewCardScale = zoomLevel / 100;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl h-[95vh] max-h-[920px] flex flex-col overflow-hidden border border-slate-100">
                {/* Modal Header */}
                <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-1.5 bg-indigo-50 border border-indigo-100 rounded-lg text-indigo-600 shrink-0">
                            <Tag size={16} />
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 tracking-tight truncate">
                            Impresión de Etiquetas
                        </h3>
                        <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            {printMode === 'a4' ? 'Hoja A4 • Recorte Manual' : 'Impresión Directa'}
                        </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {/* Mobile Tab Switcher */}
                        <div className="flex lg:hidden bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                            <button
                                type="button"
                                onClick={() => setMobileTab('settings')}
                                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                                    mobileTab === 'settings'
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                <Sliders size={12} />
                                Ajustes
                            </button>
                            <button
                                type="button"
                                onClick={() => setMobileTab('preview')}
                                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                                    mobileTab === 'preview'
                                        ? 'bg-indigo-600 text-white shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                <Eye size={12} />
                                Vista Previa
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Modal Body */}
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden bg-slate-50/50 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                    {/* LEFT COLUMN: Controls & Settings (7 cols) */}
                    <div
                        className={`lg:col-span-7 overflow-y-auto p-4 sm:p-6 space-y-5 ${
                            mobileTab !== 'settings' ? 'hidden lg:block' : 'block'
                        }`}
                    >
                        {/* 1. Template Format Selector */}
                        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <LayoutTemplate size={14} className="text-indigo-600" />
                                    1. Formato de Etiqueta
                                </h4>
                                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full uppercase tracking-tight">
                                    {templateFormat === 'professional'
                                        ? 'Profesional'
                                        : 'Simple (Góndola)'}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setTemplateFormat('professional')}
                                    className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between relative ${
                                        templateFormat === 'professional'
                                            ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-500/20 shadow-sm'
                                            : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1.5">
                                        <div className="flex items-center gap-2">
                                            <div
                                                className={`p-1.5 rounded-xl ${
                                                    templateFormat === 'professional'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                <Sparkles size={14} />
                                            </div>
                                            <span className="text-xs font-bold text-slate-900">
                                                Profesional
                                            </span>
                                        </div>
                                        {templateFormat === 'professional' && (
                                            <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 ring-2 ring-indigo-200" />
                                        )}
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 leading-tight">
                                        Diseño corporativo completo con empresa, SKU, código de
                                        barras/QR, categoría y precio.
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setTemplateFormat('simple');
                                        setShowBorder(true);
                                    }}
                                    className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between relative ${
                                        templateFormat === 'simple'
                                            ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-500/20 shadow-sm'
                                            : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1.5">
                                        <div className="flex items-center gap-2">
                                            <div
                                                className={`p-1.5 rounded-xl ${
                                                    templateFormat === 'simple'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                <Tag size={14} />
                                            </div>
                                            <span className="text-xs font-bold text-slate-900">
                                                Simple (Góndola)
                                            </span>
                                        </div>
                                        {templateFormat === 'simple' && (
                                            <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 ring-2 ring-indigo-200" />
                                        )}
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 leading-tight">
                                        Estilo supermercado/estantería: Nombre de producto, precio
                                        gigante, código de barras y fecha (DD/MM/YYYY).
                                    </p>
                                </button>
                            </div>
                        </div>

                        {/* 2. Print Mode & Paper Settings (Direct vs A4 Manual-Cut) */}
                        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Printer size={14} className="text-indigo-600" />
                                    2. Modo de Impresión y Papel
                                </h4>
                                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                                    {printMode === 'a4'
                                        ? `${a4Layout.cols}×${a4Layout.rows} = ${a4Layout.perPage}/hoja • ${totalPages} hoja(s)`
                                        : `Directa: ${directPage.pageW}×${directPage.pageH} mm`}
                                </span>
                            </div>

                            {/* Mode selector cards */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setPrintMode('direct')}
                                    className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                                        printMode === 'direct'
                                            ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-500/20 shadow-sm'
                                            : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1">
                                        <div className="flex items-center gap-2">
                                            <div
                                                className={`p-1.5 rounded-xl ${
                                                    printMode === 'direct'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                <Printer size={14} />
                                            </div>
                                            <span className="text-xs font-bold text-slate-900">
                                                Impresión Directa
                                            </span>
                                        </div>
                                        {printMode === 'direct' && (
                                            <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 ring-2 ring-indigo-200" />
                                        )}
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 leading-tight">
                                        Impresora térmica o de rollo (1 etiqueta por paso). Elija
                                        salida Horizontal o Vertical.
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setPrintMode('a4');
                                        setZoomLevel(100);
                                    }}
                                    className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                                        printMode === 'a4'
                                            ? 'border-indigo-600 bg-indigo-50/60 ring-2 ring-indigo-500/20 shadow-sm'
                                            : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-1">
                                        <div className="flex items-center gap-2">
                                            <div
                                                className={`p-1.5 rounded-xl ${
                                                    printMode === 'a4'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                <Scissors size={14} />
                                            </div>
                                            <span className="text-xs font-bold text-slate-900">
                                                Página A4 (Recorte Manual)
                                            </span>
                                        </div>
                                        {printMode === 'a4' && (
                                            <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 ring-2 ring-indigo-200" />
                                        )}
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 leading-tight">
                                        Agrupa múltiples códigos y etiquetas en hoja A4 con guías
                                        para recortar manualmente.
                                    </p>
                                </button>
                            </div>

                            {/* Direct Mode Output Orientation */}
                            {printMode === 'direct' && (
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                    <div>
                                        <span className="text-[11px] font-bold text-slate-700 uppercase block">
                                            Orientación en Impresión Directa
                                        </span>
                                        <span className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                            Salida: <strong>{directPage.pageW} × {directPage.pageH} mm</strong>
                                            {directPage.rotated && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 font-bold text-[9.5px]">
                                                    <RotateCw size={10} />
                                                    Rotada 90°
                                                </span>
                                            )}
                                        </span>
                                    </div>

                                    <div className="flex bg-white border border-slate-200 p-1 rounded-xl gap-1 self-start sm:self-auto">
                                        <button
                                            type="button"
                                            onClick={() => setDirectOrientation('horizontal')}
                                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                                directOrientation === 'horizontal'
                                                    ? 'bg-indigo-600 text-white shadow-sm'
                                                    : 'text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            Horizontal
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setDirectOrientation('vertical')}
                                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                                directOrientation === 'vertical'
                                                    ? 'bg-indigo-600 text-white shadow-sm'
                                                    : 'text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            Vertical
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* A4 Mode Options */}
                            {printMode === 'a4' && (
                                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {/* A4 Paper Orientation */}
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                Orientación Hoja A4
                                            </label>
                                            <div className="grid grid-cols-2 bg-white border border-slate-200 p-1 rounded-xl gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => setA4Orientation('portrait')}
                                                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                                                        a4Orientation === 'portrait'
                                                            ? 'bg-indigo-600 text-white shadow-sm'
                                                            : 'text-slate-600 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    Vertical (210×297)
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setA4Orientation('landscape')}
                                                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                                                        a4Orientation === 'landscape'
                                                            ? 'bg-indigo-600 text-white shadow-sm'
                                                            : 'text-slate-600 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    Horizontal (297×210)
                                                </button>
                                            </div>
                                        </div>

                                        {/* A4 Content Source */}
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                Contenido de la Hoja
                                            </label>
                                            <div className="grid grid-cols-2 bg-white border border-slate-200 p-1 rounded-xl gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSwitchA4SourceMode('single')}
                                                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                                                        a4SourceMode === 'single'
                                                            ? 'bg-indigo-600 text-white shadow-sm'
                                                            : 'text-slate-600 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    Mismo producto
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleSwitchA4SourceMode('multi')}
                                                    className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                                                        a4SourceMode === 'multi'
                                                            ? 'bg-indigo-600 text-white shadow-sm'
                                                            : 'text-slate-600 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    Múltiples códigos
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Cut Guides & Margins */}
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div>
                                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                Guías de Recorte
                                            </label>
                                            <select
                                                value={a4CutGuides}
                                                onChange={(e) => setA4CutGuides(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                            >
                                                {CUT_GUIDE_OPTIONS.map((opt) => (
                                                    <option key={opt.id} value={opt.id}>
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                Margen Hoja (mm)
                                            </label>
                                            <input
                                                type="number"
                                                min="3"
                                                max="25"
                                                value={a4MarginMm}
                                                onChange={(e) =>
                                                    setA4MarginMm(
                                                        Math.max(
                                                            3,
                                                            Math.min(25, Number(e.target.value) || 3)
                                                        )
                                                    )
                                                }
                                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                            />
                                        </div>

                                        <div>
                                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                Espacio Etiquetas (mm)
                                            </label>
                                            <input
                                                type="number"
                                                min="0"
                                                max="15"
                                                value={a4GapMm}
                                                onChange={(e) =>
                                                    setA4GapMm(
                                                        Math.max(
                                                            0,
                                                            Math.min(15, Number(e.target.value) || 0)
                                                        )
                                                    )
                                                }
                                                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                            />
                                        </div>
                                    </div>

                                    {/* Quick gap presets */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">
                                                Corte rápido:
                                            </span>
                                            {[
                                                { gap: 0, label: '0 mm Guillotina' },
                                                { gap: 2, label: '2 mm Tijera' },
                                                { gap: 4, label: '4 mm Amplio' },
                                            ].map((preset) => (
                                                <button
                                                    key={preset.gap}
                                                    type="button"
                                                    onClick={() => setA4GapMm(preset.gap)}
                                                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors ${
                                                        a4GapMm === preset.gap
                                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                                    }`}
                                                >
                                                    {preset.label}
                                                </button>
                                            ))}
                                        </div>

                                        <span className="text-[10.5px] font-bold text-slate-600">
                                            Capacidad: {a4Layout.cols} col × {a4Layout.rows} fil ={' '}
                                            <strong className="text-indigo-700">
                                                {a4Layout.perPage}
                                            </strong>{' '}
                                            por hoja
                                        </span>
                                    </div>

                                    {a4Layout.overflows && (
                                        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                                            <AlertTriangle size={14} className="shrink-0" />
                                            <span>
                                                La etiqueta ({effectiveWidth}×{effectiveHeight} mm)
                                                excede el área útil de la hoja A4. Reduzca el tamaño
                                                o cambie la orientación de la hoja.
                                            </span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* 3. Product Selection & Price OR Multi-Code Batch Builder */}
                        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Store size={14} className="text-indigo-600" />
                                    {isMultiA4
                                        ? '3. Múltiples Códigos y Productos (Hoja A4)'
                                        : '3. Producto y Precio'}
                                </h4>
                                {!isMultiA4 && currentProduct && (
                                    <span className="text-[10px] font-mono font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                                        {currentProduct.codigo}
                                    </span>
                                )}
                            </div>

                            {isMultiA4 ? (
                                <div className="space-y-3">
                                    {/* Branch price selector for batch additions */}
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                                        <label className="text-[11px] font-bold text-slate-600 uppercase shrink-0">
                                            Sucursal por defecto al agregar:
                                        </label>
                                        <select
                                            value={selectedBranchId}
                                            onChange={(e) => setSelectedBranchId(e.target.value)}
                                            className="w-full sm:w-64 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        >
                                            <option value="">Precio Base / General</option>
                                            {branches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.nombre}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <LabelBatchBuilder
                                        batchItems={batchItems}
                                        onChangeBatchItems={setBatchItems}
                                        currentProduct={currentProduct}
                                        products={products}
                                        selectedBranchId={selectedBranchId}
                                        templateFormat={templateFormat}
                                        a4Layout={a4Layout}
                                    />
                                </div>
                            ) : (
                                <>
                                    {products.length > 1 && (
                                        <div>
                                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                                Seleccionar Producto
                                            </label>
                                            <select
                                                value={currentProduct?.id || ''}
                                                onChange={(e) => {
                                                    const p = products.find(
                                                        (prod) =>
                                                            String(prod.id) === e.target.value
                                                    );
                                                    if (p) {
                                                        setCurrentProduct(p);
                                                        if (onSelectProduct) onSelectProduct(p);
                                                    }
                                                }}
                                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                                            >
                                                {products.map((p) => (
                                                    <option key={p.id} value={p.id}>
                                                        {p.codigo} - {p.nombre}{' '}
                                                        {p.category_name
                                                            ? `(${p.category_name})`
                                                            : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                                Precio de Sucursal
                                            </label>
                                            <select
                                                value={selectedBranchId}
                                                onChange={(e) => {
                                                    const bId = e.target.value;
                                                    setSelectedBranchId(bId);
                                                    if (
                                                        bId &&
                                                        currentProduct?.branchPrices?.[bId] != null
                                                    ) {
                                                        setCustomPrice(
                                                            Number(
                                                                currentProduct.branchPrices[bId]
                                                            ).toFixed(2)
                                                        );
                                                    }
                                                }}
                                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                            >
                                                <option value="">Precio Base / General</option>
                                                {branches.map((b) => (
                                                    <option key={b.id} value={b.id}>
                                                        {b.nombre}{' '}
                                                        {currentProduct?.branchPrices?.[b.id] !=
                                                        null
                                                            ? `($${Number(
                                                                  currentProduct.branchPrices[b.id]
                                                              ).toFixed(2)})`
                                                            : ''}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div>
                                            <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                                                Monto a Imprimir ($)
                                            </label>
                                            <div className="relative">
                                                <DollarSign
                                                    size={14}
                                                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                                                />
                                                <MoneyInput
                                                    value={customPrice}
                                                    onChange={(e) => setCustomPrice(e.target.value)}
                                                    className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                    placeholder="0.00"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* 4. Size & Shape Orientation Selector */}
                        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Layers size={14} className="text-indigo-600" />
                                    4. Tamaño de Etiqueta
                                </h4>
                                <span className="text-[11px] font-black text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full">
                                    {effectiveWidth} × {effectiveHeight} mm
                                </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                {PRESET_SIZES.map((preset) => {
                                    const isSelected = sizePreset === preset.id;
                                    return (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => handleSizePresetChange(preset.id)}
                                            className={`p-2.5 rounded-xl border text-left transition-all relative overflow-hidden ${
                                                isSelected
                                                    ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                                                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 hover:bg-slate-50'
                                            }`}
                                        >
                                            <div className="text-xs font-bold text-slate-900">
                                                {preset.name}
                                            </div>
                                            <div className="text-[9px] text-slate-500 truncate mt-0.5">
                                                {preset.desc}
                                            </div>
                                            {isSelected && (
                                                <div className="absolute top-1 right-1 w-2 h-2 rounded-full bg-indigo-600" />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            {sizePreset === 'custom' && (
                                <div className="grid grid-cols-2 gap-3 p-3 bg-amber-50/60 rounded-xl border border-amber-200 animate-in fade-in">
                                    <div>
                                        <label className="text-[10px] font-bold text-amber-800 uppercase block mb-1">
                                            Ancho (mm)
                                        </label>
                                        <input
                                            type="number"
                                            min="15"
                                            max="200"
                                            value={widthMm}
                                            onChange={(e) =>
                                                setWidthMm(
                                                    Math.max(10, parseInt(e.target.value, 10) || 10)
                                                )
                                            }
                                            className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-bold text-slate-800"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-bold text-amber-800 uppercase block mb-1">
                                            Alto (mm)
                                        </label>
                                        <input
                                            type="number"
                                            min="10"
                                            max="200"
                                            value={heightMm}
                                            onChange={(e) =>
                                                setHeightMm(
                                                    Math.max(10, parseInt(e.target.value, 10) || 10)
                                                )
                                            }
                                            className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-bold text-slate-800"
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Label Design Orientation */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className="text-[11px] font-bold text-slate-500 uppercase">
                                    Orientación de Diseño
                                </span>
                                <div className="flex bg-slate-100 p-1 rounded-xl gap-1">
                                    <button
                                        type="button"
                                        onClick={() => handleShapeOrientationChange('horizontal')}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                            orientation === 'horizontal'
                                                ? 'bg-white shadow-sm text-indigo-600'
                                                : 'text-slate-600'
                                        }`}
                                    >
                                        Horizontal
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleShapeOrientationChange('vertical')}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                                            orientation === 'vertical'
                                                ? 'bg-white shadow-sm text-indigo-600'
                                                : 'text-slate-600'
                                        }`}
                                    >
                                        Vertical
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* 5. Options & Fields to Print */}
                        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                                    <Sliders size={14} className="text-indigo-600" />
                                    5. Opciones de Personalización
                                </h4>
                                <span className="text-[10px] text-slate-400 font-medium">
                                    Modo {templateFormat === 'simple' ? 'Simple' : 'Profesional'}
                                </span>
                            </div>

                            <div className="space-y-3 divide-y divide-slate-100">
                                {templateFormat === 'professional' && (
                                    <div className="pt-2 flex flex-col gap-2">
                                        <label className="flex items-center gap-2.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showCompany}
                                                onChange={(e) => setShowCompany(e.target.checked)}
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                                <Building2 size={13} className="text-slate-400" />
                                                Nombre de Empresa / Encabezado
                                            </span>
                                        </label>
                                        {showCompany && (
                                            <input
                                                type="text"
                                                value={companyName}
                                                onChange={(e) => setCompanyName(e.target.value)}
                                                placeholder="Nombre de su negocio"
                                                className="ml-6 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                            />
                                        )}
                                    </div>
                                )}

                                <div className="pt-3 flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="flex items-center gap-2.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showProductName}
                                                onChange={(e) =>
                                                    setShowProductName(e.target.checked)
                                                }
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                                <Store size={13} className="text-slate-400" />
                                                Nombre del Producto
                                            </span>
                                        </label>
                                        {showProductName && (
                                            <div className="flex items-center gap-2">
                                                <select
                                                    value={productNameSize}
                                                    onChange={(e) =>
                                                        setProductNameSize(e.target.value)
                                                    }
                                                    className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-semibold text-slate-700"
                                                >
                                                    <option value="xs">Texto Pequeño</option>
                                                    <option value="sm">Texto Normal</option>
                                                    <option value="base">Texto Grande</option>
                                                    <option value="lg">Texto Extra Grande</option>
                                                </select>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setProductNameBold(!productNameBold)
                                                    }
                                                    className={`px-2 py-0.5 rounded text-[11px] font-black border transition-all ${
                                                        productNameBold
                                                            ? 'bg-indigo-50 border-indigo-300 text-indigo-600'
                                                            : 'bg-slate-50 border-slate-200 text-slate-400'
                                                    }`}
                                                >
                                                    B
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {templateFormat === 'professional' && (
                                    <div className="pt-3 flex flex-col gap-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <label className="flex items-center gap-2.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={showInternalCode}
                                                    onChange={(e) =>
                                                        setShowInternalCode(e.target.checked)
                                                    }
                                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                                />
                                                <span className="text-xs font-bold text-slate-800">
                                                    Código Interno (SKU)
                                                </span>
                                            </label>
                                            {showInternalCode && (
                                                <input
                                                    type="text"
                                                    value={internalCodePrefix}
                                                    onChange={(e) =>
                                                        setInternalCodePrefix(e.target.value)
                                                    }
                                                    placeholder="Prefijo (ej: COD: )"
                                                    className="w-28 px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-medium"
                                                />
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Barcode / QR Option */}
                                <div className="pt-3 flex flex-col gap-2.5">
                                    <label className="flex items-center gap-2.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={showBarcode}
                                            onChange={(e) => setShowBarcode(e.target.checked)}
                                            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                        />
                                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                            <BarcodeIcon size={14} className="text-slate-400" />
                                            Código de Barras / Código QR
                                        </span>
                                    </label>

                                    {showBarcode && !isMultiA4 && (
                                        <div className="ml-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <div>
                                                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                    Formato
                                                </label>
                                                <select
                                                    value={barcodeType}
                                                    onChange={(e) => setBarcodeType(e.target.value)}
                                                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                                                >
                                                    <option value="CODE128">
                                                        Code 128 (Universal - Recomendado)
                                                    </option>
                                                    <option value="EAN13">
                                                        EAN-13 (13 dígitos)
                                                    </option>
                                                    <option value="EAN8">EAN-8 (8 dígitos)</option>
                                                    <option value="UPC">UPC-A (12 dígitos)</option>
                                                    <option value="QR">Código QR</option>
                                                </select>
                                            </div>

                                            <div>
                                                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                                                    Valor a Codificar
                                                </label>
                                                <input
                                                    type="text"
                                                    value={barcodeValue}
                                                    onChange={(e) =>
                                                        setBarcodeValue(e.target.value)
                                                    }
                                                    placeholder="Código de barras..."
                                                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900"
                                                />
                                            </div>

                                            {currentProduct?.additional_barcodes?.length > 0 && (
                                                <div className="sm:col-span-2 flex flex-wrap items-center gap-1.5 pt-1">
                                                    <span className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">
                                                        Usar código:
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setBarcodeValue(
                                                                currentProduct.codigo_barra ||
                                                                    currentProduct.codigo ||
                                                                    ''
                                                            )
                                                        }
                                                        className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                                                            barcodeValue ===
                                                            (currentProduct.codigo_barra ||
                                                                currentProduct.codigo)
                                                                ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold'
                                                                : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-600'
                                                        }`}
                                                    >
                                                        Principal (
                                                        {currentProduct.codigo_barra ||
                                                            currentProduct.codigo}
                                                        )
                                                    </button>
                                                    {currentProduct.additional_barcodes.map(
                                                        (b, idx) => {
                                                            const bCode =
                                                                typeof b === 'string'
                                                                    ? b
                                                                    : b.barcode;
                                                            const bDesc =
                                                                typeof b === 'object'
                                                                    ? b.description
                                                                    : null;
                                                            return (
                                                                <button
                                                                    key={idx}
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setBarcodeValue(bCode)
                                                                    }
                                                                    className={`text-[10px] font-mono px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                                                                        barcodeValue === bCode
                                                                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold'
                                                                            : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-600'
                                                                    }`}
                                                                >
                                                                    {bCode}{' '}
                                                                    {bDesc ? `(${bDesc})` : ''}
                                                                </button>
                                                            );
                                                        }
                                                    )}
                                                </div>
                                            )}

                                            {barcodeType !== 'QR' && (
                                                <div className="sm:col-span-2 flex items-center gap-2 pt-1">
                                                    <input
                                                        type="checkbox"
                                                        id="showBcText"
                                                        checked={showBarcodeText}
                                                        onChange={(e) =>
                                                            setShowBarcodeText(e.target.checked)
                                                        }
                                                        className="w-3.5 h-3.5 rounded text-indigo-600"
                                                    />
                                                    <label
                                                        htmlFor="showBcText"
                                                        className="text-[11px] font-medium text-slate-600 cursor-pointer"
                                                    >
                                                        Mostrar texto numérico{' '}
                                                        {templateFormat === 'simple'
                                                            ? 'entre las barras'
                                                            : 'debajo de las barras'}
                                                    </label>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {showBarcode && isMultiA4 && (
                                        <div className="ml-6 flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                id="showBcTextMulti"
                                                checked={showBarcodeText}
                                                onChange={(e) =>
                                                    setShowBarcodeText(e.target.checked)
                                                }
                                                className="w-3.5 h-3.5 rounded text-indigo-600"
                                            />
                                            <label
                                                htmlFor="showBcTextMulti"
                                                className="text-[11px] font-medium text-slate-600 cursor-pointer"
                                            >
                                                Mostrar texto numérico debajo de las barras
                                            </label>
                                        </div>
                                    )}
                                </div>

                                {/* Price Option */}
                                <div className="pt-3 flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <label className="flex items-center gap-2.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showPrice}
                                                onChange={(e) => setShowPrice(e.target.checked)}
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                                <DollarSign size={13} className="text-slate-400" />
                                                Precio de Venta
                                            </span>
                                        </label>

                                        {showPrice && (
                                            <div className="flex items-center gap-2">
                                                <select
                                                    value={pricePrefix}
                                                    onChange={(e) => setPricePrefix(e.target.value)}
                                                    className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-semibold text-slate-700"
                                                >
                                                    <option value="$">$ (Solo símbolo)</option>
                                                    <option value="PVP: $">PVP: $</option>
                                                    <option value="PRECIO: $">PRECIO: $</option>
                                                    <option value="OFERTA: $">OFERTA: $</option>
                                                    <option value="">Sin símbolo</option>
                                                </select>
                                                <select
                                                    value={priceSize}
                                                    onChange={(e) => setPriceSize(e.target.value)}
                                                    className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-semibold text-slate-700"
                                                >
                                                    <option value="normal">Normal</option>
                                                    <option value="large">Grande</option>
                                                    <option value="xlarge">Destacado XL</option>
                                                </select>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {templateFormat === 'simple' && (
                                    <div className="pt-3 flex flex-col gap-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <label className="flex items-center gap-2.5 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={showDate}
                                                    onChange={(e) => setShowDate(e.target.checked)}
                                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                                />
                                                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                                    <Calendar
                                                        size={13}
                                                        className="text-slate-400"
                                                    />
                                                    Fecha al Pie Derecho (DD/MM/YYYY)
                                                </span>
                                            </label>

                                            {showDate && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setLabelDate(formatDateDMY(new Date()))
                                                    }
                                                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md transition-colors"
                                                >
                                                    Fecha de Hoy
                                                </button>
                                            )}
                                        </div>

                                        {showDate && (
                                            <div className="ml-6 flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={labelDate}
                                                    onChange={(e) => setLabelDate(e.target.value)}
                                                    placeholder="DD/MM/YYYY"
                                                    className="w-44 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                                />
                                                <span className="text-[10px] text-slate-400 font-medium">
                                                    Formato: DD/MM/YYYY
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {templateFormat === 'professional' && (
                                    <div className="pt-3 flex flex-wrap gap-4">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showCategory}
                                                onChange={(e) => setShowCategory(e.target.checked)}
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-medium text-slate-700">
                                                Mostrar Categoría
                                            </span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showUnit}
                                                onChange={(e) => setShowUnit(e.target.checked)}
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-medium text-slate-700">
                                                Mostrar Unidad
                                            </span>
                                        </label>
                                    </div>
                                )}

                                {templateFormat === 'professional' && (
                                    <div className="pt-3 flex flex-col gap-2">
                                        <label className="flex items-center gap-2.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={showCustomNote}
                                                onChange={(e) =>
                                                    setShowCustomNote(e.target.checked)
                                                }
                                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                            />
                                            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                                <FileText size={13} className="text-slate-400" />
                                                Leyenda / Texto Adicional
                                            </span>
                                        </label>
                                        {showCustomNote && (
                                            <input
                                                type="text"
                                                value={customNoteText}
                                                onChange={(e) => setCustomNoteText(e.target.value)}
                                                placeholder="Ej: IVA Incluido / Hecho en El Salvador"
                                                className="ml-6 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                                            />
                                        )}
                                    </div>
                                )}

                                <div className="pt-3 flex flex-wrap items-center justify-between gap-2">
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={showBorder}
                                            onChange={(e) => setShowBorder(e.target.checked)}
                                            className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                        />
                                        <span className="text-xs font-medium text-slate-700">
                                            Borde exterior de corte
                                        </span>
                                    </label>

                                    {templateFormat === 'professional' && (
                                        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
                                            <button
                                                type="button"
                                                onClick={() => setTextAlignment('center')}
                                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                    textAlignment === 'center'
                                                        ? 'bg-white shadow-sm text-indigo-600'
                                                        : 'text-slate-500'
                                                }`}
                                            >
                                                Centrado
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setTextAlignment('left')}
                                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                                    textAlignment === 'left'
                                                        ? 'bg-white shadow-sm text-indigo-600'
                                                        : 'text-slate-500'
                                                }`}
                                            >
                                                Izquierda
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* RIGHT COLUMN: Live Preview & Action Buttons (5 cols) */}
                    <div
                        className={`lg:col-span-5 flex flex-col justify-between p-4 sm:p-6 bg-slate-100/70 overflow-y-auto ${
                            mobileTab !== 'preview' ? 'hidden lg:flex' : 'flex'
                        }`}
                    >
                        {/* Preview Top Bar */}
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                                        <Eye size={15} className="text-indigo-600" />
                                        Vista Previa
                                    </h4>
                                    <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                                        {templateFormat === 'simple' ? 'Simple' : 'Profesional'}
                                    </span>
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {/* Quick toggle inside Preview Header */}
                                    {printMode === 'direct' ? (
                                        <div className="flex bg-white border border-slate-200 p-0.5 rounded-xl shadow-sm">
                                            <button
                                                type="button"
                                                onClick={() => setDirectOrientation('horizontal')}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                                                    directOrientation === 'horizontal'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'text-slate-500 hover:text-slate-700'
                                                }`}
                                            >
                                                Horizontal
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setDirectOrientation('vertical')}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                                                    directOrientation === 'vertical'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'text-slate-500 hover:text-slate-700'
                                                }`}
                                            >
                                                Vertical
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="flex bg-white border border-slate-200 p-0.5 rounded-xl shadow-sm">
                                            <button
                                                type="button"
                                                onClick={() => setA4PreviewView('sheet')}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                                                    a4PreviewView === 'sheet'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'text-slate-500 hover:text-slate-700'
                                                }`}
                                            >
                                                Hoja A4
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setA4PreviewView('single')}
                                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all ${
                                                    a4PreviewView === 'single'
                                                        ? 'bg-indigo-600 text-white'
                                                        : 'text-slate-500 hover:text-slate-700'
                                                }`}
                                            >
                                                Etiqueta
                                            </button>
                                        </div>
                                    )}

                                    {/* Zoom Controls */}
                                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shadow-sm">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setZoomLevel((prev) => Math.max(60, prev - 20))
                                            }
                                            className="p-1 text-slate-500 hover:text-indigo-600"
                                            title="Reducir Zoom"
                                        >
                                            <ZoomOut size={13} />
                                        </button>
                                        <span className="text-[11px] font-mono font-bold text-slate-700 min-w-[38px] text-center">
                                            {zoomLevel}%
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setZoomLevel((prev) => Math.min(240, prev + 20))
                                            }
                                            className="p-1 text-slate-500 hover:text-indigo-600"
                                            title="Aumentar Zoom"
                                        >
                                            <ZoomIn size={13} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setZoomLevel(printMode === 'a4' ? 100 : 120)
                                            }
                                            className="p-1 text-slate-400 hover:text-slate-600"
                                            title="Restablecer"
                                        >
                                            <RotateCcw size={11} />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Canvas / Paper Simulation Box */}
                            <div className="flex flex-col items-center justify-center p-4 bg-slate-900/5 rounded-3xl border-2 border-dashed border-slate-300 min-h-[300px] overflow-auto">
                                {printMode === 'a4' && a4PreviewView === 'sheet' ? (
                                    <LabelA4Preview
                                        expandedLabels={expandedLabels}
                                        a4Layout={a4Layout}
                                        config={labelConfig}
                                        cutGuides={a4CutGuides}
                                        zoomLevel={zoomLevel}
                                        previewPage={a4PreviewPage}
                                        onPageChange={setA4PreviewPage}
                                    />
                                ) : (
                                    <div className="flex flex-col items-center gap-2.5">
                                        {printMode === 'direct' && directPage.rotated && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                                <RotateCw size={11} />
                                                Salida{' '}
                                                {directOrientation === 'vertical'
                                                    ? 'Vertical'
                                                    : 'Horizontal'}{' '}
                                                90° ({directPage.pageW}×{directPage.pageH} mm)
                                            </span>
                                        )}

                                        <div
                                            style={
                                                printMode === 'direct' && directPage.rotated
                                                    ? {
                                                          width: `${
                                                              directPage.pageW *
                                                              PX_PER_MM *
                                                              previewCardScale
                                                          }px`,
                                                          height: `${
                                                              directPage.pageH *
                                                              PX_PER_MM *
                                                              previewCardScale
                                                          }px`,
                                                      }
                                                    : {
                                                          width: `${
                                                              effectiveWidth *
                                                              PX_PER_MM *
                                                              previewCardScale
                                                          }px`,
                                                          height: `${
                                                              effectiveHeight *
                                                              PX_PER_MM *
                                                              previewCardScale
                                                          }px`,
                                                      }
                                            }
                                            className="flex items-center justify-center shrink-0"
                                        >
                                            <div
                                                style={{
                                                    transform:
                                                        printMode === 'direct' &&
                                                        directPage.rotated
                                                            ? `scale(${previewCardScale}) rotate(90deg)`
                                                            : `scale(${previewCardScale})`,
                                                    transformOrigin: 'center center',
                                                }}
                                            >
                                                <LabelCardContent
                                                    item={
                                                        isMultiA4 && expandedLabels.length > 0
                                                            ? expandedLabels[0]
                                                            : currentLabelItem
                                                    }
                                                    config={labelConfig}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Bottom Actions: Copies / Batch Summary, Print & Download Buttons */}
                        <div className="space-y-3 pt-4 border-t border-slate-200 shrink-0">
                            {isMultiA4 ? (
                                <div className="flex items-center justify-between bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
                                    <div className="flex items-center gap-2">
                                        <Layers size={16} className="text-indigo-600" />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">
                                                Lote Múltiple A4
                                            </span>
                                            <span className="text-[10px] text-slate-500">
                                                {(Array.isArray(batchItems) ? batchItems : []).length}{' '}
                                                código(s) • {expandedLabels.length} etiqueta(s)
                                            </span>
                                        </div>
                                    </div>
                                    <span className="text-xs font-black text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-xl">
                                        {totalPages} hoja(s) A4
                                    </span>
                                </div>
                            ) : (
                                <>
                                    {/* Copies selector */}
                                    <div className="flex items-center justify-between bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
                                        <div className="flex items-center gap-2">
                                            <Copy size={16} className="text-indigo-600" />
                                            <div>
                                                <span className="text-xs font-bold text-slate-800 block">
                                                    Número de Copias
                                                </span>
                                                <span className="text-[10px] text-slate-400">
                                                    {printMode === 'a4'
                                                        ? `Ocupará ${totalPages} hoja(s) A4 (${a4Layout.perPage}/hoja)`
                                                        : 'Cantidad de etiquetas a imprimir'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setCopies((prev) => Math.max(1, prev - 1))
                                                }
                                                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-sm active:scale-95 transition-all"
                                            >
                                                -
                                            </button>
                                            <input
                                                type="number"
                                                min="1"
                                                max="500"
                                                value={copies}
                                                onChange={(e) =>
                                                    setCopies(
                                                        Math.max(
                                                            1,
                                                            parseInt(e.target.value, 10) || 1
                                                        )
                                                    )
                                                }
                                                className="w-14 text-center py-1 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900 outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setCopies((prev) => Math.min(500, prev + 1))
                                                }
                                                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-sm active:scale-95 transition-all"
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>

                                    {/* Quick copy chips */}
                                    <div className="flex flex-wrap items-center gap-1.5 justify-end text-[10px] font-bold text-slate-500">
                                        <span>Rápido:</span>
                                        {printMode === 'a4' && (
                                            <button
                                                type="button"
                                                onClick={() => setCopies(a4Layout.perPage)}
                                                className={`px-2 py-0.5 rounded-lg border transition-all ${
                                                    copies === a4Layout.perPage
                                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                                }`}
                                            >
                                                1 Hoja ({a4Layout.perPage})
                                            </button>
                                        )}
                                        {[1, 5, 10, 20, 50].map((cnt) => (
                                            <button
                                                key={cnt}
                                                type="button"
                                                onClick={() => setCopies(cnt)}
                                                className={`px-2 py-0.5 rounded-lg border transition-all ${
                                                    copies === cnt
                                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                                }`}
                                            >
                                                {cnt}
                                            </button>
                                        ))}
                                    </div>
                                </>
                            )}

                            {/* Action Buttons */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                <button
                                    type="button"
                                    disabled={isExporting || expandedLabels.length === 0}
                                    onClick={handleDownloadPdf}
                                    className="py-3 px-4 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-2xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 disabled:pointer-events-none"
                                >
                                    <Download size={16} className="text-slate-600" />
                                    {printMode === 'a4'
                                        ? `Descargar PDF A4 (${totalPages})`
                                        : 'Descargar PDF'}
                                </button>

                                <button
                                    type="button"
                                    disabled={isExporting || expandedLabels.length === 0}
                                    onClick={handlePrint}
                                    className="py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-bold transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 disabled:pointer-events-none"
                                >
                                    <Printer size={16} />
                                    {printMode === 'a4'
                                        ? `Imprimir A4 (${expandedLabels.length})`
                                        : `Imprimir Etiquetas (${expandedLabels.length})`}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Offscreen QR SVG container for crisp QR capture across single/batch export */}
            {uniqueQrValues.length > 0 && (
                <div
                    ref={qrContainerRef}
                    aria-hidden="true"
                    className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
                >
                    {uniqueQrValues.map((val) => (
                        <div key={val} data-qr-value={val}>
                            <QRCodeSVG value={val} size={256} />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ProductLabelModal;
