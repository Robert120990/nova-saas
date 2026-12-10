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

async function migrate() {
    console.log('--- Migration v334: Adding real consolidated batch costing & shrinkage impact columns ---');

    const columns = [
        ['raw_material_cost', 'raw_material_cost DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER quality_tests_cost'],
        ['shell_shrinkage_cost', 'shell_shrinkage_cost DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER raw_material_cost'],
        ['shell_shrinkage_lbs', 'shell_shrinkage_lbs DECIMAL(12, 2) NOT NULL DEFAULT 0.00 AFTER shell_shrinkage_cost'],
        ['gif_allocated_cost', 'gif_allocated_cost DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER shell_shrinkage_lbs'],
        ['extra_variable_cost', 'extra_variable_cost DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER gif_allocated_cost'],
        ['grand_total_cost', 'grand_total_cost DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER extra_variable_cost'],
        ['net_sellable_lbs', 'net_sellable_lbs DECIMAL(14, 2) NOT NULL DEFAULT 0.00 AFTER grand_total_cost'],
        ['cost_per_lb_base', 'cost_per_lb_base DECIMAL(12, 4) NOT NULL DEFAULT 0.0000 AFTER net_sellable_lbs'],
        ['shrinkage_impact_per_lb', 'shrinkage_impact_per_lb DECIMAL(12, 4) NOT NULL DEFAULT 0.0000 AFTER cost_per_lb_base'],
        ['real_cost_per_lb', 'real_cost_per_lb DECIMAL(12, 4) NOT NULL DEFAULT 0.0000 AFTER shrinkage_impact_per_lb'],
        ['last_recalculated_at', 'last_recalculated_at DATETIME NULL DEFAULT NULL AFTER real_cost_per_lb']
    ];

    for (const [col, def] of columns) {
        await ensureColumn('egg_industrial_costs', col, def);
    }

    // Deduplicar filas históricas por (company_id, batch_id) conservando la más reciente antes de crear índice único
    await pool.query(`
        DELETE ic1 FROM egg_industrial_costs ic1
        INNER JOIN egg_industrial_costs ic2
            ON ic1.company_id = ic2.company_id
           AND ic1.batch_id = ic2.batch_id
           AND ic1.id < ic2.id
    `);

    const [idxs] = await pool.query(
        "SHOW INDEX FROM egg_industrial_costs WHERE Key_name = 'uq_egg_ind_costs_company_batch'"
    );
    if (idxs.length === 0) {
        await pool.query(
            'ALTER TABLE egg_industrial_costs ADD UNIQUE KEY uq_egg_ind_costs_company_batch (company_id, batch_id)'
        );
        console.log('✅ Índice único uq_egg_ind_costs_company_batch creado.');
    }

    console.log('✅ Migración v334 finalizada.');
}

module.exports = migrate;
