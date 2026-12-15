const pool = require('../config/db');
const pdfService = require('../services/pdf.service');
const excelService = require('../services/excel.service');
const { ncSignSql } = require('../services/dteQueryFilters');

/**
 * Gestión de Turnos de Punto de Venta (Corte de Caja)
 */

const getConflictSellers = async (companyId, sellerIds, excludeShiftId = null) => {
    if (!sellerIds || sellerIds.length === 0) return [];
    const ids = sellerIds.map(Number).filter(Boolean);
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const excludeClause = excludeShiftId ? 'AND ps.id <> ?' : '';
    const query = `
        SELECT DISTINCT seller_id
        FROM (
            SELECT pss.seller_id
            FROM pos_shift_sellers pss
            JOIN pos_shifts ps ON ps.id = pss.shift_id
            WHERE ps.company_id = ? AND ps.status = 'open'
              ${excludeClause}
              AND pss.seller_id IN (${placeholders})
            UNION
            SELECT ps.seller_id
            FROM pos_shifts ps
            WHERE ps.company_id = ? AND ps.status = 'open'
              ${excludeClause}
              AND ps.seller_id IN (${placeholders})
        ) t
    `;
    const params = [
        companyId,
        ...(excludeShiftId ? [excludeShiftId] : []),
        ...ids,
        companyId,
        ...(excludeShiftId ? [excludeShiftId] : []),
        ...ids
    ];
    const [rows] = await pool.query(query, params);
    return rows.map(r => r.seller_id);
};

const getSellerNames = async (sellerIds) => {
    if (!sellerIds || sellerIds.length === 0) return [];
    const [rows] = await pool.query(
        'SELECT id, nombre FROM sellers WHERE id IN (?)',
        [sellerIds]
    );
    return rows;
};

const assertNoSellerConflicts = async (companyId, sellerIds, excludeShiftId = null) => {
    const conflicts = await getConflictSellers(companyId, sellerIds, excludeShiftId);
    if (conflicts.length === 0) return;
    const names = await getSellerNames(conflicts);
    const nameList = names.map(n => n.nombre).join(', ');
    const err = new Error(`Los vendedores ya asignados a otro turno activo no pueden seleccionarse: ${nameList}`);
    err.status = 400;
    throw err;
};

const getCurrentShift = async (req, res) => {
    const { pos_id, seller_id, branch_id } = req.query;
    try {
        const cleanPosId = (pos_id && pos_id !== 'undefined' && pos_id !== 'null' && String(pos_id).trim() !== '') ? Number(pos_id) : null;
        const cleanSellerId = (seller_id && seller_id !== 'undefined' && seller_id !== 'null' && String(seller_id).trim() !== '') ? Number(seller_id) : null;
        const cleanBranchId = (branch_id && branch_id !== 'undefined' && branch_id !== 'null' && String(branch_id).trim() !== '') ? Number(branch_id) : null;

        // Caso 1: Se pasó seller_id (Terminal de Ventas / POS)
        if (cleanSellerId) {
            // Verificar primero si el vendedor tiene un turno activo en la empresa (y sucursal si aplica)
            let sellerShiftQuery = `
                SELECT s.*, sel.nombre as seller_name, p.nombre as pos_name
                FROM pos_shifts s
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                WHERE s.company_id = ? AND s.status = 'open'
                  AND (s.seller_id = ? OR EXISTS (
                      SELECT 1 FROM pos_shift_sellers pss
                      WHERE pss.shift_id = s.id AND pss.seller_id = ?
                  ))
            `;
            const sellerShiftParams = [req.company_id, cleanSellerId, cleanSellerId];
            if (cleanBranchId) {
                sellerShiftQuery += ` AND s.branch_id = ?`;
                sellerShiftParams.push(cleanBranchId);
            }
            sellerShiftQuery += ` ORDER BY s.start_time DESC LIMIT 1`;
            const [sellerShifts] = await pool.query(sellerShiftQuery, sellerShiftParams);

            if (sellerShifts.length > 0) {
                return res.json({
                    open: true,
                    shift: sellerShifts[0],
                    isAssigned: true
                });
            }

            // Si el vendedor no tiene turno asignado pero se solicitó un pos_id específico
            if (cleanPosId) {
                let posShiftQuery = `
                    SELECT s.*, sel.nombre as seller_name, p.nombre as pos_name
                    FROM pos_shifts s
                    LEFT JOIN sellers sel ON s.seller_id = sel.id
                    LEFT JOIN points_of_sale p ON s.pos_id = p.id
                    WHERE s.company_id = ? AND s.status = 'open' AND s.pos_id = ?
                `;
                const posShiftParams = [req.company_id, cleanPosId];
                if (cleanBranchId) {
                    posShiftQuery += ` AND s.branch_id = ?`;
                    posShiftParams.push(cleanBranchId);
                }
                posShiftQuery += ` ORDER BY s.start_time DESC LIMIT 1`;
                const [posShifts] = await pool.query(posShiftQuery, posShiftParams);

                if (posShifts.length > 0) {
                    return res.json({
                        open: true,
                        shift: posShifts[0],
                        isAssigned: false,
                        responsable_name: posShifts[0].seller_name
                    });
                }
            }

            return res.json({ open: false });
        }

        // Caso 2: No se pasó seller_id, pero sí pos_id
        if (cleanPosId) {
            let query = `
                SELECT s.*, sel.nombre as seller_name, p.nombre as pos_name
                FROM pos_shifts s
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                WHERE s.company_id = ? AND s.status = 'open' AND s.pos_id = ?
            `;
            const params = [req.company_id, cleanPosId];
            if (cleanBranchId) {
                query += ` AND s.branch_id = ?`;
                params.push(cleanBranchId);
            }
            query += ` ORDER BY s.start_time DESC LIMIT 1`;
            const [shifts] = await pool.query(query, params);

            if (shifts.length === 0) {
                return res.json({ open: false });
            }
            return res.json({ open: true, shift: shifts[0] });
        }

        // Caso 3: Consulta general (pantalla Corte de Caja con branch_id)
        let query = `
            SELECT s.*, sel.nombre as seller_name, p.nombre as pos_name
            FROM pos_shifts s
            LEFT JOIN sellers sel ON s.seller_id = sel.id
            LEFT JOIN points_of_sale p ON s.pos_id = p.id
            WHERE s.company_id = ? AND s.status = 'open'
        `;
        const params = [req.company_id];
        if (cleanBranchId) {
            query += ` AND s.branch_id = ?`;
            params.push(cleanBranchId);
        }
        query += ` ORDER BY s.start_time DESC`;
        const [shifts] = await pool.query(query, params);

        if (shifts.length === 0) {
            return res.json({ open: false });
        }

        res.json({ open: true, shifts });
    } catch (error) {
        console.error('Error in getCurrentShift:', error);
        res.status(500).json({ message: 'Error al verificar turno' });
    }
};

