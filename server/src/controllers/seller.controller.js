const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const {
    findMatchingSeller,
    hasDuplicatePin,
    invalidateCompanySellerPinCache,
    checkLoginPosRateLimit,
    recordLoginPosFailure,
    clearLoginPosFailures
} = require('../services/sellerPinAuth.service');

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;
const ALLOWED_SELLER_FIELDS = [
    'nombre',
    'branch_id',
    'pos_id',
    'status',
    'allow_price_edit',
    'employee_id',
    'is_egg_seller'
];

const isDuplicatePin = async (companyId, branchId, rawPin, excludeSellerId = null) => {
    let sql = 'SELECT id, password FROM sellers WHERE company_id = ?';
    const params = [companyId];
    if (branchId !== null && branchId !== undefined && branchId !== '') {
        sql += ' AND branch_id = ?';
        params.push(branchId);
    }
    if (excludeSellerId !== null && excludeSellerId !== undefined) {
        sql += ' AND id != ?';
        params.push(excludeSellerId);
    }
    const [rows] = await pool.query(sql, params);
    return hasDuplicatePin(rawPin, rows);
};

const buildSellerPayload = (body = {}) => {
    const payload = {};
    for (const field of ALLOWED_SELLER_FIELDS) {
        if (!Object.prototype.hasOwnProperty.call(body, field) || body[field] === undefined) continue;
        if (field === 'allow_price_edit' || field === 'is_egg_seller') {
            payload[field] = body[field] === true || body[field] === 1 || body[field] === '1' ? 1 : 0;
        } else if (field === 'branch_id' || field === 'pos_id' || field === 'employee_id') {
            payload[field] = body[field] === '' || body[field] === null ? null : Number(body[field]);
        } else {
            payload[field] = body[field];
        }
    }
    return payload;
};

const getSellers = async (req, res) => {
    const { search = '', page = 1, limit = 15 } = req.query;
    const offset = (page - 1) * limit;
    
    try {
        let query = `
            SELECT s.id, s.company_id, s.branch_id, s.pos_id, s.employee_id, s.is_egg_seller,
                   s.nombre, s.status, s.allow_price_edit, s.created_at, s.updated_at,
                   b.nombre as branch_name, p.nombre as pos_name,
                (SELECT ps.id
                 FROM pos_shifts ps
                 WHERE ps.status = 'open'
                   AND (ps.seller_id = s.id OR EXISTS (
                       SELECT 1 FROM pos_shift_sellers pss
                       WHERE pss.shift_id = ps.id AND pss.seller_id = s.id
                   ))
                   AND ps.company_id = s.company_id
                 LIMIT 1) as assigned_shift_id
            FROM sellers s
            LEFT JOIN branches b ON s.branch_id = b.id
            LEFT JOIN points_of_sale p ON s.pos_id = p.id
            WHERE s.company_id = ?
        `;
        let countQuery = `SELECT COUNT(*) as total FROM sellers WHERE company_id = ?`;
        const params = [req.company_id];
        const countParams = [req.company_id];

        if (search) {
            const searchPattern = `%${search}%`;
            query += ` AND s.nombre LIKE ?`;
            countQuery += ` AND nombre LIKE ?`;
            params.push(searchPattern);
            countParams.push(searchPattern);
        }

        query += ` ORDER BY s.created_at DESC LIMIT ? OFFSET ?`;
        params.push(parseInt(limit), parseInt(offset));

        const [rows] = await pool.query(query, params);
        const [totalRows] = await pool.query(countQuery, countParams);

        res.json({
            data: rows,
            pagination: {
                total: totalRows[0].total,
                page: parseInt(page),
                limit: parseInt(limit),
                totalPages: Math.ceil(totalRows[0].total / limit)
            }
        });
    } catch (error) {
        console.error('Error in getSellers:', error);
        res.status(500).json({ message: 'Error al obtener vendedores' });
    }
};

const createSeller = async (req, res) => {
    const payload = buildSellerPayload(req.body);
    payload.company_id = req.company_id;
    const rawPin = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!rawPin) {
        return res.status(400).json({ message: 'La contraseña (PIN) es obligatoria' });
    }

    try {
        if (await isDuplicatePin(req.company_id, payload.branch_id, rawPin, null)) {
            return res.status(400).json({ message: 'Ya existe otro vendedor con ese PIN en esta sucursal' });
        }

        payload.password = await bcrypt.hash(rawPin, 10);
        const [result] = await pool.query('INSERT INTO sellers SET ?', [payload]);
        invalidateCompanySellerPinCache(req.company_id);
        const { password: _omitted, ...safePayload } = payload;
        res.status(201).json({ id: result.insertId, ...safePayload });
    } catch (error) {
        console.error('Error in createSeller:', error);
        res.status(500).json({ message: 'Error al crear vendedor' });
    }
};

