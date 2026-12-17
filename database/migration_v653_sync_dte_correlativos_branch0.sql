-- Migration v653: Consolidar correlativos DTE en branch_id = 0 por empresa, tipo_dte, año y ambiente
-- Corrige el desacople entre filas heredadas con branch_id != 0 (ej. company_id=1 con branch_id=1)
-- y filas nuevas con branch_id = 0 creadas tras aislar ambientes ('00'/'01'), conservando siempre el mayor correlativo.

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
    current_number = GREATEST(dte_correlativos.current_number, VALUES(current_number));

DELETE FROM dte_correlativos
WHERE branch_id != 0;
