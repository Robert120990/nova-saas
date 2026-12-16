const path = require('path');
const pool = require(path.resolve(__dirname, '../server/src/config/db'));

async function columnExists(table, column) {
    const [rows] = await pool.query(
        `SELECT COUNT(*) AS cnt
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [table, column]
    );
    return Number(rows[0]?.cnt || 0) > 0;
}

async function indexColumns(table, indexName) {
    const [rows] = await pool.query(
        `SELECT COLUMN_NAME
         FROM information_schema.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?
         ORDER BY SEQ_IN_INDEX ASC`,
        [table, indexName]
    );
    return rows.map(r => r.COLUMN_NAME);
}

async function runMigration() {
    console.log('[v652] Iniciando migración de Sandbox DTE (credenciales, correlativos y contingencias)...');

    const companyCols = [
        ['sandbox_use_prod_api_password', "TINYINT(1) NOT NULL DEFAULT 1 AFTER api_password"],
        ['api_password_test', "VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_api_password"],
        ['sandbox_use_prod_cert_password', "TINYINT(1) NOT NULL DEFAULT 1 AFTER certificate_password"],
        ['certificate_password_test', "VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_cert_password"],
        ['sandbox_use_prod_crt', "TINYINT(1) NOT NULL DEFAULT 0 AFTER certificate_crt_path"],
        ['certificate_crt_test_path', "VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_crt"]
    ];

    for (const [col, def] of companyCols) {
        if (!(await columnExists('companies', col))) {
            await pool.query(`ALTER TABLE companies ADD COLUMN ${col} ${def}`);
            console.log(`[v652] + companies.${col}`);
        } else {
            console.log(`[v652] = companies.${col} ya existe`);
        }
    }

    if (!(await columnExists('dte_correlativos', 'ambiente'))) {
        await pool.query("ALTER TABLE dte_correlativos ADD COLUMN ambiente VARCHAR(2) NOT NULL DEFAULT '01' AFTER year");
        console.log('[v652] + dte_correlativos.ambiente');
    } else {
        console.log('[v652] = dte_correlativos.ambiente ya existe');
    }

    const corrIdxCols = await indexColumns('dte_correlativos', 'uk_dte_correlativo');
    if (!corrIdxCols.includes('ambiente')) {
        if (corrIdxCols.length > 0) {
            await pool.query('ALTER TABLE dte_correlativos DROP INDEX uk_dte_correlativo');
        }
        await pool.query(
            'ALTER TABLE dte_correlativos ADD UNIQUE KEY uk_dte_correlativo (company_id, branch_id, tipo_dte, year, ambiente)'
        );
        console.log('[v652] ~ uk_dte_correlativo actualizado con columna ambiente');
    } else {
        console.log('[v652] = uk_dte_correlativo ya incluye ambiente');
    }

    if (!(await columnExists('dte_contingencies', 'ambiente'))) {
        await pool.query('ALTER TABLE dte_contingencies ADD COLUMN ambiente VARCHAR(2) NULL DEFAULT NULL AFTER estado');
        console.log('[v652] + dte_contingencies.ambiente');
    } else {
        console.log('[v652] = dte_contingencies.ambiente ya existe');
    }

    const dtesIdxCols = await indexColumns('dtes', 'idx_dtes_company_numero_control');
    if (dtesIdxCols.length > 0 && !dtesIdxCols.includes('ambiente')) {
        await pool.query('ALTER TABLE dtes DROP INDEX idx_dtes_company_numero_control');
        await pool.query(
            'ALTER TABLE dtes ADD UNIQUE KEY idx_dtes_company_numero_control (company_id, numero_control, ambiente)'
        );
        console.log('[v652] ~ dtes.idx_dtes_company_numero_control actualizado con columna ambiente');
    } else if (dtesIdxCols.length > 0) {
        console.log('[v652] = dtes.idx_dtes_company_numero_control ya incluye ambiente');
    }

    console.log('[v652] Migración completada exitosamente.');
    process.exit(0);
}

runMigration().catch((err) => {
    console.error('[v652] Error en migración:', err);
    process.exit(1);
});
