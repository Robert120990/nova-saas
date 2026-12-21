#!/usr/bin/env bash
# ==============================================================================
# SIPEWEBgas Automatic Deployment Script (triggered via GitHub Webhook)
# ==============================================================================

set -euo pipefail

APP_DIR="/home/rsboosted/SIPEWEBgas"
LOG_FILE="$APP_DIR/deploy.log"
LOCK_FILE="/tmp/sipewebgas_deploy.lock"

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/rsboosted/.local/bin:/home/rsboosted/.local/share/pnpm"
export HOME="/home/rsboosted"
export NODE_PATH="$APP_DIR/server/node_modules"

exec 200>"$LOCK_FILE"
if ! flock -n 200; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [ALERTA] Despliegue en curso. Solicitud omitida para evitar colisiones." >> "$LOG_FILE"
    exit 0
fi

cd "$APP_DIR"
PREV_COMMIT=$(git rev-parse --short HEAD 2>/dev/null || echo "")

on_deploy_error() {
    local exit_code=$?
    local line_no=${1:-0}
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [ERROR] Despliegue abortado (código $exit_code en línea $line_no)." >> "$LOG_FILE"
    if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
        node "$APP_DIR/scripts/release-gate.js" fail --reason "Error en línea $line_no (código $exit_code)" >> "$LOG_FILE" 2>&1 || true
    fi
    rm -rf "$APP_DIR/client/dist-staging" "$APP_DIR/client/dist-old" 2>/dev/null || true
    exit "$exit_code"
}
trap 'on_deploy_error $LINENO' ERR

echo "==========================================================" >> "$LOG_FILE"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] [INICIO] Recibido webhook de GitHub. Iniciando despliegue seguro de SIPEWEBgas..." >> "$LOG_FILE"
echo "==========================================================" >> "$LOG_FILE"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] [PULL] Actualizando repositorio git desde origin main..." >> "$LOG_FILE"
git fetch origin main >> "$LOG_FILE" 2>&1
TARGET_COMMIT=$(git rev-parse --short origin/main 2>/dev/null || echo "")

RELEASE_GATE_STARTED=0
if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" start --prev "$PREV_COMMIT" --target "$TARGET_COMMIT" >> "$LOG_FILE" 2>&1 && RELEASE_GATE_STARTED=1 || true
fi

git checkout -- . >> "$LOG_FILE" 2>&1 || true
git reset --hard origin/main >> "$LOG_FILE" 2>&1

if [ "$RELEASE_GATE_STARTED" -eq 0 ] && [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" start --prev "$PREV_COMMIT" --target "$TARGET_COMMIT" >> "$LOG_FILE" 2>&1 || true
fi

CHANGED_FILES=""
if [ -n "$PREV_COMMIT" ] && [ -n "$TARGET_COMMIT" ] && [ "$PREV_COMMIT" != "$TARGET_COMMIT" ]; then
    CHANGED_FILES=$(git diff --name-only "$PREV_COMMIT" "$TARGET_COMMIT" 2>/dev/null || echo "")
fi

if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" stage installing >> "$LOG_FILE" 2>&1 || true
fi
echo "[$(date '+%Y-%m-%d %H:%M:%S')] [DEPS] Actualizando dependencias backend..." >> "$LOG_FILE"
cd "$APP_DIR/server" && npm install --omit=dev --prefer-offline >> "$LOG_FILE" 2>&1 || true
cd "$APP_DIR/dte-api" && npm install --omit=dev --prefer-offline >> "$LOG_FILE" 2>&1 || true

cd "$APP_DIR"
if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" stage migrating_db >> "$LOG_FILE" 2>&1 || true
    node "$APP_DIR/scripts/release-gate.js" wait-mysql --timeout 45 >> "$LOG_FILE" 2>&1
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] [DB] Ejecutando migraciones de base de datos..." >> "$LOG_FILE"
cd "$APP_DIR/database"
RAN_MIGRATIONS=""
if [ -n "$CHANGED_FILES" ]; then
    for rel_mig in $(echo "$CHANGED_FILES" | grep -E '^database/run_migration_.*\.js$' || true); do
        mig_base=$(basename "$rel_mig")
        if [ -f "$APP_DIR/database/$mig_base" ]; then
            echo "[$(date '+%Y-%m-%d %H:%M:%S')] [DB] Ejecutando $mig_base..." >> "$LOG_FILE"
            node "$APP_DIR/database/$mig_base" >> "$LOG_FILE" 2>&1 || true
            RAN_MIGRATIONS="$RAN_MIGRATIONS $mig_base"
        fi
    done
fi
for required_mig in run_migration_v642_role_update_policy.js run_migration_v643_company_role_update_policies.js; do
    if [ -f "$APP_DIR/database/$required_mig" ] && ! echo "$RAN_MIGRATIONS" | grep -q "$required_mig"; then
        node "$APP_DIR/database/$required_mig" >> "$LOG_FILE" 2>&1 || true
    fi
