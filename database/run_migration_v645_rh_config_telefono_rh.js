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
        console.log('🚀 Ejecutando migración v645: Agregar telefono_rh a rh_config...');

        await ensureColumn(
            'rh_config',
            'telefono_rh',
            'ALTER TABLE rh_config ADD COLUMN telefono_rh VARCHAR(50) NULL AFTER responsable_nombre'
        );

        console.log('✅ Migración v645 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v645:', error);
        process.exit(1);
    }
}

runMigration();