const updateSeller = async (req, res) => {
    const { id } = req.params;
    const payload = buildSellerPayload(req.body);
    const rawPin = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    try {
        if (rawPin.length > 0 && !BCRYPT_HASH_REGEX.test(rawPin)) {
            let targetBranchId = payload.branch_id;
            if (targetBranchId === undefined) {
                const [existing] = await pool.query(
                    'SELECT branch_id FROM sellers WHERE id = ? AND company_id = ? LIMIT 1',
                    [id, req.company_id]
                );
                if (existing.length === 0) {
                    return res.status(404).json({ message: 'Vendedor no encontrado' });
                }
                targetBranchId = existing[0].branch_id;
            }

            if (await isDuplicatePin(req.company_id, targetBranchId, rawPin, Number(id))) {
                return res.status(400).json({ message: 'Ya existe otro vendedor con ese PIN en esta sucursal' });
            }

            payload.password = await bcrypt.hash(rawPin, 10);
        }

        if (Object.keys(payload).length === 0) {
            return res.json({ message: 'Sin cambios que actualizar' });
        }

        await pool.query('UPDATE sellers SET ? WHERE id = ? AND company_id = ?', [payload, id, req.company_id]);
        invalidateCompanySellerPinCache(req.company_id);
        res.json({ message: 'Vendedor actualizado' });
    } catch (error) {
        console.error('Error in updateSeller:', error);
        res.status(500).json({ message: 'Error al actualizar vendedor' });
    }
};

const deleteSeller = async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query('DELETE FROM sellers WHERE id = ? AND company_id = ?', [id, req.company_id]);
        invalidateCompanySellerPinCache(req.company_id);
        res.json({ message: 'Vendedor eliminado' });
    } catch (error) {
        console.error('Error in deleteSeller:', error);
        res.status(500).json({ message: 'Error al eliminar vendedor' });
    }
};

const loginPos = async (req, res) => {
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!rawPassword) {
        return res.status(400).json({ message: 'La contraseña es obligatoria' });
    }

    const forwarded = req.headers['x-forwarded-for'];
    const clientIp = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') || req.ip || 'unknown';
    const rateLimit = checkLoginPosRateLimit(req.company_id, clientIp);
    if (rateLimit.blocked) {
        return res.status(429).json({
            message: 'Demasiados intentos de PIN fallidos. Espere unos segundos e intente de nuevo.',
            retryAfterSeconds: rateLimit.retryAfterSeconds
        });
    }

    try {
        const [sellers] = await pool.query(`
            SELECT s.*, p.nombre as pos_name, b.nombre as branch_name, b.omitir_digito_verificador as omitir_digito_verificador
            FROM sellers s
            LEFT JOIN points_of_sale p ON s.pos_id = p.id
            LEFT JOIN branches b ON s.branch_id = b.id
            WHERE s.company_id = ? AND s.status = 'activo'
            ORDER BY CASE WHEN s.branch_id = ? THEN 0 ELSE 1 END, s.id ASC
        `, [req.company_id, req.branch_id || 0]);

        const seller = await findMatchingSeller(req.company_id, req.branch_id || 0, rawPassword, sellers);
        if (seller) {
            clearLoginPosFailures(req.company_id, clientIp);

            // Obtener POS del turno activo del vendedor (ya no del campo pos_id del seller)
            let posId = seller.pos_id;
            let posName = seller.pos_name;
            const [activeShift] = await pool.query(
                `SELECT ps.pos_id, p.nombre as pos_name 
                 FROM pos_shifts ps
                 LEFT JOIN points_of_sale p ON ps.pos_id = p.id
                 WHERE (ps.seller_id = ? OR EXISTS (
                     SELECT 1 FROM pos_shift_sellers pss
                     WHERE pss.shift_id = ps.id AND pss.seller_id = ?
                 )) AND ps.company_id = ? AND ps.status = 'open'
                 ORDER BY ps.start_time DESC LIMIT 1`,
                [seller.id, seller.id, req.company_id]
            );
            if (activeShift.length > 0) {
                posId = activeShift[0].pos_id;
                posName = activeShift[0].pos_name || posName;
            }
            return res.json({
                seller_id: seller.id,
                seller_name: seller.nombre,
                pos_id: posId,
                pos_name: posName,
                branch_id: seller.branch_id,
                branch_name: seller.branch_name,
                allow_price_edit: !!seller.allow_price_edit,
                omitir_digito_verificador: !!seller.omitir_digito_verificador
            });
        }

        recordLoginPosFailure(req.company_id, clientIp);
        res.status(401).json({ message: 'Contraseña incorrecta o vendedor inactivo' });
    } catch (error) {
        console.error('Error in loginPos:', error);
        res.status(500).json({ message: 'Error en la autenticación del vendedor' });
    }
};

module.exports = { getSellers, createSeller, updateSeller, deleteSeller, loginPos };
