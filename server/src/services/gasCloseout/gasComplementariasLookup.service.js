const { dteValidoExistsSql } = require('../dteQueryFilters');

/**
 * Obtiene el resumen de facturas complementarias emitidas para una lista de cierres de lecturas,
 * agrupando por el corte de caja (pos_shifts) destino.
 * @param {import('mysql2/promise').Pool} pool
 * @param {number[]} closeoutIds
 * @returns {Promise<Map<number, { count: number, total: number, shifts: Array }>>}
 */
async function getComplementariasByCloseoutIds(pool, closeoutIds) {
    const result = new Map();
    const ids = (Array.isArray(closeoutIds) ? closeoutIds : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length === 0) return result;

    const [rows] = await pool.query(`
        SELECT
            sh.gas_station_closeout_id AS closeout_id,
            sh.shift_id,
            ps.shift_number,
            ps.shift_date,
            ps.start_time,
            ps.status AS shift_status,
            p.nombre AS pos_name,
            sel.nombre AS seller_name,
            COUNT(*) AS dtes_count,
            COALESCE(SUM(sh.total_pagar), 0) AS total_monto
        FROM sales_headers sh
        LEFT JOIN pos_shifts ps ON ps.id = sh.shift_id
        LEFT JOIN points_of_sale p ON p.id = ps.pos_id
        LEFT JOIN sellers sel ON sel.id = ps.seller_id
        WHERE sh.gas_station_closeout_id IN (?)
          AND sh.estado NOT IN ('anulado', 'ANULADO', 'borrador')
          AND ${dteValidoExistsSql('sh')}
        GROUP BY
            sh.gas_station_closeout_id,
            sh.shift_id,
            ps.shift_number,
            ps.shift_date,
            ps.start_time,
            ps.status,
            p.nombre,
            sel.nombre
        ORDER BY ps.start_time ASC, sh.shift_id ASC
    `, [ids]);

    for (const r of rows) {
        const cid = Number(r.closeout_id);
        if (!result.has(cid)) {
            result.set(cid, { count: 0, total: 0, shifts: [] });
        }
        const entry = result.get(cid);
        const dtesCount = Number(r.dtes_count) || 0;
        const totalMonto = Math.round((parseFloat(r.total_monto) || 0) * 100) / 100;
        entry.count += dtesCount;
        entry.total = Math.round((entry.total + totalMonto) * 100) / 100;
        entry.shifts.push({
            shift_id: r.shift_id ? Number(r.shift_id) : null,
            shift_number: r.shift_number || null,
            shift_date: r.shift_date || null,
            start_time: r.start_time || null,
            shift_status: r.shift_status || null,
            pos_name: r.pos_name || 'POS',
            seller_name: r.seller_name || null,
            dtes_count: dtesCount,
            total_monto: totalMonto
        });
    }

    return result;
}

/**
 * Obtiene el resumen de cierres de lecturas que generaron complementarias hacia una lista de cortes de caja (pos_shifts).
 * @param {import('mysql2/promise').Pool} pool
 * @param {number[]} shiftIds
 * @returns {Promise<Map<number, { count: number, total: number, closeouts: Array }>>}
 */
async function getComplementariasByShiftIds(pool, shiftIds) {
    const result = new Map();
    const ids = (Array.isArray(shiftIds) ? shiftIds : [])
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length === 0) return result;

    const [rows] = await pool.query(`
        SELECT
            sh.shift_id,
            sh.gas_station_closeout_id AS closeout_id,
            c.fecha_turno,
            c.numero_turno,
            c.seller_name,
            c.estado AS closeout_estado,
            COUNT(*) AS dtes_count,
            COALESCE(SUM(sh.total_pagar), 0) AS total_monto
        FROM sales_headers sh
        JOIN gas_station_closeouts c ON c.id = sh.gas_station_closeout_id
        WHERE sh.shift_id IN (?)
          AND sh.gas_station_closeout_id IS NOT NULL
          AND sh.estado NOT IN ('anulado', 'ANULADO', 'borrador')
          AND ${dteValidoExistsSql('sh')}
        GROUP BY
            sh.shift_id,
            sh.gas_station_closeout_id,
            c.fecha_turno,
            c.numero_turno,
            c.seller_name,
            c.estado
        ORDER BY c.fecha_turno ASC, CAST(c.numero_turno AS UNSIGNED) ASC
    `, [ids]);

    for (const r of rows) {
        const sid = Number(r.shift_id);
        if (!result.has(sid)) {
            result.set(sid, { count: 0, total: 0, closeouts: [] });
        }
        const entry = result.get(sid);
        const dtesCount = Number(r.dtes_count) || 0;
        const totalMonto = Math.round((parseFloat(r.total_monto) || 0) * 100) / 100;
        entry.count += dtesCount;
        entry.total = Math.round((entry.total + totalMonto) * 100) / 100;
        entry.closeouts.push({
            closeout_id: Number(r.closeout_id),
            fecha_turno: r.fecha_turno,
            numero_turno: r.numero_turno,
            seller_name: r.seller_name || null,
            closeout_estado: r.closeout_estado || null,
            dtes_count: dtesCount,
            total_monto: totalMonto
        });
    }

    return result;
}

module.exports = {
    getComplementariasByCloseoutIds,
    getComplementariasByShiftIds
};
