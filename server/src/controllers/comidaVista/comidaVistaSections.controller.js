const pool = require('../../config/db');

const ALLOWED_COLORS = ['amber', 'orange', 'rose', 'emerald', 'indigo', 'sky', 'violet', 'slate'];

const normalizeColor = (color, fallback = null) => {
    if (!color) return fallback;
    const clean = String(color).trim().toLowerCase();
    return ALLOWED_COLORS.includes(clean) ? clean : fallback;
};

const toNullableInt = (val) => {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
};

const clearOtherPinnedSections = async (companyId, branchId, excludeId = null) => {
    let sql = 'UPDATE pos_comida_vista_sections SET is_pinned = 0 WHERE company_id = ?';
    const params = [companyId];
    if (excludeId !== null && excludeId !== undefined) {
        sql += ' AND id != ?';
        params.push(excludeId);
    }
    if (branchId !== null && branchId !== undefined) {
        sql += ' AND (branch_id = ? OR branch_id IS NULL)';
        params.push(branchId);
    }
    await pool.query(sql, params);
};

const getPosMenu = async (req, res) => {
    try {
        const companyId = req.company_id;
        const branchId = toNullableInt(req.query.branch_id) ?? toNullableInt(req.branch_id);
        const posId = toNullableInt(req.query.pos_id);

        let secSql = `
            SELECT id, company_id, branch_id, name, color, icon, sort_order, is_active, is_pinned
            FROM pos_comida_vista_sections
            WHERE company_id = ? AND is_active = 1
        `;
        const secParams = [companyId];
        if (branchId) {
            secSql += ' AND (branch_id IS NULL OR branch_id = ?) ORDER BY is_pinned DESC, CASE WHEN branch_id = ? THEN 0 ELSE 1 END, sort_order ASC, name ASC';
            secParams.push(branchId, branchId);
        } else {
            secSql += ' ORDER BY is_pinned DESC, sort_order ASC, name ASC';
        }

        const [sections] = await pool.query(secSql, secParams);
        if (sections.length === 0) {
            return res.json({ sections: [], pinned_section_id: null });
        }

        const params = [];
        let itemSql = `
            SELECT i.id, i.section_id, i.product_id, i.combo_id, i.display_name, i.color, i.sort_order,
                   p.codigo, p.codigo_barra, p.nombre AS prod_nombre, p.tipo_combustible, p.es_exento,
                   cat.name AS category_name,
        `;

        if (branchId) {
            itemSql += ' COALESCE(pbp.precio_unitario, 0) AS prod_price,';
        } else {
            itemSql += ' COALESCE((SELECT MAX(pbp2.precio_unitario) FROM product_branch_prices pbp2 WHERE pbp2.product_id = p.id), 0) AS prod_price,';
        }

        itemSql += `
                   pc.barcode AS combo_barcode, pc.name AS combo_nombre, pc.price AS combo_price
            FROM pos_comida_vista_items i
            INNER JOIN pos_comida_vista_sections s
                ON i.section_id = s.id AND s.company_id = i.company_id AND s.is_active = 1
            LEFT JOIN products p
                ON i.product_id = p.id AND p.company_id = i.company_id AND p.status = 'activo'
            LEFT JOIN product_categories cat ON p.category_id = cat.id
        `;

        if (branchId) {
            itemSql += ' LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?';
            params.push(branchId);
        }

        itemSql += `
            LEFT JOIN product_combos pc
                ON i.combo_id = pc.id AND pc.company_id = i.company_id AND pc.status = 'active'
            WHERE i.company_id = ? AND i.is_active = 1
        `;
        params.push(companyId);

        if (branchId) {
            itemSql += ' AND (i.branch_id IS NULL OR i.branch_id = ?) AND (s.branch_id IS NULL OR s.branch_id = ?)';
            params.push(branchId, branchId);
        }

        const prodConds = ['(i.product_id IS NOT NULL AND p.id IS NOT NULL'];
        if (branchId) {
            prodConds.push('EXISTS (SELECT 1 FROM product_branch pb WHERE pb.product_id = p.id AND pb.branch_id = ?)');
            params.push(branchId);
        }
        if (posId) {
            prodConds.push('(NOT EXISTS (SELECT 1 FROM product_pos pp0 WHERE pp0.product_id = p.id) OR EXISTS (SELECT 1 FROM product_pos pp WHERE pp.product_id = p.id AND pp.pos_id = ?))');
            params.push(posId);
        }
        const prodValiditySql = prodConds.join(' AND ') + ')';

        let comboValiditySql = '(i.combo_id IS NOT NULL AND pc.id IS NOT NULL';
        if (branchId) {
            comboValiditySql += ' AND (pc.branch_id IS NULL OR pc.branch_id = ?)';
            params.push(branchId);
        }
        comboValiditySql += ')';

        itemSql += ` AND (${prodValiditySql} OR ${comboValiditySql}) ORDER BY i.sort_order ASC, i.id ASC`;

        const [rows] = await pool.query(itemSql, params);
        const itemsBySection = new Map();

        for (const r of rows) {
            const isCombo = !!r.combo_id;
            const realName = isCombo ? r.combo_nombre : r.prod_nombre;
            const mapped = {
                id: r.id,
                section_id: r.section_id,
                is_combo: isCombo,
                product_id: r.product_id || null,
                combo_id: r.combo_id || null,
                codigo: isCombo ? (r.combo_barcode || `COMBO-${r.combo_id}`) : (r.codigo || ''),
                codigo_barra: isCombo ? (r.combo_barcode || '') : (r.codigo_barra || ''),
                nombre: realName,
                display_name: r.display_name || realName,
                precio_unitario: Number(isCombo ? r.combo_price : r.prod_price) || 0,
                tipo_combustible: isCombo ? 0 : (r.tipo_combustible || 0),
                es_exento: isCombo ? 0 : (r.es_exento || 0),
                category_name: isCombo ? 'Combos' : (r.category_name || null),
                color: r.color || null,
                sort_order: r.sort_order
            };
            if (!itemsBySection.has(r.section_id)) itemsBySection.set(r.section_id, []);
            itemsBySection.get(r.section_id).push(mapped);
        }

        const resultSections = sections
            .map((sec) => ({
                ...sec,
                is_active: !!sec.is_active,
                is_pinned: !!sec.is_pinned,
                items: itemsBySection.get(sec.id) || []
            }))
            .filter((sec) => sec.items.length > 0);

        const pinnedSectionId = resultSections.find((s) => s.is_pinned)?.id || null;
        res.json({ sections: resultSections, pinned_section_id: pinnedSectionId });
    } catch (error) {
        console.error('Error in getPosMenu:', error);
        res.status(500).json({ message: 'Error al obtener menú de Comida a la Vista' });
    }
};

