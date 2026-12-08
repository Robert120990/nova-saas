const pool = require('../config/db');
const notificationService = require('../services/notification.service');
const asyncHandler = require('../utils/asyncHandler');
const {
    VALID_CXC_MODES,
    getCxcBranchConfigMap,
    saveCxcBranchConfig
} = require('../services/cxcBranchConfig.service');

const cleanEmptyStrings = (body) => {
    const data = {};
    Object.entries(body || {}).forEach(([key, value]) => {
        if (!(typeof value === 'string' && value.trim() === '')) {
            data[key] = value;
        }
    });
    return data;
};

const respondDupEntry = (error, res) => {
    const msg = error.sqlMessage?.includes('codigo_mh')
        ? 'El código MH ya existe en esta empresa'
        : 'El código de sucursal ya existe en esta empresa';
    res.status(409).json({ message: msg });
};

const getBranches = asyncHandler(async (req, res) => {
    const companyId = req.query.company_id || req.company_id;
    const userId = req.user.id;
    const isSuperAdmin = req.user.role === 'SuperAdmin';

    let sql = `
        SELECT b.*,
               d.description AS departamento_nombre,
               m.description AS municipio_nombre,
               dist.description AS distrito_nombre
        FROM branches b
        LEFT JOIN cat_012_departamento d ON b.departamento = d.code
        LEFT JOIN cat_013_municipio m ON b.municipio = m.code and b.departamento = m.dep_code
        LEFT JOIN cat_008_distrito dist ON b.distrito = dist.code AND b.departamento = dist.dep_code
        WHERE b.company_id = ?
    `;
    let params = [companyId];

    if (!isSuperAdmin) {
        sql += ` AND b.id IN (SELECT sucursal_id FROM usuario_sucursal WHERE usuario_id = ?)`;
        params.push(userId);
    }

    const [rows] = await pool.query(sql, params);
    const cxcConfigMap = await getCxcBranchConfigMap(companyId, rows.map(r => r.id));
    const enriched = rows.map(r => {
        const cxcCfg = cxcConfigMap.get(Number(r.id));
        return {
            ...r,
            cxc_source_mode: cxcCfg?.mode || 'dte_only',
            creditos_afectan_cxc_desde: cxcCfg?.desdeFecha || null
        };
    });
    res.json(enriched);
});

const createBranch = asyncHandler(async (req, res) => {
    const codigo = (req.body.codigo || '').trim();
    const nombre = (req.body.nombre || '').trim();
    if (!codigo || !nombre) {
        return res.status(400).json({ message: 'El código y el nombre de la sucursal son obligatorios' });
    }
    const rawCxcMode = req.body.cxc_source_mode !== undefined ? String(req.body.cxc_source_mode).trim() : null;
    const rawCxcDesde = req.body.creditos_afectan_cxc_desde ?? null;
    if (rawCxcMode && !VALID_CXC_MODES.includes(rawCxcMode)) {
        return res.status(400).json({ message: 'Modo de CxC inválido' });
    }
    const data = cleanEmptyStrings(req.body);
    delete data.cxc_source_mode;
    delete data.creditos_afectan_cxc_desde;
    data.codigo = codigo;
    data.nombre = nombre;
    data.tipo_establecimiento = req.body.tipo_establecimiento || '01';
    data.company_id = req.company_id;
    if (data.discount_percentages) {
        if (typeof data.discount_percentages === 'string') {
            try {
                const parsed = JSON.parse(data.discount_percentages);
                data.discount_percentages = JSON.stringify(parsed);
            } catch (e) {
                data.discount_percentages = JSON.stringify(data.discount_percentages.split(',').map(s => s.trim()).filter(Boolean));
            }
        } else if (Array.isArray(data.discount_percentages)) {
            data.discount_percentages = JSON.stringify(data.discount_percentages);
        }
    }
    if (data.max_discount_amount !== undefined) {
        data.max_discount_amount = data.max_discount_amount !== null && data.max_discount_amount !== '' ? parseFloat(data.max_discount_amount) : null;
    }
    if (data.max_discount_percentage !== undefined) {
        data.max_discount_percentage = data.max_discount_percentage !== null && data.max_discount_percentage !== '' ? parseFloat(data.max_discount_percentage) : null;
    }
    if (data.omitir_digito_verificador !== undefined) {
        data.omitir_digito_verificador = (data.omitir_digito_verificador === 1 || data.omitir_digito_verificador === '1' || data.omitir_digito_verificador === true || data.omitir_digito_verificador === 'true') ? 1 : 0;
    }
    if (data.remision_con_valores !== undefined) {
        data.remision_con_valores = (data.remision_con_valores === 1 || data.remision_con_valores === '1' || data.remision_con_valores === true || data.remision_con_valores === 'true') ? 1 : 0;
    } else {
        data.remision_con_valores = 0;
    }
    delete data.remove_logo;
    if (req.file) {
        data.logo_url = '/uploads/' + req.file.filename;
    }
    try {
        const [result] = await pool.query('INSERT INTO branches SET ?', [data]);
        if (rawCxcMode && result.insertId) {
            await saveCxcBranchConfig(req.company_id, result.insertId, {
                mode: rawCxcMode,
                desdeFecha: rawCxcDesde
            });
        }
        if (req.user?.id && result.insertId) {
            await pool.query(
                'INSERT IGNORE INTO usuario_sucursal (usuario_id, sucursal_id) VALUES (?, ?)',
                [req.user.id, result.insertId]
            ).catch(() => {});
        }
        notificationService.notify('branch_created', req.company_id, result.insertId, {
            sucursal_id: result.insertId,
            nombre,
            codigo
        }).catch(() => {});
        res.status(201).json({ id: result.insertId, ...data });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return respondDupEntry(error, res);
        throw error;
    }
});

