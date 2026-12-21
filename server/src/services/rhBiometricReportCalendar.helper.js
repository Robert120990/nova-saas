const pool = require('../config/db');
const { getTodayDateOnly, addDays, extractDateOnly } = require('./rhBiometricDate.helper');

const MAX_CALENDAR_DAYS = 62;

/**
 * Consulta el estado de sincronización del reloj biométrico activo de la empresa
 * y determina si el rango solicitado supera la última marcación válida recibida.
 */
async function getDeviceSyncStatus(companyId, endDate = '') {
    try {
        const [devRows] = await pool.query(
            `SELECT d.id, d.nombre, d.ip_address,
                    DATE_FORMAT(d.last_sync, '%Y-%m-%d %H:%i:%s') AS last_sync,
                    DATE_FORMAT(d.last_seen, '%Y-%m-%d %H:%i:%s') AS last_seen,
                    (CASE WHEN d.last_seen >= NOW() - INTERVAL 90 SECOND THEN 1 ELSE 0 END) AS is_online
             FROM rh_biometric_devices d
             WHERE d.company_id = ? AND d.is_active = 1
             ORDER BY d.id ASC
             LIMIT 1`,
            [companyId]
        );
        const [maxRows] = await pool.query(
            `SELECT DATE_FORMAT(MAX(punch_time), '%Y-%m-%d %H:%i:%s') AS last_valid_punch_time
             FROM rh_biometric_attendance_logs
             WHERE company_id = ?
               AND punch_time >= '2018-01-01 00:00:00'
               AND punch_time <= DATE_ADD(NOW(), INTERVAL 1 DAY)`,
            [companyId]
        );

        const dev = devRows[0] || null;
        const lastValidPunchTime = maxRows[0]?.last_valid_punch_time || null;
        const lastValidPunchDate = lastValidPunchTime ? extractDateOnly(lastValidPunchTime) : null;
        const today = getTodayDateOnly();
        const effectiveEnd = endDate && endDate <= today ? endDate : today;
        const rangeExceedsLastSync = !!(lastValidPunchDate && effectiveEnd && effectiveEnd > lastValidPunchDate);

        return {
            device_name: dev?.nombre || null,
            device_ip: dev?.ip_address || null,
            last_sync: dev?.last_sync || null,
            last_seen: dev?.last_seen || null,
            last_valid_punch_time: lastValidPunchTime,
            last_valid_punch_date: lastValidPunchDate,
            is_online: !!dev?.is_online,
            range_exceeds_last_sync: rangeExceedsLastSync
        };
    } catch {
        return {
            device_name: null,
            device_ip: null,
            last_sync: null,
            last_seen: null,
            last_valid_punch_time: null,
            last_valid_punch_date: null,
            is_online: false,
            range_exceeds_last_sync: false
        };
    }
}

/**
 * Expande el calendario del reporte para incluir sábados de compensación (-4h),
 * domingos de descanso y días laborales sin marcación dentro del rango consultado.
 */
