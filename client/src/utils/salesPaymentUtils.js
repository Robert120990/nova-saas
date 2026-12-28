const round2 = (n) => Math.round((parseFloat(n) || 0) * 100) / 100;

/**
 * Calculates remaining cash amount due after subtracting non-cash payments.
 */
export function getCashBalanceDue(payments, saleTotal) {
    const total = Math.max(0, round2(saleTotal));
    const nonCashPaid = (Array.isArray(payments) ? payments : []).reduce((acc, p) => {
        const code = String(p?.metodo_pago || p?.codigo || '01').trim().padStart(2, '0');
        return code !== '01' ? acc + (parseFloat(p?.monto) || 0) : acc;
    }, 0);
    return Math.max(0, round2(total - nonCashPaid));
}

/**
 * Normalizes terminal payments before submitting to `/api/sales` so that
 * cash (`01`) never stores tendered bills / change (vuelto) above the sale total.
 */
export function normalizeTerminalPayments(payments, saleTotal) {
    if (!Array.isArray(payments) || payments.length === 0) return [];
    const target = Math.max(0, round2(saleTotal));
    if (target <= 0) return [];

    const cleaned = payments
        .map((p, idx) => ({
            idx,
            codigo: String(p?.metodo_pago || p?.codigo || '01').trim().padStart(2, '0'),
            monto: round2(p?.monto),
            referencia: p?.referencia || p?.num_cheque || p?.last_digits || null
        }))
        .filter((p) => p.monto > 0);

    const allocated = new Map();
    let remaining = target;

    for (const p of cleaned) {
        if (p.codigo === '01') continue;
        const applied = round2(Math.min(p.monto, remaining));
        if (applied > 0) {
            allocated.set(p.idx, applied);
            remaining = round2(Math.max(0, remaining - applied));
        }
    }

    for (const p of cleaned) {
        if (p.codigo !== '01') continue;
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
            monto: allocated.get(p.idx),
            referencia: p.referencia
        }));
}
