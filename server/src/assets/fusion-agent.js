/**
 * ============================================================================
 * CONECTOR LOCAL DE ESTACIÓN - WAYNE FUSION FFC (NOVASAAS SIPE WEB)
 * ============================================================================
 * Este script se ejecuta en una computadora dentro de la red local de la estación
 * de servicio (con acceso a https://10.19.4.15). Se conecta al servidor SaaS en la
 * nube (sys.sipesv.com) vía WebSocket seguro para actuar como puente y extraer
 * automáticamente las lecturas de los turnos cerrados sin necesidad de abrir puertos
 * ni tener IP pública en el router.
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const AGENT_VERSION = '1.1.0';

// Cargar configuración local (soportando posible extensión oculta .txt en Windows)
const possibleConfigPaths = [
    path.join(__dirname, 'config.json'),
    path.join(__dirname, 'config.json.txt'),
    path.join(process.cwd(), 'config.json'),
    path.join(process.cwd(), 'config.json.txt')
];
let configLoadedFrom = null;

let config = {
    serverUrl: 'https://sys.sipesv.com',
    companyId: 1,
    branchId: 7,
    agentKey: '',
    fusionHost: 'https://10.19.4.15',
    fusionUser: 'manager',
    fusionPassword: '',
    monitorMode: 'web_api',
    liveEndpoint: '',
    mrsHost: '',
    mrsPort: 3011
};

for (const p of possibleConfigPaths) {
    if (fs.existsSync(p)) {
        try {
            const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''); // Remover BOM si existe
            const loaded = JSON.parse(raw);
            config = { ...config, ...loaded };
            configLoadedFrom = p;
            break;
        } catch (e) {
            console.error(`[ADVERTENCIA] Error leyendo ${path.basename(p)}:`, e.message);
        }
    }
}

// Soporte de argumentos de línea de comandos: --server, --company, --branch, --key, --host, --user, --pass
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--server' && args[i + 1]) config.serverUrl = args[++i];
    if (args[i] === '--company' && args[i + 1]) config.companyId = parseInt(args[++i], 10);
    if (args[i] === '--branch' && args[i + 1]) config.branchId = parseInt(args[++i], 10);
    if (args[i] === '--key' && args[i + 1]) config.agentKey = args[++i];
    if (args[i] === '--host' && args[i + 1]) config.fusionHost = args[++i];
    if (args[i] === '--user') config.fusionUser = (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) ? args[++i] : '';
    if (args[i] === '--pass') config.fusionPassword = (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) ? args[++i] : '';
}

const WSClass = typeof WebSocket !== 'undefined' ? WebSocket : (() => {
    try { return require('ws'); } catch { return null; }
})();

if (!WSClass) {
    console.error('[ERROR FATAL] WebSocket no disponible. Requiere Node.js v21+ o instalar ws: npm install ws');
    process.exit(1);
}

function log(msg) {
    const time = new Date().toLocaleTimeString('es-SV', { hour12: false });
    console.log(`[${time}] ${msg}`);
}

function sanitizeHost(raw) {
    if (!raw) return 'https://10.19.4.15';
    let h = String(raw).trim();
    if (!h.startsWith('http://') && !h.startsWith('https://')) h = `https://${h}`;
    try {
        const u = new URL(h);
        return `${u.protocol}//${u.host}`;
    } catch {
        return h;
    }
}

// Helper para peticiones HTTP/HTTPS directas al controlador Wayne Fusion local (ignora SSL autofirmado y admite TLS legado)
function ffcRequest(urlStr, options = {}, body = null) {
    return new Promise((resolve, reject) => {
        try {
            const url = new URL(urlStr);
            const isHttps = url.protocol === 'https:';
            const client = isHttps ? https : http;
            const reqOptions = {
                hostname: url.hostname,
                port: url.port || (isHttps ? 443 : 80),
                path: url.pathname + url.search,
                method: options.method || 'GET',
                headers: Object.assign({ 'Content-Type': 'application/json' }, options.headers || {}),
                timeout: options.timeout || 15000
            };

            if (isHttps) {
                reqOptions.rejectUnauthorized = false;
                reqOptions.minVersion = 'TLSv1';
                reqOptions.ciphers = 'DEFAULT:@SECLEVEL=0';
            }

            const req = client.request(reqOptions, (res) => {
                let data = '';
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    let parsed = data;
                    try { parsed = JSON.parse(data); } catch { /* ignore */ }
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve({ status: res.statusCode, headers: res.headers, data: parsed });
                    } else {
                        const err = new Error(parsed?.message || `Fusion status ${res.statusCode}`);
                        err.status = res.statusCode;
                        err.data = parsed;
                        reject(err);
                    }
                });
            });

            req.on('error', (err) => {
                const isConn = ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND'].includes(err.code);
                const msg = isConn ? `No se pudo conectar con Fusion (${url.hostname}). Verifique la red local.` : `Error de red con Fusion: ${err.message}`;
                const error = new Error(msg);
                error.originalError = err;
                reject(error);
            });

            req.on('timeout', () => req.destroy(new Error(`Tiempo agotado conectando con Fusion (${url.hostname}).`)));
            if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
            req.end();
        } catch (e) {
            reject(e);
        }
    });
}

