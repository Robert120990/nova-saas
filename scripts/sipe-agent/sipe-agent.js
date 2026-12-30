/**
 * ============================================================================
 * SIPE AGENT UNIFICADO — CONECTOR LOCAL AUTOMÁTICO (NOVASAAS SIPE WEB)
 * ============================================================================
 * Un solo agente para todas las PCs de una sucursal/estación:
 *  - Impresión POS (127.0.0.1:18181): SIEMPRE activo localmente en cada PC.
 *  - Fusion FFC, Cámaras CCTV y Biométrico ZKTeco: el servidor elige
 *    automáticamente 1 sola PC LÍDER (ACTIVE) por sucursal; las demás quedan
 *    en STANDBY (0 tráfico, 0 duplicación) con failover automático si el líder
 *    se apaga.
 *  - Auto-actualización automática del núcleo y de todos los módulos.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const AGENT_VERSION = '1.0.0';
const AUTO_UPDATE_INTERVAL_MS = 15 * 60 * 1000;
const PING_INTERVAL_MS = 20 * 1000;
const MODULES_DIR = path.join(__dirname, 'modules');

function log(msg) {
    const t = new Date().toLocaleTimeString('es-SV', { hour12: false });
    console.log(`[${t}] ${msg}`);
}

function loadConfig() {
    const defaults = {
        serverUrl: 'https://sys.sipesv.com',
        companyId: 1,
        branchId: 1,
        branchName: '',
        agentKey: '',
        autoUpdate: true,
        printPort: 18181
    };
    const candidates = [
        path.join(__dirname, 'config.json'),
        path.join(__dirname, 'config.json.txt'),
        path.join(process.cwd(), 'config.json')
    ];
    for (const file of candidates) {
        if (!fs.existsSync(file)) continue;
        try {
            const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
            return { ...defaults, ...JSON.parse(raw), _configPath: file };
        } catch (err) {
            log(`[ADVERTENCIA] No se pudo leer ${path.basename(file)}: ${err.message}`);
        }
    }
    return defaults;
}

function getOrCreateMachineId() {
    const idFile = path.join(__dirname, 'machine-id.txt');
    try {
        if (fs.existsSync(idFile)) {
            const existing = fs.readFileSync(idFile, 'utf8').trim();
            if (existing.length >= 8) return existing;
        }
    } catch { /* ignore */ }
    const fresh = crypto.randomUUID();
    try { fs.writeFileSync(idFile, `${fresh}\n`, 'utf8'); } catch { /* ignore */ }
    return fresh;
}

function getLocalLanIp() {
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
        for (const info of list || []) {
            if (info && info.family === 'IPv4' && !info.internal) {
                return info.address;
            }
        }
    }
    return '127.0.0.1';
}

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

function sha256OfBuffer(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256OfFile(filePath) {
    if (!fs.existsSync(filePath)) return null;
    return sha256OfBuffer(fs.readFileSync(filePath));
}

function fetchBuffer(urlStr, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(urlStr);
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(parsed, {
            timeout: timeoutMs,
            headers: { 'User-Agent': `SIPE-Unified-Agent/${AGENT_VERSION}` }
        }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ buffer: Buffer.concat(chunks), headers: res.headers });
                } else {
                    reject(new Error(`HTTP ${res.statusCode}`));
                }
            });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Tiempo agotado')); });
        req.on('error', reject);
    });
}

function isLocalPortInUse(port) {
    return new Promise((resolve) => {
        const sock = new net.Socket();
        let done = false;
        const finish = (inUse) => {
            if (done) return;
            done = true;
            try { sock.destroy(); } catch { /* ignore */ }
            resolve(inUse);
        };
        sock.setTimeout(1000);
        sock.on('connect', () => finish(true));
        sock.on('timeout', () => finish(false));
        sock.on('error', () => finish(false));
        sock.connect(Number(port), '127.0.0.1');
    });
}

function killProcessTree(child) {
    if (!child || !child.pid) return;
    try {
        if (process.platform === 'win32') {
            spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
        } else {
            child.kill('SIGTERM');
        }
    } catch { /* ignore */ }
}

const config = loadConfig();
const machineId = getOrCreateMachineId();
const hostname = os.hostname();
const osUser = (() => { try { return os.userInfo().username; } catch { return ''; } })();
const serverUrl = String(config.serverUrl || 'https://sys.sipesv.com').replace(/\/+$/, '');
const wsBase = serverUrl.replace(/^http/i, 'ws');

