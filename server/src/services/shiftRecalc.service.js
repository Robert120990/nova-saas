/**
 * Single source of truth for recalculating and hydrating POS shift totals and expected cash.
 */

const normalizePaymentMethod = (method) => (method && String(method).trim()) || '01';

/**
 * Computes emitted, non-voided sales totals grouped by payment method for a single shift.
 */
async function getShiftSalesByMethod(connOrPool, shiftId) {
    // sales_payments.monto para efectivo ('01') guarda el billete recibido (puede incluir vuelto),
    // por lo que se asigna por venta: no-cash conserva su monto exacto y efectivo recibe el
    // remanente de total_pagar (GREATEST(0, total_pagar - pagos no-cash)).
    const [rows] = await connOrPool.query(`
        SELECT 
            a.metodo_pago as code, 
            cat.description as name, 
            SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE a.sum_monto END) as total
        FROM (
            SELECT 
                h.id,
                h.total_pagar,
                h.non_cash,
                COALESCE(p.metodo_pago, '99') as metodo_pago,
                SUM(COALESCE(p.monto, h.total_pagar, 0)) as sum_monto
            FROM (
                SELECT 
                    h.id, 
                    h.total_pagar,
                    COALESCE(SUM(CASE WHEN p.metodo_pago IS NOT NULL AND p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) as non_cash
                FROM sales_headers h
                LEFT JOIN sales_payments p ON p.sale_id = h.id
                WHERE h.shift_id = ? AND h.estado = 'emitido'
                AND COALESCE(h.tipo_documento, '01') NOT IN ('04', '07')
                AND COALESCE(h.dte_type, '01') NOT IN ('04', '07')
                AND (p.id IS NOT NULL OR COALESCE(h.condicion_operacion, 1) != 2)
                AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                GROUP BY h.id, h.total_pagar
            ) h
            LEFT JOIN sales_payments p ON p.sale_id = h.id
            GROUP BY h.id, h.total_pagar, h.non_cash, COALESCE(p.metodo_pago, '99')
        ) a
        LEFT JOIN cat_017_forma_pago cat ON a.metodo_pago COLLATE utf8mb4_unicode_ci = cat.code COLLATE utf8mb4_unicode_ci
        GROUP BY a.metodo_pago, cat.description
    `, [shiftId]);

    let totalSales = 0;
    let cashSales = 0;
    let cardSales = 0;
    let transferSales = 0;
    let otherSales = 0;
    const methods = rows.map(m => {
        const total = parseFloat(m.total || 0);
        if (m.code === '01') cashSales += total;
        else if (m.code === '02' || m.code === '03') cardSales += total;
        else if (m.code === '05') transferSales += total;
        else otherSales += total;
        totalSales += total;
        return {
            code: m.code,
            name: m.name || `Método ${m.code}`,
            total
        };
    });

    return { methods, totalSales, cashSales, cardSales, transferSales, otherSales };
}

/**
 * Queries live sales and cash income metrics in bulk for a list of shift rows.
 */
