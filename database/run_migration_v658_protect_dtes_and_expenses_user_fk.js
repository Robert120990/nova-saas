const pool = require('../server/src/config/db');

const FK_TARGETS = [
    {
        table: 'dtes',
        column: 'usuario_id',
        oldConstraint: 'dtes_ibfk_3',
        newConstraint: 'fk_dtes_usuario_restrict',
        refTable: 'users',
        refColumn: 'id'
    },
    {
        table: 'expense_headers',
        column: 'usuario_id',
        oldConstraint: 'expense_headers_ibfk_4',
        newConstraint: 'fk_expense_headers_usuario_restrict',
        refTable: 'users',
        refColumn: 'id'
    }
];

async function getFkDeleteRule(tableName, columnName) {
    const [rows] = await pool.query(
        `SELECT rc.CONSTRAINT_NAME, rc.DELETE_RULE
         FROM information_schema.REFERENTIAL_CONSTRAINTS rc
         JOIN information_schema.KEY_COLUMN_USAGE kcu
           ON rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
          AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
          AND rc.TABLE_NAME = kcu.TABLE_NAME
         WHERE rc.CONSTRAINT_SCHEMA = DATABASE()
           AND rc.TABLE_NAME = ?
           AND kcu.COLUMN_NAME = ?
           AND rc.REFERENCED_TABLE_NAME = 'users'
         LIMIT 1`,
        [tableName, columnName]
    );
    return rows[0] || null;
}

async function runMigration() {
    const conn = await pool.getConnection();
    try {
        console.log('Ejecutando migración v658: Cambiar FKs de usuario_id a ON DELETE RESTRICT en dtes y expense_headers (INPLACE, sin bloqueo)...');

        for (const fk of FK_TARGETS) {
            const [orphans] = await conn.query(
                `SELECT COUNT(*) AS cnt FROM \`${fk.table}\` t
                 LEFT JOIN \`${fk.refTable}\` r ON r.\`${fk.refColumn}\` = t.\`${fk.column}\`
                 WHERE t.\`${fk.column}\` IS NOT NULL AND r.\`${fk.refColumn}\` IS NULL`
            );
            if (Number(orphans[0]?.cnt || 0) > 0) {
                throw new Error(`Se encontraron ${orphans[0].cnt} fila(s) huérfana(s) en ${fk.table}.${fk.column}. Abortando antes de crear FK.`);
            }

            const [rows] = await conn.query(
                `SELECT rc.CONSTRAINT_NAME, rc.DELETE_RULE
                 FROM information_schema.REFERENTIAL_CONSTRAINTS rc
                 JOIN information_schema.KEY_COLUMN_USAGE kcu
                   ON rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
                  AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                  AND rc.TABLE_NAME = kcu.TABLE_NAME
                 WHERE rc.CONSTRAINT_SCHEMA = DATABASE()
                   AND rc.TABLE_NAME = ?
                   AND kcu.COLUMN_NAME = ?
                   AND rc.REFERENCED_TABLE_NAME = 'users'
                 LIMIT 1`,
                [fk.table, fk.column]
            );
            const current = rows[0] || null;
            if (current && (current.DELETE_RULE === 'RESTRICT' || current.DELETE_RULE === 'NO ACTION')) {
                console.log(`ℹ️ ${fk.table}.${current.CONSTRAINT_NAME} ya tiene DELETE_RULE=${current.DELETE_RULE}.`);
                continue;
            }

            if (current) {
                console.log(`🔓 Eliminando FK anterior ${fk.table}.${current.CONSTRAINT_NAME} (${current.DELETE_RULE})...`);
                await conn.query(`ALTER TABLE \`${fk.table}\` DROP FOREIGN KEY \`${current.CONSTRAINT_NAME}\`, ALGORITHM=INPLACE, LOCK=NONE`);
            }

            console.log(`🔒 Creando FK ${fk.table}.${fk.newConstraint} (ON DELETE RESTRICT, ALGORITHM=INPLACE, LOCK=NONE)...`);
            await conn.query('SET SESSION foreign_key_checks = 0');
            try {
                await conn.query(
                    `ALTER TABLE \`${fk.table}\`
                     ADD CONSTRAINT \`${fk.newConstraint}\`
                     FOREIGN KEY (\`${fk.column}\`) REFERENCES \`${fk.refTable}\` (\`${fk.refColumn}\`)
                     ON DELETE RESTRICT,
                     ALGORITHM=INPLACE, LOCK=NONE`
                );
            } finally {
                await conn.query('SET SESSION foreign_key_checks = 1');
            }

            const [verifyRows] = await conn.query(
                `SELECT rc.CONSTRAINT_NAME, rc.DELETE_RULE
                 FROM information_schema.REFERENTIAL_CONSTRAINTS rc
                 JOIN information_schema.KEY_COLUMN_USAGE kcu
                   ON rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
                  AND rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
                  AND rc.TABLE_NAME = kcu.TABLE_NAME
                 WHERE rc.CONSTRAINT_SCHEMA = DATABASE()
                   AND rc.TABLE_NAME = ?
                   AND kcu.COLUMN_NAME = ?
                   AND rc.REFERENCED_TABLE_NAME = 'users'
                 LIMIT 1`,
                [fk.table, fk.column]
            );
            console.log(`✅ ${fk.table}.${verifyRows[0]?.CONSTRAINT_NAME} activo: DELETE_RULE=${verifyRows[0]?.DELETE_RULE}`);
        }

        console.log('✅ Migración v658 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v658:', error);
        process.exit(1);
    } finally {
        conn.release();
    }
}

runMigration();