const WSClass = typeof WebSocket !== 'undefined' ? WebSocket : (() => {
    try { return require('ws'); } catch { return null; }
})();

if (!WSClass) {
    console.error('[ERROR FATAL] WebSocket no disponible. Use Node.js v22+ o instale ws.');
    process.exit(1);
}
if (!config.agentKey) {
    console.error('[ERROR FATAL] Falta agentKey en config.json. Descargue el paquete desde SIPE Web -> Agentes y Conectores.');
    process.exit(1);
}

let cloudWs = null;
let shuttingDown = false;
let reconnectDelayMs = 3000;
let reconnectTimer = null;
let pingTimer = null;
let coreUpdateInProgress = false;
let latestManifest = null;
let lastDesiredModules = { print: { role: 'ACTIVE', enabled: true } };

// Estado de procesos hijos gestionados: Map<slotKey, { moduleName, child, configHash, scriptSha, restartTimer, startedAt, lastError }>
const managedChildren = new Map();
// Estado lógico reportado por módulo: { print, cctv, fusion, biometric }
const moduleStatusMap = {
    print: { role: 'ACTIVE', state: 'starting', version: null, lastError: null },
    cctv: { role: 'STANDBY', state: 'idle', version: null, lastError: null },
    fusion: { role: 'STANDBY', state: 'idle', version: null, lastError: null },
    biometric: { role: 'STANDBY', state: 'idle', version: null, lastError: null }
};

function sendJson(obj) {
    if (cloudWs && cloudWs.readyState === 1) {
        try { cloudWs.send(JSON.stringify(obj)); } catch { /* ignore */ }
    }
}

function reportStatus() {
    sendJson({
        type: 'STATUS_REPORT',
        agentVersion: AGENT_VERSION,
        hostname,
        localIp: getLocalLanIp(),
        modulesStatus: moduleStatusMap
    });
}

function stopSlot(slotKey) {
    const entry = managedChildren.get(slotKey);
    if (!entry) return;
    managedChildren.delete(slotKey);
    if (entry.restartTimer) clearTimeout(entry.restartTimer);
    if (entry.child) {
        entry.stopping = true;
        killProcessTree(entry.child);
    }
}

function stopModuleAllSlots(moduleName) {
    for (const [slotKey, entry] of Array.from(managedChildren.entries())) {
        if (entry.moduleName === moduleName) {
            stopSlot(slotKey);
        }
    }
}

async function ensureModuleScript(moduleName, modMeta) {
    const modDir = path.join(MODULES_DIR, moduleName);
    fs.mkdirSync(modDir, { recursive: true });
    const scriptPath = path.join(modDir, `${moduleName}-agent.js`);
    const localSha = sha256OfFile(scriptPath);

    if (modMeta?.sha256 && localSha === modMeta.sha256) {
        return { scriptPath, sha256: localSha, updated: false };
    }
    if (!modMeta?.url && localSha) {
        return { scriptPath, sha256: localSha, updated: false };
    }

    const downloadUrl = `${serverUrl}${modMeta?.url || `/api/sipe-agent/module/${moduleName}`}`;
    log(`[Módulo:${moduleName}] Descargando versión v${modMeta?.version || '?'}...`);
    const { buffer } = await fetchBuffer(downloadUrl, 20000);
    const dlSha = sha256OfBuffer(buffer);
    if (modMeta?.sha256 && dlSha !== modMeta.sha256) {
        throw new Error(`SHA-256 inválido al descargar módulo ${moduleName}`);
    }

    const tmpPath = path.join(modDir, `${moduleName}-agent.update.tmp.cjs`);
    const bakPath = `${scriptPath}.bak`;
    fs.writeFileSync(tmpPath, buffer);
    const check = spawnSync(process.execPath, ['--check', tmpPath], { encoding: 'utf8' });
    if (check.status !== 0) {
        try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        throw new Error(`Error de sintaxis en módulo ${moduleName}: ${check.stderr || check.stdout}`);
    }
    if (fs.existsSync(scriptPath)) {
        try { fs.copyFileSync(scriptPath, bakPath); } catch { /* ignore */ }
    }
    fs.renameSync(tmpPath, scriptPath);
    log(`[Módulo:${moduleName}] ✅ Actualizado a v${modMeta?.version || '?'} correctamente.`);
    return { scriptPath, sha256: dlSha, updated: true };
}

