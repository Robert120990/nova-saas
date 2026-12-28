const {
    mailerService,
    pool,
    dteService,
    pdfService,
    aiService,
    path,
    fs,
    jwt,
    getEffectiveProductId,
    getLubricantCategoryIds,
    isLubricantProduct,
    excelService,
    notificationService,
    dteValidoExistsSql,
    dteLatestColSql,
    reportPdfHelper,
    validateDocumentNumber,
    isValidDocumentNumber,
    dteTypeNames,
    getDteTypeName,
    FALLBACK_ACTIVIDAD,
} = require('./salesUtils');
const eggReturnableService = require('../../services/eggReturnableService');
const { formatDeliveryDteJson } = require('../../utils/dteDeliveryHelper');
const salesCreditNoteLinkService = require('../../services/salesCreditNoteLink.service');
const { validateCcfAdjustmentEligibility } = require('../../utils/ccfAdjustmentPolicy');
const { resolveFeIdLimit, formatFeIdLimit } = require('../../utils/dteFeLimit');
const { calculateIvaRetention } = require('../../utils/fiscalTaxHelper');
const { validateSaleItems } = require('../../utils/saleItemValidator');
const { normalizeSalePayments } = require('../../utils/salesPayments.util');
const { buildHeaderSyncFieldsFromDteResumen } = require('../../services/sales/dteHeaderSync.service');
const {
    autoLinkSaleAfterCreate,
    unlinkSaleFromGasCreditos
} = require('../../services/gasCloseout/gasCreditoSaleLink.service');
const { buildDteResultSummary } = require('../../services/sales/dteResultSummary.helper');
const { recalculateShiftTotals, recalculateMultipleShifts } = require('../../services/shiftRecalc.service');
const {
    createWriteOffInTransaction,
    revertWriteOffsForSale,
    CARTONS_PER_BOX,
    UNITS_PER_CARTON,
    UNITS_PER_BOX
} = require('../../services/eggIndustrial/eggRawMaterialWriteOff.service');


