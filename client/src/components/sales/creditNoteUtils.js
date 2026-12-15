import { isCompanyGranContribuyente, isCustomerGranContribuyente } from '../../utils/fiscalTaxHelper';
import { getTodayString } from '../../utils/dateUtils';

const round2 = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;

export const normalizeOpenShifts = (shiftsRes, branchId) => {
    const payload = shiftsRes?.data;
    const raw = Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : []);
    let rawList = raw;
    if (rawList.length === 0 && payload?.shift && payload.open !== false) {
        rawList = [payload.shift];
    }
    return rawList.filter((s) => s && s.id && (!branchId || Number(s.branch_id) === Number(branchId)));
};

const buildQtyUpdatedItems = (prev, idx, val, mode, isBlur = false) => prev.map((it, i) => {
    if (i !== idx) return it;
    const rawStr = String(val ?? it.cantidad ?? '').replace(/^-+/, '');
    if (!isBlur && rawStr === '') return { ...it, cantidad: '', descuento: 0 };
    const parsed = parseFloat(rawStr);
    if (!isBlur && isNaN(parsed)) return { ...it, cantidad: rawStr };
    const rawSafe = isNaN(parsed) ? 0 : Math.max(0, parsed);
    const safeQty = (!isBlur || mode === 'modify') ? rawSafe : Math.min(it.originalQty, rawSafe);
    const rawDisc = (mode === 'modify' && safeQty >= it.originalQty)
        ? round2((it.unitDiscount || 0) * it.originalQty)
        : round2((it.unitDiscount || 0) * safeQty);
    const numPrice = parseFloat(it.precio) || 0;
    return { ...it, cantidad: isBlur ? safeQty : rawStr, descuento: Math.min(rawDisc, round2(numPrice * safeQty)) };
});

const buildPriceUpdatedItems = (prev, idx, val, mode, isBlur = false) => prev.map((it, i) => {
    if (i !== idx) return it;
    const rawStr = String(val ?? it.precio ?? '').replace(/^-+/, '');
    if (!isBlur && rawStr === '') return { ...it, precio: '', descuento: 0 };
    const parsed = parseFloat(rawStr);
    if (!isBlur && isNaN(parsed)) return { ...it, precio: rawStr };
    const rawSafe = isNaN(parsed) ? 0 : Math.max(0, parsed);
    const safePrice = (!isBlur || mode === 'modify') ? rawSafe : Math.min(it.originalPrice, rawSafe);
    const qty = parseFloat(it.cantidad) || 0;
    const baseDisc = (mode === 'modify' && qty >= it.originalQty)
        ? round2((it.unitDiscount || 0) * it.originalQty)
        : round2((it.unitDiscount || 0) * qty);
    return { ...it, precio: isBlur ? safePrice : rawStr, descuento: Math.min(baseDisc, round2(safePrice * qty)) };
});

export function applyItemQtyInput(prev, idx, val, mode) {
    return buildQtyUpdatedItems(prev, idx, val, mode, false);
}

export function normalizeItemQtyBlur(prev, idx, mode) {
    return buildQtyUpdatedItems(prev, idx, undefined, mode, true);
}

export function applyItemPriceInput(prev, idx, val, mode) {
    return buildPriceUpdatedItems(prev, idx, val, mode, false);
}

export function normalizeItemPriceBlur(prev, idx, mode) {
    return buildPriceUpdatedItems(prev, idx, undefined, mode, true);
}

/**
 * Convierte los ítems de una venta original en líneas editables para Nota de Crédito (DTE-05),
 * replicando el prorrateo de descuento general y resolución de precio de PosLinkedDocModal.jsx.
 */
