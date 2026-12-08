/**
 * Migration v324: Load missing non-fuel, non-lubricant products from
 * localhost db_sipe_costa (id_empresa = '008') into db_sistema_saas
 * (company_id = 8, Corina Margarita Mendez de Sosa) with prices and
 * availability in both Puma Miraflores (branch_id = 4) and
 * Puma Costa del Sol (branch_id = 8).
 *
 * Rules:
 * - Excludes fuels and lubricants (es_combustible = 1 or id_linea in '01', '02', '0122').
 * - Excludes products whose trimmed codigo already exists in company_id = 8 (case-insensitive).
 * - Excludes products whose trimmed descripcion matches an existing product nombre in company_id = 8 (case-insensitive).
 * - Excludes products whose resolved price is <= 0.
 * - Does not modify existing products or their current branch assignments.
 * - Source price priority: '02' (Tienda) > '01' (Pista) > '03' (Oficina) > precio_sugerido.
 */

const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../server/.env') });

const SOURCE_COMPANY_ID = '008';
const TARGET_COMPANY_ID = 8;
const TARGET_BRANCH_IDS = [4, 8]; // 4 = Puma Miraflores, 8 = Puma Costa del Sol
const CHUNK_SIZE = 500;

const clean = (value) => {
    const str = String(value ?? '').trim();
    return str === '' || str === '-' ? '' : str;
};

/**
 * Resolves the source price with IVA using priority:
 * '02' (Tienda) > '01' (Pista) > '03' (Oficina) > precio_sugerido.
 */
function buildPriceResolver(priceRows) {
    const pricesByProduct = new Map();
    for (const row of priceRows) {
        if (!pricesByProduct.has(row.id_producto)) {
            pricesByProduct.set(row.id_producto, {});
        }
        pricesByProduct.get(row.id_producto)[row.id_tipo_precio] = parseFloat(row.precio_con_iva) || 0;
    }

    return (product) => {
        const map = pricesByProduct.get(product.id) || {};
        if (map['02'] > 0) return map['02'];
        if (map['01'] > 0) return map['01'];
        if (map['03'] > 0) return map['03'];
        return parseFloat(product.precio_sugerido) || 0;
    };
}

/**
 * Maps source product lines (tipos_linea) to target product_categories by name,
 * creating any missing category inside the active transaction.
 */
async function resolveCategories(conn, sourceDb, candidates) {
    const usedLineIds = [...new Set(candidates.map((p) => clean(p.id_linea)).filter(Boolean))];
    const [sourceLines] = await sourceDb.query(
        'SELECT id, descripcion FROM tipos_linea WHERE id_empresa = ?',
        [SOURCE_COMPANY_ID]
    );
    const lineNameById = new Map(sourceLines.map((l) => [clean(l.id), clean(l.descripcion)]));

    const [existingCats] = await conn.query(
        'SELECT id, name FROM product_categories WHERE company_id = ?',
        [TARGET_COMPANY_ID]
    );
    const catIdByName = new Map(existingCats.map((c) => [clean(c.name).toUpperCase(), c.id]));

    const categoryByLine = new Map();
    let createdCategories = 0;

    for (const lineId of usedLineIds) {
        const name = lineNameById.get(lineId);
        if (!name) continue;

        const key = name.toUpperCase();
        if (catIdByName.has(key)) {
            categoryByLine.set(lineId, catIdByName.get(key));
            continue;
        }

        const [res] = await conn.query(
            'INSERT INTO product_categories (company_id, name, description) VALUES (?, ?, ?)',
            [TARGET_COMPANY_ID, name, '']
        );
        catIdByName.set(key, res.insertId);
        categoryByLine.set(lineId, res.insertId);
        createdCategories++;
    }

    return { categoryByLine, createdCategories };
}

