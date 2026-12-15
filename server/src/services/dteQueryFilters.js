/**
 * Fragmentos SQL compartidos para filtrar ventas por estado de DTE.
 *
 * Regla aplicada en reportes/libros/anexos: solo se incluyen ventas cuyo DTE
 * más reciente (último intento por MAX(id)) tiene status válido
 * (NOT IN REJECTED, ERROR, INVALIDADO). Se excluyen ventas sin DTE (sin
 * código de generación), con DTE rechazado/error o anulado.
 */

const DTE_STATUSES_INVALIDOS = ["'REJECTED'", "'ERROR'", "'INVALIDADO'"];

/**
 * WHERE fragment: la venta (alias por defecto 'h') tiene al menos un DTE cuyo
 * último intento tiene status válido.
 *
 * Versión optimizada de alto rendimiento:
 * 1. Si la venta tiene codigo_generacion, se valida directamente contra el índice UNIQUE de dtes.
 * 2. Si no o alternativamente, se consulta por venta_id con MAX(id) correlacionado usando
 *    el índice idx_dtes_venta_id.
 * Esto erradica el GROUP BY sobre toda la tabla dtes completa que colapsaba la base de datos a 15-20s.
 */
const dteValidoExistsSql = (alias = 'h') => `(
    (${alias}.codigo_generacion IS NOT NULL AND ${alias}.codigo_generacion != '' AND EXISTS (
        SELECT 1 FROM dtes dtx2
        WHERE dtx2.codigo_generacion = ${alias}.codigo_generacion
          AND dtx2.status NOT IN (${DTE_STATUSES_INVALIDOS.join(', ')})
    ))
    OR EXISTS (
        SELECT 1 FROM dtes dtx
        WHERE dtx.venta_id = ${alias}.id
          AND dtx.status NOT IN (${DTE_STATUSES_INVALIDOS.join(', ')})
          AND dtx.id = (SELECT MAX(d2x.id) FROM dtes d2x WHERE d2x.venta_id = ${alias}.id)
    )
)`;

/**
 * Scalar subquery: columna del último intento del DTE de la venta
 * (ej: dteLatestColSql('h', 'numero_control')).
 * Utiliza de forma inmediata el valor directo de la cabecera si ya está disponible,
 * evitando subconsultas redundantes. En caso contrario resuelve por codigo_generacion (UNIQUE)
 * o por venta_id indexado.
 */
const dteLatestColSql = (alias, col) => `COALESCE(
    NULLIF(${alias}.${col}, ''),
    (
        SELECT d2.${col} FROM dtes d2
        WHERE ${alias}.codigo_generacion IS NOT NULL AND ${alias}.codigo_generacion != '' 
          AND d2.codigo_generacion = ${alias}.codigo_generacion
        LIMIT 1
    ),
    (
        SELECT d3.${col} FROM dtes d3
        WHERE d3.venta_id = ${alias}.id
        ORDER BY d3.id DESC LIMIT 1
    )
)`;

/**
 * WHERE fragment: a closeout credit row (alias 'gcc' by default) should still count
 * as an independent CxC charge because it has not been linked to an active valid DTE.
 */
const unlinkedGasCreditoSql = (alias = 'gcc') => `(
    ${alias}.sale_id IS NULL
    OR NOT EXISTS (
        SELECT 1 FROM sales_headers sh_lnk
        WHERE sh_lnk.id = ${alias}.sale_id
          AND sh_lnk.estado != 'ANULADO'
          AND ${dteValidoExistsSql('sh_lnk')}
    )
)`;

/**
 * WHERE fragment: a credit sale (alias 'h' by default) should count in CxC only if
 * it is NOT backed by linked closeout credit vouchers (which are shown/collected instead).
 * Never hides a sale that already has direct payments on customer_payments.sale_id,
 * or when closeout credits are not active for the branch.
 */
const unlinkedCreditSaleSql = (alias = 'h', gasActive = true, desdeFecha = null) => {
    if (!gasActive) return '1=1';
    const safeDesde = (desdeFecha && /^\d{4}-\d{2}-\d{2}$/.test(String(desdeFecha).trim()))
        ? String(desdeFecha).trim()
        : null;
    const desdeFilter = safeDesde ? ` AND gsc_lnk.fecha_turno >= '${safeDesde}'` : '';
    return `(
        NOT EXISTS (
            SELECT 1
            FROM gas_station_closeout_creditos gcc_lnk
            JOIN gas_station_closeouts gsc_lnk ON gsc_lnk.id = gcc_lnk.closeout_id
            WHERE gcc_lnk.sale_id = ${alias}.id${desdeFilter}
        )
        OR EXISTS (
            SELECT 1
            FROM customer_payments cp_lnk
            WHERE cp_lnk.sale_id = ${alias}.id
        )
    )`;
};

