const http = require('http');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const PORT = process.env.WEBHOOK_PORT || 7777;
const SECRET = process.env.WEBHOOK_SECRET || process.env.RESTART_KEY || '';
const BRANCH = process.env.AUTO_UPDATE_BRANCH || 'main';
const PROJECT_DIR = __dirname;
const RELEASE_GATE_PATH = path.join(PROJECT_DIR, 'scripts', 'release-gate.js');

function getPathVar() {
  return process.env.PATH || process.env.Path || '';
}

function getEnv() {
  const fnmPaths = [];
  const candidates = [
    process.env.LOCALAPPDATA,
    process.env.USERPROFILE,
  ].filter(Boolean);
  for (const base of candidates) {
    const p = path.join(base, 'fnm');
    if (fs.existsSync(path.join(p, 'fnm.exe'))) {
      fnmPaths.push(p);
      break;
    }
  }
  const userDir = process.env.LOCALAPPDATA || process.env.USERPROFILE || '';
  const versionDir = path.join(userDir, 'fnm', 'node-versions', 'v20.18.0', 'installation');
  if (fs.existsSync(path.join(versionDir, 'node.exe'))) {
    fnmPaths.push(versionDir);
    fnmPaths.push(path.join(versionDir, 'node_modules', '.bin'));
  }

  const env = { ...process.env };
  let currentPath = getPathVar();
  for (const p of fnmPaths) {
    if (!currentPath.includes(p)) {
      currentPath = `${p};${currentPath}`;
    }
  }
  env.PATH = currentPath;
  env.Path = currentPath;
  return env;
}

function run(cmd, cwd = PROJECT_DIR, customEnv = null) {
  console.log(`[webhook] Exec: ${cmd}`);
  try {
    const out = execSync(cmd, { cwd, timeout: 180000, encoding: 'utf8', env: customEnv || getEnv() });
    if (out) console.log(out);
    return out;
  } catch (err) {
    if (err.stderr) console.error(`[webhook] stderr: ${err.stderr}`);
    console.error(`[webhook] Error: ${err.message}`);
    throw err;
  }
}

function runReleaseGate(args) {
  if (!fs.existsSync(RELEASE_GATE_PATH)) return;
  try {
    const out = execFileSync(process.execPath, [RELEASE_GATE_PATH, ...args], {
      cwd: PROJECT_DIR,
      timeout: 90000,
      encoding: 'utf8',
      env: getEnv(),
    });
    if (out) console.log(out.trim());
  } catch (err) {
    console.error(`[webhook] release-gate (${args[0]}) error: ${err.message}`);
    throw err;
  }
}

function formatSemanticVersion(commitCount) {
  const count = parseInt(commitCount, 10);
  if (!Number.isNaN(count) && count >= 1000) {
    return `v2.08.${String(count - 999).padStart(2, '0')}`;
  }
  return `v2.07.${String(count || 0).padStart(2, '0')}`;
}

function canReuseClientDist(clientDir, targetCommit, env) {
  const indexPath = path.join(clientDir, 'dist', 'index.html');
  const versionPath = path.join(clientDir, 'dist', 'version.json');
  if (!targetCommit || !fs.existsSync(indexPath) || !fs.existsSync(versionPath)) {
    return { reuse: false };
  }
  try {
    const versionJson = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    const distCommit = String(versionJson?.commit || '').trim();
    if (!distCommit || distCommit === 'unknown') {
      return { reuse: false };
    }
    execSync(`git cat-file -e ${distCommit}^{commit}`, { cwd: PROJECT_DIR, stdio: 'ignore', env });
    const clientDiff = execSync(`git diff --name-only ${distCommit} ${targetCommit} -- client/`, {
      cwd: PROJECT_DIR,
      encoding: 'utf8',
      env,
    }).trim();
    if (clientDiff) {
      return { reuse: false };
    }
    return { reuse: true, distCommit, versionJson };
  } catch {
    return { reuse: false };
  }
}

function pnpmInstall(dir, prodOnly = false) {
  const cmd = prodOnly ? 'pnpm install --prod --prefer-offline' : 'pnpm install --prefer-offline';
  run(cmd, dir);
}

