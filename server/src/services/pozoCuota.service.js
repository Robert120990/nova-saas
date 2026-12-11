const pool = require('../config/db');
const notificationService = require('./notification.service');
const { sendToUser } = require('./websocket.service');

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/**
 * Devuelve la fecha actual en zona horaria America/El_Salvador ('YYYY-MM-DD').
 * @returns {string}
 */
function getElSalvadorToday() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/El_Salvador' });
}

/**
 * Normaliza Date o string ISO a 'YYYY-MM-DD' sin desfases de zona horaria.
 * @param {Date|string|null|undefined} val
 * @returns {string|null}
 */
function toIsoDate(val) {
    if (!val) return null;
    if (val instanceof Date) {
        if (isNaN(val.getTime())) return null;
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const d = String(val.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const s = String(val).trim();
    const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
}

/**
 * Enumera los meses 'YYYY-MM' entre fechaInicio y fechaFin (tope de 60 meses).
 * @param {string} fechaInicio
 * @param {string} fechaFin
 * @returns {string[]}
 */
function enumerateMonthsInRange(fechaInicio, fechaFin) {
    const start = toIsoDate(fechaInicio);
    const end = toIsoDate(fechaFin);
    if (!start || !end || start > end) return [];

    const [sy, sm] = start.slice(0, 7).split('-').map(Number);
    const [ey, em] = end.slice(0, 7).split('-').map(Number);

    const months = [];
    let y = sy;
    let m = sm;
    while ((y < ey || (y === ey && m <= em)) && months.length < 60) {
        months.push(`${y}-${String(m).padStart(2, '0')}`);
        m += 1;
        if (m > 12) {
            m = 1;
            y += 1;
        }
    }
    return months;
}

/**
 * Devuelve primer y último día del mes 'YYYY-MM'.
 * @param {string} yearMonth
 * @returns {{ start: string, end: string }}
 */
function getMonthBounds(yearMonth) {
    const [y, m] = String(yearMonth).split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
        start: `${y}-${String(m).padStart(2, '0')}-01`,
        end: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
}

/**
 * Calcula el estado de consumo respecto a un límite y porcentaje preventivo.
 */
function evaluateConsumptionStatus(consumo, limite, alertPct) {
    const c = round2(consumo);
    const l = round2(limite);
    const pct = l > 0 ? round2((c / l) * 100) : 0;
    const disponible = l > 0 ? round2(Math.max(0, l - c)) : 0;
    const exceso = l > 0 && c > l ? round2(c - l) : 0;
    let status = 'ok';
    if (l > 0 && c >= l) {
        status = 'exceeded';
    } else if (l > 0 && pct >= alertPct) {
        status = 'warning';
    }
    return { consumo_m3: c, limite_m3: l, disponible_m3: disponible, exceso_m3: exceso, porcentaje: pct, status };
}

/**
 * Busca la cuota aplicable para la empresa, sucursal y fecha de referencia.
 */
async function findApplicableCuota(companyId, branchId, targetDateStr, cuotaId = null) {
    if (cuotaId) {
        const [rows] = await pool.query(
            `SELECT * FROM pozo_cuotas_anuales WHERE id = ? AND company_id = ? AND branch_id = ? LIMIT 1`,
            [cuotaId, companyId, branchId]
        );
        return rows[0] || null;
    }

    const refDate = toIsoDate(targetDateStr) || getElSalvadorToday();
    const [inRange] = await pool.query(
        `SELECT * FROM pozo_cuotas_anuales
         WHERE company_id = ? AND branch_id = ? AND activo = 1 AND ? BETWEEN fecha_inicio AND fecha_fin
         ORDER BY id DESC LIMIT 1`,
        [companyId, branchId, refDate]
    );
    if (inRange.length > 0) return inRange[0];

    const [latestActive] = await pool.query(
        `SELECT * FROM pozo_cuotas_anuales
         WHERE company_id = ? AND branch_id = ? AND activo = 1
         ORDER BY fecha_fin DESC, id DESC LIMIT 1`,
        [companyId, branchId]
    );
    return latestActive[0] || null;
}

/**
 * Calcula el resumen mensual y anual de consumo en m³ (por diferencia de odómetro) vs la cuota configurada.
 */
async function computeQuotaSummary(companyId, branchId, { fecha, cuotaId = null } = {}) {
    const refDate = toIsoDate(fecha) || getElSalvadorToday();
    const refMonth = refDate.slice(0, 7);

    const rawCuota = await findApplicableCuota(companyId, branchId, refDate, cuotaId);
    if (!rawCuota) {
        return {
            configured: false,
            fecha_referencia: refDate,
            mes_referencia: refMonth,
            cuota: null,
            mes_actual: null,
            anual: null,
            meses: [],
            alert_level: 'none',
        };
    }

    const fechaInicio = toIsoDate(rawCuota.fecha_inicio);
    const fechaFin = toIsoDate(rawCuota.fecha_fin);
    const cuotaAnual = round2(rawCuota.cuota_anual_m3);
    const rawMensual = round2(rawCuota.limite_mensual_m3);
    const limiteMensual = rawMensual > 0 ? rawMensual : round2(cuotaAnual / 12);
    const pctAlerta = Number(rawCuota.porcentaje_alerta) > 0 ? Number(rawCuota.porcentaje_alerta) : 80;

    const cuota = {
        id: rawCuota.id,
        company_id: rawCuota.company_id,
        branch_id: rawCuota.branch_id,
        nombre_periodo: rawCuota.nombre_periodo || `Período ${rawCuota.anio}`,
        anio: rawCuota.anio,
        fecha_inicio: fechaInicio,
        fecha_fin: fechaFin,
        cuota_anual_m3: cuotaAnual,
        limite_mensual_m3: limiteMensual,
        porcentaje_alerta: pctAlerta,
        activo: !!rawCuota.activo,
        notas: rawCuota.notas || '',
    };

    const [monthlyRows] = await pool.query(
        `SELECT DATE_FORMAT(fecha, '%Y-%m') AS mes,
                COUNT(*) AS despachos,
                SUM(CASE WHEN odometro_inicial IS NOT NULL AND odometro_final IS NOT NULL AND odometro_final >= odometro_inicial
                         THEN (odometro_final - odometro_inicial) ELSE 0 END) AS consumo_m3,
                MIN(NULLIF(odometro_inicial, 0)) AS odometro_min,
                MAX(NULLIF(odometro_final, 0)) AS odometro_max
         FROM pozo_despachos
         WHERE company_id = ? AND branch_id = ? AND fecha BETWEEN ? AND ?
         GROUP BY DATE_FORMAT(fecha, '%Y-%m')
         ORDER BY mes ASC`,
        [companyId, branchId, fechaInicio, fechaFin]
    );

    const byMonth = new Map(monthlyRows.map((r) => [r.mes, r]));
    const monthKeys = enumerateMonthsInRange(fechaInicio, fechaFin);

    let totalConsumidoAnual = 0;
    let totalDespachosAnual = 0;
    let mesesExcedidos = 0;
    let mesesEnAlerta = 0;

    const meses = monthKeys.map((mesKey) => {
        const rec = byMonth.get(mesKey);
        const despachos = Number(rec?.despachos || 0);
        const consumo = round2(rec?.consumo_m3 || 0);
        totalConsumidoAnual = round2(totalConsumidoAnual + consumo);
        totalDespachosAnual += despachos;

        const evalRes = evaluateConsumptionStatus(consumo, limiteMensual, pctAlerta);
        if (evalRes.status === 'exceeded') mesesExcedidos += 1;
        else if (evalRes.status === 'warning') mesesEnAlerta += 1;

        return {
            mes: mesKey,
            despachos,
            consumo_m3: evalRes.consumo_m3,
            limite_mensual_m3: limiteMensual,
            disponible_m3: evalRes.disponible_m3,
            exceso_m3: evalRes.exceso_m3,
            porcentaje: evalRes.porcentaje,
            odometro_min: rec?.odometro_min != null ? Number(rec.odometro_min) : null,
            odometro_max: rec?.odometro_max != null ? Number(rec.odometro_max) : null,
            status: evalRes.status,
        };
    });

    const anualEval = evaluateConsumptionStatus(totalConsumidoAnual, cuotaAnual, pctAlerta);
    const anual = {
        despachos: totalDespachosAnual,
        consumo_m3: anualEval.consumo_m3,
        cuota_anual_m3: cuotaAnual,
        disponible_m3: anualEval.disponible_m3,
        exceso_m3: anualEval.exceso_m3,
        porcentaje: anualEval.porcentaje,
        status: anualEval.status,
        meses_excedidos: mesesExcedidos,
        meses_en_alerta: mesesEnAlerta,
    };

    const dentroDeVigencia = refDate >= fechaInicio && refDate <= fechaFin;
    let mesActual;

    const inRangeMonth = dentroDeVigencia ? meses.find((m) => m.mes === refMonth) : null;
    if (inRangeMonth) {
        mesActual = { ...inRangeMonth, dentro_de_vigencia: true };
    } else {
        const { start, end } = getMonthBounds(refMonth);
        const [refRows] = await pool.query(
            `SELECT COUNT(*) AS despachos,
                    SUM(CASE WHEN odometro_inicial IS NOT NULL AND odometro_final IS NOT NULL AND odometro_final >= odometro_inicial
                             THEN (odometro_final - odometro_inicial) ELSE 0 END) AS consumo_m3,
                    MIN(NULLIF(odometro_inicial, 0)) AS odometro_min,
                    MAX(NULLIF(odometro_final, 0)) AS odometro_max
             FROM pozo_despachos
             WHERE company_id = ? AND branch_id = ? AND fecha BETWEEN ? AND ?`,
            [companyId, branchId, start, end]
        );
        const r = refRows[0] || {};
        const evalOut = evaluateConsumptionStatus(r.consumo_m3 || 0, limiteMensual, pctAlerta);
        mesActual = {
            mes: refMonth,
            despachos: Number(r.despachos || 0),
            consumo_m3: evalOut.consumo_m3,
            limite_mensual_m3: limiteMensual,
            disponible_m3: evalOut.disponible_m3,
            exceso_m3: evalOut.exceso_m3,
            porcentaje: evalOut.porcentaje,
            odometro_min: r.odometro_min != null ? Number(r.odometro_min) : null,
            odometro_max: r.odometro_max != null ? Number(r.odometro_max) : null,
            status: evalOut.status,
            dentro_de_vigencia: false,
        };
    }

    let alertLevel = 'ok';
    if (mesActual.status === 'exceeded' || anual.status === 'exceeded') {
        alertLevel = 'exceeded';
    } else if (mesActual.status === 'warning' || anual.status === 'warning') {
        alertLevel = 'warning';
    }

    return {
        configured: true,
        fecha_referencia: refDate,
        mes_referencia: refMonth,
        cuota,
        mes_actual: mesActual,
        anual,
        meses,
        alert_level: alertLevel,
    };
}

/**
 * Envía notificaciones in-app directas si no hay reglas configuradas en notification_rules
 * para el código de acción, con deduplicación para evitar spam.
 */
async function sendFallbackInAppNotifications(actionCode, companyId, title, message, mesKey) {
    const [rules] = await pool.query(
        `SELECT id FROM notification_rules
         WHERE action_code = ? AND company_id = ? AND is_active = 1
         LIMIT 1`,
        [actionCode, companyId]
    );
    if (rules.length > 0) return;

    const [candidates] = await pool.query(
        `SELECT DISTINCT u.id, r.name AS role_name, r.permissions
         FROM users u
         JOIN usuario_empresa ue ON ue.usuario_id = u.id AND ue.empresa_id = ? AND ue.has_access = 1
         LEFT JOIN roles r ON r.id = ue.role_id
         WHERE u.status = 'activo'`,
        [companyId]
    );

    const recipients = candidates.filter((row) => {
        const roleName = String(row.role_name || '');
        if (roleName === 'SuperAdmin' || roleName === 'Admin') return true;
        try {
            const perms = typeof row.permissions === 'string'
                ? JSON.parse(row.permissions)
                : (Array.isArray(row.permissions) ? row.permissions : []);
            return (
                perms.includes('manage_pozo_cuotas') ||
                perms.includes('manage_pozo_corte') ||
                perms.includes('manage_pozo_despachos')
            );
        } catch {
            return false;
        }
    });

    const link = '/pozo/cuotas';
    const monthFilter = `%(${mesKey})%`;

    for (const user of recipients) {
        const dedupSql = actionCode === 'pozo_quota_warning'
            ? `SELECT id FROM notifications
               WHERE company_id = ? AND user_id = ? AND action_code = ? AND title LIKE ?
               LIMIT 1`
            : `SELECT id FROM notifications
               WHERE company_id = ? AND user_id = ? AND action_code = ? AND title LIKE ? AND DATE(created_at) = CURDATE()
               LIMIT 1`;

        const [existing] = await pool.query(dedupSql, [companyId, user.id, actionCode, monthFilter]);
        if (existing.length > 0) continue;

        const [ins] = await pool.query(
            `INSERT INTO notifications (company_id, user_id, rule_id, action_code, title, message, link)
             VALUES (?, ?, NULL, ?, ?, ?, ?)`,
            [companyId, user.id, actionCode, title, message, link]
        );

        sendToUser(user.id, 'new_notification', {
            id: ins.insertId,
            action_code: actionCode,
            title,
            message,
            link,
            is_read: false,
            created_at: new Date().toISOString(),
        });
    }
}

/**
 * Evalúa el consumo del mes tras guardar/editar un despacho y dispara alertas/notificaciones sin bloquear.
 */
async function evaluateAndNotifyQuota(companyId, branchId, fecha) {
    const summary = await computeQuotaSummary(companyId, branchId, { fecha });
    if (!summary.configured || !summary.mes_actual?.dentro_de_vigencia || summary.mes_actual.status === 'ok') {
        return { summary, quota_alert: null };
    }

    const m = summary.mes_actual;
    const c = summary.cuota;
    const hasExcess = m.exceso_m3 > 0;
    let alertMsg;
    if (m.status === 'exceeded') {
        alertMsg = hasExcess
            ? `Tope mensual de pozo superado en ${m.mes}: ${m.consumo_m3} m³ de ${m.limite_mensual_m3} m³ (${m.porcentaje}%). Exceso: ${m.exceso_m3} m³.`
            : `Tope mensual de pozo alcanzado al 100% en ${m.mes}: ${m.consumo_m3} m³ de ${m.limite_mensual_m3} m³ (0 m³ disponibles).`;
    } else {
        alertMsg = `Alerta preventiva de pozo en ${m.mes}: consumo al ${m.porcentaje}% (${m.consumo_m3} m³ de ${m.limite_mensual_m3} m³). Disponible: ${m.disponible_m3} m³.`;
    }

    const quotaAlert = {
        level: m.status,
        mes: m.mes,
        consumo_m3: m.consumo_m3,
        limite_mensual_m3: m.limite_mensual_m3,
        porcentaje: m.porcentaje,
        disponible_m3: m.disponible_m3,
        exceso_m3: m.exceso_m3,
        message: alertMsg,
    };

    try {
        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ? LIMIT 1', [branchId]);
        const branchName = branchRows[0]?.nombre || `Sucursal #${branchId}`;
        const actionCode = m.status === 'exceeded' ? 'pozo_quota_exceeded' : 'pozo_quota_warning';

        const context = {
            sucursal: branchName,
            mes: m.mes,
            consumo_m3: m.consumo_m3,
            limite_mensual_m3: m.limite_mensual_m3,
            disponible_m3: m.disponible_m3,
            exceso_m3: m.exceso_m3,
            porcentaje: m.porcentaje,
            porcentaje_alerta: c.porcentaje_alerta,
            periodo: c.nombre_periodo,
            cuota_anual_m3: c.cuota_anual_m3,
            link: '/pozo/cuotas',
        };

        await notificationService.notify(actionCode, companyId, branchId, context);

        let title;
        let body;
        if (m.status === 'exceeded') {
            title = hasExcess
                ? `🚨 Tope mensual de pozo superado (${m.mes})`
                : `🚨 Tope mensual de pozo alcanzado (${m.mes})`;
            const tailLine = hasExcess
                ? `Exceso: ${m.exceso_m3} m³`
                : 'Disponible: 0 m³ (100% alcanzado)';
            body = `Sucursal: ${branchName}\nPeríodo: ${c.nombre_periodo}\nConsumo del mes: ${m.consumo_m3} m³ / ${m.limite_mensual_m3} m³ (${m.porcentaje}%)\n${tailLine}`;
        } else {
            title = `⚠️ Consumo de pozo al ${m.porcentaje}% (${m.mes})`;
            body = `Sucursal: ${branchName}\nPeríodo: ${c.nombre_periodo}\nConsumo del mes: ${m.consumo_m3} m³ de ${m.limite_mensual_m3} m³ (${m.porcentaje}%)\nDisponible: ${m.disponible_m3} m³`;
        }

        await sendFallbackInAppNotifications(actionCode, companyId, title, body, m.mes);
    } catch (notifyErr) {
        console.error('[PozoCuotaService] Error al notificar alerta de cuota:', notifyErr);
    }

    return { summary, quota_alert: quotaAlert };
}

module.exports = {
    round2,
    getElSalvadorToday,
    toIsoDate,
    enumerateMonthsInRange,
    getMonthBounds,
    evaluateConsumptionStatus,
    findApplicableCuota,
    computeQuotaSummary,
    evaluateAndNotifyQuota,
};
