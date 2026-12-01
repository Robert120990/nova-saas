const pool = require('../../config/db');
const { normalizeColor, toNullableInt } = require('./comidaVistaSections.controller');

const addItems = async (req, res) => {
    try {
        const companyId = req.company_id;
        const sectionId = toNullableInt(req.body?.section_id);
        const branchId = toNullableInt(req.body?.branch_id);
        if (!sectionId) return res.status(400).json({ message: 'Debe seleccionar una sección válida' });

        const [secRows] = await pool.query(
            'SELECT id FROM pos_comida_vista_sections WHERE id = ? AND company_id = ? LIMIT 1',
            [sectionId, companyId]
        );
        if (secRows.length === 0) return res.status(404).json({ message: 'Sección no encontrada' });

        const rawItems = Array.isArray(req.body?.items)
            ? req.body.items
            : [{ product_id: req.body?.product_id, combo_id: req.body?.combo_id, display_name: req.body?.display_name, color: req.body?.color }];

        const [existing] = await pool.query(
            'SELECT product_id, combo_id FROM pos_comida_vista_items WHERE section_id = ? AND company_id = ?',
            [sectionId, companyId]
        );
        const seenProds = new Set(existing.map((e) => e.product_id).filter(Boolean).map(Number));
        const seenCombos = new Set(existing.map((e) => e.combo_id).filter(Boolean).map(Number));

        const [[maxRow]] = await pool.query(
            'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM pos_comida_vista_items WHERE section_id = ? AND company_id = ?',
            [sectionId, companyId]
        );
        let nextSort = (maxRow?.max_sort || 0) + 1;
        const rowsToInsert = [];

        for (const it of rawItems) {
            const pId = toNullableInt(it?.product_id);
            const cId = toNullableInt(it?.combo_id);
            if (!pId && !cId) continue;
            if (pId && seenProds.has(pId)) continue;
            if (cId && seenCombos.has(cId)) continue;
            if (pId) seenProds.add(pId);
            if (cId) seenCombos.add(cId);

            const cleanName = it?.display_name ? String(it.display_name).trim().slice(0, 150) : null;
            rowsToInsert.push([
                companyId,
                branchId,
                sectionId,
                pId,
                cId,
                cleanName || null,
                normalizeColor(it?.color, null),
                nextSort++,
                1
            ]);
        }

        if (rowsToInsert.length > 0) {
            await pool.query(
                `INSERT INTO pos_comida_vista_items
                 (company_id, branch_id, section_id, product_id, combo_id, display_name, color, sort_order, is_active)
                 VALUES ?`,
                [rowsToInsert]
            );
        }
        res.status(201).json({ addedCount: rowsToInsert.length });
    } catch (error) {
        console.error('Error in addItems:', error);
        res.status(500).json({ message: 'Error al agregar ítems' });
    }
};

const importCategoryItems = async (req, res) => {
    try {
        const companyId = req.company_id;
        const sectionId = toNullableInt(req.body?.section_id);
        const categoryId = toNullableInt(req.body?.category_id);
        const branchId = toNullableInt(req.body?.branch_id);

        if (!sectionId || !categoryId) {
            return res.status(400).json({ message: 'Sección y categoría son obligatorias' });
        }
        const [secRows] = await pool.query(
            'SELECT id FROM pos_comida_vista_sections WHERE id = ? AND company_id = ? LIMIT 1',
            [sectionId, companyId]
        );
        if (secRows.length === 0) return res.status(404).json({ message: 'Sección no encontrada' });

        let prodSql = `
            SELECT p.id
            FROM products p
            WHERE p.company_id = ? AND p.category_id = ? AND p.status = 'activo'
        `;
        const prodParams = [companyId, categoryId];
        if (branchId) {
            prodSql += ' AND EXISTS (SELECT 1 FROM product_branch pb WHERE pb.product_id = p.id AND pb.branch_id = ?)';
            prodParams.push(branchId);
        }
        prodSql += ' ORDER BY p.nombre ASC LIMIT 200';
        const [products] = await pool.query(prodSql, prodParams);

        const [existing] = await pool.query(
            'SELECT product_id FROM pos_comida_vista_items WHERE section_id = ? AND company_id = ? AND product_id IS NOT NULL',
            [sectionId, companyId]
        );
        const existingIds = new Set(existing.map((e) => Number(e.product_id)));

        const [[maxRow]] = await pool.query(
            'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM pos_comida_vista_items WHERE section_id = ? AND company_id = ?',
            [sectionId, companyId]
        );
        let nextSort = (maxRow?.max_sort || 0) + 1;

        const rows = [];
        for (const p of products) {
            if (existingIds.has(Number(p.id))) continue;
            rows.push([companyId, branchId, sectionId, p.id, null, null, null, nextSort++, 1]);
        }

        if (rows.length > 0) {
            await pool.query(
                `INSERT INTO pos_comida_vista_items
                 (company_id, branch_id, section_id, product_id, combo_id, display_name, color, sort_order, is_active)
                 VALUES ?`,
                [rows]
            );
        }
        res.status(201).json({ addedCount: rows.length });
    } catch (error) {
        console.error('Error in importCategoryItems:', error);
        res.status(500).json({ message: 'Error al importar categoría' });
    }
};

