const pool = require('../config/db');
const {
    sanitizeBarcodeInput,
    isValidGtin,
    buildBarcodeLookupCandidates,
    pickBestMatchedProduct,
} = require('../utils/barcodeLookupHelper');

const resolveBranchOmitCheckDigit = async (companyId, branchId, explicitFlag) => {
    if (explicitFlag !== undefined && explicitFlag !== null && explicitFlag !== '') {
        const normalized = String(explicitFlag).trim().toLowerCase();
        if (normalized === '1' || normalized === 'true') return true;
        if (normalized === '0' || normalized === 'false') return false;
    }
    if (!branchId) return false;
    const [rows] = await pool.query(
        'SELECT omitir_digito_verificador FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
        [branchId, companyId]
    );
    return !!rows[0]?.omitir_digito_verificador;
};

const getProducts = async (req, res) => {
    try {
        const { search, page = 1, limit = 15, branch_id, pos_id, category_id, category_ids, status } = req.query;
        const offset = (page - 1) * limit;

        let query = `
            SELECT DISTINCT p.id, p.company_id, p.codigo, p.codigo_barra, p.nombre, p.descripcion,
                   p.costo, p.unidad_medida, p.tipo_item, p.category_id, p.provider_id,
                   p.tipo_combustible, p.tipo_operacion, p.stock_minimo, p.afecta_inventario,
                   p.permitir_existencia_negativa, p.discount_from_id, p.status, p.created_at,
                   COALESCE(pbp.precio_unitario, 0) as precio_unitario,
                   c.name as category_name, p2.nombre as discount_from_name,
                   pr.nombre as provider_name
            FROM products p
            LEFT JOIN product_categories c ON p.category_id = c.id
            LEFT JOIN products p2 ON p.discount_from_id = p2.id
            LEFT JOIN providers pr ON p.provider_id = pr.id
        `;
        let params = [];

        if (branch_id) {
            query += ` JOIN product_branch pb ON p.id = pb.product_id`;
            query += ` LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?`;
            params.push(branch_id);
        } else {
            query += ` LEFT JOIN product_branch_prices pbp ON FALSE`;
        }

        if (pos_id) {
            query += ` LEFT JOIN product_pos pp ON p.id = pp.product_id`;
        }

        query += ` WHERE p.company_id = ?`;
        params.push(req.company_id);

        if (branch_id) {
            query += ` AND pb.branch_id = ?`;
            params.push(branch_id);
        }

        if (pos_id) {
            query += ` AND (pp.pos_id = ? OR pp.pos_id IS NULL)`;
            params.push(pos_id);
        }

        const rawSearch = sanitizeBarcodeInput(search);
        const tokens = rawSearch ? rawSearch.split(/\s+/).filter(Boolean) : [];
        let normBarcodeCandidates = [];
        if (tokens.length === 1 && /^\d{6,14}$/.test(tokens[0])) {
            const omitCheckDigit = await resolveBranchOmitCheckDigit(req.company_id, branch_id, undefined);
            normBarcodeCandidates = buildBarcodeLookupCandidates(tokens[0], { omitCheckDigit }).map(c => c.code);
        }

        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i];
            const tokTerm = `%${tok}%`;
            if (tokens.length === 1 && i === 0 && normBarcodeCandidates.length > 1) {
                query += ` AND (p.nombre LIKE ? OR p.descripcion LIKE ? OR p.codigo LIKE ? OR p.codigo_barra LIKE ? OR EXISTS (
                    SELECT 1 FROM product_barcodes pb_alt 
                    WHERE pb_alt.company_id = p.company_id AND pb_alt.product_id = p.id AND pb_alt.barcode LIKE ?
                ) OR p.codigo IN (?) OR p.codigo_barra IN (?) OR EXISTS (
                    SELECT 1 FROM product_barcodes pb_norm
                    WHERE pb_norm.company_id = p.company_id AND pb_norm.product_id = p.id AND pb_norm.barcode IN (?)
                ))`;
                params.push(tokTerm, tokTerm, tokTerm, tokTerm, tokTerm, normBarcodeCandidates, normBarcodeCandidates, normBarcodeCandidates);
            } else {
                query += ` AND (p.nombre LIKE ? OR p.descripcion LIKE ? OR p.codigo LIKE ? OR p.codigo_barra LIKE ? OR EXISTS (
                    SELECT 1 FROM product_barcodes pb_alt 
                    WHERE pb_alt.company_id = p.company_id AND pb_alt.product_id = p.id AND pb_alt.barcode LIKE ?
                ))`;
                params.push(tokTerm, tokTerm, tokTerm, tokTerm, tokTerm);
            }
        }

        if (category_ids) {
            const catIdArray = Array.isArray(category_ids)
                ? category_ids.map(Number).filter(Boolean)
                : String(category_ids).split(',').map(s => Number(s.trim())).filter(Boolean);
            if (catIdArray.length > 0) {
                query += ` AND p.category_id IN (?)`;
                params.push(catIdArray);
            }
        } else if (category_id) {
            query += ` AND p.category_id = ?`;
            params.push(category_id);
        }

        if (status) {
            query += ` AND p.status = ?`;
            params.push(status);
        }

        // Count total for pagination
        const countQuery = `SELECT COUNT(*) as total FROM (${query}) as sub`;
        const [countResult] = await pool.query(countQuery, params);
        const total = countResult[0].total;

        let finalQuery;
        let finalParams;
        if (tokens.length > 0) {
            const exactTerm = rawSearch;
            const firstToken = tokens[0];
            const prefixFull = `${rawSearch}%`;
            const prefixFirst = `${firstToken}%`;
            const hasNormCandidates = normBarcodeCandidates.length > 1;
            const normCaseSql = hasNormCandidates
                ? `WHEN sub.codigo IN (?) OR sub.codigo_barra IN (?) OR EXISTS (
                            SELECT 1 FROM product_barcodes pb_norm2
                            WHERE pb_norm2.company_id = sub.company_id AND pb_norm2.product_id = sub.id AND pb_norm2.barcode IN (?)
                        ) THEN 2`
                : '';
            finalQuery = `
                SELECT sub.* FROM (${query}) AS sub
                ORDER BY
                    CASE
                        WHEN sub.codigo = ? OR sub.codigo_barra = ? OR EXISTS (
                            SELECT 1 FROM product_barcodes pb_ex
                            WHERE pb_ex.company_id = sub.company_id AND pb_ex.product_id = sub.id AND pb_ex.barcode = ?
                        ) THEN 0
                        WHEN sub.codigo = ? OR sub.codigo_barra = ? OR EXISTS (
                            SELECT 1 FROM product_barcodes pb_ex2
                            WHERE pb_ex2.company_id = sub.company_id AND pb_ex2.product_id = sub.id AND pb_ex2.barcode = ?
                        ) THEN 1
                        ${normCaseSql}
                        WHEN sub.codigo LIKE ? OR sub.codigo_barra LIKE ? THEN 3
                        WHEN sub.codigo LIKE ? OR sub.codigo_barra LIKE ? THEN 4
                        WHEN sub.nombre LIKE ? OR sub.nombre LIKE ? THEN 5
                        ELSE 6
                    END ASC,
                    LEAST(
                        IF(sub.codigo IS NOT NULL AND sub.codigo != '', LENGTH(sub.codigo), 999),
                        IF(sub.codigo_barra IS NOT NULL AND sub.codigo_barra != '', LENGTH(sub.codigo_barra), 999)
                    ) ASC,
                    COALESCE(NULLIF(sub.codigo_barra, ''), sub.codigo, '') ASC,
                    sub.codigo ASC,
                    sub.nombre ASC
                LIMIT ? OFFSET ?
            `;
            finalParams = [
                ...params,
                exactTerm, exactTerm, exactTerm,
                firstToken, firstToken, firstToken,
                ...(hasNormCandidates ? [normBarcodeCandidates, normBarcodeCandidates, normBarcodeCandidates] : []),
                prefixFull, prefixFull,
                prefixFirst, prefixFirst,
                prefixFull, prefixFirst,
                parseInt(limit), parseInt(offset)
            ];
        } else {
            finalQuery = `${query} ORDER BY c.name ASC, p.nombre ASC LIMIT ? OFFSET ?`;
            finalParams = [...params, parseInt(limit), parseInt(offset)];
        }

        const [rows] = await pool.query(finalQuery, finalParams);
        
        // Cargar sucursales, POS, tributos y precios por sucursal para cada producto
        const productsWithDetails = await Promise.all(rows.map(async (p) => {
            const [branches] = await pool.query('SELECT branch_id FROM product_branch WHERE product_id = ?', [p.id]);
            const [pos] = await pool.query('SELECT pos_id FROM product_pos WHERE product_id = ?', [p.id]);
            const [tributes] = await pool.query('SELECT tribute_code FROM product_tributes WHERE product_id = ?', [p.id]);
            const [branchPrices] = await pool.query(
                'SELECT branch_id, precio_unitario FROM product_branch_prices WHERE product_id = ?', [p.id]
            );
            const [additionalBarcodes] = await pool.query(
                'SELECT id, barcode, description FROM product_barcodes WHERE product_id = ? ORDER BY id ASC', [p.id]
            );
            const branchPricesMap = {};
            branchPrices.forEach(bp => { branchPricesMap[bp.branch_id] = bp.precio_unitario; });
            return {
                ...p,
                additional_barcodes: additionalBarcodes,
                branches: branches.map(b => b.branch_id),
                branchPrices: branchPricesMap,
                pos: pos.map(pos => pos.pos_id),
                tributes: tributes.map(t => t.tribute_code)
            };
        }));

        res.json({
            data: productsWithDetails,
            total,
            page: parseInt(page),
            totalPages: Math.ceil(total / limit)
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error al obtener productos' });
    }
};