let zklibInstallChecked = false;
function ensureBiometricDeps(modDir) {
    if (zklibInstallChecked && fs.existsSync(path.join(modDir, 'node_modules', 'node-zklib'))) {
        return true;
    }
    const existing = path.join(modDir, 'node_modules', 'node-zklib');
    if (fs.existsSync(existing)) {
        zklibInstallChecked = true;
        return true;
    }
    log('[Módulo:biometric] Instalando dependencia node-zklib por única vez...');
    const pkgFile = path.join(modDir, 'package.json');
    if (!fs.existsSync(pkgFile)) {
        fs.writeFileSync(pkgFile, JSON.stringify({ name: 'sipe-biometric-module', private: true, dependencies: { 'node-zklib': '^1.3.0' } }, null, 2));
    }
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const res = spawnSync(npmCmd, ['install', '--no-audit', '--no-fund', '--omit=dev'], {
        cwd: modDir,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 90000
    });
    if (res.status === 0 && fs.existsSync(existing)) {
        zklibInstallChecked = true;
        log('[Módulo:biometric] ✅ node-zklib instalado correctamente.');
        return true;
    }
    throw new Error(`No se pudo instalar node-zklib: ${(res.stderr || res.stdout || '').slice(0, 180)}`);
}

function spawnSupervisedChild({ slotKey, moduleName, scriptPath, cwd, scriptSha, configHash, envExtra = {} }) {
    if (shuttingDown) return;
    stopSlot(slotKey);

    log(`[Módulo:${moduleName}] Iniciando proceso (${slotKey})...`);
    const child = spawn(process.execPath, [scriptPath], {
        cwd,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...envExtra, SIPE_MANAGED_BY: machineId }
    });

    const entry = {
        slotKey,
        moduleName,
        child,
        scriptSha,
        configHash,
        startedAt: Date.now(),
        stopping: false,
        restartTimer: null
    };
    managedChildren.set(slotKey, entry);

    child.stdout.on('data', (chunk) => {
        const lines = String(chunk).trim().split(/\r?\n/).filter(Boolean);
        for (const l of lines.slice(-3)) {
            console.log(`  [${moduleName}] ${l}`);
        }
    });
    child.stderr.on('data', (chunk) => {
        const txt = String(chunk).trim();
        if (txt) {
            console.error(`  [${moduleName}:ERR] ${txt.slice(0, 260)}`);
            moduleStatusMap[moduleName].lastError = txt.slice(0, 200);
        }
    });

    child.on('exit', (code) => {
        const current = managedChildren.get(slotKey);
        if (!current || current.child !== child) return;
        current.child = null;
        if (shuttingDown || current.stopping) {
            managedChildren.delete(slotKey);
            return;
        }
        const uptimeMs = Date.now() - current.startedAt;
        const backoff = uptimeMs > 30000 ? 4000 : 12000;
        log(`[Módulo:${moduleName}] Proceso terminó (código ${code}). Reintentando en ${Math.round(backoff / 1000)}s...`);
        moduleStatusMap[moduleName].state = 'restarting';
        current.restartTimer = setTimeout(() => {
            if (!shuttingDown && managedChildren.has(slotKey)) {
                spawnSupervisedChild({ slotKey, moduleName, scriptPath, cwd, scriptSha, configHash, envExtra });
            }
        }, backoff);
    });

    moduleStatusMap[moduleName].state = 'running';
    moduleStatusMap[moduleName].lastError = null;
}