export function buildCreditNoteItemsFromSale(fullSale) {
    if (!fullSale) return [];
    const saleItems = Array.isArray(fullSale.items) ? fullSale.items : [];
    const origGenDiscount = parseFloat(fullSale.descuento_general) || 0;
    const refDoc = fullSale.codigo_generacion || fullSale.numero_control || String(fullSale.id || '');

    let totalGravBase = 0;
    const resolvedPrices = saleItems.map((item) => {
        const qty = parseFloat(item.cantidad) || 0;
        const rawPrice = parseFloat(item.precio_unitario) || 0;
        const disc = parseFloat(item.monto_descuento) || 0;
        const storedGross = (parseFloat(item.venta_gravada) || 0) + (parseFloat(item.venta_exenta) || 0) + disc;
        if (qty > 0 && storedGross > 0 && !(Number(item.tipo_combustible) > 0) && Math.abs((qty * rawPrice) - storedGross) > 0.01) {
            return Math.round((storedGross / qty) * 1e6) / 1e6;
        }
        return rawPrice;
    });

    const itemBases = saleItems.map((item, idx) => {
        const qty = parseFloat(item.cantidad) || 0;
        const price = resolvedPrices[idx];
        const disc = parseFloat(item.monto_descuento) || 0;
        const isExento = (parseFloat(item.venta_exenta) || 0) > 0;
        const lineBase = isExento ? 0 : Math.max(0, (qty * price) - disc);
        totalGravBase += lineBase;
        return lineBase;
    });

    let allocatedDisc = 0;
    const gravCount = itemBases.filter((b) => b > 0).length;
    let currentGravIndex = 0;

    return saleItems.map((item, idx) => {
        const qty = parseFloat(item.cantidad) || 0;
        const price = resolvedPrices[idx];
        const origItemDisc = parseFloat(item.monto_descuento) || 0;
        const lineBase = itemBases[idx];

        let prorratedGenDisc = 0;
        if (origGenDiscount > 0 && lineBase > 0) {
            currentGravIndex++;
            if (currentGravIndex === gravCount) {
                prorratedGenDisc = Math.max(0, round2(origGenDiscount - allocatedDisc));
            } else {
                const share = totalGravBase > 0 ? (lineBase / totalGravBase) : (1 / gravCount);
                prorratedGenDisc = round2(origGenDiscount * share);
                allocatedDisc += prorratedGenDisc;
            }
        }

        const totalItemDisc = round2(origItemDisc + prorratedGenDisc);
        const unitDisc = qty > 0 ? (totalItemDisc / qty) : 0;

        return {
            key: item.id || `nc-item-${idx}`,
            included: true,
            product_id: item.product_id || null,
            combo_id: item.combo_id || null,
            codigo: item.codigo || null,
            nombre: item.descripcion || 'Producto / Servicio',
            precio: price,
            originalPrice: price,
            cantidad: qty,
            originalQty: qty,
            descuento: totalItemDisc,
            unitDiscount: unitDisc,
            exento: (parseFloat(item.venta_exenta) || 0) > 0,
            tipo_combustible: Number(item.tipo_combustible) || 0,
            isManual: !item.product_id,
            referencedDoc: refDoc
        };
    });
}

/**
 * Calcula los totales tributarios para DTE-05 manteniendo paridad exacta con SalesTerminal.jsx.
 */
