const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const pool = require('../config/db');

const REPO_ROOT = path.resolve(__dirname, '../../..');
const SERVER_DIR = path.resolve(__dirname, '../..');
const DEPLOY_STATE_PATH = path.join(SERVER_DIR, 'deploy-state.json');
const RELEASE_MANIFEST_PATH = path.join(SERVER_DIR, 'release-manifest.json');
const CLIENT_DIST_DIR = path.join(REPO_ROOT, 'client', 'dist');
const CLIENT_INDEX_PATH = path.join(CLIENT_DIST_DIR, 'index.html');
const CLIENT_VERSION_PATH = path.join(CLIENT_DIST_DIR, 'version.json');

const DEPLOY_TIMEOUT_MS = 15 * 60 * 1000;
const HEALTH_CHECK_TIMEOUT_MS = 2500;

let cachedReleaseInfo = null;
let cachedReleaseAt = 0;

function readJsonSafe(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        const raw = fs.readFileSync(filePath, 'utf8').trim();
        if (!raw) return null;
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function formatSemanticVersion(commitCount) {
    const count = parseInt(commitCount, 10);
    if (!isNaN(count) && count >= 1000) {
        const patch = String(count - 999).padStart(2, '0');
        return `v2.08.${patch}`;
    }
    const patch = String(count || 0).padStart(2, '0');
    return `v2.07.${patch}`;
}

function getGitHeadInfo() {
    try {
        const commit = execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        const count = execSync('git rev-list --count HEAD', { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        return {
            commit: commit || 'unknown',
            version: formatSemanticVersion(count),
        };
    } catch {
        return { commit: 'unknown', version: 'v2.08.02' };
    }
}

function parseCommitToNote(msg) {
    const raw = String(msg || '').replace(/\s*\[(soft|silent|no-notify)\]\s*/gi, ' ').trim();
    if (!raw || /^merge\s+/i.test(raw)) return null;

    const match = raw.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/);
    if (!match) {
        return {
            type: 'Actualización',
            scope: '',
            text: raw,
        };
    }

    const prefix = match[1].toLowerCase();
    const scope = (match[2] || '').trim();
    const text = (match[3] || '').trim();

    let type = 'Actualización';
    if (prefix === 'feat') type = 'Nuevo';
    else if (prefix === 'fix') type = 'Corrección';
    else if (['refactor', 'perf', 'style', 'ui'].includes(prefix)) type = 'Mejora';
    else if (['chore', 'build', 'ci', 'docs'].includes(prefix)) type = 'Mejora';

    return { type, scope, text };
}

function collectRecentReleaseNotes(prevCommit = null, limit = 4, customNote = '') {
    const notes = [];
    const trimmedCustom = String(customNote || '').trim();

    try {
        const headCommit = execSync('git rev-parse --short HEAD', {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();

        const cleanPrev = String(prevCommit || '').trim();
        const useRange = Boolean(cleanPrev && cleanPrev !== 'unknown' && cleanPrev !== headCommit);

        let rangeArg = `-n ${Math.max(1, Number(limit) || 4)}`;
        if (useRange) {
            try {
                execSync(`git cat-file -e ${cleanPrev}^{commit}`, { cwd: REPO_ROOT, stdio: 'ignore' });
                rangeArg = `${cleanPrev}..HEAD`;
            } catch {
                rangeArg = `-n ${Math.max(1, Number(limit) || 4)}`;
            }
        }

        const logOut = execSync(`git log ${rangeArg} --no-merges --format=%s`, {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();

        if (logOut) {
            const lines = logOut.split('\n').map(l => l.trim()).filter(Boolean);
            for (const line of lines) {
                const parsed = parseCommitToNote(line);
                if (!parsed) continue;
                notes.push(parsed);
                if (notes.length >= (Number(limit) || 4)) break;
            }
        }
    } catch {
        // Fallback silencioso si git no está disponible
    }

    if (trimmedCustom) {
        const cleanNotes = notes.slice(0, Math.max(0, (Number(limit) || 4) - 1));
        return {
            summary: trimmedCustom,
            notes: [{ type: 'Nuevo', scope: 'Actualización', text: trimmedCustom }, ...cleanNotes],
        };
    }

    let summary = 'Se han aplicado mejoras generales y correcciones de estabilidad en el sistema.';
    if (notes.length === 1) {
        summary = notes[0].scope ? `${notes[0].scope}: ${notes[0].text}` : notes[0].text;
    } else if (notes.length > 1) {
        const first = notes[0].scope ? `${notes[0].scope}: ${notes[0].text}` : notes[0].text;
        summary = `${first} (+${notes.length - 1} ${notes.length - 1 === 1 ? 'mejora adicional' : 'mejoras adicionales'})`;
    }

    return { summary, notes };
}

function getDeployState() {
    const raw = readJsonSafe(DEPLOY_STATE_PATH);
    if (!raw || typeof raw !== 'object') {
        return {
            status: 'idle',
            deployInProgress: false,
            stage: null,
            startedAt: null,
            prevCommit: null,
            targetCommit: null,
            error: null,
        };
    }

    const startedMs = raw.startedAt ? new Date(raw.startedAt).getTime() : 0;
    const isFresh = startedMs > 0 && (Date.now() - startedMs) < DEPLOY_TIMEOUT_MS;
    const deployInProgress = raw.status === 'deploying' && isFresh;

    return {
        status: raw.status === 'deploying' && !isFresh ? 'stale' : (raw.status || 'idle'),
        deployInProgress,
        stage: raw.stage || null,
        startedAt: raw.startedAt || null,
        updatedAt: raw.updatedAt || null,
        prevCommit: raw.prevCommit || null,
        targetCommit: raw.targetCommit || null,
        customNote: raw.customNote || '',
        error: raw.error || null,
    };
}

function getPublishedReleaseInfo(forceFresh = false) {
    const now = Date.now();
    if (!forceFresh && cachedReleaseInfo && (now - cachedReleaseAt) < 5000) {
        return cachedReleaseInfo;
    }

    const deployState = getDeployState();
    const manifest = readJsonSafe(RELEASE_MANIFEST_PATH);
    const manifestSoftCommits = Array.isArray(manifest?.softCommits)
        ? manifest.softCommits.filter(Boolean)
        : (manifest?.softCommit ? [manifest.softCommit] : []);
    const distVersion = readJsonSafe(CLIENT_VERSION_PATH);
    const isProd = process.env.NODE_ENV === 'production';

    // Mientras un despliegue está en curso, devolver la última versión estable ya lista
    // y marcar deployInProgress = true para que ningún cliente intente actualizarse todavía.
    if (deployState.deployInProgress) {
        const fallbackPrevCommit =
            (manifest && manifest.status === 'ready' && manifest.commit) ||
            deployState.prevCommit ||
            (distVersion && distVersion.commit) ||
            getGitHeadInfo().commit;
        const fallbackPrevVersion =
            (manifest && manifest.status === 'ready' && manifest.version) ||
            (distVersion && distVersion.version) ||
            getGitHeadInfo().version;

        const info = {
            commit: fallbackPrevCommit,
            version: fallbackPrevVersion,
            softCommit: manifest?.softCommit || null,
            softVersion: manifest?.softVersion || null,
            softCommits: manifestSoftCommits,
            silent: Boolean(manifest?.silent),
            summary: manifest?.summary || 'Despliegue en progreso en el servidor.',
            notes: Array.isArray(manifest?.notes) ? manifest.notes : [],
            publishedAt: manifest?.publishedAt || null,
            ready: false,
            deployInProgress: true,
            deployStage: deployState.stage || 'deploying',
            services: manifest?.services || null,
        };
        cachedReleaseInfo = info;
        cachedReleaseAt = now;
        return info;
    }

    // Si existe manifest publicado y marcado como 'ready'
    if (manifest && manifest.status === 'ready' && manifest.commit) {
        // Si hubo una compilación manual posterior del frontend sin pasar por webhook, preferir client/dist/version.json
        // (excepto cuando el release está marcado como silent o dist ya corresponde a un commit soft conocido)
        const distBuiltMs = distVersion?.builtAt ? new Date(distVersion.builtAt).getTime() : 0;
        const manifestPubMs = manifest?.publishedAt ? new Date(manifest.publishedAt).getTime() : 0;
        const knownCommits = new Set([manifest.commit, manifest.softCommit, ...manifestSoftCommits].filter(Boolean));
        if (
            !manifest.silent &&
            distVersion &&
            distVersion.commit &&
            distVersion.commit !== 'unknown' &&
            !knownCommits.has(distVersion.commit) &&
            distBuiltMs > manifestPubMs &&
            fs.existsSync(CLIENT_INDEX_PATH)
        ) {
            const collected = collectRecentReleaseNotes(manifest.commit, 4);
            const info = {
                commit: distVersion.commit,
                version: distVersion.version || getGitHeadInfo().version,
                softCommit: null,
                softVersion: null,
                softCommits: [],
                silent: false,
                summary: collected.summary,
                notes: collected.notes,
                publishedAt: distVersion.builtAt,
                ready: true,
                deployInProgress: false,
                deployStage: null,
                services: null,
            };
            cachedReleaseInfo = info;
            cachedReleaseAt = now;
            return info;
        }

        const hasNotes = Array.isArray(manifest.notes) && manifest.notes.length > 0;
        const info = {
            commit: manifest.commit,
            version: manifest.version || getGitHeadInfo().version,
            softCommit: manifest.softCommit || null,
            softVersion: manifest.softVersion || null,
            softCommits: manifestSoftCommits,
            silent: Boolean(manifest.silent),
            summary: manifest.summary || 'Mejoras y correcciones disponibles en esta versión.',
            notes: hasNotes ? manifest.notes : [],
            publishedAt: manifest.publishedAt || null,
            ready: true,
            deployInProgress: false,
            deployStage: null,
            services: manifest.services || null,
        };
        cachedReleaseInfo = info;
        cachedReleaseAt = now;
        return info;
    }

    // En producción sin release-manifest.json, respetar client/dist/version.json si existe
    if (isProd && distVersion && distVersion.commit && fs.existsSync(CLIENT_INDEX_PATH)) {
        const collected = collectRecentReleaseNotes(null, 3);
        const info = {
            commit: distVersion.commit,
            version: distVersion.version || getGitHeadInfo().version,
            softCommit: null,
            softVersion: null,
            softCommits: [],
            silent: false,
            summary: collected.summary,
            notes: collected.notes,
            publishedAt: distVersion.builtAt || null,
            ready: true,
            deployInProgress: false,
            deployStage: null,
            services: null,
        };
        cachedReleaseInfo = info;
        cachedReleaseAt = now;
        return info;
    }

    // Fallback a Git HEAD enriquecido con notas recientes
    const gitHead = getGitHeadInfo();
    const collected = collectRecentReleaseNotes(null, 3);
    const info = {
        commit: gitHead.commit,
        version: gitHead.version,
        softCommit: null,
        softVersion: null,
        softCommits: [],
        silent: false,
        summary: collected.summary,
        notes: collected.notes,
        publishedAt: null,
        ready: true,
        deployInProgress: false,
        deployStage: null,
        services: null,
    };
    cachedReleaseInfo = info;
    cachedReleaseAt = now;
    return info;
}

function resolveDteHealthUrl() {
    const rawBase = String(process.env.DTE_API_URL || '').trim();
    if (rawBase) {
        return `${rawBase.replace(/\/+$/, '')}/health`;
    }
    const dtePort = parseInt(process.env.DTE_PORT || '5000', 10);
    return `http://127.0.0.1:${dtePort}/api/health`;
}

async function pingHttpHealth(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), HEALTH_CHECK_TIMEOUT_MS);
    const started = Date.now();
    try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { 'Cache-Control': 'no-cache' } });
        clearTimeout(timer);
        return {
            ok: Boolean(res.ok),
            status: res.status,
            latency_ms: Date.now() - started,
            url,
        };
    } catch (err) {
        clearTimeout(timer);
        return {
            ok: false,
            status: null,
            latency_ms: null,
            error: err?.name === 'AbortError' ? 'Timeout' : err.message,
            url,
        };
    }
}

async function checkUpdateReadiness() {
    const deployState = getDeployState();
    const published = getPublishedReleaseInfo(true);
    const isProd = process.env.NODE_ENV === 'production';

    // 1. Verificar MySQL en vivo
    let mysqlCheck = { ok: false, latency_ms: null };
    try {
        const t0 = Date.now();
        await Promise.race([
            pool.query('SELECT 1'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('MySQL timeout')), HEALTH_CHECK_TIMEOUT_MS)),
        ]);
        mysqlCheck = { ok: true, latency_ms: Date.now() - t0 };
    } catch (err) {
        mysqlCheck = { ok: false, latency_ms: null, error: err.message };
    }

    // 2. Verificar DTE API
    const dteUrl = resolveDteHealthUrl();
    const dteCheck = await pingHttpHealth(dteUrl);

    // 3. Verificar APIs extra si están configuradas
    const extraUrls = String(process.env.EXTRA_API_HEALTH_URLS || '')
        .split(',')
        .map(u => u.trim())
        .filter(Boolean);
    const extraChecks = await Promise.all(extraUrls.map(u => pingHttpHealth(u)));
    const extraApisOk = extraChecks.every(c => c.ok);

    // 4. Verificar compilado de Frontend (en producción es obligatorio)
    const allowedCommits = [
        published.commit,
        published.softCommit,
        ...(Array.isArray(published.softCommits) ? published.softCommits : []),
    ].filter(Boolean);
    let frontendCheck = { ok: true, commit: published.commit, indexExists: true };
    if (isProd) {
        const indexExists = fs.existsSync(CLIENT_INDEX_PATH);
        const distVer = readJsonSafe(CLIENT_VERSION_PATH);
        const commitMatches = !distVer?.commit ||
            allowedCommits.length === 0 ||
            allowedCommits.includes(distVer.commit) ||
            distVer.commit === 'unknown';
        frontendCheck = {
            ok: indexExists && commitMatches,
            indexExists,
            distCommit: distVer?.commit || null,
            expectedCommit: published.softCommit || published.commit,
        };
    }

    const dteRequired = isProd || process.env.REQUIRE_DTE_HEALTH === 'true';
    const dteReady = dteRequired ? dteCheck.ok : true;

    const checks = {
        deploy: { ok: !deployState.deployInProgress, stage: deployState.stage },
        mysql: mysqlCheck,
        backend: { ok: true },
        dteApi: { ...dteCheck, required: dteRequired },
        extraApis: { ok: extraApisOk, items: extraChecks },
        frontend: frontendCheck,
    };

    const ready = Boolean(
        checks.deploy.ok &&
        checks.mysql.ok &&
        checks.backend.ok &&
        dteReady &&
        checks.extraApis.ok &&
        checks.frontend.ok
    );

    let reason = 'Todos los servicios están operativos.';
    if (!checks.deploy.ok) {
        const stageLabels = {
            pulling: 'Descargando actualización en el servidor...',
            installing: 'Instalando dependencias del servidor...',
            migrating_db: 'Ejecutando migraciones de base de datos...',
            building_client: 'Compilando la nueva interfaz del sistema...',
            restarting_apis: 'Reiniciando backend y microservicio DTE...',
            verifying_health: 'Verificando salud de servicios y base de datos...',
        };
        reason = stageLabels[deployState.stage] || 'Actualización del servidor en progreso, espera unos segundos...';
    } else if (!checks.mysql.ok) {
        reason = 'Esperando a que MySQL termine de iniciar o reconectar...';
    } else if (!dteReady) {
        reason = 'Esperando a que el microservicio DTE API esté disponible...';
    } else if (!checks.extraApis.ok) {
        reason = 'Esperando a que las APIs auxiliares terminen de reiniciar...';
    } else if (!checks.frontend.ok) {
        reason = 'Esperando a que finalice la compilación del frontend...';
    }

    return {
        ready,
        deployInProgress: deployState.deployInProgress,
        deployStage: deployState.stage,
        reason,
        version: published.version,
        commit: published.commit,
        softCommit: published.softCommit || null,
        softVersion: published.softVersion || null,
        softCommits: Array.isArray(published.softCommits) ? published.softCommits : [],
        silent: Boolean(published.silent),
        summary: published.summary,
        notes: published.notes,
        publishedAt: published.publishedAt,
        checks,
    };
}

