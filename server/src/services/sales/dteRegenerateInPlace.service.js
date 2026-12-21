const dteRegenerateFiscal = require('./dteRegenerateFiscal.service');
const { buildDteResultSummary } = require('./dteResultSummary.helper');
const { buildHeaderSyncFieldsFromDteResumen } = require('./dteHeaderSync.service');

const parseJsonSafe = (raw, fallback = null) => {
    if (!raw) return fallback;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
};

/**
 * Loads full sale + DTE + customer context needed for regeneration.
 */
async function loadSaleRegenerateContext(connOrPool, saleId, companyId) {
    const [sales] = await connOrPool.query(
        `SELECT s.*, c.*, s.id as sale_id, cat.description as actividad_economica,
                b.ambiente as branch_ambiente,
                cust.nombre as cust_nombre, cust.nit as cust_nit, cust.nrc as cust_nrc,
                cust.numero_documento as cust_num_doc, cust.correo as cust_correo,
                cust.dias_credito as cust_dias_credito
         FROM sales_headers s
         JOIN companies c ON s.company_id = c.id
         LEFT JOIN branches b ON s.branch_id = b.id
         LEFT JOIN customers cust ON s.customer_id = cust.id
         LEFT JOIN cat_019_actividad_economica cat ON c.codigo_actividad = cat.code
         WHERE s.id = ? AND s.company_id = ?`,
        [saleId, companyId]
    );
    if (sales.length === 0) return null;

    const sale = sales[0];
    const [origItems] = await connOrPool.query('SELECT * FROM sales_items WHERE sale_id = ? ORDER BY id ASC', [saleId]);
    const [origPayments] = await connOrPool.query('SELECT * FROM sales_payments WHERE sale_id = ?', [saleId]);
    const [linkedDocs] = await connOrPool.query('SELECT * FROM sales_linked_documents WHERE sale_id = ?', [saleId]);

    let codPuntoVentaMH = null;
    if (sale.pos_id) {
        const [pos] = await connOrPool.query('SELECT codigo FROM points_of_sale WHERE id = ?', [sale.pos_id]);
        if (pos.length > 0) codPuntoVentaMH = pos[0].codigo;
    }

    const [dteRows] = await connOrPool.query(
        `SELECT id, codigo_generacion, numero_control, status, sello_recepcion, json_original, respuesta_hacienda
         FROM dtes
         WHERE (venta_id = ? OR (codigo_generacion = ? AND codigo_generacion IS NOT NULL AND codigo_generacion != ''))
           AND company_id = ?
         ORDER BY id DESC LIMIT 1`,
        [saleId, sale.codigo_generacion, companyId]
    );
    const activeDte = dteRows[0] || null;

    return {
        sale,
        origItems,
        origPayments,
        linkedDocs,
        codPuntoVentaMH,
        activeDte,
        origDteJson: parseJsonSafe(activeDte?.json_original, null)
    };
}

/**
 * Builds the standard DTE emission payload for single or batch regeneration.
 */