let cachedToken = null;
let tokenExpiresAt = 0;

async function getFusionToken(host, username, password, forceNew = false) {
    const now = Date.now();
    if (!forceNew && cachedToken && tokenExpiresAt > now + 60000) return cachedToken;

    const baseHost = sanitizeHost(host);
    const uName = (username !== undefined && username !== null) ? String(username).trim() : '';
    const pwd = (password !== undefined && password !== null) ? String(password).trim() : '';

    const tryLogin = async (u, p) => {
        const res = await ffcRequest(`${baseHost}/fusion/login`, { method: 'POST' }, {
            userName: u,
            username: u,
            password: p
        });
        return res.data?.accessToken;
    };

    try {
        const token = await tryLogin(uName, pwd);
        if (!token) throw new Error('Autenticación en Fusion no devolvió accessToken');
        cachedToken = token;
        tokenExpiresAt = now + (15 * 60 * 1000);
        return token;
    } catch (err) {
        if (err.status === 401 || err.status === 403) {
            const variants = [
                { u: uName.toLowerCase(), p: pwd },
                { u: uName.toUpperCase(), p: pwd },
                { u: uName, p: pwd.toLowerCase() },
                { u: uName, p: pwd.toUpperCase() },
                { u: uName.toLowerCase(), p: pwd.toUpperCase() },
                { u: uName.toUpperCase(), p: pwd.toLowerCase() },
                { u: uName.toLowerCase(), p: pwd.toLowerCase() },
                { u: uName.toUpperCase(), p: pwd.toUpperCase() }
            ];
            for (const v of variants) {
                if (v.u === uName && v.p === pwd) continue;
                try {
                    const token = await tryLogin(v.u, v.p);
                    if (token) {
                        cachedToken = token;
                        tokenExpiresAt = now + (15 * 60 * 1000);
                        return token;
                    }
                } catch {
                    // seguir probando
                }
            }
        }
        throw err;
    }
}

async function ffcAuthedRequest(endpoint, host, username, password, method = 'GET', body = null) {
    const baseHost = sanitizeHost(host);
    let token = null;
    try {
        token = await getFusionToken(baseHost, username, password);
    } catch (err) {
        if (!username && !password) {
            log(`[Fusion] Sin credenciales: intentando petición directa a ${endpoint}`);
        } else {
            throw err;
        }
    }
    const headers = token ? { Authorization: token } : {};
    try {
        return await ffcRequest(`${baseHost}${endpoint}`, { method, headers }, body);
    } catch (err) {
        if (token && (err.status === 401 || err.status === 403)) {
            token = await getFusionToken(baseHost, username, password, true);
            return await ffcRequest(`${baseHost}${endpoint}`, { method, headers: { Authorization: token } }, body);
        }
        throw err;
    }
}

const fmtD = (d) => (!d || String(d).length !== 8 ? '' : `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6, 8)}`);
const fmtT = (t) => (!t || String(t).length !== 6 ? '' : `${String(t).slice(0, 2)}:${String(t).slice(2, 4)}:${String(t).slice(4, 6)}`);
const fmtDT = (d, t) => {
    const ds = String(d || '');
    const ts = String(t || '');
    if (ds.length !== 8) return '';
    const time = ts.length === 6 ? `${ts.slice(0, 2)}:${ts.slice(2, 4)}:${ts.slice(4, 6)}` : '00:00:00';
    return `${ds.slice(6, 8)}/${ds.slice(4, 6)}/${ds.slice(0, 4)} ${time}`;
};

function todayYMD() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function generateFusionToken(len = 6) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = '';
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
}

function toNum(v, fallback = 0) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
}

function parseFusionRows(rawRows) {
    return (Array.isArray(rawRows) ? rawRows : []).map((r) => {
        const obj = {};
        for (const col of (r?.row || [])) obj[col.name] = col.value;
        return obj;
    });
}