const openShift = async (req, res) => {
    const { pos_id, branch_id, seller_id, opening_balance, assigned_sellers } = req.body;
    
    try {
        // Verificar si ya hay uno abierto
        const [existing] = await pool.query(`
            SELECT id FROM pos_shifts 
            WHERE company_id = ? AND pos_id = ? AND status = 'open'
        `, [req.company_id, pos_id]);

        if (existing.length > 0) {
            return res.status(400).json({ message: 'Ya existe un turno abierto para este punto de venta' });
        }

        // Insertar responsable + vendedores adicionales en pos_shift_sellers
        const sellerIds = [Number(seller_id)];
        if (assigned_sellers && Array.isArray(assigned_sellers)) {
            for (const sid of assigned_sellers) {
                const rawId = typeof sid === 'object' && sid !== null ? (sid.seller_id || sid.id) : sid;
                const id = Number(rawId);
                if (id && !sellerIds.includes(id)) {
                    sellerIds.push(id);
                }
            }
        }

        // Validar que ningún vendedor esté asignado a otro turno activo
        try {
            await assertNoSellerConflicts(req.company_id, sellerIds);
        } catch (err) {
            return res.status(err.status || 400).json({ message: err.message });
        }

        // Calcular siguiente shift_number por sucursal + fecha
        const [numRow] = await pool.query(`
            SELECT COALESCE(MAX(shift_number), 0) + 1 AS next
            FROM pos_shifts
            WHERE company_id = ? AND pos_id = ? AND shift_date = CURDATE()
        `, [req.company_id, pos_id]);

        const shiftNumber = numRow[0].next;

        const [result] = await pool.query(`
            INSERT INTO pos_shifts (company_id, branch_id, pos_id, seller_id, start_time, shift_date, shift_number, opening_balance, status)
            VALUES (?, ?, ?, ?, NOW(), CURDATE(), ?, ?, 'open')
        `, [req.company_id, branch_id, pos_id, seller_id, shiftNumber, opening_balance || 0]);

        const shiftId = result.insertId;

        for (const sid of sellerIds) {
            await pool.query(`
                INSERT IGNORE INTO pos_shift_sellers (shift_id, seller_id)
                VALUES (?, ?)
            `, [shiftId, sid]);
        }

        const today = new Date().toISOString().split('T')[0];

        res.status(201).json({ 
            id: shiftId, 
            shift_id: shiftId,
            shift_number: shiftNumber,
            shift_date: today,
            assigned_count: sellerIds.length,
            message: 'Turno abierto exitosamente'
        });
    } catch (error) {
        console.error('Error in openShift:', error);
        res.status(500).json({ message: 'Error al abrir turno' });
    }
};

const getShiftSummary = async (req, res) => {    const { id } = req.params;
    console.log(`[DEBUG] getShiftSummary called for ID: ${id}`);
    try {
        // Obtener datos del turno con nombres
        const [shifts] = await pool.query(`
            SELECT ps.*, s.nombre as seller_name, p.nombre as pos_name, b.nombre as branch_name
            FROM pos_shifts ps
            LEFT JOIN sellers s ON ps.seller_id = s.id
            LEFT JOIN points_of_sale p ON ps.pos_id = p.id
            LEFT JOIN branches b ON ps.branch_id = b.id
            WHERE ps.id = ? AND ps.company_id = ?
        `, [id, req.company_id]);
        if (shifts.length === 0) {
            console.error(`[DEBUG] Shift ${id} not found for company ${req.company_id}`);
            return res.status(404).json({ message: 'Turno no encontrado' });
        }
        const shift = shifts[0];
        console.log(`[DEBUG] Found shift:`, JSON.stringify(shift));

        // Sumar ventas por método de pago con nombres reales.
        // sales_payments.monto para efectivo ('01') guarda el billete recibido (puede incluir vuelto),
        // por lo que se asigna por venta: no-cash conserva su monto exacto y efectivo recibe el
        // remanente de total_pagar (GREATEST(0, total_pagar - pagos no-cash)).
        const [salesByMethod] = await pool.query(`
            SELECT 
                a.metodo_pago as code, 
                cat.description as name, 
                SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE a.sum_monto END) as total
            FROM (
                SELECT 
                    h.id,
                    h.total_pagar,
                    h.non_cash,
                    p.metodo_pago,
                    SUM(p.monto) as sum_monto
                FROM (
                    SELECT 
                        h.id, 
                        h.total_pagar,
                        COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) as non_cash
                    FROM sales_headers h
                    JOIN sales_payments p ON p.sale_id = h.id
                    WHERE h.shift_id = ? AND h.estado = 'emitido'
                    AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                    GROUP BY h.id
                ) h
                JOIN sales_payments p ON p.sale_id = h.id
                GROUP BY h.id, h.total_pagar, h.non_cash, p.metodo_pago
            ) a
            LEFT JOIN cat_017_forma_pago cat ON a.metodo_pago COLLATE utf8mb4_unicode_ci = cat.code COLLATE utf8mb4_unicode_ci
            GROUP BY a.metodo_pago, cat.description
        `, [id]);
        console.log(`[DEBUG] Sales by Method:`, JSON.stringify(salesByMethod));

        // Obtener Gastos
        const [expenses] = await pool.query('SELECT description, amount FROM pos_shift_expenses WHERE shift_id = ?', [id]);
        
        // Obtener Ingresos
        const [incomes] = await pool.query(`
            SELECT i.description, i.amount, i.payment_method, cat.description as payment_method_name 
            FROM pos_shift_incomes i
            LEFT JOIN cat_017_forma_pago cat ON i.payment_method COLLATE utf8mb4_unicode_ci = cat.code COLLATE utf8mb4_unicode_ci
            WHERE i.shift_id = ?
         `, [id]);

        // Obtener Remesas
        const [remesas] = await pool.query('SELECT numero, description, amount FROM pos_shift_remesas WHERE shift_id = ? ORDER BY numero', [id]);

        // Obtener Canjes de Puntos
        const [puntos] = await pool.query('SELECT description, amount FROM pos_shift_puntos WHERE shift_id = ?', [id]);

        // Obtener Comprobantes de Tarjetas
        const [tarjetas] = await pool.query('SELECT num_tarjeta, num_autorizacion, description, amount FROM pos_shift_tarjetas WHERE shift_id = ? ORDER BY id ASC', [id]);

        // Ventas por categoría de producto
        const [salesByCategory] = await pool.query(`
            SELECT 
                COALESCE(pc.name, 'Sin Categoría') as categoria,
                SUM(si.cantidad * ${ncSignSql('h')}) as cantidad,
                SUM((si.cantidad * si.precio_unitario - COALESCE(si.monto_descuento, 0)) * ${ncSignSql('h')}) as total
            FROM sales_items si
            JOIN sales_headers h ON si.sale_id = h.id
            LEFT JOIN products p ON si.product_id = p.id
            LEFT JOIN product_categories pc ON p.category_id = pc.id
            WHERE h.shift_id = ? AND h.estado = 'emitido'
            AND COALESCE(h.tipo_documento, '01') NOT IN ('04', '07')
            AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
            GROUP BY pc.name
            ORDER BY total DESC
        `, [id]);

        let totalSales = 0;
        let cashSales = 0;
        const methods = salesByMethod.map(m => {
            const total = parseFloat(m.total || 0);
            if (m.code === '01') cashSales = total;
            totalSales += total;
            return {
                code: m.code,
                name: m.name || `Método ${m.code}`,
                total: total
            };
        });

        const cashIncomes = incomes
            .filter(i => !i.payment_method || i.payment_method === '01')
            .reduce((acc, i) => acc + parseFloat(i.amount || 0), 0);

        const summary = {
            id: Number(shift.id),
            status: shift.status,
            pos_id: shift.pos_id,
            seller_name: shift.seller_name || 'Sin vendedor',
            pos_name: shift.pos_name || 'Sin terminal',
            branch_name: shift.branch_name || 'Sin sucursal',
            start_time: shift.start_time,
            end_time: shift.end_time || null,
            opening_balance: parseFloat(shift.opening_balance || 0),
            closing_balance: parseFloat(shift.closing_balance || 0),
            total_sales: totalSales,
            cash: cashSales,
            methods: methods,
            expenses: expenses.map(e => ({ description: e.description, amount: parseFloat(e.amount || 0) })),
            incomes: incomes.map(i => ({ description: i.description, amount: parseFloat(i.amount || 0), method: i.payment_method_name, payment_method: i.payment_method })),
            remesas: remesas.map(r => ({ numero: r.numero, description: r.description, amount: parseFloat(r.amount || 0) })),
            puntos: puntos.map(p => ({ description: p.description, amount: parseFloat(p.amount || 0) })),
            tarjetas: tarjetas.map(t => ({
                num_tarjeta: t.num_tarjeta || '',
                num_autorizacion: t.num_autorizacion || '',
                description: t.description || '',
                amount: parseFloat(t.amount || 0)
            })),
            arqueado: shift.arqueado ? 1 : 0,
            total_expenses: parseFloat(shift.total_expenses || expenses.reduce((acc, e) => acc + parseFloat(e.amount || 0), 0)),
            total_incomes: parseFloat(shift.total_incomes || incomes.reduce((acc, i) => acc + parseFloat(i.amount || 0), 0)),
            total_remesas: parseFloat(shift.total_remesas || remesas.reduce((acc, r) => acc + parseFloat(r.amount || 0), 0)),
            total_puntos: parseFloat(shift.total_puntos || puntos.reduce((acc, p) => acc + parseFloat(p.amount || 0), 0)),
            total_tarjetas: parseFloat(shift.total_tarjetas || tarjetas.reduce((acc, t) => acc + parseFloat(t.amount || 0), 0)),
            actual: parseFloat(shift.actual_cash || 0),
            expected: parseFloat(shift.expected_cash || (parseFloat(shift.opening_balance || 0) + cashSales - parseFloat(shift.closing_balance || 0))),
            difference: parseFloat(shift.difference || 0),
            salesByCategory: salesByCategory.map(c => ({
                categoria: c.categoria,
                cantidad: parseFloat(c.cantidad || 0),
                total: parseFloat(c.total || 0)
            }))
        };

        summary.expected_cash = summary.opening_balance + summary.cash + cashIncomes - summary.total_expenses - summary.total_remesas - summary.total_puntos - summary.total_tarjetas - summary.closing_balance;
        summary.expected = summary.expected_cash;

        console.log(`[DEBUG] Final Summary:`, JSON.stringify(summary));
        res.json(summary);
    } catch (error) {
        console.error('Error in getShiftSummary:', error);
        res.status(500).json({ message: 'Error al obtener resumen del turno', detail: error.message });
    }
};

