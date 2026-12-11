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
        console.log('🚀 Ejecutando migración v644: Insumos por lote + Unidades exactas en bajas/ventas de huevo en cáscara...');

        await pool.query(`
            CREATE TABLE IF NOT EXISTS egg_batch_supplies (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                batch_id INT NOT NULL,
                supply_id INT NULL,
                supply_code VARCHAR(50) NULL,
                supply_name VARCHAR(180) NOT NULL,
                category ENUM('empaque','quimico_cip','aditivo','suministro') NOT NULL DEFAULT 'aditivo',
                unit VARCHAR(30) NOT NULL DEFAULT 'lb',
                quantity DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
                deducted_quantity DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
                unit_cost DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
                total_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                include_in_cost TINYINT(1) NOT NULL DEFAULT 1,
                movement_id INT NULL,
                notes TEXT NULL,
                created_by INT NULL,
                created_by_name VARCHAR(150) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                KEY idx_ebs_company_batch (company_id, batch_id),
                KEY idx_ebs_supply (company_id, supply_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('✅ Tabla egg_batch_supplies verificada/creada.');

        await ensureColumn(
            'egg_industrial_costs',
            'supplies_cost',
            'ALTER TABLE egg_industrial_costs ADD COLUMN supplies_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER chemicals_cip_cost'
        );

        await ensureColumn(
            'egg_raw_material_writeoffs',
            'units_count',
            'ALTER TABLE egg_raw_material_writeoffs ADD COLUMN units_count INT NOT NULL DEFAULT 0 AFTER cartons_count'
        );

        await ensureColumn(
            'egg_raw_material_writeoffs',
            'sale_unit_mode',
            'ALTER TABLE egg_raw_material_writeoffs ADD COLUMN sale_unit_mode VARCHAR(30) NULL DEFAULT NULL AFTER units_count'
        );

        console.log('✅ Migración v644 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v644:', error);
        process.exit(1);
    }
}

runMigration();