done

cd "$APP_DIR"
if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" wait-mysql --timeout 30 >> "$LOG_FILE" 2>&1
fi

if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" stage building_client >> "$LOG_FILE" 2>&1 || true
fi
REUSE_CLIENT_DIST=0
if [ -n "$TARGET_COMMIT" ] && [ -f "$APP_DIR/client/dist/index.html" ] && [ -f "$APP_DIR/client/dist/version.json" ]; then
    DIST_COMMIT=$(node -e "try{const v=require('$APP_DIR/client/dist/version.json');console.log(v.commit||'');}catch{console.log('');}" 2>/dev/null || echo "")
    if [ -n "$DIST_COMMIT" ] && [ "$DIST_COMMIT" != "unknown" ] && git -C "$APP_DIR" cat-file -e "${DIST_COMMIT}^{commit}" 2>/dev/null; then
        CLIENT_DIFF=$(git -C "$APP_DIR" diff --name-only "$DIST_COMMIT" "$TARGET_COMMIT" -- client/ 2>/dev/null || echo "__DIFF_ERR__")
        if [ -z "$CLIENT_DIFF" ]; then
            REUSE_CLIENT_DIST=1
        fi
    fi
fi

if [ "$REUSE_CLIENT_DIST" -eq 1 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [BUILD] Sin cambios en client/ desde $DIST_COMMIT; reutilizando client/dist y actualizando version.json..." >> "$LOG_FILE"
    COMMIT_COUNT=$(git -C "$APP_DIR" rev-list --count HEAD 2>/dev/null || echo "0")
    node -e "
const fs = require('fs');
const vp = '$APP_DIR/client/dist/version.json';
let prev = {};
try { prev = JSON.parse(fs.readFileSync(vp, 'utf8')); } catch {}
const count = parseInt('$COMMIT_COUNT', 10);
const version = (!Number.isNaN(count) && count >= 1000) ? 'v2.08.' + String(count - 999).padStart(2, '0') : 'v2.07.' + String(count || 0).padStart(2, '0');
const next = { commit: '$TARGET_COMMIT', version, builtAt: prev.builtAt || new Date().toISOString(), reusedFrom: '$DIST_COMMIT' };
fs.writeFileSync(vp + '.tmp', JSON.stringify(next, null, 2) + '\n', 'utf8');
fs.renameSync(vp + '.tmp', vp);
" >> "$LOG_FILE" 2>&1
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [BUILD] Compilando frontend cliente Vite en dist-staging..." >> "$LOG_FILE"
    cd "$APP_DIR/client"
    npm install --prefer-offline >> "$LOG_FILE" 2>&1 || true
    rm -rf dist-staging dist-old
    export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"
    npx vite build --outDir dist-staging >> "$LOG_FILE" 2>&1

    if [ ! -f "$APP_DIR/client/dist-staging/index.html" ] || [ ! -f "$APP_DIR/client/dist-staging/version.json" ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] [ERROR] Compilación incompleta en dist-staging." >> "$LOG_FILE"
        exit 1
    fi

    if [ -d "$APP_DIR/client/dist" ]; then
        mv "$APP_DIR/client/dist" "$APP_DIR/client/dist-old"
    fi
    mv "$APP_DIR/client/dist-staging" "$APP_DIR/client/dist"
    rm -rf "$APP_DIR/client/dist-old"
fi

cd "$APP_DIR"
if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" stage restarting_apis >> "$LOG_FILE" 2>&1 || true
fi
echo "[$(date '+%Y-%m-%d %H:%M:%S')] [PM2] Reiniciando servicios..." >> "$LOG_FILE"
pm2 restart sipewebgas-dte >> "$LOG_FILE" 2>&1 || pm2 restart dte-api >> "$LOG_FILE" 2>&1 || true
pm2 restart sipewebgas-server >> "$LOG_FILE" 2>&1 || pm2 restart server >> "$LOG_FILE" 2>&1 || pm2 restart nova-saas-api >> "$LOG_FILE" 2>&1 || true

if [ -n "${SIPE_EXTRA_PM2_APPS:-}" ]; then
    for extra_app in $SIPE_EXTRA_PM2_APPS; do
        pm2 restart "$extra_app" >> "$LOG_FILE" 2>&1 || true
    done
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] [GATE] Verificando salud de MySQL, Backend, DTE API y Frontend..." >> "$LOG_FILE"
if [ -f "$APP_DIR/scripts/release-gate.js" ]; then
    node "$APP_DIR/scripts/release-gate.js" publish --prev "$PREV_COMMIT" --timeout 60 >> "$LOG_FILE" 2>&1
fi

CURRENT_COMMIT=$(git rev-parse --short HEAD)
echo "[$(date '+%Y-%m-%d %H:%M:%S')] [EXITO] Despliegue verificado y publicado! Version activa: $CURRENT_COMMIT" >> "$LOG_FILE"
echo "==========================================================" >> "$LOG_FILE"