// --- CREACIÓN, CONSULTA Y ANULACIÓN DE VENTAS ---
const createSale = async (req, res) => {
    // ... (rest of the code till items loop)
    const { 
        header, 
        items, 
        payments, 
        linkedDocuments 
    } = req.body;

    if (!header || !items || items.length === 0) {
        return res.status(400).json({ message: 'Datos de venta incompletos (cabecera o ítems faltantes)' });
    }

    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        // 0. Verificar configuración DTE de la empresa
        const [companies] = await connection.query(`
            SELECT c.*, cat.description as actividad_economica 
            FROM companies c
            LEFT JOIN cat_019_actividad_economica cat ON c.codigo_actividad = cat.code
            WHERE c.id = ?
        `, [req.company_id]);
        const company = companies[0];
        const feIdLimit = resolveFeIdLimit(company);

        let customerRow = null;
        if (header.customer_id) {
            const [custRows] = await connection.query(
                'SELECT id, nombre, nit, numero_documento, nrc, tipo_documento, condicion_fiscal, exento_iva, departamento, municipio, distrito, direccion FROM customers WHERE id = ? AND company_id = ?',
                [header.customer_id, req.company_id]
            );
            customerRow = custRows[0] || null;
        }

        let fleetRow = null;
        if (header.customer_fleet_id) {
            if (!header.customer_id) {
                await connection.rollback();
                return res.status(400).json({ message: 'Debe seleccionar un cliente para asignar una flota', success: false });
            }
            const [fleetRows] = await connection.query(
                'SELECT id, placa, motorista, activo FROM customer_fleets WHERE id = ? AND customer_id = ? AND company_id = ?',
                [header.customer_fleet_id, header.customer_id, req.company_id]
            );
            if (!fleetRows.length) {
                await connection.rollback();
                return res.status(400).json({ message: 'El vehículo de flota seleccionado no pertenece al cliente', success: false });
            }
            fleetRow = fleetRows[0];
        }

        // 0a. Limpieza silenciosa de documentos ficticios (ceros) en clientes para Facturas menores al límite de la empresa
        if (header.dte_type === '01' && customerRow && parseFloat(header.total_pagar || header.total || 0) < feIdLimit) {
            const rawDoc = customerRow.numero_documento || customerRow.nit;
            const cleanDoc = String(rawDoc || '').replace(/[-\s]/g, '');
            if (cleanDoc.length > 0 && !isValidDocumentNumber(cleanDoc, customerRow.tipo_documento)) {
                await connection.query(
                    'UPDATE customers SET numero_documento = NULL, nit = NULL WHERE id = ? AND company_id = ?',
                    [customerRow.id, req.company_id]
                );
                customerRow.numero_documento = null;
                customerRow.nit = null;
            }
        }

        // 0b. Validar dirección del cliente seleccionado antes de crear la venta (requisito DTE)
        if (company && company.dte_active && header.customer_id && header.dte_type !== '11') {
            const totalSale = parseFloat(header.total_pagar || header.total || 0);
            const isFacturaMinor = header.dte_type === '01' && totalSale < feIdLimit;

            if (!isFacturaMinor) {
                const addressError = await dteService.validateCustomerAddress(header.customer_id, header.customer_branch_id || null);
                if (addressError) {
                    await connection.rollback();
                    return res.status(400).json({ message: addressError, success: false });
                }
            }
        }

        // 0c. Validar NIT del cliente para Crédito Fiscal (requisito Hacienda)
        if (company && company.dte_active && header.dte_type === '03' && header.customer_id) {
            const rawNit = customerRow?.nit || customerRow?.numero_documento;
            const nitVal = validateDocumentNumber(rawNit, 'NIT');
            if (!nitVal.isValid) {
                await connection.rollback();
                return res.status(400).json({
                    message: `El cliente "${customerRow?.nombre || ''}" no tiene un NIT válido (${nitVal.error || 'requerido'}). Para emitir Crédito Fiscal (CCF) el cliente debe tener NIT registrado sin números ficticios.`,
                    success: false
                });
            }
            const cleanNrc = String(customerRow?.nrc || '').replace(/\D/g, '');
            if (!cleanNrc || /^0+$/.test(cleanNrc)) {
                await connection.rollback();
                return res.status(400).json({
                    message: `El cliente "${customerRow?.nombre || ''}" no tiene un NRC válido registrado.`,
                    success: false
                });
            }
        }

        // 0c2. Validar Factura (01) >= límite configurado por empresa o con documento
        if (company && company.dte_active && header.dte_type === '01') {
            const totalSale = parseFloat(header.total_pagar || header.total || 0);
            const rawDoc = customerRow?.numero_documento || customerRow?.nit;
            if (totalSale >= feIdLimit && !rawDoc) {
                await connection.rollback();
                return res.status(400).json({
                    message: `Facturas mayores o iguales a ${formatFeIdLimit(feIdLimit)} requieren DUI o NIT del cliente.`,
                    success: false
                });
            }
            if (rawDoc) {
                const docVal = validateDocumentNumber(rawDoc, customerRow?.tipo_documento);
                if (!docVal.isValid) {
                    await connection.rollback();
                    return res.status(400).json({
                        message: `Documento del cliente no válido: ${docVal.error}`,
                        success: false
                    });
                }
            }
        }

        // 0c3. Validar Nota de Crédito (05) y Nota de Débito (06): solo permiten referenciar CCF (03) o Comprobante de Retención (07)
        let origDocSummaryRef = null;
        const isCreditNote = header.dte_type === '05' || header.tipo_documento === '05';
        const isDebitNote = header.dte_type === '06' || header.tipo_documento === '06';
        if (isCreditNote || isDebitNote) {
            const docLabel = isDebitNote ? 'Nota de Débito (06)' : 'Nota de Crédito (05)';
            if (!linkedDocuments || linkedDocuments.length === 0) {
                await connection.rollback();
                return res.status(400).json({
                    message: `Debe vincular al menos un documento original para emitir una ${docLabel}.`,
                    success: false
                });
            }

            const [activeNcMap, activeNdMap] = await Promise.all([
                salesCreditNoteLinkService.getActiveCreditNotesMap(req.company_id),
                salesCreditNoteLinkService.getActiveDebitNotesMap(req.company_id)
            ]);

            const collectActiveNotes = (noteMap, keys) => {
                const seen = new Set();
                const collected = [];
                if (!noteMap || noteMap.size === 0) return collected;
                for (const key of keys) {
                    const bucket = noteMap.get(key) || [];
                    for (const note of bucket) {
                        if (!seen.has(note.id)) {
                            seen.add(note.id);
                            collected.push(note);
                        }
                    }
                }
                return collected;
            };

            for (const doc of linkedDocuments) {
                const rawType = String(doc.doc_type || doc.tipoDte || doc.tipoDocumento || '').trim();
                const rawNum = String(doc.doc_number || doc.numeroDocumento || '').trim().toUpperCase();

                if (!['03', '07'].includes(rawType) || rawNum.startsWith('DTE-01-')) {
                    await connection.rollback();
                    return res.status(400).json({
                        message: `Normativa MH: No se permite emitir una ${docLabel} referenciando una Factura de Consumidor Final (01). Solo aplican sobre Crédito Fiscal (03) o Comprobante de Retención (07). Para dejar sin efecto una Factura (01), utilice la opción de Invalidación / Anulación.`,
                        success: false
                    });
                }

                let origSale = null;
                if (rawNum) {
                    const [origRows] = await connection.query(
                        `SELECT h.id, h.tipo_documento, h.estado, h.total_pagar, h.numero_control, h.codigo_generacion,
                                h.fecha_emision, DATE_FORMAT(h.fecha_emision, '%Y-%m-%d') AS fecha_emision_ymd,
                                COALESCE(d_c.status, d_v.status) AS dte_status
                         FROM sales_headers h
                         LEFT JOIN dtes d_c ON d_c.codigo_generacion = h.codigo_generacion AND d_c.company_id = h.company_id
                         LEFT JOIN dtes d_v ON (h.codigo_generacion IS NULL OR h.codigo_generacion = '') AND d_v.venta_id = h.id AND d_v.company_id = h.company_id
                         WHERE h.company_id = ? AND (h.codigo_generacion = ? OR h.numero_control = ?) 
                         LIMIT 1`,
                        [req.company_id, rawNum, rawNum]
                    );
                    if (origRows.length > 0) {
                        origSale = origRows[0];
                        if (!['03', '07'].includes(String(origSale.tipo_documento || '').trim())) {
                            await connection.rollback();
                            return res.status(400).json({
                                message: `Normativa MH: El documento referenciado (${rawNum}) corresponde a tipo "${origSale.tipo_documento}" y no puede asociarse a una ${docLabel}. Solo se permite referenciar Crédito Fiscal (03) o Comprobante de Retención (07).`,
                                success: false
                            });
                        }

                        const isOrigVoided = ['anulado', 'anulada', 'invalidado'].includes(String(origSale.estado || '').toLowerCase()) ||
                            String(origSale.dte_status || '').toUpperCase() === 'INVALIDADO';
                        if (isOrigVoided) {
                            await connection.rollback();
                            return res.status(400).json({
                                message: `El documento original (${origSale.numero_control || rawNum}) se encuentra anulado/invalidado y no admite ${isDebitNote ? 'Notas de Débito' : 'Notas de Crédito'}.`,
                                success: false
                            });
                        }
                    }
                }

                const lookupKeys = [
                    origSale?.codigo_generacion,
                    origSale?.numero_control,
                    origSale?.id != null ? String(origSale.id) : null,
                    rawNum
                ].map(k => String(k || '').trim().toUpperCase()).filter(Boolean);

                const existingCreditNotes = collectActiveNotes(activeNcMap, lookupKeys);
                const existingDebitNotes = collectActiveNotes(activeNdMap, lookupKeys);
                const effectiveDocType = String(origSale?.tipo_documento || rawType || '').trim();
                const effectiveEmissionDate = origSale?.fecha_emision_ymd || origSale?.fecha_emision || doc.emission_date || null;

                if (effectiveDocType === '03') {
                    const eligibility = validateCcfAdjustmentEligibility({
                        docType: effectiveDocType,
                        estado: origSale?.estado || null,
                        dteStatus: origSale?.dte_status || null,
                        emissionDate: effectiveEmissionDate,
                        activeCreditNotes: existingCreditNotes,
                        activeDebitNotes: existingDebitNotes
                    });
                    if (!eligibility.eligible) {
                        await connection.rollback();
                        return res.status(400).json({
                            message: eligibility.reason,
                            code: eligibility.code,
                            success: false
                        });
                    }
                }

                if (origSale && isCreditNote && linkedDocuments.length === 1) {
                    const alreadyCredited = existingCreditNotes.reduce(
                        (sum, nc) => sum + (parseFloat(nc.total_pagar) || 0),
                        0
                    );
                    const origTotal = parseFloat(origSale.total_pagar) || 0;
                    const remaining = Math.max(0, Math.round((origTotal - alreadyCredited) * 100) / 100);
                    const requestedTotal = parseFloat(header.total_pagar || 0);
                    if (origTotal > 0 && requestedTotal > (remaining + 0.02)) {
                        await connection.rollback();
                        return res.status(400).json({
                            message: `El monto de la Nota de Crédito ($${requestedTotal.toFixed(2)}) excede el saldo acreditable disponible ($${remaining.toFixed(2)}) del documento original (Total: $${origTotal.toFixed(2)}, Acreditado previo: $${alreadyCredited.toFixed(2)}).`,
                            success: false
                        });
                    }
                }

                if (!origDocSummaryRef) {
                    origDocSummaryRef = {
                        doc_type: rawType || origSale?.tipo_documento || '03',
                        doc_number: rawNum || origSale?.codigo_generacion || null,
                        control_number: doc.control_number || origSale?.numero_control || null,
                        emission_date: doc.emission_date || null
                    };
                }
            }

            if (company && company.dte_active && customerRow) {
                const hasCCF = linkedDocuments.some(d => d.doc_type === '03' || d.tipoDte === '03');
                if (hasCCF) {
                    const rawNit = customerRow.nit || customerRow.numero_documento;
                    const nitVal = validateDocumentNumber(rawNit, 'NIT');
                    if (!nitVal.isValid) {
                        await connection.rollback();
                        return res.status(400).json({
                            message: `Para emitir ${docLabel} sobre un Crédito Fiscal, el cliente debe tener un NIT válido. Motivo: ${nitVal.error}`,
                            success: false
                        });
                    }
                }
            }
        }

        // 0d. Validar período de documentos vinculados para Comprobante de Retención (DTE 07)
        if (header.dte_type === '07' || header.tipo_documento === '07') {
            const currentPeriod = new Date().toISOString().substring(0, 7); // YYYY-MM
            for (const doc of (linkedDocuments || [])) {
                if (doc.emission_date) {
                    const docDateStr = doc.emission_date instanceof Date 
                        ? doc.emission_date.toISOString().substring(0, 10)
                        : String(doc.emission_date).substring(0, 10);
                    const docPeriod = docDateStr.substring(0, 7);
                    if (docPeriod !== currentPeriod) {
                        await connection.rollback();
                        return res.status(400).json({
                            message: `El documento a retener (${doc.doc_number || 'sin número'}) tiene fecha ${docDateStr} fuera del período tributario actual (${currentPeriod}). Hacienda rechaza comprobantes de retención para documentos de otros meses.`,
                            success: false
                        });
                    }
                }
            }
        }

        // Obtener código de terminal si existe pos_id
        let codPuntoVentaMH = null;
        if (header.pos_id) {
            const [pos] = await connection.query('SELECT codigo FROM points_of_sale WHERE id = ?', [header.pos_id]);
            if (pos.length > 0) codPuntoVentaMH = pos[0].codigo;
        }

        // 0e. Validar sucursal efectiva y límites de descuento de la sucursal (Tope de Margen % y Tope Acumulado por Ticket $)
        let effectiveBranchId = req.user.branch_id;
        let effectiveBranchAmbiente = null;
        if (header.branch_id) {
            const [requestedBranchRows] = await connection.query(
                'SELECT id, ambiente FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
                [header.branch_id, req.company_id]
            );
            if (requestedBranchRows.length === 0) {
                await connection.rollback();
                return res.status(400).json({
                    message: 'La sucursal indicada no pertenece a la empresa activa.',
                    success: false
                });
            }
            effectiveBranchId = requestedBranchRows[0].id;
            effectiveBranchAmbiente = requestedBranchRows[0].ambiente || null;
        }
        if (effectiveBranchId) {
            const [branchRows] = await connection.query(
                'SELECT id, nombre, max_discount_amount, max_discount_percentage, ambiente FROM branches WHERE id = ? AND company_id = ?',
                [effectiveBranchId, req.company_id]
            );
            const branch = branchRows[0];
            const isCreditNoteDoc = ['05', '06'].includes(String(header.dte_type || header.tipo_documento || ''));
            if (branch) {
                if (!effectiveBranchAmbiente && branch.ambiente) {
                    effectiveBranchAmbiente = branch.ambiente;
                }
            }
            if (branch && !isCreditNoteDoc) {
                const maxAmount = branch.max_discount_amount !== null && branch.max_discount_amount !== undefined 
                    ? parseFloat(branch.max_discount_amount) 
                    : null;
                const maxPercentage = branch.max_discount_percentage !== null && branch.max_discount_percentage !== undefined 
                    ? parseFloat(branch.max_discount_percentage) 
                    : null;

                const totalItemDiscounts = items.reduce((acc, it) => acc + (parseFloat(it.monto_descuento) || 0), 0);
                const generalDiscount = parseFloat(header.descuento_general || header.total_descuento || 0);
                const totalDiscounts = totalItemDiscounts + generalDiscount;

                const needsAmountCheck = maxAmount !== null && totalDiscounts > (maxAmount + 0.01) && !(generalDiscount > 0);
                const needsPctCheck = maxPercentage !== null && items.some(it => (parseFloat(it.monto_descuento) || 0) > 0);
                const authorizedDiscountProductIds = new Set();

                if (needsAmountCheck || needsPctCheck) {
                    const discountedProductIds = [...new Set(
                        items
                            .filter(it => (parseFloat(it.monto_descuento) || 0) > 0 && it.product_id)
                            .map(it => Number(it.product_id))
                            .filter(pid => Number.isInteger(pid) && pid > 0)
                    )];

                    if (discountedProductIds.length > 0) {
                        const [prodRulesRows] = await connection.query(
                            `SELECT DISTINCT product_id FROM product_discount_rules 
                             WHERE product_id IN (?) AND company_id = ? AND active = 1
                             AND (start_date IS NULL OR start_date <= CURDATE())
                             AND (end_date IS NULL OR end_date >= CURDATE())`,
                            [discountedProductIds, req.company_id]
                        );
                        for (const r of prodRulesRows) authorizedDiscountProductIds.add(Number(r.product_id));

                        if (header.customer_id) {
                            const [custRulesRows] = await connection.query(
                                `SELECT DISTINCT product_id FROM customer_product_discounts 
                                 WHERE customer_id = ? AND product_id IN (?) AND branch_id = ? AND company_id = ?`,
                                [header.customer_id, discountedProductIds, effectiveBranchId, req.company_id]
                            );
                            for (const r of custRulesRows) authorizedDiscountProductIds.add(Number(r.product_id));
                        }

                        const [promoRulesRows] = await connection.query(
                            `SELECT DISTINCT spp.product_id
                             FROM sales_promotions sp
                             JOIN sales_promotion_products spp ON sp.id = spp.promotion_id
                             WHERE spp.product_id IN (?) AND sp.company_id = ? AND sp.active = 1
                             AND (sp.branch_id IS NULL OR sp.branch_id = ?)
                             AND (sp.start_date IS NULL OR sp.start_date <= CURDATE())
                             AND (sp.end_date IS NULL OR sp.end_date >= CURDATE())`,
                            [discountedProductIds, req.company_id, effectiveBranchId]
                        );
                        for (const r of promoRulesRows) authorizedDiscountProductIds.add(Number(r.product_id));
                    }
                }

                // Validar tope de monto acumulado por ticket
                if (maxAmount !== null && totalDiscounts > (maxAmount + 0.01)) {
                    let hasManualDiscount = generalDiscount > 0;
                    if (!hasManualDiscount) {
                        for (const it of items) {
                            const itDisc = parseFloat(it.monto_descuento) || 0;
                            if (itDisc > 0 && it.product_id && !authorizedDiscountProductIds.has(Number(it.product_id))) {
                                hasManualDiscount = true;
                                break;
                            }
                        }
                    }
                    if (hasManualDiscount) {
                        await connection.rollback();
                        return res.status(400).json({
                            message: `El total de descuentos aplicados ($${totalDiscounts.toFixed(2)}) supera el monto máximo permitido por ticket para la sucursal ($${maxAmount.toFixed(2)}).`,
                            success: false
                        });
                    }
                }

                // Validar porcentaje máximo de margen
                if (maxPercentage !== null) {
                    for (const it of items) {
                        const itDisc = parseFloat(it.monto_descuento) || 0;
                        if (itDisc > 0) {
                            const qty = parseFloat(it.cantidad) || 1;
                            const unitPrice = parseFloat(it.precio_unitario) || 0;
                            const lineGross = qty * unitPrice;
                            if (lineGross > 0) {
                                const effectiveItemPct = (itDisc / lineGross) * 100;
                                if (effectiveItemPct > (maxPercentage + 0.05)) {
                                    const isAuthorizedRule = Boolean(it.product_id && authorizedDiscountProductIds.has(Number(it.product_id)));
                                    if (!isAuthorizedRule) {
                                        await connection.rollback();
                                        return res.status(400).json({
                                            message: `El producto "${it.descripcion || 'Ítem'}" tiene un descuento de ${effectiveItemPct.toFixed(1)}%, que supera el porcentaje máximo autorizado para la sucursal (${maxPercentage}%).`,
                                            success: false
                                        });
                                    }
                                }
                            }
                        }
                    }

                    if (generalDiscount > 0) {
                        const totalGravado = parseFloat(header.total_gravado || 0);
                        const baseGeneral = totalGravado + generalDiscount;
                        if (baseGeneral > 0) {
                            const genPct = (generalDiscount / baseGeneral) * 100;
                            if (genPct > (maxPercentage + 0.05)) {
                                await connection.rollback();
                                return res.status(400).json({
                                    message: `El descuento general representa un ${genPct.toFixed(1)}%, superando el porcentaje máximo autorizado para la sucursal (${maxPercentage}%).`,
                                    success: false
                                });
                            }
                        }
                    }
                }
            }
        }

        // 0f. Respaldo en backend para Retención 1% IVA (Gran Contribuyente):
        // Si el cliente es Gran Contribuyente, la empresa emisora no lo es y el gravado neto >= $100,
        // garantiza que no se pierda la retención por caché desactualizado o diferencias de mayúsculas en POS.
        const incomingRet = parseFloat(header.total_retencion || header.iva_retenido || 0);
        const manualRetDisabled = Boolean(header.retencion_manual_disabled);
        if (['01', '03'].includes(String(header.dte_type || '')) && customerRow && !(incomingRet > 0) && !manualRetDisabled) {
            const gravadoNetoHeader = parseFloat(header.total_gravado || 0);
            const [taxCfgRows] = await connection.query(
                'SELECT retencion_rate FROM tax_configurations WHERE company_id = ? LIMIT 1',
                [req.company_id]
            );
            const retRate = (parseFloat(taxCfgRows[0]?.retencion_rate) || 1) / 100;
            const autoRet = calculateIvaRetention({
                dteType: header.dte_type,
                gravadoNeto: gravadoNetoHeader,
                company,
                customer: customerRow,
                retencionRate: retRate
            });
            if (autoRet > 0) {
                const prevTotalPagar = parseFloat(header.total_pagar || 0);
                const nextTotalPagar = Math.max(0, Math.round((prevTotalPagar - autoRet) * 100) / 100);
                header.total_retencion = autoRet;
                header.iva_retenido = autoRet;
                header.total_pagar = nextTotalPagar;
                if (Array.isArray(payments) && payments.length === 1) {
                    const pMonto = parseFloat(payments[0].monto || 0);
                    if (Math.abs(pMonto - prevTotalPagar) < 0.02) {
                        payments[0].monto = nextTotalPagar;
                    }
                }
                console.log(`[createSale] Retención 1% ($${autoRet.toFixed(2)}) aplicada automáticamente en backend para cliente GC #${customerRow.id} (${customerRow.nombre}).`);
            }
        }

        // 0g. Validar precios unitarios de combustibles y evitar bases negativas
        const itemValidation = await validateSaleItems(connection, req.company_id, header, items);
        if (!itemValidation.valid) {
            await connection.rollback();
            return res.status(400).json({ message: itemValidation.message, success: false });
        }

        // 0h. Validar que el turno POS enviado exista y siga abierto antes de registrar la venta
        if (header.shift_id) {
            const [shiftRows] = await connection.query(
                'SELECT id, status, shift_number FROM pos_shifts WHERE id = ? AND company_id = ? LIMIT 1',
                [header.shift_id, req.company_id]
            );
            if (shiftRows.length === 0) {
                await connection.rollback();
                return res.status(400).json({ message: 'El turno seleccionado no existe', success: false });
            }
            if (shiftRows[0].status !== 'open') {
                await connection.rollback();
                return res.status(409).json({
                    success: false,
                    code: 'SHIFT_CLOSED',
                    message: `El turno #${shiftRows[0].shift_number || shiftRows[0].id} ya fue finalizado. Inicie sesión en el turno activo antes de facturar.`
                });
            }
        }

        // 1. Insertar Cabecera de Venta (sin DTE aún)
        const [saleResult] = await connection.query('INSERT INTO sales_headers SET ?', [{
            company_id: req.company_id,
            branch_id: effectiveBranchId,
            customer_id: header.customer_id,
            customer_branch_id: header.customer_branch_id || null,
            customer_fleet_id: fleetRow ? fleetRow.id : null,
            seller_id: header.seller_id,
            pos_id: header.pos_id,
            shift_id: header.shift_id || null,
            dte_type: header.dte_type,
            tipo_documento: header.tipo_documento || header.dte_type,
            condicion_operacion: header.condicion_operacion || 1,
            fecha_emision: new Date(),
            hora_emision: new Date().toTimeString().split(' ')[0],
            estado: 'emitido',
            total_gravado: header.dte_type === '11' && !(parseFloat(header.total_gravado) > 0) && parseFloat(header.total_exento) > 0
                ? parseFloat(header.total_exento)
                : (header.total_gravado || 0),
            total_exento: header.dte_type === '11' ? 0 : (header.total_exento || 0),
            total_nosujetas: header.total_nosujetas || header.total_nosujeto || 0,
            fovial: header.fovial || header.total_fovial || 0,
            cotrans: header.cotrans || header.total_cotrans || 0,
            total_iva: header.total_iva || 0,
            descuento_general: header.descuento_general || header.total_descuento || 0,
            iva_percibido: header.total_percepcion || header.iva_percibido || 0,
            iva_retenido: header.total_retencion || header.iva_retenido || 0,
            total_pagar: header.total_pagar || 0,
            payment_condition: header.payment_condition || 1,
            observaciones: header.observaciones || null,
            export_item_type: header.export_item_type || null,
            fiscal_enclosure: header.fiscal_enclosure || null,
            export_regime: header.export_regime || null,
            dest_country_code: header.dest_country_code || null,
            remission_type: header.remission_type || null,
            transporter_name: (header.transporter_name || fleetRow?.motorista || null)
                ? String(header.transporter_name || fleetRow?.motorista).trim().slice(0, 100)
                : null,
            vehicle_plate: (header.vehicle_plate || fleetRow?.placa || null)
                ? String(header.vehicle_plate || fleetRow?.placa).trim().slice(0, 20)
                : null,
            cliente_nombre: header.cliente_nombre || null,
            created_at: new Date()
        }]);
        const saleId = saleResult.insertId;

        // 2. Procesar Ítems
        const branchId = effectiveBranchId || req.user?.branch_id || null;
        const lubricantCategoryIds = await getLubricantCategoryIds(connection, req.company_id, branchId);
        const docType = String(header.dte_type || header.tipo_documento || '01');
        const isNC = docType === '05';
        const isND = docType === '06';
        const shouldReturnStockOnNC = isNC && Boolean(header.return_to_inventory);
        const shouldDeductStockOnND = isND && Boolean(header.deduct_from_inventory);
        const movesStockOut = (!isNC && !isND && !['04', '07'].includes(docType)) || shouldDeductStockOnND;

        for (const item of items) {
            await connection.query('INSERT INTO sales_items SET ?', [{
                sale_id: saleId,
                product_id: item.product_id || null,
                codigo: item.codigo || null,
                combo_id: item.combo_id || null,
                descripcion: item.descripcion,
                cantidad: item.cantidad,
                precio_unitario: item.precio_unitario,
                monto_descuento: item.monto_descuento || 0,
                venta_gravada: item.venta_gravada || 0,
                venta_exenta: item.venta_exenta || 0,
                tributos: JSON.stringify(item.tributos || [])
            }]);

            const itemSkipInv = Boolean(item.skip_inventory);
            if (itemSkipInv) continue;

            if (item.combo_id) {
                const [comboItems] = await connection.query(
                    'SELECT product_id, quantity FROM product_combo_items WHERE combo_id = ?', 
                    [item.combo_id]
                );

                for (const ci of comboItems) {
                    const totalQty = ci.quantity * item.cantidad;
                    const effectiveProductId = await getEffectiveProductId(connection, ci.product_id);
                    const isLubricant = await isLubricantProduct(connection, req.company_id, branchId, effectiveProductId, lubricantCategoryIds);
                    
                    if (movesStockOut && !isLubricant) {
                        await connection.query(`
                            INSERT INTO inventory (company_id, product_id, branch_id, stock)
                            VALUES (?, ?, ?, -?)
                            ON DUPLICATE KEY UPDATE stock = stock - ?
                        `, [req.company_id, effectiveProductId, branchId, totalQty, totalQty]);

                        await connection.query('INSERT INTO inventory_movements SET ?', [{
                            company_id: req.company_id,
                            branch_id: branchId,
                            product_id: effectiveProductId,
                            tipo_movimiento: 'SALIDA',
                            cantidad: totalQty,
                            tipo_documento: shouldDeductStockOnND ? 'ND DTE-06 (Despacho COMBO)' : `DTE-${docType} (COMBO)`,
                            documento_id: saleId,
                            created_at: new Date()
                        }]);
                    } else if (shouldReturnStockOnNC && !isLubricant) {
                        await connection.query(`
                            INSERT INTO inventory (company_id, product_id, branch_id, stock)
                            VALUES (?, ?, ?, ?)
                            ON DUPLICATE KEY UPDATE stock = stock + ?
                        `, [req.company_id, effectiveProductId, branchId, totalQty, totalQty]);

                        await connection.query('INSERT INTO inventory_movements SET ?', [{
                            company_id: req.company_id,
                            branch_id: branchId,
                            product_id: effectiveProductId,
                            tipo_movimiento: 'ENTRADA',
                            cantidad: totalQty,
                            tipo_documento: 'NC DTE-05 (Devolución COMBO)',
                            documento_id: saleId,
                            created_at: new Date()
                        }]);
                    }
                }
            } else if (item.product_id) {
                const effectiveProductId = await getEffectiveProductId(connection, item.product_id);
                const isLubricant = await isLubricantProduct(connection, req.company_id, branchId, effectiveProductId, lubricantCategoryIds);
                
                if (movesStockOut && !isLubricant) {
                    await connection.query(`
                        INSERT INTO inventory (company_id, product_id, branch_id, stock)
                        VALUES (?, ?, ?, -?)
                        ON DUPLICATE KEY UPDATE stock = stock - ?
                    `, [req.company_id, effectiveProductId, branchId, item.cantidad, item.cantidad]);

                    await connection.query('INSERT INTO inventory_movements SET ?', [{
                        company_id: req.company_id,
                        branch_id: branchId,
                        product_id: effectiveProductId,
                        tipo_movimiento: 'SALIDA',
                        cantidad: item.cantidad,
                        tipo_documento: shouldDeductStockOnND ? 'ND DTE-06 (Despacho)' : `DTE-${docType}`,
                        documento_id: saleId,
                        created_at: new Date()
                    }]);
                } else if (shouldReturnStockOnNC && !isLubricant) {
                    await connection.query(`
                        INSERT INTO inventory (company_id, product_id, branch_id, stock)
                        VALUES (?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE stock = stock + ?
                    `, [req.company_id, effectiveProductId, branchId, item.cantidad, item.cantidad]);

                    await connection.query('INSERT INTO inventory_movements SET ?', [{
                        company_id: req.company_id,
                        branch_id: branchId,
                        product_id: effectiveProductId,
                        tipo_movimiento: 'ENTRADA',
                        cantidad: item.cantidad,
                        tipo_documento: 'NC DTE-05 (Devolución)',
                        documento_id: saleId,
                        created_at: new Date()
                    }]);
                }
            }
        }

        // 2b. Descuento automático de Tarimas de Huevo en Cáscara desde POS (Parcial / Caja / Cartón / Unidad)
        const shellWriteoffIds = [];
        const shellGroups = new Map();
        for (const item of items) {
            const shell = item?.egg_shell_sale;
            if (!shell || !shell.raw_material_id) continue;
            const rmId = parseInt(shell.raw_material_id, 10);
            if (!rmId) continue;
            if (!shellGroups.has(rmId)) shellGroups.set(rmId, new Map());
            const tarimaMap = shellGroups.get(rmId);

            const tarimaList = Array.isArray(shell.tarimas) && shell.tarimas.length > 0
                ? shell.tarimas
                : [shell];

            for (const t of tarimaList) {
                const tNum = parseInt(t.tarima_number, 10);
                if (!tNum) continue;
                const b = Math.max(0, parseInt(t.boxes_count, 10) || 0);
                const c = Math.max(0, parseInt(t.cartons_count, 10) || 0);
                const u = Math.max(0, parseInt(t.units_count, 10) || 0);
                const addUnits = (b * UNITS_PER_BOX) + (c * UNITS_PER_CARTON) + u;
                const addLbs = t.quantity_lbs !== undefined && t.quantity_lbs !== null && t.quantity_lbs !== ''
                    ? Math.max(0, parseFloat(t.quantity_lbs) || 0)
                    : null;

                const prev = tarimaMap.get(tNum);
                if (!prev) {
                    tarimaMap.set(tNum, {
                        tarima_number: tNum,
                        total_units: addUnits,
                        quantity_lbs: addLbs,
                        sale_unit_mode: t.sale_unit_mode || shell.sale_unit_mode || null
                    });
                } else {
                    prev.total_units += addUnits;
                    if (prev.quantity_lbs !== null && addLbs !== null) {
                        prev.quantity_lbs = Math.round((prev.quantity_lbs + addLbs) * 100) / 100;
                    } else {
                        prev.quantity_lbs = null;
                    }
                    if (prev.sale_unit_mode !== (t.sale_unit_mode || shell.sale_unit_mode || null)) {
                        prev.sale_unit_mode = 'mixto';
                    }
                }
            }
        }

        if (shellGroups.size > 0 && !['05', '06', '07'].includes(docType)) {
            for (const [rmId, tarimaMap] of shellGroups.entries()) {
                const mergedTarimas = Array.from(tarimaMap.values()).map((entry) => {
                    const totU = entry.total_units;
                    const boxes = Math.floor(totU / UNITS_PER_BOX);
                    const cartons = Math.floor((totU % UNITS_PER_BOX) / UNITS_PER_CARTON);
                    const units = totU % UNITS_PER_CARTON;
                    return {
                        tarima_number: entry.tarima_number,
                        ...(totU > 0 ? { boxes_count: boxes, cartons_count: cartons, units_count: units } : {}),
                        ...(entry.quantity_lbs !== null && entry.quantity_lbs > 0 ? { quantity_lbs: entry.quantity_lbs } : {}),
                        ...(entry.sale_unit_mode ? { sale_unit_mode: entry.sale_unit_mode } : {})
                    };
                });

                const woRes = await createWriteOffInTransaction(connection, req.company_id, branchId, req.user, {
                    raw_material_id: rmId,
                    reason_type: 'venta_factura',
                    sale_id: saleId,
                    invoice_number: header.numero_control || `FAC-${saleId}`,
                    invoice_dte_type: header.dte_type || '01',
                    invoice_date: new Date().toISOString().slice(0, 10),
                    invoice_total: header.total_pagar || 0,
                    customer_id: header.customer_id || null,
                    customer_name: header.cliente_nombre || null,
                    tarimas: mergedTarimas,
                    notes: 'Venta directa de huevo en cáscara desde Terminal de Ventas (POS)'
                });
                if (woRes?.writeoff?.id) {
                    shellWriteoffIds.push(woRes.writeoff.id);
                }
            }
        }

        // 3. Procesar Pagos (recortando excedente/vuelto en efectivo para guardar el cobro neto)
        const normalizedPayments = normalizeSalePayments(payments, header.total_pagar);
        if (normalizedPayments.length > 0) {
            for (const pay of normalizedPayments) {
                await connection.query('INSERT INTO sales_payments SET ?', [{
                    sale_id: saleId,
                    metodo_pago: pay.metodo_pago,
                    monto: pay.monto,
                    referencia: pay.referencia
                }]);
            }
        }

        // 4. Documentos Vinculados (blindar contra borradores heredados incompatibles en FAC 01 / CCF 03)
        const currentDteTypeNorm = String(header.dte_type || header.tipo_documento || '01').trim().padStart(2, '0');
        let effectiveLinkedDocuments = Array.isArray(linkedDocuments) ? linkedDocuments : [];
        if ((currentDteTypeNorm === '01' || currentDteTypeNorm === '03') && effectiveLinkedDocuments.length > 0) {
            const allowedForSale = new Set(['04', '09']);
            const filtered = effectiveLinkedDocuments.filter(doc =>
                allowedForSale.has(String(doc?.doc_type || doc?.tipoDocumento || '').trim().padStart(2, '0'))
            );
            if (filtered.length !== effectiveLinkedDocuments.length) {
                console.warn(
                    `[SalesController] Se descartaron ${effectiveLinkedDocuments.length - filtered.length} documento(s) vinculado(s) incompatible(s) para DTE-${currentDteTypeNorm} (venta #${saleId}).`
                );
            }
            effectiveLinkedDocuments = filtered;
        }
        const effectiveLinkedDocNums = new Set(
            effectiveLinkedDocuments
                .map(d => String(d?.doc_number || d?.numeroDocumento || '').trim().toUpperCase())
                .filter(Boolean)
        );

        if (effectiveLinkedDocuments.length > 0) {
            for (const doc of effectiveLinkedDocuments) {
                let docNum = (doc.doc_number || '').trim().toUpperCase();
                let genType = doc.generation_type;

                // Si el documento enviado es un número de control (DTE-...), resolver al UUID oficial de Hacienda
                if (docNum.startsWith('DTE-')) {
                    const [dteRows] = await connection.query(
                        'SELECT codigo_generacion FROM dtes WHERE (numero_control = ? OR codigo_generacion = ?) AND company_id = ? LIMIT 1',
                        [docNum, docNum, req.company_id]
                    );
                    if (dteRows.length > 0 && dteRows[0].codigo_generacion) {
                        docNum = dteRows[0].codigo_generacion;
                        genType = 1;
                    } else {
                        const err = new Error(
                            `El documento relacionado "${docNum}" no existe en la base de datos local (DTE externo). Para evitar rechazo de Hacienda (Código 096), ingrese directamente su Código de Generación (UUID de 36 caracteres) impreso en el documento original.`
                        );
                        err.status = 400;
                        throw err;
                    }
                } else if (/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(docNum)) {
                    genType = 1;
                } else if (!genType) {
                    genType = 2;
                }

                doc.doc_number = docNum;
                doc.generation_type = genType;

                await connection.query('INSERT INTO sales_linked_documents SET ?', [{
                    sale_id: saleId,
                    doc_type: doc.doc_type || null,
                    doc_number: docNum,
                    emission_date: doc.emission_date || null,
                    generation_type: genType,
                    monto_sujeto: doc.montoSujeto != null ? doc.montoSujeto : (doc.monto_sujeto || null),
                    iva_retenido: doc.ivaRetenido != null ? doc.ivaRetenido : (doc.iva_retenido || null),
                    descripcion: doc.descripcion || null
                }]);
            }
        }

        // 5. Emitir DTE (después de guardar la venta para evitar DTEs huérfanos)
        let dteInfo = {};
        let dteResult = null;
        if (company && company.dte_active) {
            // Días de crédito y condición fiscal del cliente (para operaciones a crédito y exención de IVA)
            let diasCredito = 15;
            let isCustomerExento = false;
            let customerData = null;
            if (header.customer_id) {
                const [custRows] = await connection.query(
                    'SELECT dias_credito, exento_iva, condicion_fiscal, aplica_fovial, aplica_cotrans FROM customers WHERE id = ? AND company_id = ?',
                    [header.customer_id, req.company_id]
                );
                if (custRows.length > 0) {
                    customerData = custRows[0];
                    if (customerData.dias_credito != null) {
                        diasCredito = parseInt(customerData.dias_credito) || 15;
                    }
                    if (customerData.exento_iva === 1 || customerData.exento_iva === true || customerData.condicion_fiscal === 'exento IVA') {
                        isCustomerExento = true;
                    }
                }
            }

            header.branch_id = effectiveBranchId;
            if (!header.user_id) header.user_id = req.user.id;

            const dtePayload = {
                ...req.body,
                payments: normalizedPayments,
                customer: {
                    ...(req.body.customer || {}),
                    ...(customerData ? {
                        exento_iva: customerData.exento_iva,
                        condicion_fiscal: customerData.condicion_fiscal
                    } : {})
                },
                sale_id: saleId,
                linkedDocuments: effectiveLinkedDocuments,
                items: (req.body.items || []).map(it => {
                    const itemExento = header.dte_type === '11'
                        ? false
                        : (it.exento !== undefined ? Boolean(it.exento) : Boolean(isCustomerExento));
                    let safeRefDoc = it.referencedDoc || null;
                    if (['05', '06'].includes(currentDteTypeNorm) && effectiveLinkedDocuments.length === 1) {
                        safeRefDoc = effectiveLinkedDocuments[0].doc_number;
                    } else if (safeRefDoc && (currentDteTypeNorm === '01' || currentDteTypeNorm === '03')) {
                        const refUp = String(safeRefDoc).trim().toUpperCase();
                        safeRefDoc = effectiveLinkedDocNums.has(refUp) ? safeRefDoc : null;
                    }
                    return {
                        ...it,
                        exento: itemExento,
                        tipoItem: itemExento ? 2 : (it.tipoItem || 1),
                        referencedDoc: safeRefDoc
                    };
                }),
                header: { ...(req.body.header || {}), branch_id: effectiveBranchId, dias_credito: diasCredito },
                apendice: Array.isArray(req.body.apendice)
                    ? req.body.apendice
                    : (Array.isArray(header.apendice) ? header.apendice : null),
                dias_credito: diasCredito,
                emisor_adicional: {
                    descActividad: company.actividad_economica,
                    codPuntoVentaMH: codPuntoVentaMH
                }
            };

            dteResult = await dteService.emitDTE(company, dtePayload);
            if (dteResult.success) {
                dteInfo = dteResult.data;
            } else if (!dteResult.skip) {
                if (dteResult.codigo_generacion) {
                    dteInfo = { 
                        codigo_generacion: dteResult.codigo_generacion,
                        numero_control: dteResult.numero_control,
                        sello_recepcion: dteResult.data?.sello_recepcion || null,
                        fh_procesamiento: dteResult.data?.fh_procesamiento || null,
                        estado_mh: dteResult.estado_mh || 'RECHAZADO',
                        codigo_msg: dteResult.codigo_msg || null,
                        descripcion_msg: dteResult.descripcion_msg || dteResult.error || null,
                        observaciones: dteResult.observaciones || [],
                        ambiente: dteResult.ambiente || null,
                        dte_status: 'REJECTED',
                        resumen: dteResult.resumen || null
                    };
                    console.warn(`[SalesController] Venta persistida con DTE Rechazado: ${dteResult.codigo_generacion}`);
                } else {
                    console.error('[SalesController] DTE Schema Error Details:', JSON.stringify(dteResult.details, null, 2));
                    const err = new Error('Error crítico en DTE: ' + (dteResult.error || 'Error desconocido'));
                    err.details = dteResult.details || null;
                    throw err;
                }
            }
        }

        // 6. Vincular datos del DTE a la venta (dentro de la transacción)
        if (dteInfo.codigo_generacion) {
            const isContingency = Boolean(dteResult?.contingency || dteInfo.contingency);
            const syncFields = buildHeaderSyncFieldsFromDteResumen(header.dte_type, dteInfo.resumen) || {};
            await connection.query('UPDATE sales_headers SET ? WHERE id = ?', [{
                ...syncFields,
                codigo_generacion: dteInfo.codigo_generacion,
                numero_control: dteInfo.numero_control || null,
                sello_recepcion: dteInfo.sello_recepcion || null,
                fh_procesamiento: dteInfo.fh_procesamiento || null,
                estado: isContingency ? 'contingencia' : 'emitido'
            }, saleId]);

            await connection.query(
                'UPDATE dtes SET venta_id = ? WHERE codigo_generacion = ? AND company_id = ?',
                [saleId, dteInfo.codigo_generacion, req.company_id]
            );

            if (shellWriteoffIds.length > 0 && dteInfo.numero_control) {
                await connection.query(
                    'UPDATE egg_raw_material_writeoffs SET invoice_number = ?, invoice_dte_type = ? WHERE company_id = ? AND id IN (?)',
                    [dteInfo.numero_control, header.dte_type || null, req.company_id, shellWriteoffIds]
                );
            }
        }

        // 6b. Control de Envases Retornables (Cubetas y Tapaderas de Huevo Industrial)
        if (!['05', '06', '07'].includes(docType)) {
            try {
                await eggReturnableService.recordSaleReturnables(connection, {
                    company_id: req.company_id,
                    customer_id: header.customer_id,
                    customer_name: header.cliente_nombre,
                    sale_id: saleId,
                    dte_type: header.dte_type,
                    numero_control: dteInfo.numero_control,
                    items: items,
                    user_name: req.user?.nombre || req.user?.username || 'Facturación Automática',
                    fecha_emision: header.fecha_emision || new Date()
                });
            } catch (returnableErr) {
                console.error('[SalesController] Error registrando envases retornables:', returnableErr);
            }
        }

        await connection.commit();

        // Automatically link credit sale with same-day closeout vouchers (or explicit linked_gas_credito_ids)
        if ((Number(header.payment_condition) === 2 || Number(header.condicion_operacion) === 2) && header.customer_id && !['05', '06', '07'].includes(docType)) {
            try {
                const explicitIds = Array.isArray(req.body.linked_gas_credito_ids)
                    ? req.body.linked_gas_credito_ids.map(x => Number(x)).filter(x => Number.isInteger(x) && x > 0)
                    : [];
                if (explicitIds.length > 0) {
                    await pool.query(
                        `UPDATE gas_station_closeout_creditos gcc
                         JOIN gas_station_closeouts gsc ON gsc.id = gcc.closeout_id
                         SET gcc.sale_id = ?, gcc.linked_at = NOW(), gcc.linked_by = 'manual', gcc.linked_rule = 'explicit_pos'
                         WHERE gcc.id IN (?)
                           AND gcc.sale_id IS NULL
                           AND gsc.company_id = ?
                           AND gsc.branch_id = ?
                           AND gcc.cliente_id = ?
                           AND NOT EXISTS (SELECT 1 FROM customer_payments cp WHERE cp.gas_credito_id = gcc.id)`,
                        [saleId, explicitIds, req.company_id, effectiveBranchId, header.customer_id]
                    );
                } else {
                    await autoLinkSaleAfterCreate(saleId, req.company_id, effectiveBranchId);
                }
            } catch (linkErr) {
                console.error(`[PostSaleProcess] Error linking closeout creditos for sale ${saleId}:`, linkErr.message);
            }
        }

        // 7. Enviar correo de notificación en background vía cola BullMQ (después del commit)
        if (dteInfo.codigo_generacion && dteResult && dteResult.success) {
            mailerService.queueDTEEmail(saleId, req.company_id).catch(err => {
                console.error(`[PostSaleProcess] Error encolando correo para venta ${saleId}:`, err.message);
            });
        }

        notificationService.notify('sale_created', req.company_id, effectiveBranchId, {
            venta_id: saleResult.insertId,
            cliente_nombre: header.cliente_nombre || customerRow?.nombre || 'Cliente Final',
            total: header.total_pagar || 0,
            tipo_dte: dteTypeNames[header.dte_type] || header.dte_type,
            sucursal: req.branch_name || ''
        }).catch(() => {});

        const effectiveDocType = String(header.tipo_documento || header.dte_type || '01');
        const effectiveAmbiente = effectiveBranchAmbiente || company?.ambiente || 'test';
        const dteSummary = buildDteResultSummary({
            saleId,
            operation: effectiveDocType === '05' ? 'credit_note' : (effectiveDocType === '06' ? 'debit_note' : 'sale'),
            isNewSale: false,
            tipoDocumento: effectiveDocType,
            dteActive: Boolean(company && company.dte_active),
            dteSuccess: Boolean(dteResult?.success),
            contingencia: Boolean(dteResult?.contingency || dteInfo?.contingency),
            dteInfo,
            dteError: dteResult && !dteResult.success ? dteResult.error : null,
            ambiente: effectiveAmbiente,
            clienteNombre: customerRow?.nombre || header.cliente_nombre || 'Consumidor Final',
            clienteNit: customerRow?.nit || customerRow?.numero_documento || null,
            clienteNrc: customerRow?.nrc || null,
            totals: {
                total_gravado: header.total_gravado || 0,
                total_exento: header.total_exento || 0,
                total_iva: header.total_iva || 0,
                fovial: header.fovial || header.total_fovial || 0,
                cotrans: header.cotrans || header.total_cotrans || 0,
                iva_retenido: header.total_retencion || header.iva_retenido || 0,
                iva_percibido: header.total_percepcion || header.iva_percibido || 0,
                total_pagar: header.total_pagar || 0
            },
            documentoRelacionado: origDocSummaryRef
        });

        res.status(201).json({ 
            id: saleId, 
            message: 'Venta procesada exitosamente',
            success: true,
            dte: dteInfo,
            dteSummary
        });

    } catch (error) {
        await connection.rollback();
        console.error('CRITICAL ERROR in createSale:', error);
        const statusCode = error.status && Number.isInteger(error.status) ? error.status : 500;
        const msgStr = String(error.message || '');
        const exposeMsg = statusCode === 400 || msgStr.startsWith('Error crítico en DTE');
        res.status(statusCode).json({ 
            message: exposeMsg ? msgStr : 'Error al procesar la venta', 
            error: msgStr,
            details: error.details || null,
            success: false 
        });
    } finally {
        connection.release();
    }
};

