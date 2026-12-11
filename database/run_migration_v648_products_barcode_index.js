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
        console.log('🚀 Ejecutando migración v648: Índice compuesto en products (company_id, codigo_barra)...');

        await ensureIndex(
            'products',
            'idx_products_company_codigo_barra',
            'ALTER TABLE products ADD INDEX idx_products_company_codigo_barra (company_id, codigo_barra)'
        );

        console.log('✅ Migración v648 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v648:', error);
        process.exit(1);
    }
}

runMigration();
