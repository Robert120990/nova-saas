const pool = require('../server/src/config/db');

async function addColIfMissing(table, colName, colDef) {
    const [rows] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [table, colName]
    );
    if (rows.length === 0) {
        await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${colName}\` ${colDef}`);
        console.log(`✅ Columna ${table}.${colName} agregada.`);
    } else {
        console.log(`ℹ️ Columna ${table}.${colName} ya existe.`);
    }
}

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v642: Política de actualización por rol (roles.update_policy)...');

        await addColIfMissing(
            'roles',
            'update_policy',
            "VARCHAR(20) NOT NULL DEFAULT 'prompt' AFTER default_dashboard"
        );

        console.log('✅ Migración v642 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v642:', error);
        process.exit(1);
    }
}

runMigration();
