const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');

const SRC_CONFIG = {
    host: process.env.SIPE_DB_HOST || 'localhost',
    user: process.env.SIPE_DB_USER || 'sysadmin',
    password: process.env.SIPE_DB_PASSWORD,
    database: process.env.SIPE_DB_NAME || 'db_sipe_miraflores'
};

const TARGET_CONFIG = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
};

const COMPANY_ID = 8;
const TARGET_BRANCH_IDS = [4, 8];
const SRC_COMPANY = '002';
const PRICE_TYPE = '02';
const EXCLUDED_LINE_IDS = ['01', '02', '0122'];
const BATCH_SIZE = 500;

/**
 * Normalizes strings by stripping ASCII control characters and collapsing whitespace.
 */
const cleanText = (val) => {
    if (val === null || val === undefined) return '';
    return String(val)
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x1F\x7F]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

const normKey = (val) => cleanText(val).toLowerCase();

const num = (val) => {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
};

const entityKey = (row) => {
    const nit = normKey(row.nit);
    const nrc = normKey(row.nrc);
    const nombre = normKey(row.nombre);
    if (!nit && !nrc && !nombre) return null;
    return `${nit}|${nrc}|${nombre}`;
};

const isExcludedLineDesc = (desc) => {
    const upper = cleanText(desc).toUpperCase();
    return upper.includes('COMBUSTIBLE') || upper.includes('LUBRICANTE');
};

