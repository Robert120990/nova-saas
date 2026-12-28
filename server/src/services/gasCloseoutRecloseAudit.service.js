const pool = require('../config/db');
const telegramService = require('./telegram.service');
const {
    CLOSEOUT_SECTIONS,
    formatItemLabel,
    logCloseoutChange
} = require('../controllers/gasCloseout/gasCloseoutUtils');

const BALANCE_EPSILON = 0.005;
const MAX_TELEGRAM_LENGTH = 3950;
const MAX_CHANGE_BULLETS = 25;

const SECTION_LABELS = {
    ...Object.fromEntries(Object.entries(CLOSEOUT_SECTIONS).map(([k, v]) => [k, v.label])),
    tanques: 'Tanques',
    lecturas: 'Lecturas / Precios',
    precios: 'Precios combustible',
    fecha_turno: 'Fecha / Turno'
};

const FIELD_LABELS = {
    monto: 'Monto',
    valor: 'Valor',
    total: 'Total',
    cantidad: 'Cantidad',
    precio: 'Precio',
    galones: 'Galones',
    cupon: 'Cupón',
    documento: 'Doc',
    tipo_documento: 'Tipo doc',
    tipo_operacion: 'Operación',
    empleado: 'Empleado',
    cliente_nombre: 'Cliente',
    proveedor: 'Proveedor',
    rubro: 'Rubro',
    comentario: 'Comentario',
    placa: 'Placa',
    kilometraje: 'Km',
    num_tarjeta: 'Tarjeta',
    num_autorizacion: 'Autorización',
    numero_cheque: 'Cheque',
    banco: 'Banco',
    lectura_inicial: 'Lect. inicial',
    lectura_anterior: 'Lect. anterior',
    recarga: 'Recarga',
    lectura_actual: 'Lect. actual',
    lectura_final: 'Lect. final',
    ventas: 'Ventas',
    diferencia: 'Diferencia',
    producto_codigo: 'Producto',
    producto_descripcion: 'Producto',
    despachador_id: 'Despachador',
    pos_type_id: 'POS',
    distribuidora_id: 'Distribuidora',
    provider_id: 'Proveedor',
    cliente_id: 'Cliente',
    fecha: 'Fecha',
    tipo: 'Tipo'
};

const MONEY_FIELDS = new Set(['monto', 'valor', 'total', 'precio']);
const IGNORED_FIELDS = new Set(['id', 'closeout_id', 'created_at', 'updated_at']);

const VENTA_RUBROS = [
    { key: 'combustible', label: 'Combustible' },
    { key: 'lubricantes', label: 'Lubricantes' }
];

const ENTREGADO_RUBROS = [
    { key: 'remesas', label: 'Remesas / Efectivo' },
    { key: 'tarjetas', label: 'Tarjetas' },
    { key: 'cheques', label: 'Cheques' },
    { key: 'creditos', label: 'Créditos' },
    { key: 'vales', label: 'Vales' },
    { key: 'cupones', label: 'Cupones' },
    { key: 'gastos', label: 'Gastos' },
    { key: 'descuentos', label: 'Descuentos' },
    { key: 'adelantos', label: 'Adelantos' },
    { key: 'anticipos', label: 'Anticipos desp.' },
    { key: 'trupput', label: 'Trupput' }
];

function round2(v) {
    return Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
}

function round3(v) {
    return Math.round(((Number(v) || 0) + Number.EPSILON) * 1000) / 1000;
}

