const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { createZipBuffer } = require('../utils/simpleZip');

const AGENT_DIR = path.resolve(__dirname, '../../../scripts/print-agent');
const ALLOWED_FILES = [
    'print-agent.js',
    'instalar-agente-impresion.bat',
    'iniciar-agente.bat',
    'detener-agente.bat',
    'desinstalar-agente.bat',
    'config.json.example',
    'README.md'
];

let cachedMeta = null;

function getAgentMetadata() {
    const scriptPath = path.join(AGENT_DIR, 'print-agent.js');
    const stat = fs.statSync(scriptPath);
    if (cachedMeta && cachedMeta.mtimeMs === stat.mtimeMs) {
        return cachedMeta;
    }
    const content = fs.readFileSync(scriptPath);
    const text = content.toString('utf8');
    const match = text.match(/const\s+AGENT_VERSION\s*=\s*['"]([^'"]+)['"]/);
    const version = match ? match[1] : '1.0.0';
    const sha256 = crypto.createHash('sha256').update(content).digest('hex');

    cachedMeta = {
        version,
        sha256,
        mtimeMs: stat.mtimeMs,
        updatedAt: new Date(stat.mtimeMs).toISOString(),
        scriptBuffer: content
    };
    return cachedMeta;
}

function resolvePublicServerUrl(req) {
    const requested = String(req.query?.serverUrl || '').trim();
    if (requested && /^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/i.test(requested)) {
        return requested.replace(/\/+$/, '');
    }
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'sys.sipesv.com').split(',')[0].trim();
    return `${proto}://${host}`.replace(/\/+$/, '');
}

function renderFileContent(filename, serverUrl) {
    const filePath = path.join(AGENT_DIR, filename);
    let content = fs.readFileSync(filePath, 'utf8');

    if (filename === 'instalar-agente-impresion.bat') {
        content = content.replace(
            /set "DEFAULT_SERVER_URL=[^"]*"/i,
            `set "DEFAULT_SERVER_URL=${serverUrl}"`
        );
    } else if (filename === 'config.json.example') {
        try {
            const parsed = JSON.parse(content);
            parsed.serverUrl = serverUrl;
            content = JSON.stringify(parsed, null, 2) + '\n';
        } catch {
            // mantener contenido original si no es JSON valido
        }
    }

    return Buffer.from(content, 'utf8');
}

/**
 * GET /api/print-agent/version (Publico para auto-actualizacion de agentes)
 */
const getVersion = (req, res) => {
    try {
        const meta = getAgentMetadata();
        return res.json({
            version: meta.version,
            sha256: meta.sha256,
            updatedAt: meta.updatedAt,
            scriptUrl: '/api/print-agent/script'
        });
    } catch (error) {
        return res.status(500).json({ message: 'Error leyendo version del agente de impresion', error: error.message });
    }
};

/**
 * GET /api/print-agent/script (Publico para auto-actualizacion de agentes)
 */
const downloadScript = (req, res) => {
    try {
        const meta = getAgentMetadata();
        res.setHeader('X-Agent-Version', meta.version);
        res.setHeader('X-Agent-Sha256', meta.sha256);
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="print-agent.js"');
        return res.send(meta.scriptBuffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error enviando print-agent.js', error: error.message });
    }
};

/**
 * GET /api/print-agent/qr?data=... (Publico para incrustar QR local rapido en tickets HTML)
 */
const generateQrPng = async (req, res) => {
    try {
        const data = String(req.query?.data || '').trim();
        if (!data || data.length > 600) {
            return res.status(400).json({ message: 'Parametro data invalido para generar QR' });
        }
        const pngBuffer = await QRCode.toBuffer(data, {
            type: 'png',
            width: 180,
            margin: 1,
            errorCorrectionLevel: 'M'
        });
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(pngBuffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error generando QR', error: error.message });
    }
};

/**
 * GET /api/print-agent/package.zip (Protegido por JWT)
 */
const downloadPackageZip = (req, res) => {
    try {
        const meta = getAgentMetadata();
        const serverUrl = resolvePublicServerUrl(req);
        const entries = ALLOWED_FILES
            .filter(f => fs.existsSync(path.join(AGENT_DIR, f)))
            .map(filename => ({
                name: filename,
                content: renderFileContent(filename, serverUrl)
            }));

        const zipBuffer = createZipBuffer(entries);
        const zipName = `sipe-print-agent-v${meta.version}.zip`;

        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
        res.setHeader('Content-Length', zipBuffer.length);
        return res.send(zipBuffer);
    } catch (error) {
        return res.status(500).json({ message: 'Error empaquetando instalador ZIP', error: error.message });
    }
};

/**
 * GET /api/print-agent/file/:filename (Protegido por JWT)
 */
const downloadFile = (req, res) => {
    try {
        const filename = path.basename(String(req.params.filename || ''));
        if (!ALLOWED_FILES.includes(filename)) {
            return res.status(404).json({ message: 'Archivo de agente no encontrado en lista permitida' });
        }
        const fullPath = path.join(AGENT_DIR, filename);
        if (!fs.existsSync(fullPath)) {
            return res.status(404).json({ message: 'El archivo solicitado no existe en el servidor' });
        }

        const serverUrl = resolvePublicServerUrl(req);
        const buf = renderFileContent(filename, serverUrl);

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', buf.length);
        return res.send(buf);
    } catch (error) {
        return res.status(500).json({ message: 'Error descargando archivo del agente', error: error.message });
    }
};

module.exports = {
    getVersion,
    downloadScript,
    generateQrPng,
    downloadPackageZip,
    downloadFile
};
