'use strict';

/**
 * SIPE WEB SaaS - Agente Local de Impresión POS (Windows)
 * - Escucha unicamente en http://127.0.0.1:<port> (por defecto 18181)
 * - Cero dependencias externas (solo modulos nativos de Node.js)
 * - Mantiene las dimensiones exactas del ticket HTML (72mm / 80mm o 58mm)
 * - Se auto-actualiza desde el servidor SIPE respetando config.json local
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const net = require('net');
const { execFile, execFileSync, spawn } = require('child_process');
const { URL } = require('url');

const AGENT_VERSION = '1.1.0';
const BASE_DIR = __dirname;
const CONFIG_PATH = process.env.SIPE_PRINT_CONFIG
    ? path.resolve(process.env.SIPE_PRINT_CONFIG)
    : path.join(BASE_DIR, 'config.json');
const LOG_PATH = process.env.SIPE_PRINT_LOG
    ? path.resolve(process.env.SIPE_PRINT_LOG)
    : path.join(BASE_DIR, 'print-agent.log');
const renderJobs = new Map();

const DEFAULT_CONFIG = {
    port: 18181,
    printerName: '',
    paperWidthMm: 80,
    contentWidthMm: 72,
    dpiScale: 2.12,
    serverUrl: 'https://sys.sipesv.com',
    autoUpdate: true,
    updateIntervalMinutes: 60,
    copies: 1
};

const ALLOWED_CONFIG_KEYS = [
    'port',
    'printerName',
    'paperWidthMm',
    'contentWidthMm',
    'dpiScale',
    'serverUrl',
    'autoUpdate',
    'updateIntervalMinutes',
    'copies'
];

const startedAt = Date.now();
let currentConfig = null;
let updateState = {
    lastUpdateCheck: null,
    updateAvailable: false,
    latestVersion: AGENT_VERSION,
    lastError: null
};
let isUpdating = false;

// Cola FIFO para serializar impresiones consecutivas sin colisiones
let printQueue = Promise.resolve();
let activeServer = null;

function log(level, message, extra) {
    try {
        if (fs.existsSync(LOG_PATH)) {
            const stat = fs.statSync(LOG_PATH);
            if (stat.size > 2 * 1024 * 1024) {
                fs.writeFileSync(LOG_PATH, `[${new Date().toISOString()}] [INFO] Log rotado automaticamente\n`, 'utf8');
            }
        }
        const suffix = extra !== undefined ? ` ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : '';
        const line = `[${new Date().toISOString()}] [${level}] ${message}${suffix}\n`;
        fs.appendFileSync(LOG_PATH, line, 'utf8');
        if (process.env.SIPE_PRINT_CONSOLE === '1' || level === 'ERROR') {
            console.log(line.trim());
        }
    } catch {
        // Ignorar fallo de disco en log
    }
}

function loadConfig() {
    let loaded = {};
    try {
        if (fs.existsSync(CONFIG_PATH)) {
            const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
            loaded = JSON.parse(raw);
        }
    } catch (err) {
        log('WARN', 'Error leyendo config.json, se usaran valores por defecto', err.message);
    }

    const merged = {
        ...DEFAULT_CONFIG,
        ...(loaded && typeof loaded === 'object' ? loaded : {})
    };

    if (process.env.SIPE_PRINT_PORT) {
        const envPort = Number(process.env.SIPE_PRINT_PORT);
        if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) {
            merged.port = envPort;
        }
    }

    if (!fs.existsSync(CONFIG_PATH)) {
        saveConfigAtomic(merged);
    }

    currentConfig = merged;
    return currentConfig;
}

function saveConfigAtomic(nextConfig) {
    const dir = path.dirname(CONFIG_PATH);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${CONFIG_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(nextConfig, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, CONFIG_PATH);
    currentConfig = nextConfig;
    return currentConfig;
}

function getCorsHeaders(req) {
    const origin = req.headers.origin || '*';
    const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
        'Access-Control-Allow-Private-Network': 'true',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin'
    };
    if (origin !== '*') {
        headers['Access-Control-Allow-Credentials'] = 'true';
    }
    return headers;
}

function sendJson(req, res, statusCode, payload) {
    const body = JSON.stringify(payload);
    const headers = {
        ...getCorsHeaders(req),
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    };
    res.writeHead(statusCode, headers);
    res.end(body);
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
            total += chunk.length;
            if (total > maxBytes) {
                reject(new Error('El payload excede el limite permitido'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8').trim();
            if (!raw) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch {
                reject(new Error('JSON invalido en la solicitud'));
            }
        });
        req.on('error', reject);
    });
}

function findAllBrowsers() {
    const candidates = [
        process.env.SIPE_BROWSER_PATH,
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    ].filter(Boolean);

    const found = [];
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate) && !found.includes(candidate)) {
                found.push(candidate);
            }
        } catch {
            // ignorar
        }
    }
    return found;
}

function findBrowserPath() {
    const all = findAllBrowsers();
    return all.length > 0 ? all[0] : null;
}

function runPowerShell(scriptText, envVars = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        const encoded = Buffer.from(scriptText, 'utf16le').toString('base64');
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
            {
                env: { ...process.env, ...envVars },
                windowsHide: true,
                timeout: timeoutMs,
                maxBuffer: 4 * 1024 * 1024
            },
            (err, stdout, stderr) => {
                if (err) {
                    const detail = (stderr || stdout || err.message || '').trim();
                    return reject(new Error(detail || 'Error ejecutando PowerShell'));
                }
                resolve({ stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
            }
        );
    });
}

async function listWindowsPrinters() {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
try {
    $defaultName = (Get-CimInstance -ClassName Win32_Printer -ErrorAction SilentlyContinue | Where-Object { $_.Default -eq $true } | Select-Object -First 1 -ExpandProperty Name)
    if (Get-Command Get-Printer -ErrorAction SilentlyContinue) {
        $list = Get-Printer | Sort-Object Name | ForEach-Object {
            [PSCustomObject]@{
                name = [string]$_.Name
                driverName = [string]$_.DriverName
                status = [string]$_.PrinterStatus
                isDefault = ($_.Name -eq $defaultName)
            }
        }
    } else {
        $list = Get-CimInstance -ClassName Win32_Printer | Sort-Object Name | ForEach-Object {
            [PSCustomObject]@{
                name = [string]$_.Name
                driverName = [string]$_.DriverName
                status = [string]$_.PrinterStatus
                isDefault = [bool]$_.Default
            }
        }
    }
    @($list) | ConvertTo-Json -Compress
} catch {
    Write-Error $_.Exception.Message
    exit 1
}
`;
    const { stdout } = await runPowerShell(psScript, {}, 15000);
    if (!stdout) return [];
    const parsed = JSON.parse(stdout);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    return items.filter(p => p && p.name);
}

/**
 * Cliente WebSocket RFC-6455 minimo sin dependencias para Chrome DevTools Protocol (CDP)
 */
class MinimalCdpSocket {
    constructor(wsUrl) {
        this.wsUrl = wsUrl;
        this.socket = null;
        this.buffer = Buffer.alloc(0);
        this.nextId = 1;
        this.pending = new Map();
        this.eventListeners = new Map();
        this.fragmentChunks = [];
        this.closed = false;
    }

