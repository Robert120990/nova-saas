const pool = require('../../config/db');
const {
    encryptDevicePassword,
    validateDeviceInput,
    validateRtspPath
} = require('../../services/cctv/rtspUrlBuilder.service');
const { getBranchAgentStatus } = require('../../services/cctv/cctvAgent.service');

async function getAllowedBranchIds(req) {
    if (req.user?.role === 'SuperAdmin') {
        return null; // todas las sucursales de la empresa
    }
    if (!req.user?.id) {
        return [];
    }
    const [rows] = await pool.query(
        'SELECT sucursal_id FROM usuario_sucursal WHERE usuario_id = ?',
        [req.user.id]
    );
    return rows.map(r => Number(r.sucursal_id)).filter(n => Number.isInteger(n) && n > 0);
}

async function ensureBranchAccess(req, branchId) {
    const [bRows] = await pool.query(
        'SELECT id, nombre FROM branches WHERE id = ? AND company_id = ? LIMIT 1',
        [branchId, req.company_id]
    );
    if (!bRows.length) return { ok: false, status: 404, message: 'Sucursal no encontrada en esta empresa' };
    const allowed = await getAllowedBranchIds(req);
    if (allowed !== null && !allowed.includes(Number(branchId))) {
        return { ok: false, status: 403, message: 'No tiene permiso para acceder a las cámaras de esta sucursal' };
    }
    return { ok: true, branch: bRows[0] };
}

async function createMissingChannels(deviceId, companyId, branchId, totalChannels) {
    const count = Math.max(1, Math.min(64, Number(totalChannels) || 8));
    const [existing] = await pool.query(
        'SELECT channel FROM cctv_cameras WHERE device_id = ?',
        [deviceId]
    );
    const existingSet = new Set(existing.map(r => Number(r.channel)));
    const values = [];
    for (let ch = 1; ch <= count; ch++) {
        if (!existingSet.has(ch)) {
            values.push([companyId, branchId, deviceId, ch, `Cámara ${String(ch).padStart(2, '0')}`, 'sub', 1, ch]);
        }
    }
    if (values.length > 0) {
        await pool.query(
            `INSERT INTO cctv_cameras
             (company_id, branch_id, device_id, channel, nombre, stream_profile, activa, sort_order)
             VALUES ?`,
            [values]
        );
    }
    return values.length;
}

const listBranchesWithCctv = async (req, res) => {
    try {
        const allowed = await getAllowedBranchIds(req);
        const params = [req.company_id];
        let whereBranch = '';
        if (allowed !== null && allowed.length > 0) {
            whereBranch = 'AND b.id IN (?)';
            params.push(allowed);
        } else if (allowed !== null) {
            return res.json({ data: [] });
        }

        const [branches] = await pool.query(
            `SELECT b.id, b.nombre,
                    (SELECT COUNT(*) FROM cctv_devices d WHERE d.company_id = b.company_id AND d.branch_id = b.id AND d.status = 'activo') AS devices_count,
                    (SELECT COUNT(*) FROM cctv_cameras c WHERE c.company_id = b.company_id AND c.branch_id = b.id AND c.activa = 1) AS cameras_count
             FROM branches b
             WHERE b.company_id = ? ${whereBranch}
             ORDER BY b.nombre ASC`,
            params
        );

        const data = await Promise.all(branches.map(async (b) => ({
            ...b,
            agent: await getBranchAgentStatus(req.company_id, b.id)
        })));
        return res.json({ data });
    } catch (error) {
        console.error('[CCTV listBranchesWithCctv]:', error);
        return res.status(500).json({ message: 'Error al consultar sucursales CCTV' });
    }
};

const listDevices = async (req, res) => {
    try {
        const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
        const allowed = await getAllowedBranchIds(req);
        if (branchId && allowed !== null && !allowed.includes(branchId)) {
            return res.status(403).json({ message: 'Sin acceso a esta sucursal' });
        }

        const params = [req.company_id];
        let filters = '';
        if (branchId) {
            filters += ' AND d.branch_id = ?';
            params.push(branchId);
        } else if (allowed !== null) {
            if (allowed.length === 0) return res.json({ data: [] });
            filters += ' AND d.branch_id IN (?)';
            params.push(allowed);
        }

        const [rows] = await pool.query(
            `SELECT d.id, d.company_id, d.branch_id, b.nombre AS branch_name,
                    d.nombre, d.marca, d.ip, d.puerto_rtsp, d.puerto_http, d.canales,
                    d.usuario, d.status, d.last_probe_at, d.last_probe_ok, d.last_probe_ms, d.last_probe_error,
                    (SELECT COUNT(*) FROM cctv_cameras c WHERE c.device_id = d.id) AS cameras_count,
                    (SELECT COUNT(*) FROM cctv_cameras c WHERE c.device_id = d.id AND c.activa = 1) AS active_cameras_count,
                    d.created_at, d.updated_at
             FROM cctv_devices d
             JOIN branches b ON b.id = d.branch_id
             WHERE d.company_id = ? ${filters}
             ORDER BY b.nombre ASC, d.nombre ASC`,
            params
        );
        return res.json({ data: rows });
    } catch (error) {
        console.error('[CCTV listDevices]:', error);
        return res.status(500).json({ message: 'Error al listar grabadores CCTV' });
    }
};