function deploy(force = false, releaseNote = '') {
  console.log('[webhook] Starting safe auto-deploy...');
  let prevCommit = '';
  try {
    prevCommit = execSync('git rev-parse --short HEAD', { cwd: PROJECT_DIR, encoding: 'utf8', env: getEnv() }).trim();
  } catch {
    prevCommit = '';
  }

  try {
    run('git fetch origin');
    const status = run('git status -b');

    if (!(force || (status.includes(`origin/${BRANCH}`) && !status.includes('up to date')))) {
      console.log(`[webhook] No changes on ${BRANCH}.`);
      return;
    }

    let targetCommit = '';
    try {
      targetCommit = execSync(`git rev-parse --short origin/${BRANCH}`, { cwd: PROJECT_DIR, encoding: 'utf8', env: getEnv() }).trim();
    } catch {
      targetCommit = '';
    }

    const startArgs = ['start', '--prev', prevCommit, '--target', targetCommit];
    if (releaseNote) {
      startArgs.push('--note', releaseNote);
    }
    runReleaseGate(startArgs);

    run('git checkout -- .');
    run(`git reset --hard origin/${BRANCH}`);

    let changedFiles = '';
    if (prevCommit && targetCommit && prevCommit !== targetCommit) {
      try {
        changedFiles = execSync(`git diff --name-only ${prevCommit} ${targetCommit}`, {
          cwd: PROJECT_DIR,
          encoding: 'utf8',
          env: getEnv(),
        });
      } catch {
        changedFiles = '';
      }
    }

    runReleaseGate(['stage', 'installing']);
    console.log('[webhook] Installing server & dte-api dependencies...');
    pnpmInstall(path.join(PROJECT_DIR, 'server'), true);
    pnpmInstall(path.join(PROJECT_DIR, 'dte-api'), true);

    runReleaseGate(['stage', 'migrating_db']);
    runReleaseGate(['wait-mysql', '--timeout', '45']);

    const dbDir = path.join(PROJECT_DIR, 'database');
    const changedMigrations = changedFiles
      .split(/\r?\n/)
      .map(f => f.trim())
      .filter(f => /^database\/run_migration_.*\.js$/.test(f))
      .map(f => path.basename(f));

    for (const mig of changedMigrations) {
      const fullPath = path.join(dbDir, mig);
      if (fs.existsSync(fullPath)) {
        try {
          run(`node "${fullPath}"`, dbDir);
        } catch (migErr) {
          console.warn(`[webhook] Migration warning (${mig}): ${migErr.message}`);
        }
      }
    }
    for (const requiredMig of ['run_migration_v642_role_update_policy.js', 'run_migration_v643_company_role_update_policies.js']) {
      if (!changedMigrations.includes(requiredMig) && fs.existsSync(path.join(dbDir, requiredMig))) {
        try {
          run(`node "${path.join(dbDir, requiredMig)}"`, dbDir);
        } catch (migErr) {
          console.warn(`[webhook] Migration warning (${requiredMig}): ${migErr.message}`);
        }
      }
    }
    runReleaseGate(['wait-mysql', '--timeout', '30']);

    runReleaseGate(['stage', 'building_client']);
    const envWithoutProd = { ...getEnv() };
    delete envWithoutProd.NODE_ENV;
    const clientDir = path.join(PROJECT_DIR, 'client');
    const distStaging = path.join(clientDir, 'dist-staging');
    const distLive = path.join(clientDir, 'dist');
    const distOld = path.join(clientDir, 'dist-old');

    const reuseInfo = canReuseClientDist(clientDir, targetCommit, getEnv());
    if (reuseInfo.reuse) {
      console.log(`[webhook] No changes in client/ since ${reuseInfo.distCommit}; reusing client/dist and updating version.json.`);
      let semanticVersion = reuseInfo.versionJson?.version || 'v2.08.00';
      try {
        const count = execSync('git rev-list --count HEAD', { cwd: PROJECT_DIR, encoding: 'utf8', env: getEnv() }).trim();
        semanticVersion = formatSemanticVersion(count);
      } catch {
        // Keep existing version string if git rev-list fails
      }
      const versionPath = path.join(distLive, 'version.json');
      const tmpVersionPath = `${versionPath}.tmp`;
      const updatedVersion = {
        commit: targetCommit,
        version: semanticVersion,
        builtAt: reuseInfo.versionJson?.builtAt || new Date().toISOString(),
        reusedFrom: reuseInfo.distCommit,
      };
      fs.writeFileSync(tmpVersionPath, JSON.stringify(updatedVersion, null, 2) + '\n', 'utf8');
      fs.renameSync(tmpVersionPath, versionPath);
    } else {
      console.log('[webhook] Installing & building client into dist-staging...');
      execSync('pnpm install --prefer-offline', {
        cwd: clientDir,
        timeout: 300000,
        encoding: 'utf8',
        env: envWithoutProd,
      });

      const VITE_API_URL = process.env.VITE_API_URL || '';
      const buildEnv = {
        ...envWithoutProd,
        VITE_API_URL,
        NODE_OPTIONS: envWithoutProd.NODE_OPTIONS || '--max-old-space-size=2048',
      };

      fs.rmSync(distStaging, { recursive: true, force: true });
      fs.rmSync(distOld, { recursive: true, force: true });

      console.log(`[webhook] Building client with VITE_API_URL=${VITE_API_URL || '(same origin)'}...`);
      execSync('pnpm exec vite build --outDir dist-staging', {
        cwd: clientDir,
        timeout: 420000,
        encoding: 'utf8',
        env: buildEnv,
      });

      if (!fs.existsSync(path.join(distStaging, 'index.html')) || !fs.existsSync(path.join(distStaging, 'version.json'))) {
        throw new Error('Build incompleto en client/dist-staging');
      }

      if (fs.existsSync(distLive)) {
        fs.renameSync(distLive, distOld);
      }
      fs.renameSync(distStaging, distLive);
      fs.rmSync(distOld, { recursive: true, force: true });
    }

    runReleaseGate(['stage', 'restarting_apis']);
    console.log('[webhook] Restarting PM2 processes...');
    for (const target of ['sipewebgas-dte', 'dte-api', 'sipewebgas-server', 'server']) {
      try {
        run(`npx pm2 restart ${target}`);
      } catch {
        // Ignorar nombres de PM2 que no apliquen en este host
      }
    }

    const extraApps = String(process.env.SIPE_EXTRA_PM2_APPS || '').split(/[\s,]+/).filter(Boolean);
    for (const extra of extraApps) {
      try {
        run(`npx pm2 restart ${extra}`);
      } catch {
        // Ignore
      }
    }

    const publishArgs = ['publish', '--prev', prevCommit, '--timeout', '60'];
    if (releaseNote) {
      publishArgs.push('--note', releaseNote);
    }
    runReleaseGate(publishArgs);
    console.log('[webhook] Safe deploy complete.');
  } catch (err) {
    try {
      runReleaseGate(['fail', '--reason', String(err.message || 'Error en despliegue').slice(0, 220)]);
    } catch {
      // Ignore
    }
    throw err;
  }
}