    connect(timeoutMs = 8000) {
        const parsed = new URL(this.wsUrl);
        const port = Number(parsed.port || 80);
        const host = parsed.hostname || '127.0.0.1';
        const reqPath = `${parsed.pathname}${parsed.search}`;

        return new Promise((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    this.close();
                    reject(new Error('Timeout conectando a CDP WebSocket'));
                }
            }, timeoutMs);

            const sock = net.createConnection({ host, port });
            this.socket = sock;

            const wsKey = crypto.randomBytes(16).toString('base64');
            let headerParsed = false;

            sock.on('connect', () => {
                const reqLines = [
                    `GET ${reqPath} HTTP/1.1`,
                    `Host: ${host}:${port}`,
                    'Upgrade: websocket',
                    'Connection: Upgrade',
                    `Sec-WebSocket-Key: ${wsKey}`,
                    'Sec-WebSocket-Version: 13',
                    '',
                    ''
                ];
                sock.write(reqLines.join('\r\n'));
            });

            sock.on('data', (chunk) => {
                this.buffer = Buffer.concat([this.buffer, chunk]);
                if (!headerParsed) {
                    const headerEnd = this.buffer.indexOf('\r\n\r\n');
                    if (headerEnd === -1) return;
                    const headerText = this.buffer.slice(0, headerEnd).toString('utf8');
                    this.buffer = this.buffer.slice(headerEnd + 4);
                    if (!/^HTTP\/1\.1 101/i.test(headerText)) {
                        if (!settled) {
                            settled = true;
                            clearTimeout(timer);
                            reject(new Error('Handshake WebSocket CDP rechazado'));
                        }
                        this.close();
                        return;
                    }
                    headerParsed = true;
                    if (!settled) {
                        settled = true;
                        clearTimeout(timer);
                        resolve();
                    }
                }
                this._drainFrames();
            });

            sock.on('error', (err) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                }
                this._rejectAll(err);
            });

            sock.on('close', () => {
                this.closed = true;
                this._rejectAll(new Error('Conexion CDP cerrada'));
            });
        });
    }

    _rejectAll(err) {
        for (const [, entry] of this.pending.entries()) {
            clearTimeout(entry.timer);
            entry.reject(err);
        }
        this.pending.clear();
    }

    _sendFrame(opcode, payloadBuffer) {
        if (!this.socket || this.closed) {
            throw new Error('Socket CDP cerrado');
        }
        const len = payloadBuffer.length;
        let header;
        if (len < 126) {
            header = Buffer.alloc(2);
            header[0] = 0x80 | (opcode & 0x0f);
            header[1] = 0x80 | len;
        } else if (len <= 0xffff) {
            header = Buffer.alloc(4);
            header[0] = 0x80 | (opcode & 0x0f);
            header[1] = 0x80 | 126;
            header.writeUInt16BE(len, 2);
        } else {
            header = Buffer.alloc(10);
            header[0] = 0x80 | (opcode & 0x0f);
            header[1] = 0x80 | 127;
            header.writeBigUInt64BE(BigInt(len), 2);
        }
        const maskKey = crypto.randomBytes(4);
        const masked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
            masked[i] = payloadBuffer[i] ^ maskKey[i & 3];
        }
        this.socket.write(Buffer.concat([header, maskKey, masked]));
    }

    _drainFrames() {
        while (this.buffer.length >= 2) {
            const b0 = this.buffer[0];
            const b1 = this.buffer[1];
            const fin = (b0 & 0x80) !== 0;
            const opcode = b0 & 0x0f;
            const isMasked = (b1 & 0x80) !== 0;
            let payloadLen = b1 & 0x7f;
            let offset = 2;

            if (payloadLen === 126) {
                if (this.buffer.length < offset + 2) return;
                payloadLen = this.buffer.readUInt16BE(offset);
                offset += 2;
            } else if (payloadLen === 127) {
                if (this.buffer.length < offset + 8) return;
                const bigLen = this.buffer.readBigUInt64BE(offset);
                payloadLen = Number(bigLen);
                offset += 8;
            }

            const maskOffset = isMasked ? 4 : 0;
            if (this.buffer.length < offset + maskOffset + payloadLen) return;

            let payload = this.buffer.slice(offset + maskOffset, offset + maskOffset + payloadLen);
            if (isMasked) {
                const maskKey = this.buffer.slice(offset, offset + 4);
                const unmasked = Buffer.alloc(payloadLen);
                for (let i = 0; i < payloadLen; i++) {
                    unmasked[i] = payload[i] ^ maskKey[i & 3];
                }
                payload = unmasked;
            }

            this.buffer = this.buffer.slice(offset + maskOffset + payloadLen);

            if (opcode === 0x8) {
                this.close();
                return;
            }
            if (opcode === 0x9) {
                try { this._sendFrame(0xA, payload); } catch {}
                continue;
            }
            if (opcode === 0xA) continue;

            if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
                this.fragmentChunks.push(payload);
                if (fin) {
                    const full = Buffer.concat(this.fragmentChunks).toString('utf8');
                    this.fragmentChunks = [];
                    this._handleMessage(full);
                }
            }
        }
    }

    _handleMessage(rawText) {
        let msg;
        try {
            msg = JSON.parse(rawText);
        } catch {
            return;
        }
        if (msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(entry.timer);
            if (msg.error) {
                entry.reject(new Error(msg.error.message || 'Error en comando CDP'));
            } else {
                entry.resolve(msg.result || {});
            }
            return;
        }
        if (msg.method && this.eventListeners.has(msg.method)) {
            const listeners = [...this.eventListeners.get(msg.method)];
            for (const fn of listeners) {
                try { fn(msg.params || {}); } catch {}
            }
        }
    }

    on(eventName, fn) {
        if (!this.eventListeners.has(eventName)) {
            this.eventListeners.set(eventName, new Set());
        }
        this.eventListeners.get(eventName).add(fn);
        return () => {
            const set = this.eventListeners.get(eventName);
            if (set) set.delete(fn);
        };
    }

    waitForEvent(eventName, timeoutMs = 5000) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                unsub();
                reject(new Error(`Timeout esperando evento ${eventName}`));
            }, timeoutMs);
            const unsub = this.on(eventName, (params) => {
                clearTimeout(timer);
                unsub();
                resolve(params);
            });
        });
    }

    send(method, params = {}, timeoutMs = 10000) {
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`Timeout en comando CDP ${method}`));
            }, timeoutMs);
            this.pending.set(id, { resolve, reject, timer });
            try {
                this._sendFrame(0x1, Buffer.from(JSON.stringify({ id, method, params }), 'utf8'));
            } catch (err) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(err);
            }
        });
    }

    close() {
        this.closed = true;
        try {
            if (this.socket && !this.socket.destroyed) {
                this.socket.end();
                this.socket.destroy();
            }
        } catch {}
    }
}

