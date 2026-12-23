const pool = require('../server/src/config/db');

const TARGET_COMPANY_ID = 1;
const RESTORE_USER_ID = 1; // admin (SuperAdmin activo)

const toNum = (v) => {
    const n = parseFloat(v);
    return Number.isNaN(n) ? 0 : n;
};
const round2 = (v) => Math.round((toNum(v) + Number.EPSILON) * 100) / 100;
const round6 = (v) => Math.round((toNum(v) + Number.EPSILON) * 1e6) / 1e6;

function formatDateYMD(dateVal) {
    if (!dateVal) return '';
    if (typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateVal)) {
        return dateVal.slice(0, 10);
    }
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatFhProcesamientoSV(dateVal, horaFallback = '00:00:00') {
    const d = dateVal ? new Date(dateVal) : null;
    if (!d || Number.isNaN(d.getTime())) {
        return `01/01/2026 ${horaFallback}`;
    }
    // Convert UTC timestamp stored in DB to El Salvador local display (UTC-6)
    const sv = new Date(d.getTime() - 6 * 3600 * 1000);
    const dd = String(sv.getUTCDate()).padStart(2, '0');
    const mm = String(sv.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = sv.getUTCFullYear();
    const hh = String(sv.getUTCHours()).padStart(2, '0');
    const mi = String(sv.getUTCMinutes()).padStart(2, '0');
    const ss = String(sv.getUTCSeconds()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
}

function formatSqlDateTime(dateVal) {
    const d = dateVal ? new Date(dateVal) : new Date();
    if (Number.isNaN(d.getTime())) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function extractPuntoVentaCode(numeroControl, fallback = 'P001') {
    const match = String(numeroControl || '').match(/^DTE-\d{2}-([A-Z]\d{3})(P\d{3})-/i);
    if (match) {
        return { codEstable: match[1].toUpperCase(), codPuntoVenta: match[2].toUpperCase() };
    }
    return { codEstable: 'S001', codPuntoVenta: fallback };
}

function buildReconstructedJson(sale, items, payments, customer, emisorTemplate) {
    const docType = String(sale.tipo_documento || '01').trim().padStart(2, '0');
    const isCcf = docType === '03';
    const fecEmi = formatDateYMD(sale.fecha_emision);
    const horEmi = String(sale.hora_emision || '00:00:00').slice(0, 8);
    const { codEstable, codPuntoVenta } = extractPuntoVentaCode(sale.numero_control, 'P004');

    const totalGravada = round2(sale.total_gravado);
    const totalExenta = round2(sale.total_exento);
    const totalNoSuj = round2(sale.total_nosujetas);
    const totalIva = round2(sale.total_iva);
    const fovial = round2(sale.fovial);
    const cotrans = round2(sale.cotrans);
    const ivaRetenido = round2(sale.iva_retenido);
    const ivaPercibido = round2(sale.iva_percibido);
    const totalPagar = round2(sale.total_pagar);
    const subTotalVentas = round2(totalGravada + totalExenta + totalNoSuj);
    const montoTotalOperacion = round2(totalPagar + ivaRetenido);

    const emisor = {
        ...emisorTemplate,
        codEstable: emisorTemplate.codEstable || codEstable,
        codPuntoVenta
    };

    const receptor = isCcf && customer
        ? {
            nit: customer.nit || null,
            nrc: customer.nrc || null,
            nombre: customer.nombre || sale.cliente_nombre || 'CLIENTE',
            codActividad: customer.codigo_actividad || null,
            descActividad: null,
            nombreComercial: customer.nombre_comercial || customer.nombre || null,
            direccion: customer.direccion
                ? {
                    departamento: customer.departamento || '06',
                    municipio: customer.municipio || '23',
                    complemento: customer.direccion
                }
                : null,
            telefono: customer.telefono || null,
            correo: customer.correo || null
        }
        : {
            nrc: null,
            correo: customer?.correo || null,
            nombre: customer?.nombre || sale.cliente_nombre || 'PUBLICO GENERAL',
            telefono: customer?.telefono || null,
            direccion: null,
            codActividad: null,
            numDocumento: customer?.numero_documento || customer?.nit || null,
            descActividad: null,
            tipoDocumento: customer?.tipo_documento === 'DUI' ? '13' : (customer?.nit ? '36' : null)
        };

    const cuerpoDocumento = (items || []).map((it, idx) => {
        const rawTributos = Array.isArray(it.tributos)
            ? it.tributos
            : (() => { try { return JSON.parse(it.tributos || '[]'); } catch { return []; } })();
        const tributosCodes = rawTributos
            .map((t) => (typeof t === 'string' ? t : t?.codigo))
            .filter(Boolean);
        const qty = round6(it.cantidad || 1);
        const vGrav = round2(it.venta_gravada);
        const vExen = round2(it.venta_exenta);
        const linePrice = qty > 0 ? round6((vGrav > 0 ? vGrav : vExen) / qty) : round6(it.precio_unitario);
        const row = {
            numItem: idx + 1,
            tipoItem: 1,
            numeroDocumento: null,
            codigo: it.codigo || null,
            codTributo: null,
            descripcion: it.descripcion || 'ITEM',
            cantidad: qty,
            uniMedida: 55,
            precioUni: isCcf ? linePrice : round6(it.precio_unitario),
            montoDescu: round2(it.monto_descuento),
            ventaNoSuj: 0,
            ventaExenta: vExen,
            ventaGravada: vGrav,
            tributos: isCcf
                ? Array.from(new Set(['20', ...tributosCodes]))
                : (tributosCodes.length ? tributosCodes : null),
            psv: 0,
            noGravado: 0
        };
        if (!isCcf) {
            row.ivaItem = vGrav > 0 ? round6(vGrav - vGrav / 1.13) : 0;
        }
        return row;
    });

    const tributos = [];
    if (isCcf && totalIva > 0) {
        tributos.push({ codigo: '20', descripcion: 'Impuesto al Valor Agregado 13%', valor: totalIva });
    }
    if (fovial > 0) {
        tributos.push({ codigo: 'D1', descripcion: 'FEFE (FOVIAL)', valor: fovial });
    }
    if (cotrans > 0) {
        tributos.push({ codigo: 'C8', descripcion: 'COTRANS', valor: cotrans });
    }

    const pagos = (payments && payments.length > 0)
        ? payments.map((p) => ({
            codigo: String(p.metodo_pago || '01').padStart(2, '0'),
            montoPago: round2(p.monto),
            referencia: p.referencia || null,
            plazo: null,
            periodo: null
        }))
        : [{ codigo: '01', montoPago: totalPagar, referencia: null, plazo: null, periodo: null }];

    const resumen = {
        totalNoSuj,
        totalExenta,
        totalGravada,
        subTotalVentas,
        descuNoSuj: 0,
        descuExenta: 0,
        descuGravada: 0,
        porcentajeDescuento: 0,
        totalDescu: 0,
        tributos,
        subTotal: subTotalVentas,
        ivaRete1: ivaRetenido,
        ivaRete: ivaRetenido,
        ivaPerci1: ivaPercibido,
        ivaPerci: ivaPercibido,
        reteRenta: 0,
        montoTotalOperacion,
        totalNoGravado: 0,
        totalPagar,
        totalLetras: '',
        ...(isCcf ? {} : { totalIva }),
        saldoFavor: 0,
        condicionOperacion: Number(sale.condicion_operacion || 1),
        pagos,
        numPagoElectronico: null,
        observaciones: 'Registro reconstruido desde sales_headers tras eliminación en cascada de usuario_id=19'
    };

    return {
        identificacion: {
            version: isCcf ? 4 : 2,
            ambiente: '01',
            tipoDte: docType,
            numeroControl: sale.numero_control,
            codigoGeneracion: sale.codigo_generacion,
            tipoModelo: 1,
            tipoOperacion: 1,
            tipoContingencia: null,
            motivoContin: null,
            fecEmi,
            horEmi,
            tipoMoneda: 'USD'
        },
        emisor,
        receptor,
        cuerpoDocumento,
        resumen
    };
}

async function runMigration() {
    const conn = await pool.getConnection();
    try {
        console.log('Ejecutando migración v659: Restauración de DTEs eliminados por cascada (company_id=1)...');

        const [missingSales] = await conn.query(`
            SELECT sh.*
            FROM sales_headers sh
            LEFT JOIN dtes d ON d.company_id = sh.company_id AND d.venta_id = sh.id
            WHERE sh.company_id = ?
              AND sh.codigo_generacion IS NOT NULL AND sh.codigo_generacion != ''
              AND sh.sello_recepcion IS NOT NULL AND sh.sello_recepcion != ''
              AND sh.numero_control IS NOT NULL AND sh.numero_control != ''
              AND d.id IS NULL
            ORDER BY sh.id ASC
        `, [TARGET_COMPANY_ID]);

        if (missingSales.length === 0) {
            console.log('ℹ️ No hay ventas pendientes de restaurar en dtes para company_id=1.');
            conn.release();
            process.exit(0);
        }

        console.log(`Encontradas ${missingSales.length} venta(s) con sello de Hacienda pero sin fila en dtes.`);

        const [[tplRow]] = await conn.query(`
            SELECT json_original
            FROM dtes
            WHERE company_id = ? AND branch_id = 1 AND status = 'ACCEPTED' AND ambiente = '01' AND json_original IS NOT NULL
            ORDER BY id DESC
            LIMIT 1
        `, [TARGET_COMPANY_ID]);

        const tplJson = tplRow
            ? (typeof tplRow.json_original === 'string' ? JSON.parse(tplRow.json_original) : tplRow.json_original)
            : {};
        const emisorTemplate = tplJson.emisor || {};

        const saleIds = missingSales.map((s) => s.id);
        const custIds = Array.from(new Set(missingSales.map((s) => s.customer_id).filter(Boolean)));

        const [allItems] = await conn.query('SELECT * FROM sales_items WHERE sale_id IN (?) ORDER BY id ASC', [saleIds]);
        const [allPayments] = await conn.query('SELECT * FROM sales_payments WHERE sale_id IN (?) ORDER BY id ASC', [saleIds]);
        const [allCustomers] = custIds.length > 0
            ? await conn.query('SELECT * FROM customers WHERE id IN (?)', [custIds])
            : [[]];

        const itemsBySale = new Map();
        for (const it of allItems) {
            if (!itemsBySale.has(it.sale_id)) itemsBySale.set(it.sale_id, []);
            itemsBySale.get(it.sale_id).push(it);
        }
        const paysBySale = new Map();
        for (const p of allPayments) {
            if (!paysBySale.has(p.sale_id)) paysBySale.set(p.sale_id, []);
            paysBySale.get(p.sale_id).push(p);
        }
        const custMap = new Map(allCustomers.map((c) => [c.id, c]));

        await conn.beginTransaction();
        let inserted = 0;
        let skipped = 0;

        for (const sale of missingSales) {
            const [exists] = await conn.query(
                'SELECT id FROM dtes WHERE codigo_generacion = ? LIMIT 1',
                [sale.codigo_generacion]
            );
            if (exists.length > 0) {
                skipped += 1;
                continue;
            }

            const status = ['anulado', 'invalidado'].includes(String(sale.estado || '').toLowerCase())
                ? 'INVALIDADO'
                : 'ACCEPTED';
            const docType = String(sale.tipo_documento || '01').trim().padStart(2, '0');
            const items = itemsBySale.get(sale.id) || [];
            const payments = paysBySale.get(sale.id) || [];
            const customer = sale.customer_id ? custMap.get(sale.customer_id) : null;
            const jsonOriginal = buildReconstructedJson(sale, items, payments, customer, emisorTemplate);
            const fhProcesamientoStr = formatFhProcesamientoSV(sale.created_at, sale.hora_emision);
            const respuestaHacienda = {
                estado: 'PROCESADO',
                version: 2,
                ambiente: '01',
                codigoMsg: '001',
                versionApp: 2,
                clasificaMsg: '10',
                descripcionMsg: 'RECIBIDO',
                selloRecibido: sale.sello_recepcion,
                fhProcesamiento: fhProcesamientoStr,
                codigoGeneracion: sale.codigo_generacion,
                observaciones: ['Registro reconstruido desde sales_headers tras borrado en cascada de usuario_id=19']
            };
            const sqlCreatedAt = formatSqlDateTime(sale.created_at);

            await conn.query(
                `INSERT INTO dtes
                 (venta_id, codigo_generacion, numero_control, tipo_dte, company_id, branch_id, usuario_id,
                  status, ambiente, json_original, json_firmado, sello_recepcion, fh_procesamiento,
                  respuesta_hacienda, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, '01', ?, NULL, ?, ?, ?, ?)`,
                [
                    sale.id,
                    sale.codigo_generacion,
                    sale.numero_control,
                    docType,
                    sale.company_id,
                    sale.branch_id,
                    RESTORE_USER_ID,
                    status,
                    JSON.stringify(jsonOriginal),
                    sale.sello_recepcion,
                    sqlCreatedAt,
                    JSON.stringify(respuestaHacienda),
                    sqlCreatedAt
                ]
            );
            inserted += 1;
        }

        await conn.commit();
        console.log(`✅ Restauración completada: ${inserted} fila(s) insertadas, ${skipped} omitida(s).`);
        process.exit(0);
    } catch (error) {
        await conn.rollback();
        console.error('❌ Error en migración v659 (rollback ejecutado):', error);
        process.exit(1);
    } finally {
        conn.release();
    }
}

runMigration();