const createProduct = async (req, res) => {
    const { branches, pos, tributes, additional_barcodes, ...productData } = req.body;
    productData.company_id = req.company_id;

    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        const [existing] = await connection.query(
            'SELECT id FROM products WHERE company_id = ? AND codigo = ?',
            [productData.company_id, productData.codigo]
        );
        if (existing.length > 0) {
            await connection.rollback();
            return res.status(409).json({ message: 'Ya existe un producto con este código' });
        }

        const [result] = await connection.query('INSERT INTO products SET ?', [productData]);
        const productId = result.insertId;

        if (branches && Array.isArray(branches) && branches.length > 0) {
            const branchValues = branches.map(b => [productId, b.branch_id]);
            await connection.query('INSERT INTO product_branch (product_id, branch_id) VALUES ?', [branchValues]);

            const priceValues = branches.map(b => [productId, b.branch_id, b.precio_unitario || 0]);
            await connection.query(
                'INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario) VALUES ?',
                [priceValues]
            );
        }

        if (pos && Array.isArray(pos) && pos.length > 0) {
            const values = pos.map(posId => [productId, posId]);
            await connection.query('INSERT INTO product_pos (product_id, pos_id) VALUES ?', [values]);
        }

        if (tributes && Array.isArray(tributes) && tributes.length > 0) {
            const values = tributes.map(tcode => [productId, tcode]);
            await connection.query('INSERT INTO product_tributes (product_id, tribute_code) VALUES ?', [values]);
        }

        if (additional_barcodes && Array.isArray(additional_barcodes) && additional_barcodes.length > 0) {
            const cleanBarcodes = additional_barcodes
                .map(b => (typeof b === 'string' ? { barcode: b.trim(), description: null } : { barcode: (b.barcode || '').trim(), description: (b.description || '').trim() || null }))
                .filter(b => b.barcode.length > 0);

            for (const item of cleanBarcodes) {
                const [existsInProducts] = await connection.query(
                    'SELECT id, nombre FROM products WHERE company_id = ? AND (codigo_barra = ? OR codigo = ?) LIMIT 1',
                    [req.company_id, item.barcode, item.barcode]
                );
                if (existsInProducts.length > 0) {
                    await connection.rollback();
                    return res.status(409).json({ message: `El código de barra "${item.barcode}" ya pertenece al producto "${existsInProducts[0].nombre}"` });
                }

                const [existsInBarcodes] = await connection.query(
                    `SELECT pb.product_id, p.nombre 
                     FROM product_barcodes pb 
                     JOIN products p ON pb.product_id = p.id 
                     WHERE pb.company_id = ? AND pb.barcode = ? LIMIT 1`,
                    [req.company_id, item.barcode]
                );
                if (existsInBarcodes.length > 0) {
                    await connection.rollback();
                    return res.status(409).json({ message: `El código de barra "${item.barcode}" ya está asignado como alias al producto "${existsInBarcodes[0].nombre}"` });
                }
            }

            if (cleanBarcodes.length > 0) {
                const barcodeValues = cleanBarcodes.map(b => [req.company_id, productId, b.barcode, b.description]);
                await connection.query('INSERT INTO product_barcodes (company_id, product_id, barcode, description) VALUES ?', [barcodeValues]);
            }
        }

        await connection.commit();
        res.status(201).json({ id: productId, ...productData, additional_barcodes: additional_barcodes || [] });
    } catch (error) {
        await connection.rollback();
        console.error('Error al crear producto:', error.message);
        res.status(500).json({ message: 'Error al crear producto', details: error.message });
    } finally {
        connection.release();
    }
};