/**
 * Obtiene el historial de ventas paginado.
 */
const getSales = async (req, res) => {
    const { 
        page = 1, 
        limit = 15, 
        dte_type, 
        tipo_documento,
        start_date, 
        end_date, 
        search = '', 
        customer_id, 
        status, 
        dte_status,
        branch_id,
        only_processed, 
        exclude_has_nc,
        has_nc,
        shift_id, 
        has_dte,
        sort_by = 'fecha',
        sort_dir = 'desc'
    } = req.query;
    const offset = (page - 1) * limit;

    try {
        let whereClause = ' WHERE h.company_id = ?';
        const whereParams = [req.company_id];

        if (req.user.branch_id) {
            whereClause += ' AND h.branch_id = ?';
            whereParams.push(req.user.branch_id);
        } else if (branch_id && branch_id !== 'all') {
            whereClause += ' AND h.branch_id = ?';
            whereParams.push(branch_id);
        }

        if (search && search.trim()) {
            const searchPattern = `%${search.trim()}%`;
            whereClause += ' AND (c.nombre LIKE ? OR h.cliente_nombre LIKE ? OR h.numero_control LIKE ? OR h.codigo_generacion LIKE ? OR c.nit LIKE ? OR c.numero_documento LIKE ? OR h.observaciones LIKE ? OR h.vehicle_plate LIKE ? OR cf.placa LIKE ? OR cf.motorista LIKE ?)';
            whereParams.push(searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern);
        }

        const docType = tipo_documento || dte_type;
        if (docType && docType !== 'all') {
            if (docType === 'COMPLEMENTARIA') {
                whereClause += " AND h.observaciones LIKE '%Complementaria%'";
            } else if (typeof docType === 'string' && docType.includes(',')) {
                const types = docType.split(',').map(t => t.trim()).filter(Boolean);
                if (types.length > 0) {
                    const placeholders = types.map(() => '?').join(',');
                    whereClause += ` AND (h.tipo_documento IN (${placeholders}) OR h.dte_type IN (${placeholders}))`;
                    whereParams.push(...types, ...types);
                }
            } else {
                whereClause += ' AND (h.tipo_documento = ? OR h.dte_type = ?)';
                whereParams.push(docType, docType);
            }
        }

        if (start_date && end_date) {
            whereClause += ' AND h.fecha_emision BETWEEN ? AND ?';
            whereParams.push(start_date, end_date);
        } else if (start_date) {
            whereClause += ' AND h.fecha_emision >= ?';
            whereParams.push(start_date);
        } else if (end_date) {
            whereClause += ' AND h.fecha_emision <= ?';
            whereParams.push(end_date);
        }

        if (customer_id) {
            whereClause += ' AND h.customer_id = ?';
            whereParams.push(customer_id);
        }

        if (shift_id) {
            whereClause += ' AND h.shift_id = ?';
            whereParams.push(shift_id);
        }

        if (has_dte === 'true') {
            whereClause += ' AND (d_c.id IS NOT NULL OR d_v.id IS NOT NULL)';
        }

        const effectiveStatus = status || dte_status;
        if (effectiveStatus && effectiveStatus !== 'all') {
            if (effectiveStatus === 'ACCEPTED') {
                whereClause += " AND ((d_c.status = 'ACCEPTED' OR d_v.status = 'ACCEPTED') AND h.estado NOT IN ('invalidado', 'anulado'))";
            } else if (effectiveStatus === 'REJECTED') {
                whereClause += " AND (d_c.status = 'REJECTED' OR d_v.status = 'REJECTED')";
            } else if (effectiveStatus === 'INVALIDADO' || effectiveStatus === 'anulado') {
                whereClause += " AND (h.estado IN ('invalidado', 'anulado') OR d_c.status = 'INVALIDADO' OR d_v.status = 'INVALIDADO')";
            } else if (effectiveStatus === 'PENDING') {
                whereClause += " AND ((d_c.id IS NULL AND d_v.id IS NULL) OR COALESCE(d_c.status, d_v.status) NOT IN ('ACCEPTED', 'REJECTED', 'INVALIDADO')) AND h.estado NOT IN ('invalidado', 'anulado')";
            } else {
                whereClause += ' AND h.estado = ?';
                whereParams.push(effectiveStatus);
            }
        }

        if (only_processed === 'true') {
            whereClause += " AND (d_c.status = 'ACCEPTED' OR d_v.status = 'ACCEPTED')";
        }

        if (has_nc === 'true' || exclude_has_nc === 'true') {
            const ncOrigIds = await salesCreditNoteLinkService.getOriginalSaleIdsWithActiveNC(req.company_id);
            if (has_nc === 'true') {
                if (ncOrigIds.length === 0) {
                    whereClause += ' AND 1 = 0';
                } else {
                    whereClause += ' AND h.id IN (?)';
                    whereParams.push(ncOrigIds);
                }
            }
            if (exclude_has_nc === 'true' && ncOrigIds.length > 0) {
                whereClause += ' AND h.id NOT IN (?)';
                whereParams.push(ncOrigIds);
            }
        }

        const trimmedSearch = search && search.trim() ? search.trim() : '';
        const needsCustomerJoin = Boolean(trimmedSearch);
        const needsDteJoin = Boolean(
            has_dte === 'true' ||
            only_processed === 'true' ||
            (effectiveStatus && ['ACCEPTED', 'REJECTED', 'INVALIDADO', 'anulado', 'PENDING'].includes(effectiveStatus))
        );

        const safeDir = String(sort_dir || 'desc').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
        const normalizedSortBy = String(sort_by || 'fecha').toLowerCase();
        const sortMap = {
            fecha: `h.fecha_emision ${safeDir}, h.hora_emision ${safeDir}, h.id ${safeDir}`,
            sucursal: `COALESCE(b.nombre, '') ${safeDir}, h.id DESC`,
            documento: `COALESCE(h.numero_control, h.codigo_generacion, '') ${safeDir}, h.id DESC`,
            cliente: `COALESCE(c.nombre, h.cliente_nombre, 'Consumidor Final') ${safeDir}, h.id DESC`,
            estado: `CASE WHEN h.estado IN ('anulado', 'invalidado') THEN 'INVALIDADO' ELSE COALESCE(d_c.status, d_v.status, 'PENDING') END ${safeDir}, h.id DESC`,
            total: `CAST(h.total_pagar AS DECIMAL(15,2)) ${safeDir}, h.id DESC`,
            monto: `CAST(h.total_pagar AS DECIMAL(15,2)) ${safeDir}, h.id DESC`
        };
        const orderByClause = sortMap[normalizedSortBy] || sortMap.fecha;
        const canUseDeferredJoin = !needsCustomerJoin && !needsDteJoin && ['fecha', 'documento', 'total', 'monto'].includes(normalizedSortBy);

        const selectFieldsSql = `
            SELECT h.*, s.nombre as seller_name, p.nombre as pos_name, b.nombre as branch_name, c.correo as customer_email,
            c.nit as customer_nit, c.nrc as customer_nrc, c.numero_documento as customer_dui,
            cf.placa as customer_fleet_placa, cf.motorista as customer_fleet_motorista, cf.codigo_interno as customer_fleet_codigo, cf.marca as customer_fleet_marca, cf.modelo as customer_fleet_modelo,
            COALESCE(c.nombre, h.cliente_nombre, 'Consumidor Final') as customer_name,
            CASE WHEN h.estado IN ('anulado', 'invalidado') THEN 'INVALIDADO' ELSE COALESCE(d_c.status, d_v.status) END as dte_status,
            COALESCE(d_c.numero_control, d_v.numero_control) as dte_control,
            COALESCE(d_c.ambiente, d_v.ambiente, CASE WHEN h.sello_recepcion IS NOT NULL AND h.sello_recepcion != '' THEN '01' ELSE NULL END) as dte_ambiente,
            CASE
                WHEN COALESCE(d_c.status, d_v.status) IN ('REJECTED', 'RECHAZADO', 'ERROR')
                THEN COALESCE(d_c.respuesta_hacienda, d_v.respuesta_hacienda)
                ELSE NULL
            END as respuesta_hacienda,
            comp.nit as company_nit,
            CASE h.tipo_documento 
                WHEN '01' THEN 'Factura'
                WHEN '03' THEN 'Crédito Fiscal'
                WHEN '04' THEN 'Nota de Remisión'
                WHEN '05' THEN 'Nota de Crédito'
                WHEN '06' THEN 'Nota de Débito'
                WHEN '07' THEN 'C. Retención'
                WHEN '11' THEN 'Factura de Exportación'
                ELSE h.tipo_documento 
            END as tipo_documento_name
        `;

        const detailJoinsSql = `
            LEFT JOIN sellers s ON h.seller_id = s.id
            LEFT JOIN customers c ON h.customer_id = c.id
            LEFT JOIN customer_fleets cf ON h.customer_fleet_id = cf.id
            LEFT JOIN points_of_sale p ON h.pos_id = p.id
            LEFT JOIN branches b ON h.branch_id = b.id
            LEFT JOIN companies comp ON h.company_id = comp.id
            LEFT JOIN dtes d_c ON d_c.codigo_generacion = h.codigo_generacion AND d_c.company_id = h.company_id
            LEFT JOIN dtes d_v ON (h.codigo_generacion IS NULL OR h.codigo_generacion = '') AND d_v.venta_id = h.id AND d_v.company_id = h.company_id
        `;

        const safeLimit = parseInt(limit, 10) || 15;
        const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

        const sql = canUseDeferredJoin
            ? `${selectFieldsSql}
               FROM (
                   SELECT h.id
                   FROM sales_headers h
                   ${whereClause}
                   ORDER BY ${orderByClause}
                   LIMIT ? OFFSET ?
               ) page_ids
               INNER JOIN sales_headers h ON h.id = page_ids.id
               ${detailJoinsSql}
               ORDER BY ${orderByClause}`
            : `${selectFieldsSql}
               FROM sales_headers h
               ${detailJoinsSql}
               ${whereClause}
               ORDER BY ${orderByClause}
               LIMIT ? OFFSET ?`;
        const params = [...whereParams, safeLimit, safeOffset];

        const countJoins = [];
        if (needsCustomerJoin) {
            countJoins.push('LEFT JOIN customers c ON h.customer_id = c.id');
            countJoins.push('LEFT JOIN customer_fleets cf ON h.customer_fleet_id = cf.id');
        }
        if (needsDteJoin) {
            countJoins.push('LEFT JOIN dtes d_c ON d_c.codigo_generacion = h.codigo_generacion AND d_c.company_id = h.company_id');
            countJoins.push("LEFT JOIN dtes d_v ON (h.codigo_generacion IS NULL OR h.codigo_generacion = '') AND d_v.venta_id = h.id AND d_v.company_id = h.company_id");
        }
        const countSql = `
            SELECT COUNT(*) as total
            FROM sales_headers h
            ${countJoins.join('\n            ')}
            ${whereClause}
        `;
        const countParams = [...whereParams];

        const [[rows], [totalRows]] = await Promise.all([
            pool.query(sql, params),
            pool.query(countSql, countParams)
        ]);

        for (const row of rows) {
            row.dte_error = row.respuesta_hacienda ?? null;
        }

        await salesCreditNoteLinkService.enrichSalesWithCreditNoteInfo(rows, req.company_id);

        const totalItems = totalRows[0]?.total || 0;

        res.json({
            data: rows,
            total: totalItems,
            totalItems: totalItems,
            page: parseInt(page) || 1,
            totalPages: Math.ceil(totalItems / limit)
        });
    } catch (error) {
        console.error('Error in getSales:', error);
        res.status(500).json({ message: 'Error al obtener historial de ventas', error: error.message });
    }
};