// Guarda (o re-guarda) los datos del arqueo de un turno sin cambiar su estado.
// Se ejecuta en transacción: elimina gastos/ingresos/remesas previos y los re-inserta,
// recalculando el efectivo esperado, el contado y la diferencia.
const saveArqueoData = async (conn, shift, { actual_cash, opening_balance, closing_balance, expenses = [], incomes = [], remesas = [], puntos = [], tarjetas = [] }) => {
    const { id } = shift;

    // 1. Limpiar datos previos del arqueo (permite re-arqueo sin duplicados)
    await conn.query(`DELETE FROM pos_shift_expenses WHERE shift_id = ?`, [id]);
    await conn.query(`DELETE FROM pos_shift_incomes WHERE shift_id = ?`, [id]);
    await conn.query(`DELETE FROM pos_shift_remesas WHERE shift_id = ?`, [id]);
    await conn.query(`DELETE FROM pos_shift_puntos WHERE shift_id = ?`, [id]);
    await conn.query(`DELETE FROM pos_shift_tarjetas WHERE shift_id = ?`, [id]);

    // 2. Guardar gastos
    let totalExpenses = 0;
    for (const exp of expenses) {
        const amount = parseFloat(exp.amount || 0);
        if (amount > 0) {
            await conn.query(`
                INSERT INTO pos_shift_expenses (shift_id, description, amount)
                VALUES (?, ?, ?)
            `, [id, exp.description || 'Gasto operativo', amount]);
            totalExpenses += amount;
        }
    }

    // 3. Guardar otros ingresos
    let totalIncomes = 0;
    let cashIncomes = 0;
    for (const inc of incomes) {
        const amount = parseFloat(inc.amount || 0);
        if (amount > 0) {
            await conn.query(`
                INSERT INTO pos_shift_incomes (shift_id, description, amount, payment_method)
                VALUES (?, ?, ?, ?)
            `, [id, inc.description || 'Ingreso adicional', amount, inc.payment_method || '01']);

            totalIncomes += amount;
            if (inc.payment_method === '01') {
                cashIncomes += amount;
            }
        }
    }

    // 4. Guardar remesas
    let totalRemesas = 0;
    let remesaNum = 0;
    for (const rem of remesas) {
        const amount = parseFloat(rem.amount || 0);
        if (amount > 0) {
            remesaNum++;
            await conn.query(`
                INSERT INTO pos_shift_remesas (shift_id, numero, description, amount)
                VALUES (?, ?, ?, ?)
            `, [id, remesaNum, rem.description || 'Remesa', amount]);
            totalRemesas += amount;
        }
    }

    // 4b. Guardar canjes de puntos
    let totalPuntos = 0;
    for (const punto of puntos) {
        const amount = parseFloat(punto.amount || 0);
        if (amount > 0) {
            await conn.query(`
                INSERT INTO pos_shift_puntos (shift_id, description, amount)
                VALUES (?, ?, ?)
            `, [id, punto.description || 'Canje de puntos', amount]);
            totalPuntos += amount;
        }
    }

    // 4c. Guardar comprobantes de tarjetas
    let totalTarjetas = 0;
    for (const tar of tarjetas) {
        const amount = parseFloat(tar.amount || 0);
        if (amount > 0) {
            await conn.query(`
                INSERT INTO pos_shift_tarjetas (shift_id, num_tarjeta, num_autorizacion, description, amount)
                VALUES (?, ?, ?, ?, ?)
            `, [id, tar.num_tarjeta || '', tar.num_autorizacion || '', tar.description || 'Comprobante de tarjeta', amount]);
            totalTarjetas += amount;
        }
    }

    // 5. Calcular totales de ventas del turno.
    // Misma asignación que getShiftSummary: efectivo = remanente de total_pagar por venta.
    const [salesTotals] = await conn.query(`
        SELECT 
            SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE 0 END) as cash,
            SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE a.sum_monto END) as total,
            SUM(CASE WHEN a.metodo_pago IN ('02', '03') THEN a.sum_monto ELSE 0 END) as card,
            SUM(CASE WHEN a.metodo_pago = '05' THEN a.sum_monto ELSE 0 END) as transfer,
            SUM(CASE WHEN a.metodo_pago NOT IN ('01', '02', '03', '05', '99') THEN a.sum_monto ELSE 0 END) as other
        FROM (
            SELECT 
                h.id,
                h.total_pagar,
                h.non_cash,
                p.metodo_pago,
                SUM(p.monto) as sum_monto
            FROM (
                SELECT 
                    h.id, 
                    h.total_pagar,
                    COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) as non_cash
                FROM sales_headers h
                JOIN sales_payments p ON p.sale_id = h.id
                WHERE h.shift_id = ? AND h.estado = 'emitido'
                AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                GROUP BY h.id
            ) h
            JOIN sales_payments p ON p.sale_id = h.id
            GROUP BY h.id, h.total_pagar, h.non_cash, p.metodo_pago
        ) a
    `, [id]);

    const totals = salesTotals[0];
    const cashSales = parseFloat(totals.cash || 0);
    const cardSales = parseFloat(totals.card || 0);
    const transferSales = parseFloat(totals.transfer || 0);
    const otherSales = parseFloat(totals.other || 0);

    const openingBalance = opening_balance !== undefined && opening_balance !== null && opening_balance !== ''
        ? (parseFloat(opening_balance) || 0)
        : parseFloat(shift.opening_balance || 0);
    const closingBalance = closing_balance !== undefined && closing_balance !== null && closing_balance !== ''
        ? (parseFloat(closing_balance) || 0)
        : parseFloat(shift.closing_balance || 0);

    // EFECTIVO ESPERADO = (FONDO INICIAL + VENTAS CASH + INGRESOS CASH) - GASTOS - REMESAS - PUNTOS - TARJETAS - FONDO FINAL
    const expectedCash = openingBalance + cashSales + cashIncomes - totalExpenses - totalRemesas - totalPuntos - totalTarjetas - closingBalance;
    const actualCash = parseFloat(actual_cash || 0);
    const difference = actualCash - expectedCash;

    await conn.query(`
        UPDATE pos_shifts SET 
            opening_balance = ?,
            closing_balance = ?,
            expected_cash = ?,
            actual_cash = ?,
            difference = ?,
            cash_sales = ?,
            card_sales = ?,
            transfer_sales = ?,
            other_sales = ?,
            total_sales = ?,
            total_expenses = ?,
            total_incomes = ?,
            total_remesas = ?,
            total_puntos = ?,
            total_tarjetas = ?,
            arqueado = 1
        WHERE id = ?
    `, [
        openingBalance,
        closingBalance,
        expectedCash,
        actualCash,
        difference,
        cashSales,
        cardSales,
        transferSales,
        otherSales,
        parseFloat(totals.total || 0),
        totalExpenses,
        totalIncomes,
        totalRemesas,
        totalPuntos,
        totalTarjetas,
        id
    ]);

    return { openingBalance, closingBalance, expectedCash, actualCash, difference, cardSales, transferSales, otherSales, totalExpenses, totalIncomes, totalRemesas, totalPuntos, totalTarjetas };
};