const updateProduct = async (req, res) => {
    const { id } = req.params;
    const { branches, pos, tributes, additional_barcodes, ...productData } = req.body;
    
    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        await connection.query('UPDATE products SET ? WHERE id = ? AND company_id = ?', [productData, id, req.company_id]);

        if (branches && Array.isArray(branches)) {
            await connection.query('DELETE FROM product_branch_prices WHERE product_id = ?', [id]);
            await connection.query('DELETE FROM product_branch WHERE product_id = ?', [id]);
            if (branches.length > 0) {
                const branchValues = branches.map(b => [id, b.branch_id]);
                await connection.query('INSERT INTO product_branch (product_id, branch_id) VALUES ?', [branchValues]);

                const priceValues = branches.map(b => [id, b.branch_id, b.precio_unitario || 0]);
                await connection.query(
                    'INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario) VALUES ?',
                    [priceValues]
                );
            }
        }

        if (pos && Array.isArray(pos)) {
            await connection.query('DELETE FROM product_pos WHERE product_id = ?', [id]);
            if (pos.length > 0) {
                const values = pos.map(posId => [id, posId]);
                await connection.query('INSERT INTO product_pos (product_id, pos_id) VALUES ?', [values]);
            }
        }

        if (tributes && Array.isArray(tributes)) {
            await connection.query('DELETE FROM product_tributes WHERE product_id = ?', [id]);
            if (tributes.length > 0) {
                const values = tributes.map(tcode => [id, tcode]);
                await connection.query('INSERT INTO product_tributes (product_id, tribute_code) VALUES ?', [values]);
            }
        }

        if (additional_barcodes !== undefined && Array.isArray(additional_barcodes)) {
            const cleanBarcodes = additional_barcodes
                .map(b => (typeof b === 'string' ? { barcode: b.trim(), description: null } : { barcode: (b.barcode || '').trim(), description: (b.description || '').trim() || null }))
                .filter(b => b.barcode.length > 0);

            for (const item of cleanBarcodes) {
                const [existsInProducts] = await connection.query(
                    'SELECT id, nombre FROM products WHERE company_id = ? AND id != ? AND (codigo_barra = ? OR codigo = ?) LIMIT 1',
                    [req.company_id, id, item.barcode, item.barcode]
                );
                if (existsInProducts.length > 0) {
                    await connection.rollback();
                    return res.status(409).json({ message: `El código de barra "${item.barcode}" ya pertenece al producto "${existsInProducts[0].nombre}"` });
                }

                const [existsInBarcodes] = await connection.query(
                    `SELECT pb.product_id, p.nombre 
                     FROM product_barcodes pb 
                     JOIN products p ON pb.product_id = p.id 
                     WHERE pb.company_id = ? AND pb.product_id != ? AND pb.barcode = ? LIMIT 1`,
                    [req.company_id, id, item.barcode]
                );
                if (existsInBarcodes.length > 0) {
                    await connection.rollback();
                    return res.status(409).json({ message: `El código de barra "${item.barcode}" ya está asignado como alias al producto "${existsInBarcodes[0].nombre}"` });
                }
            }

            await connection.query('DELETE FROM product_barcodes WHERE product_id = ?', [id]);
            if (cleanBarcodes.length > 0) {
                const barcodeValues = cleanBarcodes.map(b => [req.company_id, id, b.barcode, b.description]);
                await connection.query('INSERT INTO product_barcodes (company_id, product_id, barcode, description) VALUES ?', [barcodeValues]);
            }
        }

        await connection.commit();
        res.json({ message: 'Producto actualizado' });
    } catch (error) {
        await connection.rollback();
        console.error(error);
        res.status(500).json({ message: 'Error al actualizar producto' });
    } finally {
        connection.release();
    }
};

