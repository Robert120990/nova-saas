import { calculateCreditNoteTotals } from './creditNoteUtils';

const round2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;
const round4 = (v) => Math.round((parseFloat(v) || 0) * 10000) / 10000;
const round6 = (v) => Math.round((parseFloat(v) || 0) * 1000000) / 1000000;

const ZERO_TOTALS = {
    gravadoBruto: 0,
    gravadoNeto: 0,
    exento: 0,
    noSujeto: 0,
    fovial: 0,
    cotrans: 0,
    iva: 0,
    retencion: 0,
    percepcion: 0,
    canApplyRetencion: false,
    canApplyPercepcion: false,
    totalDescuentos: 0,
    total: 0
};

const computeOriginalItemAmounts = (item) => {
    const origQty = parseFloat(item.originalQty) || 0;
    const origPrice = parseFloat(item.originalPrice) || 0;
    const origGross = round2(origPrice * origQty);
    const origDisc = Math.min(Math.max(0, round2((item.unitDiscount || 0) * origQty)), origGross);
    const origNet = round2(Math.max(0, origGross - origDisc));
    return { origQty, origPrice, origGross, origDisc, origNet };
};

const computeNewItemAmounts = (item, origQty, origDisc) => {
    const rawQty = parseFloat(item.cantidad) || 0;
    if (!item.included || rawQty <= 0) {
        return { newQty: 0, newPrice: parseFloat(item.precio) || 0, newGross: 0, newDisc: 0, newNet: 0 };
    }
    const newPrice = Math.max(0, parseFloat(item.precio) || 0);
    const newGross = round2(newPrice * rawQty);
    const newDisc = rawQty >= origQty
        ? Math.min(origDisc, newGross)
        : Math.min(Math.max(0, round2((item.unitDiscount || 0) * rawQty)), newGross);
    const newNet = round2(Math.max(0, newGross - newDisc));
    return { newQty: rawQty, newPrice, newGross, newDisc, newNet };
};

const buildDeltaItem = (item, direction, meta, taxCtx) => {
    const { origQty, origPrice, origDisc, newQty, newPrice, newDisc, absDelta } = meta;
    const { ivaRate, fuelTaxPerGal } = taxCtx;
    const priceUnchanged = Math.abs(newPrice - origPrice) < 0.0001;
    const qtyUnchanged = Math.abs(newQty - origQty) < 0.0001;
    const isDecrease = direction === 'decrease';
    const qtyChangedInDirection = isDecrease ? newQty < origQty : newQty > origQty;
    const priceChangedInDirection = isDecrease ? newPrice < origPrice : newPrice > origPrice;
    const isFuel = Number(item.tipo_combustible) > 0;
    const isItemExento = Boolean(item.exento || taxCtx.isCustomerExento);

    if (priceUnchanged && qtyChangedInDirection) {
        const diffQty = round4(isDecrease ? (origQty - newQty) : (newQty - origQty));
        const diffDisc = isDecrease ? round2(Math.max(0, origDisc - newDisc)) : 0;
        return {
            ...item,
            included: true,
            cantidad: diffQty,
            precio: origPrice,
            descuento: Math.min(diffDisc, round2(origPrice * diffQty)),
            isQtyAdjustment: true,
            isPriceAdjustment: false,
            isCombinedAdjustment: false,
            skip_inventory: false
        };
    }

    if (qtyUnchanged && priceChangedInDirection && origQty > 0) {
        // En combustible exento, la diferencia en bruto inclusive debe expresarse neta de IVA antes de anular FOVIAL/COTRANS
        const adjustedTotalDelta = (isFuel && isItemExento) ? round2(absDelta / (1 + ivaRate)) : absDelta;
        const unitDelta = round6(adjustedTotalDelta / origQty);
        return {
            ...item,
            included: true,
            cantidad: origQty,
            precio: unitDelta,
            descuento: 0,
            tipo_combustible: 0, // En ajuste solo de precio, FOVIAL/COTRANS por galón no varían
            isQtyAdjustment: false,
            isPriceAdjustment: true,
            isCombinedAdjustment: false,
            skip_inventory: true
        };
    }

    // Cambio simultáneo de cantidad y precio en la misma dirección para combustible gravado:
    // conservar tipo_combustible y calcular precio diferencial por galón modificado si cubre FOVIAL+COTRANS
    if (isFuel && !isItemExento && qtyChangedInDirection) {
        const diffQty = round4(isDecrease ? (origQty - newQty) : (newQty - origQty));
        if (diffQty > 0 && absDelta > (diffQty * fuelTaxPerGal + 0.01)) {
            return {
                ...item,
                included: true,
                nombre: `${item.nombre} (Ajuste comb.)`,
                cantidad: diffQty,
                precio: round6(absDelta / diffQty),
                descuento: 0,
                isQtyAdjustment: true,
                isPriceAdjustment: false,
                isCombinedAdjustment: true,
                skip_inventory: false
            };
        }
    }

    const fallbackPrice = (isFuel && isItemExento) ? round2(absDelta / (1 + ivaRate)) : absDelta;
    return {
        ...item,
        included: true,
        nombre: `${item.nombre} (Ajuste monto)`,
        cantidad: 1,
        precio: fallbackPrice,
        descuento: 0,
        tipo_combustible: 0,
        isQtyAdjustment: false,
        isPriceAdjustment: false,
        isCombinedAdjustment: true,
        skip_inventory: true
    };
};