function httpGetJson(targetUrl, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(targetUrl);
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(
            targetUrl,
            { timeout: timeoutMs, headers: { 'Accept': 'application/json' } },
            (res) => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const body = Buffer.concat(chunks).toString('utf8');
                    if (res.statusCode < 200 || res.statusCode >= 300) {
                        return reject(new Error(`HTTP ${res.statusCode} desde ${targetUrl}`));
                    }
                    try {
                        resolve(JSON.parse(body));
                    } catch {
                        reject(new Error('Respuesta JSON invalida'));
                    }
                });
            }
        );
        req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout consultando ${targetUrl}`)); });
        req.on('error', reject);
    });
}

function httpPutJson(targetUrl, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(targetUrl);
        const req = http.request(
            {
                hostname: parsed.hostname,
                port: parsed.port,
                path: `${parsed.pathname}${parsed.search}`,
                method: 'PUT',
                timeout: timeoutMs
            },
            (res) => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const body = Buffer.concat(chunks).toString('utf8');
                    if (res.statusCode < 200 || res.statusCode >= 300) {
                        return reject(new Error(`HTTP ${res.statusCode} en PUT ${targetUrl}`));
                    }
                    try {
                        resolve(JSON.parse(body));
                    } catch {
                        reject(new Error('Respuesta JSON invalida'));
                    }
                });
            }
        );
        req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout PUT ${targetUrl}`)); });
        req.on('error', reject);
        req.end();
    });
}

class HeadlessBrowserPool {
    constructor() {
        this.proc = null;
        this.debugPort = null;
        this.cdp = null;
        this.profileDir = path.join(os.tmpdir(), `sipe-print-agent-profile-${process.pid}`);
    }

    async _launchBrowserWithFlags(browserPath, headlessFlag) {
        if (!fs.existsSync(this.profileDir)) {
            fs.mkdirSync(this.profileDir, { recursive: true });
        }

        const args = [
            headlessFlag,
            '--no-sandbox',
            '--disable-gpu',
            '--disable-software-rasterizer',
            '--disable-dev-shm-usage',
            '--disable-crash-reporter',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-sync',
            '--metrics-recording-only',
            '--remote-debugging-port=0',
            `--user-data-dir=${this.profileDir}`,
            'about:blank'
        ];

        return new Promise((resolve, reject) => {
            const proc = spawn(browserPath, args, {
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });
            this.proc = proc;

            let errOutput = '';
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error(`Timeout iniciando ${path.basename(browserPath)} (${headlessFlag})`));
                }
            }, 15000);

            const scanOutput = (buf) => {
                const text = buf.toString('utf8');
                errOutput = (errOutput + text).slice(-1000);
                const match = text.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/i);
                if (match && !settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(Number(match[1]));
                }
            };

            proc.stderr.on('data', scanOutput);
            proc.stdout.on('data', scanOutput);
            proc.on('exit', (code) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    reject(new Error(`Navegador cerro inesperadamente (codigo ${code}): ${errOutput.trim() || 'sin detalle'}`));
                }
                this.proc = null;
                this.cdp = null;
            });
            proc.on('error', (err) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                }
            });
        });
    }

    async ensureReady() {
        if (this.proc && !this.proc.killed && this.cdp && !this.cdp.closed) {
            return;
        }
        await this.dispose();

        const browsers = findAllBrowsers();
        if (!browsers.length) {
            throw new Error('No se encontro Microsoft Edge ni Google Chrome instalado en esta PC');
        }

        const attempts = [];
        let debugPort = null;
        let lastErr = null;

        for (const browserPath of browsers) {
            for (const headlessFlag of ['--headless=new', '--headless']) {
                try {
                    debugPort = await this._launchBrowserWithFlags(browserPath, headlessFlag);
                    lastErr = null;
                    break;
                } catch (err) {
                    lastErr = err;
                    attempts.push(`${path.basename(browserPath)} ${headlessFlag}: ${err.message}`);
                    await this.dispose();
                }
            }
            if (debugPort) break;
        }

        if (!debugPort) {
            throw new Error(lastErr ? `${lastErr.message} [${attempts.join(' | ')}]` : 'No se pudo iniciar navegador headless');
        }

        this.debugPort = debugPort;
        let targets = await httpGetJson(`http://127.0.0.1:${debugPort}/json/list`, 5000);
        let pageTarget = Array.isArray(targets) ? targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl) : null;
        if (!pageTarget) {
            pageTarget = await httpPutJson(`http://127.0.0.1:${debugPort}/json/new?about:blank`, 5000);
        }
        if (!pageTarget?.webSocketDebuggerUrl) {
            throw new Error('No se pudo obtener pestana CDP del navegador headless');
        }

        const cdp = new MinimalCdpSocket(pageTarget.webSocketDebuggerUrl);
        await cdp.connect(6000);
        await cdp.send('Page.enable');
        await cdp.send('Runtime.enable');
        this.cdp = cdp;
        log('INFO', `Edge/Chrome headless iniciado en puerto CDP ${debugPort}`);
    }

    async renderHtmlToPng(targetUrl, pngPath, { viewportWidth = 288, dpiScale = 2.12 } = {}) {
        await this.ensureReady();
        const cdp = this.cdp;

        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: viewportWidth,
            height: 1200,
            deviceScaleFactor: 1,
            mobile: false
        });

        const loadPromise = cdp.waitForEvent('Page.loadEventFired', 6000).catch(() => {});
        await cdp.send('Page.navigate', { url: targetUrl });
        await loadPromise;

        // Esperar a que carguen imagenes (ej. QR) con limite de 2.5 segundos
        await cdp.send('Runtime.evaluate', {
            expression: `new Promise((resolve) => {
                const imgs = Array.from(document.images || []);
                if (!imgs.length) return resolve(true);
                const pending = imgs.filter(i => !i.complete);
                if (!pending.length) return resolve(true);
                let left = pending.length;
                const done = () => { if (--left <= 0) resolve(true); };
                pending.forEach(img => {
                    img.addEventListener('load', done, { once: true });
                    img.addEventListener('error', done, { once: true });
                });
                setTimeout(() => resolve(true), 2500);
            })`,
            awaitPromise: true
        }, 4000).catch(() => {});

        const heightEval = await cdp.send('Runtime.evaluate', {
            expression: 'Math.max(120, Math.ceil(Math.max(document.body ? document.body.scrollHeight : 0, document.documentElement ? document.documentElement.scrollHeight : 0)))',
            returnByValue: true
        });

        const exactHeight = Math.min(12000, Math.max(120, Number(heightEval?.result?.value || 600)));

        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width: viewportWidth,
            height: exactHeight,
            deviceScaleFactor: 1,
            mobile: false
        });

        const shot = await cdp.send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
            fromSurface: true,
            clip: {
                x: 0,
                y: 0,
                width: viewportWidth,
                height: exactHeight,
                scale: dpiScale
            }
        }, 12000);

        if (!shot?.data) {
            throw new Error('Captura PNG vacia desde CDP');
        }
        fs.writeFileSync(pngPath, Buffer.from(shot.data, 'base64'));
        return { width: Math.round(viewportWidth * dpiScale), height: Math.round(exactHeight * dpiScale), cssHeight: exactHeight };
    }

    async dispose() {
        try {
            if (this.cdp) {
                this.cdp.close();
                this.cdp = null;
            }
        } catch {}
        try {
            if (this.proc && !this.proc.killed) {
                this.proc.kill('SIGTERM');
            }
        } catch {}
        this.proc = null;
        this.debugPort = null;
    }
}

const browserPool = new HeadlessBrowserPool();

