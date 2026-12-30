const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createZipBuffer } = require('../../utils/simpleZip');

const SCRIPTS_ROOT = path.resolve(__dirname, '../../../../scripts');
const SIPE_AGENT_DIR = path.join(SCRIPTS_ROOT, 'sipe-agent');

const MODULE_SCRIPT_PATHS = {
    print: path.join(SCRIPTS_ROOT, 'print-agent', 'print-agent.js'),
    cctv: path.join(SCRIPTS_ROOT, 'camera-agent', 'camera-agent.js'),
    fusion: path.join(SCRIPTS_ROOT, 'fusion-agent', 'fusion-agent.js'),
    biometric: path.join(SCRIPTS_ROOT, 'biometric-agent', 'biometric-agent.js')
};

const PACKAGE_FILES = [
    'sipe-agent.js',
    'instalar-sipe-agent.bat',
    'iniciar-sipe-agent.bat',
    'detener-sipe-agent.bat',
    'desinstalar-sipe-agent.bat',
    'config.json.example',
    'README.md'
];

const metaCache = new Map();

function readScriptMeta(filePath, fallbackVersion = '1.0.0') {
    if (!fs.existsSync(filePath)) {
        return { available: false, version: null, sha256: null, buffer: null, updatedAt: null };
    }
    const stat = fs.statSync(filePath);
    const cached = metaCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
        return cached;
    }
    const buffer = fs.readFileSync(filePath);
    const text = buffer.toString('utf8');
    const match = text.match(/AGENT_VERSION\s*=\s*['"]([^'"]+)['"]/);
    const entry = {
        available: true,
        version: match ? match[1] : fallbackVersion,
        sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
        mtimeMs: stat.mtimeMs,
        updatedAt: new Date(stat.mtimeMs).toISOString(),
        buffer
    };
    metaCache.set(filePath, entry);
    return entry;
}

function getCoreMetadata() {
    return readScriptMeta(path.join(SIPE_AGENT_DIR, 'sipe-agent.js'), '1.0.0');
}

function getModuleMetadata(moduleName) {
    const clean = String(moduleName || '').trim().toLowerCase();
    const targetPath = MODULE_SCRIPT_PATHS[clean];
    if (!targetPath) return null;
    return readScriptMeta(targetPath, '1.0.0');
}

function getManifest() {
    const core = getCoreMetadata();
    const modules = {};
    for (const modName of Object.keys(MODULE_SCRIPT_PATHS)) {
        const meta = getModuleMetadata(modName);
        modules[modName] = {
            available: Boolean(meta?.available),
            version: meta?.version || null,
            sha256: meta?.sha256 || null,
            updatedAt: meta?.updatedAt || null,
            url: `/api/sipe-agent/module/${modName}`
        };
    }
    return {
        core: {
            available: Boolean(core.available),
            version: core.version,
            sha256: core.sha256,
            updatedAt: core.updatedAt,
            url: '/api/sipe-agent/script'
        },
        modules
    };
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

function buildUnifiedZipBuffer({ serverUrl, companyId, branchId, branchName, agentKey }) {
    const files = [];
    for (const filename of PACKAGE_FILES) {
        const fullPath = path.join(SIPE_AGENT_DIR, filename);
        if (!fs.existsSync(fullPath)) continue;
        let content = fs.readFileSync(fullPath, 'utf8');
        if (filename === 'instalar-sipe-agent.bat') {
            content = content.replace(/set "DEFAULT_SERVER_URL=[^"]*"/i, `set "DEFAULT_SERVER_URL=${serverUrl}"`);
        }
        files.push({ name: filename, content: Buffer.from(content, 'utf8') });
    }

    const preconfiguredConfig = {
        serverUrl,
        companyId: Number(companyId),
        branchId: Number(branchId),
        branchName: branchName || '',
        agentKey,
        autoUpdate: true,
        printPort: 18181
    };
    files.push({
        name: 'config.json',
        content: Buffer.from(JSON.stringify(preconfiguredConfig, null, 2) + '\n', 'utf8')
    });

    return createZipBuffer(files);
}

module.exports = {
    getCoreMetadata,
    getModuleMetadata,
    getManifest,
    resolvePublicServerUrl,
    buildUnifiedZipBuffer
};
