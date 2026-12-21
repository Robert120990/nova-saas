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

// Indexed latest-DTE join per sale using idx_dtes_company_venta without materializing the full dtes table
const DTE_LATEST_INDEXED_JOIN_SQL = `
    LEFT JOIN dtes d ON d.id = (
        SELECT MAX(d2.id)
        FROM dtes d2
        WHERE d2.company_id = sh.company_id AND d2.venta_id = sh.id
    )
`;

const toNum = (val) => {
    const parsed = parseFloat(val);
    return Number.isNaN(parsed) ? 0 : parsed;
};

const round2 = (val) => Math.round((toNum(val) + Number.EPSILON) * 100) / 100;

const parseJsonSafe = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
};

const getTributoValue = (tributos, code) => {
    if (!Array.isArray(tributos)) return null;
    const match = tributos.find((t) => t && String(t.codigo || '').trim() === code);
    return match !== undefined && match !== null ? toNum(match.valor) : null;
};

/**
 * Resolves Anexo de IVA Ventas monetary fields preferring official dtes.json_original.resumen
 * for taxpayer/adjustment/export DTEs (03, 05, 06, 11) while keeping sales_headers columns
 * for Factura (01) so fuel FOVIAL/COTRANS are never double-counted inside gravadas.
 */
const resolveAnexoIvaRowAmounts = (row) => {
    const docType = String(row?.tipo_documento || '').trim().padStart(2, '0');
    const resumen = parseJsonSafe(row?.dte_resumen);

    if (resumen && ['03', '05', '06', '11'].includes(docType)) {
        const tributos = Array.isArray(resumen.tributos) ? resumen.tributos : [];
        const ivaTrib = getTributoValue(tributos, '20');
        const fovialTrib = getTributoValue(tributos, 'D1');
        const cotransTrib = getTributoValue(tributos, 'C8');

        const gravadas = round2(resumen.totalGravada ?? row.total_gravado ?? 0);
        const exentas = round2(resumen.totalExenta ?? row.total_exento ?? 0);
        const iva = docType === '11'
            ? 0
            : round2(ivaTrib !== null ? ivaTrib : (resumen.totalIva ?? row.total_iva ?? 0));
        const fovial = round2(fovialTrib !== null ? fovialTrib : (row.fovial ?? 0));
        const cotrans = round2(cotransTrib !== null ? cotransTrib : (row.cotrans ?? 0));
        const retVal = resumen.ivaRete1 ?? resumen.ivaRetenido ?? row.iva_retenido ?? 0;
        const perVal = resumen.ivaPerci1 ?? resumen.ivaPercibido ?? row.iva_percibido ?? 0;
        const retencion = round2(toNum(retVal) + toNum(perVal));
        const total = round2(resumen.totalPagar ?? resumen.montoTotalOperacion ?? row.total_pagar ?? 0);

        return { exentas, gravadas, iva, fovial, cotrans, retencion, total };
    }

    return {
        exentas: round2(row?.total_exento ?? 0),
        gravadas: round2(row?.total_gravado ?? 0),
        iva: round2(row?.total_iva ?? 0),
        fovial: round2(row?.fovial ?? 0),
        cotrans: round2(row?.cotrans ?? 0),
        retencion: round2(toNum(row?.iva_retenido ?? 0) + toNum(row?.iva_percibido ?? 0)),
        total: round2(row?.total_pagar ?? 0)
    };
};

// Exclude both uppercase and lowercase voided/invalidated sale statuses
const ACTIVE_SALE_STATUS_SQL = `sh.estado NOT IN ('ANULADO', 'invalidado')`;

module.exports = {
    DTE_JOIN_SQL,
    DTE_LATEST_INDEXED_JOIN_SQL,
    DTE_VALID_SQL,
    TAXPAYER_DOCS_FILTER_SQL,
    ACTIVE_SALE_STATUS_SQL,
    resolveAnexoIvaRowAmounts
};
