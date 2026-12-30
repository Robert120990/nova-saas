const { encrypt, decrypt } = require('../../utils/crypto');

const ALLOWED_BRANDS = new Set(['hikvision', 'dahua', 'xmeye', 'onvif', 'generic']);

function validateHostOrIp(rawIp) {
    const ip = String(rawIp || '').trim();
    if (!ip || ip.length > 120) return { ok: false, message: 'La IP o hostname del grabador es obligatoria (máx. 120 caracteres).' };
    if (/[@/?#\s\x00-\x1f\x7f]/.test(ip) || !/^[a-zA-Z0-9.-]+$/.test(ip)) return { ok: false, message: 'IP o hostname inválido. Use solo letras, números, puntos o guiones.' };
    const lower = ip.toLowerCase();
    if (lower === 'localhost' || lower === '0.0.0.0' || lower === '::1' || /^127\./.test(lower) || /^169\.254\./.test(lower) || lower.endsWith('.localhost')) {
        return { ok: false, message: 'No se permiten direcciones loopback, link-local o 0.0.0.0.' };
    }
    return { ok: true, value: ip };
}

function validatePort(rawPort, fallback, label) {
    const val = rawPort === undefined || rawPort === null || rawPort === '' ? fallback : Number(rawPort);
    if (!Number.isInteger(val) || val < 1 || val > 65535) return { ok: false, message: `${label} debe ser un entero entre 1 y 65535.` };
    return { ok: true, value: val };
}

function validateDeviceInput({ ip, puerto_rtsp = 554, puerto_http = 80, marca = 'hikvision' }) {
    const normalizedBrand = String(marca || 'hikvision').trim().toLowerCase();
    if (!ALLOWED_BRANDS.has(normalizedBrand)) return { ok: false, message: `Marca no válida. Use: ${Array.from(ALLOWED_BRANDS).join(', ')}.` };
    const ipCheck = validateHostOrIp(ip);
    if (!ipCheck.ok) return ipCheck;
    const rtspCheck = validatePort(puerto_rtsp, 554, 'El puerto RTSP');
    if (!rtspCheck.ok) return rtspCheck;
    const httpCheck = validatePort(puerto_http, 80, 'El puerto HTTP');
    if (!httpCheck.ok) return httpCheck;
    return { ok: true, marca: normalizedBrand, ip: ipCheck.value, puerto_rtsp: rtspCheck.value, puerto_http: httpCheck.value };
}

function validateRtspPath(rawPath) {
    if (rawPath === undefined || rawPath === null || String(rawPath).trim() === '') return { ok: true, value: null };
    let val = String(rawPath).trim();
    if (val.length > 255) return { ok: false, message: 'La ruta RTSP no debe exceder 255 caracteres.' };
    if (/[\s@\r\n\x00-\x1f\x7f]/.test(val) || val.includes('://')) return { ok: false, message: 'Ruta RTSP inválida (no se permiten espacios, @ ni esquemas completos).' };
    if (!val.startsWith('/')) val = `/${val}`;
    return { ok: true, value: val };
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function parsePlaybackDateTime(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(' ', 'T').replace(/Z$/i, '');
    const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const [, yyyy, mm, dd, hh, mi, ss = '00'] = m;
    const y = Number(yyyy), mo = Number(mm), d = Number(dd);
    const h = Number(hh), mn = Number(mi), s = Number(ss);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mn > 59 || s > 59) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d, h, mn, s));
    if (Number.isNaN(dt.getTime())) return null;
    return {
        dt,
        iso: `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}`,
        compactHik: `${yyyy}${mm}${dd}t${hh}${mi}${ss}z`,
        compactDahua: `${yyyy}_${mm}_${dd}_${hh}_${mi}_${ss}`
    };
}

function validatePlaybackRange(startRaw, endRaw) {
    const start = parsePlaybackDateTime(startRaw);
    const end = parsePlaybackDateTime(endRaw);
    if (!start || !end) {
        return { valid: false, error: 'Formato de fecha/hora inválido (use YYYY-MM-DDTHH:mm:ss).' };
    }
    const diffMs = end.dt.getTime() - start.dt.getTime();
    if (diffMs <= 0) {
        return { valid: false, error: 'La hora de fin debe ser posterior a la hora de inicio.' };
    }
    const maxMs = 24 * 60 * 60 * 1000;
    if (diffMs > maxMs) {
        return { valid: false, error: 'El rango máximo de reproducción por sesión es de 24 horas.' };
    }
    return { valid: true, start, end };
}

function buildStreamUrl({
    marca = 'hikvision',
    ip,
    puerto_rtsp = 554,
    usuario = 'admin',
    password = '',
    channel = 1,
    profile = 'sub',
    mode = 'live',
    playbackStart = null,
    playbackEnd = null,
    rtsp_path_main = null,
    rtsp_path_sub = null
}) {
    const cleanHost = String(ip || '').trim();
    const port = Number(puerto_rtsp) || 554;
    const ch = Math.max(1, Number(channel) || 1);
    const userEnc = encodeURIComponent(String(usuario || 'admin'));
    const passEnc = encodeURIComponent(String(password || ''));
    const auth = password !== undefined && password !== null && String(password) !== ''
        ? `${userEnc}:${passEnc}@`
        : `${userEnc}@`;

    const brand = String(marca || 'hikvision').toLowerCase();

    if (mode === 'playback') {
        const range = validatePlaybackRange(playbackStart, playbackEnd);
        if (!range.valid) {
            throw new Error(range.error);
        }
        if (brand === 'dahua') {
            return `rtsp://${auth}${cleanHost}:${port}/cam/playback?channel=${ch}&starttime=${range.start.compactDahua}&endtime=${range.end.compactDahua}`;
        }
        // Default Hikvision / Epcom / HiLook / ONVIF playback tracks format
        return `rtsp://${auth}${cleanHost}:${port}/Streaming/tracks/${ch}01?starttime=${range.start.compactHik}&endtime=${range.end.compactHik}`;
    }

    const customPath = profile === 'main' ? rtsp_path_main : rtsp_path_sub;
    if (customPath && String(customPath).trim()) {
        const normPath = String(customPath).trim().startsWith('/')
            ? String(customPath).trim()
            : `/${String(customPath).trim()}`;
        return `rtsp://${auth}${cleanHost}:${port}${normPath}`;
    }

    if (brand === 'xmeye') {
        const subtype = profile === 'main' ? 0 : 1;
        return `dvrip://${auth}${cleanHost}:34567?channel=${ch - 1}&subtype=${subtype}`;
    }

    if (brand === 'dahua') {
        const subtype = profile === 'main' ? 0 : 1;
        return `rtsp://${auth}${cleanHost}:${port}/cam/realmonitor?channel=${ch}&subtype=${subtype}`;
    }

    // Hikvision / Epcom / HiLook / Generic / ONVIF default
    const streamId = `${ch}${pad2(profile === 'main' ? 1 : 2)}`;
    return `rtsp://${auth}${cleanHost}:${port}/Streaming/Channels/${streamId}`;
}

function encryptDevicePassword(plain) {
    return plain ? encrypt(String(plain)) : '';
}

function decryptDevicePassword(enc) {
    return enc ? decrypt(String(enc)) : '';
}

module.exports = {
    validateDeviceInput,
    validateRtspPath,
    parsePlaybackDateTime,
    validatePlaybackRange,
    buildStreamUrl,
    encryptDevicePassword,
    decryptDevicePassword
};
