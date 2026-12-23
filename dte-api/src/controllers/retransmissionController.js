/**
 * Retransmission Controller
 * Regenera el DTE desde los datos originales de la venta usando el mismo
 * generador que una venta nueva, y lo reenvía a Hacienda.
 */

const dteGenerator = require('../services/dteGenerator');
const signatureService = require('../services/signature/signatureService');
const transmissionService = require('../transmission/transmissionService');
const { getSchemaVersion } = require('../utils/versionMap');
const { getMHAmbiente } = require('../config/haciendaConfig');
const pool = require('../../config/db');
const { enrichAcceptedDTE } = require('../services/dte/dteEnricher');
const { sanitizeText, cleanNumbers } = require('../utils/text');
const { round } = require('../utils/calculations');
const { extractDteSummary } = require('../utils/dteSummary');

/**
 * Reconstruye el payload que generateDTE() espera a partir de los datos
 * originales de la venta (sales_headers, sales_items, customers, etc.)
 */
async function buildPayloadFromSale(dteRecord, newReceptor, companyId) {
    const ventaId = dteRecord.venta_id;

    // 1. Obtener cabecera de venta
    const [headers] = await pool.query(
        'SELECT * FROM sales_headers WHERE id = ? AND company_id = ?',
        [ventaId, companyId]
    );
    if (headers.length === 0) throw new Error(`Venta ${ventaId} no encontrada`);
    const sale = headers[0];

    // 2. Obtener items
    const [items] = await pool.query(
        'SELECT * FROM sales_items WHERE sale_id = ? ORDER BY id',
        [ventaId]
    );

    // 3. Obtener pagos
    const [payments] = await pool.query(
        'SELECT * FROM sales_payments WHERE sale_id = ?',
        [ventaId]
    );

    // 3b. Obtener documentos relacionados (requerido para Nota de Crédito 05 y Nota de Remisión 04)
    const [linkedRows] = await pool.query(
        'SELECT * FROM sales_linked_documents WHERE sale_id = ? ORDER BY id',
        [ventaId]
    );
    const documentoRelacionado = [];
    const controlNumsToResolve = [...new Set(
        linkedRows
            .map(d => (d.doc_number || '').trim().toUpperCase())
            .filter(num => num.startsWith('DTE-'))
    )];
    const resolvedDteMap = new Map();
    if (controlNumsToResolve.length > 0) {
        const [origDtes] = await pool.query(
            'SELECT numero_control, codigo_generacion FROM dtes WHERE company_id = ? AND (numero_control IN (?) OR codigo_generacion IN (?))',
            [companyId, controlNumsToResolve, controlNumsToResolve]
        );
        for (const row of origDtes) {
            if (row.codigo_generacion) {
                if (row.numero_control) resolvedDteMap.set(String(row.numero_control).toUpperCase(), row.codigo_generacion);
                resolvedDteMap.set(String(row.codigo_generacion).toUpperCase(), row.codigo_generacion);
            }
        }
    }

    const normSaleTipoDte = String(dteRecord.tipo_dte || sale.dte_type || sale.tipo_documento || '').trim().padStart(2, '0');
    for (const doc of linkedRows) {
        const docTypeNorm = String(doc.doc_type || '03').trim().padStart(2, '0');
        // En FAC (01) y CCF (03), Hacienda solo permite relacionar NR (04) o Liquidación (09)
        if ((normSaleTipoDte === '01' || normSaleTipoDte === '03') && !['04', '09'].includes(docTypeNorm)) {
            continue;
        }
        let docNum = (doc.doc_number || '').trim().toUpperCase();
        let genType = parseInt(doc.generation_type) || 2;
        if (docNum.startsWith('DTE-')) {
            const resolvedUuid = resolvedDteMap.get(docNum);
            if (resolvedUuid) {
                docNum = resolvedUuid;
                genType = 1;
                await pool.query('UPDATE sales_linked_documents SET doc_number = ?, generation_type = 1 WHERE id = ?', [docNum, doc.id]).catch(() => {});
            }
        } else if (/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(docNum)) {
            genType = 1;
        }

        documentoRelacionado.push({
            tipoDocumento: doc.doc_type || '03',
            tipoGeneracion: genType,
            numeroDocumento: docNum,
            fechaEmision: doc.emission_date instanceof Date
                ? doc.emission_date.toLocaleDateString('en-CA', { timeZone: 'America/El_Salvador' })
                : String(doc.emission_date || '').substring(0, 10)
        });
    }

    // 4. Obtener cliente (si existe) y sucursal de cliente (si aplica)
    let customer = null;
    let customerBranch = null;
    if (sale.customer_id) {
        const [custRows] = await pool.query(
            `SELECT c.*, cat.description as actividad_economica
             FROM customers c
             LEFT JOIN cat_019_actividad_economica cat ON c.codigo_actividad = cat.code
             WHERE c.id = ? AND c.company_id = ?`,
            [sale.customer_id, companyId]
        );
        if (custRows.length > 0) customer = custRows[0];

        if (sale.customer_branch_id) {
            const [branchRows] = await pool.query(
                'SELECT * FROM customer_branches WHERE id = ? AND customer_id = ?',
                [sale.customer_branch_id, sale.customer_id]
            );
            if (branchRows.length > 0) customerBranch = branchRows[0];
        }
    }

    // Guardia: Hacienda exige distrito en receptor.direccion (codigoMsg 096), salvo en FEX (11) y FSE (14)
    const effectiveDistrito = (customerBranch?.distrito && String(customerBranch.distrito).trim()) || customer?.distrito;
    if (customer && !effectiveDistrito && dteRecord.tipo_dte !== '11' && dteRecord.tipo_dte !== '14') {
        throw new Error(`El cliente "${customer.nombre}" no tiene distrito configurado. Complete el distrito en el registro del cliente o sucursal antes de reintentar.`);
    }

    // Guardia: Crédito Fiscal (CCF) requiere NIT del receptor identificado
    if (dteRecord.tipo_dte === '03' && customer && !customer.nit) {
        throw new Error(`El cliente "${customer.nombre}" no tiene NIT registrado. Para emitir Crédito Fiscal (CCF) el cliente debe tener NIT. Regístrelo en el catálogo de clientes antes de reintentar.`);
    }

    // 5. Obtener datos de sucursal para el emisor_adicional
    const [pos] = await pool.query(
        'SELECT codigo FROM points_of_sale WHERE id = ?',
        [sale.pos_id]
    );

    // 6. Obtener datos de la empresa (actividad económica)
    const [companies] = await pool.query(
        `SELECT c.*, cat.description as actividad_economica 
         FROM companies c
         LEFT JOIN cat_019_actividad_economica cat ON c.codigo_actividad = cat.code
         WHERE c.id = ?`,
        [companyId]
    );
    const company = companies[0];

    // 6b. Obtener JSON original previo para fallback defensivo de datos del receptor
    let origJson = null;
    try {
        origJson = typeof dteRecord.json_original === 'string'
            ? JSON.parse(dteRecord.json_original)
            : dteRecord.json_original;
    } catch (e) { /* ignore */ }
    const origReceptor = origJson?.receptor || {};

    // 7. Construir receptor (con posibilidad de sobreescribir con newReceptor)
    const deptoReceptor = (customerBranch?.departamento && String(customerBranch.departamento).trim()) || customer?.departamento || origReceptor?.direccion?.departamento || '06';
    const muniReceptor = (customerBranch?.municipio && String(customerBranch.municipio).trim()) || customer?.municipio || origReceptor?.direccion?.municipio || '01';
    const distReceptor = (customerBranch?.distrito && String(customerBranch.distrito).trim()) || customer?.distrito || origReceptor?.direccion?.distrito || '01';
    const dirComplemento = (customerBranch?.direccion && String(customerBranch.direccion).trim()) || customer?.direccion || origReceptor?.direccion?.complemento || 'Direccion de entrega';

    const effectiveCountry = (dteRecord.tipo_dte === '11' && sale.dest_country_code && String(sale.dest_country_code).trim())
        ? String(sale.dest_country_code).trim().toUpperCase()
        : (customer?.pais || customer?.pais_code || newReceptor?.pais_code || origReceptor?.pais_code || null);

    const mergedRec = {
        nombre: customer?.nombre || newReceptor?.nombre || origReceptor?.nombre || sale.cliente_nombre || 'Consumidor Final',
        nit: customer?.nit || newReceptor?.nit || origReceptor?.nit || null,
        nrc: customer?.nrc || newReceptor?.nrc || origReceptor?.nrc || null,
        numDocumento: customer?.numero_documento || customer?.num_documento || newReceptor?.numDocumento || origReceptor?.numDocumento || null,
        tipoDocumento: customer?.tipo_documento || newReceptor?.tipoDocumento || origReceptor?.tipoDocumento || null,
        correo: customerBranch?.correo || customer?.correo || newReceptor?.correo || origReceptor?.correo || null,
        telefono: customerBranch?.telefono || customer?.telefono || newReceptor?.telefono || origReceptor?.telefono || null,
        nombreComercial: customer?.nombre_comercial || newReceptor?.nombreComercial || origReceptor?.nombreComercial || null,
        tipo_persona: parseInt(customer?.tipo_persona || newReceptor?.tipo_persona || origReceptor?.tipo_persona) || 1,
        pais_code: effectiveCountry,
        pais: effectiveCountry,
        pais_name: customer?.pais_name || newReceptor?.pais_name || origReceptor?.pais_name || null,
        codActividad: customer?.codigo_actividad || newReceptor?.codActividad || origReceptor?.codActividad || '10005',
        descActividad: customer?.actividad_economica || newReceptor?.descActividad || origReceptor?.descActividad || 'Otros',
        bienTitulo: sale.remission_type || newReceptor?.bienTitulo || origReceptor?.bienTitulo || '01',
        direccion: customer ? {
            departamento: deptoReceptor,
            municipio: muniReceptor,
            distrito: distReceptor,
            complemento: dirComplemento
        } : (newReceptor?.direccion || origReceptor?.direccion || null)
    };

    // Si se proveyó newReceptor, sobreescribe todo lo que venga
    if (newReceptor) {
        Object.keys(newReceptor).forEach(k => {
            if (newReceptor[k] !== undefined && newReceptor[k] !== null) {
                mergedRec[k] = newReceptor[k];
            }
        });
    }

    // 8. Mapear items al formato que espera calculateItem()
    let mappedItems;
    if (dteRecord.tipo_dte === '07') {
        // CR (07): los ítems se construyen desde los documentos vinculados (retenciones)
        const [linkedDocs] = await pool.query(
            'SELECT * FROM sales_linked_documents WHERE sale_id = ? ORDER BY id',
            [ventaId]
        );
        mappedItems = linkedDocs.map((doc, idx) => {
            let montoSujeto = parseFloat(doc.monto_sujeto);
            let ivaRetenido = parseFloat(doc.iva_retenido);
            // Fallback para ventas previas a la migración v154: usar sales_items posicionalmente
            if (!montoSujeto || !ivaRetenido) {
                const saleItem = items[idx];
                if (saleItem) {
                    const monto = parseFloat(saleItem.venta_gravada) || 0;
                    if (!montoSujeto) montoSujeto = monto;
                    if (!ivaRetenido) ivaRetenido = round(monto * 0.01);
                }
            }
            return {
                tipoDte: doc.doc_type || '03',
                tipoGeneracion: doc.generation_type || 1,
                numDocumento: doc.doc_number || '',
                fechaEmision: doc.emission_date instanceof Date
                    ? `${doc.emission_date.getFullYear()}-${String(doc.emission_date.getMonth() + 1).padStart(2, '0')}-${String(doc.emission_date.getDate()).padStart(2, '0')}`
                    : String(doc.emission_date || '').substring(0, 10),
                montoSujetoGrav: montoSujeto || 0,
                ivaRetenido: ivaRetenido || 0,
                descripcion: doc.descripcion || items[idx]?.descripcion || `RETENCION AL DOCUMENTO ${doc.doc_number || ''}`
            };
        });
    } else {
    mappedItems = items.map((item, idx) => {
        const isExento = dteRecord.tipo_dte === '11' ? false : (item.venta_exenta > 0 && item.venta_gravada === 0);
        let tributos = [];
        try {
            const parsed = typeof item.tributos === 'string' ? JSON.parse(item.tributos) : item.tributos;
            if (Array.isArray(parsed)) tributos = parsed;
        } catch (e) { /* ignore */ }

        return {
            numItem: idx + 1,
            descripcion: item.descripcion || `Item ${idx + 1}`,
            codigo: item.codigo || null,
            cantidad: parseFloat(item.cantidad) || 0,
            precioUnitario: parseFloat(item.precio_unitario) || 0,
            montoDescu: parseFloat(item.monto_descuento) || 0,
            ventaGravada: parseFloat(item.venta_gravada) || 0,
            ventaExenta: parseFloat(item.venta_exenta) || 0,
            tributos: tributos,
            tipoItem: isExento ? 2 : 1, // 1: Gravado, 2: Exento
            exento: isExento
        };
    });
    }

    // 9. Mapear pagos
    let mappedPayments = payments.map(p => ({
        codigo: p.metodo_pago || '01',
        monto: parseFloat(p.monto) || 0,
        referencia: p.referencia || null
    }));

    if (mappedPayments.length === 0) {
        mappedPayments = [{
            codigo: '01',
            monto: parseFloat(sale.total_pagar) || 0,
            referencia: sale.condicion_operacion === 2 ? `Crédito ${customer?.dias_credito || 15} días` : 'Contado'
        }];
    }

    // 10. Construir payload completo para generateDTE
    return {
        venta_id: ventaId,
        tipoDte: dteRecord.tipo_dte,
        companyId: companyId,
        branchId: dteRecord.branch_id,
        userId: dteRecord.usuario_id || 0,
        items: mappedItems,
        receptor: mergedRec,
        bienTitulo: mergedRec.bienTitulo || '01',
        pagos: mappedPayments,
        retencion: parseFloat(sale.iva_retenido) || 0,
        percepcion: parseFloat(sale.iva_percibido) || 0,
        descuento_general: parseFloat(sale.descuento_general) || 0,
        condicionOperacion: sale.condicion_operacion || 1,
        documentoRelacionado: documentoRelacionado.length > 0 ? documentoRelacionado : null,
        dias_credito: customer && customer.dias_credito != null ? parseInt(customer.dias_credito) || 15 : 15,
        emisor_adicional: {
            descActividad: company?.actividad_economica || 'Actividad no definida',
            codPuntoVentaMH: pos.length > 0 ? pos[0].codigo : null
        },
        exportacion: dteRecord.tipo_dte === '11' ? (() => {
            const expItemType = [1, 2, 3].includes(parseInt(sale.export_item_type, 10)) ? parseInt(sale.export_item_type, 10) : 1;
            const validRegimes = ['EX-1', 'EX-2', 'EX-3', 'TA-1'];
            const rawRegime = String(sale.export_regime || '').trim().toUpperCase();
            const resolvedTipoRegimen = validRegimes.includes(rawRegime) ? rawRegime : (expItemType === 2 ? null : 'EX-1');
            const resolvedRecinto = expItemType === 2
                ? null
                : ((sale.fiscal_enclosure && String(sale.fiscal_enclosure).trim().length === 2) ? String(sale.fiscal_enclosure).trim() : '00');
            return {
                tipoItemExpor: expItemType,
                recintoFiscal: resolvedRecinto,
                tipoRegimen: resolvedTipoRegimen,
                regimen: null,
                codPaisDestino: effectiveCountry || sale.dest_country_code || '',
                incoterms: sale.incoterms || '01',
                descIncoterms: sale.desc_incoterms || 'EXW- En fabrica',
                flete: sale.flete || 0,
                seguro: sale.seguro || 0,
                observaciones: sale.observaciones || ''
            };
        })() : null
    };
}

