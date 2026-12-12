const pool = require('../server/src/config/db');

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v651: es_permanente en rh_empleado_descuentos...');

        const [cols] = await pool.query(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'rh_empleado_descuentos'
               AND COLUMN_NAME = 'es_permanente'`
        );

        if (cols.length === 0) {
            await pool.query(
                `ALTER TABLE rh_empleado_descuentos
                 ADD COLUMN es_permanente TINYINT(1) NOT NULL DEFAULT 0 AFTER numero_credito`
            );
            console.log('✅ Columna es_permanente agregada a rh_empleado_descuentos.');
        } else {
            console.log('ℹ️ La columna es_permanente ya existe en rh_empleado_descuentos.');
        }

        process.exit(0);
    } catch (error) {
        console.error('❌ Error ejecutando migración v651:', error.message);
        process.exit(1);
    }
}

runMigration();