export function calculateCreditNoteTotals({
    items = [],
    customer = null,
    company = null,
    taxSettings = null,
    referencingSale = null,
    applyRetencion = false,
    applyPercepcion = false
}) {
    const activeItems = (Array.isArray(items) ? items : []).filter((it) => it.included);
    const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;
    const fovialRate = parseFloat(taxSettings?.fovial_rate || 0.20);
    const cotransRate = parseFloat(taxSettings?.cotrans_rate || 0.10);

    const isCustomerExento = Boolean(
        customer?.exento_iva === 1 ||
        customer?.exento_iva === true ||
        customer?.condicion_fiscal === 'exento IVA'
    );
    const appliesFovial = customer ? (customer.aplica_fovial !== 0 && customer.aplica_fovial !== false) : true;
    const appliesCotrans = customer ? (customer.aplica_cotrans !== 0 && customer.aplica_cotrans !== false) : true;

    let gravadoBruto = 0;
    let nonFuelGravadoBruto = 0;
    let exento = 0;
    let noSujeto = 0;
    let fovial = 0;
    let cotrans = 0;
    let totalDescuentos = 0;

    for (const item of activeItems) {
        const price = parseFloat(item.precio) || 0;
        const qty = parseFloat(item.cantidad) || 0;
        const rawGross = round2(price * qty);
        const disc = Math.min(Math.max(0, parseFloat(item.descuento) || 0), rawGross);
        totalDescuentos += disc;
        const subtotal = Math.max(0, (price * qty) - disc);
        const isItemExento = Boolean(item.exento || isCustomerExento);

        if (item.no_sujeto) {
            noSujeto += subtotal;
        } else if (isItemExento) {
            if (item.tipo_combustible > 0) {
                const itemFovial = (appliesFovial && subtotal > 0) ? round2(qty * fovialRate) : 0;
                const itemCotrans = (appliesCotrans && subtotal > 0) ? round2(qty * cotransRate) : 0;
                fovial += itemFovial;
                cotrans += itemCotrans;
                const baseConIva = Math.max(0, subtotal - itemFovial - itemCotrans);
                exento += round2(baseConIva / (1 + ivaRate));
            } else {
                exento += subtotal;
            }
        } else if (item.tipo_combustible > 0) {
            const itemFovial = (appliesFovial && subtotal > 0) ? round2(qty * fovialRate) : 0;
            const itemCotrans = (appliesCotrans && subtotal > 0) ? round2(qty * cotransRate) : 0;
            fovial += itemFovial;
            cotrans += itemCotrans;
            gravadoBruto += Math.max(0, subtotal - itemFovial - itemCotrans);
        } else {
            gravadoBruto += subtotal;
            nonFuelGravadoBruto += subtotal;
        }
    }

    const gravadoNeto = gravadoBruto / (1 + ivaRate);
    const nonFuelGravadoNeto = nonFuelGravadoBruto / (1 + ivaRate);
    const iva = gravadoNeto * ivaRate;
    const subtotalGeneral = gravadoNeto + iva + exento + noSujeto + fovial + cotrans;

    const nosAgenteRetencion = isCompanyGranContribuyente(company);
    const clienteGC = isCustomerGranContribuyente(customer);
    const retencionRate = (parseFloat(taxSettings?.retencion_rate || 1)) / 100;
    const percepcionRate = (parseFloat(taxSettings?.percepcion_rate || 1)) / 100;

    const origHadRetencion = parseFloat(referencingSale?.iva_retenido || 0) > 0;
    const origHadPercepcion = parseFloat(referencingSale?.iva_percibido || 0) > 0;

    const canApplyRetencion = (gravadoNeto >= 100 && !nosAgenteRetencion && clienteGC) || (origHadRetencion && gravadoNeto > 0);
    const canApplyPercepcion = (nonFuelGravadoNeto >= 100 && nosAgenteRetencion && !clienteGC) || (origHadPercepcion && nonFuelGravadoNeto > 0);

    const retencion = (applyRetencion && canApplyRetencion) ? gravadoNeto * retencionRate : 0;
    const percepcion = (applyPercepcion && canApplyPercepcion) ? nonFuelGravadoNeto * percepcionRate : 0;
    const total = subtotalGeneral - retencion + percepcion;

    return {
        gravadoBruto,
        gravadoNeto,
        exento,
        noSujeto,
        fovial,
        cotrans,
        iva,
        retencion,
        percepcion,
        canApplyRetencion,
        canApplyPercepcion,
        totalDescuentos,
        total
    };
}

export function sanitizeApendiceEntries(rawList = []) {
    if (!Array.isArray(rawList)) return [];
    return rawList
        .map((entry, idx) => {
            const valor = String(entry?.valor || '').trim().slice(0, 150);
            if (!valor) return null;
            const rawEtiqueta = String(entry?.etiqueta || entry?.campo || `Dato ${idx + 1}`).trim();
            const rawCampo = String(entry?.campo || rawEtiqueta || `Info${idx + 1}`).trim();
            const campo = (rawCampo.length >= 2 ? rawCampo : 'Info').slice(0, 25);
            const etiqueta = (rawEtiqueta.length >= 3 ? rawEtiqueta : 'Dato adicional').slice(0, 50);
            return { campo, etiqueta, valor };
        })
        .filter(Boolean)
        .slice(0, 10);
}

/**
 * Construye el payload exacto esperado por POST /api/sales para DTE-05 (NC) y DTE-06 (ND).
 */
