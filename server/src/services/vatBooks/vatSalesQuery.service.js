/**
 * Canonical SQL predicates shared by VAT Books (PDF/Excel), F-07 Liquidation,
 * and DGII Hacienda Annexes CSV so every report evaluates the exact same universe
 * of valid electronic tax documents.
 */

// Deduplicated join selecting the latest DTE record per sale (MAX(id) prevents retry duplicates)
const DTE_JOIN_SQL = `
    LEFT JOIN (
        SELECT dd.venta_id, dd.codigo_generacion, dd.numero_control, dd.status, dd.sello_recepcion, dd.json_original, dd.ambiente
        FROM dtes dd
        INNER JOIN (
            SELECT venta_id, MAX(id) AS max_id
            FROM dtes
            WHERE venta_id IS NOT NULL
            GROUP BY venta_id
        ) dm ON dm.max_id = dd.id
    ) d ON sh.id = d.venta_id
`;

// Only include sales whose latest DTE is valid (production or legacy NULL environment)
const DTE_VALID_SQL = `(
    d.venta_id IS NOT NULL
    AND d.status NOT IN ('REJECTED', 'ERROR', 'INVALIDADO')
    AND (d.ambiente IS NULL OR d.ambiente = '01')
)`;

// Taxpayer sales documents: CCF (03), Debit Notes (06), and Credit Notes (05) issued to taxpayers or referencing CCF
const TAXPAYER_DOCS_FILTER_SQL = `(
    sh.tipo_documento IN ('03', '06')
    OR (
        sh.tipo_documento = '05'
        AND (
            (c.nrc IS NOT NULL AND TRIM(c.nrc) != '')
            OR JSON_UNQUOTE(JSON_EXTRACT(d.json_original, '$.documentoRelacionado[0].tipoDocumento')) = '03'
        )
    )
)`;

// Exclude both uppercase and lowercase voided/invalidated sale statuses
const ACTIVE_SALE_STATUS_SQL = `sh.estado NOT IN ('ANULADO', 'invalidado')`;

module.exports = {
    DTE_JOIN_SQL,
    DTE_VALID_SQL,
    TAXPAYER_DOCS_FILTER_SQL,
    ACTIVE_SALE_STATUS_SQL
};
