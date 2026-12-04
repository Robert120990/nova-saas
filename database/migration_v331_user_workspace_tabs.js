const pool = require('../server/src/config/db');

async function migrate() {
    console.log('--- Migration v331: User Workspace Tabs preference (enable_workspace_tabs) ---');

    const [cols] = await pool.query(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'users'
           AND COLUMN_NAME = 'enable_workspace_tabs'`
    );

    if (cols.length === 0) {
        const [concurrentCol] = await pool.query(
            `SELECT COLUMN_NAME
             FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'users'
               AND COLUMN_NAME = 'allow_concurrent_sessions'`
        );

        const afterClause = concurrentCol.length > 0 ? 'AFTER allow_concurrent_sessions' : '';
        await pool.query(
            `ALTER TABLE users
             ADD COLUMN enable_workspace_tabs TINYINT(1) NOT NULL DEFAULT 0 ${afterClause}`
        );
        console.log('✅ Columna enable_workspace_tabs agregada a la tabla users.');
    } else {
        console.log('ℹ️ La columna enable_workspace_tabs ya existe en la tabla users.');
    }
}

module.exports = migrate;
