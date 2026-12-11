/**
 * Zod Schemas for Control de Pozos (Water Well Control) Module:
 * Servicios, Despachos, Cortes, Entregas de Efectivo.
 */
const { z } = require('zod');
const { emptyToNull, requiredString } = require('./schemaHelpers');

// ==========================================
// 1. SERVICIOS DE POZO
// ==========================================
const pozoServicioSchema = z.object({
    codigo: z.preprocess(
        val => (val === undefined || val === null ? '' : String(val).trim()),
        z.string({ error: 'El código del servicio es obligatorio' })
            .min(1, 'El código del servicio no puede estar vacío')
            .max(50, 'El código no puede exceder 50 caracteres')
    ),
    descripcion: emptyToNull.nullable().optional(),
    monto: z.coerce.number({ error: 'El monto debe ser numérico' })
        .gt(0, 'El monto debe ser mayor a cero')
}).passthrough();

const pozoServicioUpdateSchema = z.object({
    codigo: z.preprocess(
        val => (val === undefined || val === null ? undefined : String(val).trim()),
        z.string().min(1, 'El código no puede estar vacío').max(50).optional()
    ),
    descripcion: emptyToNull.nullable().optional(),
    monto: z.coerce.number().gt(0, 'El monto debe ser mayor a cero').optional()
}).passthrough();


// ==========================================
// 2. DESPACHOS DE POZO
// ==========================================
const pozoDespachoServicioItemSchema = z.object({
    servicio_id: z.coerce.number().nullable().optional(),
    cantidad: z.coerce.number({ error: 'La cantidad debe ser numérica' })
        .gt(0, 'La cantidad debe ser mayor a cero'),
    monto: z.coerce.number({ error: 'El monto debe ser numérico' })
        .gt(0, 'El monto debe ser mayor a cero')
}).passthrough();

const pozoDespachoSchema = z.object({
    numero: emptyToNull.nullable().optional(),
    fecha: z.string({ error: 'La fecha del despacho es obligatoria' })
        .trim()
        .min(1, 'La fecha no puede estar vacía'),
    encargado: emptyToNull.nullable().optional(),
    cliente: emptyToNull.nullable().optional(),
    placa: emptyToNull.nullable().optional(),
    hora_entrada: emptyToNull.nullable().optional(),
    hora_salida: emptyToNull.nullable().optional(),
    odometro_inicial: z.coerce.number().nullable().optional(),
    odometro_final: z.coerce.number().nullable().optional(),
    servicios: z.array(pozoDespachoServicioItemSchema, { error: 'Los servicios son requeridos' })
        .min(1, 'Debe agregar al menos un servicio con cantidad y monto válidos')
}).passthrough();

const pozoDespachoUpdateSchema = pozoDespachoSchema.partial().extend({
    fecha: z.string({ error: 'La fecha del despacho es obligatoria' })
        .trim()
        .min(1, 'La fecha no puede estar vacía'),
    servicios: z.array(pozoDespachoServicioItemSchema, { error: 'Los servicios son requeridos' })
        .min(1, 'Debe agregar al menos un servicio con cantidad y monto válidos')
}).passthrough();


// ==========================================
// 3. CORTES DE POZO
// ==========================================
const pozoCorteGastoSchema = z.object({
    descripcion: z.string({ error: 'La descripción del gasto es obligatoria' })
        .trim()
        .min(1, 'La descripción del gasto es obligatoria'),
    monto: z.coerce.number({ error: 'El monto debe ser numérico' })
        .gt(0, 'El monto del gasto debe ser mayor a cero')
}).passthrough();

const pozoCorteSchema = z.object({
    fecha: z.string({ error: 'La fecha del corte es obligatoria' })
        .trim()
        .min(1, 'La fecha del corte es obligatoria'),
    encargado: emptyToNull.nullable().optional(),
    odometro_final_manual: z.coerce.number().min(0, 'El odómetro debe ser mayor o igual a cero').nullable().optional(),
    gastos: z.array(pozoCorteGastoSchema).optional()
}).passthrough();