const updateBranch = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const rawCxcMode = req.body.cxc_source_mode !== undefined ? String(req.body.cxc_source_mode).trim() : null;
    const rawCxcDesde = req.body.creditos_afectan_cxc_desde ?? null;
    if (rawCxcMode && !VALID_CXC_MODES.includes(rawCxcMode)) {
        return res.status(400).json({ message: 'Modo de CxC inválido' });
    }
    const data = cleanEmptyStrings(req.body);
    delete data.cxc_source_mode;
    delete data.creditos_afectan_cxc_desde;
    if (data.discount_percentages !== undefined) {
        if (typeof data.discount_percentages === 'string') {
            try {
                const parsed = JSON.parse(data.discount_percentages);
                data.discount_percentages = JSON.stringify(parsed);
            } catch (e) {
                data.discount_percentages = JSON.stringify(data.discount_percentages.split(',').map(s => s.trim()).filter(Boolean));
            }
        } else if (Array.isArray(data.discount_percentages)) {
            data.discount_percentages = JSON.stringify(data.discount_percentages);
        }
    }
    if (data.max_discount_amount !== undefined) {
        data.max_discount_amount = data.max_discount_amount !== null && data.max_discount_amount !== '' ? parseFloat(data.max_discount_amount) : null;
    }
    if (data.max_discount_percentage !== undefined) {
        data.max_discount_percentage = data.max_discount_percentage !== null && data.max_discount_percentage !== '' ? parseFloat(data.max_discount_percentage) : null;
    }
    if (data.omitir_digito_verificador !== undefined) {
        data.omitir_digito_verificador = (data.omitir_digito_verificador === 1 || data.omitir_digito_verificador === '1' || data.omitir_digito_verificador === true || data.omitir_digito_verificador === 'true') ? 1 : 0;
    }
    if (data.remision_con_valores !== undefined) {
        data.remision_con_valores = (data.remision_con_valores === 1 || data.remision_con_valores === '1' || data.remision_con_valores === true || data.remision_con_valores === 'true') ? 1 : 0;
    }
    if (data.remove_logo === '1' || data.remove_logo === 'true') {
        data.logo_url = null;
    }
    delete data.remove_logo;
    if (req.file) {
        data.logo_url = '/uploads/' + req.file.filename;
    }
    if (Object.keys(data).length === 0 && !rawCxcMode) {
        return res.status(400).json({ message: 'No hay datos para actualizar' });
    }
    try {
        if (Object.keys(data).length > 0) {
            const [result] = await pool.query('UPDATE branches SET ? WHERE id = ? AND company_id = ?', [data, id, req.company_id]);
            if (result.affectedRows === 0) return res.status(404).json({ message: 'Establecimiento no encontrado' });
        } else {
            const [exists] = await pool.query('SELECT id FROM branches WHERE id = ? AND company_id = ?', [id, req.company_id]);
            if (exists.length === 0) return res.status(404).json({ message: 'Establecimiento no encontrado' });
        }
        if (rawCxcMode) {
            await saveCxcBranchConfig(req.company_id, Number(id), {
                mode: rawCxcMode,
                desdeFecha: rawCxcDesde
            });
        }
        res.json({ message: 'Establecimiento actualizado' });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return respondDupEntry(error, res);
        throw error;
    }
});

const deleteBranch = asyncHandler(async (req, res) => {
    const { id } = req.params;
    await pool.query('DELETE FROM branches WHERE id = ? AND company_id = ?', [id, req.company_id]);
    res.json({ message: 'Sucursal eliminada' });
});

module.exports = { getBranches, createBranch, updateBranch, deleteBranch };