function parseTransactionRow(obj) {
    const endDate = String(obj.endDate || '').trim();
    const endTime = String(obj.endTime || '').trim();
    const endDateIso = fmtD(endDate);
    const endTimeFormatted = fmtT(endTime);
    const endFormatted = fmtDT(endDate, endTime);
    const timestampIso = endDateIso && endTimeFormatted ? `${endDateIso}T${endTimeFormatted}` : '';

    return {
        saleId: String(obj.saleId ?? '').trim(),
        saleIdNum: Number(obj.saleId) || 0,
        endDate,
        endTime,
        endDateIso,
        endTimeFormatted,
        endFormatted,
        timestampIso,
        pumpId: Number(obj.pumpId) || 0,
        hoseId: Number(obj.hoseId) || 0,
        gradeId: obj.gradeId !== undefined && obj.gradeId !== null ? String(obj.gradeId).trim() : '',
        volume: toNum(obj.volume),
        volumeTC: toNum(obj.volumeTC),
        amount: toNum(obj.amount),
        price: toNum(obj.price),
        initialVolume: toNum(obj.initialVolume),
        initialVolumeTC: toNum(obj.initialVolumeTC),
        finalVolume: toNum(obj.finalVolume),
        finalVolumeTC: toNum(obj.finalVolumeTC),
        temperature: obj.temperature !== undefined && obj.temperature !== '' ? toNum(obj.temperature) : null,
        saleType: String(obj.saleType ?? '').trim(),
        paymentType: String(obj.paymentType ?? '').trim(),
        mercadoPagoId: String(obj.mercadoPagoId ?? '').trim()
    };
}

function calcSecondsSince(tx) {
    if (!tx || !tx.timestampIso) return null;
    const ms = new Date(tx.timestampIso).getTime();
    if (!Number.isFinite(ms)) return null;
    return Math.max(0, Math.floor((Date.now() - ms) / 1000));
}

function normalizeLivePumpState(rawStatus) {
    const s = String(rawStatus || '').trim().toLowerCase();
    if (/(fuel|dispens|deliver|busy|pumping)/.test(s)) return 'fueling';
    if (/(call|lift|nozzle|hook|request)/.test(s)) return 'calling';
    if (/(auth|ready|approved|preset)/.test(s)) return 'authorized';
    if (/(off|error|stop|closed|fault|lock)/.test(s)) return 'offline';
    return 'idle';
}

function extractLivePumpsArray(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw.pumps)) return raw.pumps;
    if (Array.isArray(raw.data)) return raw.data;
    if (Array.isArray(raw.list)) return raw.list;
    return [];
}

