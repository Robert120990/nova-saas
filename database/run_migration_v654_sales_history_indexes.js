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
        console.log('🚀 Ejecutando migración v654: Índices compuestos para optimizar Historial de Ventas...');

        await ensureIndex(
            'sales_headers',
            'idx_sales_company_fecha_hora_id',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_company_fecha_hora_id (company_id, fecha_emision, hora_emision, id)'
        );

        await ensureIndex(
            'sales_headers',
            'idx_sales_company_branch_fecha_hora_id',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_company_branch_fecha_hora_id (company_id, branch_id, fecha_emision, hora_emision, id)'
        );

        await ensureIndex(
            'sales_headers',
            'idx_sales_company_tipo_doc_fecha',
            'ALTER TABLE sales_headers ADD INDEX idx_sales_company_tipo_doc_fecha (company_id, tipo_documento, fecha_emision, hora_emision, id)'
        );

        console.log('✅ Migración v654 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v654:', error);
        process.exit(1);
    }
}

runMigration();
