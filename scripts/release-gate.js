#!/usr/bin/env node
/**
 * Release Gate CLI para despliegues seguros de SIPEWEBgas.
 * Coordina estado de despliegue, espera a MySQL/Backend/DTE API/APIs extras
 * y publica release-manifest.json únicamente cuando todo está operativo.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(REPO_ROOT, 'server');
const DEPLOY_STATE_PATH = path.join(SERVER_DIR, 'deploy-state.json');
const RELEASE_MANIFEST_PATH = path.join(SERVER_DIR, 'release-manifest.json');
const CLIENT_DIST_DIR = path.join(REPO_ROOT, 'client', 'dist');
const CLIENT_INDEX_PATH = path.join(CLIENT_DIST_DIR, 'index.html');
const CLIENT_VERSION_PATH = path.join(CLIENT_DIST_DIR, 'version.json');

// Cargar dotenv desde server/.env si existe
try {
    const dotenv = require(path.join(SERVER_DIR, 'node_modules', 'dotenv'));
    dotenv.config({ path: path.join(SERVER_DIR, '.env') });
} catch {
    // Continuar con variables de entorno del proceso
}

function parseArgs(argv) {
    const positional = [];
    const flags = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith('--')) {
            const key = arg.slice(2);
            const next = argv[i + 1];
            if (next !== undefined && !next.startsWith('--')) {
                flags[key] = next;
                i++;
            } else {
                flags[key] = true;
            }
        } else {
            positional.push(arg);
        }
    }
    return { command: positional[0] || '', positional: positional.slice(1), flags };
}

function writeJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath) {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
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

function parseCommitToNote(msg) {
    const raw = String(msg || '').replace(/\s*\[(soft|silent|no-notify)\]\s*/gi, ' ').trim();
    if (!raw || /^merge\s+/i.test(raw)) return null;
    const match = raw.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/);
    if (!match) {
        return { type: 'Actualización', scope: '', text: raw };
    }
    const prefix = match[1].toLowerCase();
    const scope = (match[2] || '').trim();
    const text = (match[3] || '').trim();
    let type = 'Actualización';
    if (prefix === 'feat') type = 'Nuevo';
    else if (prefix === 'fix') type = 'Corrección';
    else if (['refactor', 'perf', 'style', 'ui', 'chore', 'build', 'ci', 'docs'].includes(prefix)) type = 'Mejora';
    return { type, scope, text };
}