async function applyPrintModule(modMeta) {
    const modDir = path.join(MODULES_DIR, 'print');
    fs.mkdirSync(modDir, { recursive: true });
    const cfgPath = path.join(modDir, 'config.json');

    // Respetar configuración local de impresora si el usuario ya seleccionó impresora
    if (!fs.existsSync(cfgPath)) {
        const initialPrintCfg = {
            port: Number(config.printPort) || 18181,
            printerName: '',
            paperWidthMm: 80,
            contentWidthMm: 72,
            dpiScale: 2.12,
            serverUrl,
            autoUpdate: false,
            copies: 1
        };
        fs.writeFileSync(cfgPath, JSON.stringify(initialPrintCfg, null, 2) + '\n', 'utf8');
    }

    try {
        const { scriptPath, sha256 } = await ensureModuleScript('print', modMeta);
        moduleStatusMap.print.version = modMeta?.version || moduleStatusMap.print.version;
        const existing = managedChildren.get('print');
        if (existing && existing.child && existing.scriptSha === sha256) {
            moduleStatusMap.print.role = 'ACTIVE';
            moduleStatusMap.print.state = 'running';
            return;
        }

        // Si no lo estamos corriendo nosotros, revisar si ya hay un print-agent legado en 18181
        if (!existing || !existing.child) {
            const port = Number(config.printPort) || 18181;
            const occupied = await isLocalPortInUse(port);
            if (occupied) {
                moduleStatusMap.print.role = 'ACTIVE';
                moduleStatusMap.print.state = 'external_running';
                moduleStatusMap.print.lastError = null;
                return;
            }
        }

        spawnSupervisedChild({
            slotKey: 'print',
            moduleName: 'print',
            scriptPath,
            cwd: modDir,
            scriptSha: sha256,
            configHash: 'local',
            envExtra: { SIPE_PRINT_CONFIG: cfgPath }
        });
    } catch (err) {
        moduleStatusMap.print.state = 'error';
        moduleStatusMap.print.lastError = err.message;
        log(`[Módulo:print] Error: ${err.message}`);
    }
}

async function applySingletonModule(moduleName, desired, modMeta) {
    const role = desired?.role || 'DISABLED';
    moduleStatusMap[moduleName].role = role;
    moduleStatusMap[moduleName].version = modMeta?.version || moduleStatusMap[moduleName].version;

    if (role !== 'ACTIVE' || !desired?.config) {
        stopModuleAllSlots(moduleName);
        moduleStatusMap[moduleName].state = role === 'DISABLED' ? 'disabled' : 'standby';
        moduleStatusMap[moduleName].lastError = null;
        return;
    }

    const modDir = path.join(MODULES_DIR, moduleName);
    fs.mkdirSync(modDir, { recursive: true });

    try {
        const { scriptPath, sha256 } = await ensureModuleScript(moduleName, modMeta);

        if (moduleName === 'biometric') {
            ensureBiometricDeps(modDir);
            const devices = Array.isArray(desired.config.devices) ? desired.config.devices : [];
            const activeSlots = new Set();

            for (const dev of devices) {
                const slotKey = `biometric:${dev.deviceId}`;
                activeSlots.add(slotKey);
                const devDir = path.join(modDir, `device-${dev.deviceId}`);
                fs.mkdirSync(devDir, { recursive: true });

                const runtimeCfg = {
                    serverUrl,
                    companyId: desired.config.companyId,
                    deviceId: dev.deviceId,
                    deviceName: dev.deviceName,
                    agentKey: dev.agentKey,
                    deviceIp: dev.deviceIp,
                    devicePort: dev.devicePort || 4370,
                    commKey: dev.commKey || 0,
                    protocol: dev.protocol || 'tcp',
                    syncIntervalSeconds: dev.syncIntervalSeconds || 60,
                    autoUpdate: false
                };
                const cfgJson = JSON.stringify(runtimeCfg, null, 2);
                const cfgHash = sha256OfBuffer(Buffer.from(cfgJson));
                const existing = managedChildren.get(slotKey);
                if (existing && existing.child && existing.scriptSha === sha256 && existing.configHash === cfgHash) {
                    continue;
                }
                fs.writeFileSync(path.join(devDir, 'config.json'), cfgJson + '\n', 'utf8');
                const devScriptPath = path.join(devDir, 'biometric-agent.js');
                fs.copyFileSync(scriptPath, devScriptPath);
                spawnSupervisedChild({
                    slotKey,
                    moduleName: 'biometric',
                    scriptPath: devScriptPath,
                    cwd: devDir,
                    scriptSha: sha256,
                    configHash: cfgHash,
                    envExtra: { NODE_PATH: path.join(modDir, 'node_modules') }
                });
            }

            // Detener slots de dispositivos biométricos removidos
            for (const [sk, ent] of Array.from(managedChildren.entries())) {
                if (ent.moduleName === 'biometric' && !activeSlots.has(sk)) {
                    stopSlot(sk);
                }
            }
            if (devices.length === 0) {
                moduleStatusMap.biometric.state = 'idle';
            }
            return;
        }

        // cctv o fusion (1 proceso por sucursal)
        const runtimeCfg = moduleName === 'cctv'
            ? {
                serverUrl,
                companyId: desired.config.companyId,
                branchId: desired.config.branchId,
                agentKey: desired.config.agentKey,
                go2rtcPort: desired.config.go2rtcPort || 1984,
                autoUpdate: false
            }
            : {
                serverUrl,
                companyId: desired.config.companyId,
                branchId: desired.config.branchId,
                agentKey: desired.config.agentKey,
                fusionHost: desired.config.fusionHost,
                fusionUser: desired.config.fusionUser || '',
                fusionPassword: desired.config.fusionPassword || ''
            };

        const cfgJson = JSON.stringify(runtimeCfg, null, 2);
        const cfgHash = sha256OfBuffer(Buffer.from(cfgJson));
        const existing = managedChildren.get(moduleName);
        if (existing && existing.child && existing.scriptSha === sha256 && existing.configHash === cfgHash) {
            moduleStatusMap[moduleName].state = 'running';
            return;
        }

        fs.writeFileSync(path.join(modDir, 'config.json'), cfgJson + '\n', 'utf8');
        spawnSupervisedChild({
            slotKey: moduleName,
            moduleName,
            scriptPath,
            cwd: modDir,
            scriptSha: sha256,
            configHash: cfgHash
        });
    } catch (err) {
        moduleStatusMap[moduleName].state = 'error';
        moduleStatusMap[moduleName].lastError = err.message;
        log(`[Módulo:${moduleName}] Error: ${err.message}`);
    }
}