const lookupProduct = async (req, res) => {
    try {
        const rawInput = req.query.code !== undefined ? req.query.code : req.params.code;
        const cleanCode = sanitizeBarcodeInput(rawInput);
        if (!cleanCode) {
            return res.status(400).json({ message: 'Debe ingresar un código para buscar' });
        }
        const { branch_id, pos_id, omit_check_digit } = req.query;
        const omitCheckDigit = await resolveBranchOmitCheckDigit(req.company_id, branch_id, omit_check_digit);
        const candidates = buildBarcodeLookupCandidates(cleanCode, { omitCheckDigit });
        const candidateCodes = candidates.map(c => c.code);
        const candidateTierMap = new Map();
        for (const c of candidates) {
            const key = String(c.code || '').trim().toUpperCase();
            if (!candidateTierMap.has(key) || candidateTierMap.get(key) > c.tier) {
                candidateTierMap.set(key, c.tier);
            }
        }

        const posFilterSql = pos_id
            ? ` AND (NOT EXISTS (SELECT 1 FROM product_pos pp WHERE pp.product_id = p.id)
                     OR EXISTS (SELECT 1 FROM product_pos pp WHERE pp.product_id = p.id AND pp.pos_id = ?))`
            : '';
        const posFilterParams = pos_id ? [pos_id] : [];

        const unionQuery = `
            SELECT p.id, p.company_id, p.codigo, p.codigo_barra, p.nombre, p.descripcion,
                   p.costo, p.unidad_medida, p.tipo_item, p.category_id, p.provider_id,
                   p.tipo_combustible, p.tipo_operacion, p.stock_minimo, p.afecta_inventario,
                   p.permitir_existencia_negativa, p.discount_from_id, p.status, p.created_at,
                   COALESCE(pbp.precio_unitario, 0) as precio_unitario,
                   pr.nombre as provider_name
            FROM (
                SELECT id AS product_id FROM products WHERE company_id = ? AND codigo IN (?)
                UNION
                SELECT id AS product_id FROM products WHERE company_id = ? AND codigo_barra IN (?)
                UNION
                SELECT product_id FROM product_barcodes WHERE company_id = ? AND barcode IN (?)
            ) matched
            JOIN products p ON p.id = matched.product_id
            JOIN product_branch pb ON p.id = pb.product_id AND pb.branch_id = ?
            LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = pb.branch_id
            LEFT JOIN providers pr ON p.provider_id = pr.id
            WHERE p.company_id = ?${posFilterSql}
            LIMIT 25
        `;
        const unionParams = [
            req.company_id, candidateCodes,
            req.company_id, candidateCodes,
            req.company_id, candidateCodes,
            branch_id,
            req.company_id,
            ...posFilterParams,
        ];

        let [rows] = await pool.query(unionQuery, unionParams);

        // Fallback acotado para códigos con prefijo de proveedor/tienda (ej: 08411-7401090801318)
        if (rows.length === 0 && /^\d{8,14}$/.test(cleanCode)) {
            const suffixPatterns = [`%-${cleanCode}`];
            if (omitCheckDigit || isValidGtin(cleanCode)) {
                suffixPatterns.push(`%-${cleanCode.slice(0, -1)}`);
            }
            const likeClauses = suffixPatterns.map(() => '(p.codigo LIKE ? OR p.codigo_barra LIKE ?)').join(' OR ');
            const likeParams = suffixPatterns.flatMap(pat => [pat, pat]);
            const fallbackQuery = `
                SELECT p.id, p.company_id, p.codigo, p.codigo_barra, p.nombre, p.descripcion,
                       p.costo, p.unidad_medida, p.tipo_item, p.category_id, p.provider_id,
                       p.tipo_combustible, p.tipo_operacion, p.stock_minimo, p.afecta_inventario,
                       p.permitir_existencia_negativa, p.discount_from_id, p.status, p.created_at,
                       COALESCE(pbp.precio_unitario, 0) as precio_unitario,
                       pr.nombre as provider_name
                FROM products p
                JOIN product_branch pb ON p.id = pb.product_id AND pb.branch_id = ?
                LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = pb.branch_id
                LEFT JOIN providers pr ON p.provider_id = pr.id
                WHERE p.company_id = ? AND (${likeClauses})${posFilterSql}
                LIMIT 10
            `;
            [rows] = await pool.query(fallbackQuery, [branch_id, req.company_id, ...likeParams, ...posFilterParams]);
        }

        if (rows.length === 0) return res.status(404).json({ message: 'Producto no encontrado' });

        const rowIds = rows.map(r => r.id);
        const [allAltBarcodes] = await pool.query(
            'SELECT id, product_id, barcode, description FROM product_barcodes WHERE product_id IN (?) ORDER BY id ASC',
            [rowIds]
        );
        const altBarcodesByProductId = new Map();
        for (const ab of allAltBarcodes) {
            if (!altBarcodesByProductId.has(ab.product_id)) {
                altBarcodesByProductId.set(ab.product_id, []);
            }
            altBarcodesByProductId.get(ab.product_id).push({
                id: ab.id,
                barcode: ab.barcode,
                description: ab.description,
            });
        }

        const bestProduct = pickBestMatchedProduct(rows, candidateTierMap, altBarcodesByProductId);
        if (!bestProduct) return res.status(404).json({ message: 'Producto no encontrado' });

        const [branches] = await pool.query('SELECT branch_id FROM product_branch WHERE product_id = ?', [bestProduct.id]);
        const additionalBarcodes = altBarcodesByProductId.get(bestProduct.id) || [];
        res.json({ ...bestProduct, branches: branches.map(b => b.branch_id), additional_barcodes: additionalBarcodes });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const deleteProduct = async (req, res) => {
    const { id } = req.params;
    try {
        const [[usage]] = await pool.query(`
            SELECT
                EXISTS(SELECT 1 FROM sales_items WHERE product_id = ?) AS in_sales,
                EXISTS(SELECT 1 FROM purchase_items WHERE product_id = ?) AS in_purchases,
                EXISTS(SELECT 1 FROM inventory_movements WHERE product_id = ?) AS in_movements,
                EXISTS(SELECT 1 FROM inventory_adjustment_items WHERE product_id = ?) AS in_adjustments,
                EXISTS(SELECT 1 FROM product_combo_items WHERE product_id = ?) AS in_combos
        `, [id, id, id, id, id]);

        const hasUsage = usage.in_sales || usage.in_purchases || usage.in_movements
                      || usage.in_adjustments || usage.in_combos;

        if (hasUsage) {
            await pool.query('UPDATE products SET status = ? WHERE id = ? AND company_id = ?', ['inactivo', id, req.company_id]);
            res.json({ message: 'Producto desactivado (tiene historial de uso)' });
        } else {
            await pool.query('DELETE FROM products WHERE id = ? AND company_id = ?', [id, req.company_id]);
            res.json({ message: 'Producto eliminado permanentemente' });
        }
    } catch (error) {
        console.error('Error al eliminar producto:', error);
        res.status(500).json({ message: 'Error al eliminar producto' });
    }
};

const getFuelProducts = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id || null;
        const [rows] = await pool.query(`
            SELECT p.id, p.codigo, p.nombre, p.descripcion,
                   COALESCE(pbp.precio_unitario, 0) as precio_unitario,
                   p.costo, p.tipo_combustible
            FROM products p
            LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?
            WHERE p.company_id = ? AND p.tipo_combustible > 0 AND p.status = 'activo'
            ORDER BY p.nombre ASC
        `, [branchId, req.company_id]);
        
        res.json(rows);
    } catch (error) {
        console.error('Error in getFuelProducts:', error);
        res.status(500).json({ message: 'Error al obtener combustibles' });
    }
};

