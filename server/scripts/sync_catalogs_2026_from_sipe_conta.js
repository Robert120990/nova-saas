/**
 * Sipe Web SaaS - Chart of Accounts Sync Script (Fiscal Year 2026)
 * Synchronizes chart_of_accounts in db_sistema_saas from db_sipe_conta.catalogo_cuentas
 * (ejercicio = '2026') for:
 *   - Raul Rafael Sosa Castellanos (E-3 -> company_id = 2)
 *   - Inversiones Lil, S.A. de C.V. (E-5 -> company_id = 1)
 *   - Corina Margarita Mendez de Sosa (E-1 -> company_id = 8)
 *
 * Guarantees:
 *   - Source database (db_sipe_conta) is strictly read-only.
 *   - Existing chart_of_accounts.id values are strictly preserved.
 *   - Pre-existing SaaS-only accounts are never deleted.
 *   - All mutations execute inside a single atomic transaction per run.
 *
 * Usage:
 *   node server/scripts/sync_catalogs_2026_from_sipe_conta.js [--dry-run] [--backup-dir=<path>]
 */

const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const { auditChartOfAccounts } = require('../src/services/accounting/accountingAuditCatalog.service');

const FISCAL_YEAR = '2026';
const DRY_RUN = process.argv.includes('--dry-run');
const BACKUP_DIR_ARG = process.argv.find(arg => arg.startsWith('--backup-dir='));
const BACKUP_DIR = BACKUP_DIR_ARG ? BACKUP_DIR_ARG.slice('--backup-dir='.length).replace(/^["']|["']$/g, '') : null;

const COMPANY_TARGETS = [
  {
    label: 'Raúl Rafael Sosa Castellanos',
    sourceCompanyCode: 'E-3',
    targetCompanyId: 2,
    expectedNit: '0614-140268-004-3',
    costMode: 'rrs_corina'
  },
  {
    label: 'Inversiones Lil, S.A. de C.V.',
    sourceCompanyCode: 'E-5',
    targetCompanyId: 1,
    expectedNit: '0614-270114-103-3',
    costMode: 'inv_lil'
  },
  {
    label: 'Corina Margarita Mendez de Sosa',
    sourceCompanyCode: 'E-1',
    targetCompanyId: 8,
    expectedNit: '0614-250667-002-8',
    costMode: 'rrs_corina'
  }
];

/**
 * Resolve db_sistema_saas account_type_id from account code and company cost structure.
 * 1=Activo, 2=Pasivo, 3=Patrimonio, 4=Ingreso, 5=Costo, 6=Gasto.
 */
function resolveAccountTypeId(code, costMode) {
  const first = code.charAt(0);
  if (first === '1') return 1;
  if (first === '2') return 2;
  if (first === '3') return 3;
  if (first === '4') return 4;
  if (first === '5') {
    if (costMode === 'inv_lil') {
      return (code.startsWith('51') || code.startsWith('54')) ? 5 : 6;
    }
    return (
      code.startsWith('5101') ||
      code.startsWith('5102') ||
      code.startsWith('5103') ||
      code.startsWith('56')
    ) ? 5 : 6;
  }
  if (first === '6') return 6;
  if (first === '7') return 1;
  if (first === '8') return 2;
  return 1;
}

/**
 * Normalize account names by replacing non-breaking spaces and collapsing repeated whitespace.
 */
function cleanAccountName(name) {
  return String(name || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * Resolve the true parent account code in the 2026 source catalog.
 */
function resolveParentCode(acc, catalogByCode) {
  const code = acc.cod_cta;
  const dep = acc.dep_cta;

  if (!dep) return null;

  // Fix broken 'R' suffix references (e.g., 320301R / 320302R -> 3203R)
  if (!catalogByCode.has(dep) && catalogByCode.has(`${dep}R`)) {
    return `${dep}R`;
  }

  // Attach to closest existing non-detail ancestor between dep and code, skipping contra-account self-prefixes
  for (let len = code.length - 1; len > dep.length; len--) {
    const candidate = code.slice(0, len);
    if (code === `${candidate}R`) {
      continue;
    }
    const parentAcc = catalogByCode.get(candidate);
    if (parentAcc && parentAcc.g_d_m !== 'D' && candidate.startsWith(dep)) {
      return candidate;
    }
  }

  return catalogByCode.has(dep) ? dep : null;
}

/**
 * Topologically sort accounts so every parent is processed before its children, detecting any cycles.
 */
function sortCatalogTopologically(catalogByCode, resolvedParentCodeMap) {
  const ordered = [];
  const state = new Map(); // 0=unvisited, 1=visiting, 2=visited

  function visit(code) {
    const cur = state.get(code) || 0;
    if (cur === 2) return;
    if (cur === 1) {
      throw new Error(`Ciclo jerárquico detectado en el código contable "${code}"`);
    }

    state.set(code, 1);
    const parentCode = resolvedParentCodeMap.get(code);
    if (parentCode && catalogByCode.has(parentCode)) {
      visit(parentCode);
    }
    state.set(code, 2);
    ordered.push(catalogByCode.get(code));
  }

  for (const code of catalogByCode.keys()) {
    visit(code);
  }

  return ordered;
}

/**
 * Load, validate, and compute the sync plan for a single company target.
 */
async function prepareCompanySync(conn, target) {
  const [[company]] = await conn.query(
    'SELECT id, razon_social, nit, nrc FROM companies WHERE id = ?',
    [target.targetCompanyId]
  );
  if (!company) {
    throw new Error(`Empresa destino ID ${target.targetCompanyId} (${target.label}) no encontrada en db_sistema_saas.`);
  }
  if (String(company.nit || '').trim() !== target.expectedNit) {
    throw new Error(
      `NIT no coincide para empresa ID ${target.targetCompanyId}: esperado ${target.expectedNit}, encontrado ${company.nit}`
    );
  }

  const [rawSource] = await conn.query(`
    SELECT id_cta, TRIM(cod_cta) AS cod_cta, nom_cta, TRIM(dep_cta) AS dep_cta,
           nivel_cta, TRIM(g_d_m) AS g_d_m, TRIM(cod_tp_cta) AS cod_tp_cta
    FROM db_sipe_conta.catalogo_cuentas
    WHERE id_empresa = ? AND ejercicio = ?
    ORDER BY LENGTH(TRIM(cod_cta)) ASC, TRIM(cod_cta) ASC
  `, [target.sourceCompanyCode, FISCAL_YEAR]);

  if (!rawSource.length) {
    throw new Error(`No se encontraron cuentas en db_sipe_conta para ${target.sourceCompanyCode} ejercicio ${FISCAL_YEAR}.`);
  }

  const catalogByCode = new Map();
  for (const row of rawSource) {
    const code = String(row.cod_cta || '').trim();
    if (!code) {
      throw new Error(`Se encontró cod_cta vacío en ${target.sourceCompanyCode} ejercicio ${FISCAL_YEAR} (id_cta=${row.id_cta}).`);
    }
    if (catalogByCode.has(code)) {
      throw new Error(`Código duplicado "${code}" en db_sipe_conta (${target.sourceCompanyCode}, ${FISCAL_YEAR}).`);
    }
    catalogByCode.set(code, {
      cod_cta: code,
      nom_cta: cleanAccountName(row.nom_cta),
      dep_cta: String(row.dep_cta || '').trim(),
      g_d_m: String(row.g_d_m || '').trim().toUpperCase(),
      cod_tp_cta: String(row.cod_tp_cta || '').trim()
    });
  }

  const resolvedParentCodeMap = new Map();
  const childrenByCode = new Map();
  let parentResolutionFixes = 0;

  for (const acc of catalogByCode.values()) {
    const resolvedParent = resolveParentCode(acc, catalogByCode);
    resolvedParentCodeMap.set(acc.cod_cta, resolvedParent);
    if ((acc.dep_cta || null) !== resolvedParent) {
      parentResolutionFixes++;
    }
    if (resolvedParent) {
      if (!childrenByCode.has(resolvedParent)) childrenByCode.set(resolvedParent, []);
      childrenByCode.get(resolvedParent).push(acc.cod_cta);
    }
  }

  const orderedCatalog = sortCatalogTopologically(catalogByCode, resolvedParentCodeMap);

  const [existingAccounts] = await conn.query(`
    SELECT a.id, TRIM(a.code) AS code, a.code AS raw_code, a.name, a.account_type_id,
           a.parent_id, a.allows_entries, a.active,
           (SELECT COUNT(*) FROM accounting_entry_lines l WHERE l.account_id = a.id) AS entry_lines_cnt
    FROM chart_of_accounts a
    WHERE a.company_id = ?
    ORDER BY a.id ASC
  `, [target.targetCompanyId]);

  const existingByCode = new Map();
  for (const row of existingAccounts) {
    if (existingByCode.has(row.code)) {
      throw new Error(`Código duplicado "${row.code}" existente en SaaS para empresa ID ${target.targetCompanyId}.`);
    }
    existingByCode.set(row.code, row);
  }

  // Validate no parent account has existing accounting_entry_lines
  for (const acc of orderedCatalog) {
    const hasChildren = (childrenByCode.get(acc.cod_cta) || []).length > 0;
    const existing = existingByCode.get(acc.cod_cta);
    if (hasChildren && existing && Number(existing.entry_lines_cnt) > 0) {
      throw new Error(
        `La cuenta de mayor "${acc.cod_cta}" (${acc.nom_cta}) tiene ${existing.entry_lines_cnt} líneas en accounting_entry_lines en empresa ID ${target.targetCompanyId}.`
      );
    }
  }

  const saasOnlyAccounts = existingAccounts.filter(row => !catalogByCode.has(row.code));

  return {
    target,
    company,
    orderedCatalog,
    resolvedParentCodeMap,
    childrenByCode,
    existingAccounts,
    existingByCode,
    saasOnlyAccounts,
    parentResolutionFixes
  };
}

/**
 * Compute diff and optionally execute inserts/updates inside an active transaction.
 */
async function applyCompanySync(conn, plan, dryRun) {
  const {
    target,
    orderedCatalog,
    resolvedParentCodeMap,
    childrenByCode,
    existingByCode,
    saasOnlyAccounts,
    parentResolutionFixes
  } = plan;

  const stats = {
    sourceTotal: orderedCatalog.length,
    existingTotal: plan.existingAccounts.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    nameChanged: 0,
    parentChanged: 0,
    typeChanged: 0,
    allowsChanged: 0,
    activeRestored: 0,
    parentResolutionFixes,
    saasOnlyPreserved: saasOnlyAccounts.length
  };

  // Map code -> target id (synthetic negative ids during dry-run for newly inserted parents)
  const codeToIdMap = new Map();
  for (const [code, row] of existingByCode.entries()) {
    codeToIdMap.set(code, row.id);
  }
  let syntheticIdSeq = -1;

  for (const acc of orderedCatalog) {
    const code = acc.cod_cta;
    const accountTypeId = resolveAccountTypeId(code, target.costMode);
    const parentCode = resolvedParentCodeMap.get(code);
    const parentId = parentCode ? (codeToIdMap.get(parentCode) ?? null) : null;
    if (parentCode && parentId === null) {
      throw new Error(`No se resolvió parent_id para "${code}" -> padre "${parentCode}" en empresa ID ${target.targetCompanyId}.`);
    }

    const hasChildren = (childrenByCode.get(code) || []).length > 0;
    const existing = existingByCode.get(code);
    const existingLinesCnt = existing ? Number(existing.entry_lines_cnt || 0) : 0;
    const allowsEntries = !hasChildren && (acc.g_d_m === 'D' || existingLinesCnt > 0) ? 1 : 0;

    if (existing) {
      const codeDirty = existing.raw_code !== code;
      const typeDirty = Number(existing.account_type_id) !== accountTypeId;
      const parentDirty = (existing.parent_id ?? null) !== parentId;
      const nameDirty = String(existing.name || '') !== acc.nom_cta;
      const allowsDirty = Number(existing.allows_entries) !== allowsEntries;
      const activeDirty = Number(existing.active) !== 1;

      if (codeDirty || typeDirty || parentDirty || nameDirty || allowsDirty || activeDirty) {
        if (typeDirty) stats.typeChanged++;
        if (parentDirty) stats.parentChanged++;
        if (nameDirty) stats.nameChanged++;
        if (allowsDirty) stats.allowsChanged++;
        if (activeDirty) stats.activeRestored++;

        if (!dryRun) {
          await conn.query(`
            UPDATE chart_of_accounts
            SET code = ?, account_type_id = ?, parent_id = ?, name = ?, allows_entries = ?, active = 1, updated_at = NOW()
            WHERE id = ? AND company_id = ?
          `, [code, accountTypeId, parentId, acc.nom_cta, allowsEntries, existing.id, target.targetCompanyId]);
        }
        stats.updated++;
      } else {
        stats.unchanged++;
      }
      codeToIdMap.set(code, existing.id);
    } else {
      if (!dryRun) {
        const [insRes] = await conn.query(`
          INSERT INTO chart_of_accounts (
            company_id, account_type_id, parent_id, code, name, description, allows_entries, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, 1, NOW(), NOW())
        `, [target.targetCompanyId, accountTypeId, parentId, code, acc.nom_cta, allowsEntries]);
        codeToIdMap.set(code, insRes.insertId);
      } else {
        codeToIdMap.set(code, syntheticIdSeq--);
      }
      stats.inserted++;
    }
  }

  return stats;
}

async function run() {
  const startTime = Date.now();
  console.log('================================================================================');
  console.log(`SINCRONIZACIÓN DE CATÁLOGO DE CUENTAS ${FISCAL_YEAR} DESDE db_sipe_conta -> db_sistema_saas`);
  console.log(`Modo: ${DRY_RUN ? 'DRY-RUN (solo simulación, sin escritura)' : 'EJECUCIÓN REAL (transaccional)'}`);
  console.log('================================================================================\n');

  const conn = await pool.getConnection();
  try {
    // 1. Read and validate all three companies before any write
    const plans = [];
    for (const target of COMPANY_TARGETS) {
      const plan = await prepareCompanySync(conn, target);
      plans.push(plan);
    }

    // 2. Write pre-sync backups if requested and not in dry-run
    if (BACKUP_DIR && !DRY_RUN) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      for (const plan of plans) {
        const fileName = `chart_of_accounts_company_${plan.target.targetCompanyId}_${plan.target.sourceCompanyCode}_${ts}.json`;
        const fullPath = path.join(BACKUP_DIR, fileName);
        fs.writeFileSync(
          fullPath,
          JSON.stringify({
            timestamp: new Date().toISOString(),
            company: plan.company,
            sourceCompanyCode: plan.target.sourceCompanyCode,
            count: plan.existingAccounts.length,
            rows: plan.existingAccounts
          }, null, 2),
          'utf8'
        );
        console.log(`Respaldo previo guardado: ${fullPath}`);
      }
      console.log('');
    }

    // 3. Apply sync (atomic transaction on live run)
    if (!DRY_RUN) {
      await conn.beginTransaction();
    }

    const results = [];
    for (const plan of plans) {
      const stats = await applyCompanySync(conn, plan, DRY_RUN);
      results.push({ plan, stats });

      console.log(`[${plan.target.sourceCompanyCode} -> company_id=${plan.target.targetCompanyId}] ${plan.company.razon_social} (NIT: ${plan.company.nit})`);
      console.log(`  - Origen 2026: ${stats.sourceTotal} cuentas | Previas en SaaS: ${stats.existingTotal}`);
      console.log(`  - Insertadas nuevas: ${stats.inserted} | Actualizadas: ${stats.updated} | Sin cambios: ${stats.unchanged}`);
      console.log(`  - Detalle cambios: nombre=${stats.nameChanged}, padre=${stats.parentChanged}, tipo=${stats.typeChanged}, permite_asientos=${stats.allowsChanged}, reactivadas=${stats.activeRestored}`);
      console.log(`  - Ajustes jerarquía origen (R / nivel intermedio): ${stats.parentResolutionFixes}`);
      console.log(`  - Cuentas solo en SaaS preservadas: ${stats.saasOnlyPreserved}`);
      if (plan.saasOnlyAccounts.length > 0) {
        console.log(
          `    -> ${plan.saasOnlyAccounts.map(a => `${a.code} (${a.name}, líneas=${a.entry_lines_cnt})`).join('; ')}`
        );
      }
      console.log('');
    }

    if (!DRY_RUN) {
      await conn.commit();
      console.log('✅ Transacción confirmada exitosamente (COMMIT).\n');

      // 4. Post-commit verification via auditChartOfAccounts
      console.log('--- AUDITORÍA POST-SINCRONIZACIÓN (auditChartOfAccounts) ---');
      for (const { plan } of results) {
        const audit = await auditChartOfAccounts(plan.target.targetCompanyId);
        console.log(
          `company_id=${plan.target.targetCompanyId} (${plan.company.razon_social}): ` +
          `total=${audit.summary.totalAccounts}, activas=${audit.summary.activeAccounts}, ` +
          `detalle=${audit.summary.detailAccounts}, mayor=${audit.summary.parentAccounts}, ` +
          `errores=${audit.summary.errors}, advertencias=${audit.summary.warnings}, ` +
          `infos=${audit.summary.infos}, score=${audit.summary.healthScore}`
        );
        if (audit.summary.errors > 0) {
          throw new Error(`La auditoría reportó ${audit.summary.errors} errores en company_id=${plan.target.targetCompanyId}`);
        }
      }
    } else {
      console.log('ℹ️  Dry-run completado: no se realizaron cambios en la base de datos.');
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`\nProceso finalizado en ${elapsed}s.`);
  } catch (err) {
    if (!DRY_RUN) {
      await conn.rollback().catch(() => {});
    }
    console.error('\n❌ ERROR:', err.message);
    console.error(err.stack);
    process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

run();
