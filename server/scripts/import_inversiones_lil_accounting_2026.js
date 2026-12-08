/**
 * Sipe Web SaaS - Accounting Migration Script (2026)
 * Migrates and repairs Chart of Accounts (Catalogo de Cuentas) and Journal Entries (Partidas Contables)
 * for fiscal year 2026 from db_sipe_conta (id_empresa = 'E-5') into db_sistema_saas
 * for Inversiones Lil, S.A. de C.V. (company_id = 1).
 *
 * Source database (db_sipe_conta) is strictly read-only.
 * All target mutations run inside a single atomic transaction with full pre-validation.
 */

const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const { auditChartOfAccounts } = require('../src/services/accounting/accountingAuditCatalog.service');
const { auditAccountingEntries } = require('../src/services/accounting/accountingAuditEntries.service');

const SOURCE_COMPANY_CODE = 'E-5';
const TARGET_COMPANY_ID = 1;
const FISCAL_YEAR = 2026;
const CREATED_BY = 1; // Admin user

// Target branches for Inversiones Lil, S.A. de C.V. (company_id = 1)
const BRANCH_SAN_MARTIN = 1;    // Puma San Martin II (Casa Matriz)
const BRANCH_SHELL_14_AV = 2;   // Shell 14 Avenida
const BRANCH_SHELL_POLIEDRO = 7;// Shell Poliedro
const BRANCH_ALMACENADORA = 14; // Almacenadora LIL

// Verified exact duplicate source entry (same date, type, correlativo 020033, bank doc #9615841, CCF# 7321, $26,367.62)
const DUPLICATE_SOURCE_PARTIDAS = new Set(['IPC00000000000277706']);

// Optional backup output path passed via env or default inside scratch if provided
const BACKUP_PATH = process.env.BACKUP_PATH || null;
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * Resolve SaaS account_type_id from E-5 account code (NIIF structure: 4=Ingresos, 5=Costos/Gastos).
 */
function resolveAccountTypeId(code) {
  const first = code.charAt(0);
  if (first === '1') return 1; // Activo (debit)
  if (first === '2') return 2; // Pasivo (credit)
  if (first === '3') return 3; // Patrimonio (credit)
  if (first === '4') return 4; // Ingreso (credit)
  if (first === '5') {
    if (code.startsWith('51') || code.startsWith('54')) return 5; // Costo (debit)
    return 6; // Gasto (debit)
  }
  if (first === '6') return 6; // Cuentas liquidadoras / cierre (debit)
  if (first === '7') return 1; // Cuentas de orden deudoras (debit)
  if (first === '8') return 2; // Cuentas de orden acreedoras (credit)
  return 1;
}

/**
 * Map db_sipe_conta cod_tipo_partida to db_sistema_saas entry_type_id.
 */
function resolveEntryTypeId(sourceTypeCode) {
  switch (String(sourceTypeCode || '').trim()) {
    case '00':
    case '06':
      return 4; // APERTURA
    case '01':
      return 3; // GASTO (Partida Egresos / Bancarias)
    case '02':
      return 2; // INGRESO (Partida Ingresos / Remesas)
    case '03':
      return 1; // DIARIO
    case '04':
      return 6; // AJUSTE
    case '05':
      return 5; // CIERRE
    default:
      return 1; // DIARIO
  }
}

/**
 * Clean account name by replacing non-breaking spaces and collapsing outer whitespace.
 */
