const pool = require('../server/src/config/db');
const {
    extractNormalizedResumenFromDteJson,
    buildTaxOnlyHeaderSyncFieldsFromDteResumen
} = require('../server/src/services/sales/dteHeaderSync.service');

const toNum = (v) => {
    const n = parseFloat(v);
    return Number.isNaN(n) ? 0 : n;
};
const round2 = (v) => Math.round((toNum(v) + Number.EPSILON) * 100) / 100;

async function run() {
    const connection = await pool.getConnection();
    try {
        console.log('[v660] Selecting December 2026 active DTE sales (03, 05, 06, 11)...');
        const [rows] = await connection.query(`
            SELECT
                h.id AS sale_id,
                h.company_id,
                c.nombre_comercial AS company,
                h.tipo_documento,
                h.total_gravado,
                h.total_exento,
                h.total_nosujetas,
                h.total_iva,
                h.fovial,
                h.cotrans,
                h.iva_retenido,
                h.iva_percibido,
                h.total_pagar,
                d.id AS dte_id,
                JSON_EXTRACT(d.json_original, '$.resumen') AS dte_resumen
            FROM sales_headers h
            JOIN companies c ON c.id = h.company_id
            JOIN dtes d ON d.id = (
                SELECT MAX(d2.id)
                FROM dtes d2
                WHERE d2.company_id = h.company_id AND d2.venta_id = h.id
            )
            WHERE h.fecha_emision >= '2026-12-01'
              AND h.fecha_emision <= '2026-12-31'
              AND h.tipo_documento IN ('03', '05', '06', '11')
              AND h.estado NOT IN ('ANULADO', 'invalidado')
              AND d.ambiente = '01'
              AND d.status NOT IN ('REJECTED', 'ERROR', 'INVALIDADO')
            ORDER BY h.company_id, h.id
        `);

        const pendingUpdates = [];
        const byCompany = new Map();

        for (const row of rows) {
            const normalized = extractNormalizedResumenFromDteJson(row.tipo_documento, row.dte_resumen);
            const taxFields = buildTaxOnlyHeaderSyncFieldsFromDteResumen(row.tipo_documento, normalized);
            if (!taxFields) continue;

            const updates = {};
            for (const [col, targetVal] of Object.entries(taxFields)) {
                const currentVal = round2(row[col]);
                if (Math.abs(currentVal - targetVal) > 0.001) {
                    updates[col] = targetVal;
                }
            }

            if (Object.keys(updates).length > 0) {
                pendingUpdates.push({ saleId: row.sale_id, updates });
                const cid = row.company_id;
                if (!byCompany.has(cid)) {
                    byCompany.set(cid, {
                        company_id: cid,
                        company: row.company || `Company ${cid}`,
                        updated_rows: 0,
                        delta_grav: 0,
                        delta_iva: 0
                    });
                }
                const stats = byCompany.get(cid);
                stats.updated_rows += 1;
                const sign = String(row.tipo_documento).trim().padStart(2, '0') === '05' ? -1 : 1;
                if (updates.total_gravado !== undefined) {
                    stats.delta_grav = round2(stats.delta_grav + sign * (updates.total_gravado - round2(row.total_gravado)));
                }
                if (updates.total_iva !== undefined) {
                    stats.delta_iva = round2(stats.delta_iva + sign * (updates.total_iva - round2(row.total_iva)));
                }
            }
        }

        if (pendingUpdates.length === 0) {
            console.log('[v660] Already synchronized. 0 rows updated.');
            return;
        }

        await connection.beginTransaction();
        for (const item of pendingUpdates) {
            await connection.query(
                'UPDATE sales_headers SET ? WHERE id = ?',
                [item.updates, item.saleId]
            );
        }
        await connection.commit();

        console.log(`[v660] Updated ${pendingUpdates.length} sales_headers rows (tax columns only; total_pagar untouched).`);
        console.table([...byCompany.values()]);
    } catch (err) {
        await connection.rollback().catch(() => {});
        console.error('[v660] Migration failed and rolled back:', err);
        process.exitCode = 1;
    } finally {
        connection.release();
        await pool.end();
    }
}

run();
