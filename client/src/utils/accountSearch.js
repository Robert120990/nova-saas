import { matchScore } from './fuzzySearch.js';

export const normalizeAccountText = (text) =>
    String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

export const compactAccountCode = (code) =>
    normalizeAccountText(code).replace(/[^a-z0-9]/g, '');

/**
 * Filtra y ordena cuentas contables de forma dinámica soportando búsquedas alfanuméricas
 * (código con o sin puntos/guiones, nombre, cuenta padre, tipo de cuenta y tokens combinados).
 */
export function filterAndRankAccounts(
    accounts = [],
    query = '',
    { typeId = '', onlyDetail = false, includeInactive = false } = {}
) {
    const safeList = Array.isArray(accounts) ? accounts : [];
    const qNorm = normalizeAccountText(query).trim();
    const qCompact = compactAccountCode(qNorm);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

    const results = [];

    for (const acc of safeList) {
        if (!acc) continue;
        if (!includeInactive && (acc.active === 0 || acc.active === false)) continue;
        if (onlyDetail && !(acc.allows_entries === 1 || acc.allows_entries === true)) continue;
        if (typeId && String(acc.account_type_id) !== String(typeId)) continue;

        if (tokens.length === 0) {
            results.push({ acc, rank: 0 });
            continue;
        }

        const codeNorm = normalizeAccountText(acc.code);
        const codeCompact = compactAccountCode(acc.code);
        const nameNorm = normalizeAccountText(acc.name);
        const parentNorm = normalizeAccountText(acc.parent_name);
        const typeNorm = normalizeAccountText(acc.type_name);
        const searchable = `${codeNorm} ${codeCompact} ${nameNorm} ${parentNorm} ${typeNorm}`;

        let allTokensMatch = true;
        let fuzzyPenalty = 0;

        for (const token of tokens) {
            const tokenCompact = token.replace(/[^a-z0-9]/g, '');
            const directCode = codeNorm.includes(token) || (tokenCompact.length > 0 && codeCompact.includes(tokenCompact));
            const directText = nameNorm.includes(token) || parentNorm.includes(token) || typeNorm.includes(token);

            if (directCode || directText) {
                continue;
            }

            const fuzzy = matchScore(`${acc.name} ${acc.parent_name || ''}`, token);
            if (fuzzy === null) {
                allTokensMatch = false;
                break;
            }
            fuzzyPenalty += 10 + fuzzy;
        }

        if (!allTokensMatch) continue;

        let rank = 4 + fuzzyPenalty;
        if (codeNorm === qNorm || (qCompact && codeCompact === qCompact)) {
            rank = 0;
        } else if (codeNorm.startsWith(qNorm) || (qCompact && codeCompact.startsWith(qCompact))) {
            rank = 1;
        } else if (nameNorm.startsWith(qNorm)) {
            rank = 2;
        } else if (fuzzyPenalty === 0 && (nameNorm.includes(qNorm) || searchable.includes(qNorm))) {
            rank = 3;
        }

        results.push({ acc, rank });
    }

    results.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return String(a.acc.code || '').localeCompare(String(b.acc.code || ''), 'es', { numeric: true });
    });

    return results.map(r => r.acc);
}