export function buildCreditNotePayload({
    fullSale,
    items,
    totals,
    taxSettings,
    customer,
    shiftId,
    posId,
    condicionOperacion,
    observaciones,
    applyRetencion,
    returnToInventory = false,
    deductFromInventory = false,
    docType = '05',
    vehiclePlate = '',
    transporterName = '',
    apendice = []
}) {
    const effectiveType = docType === '06' ? '06' : '05';
    const cleanApendice = sanitizeApendiceEntries(apendice);
    const activeItems = items.filter((it) => it.included);
    const ivaRate = parseFloat(taxSettings?.iva_rate || 13) / 100;
    const fovialRate = parseFloat(taxSettings?.fovial_rate || 0.20);
    const cotransRate = parseFloat(taxSettings?.cotrans_rate || 0.10);

    const isCustomerExento = Boolean(
        customer?.exento_iva === 1 ||
        customer?.exento_iva === true ||
        customer?.condicion_fiscal === 'exento IVA'
    );
    const appliesFovial = customer ? (customer.aplica_fovial !== 0 && customer.aplica_fovial !== false) : true;
    const appliesCotrans = customer ? (customer.aplica_cotrans !== 0 && customer.aplica_cotrans !== false) : true;
    const refDoc = fullSale.codigo_generacion || fullSale.numero_control || String(fullSale.id);

    const emissionDate = fullSale.fecha_emision
        ? String(fullSale.fecha_emision).split('T')[0].split(' ')[0]
        : getTodayString();

    return {
        header: {
            customer_id: fullSale.customer_id || null,
            customer_branch_id: fullSale.customer_branch_id || null,
            customer_fleet_id: fullSale.customer_fleet_id || null,
            seller_id: fullSale.seller_id || null,
            pos_id: posId ?? fullSale.pos_id ?? null,
            shift_id: shiftId || null,
            branch_id: fullSale.branch_id || null,
            dte_type: effectiveType,
            tipo_documento: effectiveType,
            payment_condition: Number(condicionOperacion) || 1,
            condicion_operacion: Number(condicionOperacion) || 1,
            dias_credito: customer?.dias_credito || 15,
            total_iva: round2(totals.iva),
            total_retencion: round2(totals.retencion),
            total_percepcion: round2(totals.percepcion),
            retencion_manual_disabled: Boolean(totals.canApplyRetencion && !applyRetencion),
            total_nosujetas: round2(totals.noSujeto),
            total_exento: round2(totals.exento),
            total_gravado: round2(totals.gravadoNeto),
            descuento_general: 0,
            fovial: round2(totals.fovial),
            cotrans: round2(totals.cotrans),
            total_pagar: round2(totals.total),
            observaciones: observaciones?.trim() || null,
            vehicle_plate: vehiclePlate?.trim() || null,
            transporter_name: transporterName?.trim() || null,
            apendice: cleanApendice.length > 0 ? cleanApendice : null,
            cliente_nombre: !fullSale.customer_id ? (fullSale.cliente_nombre || fullSale.customer_name || null) : null,
            return_to_inventory: effectiveType === '05' ? Boolean(returnToInventory) : false,
            deduct_from_inventory: effectiveType === '06' ? Boolean(deductFromInventory) : false
        },
        items: activeItems.map((item, idx) => {
            const qty = parseFloat(item.cantidad) || 0;
            const price = parseFloat(item.precio) || 0;
            const rawGross = round2(price * qty);
            const disc = Math.min(Math.max(0, parseFloat(item.descuento) || 0), rawGross);
            const isItemExento = Boolean(item.exento || isCustomerExento);
            const subtotal = Math.max(0, (price * qty) - disc);
            const itemFovial = (item.tipo_combustible > 0 && appliesFovial && subtotal > 0) ? round2(qty * fovialRate) : 0;
            const itemCotrans = (item.tipo_combustible > 0 && appliesCotrans && subtotal > 0) ? round2(qty * cotransRate) : 0;

            let itemVentaGravada = 0;
            let itemVentaExenta = 0;
            let itemPrecioUnitario = price;

            if (isItemExento) {
                if (item.tipo_combustible > 0) {
                    const baseSinFuel = Math.max(0, subtotal - itemFovial - itemCotrans);
                    itemVentaExenta = round2(baseSinFuel / (1 + ivaRate));
                    const unitFuelTaxes = qty > 0 ? (itemFovial + itemCotrans) / qty : 0;
                    itemPrecioUnitario = Math.round(((price - unitFuelTaxes) / (1 + ivaRate)) * 1e6) / 1e6;
                } else {
                    itemVentaExenta = subtotal;
                }
            } else if (!item.no_sujeto) {
                itemVentaGravada = Math.max(0, subtotal - itemFovial - itemCotrans);
            }

            const fuelTributos = [];
            if (item.tipo_combustible > 0) {
                if (appliesFovial && itemFovial > 0) fuelTributos.push({ codigo: 'D1', descripcion: 'FOVIAL', valor: itemFovial });
                if (appliesCotrans && itemCotrans > 0) fuelTributos.push({ codigo: 'C8', descripcion: 'COTRANS', valor: itemCotrans });
            }

            return {
                num_item: idx + 1,
                product_id: item.isManual || typeof item.product_id === 'string' ? null : (item.product_id || null),
                combo_id: item.combo_id || null,
                codigo: item.codigo || null,
                descripcion: item.nombre,
                cantidad: qty,
                precio_unitario: itemPrecioUnitario,
                monto_descuento: round2(disc),
                venta_gravada: round2(itemVentaGravada),
                venta_exenta: round2(itemVentaExenta),
                tributos: fuelTributos,
                exento: isItemExento,
                skip_inventory: Boolean(item.skip_inventory),
                referencedDoc: refDoc
            };
        }),
        payments: effectiveType === '06' && Number(condicionOperacion) === 1
            ? [{ codigo: '01', monto: round2(totals.total) }]
            : [],
        apendice: cleanApendice.length > 0 ? cleanApendice : null,
        linkedDocuments: [{
            doc_type: fullSale.tipo_documento || fullSale.dte_type || '03',
            doc_number: refDoc,
            control_number: fullSale.numero_control || null,
            emission_date: emissionDate,
            generation_type: fullSale.codigo_generacion ? 1 : 2,
            orig_iva_retenido: parseFloat(fullSale.iva_retenido || 0),
            orig_iva_percibido: parseFloat(fullSale.iva_percibido || 0)
        }]
    };
}

