const https = require('https');
const http = require('http');
const pool = require('../config/db');
const fusionAgent = require('./fusionAgent.service');

let cachedToken = null;
let tokenExpiresAt = 0;

function isPrivateHost(hostStr) {
    if (!hostStr) return false;
    return /^(https?:\/\/)?(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[0-1])\.|localhost|127\.)/i.test(hostStr);
}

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
                let msg;
                if (isConn) {
                    if (isPrivateHost(url.hostname)) {
                        msg = `No se pudo conectar a la IP privada de Fusion (${url.hostname}) desde este servidor. Inicie el Conector Local de Estación en la gasolinera.`;
                    } else {
                        msg = `No se pudo conectar con Fusion (${url.hostname}). Verifique la red local.`;
                    }
                } else {
                    msg = `Error de red con Fusion: ${err.message}`;
                }
                const error = new Error(msg);
                error.originalError = err;
                reject(error);
            });
            req.on('timeout', () => {
                const hint = isPrivateHost(url.hostname) ? ' Asegúrese de tener activo el Conector Local de Estación.' : '';
                req.destroy(new Error(`Tiempo agotado conectando con Fusion (${url.hostname}).${hint}`));
            });
            if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
            req.end();
        } catch (e) {
            reject(e);
        }
    });
}

function sanitizeHost(raw) {
    if (!raw) return 'https://10.19.4.15';
    let h = raw.trim();
    if (!h.startsWith('http://') && !h.startsWith('https://')) h = `https://${h}`;
    try {
        const u = new URL(h);
        return `${u.protocol}//${u.host}`;
    } catch {
        return h;
    }
}

async function getFusionConfig(companyId, branchId) {
    let host = process.env.FUSION_HOST || 'https://10.19.4.15';
    let username = process.env.FUSION_USER || '';
    let password = process.env.FUSION_PASSWORD || '';
    let monitorMode = 'web_api';
    let liveEndpoint = '';
    let mrsHost = '';
    let mrsPort = 3011;

    if (companyId) {
        try {
            const [rows] = await pool.query(
                `SELECT setting_key, setting_value FROM gas_station_settings 
                 WHERE company_id = ? AND (branch_id = ? OR branch_id IS NULL) 
                   AND setting_key IN (
                       'fusion_host', 'fusion_user', 'fusion_password',
                       'fusion_monitor_mode', 'fusion_live_endpoint', 'fusion_mrs_host', 'fusion_mrs_port'
                   )
                 ORDER BY CASE WHEN branch_id IS NULL THEN 0 ELSE 1 END ASC`,
                [companyId, branchId || 0]
            );
            for (const r of rows) {
                if (r.setting_key === 'fusion_host' && r.setting_value) host = r.setting_value.trim();
                if (r.setting_key === 'fusion_user' && r.setting_value !== null && r.setting_value !== undefined) {
                    username = r.setting_value.trim();
                }
                if (r.setting_key === 'fusion_password' && r.setting_value !== null && r.setting_value !== undefined) {
                    password = r.setting_value.trim();
                }
                if (r.setting_key === 'fusion_monitor_mode' && r.setting_value) {
                    const mode = r.setting_value.trim().toLowerCase();
                    monitorMode = (mode === 'mrs_tcp' || mode === 'web_api') ? mode : 'web_api';
                }
                if (r.setting_key === 'fusion_live_endpoint' && r.setting_value !== null && r.setting_value !== undefined) {
                    liveEndpoint = r.setting_value.trim();
                }
                if (r.setting_key === 'fusion_mrs_host' && r.setting_value !== null && r.setting_value !== undefined) {
                    mrsHost = r.setting_value.trim();
                }
                if (r.setting_key === 'fusion_mrs_port' && r.setting_value) {
                    const parsed = parseInt(r.setting_value, 10);
                    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) mrsPort = parsed;
                }
            }
        } catch (err) {
            console.warn('[Fusion] Advertencia leyendo gas_station_settings:', err.message);
        }
    }
    host = sanitizeHost(host);
    return { host, username, password, monitorMode, liveEndpoint, mrsHost, mrsPort };
}

