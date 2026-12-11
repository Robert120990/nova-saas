const pool = require('../server/src/config/db');

async function ensureColumn(tableName, columnName, alterSql) {
    const [cols] = await pool.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [tableName, columnName]
    );
    if (cols.length === 0) {
        await pool.query(alterSql);
        console.log(`✅ Columna ${tableName}.${columnName} agregada.`);
    } else {
        console.log(`ℹ️ Columna ${tableName}.${columnName} ya existe.`);
    }
}

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v646: Temas visuales en system_settings...');

        await ensureColumn(
            'system_settings',
            'theme_preset',
            "ALTER TABLE system_settings ADD COLUMN theme_preset VARCHAR(30) NOT NULL DEFAULT 'sipe' AFTER logo_url"
        );

        await ensureColumn(
            'system_settings',
            'theme_custom_json',
            'ALTER TABLE system_settings ADD COLUMN theme_custom_json JSON NULL AFTER theme_preset'
        );

        console.log('✅ Migración v646 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v646:', error);
        process.exit(1);
    }
}

runMigration();