const saveArqueo = async (req, res) => {
    const { id } = req.params;
    const { actual_cash, opening_balance, closing_balance, expenses = [], incomes = [], remesas = [], puntos = [], tarjetas = [] } = req.body;

    try {
        const [shifts] = await pool.query('SELECT * FROM pos_shifts WHERE id = ? AND company_id = ?', [id, req.company_id]);
        if (shifts.length === 0) return res.status(404).json({ message: 'Turno no encontrado' });

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const result = await saveArqueoData(conn, shifts[0], { actual_cash, opening_balance, closing_balance, expenses, incomes, remesas, puntos, tarjetas });
            await conn.commit();
            res.json({ message: 'Arqueo guardado correctamente', summary: result });
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error('Error in saveArqueo:', error);
        res.status(500).json({ message: 'Error al guardar arqueo' });
    }
};

const closeShift = async (req, res) => {
    const { id } = req.params;
    const { actual_cash, opening_balance, closing_balance, expenses = [], incomes = [], remesas = [], puntos = [], tarjetas = [] } = req.body;

    try {
        // Obtener resumen actual
        const [shifts] = await pool.query('SELECT * FROM pos_shifts WHERE id = ? AND company_id = ?', [id, req.company_id]);
        if (shifts.length === 0) return res.status(404).json({ message: 'Turno no encontrado' });
        const shift = shifts[0];

        if (shift.status === 'closed') return res.status(400).json({ message: 'El turno ya se encuentra cerrado' });

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            // Si vienen datos de arqueo, guardarlos antes de finalizar
            let summary = null;
            const hasArqueoData = actual_cash !== undefined && actual_cash !== null && actual_cash !== '';
            if (hasArqueoData) {
                summary = await saveArqueoData(conn, shift, { actual_cash, opening_balance, closing_balance, expenses, incomes, remesas, puntos, tarjetas });
            } else {
                // Si el cajero cerró sin desglose físico de arqueo, calcular y persistir ventas reales del turno desde sales_headers
                const [salesTotals] = await conn.query(`
                    SELECT 
                        SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE 0 END) as cash,
                        SUM(CASE WHEN a.metodo_pago = '01' THEN GREATEST(0, COALESCE(a.total_pagar, 0) - a.non_cash) ELSE a.sum_monto END) as total,
                        SUM(CASE WHEN a.metodo_pago IN ('02', '03') THEN a.sum_monto ELSE 0 END) as card,
                        SUM(CASE WHEN a.metodo_pago = '05' THEN a.sum_monto ELSE 0 END) as transfer,
                        SUM(CASE WHEN a.metodo_pago NOT IN ('01', '02', '03', '05', '99') THEN a.sum_monto ELSE 0 END) as other
                    FROM (
                        SELECT 
                            h.id,
                            h.total_pagar,
                            h.non_cash,
                            p.metodo_pago,
                            SUM(p.monto) as sum_monto
                        FROM (
                            SELECT 
                                h.id, 
                                h.total_pagar,
                                COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) as non_cash
                            FROM sales_headers h
                            JOIN sales_payments p ON p.sale_id = h.id
                            WHERE h.shift_id = ? AND h.estado = 'emitido'
                            AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                            GROUP BY h.id
                        ) h
                        JOIN sales_payments p ON p.sale_id = h.id
                        GROUP BY h.id, h.total_pagar, h.non_cash, p.metodo_pago
                    ) a
                `, [id]);

                const totals = salesTotals[0] || {};
                const totalSales = parseFloat(totals.total || 0);
                const cashSales = parseFloat(totals.cash || 0);
                const cardSales = parseFloat(totals.card || 0);
                const transferSales = parseFloat(totals.transfer || 0);
                const otherSales = parseFloat(totals.other || 0);
                const opening = opening_balance !== undefined && opening_balance !== null && opening_balance !== ''
                    ? (parseFloat(opening_balance) || 0)
                    : parseFloat(shift.opening_balance || 0);
                const closing = closing_balance !== undefined && closing_balance !== null && closing_balance !== ''
                    ? (parseFloat(closing_balance) || 0)
                    : parseFloat(shift.closing_balance || 0);
                const expectedCash = opening + cashSales - closing;

                await conn.query(`
                    UPDATE pos_shifts SET 
                        opening_balance = ?,
                        closing_balance = ?,
                        total_sales = ?,
                        cash_sales = ?,
                        card_sales = ?,
                        transfer_sales = ?,
                        other_sales = ?,
                        expected_cash = ?,
                        actual_cash = CASE WHEN actual_cash = 0 OR actual_cash IS NULL THEN ? ELSE actual_cash END,
                        difference = CASE WHEN actual_cash = 0 OR actual_cash IS NULL THEN 0 ELSE actual_cash - ? END,
                        arqueado = 1
                    WHERE id = ?
                `, [opening, closing, totalSales, cashSales, cardSales, transferSales, otherSales, expectedCash, expectedCash, expectedCash, id]);
            }

            // Finalizar el turno (el arqueo no es requisito)
            await conn.query(
                `UPDATE pos_shifts SET end_time = NOW(), status = 'closed' WHERE id = ?`,
                [id]
            );

            await conn.commit();

            if (!summary) {
                const [updated] = await pool.query('SELECT * FROM pos_shifts WHERE id = ?', [id]);
                const s = updated[0];
                summary = {
                    openingBalance: parseFloat(s.opening_balance || 0),
                    closingBalance: parseFloat(s.closing_balance || 0),
                    expectedCash: parseFloat(s.expected_cash || 0),
                    actualCash: parseFloat(s.actual_cash || 0),
                    difference: parseFloat(s.difference || 0),
                    totalExpenses: parseFloat(s.total_expenses || 0),
                    totalIncomes: parseFloat(s.total_incomes || 0),
                    totalRemesas: parseFloat(s.total_remesas || 0),
                    totalPuntos: parseFloat(s.total_puntos || 0)
                };
            }

            res.json({
                message: 'Turno finalizado correctamente',
                summary: {
                    opening_balance: summary.openingBalance,
                    closing_balance: summary.closingBalance,
                    expected: summary.expectedCash,
                    actual: summary.actualCash,
                    difference: summary.difference,
                    expenses: summary.totalExpenses,
                    incomes: summary.totalIncomes,
                    remesas: summary.totalRemesas,
                    puntos: summary.totalPuntos
                }
            });
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    } catch (error) {
        console.error('Error in closeShift:', error);
        res.status(500).json({ message: 'Error al cerrar turno' });
    }
};

