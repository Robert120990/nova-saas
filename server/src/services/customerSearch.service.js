/**
 * Servicio de construcción de filtros y ordenamiento por relevancia para búsqueda de clientes.
 * Prioriza coincidencias exactas y por prefijo (NRC, NIT/Documento y Nombre),
 * seguido de proximidad de posición y longitud más cercana al término digitado.
 */

const getSearchWords = (term) => {
    const words = String(term || '').trim().split(/\s+/).filter(Boolean);
    return [...new Set(words)];
};

/**
 * Determina si conviene habilitar búsqueda normalizada (sin guiones) para un término numérico/documento.
 * Evita falsos positivos en búsquedas cortas de 2-4 dígitos sin guión (ej. "02" no debe cruzar guiones como "0-2"),
 * pero sí permite encontrar documentos escritos con o sin guiones (ej. "0293303" ↔ "029330-3", "08050810790019" ↔ "0805-081079-001-9").
 */
const shouldUseNormalizedDoc = (word) => {
    if (!/\d/.test(word)) return false;
    const clean = word.replace(/[-\s]/g, '');
    if (clean.length < 2) return false;
    return word.includes('-') || (/^\d+$/.test(word) && word.length >= 5);
};

/**
 * Cuando el término numérico supera los 9 dígitos (sin contar guiones ni espacios),
 * corresponde casi con certeza a un NIT tradicional de 14 dígitos en El Salvador
 * (DUI tiene 9 dígitos y NRC suele tener hasta 7-8), por lo que la búsqueda se enfoca en NIT/Documento.
 */
const isNitFocusedToken = (word) => {
    const trimmed = String(word || '').trim();
    if (!/^[\d\s-]+$/.test(trimmed)) return false;
    const digits = trimmed.replace(/\D/g, '');
    return digits.length > 9;
};

