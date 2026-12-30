const pool = require('../server/src/config/db');

function parseComplementariaKey(obs) {
    if (!obs) return null;
    const match = String(obs).match(/^Complementaria turno (.+?) #(\d+)/);
    if (!match) return null;
    const rawDate = match[1].trim();
    const turnoNum = parseInt(match[2], 10);
    if (!turnoNum) return null;

    let dateStr = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        dateStr = rawDate;
    } else {
        const parsed = new Date(rawDate);
        if (!isNaN(parsed.getTime())) {
            const yyyy = parsed.getFullYear();
            const mm = String(parsed.getMonth() + 1).padStart(2, '0');
            const dd = String(parsed.getDate()).padStart(2, '0');
            dateStr = `${yyyy}-${mm}-${dd}`;
        }
    }
    if (!dateStr) return null;
    return { dateStr, turnoNum };
}

async function runMigration() {
    try {
        console.log('Ejecutando migración v662: Vinculación directa de complementarias en sales_headers...');

        const [cols] = await pool.query(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'sales_headers'
              AND COLUMN_NAME = 'gas_station_closeout_id'
        `);

        if (cols.length === 0) {
            await pool.query(`
                ALTER TABLE sales_headers
                ADD COLUMN gas_station_closeout_id INT NULL AFTER shift_id
            `);
            console.log('Columna sales_headers.gas_station_closeout_id agregada.');
        } else {
            console.log('Columna sales_headers.gas_station_closeout_id ya existe.');
        }

        const [idxs] = await pool.query(`
            SELECT INDEX_NAME
            FROM INFORMATION_SCHEMA.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'sales_headers'
              AND INDEX_NAME = 'idx_sales_headers_closeout_id'
        `);

        if (idxs.length === 0) {
            await pool.query(`
                ALTER TABLE sales_headers
                ADD INDEX idx_sales_headers_closeout_id (gas_station_closeout_id)
            `);
            console.log('Índice idx_sales_headers_closeout_id creado.');
        }

        const [closeouts] = await pool.query(`
            SELECT id, company_id, branch_id, DATE_FORMAT(fecha_turno, '%Y-%m-%d') AS fecha_str, CAST(numero_turno AS UNSIGNED) AS turno_num
            FROM gas_station_closeouts
        `);

        const closeoutMap = new Map();
        for (const c of closeouts) {
            const key = `${c.company_id}:${c.branch_id || 0}:${c.fecha_str}:${c.turno_num}`;
            closeoutMap.set(key, c.id);
        }

        const [compSales] = await pool.query(`
            SELECT id, company_id, branch_id, observaciones
            FROM sales_headers
            WHERE observaciones LIKE 'Complementaria turno%'
              AND gas_station_closeout_id IS NULL
        `);

        let updated = 0;
        let unmatched = 0;
        const batchUpdates = new Map();

        for (const s of compSales) {
            const parsed = parseComplementariaKey(s.observaciones);
            if (!parsed) {
                unmatched++;
                continue;
            }
            const key = `${s.company_id}:${s.branch_id || 0}:${parsed.dateStr}:${parsed.turnoNum}`;
            const closeoutId = closeoutMap.get(key);
            if (!closeoutId) {
                unmatched++;
                continue;
            }
            if (!batchUpdates.has(closeoutId)) batchUpdates.set(closeoutId, []);
            batchUpdates.get(closeoutId).push(s.id);
        }

        for (const [closeoutId, saleIds] of batchUpdates.entries()) {
            await pool.query(
                `UPDATE sales_headers SET gas_station_closeout_id = ? WHERE id IN (?)`,
                [closeoutId, saleIds]
            );
            updated += saleIds.length;
        }

        console.log(`Backfill completado: ${updated} ventas vinculadas, ${unmatched} sin coincidencia.`);
        console.log('Migración v662 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('Error en migración v662:', error);
        process.exit(1);
    }
}

runMigration();
