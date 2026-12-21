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
        console.log('🚀 Ejecutando migración v656: Índices para Dashboard General y Estadísticas DTE...');

        await ensureIndex(
            'sales_headers',
            'idx_sales_company_created_at',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_company_created_at (company_id, created_at, id)'
        );

        await ensureIndex(
            'dtes',
            'idx_dtes_company_status_venta',
            'ALTER TABLE dtes ADD INDEX idx_dtes_company_status_venta (company_id, status, venta_id)'
        );

        console.log('✅ Migración v656 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v656:', error);
        process.exit(1);
    }
}

runMigration();