const buildCustomerSearchQuery = (companyId, query = {}) => {
    const {
        search,
        nombre,
        nit,
        nrc,
        es_credito,
        es_anticipado,
        es_trupput
    } = query;

    let whereClause = 'WHERE c.company_id = ?';
    const whereParams = [companyId];

    const orderClauses = [];
    const orderParams = [];

    const rawSearch = String(search || '').trim();
    const wholeSearchIsNit = rawSearch ? isNitFocusedToken(rawSearch) : false;
    const searchWords = rawSearch ? (wholeSearchIsNit ? [rawSearch] : getSearchWords(rawSearch)) : [];

    // 1. Filtro y relevancia para búsqueda general (`search`)
    if (searchWords.length > 0) {
        const scoreExprs = [];
        const scoreParams = [];
        const posExprs = [];
        const posParams = [];
        const lenExprs = [];
        const lenParams = [];
        let hasNumericWord = false;
        let hasNitFocusedWord = false;

        searchWords.forEach((word) => {
            const clean = word.replace(/[-\s]/g, '');
            const hasDigit = /\d/.test(word);
            const nitFocused = isNitFocusedToken(word);
            const useNorm = nitFocused || shouldUseNormalizedDoc(word);
            const likeWord = `%${word}%`;
            const prefixWord = `${word}%`;

            if (nitFocused) {
                hasNumericWord = true;
                hasNitFocusedWord = true;
                const prefixClean = `${clean}%`;
                const likeClean = `%${clean}%`;

                whereClause += ` AND (c.nit LIKE ? OR c.numero_documento LIKE ? OR REPLACE(c.nit, '-', '') LIKE ? OR REPLACE(c.numero_documento, '-', '') LIKE ?) `;
                whereParams.push(likeWord, likeWord, likeClean, likeClean);

                scoreExprs.push(`CASE
                    WHEN c.nit = ? THEN 0
                    WHEN REPLACE(COALESCE(c.nit, ''), '-', '') = ? THEN 1
                    WHEN c.numero_documento = ? THEN 2
                    WHEN REPLACE(COALESCE(c.numero_documento, ''), '-', '') = ? THEN 3
                    WHEN c.nit LIKE ? THEN 10
                    WHEN REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ? THEN 12
                    WHEN c.numero_documento LIKE ? THEN 14
                    WHEN REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ? THEN 16
                    WHEN c.nit LIKE ? THEN 20
                    WHEN REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ? THEN 22
                    WHEN c.numero_documento LIKE ? THEN 24
                    ELSE 26
                END`);
                scoreParams.push(
                    word, clean, word, clean,
                    prefixWord, prefixClean, prefixWord, prefixClean,
                    likeWord, likeClean, likeWord
                );

                posExprs.push(`LEAST(
                    IF(LOCATE(?, COALESCE(c.nit, '')) > 0, LOCATE(?, COALESCE(c.nit, '')), 999),
                    IF(LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                    IF(LOCATE(?, COALESCE(c.numero_documento, '')) > 0, LOCATE(?, COALESCE(c.numero_documento, '')), 999),
                    IF(LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
                )`);
                posParams.push(word, word, clean, clean, word, word, clean, clean);

                lenExprs.push(`LEAST(
                    IF(c.nit LIKE ? OR REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                    IF(c.numero_documento LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
                )`);
                lenParams.push(likeWord, likeClean, likeWord, likeClean);
                return;
            }

            if (useNorm) {
                const likeClean = `%${clean}%`;
                whereClause += ` AND (c.nombre LIKE ? OR c.nombre_comercial LIKE ? OR c.nit LIKE ? OR c.numero_documento LIKE ? OR c.nrc LIKE ? OR REPLACE(c.nrc, '-', '') LIKE ? OR REPLACE(c.nit, '-', '') LIKE ? OR REPLACE(c.numero_documento, '-', '') LIKE ?) `;
                whereParams.push(likeWord, likeWord, likeWord, likeWord, likeWord, likeClean, likeClean, likeClean);
            } else {
                whereClause += ` AND (c.nombre LIKE ? OR c.nombre_comercial LIKE ? OR c.nit LIKE ? OR c.numero_documento LIKE ? OR c.nrc LIKE ?) `;
                whereParams.push(likeWord, likeWord, likeWord, likeWord, likeWord);
            }

            if (hasDigit) {
                hasNumericWord = true;
                if (useNorm) {
                    const prefixClean = `${clean}%`;
                    const likeClean = `%${clean}%`;
                    scoreExprs.push(`CASE
                        WHEN c.nrc = ? THEN 0
                        WHEN c.nit = ? OR c.numero_documento = ? THEN 1
                        WHEN REPLACE(COALESCE(c.nrc, ''), '-', '') = ? THEN 2
                        WHEN REPLACE(COALESCE(c.nit, ''), '-', '') = ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') = ? THEN 3
                        WHEN c.nrc LIKE ? THEN 10
                        WHEN REPLACE(COALESCE(c.nrc, ''), '-', '') LIKE ? THEN 12
                        WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 20
                        WHEN REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ? THEN 22
                        WHEN c.nrc LIKE ? THEN 30
                        WHEN REPLACE(COALESCE(c.nrc, ''), '-', '') LIKE ? THEN 32
                        WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 40
                        WHEN REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ? THEN 42
                        WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 50
                        ELSE 60
                    END`);
                    scoreParams.push(
                        word, word, word,
                        clean, clean, clean,
                        prefixWord, prefixClean,
                        prefixWord, prefixWord, prefixClean, prefixClean,
                        likeWord, likeClean,
                        likeWord, likeWord, likeClean, likeClean,
                        prefixWord, prefixWord
                    );

                    posExprs.push(`LEAST(
                        IF(LOCATE(?, COALESCE(c.nrc, '')) > 0, LOCATE(?, COALESCE(c.nrc, '')), 999),
                        IF(LOCATE(?, REPLACE(COALESCE(c.nrc, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.nrc, ''), '-', '')), 999),
                        IF(LOCATE(?, COALESCE(c.nit, '')) > 0, LOCATE(?, COALESCE(c.nit, '')), 999),
                        IF(LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                        IF(LOCATE(?, COALESCE(c.numero_documento, '')) > 0, LOCATE(?, COALESCE(c.numero_documento, '')), 999),
                        IF(LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
                    )`);
                    posParams.push(
                        word, word,
                        clean, clean,
                        word, word,
                        clean, clean,
                        word, word,
                        clean, clean
                    );

                    lenExprs.push(`LEAST(
                        IF(c.nrc LIKE ? OR REPLACE(COALESCE(c.nrc, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.nrc, ''), '-', '')), 999),
                        IF(c.nit LIKE ? OR REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                        IF(c.numero_documento LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
                    )`);
                    lenParams.push(
                        likeWord, likeClean,
                        likeWord, likeClean,
                        likeWord, likeClean
                    );
                } else {
                    scoreExprs.push(`CASE
                        WHEN c.nrc = ? THEN 0
                        WHEN c.nit = ? OR c.numero_documento = ? THEN 1
                        WHEN c.nrc LIKE ? THEN 10
                        WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 20
                        WHEN c.nrc LIKE ? THEN 30
                        WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 40
                        WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 50
                        ELSE 60
                    END`);
                    scoreParams.push(
                        word, word, word,
                        prefixWord,
                        prefixWord, prefixWord,
                        likeWord,
                        likeWord, likeWord,
                        prefixWord, prefixWord
                    );

                    posExprs.push(`LEAST(
                        IF(LOCATE(?, COALESCE(c.nrc, '')) > 0, LOCATE(?, COALESCE(c.nrc, '')), 999),
                        IF(LOCATE(?, COALESCE(c.nit, '')) > 0, LOCATE(?, COALESCE(c.nit, '')), 999),
                        IF(LOCATE(?, COALESCE(c.numero_documento, '')) > 0, LOCATE(?, COALESCE(c.numero_documento, '')), 999)
                    )`);
                    posParams.push(word, word, word, word, word, word);

                    lenExprs.push(`LEAST(
                        IF(c.nrc LIKE ?, CHAR_LENGTH(c.nrc), 999),
                        IF(c.nit LIKE ?, CHAR_LENGTH(c.nit), 999),
                        IF(c.numero_documento LIKE ?, CHAR_LENGTH(c.numero_documento), 999)
                    )`);
                    lenParams.push(likeWord, likeWord, likeWord);
                }
            } else {
                const boundaryWord = `% ${word}%`;
                scoreExprs.push(`CASE
                    WHEN c.nombre = ? OR c.nombre_comercial = ? THEN 0
                    WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 10
                    WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 20
                    WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 30
                    ELSE 40
                END`);
                scoreParams.push(
                    word, word,
                    prefixWord, prefixWord,
                    boundaryWord, boundaryWord,
                    likeWord, likeWord
                );
            }
        });

        orderClauses.push(`(${scoreExprs.join(' + ')}) ASC`);
        orderParams.push(...scoreParams);

        if (searchWords.length > 1) {
            orderClauses.push(`CASE
                WHEN c.nombre = ? OR c.nombre_comercial = ? THEN 0
                WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 1
                ELSE 2
            END ASC`);
            orderParams.push(rawSearch, rawSearch, `${rawSearch}%`, `${rawSearch}%`);
        }

        if (hasNumericWord) {
            orderClauses.push(`(${posExprs.join(' + ')}) ASC`);
            orderParams.push(...posParams);
            orderClauses.push(`(${lenExprs.join(' + ')}) ASC`);
            orderParams.push(...lenParams);
            if (hasNitFocusedWord) {
                orderClauses.push(`COALESCE(NULLIF(c.nit, ''), COALESCE(NULLIF(c.numero_documento, ''), 'ZZZZZZZZZZ')) ASC`);
                orderClauses.push(`COALESCE(NULLIF(c.nrc, ''), 'ZZZZZZZZZZ') ASC`);
            } else {
                orderClauses.push(`COALESCE(NULLIF(c.nrc, ''), 'ZZZZZZZZZZ') ASC`);
                orderClauses.push(`COALESCE(NULLIF(c.nit, ''), COALESCE(NULLIF(c.numero_documento, ''), 'ZZZZZZZZZZ')) ASC`);
            }
        }
    }

    // 2. Filtro y relevancia para parámetro dedicado `nrc`
    const nrcTrim = String(nrc || '').trim();
    if (nrcTrim) {
        const cleanNrc = nrcTrim.replace(/[-\s]/g, '');
        const useNorm = shouldUseNormalizedDoc(nrcTrim);
        if (useNorm) {
            whereClause += ` AND (c.nrc LIKE ? OR REPLACE(c.nrc, '-', '') LIKE ?) `;
            whereParams.push(`%${nrcTrim}%`, `%${cleanNrc}%`);

            orderClauses.push(`CASE
                WHEN c.nrc = ? THEN 0
                WHEN REPLACE(COALESCE(c.nrc, ''), '-', '') = ? THEN 1
                WHEN c.nrc LIKE ? THEN 10
                WHEN REPLACE(COALESCE(c.nrc, ''), '-', '') LIKE ? THEN 12
                WHEN c.nrc LIKE ? THEN 20
                ELSE 22
            END ASC`);
            orderParams.push(nrcTrim, cleanNrc, `${nrcTrim}%`, `${cleanNrc}%`, `%${nrcTrim}%`);

            orderClauses.push(`LEAST(
                IF(LOCATE(?, COALESCE(c.nrc, '')) > 0, LOCATE(?, COALESCE(c.nrc, '')), 999),
                IF(LOCATE(?, REPLACE(COALESCE(c.nrc, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.nrc, ''), '-', '')), 999)
            ) ASC`);
            orderParams.push(nrcTrim, nrcTrim, cleanNrc, cleanNrc);
            orderClauses.push(`CHAR_LENGTH(REPLACE(COALESCE(c.nrc, ''), '-', '')) ASC`);
        } else {
            whereClause += ` AND c.nrc LIKE ? `;
            whereParams.push(`%${nrcTrim}%`);

            orderClauses.push(`CASE
                WHEN c.nrc = ? THEN 0
                WHEN c.nrc LIKE ? THEN 10
                ELSE 20
            END ASC`);
            orderParams.push(nrcTrim, `${nrcTrim}%`);

            orderClauses.push(`IF(LOCATE(?, COALESCE(c.nrc, '')) > 0, LOCATE(?, COALESCE(c.nrc, '')), 999) ASC`);
            orderParams.push(nrcTrim, nrcTrim);
            orderClauses.push(`CHAR_LENGTH(COALESCE(c.nrc, '')) ASC`);
        }
        orderClauses.push(`COALESCE(NULLIF(c.nrc, ''), 'ZZZZZZZZZZ') ASC`);
    }

    // 3. Filtro y relevancia para parámetro dedicado `nit`
    const nitTrim = String(nit || '').trim();
    if (nitTrim) {
        const cleanNit = nitTrim.replace(/[-\s]/g, '');
        const useNorm = shouldUseNormalizedDoc(nitTrim);
        if (useNorm) {
            whereClause += ` AND (c.nit LIKE ? OR c.numero_documento LIKE ? OR REPLACE(c.nit, '-', '') LIKE ? OR REPLACE(c.numero_documento, '-', '') LIKE ?) `;
            whereParams.push(`%${nitTrim}%`, `%${nitTrim}%`, `%${cleanNit}%`, `%${cleanNit}%`);

            orderClauses.push(`CASE
                WHEN c.nit = ? OR c.numero_documento = ? THEN 0
                WHEN REPLACE(COALESCE(c.nit, ''), '-', '') = ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') = ? THEN 1
                WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 10
                WHEN REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ? THEN 12
                WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 20
                ELSE 22
            END ASC`);
            orderParams.push(
                nitTrim, nitTrim,
                cleanNit, cleanNit,
                `${nitTrim}%`, `${nitTrim}%`,
                `${cleanNit}%`, `${cleanNit}%`,
                `%${nitTrim}%`, `%${nitTrim}%`
            );

            orderClauses.push(`LEAST(
                IF(LOCATE(?, COALESCE(c.nit, '')) > 0, LOCATE(?, COALESCE(c.nit, '')), 999),
                IF(LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                IF(LOCATE(?, COALESCE(c.numero_documento, '')) > 0, LOCATE(?, COALESCE(c.numero_documento, '')), 999),
                IF(LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')) > 0, LOCATE(?, REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
            ) ASC`);
            orderParams.push(nitTrim, nitTrim, cleanNit, cleanNit, nitTrim, nitTrim, cleanNit, cleanNit);
            orderClauses.push(`LEAST(
                IF(c.nit LIKE ? OR REPLACE(COALESCE(c.nit, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.nit, ''), '-', '')), 999),
                IF(c.numero_documento LIKE ? OR REPLACE(COALESCE(c.numero_documento, ''), '-', '') LIKE ?, CHAR_LENGTH(REPLACE(COALESCE(c.numero_documento, ''), '-', '')), 999)
            ) ASC`);
            orderParams.push(`%${nitTrim}%`, `%${cleanNit}%`, `%${nitTrim}%`, `%${cleanNit}%`);
        } else {
            whereClause += ` AND (c.nit LIKE ? OR c.numero_documento LIKE ?) `;
            whereParams.push(`%${nitTrim}%`, `%${nitTrim}%`);

            orderClauses.push(`CASE
                WHEN c.nit = ? OR c.numero_documento = ? THEN 0
                WHEN c.nit LIKE ? OR c.numero_documento LIKE ? THEN 10
                ELSE 20
            END ASC`);
            orderParams.push(nitTrim, nitTrim, `${nitTrim}%`, `${nitTrim}%`);

            orderClauses.push(`LEAST(
                IF(LOCATE(?, COALESCE(c.nit, '')) > 0, LOCATE(?, COALESCE(c.nit, '')), 999),
                IF(LOCATE(?, COALESCE(c.numero_documento, '')) > 0, LOCATE(?, COALESCE(c.numero_documento, '')), 999)
            ) ASC`);
            orderParams.push(nitTrim, nitTrim, nitTrim, nitTrim);
            orderClauses.push(`LEAST(
                IF(c.nit LIKE ?, CHAR_LENGTH(c.nit), 999),
                IF(c.numero_documento LIKE ?, CHAR_LENGTH(c.numero_documento), 999)
            ) ASC`);
            orderParams.push(`%${nitTrim}%`, `%${nitTrim}%`);
        }
        orderClauses.push(`COALESCE(NULLIF(c.nit, ''), COALESCE(NULLIF(c.numero_documento, ''), 'ZZZZZZZZZZ')) ASC`);
    }

    // 4. Filtro y relevancia para parámetro dedicado `nombre`
    const rawNombre = String(nombre || '').trim();
    const nombreWords = rawNombre ? getSearchWords(rawNombre) : [];
    if (nombreWords.length > 0) {
        const nameScoreExprs = [];
        const nameScoreParams = [];
        nombreWords.forEach((word) => {
            const likeWord = `%${word}%`;
            const prefixWord = `${word}%`;
            const boundaryWord = `% ${word}%`;
            whereClause += ` AND (c.nombre LIKE ? OR c.nombre_comercial LIKE ?) `;
            whereParams.push(likeWord, likeWord);

            nameScoreExprs.push(`CASE
                WHEN c.nombre = ? OR c.nombre_comercial = ? THEN 0
                WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 10
                WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 20
                ELSE 30
            END`);
            nameScoreParams.push(word, word, prefixWord, prefixWord, boundaryWord, boundaryWord);
        });

        orderClauses.push(`(${nameScoreExprs.join(' + ')}) ASC`);
        orderParams.push(...nameScoreParams);

        if (nombreWords.length > 1) {
            orderClauses.push(`CASE
                WHEN c.nombre = ? OR c.nombre_comercial = ? THEN 0
                WHEN c.nombre LIKE ? OR c.nombre_comercial LIKE ? THEN 1
                ELSE 2
            END ASC`);
            orderParams.push(rawNombre, rawNombre, `${rawNombre}%`, `${rawNombre}%`);
        }
    }

    // 5. Filtros booleanos
    if (es_credito === '1') {
        whereClause += ` AND c.es_credito = 1 `;
    }
    if (es_anticipado === '1') {
        whereClause += ` AND c.es_anticipado = 1 `;
    }
    if (es_trupput === '1') {
        whereClause += ` AND c.es_trupput = 1 `;
    }

    // Orden alfabético determinístico final (sin filesort extra cuando no hay búsqueda)
    orderClauses.push('c.nombre ASC');

    return {
        whereClause,
        whereParams,
        orderByClause: `ORDER BY ${orderClauses.join(', ')}`,
        orderParams
    };
};

module.exports = {
    getSearchWords,
    shouldUseNormalizedDoc,
    isNitFocusedToken,
    buildCustomerSearchQuery
};
