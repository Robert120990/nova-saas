/**
 * DTE Generator Service
 */

const { v4: uuidv4 } = require('uuid');
const { generateControlNumber } = require('./dte/controlNumberService');
const { calculateItem, calculateTotals, applyMonthlyVatDriftCompensation, round, round4, round6, getAmountInWords } = require('../utils/calculations');
const { sanitizeText, cleanNumbers } = require('../utils/text');

function sanitizeNrc(value) {
    const clean = cleanNumbers(value || '');
    return /^\d{2,10}$/.test(clean) ? clean : null;
}
const { validateDTE } = require('../validators/schemaValidator');
const { getSchemaVersion } = require('../utils/versionMap');
const { getMHAmbiente } = require('../config/haciendaConfig');
const pool = require('../../config/db');

/**
 * Resuelve el código MH de país y su nombre consultando cat_020_pais.
 * Busca coincidencia exacta por code, luego por descripción, y si no encuentra
 * devuelve el primer código válido de la tabla.
 * Retorna { code, name }.
 */
async function resolveCountryCode(rawInput) {
    if (!rawInput) {
        return { code: 'US', name: 'Estados Unidos' };
    }

    const input = String(rawInput).trim();
    const upper = input.toUpperCase();

    // Map common aliases to 2-letter ISO code
    const aliases = {
        'USA': 'US',
        'EEUU': 'US',
        'EE UU': 'US',
        'ESTADOS UNIDOS': 'US',
        'EL SALVADOR': 'SV',
        'GUATEMALA': 'GT',
        'HONDURAS': 'HN',
        'NICARAGUA': 'NI',
        'COSTA RICA': 'CR',
        'PANAMA': 'PA',
        'MÉXICO': 'MX'
    };

    // Mapa de codigos numericos legacy (DIGESTYC) → ISO 2 letras
    // Hacienda solo acepta ISO 2 letras en #/receptor/codPais
    const legacyToISO = {
        '9303': 'AF', '9309': 'AL', '9310': 'DE', '9317': 'AD', '9319': 'AO',
        '9327': 'AG', '9330': 'DZ', '9333': 'AU', '9336': 'AT', '9348': 'BE',
        '9349': 'BZ', '9357': 'BO', '9363': 'BR', '9378': 'KH', '9387': 'CA',
        '9390': 'QA', '9393': 'TD', '9396': 'CL', '9399': 'CN', '9402': 'CY',
        '9405': 'CO', '9414': 'CD', '9417': 'KR', '9420': 'KP', '9423': 'CI',
        '9426': 'CR', '9432': 'CU', '9438': 'DK', '9444': 'EC', '9447': 'EG',
        '9450': 'AE', '9456': 'TG', '9462': 'SK', '9465': 'SI', '9468': 'ES',
        '9471': 'US', '9474': 'EE', '9477': 'ET', '9480': 'PH', '9483': 'FI',
        '9486': 'FJ', '9492': 'FR', '9495': 'GA', '9498': 'GM',
        // CA (Centroam\u00e9rica)
        '9501': 'HN', '9504': 'GH', '9510': 'GR', '9519': 'GU',
        '9522': 'GT', '9525': 'GY', '9528': 'GN', '9534': 'GQ',
        '9537': 'HT', '9540': 'HU', '9543': 'IN', '9546': 'ID', '9549': 'IQ',
        '9552': 'IR', '9555': 'IE', '9558': 'IS', '9561': 'IL', '9564': 'IT',
        '9567': 'JM', '9570': 'JP', '9573': 'JO', '9576': 'KE', '9582': 'KW',
        '9585': 'LB', '9591': 'LY', '9594': 'LI', '9597': 'LU', '9600': 'MK',
        '9603': 'MG', '9606': 'MY', '9609': 'MW', '9615': 'ML', '9618': 'MT',
        '9621': 'MA', '9627': 'MU', '9633': 'MX', '9636': 'MZ', '9639': 'MC',
        '9642': 'MN', '9651': 'NI', '9654': 'NE', '9657': 'NG', '9660': 'NO',
        '9663': 'NZ', '9669': 'OM', '9672': 'NL', '9675': 'PK', '9681': 'PA',
        '9684': 'PG', '9687': 'PY', '9690': 'PE', '9696': 'PL', '9699': 'PT',
        '9702': 'PR', '9705': 'GB', '9711': 'CZ', '9714': 'DO', '9720': 'RO',
        '9723': 'RU', '9729': 'AS', '9732': 'SM', '9735': 'LC', '9738': 'VC',
        '9744': 'ST', '9747': 'ZA', '9750': 'SE', '9753': 'CH', '9756': 'SD',
        '9759': 'SR', '9765': 'SY', '9768': 'SO', '9771': 'LK', '9774': 'TH',
        '9777': 'TW', '9780': 'TZ', '9789': 'TO', '9792': 'TT', '9795': 'TN',
        '9801': 'TR', '9807': 'UA', '9810': 'UG', '9813': 'UY', '9816': 'VU',
        '9819': 'VE', '9822': 'VN', '9825': 'YE', '9828': 'ZM', '9831': 'ZW',
        // C\u00f3digos de 3 d\u00edgitos u otros formatos
        '059': 'HN', '507': 'PA', '052': 'MX', '591': 'BO'
    };

    // Si el input es un c\u00f3digo num\u00e9rico legacy, convertir directamente a ISO
    if (legacyToISO[upper]) {
        const isoCode = legacyToISO[upper];
        const [isoRow] = await pool.query(
            'SELECT code, description FROM cat_020_pais WHERE code = ? LIMIT 1',
            [isoCode]
        );
        if (isoRow.length > 0) return { code: isoRow[0].code, name: isoRow[0].description };
        return { code: isoCode, name: isoCode };
    }

    const targetCode = aliases[upper] || upper;

    // 1. Coincidencia exacta por code \u2014 priorizar ISO (2 letras) si hay m\u00faltiples
    const [byCode] = await pool.query(
        'SELECT code, description FROM cat_020_pais WHERE code = ? ORDER BY LENGTH(code) ASC LIMIT 1',
        [targetCode]
    );
    if (byCode.length > 0) return { code: byCode[0].code, name: byCode[0].description };

    // 2. Coincidencia por descripci\u00f3n exacta \u2014 priorizar ISO
    const [byExactDesc] = await pool.query(
        'SELECT code, description FROM cat_020_pais WHERE UPPER(description) = ? ORDER BY LENGTH(code) ASC LIMIT 1',
        [upper]
    );
    if (byExactDesc.length > 0) return { code: byExactDesc[0].code, name: byExactDesc[0].description };

    // 3. Coincidencia por descripci\u00f3n parcial (solo si input tiene m\u00e1s de 3 letras) \u2014 priorizar ISO
    if (input.length > 3) {
        const [byDesc] = await pool.query(
            'SELECT code, description FROM cat_020_pais WHERE LOWER(description) LIKE ? ORDER BY LENGTH(code) ASC LIMIT 1',
            [`%${input.toLowerCase()}%`]
        );
        if (byDesc.length > 0) {
            return { code: byDesc[0].code, name: byDesc[0].description };
        }
    }

    // 4. Fallback: Estados Unidos
    return { code: 'US', name: 'Estados Unidos' };
}

/**
 * Resuelve el nombre oficial de actividad económica desde cat_019 por código.
 * Retorna null si no se encuentra para no alterar el flujo de generación.
 */
async function resolveActividadEconomica(codigoActividad) {
    if (!codigoActividad) return null;
    const cleanCod = String(codigoActividad).trim();
    const padded = cleanCod.length === 4 && /^\d+$/.test(cleanCod) ? cleanCod.padStart(5, '0') : cleanCod;
    try {
        const [rows] = await pool.query(
            'SELECT description FROM cat_019_actividad_economica WHERE code = ? OR code = ?',
            [cleanCod, padded]
        );
        return rows.length > 0 ? rows[0].description : null;
    } catch (err) {
        console.warn('[DTE-Generator] Error resolviendo actividad económica:', err.message);
        return null;
    }
}

let cat008Cache = null;
let cat008CacheTime = 0;
async function getCat008Distritos() {
    const now = Date.now();
    if (!cat008Cache || (now - cat008CacheTime) > 300000) {
        try {
            const [rows] = await pool.query('SELECT code, dep_code, muni_code, description FROM cat_008_distrito');
            cat008Cache = rows || [];
            cat008CacheTime = now;
        } catch (e) {
            console.warn('[DTE-API] Error cargando cat_008_distrito:', e.message);
            cat008Cache = [];
        }
    }
    return cat008Cache;
}

/**
 * Valida y asegura que la combinación de departamento, municipio y distrito
 * sea 100% válida en el catálogo oficial CAT-008, evitando rechazos de Hacienda.
 */
