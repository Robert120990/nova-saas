/**
 * Validates sale line items before persisting or emitting a DTE.
 * Prevents zero-price fuel charges, negative taxable/exempt amounts,
 * and fuel lines whose subtotal does not cover FOVIAL/COTRANS taxes,
 * while preserving legitimate $0.00 non-fuel promotional or descriptive items.
 */

function parseFuelTaxSummary(rawTributos) {
    let list = rawTributos;
    if (typeof list === 'string') {
        try {
            list = JSON.parse(list);
        } catch {
            list = [];
        }
    }
    if (!Array.isArray(list)) {
        return { hasFuelTaxCode: false, hasNumericValue: false, fuelTaxSum: 0 };
    }

    let hasFuelTaxCode = false;
    let hasNumericValue = false;
    let fuelTaxSum = 0;

    for (const entry of list) {
        const code = typeof entry === 'object' && entry !== null ? entry.codigo : String(entry || '');
        if (code === 'D1' || code === 'C8') {
            hasFuelTaxCode = true;
            if (typeof entry === 'object' && entry !== null && entry.valor !== undefined && entry.valor !== null) {
                const numericVal = parseFloat(entry.valor);
                if (Number.isFinite(numericVal)) {
                    hasNumericValue = true;
                    fuelTaxSum += numericVal;
                }
            }
        }
    }

    return { hasFuelTaxCode, hasNumericValue, fuelTaxSum };
}

/**
 * Validates all items in a sale payload against DB product fuel flags and line math.
 * @param {object} connection MySQL transaction connection
 * @param {number} companyId Authenticated tenant company ID
 * @param {object} header Sale header payload
 * @param {Array<object>} items Sale line items payload
 * @returns {Promise<{ valid: boolean, message?: string }>}
 */
async function validateSaleItems(connection, companyId, header, items) {
    const dteType = String(header?.dte_type || header?.tipo_documento || '').trim();
    if (['04', '07'].includes(dteType)) {
        return { valid: true };
    }

    const itemList = Array.isArray(items) ? items : [];
    const productIds = [...new Set(
        itemList
            .map(it => parseInt(it?.product_id, 10))
            .filter(id => Number.isInteger(id) && id > 0)
    )];

    const productMap = new Map();
    if (productIds.length > 0) {
        const [productRows] = await connection.query(
            'SELECT id, tipo_combustible, nombre FROM products WHERE company_id = ? AND id IN (?)',
            [companyId, productIds]
        );
        for (const row of productRows) {
            productMap.set(Number(row.id), row);
        }
    }

    for (const item of itemList) {
        const prodId = parseInt(item?.product_id, 10);
        const prodRow = Number.isInteger(prodId) && prodId > 0 ? productMap.get(prodId) : null;
        const label = String(item?.descripcion || prodRow?.nombre || 'Ítem').trim() || 'Ítem';

        const qty = parseFloat(item?.cantidad);
        const unitPrice = parseFloat(item?.precio_unitario ?? item?.precio ?? 0);
        const disc = parseFloat(item?.monto_descuento ?? item?.descuento ?? 0) || 0;
        const ventaGravada = parseFloat(item?.venta_gravada ?? 0) || 0;
        const ventaExenta = parseFloat(item?.venta_exenta ?? 0) || 0;

        if (!Number.isFinite(qty) || qty <= 0) {
            return {
                valid: false,
                message: `La cantidad del ítem "${label}" debe ser mayor a 0.`
            };
        }

        if (!Number.isFinite(unitPrice) || unitPrice < 0) {
            return {
                valid: false,
                message: `El precio unitario de "${label}" no puede ser negativo.`
            };
        }

        if (ventaGravada < -0.001 || ventaExenta < -0.001) {
            return {
                valid: false,
                message: `El ítem "${label}" contiene un monto negativo inválido.`
            };
        }

        const { hasFuelTaxCode, hasNumericValue, fuelTaxSum } = parseFuelTaxSummary(item?.tributos);
        const isFuel = Boolean(prodRow && Number(prodRow.tipo_combustible) > 0) || hasFuelTaxCode;

        if (isFuel) {
            if (unitPrice <= 0) {
                return {
                    valid: false,
                    message: `El combustible "${label}" debe tener un precio unitario mayor a $0.00.`
                };
            }

            const isExento = Boolean(item?.exento || item?.tipoItem === 2 || item?.tipo_item === 2) ||
                (ventaExenta > 0 && ventaGravada === 0);
            if (!isExento && hasNumericValue && fuelTaxSum > 0) {
                const lineSubtotal = (unitPrice * qty) - disc;
                if (lineSubtotal <= (fuelTaxSum + 0.001)) {
                    return {
                        valid: false,
                        message: `El subtotal del combustible "${label}" debe ser mayor a los impuestos FOVIAL y COTRANS.`
                    };
                }
            }
        }
    }

    return { valid: true };
}

module.exports = {
    validateSaleItems
};
