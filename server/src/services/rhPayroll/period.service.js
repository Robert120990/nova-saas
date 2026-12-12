const { TABLE, LABEL, matchesDiscountAccount } = require('./shared');
const { releasePayrollCommissions } = require('./commissionPayroll.service');
const { releasePayrollBiometricCortes } = require('./biometricCortePayroll.service');

const descontarCuotas = async (companyId, pendingPlanillas, quincena, pool) => {
    if (!pendingPlanillas || pendingPlanillas.length === 0) return [];

    const planillaEmpMap = new Map();
    const planillaIds = [];
    const empleadoIdsSet = new Set();

    for (const item of pendingPlanillas) {
        if (!item) continue;
        if (typeof item === 'object' && item.id && item.empleado_id) {
            planillaIds.push(item.id);
            planillaEmpMap.set(item.id, item.empleado_id);
            empleadoIdsSet.add(item.empleado_id);
        }
    }

    const empleadoIds = Array.from(empleadoIdsSet);
    if (planillaIds.length === 0 || empleadoIds.length === 0) return [];

    // 1. Consultar solo detalles de deducción que realmente se aplicaron (valor_ingresado > 0)
    const [detailRows] = await pool.query(
        `SELECT planilla_id, cuenta_id, codigo, descripcion, valor_ingresado
         FROM rh_planilla_detalles
         WHERE planilla_id IN (?) AND operacion = 'restar' AND valor_ingresado > 0`,
        [planillaIds]
    );
    if (detailRows.length === 0) return [];

    const detailsByEmp = new Map();
    for (const det of detailRows) {
        const empId = planillaEmpMap.get(det.planilla_id);
        if (!empId) continue;
        if (!detailsByEmp.has(empId)) detailsByEmp.set(empId, []);
        detailsByEmp.get(empId).push(det);
    }

    // 2. Consultar descuentos activos no permanentes con cuotas pendientes para esa quincena
    const [candidateDiscounts] = await pool.query(
        `SELECT ed.id, ed.empleado_id, ed.cuotas_restantes,
                dp.cuenta_id, dp.codigo AS desc_codigo, dp.descripcion AS desc_nombre,
                TRIM(CONCAT(COALESCE(e.nombres, ''), ' ', COALESCE(e.apellidos, ''))) AS empleado_nombre
         FROM rh_empleado_descuentos ed
         JOIN rh_descuentos_programados dp ON ed.descuento_id = dp.id
         JOIN rh_empleados e ON ed.empleado_id = e.id
         WHERE ed.company_id = ?
           AND ed.empleado_id IN (?)
           AND ed.activo = 1
           AND ed.es_permanente = 0
           AND ed.cuotas_restantes > 0
           AND (ed.quincena = 'ambas' OR ed.quincena = ?)`,
        [companyId, empleadoIds, quincena]
    );

    const confirmedDiscounts = candidateDiscounts.filter((discount) => {
        const empDetails = detailsByEmp.get(discount.empleado_id) || [];
        return empDetails.some((det) => matchesDiscountAccount(discount, det));
    });

    if (confirmedDiscounts.length === 0) return [];

    const confirmedIds = confirmedDiscounts.map((d) => d.id);
    await pool.query(
        `UPDATE rh_empleado_descuentos
         SET activo = IF(cuotas_restantes <= 1, 0, activo),
             cuotas_restantes = GREATEST(0, cuotas_restantes - 1)
         WHERE company_id = ?
           AND id IN (?)
           AND activo = 1
           AND es_permanente = 0
           AND cuotas_restantes > 0`,
        [companyId, confirmedIds]
    );

    return confirmedDiscounts
        .filter((d) => Number(d.cuotas_restantes) <= 1)
        .map((d) => ({
            id: d.id,
            empleado_id: d.empleado_id,
            empleado_nombre: d.empleado_nombre,
            descuento_nombre: d.desc_nombre || d.desc_codigo || 'Descuento'
        }));
};