function cleanAccountName(name) {
  return String(name || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * Resolve the true parent code in E-5 2026 catalog, fixing broken dep_cta references
 * (e.g., '3203' -> '3203R') and skipped intermediate mayor levels (e.g., '110103' -> '11010301').
 */
function resolveParentCode(acc, catalogByCode) {
  const code = acc.cod_cta;
  let dep = acc.dep_cta;

  if (!dep) return null;

  // Fix missing 'R' suffix on deficit sub-accounts (320301R, 320302R -> 3203R)
  if (!catalogByCode.has(dep) && catalogByCode.has(`${dep}R`)) {
    return `${dep}R`;
  }

  // If a longer existing non-detail (R/G/M) prefix ancestor exists under dep, attach to the immediate parent
  for (let len = code.length - 1; len > dep.length; len--) {
    const candidate = code.slice(0, len);
    const parentAcc = catalogByCode.get(candidate);
    if (parentAcc && parentAcc.g_d_m !== 'D' && candidate.startsWith(dep)) {
      return candidate;
    }
  }

  return catalogByCode.has(dep) ? dep : null;
}

/**
 * Reclassify invalid or mis-mapped source account codes on journal entry lines.
 */
function reclassifyLineAccount(line) {
  const rawCode = String(line.cod_cta || '').trim();
  const rawNameUpper = String(line.nom_cta || '').trim().toUpperCase();

  if (rawCode === '110206') {
    return {
      code: '11090101',
      reason: 'Cuenta 110206 inexistente en E-5 (IVA Crédito Fiscal por Compras) -> 11090101'
    };
  }

  if (rawCode === '2108' && rawNameUpper.includes('PERCEPCION')) {
    return {
      code: '11090103',
      reason: 'Cuenta de mayor 2108 (Partes Relacionadas) usada como Percepciones 1% -> 11090103'
    };
  }

  if (rawCode === '11090102' && rawNameUpper.includes('PERCEPCION')) {
    return {
      code: '11090103',
      reason: 'Cuenta 11090102 (Importaciones) usada como Percepción 1% local -> 11090103'
    };
  }

  return { code: rawCode, reason: null };
}

/**
 * Determine target branch_id for an Inversiones LIL journal entry.
 */
function resolveBranchId(headerConcept, lines) {
  const headerUpper = String(headerConcept || '').toUpperCase();

  // Check explicit cod_destino = '18' (Shell 14 Avenida)
  if (lines.some(l => String(l.cod_destino || '').trim() === '18')) {
    return BRANCH_SHELL_14_AV;
  }

  // Check Shell 14 Avenida in header or line accounts/names
  if (
    headerUpper.includes('14 AV') ||
    headerUpper.includes('SHELL 14') ||
    headerUpper.includes('SHEEL 14')
  ) {
    return BRANCH_SHELL_14_AV;
  }

  for (const line of lines) {
    const code = line.resolvedCode;
    const text = `${line.nom_cta || ''} ${line.concepto || ''}`.toUpperCase();
    if (
      code === '11050105' ||
      code === '11050106' ||
      code === '4102020105' ||
      code === '4102020106' ||
      code === '5107' ||
      code === '5108' ||
      code.startsWith('5209') ||
      code.startsWith('5210') ||
      text.includes('14 AV') ||
      text.includes('SHELL 14') ||
      text.includes('SHEEL 14')
    ) {
      return BRANCH_SHELL_14_AV;
    }
  }

  // Check Shell Poliedro
  if (headerUpper.includes('POLIEDRO')) {
    return BRANCH_SHELL_POLIEDRO;
  }
  for (const line of lines) {
    const text = `${line.nom_cta || ''} ${line.concepto || ''}`.toUpperCase();
    if (text.includes('POLIEDRO')) {
      return BRANCH_SHELL_POLIEDRO;
    }
  }

  // Check Almacenadora LIL / Cuarto Frio
  if (
    headerUpper.includes('ALMACENADORA') ||
    headerUpper.includes('ALMACENAMIENTO') ||
    headerUpper.includes('CUARTO FRIO')
  ) {
    return BRANCH_ALMACENADORA;
  }
  for (const line of lines) {
    const code = line.resolvedCode;
    const text = `${line.nom_cta || ''} ${line.concepto || ''}`.toUpperCase();
    if (
      code === '4102020103' ||
      code === '5105' ||
      code.startsWith('5205') ||
      code.startsWith('5206') ||
      code === '520822' ||
      text.includes('ALMACENADORA') ||
      text.includes('ALMACENAMIENTO') ||
      text.includes('CUARTO FRIO')
    ) {
      return BRANCH_ALMACENADORA;
    }
  }

  // Default: Casa Matriz (Puma San Martin II)
  return BRANCH_SAN_MARTIN;
}

/**
 * Parse a 6-digit MMSSSS source correlativo if it matches the entry's month.
 * Returns integer sequence or null if non-standard or mismatched month.
 */
function parseMatchingMonthlySeq(rawCorrelativo, monthStr) {
  const clean = String(rawCorrelativo || '').trim();
  if (/^\d{6}$/.test(clean) && clean.slice(0, 2) === monthStr) {
    const seq = Number(clean.slice(2));
    if (Number.isInteger(seq) && seq > 0) return seq;
  }
  return null;
}

function formatMonthlyEntryNumber(yearStr, monthStr, seq) {
  const yy = yearStr.slice(-2);
  return `${yy}${monthStr}${String(seq).padStart(4, '0')}`;
}

async function runMigration() {
  const startTime = Date.now();
  console.log('===============================================================================');
  console.log('INICIO DE MIGRACIÓN CONTABLE 2026: INVERSIONES LIL, S.A. DE C.V. (E-5 -> ID 1)');
  console.log('===============================================================================\n');

  const conn = await pool.getConnection();
  const auditReport = {
    catalogStats: {
      sourceTotal: 0,
      updatedExisting: 0,
      insertedNew: 0,
      typeFixes: 0,
      parentFixes: 0,
      nameUpdates: 0
    },
    preExistingCleaned: {
      entriesDeleted: 0,
      linesDeleted: 0,
      correlativosDeleted: 0
    },
    corrections: {
      duplicateEntriesSkipped: [],
      zeroLinesRemoved: [],
      accountReclassifications: {
        '110206->11090101': 0,
        '2108->11090103': 0,
        '11090102->11090103': 0
      },
      unbalancedEntriesFixed: [],
      correlativosReassigned: []
    }
  };

  try {
    // 0. Verify target company and branches
    const [[comp]] = await conn.query(
      'SELECT id, razon_social, nit, nrc FROM companies WHERE id = ?',
      [TARGET_COMPANY_ID]
    );
    if (!comp) {
      throw new Error(`No se encontró la empresa destino con ID ${TARGET_COMPANY_ID}`);
    }
    console.log(`Empresa destino confirmada: [ID ${comp.id}] ${comp.razon_social} (NIT: ${comp.nit}, NRC: ${comp.nrc})`);

    const [branches] = await conn.query(
      'SELECT id, nombre FROM branches WHERE company_id = ? ORDER BY id',
      [TARGET_COMPANY_ID]
    );
    const branchIdSet = new Set(branches.map(b => b.id));
    for (const requiredId of [BRANCH_SAN_MARTIN, BRANCH_SHELL_14_AV, BRANCH_SHELL_POLIEDRO, BRANCH_ALMACENADORA]) {
      if (!branchIdSet.has(requiredId)) {
        throw new Error(`Sucursal requerida ID ${requiredId} no existe para la empresa ${TARGET_COMPANY_ID}`);
      }
    }
    console.log(`Sucursales confirmadas: ${branches.map(b => `${b.id}:${b.nombre}`).join(' | ')}\n`);

    // Backup current Company 1 accounting state to scratch JSON if requested
    if (BACKUP_PATH) {
      const [bkAccounts] = await conn.query('SELECT * FROM chart_of_accounts WHERE company_id = ?', [TARGET_COMPANY_ID]);
      const [bkEntries] = await conn.query('SELECT * FROM accounting_entries WHERE company_id = ?', [TARGET_COMPANY_ID]);
      const [bkLines] = bkEntries.length
        ? await conn.query('SELECT * FROM accounting_entry_lines WHERE entry_id IN (?)', [bkEntries.map(e => e.id)])
        : [[]];
      const [bkCorrs] = await conn.query('SELECT * FROM accounting_entry_correlativos WHERE company_id = ?', [TARGET_COMPANY_ID]);
      const [bkSettings] = await conn.query(
        'SELECT id, company_id, branch_id, setting_key, CASE WHEN setting_key LIKE "%password%" THEN "***" ELSE setting_value END AS setting_value FROM accounting_settings WHERE company_id = ?',
        [TARGET_COMPANY_ID]
      );
      fs.mkdirSync(path.dirname(BACKUP_PATH), { recursive: true });
      fs.writeFileSync(
        BACKUP_PATH,
        JSON.stringify({ timestamp: new Date().toISOString(), accounts: bkAccounts, entries: bkEntries, lines: bkLines, correlativos: bkCorrs, settings: bkSettings }, null, 2),
        'utf8'
      );
      console.log(`Respaldo previo guardado en: ${BACKUP_PATH}\n`);
    }

    // -------------------------------------------------------------------------
    // READ ALL SOURCE DATA BEFORE OPENING WRITE TRANSACTION
    // -------------------------------------------------------------------------
    console.log('--- FASE 1: LECTURA Y PREPARACIÓN DE DATOS DESDE db_sipe_conta (E-5, 2026) ---');

    const [rawCatalog] = await conn.query(`
      SELECT id_cta, TRIM(cod_cta) AS cod_cta, nom_cta, TRIM(dep_cta) AS dep_cta,
             nivel_cta, TRIM(g_d_m) AS g_d_m, TRIM(cod_tp_cta) AS cod_tp_cta
      FROM db_sipe_conta.catalogo_cuentas
      WHERE id_empresa = ? AND ejercicio = ?
      ORDER BY LENGTH(TRIM(cod_cta)) ASC, TRIM(cod_cta) ASC
    `, [SOURCE_COMPANY_CODE, String(FISCAL_YEAR)]);

    if (!rawCatalog.length) {
      throw new Error(`No se encontraron cuentas en db_sipe_conta para ${SOURCE_COMPANY_CODE} ejercicio ${FISCAL_YEAR}`);
    }
    auditReport.catalogStats.sourceTotal = rawCatalog.length;

    const catalogByCode = new Map();
    for (const row of rawCatalog) {
      catalogByCode.set(row.cod_cta, {
        cod_cta: row.cod_cta,
        nom_cta: cleanAccountName(row.nom_cta),
        dep_cta: row.dep_cta,
        nivel_cta: Number(row.nivel_cta) || 1,
        g_d_m: row.g_d_m,
        cod_tp_cta: row.cod_tp_cta
      });
    }

    // Resolve parent codes and compute children sets
    const resolvedParentCodeMap = new Map();
    const childrenByCode = new Map();
    for (const acc of catalogByCode.values()) {
      const resolvedParent = resolveParentCode(acc, catalogByCode);
      resolvedParentCodeMap.set(acc.cod_cta, resolvedParent);
      if (resolvedParent !== (acc.dep_cta || null)) {
        auditReport.catalogStats.parentFixes++;
      }
      if (resolvedParent) {
        if (!childrenByCode.has(resolvedParent)) childrenByCode.set(resolvedParent, []);
        childrenByCode.get(resolvedParent).push(acc.cod_cta);
      }
    }

    // Topological sort so every parent is guaranteed to be processed before its children
    const orderedCatalog = [];
    const visited = new Set();
    const visitAccount = (code) => {
      if (visited.has(code)) return;
      const parentCode = resolvedParentCodeMap.get(code);
      if (parentCode && catalogByCode.has(parentCode)) {
        visitAccount(parentCode);
      }
      visited.add(code);
      orderedCatalog.push(catalogByCode.get(code));
    };
    for (const acc of catalogByCode.values()) {
      visitAccount(acc.cod_cta);
    }

    // Fetch all 2026 journal entry headers and detail lines
    const [sourceHeaders] = await conn.query(`
      SELECT corr, cod_partida, TRIM(cod_tipo_partida) AS cod_tipo_partida,
             DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha_str,
             TRIM(correlativo) AS correlativo, concepto, anulada, cargo, abono
      FROM db_sipe_conta.cabecera_partidas
      WHERE id_empresa = ? AND YEAR(fecha) = ?
      ORDER BY fecha ASC, cod_tipo_partida ASC, correlativo ASC, corr ASC
    `, [SOURCE_COMPANY_CODE, FISCAL_YEAR]);

    const [sourceLines] = await conn.query(`
      SELECT d.corr, d.cod_partida, TRIM(d.cod_cta) AS cod_cta, TRIM(d.nom_cta) AS nom_cta,
             d.concepto, d.cargo, d.abono, TRIM(d.cod_destino) AS cod_destino
      FROM db_sipe_conta.detalle_partidas d
      JOIN db_sipe_conta.cabecera_partidas c
        ON d.id_empresa = c.id_empresa AND d.cod_partida = c.cod_partida
      WHERE c.id_empresa = ? AND YEAR(c.fecha) = ?
      ORDER BY d.corr ASC
    `, [SOURCE_COMPANY_CODE, FISCAL_YEAR]);

    const [sourceFirmas] = await conn.query(
      'SELECT nom_firma, puesto FROM db_sipe_conta.firmas_conta WHERE id_empresa = ?',
      [SOURCE_COMPANY_CODE]
    );

    console.log(`Catálogo origen leído: ${orderedCatalog.length} cuentas.`);
    console.log(`Partidas origen leídas: ${sourceHeaders.length} cabeceras, ${sourceLines.length} líneas.`);

    const linesByPartida = new Map();
    for (const line of sourceLines) {
      if (!linesByPartida.has(line.cod_partida)) linesByPartida.set(line.cod_partida, []);
      linesByPartida.get(line.cod_partida).push(line);
    }

    // -------------------------------------------------------------------------
    // PRE-PROCESS, SANITIZE, AND VALIDATE EVERY SINGLE ENTRY IN MEMORY FIRST
    // -------------------------------------------------------------------------
    console.log('\n--- FASE 2: VALIDACIÓN Y CORRECCIÓN DE ANOMALÍAS EN MEMORIA ---');

    const preparedEntries = [];
    const usedAccountsIn2026 = new Set();

    for (const header of sourceHeaders) {
      // 1. Skip verified exact duplicate entry
      if (DUPLICATE_SOURCE_PARTIDAS.has(header.cod_partida)) {
        auditReport.corrections.duplicateEntriesSkipped.push({
          cod_partida: header.cod_partida,
          fecha: header.fecha_str,
          correlativo: header.correlativo,
          monto: Number(header.cargo || 0),
          concepto: String(header.concepto || '').trim()
        });
        continue;
      }

      const rawLines = linesByPartida.get(header.cod_partida) || [];
      const sanitizedLines = [];

      for (const rawLine of rawLines) {
        const debitCents = Math.round(Number(rawLine.cargo || 0) * 100);
        const creditCents = Math.round(Number(rawLine.abono || 0) * 100);

        // 2. Remove zero-amount junk lines
        if (debitCents === 0 && creditCents === 0) {
          auditReport.corrections.zeroLinesRemoved.push({
            cod_partida: header.cod_partida,
            fecha: header.fecha_str,
            cod_cta: rawLine.cod_cta,
            concepto: String(rawLine.concepto || '').trim()
          });
          continue;
        }

        if (debitCents < 0 || creditCents < 0) {
          throw new Error(`Monto negativo detectado en partida ${header.cod_partida}, línea ${rawLine.corr}`);
        }
        if (debitCents > 0 && creditCents > 0) {
          throw new Error(`Débito y crédito simultáneos en partida ${header.cod_partida}, línea ${rawLine.corr}`);
        }

        // 3. Reclassify invalid/mis-mapped accounts
        const reclass = reclassifyLineAccount(rawLine);
        if (reclass.reason) {
          const key = `${rawLine.cod_cta}->${reclass.code}`;
          auditReport.corrections.accountReclassifications[key] =
            (auditReport.corrections.accountReclassifications[key] || 0) + 1;
        }

        if (!catalogByCode.has(reclass.code)) {
          throw new Error(`Cuenta ${reclass.code} no encontrada en catálogo 2026 (partida ${header.cod_partida})`);
        }
        if ((childrenByCode.get(reclass.code) || []).length > 0) {
          throw new Error(`Cuenta de mayor ${reclass.code} aún recibe movimiento en partida ${header.cod_partida}`);
        }

        usedAccountsIn2026.add(reclass.code);
        sanitizedLines.push({
          corr: rawLine.corr,
          originalCode: rawLine.cod_cta,
          resolvedCode: reclass.code,
          nom_cta: rawLine.nom_cta,
          concepto: String(rawLine.concepto || rawLine.nom_cta || '').trim() || null,
          cod_destino: rawLine.cod_destino,
          debitCents,
          creditCents
        });
      }

      if (sanitizedLines.length < 2) {
        throw new Error(`Partida ${header.cod_partida} tiene menos de 2 líneas válidas (${sanitizedLines.length})`);
      }

      // 4. Verify double-entry balance and repair rounding discrepancies
      let sumDebitCents = sanitizedLines.reduce((acc, l) => acc + l.debitCents, 0);
      let sumCreditCents = sanitizedLines.reduce((acc, l) => acc + l.creditCents, 0);
      const diffCents = sumDebitCents - sumCreditCents;

      if (diffCents !== 0) {
        if (Math.abs(diffCents) > 5) {
          throw new Error(
            `Descuadre mayor a $0.05 en partida ${header.cod_partida}: Debe=${(sumDebitCents / 100).toFixed(2)}, Haber=${(sumCreditCents / 100).toFixed(2)}`
          );
        }

        // Target the largest line on the side that differs from the exact header amount
        const cabTotalCents = Math.round(Number(header.cargo || 0) * 100);
        let targetLine = null;
        let adjustmentField = null;
        let adjustmentDeltaCents = 0;

        if (sumCreditCents === cabTotalCents && sumDebitCents !== cabTotalCents) {
          const debitLines = sanitizedLines.filter(l => l.debitCents > 0);
          debitLines.sort((a, b) => b.debitCents - a.debitCents);
          targetLine = debitLines[0];
          adjustmentField = 'debit';
          adjustmentDeltaCents = -diffCents;
          targetLine.debitCents += adjustmentDeltaCents;
        } else if (sumDebitCents === cabTotalCents && sumCreditCents !== cabTotalCents) {
          const creditLines = sanitizedLines.filter(l => l.creditCents > 0);
          creditLines.sort((a, b) => b.creditCents - a.creditCents);
          targetLine = creditLines[0];
          adjustmentField = 'credit';
          adjustmentDeltaCents = diffCents;
          targetLine.creditCents += adjustmentDeltaCents;
        } else {
          // Fallback: adjust largest debit line if debit < credit, else largest credit line
          if (diffCents < 0) {
            const debitLines = sanitizedLines.filter(l => l.debitCents > 0).sort((a, b) => b.debitCents - a.debitCents);
            targetLine = debitLines[0];
            adjustmentField = 'debit';
            adjustmentDeltaCents = -diffCents;
            targetLine.debitCents += adjustmentDeltaCents;
          } else {
            const creditLines = sanitizedLines.filter(l => l.creditCents > 0).sort((a, b) => b.creditCents - a.creditCents);
            targetLine = creditLines[0];
            adjustmentField = 'credit';
            adjustmentDeltaCents = diffCents;
            targetLine.creditCents += adjustmentDeltaCents;
          }
        }

        sumDebitCents = sanitizedLines.reduce((acc, l) => acc + l.debitCents, 0);
        sumCreditCents = sanitizedLines.reduce((acc, l) => acc + l.creditCents, 0);

        if (sumDebitCents !== sumCreditCents) {
          throw new Error(`Error al cuadrar partida ${header.cod_partida}`);
        }

        auditReport.corrections.unbalancedEntriesFixed.push({
          cod_partida: header.cod_partida,
          fecha: header.fecha_str,
          correlativo: header.correlativo,
          originalDiff: Number((diffCents / 100).toFixed(2)),
          adjustedAccount: targetLine.resolvedCode,
          adjustedSide: adjustmentField,
          delta: Number((adjustmentDeltaCents / 100).toFixed(2)),
          finalTotal: Number((sumDebitCents / 100).toFixed(2))
        });
      }

      if (sumDebitCents <= 0) {
        throw new Error(`Partida ${header.cod_partida} tiene monto total cero`);
      }

      const entryTypeId = resolveEntryTypeId(header.cod_tipo_partida);
      const branchId = resolveBranchId(header.concepto, sanitizedLines);
      const [yearStr, monthStr] = header.fecha_str.split('-');
      const status = header.anulada === 1 ? 'voided' : 'posted';

      preparedEntries.push({
        sourceCodPartida: header.cod_partida,
        sourceCorrelativo: header.correlativo,
        entryTypeId,
        branchId,
        dateIso: header.fecha_str,
        yearStr,
        monthStr,
        description: String(header.concepto || '').trim(),
        status,
        totalDebitCents: sumDebitCents,
        totalCreditCents: sumCreditCents,
        number: null,
        lines: sanitizedLines
      });
    }

    // 5. Assign unique, month-consistent correlativo numbers (YYMM####)
    const usedSeqByBucket = new Map();
    const maxSeqByBucket = new Map();
    const needsReassignment = [];

    // First pass: preserve valid non-colliding source correlativos
    for (const entry of preparedEntries) {
      const bucket = `${entry.entryTypeId}|${entry.yearStr}|${entry.monthStr}`;
      if (!usedSeqByBucket.has(bucket)) {
        usedSeqByBucket.set(bucket, new Set());
        maxSeqByBucket.set(bucket, 0);
      }
      const usedSet = usedSeqByBucket.get(bucket);
      const seq = parseMatchingMonthlySeq(entry.sourceCorrelativo, entry.monthStr);

      if (seq !== null && !usedSet.has(seq)) {
        usedSet.add(seq);
        if (seq > maxSeqByBucket.get(bucket)) maxSeqByBucket.set(bucket, seq);
        entry.number = formatMonthlyEntryNumber(entry.yearStr, entry.monthStr, seq);
      } else {
        needsReassignment.push({
          entry,
          bucket,
          reason: seq === null ? 'Correlativo fuera de mes/formato' : 'Correlativo duplicado en origen'
        });
      }
    }

    // Second pass: assign next available sequential number to colliding / mismatched entries
    for (const item of needsReassignment) {
      const { entry, bucket, reason } = item;
      const usedSet = usedSeqByBucket.get(bucket);
      let nextSeq = maxSeqByBucket.get(bucket) + 1;
      while (usedSet.has(nextSeq)) nextSeq++;
      usedSet.add(nextSeq);
      maxSeqByBucket.set(bucket, nextSeq);
      entry.number = formatMonthlyEntryNumber(entry.yearStr, entry.monthStr, nextSeq);

      auditReport.corrections.correlativosReassigned.push({
        cod_partida: entry.sourceCodPartida,
        fecha: entry.dateIso,
        entryTypeId: entry.entryTypeId,
        originalCorrelativo: entry.sourceCorrelativo,
        assignedNumber: entry.number,
        reason
      });
    }

    console.log(`Pre-validación exitosa: ${preparedEntries.length} partidas listas, 0 descuadres.`);
    console.log(`  - Partidas duplicadas omitidas:      ${auditReport.corrections.duplicateEntriesSkipped.length}`);
    console.log(`  - Partidas descuadradas corregidas:  ${auditReport.corrections.unbalancedEntriesFixed.length}`);
    console.log(`  - Reclasificaciones de cuentas:      ${JSON.stringify(auditReport.corrections.accountReclassifications)}`);
    console.log(`  - Líneas con monto $0.00 eliminadas: ${auditReport.corrections.zeroLinesRemoved.length}`);
    console.log(`  - Correlativos reasignados:          ${auditReport.corrections.correlativosReassigned.length}\n`);

    // -------------------------------------------------------------------------
    // BEGIN ATOMIC TRANSACTION ON db_sistema_saas
    // -------------------------------------------------------------------------
    await conn.beginTransaction();
    console.log('--- FASE 3: SINCRONIZACIÓN Y CORRECCIÓN DEL CATÁLOGO DE CUENTAS (EN TRANSACCIÓN) ---');

    const [existingSaasAccounts] = await conn.query(
      'SELECT id, TRIM(code) AS code, name, account_type_id, parent_id, allows_entries, active FROM chart_of_accounts WHERE company_id = ?',
      [TARGET_COMPANY_ID]
    );
    const existingByCode = new Map(existingSaasAccounts.map(a => [a.code, a]));
    const codeToIdMap = new Map(existingSaasAccounts.map(a => [a.code, a.id]));

    // Insert the missing accounts first in topological order (parents before children),
    // and collect only changed existing accounts for bulk UPDATE via ON DUPLICATE KEY UPDATE.
    const bulkUpdateRows = [];

    for (const acc of orderedCatalog) {
      const accountTypeId = resolveAccountTypeId(acc.cod_cta);
      const parentCode = resolvedParentCodeMap.get(acc.cod_cta);
      const parentId = parentCode ? (codeToIdMap.get(parentCode) || null) : null;
      const hasChildren = (childrenByCode.get(acc.cod_cta) || []).length > 0;
      const allowsEntries = !hasChildren && (acc.g_d_m === 'D' || usedAccountsIn2026.has(acc.cod_cta)) ? 1 : 0;

      const existing = existingByCode.get(acc.cod_cta);
      if (existing) {
        const typeChanged = Number(existing.account_type_id) !== accountTypeId;
        const parentChanged = (existing.parent_id ?? null) !== parentId;
        const nameChanged = String(existing.name || '').trim() !== acc.nom_cta;
        const allowsChanged = Number(existing.allows_entries) !== allowsEntries;
        const activeChanged = Number(existing.active) !== 1;

        if (typeChanged) auditReport.catalogStats.typeFixes++;
        if (String(existing.name || '').trim().toUpperCase() !== acc.nom_cta.toUpperCase()) {
          auditReport.catalogStats.nameUpdates++;
        }

        if (typeChanged || parentChanged || nameChanged || allowsChanged || activeChanged) {
          bulkUpdateRows.push([
            existing.id,
            TARGET_COMPANY_ID,
            accountTypeId,
            parentId,
            acc.cod_cta,
            acc.nom_cta,
            allowsEntries,
            1
          ]);
        }

        codeToIdMap.set(acc.cod_cta, existing.id);
        auditReport.catalogStats.updatedExisting++;
      } else {
        const [insRes] = await conn.query(`
          INSERT INTO chart_of_accounts (
            company_id, account_type_id, parent_id, code, name, description, allows_entries, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, 1, NOW(), NOW())
        `, [TARGET_COMPANY_ID, accountTypeId, parentId, acc.cod_cta, acc.nom_cta, allowsEntries]);

        codeToIdMap.set(acc.cod_cta, insRes.insertId);
        auditReport.catalogStats.insertedNew++;
      }
    }

    if (bulkUpdateRows.length > 0) {
      await conn.query(`
        INSERT INTO chart_of_accounts (
          id, company_id, account_type_id, parent_id, code, name, allows_entries, active
        ) VALUES ?
        ON DUPLICATE KEY UPDATE
          account_type_id = VALUES(account_type_id),
          parent_id = VALUES(parent_id),
          name = VALUES(name),
          allows_entries = VALUES(allows_entries),
          active = VALUES(active),
          updated_at = NOW()
      `, [bulkUpdateRows]);
    }

    console.log(`Catálogo sincronizado: ${auditReport.catalogStats.updatedExisting} verificadas (${bulkUpdateRows.length} actualizadas con IDs preservados), ${auditReport.catalogStats.insertedNew} nuevas insertadas.`);
    console.log(`  - Tipos de cuenta corregidos (4*/5*): ${auditReport.catalogStats.typeFixes}`);
    console.log(`  - Jerarquías padre corregidas:        ${auditReport.catalogStats.parentFixes}`);
    console.log(`  - Nombres actualizados a 2026:        ${auditReport.catalogStats.nameUpdates}\n`);

    // -------------------------------------------------------------------------
    // FASE 4: CLEAN PRE-EXISTING 2026 TEST/OVERLAPPING ENTRIES FOR COMPANY 1
    // -------------------------------------------------------------------------
    console.log('--- FASE 4: LIMPIEZA DE PARTIDAS PREVIAS DE PRUEBA/DUPLICADAS 2026 ---');

    const [preEntries] = await conn.query(
      'SELECT id, number, DATE_FORMAT(date, "%Y-%m-%d") AS d, description FROM accounting_entries WHERE company_id = ? AND YEAR(date) = ?',
      [TARGET_COMPANY_ID, FISCAL_YEAR]
    );
    if (preEntries.length > 0) {
      const preIds = preEntries.map(e => e.id);
      const [delLinesRes] = await conn.query('DELETE FROM accounting_entry_lines WHERE entry_id IN (?)', [preIds]);
      const [delEntriesRes] = await conn.query('DELETE FROM accounting_entries WHERE id IN (?) AND company_id = ?', [preIds, TARGET_COMPANY_ID]);
      auditReport.preExistingCleaned.linesDeleted = delLinesRes.affectedRows;
      auditReport.preExistingCleaned.entriesDeleted = delEntriesRes.affectedRows;
      console.log(`Eliminadas ${delEntriesRes.affectedRows} partidas previas (${delLinesRes.affectedRows} líneas) de 2026.`);
    }

    const [delCorrRes] = await conn.query(
      'DELETE FROM accounting_entry_correlativos WHERE company_id = ? AND year = ?',
      [TARGET_COMPANY_ID, FISCAL_YEAR]
    );
    auditReport.preExistingCleaned.correlativosDeleted = delCorrRes.affectedRows;

    // -------------------------------------------------------------------------
    // FASE 5: BATCH INSERT ENTRIES + EXACT (entry_type_id, number) -> id LOOKUP + BATCH LINES
    // -------------------------------------------------------------------------
    console.log('\n--- FASE 5: INSERCIÓN DE PARTIDAS CONTABLES 2026 ---');

    const ENTRY_BATCH_SIZE = 500;
    const LINE_BATCH_SIZE = 1500;
    let totalEntriesInserted = 0;
    let totalLinesInserted = 0;
    const now = new Date();

    for (let i = 0; i < preparedEntries.length; i += ENTRY_BATCH_SIZE) {
      const batch = preparedEntries.slice(i, i + ENTRY_BATCH_SIZE);
      const entryValues = batch.map(e => [
        TARGET_COMPANY_ID,
        e.branchId,
        e.entryTypeId,
        e.number,
        e.dateIso,
        e.description,
        e.status,
        e.totalDebitCents / 100,
        e.totalCreditCents / 100,
        CREATED_BY,
        now,
        now
      ]);

      await conn.query(`
        INSERT INTO accounting_entries (
          company_id, branch_id, entry_type_id, number, date, description,
          status, total_debit, total_credit, created_by, created_at, updated_at
        ) VALUES ?
      `, [entryValues]);

      totalEntriesInserted += batch.length;
    }

    // Fetch exact inserted IDs keyed by unique (entry_type_id, number) inside the same transaction
    const [insertedEntries] = await conn.query(`
      SELECT id, entry_type_id, number
      FROM accounting_entries
      WHERE company_id = ? AND YEAR(date) = ?
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    if (insertedEntries.length !== preparedEntries.length) {
      throw new Error(`Conteo inconsistente tras inserción: esperadas ${preparedEntries.length}, encontradas ${insertedEntries.length}`);
    }

    const entryKeyToId = new Map();
    for (const row of insertedEntries) {
      const k = `${row.entry_type_id}|${row.number}`;
      if (entryKeyToId.has(k)) {
        throw new Error(`Clave duplicada tras inserción de partidas: ${k}`);
      }
      entryKeyToId.set(k, row.id);
    }

    const allLineValues = [];
    for (const e of preparedEntries) {
      const entryId = entryKeyToId.get(`${e.entryTypeId}|${e.number}`);
      if (!entryId) {
        throw new Error(`No se encontró ID insertado para partida ${e.sourceCodPartida} (${e.entryTypeId}|${e.number})`);
      }
      for (const line of e.lines) {
        const accountId = codeToIdMap.get(line.resolvedCode);
        if (!accountId) {
          throw new Error(`Fallo de mapeo de cuenta ${line.resolvedCode} en partida ${e.sourceCodPartida}`);
        }
        allLineValues.push([
          entryId,
          accountId,
          line.concepto,
          line.debitCents / 100,
          line.creditCents / 100
        ]);
      }
    }

    for (let k = 0; k < allLineValues.length; k += LINE_BATCH_SIZE) {
      const chunk = allLineValues.slice(k, k + LINE_BATCH_SIZE);
      if (chunk.length > 0) {
        await conn.query(`
          INSERT INTO accounting_entry_lines (
            entry_id, account_id, description, debit, credit
          ) VALUES ?
        `, [chunk]);
        totalLinesInserted += chunk.length;
      }
    }

    console.log(`Insertadas ${totalEntriesInserted} partidas y ${totalLinesInserted} líneas exitosamente.\n`);

    // -------------------------------------------------------------------------
    // FASE 6: CORRELATIVOS & ACCOUNTING SETTINGS (FIRMAS)
    // -------------------------------------------------------------------------
    console.log('--- FASE 6: ACTUALIZACIÓN DE CORRELATIVOS Y FIRMAS CONTABLES ---');

    let correlativosUpdated = 0;
    for (const [bucket, maxSeq] of maxSeqByBucket.entries()) {
      const [entryTypeIdStr, yearStr, monthStr] = bucket.split('|');
      const nextNumber = maxSeq + 1; // accountingCorrelativos.service.js stores NEXT available sequence
      await conn.query(`
        INSERT INTO accounting_entry_correlativos (
          company_id, entry_type_id, year, month, current_number, updated_at
        ) VALUES (?, ?, ?, ?, ?, NOW())
        ON DUPLICATE KEY UPDATE current_number = VALUES(current_number), updated_at = NOW()
      `, [TARGET_COMPANY_ID, Number(entryTypeIdStr), Number(yearStr), Number(monthStr), nextNumber]);
      correlativosUpdated++;
    }
    console.log(`Actualizados ${correlativosUpdated} registros en accounting_entry_correlativos (próximo número = max + 1).`);

    // Update official firmas from db_sipe_conta.firmas_conta (preserving existing oficina_db_* and resultado_ejercicio_id)
    for (const f of sourceFirmas) {
      const roleUpper = String(f.puesto || '').toUpperCase();
      let key = null;
      if (roleUpper.includes('AUDITOR')) key = 'auditor_nombre';
      else if (roleUpper.includes('CONTADOR')) key = 'contador_nombre';

      if (key) {
        const cleanName = String(f.nom_firma || '').trim();
        await conn.query(`
          INSERT INTO accounting_settings (company_id, branch_id, setting_key, setting_value, created_at, updated_at)
          VALUES (?, 0, ?, ?, NOW(), NOW())
          ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()
        `, [TARGET_COMPANY_ID, key, cleanName]);
        console.log(`Firma actualizada: ${key} = ${cleanName}`);
      }
    }

    // Verify resultado_ejercicio_id points to 320202
    const resultadoId = codeToIdMap.get('320202');
    if (resultadoId) {
      await conn.query(`
        INSERT INTO accounting_settings (company_id, branch_id, setting_key, setting_value, created_at, updated_at)
        VALUES (?, 0, 'resultado_ejercicio_id', ?, NOW(), NOW())
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()
      `, [TARGET_COMPANY_ID, String(resultadoId)]);
      console.log(`Verificado resultado_ejercicio_id = ${resultadoId} (320202).`);
    }

    if (DRY_RUN) {
      const [[dryEntries]] = await conn.query(
        'SELECT COUNT(*) AS cnt, ROUND(SUM(total_debit), 2) AS d, ROUND(SUM(total_credit), 2) AS c FROM accounting_entries WHERE company_id = ? AND YEAR(date) = ?',
        [TARGET_COMPANY_ID, FISCAL_YEAR]
      );
      const [[dryLines]] = await conn.query(`
        SELECT COUNT(*) AS cnt, ROUND(SUM(l.debit), 2) AS d, ROUND(SUM(l.credit), 2) AS c
        FROM accounting_entry_lines l
        JOIN accounting_entries e ON l.entry_id = e.id
        WHERE e.company_id = ? AND YEAR(e.date) = ?
      `, [TARGET_COMPANY_ID, FISCAL_YEAR]);
      const [[dryUnbal]] = await conn.query(`
        SELECT COUNT(*) AS cnt FROM (
          SELECT e.id, ROUND(ABS(SUM(l.debit) - SUM(l.credit)), 2) AS diff,
                 ROUND(ABS(e.total_debit - SUM(l.debit)), 2) AS hdiff
          FROM accounting_entries e
          JOIN accounting_entry_lines l ON e.id = l.entry_id
          WHERE e.company_id = ? AND YEAR(e.date) = ?
          GROUP BY e.id, e.total_debit
          HAVING diff > 0 OR hdiff > 0
        ) t
      `, [TARGET_COMPANY_ID, FISCAL_YEAR]);
      const [[dryBank]] = await conn.query(`
        SELECT ROUND(SUM(l.debit) - SUM(l.credit), 2) AS bal
        FROM accounting_entry_lines l
        JOIN accounting_entries e ON l.entry_id = e.id
        JOIN chart_of_accounts a ON l.account_id = a.id
        WHERE e.company_id = ? AND a.code = '1101030103'
      `, [TARGET_COMPANY_ID]);

      console.log('\n[DRY-RUN] Verificación dentro de transacción:');
      console.log(`  Partidas: ${dryEntries.cnt} | Debe=$${dryEntries.d} | Haber=$${dryEntries.c}`);
      console.log(`  Líneas:   ${dryLines.cnt} | Debe=$${dryLines.d} | Haber=$${dryLines.c}`);
      console.log(`  Partidas descuadradas o desincronizadas: ${dryUnbal.cnt}`);
      console.log(`  Saldo final 1101030103 (Promerica): $${dryBank.bal}`);
      await conn.rollback();
      console.log('\n[DRY-RUN] ROLLBACK ejecutado. Ningún dato fue modificado.');
      return;
    }

    await conn.commit();
    console.log('\n===============================================================================');
    console.log('TRANSACCIÓN CONFIRMADA EXITOSAMENTE (COMMIT)');
    console.log('===============================================================================\n');

    // -------------------------------------------------------------------------
    // FASE 7: POST-MIGRATION INTEGRITY & OFFICIAL SAAS AUDIT VERIFICATION
    // -------------------------------------------------------------------------
    console.log('--- FASE 7: AUDITORÍA INTEGRAL POST-MIGRACIÓN ---');

    const [[finalAccs]] = await conn.query(
      'SELECT COUNT(*) AS total FROM chart_of_accounts WHERE company_id = ?',
      [TARGET_COMPANY_ID]
    );
    const [[finalEntries]] = await conn.query(`
      SELECT COUNT(*) AS total,
             DATE_FORMAT(MIN(date), '%Y-%m-%d') AS minDate,
             DATE_FORMAT(MAX(date), '%Y-%m-%d') AS maxDate,
             ROUND(SUM(total_debit), 2) AS sumDebit,
             ROUND(SUM(total_credit), 2) AS sumCredit
      FROM accounting_entries
      WHERE company_id = ? AND YEAR(date) = ?
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    const [[finalLines]] = await conn.query(`
      SELECT COUNT(*) AS totalLines,
             ROUND(SUM(l.debit), 2) AS sumDebit,
             ROUND(SUM(l.credit), 2) AS sumCredit
      FROM accounting_entry_lines l
      JOIN accounting_entries e ON l.entry_id = e.id
      WHERE e.company_id = ? AND YEAR(e.date) = ?
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    const [dupNumbers] = await conn.query(`
      SELECT entry_type_id, number, COUNT(*) AS cnt
      FROM accounting_entries
      WHERE company_id = ? AND YEAR(date) = ?
      GROUP BY entry_type_id, number
      HAVING cnt > 1
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    const [branchBreakdown] = await conn.query(`
      SELECT b.id, b.nombre AS sucursal, COUNT(e.id) AS partidas, ROUND(SUM(e.total_debit), 2) AS monto
      FROM accounting_entries e
      JOIN branches b ON e.branch_id = b.id
      WHERE e.company_id = ? AND YEAR(e.date) = ?
      GROUP BY b.id, b.nombre
      ORDER BY partidas DESC
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    const [typeBreakdown] = await conn.query(`
      SELECT et.code AS tipo, et.name AS nombre, COUNT(e.id) AS partidas, ROUND(SUM(e.total_debit), 2) AS monto
      FROM accounting_entries e
      JOIN entry_types et ON e.entry_type_id = et.id
      WHERE e.company_id = ? AND YEAR(e.date) = ?
      GROUP BY et.id, et.code, et.name
      ORDER BY et.id
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    const [monthBreakdown] = await conn.query(`
      SELECT MONTH(date) AS mes, COUNT(id) AS partidas,
             ROUND(SUM(total_debit), 2) AS debe, ROUND(SUM(total_credit), 2) AS haber,
             ROUND(SUM(total_debit) - SUM(total_credit), 2) AS diff
      FROM accounting_entries
      WHERE company_id = ? AND YEAR(date) = ?
      GROUP BY MONTH(date)
      ORDER BY mes
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    // Check accounting equation: Activo = Pasivo + Patrimonio + (Ingresos - Costos - Gastos)
    const [groupTotals] = await conn.query(`
      SELECT LEFT(a.code, 1) AS rubro, t.nature,
             ROUND(SUM(l.debit), 2) AS debe, ROUND(SUM(l.credit), 2) AS haber,
             ROUND(CASE WHEN t.nature = 'debit' THEN SUM(l.debit) - SUM(l.credit) ELSE SUM(l.credit) - SUM(l.debit) END, 2) AS saldo
      FROM accounting_entry_lines l
      JOIN accounting_entries e ON l.entry_id = e.id
      JOIN chart_of_accounts a ON l.account_id = a.id
      JOIN account_types t ON a.account_type_id = t.id
      WHERE e.company_id = ? AND e.status = 'posted' AND YEAR(e.date) = ?
      GROUP BY LEFT(a.code, 1), t.nature
      ORDER BY rubro
    `, [TARGET_COMPANY_ID, FISCAL_YEAR]);

    // Run official SaaS audit services
    const catalogAudit = await auditChartOfAccounts(TARGET_COMPANY_ID);
    const entriesAudit = await auditAccountingEntries(TARGET_COMPANY_ID, {
      startDate: `${FISCAL_YEAR}-01-01`,
      endDate: `${FISCAL_YEAR}-12-31`
    });

    console.log(`1. Catálogo final:          ${finalAccs.total} cuentas`);
    console.log(`2. Partidas 2026:           ${finalEntries.total} (${finalEntries.minDate} al ${finalEntries.maxDate})`);
    console.log(`3. Líneas 2026:             ${finalLines.totalLines}`);
    console.log(`4. Totales Cabecera:        Debe $${finalEntries.sumDebit} | Haber $${finalEntries.sumCredit}`);
    console.log(`5. Totales Líneas:          Debe $${finalLines.sumDebit} | Haber $${finalLines.sumCredit}`);
    console.log(`6. Números duplicados:      ${dupNumbers.length}`);
    console.log(`7. Auditoría Catálogo SaaS: Errores=${catalogAudit.counts.error}, Warnings=${catalogAudit.counts.warning}, Infos=${catalogAudit.counts.info}, HealthScore=${catalogAudit.summary.healthScore}`);
    console.log(`8. Auditoría Partidas SaaS: Errores=${entriesAudit.counts.error}, Warnings=${entriesAudit.counts.warning}, Infos=${entriesAudit.counts.info}`);

    console.log('\nDesglose por Sucursal:');
    console.table(branchBreakdown);
    console.log('Desglose por Tipo de Partida:');
    console.table(typeBreakdown);
    console.log('Desglose Mensual 2026:');
    console.table(monthBreakdown);
    console.log('Ecuación Contable por Rubro (Al 30/09/2026):');
    console.table(groupTotals);

    const activo = Number(groupTotals.find(g => g.rubro === '1')?.saldo || 0);
    const pasivo = Number(groupTotals.find(g => g.rubro === '2')?.saldo || 0);
    const patrimonio = Number(groupTotals.find(g => g.rubro === '3')?.saldo || 0);
    const ingresos = Number(groupTotals.find(g => g.rubro === '4')?.saldo || 0);
    const costosGastos = groupTotals
      .filter(g => g.rubro === '5' || g.rubro === '6')
      .reduce((s, g) => s + Number(g.saldo || 0), 0);
    const utilidad = Math.round((ingresos - costosGastos) * 100) / 100;
    const eqDiff = Math.round((activo - (pasivo + patrimonio + utilidad)) * 100) / 100;
    console.log(`Activo: $${activo.toFixed(2)} | Pasivo + Patrimonio + Utilidad: $${(pasivo + patrimonio + utilidad).toFixed(2)} | Utilidad Neta: $${utilidad.toFixed(2)} | Diferencia Ecuación: $${eqDiff.toFixed(2)}`);

    if (catalogAudit.counts.error > 0) {
      console.log('\nDetalle errores de catálogo:', catalogAudit.anomalies.filter(a => a.severity === 'error'));
    }
    if (entriesAudit.counts.error > 0) {
      console.log('\nDetalle errores de partidas:', entriesAudit.anomalies.filter(a => a.severity === 'error'));
    }

    // Write detailed correction log JSON if requested
    if (process.env.REPORT_JSON_PATH) {
      fs.writeFileSync(
        process.env.REPORT_JSON_PATH,
        JSON.stringify({
          auditReport,
          finalSummary: {
            accounts: finalAccs.total,
            entries: finalEntries,
            lines: finalLines,
            duplicateNumbers: dupNumbers.length,
            catalogAudit: catalogAudit.summary,
            entriesAudit: { overview: entriesAudit.overview, counts: entriesAudit.counts },
            accountingEquation: { activo, pasivo, patrimonio, ingresos, costosGastos, utilidad, eqDiff },
            branchBreakdown,
            typeBreakdown,
            monthBreakdown
          }
        }, null, 2),
        'utf8'
      );
    }

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\nPROCESO FINALIZADO EXITOSAMENTE EN ${durationSec} SEGUNDOS.`);
  } catch (err) {
    await conn.rollback();
    console.error('\nERROR EN LA MIGRACIÓN, SE EJECUTÓ ROLLBACK:', err.message);
    console.error(err.stack);
    process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

runMigration();