let applyQueue = Promise.resolve();
function reconcileLocalModules(desiredModules, manifest) {
    if (desiredModules) lastDesiredModules = desiredModules;
    if (manifest) latestManifest = manifest;

    applyQueue = applyQueue
        .catch(() => {})
        .then(async () => {
            if (shuttingDown) return;
            const mods = latestManifest?.modules || {};
            await applyPrintModule(mods.print);
            await applySingletonModule('cctv', lastDesiredModules.cctv, mods.cctv);
            await applySingletonModule('fusion', lastDesiredModules.fusion, mods.fusion);
            await applySingletonModule('biometric', lastDesiredModules.biometric, mods.biometric);
            reportStatus();
        });
    return applyQueue;
}

async function checkCoreUpdate({ force = false, manifestOverride = null } = {}) {
    if (coreUpdateInProgress || (!force && config.autoUpdate === false)) return;
    coreUpdateInProgress = true;
    try {
        let manifest = manifestOverride;
        if (!manifest) {
            const { buffer } = await fetchBuffer(`${serverUrl}/api/sipe-agent/manifest`, 10000);
            manifest = JSON.parse(buffer.toString('utf8'));
        }
        latestManifest = manifest;

        const coreMeta = manifest?.core;
        if (coreMeta?.sha256 && coreMeta?.version) {
            const localSha = sha256OfFile(__filename);
            const isNewer = compareSemver(coreMeta.version, AGENT_VERSION) > 0;
            if (localSha !== coreMeta.sha256 && (force || isNewer)) {
                log(`[AutoUpdate] Nueva versión del núcleo disponible v${coreMeta.version} (actual v${AGENT_VERSION}). Descargando...`);
                const dl = await fetchBuffer(`${serverUrl}${coreMeta.url || '/api/sipe-agent/script'}`, 20000);
                if (!dl.buffer.toString('utf8').includes('AGENT_VERSION')) {
                    throw new Error('Script núcleo descargado inválido');
                }
                if (sha256OfBuffer(dl.buffer) !== coreMeta.sha256) {
                    throw new Error('SHA-256 del núcleo no coincide; actualización abortada');
                }
                const tmpPath = path.join(__dirname, 'sipe-agent.update.tmp.cjs');
                const bakPath = `${__filename}.bak`;
                fs.writeFileSync(tmpPath, dl.buffer);
                const check = spawnSync(process.execPath, ['--check', tmpPath], { encoding: 'utf8' });
                if (check.status !== 0) {
                    try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
                    throw new Error(`Error de sintaxis en nueva versión del núcleo: ${check.stderr || check.stdout}`);
                }
                try { fs.copyFileSync(__filename, bakPath); } catch { /* ignore */ }
                fs.renameSync(tmpPath, __filename);
                log(`[AutoUpdate] ✅ Núcleo actualizado a v${coreMeta.version}. Reiniciando SIPE Agent...`);
                shutdown(0);
                return;
            }
        }

        // Si el núcleo no cambió, verificar si algún módulo activo tiene actualización nueva
        reconcileLocalModules(lastDesiredModules, manifest);
    } catch (err) {
        log(`[AutoUpdate] Error verificando actualización: ${err.message}`);
    } finally {
        coreUpdateInProgress = false;
    }
}