const pagarPlanilla = async (req, res, pool, notificationService) => {
    try {
        const { id } = req.params;
        const [existing] = await pool.query(
            `SELECT empleado_id, quincena, estado FROM ${TABLE} WHERE id = ? AND company_id = ?`,
            [id, req.company_id]
        );
        if (existing.length === 0) return res.status(404).json({ message: `${LABEL} no encontrada` });

        let finalizados = [];
        if (existing[0].estado !== 'pagada') {
            finalizados = await descontarCuotas(
                req.company_id,
                [{ id: Number(id), empleado_id: existing[0].empleado_id }],
                existing[0].quincena,
                pool
            );
        }

        await pool.query(
            `UPDATE ${TABLE} SET estado = 'pagada' WHERE id = ? AND company_id = ?`,
            [id, req.company_id]
        );

        notificationService.notify('payroll_closed', req.company_id, req.user?.branch_id, {
            tipo_planilla: 'quincenal',
            periodo: '',
            total_empleados: 1,
            total_pagado: 0,
            fecha_pago: new Date().toISOString().split('T')[0]
        }).catch(() => {});

        res.json({ message: 'Planilla marcada como pagada', descuentos_finalizados: finalizados });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const cerrarPeriodo = async (req, res, pool) => {
    try {
        const { periodo_anio, periodo_mes, quincena } = req.body;
        if (!periodo_anio || !periodo_mes || !quincena) {
            return res.status(400).json({ message: 'periodo_anio, periodo_mes y quincena requeridos' });
        }

        const [pendientes] = await pool.query(
            `SELECT id, empleado_id FROM ${TABLE} 
             WHERE company_id = ? AND periodo_anio = ? AND periodo_mes = ? AND quincena = ? AND estado != 'pagada'`,
            [req.company_id, periodo_anio, periodo_mes, quincena]
        );

        let finalizados = [];
        if (pendientes.length > 0) {
            finalizados = await descontarCuotas(req.company_id, pendientes, quincena, pool);
        }

        const [result] = await pool.query(
            `UPDATE ${TABLE} SET estado = 'pagada' WHERE company_id = ? AND periodo_anio = ? AND periodo_mes = ? AND quincena = ?`,
            [req.company_id, periodo_anio, periodo_mes, quincena]
        );

        const message = finalizados.length > 0
            ? `Periodo cerrado exitosamente (${finalizados.length} descuento(s) completaron su última cuota)`
            : 'Periodo cerrado exitosamente';

        res.json({ message, total: result.affectedRows, descuentos_finalizados: finalizados });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const eliminarPeriodo = async (req, res, pool) => {
    try {
        const { periodo_anio, periodo_mes, quincena } = req.body;
        if (!periodo_anio || !periodo_mes || !quincena) {
            return res.status(400).json({ message: 'periodo_anio, periodo_mes y quincena requeridos' });
        }

        const [pagadas] = await pool.query(
            `SELECT DISTINCT empleado_id FROM ${TABLE} 
             WHERE company_id = ? AND periodo_anio = ? AND periodo_mes = ? AND quincena = ? AND estado = 'pagada'`,
            [req.company_id, periodo_anio, periodo_mes, quincena]
        );

        if (pagadas.length > 0) {
            return res.status(400).json({ message: 'No se puede eliminar un período que contiene planillas pagadas. Se debe conservar el historial de pagos.' });
        }

        const [payrolls] = await pool.query(
            `SELECT id FROM ${TABLE} WHERE company_id = ? AND periodo_anio = ? AND periodo_mes = ? AND quincena = ?`,
            [req.company_id, periodo_anio, periodo_mes, quincena]
        );
        await releasePayrollCommissions(pool, req.company_id, payrolls.map(payroll => payroll.id));
        await releasePayrollBiometricCortes(pool, req.company_id, periodo_anio, periodo_mes, quincena);

        const [result] = await pool.query(
            `DELETE FROM ${TABLE} WHERE company_id = ? AND periodo_anio = ? AND periodo_mes = ? AND quincena = ?`,
            [req.company_id, periodo_anio, periodo_mes, quincena]
        );

        res.json({ message: `Período eliminado exitosamente`, total: result.affectedRows });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = { descontarCuotas, pagarPlanilla, cerrarPeriodo, eliminarPeriodo };