/**
 * Obtiene el detalle de una venta específica.
 */
const getSaleById = async (req, res) => {
    const { id } = req.params;
    try {
        const [header] = await pool.query(`
            SELECT h.*, s.nombre as seller_name, b.nombre as branch_name,
            COALESCE(c.nombre, h.cliente_nombre, 'Consumidor Final') as customer_name, 
            COALESCE(NULLIF(TRIM(cb.direccion), ''), c.direccion) as customer_address,
            cb.nombre as customer_branch_name,
            cf.placa as customer_fleet_placa,
            cf.motorista as customer_fleet_motorista,
            cf.documento_motorista as customer_fleet_documento_motorista,
            cf.telefono_motorista as customer_fleet_telefono_motorista,
            cf.codigo_interno as customer_fleet_codigo,
            cf.tipo_vehiculo as customer_fleet_tipo_vehiculo,
            cf.marca as customer_fleet_marca,
            cf.modelo as customer_fleet_modelo,
            cf.anio as customer_fleet_anio,
            cf.color as customer_fleet_color,
            cf.tipo_combustible as customer_fleet_tipo_combustible,
            COALESCE(NULLIF(TRIM(cb.departamento), ''), c.departamento) as customer_departamento,
            COALESCE(NULLIF(TRIM(cb.municipio), ''), c.municipio) as customer_municipio,
            COALESCE(NULLIF(TRIM(cb.distrito), ''), c.distrito) as customer_distrito,
            c.nit as customer_nit, c.nrc as customer_nrc, c.numero_documento as customer_dui,
            c.exento_iva as customer_exento_iva, c.condicion_fiscal as customer_condicion_fiscal,
            c.aplica_fovial as customer_aplica_fovial, c.aplica_cotrans as customer_aplica_cotrans,
            c.dias_credito as customer_dias_credito, c.correo as customer_email,
            comp.razon_social as company_razon_social, comp.nombre_comercial as company_nombre_comercial,
            comp.nit as company_nit, comp.nrc as company_nrc,
            comp.tipo_contribuyente as company_tipo_contribuyente, comp.ambiente as company_ambiente,
            b.direccion as branch_address, b.ambiente as branch_ambiente,
            CASE h.tipo_documento 
                WHEN '01' THEN 'Factura'
                WHEN '03' THEN 'Crédito Fiscal'
                WHEN '04' THEN 'Nota de Remisión'
                WHEN '05' THEN 'Nota de Crédito'
                WHEN '06' THEN 'Nota de Débito'
                WHEN '07' THEN 'C. Retención'
                WHEN '11' THEN 'Factura de Exportación'
                WHEN '14' THEN 'Factura Sujeto Excluido'
                ELSE h.tipo_documento 
            END as tipo_documento_name,
            COALESCE(d_c.status, d_v.status) as dte_status, COALESCE(d_c.respuesta_hacienda, d_v.respuesta_hacienda) as respuesta_hacienda, COALESCE(d_c.respuesta_hacienda, d_v.respuesta_hacienda) as dte_error, COALESCE(d_c.json_original, d_v.json_original) as json_original, COALESCE(d_c.json_firmado, d_v.json_firmado) as json_firmado, COALESCE(d_c.sello_recepcion, d_v.sello_recepcion) as sello_recepcion, COALESCE(d_c.fh_procesamiento, d_v.fh_procesamiento) as fh_procesamiento
            FROM sales_headers h
            LEFT JOIN customers c ON h.customer_id = c.id
            LEFT JOIN customer_branches cb ON h.customer_branch_id = cb.id
            LEFT JOIN customer_fleets cf ON h.customer_fleet_id = cf.id
            LEFT JOIN sellers s ON h.seller_id = s.id
            LEFT JOIN branches b ON h.branch_id = b.id
            LEFT JOIN companies comp ON h.company_id = comp.id
            LEFT JOIN dtes d_c ON d_c.codigo_generacion = h.codigo_generacion AND d_c.company_id = h.company_id
            LEFT JOIN dtes d_v ON (h.codigo_generacion IS NULL OR h.codigo_generacion = '') AND d_v.venta_id = h.id AND d_v.company_id = h.company_id
            WHERE h.id = ? AND h.company_id = ?
        `, [id, req.company_id]);

        if (header.length === 0) {
            return res.status(404).json({ message: 'Venta no encontrada' });
        }

        const sale = header[0];
        let dteTotalPagar = null;
        
        // Procesar JSON si vienen como strings (MySQL LONGTEXT) y asegurar enriquecimiento con sello y firma
        if (sale.json_original) {
            sale.json_original = formatDeliveryDteJson(sale.json_original, sale.json_firmado, sale.sello_recepcion);
            try {
                const parsedDte = typeof sale.json_original === 'string' ? JSON.parse(sale.json_original) : sale.json_original;
                if (parsedDte?.resumen?.totalPagar !== undefined && parsedDte?.resumen?.totalPagar !== null) {
                    dteTotalPagar = parseFloat(parsedDte.resumen.totalPagar) || null;
                }
            } catch {}
        }
        sale.dte_total_pagar = dteTotalPagar;
        if (typeof sale.respuesta_hacienda === 'string') {
            try { sale.respuesta_hacienda = JSON.parse(sale.respuesta_hacienda); } catch (e) {}
        }

        const [items] = await pool.query(
            `SELECT si.*, COALESCE(p.tipo_combustible, 0) as tipo_combustible
             FROM sales_items si
             LEFT JOIN products p ON si.product_id = p.id
             WHERE si.sale_id = ?
             ORDER BY si.id ASC`,
            [id]
        );
        const [payments] = await pool.query('SELECT * FROM sales_payments WHERE sale_id = ? ORDER BY id ASC', [id]);
        const [linkedDocs] = await pool.query('SELECT * FROM sales_linked_documents WHERE sale_id = ? ORDER BY id ASC', [id]);

        await salesCreditNoteLinkService.enrichSalesWithCreditNoteInfo([sale], req.company_id);

        res.json({
            ...sale,
            items,
            payments,
            linkedDocuments: linkedDocs
        });
    } catch (error) {
        res.status(500).json({ message: 'Error al obtener detalle de venta', error: error.message });
    }
};