async function runMigration() {
    const sourcePassword = process.env.SIPE_COSTA_PASSWORD || '';
    if (!sourcePassword) {
        throw new Error('SIPE_COSTA_PASSWORD environment variable is required to connect to db_sipe_costa.');
    }

    const sourceDb = await mysql.createConnection({
        host: process.env.SIPE_COSTA_HOST || 'localhost',
        user: process.env.SIPE_COSTA_USER || 'sysadmin',
        password: sourcePassword,
        database: process.env.SIPE_COSTA_DB || 'db_sipe_costa',
    });

    const targetPool = await mysql.createPool({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
    });

    const conn = await targetPool.getConnection();

    try {
        console.log(
            `Loading missing products from ${process.env.SIPE_COSTA_DB || 'db_sipe_costa'} (id_empresa=${SOURCE_COMPANY_ID}) ` +
            `into SaaS company_id=${TARGET_COMPANY_ID} (branches: ${TARGET_BRANCH_IDS.join(', ')})...`
        );

        const [candidates] = await sourceDb.query(
            `SELECT p.id, p.codigo, p.barra, p.descripcion, p.factor, p.id_unidades, p.es_exento,
                    p.precio_sugerido, p.costo, p.id_linea, p.id_sublinea, p.iva
             FROM productos p
             WHERE p.id_empresa = ?
               AND p.es_combustible = 0
               AND p.id_linea NOT IN ('01', '02', '0122')
             ORDER BY p.codigo`,
            [SOURCE_COMPANY_ID]
        );
        console.log(`Source non-fuel/non-lubricant candidates: ${candidates.length}`);

        const [priceRowsExt] = await sourceDb.query(
            'SELECT id_producto, id_tipo_precio, precio_con_iva FROM precios WHERE id_empresa = ?',
            [SOURCE_COMPANY_ID]
        );
        const resolvePrice = buildPriceResolver(priceRowsExt);

        await conn.beginTransaction();

        const { categoryByLine, createdCategories } = await resolveCategories(conn, sourceDb, candidates);
        console.log(`Categories created: ${createdCategories}`);

        const [existingProducts] = await conn.query(
            'SELECT id, codigo, nombre FROM products WHERE company_id = ?',
            [TARGET_COMPANY_ID]
        );
        const existingCodes = new Set(existingProducts.map((p) => clean(p.codigo).toUpperCase()).filter(Boolean));
        const existingNames = new Set(existingProducts.map((p) => clean(p.nombre).toUpperCase()).filter(Boolean));

        const newProducts = [];
        let skippedNoCode = 0;
        let skippedByCode = 0;
        let skippedByName = 0;
        let skippedZeroPrice = 0;

        for (const p of candidates) {
            const codigo = clean(p.codigo);
            if (!codigo) {
                skippedNoCode++;
                continue;
            }

            const codeKey = codigo.toUpperCase();
            if (existingCodes.has(codeKey)) {
                skippedByCode++;
                continue;
            }

            const nombre = clean(p.descripcion);
            if (nombre && existingNames.has(nombre.toUpperCase())) {
                skippedByName++;
                continue;
            }

            const price = resolvePrice(p);
            if (!(price > 0)) {
                skippedZeroPrice++;
                continue;
            }

            existingCodes.add(codeKey);
            const finalName = nombre || codigo;
            newProducts.push({
                codigo,
                nombre: finalName,
                codigoBarra: clean(p.barra) || codigo,
                descripcion: finalName,
                unidadMedida: clean(p.id_unidades) || '59',
                esExento: p.es_exento ? 1 : 0,
                tipoOperacion: p.es_exento ? 2 : 1,
                categoryId: categoryByLine.get(clean(p.id_linea)) || null,
                costo: parseFloat(p.costo) || 0,
                price,
            });
        }

        console.log(
            `Filter summary -> new: ${newProducts.length}, skippedByCode: ${skippedByCode}, ` +
            `skippedByName: ${skippedByName}, skippedZeroPrice: ${skippedZeroPrice}, skippedNoCode: ${skippedNoCode}`
        );

        const PRODUCT_COLS =
            'company_id, codigo, nombre, codigo_barra, descripcion, unidad_medida, tipo_item, provider_id, ' +
            'es_exento, tipo_operacion, tipo_combustible, category_id, status, afecta_inventario, costo, ' +
            'stock_minimo, permitir_existencia_negativa';

        const branchRows = [];
        const priceRows = [];

        for (let i = 0; i < newProducts.length; i += CHUNK_SIZE) {
            const chunk = newProducts.slice(i, i + CHUNK_SIZE);
            const placeholders = chunk
                .map(() => "(?, ?, ?, ?, ?, ?, '1', NULL, ?, ?, 0, ?, 'activo', 1, ?, 0, 1)")
                .join(', ');
            const params = [];
            for (const np of chunk) {
                params.push(
                    TARGET_COMPANY_ID,
                    np.codigo,
                    np.nombre,
                    np.codigoBarra,
                    np.descripcion,
                    np.unidadMedida,
                    np.esExento,
                    np.tipoOperacion,
                    np.categoryId,
                    np.costo
                );
            }

            await conn.query(`INSERT INTO products (${PRODUCT_COLS}) VALUES ${placeholders}`, params);

            const chunkCodes = chunk.map((np) => np.codigo);
            const [insertedRows] = await conn.query(
                'SELECT id, codigo FROM products WHERE company_id = ? AND codigo IN (?)',
                [TARGET_COMPANY_ID, chunkCodes]
            );
            const insertedIdByCode = new Map(insertedRows.map((r) => [clean(r.codigo).toUpperCase(), r.id]));

            for (const np of chunk) {
                const productId = insertedIdByCode.get(np.codigo.toUpperCase());
                if (!productId) {
                    throw new Error(`Failed to retrieve inserted product ID for codigo=${np.codigo}`);
                }
                for (const branchId of TARGET_BRANCH_IDS) {
                    branchRows.push([productId, branchId]);
                    priceRows.push([productId, branchId, np.price]);
                }
            }
        }

        for (let i = 0; i < branchRows.length; i += CHUNK_SIZE) {
            const chunk = branchRows.slice(i, i + CHUNK_SIZE);
            const placeholders = chunk.map(() => '(?, ?)').join(', ');
            const params = chunk.flat();
            await conn.query(`INSERT INTO product_branch (product_id, branch_id) VALUES ${placeholders}`, params);
        }

        for (let i = 0; i < priceRows.length; i += CHUNK_SIZE) {
            const chunk = priceRows.slice(i, i + CHUNK_SIZE);
            const placeholders = chunk.map(() => '(?, ?, ?)').join(', ');
            const params = chunk.flat();
            await conn.query(
                `INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario) VALUES ${placeholders}`,
                params
            );
        }

        await conn.commit();

        console.log(
            `Inserted -> products: ${newProducts.length}, product_branch: ${branchRows.length}, ` +
            `product_branch_prices: ${priceRows.length}`
        );

        const [summary] = await targetPool.query(
            `SELECT
                (SELECT COUNT(*) FROM products WHERE company_id = ?) AS total_products,
                (SELECT COUNT(*) FROM product_branch WHERE branch_id = ?) AS branch_4_availability,
                (SELECT COUNT(*) FROM product_branch WHERE branch_id = ?) AS branch_8_availability,
                (SELECT COUNT(*) FROM product_branch_prices WHERE branch_id = ?) AS branch_4_prices,
                (SELECT COUNT(*) FROM product_branch_prices WHERE branch_id = ?) AS branch_8_prices`,
            [TARGET_COMPANY_ID, TARGET_BRANCH_IDS[0], TARGET_BRANCH_IDS[1], TARGET_BRANCH_IDS[0], TARGET_BRANCH_IDS[1]]
        );
        console.log('Post-migration totals (company_id=8):', JSON.stringify(summary[0]));
        console.log('Migration v324 completed successfully.');
    } catch (error) {
        await conn.rollback();
        console.error('Migration v324 failed, rolled back:', error);
        process.exitCode = 1;
    } finally {
        conn.release();
        await sourceDb.end();
        await targetPool.end();
    }
}

runMigration();