function getCommitSemanticVersion(commitRef) {
    const ref = String(commitRef || '').trim();
    if (!ref || ref === 'unknown') return '';
    try {
        const count = execSync(`git rev-list --count ${ref}`, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        return formatSemanticVersion(count);
    } catch {
        return '';
    }
}

function isSoftRelease(flags = {}) {
    if (flags.soft === true || flags.silent === true) return true;
    try {
        const subject = execSync('git log -1 --format=%s', { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        return /\[(soft|silent|no-notify)\]/i.test(subject);
    } catch {
        return false;
    }
}

function collectNotes(prevCommit = '', limit = 4, customNote = '') {
    const notes = [];
    const trimmedCustom = String(customNote || '').trim();
    let headCommit = 'unknown';
    let version = 'v2.08.02';

    try {
        headCommit = execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
        const count = execSync('git rev-list --count HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
        version = formatSemanticVersion(count);

        const cleanPrev = String(prevCommit || '').trim();
        let rangeArg = `-n ${limit}`;
        if (cleanPrev && cleanPrev !== 'unknown' && cleanPrev !== headCommit) {
            try {
                execSync(`git cat-file -e ${cleanPrev}^{commit}`, { cwd: REPO_ROOT, stdio: 'ignore' });
                rangeArg = `${cleanPrev}..HEAD`;
            } catch {
                rangeArg = `-n ${limit}`;
            }
        }
        const logOut = execSync(`git log ${rangeArg} --no-merges --format=%s`, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
        if (logOut) {
            for (const line of logOut.split('\n').map(l => l.trim()).filter(Boolean)) {
                const parsed = parseCommitToNote(line);
                if (!parsed) continue;
                notes.push(parsed);
                if (notes.length >= limit) break;
            }
        }
    } catch {
        // ignore git fallback errors
    }

    if (trimmedCustom) {
        return {
            commit: headCommit,
            version,
            summary: trimmedCustom,
            notes: [{ type: 'Nuevo', scope: 'Actualización', text: trimmedCustom }, ...notes.slice(0, limit - 1)],
        };
    }

    let summary = 'Mejoras de rendimiento, seguridad y estabilidad del sistema.';
    if (notes.length === 1) {
        summary = notes[0].scope ? `${notes[0].scope}: ${notes[0].text}` : notes[0].text;
    } else if (notes.length > 1) {
        const first = notes[0].scope ? `${notes[0].scope}: ${notes[0].text}` : notes[0].text;
        summary = `${first} (+${notes.length - 1} ${notes.length - 1 === 1 ? 'mejora adicional' : 'mejoras adicionales'})`;
    }

    return { commit: headCommit, version, summary, notes };
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function checkMysql() {
    const mysql = require(path.join(SERVER_DIR, 'node_modules', 'mysql2', 'promise'));
    const conn = await mysql.createConnection({
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'db_sistema_saas',
        connectTimeout: 3000,
    });
    try {
        await conn.query('SELECT 1');
        return true;
    } finally {
        await conn.end().catch(() => {});
    }
}

function resolveDteHealthUrl() {
    const rawBase = String(process.env.DTE_API_URL || '').trim();
    if (rawBase) {
        return `${rawBase.replace(/\/+$/, '')}/health`;
    }
    const dtePort = parseInt(process.env.DTE_PORT || '5000', 10);
    return `http://127.0.0.1:${dtePort}/api/health`;
}

async function pingUrl(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { 'Cache-Control': 'no-cache' } });
        clearTimeout(timer);
        return Boolean(res.ok);
    } catch {
        clearTimeout(timer);
        return false;
    }
}

async function waitForMysql(timeoutSec = 45) {
    const deadline = Date.now() + timeoutSec * 1000;
    let lastErr = '';
    while (Date.now() < deadline) {
        try {
            await checkMysql();
            console.log('[release-gate] MySQL operativo.');
            return true;
        } catch (err) {
            lastErr = err.message;
            console.log(`[release-gate] Esperando MySQL (${lastErr})...`);
            await sleep(2000);
        }
    }
    throw new Error(`MySQL no respondió en ${timeoutSec}s: ${lastErr}`);
}

async function waitForAllServices(timeoutSec = 60) {
    const deadline = Date.now() + timeoutSec * 1000;
    const backendPort = parseInt(process.env.PORT || '4000', 10);
    const dteHealthUrl = resolveDteHealthUrl();
    const extraUrls = String(process.env.EXTRA_API_HEALTH_URLS || '')
        .split(',')
        .map(u => u.trim())
        .filter(Boolean);

    let headCommit = '';
    try {
        headCommit = execSync('git rev-parse --short HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
    } catch {
        headCommit = '';
    }

    let lastFailure = 'Verificación inicial';
    while (Date.now() < deadline) {
        try {
            // 1. MySQL
            let mysqlOk = false;
            try {
                await checkMysql();
                mysqlOk = true;
            } catch (e) {
                lastFailure = `MySQL (${e.message})`;
            }

            // 2. Backend HTTP
            const backendOk = await pingUrl(`http://127.0.0.1:${backendPort}/api/health`);
            if (!backendOk) lastFailure = `Backend :${backendPort}`;

            // 3. DTE API HTTP
            const dteOk = await pingUrl(dteHealthUrl);
            if (!dteOk) lastFailure = `DTE API (${dteHealthUrl})`;

            // 4. Extra APIs
            let extraOk = true;
            for (const url of extraUrls) {
                const ok = await pingUrl(url);
                if (!ok) {
                    extraOk = false;
                    lastFailure = `API extra ${url}`;
                    break;
                }
            }

            // 5. Frontend build & version.json
            const indexOk = fs.existsSync(CLIENT_INDEX_PATH);
            const versionJson = readJsonSafe(CLIENT_VERSION_PATH);
            const commitMatches = !headCommit || !versionJson?.commit || versionJson.commit === headCommit;
            const frontendOk = indexOk && commitMatches;
            if (!frontendOk) {
                lastFailure = !indexOk ? 'Frontend client/dist/index.html ausente' : `version.json (${versionJson?.commit}) != HEAD (${headCommit})`;
            }

            if (mysqlOk && backendOk && dteOk && extraOk && frontendOk) {
                console.log('[release-gate] Todos los servicios verificados (MySQL, Backend, DTE API, Frontend).');
                return {
                    mysql: true,
                    backend: true,
                    dteApi: true,
                    extraApis: extraUrls.length,
                    frontend: true,
                };
            }
        } catch (err) {
            lastFailure = err.message;
        }
        console.log(`[release-gate] Esperando servicios (${lastFailure})...`);
        await sleep(2000);
    }

    throw new Error(`Timeout (${timeoutSec}s) esperando servicios. Último pendiente: ${lastFailure}`);
}

async function main() {
    const { command, positional, flags } = parseArgs(process.argv.slice(2));
    const nowIso = new Date().toISOString();

    if (command === 'start') {
        const state = {
            status: 'deploying',
            stage: 'pulling',
            startedAt: nowIso,
            updatedAt: nowIso,
            prevCommit: flags.prev || '',
            targetCommit: flags.target || '',
            customNote: typeof flags.note === 'string' ? flags.note : '',
            error: null,
        };
        writeJsonAtomic(DEPLOY_STATE_PATH, state);
        console.log(`[release-gate] Despliegue iniciado (${state.prevCommit || '?'} -> ${state.targetCommit || '?'}).`);
        return;
    }

    if (command === 'stage') {
        const nextStage = positional[0] || flags.stage || 'deploying';
        const prev = readJsonSafe(DEPLOY_STATE_PATH) || { status: 'deploying', startedAt: nowIso };
        writeJsonAtomic(DEPLOY_STATE_PATH, {
            ...prev,
            status: 'deploying',
            stage: nextStage,
            updatedAt: nowIso,
        });
        console.log(`[release-gate] Etapa: ${nextStage}`);
        return;
    }

    if (command === 'wait-mysql') {
        const timeout = parseInt(flags.timeout || '45', 10);
        await waitForMysql(timeout);
        return;
    }

    if (command === 'wait-apis') {
        const timeout = parseInt(flags.timeout || '60', 10);
        await waitForAllServices(timeout);
        return;
    }

    if (command === 'publish') {
        const timeout = parseInt(flags.timeout || '60', 10);
        const currentState = readJsonSafe(DEPLOY_STATE_PATH) || {};
        writeJsonAtomic(DEPLOY_STATE_PATH, {
            ...currentState,
            status: 'deploying',
            stage: 'verifying_health',
            updatedAt: nowIso,
        });

        const services = await waitForAllServices(timeout);
        const prevManifest = readJsonSafe(RELEASE_MANIFEST_PATH);
        const soft = isSoftRelease(flags);
        const customNote = (typeof flags.note === 'string' ? flags.note : '') || currentState.customNote || '';
        const prevCommit = flags.prev || currentState.prevCommit || '';
        const baseCommit = (!soft && prevManifest?.status === 'ready' && prevManifest?.commit)
            ? prevManifest.commit
            : prevCommit;
        const info = collectNotes(baseCommit, 4, customNote);
        const anchorCommit = (prevManifest?.status === 'ready' && prevManifest?.commit) ||
            (prevCommit && prevCommit !== 'unknown' ? prevCommit : '');

        if (soft && anchorCommit) {
            const prevSoftCommits = Array.isArray(prevManifest?.softCommits)
                ? prevManifest.softCommits.filter(Boolean)
                : (prevManifest?.softCommit ? [prevManifest.softCommit] : []);
            const softCommits = [
                info.commit,
                ...prevSoftCommits.filter(c => c && c !== info.commit && c !== anchorCommit),
            ].slice(0, 20);
            const anchorVersion = (prevManifest?.status === 'ready' && prevManifest?.version) ||
                getCommitSemanticVersion(anchorCommit) ||
                info.version;

            const manifest = {
                status: 'ready',
                commit: anchorCommit,
                version: anchorVersion,
                summary: (prevManifest?.status === 'ready' && prevManifest?.summary) || info.summary,
                notes: (prevManifest?.status === 'ready' && Array.isArray(prevManifest?.notes))
                    ? prevManifest.notes
                    : info.notes,
                softCommit: info.commit,
                softVersion: info.version,
                softCommits,
                silent: true,
                publishedAt: new Date().toISOString(),
                services,
            };
            writeJsonAtomic(RELEASE_MANIFEST_PATH, manifest);
            writeJsonAtomic(DEPLOY_STATE_PATH, {
                ...currentState,
                status: 'ready',
                stage: 'completed',
                targetCommit: info.commit,
                silent: true,
                updatedAt: new Date().toISOString(),
                completedAt: new Date().toISOString(),
                error: null,
            });
            console.log(`[release-gate] Soft release ${info.version} (#${info.commit}) desplegado en silencio (versión anunciada se mantiene en #${anchorCommit}).`);
            return;
        }

        const manifest = {
            status: 'ready',
            commit: info.commit,
            version: info.version,
            summary: info.summary,
            notes: info.notes,
            softCommit: null,
            softVersion: null,
            softCommits: [],
            silent: false,
            publishedAt: new Date().toISOString(),
            services,
        };
        writeJsonAtomic(RELEASE_MANIFEST_PATH, manifest);
        writeJsonAtomic(DEPLOY_STATE_PATH, {
            ...currentState,
            status: 'ready',
            stage: 'completed',
            targetCommit: info.commit,
            silent: false,
            updatedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            error: null,
        });
        console.log(`[release-gate] Release ${info.version} (#${info.commit}) publicado y verificado.`);
        return;
    }

    if (command === 'fail') {
        const reason = typeof flags.reason === 'string' ? flags.reason : 'Error desconocido durante el despliegue';
        const prev = readJsonSafe(DEPLOY_STATE_PATH) || {};
        writeJsonAtomic(DEPLOY_STATE_PATH, {
            ...prev,
            status: 'failed',
            stage: 'failed',
            updatedAt: nowIso,
            error: reason,
        });
        console.error(`[release-gate] Despliegue marcado como fallido: ${reason}`);
        return;
    }

    console.error('Uso: node scripts/release-gate.js <start|stage|wait-mysql|wait-apis|publish|fail> [flags]');
    process.exit(1);
}

main()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error(`[release-gate] Error fatal: ${err.message}`);
        process.exit(1);
    });