async function getFusionToken(config, forceNew = false) {
    const now = Date.now();
    if (!forceNew && cachedToken && tokenExpiresAt > now + 60000) return cachedToken;

    const host = sanitizeHost(config.host);
    const uName = (config.username || '').trim();
    const pwd = (config.password || '').trim();

    const tryLogin = async (u, p) => {
        const res = await ffcRequest(`${host}/fusion/login`, { method: 'POST' }, {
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

async function ffcAuthedRequest(endpoint, config, method = 'GET', body = null) {
    const host = sanitizeHost(config.host);
    let token = null;
    try {
        token = await getFusionToken(config);
    } catch (err) {
        if (!config.username && !config.password) {
            console.log(`[Fusion] Sin credenciales: intentando petición directa a ${endpoint}`);
        } else {
            throw err;
        }
    }
    const headers = token ? { Authorization: token } : {};
    try {
        return await ffcRequest(`${host}${endpoint}`, { method, headers }, body);
    } catch (err) {
        if (token && (err.status === 401 || err.status === 403)) {
            token = await getFusionToken(config, true);
            return await ffcRequest(`${host}${endpoint}`, { method, headers: { Authorization: token } }, body);
        }
        throw err;
    }
}

const fmtD = (d) => (!d || d.length !== 8 ? '' : `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`);
const fmtT = (t) => (!t || t.length !== 6 ? '' : `${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}`);
const fmtDT = (d, t) => {
    if (!d || d.length !== 8) return '';
    const time = t && t.length === 6 ? `${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}` : '00:00:00';
    return `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)} ${time}`;
};

async function getShiftPeriods(config, companyId = null, branchId = null) {
    if (companyId && branchId && fusionAgent.isAgentConnected(companyId, branchId)) {
        console.log(`[Fusion] Consultando turnos a través del Conector Local (Empresa #${companyId}, Estación #${branchId})`);
        return await fusionAgent.callAgent(companyId, branchId, 'getShiftPeriods', { config });
    }
    const res = await ffcAuthedRequest('/fusion/period/list/shift', config);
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

async function getPeriodTotalizers(periodId, config, companyId = null, branchId = null) {
    if (companyId && branchId && fusionAgent.isAgentConnected(companyId, branchId)) {
        console.log(`[Fusion] Consultando totalizadores del turno #${periodId} a través del Conector Local (Empresa #${companyId}, Estación #${branchId})`);
        return await fusionAgent.callAgent(companyId, branchId, 'getPeriodTotalizers', { periodId, config });
    }
    const infoRes = await ffcAuthedRequest(`/fusion/period/info/shift/${periodId}`, config);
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

    const payload = {
        dateStart, timeStart, dateEnd, timeEnd,
        genericNumber1: Number(periodId),
        genericNumber2: info.transationStart || 0,
        genericNumber3: info.transationEnd || info.transationStart || 0,
        genericString1: 'S'
    };

    // 1. Obtener Totalizadores de Pistolas (Others)
    const totRes = await ffcAuthedRequest('/fusion/data/periodOthersTotalizer', config, 'POST', payload);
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

    // 2. Obtener Ventas de Bombas de la Pestaña "Sales" (Pump Sales)
    let pumpSales = { totalMoney: 0, totalVolume: 0, grades: [] };
    try {
        const salesRes = await ffcAuthedRequest('/fusion/data/periodSalesByProductPumpSale', config, 'POST', payload);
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
        console.warn('[Fusion] Advertencia obteniendo periodSalesByProductPumpSale:', e.message);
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

async function testConnection(config, companyId = null, branchId = null) {
    if (companyId && branchId && fusionAgent.isAgentConnected(companyId, branchId)) {
        const res = await fusionAgent.callAgent(companyId, branchId, 'testConnection', { config });
        return { ...res, via: 'agent' };
    }
    try {
        const token = await getFusionToken(config, true);
        return { success: true, host: config.host, token: token ? 'OK' : 'FAIL', via: 'direct' };
    } catch (err) {
        if (!config.username && !config.password) {
            try {
                await ffcRequest(`${sanitizeHost(config.host)}/fusion/period/list/shift`, { method: 'GET' });
                return { success: true, host: config.host, token: 'SIN_AUTH', via: 'direct' };
            } catch {
                throw err;
            }
        }
        throw err;
    }
}

function todayYMD() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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

function parseTransactionRow(obj = {}) {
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

function buildForecourtSnapshotFromTransactions(transactions, options = {}) {
    const {
        recentThresholdSec = 180,
        source = 'web_api',
        monitorMode = 'web_api',
        mrsStatus = 'standby'
    } = options;

    const txList = Array.isArray(transactions) ? [...transactions] : [];
    txList.sort((a, b) => {
        if (b.timestampIso && a.timestampIso && b.timestampIso !== a.timestampIso) {
            return b.timestampIso.localeCompare(a.timestampIso);
        }
        return (b.saleIdNum || 0) - (a.saleIdNum || 0);
    });

    const pumpMap = new Map();
    for (const tx of txList) {
        const id = Number(tx.pumpId);
        if (!id) continue;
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
        const pump = pumpMap.get(id);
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

    const pumps = Array.from(pumpMap.values())
        .sort((a, b) => a.pumpId - b.pumpId)
        .map(p => {
            const secs = calcSecondsSince(p.lastSale);
            return {
                pumpId: p.pumpId,
                status: secs !== null && secs <= recentThresholdSec ? 'recent_sale' : 'idle',
                activeNozzle: p.activeNozzle,
                activeGradeId: p.activeGradeId,
                liveVolume: 0,
                liveAmount: 0,
                livePpu: 0,
                lastSale: p.lastSale,
                recentSales: p.recentSales,
                nozzles: Array.from(p.nozzlesMap.values()).sort((a, b) => a.hoseId - b.hoseId),
                secondsSinceLastSale: secs,
                source: p.source
            };
        });

    let totalVolume = 0;
    let totalAmount = 0;
    for (const tx of txList) {
        totalVolume += toNum(tx.volume);
        totalAmount += toNum(tx.amount);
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

async function getAllTransactions(params = {}, config, companyId = null, branchId = null) {
    if (companyId && branchId && fusionAgent.isAgentConnected(companyId, branchId)) {
        return await fusionAgent.callAgent(companyId, branchId, 'getAllTransactions', { ...params, config });
    }
    const dateStart = params.dateStart || todayYMD();
    const dateEnd = params.dateEnd || dateStart;
    const rawPump = params.pumpId;
    const pumpNumber = (rawPump !== undefined && rawPump !== null && rawPump !== '' && Number(rawPump) > 0)
        ? Number(rawPump)
        : -1;

    const reqBody = {
        dateStart,
        dateEnd,
        timeStart: params.timeStart || '00:00:00',
        timeEnd: params.timeEnd || '23:59:59',
        genericNumber1: pumpNumber,
        genericString2: params.genericString2 || '',
        startIndex: Number(params.startIndex) || 0,
        token: params.token || generateFusionToken(6)
    };

    const res = await ffcAuthedRequest('/fusion/data/allTransactions', config, 'POST', reqBody);
    const rawRows = res.data?.data || [];
    const header = res.data?.header || {};
    const transactions = (Array.isArray(rawRows) ? rawRows : []).map((r) => {
        const obj = {};
        for (const col of (r?.row || [])) obj[col.name] = col.value;
        return parseTransactionRow(obj);
    });

    return {
        header,
        transactions,
        total: header.total ?? transactions.length,
        fetchedAt: new Date().toISOString()
    };
}

async function getForecourtSnapshot(params = {}, config, companyId = null, branchId = null) {
    if (companyId && branchId && fusionAgent.isAgentConnected(companyId, branchId)) {
        return await fusionAgent.callAgent(companyId, branchId, 'getForecourtSnapshot', { ...params, config });
    }
    const targetDate = params.date || todayYMD();
    let txData = await getAllTransactions({
        dateStart: targetDate,
        dateEnd: targetDate,
        timeStart: '00:00:00',
        timeEnd: '23:59:59'
    }, config, null, null);

    if ((!txData.transactions || txData.transactions.length === 0) && !params.date) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        const yStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
        txData = await getAllTransactions({
            dateStart: yStr,
            dateEnd: targetDate,
            timeStart: '00:00:00',
            timeEnd: '23:59:59'
        }, config, null, null);
    }

    const configuredMode = config?.monitorMode || 'web_api';
    return buildForecourtSnapshotFromTransactions(txData.transactions, {
        source: 'web_api',
        monitorMode: configuredMode,
        mrsStatus: configuredMode === 'mrs_tcp' ? 'standby_fallback' : 'standby'
    });
}

module.exports = {
    getFusionConfig,
    getShiftPeriods,
    getPeriodTotalizers,
    testConnection,
    getAllTransactions,
    getForecourtSnapshot,
    parseTransactionRow,
    buildForecourtSnapshotFromTransactions
};
