const pool = require('../server/src/config/db');

async function runMigration() {
    try {
        console.log('Ejecutando migración v657: Tabla gas_station_closeout_price_sync_requests...');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS gas_station_closeout_price_sync_requests (
                id INT NOT NULL AUTO_INCREMENT,
                company_id INT NOT NULL,
                branch_id INT NULL,
                closeout_id INT NOT NULL,
                requested_by INT NOT NULL,
                requested_by_name VARCHAR(255) NOT NULL,
                reason VARCHAR(500) DEFAULT NULL,
                price_snapshot JSON DEFAULT NULL,
                status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
                resolved_by VARCHAR(255) DEFAULT NULL,
                resolved_chat_id BIGINT DEFAULT NULL,
                resolved_at DATETIME DEFAULT NULL,
                created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_price_sync_closeout_status (closeout_id, status),
                KEY idx_price_sync_company_branch (company_id, branch_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
        `);

        const [verify] = await pool.query('SHOW CREATE TABLE gas_station_closeout_price_sync_requests');
        console.log(verify[0]?.['Create Table'] || 'OK');
        console.log('Migración v657 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('Error en migración v657:', error);
        process.exit(1);
    }
}

runMigration();