function buildForecourtSnapshotFromTransactions(transactions, options = {}) {
    const {
        recentThresholdSec = 180,
        liveOverrides = [],
        source = 'web_api',
        monitorMode = 'web_api',
        mrsStatus = 'disabled'
    } = options;

    const txList = Array.isArray(transactions) ? [...transactions] : [];
    txList.sort((a, b) => {
        if (b.timestampIso && a.timestampIso && b.timestampIso !== a.timestampIso) {
            return b.timestampIso.localeCompare(a.timestampIso);
        }
        return (b.saleIdNum || 0) - (a.saleIdNum || 0);
    });

    const pumpMap = new Map();
    const ensurePump = (pumpId) => {
        const id = Number(pumpId);
        if (!id) return null;
        if (!pumpMap.has(id)) {
            pumpMap.set(id, {
                pumpId: id,
                status: 'idle',
                activeNozzle: null,
                activeGradeId: '',
                liveVolume: 0,
                liveAmount: 0,
                livePpu: 0,
                lastSale: null,
                recentSales: [],
                nozzlesMap: new Map(),
                secondsSinceLastSale: null,
                source
            });
        }
        return pumpMap.get(id);
    };

    for (const tx of txList) {
        const pump = ensurePump(tx.pumpId);
        if (!pump) continue;
        if (!pump.lastSale) pump.lastSale = tx;
        if (pump.recentSales.length < 12) pump.recentSales.push(tx);
        if (tx.hoseId > 0 && !pump.nozzlesMap.has(tx.hoseId)) {
            pump.nozzlesMap.set(tx.hoseId, {
                hoseId: tx.hoseId,
                gradeId: tx.gradeId,
                lastPrice: tx.price
            });
        }
    }

    for (const pump of pumpMap.values()) {
        pump.secondsSinceLastSale = calcSecondsSince(pump.lastSale);
        if (pump.secondsSinceLastSale !== null && pump.secondsSinceLastSale <= recentThresholdSec) {
            pump.status = 'recent_sale';
        }
    }

    const appliedLive = Array.isArray(liveOverrides) ? liveOverrides : [];
    for (const lp of appliedLive) {
        const pumpId = Number(lp.pumpId ?? lp.pump_id ?? lp.id ?? lp.pumpNo);
        const pump = ensurePump(pumpId);
        if (!pump) continue;
        const normStatus = normalizeLivePumpState(lp.status ?? lp.state ?? lp.pumpState);
        pump.status = normStatus;
        pump.activeNozzle = lp.activeNozzle ?? lp.nozzle ?? lp.hoseId ?? pump.activeNozzle;
        pump.activeGradeId = String(lp.activeGradeId ?? lp.grade ?? lp.gradeId ?? pump.activeGradeId ?? '');
        pump.liveVolume = toNum(lp.liveVolume ?? lp.volume ?? pump.liveVolume);
        pump.liveAmount = toNum(lp.liveAmount ?? lp.amount ?? pump.liveAmount);
        pump.livePpu = toNum(lp.livePpu ?? lp.price ?? lp.ppu ?? pump.livePpu);
        pump.source = lp.source || source;
    }

    const pumps = Array.from(pumpMap.values())
        .sort((a, b) => a.pumpId - b.pumpId)
        .map(p => ({
            pumpId: p.pumpId,
            status: p.status,
            activeNozzle: p.activeNozzle,
            activeGradeId: p.activeGradeId,
            liveVolume: Number(p.liveVolume.toFixed(3)),
            liveAmount: Number(p.liveAmount.toFixed(2)),
            livePpu: Number(p.livePpu.toFixed(3)),
            lastSale: p.lastSale,
            recentSales: p.recentSales,
            nozzles: Array.from(p.nozzlesMap.values()).sort((a, b) => a.hoseId - b.hoseId),
            secondsSinceLastSale: p.secondsSinceLastSale,
            source: p.source
        }));

    let totalVolume = 0;
    let totalAmount = 0;
    for (const tx of txList) {
        totalVolume += tx.volume;
        totalAmount += tx.amount;
    }

    const latestSaleId = txList[0]?.saleId || '';
    const statusHash = `${latestSaleId}|${pumps.map(p => `${p.pumpId}:${p.status}:${p.activeNozzle || ''}:${p.liveAmount}:${p.lastSale?.saleId || ''}`).join(',')}`;

    return {
        pumps,
        recentTransactions: txList.slice(0, 20),
        latestSaleId,
        statusHash,
        summary: {
            pumpCount: pumps.length,
            activeCount: pumps.filter(p => ['fueling', 'calling', 'authorized'].includes(p.status)).length,
            recentCount: pumps.filter(p => p.status === 'recent_sale').length,
            transactionCount: txList.length,
            totalVolume: Number(totalVolume.toFixed(3)),
            totalAmount: Number(totalAmount.toFixed(2))
        },
        monitorMode,
        activeSource: source,
        mrsStatus,
        liveCapabilities: {
            supportsRealTimeNozzle: source === 'web_api_live' || source === 'mrs_tcp',
            provider: source,
            mrsReady: true
        },
        fetchedAt: new Date().toISOString()
    };
}

async function fetchAllTransactionsLocal(payload, host, user, pass) {
    const dateStart = payload?.dateStart || todayYMD();
    const dateEnd = payload?.dateEnd || dateStart;
    const rawPumpId = payload?.pumpId;
    const pumpNumber = (rawPumpId !== undefined && rawPumpId !== null && rawPumpId !== '' && Number(rawPumpId) > 0)
        ? Number(rawPumpId)
        : -1;

    const reqBody = {
        dateStart,
        dateEnd,
        timeStart: payload?.timeStart || '00:00:00',
        timeEnd: payload?.timeEnd || '23:59:59',
        genericNumber1: pumpNumber,
        genericString2: payload?.genericString2 || '',
        startIndex: Number(payload?.startIndex) || 0,
        token: payload?.token || generateFusionToken(6)
    };

    const res = await ffcAuthedRequest('/fusion/data/allTransactions', host, user, pass, 'POST', reqBody);
    const rawRows = res.data?.data || [];
    const header = res.data?.header || {};
    const transactions = parseFusionRows(rawRows).map(parseTransactionRow);

    return {
        header,
        transactions,
        total: header.total ?? transactions.length,
        fetchedAt: new Date().toISOString()
    };
}

/**
 * Adaptador Opción B (MRS / TCP nativo) — Estructura lista y compatible.
 * Cuando se habilite el canal TCP de solo monitoreo en Fusion (ej. puerto 3011),
 * este adaptador normaliza EVT_PUMP_STATUS_CHANGE, EVT_PUMP_DELIVERY_PROGRESS y
 * EVT_SALE_COMPLETE hacia el mismo esquema de bomba usado por Opción A.
 */
