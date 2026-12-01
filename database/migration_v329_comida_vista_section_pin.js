const pool = require('../server/src/config/db');

async function migrate() {
    console.log('--- Migration v329: Comida a la Vista (is_pinned en secciones) ---');

    const [cols] = await pool.query(`
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'pos_comida_vista_sections'
          AND COLUMN_NAME = 'is_pinned'
    `);

    if (cols.length === 0) {
        await pool.query(`
            ALTER TABLE pos_comida_vista_sections
            ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0 AFTER is_active
        `);
        console.log('✅ Columna is_pinned agregada a pos_comida_vista_sections.');
    } else {
        console.log('ℹ️ Columna is_pinned ya existe en pos_comida_vista_sections.');
    }

    const [indexes] = await pool.query(`
        SELECT INDEX_NAME
        FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'pos_comida_vista_sections'
          AND INDEX_NAME = 'idx_cv_sec_pinned'
    `);

    if (indexes.length === 0) {
        await pool.query(`
            ALTER TABLE pos_comida_vista_sections
            ADD INDEX idx_cv_sec_pinned (company_id, is_pinned, sort_order)
        `);
        console.log('✅ Índice idx_cv_sec_pinned creado.');
    } else {
        console.log('ℹ️ Índice idx_cv_sec_pinned ya existe.');
    }

    console.log('✅ Migration v329 completada.');
}

module.exports = migrate;