async function retransmit(req, res) {
    try {
        const { codigoGeneracion, receptor: newReceptor, updateDateTime = false } = req.body;

        // 1. Get existing DTE record
        const [rows] = await pool.query(
            'SELECT * FROM dtes WHERE codigo_generacion = ? AND company_id = ?',
            [codigoGeneracion, req.company_id]
        );
        if (rows.length === 0) return res.status(404).json({ success: false, message: 'DTE no encontrado' });

        const dteRecord = rows[0];
        if (dteRecord.status === 'ACCEPTED') {
            return res.status(400).json({
                success: false,
                message: `El DTE ${dteRecord.numero_control} ya fue aceptado por Hacienda y no requiere retransmisión.`
            });
        }
        let parsedPrevResp = dteRecord.respuesta_hacienda;
        if (typeof parsedPrevResp === 'string') {
            try { parsedPrevResp = JSON.parse(parsedPrevResp); } catch { parsedPrevResp = null; }
        }
        const prevResp = parsedPrevResp?.respuestaHacienda || parsedPrevResp || {};
        const prevMsg = `${prevResp?.codigoMsg || ''} ${prevResp?.descripcionMsg || ''}`.toUpperCase();
        if (
            dteRecord.status === 'REJECTED' &&
            !dteRecord.sello_recepcion &&
            (prevMsg.includes('YA EXISTE UN REGISTRO') || String(prevResp?.codigoMsg || '') === '004') &&
            prevMsg.includes('NUMEROCONTROL')
        ) {
            return res.status(400).json({
                success: false,
                requiresRegenerate: true,
                message: `El número de control ${dteRecord.numero_control} ya existe en Hacienda (código 004). Use "Regenerar DTE" para emitir esta venta con un correlativo nuevo sin duplicar el cobro.`
            });
        }
        let dteJson;

        // 2. Regenerar DTE desde los datos originales de la venta si existe venta_id (sin consumir nuevo correlativo)
        if (dteRecord.venta_id) {
            console.log(`[Retransmit] Regenerando DTE desde venta ${dteRecord.venta_id}...`);
            const payload = await buildPayloadFromSale(dteRecord, newReceptor, req.company_id);
            payload.skipControlNumber = true;
            payload.identificacionExtra = {
                ...(payload.identificacionExtra || {}),
                codigoGeneracion: dteRecord.codigo_generacion,
                numeroControl: dteRecord.numero_control
            };
            dteJson = await dteGenerator.generateDTE(payload);
            // Preservar datos de identificación originales (Hacienda espera los mismos)
            dteJson.identificacion.codigoGeneracion = dteRecord.codigo_generacion;
            dteJson.identificacion.numeroControl = dteRecord.numero_control;
            // Mantener fecEmi/horEmi originales salvo que el operador pida actualizar fecha/hora a hoy
            if (!updateDateTime && dteRecord.json_original) {
                const origJson = typeof dteRecord.json_original === 'string'
                    ? JSON.parse(dteRecord.json_original)
                    : dteRecord.json_original;
                if (origJson.identificacion) {
                    dteJson.identificacion.fecEmi = origJson.identificacion.fecEmi;
                    dteJson.identificacion.horEmi = origJson.identificacion.horEmi;
                }
            }
            console.log(`[Retransmit] DTE regenerado exitosamente: ${dteJson.identificacion.codigoGeneracion}`);
        } else {
            // Fallback: usar el json_original guardado (sin venta asociada)
            dteJson = typeof dteRecord.json_original === 'string'
                ? JSON.parse(dteRecord.json_original)
                : dteRecord.json_original;

            // Si hay nuevo receptor, actualizarlo manualmente
            if (newReceptor) {
                console.log(`[Retransmit] Actualizando receptor (sin venta_id) para DTE ${codigoGeneracion}`);
                dteJson.receptor = { ...dteJson.receptor, ...newReceptor };
            }
        }

        console.log('--- FINAL DTE JSON FOR TRANSMISSION GENERATED ---');

        // 3. Get Company credentials
        const [company] = await pool.query(
            'SELECT nit, api_user, api_password, certificate_path, certificate_crt_path, certificate_password, ambiente FROM companies WHERE id = ?',
            [req.company_id]
        );
        const certPass = company[0].certificate_password;
        // El ambiente lo define el documento regenerado (sucursal → empresa)
        const ambiente = dteJson.identificacion?.ambiente || company[0].ambiente;

        // 4. Sign Document
        const signResult = await signatureService.signDTE(dteJson, {
            certificatePath: company[0].certificate_path,
            certificateCrtPath: company[0].certificate_crt_path,
            certificatePassword: certPass,
            nit: company[0].nit,
            ambiente: ambiente
        });

        if (!signResult.success) {
            throw new Error(`Falla en firma de retransmisión: ${signResult.message}`);
        }

        // 5. Authenticate with Hacienda
        const effectiveApiUser = (company[0].api_user || '').trim() || String(company[0].nit || '').replace(/\D/g, '');
        const auth = await transmissionService.authenticate(effectiveApiUser, company[0].api_password, ambiente);
        if (!auth.success) {
            throw new Error(`Error MH Auth: ${auth.message}`);
        }

        // 6. Transmit to Hacienda
        let jwsString = typeof signResult.jws === 'string' ? signResult.jws : signResult.jws?.body || JSON.stringify(signResult.jws);
        jwsString = jwsString.replace(/^"|"$/g, '').trim();

        const tipoDte = dteJson.identificacion?.tipoDte || dteRecord.tipo_dte;
        const version = getSchemaVersion(tipoDte);

        const txResult = await transmissionService.transmitDTE(auth.token, jwsString, {
            ambiente: getMHAmbiente(ambiente),
            tipoDte: tipoDte,
            codigoGeneracion: codigoGeneracion,
            version: version,
            apiUser: effectiveApiUser
        });

        // 7. Update Database
        const dbStatus = txResult.success && txResult.status === 'PROCESADO' ? 'ACCEPTED' : 'REJECTED';
        const haciendaError = txResult.error || txResult.data;

        let formattedDate = txResult.fhProcesamiento || null;
        if (formattedDate && formattedDate.includes('/')) {
            const [datePart, timePart] = formattedDate.split(' ');
            const [day, month, year] = datePart.split('/');
            formattedDate = `${year}-${month}-${day} ${timePart}`;
        }

        const savedDteJson = dbStatus === 'ACCEPTED' && txResult.selloRecepcion
            ? enrichAcceptedDTE(dteJson, jwsString, txResult.selloRecepcion)
            : dteJson;

        await pool.query(
            'UPDATE dtes SET status = ?, json_original = ?, json_firmado = ?, sello_recepcion = ?, fh_procesamiento = ?, respuesta_hacienda = ? WHERE id = ?',
            [
                dbStatus,
                JSON.stringify(savedDteJson),
                jwsString,
                txResult.selloRecepcion || null,
                formattedDate,
                haciendaError ? JSON.stringify(haciendaError) : null,
                dteRecord.id
            ]
        );

        res.json({
            success: dbStatus === 'ACCEPTED',
            codigoGeneracion,
            estadoHacienda: txResult.status || 'REJECTED',
            resumen: dbStatus === 'ACCEPTED' ? extractDteSummary(savedDteJson) : null,
            data: dbStatus === 'ACCEPTED'
                ? {
                    ...(txResult.data || {}),
                    sello_recepcion: txResult.selloRecepcion || null,
                    selloRecepcion: txResult.selloRecepcion || null,
                    fh_procesamiento: formattedDate,
                    fhProcesamiento: formattedDate
                }
                : null,
            error: dbStatus === 'ACCEPTED' ? null : haciendaError
        });

    } catch (error) {
        console.error('Retransmit Error:', error);
        res.status(400).json({
            success: false,
            message: error.message,
            details: error.details || []
        });
    }
}

module.exports = { retransmit, buildPayloadFromSale };