function sanitizeTicketHtml(rawHtml, paperWidthMm = 80) {
    let html = String(rawHtml || '');
    // Eliminar scripts y auto-disparadores de window.print() del navegador web
    html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    html = html.replace(/\s+on(?:load|error)\s*=\s*"[^"]*window\.print[^"]*"/gi, '');
    html = html.replace(/\s+on(?:load|error)\s*=\s*'[^']*window\.print[^']*'/gi, '');

    const narrowCss = Number(paperWidthMm) <= 62
        ? `  body { width: 52mm !important; font-size: 9.5px !important; padding: 3px 3px 3px 4px !important; box-sizing: border-box !important; }`
        : '';

    const extraCss = `
<style id="sipe-silent-print-reset">
  html, body {
    background: #ffffff !important;
    color: #000000 !important;
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
  }
${narrowCss}
</style>`;

    if (/<\/head>/i.test(html)) {
        html = html.replace(/<\/head>/i, `${extraCss}\n</head>`);
    } else if (/<body/i.test(html)) {
        html = html.replace(/<body/i, `${extraCss}\n<body`);
    } else {
        html = `<!DOCTYPE html><html><head><meta charset="utf-8">${extraCss}</head><body>${html}</body></html>`;
    }
    return html;
}

function execFileAsync(cmd, args, options = {}) {
    return new Promise((resolve, reject) => {
        execFile(cmd, args, options, (err, stdout, stderr) => {
            if (err) {
                err.stdout = stdout;
                err.stderr = stderr;
                return reject(err);
            }
            resolve({ stdout, stderr });
        });
    });
}