function verifyGitHubSignature(payload, signature) {
  if (!SECRET || !signature || typeof signature !== 'string') return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(payload).digest('hex');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function isLoopbackRequest(req) {
  const rawIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return rawIp === '127.0.0.1' || rawIp === '::1';
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/webhook') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const sig = req.headers['x-hub-signature-256'] || '';
      if (!verifyGitHubSignature(body, sig)) {
        res.writeHead(403);
        return res.end('Invalid signature');
      }

      let event;
      try {
        event = JSON.parse(body);
      } catch {
        res.writeHead(400);
        return res.end('Invalid JSON');
      }

      const ref = event.ref || '';
      if (ref === `refs/heads/${BRANCH}`) {
        res.writeHead(202, { 'Content-Type': 'text/plain' });
        res.end('Deploy started\n');
        try {
          deploy();
        } catch (e) {
          console.error('[webhook] Deploy failed:', e.message);
        }
      } else {
        console.log(`[webhook] Ignored push to ${ref}`);
        res.writeHead(200);
        res.end(`Ignored (not ${BRANCH})`);
      }
    });
  } else if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      branch: BRANCH,
      port: PORT,
      uptime_seconds: Math.floor(process.uptime()),
    }));
  } else if (req.method === 'POST' && req.url === '/deploy') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const sig = req.headers['x-hub-signature-256'] || '';
      const deploySecret = req.headers['x-deploy-secret'] || '';
      const hasValidSecret = Boolean(SECRET && deploySecret && deploySecret === SECRET);
      if (!isLoopbackRequest(req) && !hasValidSecret && !verifyGitHubSignature(body, sig)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, message: 'Unauthorized' }));
      }
      let parsedBody = {};
      try {
        parsedBody = body ? JSON.parse(body) : {};
      } catch {
        parsedBody = {};
      }
      const releaseNote = typeof parsedBody.release_note === 'string' ? parsedBody.release_note.trim() : '';

      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, message: 'Despliegue seguro iniciado en segundo plano' }));
      setImmediate(() => {
        try {
          deploy(true, releaseNote);
        } catch (e) {
          console.error('[webhook] Manual deploy failed:', e.message);
        }
      });
    });
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[webhook] Listening on port ${PORT}`);
  console.log(`[webhook] Auto-deploy branch: ${BRANCH}`);
});