async function getBulkShiftLiveMetrics(connOrPool, shiftRows) {
    const metricsMap = new Map();
    const shiftIds = [...new Set((shiftRows || []).map(r => Number(r.id)).filter(n => Number.isInteger(n) && n > 0))];
    if (shiftIds.length === 0) return metricsMap;

    const [[salesByShift], [cashIncomesByShift]] = await Promise.all([
        connOrPool.query(`
            SELECT
                t.shift_id,
                SUM(t.cash_amt + t.non_cash_amt) AS total_sales,
                SUM(t.cash_amt) AS cash_sales,
                SUM(t.card_amt) AS card_sales,
                SUM(t.transfer_amt) AS transfer_sales,
                SUM(t.other_amt) AS other_sales
            FROM (
                SELECT
                    h.id,
                    h.shift_id,
                    CASE WHEN MAX(p.metodo_pago = '01') = 1
                         THEN GREATEST(0, COALESCE(h.total_pagar, 0) - COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0))
                         ELSE 0 END AS cash_amt,
                    COALESCE(SUM(CASE WHEN p.metodo_pago IS NOT NULL AND p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0)
                        + CASE WHEN MAX(p.id) IS NULL THEN COALESCE(h.total_pagar, 0) ELSE 0 END AS non_cash_amt,
                    COALESCE(SUM(CASE WHEN p.metodo_pago IN ('02', '03') THEN p.monto ELSE 0 END), 0) AS card_amt,
                    COALESCE(SUM(CASE WHEN p.metodo_pago = '05' THEN p.monto ELSE 0 END), 0) AS transfer_amt,
                    COALESCE(SUM(CASE WHEN p.metodo_pago IS NOT NULL AND p.metodo_pago NOT IN ('01', '02', '03', '05') THEN p.monto ELSE 0 END), 0)
                        + CASE WHEN MAX(p.id) IS NULL THEN COALESCE(h.total_pagar, 0) ELSE 0 END AS other_amt
                FROM sales_headers h
                LEFT JOIN sales_payments p ON p.sale_id = h.id
                WHERE h.shift_id IN (?) AND h.estado = 'emitido'
                  AND COALESCE(h.tipo_documento, '01') NOT IN ('04', '07')
                  AND COALESCE(h.dte_type, '01') NOT IN ('04', '07')
                  AND (p.id IS NOT NULL OR COALESCE(h.condicion_operacion, 1) != 2)
                  AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                GROUP BY h.id, h.shift_id, h.total_pagar
            ) t
            GROUP BY t.shift_id
        `, [shiftIds]),
        connOrPool.query(`
            SELECT shift_id, COALESCE(SUM(amount), 0) AS cash_incomes
            FROM pos_shift_incomes
            WHERE shift_id IN (?)
              AND (payment_method IS NULL OR payment_method = '' OR payment_method = '01')
            GROUP BY shift_id
        `, [shiftIds])
    ]);

    const salesMap = new Map(salesByShift.map(item => [Number(item.shift_id), item]));
    const incomesMap = new Map(cashIncomesByShift.map(item => [Number(item.shift_id), parseFloat(item.cash_incomes || 0)]));

    for (const row of shiftRows) {
        const sid = Number(row.id);
        const s = salesMap.get(sid);
        const totalSales = Number(parseFloat(s?.total_sales || 0).toFixed(2));
        const cashSales = Number(parseFloat(s?.cash_sales || 0).toFixed(2));
        const cardSales = Number(parseFloat(s?.card_sales || 0).toFixed(2));
        const transferSales = Number(parseFloat(s?.transfer_sales || 0).toFixed(2));
        const otherSales = Number(parseFloat(s?.other_sales || 0).toFixed(2));
        const cashIncomes = Number((incomesMap.get(sid) || 0).toFixed(2));

        const expectedCash = Number((
            parseFloat(row.opening_balance || 0)
            + cashSales
            + cardSales
            + cashIncomes
            - parseFloat(row.total_expenses || 0)
            - parseFloat(row.total_remesas || 0)
            - parseFloat(row.total_puntos || 0)
            - parseFloat(row.total_tarjetas || 0)
            - parseFloat(row.closing_balance || 0)
        ).toFixed(2));

        const difference = row.arqueado
            ? Number((parseFloat(row.actual_cash || 0) - expectedCash).toFixed(2))
            : 0;

        metricsMap.set(sid, {
            totalSales,
            cashSales,
            cardSales,
            transferSales,
            otherSales,
            cashIncomes,
            expectedCash,
            difference
        });
    }

    return metricsMap;
}

/**
 * Recalculates and persists all sales, breakdown totals, expected_cash and difference for one shift.
 */