/**
 * Obtiene el reporte de ventas agrupado por categoría de producto.
 */
/**
 * Obtiene el reporte de ventas por categoría con métricas de rendimiento y participación.
 */
const voidSale = async (req, res) => {
    const { id } = req.params;
    const { motivo, descripcion, nombreResponsable, tipDocResponsable, numDocResponsable, nombreSolicita, tipDocSolicita, numDocSolicita } = req.body;
    let connection = null;

    try {
        // 1. Obtener la venta y configuración de empresa
        const [sales] = await pool.query(`
            SELECT h.*, c.dte_active, c.razon_social
            FROM sales_headers h
            JOIN companies c ON h.company_id = c.id
            WHERE h.id = ? AND h.company_id = ?
        `, [id, req.company_id]);

        if (sales.length === 0) {
            return res.status(404).json({ message: 'Venta no encontrada' });
        }

        const sale = sales[0];

        if (sale.estado === 'anulado' || sale.estado === 'invalidado') {
            return res.status(400).json({ message: 'La venta ya se encuentra anulada o invalidada' });
        }

        // 2. Validación de Tiempo para DTE (Normativa V2.0 MH / Infile)
        if (sale.dte_active && sale.codigo_generacion) {
            const emissionDateStr = sale.fecha_emision instanceof Date
                ? sale.fecha_emision.toISOString().split('T')[0]
                : String(sale.fecha_emision || new Date().toISOString()).substring(0, 10);
            const now = new Date();
            const localNow = new Date(now.toLocaleString("en-US", { timeZone: "America/El_Salvador" }));

            const tipoDte = String(sale.tipo_documento || '01');
            const emiDateParts = emissionDateStr.split('-');
            const emiYear = parseInt(emiDateParts[0], 10);
            const emiMonth = parseInt(emiDateParts[1], 10) - 1; // 0-indexed
            const emiDay = parseInt(emiDateParts[2], 10);

            // Grupo 1: CCF (03), NC (05), ND (06), Retención (07), Liquidación (08), Remisión (04), Retorno (18), Op. Esp (17)
            // -> 10 Días Hábiles del mes siguiente al periodo tributario de emisión
            // Grupo 2: Factura (01), FEX (11), FSE (14) -> 3 Meses desde el sello de recepción / emisión
            const group1Types = ['03', '04', '05', '06', '07', '08', '17', '18'];
            let isWithinLimit = true;
            let limitMessage = '';

            if (group1Types.includes(tipoDte)) {
                // Calcular el 10º día hábil del mes siguiente
                let nextMonth = emiMonth + 1;
                let year = emiYear;
                if (nextMonth > 11) {
                    nextMonth = 0;
                    year += 1;
                }

                let businessDaysCount = 0;
                let limitDate = null;
                for (let day = 1; day <= 31; day++) {
                    const d = new Date(year, nextMonth, day);
                    if (d.getMonth() !== nextMonth) break;
                    const dayOfWeek = d.getDay(); // 0 = Sun, 6 = Sat
                    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
                        businessDaysCount++;
                        if (businessDaysCount === 10) {
                            limitDate = new Date(year, nextMonth, day, 23, 59, 59, 999);
                            break;
                        }
                    }
                }

                if (limitDate && localNow > limitDate) {
                    isWithinLimit = false;
                    limitMessage = `Ha transcurrido el plazo máximo de 10 días hábiles del mes siguiente al periodo de emisión para este tipo de documento. Debe proceder mediante una Nota de Crédito.`;
                }
            } else {
                // Grupo 2 (Factura 01, FEX 11, FSE 14): Tres meses desde el sello de recepción / emisión
                const limitDate = new Date(emiYear, emiMonth + 3, emiDay, 23, 59, 59, 999);
                if (localNow > limitDate) {
                    isWithinLimit = false;
                    limitMessage = `Han transcurrido más de tres meses desde el sello de recepción del documento. Según la normativa, debe proceder mediante una Nota de Crédito.`;
                }
            }

            const isSuperAdmin = req.user?.role === 'SuperAdmin' || 
                                 (typeof req.user?.role === 'string' && req.user.role.toLowerCase() === 'superadmin');

            if (!isWithinLimit && !isSuperAdmin) {
                return res.status(400).json({ message: limitMessage });
            }

            // 3. Proceso de Invalidación en dte-api
            const { codigoGeneracionR } = req.body;

            const invalidationPayload = {
                codigoGeneracion: sale.codigo_generacion,
                motivo,
                descripcion,
                nombreResponsable: nombreResponsable || req.user.nombre,
                tipDocResponsable: tipDocResponsable || '36',
                numDocResponsable: numDocResponsable || '',
                nombreSolicita: nombreSolicita || sale.cliente_nombre || 'CLIENTE',
                tipDocSolicita: tipDocSolicita || '36',
                numDocSolicita: numDocSolicita || '',
                codigoGeneracionR: codigoGeneracionR || null,
                user_id: req.user.id
            };

            const dteResult = await dteService.invalidateDTE(sale, invalidationPayload);
            if (!dteResult.success && !dteResult.skip) {
                return res.status(502).json({
                    message: `Error al invalidar el DTE en Hacienda: ${dteResult.error}`
                });
            }
        }

        // 4. Actualizar estado de la venta INMEDIATAMENTE (fuera de transacción)
        //    para evitar el escenario donde el DTE queda invalidado pero estado = ""
        await pool.query('UPDATE sales_headers SET estado = "invalidado" WHERE id = ?', [id]);

        // Liberar paradas de despacho de huevo si la venta fue generada desde una ruta
        try {
            await pool.query(
                'UPDATE egg_dispatch_stops SET sale_id = NULL, dte_codigo_generacion = NULL, estado_entrega = "pendiente" WHERE sale_id = ?',
                [id]
            );
        } catch (dispatchErr) {
            console.warn('[VoidSale] Error desvinculando parada de despacho de huevo:', dispatchErr.message);
        }

        // Release any linked closeout credit vouchers so they return to CxC if still pending
        try {
            await unlinkSaleFromGasCreditos(id, pool);
        } catch (unlinkErr) {
            console.warn('[VoidSale] Error unlinking gas closeout creditos:', unlinkErr.message);
        }

        // Sincronizar ventas y efectivo esperado del turno afectado tras la anulación
        if (sale.shift_id) {
            try {
                await recalculateShiftTotals(pool, sale.shift_id);
            } catch (recalcErr) {
                console.warn('[VoidSale] Error recalculating shift totals:', recalcErr.message);
            }
        }

        // 5. Restaurar Stock e Inventario (en su propia transacción)
        //    Si falla, el estado ya quedó como "anulado" y el usuario puede corregir stock manualmente
        connection = await pool.getConnection();
        try {
            await connection.beginTransaction();

            const voidDocType = String(sale.tipo_documento || sale.dte_type || '01');
            if (voidDocType === '05') {
                const [ncInMovs] = await connection.query(
                    `SELECT product_id, cantidad FROM inventory_movements
                     WHERE company_id = ? AND documento_id = ? AND tipo_movimiento = 'ENTRADA' AND tipo_documento LIKE 'NC DTE-05%'`,
                    [req.company_id, id]
                );
                for (const mov of ncInMovs) {
                    if (!mov.product_id || !(parseFloat(mov.cantidad) > 0)) continue;
                    await connection.query(`
                        INSERT INTO inventory (company_id, product_id, branch_id, stock)
                        VALUES (?, ?, ?, -?)
                        ON DUPLICATE KEY UPDATE stock = stock - ?
                    `, [req.company_id, mov.product_id, sale.branch_id, mov.cantidad, mov.cantidad]);
                    await connection.query('INSERT INTO inventory_movements SET ?', [{
                        company_id: req.company_id,
                        branch_id: sale.branch_id,
                        product_id: mov.product_id,
                        tipo_movimiento: 'SALIDA',
                        cantidad: mov.cantidad,
                        tipo_documento: `Anulación NC ${id}`,
                        documento_id: id,
                        created_at: new Date()
                    }]);
                }
            } else if (voidDocType === '06') {
                const [ndOutMovs] = await connection.query(
                    `SELECT product_id, cantidad FROM inventory_movements
                     WHERE company_id = ? AND documento_id = ? AND tipo_movimiento = 'SALIDA' AND tipo_documento LIKE 'ND DTE-06%'`,
                    [req.company_id, id]
                );
                for (const mov of ndOutMovs) {
                    if (!mov.product_id || !(parseFloat(mov.cantidad) > 0)) continue;
                    await connection.query(`
                        INSERT INTO inventory (company_id, product_id, branch_id, stock)
                        VALUES (?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE stock = stock + ?
                    `, [req.company_id, mov.product_id, sale.branch_id, mov.cantidad, mov.cantidad]);
                    await connection.query('INSERT INTO inventory_movements SET ?', [{
                        company_id: req.company_id,
                        branch_id: sale.branch_id,
                        product_id: mov.product_id,
                        tipo_movimiento: 'ENTRADA',
                        cantidad: mov.cantidad,
                        tipo_documento: `Anulación ND ${id}`,
                        documento_id: id,
                        created_at: new Date()
                    }]);
                }
            } else if (!['04', '07'].includes(voidDocType)) {
                const [items] = await connection.query('SELECT * FROM sales_items WHERE sale_id = ?', [id]);
                const lubricantCategoryIds = await getLubricantCategoryIds(connection, req.company_id, sale.branch_id);

                for (const item of items) {
                    if (item.combo_id) {
                        const [comboItems] = await connection.query(
                            'SELECT product_id, quantity FROM product_combo_items WHERE combo_id = ?',
                            [item.combo_id]
                        );

                        for (const ci of comboItems) {
                            const totalQty = ci.quantity * item.cantidad;
                            const effectiveProductId = await getEffectiveProductId(connection, ci.product_id);
                            const isLubricant = await isLubricantProduct(connection, req.company_id, sale.branch_id, effectiveProductId, lubricantCategoryIds);

                            if (!isLubricant) {
                                await connection.query(`
                                    INSERT INTO inventory (company_id, product_id, branch_id, stock)
                                    VALUES (?, ?, ?, ?)
                                    ON DUPLICATE KEY UPDATE stock = stock + ?
                                `, [req.company_id, effectiveProductId, sale.branch_id, totalQty, totalQty]);

                                await connection.query('INSERT INTO inventory_movements SET ?', [{
                                    company_id: req.company_id,
                                    branch_id: sale.branch_id,
                                    product_id: effectiveProductId,
                                    tipo_movimiento: 'ENTRADA',
                                    cantidad: totalQty,
                                    tipo_documento: `Anulación Venta ${id} (COMBO)`,
                                    documento_id: id,
                                    created_at: new Date()
                                }]);
                            }
                        }
                    } else if (item.product_id) {
                        const effectiveProductId = await getEffectiveProductId(connection, item.product_id);
                        const isLubricant = await isLubricantProduct(connection, req.company_id, sale.branch_id, effectiveProductId, lubricantCategoryIds);

                        if (!isLubricant) {
                            await connection.query(`
                                INSERT INTO inventory (company_id, product_id, branch_id, stock)
                                VALUES (?, ?, ?, ?)
                                ON DUPLICATE KEY UPDATE stock = stock + ?
                            `, [req.company_id, effectiveProductId, sale.branch_id, item.cantidad, item.cantidad]);

                            await connection.query('INSERT INTO inventory_movements SET ?', [{
                                company_id: req.company_id,
                                branch_id: sale.branch_id,
                                product_id: effectiveProductId,
                                tipo_movimiento: 'ENTRADA',
                                cantidad: item.cantidad,
                                tipo_documento: `Anulación Venta ${id}`,
                                documento_id: id,
                                created_at: new Date()
                            }]);
                        }
                    }
                }

                try {
                    await revertWriteOffsForSale(connection, req.company_id, id, req.user, 'Anulación automática de venta POS');
                } catch (woRevertErr) {
                    console.warn('[VoidSale] Notice reverting shell egg tarima writeoffs:', woRevertErr.message);
                }
            }

            await connection.commit();
        } catch (stockError) {
            await connection.rollback();
            console.error('[VoidSale] Error restaurando stock (la venta ya fue anulada):', stockError.message);
            // No relanzar — la venta ya está anulada y el DTE invalidado correctamente
        } finally {
            connection.release();
            connection = null;
        }

        // 6. Notificación por Correo (Asíncrona, no bloquea la respuesta)
        if (sale.dte_active && sale.codigo_generacion) {
            mailerService.queueInvalidatedDTEEmail(id, req.company_id).catch(err => {
                console.error('[VoidSale] Error al encolar correo de invalidación:', err.message);
            });
        }

        notificationService.notify('sale_annulled', req.company_id, req.user.branch_id, {
            venta_id: id,
            cliente_nombre: sale.cliente_nombre || 'Cliente Final',
            total: sale.total_pagar || 0,
            motivo: req.body.motivo || 'Anulación manual',
            sucursal: req.branch_name || ''
        }).catch(() => {});

        res.json({ success: true, message: 'Venta anulada correctamente, DTE invalidado e inventario restaurado' });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('[VoidSale] Error:', error);
        res.status(500).json({ message: `Error al anular la venta: ${error.message}` });
    } finally {
        if (connection) connection.release();
    }
};

