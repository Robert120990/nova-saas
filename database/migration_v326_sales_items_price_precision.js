const pool = require('../server/src/config/db');

async function migrate() {
    console.log('--- Migration v326: Extend sales_items.precio_unitario to DECIMAL(16,6) ---');

    const [cols] = await pool.query("SHOW COLUMNS FROM sales_items LIKE 'precio_unitario'");
    if (cols.length > 0) {
        const colType = String(cols[0].Type || '').toLowerCase();
        if (colType.includes('(16,6)') || colType.includes('(18,6)') || colType.includes('(18,8)')) {
            console.log(`ℹ️ sales_items.precio_unitario ya tiene tipo ${cols[0].Type}.`);
        } else {
            await pool.query('ALTER TABLE sales_items MODIFY COLUMN precio_unitario DECIMAL(16,6) NOT NULL');
            console.log(`✅ sales_items.precio_unitario actualizado de ${cols[0].Type} a decimal(16,6).`);
        }
    }

    console.log('✅ Migration v326 completada.');
}

module.exports = migrate;