async function validateAndFixReceptorAddress(depto, muni, dist, complemento = '') {
    const distritos = await getCat008Distritos();
    let rawDepto = String(depto || '06').replace(/\D/g, '').slice(-2).padStart(2, '0');
    if (rawDepto === '00' || parseInt(rawDepto) > 14) rawDepto = '06';

    let rawMuni = String(muni || '01').replace(/\D/g, '').slice(-2).padStart(2, '0');
    let rawDist = String(dist || '01').replace(/\D/g, '').slice(-2).padStart(2, '0');

    // 1. Terna exacta válida
    const exact = distritos.find(d => d.dep_code === rawDepto && d.muni_code === rawMuni && d.code === rawDist);
    if (exact) return { departamento: rawDepto, municipio: rawMuni, distrito: rawDist };

    // 2. Si el distrito coincide con algún distrito de ese depto, usar su muni_code real
    const distInDep = distritos.find(d => d.dep_code === rawDepto && d.code === rawDist);
    if (distInDep) {
        return { departamento: rawDepto, municipio: distInDep.muni_code, distrito: distInDep.code };
    }

    // 3. Si la dirección menciona algún distrito de ese depto
    const dir = String(complemento || '').toLowerCase();
    const depDistricts = distritos.filter(d => d.dep_code === rawDepto);
    for (const d of depDistricts) {
        if (d.description.length >= 4 && dir.includes(d.description.toLowerCase())) {
            return { departamento: rawDepto, municipio: d.muni_code, distrito: d.code };
        }
    }

    // 4. Si el municipio tiene distritos válidos
    const muniDistricts = distritos.filter(d => d.dep_code === rawDepto && d.muni_code === rawMuni);
    if (muniDistricts.length > 0) {
        const cabecera = muniDistricts.find(d => d.code === '14' || d.description.includes('SAN SALVADOR') || d.description.includes('SANTA TECLA') || d.description.includes('SANTA ANA') || d.description.includes('SAN MIGUEL') || d.description.includes('AHUACHAP') || d.description.includes('SONSONATE'));
        return { departamento: rawDepto, municipio: rawMuni, distrito: (cabecera || muniDistricts[0]).code };
    }

    // 5. Fallback a San Salvador Centro
    if (rawDepto === '06') {
        return { departamento: '06', municipio: '23', distrito: '14' };
    }

    const firstOfDep = depDistricts[0] || { muni_code: '01', code: '01' };
    return { departamento: rawDepto, municipio: firstOfDep.muni_code, distrito: firstOfDep.code };
}

// CR (07): totales específicos para comprobante de retención
function calculateTotalsCR(items) {
    let totalSujeto = 0;
    let totalRetenido = 0;
    items.forEach(item => {
        totalSujeto += parseFloat(item.montoSujetoGrav) || 0;
        totalRetenido += parseFloat(item.ivaRetenido) || 0;
    });
    return {
        totalSujetoRetencion: round(totalSujeto),
        totalIva: 0,
        totalIVAretenido: round(totalRetenido),
        totalIVAretenidoLetras: getAmountInWords(round(totalRetenido))
    };
}

// FSE (14): totales específicos para Factura de Sujeto Excluido
function calculateTotalsFSE(items, payload = {}) {
    let totalCompra = 0;
    let totalDescu = 0;
    items.forEach(item => {
        totalCompra += parseFloat(item.compra) || 0;
        totalDescu += parseFloat(item.montoDescu) || 0;
    });
    totalCompra = round(totalCompra);
    const descu = round(parseFloat(payload.descuento_general || payload.descu || 0));
    totalDescu = round(totalDescu + descu);
    const subTotal = round(Math.max(0, totalCompra - descu));

    // Retención de Renta: 10% en servicios, o especificado en payload
    let reteRenta = 0;
    if (payload.reteRenta !== undefined && payload.reteRenta !== null) {
        reteRenta = round(parseFloat(payload.reteRenta));
    } else if (payload.retencion_renta !== undefined && payload.retencion_renta !== null) {
        reteRenta = round(parseFloat(payload.retencion_renta));
    } else if (payload.retencion !== undefined && payload.retencion !== null && parseFloat(payload.retencion) > 0) {
        reteRenta = round(parseFloat(payload.retencion));
    } else {
        // Cálculo automático: 10% si los ítems son de tipo 2 (Servicios)
        let totalServicios = 0;
        items.forEach(item => {
            if (parseInt(item.tipoItem) === 2) {
                totalServicios += parseFloat(item.compra) || 0;
            }
        });
        if (totalServicios > 0) {
            reteRenta = round(totalServicios * 0.10);
        }
    }

    const totalPagar = round(Math.max(0, subTotal - reteRenta));
    return {
        totalCompra,
        descu,
        totalDescu,
        subTotal,
        reteRenta,
        totalPagar,
        totalLetras: getAmountInWords(totalPagar)
    };
}

/**
 * Computes the cumulative monthly CCF VAT drift for a company:
 * SUM(total_iva) - (SUM(total_gravado) * ivaRate/100) for accepted/contingency docs.
 * Returns 0 defensively if the query fails so emission is never blocked.
 */
async function getCurrentMonthCcfVatDrift(companyId, fecEmi, ivaRate = 13) {
    try {
        if (!companyId || !fecEmi || !/^\d{4}-\d{2}-\d{2}$/.test(String(fecEmi))) {
            return 0;
        }
        const monthStart = `${String(fecEmi).slice(0, 7)}-01`;
        const [rows] = await pool.query(
            `SELECT
                COALESCE(SUM(CASE WHEN tipo_documento = '05' THEN -total_gravado ELSE total_gravado END), 0) AS sum_grav,
                COALESCE(SUM(CASE WHEN tipo_documento = '05' THEN -total_iva ELSE total_iva END), 0) AS sum_iva
             FROM sales_headers
             WHERE company_id = ?
               AND fecha_emision >= ?
               AND fecha_emision <= ?
               AND tipo_documento IN ('03', '05', '06')
               AND estado NOT IN ('ANULADO', 'invalidado')
               AND (sello_recepcion IS NOT NULL OR estado = 'contingencia')`,
            [companyId, monthStart, fecEmi]
        );
        const sumGrav = parseFloat(rows[0]?.sum_grav) || 0;
        const sumIva = parseFloat(rows[0]?.sum_iva) || 0;
        return round(sumIva - (sumGrav * (ivaRate / 100)));
    } catch (err) {
        console.warn('[DTE-Generator] Error computing monthly VAT drift:', err.message);
        return 0;
    }
}