async function recalculateShiftTotals(connOrPool, shiftId) {
    const sid = Number(shiftId);
    if (!Number.isInteger(sid) || sid <= 0) return null;

    const [shifts] = await connOrPool.query(
        'SELECT id, opening_balance, closing_balance, actual_cash, arqueado, status FROM pos_shifts WHERE id = ? LIMIT 1',
        [sid]
    );
    if (shifts.length === 0) return null;
    const shift = shifts[0];

    const [
        salesMetrics,
        [incomeRows],
        [[expRow]],
        [[remRow]],
        [[ptsRow]],
        [[tarRow]]
    ] = await Promise.all([
        getShiftSalesByMethod(connOrPool, sid),
        connOrPool.query('SELECT COALESCE(SUM(amount), 0) AS total_incomes, COALESCE(SUM(CASE WHEN payment_method IS NULL OR payment_method = "" OR payment_method = "01" THEN amount ELSE 0 END), 0) AS cash_incomes FROM pos_shift_incomes WHERE shift_id = ?', [sid]),
        connOrPool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM pos_shift_expenses WHERE shift_id = ?', [sid]),
        connOrPool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM pos_shift_remesas WHERE shift_id = ?', [sid]),
        connOrPool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM pos_shift_puntos WHERE shift_id = ?', [sid]),
        connOrPool.query('SELECT COALESCE(SUM(amount), 0) AS total FROM pos_shift_tarjetas WHERE shift_id = ?', [sid])
    ]);

    const totalIncomes = Number(parseFloat(incomeRows[0]?.total_incomes || 0).toFixed(2));
    const cashIncomes = Number(parseFloat(incomeRows[0]?.cash_incomes || 0).toFixed(2));
    const totalExpenses = Number(parseFloat(expRow?.total || 0).toFixed(2));
    const totalRemesas = Number(parseFloat(remRow?.total || 0).toFixed(2));
    const totalPuntos = Number(parseFloat(ptsRow?.total || 0).toFixed(2));
    const totalTarjetas = Number(parseFloat(tarRow?.total || 0).toFixed(2));

    const totalSales = Number(salesMetrics.totalSales.toFixed(2));
    const cashSales = Number(salesMetrics.cashSales.toFixed(2));
    const cardSales = Number(salesMetrics.cardSales.toFixed(2));
    const transferSales = Number(salesMetrics.transferSales.toFixed(2));
    const otherSales = Number(salesMetrics.otherSales.toFixed(2));

    const expectedCash = Number((
        parseFloat(shift.opening_balance || 0)
        + cashSales
        + cardSales
        + cashIncomes
        - totalExpenses
        - totalRemesas
        - totalPuntos
        - totalTarjetas
        - parseFloat(shift.closing_balance || 0)
    ).toFixed(2));

    const difference = shift.arqueado
        ? Number((parseFloat(shift.actual_cash || 0) - expectedCash).toFixed(2))
        : 0;

    await connOrPool.query(`
        UPDATE pos_shifts SET
            total_sales = ?,
            cash_sales = ?,
            card_sales = ?,
            transfer_sales = ?,
            other_sales = ?,
            total_incomes = ?,
            total_expenses = ?,
            total_remesas = ?,
            total_puntos = ?,
            total_tarjetas = ?,
            expected_cash = ?,
            difference = ?
        WHERE id = ?
    `, [
        totalSales,
        cashSales,
        cardSales,
        transferSales,
        otherSales,
        totalIncomes,
        totalExpenses,
        totalRemesas,
        totalPuntos,
        totalTarjetas,
        expectedCash,
        difference,
        sid
    ]);

    return {
        shiftId: sid,
        totalSales,
        cashSales,
        cardSales,
        transferSales,
        otherSales,
        totalIncomes,
        cashIncomes,
        totalExpenses,
        totalRemesas,
        totalPuntos,
        totalTarjetas,
        expectedCash,
        difference
    };
}

/**
 * Recalculates persisted totals for an array of unique shift IDs.
 */
async function recalculateMultipleShifts(connOrPool, shiftIds) {
    const uniqueIds = [...new Set((shiftIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
    const results = [];
    for (const sid of uniqueIds) {
        const res = await recalculateShiftTotals(connOrPool, sid);
        if (res) results.push(res);
    }
    return results;
}

module.exports = {
    normalizePaymentMethod,
    getShiftSalesByMethod,
    getBulkShiftLiveMetrics,
    recalculateShiftTotals,
    recalculateMultipleShifts
};