/**
 * Compara los ítems editados contra el documento original y detecta automáticamente
 * si la modificación corresponde a una Nota de Crédito (DTE-05, disminuye monto)
 * o a una Nota de Débito (DTE-06, aumenta monto), generando las líneas diferenciales exactas.
 */
export function computeModificationAdjustment({
    items = [],
    customer = null,
    company = null,
    taxSettings = null,
    referencingSale = null,
    applyRetencion = false,
    applyPercepcion = false
}) {
    const safeItems = Array.isArray(items) ? items : [];

    const originalItems = safeItems.map((item) => {
        const { origQty, origPrice, origDisc } = computeOriginalItemAmounts(item);
        return {
            ...item,
            included: true,
            cantidad: origQty,
            precio: origPrice,
            descuento: origDisc
        };
    });

    const origApplyRetencion = (parseFloat(referencingSale?.iva_retenido) || 0) > 0;
    const origApplyPercepcion = (parseFloat(referencingSale?.iva_percibido) || 0) > 0;

    const originalTotals = calculateCreditNoteTotals({
        items: originalItems,
        customer,
        company,
        taxSettings,
        referencingSale,
        applyRetencion: origApplyRetencion,
        applyPercepcion: origApplyPercepcion
    });

    const targetTotals = calculateCreditNoteTotals({
        items: safeItems,
        customer,
        company,
        taxSettings,
        referencingSale,
        applyRetencion,
        applyPercepcion
    });

    const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;
    const fovialRate = parseFloat(taxSettings?.fovial_rate || 0.20);
    const cotransRate = parseFloat(taxSettings?.cotrans_rate || 0.10);
    const appliesFovial = customer ? (customer.aplica_fovial !== 0 && customer.aplica_fovial !== false) : true;
    const appliesCotrans = customer ? (customer.aplica_cotrans !== 0 && customer.aplica_cotrans !== false) : true;
    const taxCtx = {
        ivaRate,
        fuelTaxPerGal: (appliesFovial ? fovialRate : 0) + (appliesCotrans ? cotransRate : 0),
        isCustomerExento: Boolean(
            customer?.exento_iva === 1 ||
            customer?.exento_iva === true ||
            customer?.condicion_fiscal === 'exento IVA'
        )
    };

    const itemDeltas = {};
    const decreases = [];
    const increases = [];

    for (const item of safeItems) {
        const { origQty, origPrice, origDisc, origNet } = computeOriginalItemAmounts(item);
        const { newQty, newPrice, newDisc, newNet } = computeNewItemAmounts(item, origQty, origDisc);
        const delta = round2(newNet - origNet);
        itemDeltas[item.key] = delta;

        if (Math.abs(delta) < 0.005) continue;

        const meta = { origQty, origPrice, origDisc, newQty, newPrice, newDisc, absDelta: round2(Math.abs(delta)) };
        if (delta < 0) {
            decreases.push(buildDeltaItem(item, 'decrease', meta, taxCtx));
        } else {
            increases.push(buildDeltaItem(item, 'increase', meta, taxCtx));
        }
    }

    const diffTotal = round2(targetTotals.total - originalTotals.total);

    if (decreases.length > 0 && increases.length > 0) {
        return {
            status: 'mixed',
            detectedType: null,
            hasMixedDirections: true,
            adjustmentItems: [],
            adjustmentTotals: { ...ZERO_TOTALS },
            originalTotals,
            targetTotals,
            diffTotal,
            itemDeltas,
            hasQtyChange: false
        };
    }

    if (decreases.length === 0 && increases.length === 0) {
        return {
            status: 'unchanged',
            detectedType: null,
            hasMixedDirections: false,
            adjustmentItems: [],
            adjustmentTotals: { ...ZERO_TOTALS },
            originalTotals,
            targetTotals,
            diffTotal: 0,
            itemDeltas,
            hasQtyChange: false
        };
    }

    const detectedType = decreases.length > 0 ? '05' : '06';
    const adjustmentItems = detectedType === '05' ? decreases : increases;

    const adjustmentTotals = calculateCreditNoteTotals({
        items: adjustmentItems,
        customer,
        company,
        taxSettings,
        referencingSale,
        applyRetencion,
        applyPercepcion
    });

    const alignedDiff = detectedType === '05'
        ? -round2(adjustmentTotals.total)
        : round2(adjustmentTotals.total);
    const displayTargetTotal = round2(Math.max(0, originalTotals.total + alignedDiff));

    return {
        status: detectedType === '05' ? 'credit_note' : 'debit_note',
        detectedType,
        hasMixedDirections: false,
        adjustmentItems,
        adjustmentTotals,
        originalTotals,
        targetTotals,
        displayTargetTotal,
        diffTotal: alignedDiff,
        itemDeltas,
        hasQtyChange: adjustmentItems.some((it) => it.isQtyAdjustment)
    };
}
