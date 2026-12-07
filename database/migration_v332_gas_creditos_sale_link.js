const pool = require('../server/src/config/db');

/**
 * Migration v332: Adds sale_id linking columns, indexes, and foreign key
 * to gas_station_closeout_creditos so closeout credit vouchers can link to
 * consolidated credit DTE sales without double-counting in CxC.
 */
async function migrate() {
    console.log('--- Migration v332: Link gas_station_closeout_creditos to sales_headers (sale_id) ---');

    const [cols] = await pool.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'`
    );
    const existingCols = new Set(cols.map(c => c.COLUMN_NAME));

    if (!existingCols.has('sale_id')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD COLUMN sale_id INT NULL AFTER closeout_id`
        );
        console.log('[v332] Added column sale_id');
    }
    if (!existingCols.has('linked_at')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD COLUMN linked_at DATETIME NULL AFTER sale_id`
        );
        console.log('[v332] Added column linked_at');
    }
    if (!existingCols.has('linked_by')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD COLUMN linked_by VARCHAR(32) NULL AFTER linked_at`
        );
        console.log('[v332] Added column linked_by');
    }
    if (!existingCols.has('linked_rule')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD COLUMN linked_rule VARCHAR(40) NULL AFTER linked_by`
        );
        console.log('[v332] Added column linked_rule');
    }

    const [indexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'`
    );
    const existingIndexes = new Set(indexes.map(i => i.INDEX_NAME));

    if (!existingIndexes.has('idx_gcc_sale_id')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD INDEX idx_gcc_sale_id (sale_id)`
        );
        console.log('[v332] Added index idx_gcc_sale_id');
    }

    if (!existingIndexes.has('idx_gcc_cliente_sale')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD INDEX idx_gcc_cliente_sale (cliente_id, sale_id)`
        );
        console.log('[v332] Added index idx_gcc_cliente_sale');
    }

    const [fks] = await pool.query(
        `SELECT CONSTRAINT_NAME
         FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'gas_station_closeout_creditos'
           AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
    );
    const existingFks = new Set(fks.map(f => f.CONSTRAINT_NAME));

    if (!existingFks.has('fk_gcc_sale_id')) {
        await pool.query(
            `ALTER TABLE gas_station_closeout_creditos
             ADD CONSTRAINT fk_gcc_sale_id FOREIGN KEY (sale_id) REFERENCES sales_headers(id) ON DELETE SET NULL`
        );
        console.log('[v332] Added foreign key fk_gcc_sale_id');
    }

    console.log('--- Migration v332 completed ---');
}

module.exports = migrate;
