/**
 * Evaluador matemático seguro para CommandPalette (Ctrl+K).
 * - Soporta: +, -, *, /, ^, x, X, ×, ÷, %, paréntesis () y decimales (. o ,).
 * - Tolera espacios arbitrarios: '15*8', '15 * 8', '15* 8', '15 *8'.
 * - Tolera prefijo o sufijo '=': '=278+177+75' o '278+177+75='.
 * - Calcula porcentajes comerciales directamente en el árbol sintáctico:
 *     100 + 13%        => 113  (recargo / IVA)
 *     100 - 15%        => 85   (descuento)
 *     (200+300) + 13%  => 565  (porcentaje sobre subtotal)
 *     500 * 10%        => 50   (comisión / proporción)
 *     100 / 50%        => 200
 *     15%              => 0.15
 * - 100% seguro: Analizador por descenso recursivo puro (cero eval, cero Function).
 *   Inmune a inyección de código, XSS y manipulación de rutas/pantallas.
 */

const normalizeNumericSeparators = (str) => {
    let normalized = str;
    // Si contiene tanto ',' como '.', las comas son separadores de miles (ej: 1,250.50)
    if (normalized.includes(',') && normalized.includes('.')) {
        normalized = normalized.replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
        if (normalized.includes(',')) return null;
        return normalized;
    }
    if (normalized.includes(',')) {
        // Separadores de miles en formato USD / El Salvador (ej: 1,000 o 1,000,000)
        normalized = normalized.replace(/(^|[^\d.,])([1-9]\d{0,2}(?:,\d{3})+)(?=$|[^\d.,])/g, (_, prefix, num) => {
            return prefix + num.replace(/,/g, '');
        });
        // Coma usada como separador decimal (ej: 15,5 + 4,5 o 0,125)
        normalized = normalized.replace(/(\d+),(\d+)/g, '$1.$2');
        if (normalized.includes(',')) return null;
    }
    return normalized;
};

/**
 * Detecta un número independiente sin operaciones matemáticas (ej: "100", "6,553.04", "$1,250.50").
 * Se utiliza para aplicar automáticamente × 1.13 (IVA 13%) en CommandPalette (Ctrl+K).
 */
export function parsePlainNumber(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;
    let str = rawInput.trim();
    if (!str || str.startsWith('=') || str.endsWith('=')) return null;

    str = str.replace(/\$/g, '').trim();
    if (!str || !/\d/.test(str)) return null;

    // Solo permitir un número simple (opcional signo negativo inicial, dígitos, comas y punto)
    if (!/^-?[0-9.,]+$/.test(str)) return null;
    if (str.endsWith('.') || str.endsWith(',') || str.startsWith(',') || str === '-' || str === '-.') return null;

    const rawDisplay = str;
    const normalized = normalizeNumericSeparators(str);
    if (!normalized) return null;

    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(normalized) || normalized.endsWith('.')) return null;

    const value = Number(normalized);
    if (!Number.isFinite(value)) return null;

    return { value, rawDisplay };
}