const mrsTcpProvider = {
    connected: false,
    pumpStates: new Map(),
    normalizeEvent(eventType, fields = {}) {
        const pumpId = Number(fields.pumpId ?? fields.pump ?? fields.ID);
        if (!pumpId) return null;
        const prev = this.pumpStates.get(pumpId) || { pumpId, status: 'idle', source: 'mrs_tcp' };
        if (eventType === 'EVT_PUMP_STATUS_CHANGE') {
            return {
                ...prev,
                status: normalizeLivePumpState(fields.status ?? fields.state),
                activeNozzle: Number(fields.hoseId ?? fields.nozzle ?? prev.activeNozzle) || null,
                activeGradeId: String(fields.gradeId ?? fields.grade ?? prev.activeGradeId ?? ''),
                source: 'mrs_tcp'
            };
        }
        if (eventType === 'EVT_PUMP_DELIVERY_PROGRESS') {
            return {
                ...prev,
                status: 'fueling',
                activeNozzle: Number(fields.hoseId ?? fields.nozzle ?? prev.activeNozzle) || null,
                activeGradeId: String(fields.gradeId ?? fields.grade ?? prev.activeGradeId ?? ''),
                liveVolume: toNum(fields.volume ?? prev.liveVolume),
                liveAmount: toNum(fields.amount ?? prev.liveAmount),
                livePpu: toNum(fields.ppu ?? fields.price ?? prev.livePpu),
                source: 'mrs_tcp'
            };
        }
        if (eventType === 'EVT_SALE_COMPLETE') {
            return {
                ...prev,
                status: 'recent_sale',
                liveVolume: 0,
                liveAmount: 0,
                source: 'mrs_tcp'
            };
        }
        return prev;
    },
    async getSnapshot(payload, host, user, pass) {
        if (!this.connected) {
            const fallback = await webApiProvider.getSnapshot(payload, host, user, pass);
            return {
                ...fallback,
                monitorMode: 'mrs_tcp',
                activeSource: fallback.activeSource,
                mrsStatus: 'standby_fallback'
            };
        }
        const txData = await fetchAllTransactionsLocal({ dateStart: payload?.date || todayYMD() }, host, user, pass);
        return buildForecourtSnapshotFromTransactions(txData.transactions, {
            liveOverrides: Array.from(this.pumpStates.values()),
            source: 'mrs_tcp',
            monitorMode: 'mrs_tcp',
            mrsStatus: 'connected'
        });
    }
};

/**
 * Adaptador Opción A (Web API FusionJS) — Activo por defecto.
 */
const webApiProvider = {
    async getSnapshot(payload, host, user, pass) {
        const targetDate = payload?.date || todayYMD();
        let txData = await fetchAllTransactionsLocal({
            dateStart: targetDate,
            dateEnd: targetDate,
            timeStart: '00:00:00',
            timeEnd: '23:59:59'
        }, host, user, pass);

        // Si el día actual aún no tiene transacciones, consultar ventana de 24h (ayer..hoy)
        if (txData.transactions.length === 0 && !payload?.date) {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
            txData = await fetchAllTransactionsLocal({
                dateStart: yStr,
                dateEnd: targetDate,
                timeStart: '00:00:00',
                timeEnd: '23:59:59'
            }, host, user, pass);
        }

        const liveEndpoint = String(payload?.config?.liveEndpoint ?? config.liveEndpoint ?? '').trim();
        let liveOverrides = [];
        let activeSource = 'web_api';

        if (liveEndpoint) {
            try {
                const ep = liveEndpoint.startsWith('/') ? liveEndpoint : `/${liveEndpoint}`;
                const liveRes = await ffcAuthedRequest(ep, host, user, pass, 'GET');
                const parsedLive = extractLivePumpsArray(liveRes.data);
                if (parsedLive.length > 0) {
                    liveOverrides = parsedLive.map(p => ({ ...p, source: 'web_api_live' }));
                    activeSource = 'web_api_live';
                }
            } catch (e) {
                log(`[AVISO] liveEndpoint (${liveEndpoint}) no disponible, usando transacciones: ${e.message}`);
            }
        }

        return buildForecourtSnapshotFromTransactions(txData.transactions, {
            liveOverrides,
            source: activeSource,
            monitorMode: 'web_api',
            mrsStatus: 'standby'
        });
    }
};

const forecourtProviders = {
    web_api: webApiProvider,
    mrs_tcp: mrsTcpProvider
};