/**
 * Retransmite un DTE que previamente fue rechazado.
 */

// --- CAMBIO DE TURNO Y ACTUALIZACIÓN DE CLIENTE ---
const changeSalesShift = async (req, res) => {
    const { ids = [], shift_id } = req.body;

    try {
        if (!Array.isArray(ids) || ids.length === 0) {
            return res.status(400).json({ message: 'Debe seleccionar al menos una venta' });
        }
        if (!shift_id) {
            return res.status(400).json({ message: 'Debe indicar el turno destino' });
        }

        const [shiftRows] = await pool.query(
            'SELECT id, company_id, branch_id, pos_id, status, shift_number FROM pos_shifts WHERE id = ? AND company_id = ?',
            [shift_id, req.company_id]
        );
        if (shiftRows.length === 0) {
            return res.status(404).json({ message: 'El turno destino no existe o no pertenece a esta empresa' });
        }
        const targetShift = shiftRows[0];

        const [sales] = await pool.query(
            `SELECT h.id, h.shift_id, h.estado, h.branch_id, h.codigo_generacion,
                    (SELECT COUNT(*) FROM dtes d WHERE d.venta_id = h.id AND d.company_id = h.company_id) as dte_venta_count,
                    (SELECT COUNT(*) FROM dtes d WHERE d.codigo_generacion = h.codigo_generacion AND d.company_id = h.company_id) as dte_codigo_count
             FROM sales_headers h
             WHERE h.id IN (?) AND h.company_id = ?`,
            [ids, req.company_id]
        );

        if (sales.length === 0) {
            return res.status(404).json({ message: 'No se encontraron ventas con los ids indicados' });
        }

        const missing = ids.filter(id => !sales.some(s => Number(s.id) === Number(id)));
        if (missing.length > 0) {
            return res.status(404).json({ message: 'Algunas ventas no pertenecen a esta empresa', missing });
        }

        const userBranchId = req.user.branch_id ? Number(req.user.branch_id) : null;
        const targetBranchId = Number(targetShift.branch_id);

        const invalid = [];
        for (const s of sales) {
            if (s.estado !== 'emitido') invalid.push({ id: s.id, reason: 'La venta no está emitida' });
            else if (s.dte_venta_count === 0 && s.dte_codigo_count === 0) invalid.push({ id: s.id, reason: 'La venta no tiene DTE asociado' });
            else if (Number(s.branch_id) !== targetBranchId) invalid.push({ id: s.id, reason: 'La venta es de otra sucursal que el turno destino' });
            else if (userBranchId && Number(s.branch_id) !== userBranchId) invalid.push({ id: s.id, reason: 'La venta no pertenece a su sucursal' });
        }
        if (invalid.length > 0) {
            return res.status(400).json({ message: `${invalid.length} venta(s) no pueden cambiarse de turno`, invalid });
        }

        await pool.query(
            'UPDATE sales_headers SET shift_id = ?, pos_id = COALESCE(?, pos_id) WHERE id IN (?) AND company_id = ?',
            [shift_id, targetShift.pos_id, ids, req.company_id]
        );

        const affectedShiftIds = [...new Set([...sales.map(s => s.shift_id), Number(shift_id)].filter(Boolean))];
        try {
            await recalculateMultipleShifts(pool, affectedShiftIds);
        } catch (recalcErr) {
            console.warn('[ChangeSalesShift] Error recalculating affected shifts:', recalcErr.message);
        }

        res.json({ success: true, message: `${sales.length} venta(s) cambiada(s) de turno correctamente`, updated: sales.length });
    } catch (error) {
        console.error('Error in changeSalesShift:', error);
        res.status(500).json({ message: 'Error al cambiar las ventas de turno', error: error.message });
    }
};

