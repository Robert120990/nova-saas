/**
 * FIFO Utility Functions for Gas Station Operations
 * Handles FIFO deduction and restoration for Advances and Trupput.
 */

function hasBranchFilter(branchId) {
    return branchId !== null && branchId !== undefined && branchId !== '';
}

function roundAmount(val, factor = 100) {
    return Math.round((Number(val) || 0) * factor) / factor;
}

/**
 * Deducts amount from available client advances using FIFO (oldest first).
 * @param {import('mysql2/promise').Pool|import('mysql2/promise').PoolConnection} db
 * @param {number} companyId
 * @param {number} clienteId
 * @param {number|string} monto
 * @param {number|string|null} [branchId=null]
 */
async function deductAdvanceByFIFO(db, companyId, clienteId, monto, branchId = null) {
    const branchClause = hasBranchFilter(branchId) ? ' AND (branch_id = ? OR branch_id IS NULL)' : '';
    const params = hasBranchFilter(branchId) ? [companyId, clienteId, branchId] : [companyId, clienteId];
    const [advances] = await db.query(
        `SELECT id, monto_disponible FROM gas_station_advances WHERE company_id = ? AND cliente_id = ? AND monto_disponible > 0${branchClause} ORDER BY fecha ASC, id ASC FOR UPDATE`,
        params
    );
    let remaining = roundAmount(parseFloat(monto), 100);
    for (const adv of advances) {
        if (remaining <= 0) break;
        const deduct = roundAmount(Math.min(remaining, parseFloat(adv.monto_disponible)), 100);
        if (deduct <= 0) continue;
        await db.query(
            `UPDATE gas_station_advances SET monto_disponible = ROUND(monto_disponible - ?, 2) WHERE id = ?`,
            [deduct, adv.id]
        );
        remaining = roundAmount(remaining - deduct, 100);
    }
}

/**
 * Restores amount to client advances using reverse FIFO (newest first).
 * @param {import('mysql2/promise').Pool|import('mysql2/promise').PoolConnection} db
 * @param {number} companyId
 * @param {number} clienteId
 * @param {number|string} monto
 * @param {number|string|null} [branchId=null]
 */
async function restoreAdvanceByFIFO(db, companyId, clienteId, monto, branchId = null) {
    const branchClause = hasBranchFilter(branchId) ? ' AND (branch_id = ? OR branch_id IS NULL)' : '';
    const params = hasBranchFilter(branchId) ? [companyId, clienteId, branchId] : [companyId, clienteId];
    const [advances] = await db.query(
        `SELECT id, monto, monto_disponible FROM gas_station_advances WHERE company_id = ? AND cliente_id = ? AND monto > monto_disponible${branchClause} ORDER BY fecha DESC, id DESC FOR UPDATE`,
        params
    );
    let remaining = roundAmount(parseFloat(monto), 100);
    for (const adv of advances) {
        if (remaining <= 0) break;
        const restore = roundAmount(Math.min(remaining, parseFloat(adv.monto) - parseFloat(adv.monto_disponible)), 100);
        if (restore <= 0) continue;
        await db.query(
            `UPDATE gas_station_advances SET monto_disponible = ROUND(monto_disponible + ?, 2) WHERE id = ?`,
            [restore, adv.id]
        );
        remaining = roundAmount(remaining - restore, 100);
    }
}

/**
 * Deducts gallons from available client Trupput deposits using FIFO (oldest first).
 * @param {import('mysql2/promise').Pool|import('mysql2/promise').PoolConnection} db
 * @param {number} companyId
 * @param {number} clienteId
 * @param {number|string} galones
 * @param {number|string|null} [branchId=null]
 */
async function deductTrupputByFIFO(db, companyId, clienteId, galones, branchId = null) {
    const branchClause = hasBranchFilter(branchId) ? ' AND (branch_id = ? OR branch_id IS NULL)' : '';
    const params = hasBranchFilter(branchId) ? [companyId, clienteId, branchId] : [companyId, clienteId];
    const [trupput] = await db.query(
        `SELECT id, galones_disponibles FROM gas_station_trupput WHERE company_id = ? AND cliente_id = ? AND galones_disponibles > 0${branchClause} ORDER BY fecha ASC, id ASC FOR UPDATE`,
        params
    );
    let remaining = roundAmount(parseFloat(galones), 100000);
    for (const t of trupput) {
        if (remaining <= 0) break;
        const deduct = roundAmount(Math.min(remaining, parseFloat(t.galones_disponibles)), 100000);
        if (deduct <= 0) continue;
        await db.query(
            `UPDATE gas_station_trupput SET galones_disponibles = ROUND(galones_disponibles - ?, 5) WHERE id = ?`,
            [deduct, t.id]
        );
        remaining = roundAmount(remaining - deduct, 100000);
    }
}

/**
 * Restores gallons to client Trupput deposits using reverse FIFO (newest first).
 * @param {import('mysql2/promise').Pool|import('mysql2/promise').PoolConnection} db
 * @param {number} companyId
 * @param {number} clienteId
 * @param {number|string} galones
 * @param {number|string|null} [branchId=null]
 */
async function restoreTrupputByFIFO(db, companyId, clienteId, galones, branchId = null) {
    const branchClause = hasBranchFilter(branchId) ? ' AND (branch_id = ? OR branch_id IS NULL)' : '';
    const params = hasBranchFilter(branchId) ? [companyId, clienteId, branchId] : [companyId, clienteId];
    const [trupput] = await db.query(
        `SELECT id, galones, galones_disponibles FROM gas_station_trupput WHERE company_id = ? AND cliente_id = ? AND galones > galones_disponibles${branchClause} ORDER BY fecha DESC, id DESC FOR UPDATE`,
        params
    );
    let remaining = roundAmount(parseFloat(galones), 100000);
    for (const t of trupput) {
        if (remaining <= 0) break;
        const restore = roundAmount(Math.min(remaining, parseFloat(t.galones) - parseFloat(t.galones_disponibles)), 100000);
        if (restore <= 0) continue;
        await db.query(
            `UPDATE gas_station_trupput SET galones_disponibles = ROUND(galones_disponibles + ?, 5) WHERE id = ?`,
            [restore, t.id]
        );
        remaining = roundAmount(remaining - restore, 100000);
    }
}

module.exports = {
    deductAdvanceByFIFO,
    restoreAdvanceByFIFO,
    deductTrupputByFIFO,
    restoreTrupputByFIFO
};