const getShiftsHistory = async (req, res) => {
    const { branch_id, seller_id, status, search, start_date, end_date, page = 1, limit = 15 } = req.query;
    try {
        const pageNum = Math.max(1, parseInt(page));
        const limitNum = Math.min(50, Math.max(1, parseInt(limit) || 15));
        const offset = (pageNum - 1) * limitNum;

        let whereSql = ` WHERE s.company_id = ?`;
        const params = [req.company_id];

        if (branch_id) {
            whereSql += ` AND s.branch_id = ?`;
            params.push(branch_id);
        }
        if (seller_id) {
            whereSql += ` AND s.seller_id = ?`;
            params.push(seller_id);
        }
        if (status) {
            whereSql += ` AND s.status = ?`;
            params.push(status);
        }
        if (search) {
            whereSql += ` AND (sel.nombre LIKE ? OR p.nombre LIKE ?)`;
            params.push(`%${search}%`, `%${search}%`);
        }
        if (start_date) {
            whereSql += ` AND s.start_time >= ?`;
            params.push(`${start_date} 00:00:00`);
        }
        if (end_date) {
            whereSql += ` AND s.start_time <= ?`;
            params.push(`${end_date} 23:59:59`);
        }

        const baseJoins = `
            FROM pos_shifts s
            JOIN sellers sel ON s.seller_id = sel.id
            JOIN points_of_sale p ON s.pos_id = p.id
            JOIN branches b ON s.branch_id = b.id
            ${whereSql}
        `;

        const countSql = `SELECT COUNT(*) as total ${baseJoins}`;
        const dataSql = `
            SELECT s.*, sel.nombre as seller_name, p.nombre as pos_name, b.nombre as branch_name
            ${baseJoins}
            ORDER BY s.start_time DESC LIMIT ? OFFSET ?
        `;
        const dataParams = [...params, limitNum, offset];

        const [[[{ total }]], [rows]] = await Promise.all([
            pool.query(countSql, params),
            pool.query(dataSql, dataParams)
        ]);

        // Calcular ventas únicamente para los turnos de la página actual (evita escaneo global de sales_headers)
        const shiftIds = rows.map(r => r.id);
        if (shiftIds.length > 0) {
            const [salesByShift] = await pool.query(`
                SELECT
                    t.shift_id,
                    SUM(t.cash_amt + t.non_cash_amt) as total,
                    SUM(t.cash_amt) as cash_sales,
                    SUM(t.card_amt) as card_sales,
                    SUM(t.transfer_amt) as transfer_sales,
                    SUM(t.other_amt) as other_sales
                FROM (
                    SELECT
                        h.id,
                        h.shift_id,
                        CASE WHEN MAX(p.metodo_pago = '01') = 1
                             THEN GREATEST(0, COALESCE(h.total_pagar, 0) - COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0))
                             ELSE 0 END as cash_amt,
                        COALESCE(SUM(CASE WHEN p.metodo_pago != '01' THEN p.monto ELSE 0 END), 0) as non_cash_amt,
                        COALESCE(SUM(CASE WHEN p.metodo_pago IN ('02', '03') THEN p.monto ELSE 0 END), 0) as card_amt,
                        COALESCE(SUM(CASE WHEN p.metodo_pago = '05' THEN p.monto ELSE 0 END), 0) as transfer_amt,
                        COALESCE(SUM(CASE WHEN p.metodo_pago NOT IN ('01', '02', '03', '05', '99') THEN p.monto ELSE 0 END), 0) as other_amt
                    FROM sales_headers h
                    JOIN sales_payments p ON p.sale_id = h.id
                    WHERE h.shift_id IN (?) AND h.estado = 'emitido'
                      AND COALESCE(h.tipo_documento, '01') NOT IN ('05', '07')
                      AND NOT EXISTS (SELECT 1 FROM dtes WHERE venta_id = h.id AND status = 'INVALIDADO')
                    GROUP BY h.id, h.shift_id, h.total_pagar
                ) t
                GROUP BY t.shift_id
            `, [shiftIds]);

            const salesMap = new Map(salesByShift.map(item => [Number(item.shift_id), item]));
            for (const row of rows) {
                const s = salesMap.get(Number(row.id));
                row.total_sales = s?.total != null ? s.total : (row.total_sales || 0);
                row.cash_sales = s?.cash_sales != null ? s.cash_sales : (row.cash_sales || 0);
                row.card_sales = s?.card_sales != null ? s.card_sales : (row.card_sales || 0);
                row.transfer_sales = s?.transfer_sales != null ? s.transfer_sales : (row.transfer_sales || 0);
                row.other_sales = s?.other_sales != null ? s.other_sales : (row.other_sales || 0);
            }
        }

        const totalPages = Math.ceil(total / limitNum);

        res.json({ data: rows, total, page: pageNum, totalPages });
    } catch (error) {
        console.error('Error in getShiftsHistory:', error);
        res.status(500).json({ message: 'Error al obtener historial de turnos' });
    }
};