/**
 * Obtiene métricas y estadísticas consolidadas de DTEs emitidos por rango de fechas.
 */
const updateSaleCustomer = async (req, res) => {
    const { id } = req.params;
    const {
        nombre,
        nombre_comercial,
        tipo_documento,
        numero_documento,
        nit,
        nrc,
        codigo_actividad,
        departamento,
        municipio,
        distrito,
        pais,
        tipo_persona,
        condicion_fiscal,
        exento_iva,
        aplica_fovial,
        aplica_cotrans,
        dias_credito,
        sync_branch_address = true,
        direccion,
        telefono,
        correo,
        retransmit
    } = req.body;

    try {
        const [sales] = await pool.query(
            'SELECT id, customer_id, customer_branch_id, company_id, codigo_generacion FROM sales_headers WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );

        if (sales.length === 0) {
            return res.status(404).json({ success: false, message: 'Venta no encontrada' });
        }

        const sale = sales[0];
        let customerId = sale.customer_id;

        if (nit && String(nit).trim()) {
            const nitVal = validateDocumentNumber(nit, 'NIT');
            if (!nitVal.isValid) {
                return res.status(400).json({ success: false, message: `NIT inválido: ${nitVal.error}` });
            }
        }
        if (numero_documento && String(numero_documento).trim()) {
            const docVal = validateDocumentNumber(numero_documento, tipo_documento);
            if (!docVal.isValid) {
                return res.status(400).json({ success: false, message: `Documento inválido: ${docVal.error}` });
            }
        }

        const customerPayload = {
            company_id: req.company_id,
            nombre: nombre ? String(nombre).trim() : null,
            nombre_comercial: nombre_comercial ? String(nombre_comercial).trim() : null,
            tipo_documento: tipo_documento || 'DUI',
            numero_documento: numero_documento ? String(numero_documento).trim() : null,
            nit: nit ? String(nit).trim() : (numero_documento ? String(numero_documento).trim() : null),
            nrc: nrc ? String(nrc).trim() : null,
            codigo_actividad: codigo_actividad ? String(codigo_actividad).trim() : null,
            departamento: departamento || null,
            municipio: municipio || null,
            distrito: distrito ? String(distrito).trim() : null,
            direccion: direccion ? String(direccion).trim() : null,
            telefono: telefono ? String(telefono).trim() : null,
            correo: correo ? String(correo).trim() : null
        };
        if (pais !== undefined) customerPayload.pais = pais ? String(pais).trim().toUpperCase() : null;
        if (tipo_persona !== undefined) customerPayload.tipo_persona = tipo_persona ? String(tipo_persona).trim() : null;
        if (condicion_fiscal !== undefined) customerPayload.condicion_fiscal = condicion_fiscal || 'otro';
        if (exento_iva !== undefined) customerPayload.exento_iva = exento_iva ? 1 : 0;
        if (aplica_fovial !== undefined) customerPayload.aplica_fovial = aplica_fovial ? 1 : 0;
        if (aplica_cotrans !== undefined) customerPayload.aplica_cotrans = aplica_cotrans ? 1 : 0;
        if (dias_credito !== undefined && dias_credito !== null && dias_credito !== '') {
            customerPayload.dias_credito = parseInt(dias_credito, 10) || 15;
        }

        if (customerId) {
            // Actualizar cliente existente
            await pool.query('UPDATE customers SET ? WHERE id = ? AND company_id = ?', [customerPayload, customerId, req.company_id]);
            if (sale.customer_branch_id && sync_branch_address) {
                const branchPayload = {};
                if (departamento) branchPayload.departamento = departamento;
                if (municipio) branchPayload.municipio = municipio;
                if (distrito) branchPayload.distrito = String(distrito).trim();
                if (direccion) branchPayload.direccion = String(direccion).trim();
                if (telefono) branchPayload.telefono = String(telefono).trim();
                if (correo) branchPayload.correo = String(correo).trim();
                if (Object.keys(branchPayload).length > 0) {
                    await pool.query(
                        'UPDATE customer_branches SET ? WHERE id = ? AND customer_id = ?',
                        [branchPayload, sale.customer_branch_id, customerId]
                    ).catch(() => {});
                }
            }
        } else {
            // Crear cliente nuevo y asociarlo a la venta
            const [insertResult] = await pool.query('INSERT INTO customers SET ?', [customerPayload]);
            customerId = insertResult.insertId;
        }

        // Actualizar la cabecera de venta para reflejar el nombre y customer_id
        await pool.query(
            'UPDATE sales_headers SET customer_id = ?, cliente_nombre = ? WHERE id = ? AND company_id = ?',
            [customerId, customerPayload.nombre, id, req.company_id]
        );

        // Si se solicita retransmisión inmediata:
        let retransmitResult = null;
        if (retransmit === true) {
            const [updatedSales] = await pool.query(
                `SELECT s.*, c.dte_active, d.status as dte_status 
                 FROM sales_headers s 
                 JOIN companies c ON s.company_id = c.id 
                 LEFT JOIN dtes d ON s.codigo_generacion = d.codigo_generacion
                 WHERE s.id = ? AND s.company_id = ?`,
                [id, req.company_id]
            );
            if (updatedSales.length > 0 && updatedSales[0].codigo_generacion) {
                const uSale = updatedSales[0];
                retransmitResult = await dteService.retransmitDTE(uSale, uSale.codigo_generacion);
                if (retransmitResult.success) {
                    await pool.query(
                        'UPDATE sales_headers SET sello_recepcion = ?, fh_procesamiento = ? WHERE id = ?',
                        [retransmitResult.data.sello_recepcion, retransmitResult.data.fh_procesamiento, id]
                    );
                    await pool.query(
                        'UPDATE dtes SET status = "ACCEPTED", respuesta_hacienda = NULL, sello_recepcion = ?, fh_procesamiento = ? WHERE codigo_generacion = ?',
                        [retransmitResult.data.sello_recepcion, retransmitResult.data.fh_procesamiento, uSale.codigo_generacion]
                    );
                    mailerService.queueDTEEmail(id, req.company_id).catch(() => {});
                }
            }
        }

        return res.json({
            success: true,
            message: retransmitResult?.success ? 'Cliente actualizado y DTE transmitido con éxito a Hacienda' : 'Cliente actualizado correctamente',
            customer_id: customerId,
            retransmitResult
        });
    } catch (error) {
        console.error('[updateSaleCustomer] Error:', error);
        res.status(500).json({ success: false, message: 'Error al actualizar cliente de la venta', error: error.message });
    }
};

/**
 * Obtener notas de remisión pendientes de facturar para la empresa
 */
const getPendingRemisiones = async (req, res) => {
    try {
        const { customer_id, search = '', limit = 50 } = req.query;
        let whereClause = `
            WHERE h.company_id = ?
              AND (h.tipo_documento = '04' OR h.dte_type = '04')
              AND h.estado = 'emitido'
              AND NOT EXISTS (
                  SELECT 1 FROM sales_linked_documents ld
                  JOIN sales_headers fact ON ld.sale_id = fact.id
                  WHERE ld.doc_type = '04'
                    AND (ld.doc_number = h.codigo_generacion OR ld.doc_number = h.numero_control)
                    AND fact.estado != 'invalidado'
              )
        `;
        const params = [req.company_id];

        if (customer_id && customer_id !== 'all') {
            whereClause += ' AND h.customer_id = ?';
            params.push(customer_id);
        }

        if (search && search.trim()) {
            const s = `%${search.trim()}%`;
            whereClause += ' AND (c.nombre LIKE ? OR h.cliente_nombre LIKE ? OR h.numero_control LIKE ? OR h.codigo_generacion LIKE ?)';
            params.push(s, s, s, s);
        }

        params.push(parseInt(limit, 10) || 50);

        const [remisiones] = await pool.query(`
            SELECT h.id, h.company_id, h.branch_id, h.dte_type, h.tipo_documento,
                   h.customer_id, h.cliente_nombre, h.codigo_generacion, h.numero_control,
                   h.fecha_emision, h.hora_emision, h.total_gravado, h.total_exento,
                   h.total_pagar, h.observaciones,
                   COALESCE(c.nombre, h.cliente_nombre, 'Consumidor Final') as customer_name,
                   c.nrc as customer_nrc, c.nit as customer_nit, c.numero_documento as customer_dui,
                   c.direccion as customer_address, c.departamento as customer_departamento,
                   c.municipio as customer_municipio
            FROM sales_headers h
            LEFT JOIN customers c ON c.id = h.customer_id
            ${whereClause}
            ORDER BY h.fecha_emision DESC, h.id DESC
            LIMIT ?
        `, params);

        if (remisiones.length === 0) {
            return res.json({ success: true, data: [] });
        }

        const remisionIds = remisiones.map(r => r.id);
        const [items] = await pool.query(`
            SELECT si.*, p.nombre as producto_nombre,
                   COALESCE(pbp.precio_unitario, si.precio_unitario, 0) as producto_precio_actual,
                   p.tipo_combustible, p.unidad_medida
            FROM sales_items si
            JOIN sales_headers sh ON sh.id = si.sale_id
            LEFT JOIN products p ON p.id = si.product_id
            LEFT JOIN product_branch_prices pbp ON pbp.product_id = si.product_id AND pbp.branch_id = sh.branch_id
            WHERE si.sale_id IN (?)
            ORDER BY si.id ASC
        `, [remisionIds]);

        const itemsBySale = new Map();
        for (const item of items) {
            if (!itemsBySale.has(item.sale_id)) itemsBySale.set(item.sale_id, []);
            itemsBySale.get(item.sale_id).push(item);
        }

        const result = remisiones.map(r => ({
            ...r,
            items: itemsBySale.get(r.id) || []
        }));

        res.json({ success: true, data: result });
    } catch (error) {
        console.error('[getPendingRemisiones] Error:', error);
        res.status(500).json({ success: false, message: 'Error al consultar notas de remisión pendientes', error: error.message });
    }
};

module.exports = {
    createSale,
    getSales,
    getSaleById,
    voidSale,
    changeSalesShift,
    updateSaleCustomer,
    getPendingRemisiones
};

