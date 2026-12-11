const pool = require('../../config/db');
const pozoCuotaService = require('../../services/pozoCuota.service');

const { round2, toIsoDate, computeQuotaSummary } = pozoCuotaService;

const parseOptionalPositive = (v) => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = parseFloat(v);
    return isNaN(n) ? NaN : n;
};

const toBoolFlag = (val, fallback = true) => {
    if (val === undefined || val === null) return fallback;
    if (typeof val === 'boolean') return val;
    const s = String(val).trim().toLowerCase();
    return s === '1' || s === 'true';
};

/**
 * Verifica que no exista otra cuota activa que traslape el rango [fechaInicio, fechaFin].
 */
async function findOverlappingActiveQuota(companyId, branchId, fechaInicio, fechaFin, excludeId = null) {
    let sql = `
        SELECT id, nombre_periodo, fecha_inicio, fecha_fin
        FROM pozo_cuotas_anuales
        WHERE company_id = ? AND branch_id = ? AND activo = 1
          AND fecha_inicio <= ? AND fecha_fin >= ?
    `;
    const params = [companyId, branchId, fechaFin, fechaInicio];
    if (excludeId) {
        sql += ' AND id != ?';
        params.push(excludeId);
    }
    sql += ' LIMIT 1';
    const [rows] = await pool.query(sql, params);
    return rows[0] || null;
}

exports.getCuotas = async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT q.*,
                    COALESCE((
                        SELECT SUM(
                            CASE WHEN d.odometro_inicial IS NOT NULL AND d.odometro_final IS NOT NULL
                                      AND d.odometro_final >= d.odometro_inicial
                                 THEN (d.odometro_final - d.odometro_inicial)
                                 ELSE 0 END
                        )
                        FROM pozo_despachos d
                        WHERE d.company_id = q.company_id
                          AND d.branch_id = q.branch_id
                          AND d.fecha BETWEEN q.fecha_inicio AND q.fecha_fin
                    ), 0) AS consumo_anual_m3
             FROM pozo_cuotas_anuales q
             WHERE q.company_id = ? AND q.branch_id = ?
             ORDER BY q.anio DESC, q.fecha_inicio DESC, q.id DESC`,
            [req.company_id, req.user.branch_id]
        );

        const data = rows.map((r) => ({
            ...r,
            fecha_inicio: toIsoDate(r.fecha_inicio),
            fecha_fin: toIsoDate(r.fecha_fin),
            cuota_anual_m3: round2(r.cuota_anual_m3),
            limite_mensual_m3: round2(r.limite_mensual_m3),
            porcentaje_alerta: Number(r.porcentaje_alerta) || 80,
            consumo_anual_m3: round2(r.consumo_anual_m3),
            activo: !!r.activo,
        }));

        res.json(data);
    } catch (error) {
        console.error('Error getCuotas:', error);
        res.status(500).json({ message: 'Error al obtener las cuotas anuales del pozo' });
    }
};

exports.getCuotaResumen = async (req, res) => {
    try {
        const fecha = req.query.fecha ? toIsoDate(req.query.fecha) : null;
        const cuotaId = req.query.cuota_id ? parseInt(req.query.cuota_id, 10) : null;
        const summary = await computeQuotaSummary(req.company_id, req.user.branch_id, { fecha, cuotaId });
        res.json(summary);
    } catch (error) {
        console.error('Error getCuotaResumen:', error);
        res.status(500).json({ message: 'Error al calcular el resumen de cuota del pozo' });
    }
};

exports.createCuota = async (req, res) => {
    try {
        const {
            nombre_periodo,
            anio,
            fecha_inicio,
            fecha_fin,
            cuota_anual_m3,
            limite_mensual_m3,
            porcentaje_alerta,
            activo,
            notas,
        } = req.body;

        const start = toIsoDate(fecha_inicio);
        const end = toIsoDate(fecha_fin);
        if (!start || !end) {
            return res.status(400).json({ message: 'Las fechas de inicio y fin son obligatorias' });
        }
        if (end < start) {
            return res.status(400).json({ message: 'La fecha de fin debe ser posterior o igual a la fecha de inicio' });
        }

        const anualM3 = round2(cuota_anual_m3);
        if (!(anualM3 > 0)) {
            return res.status(400).json({ message: 'La cuota anual (m³) debe ser mayor a cero' });
        }

        const parsedMensual = parseOptionalPositive(limite_mensual_m3);
        if (parsedMensual !== null && (isNaN(parsedMensual) || parsedMensual <= 0)) {
            return res.status(400).json({ message: 'El límite mensual (m³) debe ser mayor a cero' });
        }
        const mensualM3 = parsedMensual !== null ? round2(parsedMensual) : round2(anualM3 / 12);

        const alertPct = porcentaje_alerta !== undefined && porcentaje_alerta !== ''
            ? round2(porcentaje_alerta)
            : 80;
        if (alertPct < 1 || alertPct > 100) {
            return res.status(400).json({ message: 'El porcentaje de alerta debe estar entre 1 y 100' });
        }

        const isActive = toBoolFlag(activo, true);
        if (isActive) {
            const overlap = await findOverlappingActiveQuota(req.company_id, req.user.branch_id, start, end);
            if (overlap) {
                return res.status(409).json({
                    message: `Ya existe una cuota activa (${overlap.nombre_periodo || 'Período'}) cuyo rango se traslapa con las fechas seleccionadas`,
                });
            }
        }

        const yearNum = parseInt(anio, 10) || parseInt(start.slice(0, 4), 10);
        const label = String(nombre_periodo || '').trim() || `Permiso ${yearNum}`;

        const [result] = await pool.query(
            `INSERT INTO pozo_cuotas_anuales
             (company_id, branch_id, nombre_periodo, anio, fecha_inicio, fecha_fin, cuota_anual_m3, limite_mensual_m3, porcentaje_alerta, activo, notas, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                req.company_id,
                req.user.branch_id,
                label,
                yearNum,
                start,
                end,
                anualM3,
                mensualM3,
                alertPct,
                isActive ? 1 : 0,
                notas ? String(notas).trim() : null,
                req.user?.id || null,
            ]
        );

        res.status(201).json({ id: result.insertId, message: 'Cuota anual registrada exitosamente' });
    } catch (error) {
        console.error('Error createCuota:', error);
        res.status(500).json({ message: 'Error al crear la cuota anual del pozo' });
    }
};

