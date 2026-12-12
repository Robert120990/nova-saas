/**
 * Utilidades para resolución inteligente de códigos internos y códigos de barras
 * (EAN-13, UPC-A, EAN-8, GTIN-14, UPC-E, ceros a la izquierda y dígito verificador)
 * sin colisiones sobre códigos internos cortos.
 */

/**
 * Limpia caracteres de control de escáneres (\r, \n, \t, ASCII control) y espacios externos.
 * @param {string} raw
 * @returns {string}
 */
function sanitizeBarcodeInput(raw) {
    // eslint-disable-next-line no-control-regex
    return String(raw || '').replace(/[\r\n\t\x00-\x1F\x7F]/g, '').trim();
}

/**
 * Calcula el dígito verificador GS1 Mod-10 de derecha a izquierda (pesos 3, 1, 3, 1...).
 * @param {string} payloadDigits
 * @returns {string|null}
 */
function computeGtinCheckDigit(payloadDigits) {
    if (!/^\d+$/.test(payloadDigits)) return null;
    let sum = 0;
    for (let i = payloadDigits.length - 1, pos = 0; i >= 0; i--, pos++) {
        sum += Number(payloadDigits[i]) * (pos % 2 === 0 ? 3 : 1);
    }
    return String((10 - (sum % 10)) % 10);
}

/**
 * Verifica si el código cumple estructura y dígito verificador GS1 GTIN-8/12/13/14.
 * @param {string} code
 * @returns {boolean}
 */
function isValidGtin(code) {
    if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
    return computeGtinCheckDigit(code.slice(0, -1)) === code.slice(-1);
}

/**
 * Expande un código UPC-E (sistema numérico '0' o '1' + 6 dígitos) a su carga UPC-A de 11 dígitos.
 * @param {string} ns
 * @param {string} p6
 * @returns {string}
 */
function expandUpceToUpca11(ns, p6) {
    const [d1, d2, d3, d4, d5, d6] = p6;
    if ('012'.includes(d6)) return `${ns}${d1}${d2}${d6}0000${d3}${d4}${d5}`;
    if (d6 === '3') return `${ns}${d1}${d2}${d3}00000${d4}${d5}`;
    if (d6 === '4') return `${ns}${d1}${d2}${d3}${d4}00000${d5}`;
    return `${ns}${d1}${d2}${d3}${d4}${d5}0000${d6}`;
}

/**
 * Verifica si un código de 8 dígitos corresponde a un UPC-E válido.
 * @param {string} code
 * @returns {boolean}
 */
function isValidUpce8(code) {
    if (!/^[01]\d{7}$/.test(code)) return false;
    const upca11 = expandUpceToUpca11(code[0], code.slice(1, 7));
    return code[7] === computeGtinCheckDigit(upca11);
}

/**
 * Agrega variantes de ceros iniciales conservando al menos 6 dígitos para evitar
 * colisiones entre códigos internos cortos (ej: 004260 vs 4260, 0001 vs 1).
 * @param {string} clean
 * @param {function(string, number): void} add
 * @returns {Set<string>}
 */
function collectLeadingZeroVariants(clean, add) {
    const lzVariants = new Set([clean]);

    if (clean.startsWith('0') && clean.length >= 7 && !(clean.length === 6 && clean.startsWith('00'))) {
        const s1 = clean.slice(1);
        lzVariants.add(s1);
        add(s1, 2);
        if (s1.startsWith('0') && s1.length >= 7) {
            const s2 = s1.slice(1);
            lzVariants.add(s2);
            add(s2, 2);
        }
    }

    if ([6, 7, 10, 11, 12, 13].includes(clean.length)) {
        const p1 = `0${clean}`;
        lzVariants.add(p1);
        add(p1, 2);
        if ([10, 11].includes(clean.length)) {
            const p2 = `00${clean}`;
            lzVariants.add(p2);
            add(p2, 2);
        }
    }

    return lzVariants;
}

/**
 * Agrega variantes UPC-E de 6/7/8 dígitos y su expansión UPC-A de 12 dígitos.
 * @param {string} variant
 * @param {function(string, number): void} add
 */
function addUpceVariants(variant, add) {
    if (isValidUpce8(variant)) {
        const ns = variant[0];
        const p6 = variant.slice(1, 7);
        const dv = variant[7];
        const upca12 = `${expandUpceToUpca11(ns, p6)}${dv}`;
        add(`${ns}${p6}`, 3);
        add(`${p6}${dv}`, 3);
        add(p6, 3);
        add(upca12, 3);
        if (upca12.startsWith('0')) {
            add(upca12.slice(1), 4);
        }
        return;
    }

    if (variant.length === 6 && !variant.startsWith('00')) {
        for (const ns of ['0', '1']) {
            const upca11 = expandUpceToUpca11(ns, variant);
            const dv = computeGtinCheckDigit(upca11);
            if (dv !== null) {
                add(`${ns}${variant}${dv}`, 4);
                add(`${variant}${dv}`, 4);
                add(`${ns}${variant}`, 4);
                add(`${upca11}${dv}`, 4);
            }
        }
        return;
    }

    if (variant.length === 7 && !variant.startsWith('00')) {
        // Caso 1: p6 + dv (UPC-E sin '0' inicial)
        const p6FromNoNs = variant.slice(0, 6);
        const upca11NoNs = expandUpceToUpca11('0', p6FromNoNs);
        const expectedDv = computeGtinCheckDigit(upca11NoNs);
        if (expectedDv === variant[6]) {
            add(`0${variant}`, 3);
            add(p6FromNoNs, 4);
            add(`0${p6FromNoNs}`, 4);
            add(`${upca11NoNs}${expectedDv}`, 4);
        }

        // Caso 2: '0' + p6 (UPC-E sin dígito verificador)
        if (variant.startsWith('0')) {
            const p6 = variant.slice(1);
            const upca11 = expandUpceToUpca11('0', p6);
            const dv = computeGtinCheckDigit(upca11);
            if (dv !== null) {
                add(`${variant}${dv}`, 4);
                add(`${p6}${dv}`, 4);
                add(p6, 4);
                add(`${upca11}${dv}`, 4);
            }
        }
    }
}

