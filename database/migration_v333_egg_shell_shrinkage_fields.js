const pool = require('../server/src/config/db');

async function ensureColumn(table, column, definitionSql) {
    const [cols] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
    if (cols.length === 0) {
        await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definitionSql}`);
        console.log(`✅ Columna '${column}' agregada a ${table}.`);
    } else {
        console.log(`ℹ️ Columna '${column}' ya existe en ${table}.`);
    }
}

async function ensureIndex(table, indexName, indexSql) {
    const [idxs] = await pool.query(`SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`, [indexName]);
    if (idxs.length === 0) {
        await pool.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` ${indexSql}`);
        console.log(`✅ Índice '${indexName}' creado en ${table}.`);
    } else {
        console.log(`ℹ️ Índice '${indexName}' ya existe en ${table}.`);
    }
}

async function migrate() {
    console.log('--- Migration v333: Adding shell egg shrinkage fields (subtype, cartons, cost, container, evidence) ---');

    await ensureColumn(
        'egg_raw_material_writeoffs',
        'waste_subtype',
        'waste_subtype VARCHAR(60) NULL AFTER reason_type'
    );
    await ensureColumn(
        'egg_raw_material_writeoffs',
        'cartons_count',
        'cartons_count INT NOT NULL DEFAULT 0 AFTER boxes_count'
    );
    await ensureColumn(
        'egg_raw_material_writeoffs',
        'unit_cost_per_lb',
        'unit_cost_per_lb DECIMAL(12, 4) NOT NULL DEFAULT 0.0000 AFTER quantity_lbs'
    );
    await ensureColumn(
        'egg_raw_material_writeoffs',
        'estimated_cost_usd',
        'estimated_cost_usd DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER unit_cost_per_lb'
    );
    await ensureColumn(
        'egg_raw_material_writeoffs',
        'container_location',
        'container_location VARCHAR(100) NULL AFTER notes'
    );
    await ensureColumn(
        'egg_raw_material_writeoffs',
        'evidence_url',
        'evidence_url VARCHAR(500) NULL AFTER container_location'
    );

    await ensureIndex(
        'egg_raw_material_writeoffs',
        'idx_writeoffs_company_reason_status',
        '(company_id, reason_type, status, created_at)'
    );

    console.log('✅ Migración v333 finalizada.');
}

module.exports = migrate;