async function expandReportCalendarDays(companyId, ctx) {
    const {
        startDate,
        endDate,
        branchId,
        departamentoId,
        search,
        includeAllDays,
        rules,
        holidayMap,
        excusedSet,
        adjMap,
        syncStatus,
        reportRows
    } = ctx;

    if (!startDate || !endDate) return;
    if (!includeAllDays && !(rules.compensarSabado && rules.permitirSaldoNegativo) && (!adjMap || adjMap.size === 0)) return;

    const today = getTodayDateOnly();
    const effectiveEndDate = endDate > today ? today : endDate;
    if (startDate > effectiveEndDate) return;

    const existingKeys = new Set();
    const empMap = new Map();

    for (const r of reportRows) {
        const keyId = r.empleado_id ? `emp_${r.empleado_id}` : `uid_${r.device_uid}`;
        if (r.empleado_id && r.fecha) existingKeys.add(`emp_${r.empleado_id}_${r.fecha}`);
        if (r.device_uid && r.fecha) existingKeys.add(`uid_${r.device_uid}_${r.fecha}`);
        if (!empMap.has(keyId)) {
            empMap.set(keyId, {
                empleado_id: r.empleado_id,
                device_uid: r.device_uid,
                codigo: r.codigo,
                nombre: r.nombre,
                turno: r.turno || 'General',
                departamento: r.departamento || 'Sin Depto',
                cargo: r.cargo || 'Sin Cargo',
                exento_horas_extras: !!r.exento_horas_extras
            });
        }
    }

    // Si includeAllDays está activo (o se filtró un empleado específico sin marcas en el rango),
    // incorporar empleados activos no omitidos que cumplan los filtros.
    if (includeAllDays) {
        const empConds = ['e.company_id = ?', 'e.es_activo = 1', 'COALESCE(e.omitir_marcador_digital, 0) = 0'];
        const empParams = [companyId];
        if (branchId && branchId !== 'todos') { empConds.push('e.branch_id = ?'); empParams.push(branchId); }
        if (departamentoId && departamentoId !== 'todos') { empConds.push('e.departamento_personal_id = ?'); empParams.push(departamentoId); }
        if (search && search.trim()) {
            const s = `%${search.trim()}%`;
            empConds.push('(e.nombres LIKE ? OR e.apellidos LIKE ? OR e.codigo LIKE ? OR e.codigo_biometrico LIKE ?)');
            empParams.push(s, s, s, s);
        }
        const [activeEmps] = await pool.query(
            `SELECT e.id AS empleado_id, e.codigo, e.codigo_biometrico,
                    CONCAT(COALESCE(e.nombres, ''), ' ', COALESCE(e.apellidos, '')) AS nombre,
                    COALESCE(e.exento_horas_extras, 0) AS exento_horas_extras,
                    t.nombre AS turno_nombre,
                    c.descripcion AS cargo_nombre,
                    dep.descripcion AS departamento_nombre
             FROM rh_empleados e
             LEFT JOIN rh_turnos t ON t.id = e.turno_id
             LEFT JOIN rh_cargos c ON c.id = e.cargo_id
             LEFT JOIN rh_departamentos dep ON dep.id = e.departamento_personal_id
             WHERE ${empConds.join(' AND ')}`,
            empParams
        );
        for (const e of activeEmps) {
            const keyId = `emp_${e.empleado_id}`;
            if (!empMap.has(keyId)) {
                empMap.set(keyId, {
                    empleado_id: e.empleado_id,
                    device_uid: e.codigo_biometrico || e.codigo || String(e.empleado_id),
                    codigo: e.codigo || e.codigo_biometrico || String(e.empleado_id),
                    nombre: (e.nombre || '').trim(),
                    turno: e.turno_nombre || 'General',
                    departamento: e.departamento_nombre || 'Sin Depto',
                    cargo: e.cargo_nombre || 'Sin Cargo',
                    exento_horas_extras: !!e.exento_horas_extras
                });
            }
        }
    }

    const lastValidPunchDate = syncStatus?.last_valid_punch_date || null;
    const satDeficitHours = -Math.abs(parseFloat(rules.horasJornadaSabado) || 4.0);

    for (const emp of empMap.values()) {
        let cur = startDate;
        let guard = 0;
        while (cur <= effectiveEndDate && guard < MAX_CALENDAR_DAYS) {
            guard++;
            const hasEmpRow = emp.empleado_id && existingKeys.has(`emp_${emp.empleado_id}_${cur}`);
            const hasUidRow = emp.device_uid && existingKeys.has(`uid_${emp.device_uid}_${cur}`);
            if (!hasEmpRow && !hasUidRow) {
                const dow = new Date(`${cur}T12:00:00Z`).getUTCDay();
                const esSabado = dow === 6;
                const esDomingo = dow === 0;
                const [, m, d] = cur.split('-');
                const esFestivo = holidayMap.has(`${m}-${d}`);
                const isExcused = !!(emp.empleado_id && excusedSet.has(`${emp.empleado_id}_${cur}`));
                const isSatComp = esSabado && rules.compensarSabado && rules.permitirSaldoNegativo
                    && !emp.exento_horas_extras && !esFestivo && !isExcused;
                const uidRaw = String(emp.device_uid || '').trim();
                const uidClean = uidRaw.replace(/^0+/, '');
                const codRaw = String(emp.codigo || '').trim();
                const codClean = codRaw.replace(/^0+/, '');
                const adj = adjMap
                    ? (adjMap.get(`${uidRaw}_${cur}`)
                        || (uidClean ? adjMap.get(`uid_${uidClean}_${cur}`) : null)
                        || (emp.empleado_id ? adjMap.get(`emp_${emp.empleado_id}_${cur}`) : null)
                        || adjMap.get(`${codRaw}_${cur}`)
                        || (codClean ? adjMap.get(`uid_${codClean}_${cur}`) : null))
                    : null;

                const hasSavedAdj = adj && (adj.horas_extra_aprobadas !== null || adj.es_editado || adj.observacion);
                const baseHorasExtraCalc = isSatComp ? satDeficitHours : 0;

                if (!includeAllDays) {
                    if (isSatComp || hasSavedAdj) {
                        const finalHe = (adj && adj.horas_extra_aprobadas !== null)
                            ? parseFloat(Number(adj.horas_extra_aprobadas).toFixed(2))
                            : baseHorasExtraCalc;
                        const satAfterSync = esSabado && lastValidPunchDate && cur > lastValidPunchDate;
                        const defaultObs = esSabado && (isSatComp || adj?.es_dia_compensacion)
                            ? (satAfterSync ? 'Compensación sábado (pendiente sinc. reloj)' : 'Compensación sábado (44h sem.)')
                            : (esFestivo ? 'Día festivo / Asueto' : (esDomingo ? 'Descanso semanal (Domingo)' : 'Sin marcación registrada'));
                        reportRows.push({
                            ...emp,
                            fecha: cur,
                            entrada: esFestivo ? 'ASUETO' : (esDomingo ? 'DESCANSO' : '---'),
                            salida_almuerzo: '---',
                            entrada_almuerzo: '---',
                            salida: '---',
                            horas_trabajadas: 0,
                            minutos_tardanza: 0,
                            es_llegada_tarde: false,
                            horas_extra_calculadas: baseHorasExtraCalc,
                            horas_extra: finalHe,
                            horas_extra_diurnas: finalHe > 0 ? finalHe : 0,
                            horas_extra_nocturnas: 0,
                            es_sabado: esSabado,
                            es_domingo: esDomingo,
                            es_festivo: esFestivo,
                            es_dia_compensacion: !!(isSatComp || adj?.es_dia_compensacion),
                            es_sin_marcacion: true,
                            es_marcacion_incompleta: false,
                            alerta_marcacion: '',
                            es_editado: adj ? !!adj.es_editado : false,
                            observacion: adj?.observacion || defaultObs,
                            congelado: adj ? !!adj.congelado : false
                        });
                    }
                } else {
                    let entrada = 'SIN MARCA';
                    let horasExtra = 0;
                    let observacion = (lastValidPunchDate && cur > lastValidPunchDate)
                        ? 'Sin datos del reloj (pendiente sincronizar)'
                        : 'Sin marcación registrada';
                    let esDiaCompensacion = false;

                    if (esFestivo) {
                        entrada = 'ASUETO';
                        observacion = 'Día festivo / Asueto';
                    } else if (esDomingo) {
                        entrada = 'DESCANSO';
                        observacion = 'Descanso semanal (Domingo)';
                    } else if (esSabado) {
                        if (isSatComp) {
                            entrada = '---';
                            horasExtra = satDeficitHours;
                            esDiaCompensacion = true;
                            observacion = (lastValidPunchDate && cur > lastValidPunchDate)
                                ? 'Compensación sábado (pendiente sinc. reloj)'
                                : 'Compensación sábado (44h sem.)';
                        } else {
                            entrada = 'SÁBADO';
                            observacion = (lastValidPunchDate && cur > lastValidPunchDate)
                                ? 'Sábado sin datos del reloj (pendiente sincronizar)'
                                : 'Sábado sin marcación';
                        }
                    }

                    if (adj) {
                        if (adj.horas_extra_aprobadas !== null) {
                            horasExtra = parseFloat(Number(adj.horas_extra_aprobadas).toFixed(2));
                        }
                        if (adj.es_dia_compensacion) esDiaCompensacion = true;
                        if (adj.observacion) observacion = adj.observacion;
                    }

                    reportRows.push({
                        ...emp,
                        fecha: cur,
                        entrada,
                        salida_almuerzo: '---',
                        entrada_almuerzo: '---',
                        salida: '---',
                        horas_trabajadas: 0,
                        minutos_tardanza: 0,
                        es_llegada_tarde: false,
                        horas_extra_calculadas: baseHorasExtraCalc,
                        horas_extra: horasExtra,
                        horas_extra_diurnas: horasExtra > 0 ? horasExtra : 0,
                        horas_extra_nocturnas: 0,
                        es_sabado: esSabado,
                        es_domingo: esDomingo,
                        es_festivo: esFestivo,
                        es_dia_compensacion: esDiaCompensacion,
                        es_sin_marcacion: true,
                        es_marcacion_incompleta: false,
                        alerta_marcacion: '',
                        es_editado: adj ? !!adj.es_editado : false,
                        observacion,
                        congelado: adj ? !!adj.congelado : false
                    });
                }
            }
            cur = addDays(cur, 1);
        }
    }
}

module.exports = {
    getDeviceSyncStatus,
    expandReportCalendarDays
};