export function validateCreditNoteSelection({
    items,
    totals,
    taxSettings,
    customer,
    creditSummary,
    docType = '05',
    skipOriginalCaps = false
}) {
    const isDebit = docType === '06';
    const docName = isDebit ? 'Nota de Débito' : 'Nota de Crédito';
    const selected = (Array.isArray(items) ? items : []).filter((it) => it.included);
    if (selected.length === 0) return `Debe seleccionar al menos un ítem para la ${docName}.`;
    const fovialRate = parseFloat(taxSettings?.fovial_rate || 0.20);
    const cotransRate = parseFloat(taxSettings?.cotrans_rate || 0.10);
    const appliesFovial = customer?.aplica_fovial !== 0 && customer?.aplica_fovial !== false;
    const appliesCotrans = customer?.aplica_cotrans !== 0 && customer?.aplica_cotrans !== false;
    for (const it of selected) {
        const qty = parseFloat(it.cantidad) || 0;
        const price = parseFloat(it.precio) || 0;
        const disc = Math.min(Math.max(0, parseFloat(it.descuento) || 0), round2(price * qty));
        if (qty <= 0) return `La cantidad de "${it.nombre}" debe ser mayor a 0.`;
        if (!isDebit && !skipOriginalCaps && qty > it.originalQty + 0.0001) {
            return `La cantidad de "${it.nombre}" no puede superar ${it.originalQty}.`;
        }
        if (price < 0) return `El precio de "${it.nombre}" no puede ser negativo.`;
        if (!isDebit && !skipOriginalCaps && price > it.originalPrice + 0.0001) {
            return `El precio de "${it.nombre}" no puede superar el valor original.`;
        }
        if (it.tipo_combustible > 0) {
            const minTaxes = (appliesFovial ? round2(qty * fovialRate) : 0) + (appliesCotrans ? round2(qty * cotransRate) : 0);
            if (((price * qty) - disc) <= (minTaxes + 0.001)) return `El subtotal del combustible "${it.nombre}" debe superar FOVIAL + COTRANS.`;
        }
    }
    if (totals.total <= 0) return `El total de la ${docName} debe ser mayor a $0.00.`;
    if (!isDebit && creditSummary.origTotal > 0 && totals.total > (creditSummary.remaining + 0.02)) {
        return `El total excede el saldo acreditable disponible de $${creditSummary.remaining.toFixed(2)}.`;
    }
    return null;
}