const updateFuelPrices = async (req, res) => {
    const { prices, branch_id } = req.body;
    if (!prices || !Array.isArray(prices)) {
        return res.status(400).json({ message: 'Se requiere una lista de precios' });
    }
    if (!branch_id) {
        return res.status(400).json({ message: 'Se requiere branch_id' });
    }

    const connection = await pool.getConnection();
    await connection.beginTransaction();

    try {
        for (const item of prices) {
            await connection.query(
                `INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE precio_unitario = ?`,
                [item.id, branch_id, item.precio_unitario, item.precio_unitario]
            );
        }
        await connection.commit();
        res.json({ message: 'Precios actualizados correctamente' });
    } catch (error) {
        await connection.rollback();
        console.error('Error in updateFuelPrices:', error);
        res.status(500).json({ message: 'Error al actualizar precios' });
    } finally {
        connection.release();
    }
};

const toDateStr = (val) => {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    const s = String(val);
    const m = s.match(/^\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : s.slice(0, 10);
};

const getLubricantProducts = async (req, res) => {
    try {
        let branchId = req.query.branch_id || req.user?.branch_id || null;
        const closeoutId = req.query.closeout_id ? parseInt(req.query.closeout_id) : null;
        let queryFecha = toDateStr(req.query.fecha_turno);
        let queryTurno = req.query.numero_turno || null;

        if (closeoutId) {
            const [cRows] = await pool.query(
                `SELECT id, fecha_turno, numero_turno, branch_id FROM gas_station_closeouts WHERE id = ? AND company_id = ?`,
                [closeoutId, req.company_id]
            );
            if (cRows.length > 0) {
                const c = cRows[0];
                if (!branchId && c.branch_id) branchId = c.branch_id;
                queryFecha = toDateStr(c.fecha_turno);
                queryTurno = c.numero_turno;
            }
        }

        const [settings] = await pool.query(
            `SELECT setting_value FROM gas_station_settings WHERE company_id = ? AND (branch_id = ? OR (branch_id IS NULL AND ? IS NULL)) AND setting_key = 'lubricant_category_id'`,
            [req.company_id, branchId, branchId]
        );
        const categoryId = settings[0]?.setting_value;
        if (!categoryId) {
            return res.json([]);
        }

        const [products] = await pool.query(`
            SELECT p.id, p.codigo, p.nombre AS descripcion, COALESCE(pbp.precio_unitario, 0) as precio_unitario
            FROM products p
            JOIN product_branch pb ON p.id = pb.product_id AND pb.branch_id = ?
            LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?
            WHERE p.company_id = ? AND p.category_id = ? AND p.status = 'activo'
            ORDER BY p.codigo ASC
        `, [branchId, branchId, req.company_id, categoryId]);

        if (products.length === 0) return res.json([]);

        let prevCloseoutId = null;
        if (queryFecha && queryTurno) {
            const [prev] = await pool.query(`
                SELECT c2.id FROM gas_station_closeouts c2
                WHERE c2.company_id = ?
                  AND (c2.branch_id = ? OR (? IS NULL AND c2.branch_id IS NULL))
                  AND (c2.id <> ? OR ? IS NULL)
                  AND (
                      c2.fecha_turno < ?
                      OR (c2.fecha_turno = ? AND CAST(c2.numero_turno AS UNSIGNED) < CAST(? AS UNSIGNED))
                  )
                  AND c2.estado IN ('cerrado', 'reabierto')
                  AND EXISTS (SELECT 1 FROM gas_station_closeout_lubricant_readings l WHERE l.closeout_id = c2.id)
                ORDER BY c2.fecha_turno DESC, CAST(c2.numero_turno AS UNSIGNED) DESC, c2.id DESC
                LIMIT 1
            `, [req.company_id, branchId, branchId, closeoutId, closeoutId, queryFecha, queryFecha, queryTurno]);
            if (prev.length > 0) {
                prevCloseoutId = prev[0].id;
            }
        }

        // Fallback if no specific date/turn or if no prior closeout found with condition
        if (!prevCloseoutId && !closeoutId && !queryFecha) {
            const [latest] = await pool.query(`
                SELECT c2.id FROM gas_station_closeouts c2
                WHERE c2.company_id = ?
                  AND (c2.branch_id = ? OR (? IS NULL AND c2.branch_id IS NULL))
                  AND c2.estado IN ('cerrado', 'reabierto')
                  AND EXISTS (SELECT 1 FROM gas_station_closeout_lubricant_readings l WHERE l.closeout_id = c2.id)
                ORDER BY c2.fecha_turno DESC, CAST(c2.numero_turno AS UNSIGNED) DESC, c2.id DESC
                LIMIT 1
            `, [req.company_id, branchId, branchId]);
            if (latest.length > 0) {
                prevCloseoutId = latest[0].id;
            }
        }

        let lastReadings = [];
        if (prevCloseoutId) {
            [lastReadings] = await pool.query(`
                SELECT lr.producto_id, lr.lectura_final
                FROM gas_station_closeout_lubricant_readings lr
                WHERE lr.closeout_id = ?
            `, [prevCloseoutId]);
        }

        const lastReadingMap = {};
        lastReadings.forEach(r => {
            if (!lastReadingMap[r.producto_id]) {
                lastReadingMap[r.producto_id] = parseFloat(r.lectura_final) || 0;
            }
        });

        const result = products.map(p => ({
            ...p,
            lectura_inicial: lastReadingMap[p.id] || 0,
        }));

        res.json(result);
    } catch (error) {
        console.error('Error in getLubricantProducts:', error);
        res.status(500).json({ message: 'Error al obtener lubricantes' });
    }
};

const getPriceAnalysis = async (req, res) => {
    try {
        const { branch_id, category_id, provider_id, search, status, page = 1, limit = 'all' } = req.query;
        const isAll = limit === 'all' || limit === '0' || limit === 0 || !limit;
        const pageNum = isAll ? 1 : Math.max(1, parseInt(page) || 1);
        const limitNum = isAll ? 10000 : Math.min(2000, Math.max(10, parseInt(limit) || 50));
        const offset = (pageNum - 1) * limitNum;

        // 1. Resolver sucursal efectiva
        let effectiveBranchId = branch_id ? parseInt(branch_id) : (req.user?.branch_id || null);
        if (!effectiveBranchId) {
            const [firstBranch] = await pool.query('SELECT id FROM branches WHERE company_id = ? ORDER BY id ASC LIMIT 1', [req.company_id]);
            if (firstBranch.length > 0) effectiveBranchId = firstBranch[0].id;
        }

        let where = 'WHERE p.company_id = ?';
        const params = [req.company_id];

        if (status) {
            where += ' AND p.status = ?';
            params.push(status);
        } else {
            where += " AND p.status = 'activo'";
        }

        if (category_id) {
            where += ' AND p.category_id = ?';
            params.push(parseInt(category_id));
        }

        if (provider_id) {
            where += ' AND p.provider_id = ?';
            params.push(parseInt(provider_id));
        }

        if (search) {
            where += ' AND (p.nombre LIKE ? OR p.descripcion LIKE ? OR p.codigo LIKE ? OR p.codigo_barra LIKE ? OR EXISTS (SELECT 1 FROM product_barcodes pb_alt WHERE pb_alt.company_id = p.company_id AND pb_alt.product_id = p.id AND pb_alt.barcode LIKE ?))';
            const st = `%${search}%`;
            params.push(st, st, st, st, st);
        }

        const priceJoin = effectiveBranchId
            ? 'LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?'
            : 'LEFT JOIN product_branch_prices pbp ON FALSE';

        const stockJoin = effectiveBranchId
            ? 'LEFT JOIN inventory inv ON p.id = inv.product_id AND inv.branch_id = ?'
            : 'LEFT JOIN (SELECT product_id, SUM(stock) as stock FROM inventory GROUP BY product_id) inv ON p.id = inv.product_id';

        const branchParams = [];
        if (effectiveBranchId) branchParams.push(effectiveBranchId);
        if (effectiveBranchId) branchParams.push(effectiveBranchId);

        // Contar total y estadísticas de alerta
        const countSql = `
            SELECT COUNT(*) as total,
                   SUM(CASE WHEN p.costo IS NULL OR p.costo <= 0 THEN 1 ELSE 0 END) as total_sin_costo,
                   SUM(CASE WHEN p.costo > 0 AND COALESCE(pbp.precio_unitario, 0) <= p.costo THEN 1 ELSE 0 END) as total_perdida
            FROM products p
            ${priceJoin}
            ${where}
        `;
        const countParams = effectiveBranchId ? [effectiveBranchId, ...params] : params;
        const [countRes] = await pool.query(countSql, countParams);
        const total = countRes[0]?.total || 0;

        // Consulta de datos
        const dataSql = `
            SELECT p.id, p.codigo, p.codigo_barra, p.nombre, p.descripcion,
                   COALESCE(p.costo, 0) as costo,
                   COALESCE(pbp.precio_unitario, 0) as precio,
                   COALESCE(inv.stock, 0) as existencia,
                   c.id as category_id,
                   c.name as category_name,
                   pr.id as provider_id,
                   pr.nombre as provider_name
            FROM products p
            LEFT JOIN product_categories c ON p.category_id = c.id
            LEFT JOIN providers pr ON p.provider_id = pr.id
            ${priceJoin}
            ${stockJoin}
            ${where}
            ORDER BY p.nombre ASC
            LIMIT ? OFFSET ?
        `;

        const queryParams = [...branchParams, ...params, limitNum, offset];
        const [rows] = await pool.query(dataSql, queryParams);

        res.json({
            data: rows,
            total,
            page: pageNum,
            totalPages: Math.ceil(total / limitNum),
            branch_id: effectiveBranchId,
            stats: {
                total,
                total_sin_costo: parseInt(countRes[0]?.total_sin_costo || 0),
                total_perdida: parseInt(countRes[0]?.total_perdida || 0)
            }
        });
    } catch (error) {
        console.error('Error in getPriceAnalysis:', error);
        res.status(500).json({ message: 'Error al obtener análisis de precios: ' + error.message });
    }
};

const updateProductBranchPrice = async (req, res) => {
    try {
        const { product_id, branch_id, precio_unitario } = req.body;
        if (!product_id || !branch_id || precio_unitario === undefined) {
            return res.status(400).json({ message: 'product_id, branch_id y precio_unitario requeridos' });
        }

        const [prod] = await pool.query('SELECT id FROM products WHERE id = ? AND company_id = ?', [product_id, req.company_id]);
        if (prod.length === 0) {
            return res.status(404).json({ message: 'Producto no encontrado' });
        }

        const newPrice = Math.max(0, Math.round(parseFloat(precio_unitario) * 100) / 100);

        // Asegurar relación con la sucursal
        await pool.query(
            `INSERT IGNORE INTO product_branch (product_id, branch_id) VALUES (?, ?)`,
            [product_id, branch_id]
        );

        // Actualizar precio en la sucursal
        await pool.query(
            `INSERT INTO product_branch_prices (product_id, branch_id, precio_unitario)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE precio_unitario = ?`,
            [product_id, branch_id, newPrice, newPrice]
        );

        res.json({ message: 'Precio actualizado exitosamente', precio: newPrice });
    } catch (error) {
        console.error('Error in updateProductBranchPrice:', error);
        res.status(500).json({ message: 'Error al actualizar precio: ' + error.message });
    }
};

module.exports = { 
    getProducts, lookupProduct, createProduct, updateProduct, deleteProduct, 
    getFuelProducts, updateFuelPrices, getLubricantProducts,
    getPriceAnalysis, updateProductBranchPrice
};
