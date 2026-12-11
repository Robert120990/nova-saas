const pool = require('../config/db');
const { ensureRoleUpdatePolicyColumn } = require('./role.controller');

const VALID_UPDATE_POLICIES = new Set(['auto', 'prompt', 'manual']);

async function fetchCompanyUpdatePolicies(companyId) {
    await ensureRoleUpdatePolicyColumn();
    const [rows] = await pool.query(
        `SELECT r.id AS role_id,
                r.name AS role_name,
                r.default_dashboard,
                COALESCE(r.update_policy, 'prompt') AS global_policy,
                crup.update_policy AS company_policy,
                COALESCE(crup.update_policy, r.update_policy, 'prompt') AS effective_policy,
                COUNT(DISTINCT CASE WHEN ue.has_access = 1 AND ue.empresa_id = ? THEN ue.usuario_id END) AS users_count
         FROM roles r
         LEFT JOIN company_role_update_policies crup
           ON crup.role_id = r.id AND crup.company_id = ?
         LEFT JOIN usuario_empresa ue
           ON ue.role_id = r.id AND ue.empresa_id = ? AND ue.has_access = 1
         GROUP BY r.id, r.name, r.default_dashboard, r.update_policy, crup.update_policy
         ORDER BY r.id ASC`,
        [companyId, companyId, companyId]
    );
    return rows.map((row) => ({
        role_id: row.role_id,
        role_name: row.role_name,
        default_dashboard: row.default_dashboard || 'general',
        global_policy: VALID_UPDATE_POLICIES.has(row.global_policy) ? row.global_policy : 'prompt',
        company_policy: VALID_UPDATE_POLICIES.has(row.company_policy) ? row.company_policy : null,
        effective_policy: VALID_UPDATE_POLICIES.has(row.effective_policy) ? row.effective_policy : 'prompt',
        users_count: Number(row.users_count || 0),
    }));
}

const getCompanyUpdatePolicies = async (req, res) => {
    try {
        const companyId = Number(req.company_id);
        if (!companyId) {
            return res.status(400).json({ message: 'Contexto de empresa inválido' });
        }
        const roles = await fetchCompanyUpdatePolicies(companyId);
        res.json({ company_id: companyId, roles });
    } catch (error) {
        console.error('Error getting company update policies:', error);
        res.status(500).json({ message: 'Error al obtener políticas de actualización por empresa' });
    }
};

const saveCompanyUpdatePolicies = async (req, res) => {
    const companyId = Number(req.company_id);
    const { policies } = req.body || {};

    if (!companyId) {
        return res.status(400).json({ message: 'Contexto de empresa inválido' });
    }
    if (!Array.isArray(policies)) {
        return res.status(400).json({ message: 'El formato de políticas debe ser una lista' });
    }

    let conn;
    try {
        await ensureRoleUpdatePolicyColumn();
        conn = await pool.getConnection();
        await conn.beginTransaction();

        for (const item of policies) {
            const roleId = Number(item?.role_id);
            if (!Number.isInteger(roleId) || roleId <= 0) continue;

            const rawPolicy = item?.update_policy ? String(item.update_policy).trim().toLowerCase() : '';
            if (!rawPolicy || rawPolicy === 'inherit') {
                await conn.query(
                    'DELETE FROM company_role_update_policies WHERE company_id = ? AND role_id = ?',
                    [companyId, roleId]
                );
            } else if (VALID_UPDATE_POLICIES.has(rawPolicy)) {
                await conn.query(
                    `INSERT INTO company_role_update_policies (company_id, role_id, update_policy)
                     VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE update_policy = VALUES(update_policy)`,
                    [companyId, roleId, rawPolicy]
                );
            }
        }

        await conn.commit();
        conn.release();
        conn = null;

        const roles = await fetchCompanyUpdatePolicies(companyId);
        res.json({
            message: 'Políticas de actualización por empresa guardadas correctamente',
            company_id: companyId,
            roles
        });
    } catch (error) {
        if (conn) {
            await conn.rollback().catch(() => {});
            conn.release();
        }
        console.error('Error saving company update policies:', error);
        res.status(500).json({ message: 'Error al guardar políticas de actualización por empresa' });
    }
};

const VALID_THEME_PRESETS = new Set(['sipe', 'light', 'dark', 'warm', 'midnight', 'custom']);

function parseThemeCustomJson(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function normalizeSettingsRow(row) {
    if (!row) {
        return {
            system_name: 'SAAS SV',
            logo_url: null,
            theme_preset: 'sipe',
            theme_custom_json: null,
        };
    }
    return {
        ...row,
        theme_preset: VALID_THEME_PRESETS.has(row.theme_preset) ? row.theme_preset : 'sipe',
        theme_custom_json: parseThemeCustomJson(row.theme_custom_json),
    };
}

const getSettings = async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM system_settings WHERE company_id = ?', [req.company_id]);
        res.json(normalizeSettingsRow(rows[0]));
    } catch (error) {
        res.status(500).json({ message: 'Error al obtener configuración' });
    }
};

