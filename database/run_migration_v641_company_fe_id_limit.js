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
        console.log('🚀 Ejecutando migración v641: Umbral configurable por empresa para identificación de cliente en Factura Electrónica (01)...');

        await addColIfMissing(
            'companies',
            'dte_fe_id_limit',
            'DECIMAL(12,2) NOT NULL DEFAULT 25000.00 AFTER dte_active'
        );

        console.log('✅ Migración v641 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v641:', error);
        process.exit(1);
    }
}

runMigration();