/**
 * Construye candidatos ordenados por nivel de confianza (tier ASC) para buscar un código.
 * @param {string} rawInput
 * @param {{ omitCheckDigit?: boolean }} [options]
 * @returns {Array<{ code: string, tier: number }>}
 */
function buildBarcodeLookupCandidates(rawInput, { omitCheckDigit = false } = {}) {
    const clean = sanitizeBarcodeInput(rawInput);
    if (!clean) return [];

    const seen = new Map();
    const add = (val, tier) => {
        if (!val) return;
        if (!seen.has(val) || seen.get(val) > tier) {
            seen.set(val, tier);
        }
    };

    // Tier 0: coincidencia exacta siempre prioritaria
    add(clean, 0);

    // Nunca mutar códigos alfanuméricos o internos cortos (< 6 dígitos)
    if (!/^\d+$/.test(clean) || clean.length < 6 || clean.length > 14) {
        return [{ code: clean, tier: 0 }];
    }

    // Tier 1: omisión explícita de dígito verificador configurada por sucursal
    if (omitCheckDigit && clean.length >= 7 && clean.length <= 14) {
        add(clean.slice(0, -1), 1);
    }

    // Tier 2: ceros a la izquierda
    const lzVariants = collectLeadingZeroVariants(clean, add);

    // Tier 3: quitar dígito verificador válido GTIN y descomposición UPC-E8
    for (const v of lzVariants) {
        if (isValidGtin(v)) {
            const noDv = v.slice(0, -1);
            add(noDv, 3);
            if (noDv.startsWith('0') && noDv.length >= 7) {
                add(noDv.slice(1), 4);
            }
        }
        if (isValidUpce8(v)) {
            addUpceVariants(v, add);
        }
    }

    // Tier 4 y 5: agregar dígito verificador calculado, UPC-E 6/7 y formatos con espacio/guion
    for (const v of lzVariants) {
        if ([7, 11, 12, 13].includes(v.length)) {
            const dv = computeGtinCheckDigit(v);
            if (dv !== null) {
                const withDv = `${v}${dv}`;
                add(withDv, 4);
                if (withDv.startsWith('0') && withDv.length >= 8) {
                    add(withDv.slice(1), 5);
                }
            }
        }

        if (v.length === 6 || v.length === 7) {
            addUpceVariants(v, add);
        }

        if (v.length >= 8 && v.length <= 14 && (isValidGtin(v) || omitCheckDigit)) {
            add(`${v.slice(0, -1)} ${v.slice(-1)}`, 5);
            add(`${v.slice(0, -1)}-${v.slice(-1)}`, 5);
        }
    }

    return Array.from(seen.entries())
        .map(([code, tier]) => ({ code, tier }))
        .sort((a, b) => a.tier - b.tier);
}

/**
 * Compara dos tuplas numéricas lexicográficamente.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
function compareRankTuples(a, b) {
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

/**
 * Selecciona el mejor producto candidato según:
 * [statusRank (activo=0, inactivo=1), tierRank, fieldRank (codigo=0, codigo_barra=1, alias=2), -id]
 * @param {Array<object>} rows
 * @param {Map<string, number>} candidateTierMap - mapa MAYÚSCULAS código -> tier
 * @param {Map<number, Array<{ barcode: string }>>} altBarcodesByProductId
 * @returns {object|null}
 */
function pickBestMatchedProduct(rows, candidateTierMap, altBarcodesByProductId = new Map()) {
    if (!Array.isArray(rows) || rows.length === 0) return null;

    let bestRow = null;
    let bestTuple = null;

    for (const row of rows) {
        const statusRank = row.status === 'activo' ? 0 : 1;
        let bestTier = 6;
        let bestField = 1;
        let foundInMap = false;

        const consider = (rawVal, fieldRank) => {
            const key = String(rawVal || '').trim().toUpperCase();
            if (!key || !candidateTierMap.has(key)) return;
            const tier = candidateTierMap.get(key);
            if (!foundInMap || tier < bestTier || (tier === bestTier && fieldRank < bestField)) {
                foundInMap = true;
                bestTier = tier;
                bestField = fieldRank;
            }
        };

        consider(row.codigo, 0);
        consider(row.codigo_barra, 1);

        const aliases = altBarcodesByProductId.get(row.id) || [];
        for (const alias of aliases) {
            consider(alias.barcode, 2);
        }

        const tuple = [statusRank, bestTier, bestField, -Number(row.id || 0)];
        if (!bestTuple || compareRankTuples(tuple, bestTuple) < 0) {
            bestTuple = tuple;
            bestRow = row;
        }
    }

    return bestRow;
}

module.exports = {
    sanitizeBarcodeInput,
    computeGtinCheckDigit,
    isValidGtin,
    expandUpceToUpca11,
    isValidUpce8,
    buildBarcodeLookupCandidates,
    pickBestMatchedProduct,
};
