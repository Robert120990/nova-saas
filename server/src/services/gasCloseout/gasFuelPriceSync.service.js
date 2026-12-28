const pool = require('../../config/db');

function round2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
}

function round3(val) {
    return Math.round((Number(val) || 0) * 1000) / 1000;
}

function round4(val) {
    return Math.round((Number(val) || 0) * 10000) / 10000;
}

function buildProductSummary(readings) {
    const map = new Map();
    for (const r of readings) {
        const key = String(r.product_id ?? r.codigo_producto ?? r.id);
        const oldPrice = round4(parseFloat(r.precio_anterior) || 0);
        const newPrice = round4(parseFloat(r.nuevo_precio) || 0);
        if (!map.has(key)) {
            map.set(key, {
                product_id: r.product_id,
                codigo_producto: r.codigo_producto || '',
                descripcion_producto: r.descripcion_producto || r.codigo_producto || 'Combustible',
                precio_anterior: oldPrice,
                nuevo_precio: newPrice,
                diferencia_precio: round4(newPrice - oldPrice),
                pistolas: 0,
                changed: oldPrice !== newPrice
            });
        }
        const entry = map.get(key);
        entry.pistolas += 1;
        if (oldPrice !== newPrice) {
            entry.changed = true;
        }
    }
    return Array.from(map.values());
}

/**
 * Computes the preview of fuel price synchronization for a gas station closeout
 * against the latest active branch prices in product_branch_prices.
 */
async function previewCloseoutFuelPrices({ closeoutId, companyId, fallbackBranchId = null }) {
    const [closeouts] = await pool.query(
        `SELECT id, branch_id, company_id, numero_turno, fecha_turno, seller_name, estado
         FROM gas_station_closeouts
         WHERE id = ? AND company_id = ?`,
        [closeoutId, companyId]
    );

    if (closeouts.length === 0) {
        const err = new Error('Cierre no encontrado');
        err.statusCode = 404;
        throw err;
    }

    const closeout = closeouts[0];
    const branchId = closeout.branch_id || fallbackBranchId || null;

    const [readings] = await pool.query(`
        SELECT r.id, r.nozzle_id, r.product_id, r.codigo_pistola, r.codigo_producto,
               r.descripcion_producto, r.lectura_actual, r.lectura_anterior, r.calibracion,
               r.precio AS precio_anterior,
               COALESCE(pbp.precio_unitario, 0) AS nuevo_precio
        FROM gas_station_closeout_readings r
        LEFT JOIN product_branch_prices pbp
               ON r.product_id = pbp.product_id AND pbp.branch_id = ?
        WHERE r.closeout_id = ?
        ORDER BY CAST(r.codigo_pistola AS UNSIGNED), r.codigo_pistola ASC
    `, [branchId, closeoutId]);

    if (readings.length === 0) {
        const err = new Error('No hay lecturas registradas para este turno');
        err.statusCode = 404;
        throw err;
    }

    const summaryByProduct = buildProductSummary(readings);
    let changedCount = 0;
    for (const r of readings) {
        if ((parseFloat(r.precio_anterior) || 0) !== (parseFloat(r.nuevo_precio) || 0)) {
            changedCount += 1;
        }
    }

    return {
        closeout,
        branchId,
        readings,
        summaryByProduct,
        changedCount
    };
}

/**
 * Applies the latest active branch fuel prices to all nozzle readings of an open/reopened closeout
 * and recalculates diferencia and monto for each reading.
 */
async function applyCloseoutFuelPrices({ closeoutId, companyId, fallbackBranchId = null, auditReq = null }) {
    const preview = await previewCloseoutFuelPrices({ closeoutId, companyId, fallbackBranchId });

    if (preview.closeout.estado === 'cerrado') {
        const err = new Error('No se pueden actualizar los precios de un turno cerrado');
        err.statusCode = 400;
        throw err;
    }

    const updatedReadings = [];
    for (const r of preview.readings) {
        const nuevoPrecio = parseFloat(r.nuevo_precio) || 0;
        const numActual = parseFloat(r.lectura_actual) || 0;
        const numAnt = parseFloat(r.lectura_anterior) || 0;
        const numCalib = parseFloat(r.calibracion) || 0;
        const diferencia = round3(numActual - numAnt - numCalib);
        const nuevoMonto = round2(diferencia * nuevoPrecio);

        await pool.query(`
            UPDATE gas_station_closeout_readings
            SET precio = ?, diferencia = ?, monto = ?
            WHERE id = ? AND closeout_id = ?
        `, [nuevoPrecio, diferencia, nuevoMonto, r.id, closeoutId]);

        updatedReadings.push({
            id: r.id,
            nozzle_id: r.nozzle_id,
            product_id: r.product_id,
            precio: nuevoPrecio,
            diferencia,
            monto: nuevoMonto
        });
    }

    if (auditReq && preview.closeout.estado === 'reabierto' && preview.changedCount > 0) {
        try {
            const { logCloseoutChange } = require('../../controllers/gasCloseout/gasCloseoutUtils');
            const cambios = preview.summaryByProduct.filter((p) => p.changed);
            await logCloseoutChange(
                auditReq,
                closeoutId,
                'precios',
                'update',
                `Precios de combustible sincronizados (${preview.changedCount} pistola(s))`,
                { cambios }
            );
        } catch (err) {
            console.error('Error registrando cambio de precios en bitácora:', err.message);
        }
    }

    return {
        closeout: preview.closeout,
        branchId: preview.branchId,
        changedCount: preview.changedCount,
        updatedReadings,
        summaryByProduct: preview.summaryByProduct
    };
}

module.exports = {
    previewCloseoutFuelPrices,
    applyCloseoutFuelPrices
};