const pozoCorteOdometroSchema = z.object({
    odometro_final: z.coerce.number({ error: 'El odómetro final debe ser numérico' })
        .min(0, 'El valor del odómetro debe ser mayor o igual a cero')
}).passthrough();


// ==========================================
// 4. ENTREGAS DE EFECTIVO
// ==========================================
const pozoEntregaEfectivoSchema = z.object({
    persona_entrega: z.string({ error: 'La persona que entrega es obligatoria' })
        .trim()
        .min(1, 'La persona que entrega no puede estar vacía'),
    persona_recibe: z.string({ error: 'La persona que recibe es obligatoria' })
        .trim()
        .min(1, 'La persona que recibe no puede estar vacía'),
    fecha: z.string({ error: 'La fecha es obligatoria' })
        .trim()
        .min(1, 'La fecha no puede estar vacía'),
    monto: z.coerce.number({ error: 'El monto debe ser numérico' })
        .gt(0, 'El monto debe ser mayor a cero')
}).passthrough();

const pozoEntregaEfectivoUpdateSchema = pozoEntregaEfectivoSchema.partial().passthrough();

// ==========================================
// 5. CUOTAS ANUALES DE POZO (m³)
// ==========================================
const optionalPositiveNumber = z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : val),
    z.coerce.number({ error: 'El límite mensual debe ser numérico' })
        .gt(0, 'El límite mensual debe ser mayor a cero')
        .nullable()
        .optional()
);

const pozoCuotaBaseSchema = z.object({
    nombre_periodo: emptyToNull.nullable().optional(),
    anio: z.coerce.number({ error: 'El año debe ser numérico' })
        .int('El año debe ser entero')
        .min(2000, 'Año inválido')
        .max(2100, 'Año inválido'),
    fecha_inicio: z.string({ error: 'La fecha de inicio es obligatoria' })
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha de inicio inválido (YYYY-MM-DD)'),
    fecha_fin: z.string({ error: 'La fecha de fin es obligatoria' })
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha de fin inválido (YYYY-MM-DD)'),
    cuota_anual_m3: z.coerce.number({ error: 'La cuota anual (m³) debe ser numérica' })
        .gt(0, 'La cuota anual (m³) debe ser mayor a cero'),
    limite_mensual_m3: optionalPositiveNumber,
    porcentaje_alerta: z.preprocess(
        (val) => (val === '' || val === null || val === undefined ? 80 : val),
        z.coerce.number({ error: 'El porcentaje de alerta debe ser numérico' })
            .min(1, 'El porcentaje de alerta mínimo es 1%')
            .max(100, 'El porcentaje de alerta máximo es 100%')
    ).optional(),
    activo: z.union([z.boolean(), z.number(), z.string()]).optional(),
    notas: emptyToNull.nullable().optional()
}).passthrough();

const pozoCuotaSchema = pozoCuotaBaseSchema.refine(
    (data) => data.fecha_fin >= data.fecha_inicio,
    { message: 'La fecha de fin debe ser posterior o igual a la fecha de inicio', path: ['fecha_fin'] }
);

const pozoCuotaUpdateSchema = pozoCuotaBaseSchema.partial().refine(
    (data) => (!data.fecha_inicio || !data.fecha_fin || data.fecha_fin >= data.fecha_inicio),
    { message: 'La fecha de fin debe ser posterior o igual a la fecha de inicio', path: ['fecha_fin'] }
);

module.exports = {
    pozoServicioSchema,
    pozoServicioUpdateSchema,
    pozoDespachoSchema,
    pozoDespachoUpdateSchema,
    pozoCorteSchema,
    pozoCorteOdometroSchema,
    pozoEntregaEfectivoSchema,
    pozoEntregaEfectivoUpdateSchema,
    pozoCuotaSchema,
    pozoCuotaUpdateSchema
};
