const pool = require('../../config/db');
const {
    validateRtspPath,
    getAllowedBranchIds,
    ensureBranchAccess
} = require('./cctvCore.controller');

const listCameras = async (req, res) => {
    try {
        const branchId = req.query.branch_id ? Number(req.query.branch_id) : null;
        const deviceId = req.query.device_id ? Number(req.query.device_id) : null;
        const includeInactive = req.query.include_inactive === '1' || req.query.include_inactive === 'true';
        const allowed = await getAllowedBranchIds(req);

        if (branchId && allowed !== null && !allowed.includes(branchId)) {
            return res.status(403).json({ message: 'Sin acceso a esta sucursal' });
        }

        const params = [req.company_id];
        let filters = '';
        if (branchId) {
            filters += ' AND c.branch_id = ?';
            params.push(branchId);
        } else if (allowed !== null) {
            if (allowed.length === 0) return res.json({ data: [] });
            filters += ' AND c.branch_id IN (?)';
            params.push(allowed);
        }
        if (deviceId) {
            filters += ' AND c.device_id = ?';
            params.push(deviceId);
        }
        if (!includeInactive) {
            filters += " AND c.activa = 1 AND d.status = 'activo'";
        }

        const [rows] = await pool.query(
            `SELECT c.id, c.company_id, c.branch_id, b.nombre AS branch_name,
                    c.device_id, d.nombre AS device_name, d.marca AS device_brand, d.ip AS device_ip,
                    d.status AS device_status, c.channel, c.nombre, c.ubicacion, c.stream_profile,
                    c.rtsp_path_main, c.rtsp_path_sub, c.activa, c.sort_order,
                    c.last_health_status, c.last_health_at, c.last_health_error
             FROM cctv_cameras c
             JOIN cctv_devices d ON d.id = c.device_id
             JOIN branches b ON b.id = c.branch_id
             WHERE c.company_id = ? ${filters}
             ORDER BY b.nombre ASC, d.nombre ASC, c.sort_order ASC, c.channel ASC`,
            params
        );
        return res.json({ data: rows });
    } catch (error) {
        console.error('[CCTV listCameras]:', error);
        return res.status(500).json({ message: 'Error al listar cámaras' });
    }
};

const updateCamera = async (req, res) => {
    try {
        const cameraId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT * FROM cctv_cameras WHERE id = ? AND company_id = ? LIMIT 1',
            [cameraId, req.company_id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Cámara no encontrada' });
        const existing = rows[0];
        const access = await ensureBranchAccess(req, existing.branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const { nombre, ubicacion, stream_profile, rtsp_path_main, rtsp_path_sub, activa, sort_order } = req.body || {};

        let mainPathVal = existing.rtsp_path_main;
        if (rtsp_path_main !== undefined) {
            const checkMain = validateRtspPath(rtsp_path_main);
            if (!checkMain.ok) return res.status(400).json({ message: `Ruta Main: ${checkMain.message}` });
            mainPathVal = checkMain.value;
        }
        let subPathVal = existing.rtsp_path_sub;
        if (rtsp_path_sub !== undefined) {
            const checkSub = validateRtspPath(rtsp_path_sub);
            if (!checkSub.ok) return res.status(400).json({ message: `Ruta Sub: ${checkSub.message}` });
            subPathVal = checkSub.value;
        }

        await pool.query(
            `UPDATE cctv_cameras
             SET nombre = ?, ubicacion = ?, stream_profile = ?, rtsp_path_main = ?, rtsp_path_sub = ?, activa = ?, sort_order = ?
             WHERE id = ? AND company_id = ?`,
            [
                nombre !== undefined ? String(nombre).trim() : existing.nombre,
                ubicacion !== undefined ? (ubicacion ? String(ubicacion).trim() : null) : existing.ubicacion,
                ['main', 'sub'].includes(stream_profile) ? stream_profile : existing.stream_profile,
                mainPathVal,
                subPathVal,
                activa !== undefined ? (activa ? 1 : 0) : existing.activa,
                sort_order !== undefined ? (Number(sort_order) || 0) : existing.sort_order,
                cameraId,
                req.company_id
            ]
        );
        return res.json({ message: 'Cámara actualizada' });
    } catch (error) {
        console.error('[CCTV updateCamera]:', error);
        return res.status(500).json({ message: 'Error al actualizar cámara' });
    }
};

const deleteCamera = async (req, res) => {
    try {
        const cameraId = Number(req.params.id);
        const [rows] = await pool.query(
            'SELECT branch_id FROM cctv_cameras WHERE id = ? AND company_id = ? LIMIT 1',
            [cameraId, req.company_id]
        );
        if (!rows.length) return res.status(404).json({ message: 'Cámara no encontrada' });
        const access = await ensureBranchAccess(req, rows[0].branch_id);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        await pool.query('DELETE FROM cctv_cameras WHERE id = ? AND company_id = ?', [cameraId, req.company_id]);
        return res.json({ message: 'Cámara eliminada' });
    } catch (error) {
        console.error('[CCTV deleteCamera]:', error);
        return res.status(500).json({ message: 'Error al eliminar cámara' });
    }
};

module.exports = {
    listCameras,
    updateCamera,
    deleteCamera
};