// Implementación de operaciones locales sobre Fusion FFC
async function handleAction(action, payload) {
    const host = payload?.config?.host || config.fusionHost;
    const user = payload?.config?.username !== undefined ? payload.config.username : config.fusionUser;
    const pass = payload?.config?.password !== undefined ? payload.config.password : config.fusionPassword;

    if (action === 'updateAgent') {
        const targetDir = configLoadedFrom ? path.dirname(configLoadedFrom) : __dirname;
        if (payload?.newConfig && typeof payload.newConfig === 'object') {
            config = { ...config, ...payload.newConfig };
            const cfgPath = configLoadedFrom || path.join(targetDir, 'config.json');
            fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2), 'utf8');
            log(`[AutoUpdate] Archivo config.json actualizado (Empresa #${config.companyId}, Estación #${config.branchId})`);
        }
        if (payload?.newScript && typeof payload.newScript === 'string' && payload.newScript.includes('startAgent')) {
            const scriptPath = path.join(targetDir, 'fusion-agent.js');
            fs.writeFileSync(scriptPath, payload.newScript, 'utf8');
            log('[AutoUpdate] Archivo fusion-agent.js actualizado desde la nube.');
        }
        return {
            success: true,
            companyId: config.companyId,
            branchId: config.branchId,
            updatedAt: new Date().toISOString()
        };
    }

    if (action === 'testConnection') {
        try {
            const token = await getFusionToken(host, user, pass, true);
            return { success: true, host, token: token ? 'OK' : 'FAIL' };
        } catch (err) {
            if (!user && !pass) {
                try {
                    await ffcRequest(`${sanitizeHost(host)}/fusion/period/list/shift`, { method: 'GET' });
                    return { success: true, host, token: 'SIN_AUTH' };
                } catch {
                    throw err;
                }
            }
            throw err;
        }
    }

    if (action === 'getShiftPeriods') {
        const res = await ffcAuthedRequest('/fusion/period/list/shift', host, user, pass);
        const rawList = res.data?.list || res.data || [];
        const periods = rawList.map(p => {
            const isClosed = Boolean(p.endDate && p.endDate.trim() && p.endTime && p.endTime.trim());
            return {
                id: p.id,
                parentId: p.parentId,
                periodType: p.periodType || 'Shift',
                startDate: p.startDate,
                startTime: p.startTime,
                endDate: p.endDate || null,
                endTime: p.endTime || null,
                isClosed,
                estado: isClosed ? 'cerrado' : 'abierto',
                startFormatted: fmtDT(p.startDate, p.startTime),
                endFormatted: isClosed ? fmtDT(p.endDate, p.endTime) : 'En curso',
                transationStart: p.transationStart,
                transationEnd: p.transationEnd,
                transationCount: p.transationCount || 0
            };
        });
        periods.sort((a, b) => b.id - a.id);
        return periods;
    }

    if (action === 'getPeriodTotalizers') {
        const periodId = payload.periodId;
        const infoRes = await ffcAuthedRequest(`/fusion/period/info/shift/${periodId}`, host, user, pass);
        const info = infoRes.data;
        if (!info) throw new Error(`No se encontró información para el turno ${periodId} en Fusion.`);

        let dateStart = fmtD(info.startDate);
        let timeStart = fmtT(info.startTime);
        let dateEnd = fmtD(info.endDate);
        let timeEnd = fmtT(info.endTime);

        if (!dateEnd || !timeEnd) {
            const now = new Date();
            const y = now.getFullYear();
            const m = String(now.getMonth() + 1).padStart(2, '0');
            const d = String(now.getDate()).padStart(2, '0');
            const hh = String(now.getHours()).padStart(2, '0');
            const mm = String(now.getMinutes()).padStart(2, '0');
            const ss = String(now.getSeconds()).padStart(2, '0');
            dateEnd = `${y}-${m}-${d}`;
            timeEnd = `${hh}:${mm}:${ss}`;
        }

        const filterPayload = {
            dateStart, timeStart, dateEnd, timeEnd,
            genericNumber1: Number(periodId),
            genericNumber2: info.transationStart || 0,
            genericNumber3: info.transationEnd || info.transationStart || 0,
            genericString1: 'S'
        };

        // 1. Totalizadores de pistolas (Others)
        const totRes = await ffcAuthedRequest('/fusion/data/periodOthersTotalizer', host, user, pass, 'POST', filterPayload);
        const rawRows = totRes.data?.data || [];
        const totalizers = rawRows.map((r, index) => {
            const obj = {};
            for (const col of (r.row || [])) obj[col.name] = col.value;
            return {
                index,
                pumpId: Number(obj.pumpId),
                hoseId: Number(obj.hoseId),
                gradeId: Number(obj.gradeId),
                initialVolume: parseFloat(obj.initialVolume) || 0,
                finalVolume: parseFloat(obj.finalVolume) || 0,
                turnAround: parseFloat(obj.turnAround) || 0
            };
        });

        // 2. Ventas (Sales)
        let pumpSales = { totalMoney: 0, totalVolume: 0, grades: [] };
        try {
            const salesRes = await ffcAuthedRequest('/fusion/data/periodSalesByProductPumpSale', host, user, pass, 'POST', filterPayload);
            const salesRows = salesRes.data?.data || [];
            let sumMoney = 0;
            let sumVolume = 0;
            const grades = salesRows.map(r => {
                const obj = {};
                for (const col of (r.row || [])) obj[col.name] = col.value;
                const volume = parseFloat(obj.totalVolume) || 0;
                const money = parseFloat(obj.totalMoney) || 0;
                sumMoney += money;
                sumVolume += volume;
                return {
                    grade: obj.gradeId || '',
                    volume: Number(volume.toFixed(3)),
                    amount: Number(money.toFixed(2))
                };
            });
            pumpSales = {
                totalMoney: Number(sumMoney.toFixed(2)),
                totalVolume: Number(sumVolume.toFixed(3)),
                grades
            };
        } catch (e) {
            log(`[AVISO] periodSalesByProductPumpSale: ${e.message}`);
        }

        return {
            periodInfo: {
                id: Number(periodId),
                startDate: info.startDate,
                startTime: info.startTime,
                endDate: info.endDate,
                endTime: info.endTime,
                isClosed: Boolean(info.endDate && info.endTime),
                startFormatted: fmtDT(info.startDate, info.startTime),
                endFormatted: info.endDate ? fmtDT(info.endDate, info.endTime) : 'En curso',
                transationCount: info.transationCount || 0
            },
            totalizers,
            pumpSales
        };
    }

    if (action === 'getAllTransactions') {
        return await fetchAllTransactionsLocal(payload || {}, host, user, pass);
    }

    if (action === 'getForecourtSnapshot') {
        const mode = String(payload?.config?.monitorMode || config.monitorMode || 'web_api').trim().toLowerCase();
        const provider = forecourtProviders[mode] || forecourtProviders.web_api;
        return await provider.getSnapshot(payload || {}, host, user, pass);
    }

    throw new Error(`Acción desconocida: ${action}`);
}