function escapeMd(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/([_*`[])/g, '\\$1');
}

function stripMdForFallback(text) {
    return String(text || '')
        .replace(/\\([_*`[])/g, '$1')
        .replace(/[*_`]/g, '');
}

function fmtMoney(val) {
    const num = round2(val);
    const sign = num < 0 ? '-' : '';
    return `${sign}$${Math.abs(num).toFixed(2)}`;
}

function fmtSignedMoney(val) {
    const num = round2(val);
    if (Math.abs(num) < BALANCE_EPSILON) return '$0.00';
    return `${num > 0 ? '+' : '-'}$${Math.abs(num).toFixed(2)}`;
}

function formatDateSV(dateVal) {
    if (!dateVal) return '';
    try {
        const d = new Date(dateVal);
        if (isNaN(d.getTime())) return String(dateVal).slice(0, 10);
        const day = String(d.getUTCDate()).padStart(2, '0');
        const month = String(d.getUTCMonth() + 1).padStart(2, '0');
        const year = d.getUTCFullYear();
        return `${day}/${month}/${year}`;
    } catch {
        return String(dateVal);
    }
}

function formatTimeNowSV() {
    try {
        return new Date().toLocaleTimeString('es-SV', {
            timeZone: 'America/El_Salvador',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch {
        return new Date().toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' });
    }
}

function safeParseJson(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    if (typeof value === 'string') {
        try {
            return JSON.parse(value);
        } catch {
            return null;
        }
    }
    return null;
}

function describeDiferencia(diferencia) {
    const diff = round2(diferencia);
    if (Math.abs(diff) < BALANCE_EPSILON) {
        return 'Cuadrado ($0.00)';
    }
    if (diff < 0) {
        return `Faltante ${fmtMoney(diff)}`;
    }
    return `Sobrante +$${Math.abs(diff).toFixed(2)}`;
}

function formatFieldValue(field, val) {
    if (val === null || val === undefined || val === '') return '—';
    if (MONEY_FIELDS.has(field)) {
        const n = Number(val);
        return Number.isFinite(n) ? fmtMoney(n) : String(val);
    }
    const n = Number(val);
    if (Number.isFinite(n) && typeof val === 'number') {
        return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    }
    return String(val).trim();
}

function formatPriceShort(val) {
    const raw = Number(val || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    if (!raw.includes('.')) return `$${raw}.00`;
    const decimals = raw.split('.')[1];
    return `$${decimals.length === 1 ? `${raw}0` : raw}`;
}

/**
 * Calcula el snapshot financiero oficial de cuadre de un cierre de gasolinera.
 * Usa exactamente las mismas tablas y fórmula de GasCloseout.jsx y gasCloseoutCore.controller.js.
 */
async function computeCloseoutCuadreSnapshot(closeoutId, companyId, branchId = null) {
    const querySingleSum = async (table, expr) => {
        const [[row]] = await pool.query(
            `SELECT COALESCE(SUM(${expr}), 0) AS total_val FROM ${table} WHERE closeout_id = ?`,
            [closeoutId]
        );
        return parseFloat(row?.total_val) || 0;
    };

    const [
        [readingsAggRows],
        lubricantes,
        gastos,
        remesas,
        cupones,
        descuentos,
        adelantos,
        tarjetas,
        cheques,
        creditos,
        vales,
        anticipos,
        trupput,
        [settingsRows]
    ] = await Promise.all([
        pool.query(
            `SELECT COALESCE(SUM(monto), 0) AS combustible, COALESCE(SUM(diferencia), 0) AS galones
             FROM gas_station_closeout_readings
             WHERE closeout_id = ?`,
            [closeoutId]
        ),
        querySingleSum('gas_station_closeout_lubricant_readings', 'total'),
        querySingleSum('gas_station_closeout_expenses', 'valor'),
        querySingleSum('gas_station_closeout_remesas', 'monto'),
        querySingleSum('gas_station_closeout_cupones', 'monto'),
        querySingleSum('gas_station_closeout_descuentos', 'total'),
        querySingleSum('gas_station_closeout_adelantos', 'monto'),
        querySingleSum('gas_station_closeout_tarjetas', 'monto'),
        querySingleSum('gas_station_closeout_cheques', 'monto'),
        querySingleSum('gas_station_closeout_creditos', 'monto'),
        querySingleSum('gas_station_closeout_vales', 'monto'),
        querySingleSum('gas_station_closeout_anticipos_despachados', 'monto'),
        querySingleSum('gas_station_closeout_trupput_despachos', 'monto'),
        pool.query(
            `SELECT setting_value FROM gas_station_settings
             WHERE company_id = ? AND setting_key = 'variacion_permitida'
               AND (branch_id = ? OR branch_id IS NULL)
             ORDER BY branch_id IS NULL ASC
             LIMIT 1`,
            [companyId, branchId]
        )
    ]);

    const combustible = round2(readingsAggRows[0]?.combustible || 0);
    const galones = round3(readingsAggRows[0]?.galones || 0);
    const lubRounded = round2(lubricantes);

    const entregado = {
        remesas: round2(remesas),
        tarjetas: round2(tarjetas),
        cheques: round2(cheques),
        creditos: round2(creditos),
        vales: round2(vales),
        cupones: round2(cupones),
        gastos: round2(gastos),
        descuentos: round2(descuentos),
        adelantos: round2(adelantos),
        anticipos: round2(anticipos),
        trupput: round2(trupput)
    };

    const totalVenta = round2(combustible + lubRounded);
    const totalEntregado = round2(
        entregado.remesas +
        entregado.tarjetas +
        entregado.cheques +
        entregado.creditos +
        entregado.vales +
        entregado.cupones +
        entregado.gastos +
        entregado.descuentos +
        entregado.adelantos +
        entregado.anticipos +
        entregado.trupput
    );
    const diferencia = round2(totalEntregado - totalVenta);
    const variacionPermitida = round2(parseFloat(settingsRows[0]?.setting_value) || 0);
    const cuadraExacto = Math.abs(diferencia) < BALANCE_EPSILON;
    const dentroVariacion = variacionPermitida > 0
        ? Math.abs(diferencia) <= variacionPermitida + BALANCE_EPSILON
        : cuadraExacto;

    return {
        captured_at: new Date().toISOString(),
        ventas: {
            combustible,
            galones,
            lubricantes: lubRounded,
            total: totalVenta
        },
        entregado: {
            ...entregado,
            total: totalEntregado
        },
        diferencia,
        cuadra_exacto: cuadraExacto,
        variacion_permitida: variacionPermitida,
        dentro_variacion: dentroVariacion
    };
}

/**
 * Compara el cuadre previo a la reapertura contra el cuadre posterior al recierre.
 */
function getCuadreComparison(beforeSnap, afterSnap) {
    const hasBefore = Boolean(beforeSnap && beforeSnap.ventas && beforeSnap.entregado);
    const categoryDeltas = [];

    if (hasBefore) {
        for (const r of VENTA_RUBROS) {
            const beforeVal = round2(beforeSnap.ventas?.[r.key] || 0);
            const afterVal = round2(afterSnap.ventas?.[r.key] || 0);
            const delta = round2(afterVal - beforeVal);
            if (Math.abs(delta) >= BALANCE_EPSILON) {
                categoryDeltas.push({ key: r.key, group: 'ventas', label: r.label, before: beforeVal, after: afterVal, delta });
            }
        }
        for (const r of ENTREGADO_RUBROS) {
            const beforeVal = round2(beforeSnap.entregado?.[r.key] || 0);
            const afterVal = round2(afterSnap.entregado?.[r.key] || 0);
            const delta = round2(afterVal - beforeVal);
            if (Math.abs(delta) >= BALANCE_EPSILON) {
                categoryDeltas.push({ key: r.key, group: 'entregado', label: r.label, before: beforeVal, after: afterVal, delta });
            }
        }
    }

    const afterDiff = round2(afterSnap?.diferencia || 0);
    const afterBalanced = Math.abs(afterDiff) < BALANCE_EPSILON;

    if (!hasBefore) {
        return {
            verdict: 'no_baseline',
            headerEmoji: afterBalanced ? '✅' : '⚠️',
            verdictText: afterBalanced
                ? 'CUADRADO ($0.00)'
                : `${describeDiferencia(afterDiff)}`,
            categoryDeltas: [],
            totalVentaDelta: 0,
            totalEntregadoDelta: 0,
            diferenciaDelta: 0
        };
    }

    const beforeDiff = round2(beforeSnap.diferencia || 0);
    const beforeBalanced = Math.abs(beforeDiff) < BALANCE_EPSILON;
    const totalVentaDelta = round2((afterSnap.ventas?.total || 0) - (beforeSnap.ventas?.total || 0));
    const totalEntregadoDelta = round2((afterSnap.entregado?.total || 0) - (beforeSnap.entregado?.total || 0));
    const diferenciaDelta = round2(afterDiff - beforeDiff);

    let verdict;
    let headerEmoji;
    let verdictText;

    if (beforeBalanced && afterBalanced) {
        verdict = 'still_balanced';
        headerEmoji = '✅';
        verdictText = 'Sigue cuadrado igual que antes ($0.00)';
    } else if (beforeBalanced && !afterBalanced) {
        verdict = 'broke_balance';
        headerEmoji = '🚨';
        verdictText = `ALERTA: DEJÓ DE CUADRAR (${describeDiferencia(afterDiff)})`;
    } else if (!beforeBalanced && afterBalanced) {
        verdict = 'now_balanced';
        headerEmoji = '✅';
        verdictText = `Corregido: ahora cuadra ($0.00)`;
    } else if (Math.abs(diferenciaDelta) < BALANCE_EPSILON) {
        verdict = 'same_imbalance';
        headerEmoji = '✅';
        verdictText = `Mantiene el mismo cuadre que antes (${describeDiferencia(afterDiff)})`;
    } else if (Math.abs(afterDiff) < Math.abs(beforeDiff)) {
        verdict = 'improved_imbalance';
        headerEmoji = '⚠️';
        verdictText = `Cambió el descuadre (se redujo de ${fmtMoney(beforeDiff)} a ${fmtMoney(afterDiff)})`;
    } else {
        verdict = 'worsened_imbalance';
        headerEmoji = '🚨';
        verdictText = `ALERTA: Aumentó o cambió el descuadre (${fmtMoney(beforeDiff)} → ${fmtMoney(afterDiff)})`;
    }

    return {
        verdict,
        headerEmoji,
        verdictText,
        categoryDeltas,
        totalVentaDelta,
        totalEntregadoDelta,
        diferenciaDelta
    };
}

function resolveItemLabel(section, item) {
    if (!item || typeof item !== 'object') return '';
    const raw = formatItemLabel(section, item);
    if (raw) return raw;
    if (item.codigo_tanque) return `Tanque ${item.codigo_tanque}`;
    if (item.descripcion) return item.descripcion;
    return '';
}

/**
 * Convierte filas de gas_station_closeout_changes en líneas legibles para Telegram.
 * Devuelve líneas sin escapar Markdown; el escapado se aplica al ensamblar el mensaje.
 */
function formatChangesForTelegram(changeRows = [], maxBullets = MAX_CHANGE_BULLETS) {
    const lines = [];

    for (const row of changeRows) {
        const sectionLabel = SECTION_LABELS[row.section] || row.section || 'General';
        const details = safeParseJson(row.details);
        const startCount = lines.length;

        if (details && typeof details === 'object') {
            if (Array.isArray(details.added)) {
                for (const item of details.added) {
                    const label = resolveItemLabel(row.section, item) || 'Nuevo registro';
                    lines.push(`➕ [${sectionLabel}] ${label}`);
                }
            }

            if (Array.isArray(details.removed)) {
                for (const item of details.removed) {
                    const label = resolveItemLabel(row.section, item) || 'Registro eliminado';
                    lines.push(`➖ [${sectionLabel}] ${label}`);
                }
            }

            if (Array.isArray(details.modified)) {
                for (const mod of details.modified) {
                    const rowData = {
                        ...(mod.oldRow || {}),
                        ...(mod.before || {}),
                        ...(mod.row || {}),
                        ...(mod.after || {}),
                        ...mod
                    };
                    const identifier = mod.identifier || resolveItemLabel(row.section, rowData) || 'Registro';

                    if (Array.isArray(mod.changes) && mod.changes.length > 0) {
                        const fieldParts = [];
                        for (const ch of mod.changes) {
                            if (IGNORED_FIELDS.has(ch.field)) continue;
                            const flabel = FIELD_LABELS[ch.field] || ch.field;
                            const oldStr = formatFieldValue(ch.field, ch.old);
                            const newStr = formatFieldValue(ch.field, ch.new);
                            fieldParts.push(`${flabel}: ${oldStr} → ${newStr}`);
                        }
                        if (fieldParts.length > 0) {
                            lines.push(`✏️ [${sectionLabel}] ${identifier} (${fieldParts.join(', ')})`);
                        } else {
                            lines.push(`✏️ [${sectionLabel}] ${identifier}`);
                        }
                    } else if (mod.field) {
                        const flabel = FIELD_LABELS[mod.field] || mod.field;
                        const prodPrefix = mod.producto_codigo ? `${mod.producto_codigo} · ` : '';
                        lines.push(`✏️ [${sectionLabel}] ${prodPrefix}${flabel}: ${formatFieldValue(mod.field, mod.old)} → ${formatFieldValue(mod.field, mod.new)}`);
                    } else {
                        lines.push(`✏️ [${sectionLabel}] ${identifier}`);
                    }
                }
            }

            // Cambios de precios de combustible (aprobación Telegram / sync manual)
            if (Array.isArray(details.cambios) && details.cambios.length > 0) {
                for (const c of details.cambios) {
                    const name = c.descripcion_producto || c.codigo_producto || 'Combustible';
                    lines.push(`✏️ [${sectionLabel}] ${name}: ${formatPriceShort(c.precio_anterior)} → ${formatPriceShort(c.nuevo_precio)}`);
                }
            }
        }

        // Respaldo para registros sin added/removed/modified (ej. fecha_turno, descripciones planas)
        if (lines.length === startCount && row.description) {
            lines.push(`✏️ [${sectionLabel}] ${row.description}`);
        }
    }

    if (lines.length > maxBullets) {
        const remaining = lines.length - maxBullets;
        return [
            ...lines.slice(0, maxBullets),
            `… y ${remaining} cambio${remaining === 1 ? '' : 's'} más registrados en bitácora.`
        ];
    }

    return lines;
}

/**
 * Construye el mensaje Markdown para Telegram respetando el límite de 4096 caracteres.
 */
function buildRecloseTelegramMessage({
    companyName,
    branchName,
    closeout,
    reopenMeta,
    closedByName,
    beforeSnap,
    afterSnap,
    comparison,
    changeLines = []
}) {
    const fechaText = formatDateSV(closeout?.fecha_turno);
    const turnoNum = closeout?.numero_turno ?? '';
    const horaText = formatTimeNowSV();

    const metaLines = [
        `🏢 *Empresa:* ${escapeMd(companyName || 'Empresa')}`,
        `📍 *Sucursal:* ${escapeMd(branchName || 'Sucursal')}`,
        `📋 *Turno:* #${escapeMd(turnoNum)} (${escapeMd(fechaText)})`
    ];

    if (reopenMeta?.source === 'telegram') {
        const reqName = reopenMeta.requestedBy || 'Usuario';
        const appName = reopenMeta.resolvedBy || 'Administrador';
        metaLines.push(`🔓 *Reapertura Telegram:* ${escapeMd(reqName)} (aprobó ${escapeMd(appName)})`);
        if (reopenMeta.reason) {
            metaLines.push(`💬 *Motivo:* ${escapeMd(reopenMeta.reason)}`);
        }
    } else if (reopenMeta?.reopenedBy) {
        metaLines.push(`🔓 *Reabierto por:* ${escapeMd(reopenMeta.reopenedBy)}`);
    }

    metaLines.push(`🔒 *Recerrado por:* ${escapeMd(closedByName || 'Usuario')} · ${escapeMd(horaText)}`);

    const cuadreLines = [
        `${comparison.headerEmoji} *${escapeMd(comparison.verdictText)}*`
    ];

    if (beforeSnap) {
        cuadreLines.push(
            `• Antes: Venta \`${fmtMoney(beforeSnap.ventas?.total)}\` | Entregado \`${fmtMoney(beforeSnap.entregado?.total)}\` | Dif \`${fmtSignedMoney(beforeSnap.diferencia)}\` (${escapeMd(describeDiferencia(beforeSnap.diferencia))})`
        );
        cuadreLines.push(
            `• Ahora: Venta \`${fmtMoney(afterSnap.ventas?.total)}\` | Entregado \`${fmtMoney(afterSnap.entregado?.total)}\` | Dif \`${fmtSignedMoney(afterSnap.diferencia)}\` (${escapeMd(describeDiferencia(afterSnap.diferencia))})`
        );
        if (Math.abs(comparison.diferenciaDelta) >= BALANCE_EPSILON) {
            cuadreLines.push(`• Variación en diferencia: \`${fmtSignedMoney(comparison.diferenciaDelta)}\``);
        }
    } else {
        cuadreLines.push(
            `• Ahora: Venta \`${fmtMoney(afterSnap.ventas?.total)}\` | Entregado \`${fmtMoney(afterSnap.entregado?.total)}\` | Dif \`${fmtSignedMoney(afterSnap.diferencia)}\` (${escapeMd(describeDiferencia(afterSnap.diferencia))})`
        );
        cuadreLines.push(`_Nota: este turno fue reabierto antes de activar la captura previa de cuadre._`);
    }

    if (afterSnap?.variacion_permitida > 0 && !afterSnap.dentro_variacion) {
        cuadreLines.push(`⚠️ _Supera la variación permitida configurada (${fmtMoney(afterSnap.variacion_permitida)})._`);
    }

    const deltaLines = [];
    if (beforeSnap) {
        if (comparison.categoryDeltas.length > 0) {
            for (const d of comparison.categoryDeltas) {
                const suffix = d.group === 'ventas' ? ' _(Venta)_' : '';
                deltaLines.push(`• ${escapeMd(d.label)}${suffix}: \`${fmtMoney(d.before)}\` → \`${fmtMoney(d.after)}\` (\`${fmtSignedMoney(d.delta)}\`)`);
            }
        } else {
            deltaLines.push('• Sin variación en montos por rubro.');
        }
    }

    const detailLines = changeLines.length > 0
        ? changeLines.map((line) => escapeMd(line))
        : ['_No se alteró ningún registro durante la reapertura._'];

    const header =
        `${comparison.headerEmoji} *TURNO REABIERTO Y RECERRADO*\n\n` +
        metaLines.join('\n') +
        `\n\n📊 *Estado del Cuadre (Antes vs. Después):*\n` +
        cuadreLines.join('\n');

    const deltaSection = deltaLines.length > 0
        ? `\n\n💵 *Variación de Montos por Rubro:*\n` + deltaLines.join('\n')
        : '';

    const detailHeader = `\n\n📝 *Detalle de Cambios Editados:*\n`;

    let fullMessage = header + deltaSection + detailHeader + detailLines.join('\n');

    if (fullMessage.length > MAX_TELEGRAM_LENGTH) {
        const fitted = [];
        let currentLen = (header + deltaSection + detailHeader).length;
        const suffixTemplate = (left) => `\n… y ${left} cambio${left === 1 ? '' : 's'} más en la bitácora del sistema.`;

        for (let i = 0; i < detailLines.length; i++) {
            const nextLine = (fitted.length > 0 ? '\n' : '') + detailLines[i];
            const reserve = suffixTemplate(detailLines.length - i).length;
            if (currentLen + nextLine.length + reserve > MAX_TELEGRAM_LENGTH) {
                fitted.push(suffixTemplate(detailLines.length - i).trimStart());
                break;
            }
            fitted.push(detailLines[i]);
            currentLen += nextLine.length;
        }
        fullMessage = header + deltaSection + detailHeader + fitted.join('\n');
    }

    if (fullMessage.length > MAX_TELEGRAM_LENGTH) {
        fullMessage = fullMessage.slice(0, MAX_TELEGRAM_LENGTH - 3) + '…';
    }

    return fullMessage;
}

async function resolveRecloseRecipients(companyId, branchId, extraChatIds = []) {
    const [settingsRows] = await pool.query('SELECT reopen_requests_active FROM telegram_settings WHERE id = 1');
    const reopenActive = settingsRows.length > 0 ? (settingsRows[0].reopen_requests_active !== 0) : true;
    if (!reopenActive) return [];

    const [activeChats] = await pool.query(
        `SELECT DISTINCT chat_id FROM telegram_chat_bindings
         WHERE (company_id = ? OR company_id IS NULL)
           AND (branch_id = ? OR branch_id IS NULL)
           AND receive_alerts = 1
           AND (receive_reopen_requests = 1 OR can_approve_entries = 1)`,
        [companyId, branchId]
    );

    const chatIdSet = new Set();
    for (const c of activeChats) {
        if (c.chat_id !== null && c.chat_id !== undefined && String(c.chat_id).trim() !== '') {
            chatIdSet.add(String(c.chat_id).trim());
        }
    }
    for (const extra of extraChatIds) {
        if (extra !== null && extra !== undefined && String(extra).trim() !== '') {
            chatIdSet.add(String(extra).trim());
        }
    }

    return Array.from(chatIdSet);
}

/**
 * Audita un cierre recerrado (desde estado 'reabierto'), guarda el resumen en bitácora
 * y envía la notificación comparativa por Telegram de forma no bloqueante.
 */
async function handleReclosedCloseoutAudit({ req, closeout, closeoutId }) {
    const companyId = req.company_id;
    const branchId = closeout?.branch_id ?? req.user?.branch_id ?? null;
    const closedByName = req.user?.nombre || req.user?.name || req.user?.username || 'Usuario';

    const afterSnap = await computeCloseoutCuadreSnapshot(closeoutId, companyId, branchId);

    const [reopenLogRows] = await pool.query(
        `SELECT id, username, description, details, created_at
         FROM gas_station_closeout_changes
         WHERE closeout_id = ? AND company_id = ?
           AND (section = 'reopen' OR action = 'reopen')
         ORDER BY id DESC
         LIMIT 1`,
        [closeoutId, companyId]
    );

    const reopenLogRow = reopenLogRows[0] || null;
    const reopenDetails = safeParseJson(reopenLogRow?.details) || {};
    const beforeSnap = reopenDetails.snapshot_before || null;

    let changesRows = [];
    if (reopenLogRow) {
        const [rows] = await pool.query(
            `SELECT id, user_id, username, section, action, description, details, created_at
             FROM gas_station_closeout_changes
             WHERE closeout_id = ? AND company_id = ?
               AND id > ?
               AND section NOT IN ('reopen', 'reclose')
             ORDER BY id ASC`,
            [closeoutId, companyId, reopenLogRow.id]
        );
        changesRows = rows;
    }

    let reopenReq = null;
    if (reopenDetails.reopen_request_id) {
        const [reqRows] = await pool.query(
            `SELECT id, requested_by_name, reason, resolved_by, resolved_chat_id, resolved_at
             FROM gas_station_closeout_reopen_requests
             WHERE id = ? AND company_id = ?
             LIMIT 1`,
            [reopenDetails.reopen_request_id, companyId]
        );
        reopenReq = reqRows[0] || null;
    } else if (reopenLogRow) {
        const [reqRows] = await pool.query(
            `SELECT id, requested_by_name, reason, resolved_by, resolved_chat_id, resolved_at
             FROM gas_station_closeout_reopen_requests
             WHERE closeout_id = ? AND company_id = ? AND status = 'approved'
             ORDER BY id DESC
             LIMIT 1`,
            [closeoutId, companyId]
        );
        const candidate = reqRows[0] || null;
        if (candidate) {
            const descIsTelegram = String(reopenLogRow.description || '').toLowerCase().includes('telegram');
            const reopenTs = new Date(reopenLogRow.created_at || 0).getTime();
            const resolvedTs = new Date(candidate.resolved_at || 0).getTime();
            const within5Min = reopenTs > 0 && resolvedTs > 0 && Math.abs(reopenTs - resolvedTs) <= 5 * 60 * 1000;
            if (descIsTelegram || within5Min) {
                reopenReq = candidate;
            }
        }
    }

    const comparison = getCuadreComparison(beforeSnap, afterSnap);
    const changeLines = formatChangesForTelegram(changesRows);

    const recloseDescription = beforeSnap
        ? `Cierre recerrado — ${comparison.verdictText}`
        : `Cierre recerrado — ${describeDiferencia(afterSnap.diferencia)}`;

    await logCloseoutChange(
        req,
        closeoutId,
        'reclose',
        'reclose',
        recloseDescription,
        {
            snapshot_before: beforeSnap,
            snapshot_after: afterSnap,
            verdict: comparison.verdict,
            diferencia_before: beforeSnap ? beforeSnap.diferencia : null,
            diferencia_after: afterSnap.diferencia,
            category_deltas: comparison.categoryDeltas,
            changes_count: changesRows.length,
            reopen_request_id: reopenReq?.id || reopenDetails.reopen_request_id || null
        }
    );

    // Envío Telegram no bloqueante
    try {
        const [[compRows], [brRows]] = await Promise.all([
            pool.query('SELECT razon_social FROM companies WHERE id = ?', [companyId]),
            branchId
                ? pool.query('SELECT nombre FROM branches WHERE id = ?', [branchId])
                : Promise.resolve([[]])
        ]);

        const companyName = compRows[0]?.razon_social || 'Empresa';
        const branchName = brRows[0]?.nombre || 'Sucursal';

        const reopenMeta = (reopenReq || reopenDetails.reopen_source === 'telegram')
            ? {
                source: 'telegram',
                requestedBy: reopenReq?.requested_by_name || reopenDetails.requested_by_name || reopenLogRow?.username || 'Usuario',
                resolvedBy: reopenReq?.resolved_by || reopenDetails.resolved_by || 'Administrador',
                reason: reopenReq?.reason || reopenDetails.reason || ''
            }
            : {
                source: 'manual',
                reopenedBy: reopenDetails.reopened_by || reopenLogRow?.username || ''
            };

        const messageText = buildRecloseTelegramMessage({
            companyName,
            branchName,
            closeout,
            reopenMeta,
            closedByName,
            beforeSnap,
            afterSnap,
            comparison,
            changeLines
        });

        const recipients = await resolveRecloseRecipients(companyId, branchId, [
            reopenReq?.resolved_chat_id,
            reopenDetails.resolved_chat_id
        ]);

        const plainFallback = stripMdForFallback(messageText);
        for (const chatId of recipients) {
            try {
                await telegramService.sendMessage(chatId, messageText, { parse_mode: 'Markdown' });
            } catch (mdErr) {
                console.warn(`[RecloseAudit] Falló Markdown para chat ${chatId}, reintentando texto plano:`, mdErr.message);
                await telegramService.sendMessage(chatId, plainFallback).catch((plainErr) => {
                    console.error(`[RecloseAudit] Error enviando Telegram a chat ${chatId}:`, plainErr.message);
                });
            }
        }
    } catch (tgErr) {
        console.error('[RecloseAudit] Error preparando/enviando notificación Telegram de recierre:', tgErr.message);
    }

    return {
        beforeSnap,
        afterSnap,
        comparison,
        changesCount: changesRows.length
    };
}

module.exports = {
    computeCloseoutCuadreSnapshot,
    getCuadreComparison,
    formatChangesForTelegram,
    buildRecloseTelegramMessage,
    handleReclosedCloseoutAudit,
    describeDiferencia,
    fmtMoney,
    fmtSignedMoney
};
