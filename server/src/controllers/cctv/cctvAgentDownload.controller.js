const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createZipBuffer } = require('../../utils/simpleZip');
const { ensureBranchAccess } = require('./cctvCore.controller');
const {
    getOrGenerateAgentKey,
    rotateAgentKey,
    getBranchAgentStatus
} = require('../../services/cctv/cctvAgent.service');

const AGENT_DIR = path.resolve(__dirname, '../../../../scripts/camera-agent');
const ALLOWED_FILES = [
    'camera-agent.js',
    'go2rtc.yaml',
    'instalar-agente-camaras.bat',
    'iniciar-agente.bat',
    'detener-agente.bat',
    'desinstalar-agente.bat',
    'config.json.example',
    'README.md'
];

let cachedMeta = null;

function getAgentMetadata() {
    const scriptPath = path.join(AGENT_DIR, 'camera-agent.js');
    const stat = fs.statSync(scriptPath);
    if (cachedMeta && cachedMeta.mtimeMs === stat.mtimeMs) {
        return cachedMeta;
    }
    const content = fs.readFileSync(scriptPath);
    const match = content.toString('utf8').match(/const\s+AGENT_VERSION\s*=\s*['"]([^'"]+)['"]/);
    cachedMeta = {
        version: match ? match[1] : '1.0.0',
        sha256: crypto.createHash('sha256').update(content).digest('hex'),
        mtimeMs: stat.mtimeMs,
        updatedAt: new Date(stat.mtimeMs).toISOString(),
        scriptBuffer: content
    };
    return cachedMeta;
}

function resolvePublicServerUrl(req) {
    const envPublic = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (envPublic && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/i.test(envPublic)) {
        return envPublic;
    }
    const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'http' ? 'http' : 'https';
    const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || 'sys.sipesv.com').split(',')[0].trim();
    const host = /^[a-zA-Z0-9.-]+(:\d+)?$/.test(rawHost) ? rawHost : 'sys.sipesv.com';
    return `${proto}://${host}`.replace(/\/+$/, '');
}

const getAgentVersion = (req, res) => {
    try {
        const meta = getAgentMetadata();
        return res.json({
            version: meta.version,
            sha256: meta.sha256,
            updatedAt: meta.updatedAt,
            scriptUrl: '/api/cctv/agent/script'
        });
    } catch (error) {
        return res.status(500).json({ message: 'Error leyendo versión del conector CCTV', error: error.message });
    }
};

const downloadAgentScript = (req, res) => {
    try {
        const meta = getAgentMetadata();
        res.setHeader('X-Agent-Version', meta.version);
        res.setHeader('X-Agent-Sha256', meta.sha256);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="camera-agent.js"');
        return res.send(meta.scriptBuffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error enviando camera-agent.js', error: error.message });
    }
};

const getAgentStatus = async (req, res) => {
    try {
        const branchId = Number(req.query.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const status = await getBranchAgentStatus(req.company_id, branchId);
        const meta = getAgentMetadata();
        return res.json({ ...status, serverAgentVersion: meta.version, branch: access.branch });
    } catch (error) {
        return res.status(500).json({ message: 'Error consultando estado del conector CCTV', error: error.message });
    }
};

const rotateKey = async (req, res) => {
    try {
        const branchId = Number(req.body?.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const newKey = await rotateAgentKey(req.company_id, branchId);
        return res.json({
            message: 'Clave del conector CCTV rotada. Descargue e instale el nuevo paquete en la sucursal.',
            agentKeyPreview: `${newKey.slice(0, 6)}...${newKey.slice(-4)}`
        });
    } catch (error) {
        return res.status(500).json({ message: 'Error rotando clave CCTV', error: error.message });
    }
};

const buildAgentZipBuffer = ({ serverUrl, companyId, branchId, agentKey }) => {
    const files = ALLOWED_FILES.map((filename) => {
        const raw = fs.readFileSync(path.join(AGENT_DIR, filename), 'utf8');
        let content = raw;
        if (filename === 'instalar-agente-camaras.bat') {
            content = content.replace(/set "DEFAULT_SERVER_URL=[^"]*"/i, `set "DEFAULT_SERVER_URL=${serverUrl}"`);
        }
        return { name: filename, content: Buffer.from(content, 'utf8') };
    });

    const preconfiguredConfig = {
        serverUrl,
        companyId: Number(companyId),
        branchId: Number(branchId),
        agentKey,
        go2rtcPort: 1984,
        autoUpdate: true
    };
    files.push({
        name: 'config.json',
        content: Buffer.from(JSON.stringify(preconfiguredConfig, null, 2) + '\n', 'utf8')
    });
    return createZipBuffer(files);
};

const downloadPackageZip = async (req, res) => {
    try {
        const branchId = Number(req.query.branch_id);
        if (!branchId) return res.status(400).json({ message: 'branch_id requerido' });
        const access = await ensureBranchAccess(req, branchId);
        if (!access.ok) return res.status(access.status).json({ message: access.message });

        const agentKey = await getOrGenerateAgentKey(req.company_id, branchId);
        const serverUrl = resolvePublicServerUrl(req);
        const zipBuffer = buildAgentZipBuffer({
            serverUrl,
            companyId: req.company_id,
            branchId,
            agentKey
        });

        const safeName = String(access.branch.nombre || `Sucursal_${branchId}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="SIPE-Camera-Agent-${safeName}.zip"`);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(zipBuffer);
    } catch (error) {
        console.error('[CCTV downloadPackageZip]:', error);
        return res.status(500).json({ message: 'Error generando paquete del conector CCTV' });
    }
};

module.exports = {
    getAgentVersion,
    downloadAgentScript,
    getAgentStatus,
    rotateKey,
    downloadPackageZip,
    buildAgentZipBuffer
};
