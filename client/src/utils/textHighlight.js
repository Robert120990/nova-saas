/**
 * Utilidades de detección de búsqueda enfocada en NIT (>9 dígitos)
 * y cálculo de rangos coincidentes para resaltar y subrayar resultados.
 */

const MATCH_PRIORITY = {
    none: 0,
    contains: 1,
    prefix: 2,
    exact: 3
};

const normalizeToken = (str) =>
    String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

const buildIndexMap = (str, stripDashes = false) => {
    const chars = [];
    const indices = [];
    for (let i = 0; i < str.length; i++) {
        const rawChar = str[i];
        if (stripDashes && (rawChar === '-' || rawChar === ' ')) continue;
        const norm = normalizeToken(rawChar);
        for (let k = 0; k < norm.length; k++) {
            chars.push(norm[k]);
            indices.push(i);
        }
    }
    return { normalized: chars.join(''), indices };
};

export const shouldUseNormalizedDocToken = (token) => {
    const t = String(token || '').trim();
    if (!/\d/.test(t)) return false;
    const clean = t.replace(/[-\s]/g, '');
    if (clean.length < 2) return false;
    return t.includes('-') || (/^\d+$/.test(t) && t.length >= 5);
};

/**
 * Devuelve true cuando el usuario digita un código numérico con más de 9 dígitos
 * (sin contar guiones ni espacios), lo que en El Salvador indica búsqueda por NIT.
 */
export const isNitFocusedSearch = (query) => {
    const trimmed = String(query || '').trim();
    if (!trimmed) return false;
    if (/^[\d\s-]+$/.test(trimmed) && trimmed.replace(/\D/g, '').length > 9) {
        return true;
    }
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return tokens.some((tok) => /^[\d-]+$/.test(tok) && tok.replace(/\D/g, '').length > 9);
};

const mergeRanges = (ranges) => {
    if (ranges.length <= 1) return ranges;
    const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
        const prev = merged[merged.length - 1];
        const curr = sorted[i];
        if (curr[0] <= prev[1]) {
            prev[1] = Math.max(prev[1], curr[1]);
        } else {
            merged.push(curr);
        }
    }
    return merged;
};

/**
 * Analiza cómo coincide `query` dentro de `text` y devuelve:
 * - matchType: 'exact' | 'prefix' | 'contains' | 'none'
 * - ranges: arreglo de [inicio, fin] sobre el texto original
 */
export const analyzeFieldMatch = (text, query, { docField = false } = {}) => {
    const rawText = String(text ?? '');
    const rawQuery = String(query ?? '').trim();
    if (!rawText || !rawQuery) {
        return { matchType: 'none', ranges: [] };
    }

    const wholeNumericNit = docField && /^[\d\s-]+$/.test(rawQuery) && rawQuery.replace(/\D/g, '').length > 9;
    const tokens = wholeNumericNit
        ? [rawQuery]
        : [...new Set(rawQuery.split(/\s+/).filter(Boolean))];

    const plainMap = buildIndexMap(rawText, false);
    let strippedMap = null;

    const ranges = [];
    let bestType = 'none';

    const updateBest = (candidate) => {
        if (MATCH_PRIORITY[candidate] > MATCH_PRIORITY[bestType]) {
            bestType = candidate;
        }
    };

    for (const token of tokens) {
        const normToken = normalizeToken(token);
        if (!normToken) continue;

        const plainIdx = plainMap.normalized.indexOf(normToken);
        if (plainIdx !== -1) {
            const origStart = plainMap.indices[plainIdx];
            const origEnd = plainMap.indices[plainIdx + normToken.length - 1] + 1;
            ranges.push([origStart, origEnd]);
            if (plainIdx === 0 && normToken.length === plainMap.normalized.length) {
                updateBest('exact');
            } else if (plainIdx === 0) {
                updateBest('prefix');
            } else {
                updateBest('contains');
            }
            continue;
        }

        if (docField && (wholeNumericNit || isNitFocusedSearch(token) || shouldUseNormalizedDocToken(token))) {
            const cleanToken = normToken.replace(/[-\s]/g, '');
            if (!cleanToken) continue;
            if (!strippedMap) {
                strippedMap = buildIndexMap(rawText, true);
            }
            const stripIdx = strippedMap.normalized.indexOf(cleanToken);
            if (stripIdx !== -1) {
                const origStart = strippedMap.indices[stripIdx];
                const origEnd = strippedMap.indices[stripIdx + cleanToken.length - 1] + 1;
                ranges.push([origStart, origEnd]);
                if (stripIdx === 0 && cleanToken.length === strippedMap.normalized.length) {
                    updateBest('exact');
                } else if (stripIdx === 0) {
                    updateBest('prefix');
                } else {
                    updateBest('contains');
                }
            }
        }
    }

    return {
        matchType: bestType,
        ranges: mergeRanges(ranges)
    };
};

export const getHighlightSegments = (text, query, options = {}) => {
    const rawText = String(text ?? '');
    const { matchType, ranges } = analyzeFieldMatch(rawText, query, options);
    if (!ranges.length) {
        return {
            matchType: 'none',
            segments: [{ text: rawText, highlighted: false }]
        };
    }

    const segments = [];
    let cursor = 0;
    for (const [start, end] of ranges) {
        if (start > cursor) {
            segments.push({ text: rawText.slice(cursor, start), highlighted: false });
        }
        segments.push({ text: rawText.slice(start, end), highlighted: true });
        cursor = end;
    }
    if (cursor < rawText.length) {
        segments.push({ text: rawText.slice(cursor), highlighted: false });
    }

    return { matchType, segments };
};