const exportArqueosPDF = async (req, res) => {
    try {
        const { start_date, end_date, branch_id, pos_ids, shift_id, detailed } = req.query;
        const companyId = req.company_id || req.user?.company_id;

        if (!companyId) return res.status(401).json({ message: 'No autorizado' });
        if (!shift_id && (!start_date || !end_date)) return res.status(400).json({ message: 'Rango de fechas o ID de turno es requerido' });

        const [companyRows] = await pool.query('SELECT razon_social, nit, nrc FROM companies WHERE id = ?', [companyId]);
        const company = companyRows[0] || { razon_social: 'EMPRESA', nit: '', nrc: '' };

        let branchName = 'Todas las sucursales';
        if (branch_id && branch_id !== 'all') {
            const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ?', [branch_id]);
            if (branchRows.length > 0) branchName = branchRows[0].nombre;
        }

        let sql = `
            SELECT
                s.id,
                s.shift_number,
                s.start_time,
                s.end_time,
                s.status,
                s.arqueado,
                s.opening_balance,
                s.closing_balance,
                s.total_sales,
                s.cash_sales,
                s.card_sales,
                s.transfer_sales,
                s.other_sales,
                s.total_incomes,
                s.total_expenses,
                s.total_remesas,
                s.total_puntos,
                s.total_tarjetas,
                s.expected_cash,
                s.actual_cash,
                s.difference,
                sel.nombre as seller_name,
                p.nombre as pos_name,
                b.nombre as branch_name
            FROM pos_shifts s
            JOIN sellers sel ON s.seller_id = sel.id
            JOIN points_of_sale p ON s.pos_id = p.id
            JOIN branches b ON s.branch_id = b.id
            WHERE s.company_id = ?
        `;
        const params = [companyId];
        if (shift_id) {
            sql += ' AND s.id = ?';
            params.push(shift_id);
        } else {
            sql += ' AND s.start_time BETWEEN ? AND ?';
            params.push(`${start_date} 00:00:00`, `${end_date} 23:59:59`);
            if (branch_id && branch_id !== 'all') {
                sql += ' AND s.branch_id = ?';
                params.push(branch_id);
            }
            if (pos_ids) {
                const ids = pos_ids.split(',').map(n => parseInt(n, 10)).filter(n => Number.isInteger(n) && n > 0);
                if (ids.length > 0) sql += ` AND s.pos_id IN (${ids.join(',')})`;
            }
        }
        sql += ' ORDER BY s.start_time ASC, s.id ASC';

        const [rows] = await pool.query(sql, params);

        const num = (v) => parseFloat(v || 0);
        const mapRow = (r) => {
            const start = r.start_time ? new Date(r.start_time) : null;
            const end = r.end_time ? new Date(r.end_time) : null;
            return {
                id: r.id,
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                hora_inicio: start ? `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}` : '',
                hora_fin: end ? `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}` : '',
                turno: r.shift_number != null ? `#${r.shift_number}` : '---',
                sucursal: r.branch_name || '---',
                pos: r.pos_name || '---',
                vendedor: r.seller_name || '---',
                estado: r.arqueado ? 'Arqueado' : r.status === 'open' ? 'Abierto' : 'Cerrado',
                fondo: num(r.opening_balance),
                fondo_final: num(r.closing_balance),
                ventas: num(r.total_sales),
                ingresos: num(r.total_incomes),
                gastos: num(r.total_expenses),
                remesas: num(r.total_remesas),
                puntos: num(r.total_puntos),
                tarjetas: num(r.total_tarjetas),
                esperado: num(r.expected_cash),
                contado: num(r.actual_cash),
                diferencia: num(r.difference),
            };
        };

        const mappedRows = rows.map(mapRow);

        // Consultar detalle de ingresos, gastos, remesas, tarjetas y puntos de los turnos listados
        const shiftIds = rows.map(r => r.id);
        let incomesRows = [];
        let expensesRows = [];
        let remesasRows = [];
        let tarjetasRows = [];
        let puntosRows = [];

        if (shiftIds.length > 0) {
            const [inc] = await pool.query(`
                SELECT
                    i.id,
                    i.shift_id,
                    i.description,
                    i.amount,
                    i.payment_method,
                    s.shift_number,
                    s.start_time,
                    p.nombre as pos_name,
                    b.nombre as branch_name,
                    sel.nombre as seller_name
                FROM pos_shift_incomes i
                JOIN pos_shifts s ON i.shift_id = s.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                WHERE i.shift_id IN (?)
                ORDER BY s.start_time ASC, s.shift_number ASC, i.id ASC
            `, [shiftIds]);
            incomesRows = inc;

            const [exp] = await pool.query(`
                SELECT
                    e.id,
                    e.shift_id,
                    e.description,
                    e.amount,
                    s.shift_number,
                    s.start_time,
                    p.nombre as pos_name,
                    b.nombre as branch_name,
                    sel.nombre as seller_name
                FROM pos_shift_expenses e
                JOIN pos_shifts s ON e.shift_id = s.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                WHERE e.shift_id IN (?)
                ORDER BY s.start_time ASC, s.shift_number ASC, e.id ASC
            `, [shiftIds]);
            expensesRows = exp;

            const [rem] = await pool.query(`
                SELECT
                    r.id,
                    r.shift_id,
                    r.numero,
                    r.codigo,
                    r.description,
                    r.amount,
                    s.shift_number,
                    s.start_time,
                    p.nombre as pos_name,
                    b.nombre as branch_name,
                    sel.nombre as seller_name
                FROM pos_shift_remesas r
                JOIN pos_shifts s ON r.shift_id = s.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                WHERE r.shift_id IN (?)
                ORDER BY s.start_time ASC, s.shift_number ASC, r.numero ASC, r.id ASC
            `, [shiftIds]);
            remesasRows = rem;

            const [tar] = await pool.query(`
                SELECT
                    t.id,
                    t.shift_id,
                    t.num_tarjeta,
                    t.num_autorizacion,
                    t.description,
                    t.amount,
                    s.shift_number,
                    s.start_time,
                    p.nombre as pos_name,
                    b.nombre as branch_name,
                    sel.nombre as seller_name
                FROM pos_shift_tarjetas t
                JOIN pos_shifts s ON t.shift_id = s.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                WHERE t.shift_id IN (?)
                ORDER BY s.start_time ASC, s.shift_number ASC, t.id ASC
            `, [shiftIds]);
            tarjetasRows = tar;

            const [pto] = await pool.query(`
                SELECT
                    pt.id,
                    pt.shift_id,
                    pt.description,
                    pt.amount,
                    s.shift_number,
                    s.start_time,
                    p.nombre as pos_name,
                    b.nombre as branch_name,
                    sel.nombre as seller_name
                FROM pos_shift_puntos pt
                JOIN pos_shifts s ON pt.shift_id = s.id
                LEFT JOIN points_of_sale p ON s.pos_id = p.id
                LEFT JOIN branches b ON s.branch_id = b.id
                LEFT JOIN sellers sel ON s.seller_id = sel.id
                WHERE pt.shift_id IN (?)
                ORDER BY s.start_time ASC, s.shift_number ASC, pt.id ASC
            `, [shiftIds]);
            puntosRows = pto;
        }

        const mapIncome = (i) => {
            const start = i.start_time ? new Date(i.start_time) : null;
            return {
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                turno: i.shift_number != null ? `#${i.shift_number}` : '---',
                sucursal: i.branch_name || '---',
                pos: i.pos_name || '---',
                vendedor: i.seller_name || '---',
                descripcion: i.description || 'Ingreso adicional',
                metodo: i.payment_method || '01',
                monto: num(i.amount)
            };
        };

        const mapExpense = (e) => {
            const start = e.start_time ? new Date(e.start_time) : null;
            return {
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                turno: e.shift_number != null ? `#${e.shift_number}` : '---',
                sucursal: e.branch_name || '---',
                pos: e.pos_name || '---',
                vendedor: e.seller_name || '---',
                descripcion: e.description || 'Gasto operativo',
                monto: num(e.amount)
            };
        };

        const mapRemesa = (r) => {
            const start = r.start_time ? new Date(r.start_time) : null;
            return {
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                turno: r.shift_number != null ? `#${r.shift_number}` : '---',
                sucursal: r.branch_name || '---',
                pos: r.pos_name || '---',
                vendedor: r.seller_name || '---',
                numero: r.numero != null ? `#${r.numero}` : (r.codigo || '---'),
                descripcion: r.description || 'Remesa',
                monto: num(r.amount)
            };
        };

        const mapTarjeta = (t) => {
            const start = t.start_time ? new Date(t.start_time) : null;
            return {
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                turno: t.shift_number != null ? `#${t.shift_number}` : '---',
                sucursal: t.branch_name || '---',
                pos: t.pos_name || '---',
                vendedor: t.seller_name || '---',
                tarjeta: t.num_tarjeta ? `•••• ${t.num_tarjeta}` : '---',
                autorizacion: t.num_autorizacion || '---',
                descripcion: t.description || 'Comprobante de tarjeta',
                monto: num(t.amount)
            };
        };

        const mapPunto = (p) => {
            const start = p.start_time ? new Date(p.start_time) : null;
            return {
                fecha: start ? `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}` : '---',
                turno: p.shift_number != null ? `#${p.shift_number}` : '---',
                sucursal: p.branch_name || '---',
                pos: p.pos_name || '---',
                vendedor: p.seller_name || '---',
                descripcion: p.description || 'Canje de puntos',
                monto: num(p.amount)
            };
        };

        const mappedIncomes = incomesRows.map(mapIncome);
        const mappedExpenses = expensesRows.map(mapExpense);
        const mappedRemesas = remesasRows.map(mapRemesa);
        const mappedTarjetas = tarjetasRows.map(mapTarjeta);
        const mappedPuntos = puntosRows.map(mapPunto);

        const reportData = {
            company_id: companyId,
            company: company,
            company_name: company.razon_social,
            company_nit: company.nit,
            company_nrc: company.nrc,
            branch_name: branchName,
            start_date: start_date || (rows[0] ? rows[0].start_time : null),
            end_date: end_date || (rows[rows.length - 1] ? rows[rows.length - 1].start_time : null),
            detailed: detailed === 'true' || detailed === '1',
            data: mappedRows,
            ingresos_detalle: mappedIncomes,
            gastos_detalle: mappedExpenses,
            remesas_detalle: mappedRemesas,
            tarjetas_detalle: mappedTarjetas,
            puntos_detalle: mappedPuntos,
            totales: {
                fondo: mappedRows.reduce((s, r) => s + r.fondo, 0),
                fondo_final: mappedRows.reduce((s, r) => s + r.fondo_final, 0),
                ventas: mappedRows.reduce((s, r) => s + r.ventas, 0),
                ingresos: mappedRows.reduce((s, r) => s + r.ingresos, 0),
                gastos: mappedRows.reduce((s, r) => s + r.gastos, 0),
                remesas: mappedRows.reduce((s, r) => s + r.remesas, 0),
                puntos: mappedRows.reduce((s, r) => s + r.puntos, 0),
                tarjetas: mappedRows.reduce((s, r) => s + r.tarjetas, 0),
                esperado: mappedRows.reduce((s, r) => s + r.esperado, 0),
                contado: mappedRows.reduce((s, r) => s + r.contado, 0),
                diferencia: mappedRows.reduce((s, r) => s + r.diferencia, 0),
            }
        };

        if (req.query.format === 'excel') {
            const sheets = [
                {
                    name: 'Arqueos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Estado', key: 'estado', width: 12 },
                        { header: 'Fondo Inicial', key: 'fondo', width: 14 },
                        { header: 'Fondo Final', key: 'fondo_final', width: 14 },
                        { header: 'Ventas', key: 'ventas', width: 12 },
                        { header: 'Ingresos', key: 'ingresos', width: 12 },
                        { header: 'Gastos', key: 'gastos', width: 12 },
                        { header: 'Remesas', key: 'remesas', width: 12 },
                        { header: 'Puntos', key: 'puntos', width: 12 },
                        { header: 'Tarjetas', key: 'tarjetas', width: 12 },
                        { header: 'Efectivo Esperado', key: 'esperado', width: 16 },
                        { header: 'Efectivo Contado', key: 'contado', width: 16 },
                        { header: 'Diferencia', key: 'diferencia', width: 14 },
                    ],
                    data: mappedRows.map(r => ({
                        ...r,
                        fondo: r.fondo.toFixed(2),
                        fondo_final: r.fondo_final.toFixed(2),
                        ventas: r.ventas.toFixed(2),
                        ingresos: r.ingresos.toFixed(2),
                        gastos: r.gastos.toFixed(2),
                        remesas: r.remesas.toFixed(2),
                        puntos: r.puntos.toFixed(2),
                        tarjetas: r.tarjetas.toFixed(2),
                        esperado: r.esperado.toFixed(2),
                        contado: r.contado.toFixed(2),
                        diferencia: r.diferencia.toFixed(2),
                    }))
                }
            ];

            if (mappedIncomes.length > 0) {
                sheets.push({
                    name: 'Detalle Ingresos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Descripción', key: 'descripcion', width: 35 },
                        { header: 'Forma de Pago', key: 'metodo', width: 16 },
                        { header: 'Monto', key: 'monto', width: 14 }
                    ],
                    data: mappedIncomes.map(i => ({
                        ...i,
                        monto: i.monto.toFixed(2)
                    }))
                });
            }

            if (mappedExpenses.length > 0) {
                sheets.push({
                    name: 'Detalle Gastos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Descripción', key: 'descripcion', width: 35 },
                        { header: 'Monto', key: 'monto', width: 14 }
                    ],
                    data: mappedExpenses.map(g => ({
                        ...g,
                        monto: g.monto.toFixed(2)
                    }))
                });
            }

            if (mappedTarjetas.length > 0) {
                sheets.push({
                    name: 'Detalle Tarjetas',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Tarjeta', key: 'tarjeta', width: 14 },
                        { header: 'Autorización', key: 'autorizacion', width: 18 },
                        { header: 'Descripción / Banco', key: 'descripcion', width: 28 },
                        { header: 'Monto', key: 'monto', width: 14 }
                    ],
                    data: mappedTarjetas.map(t => ({
                        ...t,
                        monto: t.monto.toFixed(2)
                    }))
                });
            }

            if (mappedRemesas.length > 0) {
                sheets.push({
                    name: 'Detalle Remesas',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'N° Remesa', key: 'numero', width: 14 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Descripción', key: 'descripcion', width: 35 },
                        { header: 'Monto', key: 'monto', width: 14 }
                    ],
                    data: mappedRemesas.map(r => ({
                        ...r,
                        monto: r.monto.toFixed(2)
                    }))
                });
            }

            if (mappedPuntos.length > 0) {
                sheets.push({
                    name: 'Detalle Puntos',
                    columns: [
                        { header: 'Fecha', key: 'fecha', width: 16 },
                        { header: 'Turno', key: 'turno', width: 10 },
                        { header: 'Sucursal', key: 'sucursal', width: 24 },
                        { header: 'POS', key: 'pos', width: 20 },
                        { header: 'Vendedor', key: 'vendedor', width: 22 },
                        { header: 'Descripción', key: 'descripcion', width: 35 },
                        { header: 'Monto', key: 'monto', width: 14 }
                    ],
                    data: mappedPuntos.map(p => ({
                        ...p,
                        monto: p.monto.toFixed(2)
                    }))
                });
            }

            // Resumen de Operaciones en Excel
            const opTotales = reportData.totales;
            sheets.push({
                name: 'Resumen Operaciones',
                columns: [
                    { header: 'Concepto (Ingresos / Caja)', key: 'concepto_izq', width: 28 },
                    { header: 'Monto', key: 'monto_izq', width: 16 },
                    { header: 'Concepto (Egresos / Liquidación)', key: 'concepto_der', width: 28 },
                    { header: 'Monto', key: 'monto_der', width: 16 }
                ],
                data: [
                    { concepto_izq: 'TOTAL VENTA', monto_izq: opTotales.ventas.toFixed(2), concepto_der: 'TOTAL TARJETAS', monto_der: opTotales.tarjetas.toFixed(2) },
                    { concepto_izq: 'TOTAL INGRESOS', monto_izq: opTotales.ingresos.toFixed(2), concepto_der: 'TOTAL GASTOS', monto_der: opTotales.gastos.toFixed(2) },
                    { concepto_izq: 'VENTAS + INGRESOS', monto_izq: (opTotales.ventas + opTotales.ingresos).toFixed(2), concepto_der: 'TOTAL RETIRADO (PUNTOS)', monto_der: opTotales.puntos.toFixed(2) },
                    { concepto_izq: 'FONDO INICIAL', monto_izq: opTotales.fondo.toFixed(2), concepto_der: 'TOTAL REMESADO', monto_der: opTotales.remesas.toFixed(2) },
                    { concepto_izq: 'TOTAL CONTADO (FÍSICO)', monto_izq: opTotales.contado.toFixed(2), concepto_der: 'FONDO FINAL (CAJA)', monto_der: (opTotales.fondo_final || 0).toFixed(2) },
                    { concepto_izq: 'ESTADO DE CAJA', monto_izq: opTotales.diferencia === 0 ? 'CUADRADA' : (opTotales.diferencia > 0 ? 'SOBRANTE' : 'FALTANTE'), concepto_der: 'SALDO FINAL (ESPERADO)', monto_der: opTotales.esperado.toFixed(2) },
                    { concepto_izq: '', monto_izq: '', concepto_der: 'DIFERENCIA', monto_der: opTotales.diferencia.toFixed(2) },
                ]
            });

            const fileNamePeriod = shift_id ? `Turno_${shift_id}` : `${start_date}_al_${end_date}`;
            const buffer = await excelService.createExcelBuffer({
                title: `Reporte de Arqueos ${fileNamePeriod}`,
                sheets
            });
            return excelService.sendExcelResponse(res, buffer, `Reporte_Arqueos_${fileNamePeriod}.xlsx`);
        }

        const fileNamePeriod = shift_id ? `Turno_${shift_id}` : `${start_date}_al_${end_date}`;
        const pdfBuffer = await pdfService.generateArqueosReportPDF(reportData);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=Reporte_Arqueos_${fileNamePeriod}.pdf`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('Error in exportArqueosPDF:', error);
        res.status(500).json({ message: 'Error al generar reporte de arqueos' });
    }
};

const getShiftSellers = async (req, res) => {
    const { id } = req.params;
    try {
        const [shift] = await pool.query(
            'SELECT seller_id FROM pos_shifts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (shift.length === 0) {
            return res.status(404).json({ message: 'Turno no encontrado' });
        }

        const [rows] = await pool.query(`
            SELECT pss.id, pss.seller_id, sel.nombre as seller_name, pss.assigned_at
            FROM pos_shift_sellers pss
            JOIN sellers sel ON pss.seller_id = sel.id
            WHERE pss.shift_id = ?
            ORDER BY pss.id
        `, [id]);

        const responsableId = shift[0].seller_id;
        const sellers = rows.map(r => ({
            ...r,
            isResponsable: r.seller_id === responsableId
        }));

        res.json(sellers);
    } catch (error) {
        console.error('Error in getShiftSellers:', error);
        res.status(500).json({ message: 'Error al obtener vendedores del turno' });
    }
};

const updateShiftSellers = async (req, res) => {
    const { id } = req.params;
    const { seller_ids } = req.body;

    try {
        const [shift] = await pool.query(
            'SELECT * FROM pos_shifts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (shift.length === 0) {
            return res.status(404).json({ message: 'Turno no encontrado' });
        }
        if (shift[0].status !== 'open') {
            return res.status(400).json({ message: 'El turno ya está cerrado' });
        }

        const allIds = [shift[0].seller_id];
        if (seller_ids && Array.isArray(seller_ids)) {
            for (const sid of seller_ids) {
                const rawId = typeof sid === 'object' && sid !== null ? (sid.seller_id || sid.id) : sid;
                const num = Number(rawId);
                if (num && !allIds.includes(num)) {
                    allIds.push(num);
                }
            }
        }

        // Validar que ningún vendedor esté asignado a otro turno activo
        try {
            await assertNoSellerConflicts(req.company_id, allIds, Number(id));
        } catch (err) {
            return res.status(err.status || 400).json({ message: err.message });
        }

        // Reemplazar todos los sellers asignados (siempre incluir responsable)
        await pool.query('DELETE FROM pos_shift_sellers WHERE shift_id = ?', [id]);

        for (const sid of allIds) {
            await pool.query(`
                INSERT IGNORE INTO pos_shift_sellers (shift_id, seller_id)
                VALUES (?, ?)
            `, [id, sid]);
        }

        const [rows] = await pool.query(`
            SELECT pss.id, pss.seller_id, sel.nombre as seller_name, pss.assigned_at
            FROM pos_shift_sellers pss
            JOIN sellers sel ON pss.seller_id = sel.id
            WHERE pss.shift_id = ?
            ORDER BY pss.id
        `, [id]);

        const responsableId = shift[0].seller_id;
        const sellers = rows.map(r => ({
            ...r,
            isResponsable: r.seller_id === responsableId
        }));

        res.json({ sellers, message: 'Vendedores actualizados correctamente' });
    } catch (error) {
        console.error('Error in updateShiftSellers:', error);
        res.status(500).json({ message: 'Error al actualizar vendedores del turno' });
    }
};

const deleteShift = async (req, res) => {
    try {
        const { id } = req.params;

        const [sales] = await pool.query(
            'SELECT COUNT(*) as count FROM sales_headers WHERE shift_id = ? AND company_id = ?',
            [id, req.company_id]
        );

        if (sales[0].count > 0) {
            return res.status(409).json({
                message: `No se puede eliminar el turno porque tiene ${sales[0].count} venta(s) asociada(s).`
            });
        }

        await pool.query('DELETE FROM pos_shift_sellers WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shift_incomes WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shift_expenses WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shift_remesas WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shift_puntos WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shift_tarjetas WHERE shift_id = ?', [id]);
        await pool.query('DELETE FROM pos_shifts WHERE id = ? AND company_id = ?', [id, req.company_id]);

        res.json({ message: 'Turno eliminado correctamente' });
    } catch (error) {
        console.error('Error in deleteShift:', error);
        res.status(500).json({ message: 'Error al eliminar el turno' });
    }
};

const updateShift = async (req, res) => {
    try {
        const { id } = req.params;
        const { seller_id, pos_id, opening_balance, closing_balance, shift_number } = req.body;

        const [shifts] = await pool.query(
            'SELECT * FROM pos_shifts WHERE id = ? AND company_id = ?',
            [id, req.company_id]
        );
        if (shifts.length === 0) {
            return res.status(404).json({ message: 'Turno no encontrado' });
        }

        const currentShift = shifts[0];

        if (seller_id && Number(seller_id) !== Number(currentShift.seller_id)) {
            try {
                await assertNoSellerConflicts(req.company_id, [seller_id], Number(id));
            } catch (err) {
                return res.status(err.status || 400).json({ message: err.message });
            }
        }

        const newOpening = opening_balance !== undefined && opening_balance !== ''
            ? (parseFloat(opening_balance) || 0)
            : parseFloat(currentShift.opening_balance || 0);
        const newClosing = closing_balance !== undefined && closing_balance !== ''
            ? (parseFloat(closing_balance) || 0)
            : parseFloat(currentShift.closing_balance || 0);

        let newExpected = parseFloat(currentShift.expected_cash || 0);
        let newDiff = parseFloat(currentShift.difference || 0);

        if (currentShift.arqueado) {
            const deltaOpening = newOpening - parseFloat(currentShift.opening_balance || 0);
            const deltaClosing = newClosing - parseFloat(currentShift.closing_balance || 0);
            newExpected = newExpected + deltaOpening - deltaClosing;
            newDiff = parseFloat(currentShift.actual_cash || 0) - newExpected;
        }

        const [result] = await pool.query(
            `UPDATE pos_shifts SET seller_id = ?, pos_id = ?, opening_balance = ?, closing_balance = ?, expected_cash = ?, difference = ?, shift_number = ?
             WHERE id = ? AND company_id = ?`,
            [seller_id, pos_id, newOpening, newClosing, newExpected, newDiff, shift_number, id, req.company_id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Turno no encontrado' });
        }

        res.json({ message: 'Turno actualizado correctamente' });
    } catch (error) {
        console.error('Error in updateShift:', error);
        res.status(500).json({ message: 'Error al actualizar el turno' });
    }
};

module.exports = { getCurrentShift, openShift, getShiftSummary, saveArqueo, closeShift, getShiftsHistory, exportArqueosPDF, getShiftSellers, updateShiftSellers, updateShift, deleteShift };