export function evaluateSafeMath(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;
    let str = rawInput.trim();
    const hadEqualSign = str.startsWith('=') || str.endsWith('=');
    if (str.startsWith('=')) str = str.slice(1).trim();
    if (str.endsWith('=')) str = str.slice(0, -1).trim();
    str = str.replace(/\$/g, '').trim();
    if (!str || !/\d/.test(str)) return null;

    // Whitelist estricta: solo dígitos, espacios, puntos/comas decimales y operadores válidos
    if (!/^[0-9\s.,+*^xX×÷/%()-]+$/.test(str)) return null;

    // Debe contener al menos un operador/paréntesis o haber incluido '='
    if (!/[+*^xX×÷/%()-]/.test(str) && !hadEqualSign) return null;

    // Si termina en un operador binario incompleto (ej: '15 +') o '(' incompleto, esperar al siguiente número
    if (/[+*^xX×÷/-]\s*$/.test(str) || /\(\s*$/.test(str)) return null;

    // Normalizar operadores de multiplicación y división
    str = str.replace(/[xX×]/g, '*').replace(/÷/g, '/');

    // Manejo inteligente de comas y puntos
    str = normalizeNumericSeparators(str);
    if (!str) return null;

    // Tokenizar la expresión
    const rawTokens = [];
    let i = 0;
    while (i < str.length) {
        const ch = str[i];
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        if (/[0-9.]/.test(ch)) {
            let numStr = '';
            let dotCount = 0;
            while (i < str.length && /[0-9.]/.test(str[i])) {
                if (str[i] === '.') dotCount++;
                if (dotCount > 1) return null;
                numStr += str[i];
                i++;
            }
            if (numStr === '.' || numStr.endsWith('.')) return null;
            const num = Number(numStr);
            if (!Number.isFinite(num)) return null;
            rawTokens.push({ type: 'number', value: num });
            continue;
        }
        if ('+-*/^%()'.includes(ch)) {
            rawTokens.push({ type: 'operator', value: ch });
            i++;
            continue;
        }
        return null;
    }

    if (rawTokens.length === 0) return null;

    // Insertar multiplicación implícita: ej. 2(5+3) => 2*(5+3), (2)(3) => (2)*(3)
    const tokens = [];
    for (let idx = 0; idx < rawTokens.length; idx++) {
        const curr = rawTokens[idx];
        const prev = tokens[tokens.length - 1];
        if (prev) {
            const prevIsValueEnd =
                prev.type === 'number' ||
                prev.value === ')' ||
                prev.value === '%';
            const currIsParenStart = curr.value === '(';
            const prevIsCloseOrPct = prev.value === ')' || prev.value === '%';
            const currIsNumber = curr.type === 'number';

            if ((prevIsValueEnd && currIsParenStart) || (prevIsCloseOrPct && currIsNumber)) {
                tokens.push({ type: 'operator', value: '*' });
            }
        }
        tokens.push(curr);
    }

    // Verificar que exista una operación real (al menos 2 números, un '%' o '=')
    const numberCount = tokens.filter(t => t.type === 'number').length;
    const hasPercent = tokens.some(t => t.value === '%');
    if (!hadEqualSign && numberCount < 2 && !hasPercent) return null;

    let pos = 0;
    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parsePrimary = () => {
        if (!peek()) return null;
        if (peek().value === '(') {
            consume();
            const val = parseExpression();
            if (val === null) return null;
            if (!peek() || peek().value !== ')') return null;
            consume();
            let resultVal = val;
            let isPercent = false;
            while (peek() && peek().value === '%') {
                consume();
                resultVal = resultVal / 100;
                isPercent = true;
            }
            return { value: resultVal, isPercent };
        }
        if (peek().type === 'number') {
            let val = consume().value;
            let isPercent = false;
            while (peek() && peek().value === '%') {
                consume();
                val = val / 100;
                isPercent = true;
            }
            return { value: val, isPercent };
        }
        return null;
    };

    const parsePower = () => {
        let base = parsePrimary();
        if (!base) return null;
        if (peek() && peek().value === '^') {
            consume();
            const exp = parseFactor();
            if (!exp) return null;
            return { value: Math.pow(base.value, exp.value), isPercent: false };
        }
        return base;
    };

    const parseFactor = () => {
        if (!peek()) return null;
        if (peek().value === '+') {
            consume();
            return parseFactor();
        }
        if (peek().value === '-') {
            consume();
            const factor = parseFactor();
            return factor ? { value: -factor.value, isPercent: factor.isPercent } : null;
        }
        return parsePower();
    };

    const parseTerm = () => {
        let left = parseFactor();
        if (!left) return null;
        while (peek() && (peek().value === '*' || peek().value === '/')) {
            const op = consume().value;
            const right = parseFactor();
            if (!right) return null;
            if (op === '/') {
                if (right.value === 0) return null;
                left = { value: left.value / right.value, isPercent: false };
            } else {
                left = { value: left.value * right.value, isPercent: false };
            }
        }
        return left;
    };

    const parseExpression = () => {
        const first = parseTerm();
        if (!first) return null;
        let total = first.value;
        let leftAllPercent = first.isPercent;

        while (peek() && (peek().value === '+' || peek().value === '-')) {
            const op = consume().value;
            const right = parseTerm();
            if (!right) return null;

            if (right.isPercent && !leftAllPercent) {
                const delta = total * right.value;
                total = op === '+' ? total + delta : total - delta;
            } else {
                total = op === '+' ? total + right.value : total - right.value;
                if (!right.isPercent) leftAllPercent = false;
            }
        }
        return total;
    };

    const result = parseExpression();
    if (result === null || pos !== tokens.length) return null;
    if (!Number.isFinite(result) || Number.isNaN(result)) return null;

    // Redondear a máximo 6 decimales sin ceros superfluos
    return Math.round(result * 1000000) / 1000000;
}

const roundDecimals = (val, decimals) => {
    const factor = Math.pow(10, decimals);
    const sign = val < 0 ? -1 : 1;
    const rounded = sign * (Math.round((Math.abs(val) + Number.EPSILON) * factor) / factor);
    return rounded === 0 ? 0 : rounded;
};

/**
 * Devuelve el resultado matemático junto con el desglose comercial (IVA 13% El Salvador)
 * para renderizar los 4 recuadros de Calculadora Instantánea en CommandPalette (Ctrl+K):
 * - + IVA 13%
 * - IVA (13%)
 * - NETO (SIN IVA)
 * - IVA DESGLOSADO
 *
 * Si se ingresa un número simple sin ninguna operación (ej. "100" o "6,553.04"),
 * lo multiplica automáticamente por 1.13 y muestra el desglose comercial sobre el valor base.
 */
export function evaluateSafeMathDetails(rawInput) {
    let numericResult = evaluateSafeMath(rawInput);
    let expr = String(rawInput || '').trim();
    let autoIvaApplied = false;
    let commercialBase = null;

    if (numericResult !== null) {
        if (expr.startsWith('=')) expr = expr.slice(1).trim();
        if (expr.endsWith('=')) expr = expr.slice(0, -1).trim();
        commercialBase = numericResult;
    } else {
        const plain = parsePlainNumber(rawInput);
        if (!plain) return null;
        autoIvaApplied = true;
        commercialBase = plain.value;
        numericResult = roundDecimals(plain.value * 1.13, 6);
        expr = `${plain.rawDisplay} × 1.13`;
    }

    const rounded = roundDecimals(numericResult, 4);
    const formatted = rounded.toLocaleString('en-US', {
        minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
        maximumFractionDigits: 4
    });

    const currency = rounded.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    const baseRounded = roundDecimals(commercialBase, 4);
    const iva13 = roundDecimals(baseRounded * 0.13, 2);
    const plusIva = roundDecimals(baseRounded * 1.13, 2);
    const netFromIncluded = roundDecimals(baseRounded / 1.13, 2);
    const ivaFromIncluded = roundDecimals(baseRounded - netFromIncluded, 2);

    return {
        expression: expr,
        autoIvaApplied,
        raw: rounded,
        formatted,
        currency,
        commercial: {
            plusIva: plusIva.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            iva13: iva13.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            netFromIncluded: netFromIncluded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            ivaFromIncluded: ivaFromIncluded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        }
    };
}

/**
 * Copia texto al portapapeles con soporte tanto para HTTPS/localhost (Clipboard API)
 * como para entornos HTTP en red local (fallback con textarea invisible).
 */
export async function copyTextToClipboard(text) {
    const str = String(text ?? '');
    if (!str) return false;

    if (navigator?.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(str);
            return true;
        } catch {
            // Continuar con fallback si falla en contexto no seguro (HTTP LAN)
        }
    }

    try {
        const textarea = document.createElement('textarea');
        textarea.value = str;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textarea);
        return copied;
    } catch {
        return false;
    }
}