function buildRegenerateEmitPayload({
    sale,
    targetSaleId,
    targetShiftId,
    items,
    payments,
    linkedDocs,
    effectiveTotals,
    customerForPayload,
    diasCredito,
    codPuntoVentaMH,
    effectiveVehiclePlate,
    effectiveTransporterName,
    effectiveApendice,
    obsText
}) {
    return {
        header: {
            dte_type: sale.dte_type || sale.tipo_documento,
            customer_id: sale.customer_id,
            cliente_nombre: sale.cliente_nombre || null,
            customer_branch_id: sale.customer_branch_id || null,
            customer_fleet_id: sale.customer_fleet_id || null,
            seller_id: sale.seller_id,
            pos_id: sale.pos_id,
            shift_id: targetShiftId || null,
            branch_id: sale.branch_id,
            user_id: sale.request_user_id || sale.seller_id || 1,
            condicion_operacion: sale.condicion_operacion || 1,
            dias_credito: diasCredito,
            total_gravado: effectiveTotals.total_gravado || 0,
            total_exento: effectiveTotals.total_exento || 0,
            total_nosujetas: effectiveTotals.total_nosujetas || 0,
            fovial: effectiveTotals.fovial || 0,
            total_fovial: effectiveTotals.fovial || 0,
            cotrans: effectiveTotals.cotrans || 0,
            total_cotrans: effectiveTotals.cotrans || 0,
            total_iva: effectiveTotals.total_iva || 0,
            descuento_general: effectiveTotals.descuento_general || 0,
            total_descuento: effectiveTotals.descuento_general || 0,
            iva_percibido: effectiveTotals.iva_percibido || 0,
            total_percepcion: effectiveTotals.iva_percibido || 0,
            iva_retenido: effectiveTotals.iva_retenido || 0,
            total_retencion: effectiveTotals.iva_retenido || 0,
            total_pagar: effectiveTotals.total_pagar || 0,
            payment_condition: sale.payment_condition || 1,
            observaciones: obsText,
            export_item_type: sale.export_item_type || null,
            fiscal_enclosure: sale.fiscal_enclosure || null,
            export_regime: sale.export_regime || null,
            dest_country_code: sale.dest_country_code || null,
            remission_type: sale.remission_type || null,
            transporter_name: effectiveTransporterName,
            vehicle_plate: effectiveVehiclePlate,
            incoterms: sale.incoterms || '01',
            desc_incoterms: sale.desc_incoterms || 'EXW- En fabrica',
            flete: sale.flete || 0,
            seguro: sale.seguro || 0,
            total_letras: sale.total_letras || ''
        },
        sale_id: targetSaleId,
        apendice: effectiveApendice,
        customer: customerForPayload || undefined,
        dias_credito: diasCredito,
        items: items.map(item => {
            const parsedTributos = parseJsonSafe(item.tributos, []);
            const itemExento = item.exento !== undefined
                ? Boolean(item.exento)
                : (Number(item.venta_gravada || 0) === 0 && Number(item.venta_exenta || 0) > 0);
            return {
                product_id: item.product_id,
                combo_id: item.combo_id || null,
                codigo: item.codigo || null,
                descripcion: item.descripcion,
                nombre: item.descripcion,
                cantidad: item.cantidad,
                precio_unitario: item.precio_unitario,
                precio: item.precio_unitario,
                monto_descuento: item.monto_descuento || 0,
                descuento: item.monto_descuento || 0,
                venta_gravada: item.venta_gravada || 0,
                venta_exenta: item.venta_exenta || 0,
                exento: itemExento,
                tributos: parsedTributos
            };
        }),
        payments: payments.map(p => ({
            codigo: p.metodo_pago || '01',
            monto: p.monto,
            referencia: p.referencia || null
        })),
        linkedDocuments: linkedDocs.map(d => ({
            doc_type: d.doc_type || d.tipo_documento || '03',
            generation_type: d.generation_type || 1,
            doc_number: d.doc_number || d.numero_documento || '',
            emission_date: d.emission_date || d.fecha_emision || '',
            montoSujeto: d.monto_sujeto || 0,
            ivaRetenido: d.iva_retenido || 0,
            descripcion: d.descripcion || ''
        })),
        emisor_adicional: {
            descActividad: sale.actividad_economica || 'Actividad no definida',
            codPuntoVentaMH
        }
    };
}

/**
 * Regenerates a rejected/pending sale DTE in-place (CASO A), preserving the original sale & shift,
 * emitting a new controlNumber/codigoGeneracion to MH, committing atomically, and optionally queueing email.
 */