const createDevice = async (req, res) => {
    try {
        const {
            branch_id,
            nombre,
            marca = 'hikvision',
            ip,
            puerto_rtsp = 554,
            puerto_http = 80,
            canales = 8,
            usuario = 'admin',
            password = '',
            status = 'activo'
        } = req.body || {};

        if (!branch_id || !String(nombre || '').trim() || !String(ip || '').trim()) {
            return res.status(400).json({ message: 'Sucursal, nombre e IP del grabador son obligatorios' });
        }
        const validated = validateDeviceInput({ ip, puerto_rtsp, puerto_http, marca });
        if (!validated.ok) {
            return res.status(400).json({ message: validated.message });
        }
        const access = await ensureBranchAccess(req, Number(branch_id));
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const passwordEnc = encryptDevicePassword(password);
        const safeChannels = Math.max(1, Math.min(64, Number(canales) || 8));

        const [result] = await pool.query(
            `INSERT INTO cctv_devices
             (company_id, branch_id, nombre, marca, ip, puerto_rtsp, puerto_http, canales, usuario, password_enc, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                req.company_id,
                Number(branch_id),
                String(nombre).trim(),
                validated.marca,
                validated.ip,
                validated.puerto_rtsp,
                validated.puerto_http,
                safeChannels,
                String(usuario || 'admin').trim(),
                passwordEnc,
                status === 'inactivo' ? 'inactivo' : 'activo'
            ]
        );

        const createdChannels = await createMissingChannels(result.insertId, req.company_id, Number(branch_id), safeChannels);
        return res.status(201).json({
            id: result.insertId,
            message: `Grabador creado con ${createdChannels} canales generados`,
            createdChannels
        });
    } catch (error) {
        console.error('[CCTV createDevice]:', error);
        return res.status(500).json({ message: 'Error al registrar grabador CCTV' });
    }
};

const updateDevice = async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const [existingRows] = await pool.query(
            'SELECT * FROM cctv_devices WHERE id = ? AND company_id = ? LIMIT 1',
            [deviceId, req.company_id]
        );
        if (!existingRows.length) return res.status(404).json({ message: 'Grabador no encontrado' });
        const existing = existingRows[0];

        const targetBranchId = req.body.branch_id ? Number(req.body.branch_id) : Number(existing.branch_id);
        const access = await ensureBranchAccess(req, targetBranchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const { nombre, marca, ip, puerto_rtsp, puerto_http, canales, usuario, password, status } = req.body || {};
        const validated = validateDeviceInput({
            ip: ip !== undefined ? ip : existing.ip,
            puerto_rtsp: puerto_rtsp !== undefined ? puerto_rtsp : existing.puerto_rtsp,
            puerto_http: puerto_http !== undefined ? puerto_http : existing.puerto_http,
            marca: marca !== undefined ? marca : existing.marca
        });
        if (!validated.ok) {
            return res.status(400).json({ message: validated.message });
        }

        const newPasswordEnc = (password !== undefined && String(password) !== '')
            ? encryptDevicePassword(password)
            : existing.password_enc;

        const safeChannels = canales !== undefined
            ? Math.max(1, Math.min(64, Number(canales) || existing.canales))
            : existing.canales;

        await pool.query(
            `UPDATE cctv_devices
             SET branch_id = ?, nombre = ?, marca = ?, ip = ?, puerto_rtsp = ?, puerto_http = ?,
                 canales = ?, usuario = ?, password_enc = ?, status = ?
             WHERE id = ? AND company_id = ?`,
            [
                targetBranchId,
                nombre !== undefined ? String(nombre).trim() : existing.nombre,
                validated.marca,
                validated.ip,
                validated.puerto_rtsp,
                validated.puerto_http,
                safeChannels,
                usuario !== undefined ? String(usuario).trim() : existing.usuario,
                newPasswordEnc,
                status === 'inactivo' ? 'inactivo' : (status === 'activo' ? 'activo' : existing.status),
                deviceId,
                req.company_id
            ]
        );

        await pool.query(
            'UPDATE cctv_cameras SET branch_id = ? WHERE device_id = ? AND company_id = ?',
            [targetBranchId, deviceId, req.company_id]
        );
        const createdChannels = await createMissingChannels(deviceId, req.company_id, targetBranchId, safeChannels);

        return res.json({
            message: 'Grabador actualizado',
            passwordUpdated: Boolean(password !== undefined && String(password) !== ''),
            createdChannels
        });
    } catch (error) {
        console.error('[CCTV updateDevice]:', error);
        return res.status(500).json({ message: 'Error al actualizar grabador CCTV' });
    }
};

const deleteDevice = async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT branch_id FROM cctv_devices WHERE id = ? AND company_id = ? LIMIT 1',
            [deviceId, req.company_id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Grabador no encontrado' });
        const access = await ensureBranchAccess(req, rows[0].branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        await pool.query('DELETE FROM cctv_devices WHERE id = ? AND company_id = ?', [deviceId, req.company_id]);
        return res.json({ message: 'Grabador y sus canales eliminados' });
    } catch (error) {
        console.error('[CCTV deleteDevice]:', error);
        return res.status(500).json({ message: 'Error al eliminar grabador CCTV' });
    }
};

const syncDeviceChannels = async (req, res) => {
    try {
        const deviceId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT id, branch_id, canales FROM cctv_devices WHERE id = ? AND company_id = ? LIMIT 1',
            [deviceId, req.company_id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Grabador no encontrado' });
        const access = await ensureBranchAccess(req, rows[0].branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const created = await createMissingChannels(deviceId, req.company_id, rows[0].branch_id, rows[0].canales);
        return res.json({ message: created > 0 ? `Se crearon ${created} canales faltantes` : 'Todos los canales ya estaban registrados', created });
    } catch (error) {
        console.error('[CCTV syncDeviceChannels]:', error);
        return res.status(500).json({ message: 'Error al sincronizar canales' });
    }
};

module.exports = {
    validateDeviceInput,
    validateRtspPath,
    getAllowedBranchIds,
    ensureBranchAccess,
    listBranchesWithCctv,
    listDevices,
    createDevice,
    updateDevice,
    deleteDevice,
    syncDeviceChannels
};
