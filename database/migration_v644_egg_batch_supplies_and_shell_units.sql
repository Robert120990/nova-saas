-- Migración v644: Insumos por lote de producción + Unidades exactas (huevos) en baja/venta de tarimas de huevo en cáscara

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Agregar columna supplies_cost a egg_industrial_costs (el runner JS verifica existencia previa)
-- ALTER TABLE egg_industrial_costs ADD COLUMN supplies_cost DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER chemicals_cip_cost;

-- Agregar columnas units_count y sale_unit_mode a egg_raw_material_writeoffs (el runner JS verifica existencia previa)
-- ALTER TABLE egg_raw_material_writeoffs ADD COLUMN units_count INT NOT NULL DEFAULT 0 AFTER cartons_count;
-- ALTER TABLE egg_raw_material_writeoffs ADD COLUMN sale_unit_mode VARCHAR(30) NULL DEFAULT NULL AFTER units_count;
