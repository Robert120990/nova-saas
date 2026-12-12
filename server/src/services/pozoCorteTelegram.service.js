const pool = require('../config/db');
const telegramService = require('./telegram.service');
const notificationService = require('./notification.service');
const pozoCuotaService = require('./pozoCuota.service');

const fmtDateDDMMYYYY = (dateStr) => {
    const iso = pozoCuotaService.toIsoDate(dateStr);
    if (!iso) return '---';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
};

const fmtCurrency = (val) =>
    `$${(Number(val) || 0).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

const fmtNum = (val) =>
    (Number(val) || 0).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });

/**
 * Construye el texto estructurado del corte de pozo para Telegram.
 */
function buildCorteTelegramMessage({
    branchName,
    fecha,
    encargado,
    estado,
    evento = 'creado',
    despachosCount = 0,
    serviciosCount = 0,
    odometroInicial = null,
    odometroFinal = null,
    consumoDiaM3 = 0,
    totalVentas = 0,
    totalGastos = 0,
    netoDia = 0,
    pendienteEntrega = 0,
    quotaSummary = null,
}) {
    const headerTitle =
        evento === 'cerrado'
            ? '🔒 CORTE DE POZO CERRADO'
            : evento === 'actualizado'
                ? '📝 CORTE DE POZO ACTUALIZADO'
                : '💧 CORTE DE POZO REGISTRADO';

    const odoText =
        odometroInicial != null || odometroFinal != null
            ? `${odometroInicial != null ? fmtNum(odometroInicial) : '—'} → ${odometroFinal != null ? fmtNum(odometroFinal) : '—'}`
            : 'Sin lectura';

    const lines = [
        headerTitle,
        `🏢 Sucursal: ${branchName || 'Pozo'}`,
        `📅 Fecha: ${fmtDateDDMMYYYY(fecha)}`,
        `👤 Encargado: ${encargado || 'No especificado'}`,
        `📌 Estado: ${String(estado || 'abierto').toUpperCase()}`,
        '',
        '📊 Resumen del Día',
        `• Despachos: ${despachosCount} (${serviciosCount} servicios)`,
        `• Odómetro: ${odoText}`,
        `• Consumo del día: ${fmtNum(consumoDiaM3)} m³`,
        `• Total Ventas: ${fmtCurrency(totalVentas)}`,
        `• Total Gastos: ${fmtCurrency(totalGastos)}`,
        `• Neto del Día: ${fmtCurrency(netoDia)}`,
        `💰 Pendiente por entregar (acum.): ${fmtCurrency(Math.max(0, Number(pendienteEntrega) || 0))}`,
    ];

    if (quotaSummary?.configured && quotaSummary.mes_actual) {
        const m = quotaSummary.mes_actual;
        const a = quotaSummary.anual;
        const icon = m.status === 'exceeded' ? '🚨' : m.status === 'warning' ? '⚠️' : '✅';
        lines.push(
            '',
            `${icon} Control Cuota (${quotaSummary.cuota?.nombre_periodo || 'Anual'})`,
            `• Mes ${m.mes}: ${fmtNum(m.consumo_m3)} / ${fmtNum(m.limite_mensual_m3)} m³ (${m.porcentaje}%)`,
            m.exceso_m3 > 0
                ? `• Exceso mensual: +${fmtNum(m.exceso_m3)} m³`
                : `• Disponible mes: ${fmtNum(m.disponible_m3)} m³`,
            `• Acumulado anual: ${fmtNum(a?.consumo_m3)} / ${fmtNum(a?.cuota_anual_m3)} m³ (${a?.porcentaje ?? 0}%)`
        );
    }

    return lines.join('\n');
}

/**
 * Envía el resumen del corte diario de pozo a los chats de Telegram configurados
 * y encola la notificación interna del sistema. Nunca lanza excepción al flujo HTTP.
 */
async function notifyCorteTelegram({ companyId, branchId, corteId, fecha, evento = 'creado' }) {
    try {
        const fechaIso = pozoCuotaService.toIsoDate(fecha);
        if (!companyId || !fechaIso) return { sent: 0 };

        const [branchRows] = await pool.query('SELECT nombre FROM branches WHERE id = ? LIMIT 1', [branchId]);
        const branchName = branchRows[0]?.nombre || `Sucursal #${branchId}`;

        const [corteRows] = await pool.query(
            `SELECT id, encargado, estado, odometro_final_manual
             FROM pozo_cortes
             WHERE ${corteId ? 'id = ?' : 'company_id = ? AND branch_id = ? AND fecha = ?'}
             LIMIT 1`,
            corteId ? [corteId] : [companyId, branchId, fechaIso]
        );
        const corte = corteRows[0] || {};

        const [despStatsRows] = await pool.query(
            `SELECT COUNT(d.id) AS despachos_count,
                    MIN(NULLIF(d.odometro_inicial, 0)) AS odometro_inicial,
                    MAX(NULLIF(d.odometro_final, 0)) AS odometro_final,
                    SUM(CASE WHEN d.odometro_inicial IS NOT NULL AND d.odometro_final IS NOT NULL
                                  AND d.odometro_final >= d.odometro_inicial
                             THEN (d.odometro_final - d.odometro_inicial) ELSE 0 END) AS consumo_dia_m3
             FROM pozo_despachos d
             WHERE d.company_id = ? AND d.branch_id = ? AND d.fecha = ?`,
            [companyId, branchId, fechaIso]
        );
        const despStats = despStatsRows[0] || {};

        const [servStatsRows] = await pool.query(
            `SELECT COUNT(ds.id) AS servicios_count,
                    COALESCE(SUM(ds.subtotal), 0) AS total_ventas
             FROM pozo_despachos d
             JOIN pozo_despacho_servicios ds ON ds.despacho_id = d.id
             WHERE d.company_id = ? AND d.branch_id = ? AND d.fecha = ?`,
            [companyId, branchId, fechaIso]
        );
        const servStats = servStatsRows[0] || {};

        let totalGastos = 0;
        if (corte.id) {
            const [gastosRows] = await pool.query(
                `SELECT COALESCE(SUM(monto), 0) AS total_gastos FROM pozo_corte_gastos WHERE corte_id = ?`,
                [corte.id]
            );
            totalGastos = Number(gastosRows[0]?.total_gastos || 0);
        }

        const todaySv = pozoCuotaService.getElSalvadorToday();
        const [estimadoRows] = await pool.query(
            `SELECT
                COALESCE(SUM(
                    COALESCE((SELECT SUM(ds.subtotal)
                              FROM pozo_despachos d
                              LEFT JOIN pozo_despacho_servicios ds ON ds.despacho_id = d.id
                              WHERE d.company_id = c.company_id AND d.branch_id = c.branch_id AND d.fecha = c.fecha), 0)
                    - COALESCE((SELECT SUM(g.monto) FROM pozo_corte_gastos g WHERE g.corte_id = c.id), 0)
                ), 0) AS total_estimado
             FROM pozo_cortes c
             WHERE c.company_id = ? AND c.branch_id = ? AND c.fecha <= ?`,
            [companyId, branchId, todaySv]
        );
        const [entregadoRows] = await pool.query(
            `SELECT COALESCE(SUM(monto), 0) AS total_entregado
             FROM pozo_entregas_efectivo
             WHERE company_id = ? AND branch_id = ?`,
            [companyId, branchId]
        );
        const pendienteEntrega =
            (Number(estimadoRows[0]?.total_estimado) || 0) - (Number(entregadoRows[0]?.total_entregado) || 0);

        const quotaSummary = await pozoCuotaService.computeQuotaSummary(companyId, branchId, { fecha: fechaIso });

        const totalVentas = Number(servStats.total_ventas || 0);
        const netoDia = totalVentas - totalGastos;
        const odometroFinalMostrar =
            corte.odometro_final_manual != null && Number(corte.odometro_final_manual) > 0
                ? Number(corte.odometro_final_manual)
                : (despStats.odometro_final != null ? Number(despStats.odometro_final) : null);

        const message = buildCorteTelegramMessage({
            branchName,
            fecha: fechaIso,
            encargado: corte.encargado || '',
            estado: corte.estado || 'abierto',
            evento,
            despachosCount: Number(despStats.despachos_count || 0),
            serviciosCount: Number(servStats.servicios_count || 0),
            odometroInicial: despStats.odometro_inicial != null ? Number(despStats.odometro_inicial) : null,
            odometroFinal: odometroFinalMostrar,
            consumoDiaM3: Number(despStats.consumo_dia_m3 || 0),
            totalVentas,
            totalGastos,
            netoDia,
            pendienteEntrega,
            quotaSummary,
        });

        await notificationService.notify('pozo_corte_saved', companyId, branchId, {
            sucursal: branchName,
            fecha: fmtDateDDMMYYYY(fechaIso),
            encargado: corte.encargado || 'No especificado',
            estado: corte.estado || 'abierto',
            evento,
            despachos: Number(despStats.despachos_count || 0),
            consumo_dia_m3: Number(despStats.consumo_dia_m3 || 0),
            total_ventas: totalVentas.toFixed(2),
            total_gastos: totalGastos.toFixed(2),
            neto_dia: netoDia.toFixed(2),
            pendiente_entrega: Math.max(0, pendienteEntrega).toFixed(2),
            link: '/pozo/corte',
        });

        const [chats] = await pool.query(
            `SELECT DISTINCT chat_id
             FROM telegram_chat_bindings
             WHERE (company_id = ? OR company_id IS NULL)
               AND (branch_id = ? OR branch_id IS NULL)
               AND receive_alerts = 1`,
            [companyId, branchId]
        );

        let sent = 0;
        for (const chat of chats) {
            try {
                await telegramService.sendMessage(chat.chat_id, message);
                sent += 1;
            } catch (sendErr) {
                console.error(`[PozoCorteTelegram] Error enviando a chat ${chat.chat_id}:`, sendErr.message);
            }
        }

        return { sent };
    } catch (error) {
        console.error('[PozoCorteTelegram] Error en notifyCorteTelegram:', error);
        return { sent: 0, error: error.message };
    }
}

module.exports = {
    buildCorteTelegramMessage,
    notifyCorteTelegram,
};
