const path = require('path');
const pool = require(path.resolve(__dirname, '../server/src/config/db'));

/**
 * Consolida filas heredadas de dte_correlativos (branch_id != 0) dentro de la fila canónica branch_id = 0
 * preservando el mayor correlativo histórico entre dte_correlativos y dtes.
 */
async function runMigration() {
    console.log('[v653] Consolidando filas de dte_correlativos a branch_id = 0...');
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const [legacyRows] = await conn.query(
            'SELECT * FROM dte_correlativos WHERE branch_id != 0 ORDER BY company_id, tipo_dte, year, ambiente, id FOR UPDATE'
        );

        if (legacyRows.length === 0) {
            console.log('[v653] No hay filas heredadas con branch_id != 0. Nada que consolidar.');
            await conn.commit();
            process.exit(0);
        }

        console.log(`[v653] Encontradas ${legacyRows.length} fila(s) con branch_id != 0.`);

        await conn.query(`
            INSERT INTO dte_correlativos (company_id, branch_id, tipo_dte, year, ambiente, current_number)
            SELECT
                c.company_id,
                0 AS branch_id,
                c.tipo_dte,
                c.year,
                c.ambiente,
                GREATEST(
                    MAX(c.current_number),
                    COALESCE((
                        SELECT MAX(CAST(SUBSTRING_INDEX(d.numero_control, '-', -1) AS UNSIGNED))
                        FROM dtes d
                        WHERE d.company_id = c.company_id
                          AND d.tipo_dte = c.tipo_dte
                          AND d.ambiente = c.ambiente
                          AND YEAR(d.created_at) = c.year
                          AND d.numero_control LIKE 'DTE-%'
                    ), 0)
                ) AS max_corr
            FROM dte_correlativos c
            WHERE c.branch_id != 0
            GROUP BY c.company_id, c.tipo_dte, c.year, c.ambiente
            ON DUPLICATE KEY UPDATE
                current_number = GREATEST(dte_correlativos.current_number, VALUES(current_number))
        `);

        const [delRes] = await conn.query('DELETE FROM dte_correlativos WHERE branch_id != 0');
        await conn.commit();

        console.log(`[v653] Consolidación completada. Filas heredadas eliminadas: ${delRes.affectedRows}.`);
        process.exit(0);
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
}

runMigration().catch((err) => {
    console.error('[v653] Error en migración:', err);
    process.exit(1);
});
