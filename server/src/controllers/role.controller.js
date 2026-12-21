const pool = require('../config/db');
const { invalidateTenantAccessCache } = require('../middlewares/tenant');

const VALID_DASHBOARDS = ['general', 'pista', 'tienda', 'andelsa', 'server', 'energy'];
const VALID_UPDATE_POLICIES = ['prompt', 'auto', 'manual'];

const normalizeUpdatePolicy = (val) => {
    const normalized = String(val || 'prompt').trim().toLowerCase();
    return VALID_UPDATE_POLICIES.includes(normalized) ? normalized : 'prompt';
};

let ensuredRoleUpdatePolicy = false;
const ensureRoleUpdatePolicyColumn = async () => {
    if (ensuredRoleUpdatePolicy) return;
    const [rows] = await pool.query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = 'update_policy'`
    );
    if (rows.length === 0) {
        await pool.query(
            `ALTER TABLE roles ADD COLUMN update_policy VARCHAR(20) NOT NULL DEFAULT 'prompt' AFTER default_dashboard`
        );
    }
    await pool.query(`
        CREATE TABLE IF NOT EXISTS company_role_update_policies (
            company_id INT NOT NULL,
            role_id INT NOT NULL,
            update_policy VARCHAR(20) NOT NULL DEFAULT 'prompt',
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (company_id, role_id),
            KEY idx_crup_role_id (role_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    ensuredRoleUpdatePolicy = true;
};

const isSuperAdmin = (req) => req.user?.role === 'SuperAdmin';

const getRoles = async (req, res) => {
    try {
        await ensureRoleUpdatePolicyColumn();
        const [rows] = await pool.query('SELECT * FROM roles');
        res.json(rows);
    } catch (error) {
        res.status(500).json({ message: 'Error al obtener roles' });
    }
};

const createRole = async (req, res) => {
    const { name, permissions, default_dashboard, update_policy } = req.body;
    try {
        await ensureRoleUpdatePolicyColumn();
        if (String(name || '').trim().toLowerCase() === 'superadmin') {
            return res.status(403).json({ message: 'No se permite crear un rol con el nombre reservado SuperAdmin' });
        }

        const perms = typeof permissions === 'string' ? JSON.parse(permissions) : permissions;
        if (!Array.isArray(perms)) {
            return res.status(400).json({ message: 'El formato de permisos no es válido' });
        }
        if (new Set(perms).size !== perms.length) {
            return res.status(400).json({ message: 'No se permiten IDs de permiso duplicados' });
        }
        if (!isSuperAdmin(req) && perms.includes('manage_server_terminal')) {
            return res.status(403).json({ message: 'Solo un SuperAdmin puede otorgar permisos de terminal del servidor' });
        }

        const dash = VALID_DASHBOARDS.includes(default_dashboard) ? default_dashboard : 'general';
        const policy = normalizeUpdatePolicy(update_policy);

        const [result] = await pool.query(
            'INSERT INTO roles (name, permissions, default_dashboard, update_policy) VALUES (?, ?, ?, ?)',
            [name, JSON.stringify(perms), dash, policy]
        );
        res.status(201).json({
            id: result.insertId,
            name,
            permissions: perms,
            default_dashboard: dash,
            update_policy: policy
        });
    } catch (error) {
        res.status(500).json({ message: 'Error al crear rol' });
    }
};

const updateRole = async (req, res) => {
    const { id } = req.params;
    const { name, permissions, default_dashboard, update_policy } = req.body;
    try {
        await ensureRoleUpdatePolicyColumn();
        const [existing] = await pool.query('SELECT id, name, update_policy FROM roles WHERE id = ?', [id]);
        if (existing.length === 0) {
            return res.status(404).json({ message: 'Rol no encontrado' });
        }

        const existingIsSuperAdmin = Number(id) === 1 || String(existing[0].name || '').trim().toLowerCase() === 'superadmin';
        if (existingIsSuperAdmin && !isSuperAdmin(req)) {
            return res.status(403).json({ message: 'Solo un SuperAdmin puede modificar el rol SuperAdmin' });
        }

        if (String(name || '').trim().toLowerCase() === 'superadmin' && !existingIsSuperAdmin) {
            return res.status(403).json({ message: 'No se permite asignar el nombre reservado SuperAdmin a otro rol' });
        }

        const perms = typeof permissions === 'string' ? JSON.parse(permissions) : permissions;
        if (!Array.isArray(perms)) {
            return res.status(400).json({ message: 'El formato de permisos no es válido' });
        }
        if (new Set(perms).size !== perms.length) {
            return res.status(400).json({ message: 'No se permiten IDs de permiso duplicados' });
        }
        if (!isSuperAdmin(req) && perms.includes('manage_server_terminal')) {
            return res.status(403).json({ message: 'Solo un SuperAdmin puede otorgar permisos de terminal del servidor' });
        }

        const dash = VALID_DASHBOARDS.includes(default_dashboard) ? default_dashboard : 'general';
        const policy = update_policy !== undefined
            ? normalizeUpdatePolicy(update_policy)
            : normalizeUpdatePolicy(existing[0].update_policy);

        await pool.query(
            'UPDATE roles SET name = ?, permissions = ?, default_dashboard = ?, update_policy = ? WHERE id = ?',
            [name, JSON.stringify(perms), dash, policy, id]
        );
        invalidateTenantAccessCache();
        res.json({ message: 'Rol actualizado', update_policy: policy });
    } catch (error) {
        res.status(500).json({ message: 'Error al actualizar rol' });
    }
};

const deleteRole = async (req, res) => {
    const { id } = req.params;
    try {
        const [existing] = await pool.query('SELECT id, name FROM roles WHERE id = ?', [id]);
        if (
            Number(id) === 1 ||
            (existing.length > 0 && String(existing[0].name || '').trim().toLowerCase() === 'superadmin')
        ) {
            return res.status(403).json({ message: 'El rol SuperAdmin del sistema no puede ser eliminado' });
        }

        await pool.query(
            'DELETE FROM roles WHERE id = ?',
            [id]
        );
        invalidateTenantAccessCache();
        res.json({ message: 'Rol eliminado' });
    } catch (error) {
        res.status(500).json({ message: 'Error al eliminar rol' });
    }
};

module.exports = { getRoles, createRole, updateRole, deleteRole, ensureRoleUpdatePolicyColumn, ensureUpdatePolicySchema: ensureRoleUpdatePolicyColumn };

