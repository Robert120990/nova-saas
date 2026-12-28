const pool = require('../config/db');
const { ensureBranchAccess, getAllowedBranchIds } = require('./cctv/cctvCore.controller');
const manifestService = require('../services/sipeAgent/sipeAgentManifest.service');
const discoveryService = require('../services/sipeAgent/sipeAgentDiscovery.service');
const hubService = require('../services/sipeAgent/sipeAgentHub.service');

const getManifest = (_req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        return res.json(manifestService.getManifest());
    } catch (error) {
        return res.status(500).json({ message: 'Error leyendo manifiesto del agente unificado', error: error.message });
    }
};

const downloadCoreScript = (_req, res) => {
    try {
        const meta = manifestService.getCoreMetadata();
        if (!meta?.available || !meta.buffer) {
            return res.status(404).json({ message: 'sipe-agent.js no encontrado en el servidor' });
        }
        res.setHeader('X-Agent-Version', meta.version);
        res.setHeader('X-Agent-Sha256', meta.sha256);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="sipe-agent.js"');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(meta.buffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error enviando sipe-agent.js', error: error.message });
    }
};

const downloadModuleScript = (req, res) => {
    try {
        const modName = String(req.params.name || '').trim().toLowerCase();
        const meta = manifestService.getModuleMetadata(modName);
        if (!meta || !meta.available || !meta.buffer) {
            return res.status(404).json({ message: `Módulo "${modName}" no encontrado` });
        }
        res.setHeader('X-Agent-Version', meta.version);
        res.setHeader('X-Agent-Sha256', meta.sha256);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${modName}-agent.js"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(meta.buffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error enviando módulo del agente', error: error.message });
    }
};

const listBranches = async (req, res) => {
    try {
        const allowed = await getAllowedBranchIds(req);
        const params = [req.company_id];
        let whereBranch = '';
        if (allowed !== null) {
            if (allowed.length === 0) return res.json({ data: [] });
            whereBranch = 'AND b.id IN (?)';
            params.push(allowed);
        }

        const [branches] = await pool.query(
            `SELECT b.id, b.nombre
             FROM branches b
             WHERE b.company_id = ? ${whereBranch}
             ORDER BY b.nombre ASC`,
            params
        );

        const data = branches.map((b) => ({
            ...b,
            ...hubService.getBranchOnlineSummary(req.company_id, b.id)
        }));
        return res.json({ data });
    } catch (error) {
        console.error('[SipeAgent listBranches]:', error);
        return res.status(500).json({ message: 'Error al consultar sucursales del agente unificado' });
    }
};

const getBranchStatus = async (req, res) => {
    try {
        const branchId = Number(req.query.branch_id || req.user?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const overview = await hubService.getBranchOverview(req.company_id, branchId);
        return res.json({ ...overview, branch: access.branch });
    } catch (error) {
        console.error('[SipeAgent getBranchStatus]:', error);
        return res.status(500).json({ message: 'Error consultando estado del agente unificado' });
    }
};

const downloadPackageZip = async (req, res) => {
    try {
        const branchId = Number(req.query.branch_id || req.user?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const agentKey = await discoveryService.getOrGenerateBranchKey(req.company_id, branchId);
        const serverUrl = manifestService.resolvePublicServerUrl(req);
        const zipBuffer = manifestService.buildUnifiedZipBuffer({
            serverUrl,
            companyId: req.company_id,
            branchId,
            branchName: access.branch?.nombre || '',
            agentKey
        });

        const safeName = String(access.branch?.nombre || `Sucursal_${branchId}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="SIPE-Agent-${safeName}.zip"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(zipBuffer);
    } catch (error) {
        console.error('[SipeAgent downloadPackageZip]:', error);
        return res.status(500).json({ message: 'Error generando paquete del Agente Unificado SIPE' });
    }
};

const setPreferredLeader = async (req, res) => {
    try {
        const branchId = Number(req.body?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const machineId = req.body?.machine_id ? String(req.body.machine_id).trim() : null;
        await discoveryService.setPreferredLeader(req.company_id, branchId, machineId);
        await hubService.reconcileBranch(req.company_id, branchId);

        return res.json({
            message: machineId
                ? 'PC designada como líder preferida de la estación. Roles reasignados.'
                : 'Elección de líder restaurada a modo 100% automático.',
            preferredLeaderMachineId: machineId
        });
    } catch (error) {
        console.error('[SipeAgent setPreferredLeader]:', error);
        return res.status(500).json({ message: 'Error actualizando líder de estación' });
    }
};

const triggerUpdateAll = async (req, res) => {
    try {
        const branchId = Number(req.body?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const notified = hubService.forceUpdateBranch(req.company_id, branchId);
        return res.json({
            message: notified > 0
                ? `Se envió orden de actualización inmediata a ${notified} equipo(s) conectado(s).`
                : 'No hay equipos conectados en esta sucursal ahora; se actualizarán automáticamente al reconectar.',
            notified
        });
    } catch (error) {
        console.error('[SipeAgent triggerUpdateAll]:', error);
        return res.status(500).json({ message: 'Error enviando actualización a los equipos' });
    }
};

const rotateKey = async (req, res) => {
    try {
        const branchId = Number(req.body?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const newKey = await hubService.rotateKeyAndDisconnect(req.company_id, branchId);
        return res.json({
            message: 'Clave unificada de sucursal rotada. Descargue e instale el nuevo paquete en las PCs de la sucursal.',
            agentKeyPreview: `${newKey.slice(0, 6)}...${newKey.slice(-4)}`
        });
    } catch (error) {
        console.error('[SipeAgent rotateKey]:', error);
        return res.status(500).json({ message: 'Error rotando clave del agente unificado' });
    }
};

module.exports = {
    getManifest,
    downloadCoreScript,
    downloadModuleScript,
    listBranches,
    getBranchStatus,
    downloadPackageZip,
    setPreferredLeader,
    triggerUpdateAll,
    rotateKey
};