async function renderOneShotFallback(targetUrl, pngPath, viewportWidth = 288) {
    const browsers = findAllBrowsers();
    if (!browsers.length) {
        throw new Error('No se encontro Edge ni Chrome para respaldo de impresion');
    }

    const errors = [];

    for (const browserPath of browsers) {
        for (const headlessFlag of ['--headless=new', '--headless']) {
            const profileTmp = path.join(os.tmpdir(), `sipe-oneshot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
            try {
                await execFileAsync(
                    browserPath,
                    [
                        headlessFlag,
                        '--no-sandbox',
                        '--disable-gpu',
                        '--disable-software-rasterizer',
                        '--disable-crash-reporter',
                        '--no-first-run',
                        '--no-default-browser-check',
                        '--hide-scrollbars',
                        `--user-data-dir=${profileTmp}`,
                        `--window-size=${viewportWidth},2800`,
                        '--force-device-scale-factor=2',
                        `--screenshot=${pngPath}`,
                        targetUrl
                    ],
                    { windowsHide: true, timeout: 16000 }
                );
                if (fs.existsSync(pngPath) && fs.statSync(pngPath).size > 200) {
                    return;
                }
                errors.push(`${path.basename(browserPath)} ${headlessFlag}: no genero screenshot`);
            } catch (err) {
                const detail = (err.stderr ? String(err.stderr) : err.message || '').trim().slice(0, 220);
                errors.push(`${path.basename(browserPath)} ${headlessFlag}: ${detail}`);
            } finally {
                try { fs.rmSync(profileTmp, { recursive: true, force: true }); } catch {}
            }
        }
    }

    throw new Error(`OneShot headless fallo: ${errors.join(' | ')}`);
}

function decodeHtmlEntities(str) {
    return String(str || '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&aacute;/g, 'á').replace(/&Aacute;/g, 'Á')
        .replace(/&eacute;/g, 'é').replace(/&Eacute;/g, 'É')
        .replace(/&iacute;/g, 'í').replace(/&Iacute;/g, 'Í')
        .replace(/&oacute;/g, 'ó').replace(/&Oacute;/g, 'Ó')
        .replace(/&uacute;/g, 'ú').replace(/&Uacute;/g, 'Ú')
        .replace(/&ntilde;/g, 'ñ').replace(/&Ntilde;/g, 'Ñ')
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
        .replace(/\s+/g, ' ')
        .trim();
}

function stripTags(htmlFrag) {
    return decodeHtmlEntities(String(htmlFrag || '').replace(/<[^>]+>/g, ' '));
}

function downloadBinary(targetUrl, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(targetUrl);
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(targetUrl, { timeout: timeoutMs }, (res) => {
            if (res.statusCode < 200 || res.statusCode >= 300) {
                return reject(new Error(`HTTP ${res.statusCode}`));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout descargando QR')); });
        req.on('error', reject);
    });
}

async function parseHtmlToGdiInstructions(html) {
    const bodyMatch = String(html || '').match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyHtml = bodyMatch ? bodyMatch[1] : String(html || '');
    const instructions = [];
    const tempQrFiles = [];

    // Tokenizar bloques de nivel superior dentro del ticket
    const tokenized = bodyHtml
        .replace(/<div[^>]*class="[^"]*dashed[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '\n@@DASHED@@\n')
        .replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, (_, src) => `\n@@IMG::${src}@@\n`)
        .replace(/<div[^>]*class="[^"]*flex-between[^"]*"[^>]*>([\s\S]*?)<\/div>/gi, (_, inner) => {
            const cells = [];
            const cellRegex = /<(?:span|div)[^>]*>([\s\S]*?)<\/(?:span|div)>/gi;
            let m;
            while ((m = cellRegex.exec(inner)) !== null) {
                const txt = stripTags(m[1]);
                if (txt) cells.push(txt);
            }
            if (cells.length === 0) {
                const plain = stripTags(inner);
                return plain ? `\n@@TEXT::L::0::11::${plain}@@\n` : '\n';
            }
            return `\n@@FLEX::${JSON.stringify(cells)}@@\n`;
        })
        .replace(/<\/div>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n');

    const lines = tokenized.split(/\r?\n/);
    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) continue;

        if (trimmed === '@@DASHED@@') {
            instructions.push({ type: 'dashed' });
            continue;
        }

        if (trimmed.startsWith('@@IMG::') && trimmed.endsWith('@@')) {
            const qrUrl = trimmed.slice(7, -2);
            if (/^https?:\/\//i.test(qrUrl)) {
                try {
                    const qrBuf = await downloadBinary(qrUrl, 3000);
                    if (qrBuf && qrBuf.length > 100) {
                        const qrPath = path.join(os.tmpdir(), `sipe-qr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.png`);
                        fs.writeFileSync(qrPath, qrBuf);
                        tempQrFiles.push(qrPath);
                        instructions.push({ type: 'qr', qrPath });
                    }
                } catch {
                    // Si no hay red o fallo descarga QR, continuar sin bloquear impresion
                }
            }
            continue;
        }

        if (trimmed.startsWith('@@FLEX::') && trimmed.endsWith('@@')) {
            try {
                const cells = JSON.parse(trimmed.slice(8, -2));
                if (cells.length >= 3) {
                    instructions.push({ type: 'cols', cols: cells });
                } else if (cells.length === 2) {
                    instructions.push({ type: 'flex', left: cells[0], right: cells[1], bold: /TOTAL/i.test(cells[0]) });
                } else if (cells.length === 1) {
                    instructions.push({ type: 'text', text: cells[0], align: 'left', bold: false, size: 'md' });
                }
            } catch {}
            continue;
        }

        if (trimmed.startsWith('@@TEXT::') && trimmed.endsWith('@@')) {
            const parts = trimmed.slice(8, -2).split('::');
            const text = parts.slice(3).join('::');
            if (text) instructions.push({ type: 'text', text, align: 'left', bold: false, size: 'md' });
            continue;
        }

        const isCenter = /class="[^"]*center[^"]*"/i.test(trimmed) || /text-align:\s*center/i.test(trimmed);
        const isRight = /text-align:\s*right/i.test(trimmed);
        const isBold = /class="[^"]*bold[^"]*"/i.test(trimmed) || /font-weight:\s*bold/i.test(trimmed);
        const sizeMatch = trimmed.match(/font-size:\s*(\d+(?:\.\d+)?)px/i);
        const pxSize = sizeMatch ? parseFloat(sizeMatch[1]) : 11;
        const size = pxSize >= 13 ? 'lg' : (pxSize <= 9.5 ? 'sm' : 'md');
        const cleanText = stripTags(trimmed);
        if (cleanText) {
            instructions.push({
                type: 'text',
                text: cleanText,
                align: isCenter ? 'center' : (isRight ? 'right' : 'left'),
                bold: isBold,
                size
            });
        }
    }

    return { instructions, tempQrFiles };
}

/**
 * Motor Tier 3 garantizado: renderiza el ticket directo a PNG 203 DPI via .NET System.Drawing
 * sin depender de navegador headless.
 */
async function renderTicketNativeGdi(sanitizedHtml, pngPath, { paperWidthMm = 80 } = {}) {
    const { instructions, tempQrFiles } = await parseHtmlToGdiInstructions(sanitizedHtml);
    const jsonPath = path.join(os.tmpdir(), `sipe-gdi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`);

    try {
        fs.writeFileSync(jsonPath, JSON.stringify({ paperWidthMm, instructions }), 'utf8');
        const psScript = `
Add-Type -AssemblyName System.Drawing
$payload = Get-Content $env:SIPE_GDI_JSON_PATH -Raw -Encoding UTF8 | ConvertFrom-Json
$paperMm = [double]$payload.paperWidthMm
$widthPx = if ($paperMm -le 62) { 384 } else { 576 }
$scale = $widthPx / 576.0
$padX = [int][Math]::Round(10 * $scale)
$contentW = $widthPx - (2 * $padX)

$fontFamily = "Courier New"
$fLg = New-Object System.Drawing.Font($fontFamily, ([single](23 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fMd = New-Object System.Drawing.Font($fontFamily, ([single](17 * $scale)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fMdReg = New-Object System.Drawing.Font($fontFamily, ([single](17 * $scale)), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fSm = New-Object System.Drawing.Font($fontFamily, ([single](14 * $scale)), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$penDash = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, ([single][Math]::Max(1, 2 * $scale)))
$penDash.DashPattern = @([single]6, [single]4)
$brushBlack = [System.Drawing.Brushes]::Black

$tmpBmp = New-Object System.Drawing.Bitmap($widthPx, 200)
$mg = [System.Drawing.Graphics]::FromImage($tmpBmp)

# Pasada 1: calcular altura exacta
$y = [int][Math]::Round(12 * $scale)
foreach ($item in $payload.instructions) {
    if ($item.type -eq "dashed") {
        $y += [int][Math]::Round(12 * $scale)
    } elseif ($item.type -eq "qr" -and $item.qrPath -and (Test-Path $item.qrPath)) {
        $qrSide = [int][Math]::Round(210 * $scale)
        $y += $qrSide + [int][Math]::Round(14 * $scale)
    } elseif ($item.type -eq "flex") {
        $sz = $mg.MeasureString("$($item.left) $($item.right)", $fMd)
        $y += [int][Math]::Ceiling($sz.Height) + [int][Math]::Round(4 * $scale)
    } elseif ($item.type -eq "cols") {
        $y += [int][Math]::Round(22 * $scale)
    } elseif ($item.type -eq "text") {
        $font = if ($item.size -eq "lg") { $fLg } elseif ($item.size -eq "sm") { $fSm } elseif ($item.bold) { $fMd } else { $fMdReg }
        $sz = $mg.MeasureString([string]$item.text, $font, $contentW)
        $y += [int][Math]::Ceiling($sz.Height) + [int][Math]::Round(4 * $scale)
    }
}
$mg.Dispose()
$tmpBmp.Dispose()

$totalH = [Math]::Max(180, $y + [int][Math]::Round(40 * $scale))
$bmp = New-Object System.Drawing.Bitmap($widthPx, $totalH)
$bmp.SetResolution(203, 203)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::White)
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

# Pasada 2: dibujar ticket
$y = [int][Math]::Round(12 * $scale)
foreach ($item in $payload.instructions) {
    if ($item.type -eq "dashed") {
        $lineY = $y + [int][Math]::Round(5 * $scale)
        $g.DrawLine($penDash, $padX, $lineY, ($widthPx - $padX), $lineY)
        $y += [int][Math]::Round(12 * $scale)
    } elseif ($item.type -eq "qr" -and $item.qrPath -and (Test-Path $item.qrPath)) {
        $qrSide = [int][Math]::Round(210 * $scale)
        $qrX = [int](($widthPx - $qrSide) / 2)
        $qrImg = [System.Drawing.Image]::FromFile($item.qrPath)
        $g.DrawImage($qrImg, (New-Object System.Drawing.Rectangle($qrX, $y, $qrSide, $qrSide)))
        $qrImg.Dispose()
        $y += $qrSide + [int][Math]::Round(14 * $scale)
    } elseif ($item.type -eq "flex") {
        $font = if ($item.bold) { $fMd } else { $fMdReg }
        $sfLeft = New-Object System.Drawing.StringFormat
        $sfLeft.Alignment = [System.Drawing.StringAlignment]::Near
        $sfRight = New-Object System.Drawing.StringFormat
        $sfRight.Alignment = [System.Drawing.StringAlignment]::Far
        $rect = New-Object System.Drawing.RectangleF($padX, $y, $contentW, 80)
        $g.DrawString([string]$item.left, $font, $brushBlack, $rect, $sfLeft)
        $g.DrawString([string]$item.right, $font, $brushBlack, $rect, $sfRight)
        $sz = $g.MeasureString("$($item.left) $($item.right)", $font)
        $y += [int][Math]::Ceiling($sz.Height) + [int][Math]::Round(4 * $scale)
    } elseif ($item.type -eq "cols") {
        $line = ($item.cols -join "  ")
        $rect = New-Object System.Drawing.RectangleF($padX, $y, $contentW, 40)
        $g.DrawString($line, $fMd, $brushBlack, $rect)
        $y += [int][Math]::Round(22 * $scale)
    } elseif ($item.type -eq "text") {
        $font = if ($item.size -eq "lg") { $fLg } elseif ($item.size -eq "sm") { $fSm } elseif ($item.bold) { $fMd } else { $fMdReg }
        $sf = New-Object System.Drawing.StringFormat
        if ($item.align -eq "center") { $sf.Alignment = [System.Drawing.StringAlignment]::Center }
        elseif ($item.align -eq "right") { $sf.Alignment = [System.Drawing.StringAlignment]::Far }
        else { $sf.Alignment = [System.Drawing.StringAlignment]::Near }
        $sz = $g.MeasureString([string]$item.text, $font, $contentW)
        $rect = New-Object System.Drawing.RectangleF($padX, $y, $contentW, ([Math]::Ceiling($sz.Height) + 6))
        $g.DrawString([string]$item.text, $font, $brushBlack, $rect, $sf)
        $y += [int][Math]::Ceiling($sz.Height) + [int][Math]::Round(4 * $scale)
    }
}

$bmp.Save($env:SIPE_GDI_PNG_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
$fLg.Dispose(); $fMd.Dispose(); $fMdReg.Dispose(); $fSm.Dispose(); $penDash.Dispose()
`;
        await runPowerShell(psScript, {
            SIPE_GDI_JSON_PATH: jsonPath,
            SIPE_GDI_PNG_PATH: pngPath
        }, 20000);
    } finally {
        try { fs.unlinkSync(jsonPath); } catch {}
        for (const qrFile of tempQrFiles) {
            try { fs.unlinkSync(qrFile); } catch {}
        }
    }
}

async function renderHtmlToPng(html, options = {}) {
    const paperWidthMm = Number(options.paperWidthMm || currentConfig.paperWidthMm || 80);
    const dpiScale = Number(options.dpiScale || currentConfig.dpiScale || 2.12);
    // 72mm ticket + padding horizontal ~= 288 CSS px; rollo 58mm ~= 216 CSS px
    const viewportWidth = paperWidthMm <= 62 ? 216 : 288;

    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const jobId = `job-${stamp}`;
    const pngPath = path.join(os.tmpdir(), `sipe-ticket-${stamp}.png`);
    const cleanHtml = sanitizeTicketHtml(html, paperWidthMm);

    renderJobs.set(jobId, cleanHtml);
    const activePort = currentConfig?.port || 18181;
    const targetUrl = `http://127.0.0.1:${activePort}/__render/${jobId}`;

    let usedFallback = false;
    let renderEngine = 'cdp';
    let cdpError = null;
    let oneShotError = null;

    try {
        try {
            await browserPool.renderHtmlToPng(targetUrl, pngPath, { viewportWidth, dpiScale });
        } catch (err1) {
            cdpError = err1;
            log('WARN', 'Tier 1 CDP fallo, intentando Tier 2 OneShot', err1.message);
            await browserPool.dispose();

            try {
                await renderOneShotFallback(targetUrl, pngPath, viewportWidth);
                usedFallback = true;
                renderEngine = 'oneshot';
            } catch (err2) {
                oneShotError = err2;
                log('WARN', 'Tier 2 OneShot fallo, usando Tier 3 Native GDI .NET', err2.message);
                await renderTicketNativeGdi(cleanHtml, pngPath, { paperWidthMm });
                usedFallback = false;
                renderEngine = 'native-gdi';
            }
        }
    } finally {
        renderJobs.delete(jobId);
    }

    if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size < 100) {
        const msg = [cdpError?.message, oneShotError?.message].filter(Boolean).join(' | ');
        throw new Error(`No se pudo generar la imagen PNG del ticket${msg ? ` (${msg})` : ''}`);
    }

    return { pngPath, usedFallback, renderEngine, paperWidthMm };
}

async function printPngToSpooler({ pngPath, printerName, paperWidthMm = 80, copies = 1, cropWhitespace = false }) {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$imgPath = $env:SIPE_IMAGE_PATH
$printerName = $env:SIPE_PRINTER_NAME
$paperWidthMm = [double]($env:SIPE_PAPER_WIDTH_MM)
if ($paperWidthMm -le 0) { $paperWidthMm = 80 }
$copies = [int]($env:SIPE_COPIES)
if ($copies -lt 1) { $copies = 1 }
$cropWhite = ($env:SIPE_CROP_WHITE -eq '1')

if (-not (Test-Path $imgPath)) {
    throw "No se encontro el archivo temporal de ticket: $imgPath"
}

$rawImg = [System.Drawing.Bitmap]::FromFile($imgPath)
$bmp = $null
try {
    if ($cropWhite -and $rawImg.Height -gt 60) {
        $lastContentY = $rawImg.Height - 1
        for ($y = $rawImg.Height - 1; $y -ge 40; $y -= 2) {
            $rowHasInk = $false
            for ($x = 0; $x -lt $rawImg.Width; $x += 4) {
                $px = $rawImg.GetPixel($x, $y)
                if ($px.R -lt 245 -or $px.G -lt 245 -or $px.B -lt 245) {
                    $rowHasInk = $true
                    break
                }
            }
            if ($rowHasInk) {
                $lastContentY = [Math]::Min($rawImg.Height - 1, $y + 24)
                break
            }
        }
        $cropH = [Math]::Max(80, $lastContentY + 1)
        $rect = New-Object System.Drawing.Rectangle(0, 0, $rawImg.Width, $cropH)
        $bmp = $rawImg.Clone($rect, $rawImg.PixelFormat)
    } else {
        $bmp = $rawImg
    }

    $pd = New-Object System.Drawing.Printing.PrintDocument
    $pd.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    if (-not [string]::IsNullOrWhiteSpace($printerName)) {
        $pd.PrinterSettings.PrinterName = $printerName
    }
    if (-not $pd.PrinterSettings.IsValid) {
        throw "La impresora '$($pd.PrinterSettings.PrinterName)' no es valida o no esta disponible en Windows."
    }

    $pd.PrinterSettings.Copies = [int16]$copies
    $pd.OriginAtMargins = $false
    $pd.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)

    $paperWidthHundredths = [int][Math]::Round(($paperWidthMm / 25.4) * 100.0)
    $aspect = $bmp.Height / [double]$bmp.Width
    $estHeightHundredths = [int][Math]::Ceiling($paperWidthHundredths * $aspect) + 25
    $pd.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize("SipeTicket", $paperWidthHundredths, [Math]::Max(150, $estHeightHundredths))

    $pd.add_PrintPage({
        param($sender, $ev)
        $ev.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $ev.Graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $printableW = [int]$ev.PageSettings.PrintableArea.Width
        if ($printableW -le 0) { $printableW = $paperWidthHundredths }
        $drawW = [Math]::Min($paperWidthHundredths, $printableW)
        $drawH = [int][Math]::Round($drawW * ($bmp.Height / [double]$bmp.Width))
        $destRect = New-Object System.Drawing.Rectangle(0, 0, $drawW, $drawH)
        $ev.Graphics.DrawImage($bmp, $destRect)
        $ev.HasMorePages = $false
    })

    $pd.Print()
    Write-Output $pd.PrinterSettings.PrinterName
} finally {
    if ($bmp -ne $null -and -not [object]::ReferenceEquals($bmp, $rawImg)) {
        $bmp.Dispose()
    }
    if ($rawImg -ne $null) {
        $rawImg.Dispose()
    }
}
`;
    const { stdout } = await runPowerShell(
        psScript,
        {
            SIPE_IMAGE_PATH: pngPath,
            SIPE_PRINTER_NAME: printerName || '',
            SIPE_PAPER_WIDTH_MM: String(paperWidthMm),
            SIPE_COPIES: String(Math.max(1, Math.min(5, Number(copies) || 1))),
            SIPE_CROP_WHITE: cropWhitespace ? '1' : '0'
        },
        25000
    );
    return stdout || printerName || 'Impresora predeterminada';
}

function enqueuePrintJob(jobFn) {
    const run = printQueue.then(jobFn, jobFn);
    printQueue = run.catch(() => {});
    return run;
}

async function processPrintRequest(body) {
    const started = Date.now();
    const html = body?.html;
    if (!html || typeof html !== 'string' || !html.trim()) {
        throw new Error('Se requiere contenido HTML valido para imprimir');
    }

    const useOverride = Boolean(body?.overrideLocalPrinter && body?.printerName);
    const resolvedPrinter = useOverride
        ? String(body.printerName).trim()
        : (String(currentConfig.printerName || '').trim() || String(body?.printerName || '').trim());

    const paperWidthMm = Number(body?.paperWidthMm || currentConfig.paperWidthMm || 80);
    const copies = Math.max(1, Math.min(5, Number(body?.copies || currentConfig.copies || 1)));

    return enqueuePrintJob(async () => {
        let pngPath = null;
        try {
            const rendered = await renderHtmlToPng(html, { paperWidthMm, dpiScale: currentConfig.dpiScale });
            pngPath = rendered.pngPath;

            const printedOn = await printPngToSpooler({
                pngPath,
                printerName: resolvedPrinter,
                paperWidthMm,
                copies,
                cropWhitespace: rendered.usedFallback
            });

            const durationMs = Date.now() - started;
            log('INFO', `Ticket impreso correctamente en "${printedOn}" [motor=${rendered.renderEngine}] (${durationMs}ms)`);
            return {
                ok: true,
                printer: printedOn,
                paperWidthMm,
                copies,
                renderEngine: rendered.renderEngine,
                durationMs,
                version: AGENT_VERSION
            };
        } finally {
            if (pngPath) try { fs.unlinkSync(pngPath); } catch {}
        }
    });
}

function buildTestTicketHtml(printerName, paperWidthMm = 80) {
    const rollWidth = Number(paperWidthMm || currentConfig?.paperWidthMm || 80);
    const bodyWidth = rollWidth <= 62 ? '52mm' : '72mm';
    const fontSize = rollWidth <= 62 ? '9.5px' : '11px';
    const now = new Date();
    const fechaStr = now.toLocaleDateString('es-SV');
    const horaStr = now.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return `
<html>
<head>
<title>Ticket de Prueba SIPE</title>
<style>
  @page { margin: 0; }
  body { width: ${bodyWidth}; font-family: 'Courier New', monospace; font-size: ${fontSize}; font-weight: 600; margin: 0; padding: 5px 4px 5px 7px; }
  .center { text-align: center; }
  .bold { font-weight: bold; }
  .dashed { border-top: 1px dashed #000; margin: 4px 0; }
  .flex-between { display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <div class="center bold" style="font-size: 14px;">SIPE WEB NOVASAAS</div>
  <div class="center" style="font-size: 10px;">PRUEBA DE IMPRESION DIRECTA</div>
  <div class="dashed"></div>
  <div class="flex-between"><span>VERSION AGENTE:</span><span>v${AGENT_VERSION}</span></div>
  <div class="flex-between"><span>EQUIPO PC:</span><span>${os.hostname()}</span></div>
  <div class="flex-between"><span>IMPRESORA:</span><span style="font-size: 9px;">${printerName || currentConfig.printerName || 'Predeterminada'}</span></div>
  <div class="flex-between"><span>ANCHO TICKET:</span><span>${bodyWidth} (${rollWidth}mm rollo)</span></div>
  <div class="flex-between"><span>FECHA:</span><span>${fechaStr}</span></div>
  <div class="flex-between"><span>HORA:</span><span>${horaStr}</span></div>
  <div class="dashed"></div>
  <div class="center bold" style="padding: 6px 0;">IMPRESION SILENCIOSA 100% ACTIVA</div>
  <div class="center" style="font-size: 9px;">Este ticket valida la alineacion y corte correcto para facturacion DTE en POS.</div>
  <div class="dashed"></div>
  <div style="border: 1px solid #000; text-align: center; padding: 2px 0; font-size: 9px;">|&lt;----- CALIBRACION ${bodyWidth} -----&gt;|</div>
  <div style="height: 20px;"></div>
</body>
</html>`;
}

function compareSemver(a, b) {
    const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

function downloadText(targetUrl, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(targetUrl);
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.get(targetUrl, { timeout: timeoutMs }, (res) => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    return reject(new Error(`HTTP ${res.statusCode} descargando ${targetUrl}`));
                }
                resolve(Buffer.concat(chunks));
            });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout descargando actualizacion')); });
        req.on('error', reject);
    });
}

async function restartAfterUpdate() {
    log('INFO', 'Reiniciando agente tras auto-actualizacion...');
    try { await browserPool.dispose(); } catch {}
    if (activeServer) {
        try { activeServer.close(); } catch {}
    }

    const helperCmd = `Start-Sleep -Milliseconds 1200; Start-Process -FilePath "${process.execPath.replace(/"/g, '')}" -ArgumentList '"${path.join(BASE_DIR, 'print-agent.js')}"' -WorkingDirectory "${BASE_DIR}" -WindowStyle Hidden`;
    const encoded = Buffer.from(helperCmd, 'utf16le').toString('base64');
    const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        {
            detached: true,
            windowsHide: true,
            stdio: 'ignore'
        }
    );
    child.unref();
    setTimeout(() => process.exit(0), 250);
}

async function checkForUpdates({ manual = false } = {}) {
    if (isUpdating) {
        return { checked: false, updated: false, currentVersion: AGENT_VERSION, message: 'Actualizacion en progreso' };
    }
    const baseServerUrl = String(currentConfig?.serverUrl || '').trim().replace(/\/+$/, '');
    if (!baseServerUrl || (!manual && currentConfig?.autoUpdate === false)) {
        return { checked: false, updated: false, currentVersion: AGENT_VERSION, message: 'Auto-actualizacion deshabilitada o sin serverUrl' };
    }

    isUpdating = true;
    try {
        updateState.lastUpdateCheck = new Date().toISOString();
        const remote = await httpGetJson(`${baseServerUrl}/api/print-agent/version`, 8000);
        const latestVersion = remote?.version || AGENT_VERSION;
        updateState.latestVersion = latestVersion;
        updateState.lastError = null;

        if (compareSemver(latestVersion, AGENT_VERSION) <= 0) {
            updateState.updateAvailable = false;
            return {
                checked: true,
                updated: false,
                currentVersion: AGENT_VERSION,
                latestVersion,
                message: 'El agente ya se encuentra en la ultima version'
            };
        }

        updateState.updateAvailable = true;
        log('INFO', `Nueva version disponible: v${latestVersion} (actual: v${AGENT_VERSION}). Descargando...`);

        const scriptUrl = remote.scriptUrl && /^https?:\/\//i.test(remote.scriptUrl)
            ? remote.scriptUrl
            : `${baseServerUrl}${remote.scriptUrl || '/api/print-agent/script'}`;

        const scriptBuf = await downloadText(scriptUrl, 20000);
        const actualHash = crypto.createHash('sha256').update(scriptBuf).digest('hex');
        if (remote.sha256 && actualHash.toLowerCase() !== String(remote.sha256).toLowerCase()) {
            throw new Error('Checksum SHA-256 no coincide con el manifiesto del servidor');
        }

        const newPath = path.join(BASE_DIR, 'print-agent.js.new');
        const bakPath = path.join(BASE_DIR, 'print-agent.js.bak');
        const targetPath = path.join(BASE_DIR, 'print-agent.js');

        fs.writeFileSync(newPath, scriptBuf);
        execFileSync(process.execPath, ['--check', newPath], { windowsHide: true, timeout: 10000 });

        if (fs.existsSync(targetPath)) {
            fs.copyFileSync(targetPath, bakPath);
        }
        fs.renameSync(newPath, targetPath);

        log('INFO', `Actualizacion aplicada correctamente a v${latestVersion}. Reiniciando proceso.`);
        setTimeout(() => { restartAfterUpdate().catch(() => process.exit(0)); }, 300);

        return {
            checked: true,
            updated: true,
            currentVersion: AGENT_VERSION,
            latestVersion,
            message: `Actualizado a v${latestVersion}. Reiniciando agente...`
        };
    } catch (err) {
        updateState.lastError = err.message;
        log('WARN', 'No se pudo comprobar/aplicar actualizacion', err.message);
        try {
            const stray = path.join(BASE_DIR, 'print-agent.js.new');
            if (fs.existsSync(stray)) fs.unlinkSync(stray);
        } catch {}
        return {
            checked: true,
            updated: false,
            currentVersion: AGENT_VERSION,
            latestVersion: updateState.latestVersion,
            message: err.message
        };
    } finally {
        isUpdating = false;
    }
}

async function handleRequest(req, res) {
    if (req.method === 'OPTIONS') {
        res.writeHead(204, getCorsHeaders(req));
        return res.end();
    }

    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${currentConfig.port}`);
    const pathname = reqUrl.pathname;

    try {
        if (req.method === 'GET' && pathname.startsWith('/__render/')) {
            const jobId = pathname.slice('/__render/'.length);
            const htmlDoc = renderJobs.get(jobId);
            if (!htmlDoc) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                return res.end('Render job not found');
            }
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-store'
            });
            return res.end(htmlDoc);
        }

        if (req.method === 'GET' && pathname === '/logs') {
            let lines = [];
            try {
                if (fs.existsSync(LOG_PATH)) {
                    lines = fs.readFileSync(LOG_PATH, 'utf8')
                        .split(/\r?\n/)
                        .filter(Boolean)
                        .slice(-50);
                }
            } catch {}
            return sendJson(req, res, 200, { ok: true, version: AGENT_VERSION, lines });
        }

        if (req.method === 'GET' && pathname === '/health') {
            return sendJson(req, res, 200, {
                ok: true,
                service: 'sipe-print-agent',
                version: AGENT_VERSION,
                hostname: os.hostname(),
                port: currentConfig.port,
                printerName: currentConfig.printerName || '',
                paperWidthMm: currentConfig.paperWidthMm,
                contentWidthMm: currentConfig.contentWidthMm,
                copies: currentConfig.copies,
                autoUpdate: currentConfig.autoUpdate !== false,
                serverUrl: currentConfig.serverUrl,
                browserPath: findBrowserPath(),
                uptimeSec: Math.round((Date.now() - startedAt) / 1000),
                lastUpdateCheck: updateState.lastUpdateCheck,
                updateAvailable: updateState.updateAvailable,
                latestVersion: updateState.latestVersion
            });
        }

        if (req.method === 'GET' && pathname === '/printers') {
            const printers = await listWindowsPrinters();
            return sendJson(req, res, 200, {
                ok: true,
                printers,
                activePrinter: currentConfig.printerName || ''
            });
        }

        if (req.method === 'PUT' && pathname === '/config') {
            const body = await readJsonBody(req);
            const next = { ...currentConfig };
            for (const key of ALLOWED_CONFIG_KEYS) {
                if (body[key] !== undefined) {
                    if (key === 'port') {
                        const portNum = Number(body.port);
                        if (Number.isInteger(portNum) && portNum > 0 && portNum <= 65535) next.port = portNum;
                    } else if (key === 'paperWidthMm' || key === 'contentWidthMm' || key === 'updateIntervalMinutes') {
                        const num = Number(body[key]);
                        if (Number.isFinite(num) && num > 0) next[key] = num;
                    } else if (key === 'dpiScale') {
                        const num = Number(body[key]);
                        if (Number.isFinite(num) && num >= 1 && num <= 4) next[key] = num;
                    } else if (key === 'copies') {
                        const num = Math.max(1, Math.min(5, parseInt(body[key], 10) || 1));
                        next[key] = num;
                    } else if (key === 'autoUpdate') {
                        next.autoUpdate = Boolean(body.autoUpdate);
                    } else if (key === 'printerName' || key === 'serverUrl') {
                        next[key] = String(body[key] || '').trim();
                    }
                }
            }
            saveConfigAtomic(next);
            log('INFO', `Configuracion local actualizada. Impresora="${next.printerName}"`);
            return sendJson(req, res, 200, { ok: true, config: next });
        }

        if (req.method === 'POST' && pathname === '/print') {
            const body = await readJsonBody(req);
            const result = await processPrintRequest(body);
            return sendJson(req, res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/test-print') {
            const body = await readJsonBody(req);
            const printerOverride = body?.printerName ? String(body.printerName).trim() : '';
            const testPaperWidthMm = Number(body?.paperWidthMm || currentConfig.paperWidthMm || 80);
            const html = buildTestTicketHtml(printerOverride || currentConfig.printerName, testPaperWidthMm);
            const result = await processPrintRequest({
                html,
                printerName: printerOverride || undefined,
                overrideLocalPrinter: Boolean(body?.overrideLocalPrinter && printerOverride),
                paperWidthMm: testPaperWidthMm,
                copies: 1,
                title: 'Ticket Prueba SIPE'
            });
            return sendJson(req, res, 200, result);
        }

        if (req.method === 'POST' && pathname === '/check-update') {
            const result = await checkForUpdates({ manual: true });
            return sendJson(req, res, 200, { ok: true, ...result });
        }

        return sendJson(req, res, 404, { ok: false, error: 'Ruta no encontrada en el agente local' });
    } catch (err) {
        log('ERROR', `Error en ${req.method} ${pathname}: ${err.message}`);
        return sendJson(req, res, 500, { ok: false, error: err.message });
    }
}

function startAgent() {
    loadConfig();
    const port = Number(currentConfig.port || 18181);

    const server = http.createServer(handleRequest);
    activeServer = server;

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            log('WARN', `El puerto 127.0.0.1:${port} ya esta en uso por otra instancia del agente. Saliendo limpiamente.`);
            process.exit(0);
        }
        log('ERROR', 'Error en servidor HTTP del agente', err.message);
        process.exit(1);
    });

    server.listen(port, '127.0.0.1', () => {
        log('INFO', `Agente de Impresion SIPE v${AGENT_VERSION} escuchando en http://127.0.0.1:${port} (Impresora: "${currentConfig.printerName || 'Predeterminada'}")`);
    });

    // Programar verificacion de actualizaciones sin bloquear inicio
    if (process.env.SIPE_DISABLE_AUTO_UPDATE !== '1') {
        const startupTimer = setTimeout(() => {
            checkForUpdates({ manual: false }).catch(() => {});
        }, 15000);
        startupTimer.unref();

        const intervalMs = Math.max(5, Number(currentConfig.updateIntervalMinutes || 60)) * 60 * 1000;
        const loopTimer = setInterval(() => {
            checkForUpdates({ manual: false }).catch(() => {});
        }, intervalMs);
        loopTimer.unref();
    }

    const shutdown = async () => {
        try { await browserPool.dispose(); } catch {}
        try { server.close(); } catch {}
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    return server;
}

if (require.main === module) {
    startAgent();
} else {
    module.exports = {
        AGENT_VERSION,
        loadConfig,
        listWindowsPrinters,
        sanitizeTicketHtml,
        renderOneShotFallback,
        renderTicketNativeGdi,
        renderHtmlToPng,
        renderJobs,
        buildTestTicketHtml,
        browserPool,
        startAgent
    };
}
