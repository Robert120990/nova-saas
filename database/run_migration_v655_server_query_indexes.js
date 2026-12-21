const pool = require('../server/src/config/db');

async function ensureIndex(tableName, indexName, alterSql) {
    const [indexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
        [tableName, indexName]
    );
    if (indexes.length === 0) {
        await pool.query(alterSql);
        console.log(`✅ Índice ${tableName}.${indexName} creado.`);
    } else {
        console.log(`ℹ️ Índice ${tableName}.${indexName} ya existe.`);
    }
}

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v655: Índices compuestos para optimización global de consultas...');

        await ensureIndex(
            'sales_headers',
            'idx_sales_headers_pos_id',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_headers_pos_id (pos_id)'
        );

        await ensureIndex(
            'sales_headers',
            'idx_sales_company_branch_obs',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_company_branch_obs (company_id, branch_id, observaciones(80))'
        );

        await ensureIndex(
            'pos_shifts',
            'idx_pos_shifts_company_status_start',
            'ALTER TABLE pos_shifts ADD INDEX idx_pos_shifts_company_status_start (company_id, status, start_time)'
        );

        await ensureIndex(
            'gas_station_closeouts',
            'idx_gas_closeouts_company_created',
            'ALTER TABLE gas_station_closeouts ADD INDEX idx_gas_closeouts_company_created (company_id, created_at, id)'
        );

        await ensureIndex(
            'gas_station_closeouts',
            'idx_gas_closeouts_company_branch_created',
            'ALTER TABLE gas_station_closeouts ADD INDEX idx_gas_closeouts_company_branch_created (company_id, branch_id, created_at, id)'
        );

        await ensureIndex(
            'dte_contingencies',
            'idx_dte_contingencies_company_id',
            'ALTER TABLE dte_contingencies ADD INDEX idx_dte_contingencies_company_id (company_id, id)'
        );

        await ensureIndex(
            'dte_contingency_documents',
            'idx_cdoc_contingency_estado',
            'ALTER TABLE dte_contingency_documents ADD INDEX idx_cdoc_contingency_estado (contingency_id, estado_envio)'
        );

        await ensureIndex(
            'customer_fleets',
            'idx_customer_fleets_company_customer_activo',
            'ALTER TABLE customer_fleets ADD INDEX idx_customer_fleets_company_customer_activo (company_id, customer_id, activo)'
        );

        console.log('✅ Migración v655 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v655:', error);
        process.exit(1);
    }
}

runMigration();