async function main() {
    if (!SRC_CONFIG.password) {
        throw new Error('SIPE_DB_PASSWORD environment variable is required to connect to the source database.');
    }

    const src = await mysql.createConnection({ ...SRC_CONFIG, multipleStatements: false });
    const dst = await mysql.createConnection(TARGET_CONFIG);
    console.log('Database connections established.');

    try {
        // 1. Pre-flight checks on target company and branches
        const [branches] = await dst.query(
            'SELECT id, nombre FROM branches WHERE company_id = ? AND id IN (?) ORDER BY id',
            [COMPANY_ID, TARGET_BRANCH_IDS]
        );
        if (branches.length !== TARGET_BRANCH_IDS.length) {
            throw new Error(
                `Expected ${TARGET_BRANCH_IDS.length} target branches (${TARGET_BRANCH_IDS.join(', ')}) for company ${COMPANY_ID}, found ${branches.length}.`
            );
        }
        console.log('Target branches verified:', branches.map(b => `${b.id}:${b.nombre}`).join(', '));

        const [[nonFuelCheck]] = await dst.query(
            `SELECT COUNT(*) AS cnt
             FROM products p
             LEFT JOIN product_categories c ON p.category_id = c.id
             WHERE p.company_id = ?
               AND (p.category_id IS NULL OR UPPER(COALESCE(c.name, '')) NOT IN ('COMBUSTIBLES', 'LUBRICANTES'))`,
            [COMPANY_ID]
        );
        if (nonFuelCheck.cnt > 100) {
            throw new Error(
                `Aborting: company ${COMPANY_ID} already has ${nonFuelCheck.cnt} non-fuel/non-lubricant products.`
            );
        }

        async function runSection(label, fn) {
            await dst.beginTransaction();
            try {
                const result = await fn();
                await dst.commit();
                console.log(`[OK] ${label}:`, JSON.stringify(result));
                return result;
            } catch (error) {
                await dst.rollback();
                throw new Error(`${label} failed: ${error.message}`);
            }
        }

        async function batchInsert(sql, rows) {
            if (!rows.length) return 0;
            let affected = 0;
            for (let i = 0; i < rows.length; i += BATCH_SIZE) {
                const [res] = await dst.query(sql, [rows.slice(i, i + BATCH_SIZE)]);
                affected += res.affectedRows;
            }
            return affected;
        }

        // 2. Load source data
        const [[allSrcLines], [srcProductsRaw], [srcPrices], [srcProviders], [srcExtraCodes]] = await Promise.all([
            src.query(
                'SELECT id, descripcion FROM tipos_linea WHERE id_empresa = ? ORDER BY id',
                [SRC_COMPANY]
            ),
            src.query(
                'SELECT * FROM productos WHERE id_empresa = ? AND id_linea NOT IN (?) ORDER BY id',
                [SRC_COMPANY, EXCLUDED_LINE_IDS]
            ),
            src.query(
                'SELECT id_producto, MAX(precio_con_iva) AS precio_con_iva FROM precios WHERE id_empresa = ? AND id_tipo_precio = ? GROUP BY id_producto',
                [SRC_COMPANY, PRICE_TYPE]
            ),
            src.query('SELECT codigo, nombre, nit, nrc FROM proveedores'),
            src.query('SELECT id_producto, codigo FROM productos_codigos WHERE id_empresa = ?', [SRC_COMPANY])
        ]);

        const excludedLineIds = new Set(EXCLUDED_LINE_IDS);
        const srcLines = [];
        for (const line of allSrcLines) {
            const lineId = cleanText(line.id);
            if (excludedLineIds.has(lineId) || isExcludedLineDesc(line.descripcion)) {
                excludedLineIds.add(lineId);
            } else {
                srcLines.push(line);
            }
        }

        const srcProducts = srcProductsRaw.filter(p => !excludedLineIds.has(cleanText(p.id_linea)));
        const priceBySrcProduct = new Map(srcPrices.map(r => [r.id_producto, Math.max(0, num(r.precio_con_iva))]));

        console.log(
            `Source loaded: ${srcLines.length} categories, ${srcProducts.length} products, ${srcPrices.length} prices (type ${PRICE_TYPE}), ${srcExtraCodes.length} extra codes.`
        );

        // 3. Categories section
        const [existingCategories] = await dst.query(
            'SELECT id, name FROM product_categories WHERE company_id = ?',
            [COMPANY_ID]
        );
        const categoryIdByName = new Map(
            existingCategories.map(c => [cleanText(c.name).toUpperCase(), c.id])
        );
        const queuedCategoryNames = new Set();
        const newCategories = [];
        const lineToCategoryName = new Map();

        for (const line of srcLines) {
            const lineId = cleanText(line.id);
            const name = cleanText(line.descripcion).toUpperCase().slice(0, 100);
            if (!name) continue;
            lineToCategoryName.set(lineId, name);
            if (!categoryIdByName.has(name) && !queuedCategoryNames.has(name)) {
                queuedCategoryNames.add(name);
                newCategories.push([name, COMPANY_ID]);
            }
        }

        await runSection('categories', async () => {
            const inserted = await batchInsert(
                'INSERT INTO product_categories (name, company_id) VALUES ?',
                newCategories
            );
            return { inserted, existing: srcLines.length - newCategories.length };
        });

        const [allCategories] = await dst.query(
            'SELECT id, name FROM product_categories WHERE company_id = ?',
            [COMPANY_ID]
        );
        for (const c of allCategories) {
            categoryIdByName.set(cleanText(c.name).toUpperCase(), c.id);
        }
        const categoryIdByLine = new Map();
        for (const [lineId, name] of lineToCategoryName.entries()) {
            categoryIdByLine.set(lineId, categoryIdByName.get(name) ?? null);
        }

        // 4. Optional provider mapping against existing company 8 providers
        const [dstProviders] = await dst.query(
            'SELECT id, nombre, nit, nrc FROM providers WHERE company_id = ?',
            [COMPANY_ID]
        );
        const dstProvByKey = new Map();
        const dstProvByNit = new Map();
        const dstProvByName = new Map();
        for (const prov of dstProviders) {
            const key = entityKey(prov);
            if (key && !dstProvByKey.has(key)) dstProvByKey.set(key, prov.id);
            const nit = normKey(prov.nit);
            if (nit && !dstProvByNit.has(nit)) dstProvByNit.set(nit, prov.id);
            const name = normKey(prov.nombre);
            if (name && !dstProvByName.has(name)) dstProvByName.set(name, prov.id);
        }

        const providerIdByCode = new Map();
        for (const sp of srcProviders) {
            const code = cleanText(sp.codigo);
            if (!code || providerIdByCode.has(code)) continue;
            const key = entityKey(sp);
            const matchedId =
                (key && dstProvByKey.get(key)) ||
                (normKey(sp.nit) && dstProvByNit.get(normKey(sp.nit))) ||
                (normKey(sp.nombre) && dstProvByName.get(normKey(sp.nombre))) ||
                null;
            if (matchedId) providerIdByCode.set(code, matchedId);
        }

        // 5. Products section
        const [existingProducts] = await dst.query(
            'SELECT codigo FROM products WHERE company_id = ?',
            [COMPANY_ID]
        );
        const usedCodesLower = new Set(existingProducts.map(p => normKey(p.codigo)));
        const productRefs = [];
        const newProductRows = [];
        let deduplicatedCodes = 0;

        for (const p of srcProducts) {
            const baseCode = (cleanText(p.codigo) || 'SIN-CODIGO').slice(0, 50);
            let finalCode = baseCode;
            if (usedCodesLower.has(finalCode.toLowerCase())) {
                deduplicatedCodes++;
                let suffix = 2;
                do {
                    const suffixStr = `-${suffix++}`;
                    finalCode = `${baseCode.slice(0, 50 - suffixStr.length)}${suffixStr}`;
                } while (usedCodesLower.has(finalCode.toLowerCase()));
            }
            usedCodesLower.add(finalCode.toLowerCase());

            const cleanDesc = cleanText(p.descripcion);
            const name = (cleanDesc || finalCode).slice(0, 255);
            const description = cleanDesc.slice(0, 255);
            const barcode = cleanText(p.barra).slice(0, 50) || null;
            const rawUnit = cleanText(p.id_unidades);
            const unitMeasure = rawUnit === '22' ? '55' : (rawUnit || '59');
            const isExempt = Number(p.es_exento) ? 1 : 0;
            const cost = Math.max(0, num(p.costo));
            const categoryId = categoryIdByLine.get(cleanText(p.id_linea)) ?? null;
            const providerId = providerIdByCode.get(cleanText(p.cod_proveedor)) ?? null;
            const price = priceBySrcProduct.has(p.id) ? priceBySrcProduct.get(p.id) : 0;

            productRefs.push({
                srcId: p.id,
                finalCode,
                price
            });

            newProductRows.push([
                COMPANY_ID,
                finalCode,
                name,
                description,
                barcode,
                isExempt,
                1, // tipo_operacion
                0, // tipo_combustible (explicitly 0 for non-fuel products)
                cost,
                0, // stock_minimo
                1, // permitir_existencia_negativa
                unitMeasure,
                '1', // tipo_item (CAT-011: Bienes)
                categoryId,
                providerId,
                'activo',
                1 // afecta_inventario
            ]);
        }

        await runSection('products', async () => {
            const inserted = await batchInsert(
                `INSERT INTO products (
                    company_id, codigo, nombre, descripcion, codigo_barra, es_exento,
                    tipo_operacion, tipo_combustible, costo, stock_minimo,
                    permitir_existencia_negativa, unidad_medida, tipo_item,
                    category_id, provider_id, status, afecta_inventario
                ) VALUES ?`,
                newProductRows
            );
            return { inserted, deduplicatedCodes };
        });

        // 6. Branch availability & equal prices across both branches
        const [allDstProducts] = await dst.query(
            'SELECT id, codigo, codigo_barra FROM products WHERE company_id = ?',
            [COMPANY_ID]
        );
        const productIdByCode = new Map(allDstProducts.map(p => [cleanText(p.codigo), p.id]));

        const branchRows = [];
        const priceRows = [];
        const srcIdToProductId = new Map();

        for (const ref of productRefs) {
            const productId = productIdByCode.get(ref.finalCode);
            if (!productId) {
                throw new Error(`Inserted product code "${ref.finalCode}" was not found after insert.`);
            }
            srcIdToProductId.set(ref.srcId, productId);
            for (const branchId of TARGET_BRANCH_IDS) {
                branchRows.push([productId, branchId]);
                priceRows.push([productId, branchId, ref.price]);
            }
        }

        await runSection('product_branch', async () => {
            const inserted = await batchInsert(
                'INSERT IGNORE INTO product_branch (product_id, branch_id) VALUES ?',
                branchRows
            );
            return { rows: branchRows.length, affected: inserted };
        });

        await runSection('product_branch_prices', async () => {
            const inserted = await batchInsert(
                `INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario)
                 VALUES ?
                 ON DUPLICATE KEY UPDATE precio_unitario = VALUES(precio_unitario)`,
                priceRows
            );
            return { rows: priceRows.length, affected: inserted };
        });

        // 7. Additional barcodes (product_barcodes)
        const [existingBarcodes] = await dst.query(
            'SELECT barcode FROM product_barcodes WHERE company_id = ?',
            [COMPANY_ID]
        );
        const reservedBarcodes = new Set();
        for (const p of allDstProducts) {
            const c = normKey(p.codigo);
            const b = normKey(p.codigo_barra);
            if (c) reservedBarcodes.add(c);
            if (b) reservedBarcodes.add(b);
        }
        for (const eb of existingBarcodes) {
            const b = normKey(eb.barcode);
            if (b) reservedBarcodes.add(b);
        }

        const barcodeRows = [];
        for (const ec of srcExtraCodes) {
            const productId = srcIdToProductId.get(ec.id_producto);
            if (!productId) continue;
            const altCode = cleanText(ec.codigo).slice(0, 100);
            if (!altCode) continue;
            const key = altCode.toLowerCase();
            if (reservedBarcodes.has(key)) continue;
            reservedBarcodes.add(key);
            barcodeRows.push([COMPANY_ID, productId, altCode, 'Migrado SIPE Miraflores']);
        }

        await runSection('product_barcodes', async () => {
            const inserted = await batchInsert(
                'INSERT IGNORE INTO product_barcodes (company_id, product_id, barcode, description) VALUES ?',
                barcodeRows
            );
            return { rows: barcodeRows.length, affected: inserted };
        });

        // 8. Final verification summary
        const [[totalProds]] = await dst.query(
            'SELECT COUNT(*) AS cnt FROM products WHERE company_id = ?',
            [COMPANY_ID]
        );
        const [[totalCats]] = await dst.query(
            'SELECT COUNT(*) AS cnt FROM product_categories WHERE company_id = ?',
            [COMPANY_ID]
        );
        const [branchCounts] = await dst.query(
            `SELECT pb.branch_id, b.nombre AS branch_name, COUNT(*) AS products_count
             FROM product_branch pb
             JOIN products p ON p.id = pb.product_id
             JOIN branches b ON b.id = pb.branch_id
             WHERE p.company_id = ? AND pb.branch_id IN (?)
             GROUP BY pb.branch_id, b.nombre
             ORDER BY pb.branch_id`,
            [COMPANY_ID, TARGET_BRANCH_IDS]
        );
        const [priceCounts] = await dst.query(
            `SELECT pbp.branch_id, COUNT(*) AS prices_count
             FROM product_branch_prices pbp
             JOIN products p ON p.id = pbp.product_id
             WHERE p.company_id = ? AND pbp.branch_id IN (?)
             GROUP BY pbp.branch_id
             ORDER BY pbp.branch_id`,
            [COMPANY_ID, TARGET_BRANCH_IDS]
        );

        console.log('\n===== VERIFICATION SUMMARY =====');
        console.log(JSON.stringify({
            companyId: COMPANY_ID,
            migratedProducts: productRefs.length,
            deduplicatedCodes,
            totalCompanyProducts: totalProds.cnt,
            totalCompanyCategories: totalCats.cnt,
            branchCounts,
            priceCounts,
            extraBarcodesInserted: barcodeRows.length
        }, null, 2));
    } finally {
        await src.end();
        await dst.end();
    }
}

main().catch(err => {
    console.error('FATAL ERROR:', err.message);
    process.exit(1);
});
