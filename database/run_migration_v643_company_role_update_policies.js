const pool = require('../server/src/config/db');

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v643: Políticas de actualización por empresa y rol (company_role_update_policies)...');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS company_role_update_policies (
                company_id INT NOT NULL,
                role_id INT NOT NULL,
                update_policy VARCHAR(20) NOT NULL DEFAULT 'prompt',
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (company_id, role_id),
                KEY idx_crup_role_id (role_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);

        console.log('✅ Tabla company_role_update_policies verificada/creada.');
        console.log('✅ Migración v643 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v643:', error);
        process.exit(1);
    }
}

runMigration();
