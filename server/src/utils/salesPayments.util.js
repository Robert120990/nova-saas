const round2 = (n) => Math.round((parseFloat(n) || 0) * 100) / 100;

/**
 * Normalizes sale payments so that stored `sales_payments.monto` reflects
 * net applied payment amounts (stripping cash change/vuelto and preventing
 * accidental barcode scans or duplicate rows from exceeding `total_pagar`).
 *
 * Rules:
 * - Non-cash payments (metodo_pago !== '01') are allocated first, capped to `totalPagar`.
 * - Cash payments (metodo_pago === '01') are allocated up to the remaining `totalPagar - nonCash`.
 * - Partial payments (e.g. credit down payments < totalPagar) are preserved untouched.
 * - Entries with zero or negative applied amount are dropped.
 * - Original array order is preserved for remaining entries.
 *
 * @param {Array<Object>} payments
 * @param {number|string} totalPagar
 * @returns {Array<{codigo: string, metodo_pago: string, monto: number, referencia: string|null}>}
 */
function normalizeSalePayments(payments, totalPagar) {
    if (!Array.isArray(payments) || payments.length === 0) return [];

    const parsedTarget = parseFloat(totalPagar);
    const hasCap = Number.isFinite(parsedTarget);
    const target = hasCap ? Math.max(0, round2(parsedTarget)) : null;

    const cleaned = payments
        .map((p, idx) => {
            const metodo = String(p?.codigo || p?.metodo_pago || '01').trim().padStart(2, '0');
            const monto = round2(p?.monto);
            const rawRef = p?.referencia ?? p?.num_cheque ?? p?.last_digits ?? null;
            const referencia = rawRef != null && String(rawRef).trim() !== ''
                ? String(rawRef).trim().slice(0, 100)
                : null;
            return { idx, codigo: metodo, metodo_pago: metodo, monto, referencia };
        })
        .filter((p) => p.monto > 0);

    if (cleaned.length === 0) return [];
    if (!hasCap) {
        return cleaned.map(({ codigo, metodo_pago, monto, referencia }) => ({
            codigo,
            metodo_pago,
            monto,
            referencia
        }));
    }
    if (target <= 0) return [];

    const allocated = new Map();
    let remaining = target;

    // 1. Allocate non-cash payments first (cards, transfers, checks, etc.)
    for (const p of cleaned) {
        if (p.metodo_pago === '01') continue;
        const applied = round2(Math.min(p.monto, remaining));
        if (applied > 0) {
            allocated.set(p.idx, applied);
            remaining = round2(Math.max(0, remaining - applied));
        }
    }

    // 2. Allocate cash ('01') payments up to whatever balance remains (strips vuelto)
    for (const p of cleaned) {
        if (p.metodo_pago !== '01') continue;
        const applied = round2(Math.min(p.monto, remaining));
        if (applied > 0) {
            allocated.set(p.idx, applied);
            remaining = round2(Math.max(0, remaining - applied));
        }
    }

    return cleaned
        .filter((p) => allocated.has(p.idx))
        .map((p) => ({
            codigo: p.codigo,
            metodo_pago: p.metodo_pago,
            monto: allocated.get(p.idx),
            referencia: p.referencia
        }));
}

module.exports = {
    round2,
    normalizeSalePayments
};
