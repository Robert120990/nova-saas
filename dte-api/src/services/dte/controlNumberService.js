/**
 * Safe Control Number Service (v3 - Normativa V2.0)
 * Implementation using dte_correlativos table with SELECT FOR UPDATE concurrency lock.
 * El correlativo de 15 dígitos es único por empresa, tipo DTE y año (NO por punto de venta).
 * Formato: DTE-{tipoDte}-{letter}{codEstable}P{codPuntoVenta}-{correlativo15}
 */

const pool = require('../../config/db');
const { getMHAmbiente } = require('../../config/haciendaConfig');

function getEstablecimientoLetter(tipoEstablecimiento, codEstableMH) {
    if (codEstableMH) {
        const prefix = String(codEstableMH).trim().charAt(0).toUpperCase();
        if (['M', 'B', 'S', 'P'].includes(prefix)) return prefix;
    }
    switch (String(tipoEstablecimiento || '')) {
        case '02': return 'M';
        case '04': return 'B';
        case '07': return 'P';
        default: return 'S';
    }
}

/**
 * Generates a safe control number for DTE.
 * @param {string} tipoDte DTE type code (e.g. '01')
 * @param {number} companyId Company ID
 * @param {string} tipoEstablecimiento Branch establishment type ('01'=Sucursal, '02'=Matriz)
 * @param {string} codEstableMH MH-assigned establishment code (branch.codigo_mh or branch.codigo)
 * @param {string} codPuntoVentaMH MH-assigned point of sale code (points_of_sale.codigo)
 * @returns {Promise<Object>} Object with numero_control, serie, correlativo and anio
 */
async function generateControlNumber(tipoDte, companyId, tipoEstablecimiento, codEstableMH, codPuntoVentaMH, ambiente = '01') {
    const connection = await pool.getConnection();
    const year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'America/El_Salvador' }).slice(0, 4)) || new Date().getFullYear();
    const mhAmbiente = getMHAmbiente(ambiente);
    const letter = getEstablecimientoLetter(tipoEstablecimiento, codEstableMH);
    const estabDigits = (String(codEstableMH || '1').match(/\d+/) || ['1'])[0];
    const estabCode = estabDigits.slice(-3).padStart(3, '0');
    const posDigits = (String(codPuntoVentaMH || '1').match(/\d+/) || ['1'])[0];
    const posCode = posDigits.slice(-3).padStart(3, '0');
    const serie = `${letter}${estabCode}P${posCode}`;

    try {
        await connection.beginTransaction();

        // Correlativo único por empresa, tipo DTE, año y ambiente ('00' Pruebas vs '01' Producción)
        const [rows] = await connection.query(
            'SELECT current_number FROM dte_correlativos WHERE company_id = ? AND branch_id = 0 AND tipo_dte = ? AND year = ? AND ambiente = ? FOR UPDATE',
            [companyId, tipoDte, year, mhAmbiente]
        );

        let nextCorrelativo;

        if (rows.length === 0) {
            // Sembrar siempre desde el máximo entre filas heredadas (cualquier branch_id) y dtes emitidos
            // en ese mismo ambiente ('00' Pruebas o '01' Producción) para evitar colisiones (código 004 MH).
            const [legacyRows] = await connection.query(
                `SELECT COALESCE(MAX(current_number), 0) AS max_legacy
                 FROM dte_correlativos
                 WHERE company_id = ? AND tipo_dte = ? AND year = ? AND ambiente = ?`,
                [companyId, tipoDte, year, mhAmbiente]
            );
            const [maxRows] = await connection.query(
                `SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(numero_control, '-', -1) AS UNSIGNED)), 0) AS max_corr
                 FROM dtes
                 WHERE company_id = ? AND tipo_dte = ? AND ambiente = ? AND YEAR(created_at) = ? AND numero_control LIKE 'DTE-%'`,
                [companyId, tipoDte, mhAmbiente, year]
            );
            const initialBase = Math.max(
                Number(legacyRows[0]?.max_legacy || 0),
                Number(maxRows[0]?.max_corr || 0)
            );
            nextCorrelativo = initialBase + 1;
            try {
                await connection.query(
                    'INSERT INTO dte_correlativos (company_id, branch_id, tipo_dte, year, ambiente, current_number) VALUES (?, ?, ?, ?, ?, ?)',
                    [companyId, 0, tipoDte, year, mhAmbiente, nextCorrelativo]
                );
            } catch (dupErr) {
                if (dupErr?.code !== 'ER_DUP_ENTRY') throw dupErr;
                const [retryRows] = await connection.query(
                    'SELECT current_number FROM dte_correlativos WHERE company_id = ? AND branch_id = 0 AND tipo_dte = ? AND year = ? AND ambiente = ? FOR UPDATE',
                    [companyId, tipoDte, year, mhAmbiente]
                );
                nextCorrelativo = Number(retryRows[0]?.current_number || initialBase) + 1;
                await connection.query(
                    'UPDATE dte_correlativos SET current_number = ? WHERE company_id = ? AND branch_id = 0 AND tipo_dte = ? AND year = ? AND ambiente = ?',
                    [nextCorrelativo, companyId, tipoDte, year, mhAmbiente]
                );
            }
        } else {
            nextCorrelativo = rows[0].current_number + 1;
            await connection.query(
                'UPDATE dte_correlativos SET current_number = ? WHERE company_id = ? AND branch_id = 0 AND tipo_dte = ? AND year = ? AND ambiente = ?',
                [nextCorrelativo, companyId, tipoDte, year, mhAmbiente]
            );
        }

        await connection.commit();

        const correlativoStr = nextCorrelativo.toString().padStart(15, '0');
        const numero_control = `DTE-${tipoDte}-${serie}-${correlativoStr}`;

        console.log(`[SafeControl] Generated: ${numero_control} for Company: ${companyId}, Year: ${year}, Ambiente: ${mhAmbiente}`);

        return {
            numero_control,
            serie,
            correlativo: nextCorrelativo,
            anio: year
        };

    } catch (error) {
        await connection.rollback();
        console.error('[SafeControl] Concurrency Error:', error.message);
        throw new Error(`Error fatal al generar correlativo DTE (Concurrencia): ${error.message}`);
    } finally {
        connection.release();
    }
}

module.exports = { generateControlNumber };