function connectToHub() {
    if (shuttingDown) return;
    const qs = new URLSearchParams({
        machine_id: machineId,
        hostname,
        os_user: osUser,
        platform: process.platform,
        local_ip: getLocalLanIp(),
        version: AGENT_VERSION,
        node_version: process.version
    });
    const url = `${wsBase}/ws/sipe-agent?${qs.toString()}`;
    log(`Conectando a ${serverUrl} (Sucursal #${config.branchId} | PC: ${hostname})...`);

    const ws = new WSClass(url, ['sipe-agent', `key.${config.agentKey}`]);
    cloudWs = ws;

    const onOpen = () => {
        reconnectDelayMs = 3000;
        log('✅ Conectado al Hub Unificado SIPE. Esperando asignación automática de roles...');
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
            sendJson({
                type: 'PING',
                agentVersion: AGENT_VERSION,
                hostname,
                localIp: getLocalLanIp(),
                modulesStatus: moduleStatusMap
            });
        }, PING_INTERVAL_MS);
    };

    const onMessage = (evt) => {
        const raw = evt && evt.data !== undefined ? evt.data : evt;
        let msg;
        try { msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')); } catch { return; }

        if (msg.type === 'CONNECTED') {
            if (msg.manifest) checkCoreUpdate({ manifestOverride: msg.manifest });
        } else if (msg.type === 'DESIRED_STATE') {
            const summary = Object.entries(msg.modules || {})
                .map(([k, v]) => `${k}:${v.role}`)
                .join(' · ');
            log(`[Roles] ${summary}`);
            reconcileLocalModules(msg.modules, msg.manifest);
            if (msg.manifest) checkCoreUpdate({ manifestOverride: msg.manifest });
        } else if (msg.type === 'PONG') {
            if (msg.manifest) checkCoreUpdate({ manifestOverride: msg.manifest });
        } else if (msg.type === 'FORCE_UPDATE') {
            log('[AutoUpdate] Orden remota de actualización recibida.');
            checkCoreUpdate({ force: true, manifestOverride: msg.manifest });
        }
    };

    const onClose = (evt) => {
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
        cloudWs = null;
        // Al perder conexión con el Hub, soltar módulos singleton para evitar split-brain si otra PC asumió liderazgo
        stopModuleAllSlots('cctv');
        stopModuleAllSlots('fusion');
        stopModuleAllSlots('biometric');
        moduleStatusMap.cctv.state = 'standby';
        moduleStatusMap.fusion.state = 'standby';
        moduleStatusMap.biometric.state = 'standby';
        // Print SIEMPRE sigue activo localmente incluso sin internet
        if (!shuttingDown) {
            log(`⚠️ Conexión cerrada (Código ${evt?.code ?? '?'}). Reintentando en ${Math.round(reconnectDelayMs / 1000)}s...`);
            reconnectTimer = setTimeout(connectToHub, reconnectDelayMs);
            reconnectDelayMs = Math.min(15000, Math.round(reconnectDelayMs * 1.5));
        }
    };

    const onError = (err) => {
        log(`[WebSocket Error] ${err?.message || 'Error de red'}`);
    };

    if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', onOpen);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('close', onClose);
        ws.addEventListener('error', onError);
    } else {
        ws.on('open', onOpen);
        ws.on('message', onMessage);
        ws.on('close', onClose);
        ws.on('error', onError);
    }
}

function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (pingTimer) clearInterval(pingTimer);
    if (cloudWs) {
        try { cloudWs.close(); } catch { /* ignore */ }
    }
    for (const slotKey of Array.from(managedChildren.keys())) {
        stopSlot(slotKey);
    }
    process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('================================================================');
console.log(`  SIPE AGENT UNIFICADO — CONECTOR AUTOMÁTICO (v${AGENT_VERSION})`);
console.log(`  PC: ${hostname} | ID: ${machineId.slice(0, 8)} | Sucursal #${config.branchId}`);
console.log('================================================================');

// Arrancar impresión local inmediatamente (funciona incluso sin conexión)
reconcileLocalModules(lastDesiredModules, null);
connectToHub();
setInterval(() => checkCoreUpdate(), AUTO_UPDATE_INTERVAL_MS);