exports.updateCuota = async (req, res) => {
    try {
        const { id } = req.params;
        const [existingRows] = await pool.query(
            `SELECT * FROM pozo_cuotas_anuales WHERE id = ? AND company_id = ? AND branch_id = ? LIMIT 1`,
            [id, req.company_id, req.user.branch_id]
        );
        if (existingRows.length === 0) {
            return res.status(404).json({ message: 'Cuota anual no encontrada' });
        }
        const current = existingRows[0];

        const start = toIsoDate(req.body.fecha_inicio ?? current.fecha_inicio);
        const end = toIsoDate(req.body.fecha_fin ?? current.fecha_fin);
        if (!start || !end) {
            return res.status(400).json({ message: 'Las fechas de inicio y fin son obligatorias' });
        }
        if (end < start) {
            return res.status(400).json({ message: 'La fecha de fin debe ser posterior o igual a la fecha de inicio' });
        }

        const anualM3 = round2(req.body.cuota_anual_m3 ?? current.cuota_anual_m3);
        if (!(anualM3 > 0)) {
            return res.status(400).json({ message: 'La cuota anual (m³) debe ser mayor a cero' });
        }

        const parsedMensual = req.body.limite_mensual_m3 !== undefined
            ? parseOptionalPositive(req.body.limite_mensual_m3)
            : round2(current.limite_mensual_m3);
        if (parsedMensual !== null && (isNaN(parsedMensual) || parsedMensual <= 0)) {
            return res.status(400).json({ message: 'El límite mensual (m³) debe ser mayor a cero' });
        }
        const mensualM3 = parsedMensual !== null ? round2(parsedMensual) : round2(anualM3 / 12);

        const alertPct = req.body.porcentaje_alerta !== undefined && req.body.porcentaje_alerta !== ''
            ? round2(req.body.porcentaje_alerta)
            : Number(current.porcentaje_alerta || 80);
        if (alertPct < 1 || alertPct > 100) {
            return res.status(400).json({ message: 'El porcentaje de alerta debe estar entre 1 y 100' });
        }

        const isActive = toBoolFlag(req.body.activo, !!current.activo);
        if (isActive) {
            const overlap = await findOverlappingActiveQuota(req.company_id, req.user.branch_id, start, end, id);
            if (overlap) {
                return res.status(409).json({
                    message: `Ya existe otra cuota activa (${overlap.nombre_periodo || 'Período'}) cuyo rango se traslapa con las fechas seleccionadas`,
                });
            }
        }

        const yearNum = parseInt(req.body.anio ?? current.anio, 10) || parseInt(start.slice(0, 4), 10);
        const label = String((req.body.nombre_periodo ?? current.nombre_periodo) || '').trim() || `Permiso ${yearNum}`;
        const notasVal = req.body.notas !== undefined
            ? (req.body.notas ? String(req.body.notas).trim() : null)
            : current.notas;

        await pool.query(
            `UPDATE pozo_cuotas_anuales
             SET nombre_periodo = ?, anio = ?, fecha_inicio = ?, fecha_fin = ?,
                 cuota_anual_m3 = ?, limite_mensual_m3 = ?, porcentaje_alerta = ?, activo = ?, notas = ?
             WHERE id = ? AND company_id = ? AND branch_id = ?`,
            [
                label, yearNum, start, end,
                anualM3, mensualM3, alertPct, isActive ? 1 : 0, notasVal,
                id, req.company_id, req.user.branch_id,
            ]
        );

        res.json({ message: 'Cuota anual actualizada exitosamente' });
    } catch (error) {
        console.error('Error updateCuota:', error);
        res.status(500).json({ message: 'Error al actualizar la cuota anual del pozo' });
    }
};

exports.deleteCuota = async (req, res) => {
    try {
        const { id } = req.params;
        const [result] = await pool.query(
            `DELETE FROM pozo_cuotas_anuales WHERE id = ? AND company_id = ? AND branch_id = ?`,
            [id, req.company_id, req.user.branch_id]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Cuota anual no encontrada' });
        }
        res.json({ message: 'Cuota anual eliminada' });
    } catch (error) {
        console.error('Error deleteCuota:', error);
        res.status(500).json({ message: 'Error al eliminar la cuota anual' });
    }
};