function enrichVersionPayload(payload = {}) {
    const published = getPublishedReleaseInfo();
    const base = typeof payload === 'object' && payload !== null ? payload : { version: payload, commit: payload };
    return {
        version: base.version || published.version,
        commit: base.commit || published.commit,
        softCommit: base.softCommit !== undefined ? base.softCommit : (published.softCommit || null),
        softVersion: base.softVersion !== undefined ? base.softVersion : (published.softVersion || null),
        softCommits: Array.isArray(base.softCommits) ? base.softCommits : (Array.isArray(published.softCommits) ? published.softCommits : []),
        silent: base.silent !== undefined ? Boolean(base.silent) : Boolean(published.silent),
        summary: base.summary || published.summary,
        notes: Array.isArray(base.notes) && base.notes.length > 0 ? base.notes : published.notes,
        publishedAt: base.publishedAt || published.publishedAt,
        ready: base.ready !== undefined ? Boolean(base.ready) : published.ready,
        deployInProgress: published.deployInProgress,
    };
}

module.exports = {
    formatSemanticVersion,
    collectRecentReleaseNotes,
    getDeployState,
    getPublishedReleaseInfo,
    checkUpdateReadiness,
    enrichVersionPayload,
    DEPLOY_STATE_PATH,
    RELEASE_MANIFEST_PATH,
    CLIENT_VERSION_PATH,
};