/**
 * WHERE fragment: filters credit sales (alias 'h' by default) according to the branch CxC mode:
 * - 'dte_only': include all valid credit sales.
 * - 'hybrid': hide credit DTEs backed by linked closeout credit vouchers (unless directly paid).
 * - 'vales_only': hide POS credit DTEs while preserving opening balances (tipo_documento = '00'),
 *   sales with direct payments on customer_payments.sale_id, and pre-desdeFecha unlinked sales.
 */
const cxcCreditSaleFilterSql = (alias = 'h', { mode = 'dte_only', desdeFecha = null } = {}) => {
    if (mode === 'dte_only') return '1=1';
    if (mode === 'hybrid') return unlinkedCreditSaleSql(alias, true, desdeFecha);
    if (mode === 'vales_only') {
        const safeDesde = (desdeFecha && /^\d{4}-\d{2}-\d{2}$/.test(String(desdeFecha).trim()))
            ? String(desdeFecha).trim()
            : null;
        const preDesdeClause = safeDesde
            ? `OR (${alias}.fecha_emision < '${safeDesde}' AND ${unlinkedCreditSaleSql(alias, true, null)})`
            : '';
        return `(
            ${alias}.tipo_documento = '00'
            OR ${alias}.observaciones LIKE '%SALDO INICIAL%'
            OR EXISTS (
                SELECT 1
                FROM customer_payments cp_lnk
                WHERE cp_lnk.sale_id = ${alias}.id
            )
            ${preDesdeClause}
        )`;
    }
    return '1=1';
};

/**
 * WHERE fragment: calcula la suma de Notas de Crédito (05) válidas vinculadas
 * a una venta específica (alias `h`) para descontar su saldo en CxC.
 */
const cxcActiveCreditNoteTotalForSaleSql = (alias = 'h', cutoffDateSql = null) => `COALESCE((
    SELECT SUM(nc.total_pagar)
    FROM sales_headers nc
    WHERE nc.company_id = ${alias}.company_id
      AND (nc.tipo_documento = '05' OR nc.dte_type = '05')
      AND LOWER(COALESCE(nc.estado, '')) NOT IN ('anulado', 'anulada', 'invalidado')
      ${cutoffDateSql ? `AND nc.fecha_emision <= ${cutoffDateSql}` : ''}
      AND ${dteValidoExistsSql('nc')}
      AND EXISTS (
          SELECT 1
          FROM sales_linked_documents ld_nc
          WHERE ld_nc.sale_id = nc.id
            AND (
                (${alias}.codigo_generacion IS NOT NULL AND ${alias}.codigo_generacion != '' AND ld_nc.doc_number = ${alias}.codigo_generacion)
                OR (${alias}.numero_control IS NOT NULL AND ${alias}.numero_control != '' AND ld_nc.doc_number = ${alias}.numero_control)
            )
      )
), 0)`;

/**
 * WHERE fragment: determina si un registro Nota de Crédito (05) afecta CxC
 * (ya sea porque la NC tiene condición de crédito o porque acredita un documento original a crédito).
 */
const cxcCreditNoteAppliesToCxcSql = (alias = 'h') => `(
    (${alias}.tipo_documento = '05' OR ${alias}.dte_type = '05')
    AND (
        ${alias}.payment_condition = 2
        OR ${alias}.condicion_operacion = 2
        OR EXISTS (
            SELECT 1
            FROM sales_linked_documents ld_orig
            JOIN sales_headers orig_cxc
              ON orig_cxc.company_id = ${alias}.company_id
             AND (
                 (orig_cxc.codigo_generacion IS NOT NULL AND orig_cxc.codigo_generacion != '' AND orig_cxc.codigo_generacion = ld_orig.doc_number)
                 OR (orig_cxc.numero_control IS NOT NULL AND orig_cxc.numero_control != '' AND orig_cxc.numero_control = ld_orig.doc_number)
             )
            WHERE ld_orig.sale_id = ${alias}.id
              AND (orig_cxc.payment_condition = 2 OR orig_cxc.condicion_operacion = 2)
        )
    )
)`;

/**
 * Expresión SQL de signo (+1 ventas normales, -1 Nota de Crédito 05).
 */
const ncSignSql = (alias = 'h') => `(CASE WHEN COALESCE(${alias}.tipo_documento, ${alias}.dte_type, '') = '05' THEN -1 ELSE 1 END)`;

module.exports = {
    dteValidoExistsSql,
    dteLatestColSql,
    unlinkedGasCreditoSql,
    unlinkedCreditSaleSql,
    cxcCreditSaleFilterSql,
    cxcActiveCreditNoteTotalForSaleSql,
    cxcCreditNoteAppliesToCxcSql,
    ncSignSql
};