const getAdminData = async (req, res) => {
    try {
        const companyId = req.company_id;
        const branchId = toNullableInt(req.query.branch_id);

        let secSql = `
            SELECT s.*, b.nombre AS branch_name
            FROM pos_comida_vista_sections s
            LEFT JOIN branches b ON s.branch_id = b.id
            WHERE s.company_id = ?
        `;
        const secParams = [companyId];
        if (branchId) {
            secSql += ' AND (s.branch_id IS NULL OR s.branch_id = ?)';
            secParams.push(branchId);
        }
        secSql += ' ORDER BY s.sort_order ASC, s.id ASC';
        const [sections] = await pool.query(secSql, secParams);

        const itemParams = [];
        let itemSql = `
            SELECT i.*, p.codigo, p.codigo_barra, p.nombre AS prod_nombre, p.status AS prod_status,
                   cat.name AS category_name,
        `;
        if (branchId) {
            itemSql += ' COALESCE(pbp.precio_unitario, 0) AS prod_price,';
        } else {
            itemSql += ' COALESCE((SELECT MAX(pbp2.precio_unitario) FROM product_branch_prices pbp2 WHERE pbp2.product_id = p.id), 0) AS prod_price,';
        }
        itemSql += `
                   pc.barcode AS combo_barcode, pc.name AS combo_nombre, pc.price AS combo_price, pc.status AS combo_status
            FROM pos_comida_vista_items i
            LEFT JOIN products p ON i.product_id = p.id AND p.company_id = i.company_id
            LEFT JOIN product_categories cat ON p.category_id = cat.id
        `;
        if (branchId) {
            itemSql += ' LEFT JOIN product_branch_prices pbp ON p.id = pbp.product_id AND pbp.branch_id = ?';
            itemParams.push(branchId);
        }
        itemSql += `
            LEFT JOIN product_combos pc ON i.combo_id = pc.id AND pc.company_id = i.company_id
            WHERE i.company_id = ?
        `;
        itemParams.push(companyId);
        if (branchId) {
            itemSql += ' AND (i.branch_id IS NULL OR i.branch_id = ?)';
            itemParams.push(branchId);
        }
        itemSql += ' ORDER BY i.sort_order ASC, i.id ASC';

        const [itemRows] = await pool.query(itemSql, itemParams);
        const bySection = new Map();
        for (const r of itemRows) {
            const isCombo = !!r.combo_id;
            const realName = isCombo ? r.combo_nombre : r.prod_nombre;
            const mapped = {
                id: r.id,
                section_id: r.section_id,
                branch_id: r.branch_id,
                product_id: r.product_id,
                combo_id: r.combo_id,
                is_combo: isCombo,
                codigo: isCombo ? (r.combo_barcode || `COMBO-${r.combo_id}`) : (r.codigo || ''),
                nombre: realName || '(No disponible)',
                display_name: r.display_name || '',
                color: r.color || '',
                sort_order: r.sort_order,
                is_active: !!r.is_active,
                source_active: isCombo ? r.combo_status === 'active' : r.prod_status === 'activo',
                category_name: isCombo ? 'Combos' : (r.category_name || null),
                precio_unitario: Number(isCombo ? r.combo_price : r.prod_price) || 0
            };
            if (!bySection.has(r.section_id)) bySection.set(r.section_id, []);
            bySection.get(r.section_id).push(mapped);
        }

        const enriched = sections.map((s) => ({
            ...s,
            is_active: !!s.is_active,
            is_pinned: !!s.is_pinned,
            items: bySection.get(s.id) || []
        }));

        res.json({ sections: enriched });
    } catch (error) {
        console.error('Error in getAdminData:', error);
        res.status(500).json({ message: 'Error al cargar configuración de Comida a la Vista' });
    }
};

