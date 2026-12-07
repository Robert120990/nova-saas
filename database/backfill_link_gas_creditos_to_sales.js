const pool = require('../server/src/config/db');
const { reconcileGasCreditosWithSales } = require('../server/src/services/gasCloseout/gasCreditoSaleLink.service');

/**
 * Historical backfill CLI script to link closeout credit vouchers to matching same-day credit DTEs.
 * Usage:
 *   node database/backfill_link_gas_creditos_to_sales.js --dry-run
 *   node database/backfill_link_gas_creditos_to_sales.js --apply [--company=8] [--branch=4] [--from=2026-10-01]
 */
function parseArgs(argv) {
    const opts = {
        apply: false,
        companyId: null,
        branchId: null,
        startDate: '2026-10-01'
    };
    for (const arg of argv.slice(2)) {
        if (arg === '--apply') opts.apply = true;
        else if (arg === '--dry-run') opts.apply = false;
        else if (arg.startsWith('--company=')) opts.companyId = Number(arg.split('=')[1]) || null;
        else if (arg.startsWith('--branch=')) opts.branchId = Number(arg.split('=')[1]) || null;
        else if (arg.startsWith('--from=')) opts.startDate = arg.split('=')[1] || null;
    }
    return opts;
}

async function main() {
    const opts = parseArgs(process.argv);
    const dryRun = !opts.apply;

    console.log(`=== Backfill Gas Closeout Creditos -> DTE Sales (${dryRun ? 'DRY RUN' : 'APPLY MODE'}) ===`);
    console.log('Filters:', {
        companyId: opts.companyId || 'ALL',
        branchId: opts.branchId || 'ALL',
        startDate: opts.startDate || 'ALL'
    });

    const summary = await reconcileGasCreditosWithSales({
        companyId: opts.companyId,
        branchId: opts.branchId,
        startDate: opts.startDate,
        dryRun,
        linkedBy: 'auto_backfill'
    });

    console.log(`\nMatched DTE sales: ${summary.matchedSalesCount}`);
    console.log(`Linked closeout vouchers: ${summary.linkedValesCount}`);
    console.log(`Skipped vouchers with existing CxC payments: ${summary.skippedWithPaymentsCount}`);

    if (summary.matches.length > 0) {
        console.log('\n--- Matched Sales ---');
        for (const m of summary.matches) {
            console.log(`  sale#${m.sale_id} | ${m.fecha} | cust=${m.customer_id} | ${m.numero_control} | $${Number(m.total_pagar).toFixed(2)} | rule=${m.rule} | vales=${m.vale_ids.length} [${m.vale_ids.join(',')}]`);
        }
    }

    if (summary.skippedWithPayments.length > 0) {
        console.log('\n--- Skipped Vouchers (Have Existing CxC Payments) ---');
        for (const s of summary.skippedWithPayments) {
            console.log(`  credito#${s.credito_id} | ${s.fecha_turno} | cust=${s.customer_id} | doc=${s.documento} | $${Number(s.monto).toFixed(2)} (abonado=$${Number(s.abonado).toFixed(2)})`);
        }
    }

    if (summary.unmatchedSales.length > 0) {
        console.log('\n--- Unmatched Credit Sales ---');
        for (const u of summary.unmatchedSales) {
            console.log(`  sale#${u.sale_id} | ${u.fecha} | cust=${u.customer_id} | ${u.numero_control} | ${u.producto} | qty=${u.qty} | $${Number(u.total_pagar).toFixed(2)}`);
        }
    }
}

main()
    .then(async () => {
        await pool.end();
        process.exit(0);
    })
    .catch(async (err) => {
        console.error('Backfill failed:', err);
        try { await pool.end(); } catch { /* ignore */ }
        process.exit(1);
    });