async function generateDTE(payload) {
    const { tipoDte, companyId, branchId, userId, items, receptor, identificacionExtra = {} } = payload;

    // 1. Get Company and Branch Data
    const [companyRows] = await pool.query('SELECT * FROM companies WHERE id = ?', [companyId]);
    const [branchRows] = await pool.query('SELECT * FROM branches WHERE id = ? AND company_id = ?', [branchId, companyId]);

    if (companyRows.length === 0 || branchRows.length === 0) {
        throw new Error('Empresa o sucursal no encontrada');
    }

    const company = companyRows[0];
    const branch = branchRows[0];

    // Obtener configuración de impuestos
    const [taxRows] = await pool.query('SELECT iva_rate FROM tax_configurations WHERE company_id = ?', [companyId]);
    const ivaRate = taxRows.length > 0 ? parseFloat(taxRows[0].iva_rate) : 13;

    // Ambiente efectivo: permite forzar estrictamente a Pruebas ('00'), nunca a Producción ('01')
    const effectiveAmbiente = payload.forceAmbiente === '00'
        ? '00'
        : getMHAmbiente(branch.ambiente || company.ambiente);

    // Verificar contingencia activa (aislada por ambiente para que pruebas de contingencia no afecten Producción)
    const contingencyEnvCondition = effectiveAmbiente === '00'
        ? ` AND ambiente = '00'`
        : ` AND (ambiente IS NULL OR ambiente = '01')`;
    const [contRows] = await pool.query(
        `SELECT id, tipo_contingencia, motivo FROM dte_contingencies WHERE company_id = ? AND (branch_id = ? OR branch_id IS NULL) AND estado = ?${contingencyEnvCondition} ORDER BY id DESC LIMIT 1`,
        [companyId, branchId || null, 'OPEN']
    );
    const activeContingency = contRows.length > 0 ? contRows[0] : null;

    // 2. Generate Identificacion
    const codigoGeneracion = identificacionExtra.codigoGeneracion || uuidv4().toUpperCase();
    const emisorAdic = payload.emisor_adicional || {};
    const codPuntoVentaMH = emisorAdic.codPuntoVentaMH || '001';
    const effectiveTipoEstab = (branch.es_casa_matriz && (!branch.tipo_establecimiento || branch.tipo_establecimiento === '01'))
        ? '02'
        : (branch.tipo_establecimiento || '01');
    let numeroControl = identificacionExtra.numeroControl || null;
    if (!payload.skipControlNumber || !numeroControl) {
        const controlResult = await generateControlNumber(
            tipoDte,
            companyId,
            effectiveTipoEstab,
            branch.codigo_mh || String(branch.codigo || '1'),
            codPuntoVentaMH,
            effectiveAmbiente
        );
        numeroControl = controlResult.numero_control;
    }
    const now = new Date();
    // Force El Salvador timezone for Hacienda compliance
    const fecEmi = now.toLocaleDateString('en-CA', { timeZone: 'America/El_Salvador' });
    const horEmi = now.toLocaleTimeString('en-GB', { timeZone: 'America/El_Salvador' }).substring(0, 8);

    // Versioning according to Normativa V2.0 (2026)
    const version = getSchemaVersion(tipoDte);

    const identificacion = {
        version: version,
        ambiente: effectiveAmbiente,
        tipoDte: tipoDte,
        numeroControl: numeroControl,
        codigoGeneracion: codigoGeneracion,
        tipoModelo: activeContingency ? 2 : 1,
        tipoOperacion: activeContingency ? 2 : 1,
        tipoContingencia: activeContingency ? activeContingency.tipo_contingencia : null,
        motivoContin: activeContingency?.motivo ? String(activeContingency.motivo).trim().substring(0, 500) : null,
        fecEmi: fecEmi,
        horEmi: horEmi,
        tipoMoneda: 'USD',
        ...identificacionExtra
    };

    // Si hay contingencia activa y tipo=5, poner motivo
    if (activeContingency && activeContingency.tipo_contingencia === 5) {
        identificacion.motivoContin = activeContingency.motivo || 'Contingencia';
    }

    // NC (05) y ND (06): fusion requerida por schema v4
    if (tipoDte === '05' || tipoDte === '06') {
        identificacion.fusion = null;
    }

    // 3. Emisor - Validating and padding address codes
    const deptCode = String(branch.departamento || '06').padStart(2, '0');
    const munCode = String(branch.municipio || '01').padStart(2, '0');

    const distritoEmisor = emisorAdic.distrito || branch.distrito;
    if (!distritoEmisor) {
        throw new Error(`La sucursal "${branch.nombre || branch.codigo}" no tiene un distrito asignado. Asigne un distrito antes de emitir el DTE.`);
    }
    if (!/^\d+$/.test(distritoEmisor)) {
        throw new Error(`La sucursal "${branch.nombre || branch.codigo}" tiene un distrito inválido: "${distritoEmisor}". Debe ser un código numérico del catálogo CAT-008 (ej. 13 para San Martín).`);
    }

    // Descripción oficial de actividad económica: si el emisor no envía una
    // descripción propia, se resuelve desde cat_019 por codigo_actividad
    const resolvedCodActividad = company.codigo_actividad || '47300';
    let emisorDescActividad = emisorAdic.descActividad || company.actividad_economica || '';
    if (!emisorDescActividad) {
        const oficial = await resolveActividadEconomica(resolvedCodActividad);
        if (oficial) emisorDescActividad = oficial;
    }

    const emisor = {
        nit: cleanNumbers(company.nit),
        nrc: cleanNumbers(company.nrc),
        nombre: sanitizeText(company.razon_social),
        codActividad: resolvedCodActividad,
        descActividad: sanitizeText(emisorDescActividad || 'Actividad no definida'),
        nombreComercial: sanitizeText(company.nombre_comercial || company.razon_social),
        direccion: {
            departamento: deptCode,
            municipio: munCode,
            distrito: String(distritoEmisor).padStart(2, '0'),
            complemento: sanitizeText(branch.direccion || 'Direccion no definida').substring(0, 200)
        },
        telefono: cleanNumbers(branch.telefono || '22222222').substring(0, 30),
        correo: branch.correo || 'emisor@example.com'
    };

    // En DTE-14, Hacienda NO permite nombreComercial en el emisor
    if (tipoDte === '14') {
        delete emisor.nombreComercial;
    }

    // Estos campos NO van en Nota de Crédito (05) ni Nota de Débito (06)
    if (tipoDte !== '05' && tipoDte !== '06') {
        emisor.codEstable = String(branch.codigo_mh || branch.codigo || '1').trim().slice(0, 4).padStart(4, '0');
        emisor.codPuntoVenta = String(codPuntoVentaMH || '0001').padStart(4, '0');
    }

    // FEX: agregar campos requeridos por Hacienda en el emisor
    if (tipoDte === '11') {
        const expData = payload.exportacion || {};
        // tipoItemExpor: integer según catálogo CAT-011 (1=Bienes, 2=Servicios, 3=Bienes y Servicios)
        emisor.tipoItemExpor = parseInt(expData.tipoItemExpor) || 1;
        // Recinto fiscal: 2 dígitos. Para Bienes (1), si no viene especificado, por defecto '00' (no aplica/aduana interior)
        if (expData.recintoFiscal && String(expData.recintoFiscal).length === 2) {
            emisor.recintoFiscal = String(expData.recintoFiscal);
        } else if (emisor.tipoItemExpor === 1) {
            emisor.recintoFiscal = '00';
        } else {
            emisor.recintoFiscal = null;
        }
        // tipoRegimen (CAT-033): para Bienes (1), Hacienda exige régimen válido (EX-1 = Exportación Definitiva).
        // NUNCA enviar null en Bienes.
        const validTipoRegimen = ['EX-1', 'EX-2', 'EX-3', 'TA-1'];
        const inputTipoRegimen = String(expData.tipoRegimen || '').trim().toUpperCase();
        if (validTipoRegimen.includes(inputTipoRegimen)) {
            emisor.tipoRegimen = inputTipoRegimen;
        } else if (inputTipoRegimen === 'EX' || emisor.tipoItemExpor === 1) {
            emisor.tipoRegimen = 'EX-1';
        } else {
            delete emisor.tipoRegimen;
        }
        // regimen (CAT-028): Régimen aduanero específico (ej: '1000.000').
        // 'EX-1', 'EX', etc. corresponden a CAT-033 (tipoRegimen), NO a CAT-028 (regimen).
        // Si no se proporciona un código aduanero específico de CAT-028, DEBE ser null.
        const rawRegimen = expData.regimen ? String(expData.regimen).trim().toUpperCase() : null;
        if (rawRegimen && !['EX-1', 'EX-2', 'EX-3', 'TA-1', 'EX'].includes(rawRegimen) && rawRegimen.length >= 4) {
            emisor.regimen = rawRegimen.substring(0, 13);
        } else {
            emisor.regimen = null;
        }
    }

    // 4. Items (Cuerpo Documento)
    // --- CR (07) manejo especial: items son referencias a documentos con retención ---
    let corpoItems;
    let totals;
    let pagos;
    let resumenTaxes = [];
    let computedTotalNoGravado = 0;

    if (tipoDte === '07') {
        const currentPeriod = fecEmi.substring(0, 7);
        for (const item of (items || [])) {
            const docDate = String(item.fechaEmision || item.emissionDate || item.emission_date || item.fecEmi || '').substring(0, 10);
            if (docDate && docDate.substring(0, 7) !== currentPeriod) {
                const docNum = item.numDocumento || item.docNumber || item.doc_number || item.numeroDocumento || 'sin número';
                throw new Error(`El documento a retener (${docNum}) tiene fecha ${docDate} fuera del período tributario actual (${currentPeriod}). Hacienda rechaza comprobantes de retención para documentos de otros meses.`);
            }
        }
        corpoItems = (items || []).map((item, index) => ({
            numItem: index + 1,
            tipoDte: String(item.tipoDte || item.docType || item.doc_type || '03'),
            tipoGeneracion: parseInt(item.tipoGeneracion ?? item.tipoDoc) || 1,
            numeroDocumento: String(item.numDocumento || item.docNumber || item.doc_number || item.numeroDocumento || ''),
            fechaEmision: item.fechaEmision || item.emissionDate || item.emission_date || item.fecEmi || '',
            montoSujetoGrav: round(parseFloat(item.montoSujetoGrav || item.montoSujeto || item.ventaGravada || 0)),
            codigoRetencionMH: String(item.codigoRetencionMH || item.codigoRetencion || '22'),
            ivaRetenido: round(parseFloat(item.ivaRetenido || 0)),
            descripcion: sanitizeText(item.descripcion || `RETENCION AL DOCUMENTO ${item.numDocumento || item.docNumber || item.doc_number || ''}`)
        }));
        totals = calculateTotalsCR(corpoItems);
        pagos = [];
    } else if (tipoDte === '14') {
        const uniMedidaMap = {
            'unidad': 59, 'unidades': 59, 'servicio': 59,
            'kilogramo': 1, 'kilogramos': 1, 'libra': 11, 'libras': 11,
            'onza': 12, 'onzas': 12, 'litro': 2, 'litros': 2,
            'galon': 55, 'galones': 55, 'metro': 3, 'metros': 3
        };

        corpoItems = (items || []).map((item, index) => {
            const cant = parseFloat(item.cantidad) || 1;
            const precio = parseFloat(item.precioUnitario ?? item.precio_unitario ?? item.precio ?? item.total ?? 0);
            const descu = parseFloat(item.montoDescu ?? item.monto_descuento ?? item.descuento ?? 0);
            const compraVal = round(Math.max(0, (cant * precio) - descu));
            const uni = typeof item.uniMedida === 'number'
                ? item.uniMedida
                : (typeof item.unidad_medida === 'number' ? item.unidad_medida : (uniMedidaMap[(item.unidad_medida || '').toLowerCase()] || 59));

            return {
                numItem: index + 1,
                tipoItem: parseInt(item.tipoItem ?? item.tipo_item) || 1, // 1: Bienes, 2: Servicios
                cantidad: round(cant),
                codigo: item.codigo ? String(item.codigo).trim().substring(0, 25) : null,
                uniMedida: uni,
                descripcion: sanitizeText(item.descripcion || item.nombre || 'Compra / Servicio').substring(0, 1500),
                precioUni: round4(precio),
                montoDescu: round(descu),
                compra: compraVal
            };
        });

        totals = calculateTotalsFSE(corpoItems, payload);

        const rawPagos = Array.isArray(payload.pagos) && payload.pagos.length > 0
            ? payload.pagos
            : [{ codigo: String(payload.condicionOperacion || 1) === '2' ? '13' : '01', montoPago: totals.totalPagar }];

        pagos = rawPagos.map(p => ({
            codigo: String(p.codigo || '01').padStart(2, '0'),
            montoPago: round(parseFloat(p.montoPago ?? p.monto ?? totals.totalPagar)),
            referencia: p.referencia ? String(p.referencia).substring(0, 50) : null,
            plazo: p.plazo || null,
            periodo: p.periodo != null ? parseFloat(p.periodo) : null
        }));

        if (pagos.length === 1) {
            pagos[0].montoPago = totals.totalPagar;
        } else if (pagos.length > 1) {
            let pSum = 0;
            for (let i = 0; i < pagos.length - 1; i++) {
                pSum = round(pSum + pagos[i].montoPago);
            }
            pagos[pagos.length - 1].montoPago = round(Math.max(0, totals.totalPagar - pSum));
        }
    } else {
        // --- Standard items mapping para todos los demás DTEs ---
        // Mapeo detallado de unidades de medida (Catálogo 014)
    const uniMedidaMap = {
        'unidad': 59,
        'unidades': 59,
        'servicio': 59,
        'kilogramo': 1,
        'kilogramos': 1,
        'libra': 11,
        'libras': 11,
        'onza': 12,
        'onzas': 12,
        'litro': 2,
        'litros': 2,
        'galon': 55,
        'galones': 55,
        'metro': 3,
        'metros': 3,
        'pulgada': 19,
        'pulgadas': 19,
        'pie': 17,
        'pies': 17,
        'yarda': 18,
        'yardas': 18
    };

    const globalNoGravado = round(parseFloat(payload.totalNoGravado ?? payload.propina ?? payload.tip ?? payload.tip_amount ?? payload.header?.totalNoGravado ?? payload.header?.propina ?? payload.header?.tip_amount ?? 0) || 0);
    const hasItemLevelNoGravado = Array.isArray(items) && items.some(it => parseFloat(it.noGravado ?? it.no_gravado ?? 0) > 0);
    const payloadRet = round(parseFloat(payload.retencion ?? payload.header?.total_retencion ?? payload.header?.iva_retenido ?? 0) || 0);
    const payloadPerc = round(parseFloat(payload.percepcion ?? payload.header?.total_percepcion ?? payload.header?.iva_percibido ?? 0) || 0);

    corpoItems = items.map((item, index) => {
        let itemNoGravado = 0;
        if (hasItemLevelNoGravado) {
            itemNoGravado = round(parseFloat(item.noGravado ?? item.no_gravado ?? 0) || 0);
        } else if (index === 0 && globalNoGravado > 0) {
            itemNoGravado = globalNoGravado;
        }

        const calcItem = calculateItem(item, tipoDte, ivaRate);
        
        // Detectar galones para combustible automáticamente si la descripción lo sugiere
        const desc = (item.descripcion || '').toLowerCase();
        let defaultUni = 59;
        if (desc.includes('gasolin') || desc.includes('diesel') || desc.includes('combust')) {
            defaultUni = 55; // Galones (común en El Salvador para combustible)
        }

        const uniMedida = typeof item.unidad_medida === 'number' 
            ? item.unidad_medida 
            : (uniMedidaMap[(item.unidad_medida || '').toLowerCase()] || defaultUni);

        // Asegurar que los tributos sean un arreglo de STRINGS (códigos) para el cuerpo del documento
        let itemTributos = item.tributos || (item.exento ? [] : ["20"]);
        if (Array.isArray(itemTributos)) {
            // Filtrar y limpiar para evitar "VALOR NO VALIDO"
            itemTributos = itemTributos
                .map(t => typeof t === 'object' ? t.codigo : String(t))
                .filter(t => t && t !== 'null' && t !== 'undefined' && t.trim() !== '');

            // FOVIAL (D1) y COTRANS (C8) SI van en el cuerpoDocumento (consistente con el resumen)
            // Hacienda rechaza con "ERROR NO CATALOGADO" si el resumen los declara y el ítem no.

            // Eliminar duplicados
            itemTributos = [...new Set(itemTributos)];
        }

        // Ítem gravado: asegurar que el IVA (20) esté declarado en los tributos del ítem
        // Usar el valor calculado (calcItem) — el payload puede omitir venta_gravada (ver dte.service.js)
        const hasLineAmount = parseFloat(calcItem.ventaGravada || 0) > 0 || parseFloat(calcItem.ventaExenta || 0) > 0 || parseFloat(calcItem.ventaNoSuj || 0) > 0;
        if (!item.exento && itemTributos.length > 0 && !itemTributos.includes('20') &&
            parseFloat(calcItem.ventaGravada || 0) > 0) {
            itemTributos = ['20', ...itemTributos];
        }

        // Ítem gravado con monto > 0 sin tributos: el esquema exige mínimo 1 (minItems) — forzar IVA
        if (!item.exento && itemTributos.length === 0 && parseFloat(calcItem.ventaGravada || 0) > 0) {
            itemTributos = ['20'];
        }
        // Ítem informativo en $0.00 (ej. transporte): sin tributos gravados
        if (!hasLineAmount) {
            itemTributos = [];
        }

        const rawRelatedDocs = (payload.documentoRelacionado && payload.documentoRelacionado.length > 0)
            ? payload.documentoRelacionado
            : [];
        const relatedDocs = (tipoDte === '01' || tipoDte === '03')
            ? rawRelatedDocs.filter(doc => ['04', '09'].includes(String(doc.tipoDocumento || doc.doc_type || '').trim().padStart(2, '0')))
            : rawRelatedDocs;
        const relatedDocNums = new Set(
            relatedDocs.map(doc => String(doc.numeroDocumento || doc.doc_number || doc.numDocumento || '').trim().toUpperCase()).filter(Boolean)
        );
        const firstRelatedNum = relatedDocs.length > 0
            ? String(relatedDocs[0].numeroDocumento || relatedDocs[0].doc_number || '').trim().toUpperCase()
            : null;

        let itemNumeroDoc = item.referencedDoc ? String(item.referencedDoc).trim().toUpperCase() : null;
        if (tipoDte === '05' || tipoDte === '06') {
            // En Nota de Crédito y Débito, el número de documento de cada ítem DEBE coincidir con documentoRelacionado
            if (relatedDocs.length === 1 || !itemNumeroDoc) {
                itemNumeroDoc = firstRelatedNum;
            }
        } else if ((tipoDte === '01' || tipoDte === '03') && itemNumeroDoc && !relatedDocNums.has(itemNumeroDoc)) {
            itemNumeroDoc = null;
        }

        let itemFinalTributos;
        if (tipoDte === '04') {
            // Nota de Remisión: si el ítem genera venta gravada, debe declarar el tributo (IVA 20)
            // Si es un traslado sin valor comercial (precio 0 / ventaGravada 0) o exento sin tributos, debe ser null
            const hasGravada = parseFloat(calcItem.ventaGravada || 0) > 0;
            if (hasGravada) {
                itemFinalTributos = (itemTributos && itemTributos.length > 0) ? itemTributos : ['20'];
            } else if (itemTributos && itemTributos.length > 0 && !itemTributos.every(t => t === '20')) {
                itemFinalTributos = itemTributos;
            } else {
                itemFinalTributos = null;
            }
        } else if (tipoDte === '11') {
            // FEX: Hacienda exige declarar el tributo C3 (IVA exportaciones 0%)
            itemFinalTributos = (itemTributos && itemTributos.length > 0 && !itemTributos.includes('20'))
                ? itemTributos
                : ['C3'];
        } else if (tipoDte === '03' || tipoDte === '05' || tipoDte === '06') {
            itemFinalTributos = (itemTributos && itemTributos.length > 0) ? itemTributos : null;
        } else if (tipoDte === '01') {
            // Taxable Factura (01) prices already include IVA, FOVIAL, and COTRANS.
            // Exempt fuel items, however, arrive net of FOVIAL/COTRANS and must declare D1/C8.
            const isItemExento = Boolean(item.exento || item.tipoItem === 2) ||
                (parseFloat(calcItem.ventaExenta || 0) > 0 && parseFloat(calcItem.ventaGravada || 0) === 0);
            const exemptFuelCodes = itemTributos.filter(t => t === 'D1' || t === 'C8');
            itemFinalTributos = (isItemExento && exemptFuelCodes.length > 0) ? exemptFuelCodes : null;
        } else {
            itemFinalTributos = (item.tipoItem === 1 || !item.tipoItem) ? null : itemTributos;
        }

        const baseItem = {
            numItem: index + 1,
            tipoItem: item.tipoItem || 1, // 1: Gravada
            numeroDocumento: itemNumeroDoc || (tipoDte === '05' || tipoDte === '06' ? firstRelatedNum : null),
            cantidad: round4(item.cantidad),
            codigo: item.codigo || `P-${index + 1}`,
            codTributo: item.codTributo || null,
            uniMedida: uniMedida,
            descripcion: sanitizeText(item.descripcion),
            precioUni: round6(calcItem.precioUnitario),
            montoDescu: round(calcItem.montoDescu),
            ventaNoSuj: round(calcItem.ventaNoSuj),
            ventaExenta: round(calcItem.ventaExenta),
            ventaGravada: round(calcItem.ventaGravada),
            tributos: itemFinalTributos
        };

        if (tipoDte === '11') {
            // FEX v3 exige tipoItem, numeroDocumento y codTributo. VentaNoSuj y VentaExenta no van en el schema
            delete baseItem.ventaNoSuj;
            delete baseItem.ventaExenta;
            baseItem.noGravado = itemNoGravado;
        } else if (tipoDte !== '05' && tipoDte !== '06' && tipoDte !== '04') {
            baseItem.psv = 0;
            baseItem.noGravado = itemNoGravado;
        }

        if (tipoDte === '05' || tipoDte === '06') {
            baseItem.noGravado = itemNoGravado;
            const itemVentaGrav = round(calcItem.ventaGravada || 0);
            baseItem.totalIva = 0;
            baseItem.ivaRete = (payloadRet > 0 && itemVentaGrav > 0) ? round(itemVentaGrav * 0.01) : 0;
            baseItem.ivaPerci = (payloadPerc > 0 && itemVentaGrav > 0) ? round(itemVentaGrav * 0.01) : 0;
        }

        if (tipoDte === '01') {
            baseItem.ivaItem = round6(calcItem.ivaItem || 0);
        }

        return baseItem;
    });

    computedTotalNoGravado = (corpoItems || []).reduce((acc, it) => round(acc + (it.noGravado || 0)), 0);

    if (tipoDte === '05' || tipoDte === '06') {
        if (payloadRet > 0) {
            const sumRete = (corpoItems || []).reduce((acc, it) => round(acc + (it.ivaRete || 0)), 0);
            const diffRete = round(payloadRet - sumRete);
            if (Math.abs(diffRete) > 0) {
                for (let i = corpoItems.length - 1; i >= 0; i--) {
                    if (corpoItems[i].ventaGravada > 0) {
                        corpoItems[i].ivaRete = round(corpoItems[i].ivaRete + diffRete);
                        break;
                    }
                }
            }
        }
        if (payloadPerc > 0) {
            const sumPerci = (corpoItems || []).reduce((acc, it) => round(acc + (it.ivaPerci || 0)), 0);
            const diffPerci = round(payloadPerc - sumPerci);
            if (Math.abs(diffPerci) > 0) {
                for (let i = corpoItems.length - 1; i >= 0; i--) {
                    if (corpoItems[i].ventaGravada > 0) {
                        corpoItems[i].ivaPerci = round(corpoItems[i].ivaPerci + diffPerci);
                        break;
                    }
                }
            }
        }
    }
        } // Fin del else (tipoDte !== '07')

    // 5. Resumen
    if (tipoDte !== '07' && tipoDte !== '14') {
    const calculatedItems = items.map(item => calculateItem(item, tipoDte, ivaRate));
    
    // Para Crédito Fiscal (03) y Nota de Crédito (05) con combustible, FOVIAL (D1) y COTRANS (C8)
    // se reportan como tributos del resumen. Ya se quitaron del precio en calculateItem (base + IVA
    // correctos) y aquí se suman al total, de modo que totalPagar = base + IVA + FOVIAL + COTRANS.
    // En los demás DTEs (01, 04, 11) se mantienen fuera del resumen oficial.
    const isCalculatedItemExento = (it) => Boolean(it.exento || it.tipoItem === 2) ||
        (parseFloat(it.ventaExenta || 0) > 0 && parseFloat(it.ventaGravada || 0) === 0);

    const taxMap = {};
    (payload.taxes || []).forEach(t => {
        if (t && t.codigo) taxMap[t.codigo] = t;
    });
    const itemFuelTax = { D1: 0, C8: 0 };
    const exemptFuelTax = { D1: 0, C8: 0 };
    if (tipoDte === '03' || tipoDte === '05' || tipoDte === '06') {
        calculatedItems.forEach(it => {
            (it.tributos || []).forEach(t => {
                if (t && typeof t === 'object') {
                    const v = parseFloat(t.valor) || 0;
                    if (t.codigo === 'D1') itemFuelTax.D1 += v;
                    else if (t.codigo === 'C8') itemFuelTax.C8 += v;
                }
            });
        });
    } else if (tipoDte === '01') {
        calculatedItems.forEach(it => {
            if (!isCalculatedItemExento(it)) return;
            (it.tributos || []).forEach(t => {
                if (t && typeof t === 'object') {
                    const v = parseFloat(t.valor) || 0;
                    if (t.codigo === 'D1') exemptFuelTax.D1 += v;
                    else if (t.codigo === 'C8') exemptFuelTax.C8 += v;
                }
            });
        });
        const allItemsExento = calculatedItems.length > 0 && calculatedItems.every(isCalculatedItemExento);
        if (allItemsExento) {
            if (exemptFuelTax.D1 === 0 && taxMap['D1']) {
                exemptFuelTax.D1 = parseFloat(taxMap['D1'].valor) || 0;
            }
            if (exemptFuelTax.C8 === 0 && taxMap['C8']) {
                exemptFuelTax.C8 = parseFloat(taxMap['C8'].valor) || 0;
            }
        }
    }
    resumenTaxes = (payload.taxes || [])
        .filter(t => t && t.codigo && t.codigo !== '20')
        .filter(t => (tipoDte === '03' || tipoDte === '05' || tipoDte === '06') || (t.codigo !== 'D1' && t.codigo !== 'C8'));
    // Fallback por ítem (cubre retransmisiones que no envían taxes de cabecera)
    if (tipoDte === '03' || tipoDte === '05' || tipoDte === '06') {
        if (!taxMap['D1'] && itemFuelTax.D1 > 0) {
            resumenTaxes.push({ codigo: 'D1', descripcion: 'FEFE (FOVIAL)', valor: round(itemFuelTax.D1) });
        }
        if (!taxMap['C8'] && itemFuelTax.C8 > 0) {
            resumenTaxes.push({ codigo: 'C8', descripcion: 'COTRANS', valor: round(itemFuelTax.C8) });
        }
    } else if (tipoDte === '01') {
        if (exemptFuelTax.D1 > 0) {
            resumenTaxes.push({ codigo: 'D1', descripcion: 'FEFE (FOVIAL)', valor: round(exemptFuelTax.D1) });
        }
        if (exemptFuelTax.C8 > 0) {
            resumenTaxes.push({ codigo: 'C8', descripcion: 'COTRANS', valor: round(exemptFuelTax.C8) });
        }
    }
    const generalDiscount = payload.descuento_general ?? payload.descuentoGeneral ?? payload.header?.descuento_general ?? 0;
    const generalDiscountPercentage = payload.porcentajeDescuento ?? payload.porcentaje_descuento ?? payload.header?.porcentajeDescuento ?? payload.header?.porcentaje_descuento ?? null;
    totals = calculateTotals(calculatedItems, resumenTaxes, tipoDte, generalDiscount, ivaRate, generalDiscountPercentage);

    if (tipoDte === '03' && totals.totalGravada >= 1.00 && totals.descuGravada === 0 && totals.montoPorIVA > 0) {
        const monthlyVatDrift = typeof payload.monthlyVatDriftOverride === 'number'
            ? payload.monthlyVatDriftOverride
            : await getCurrentMonthCcfVatDrift(companyId, fecEmi, ivaRate);
        const driftResult = applyMonthlyVatDriftCompensation({
            tipoDte,
            corpoItems,
            totals,
            monthlyVatDrift,
            ivaRate
        });
        if (driftResult.applied) {
            console.log(
                `[DTE-Generator] VAT drift compensation applied (drift=${monthlyVatDrift.toFixed(2)}, ` +
                `gravDelta=${driftResult.gravDelta}, ivaDelta=${driftResult.ivaDelta}, item=${driftResult.targetNumItem})`
            );
        }
    }
    
    // Payments mapping
    const rawPagos = (Array.isArray(payload.pagos) && payload.pagos.length > 0)
        ? payload.pagos
        : [
            {
                codigo: '01', // Efectivo
                monto: totals.totalPagar,
                referencia: null,
                plazo: null,
                periodo: null
            }
        ];
    pagos = rawPagos.map(p => {
        // En operaciones a crédito (condición 2), Hacienda exige plazo y periodo válidos según Cat-018.
        // Cat-018 Plazo: "01" (Días), "02" (Meses), "03" (Años).
        // Periodo: Número entero > 0 que indica la cantidad de días/meses/años de crédito.
        const isCredit = parseInt(payload.condicionOperacion) === 2;
        const dias = parseInt(payload.dias_credito) || 15;
        const validPlazos = ['01', '02', '03'];

        let rawPlazo = (p.plazo !== null && p.plazo !== undefined && String(p.plazo).trim() !== '')
            ? String(p.plazo).trim()
            : null;
        let rawPeriodo = (p.periodo !== null && p.periodo !== undefined && String(p.periodo).trim() !== '')
            ? parseInt(p.periodo, 10)
            : null;

        // Auto-corrección defensiva si plazo y periodo vienen invertidos (ej: plazo = 15 o "15", periodo = "01" o 1)
        if (rawPlazo && !validPlazos.includes(rawPlazo)) {
            const numericPlazo = parseInt(rawPlazo, 10);
            if (!isNaN(numericPlazo) && numericPlazo > 0) {
                if (!rawPeriodo || rawPeriodo === 1) {
                    rawPeriodo = numericPlazo;
                }
            }
            rawPlazo = '01'; // '01' = Días
        }

        const plazo = isCredit ? (rawPlazo && validPlazos.includes(rawPlazo) ? rawPlazo : '01') : null;
        const periodo = isCredit ? (rawPeriodo && !isNaN(rawPeriodo) && rawPeriodo > 0 ? rawPeriodo : dias) : null;
        const referencia = (p.referencia && String(p.referencia).trim() !== '') ? String(p.referencia).trim() : null;
        return {
            codigo: String(p.codigo || p.metodo_pago || '01').padStart(2, '0'),
            montoPago: round(p.monto || p.montoPago || totals.totalPagar),
            referencia: referencia,
            plazo: plazo,
            periodo: periodo
        };
    });
    } // Fin del if (tipoDte !== '07')

    const buildResumen = (type) => {
        const base = {
            totalNoSuj: totals.totalNoSuj,
            totalExenta: totals.totalExenta,
            totalGravada: totals.totalGravada,
            subTotalVentas: totals.subTotalVentas,
            descuNoSuj: totals.descuNoSuj || 0,
            descuExenta: totals.descuExenta || 0,
            descuGravada: totals.descuGravada || 0,
            porcentajeDescuento: totals.porcentajeDescuento || 0,
            totalDescu: totals.totalDescu || 0,
            observaciones: sanitizeText(payload.observaciones || payload.header?.observaciones || '').substring(0, 3000) || 'Ninguna',
            tributos: (() => {
                const isFactura = type === '01';
                const isFex = type === '11';
                if (isFex) return []; // FEX handles its taxes in its own branch below
                if (isFactura) {
                    if (!resumenTaxes || resumenTaxes.length === 0) return [];
                    return resumenTaxes.map(t => ({
                        codigo: t.codigo,
                        descripcion: t.descripcion || `Impuesto ${t.codigo}`,
                        valor: round(parseFloat(t.valor) || 0)
                    }));
                }

                // Para Crédito Fiscal y otros (03, 05, etc.)
                let taxes = [];
                
                // Asegurar IVA si hay monto gravado
                if (totals.montoPorIVA > 0) {
                    taxes.push({
                        codigo: '20',
                        descripcion: 'Impuesto al Valor Agregado 13%',
                        valor: round(totals.montoPorIVA)
                    });
                }
                
                // Añadir los demás impuestos del resumen (ya incluye D1/C8 para 03/05)
                const extraTaxes = resumenTaxes;
                extraTaxes.forEach(t => {
                    taxes.push({
                        codigo: t.codigo,
                        descripcion: t.descripcion || `Impuesto ${t.codigo}`,
                        valor: round(parseFloat(t.valor) || 0)
                    });
                });

                return taxes;
            })(),
            subTotal: round(totals.subtotal || totals.subTotal || 0),
            montoTotalOperacion: round(totals.totalPagar),
            totalNoGravado: computedTotalNoGravado,
            totalPagar: round(totals.totalPagar + computedTotalNoGravado),
            totalLetras: getAmountInWords(round(totals.totalPagar + computedTotalNoGravado)),
            saldoFavor: 0,
            condicionOperacion: (type === '04' || type === '11') ? null : parseInt(payload.condicionOperacion || 1),
            pagos: (() => {
                if (type === '11') return null;
                const totalConNoGravado = round(totals.totalPagar + computedTotalNoGravado);
                if (pagos.length === 1) {
                    pagos[0].montoPago = totalConNoGravado;
                } else if (pagos.length > 1) {
                    let currentSum = 0;
                    for (let i = 0; i < pagos.length - 1; i++) {
                        currentSum = round(currentSum + pagos[i].montoPago);
                    }
                    pagos[pagos.length - 1].montoPago = round(totalConNoGravado - currentSum);
                }
                return pagos;
            })(),
            numPagoElectronico: null
        };

        if (type === '01') {
            base.totalIva = totals.montoPorIVA;
            const ret = round(payload.retencion ?? payload.header?.total_retencion ?? payload.header?.iva_retenido ?? 0);
            base.ivaRete = ret;
            const adjustedTotal = round(totals.totalPagar + computedTotalNoGravado - ret);
            base.totalPagar = adjustedTotal;
            base.totalLetras = getAmountInWords(adjustedTotal);
            if (base.pagos && base.pagos.length === 1) {
                base.pagos[0].montoPago = adjustedTotal;
            } else if (base.pagos && base.pagos.length > 1) {
                let pSum = 0;
                for (let i = 0; i < base.pagos.length - 1; i++) {
                    pSum = round(pSum + base.pagos[i].montoPago);
                }
                base.pagos[base.pagos.length - 1].montoPago = round(adjustedTotal - pSum);
            }
            base.saldoFavor = 0;
            base.numPagoElectronico = null;
        } else if (type === '03') {
            const ret = round(payload.retencion ?? payload.header?.total_retencion ?? payload.header?.iva_retenido ?? 0);
            const perc = round(payload.percepcion ?? payload.header?.total_percepcion ?? payload.header?.iva_percibido ?? 0);
            base.ivaPerci = perc;
            base.ivaRete = ret;
            const adjustedTotal = round(totals.totalPagar + computedTotalNoGravado - ret + perc);
            base.totalPagar = adjustedTotal;
            // montoTotalOperacion conserva el valor bruto (subTotal + IVA),
            // porque Hacienda valida: montoTotalOperacion = subTotal + totalIva
            base.totalLetras = getAmountInWords(adjustedTotal);
            if (base.pagos && base.pagos.length === 1) {
                base.pagos[0].montoPago = adjustedTotal;
            } else if (base.pagos && base.pagos.length > 1) {
                let pSum = 0;
                for (let i = 0; i < base.pagos.length - 1; i++) {
                    pSum = round(pSum + base.pagos[i].montoPago);
                }
                base.pagos[base.pagos.length - 1].montoPago = round(adjustedTotal - pSum);
            }
            base.saldoFavor = 0;
            base.numPagoElectronico = null;
            base.tributos = (base.tributos && base.tributos.length > 0) ? base.tributos : null;
        } else if (type === '05' || type === '06') {
            base.totalIva = 0; // Hacienda valida totalIva = 0 cuando el IVA se desglosa en tributos (consistente con CCF)
            const ret = round(payload.retencion ?? payload.header?.total_retencion ?? payload.header?.iva_retenido ?? 0);
            const perc = round(payload.percepcion ?? payload.header?.total_percepcion ?? payload.header?.iva_percibido ?? 0);
            const obsClean = sanitizeText(payload.observaciones || payload.header?.observaciones || '').substring(0, 3000);
            base.observaciones = obsClean || 'Ninguna';
            base.ivaPerci = perc;
            base.ivaRete = ret;
            base.codigoRetencionMH = ret > 0 ? (payload.codigoRetencionMH || '22') : null;
            base.totalNoGravado = computedTotalNoGravado;
            base.totalPagar = round(totals.totalPagar + computedTotalNoGravado - ret + perc);
            base.totalLetras = getAmountInWords(base.totalPagar);
            base.tributos = (base.tributos && base.tributos.length > 0) ? base.tributos : null;
            delete base.descuNoSuj;
            delete base.descuExenta;
            delete base.descuGravada;
            delete base.porcentajeDescuento;
            delete base.subTotal;
            delete base.saldoFavor;
            delete base.pagos;
            if (type === '05') {
                delete base.numPagoElectronico;
            } else {
                base.numPagoElectronico = null;
            }
        } else if (type === '04') {
            // Nota de Remisión es muy básica
            delete base.pagos;
            delete base.numPagoElectronico;
            delete base.saldoFavor;
            delete base.totalPagar;
            delete base.totalNoGravado;
            delete base.ivaRete;
            delete base.reteRenta;
            delete base.condicionOperacion;
            base.totalLetras = getAmountInWords(totals.totalPagar);
            base.tributos = (base.tributos && base.tributos.length > 0) ? base.tributos : null;
        } else if (type === '11') {
            // FEX: estructura requerida por fe-fex-v3.json
            const finalPagos = (pagos && pagos.length > 0) ? (() => {
                if (pagos.length === 1) {
                    pagos[0].montoPago = totals.totalPagar;
                } else if (pagos.length > 1) {
                    let currentSum = 0;
                    for (let i = 0; i < pagos.length - 1; i++) {
                        currentSum = round(currentSum + pagos[i].montoPago);
                    }
                    pagos[pagos.length - 1].montoPago = round(totals.totalPagar - currentSum);
                }
                return pagos;
            })() : null;

            return {
                totalGravada: round(totals.totalGravada || totals.totalVentaGravada || totals.totalPagar),
                descuGravada: round(payload.descuGravada || totals.totalDescu || 0),
                porcentajeDescuento: round(payload.porcentajeDescuento || 0),
                totalDescu: round(totals.totalDescu || 0),
                seguro: round((payload.exportacion && payload.exportacion.seguro) || 0),
                flete: round((payload.exportacion && payload.exportacion.flete) || 0),
                montoTotalOperacion: round(totals.totalPagar),
                totalNoGravado: 0,
                totalNoOnerosas: 0,
                totalPagar: round(totals.totalPagar),
                totalLetras: getAmountInWords(totals.totalPagar),
                tributos: (() => {
                    const fexTaxes = (resumenTaxes && resumenTaxes.length > 0) ? resumenTaxes.map(t => ({
                        codigo: t.codigo,
                        descripcion: t.descripcion || `Impuesto ${t.codigo}`,
                        valor: round(parseFloat(t.valor) || 0)
                    })) : [];
                    // En FEX, Hacienda exige declarar el tributo C3 (IVA exportaciones 0%) en el resumen si los ítems lo tienen
                    if (!fexTaxes.some(t => t.codigo === 'C3')) {
                        fexTaxes.push({
                            codigo: 'C3',
                            descripcion: 'Impuesto al Valor Agregado (exportaciones) 0%',
                            valor: 0
                        });
                    }
                    return fexTaxes.length > 0 ? fexTaxes : null;
                })(),
                saldoFavor: 0,
                condicionOperacion: parseInt(payload.condicionOperacion || 1),
                pagos: finalPagos,
                codIncoterms: (() => {
                    const exp = payload.exportacion || {};
                    if (parseInt(exp.tipoItemExpor) === 2) return null; // Servicios no llevan incoterms
                    if (exp.incoterms !== undefined) return exp.incoterms;
                    return '01';
                })(),
                descIncoterms: (() => {
                    const exp = payload.exportacion || {};
                    if (parseInt(exp.tipoItemExpor) === 2) return null; // Servicios no llevan incoterms
                    if (exp.descIncoterms !== undefined) return exp.descIncoterms;
                    return 'EXW-En fabrica';
                })(),
                numPagoElectronico: null,
                observaciones: sanitizeText((payload.exportacion && payload.exportacion.observaciones) || 'Ninguna').substring(0, 3000)
            };
        } else if (type === '07') {
            // CR: estructura del schema v2
            return {
                totalSujetoRetencion: totals.totalSujetoRetencion,
                totalIva: totals.totalIva,
                totalIvaRetenido: totals.totalIVAretenido,
                totalLetras: totals.totalIVAretenidoLetras,
                observaciones: 'Ninguna'
            };
        } else if (type === '14') {
            // FSE (14): estructura del schema v2
            return {
                totalCompra: totals.totalCompra,
                descu: totals.descu,
                totalDescu: totals.totalDescu,
                subTotal: totals.subTotal,
                reteRenta: totals.reteRenta,
                totalPagar: totals.totalPagar,
                totalLetras: totals.totalLetras,
                condicionOperacion: parseInt(payload.condicionOperacion || 1),
                pagos: pagos,
                observaciones: sanitizeText(payload.observaciones || 'Ninguna').substring(0, 3000)
            };
        }
        return base;
    };

    const resumen = buildResumen(tipoDte);

    const docTypeMap = {
        'DUI': '13',
        'NIT': '36',
        'PASAPORTE': '03',
        'CARNET RESIDENT': '02',
        'CARNET RESIDENTE': '02',
        'OTRO': '37',
        '13': '13',
        '36': '36',
        '03': '03',
        '02': '02',
        '37': '37'
    };

    let finalDireccion = null;
    if (receptor.direccion) {
        const fixedAddr = await validateAndFixReceptorAddress(
            receptor.direccion.departamento,
            receptor.direccion.municipio,
            receptor.direccion.distrito,
            receptor.direccion.complemento
        );
        finalDireccion = {
            departamento: fixedAddr.departamento,
            municipio: fixedAddr.municipio,
            distrito: fixedAddr.distrito,
            complemento: sanitizeText(receptor.direccion.complemento || 'Direccion de entrega').substring(0, 200).padEnd(5, '.')
        };
    }

    let cleanCodActividad = receptor.codActividad ? String(receptor.codActividad).trim() : '';
    if (cleanCodActividad && cleanCodActividad.length === 4 && /^\d+$/.test(cleanCodActividad)) {
        cleanCodActividad = cleanCodActividad.padStart(5, '0');
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    let safeReceptorCorreo = (receptor.correo && String(receptor.correo).trim()) || null;
    if (safeReceptorCorreo && !emailRegex.test(safeReceptorCorreo)) {
        safeReceptorCorreo = null;
    }

    let finalReceptor = {
        nombre: sanitizeText(receptor.nombre || 'Consumidor Final').substring(0, 250),
        codActividad: cleanCodActividad || '10005',
        descActividad: sanitizeText(receptor.descActividad || 'Otros'),
        direccion: finalDireccion,
        telefono: cleanNumbers(receptor.telefono || '00000000').substring(0, 30),
        correo: safeReceptorCorreo
    };

    if (tipoDte === '07') {
        // CR: estructura de receptor (tipoDocumento/numDocumento en raíz, sin nit)
        finalReceptor.tipoDocumento = docTypeMap[receptor.tipoDocumento] || '36';
        finalReceptor.numDocumento = cleanNumbers(receptor.numDocumento || receptor.nit || '00000000000000');
        finalReceptor.nrc = sanitizeNrc(receptor.nrc);
        finalReceptor.nombreComercial = sanitizeText(receptor.nombreComercial) || null;
        finalReceptor.codActividad = cleanCodActividad || '10005';
        finalReceptor.descActividad = sanitizeText(receptor.descActividad || 'Otros');
    }

    if (tipoDte === '11') {
        // FEX: estructura real de receptor aceptada por Hacienda
        const expData = payload.exportacion || {};
        delete finalReceptor.codActividad;
        delete finalReceptor.direccion;
        finalReceptor.tipoPersona = parseInt(receptor.tipo_persona) || 1;
        // Obtener código MH del país: del cliente (pais o pais_code) o del formulario FEX (codPaisDestino)
        const rawCountryCode = receptor.pais || receptor.pais_code || expData.codPaisDestino || '';
        const countryResolved = await resolveCountryCode(rawCountryCode);
        // Guardia de seguridad: Hacienda solo acepta códigos ISO de máx 2 letras.
        // Si resolveCountryCode devolvió un código numérico/legacy (>2 chars), lanzar error claro.
        if (countryResolved.code && countryResolved.code.length > 2) {
            throw new Error(
                `El código de país "${rawCountryCode}" no pudo convertirse a ISO 2 letras (resultado: "${countryResolved.code}"). ` +
                `Actualice el campo "País" del cliente a un código ISO válido (ej: HN, GT, US, MX).`
            );
        }
        finalReceptor.codPais = countryResolved.code;
        finalReceptor.nombrePais = receptor.pais_name || (countryResolved.code + ' ' + countryResolved.name).trim();

        // En FEX, para receptores extranjeros (no SV), el tipo de documento debe ser '37' (Otro documento extranjero)
        // salvo que explícitamente se use pasaporte ('03')
        if (finalReceptor.codPais !== 'SV') {
            const mapped = docTypeMap[receptor.tipoDocumento];
            finalReceptor.tipoDocumento = (mapped === '03') ? '03' : '37';
        } else {
            finalReceptor.tipoDocumento = docTypeMap[receptor.tipoDocumento] || '36';
        }

        // numDocumento: formato sin guiones
        finalReceptor.numDocumento = cleanNumbers(receptor.numDocumento || receptor.nit || '00000000000000');
        finalReceptor.nombreComercial = sanitizeText(receptor.nombreComercial) || sanitizeText(receptor.nombre) || null;
        finalReceptor.complemento = sanitizeText(receptor.direccion?.complemento || receptor.direccion || 'Direccion de entrega').padEnd(5, '.').substring(0, 200);
        finalReceptor.descActividad = sanitizeText(receptor.descActividad || 'Otros');
    }

    if (tipoDte === '04') {
        finalReceptor.bienTitulo = payload.bienTitulo || payload.transporte?.bienTitulo || receptor.bienTitulo || '01'; // 01: Venta/Traslado dominio
        finalReceptor.codActividad = receptor.codActividad || '10005';
        finalReceptor.descActividad = sanitizeText(receptor.descActividad || 'Otros');
        finalReceptor.nombreComercial = sanitizeText(receptor.nombreComercial) || finalReceptor.nombre;
    }

    if (tipoDte === '14') {
        const rawDocType = (receptor.tipoDocumento || receptor.tipo_documento || '13').toUpperCase();
        const mappedDocType = docTypeMap[rawDocType] || '13';
        let rawNumDoc = cleanNumbers(receptor.numDocumento || receptor.numero_documento || receptor.nit || '');
        if (mappedDocType === '13' && rawNumDoc.length > 9) {
            rawNumDoc = rawNumDoc.slice(-9);
        }
        finalReceptor = {
            tipoDocumento: mappedDocType,
            numDocumento: rawNumDoc || '000000000',
            nombre: sanitizeText(receptor.nombre || 'SUJETO EXCLUIDO').substring(0, 250),
            codActividad: cleanCodActividad || null,
            descActividad: cleanCodActividad ? sanitizeText(receptor.descActividad || receptor.actividad_economica || 'Otros').substring(0, 150) : null,
            direccion: finalDireccion || {
                departamento: deptCode,
                municipio: munCode,
                distrito: String(distritoEmisor).padStart(2, '0'),
                complemento: 'Direccion no definida'
            },
            telefono: (receptor.telefono && cleanNumbers(receptor.telefono).length >= 8) ? cleanNumbers(receptor.telefono).substring(0, 30) : null,
            correo: safeReceptorCorreo
        };
    } else if (tipoDte !== '11' && tipoDte !== '07' && (tipoDte === '01' || tipoDte === '04' || tipoDte === '05' || tipoDte === '06')) {
        // Consumidor Final sin documento o con documento ficticio en Factura menor al límite configurado por empresa: sanitizar campos a null
        const cleanNit = cleanNumbers(receptor.nit);
        const cleanDoc = cleanNumbers(receptor.numDocumento);
        const isFictitiousDoc = cleanDoc && (/^0+$/.test(cleanDoc) || /^(\d)\1+$/.test(cleanDoc) || cleanDoc.length < 9);
        const isFictitiousNit = cleanNit && (/^0+$/.test(cleanNit) || /^(\d)\1+$/.test(cleanNit) || (cleanNit.length !== 9 && cleanNit.length !== 14));

        const totalVenta = totals.totalPagar || 0;
        const rawFeIdLimit = company?.dte_fe_id_limit;
        const parsedFeIdLimit = (rawFeIdLimit !== null && rawFeIdLimit !== undefined && rawFeIdLimit !== '') ? Number(rawFeIdLimit) : 25000;
        const feIdLimit = (Number.isFinite(parsedFeIdLimit) && parsedFeIdLimit >= 0) ? parsedFeIdLimit : 25000;
        const isConsumidorFinal = (!cleanNit || (tipoDte === '01' && totalVenta < feIdLimit && isFictitiousNit)) &&
                                  (!cleanDoc || (tipoDte === '01' && totalVenta < feIdLimit && isFictitiousDoc));

        if (isConsumidorFinal && tipoDte === '01') {
            finalReceptor.tipoDocumento = null;
            finalReceptor.numDocumento = null;
            finalReceptor.codActividad = null;
            finalReceptor.descActividad = null;
            finalReceptor.direccion = null;
            finalReceptor.telefono = null;
            finalReceptor.correo = null;
            finalReceptor.nrc = null;
        } else {
        const rawDocType = (receptor.tipoDocumento || (receptor.nit ? '36' : '36')).toUpperCase();
        finalReceptor.tipoDocumento = docTypeMap[rawDocType] || '36';
        let rawNumDoc = cleanNumbers(receptor.numDocumento || receptor.nit || '000000000');
        if (finalReceptor.tipoDocumento === '37' && (!receptor.numDocumento && !receptor.nit)) {
            rawNumDoc = 'SN';
        }
        finalReceptor.numDocumento = rawNumDoc;
        finalReceptor.nrc = sanitizeNrc(receptor.nrc);
        if (tipoDte === '05' || tipoDte === '06') {
            const cleanTel = cleanNumbers(receptor.telefono || '');
            finalReceptor.telefono = (cleanTel.length >= 8 && cleanTel.length <= 30) ? cleanTel : null;
            const cleanDescAct = sanitizeText(receptor.descActividad || '').substring(0, 150);
            finalReceptor.descActividad = cleanDescAct.length >= 5 ? cleanDescAct : 'Otras actividades';
            const cleanNomCom = sanitizeText(receptor.nombreComercial || '').substring(0, 150);
            finalReceptor.nombreComercial = cleanNomCom || null;
        }
        } 
    } else if (tipoDte !== '11' && tipoDte !== '07' && tipoDte !== '14') {
        finalReceptor.nit = cleanNumbers(receptor.nit || receptor.numDocumento);
        finalReceptor.nrc = sanitizeNrc(receptor.nrc);
        finalReceptor.nombreComercial = sanitizeText(receptor.nombreComercial) || null;
    }

    // 7. Final DTE Object
    let apendiceItems = null;
    if (['01', '03', '04', '05', '06', '11', '14'].includes(tipoDte)) {
        const placaRaw = String(payload.vehicle_plate || payload.transporte?.numPlaca || '').trim();
        const choferRaw = String(payload.transporter_name || payload.transporte?.nombreChofer || '').trim();
        const entries = [];
        const seenKeys = new Set();
        const pushEntry = (rawCampo, rawEtiqueta, rawValor) => {
            const valClean = sanitizeText(rawValor || '').substring(0, 150);
            if (!valClean) return;
            let campoClean = sanitizeText(rawCampo || rawEtiqueta || 'Info').substring(0, 25);
            if (campoClean.length < 2) campoClean = 'Info';
            let etiquetaClean = sanitizeText(rawEtiqueta || campoClean || 'Información adicional').substring(0, 50);
            if (etiquetaClean.length < 3) etiquetaClean = campoClean.length >= 3 ? campoClean : 'Dato adicional';
            const dedupKey = `${campoClean.toLowerCase()}::${valClean.toLowerCase()}`;
            if (seenKeys.has(dedupKey)) return;
            seenKeys.add(dedupKey);
            entries.push({ campo: campoClean, etiqueta: etiquetaClean, valor: valClean });
        };

        if (placaRaw) pushEntry('Placa', 'Placa de Vehículo', placaRaw);
        if (choferRaw) pushEntry('Motorista', 'Motorista / Transporte', choferRaw);

        const rawApendice = Array.isArray(payload.apendice)
            ? payload.apendice
            : (Array.isArray(payload.header?.apendice) ? payload.header.apendice : []);
        for (const ap of rawApendice) {
            if (!ap || typeof ap !== 'object') continue;
            pushEntry(ap.campo, ap.etiqueta, ap.valor);
            if (entries.length >= 10) break;
        }
        if (entries.length > 0) apendiceItems = entries.slice(0, 10);
    }

    const dte = {
        identificacion,
        emisor,
        receptor: finalReceptor,
        cuerpoDocumento: corpoItems,
        resumen,
        apendice: apendiceItems
    };

    if (tipoDte !== '07' && tipoDte !== '14') {
        dte.otrosDocumentos = null;
        dte.ventaTercero = null;
    }

    if (tipoDte === '11') {
        dte.compraTercero = null;
    }

    if (tipoDte === '05' || tipoDte === '06') {
        if (!payload.documentoRelacionado || payload.documentoRelacionado.length === 0) {
            throw new Error(`La ${tipoDte === '05' ? 'Nota de Crédito' : 'Nota de Débito'} requiere al menos un documento relacionado (Crédito Fiscal 03 o Comprobante de Retención 07)`);
        }
        for (const relDoc of payload.documentoRelacionado) {
            const relTipo = String(relDoc.tipoDocumento || relDoc.doc_type || '').trim();
            if (!['03', '07'].includes(relTipo)) {
                throw new Error(`Normativa MH: La ${tipoDte === '05' ? 'Nota de Crédito (05)' : 'Nota de Débito (06)'} no puede referenciar un documento tipo "${relTipo}"${relTipo === '01' ? ' (Factura Consumidor Final)' : ''}. Solo se permite referenciar Crédito Fiscal (03) o Comprobante de Retención (07).`);
            }
        }
    }

    if (tipoDte !== '11' && tipoDte !== '07' && tipoDte !== '14') {
        const rawRel = (payload.documentoRelacionado && payload.documentoRelacionado.length > 0)
            ? payload.documentoRelacionado
            : [];
        const filteredRel = (tipoDte === '01' || tipoDte === '03')
            ? rawRel.filter(doc => ['04', '09'].includes(String(doc.tipoDocumento || doc.doc_type || '').trim().padStart(2, '0')))
            : rawRel;
        if (filteredRel.length > 0) {
            dte.documentoRelacionado = filteredRel.map(doc => {
                const rawNum = String(doc.numeroDocumento || doc.doc_number || doc.numDocumento || '').trim().toUpperCase();
                const isUUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(rawNum);
                return {
                    tipoDocumento: String(doc.tipoDocumento || doc.doc_type || '03'),
                    tipoGeneracion: parseInt(doc.tipoGeneracion ?? doc.generation_type) || (isUUID ? 1 : 2),
                    numeroDocumento: rawNum,
                    fechaEmision: String(doc.fechaEmision || doc.emission_date || '').substring(0, 10)
                };
            });
        } else {
            dte.documentoRelacionado = null;
        }
    }

    if (tipoDte === '14') {
        delete dte.otrosDocumentos;
        delete dte.ventaTercero;
        delete dte.compraTercero;
        delete dte.documentoRelacionado;
    }

    if (tipoDte === '11') {
        dte.documentoRelacionado = (payload.documentoRelacionado && payload.documentoRelacionado.length > 0) ? payload.documentoRelacionado : null;
    }

    // Sección de Transporte para Nota de Remisión (04)
    // REMOVIDO: El esquema local fe-nr-v3.json NO permite la propiedad 'transporte' a nivel raíz
    /*
    if (tipoDte === '04') {
        dte.transporte = {
            nombreChofer: sanitizeText(payload.transporter_name || 'CHOFER GENERICO').substring(0, 100),
            documentoChofer: '00000000-0',
            placaVehiculo: cleanNumbers(payload.vehicle_plate || 'P000000').substring(0, 10),
            tipoTransporte: '01'
        };
    }
    */

    if (tipoDte === '05' || tipoDte === '06' || tipoDte === '04') {
        delete dte.otrosDocumentos;
    }

    // 8. Validate
    const validationResult = validateDTE(tipoDte, dte);
    if (!validationResult.success) {
        console.error('Schema Validation Errors for DTE type', tipoDte, ':', JSON.stringify(validationResult.errors, null, 2));
        console.error('Generated DTE with errors:', JSON.stringify(dte, null, 2));
        const error = new Error('Validación de esquema falló');
        error.details = validationResult.errors;
        error.dte = dte;
        throw error;
    }

    // 9. Prevent silent total mismatches between POS/sales payload and generated DTE
    if ((tipoDte === '01' || tipoDte === '03') && payload.total_pagar !== undefined && payload.total_pagar !== null) {
        const expectedTotal = parseFloat(payload.total_pagar) || 0;
        const generatedTotal = parseFloat(dte.resumen?.totalPagar || 0);
        if (expectedTotal > 0 && Math.abs(generatedTotal - expectedTotal) > 0.05) {
            throw new Error(
                `Inconsistencia de totales antes de emitir DTE-${tipoDte}: total DTE ($${generatedTotal.toFixed(2)}) difiere del total de venta ($${expectedTotal.toFixed(2)}). Emisión detenida preventivamente.`
            );
        }
    }

    return dte;
}

module.exports = { generateDTE };