const createSection = async (req, res) => {
    try {
        const companyId = req.company_id;
        const name = String(req.body?.name || '').trim();
        if (!name) return res.status(400).json({ message: 'El nombre de la sección es obligatorio' });

        const branchId = toNullableInt(req.body?.branch_id);
        const color = normalizeColor(req.body?.color, 'amber');
        const isPinned = req.body?.is_pinned === true || req.body?.is_pinned === 1 ? 1 : 0;
        const isActive = isPinned === 1 ? 1 : (req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1);

        let sortOrder = Number(req.body?.sort_order);
        if (!Number.isFinite(sortOrder)) {
            const [[maxRow]] = await pool.query(
                'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM pos_comida_vista_sections WHERE company_id = ?',
                [companyId]
            );
            sortOrder = (maxRow?.max_sort || 0) + 1;
        }
        if (isPinned === 1) await clearOtherPinnedSections(companyId, branchId);

        const [result] = await pool.query(
            `INSERT INTO pos_comida_vista_sections (company_id, branch_id, name, color, icon, sort_order, is_active, is_pinned)
             VALUES (?, ?, ?, ?, 'UtensilsCrossed', ?, ?, ?)`,
            [companyId, branchId, name, color, sortOrder, isActive, isPinned]
        );
        res.status(201).json({ id: result.insertId, name, color, branch_id: branchId, sort_order: sortOrder, is_active: !!isActive, is_pinned: !!isPinned });
    } catch (error) {
        console.error('Error in createSection:', error);
        res.status(500).json({ message: 'Error al crear sección' });
    }
};

const updateSection = async (req, res) => {
    try {
        const companyId = req.company_id;
        const { id } = req.params;
        const [existing] = await pool.query(
            'SELECT id, branch_id, is_active, is_pinned FROM pos_comida_vista_sections WHERE id = ? AND company_id = ? LIMIT 1',
            [id, companyId]
        );
        if (existing.length === 0) return res.status(404).json({ message: 'Sección no encontrada' });

        const updates = {};
        if (req.body?.name !== undefined) {
            const cleanName = String(req.body.name).trim();
            if (!cleanName) return res.status(400).json({ message: 'El nombre de la sección no puede estar vacío' });
            updates.name = cleanName;
        }
        if (req.body?.branch_id !== undefined) updates.branch_id = toNullableInt(req.body.branch_id);
        if (req.body?.color !== undefined) updates.color = normalizeColor(req.body.color, 'amber');
        if (req.body?.sort_order !== undefined && Number.isFinite(Number(req.body.sort_order))) {
            updates.sort_order = Math.trunc(Number(req.body.sort_order));
        }
        if (req.body?.is_active !== undefined) {
            updates.is_active = req.body.is_active === false || req.body.is_active === 0 ? 0 : 1;
            if (updates.is_active === 0 && req.body?.is_pinned === undefined) updates.is_pinned = 0;
        }
        if (req.body?.is_pinned !== undefined) {
            const wantPin = req.body.is_pinned === true || req.body.is_pinned === 1 ? 1 : 0;
            updates.is_pinned = wantPin;
            if (wantPin === 1) {
                updates.is_active = 1;
                const effectiveBranchId = updates.branch_id !== undefined ? updates.branch_id : existing[0].branch_id;
                await clearOtherPinnedSections(companyId, effectiveBranchId, Number(id));
            }
        }

        if (Object.keys(updates).length > 0) {
            await pool.query('UPDATE pos_comida_vista_sections SET ? WHERE id = ? AND company_id = ?', [updates, id, companyId]);
        }
        res.json({ message: 'Sección actualizada', is_pinned: Boolean(updates.is_pinned ?? existing[0].is_pinned) });
    } catch (error) {
        console.error('Error in updateSection:', error);
        res.status(500).json({ message: 'Error al actualizar sección' });
    }
};

const deleteSection = async (req, res) => {
    try {
        const [result] = await pool.query(
            'DELETE FROM pos_comida_vista_sections WHERE id = ? AND company_id = ?',
            [req.params.id, req.company_id]
        );
        if (result.affectedRows === 0) return res.status(404).json({ message: 'Sección no encontrada' });
        res.json({ message: 'Sección eliminada' });
    } catch (error) {
        console.error('Error in deleteSection:', error);
        res.status(500).json({ message: 'Error al eliminar sección' });
    }
};

module.exports = {
    normalizeColor,
    toNullableInt,
    getPosMenu,
    getAdminData,
    createSection,
    updateSection,
    deleteSection
};