const updateSettings = async (req, res) => {
    const { system_name, logo_url, theme_preset, theme_custom_json } = req.body || {};
    try {
        const [existingRows] = await pool.query(
            'SELECT system_name, logo_url, theme_preset, theme_custom_json FROM system_settings WHERE company_id = ? LIMIT 1',
            [req.company_id]
        );
        const existing = existingRows[0] || {};

        const nextSystemName = system_name !== undefined ? system_name : (existing.system_name || 'SAAS SV');
        const nextLogoUrl = logo_url !== undefined ? logo_url : (existing.logo_url ?? null);
        const candidatePreset = theme_preset !== undefined ? String(theme_preset).trim() : (existing.theme_preset || 'sipe');
        const nextThemePreset = VALID_THEME_PRESETS.has(candidatePreset) ? candidatePreset : 'sipe';

        let nextCustomJson = existing.theme_custom_json ?? null;
        if (theme_custom_json !== undefined) {
            nextCustomJson = theme_custom_json === null
                ? null
                : (typeof theme_custom_json === 'string' ? theme_custom_json : JSON.stringify(theme_custom_json));
        } else if (nextCustomJson && typeof nextCustomJson === 'object') {
            nextCustomJson = JSON.stringify(nextCustomJson);
        }

        await pool.query(
            `INSERT INTO system_settings (company_id, system_name, logo_url, theme_preset, theme_custom_json)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                system_name = VALUES(system_name),
                logo_url = VALUES(logo_url),
                theme_preset = VALUES(theme_preset),
                theme_custom_json = VALUES(theme_custom_json)`,
            [req.company_id, nextSystemName, nextLogoUrl, nextThemePreset, nextCustomJson]
        );

        const [updatedRows] = await pool.query('SELECT * FROM system_settings WHERE company_id = ? LIMIT 1', [req.company_id]);
        res.json({
            message: 'Configuración actualizada exitosamente',
            settings: normalizeSettingsRow(updatedRows[0]),
        });
    } catch (error) {
        console.error('Error updating settings:', error);
        res.status(500).json({ message: 'Error al actualizar configuración' });
    }
};

const getPublicSettings = async (req, res) => {
    try {
        // Obtener la configuración del sistema (global o la primera empresa activa)
        const [rows] = await pool.query('SELECT system_name, logo_url, theme_preset, theme_custom_json FROM system_settings LIMIT 1');
        res.json(normalizeSettingsRow(rows[0]));
    } catch (error) {
        res.status(500).json({ message: 'Error al obtener configuración pública' });
    }
};

const fs = require('fs');
const path = require('path');
const os = require('os');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const PM2_DIR = path.join(os.homedir(), '.pm2', 'logs');

const LOG_PATHS = {
    server: [path.join(PM2_DIR, 'server-out.log'), path.join(LOG_DIR, 'server.log')],
    'dte-api': [path.join(PM2_DIR, 'dte-api-out.log'), path.join(__dirname, '..', '..', '..', 'dte-api', 'logs', 'dte-api.log')],
    webhook: [path.join(PM2_DIR, 'webhook-out.log')],
    client: [path.join(LOG_DIR, 'client.log')],
};

const resolveLogPath = (paths) => {
    for (const p of paths) {
        if (fs.existsSync(p)) return p;
    }
    return null;
};

const streamLogs = async (req, res) => {
    const isSuperAdmin = req.user?.role === 'SuperAdmin';
    const perms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
    if (!isSuperAdmin && !perms.includes('manage_server_terminal')) {
        return res.status(403).json({ message: 'No tienes permiso para visualizar los logs del servidor.' });
    }

    const { service } = req.params;

    if (!LOG_PATHS[service]) {
        return res.status(400).json({ message: `Servicio inválido: ${service}` });
    }

    const paths = LOG_PATHS[service];
    let activePath = resolveLogPath(paths);

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    const send = (text) => {
        if (text.trim()) {
            res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
    };

    const readTail = (filePath) => {
        const stat = fs.statSync(filePath);
        const size = Math.min(stat.size, 50 * 1024);
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(size);
        fs.readSync(fd, buf, 0, size, stat.size - size);
        fs.closeSync(fd);
        return buf.toString('utf-8').split('\n');
    };

    const readDelta = (filePath, from) => {
        const stat = fs.statSync(filePath);
        if (stat.size <= from) return [];
        const size = stat.size - from;
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(size);
        fs.readSync(fd, buf, 0, size, from);
        fs.closeSync(fd);
        return buf.toString('utf-8').split('\n');
    };

    if (activePath) {
        try {
            const lines = readTail(activePath).slice(-500);
            lines.forEach(send);
        } catch (e) {}
    }
    res.write(`data: ${JSON.stringify({ type: 'ready' })}\n\n`);

    let currentSize = activePath ? (fs.statSync(activePath).size) : 0;

    const interval = setInterval(() => {
        try {
            const filePath = resolveLogPath(paths);
            if (!filePath) return;

            if (filePath !== activePath) {
                activePath = filePath;
                currentSize = 0;
            }

            const stat = fs.statSync(filePath);
            if (stat.size < currentSize) currentSize = 0;

            if (stat.size > currentSize) {
                const lines = readDelta(filePath, currentSize);
                lines.forEach(send);
                currentSize = stat.size;
            }
        } catch (e) {}
    }, 1000);

    req.on('close', () => {
        clearInterval(interval);
    });
};

module.exports = { getSettings, updateSettings, getPublicSettings, streamLogs, getCompanyUpdatePolicies, saveCompanyUpdatePolicies };