const updateItem = async (req, res) => {
    try {
        const companyId = req.company_id;
        const { id } = req.params;
        const updates = {};

        if (req.body?.display_name !== undefined) {
            const clean = String(req.body.display_name || '').trim().slice(0, 150);
            updates.display_name = clean || null;
        }
        if (req.body?.section_id !== undefined) {
            const targetSec = toNullableInt(req.body.section_id);
            if (!targetSec) return res.status(400).json({ message: 'Sección inválida' });
            const [sec] = await pool.query(
                'SELECT id FROM pos_comida_vista_sections WHERE id = ? AND company_id = ? LIMIT 1',
                [targetSec, companyId]
            );
            if (sec.length === 0) return res.status(404).json({ message: 'Sección destino no encontrada' });
            updates.section_id = targetSec;
        }
        if (req.body?.color !== undefined) updates.color = normalizeColor(req.body.color, null);
        if (req.body?.sort_order !== undefined && Number.isFinite(Number(req.body.sort_order))) {
            updates.sort_order = Math.trunc(Number(req.body.sort_order));
        }
        if (req.body?.is_active !== undefined) {
            updates.is_active = req.body.is_active === false || req.body.is_active === 0 ? 0 : 1;
        }

        if (Object.keys(updates).length > 0) {
            const [result] = await pool.query(
                'UPDATE pos_comida_vista_items SET ? WHERE id = ? AND company_id = ?',
                [updates, id, companyId]
            );
            if (result.affectedRows === 0) return res.status(404).json({ message: 'Ítem no encontrado' });
        }
        res.json({ message: 'Ítem actualizado' });
    } catch (error) {
        console.error('Error in updateItem:', error);
        res.status(500).json({ message: 'Error al actualizar ítem' });
    }
};

const reorderItems = async (req, res) => {
    try {
        const companyId = req.company_id;
        const orderedIds = Array.isArray(req.body?.ordered_ids) ? req.body.ordered_ids : [];
        for (let i = 0; i < orderedIds.length; i++) {
            const itemId = toNullableInt(orderedIds[i]);
            if (!itemId) continue;
            await pool.query(
                'UPDATE pos_comida_vista_items SET sort_order = ? WHERE id = ? AND company_id = ?',
                [i + 1, itemId, companyId]
            );
        }
        res.json({ message: 'Orden actualizado' });
    } catch (error) {
        console.error('Error in reorderItems:', error);
        res.status(500).json({ message: 'Error al reordenar ítems' });
    }
};

const deleteItem = async (req, res) => {
    try {
        const [result] = await pool.query(
            'DELETE FROM pos_comida_vista_items WHERE id = ? AND company_id = ?',
            [req.params.id, req.company_id]
        );
        if (result.affectedRows === 0) return res.status(404).json({ message: 'Ítem no encontrado' });
        res.json({ message: 'Ítem eliminado' });
    } catch (error) {
        console.error('Error in deleteItem:', error);
        res.status(500).json({ message: 'Error al eliminar ítem' });
    }
};

module.exports = {
    addItems,
    importCategoryItems,
    updateItem,
    reorderItems,
    deleteItem
};