async function regenerateRejectedSaleInPlace({
    pool,
    dteService,
    mailerService,
    saleId,
    companyId,
    userId,
    updateDateTime = false,
    useCurrentCustomerState = false,
    stripIvaOnExempt = true,
    addIvaFromExempt = false,
    observaciones,
    vehicle_plate,
    transporter_name,
    apendice,
    notifyEmail = true,
    preloadedCtx = null
}) {
    const ctx = preloadedCtx || await loadSaleRegenerateContext(pool, saleId, companyId);
    if (!ctx) {
        const err = new Error('Venta no encontrada');
        err.status = 404;
        throw err;
    }

    const { sale, origItems, origPayments, linkedDocs, codPuntoVentaMH, activeDte, origDteJson } = ctx;
    const saleEstado = String(sale.estado || '').toLowerCase();
    if (['anulado', 'anulada', 'invalidado'].includes(saleEstado)) {
        const err = new Error('No se puede regenerar una venta anulada o invalidada');
        err.status = 400;
        throw err;
    }

    const isAlreadyAccepted = activeDte?.status === 'ACCEPTED' || Boolean(activeDte?.sello_recepcion) || Boolean(sale.sello_recepcion);
    if (isAlreadyAccepted) {
        const err = new Error('Este DTE ya fue aceptado por Hacienda');
        err.status = 409;
        throw err;
    }

    const effectiveVehiclePlate = vehicle_plate !== undefined
        ? (String(vehicle_plate || '').trim().slice(0, 20) || null)
        : (sale.vehicle_plate || null);
    const effectiveTransporterName = transporter_name !== undefined
        ? (String(transporter_name || '').trim().slice(0, 100) || null)
        : (sale.transporter_name || null);
    const effectiveApendice = Array.isArray(apendice)
        ? apendice
        : (Array.isArray(origDteJson?.apendice)
            ? origDteJson.apendice.filter(a => a && !['placa', 'motorista'].includes(String(a.campo || '').trim().toLowerCase()))
            : null);
    const userCustomObs = observaciones !== undefined ? String(observaciones || '').trim() : null;

    let effectiveTotals = {
        total_gravado: sale.total_gravado || 0,
        total_exento: sale.total_exento || 0,
        total_nosujetas: sale.total_nosujetas || 0,
        fovial: sale.fovial || 0,
        cotrans: sale.cotrans || 0,
        total_iva: sale.total_iva || 0,
        descuento_general: sale.descuento_general || 0,
        iva_percibido: sale.iva_percibido || 0,
        iva_retenido: sale.iva_retenido || 0,
        total_pagar: sale.total_pagar || 0
    };
    let items = origItems;
    let payments = origPayments;
    let customerForPayload = null;
    let appliedCurrentFiscalState = false;

    if (useCurrentCustomerState && sale.customer_id) {
        const fiscalPreview = await dteRegenerateFiscal.buildRegeneratePreview(pool, saleId, companyId, {
            stripIvaOnExempt,
            addIvaFromExempt
        });
        if (fiscalPreview.fiscal_recalc_supported && fiscalPreview.customer_current) {
            effectiveTotals = fiscalPreview.recalculated_header;
            items = fiscalPreview.recalculated_items;
            payments = fiscalPreview.recalculated_payments;
            customerForPayload = fiscalPreview.customer_current;
            appliedCurrentFiscalState = fiscalPreview.has_fiscal_changes;
        }
    }

    const obsCaseA = userCustomObs !== null
        ? (userCustomObs || null)
        : (appliedCurrentFiscalState
            ? ((sale.observaciones ? `${sale.observaciones} | ` : '') + 'Recalculado con estado fiscal actual del cliente')
            : (sale.observaciones || null));

    const diasCredito = sale.cust_dias_credito != null ? (parseInt(sale.cust_dias_credito, 10) || 15) : 15;
    const company = { ...sale, id: sale.company_id };

    const dtePayload = buildRegenerateEmitPayload({
        sale: { ...sale, request_user_id: userId || sale.seller_id || 1 },
        targetSaleId: saleId,
        targetShiftId: sale.shift_id || null,
        items,
        payments,
        linkedDocs,
        effectiveTotals,
        customerForPayload,
        diasCredito,
        codPuntoVentaMH,
        effectiveVehiclePlate,
        effectiveTransporterName,
        effectiveApendice,
        obsText: obsCaseA
    });

    if (!updateDateTime && origDteJson?.identificacion?.fecEmi && origDteJson?.identificacion?.horEmi) {
        dtePayload.identificacionExtra = {
            fecEmi: origDteJson.identificacion.fecEmi,
            horEmi: origDteJson.identificacion.horEmi
        };
    }

    const effectiveAmbiente = sale.branch_ambiente || sale.ambiente || 'test';
    const docRelSummaryCaseA = linkedDocs.length > 0 ? {
        doc_type: linkedDocs[0].doc_type || linkedDocs[0].tipo_documento || null,
        doc_number: linkedDocs[0].doc_number || linkedDocs[0].numero_documento || null,
        control_number: null,
        emission_date: linkedDocs[0].emission_date || linkedDocs[0].fecha_emision || null
    } : null;

    const dteResult = await dteService.emitDTE(company, dtePayload, saleId);

    if (!dteResult.success || dteResult.skip) {
        const dteSummary = buildDteResultSummary({
            saleId: Number(saleId),
            operation: 'regenerate_in_place',
            isNewSale: false,
            tipoDocumento: sale.tipo_documento || sale.dte_type,
            dteActive: Boolean(sale.dte_active),
            dteSuccess: false,
            contingencia: false,
            dteInfo: {
                codigo_generacion: dteResult.codigo_generacion || null,
                numero_control: dteResult.numero_control || null,
                estado_mh: dteResult.estado_mh || 'RECHAZADO',
                codigo_msg: dteResult.codigo_msg || null,
                descripcion_msg: dteResult.descripcion_msg || dteResult.error || null,
                observaciones: dteResult.observaciones || [],
                ambiente: dteResult.ambiente || effectiveAmbiente
            },
            dteError: dteResult.error || 'Error al regenerar DTE',
            ambiente: effectiveAmbiente,
            clienteNombre: sale.cust_nombre || sale.cliente_nombre || 'Consumidor Final',
            clienteNit: sale.cust_nit || sale.cust_num_doc || null,
            clienteNrc: sale.cust_nrc || null,
            totals: effectiveTotals,
            documentoRelacionado: docRelSummaryCaseA,
            recalculatedWithCurrentCustomer: appliedCurrentFiscalState
        });

        return {
            success: false,
            error: dteResult.error || 'Error al regenerar DTE',
            dteResult,
            dteSummary,
            emailQueued: false,
            hasEmail: false
        };
    }

    const dteInfo = dteResult.data;
    const isContingencyA = Boolean(dteResult.contingency || dteInfo.contingency);
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();

        if (appliedCurrentFiscalState) {
            await connection.query(
                `UPDATE sales_headers
                 SET total_gravado = ?, total_exento = ?, total_nosujetas = ?, fovial = ?, cotrans = ?,
                     total_iva = ?, descuento_general = ?, iva_percibido = ?, iva_retenido = ?, total_pagar = ?,
                     observaciones = ?
                 WHERE id = ? AND company_id = ?`,
                [
                    effectiveTotals.total_gravado,
                    effectiveTotals.total_exento,
                    effectiveTotals.total_nosujetas,
                    effectiveTotals.fovial,
                    effectiveTotals.cotrans,
                    effectiveTotals.total_iva,
                    effectiveTotals.descuento_general,
                    effectiveTotals.iva_percibido,
                    effectiveTotals.iva_retenido,
                    effectiveTotals.total_pagar,
                    obsCaseA,
                    saleId,
                    companyId
                ]
            );
            for (const item of items) {
                if (!item.id) continue;
                await connection.query(
                    `UPDATE sales_items
                     SET precio_unitario = ?, monto_descuento = ?, venta_gravada = ?, venta_exenta = ?, tributos = ?
                     WHERE id = ? AND sale_id = ?`,
                    [
                        item.precio_unitario,
                        item.monto_descuento || 0,
                        item.venta_gravada || 0,
                        item.venta_exenta || 0,
                        typeof item.tributos === 'string' ? item.tributos : JSON.stringify(item.tributos || []),
                        item.id,
                        saleId
                    ]
                );
            }
            for (const pay of payments) {
                if (!pay.id) continue;
                await connection.query(
                    'UPDATE sales_payments SET monto = ? WHERE id = ? AND sale_id = ?',
                    [pay.monto, pay.id, saleId]
                );
            }
        }

        // Desvincular intentos previos y asociar exclusivamente el nuevo DTE a la venta
        await connection.query(
            'UPDATE dtes SET venta_id = NULL WHERE venta_id = ? AND codigo_generacion != ? AND company_id = ?',
            [saleId, dteInfo.codigo_generacion, companyId]
        );
        await connection.query(
            'UPDATE dtes SET venta_id = ? WHERE codigo_generacion = ? AND company_id = ?',
            [saleId, dteInfo.codigo_generacion, companyId]
        );

        const syncFields = buildHeaderSyncFieldsFromDteResumen(sale.dte_type || sale.tipo_documento, dteInfo.resumen) || {};
        await connection.query(
            'UPDATE sales_headers SET ? WHERE id = ? AND company_id = ?',
            [
                {
                    ...syncFields,
                    codigo_generacion: dteInfo.codigo_generacion,
                    numero_control: dteInfo.numero_control,
                    sello_recepcion: dteInfo.sello_recepcion || null,
                    fh_procesamiento: dteInfo.fh_procesamiento || null,
                    estado: isContingencyA ? 'contingencia' : 'emitido',
                    observaciones: obsCaseA,
                    vehicle_plate: effectiveVehiclePlate,
                    transporter_name: effectiveTransporterName
                },
                saleId,
                companyId
            ]
        );

        try {
            await connection.query(
                'UPDATE egg_dispatch_stops SET dte_codigo_generacion = ? WHERE sale_id = ?',
                [dteInfo.codigo_generacion, saleId]
            );
        } catch (_) {}

        await connection.commit();
    } catch (txErr) {
        try { await connection.rollback(); } catch (_) {}
        throw txErr;
    } finally {
        connection.release();
    }

    const recipientEmail = String(
        customerForPayload?.correo || sale.cust_correo || origDteJson?.receptor?.correo || ''
    ).trim();
    const hasEmail = Boolean(recipientEmail);
    let emailQueued = false;

    if (notifyEmail !== false && hasEmail && dteInfo.codigo_generacion && mailerService) {
        emailQueued = true;
        mailerService.queueDTEEmail(saleId, companyId).catch(err => {
            console.error(`[RegenerateDTE - InPlace] Error encolando correo para venta ${saleId}:`, err.message);
        });
    }

    const dteSummary = buildDteResultSummary({
        saleId: Number(saleId),
        operation: 'regenerate_in_place',
        isNewSale: false,
        tipoDocumento: sale.tipo_documento || sale.dte_type,
        dteActive: Boolean(sale.dte_active),
        dteSuccess: true,
        contingencia: isContingencyA,
        dteInfo,
        ambiente: effectiveAmbiente,
        clienteNombre: sale.cust_nombre || sale.cliente_nombre || 'Consumidor Final',
        clienteNit: sale.cust_nit || sale.cust_num_doc || null,
        clienteNrc: sale.cust_nrc || null,
        totals: effectiveTotals,
        documentoRelacionado: docRelSummaryCaseA,
        recalculatedWithCurrentCustomer: appliedCurrentFiscalState
    });

    return {
        success: true,
        recalculatedWithCurrentCustomer: appliedCurrentFiscalState,
        dteResult,
        dteInfo,
        dteSummary,
        effectiveAmbiente,
        emailQueued,
        hasEmail,
        recipientEmail: recipientEmail || null
    };
}

module.exports = {
    loadSaleRegenerateContext,
    buildRegenerateEmitPayload,
    regenerateRejectedSaleInPlace
};
