export const PRESET_SIZES = [
    { id: '50x30', name: '50 × 30 mm', width: 50, height: 30, desc: 'Estándar Góndola / Retail' },
    { id: '50x25', name: '50 × 25 mm', width: 50, height: 25, desc: 'Joyería / Farmacia / Compacto' },
    { id: '40x30', name: '40 × 30 mm', width: 40, height: 30, desc: 'Frascos / Bolsas pequeñas' },
    { id: '30x20', name: '30 × 20 mm', width: 30, height: 20, desc: 'Mini / Accesorios' },
    { id: '60x40', name: '60 × 40 mm', width: 60, height: 40, desc: 'Mediano / Caja producto' },
    { id: '80x50', name: '80 × 50 mm', width: 80, height: 50, desc: 'Grande / Bulto / Trazabilidad' },
    { id: '100x50', name: '100 × 50 mm', width: 100, height: 50, desc: 'Almacén / Logística' },
    { id: 'custom', name: 'Personalizado', width: 50, height: 30, desc: 'Definir ancho y alto en mm' },
];

export const A4_DIMENSIONS = {
    portrait: { width: 210, height: 297, label: 'Vertical (210 × 297 mm)' },
    landscape: { width: 297, height: 210, label: 'Horizontal (297 × 210 mm)' },
};

export const CUT_GUIDE_OPTIONS = [
    { id: 'dashed', label: 'Líneas punteadas' },
    { id: 'corners', label: 'Marcas en esquinas' },
    { id: 'none', label: 'Sin guías' },
];

export const PX_PER_MM = 3.7795;

/**
 * Auto-detects barcode symbology from value and selected label template.
 */
export const detectBarcodeType = (code, templateFormat = 'professional') => {
    if (templateFormat === 'simple') return 'CODE128';
    const clean = String(code || '').trim();
    if (/^\d{13}$/.test(clean)) return 'EAN13';
    if (/^\d{8}$/.test(clean)) return 'EAN8';
    if (/^\d{12}$/.test(clean)) return 'UPC';
    return 'CODE128';
};

/**
 * Resolves the effective unit price string (2 decimals) for a product & branch.
 */
export const resolveProductPrice = (product, branchId) => {
    if (!product) return '0.00';
    const branchKey = branchId !== undefined && branchId !== null && branchId !== '' ? String(branchId) : '';
    const branchPrice = branchKey && product.branchPrices ? product.branchPrices[branchKey] : undefined;
    const raw = branchPrice ?? product.precio_unitario ?? product.costo ?? 0;
    const num = parseFloat(raw);
    return Number.isFinite(num) ? num.toFixed(2) : '0.00';
};

/**
 * Computes effective label dimensions in millimeters based on shape orientation.
 */
export const calculateEffectiveDimensions = (widthMm, heightMm, orientation) => {
    const w = Math.max(10, Number(widthMm) || 10);
    const h = Math.max(10, Number(heightMm) || 10);

    if (orientation === 'vertical' && w > h) {
        return { effectiveWidth: h, effectiveHeight: w };
    }
    if (orientation === 'horizontal' && h > w) {
        return { effectiveWidth: h, effectiveHeight: w };
    }
    return { effectiveWidth: w, effectiveHeight: h };
};

/**
 * Computes output page dimensions and rotation flag for Direct Thermal Print.
 */
export const calculateDirectPage = ({ effectiveWidth, effectiveHeight, directOrientation }) => {
    const dir = directOrientation === 'vertical' ? 'vertical' : 'horizontal';
    const rotated =
        (dir === 'vertical' && effectiveWidth > effectiveHeight) ||
        (dir === 'horizontal' && effectiveHeight > effectiveWidth);
    const pageW = rotated ? effectiveHeight : effectiveWidth;
    const pageH = rotated ? effectiveWidth : effectiveHeight;
    return {
        pageW,
        pageH,
        rotated,
        directOrientation: dir,
    };
};

/**
 * Computes grid geometry for arranging labels onto an A4 sheet in millimeters.
 */
export const calculateA4Grid = ({
    a4Orientation = 'portrait',
    effectiveWidth,
    effectiveHeight,
    marginMm = 6,
    gapMm = 2,
    centerGrid = true,
}) => {
    const dims = A4_DIMENSIONS[a4Orientation] || A4_DIMENSIONS.portrait;
    const pageWidthMm = dims.width;
    const pageHeightMm = dims.height;
    const safeMargin = Math.max(0, Number(marginMm) || 0);
    const safeGap = Math.max(0, Number(gapMm) || 0);
    const labelW = Math.max(10, Number(effectiveWidth) || 10);
    const labelH = Math.max(10, Number(effectiveHeight) || 10);

    const usableW = Math.max(1, pageWidthMm - safeMargin * 2);
    const usableH = Math.max(1, pageHeightMm - safeMargin * 2);

    const cols = Math.max(1, Math.floor((usableW + safeGap) / (labelW + safeGap)));
    const rows = Math.max(1, Math.floor((usableH + safeGap) / (labelH + safeGap)));
    const perPage = cols * rows;

    const gridWidthMm = cols * labelW + Math.max(0, cols - 1) * safeGap;
    const gridHeightMm = rows * labelH + Math.max(0, rows - 1) * safeGap;
    const startX = centerGrid ? Math.max(safeMargin, (pageWidthMm - gridWidthMm) / 2) : safeMargin;
    const startY = safeMargin;
    const overflows = labelW > usableW || labelH > usableH;

    return {
        a4Orientation: a4Orientation === 'landscape' ? 'landscape' : 'portrait',
        pageWidthMm,
        pageHeightMm,
        usableW,
        usableH,
        cols,
        rows,
        perPage,
        gridWidthMm,
        gridHeightMm,
        startX,
        startY,
        marginMm: safeMargin,
        gapMm: safeGap,
        overflows,
    };
};

/**
 * Escapes HTML special characters for safe string interpolation in print documents.
 */
export const escapeHtml = (str) => {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};