function startAgent() {
    console.log('================================================================');
    console.log('   CONECTOR LOCAL DE ESTACIÓN - WAYNE FUSION FFC (NOVASAAS)     ');
    console.log('================================================================');
    console.log(` Servidor SaaS   : ${config.serverUrl}`);
    console.log(` Empresa ID     : ${config.companyId} | Estación ID: ${config.branchId}`);
    console.log(` Controlador IP : ${config.fusionHost}`);
    console.log(` Usuario Fusion : ${config.fusionUser || '(En blanco / Sin usuario)'}`);
    console.log(` Clave Fusion   : ${config.fusionPassword ? '••••••••' : '(En blanco / Sin contraseña)'}`);
    const keyPreview = config.agentKey ? `${config.agentKey.slice(0, 6)}...${config.agentKey.slice(-4)}` : '(VACIA - REQUERIDA)';
    console.log(` Clave Conector : ${keyPreview}`);
    if (configLoadedFrom) {
        console.log(` Archivo Config : ${path.basename(configLoadedFrom)}`);
    } else {
        console.log(' Archivo Config : [No encontrado config.json, usando parametros]');
    }
    console.log('----------------------------------------------------------------');

    if (!config.agentKey || !config.agentKey.trim()) {
        log('❌ [ERROR FATAL] Falta la clave de seguridad del conector (agentKey).');
        log('   Para solucionarlo, descargue el archivo config.json desde SIPE WEB');
        log('   o ejecute con: node fusion-agent.js --branch <id> --key <clave>');
        log('   Reintentando en 10 segundos...');
        setTimeout(startAgent, 10000);
        return;
    }

    let wsUrl = config.serverUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    if (!wsUrl.includes('/ws/fusion-agent')) {
        wsUrl = `${wsUrl.replace(/\/+$/, '')}/ws/fusion-agent`;
    }
    const fullUrl = `${wsUrl}?company_id=${config.companyId}&branch_id=${config.branchId}&key=${encodeURIComponent(config.agentKey)}`;

    log(`Conectando con ${config.serverUrl}...`);

    let ws;
    let heartbeatTimer = null;
    let streamTimer = null;
    let streamInFlight = false;
    let lastStreamHash = '';

    const stopStream = () => {
        if (streamTimer) {
            clearInterval(streamTimer);
            streamTimer = null;
        }
        streamInFlight = false;
        lastStreamHash = '';
    };

    const startStream = (streamPayload = {}) => {
        stopStream();
        const rawInterval = Number(streamPayload?.intervalMs) || 5000;
        const intervalMs = Math.max(4000, rawInterval);
        const tick = async () => {
            if (streamInFlight || !ws || ws.readyState !== WSClass.OPEN) return;
            streamInFlight = true;
            try {
                const snapshot = await handleAction('getForecourtSnapshot', { config: streamPayload?.config || {} });
                if (snapshot && snapshot.statusHash !== lastStreamHash) {
                    lastStreamHash = snapshot.statusHash;
                    ws.send(JSON.stringify({
                        type: 'FUSION_EVENT',
                        event: 'forecourt_pumps_update',
                        data: snapshot
                    }));
                }
            } catch (err) {
                log(`[Stream] Advertencia leyendo pista: ${err.message}`);
            } finally {
                streamInFlight = false;
            }
        };
        log(`[Stream] Suscripción en vivo activada (cada ${intervalMs / 1000}s)`);
        tick();
        streamTimer = setInterval(tick, intervalMs);
    };

    try {
        ws = new WSClass(fullUrl);
    } catch (e) {
        log(`Error al iniciar socket: ${e.message}. Reintentando en 5s...`);
        setTimeout(startAgent, 5000);
        return;
    }

    ws.onopen = async () => {
        log(`✅ Conexión establecida con ${config.serverUrl} (Canal Seguro Activo)`);
        log(`🟢 Conector en línea listo para recibir consultas desde la nube.`);
        heartbeatTimer = setInterval(() => {
            if (ws.readyState === WSClass.OPEN) {
                ws.send(JSON.stringify({ type: 'PING' }));
            }
        }, 25000);

        // Diagnóstico visual inmediato de comunicación con el controlador Fusion local
        log(`[Fusion Local] Verificando comunicación con controlador en ${config.fusionHost}...`);
        try {
            await getFusionToken(config.fusionHost, config.fusionUser, config.fusionPassword, true);
            log(`[Fusion Local] ✅ Autenticación exitosa en Wayne Fusion FFC (${config.fusionHost})`);
        } catch (err) {
            if (!config.fusionUser && !config.fusionPassword) {
                try {
                    await ffcRequest(`${sanitizeHost(config.fusionHost)}/fusion/period/list/shift`, { method: 'GET' });
                    log(`[Fusion Local] ✅ Comunicación exitosa con Wayne Fusion sin credenciales (${config.fusionHost})`);
                } catch (e2) {
                    log(`[Fusion Local] ❌ Error conectando con Fusion: ${err.message}`);
                    log(`[Fusion Local]    (Verifique que la IP ${config.fusionHost} sea accesible desde esta PC)`);
                }
            } else {
                log(`[Fusion Local] ❌ Error conectando con Fusion: ${err.message}`);
                log(`[Fusion Local]    (Verifique que la IP ${config.fusionHost} sea accesible desde esta PC y que el usuario/clave sean correctos)`);
            }
        }
    };

    ws.onmessage = async (event) => {
        try {
            const raw = typeof event.data === 'string' ? event.data : event.data?.toString();
            const msg = JSON.parse(raw);

            if (msg.type === 'CONNECTED') {
                log(`[SaaS] ${msg.message}`);
                return;
            }

            if (msg.type === 'PONG') return;

            if (msg.type === 'FUSION_STREAM_SUBSCRIBE') {
                startStream(msg.payload || {});
                return;
            }

            if (msg.type === 'FUSION_STREAM_UNSUBSCRIBE') {
                log('[Stream] Suscripción en vivo detenida (sin visores activos).');
                stopStream();
                return;
            }

            if (msg.type === 'FUSION_REQUEST') {
                log(`📥 Petición de la nube: [${msg.action}] (Req: ${msg.requestId.slice(0, 8)})`);
                try {
                    const result = await handleAction(msg.action, msg.payload);
                    ws.send(JSON.stringify({
                        type: 'FUSION_RESPONSE',
                        requestId: msg.requestId,
                        success: true,
                        data: result
                    }));
                    log(`📤 Respuesta enviada exitosamente para [${msg.action}]`);
                } catch (err) {
                    log(`❌ Error procesando [${msg.action}]: ${err.message}`);
                    ws.send(JSON.stringify({
                        type: 'FUSION_RESPONSE',
                        requestId: msg.requestId,
                        success: false,
                        error: err.message
                    }));
                }
            }
        } catch (e) {
            log(`Error parseando mensaje recibido: ${e.message}`);
        }
    };

    ws.onclose = (event) => {
        clearInterval(heartbeatTimer);
        stopStream();
        const reason = event.reason ? ` (${event.reason})` : '';
        const hint1006 = event.code === 1006 
            ? ' -> El servidor SaaS rechazo la conexion. Revise que la clave (agentKey) corresponda a la Estacion #' + config.branchId + '.'
            : '';
        log(`⚠️ Conexión cerrada con el servidor SaaS (Código: ${event.code}${reason})${hint1006}. Reintentando en 5 segundos...`);
        setTimeout(startAgent, 5000);
    };

    ws.onerror = (err) => {
        log(`❌ Error de conexión con el servidor SaaS: ${err.message || 'Error de socket'}`);
        try { ws.close(); } catch { /* ignore */ }
    };
}

startAgent();
