const pool = require('../config/db');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const loginRateLimit = require('../services/loginRateLimit.service');
const sessionService = require('../services/session.service');
const { getTerminationMessage } = require('../middlewares/auth');

function parsePermissions(permissions) {
    if (!permissions) return [];
    if (Array.isArray(permissions)) return permissions;
    try {
        const parsed = JSON.parse(permissions);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function parseModules(modules, companyName = '', companyId = null) {
    let list = null;
    if (modules) {
        if (Array.isArray(modules)) list = [...modules];
        else {
            try {
                const parsed = JSON.parse(modules);
                if (Array.isArray(parsed)) list = [...parsed];
            } catch {
                list = null;
            }
        }
    }

    const isAndelsa = companyId === 9 || (typeof companyName === 'string' && companyName.toUpperCase().includes('ANDELSA'));
    if (isAndelsa) {
        if (!list) list = ['sales', 'purchases', 'inventory', 'accounting', 'human_resources'];
        if (!list.includes('egg_industrial')) list.push('egg_industrial');
        if (!list.includes('crm')) list.push('crm');
        if (!list.includes('biometric')) list.push('biometric');
    }

    return list;
}

const login = async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ message: 'Usuario y contraseña son requeridos' });
    }

    const clientRateIp = loginRateLimit.getClientIp(req);
    const normalizedUsername = String(username).trim().toLowerCase();

    try {
        try {
            const blockStatus = await loginRateLimit.checkBlocked(clientRateIp, normalizedUsername);
            if (blockStatus.blocked) {
                return res.status(429).json({
                    message: `Demasiados intentos fallidos. Intente nuevamente en ${blockStatus.minutes} minuto(s).`
                });
            }
        } catch (rlError) {
            console.error('Advertencia en verificación de rate-limit:', rlError.message);
        }

        const [users] = await pool.query(
            'SELECT * FROM users WHERE username = ?', 
            [username]
        );

        if (users.length === 0) {
            await loginRateLimit.recordFailure(clientRateIp, normalizedUsername).catch(() => {});
            return res.status(401).json({ message: 'Credenciales inválidas' });
        }

        const user = users[0];
        
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            await loginRateLimit.recordFailure(clientRateIp, normalizedUsername).catch(() => {});
            return res.status(401).json({ message: 'Credenciales inválidas' });
        }

        await loginRateLimit.recordSuccess(clientRateIp, normalizedUsername).catch(() => {});

        if (user.status !== 'activo') {
            return res.status(403).json({ message: 'Usuario inactivo' });
        }

        // Validar IP permitida (priorizando IP de red verificada sobre cabecera de cliente)
        let allowedIPs = [];
        try {
            allowedIPs = user.allowed_ips ? (typeof user.allowed_ips === 'string' ? JSON.parse(user.allowed_ips) : user.allowed_ips) : [];
        } catch {
            allowedIPs = [];
        }
        if (allowedIPs.length > 0) {
            const networkRaw = (req.headers['x-forwarded-for'] || '').split(',')[0]?.trim() || req.socket?.remoteAddress || req.ip || '';
            const networkIP = networkRaw ? networkRaw.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1') : '';
            const clientIP = loginRateLimit.getClientIp(req);
            if (!allowedIPs.includes(clientIP) && !allowedIPs.includes(networkIP)) {
                return res.status(403).json({ message: `Acceso no permitido desde su IP (${clientIP})` });
            }
        }

        // Obtener empresas y roles
        // Un SuperAdmin tiene acceso a TODAS las empresas
        const [roles] = await pool.query(
            'SELECT r.name FROM roles r JOIN usuario_empresa ue ON r.id = ue.role_id WHERE ue.usuario_id = ?',
            [user.id]
        );
        const isSuperAdmin = roles.some(r => r.name === 'SuperAdmin');

        let companies;
        let superAdminPolicy = 'prompt';
        if (isSuperAdmin) {
            const [saRole] = await pool.query(
                "SELECT id, update_policy FROM roles WHERE id = 1 OR name = 'SuperAdmin' LIMIT 1"
            );
            const saRoleId = saRole[0]?.id || 1;
            superAdminPolicy = saRole[0]?.update_policy || 'prompt';
            [companies] = await pool.query(
                `SELECT c.id, c.razon_social, c.nombre_comercial, c.enabled_modules, ? as role_id, 'SuperAdmin' as role_name, '[]' as permissions, 'general' as default_dashboard,
                        COALESCE(crup.update_policy, ?, 'prompt') as update_policy
                 FROM companies c
                 LEFT JOIN company_role_update_policies crup
                   ON crup.company_id = c.id AND crup.role_id = ?`,
                [saRoleId, superAdminPolicy, saRoleId]
            );
        } else {
            [companies] = await pool.query(
                `SELECT c.id, c.razon_social, c.nombre_comercial, c.enabled_modules, ue.role_id, r.name as role_name, r.permissions, r.default_dashboard,
                        COALESCE(crup.update_policy, r.update_policy, 'prompt') as update_policy 
                 FROM usuario_empresa ue 
                 JOIN companies c ON ue.empresa_id = c.id 
                 JOIN roles r ON ue.role_id = r.id 
                 LEFT JOIN company_role_update_policies crup
                   ON crup.company_id = ue.empresa_id AND crup.role_id = ue.role_id
                 WHERE ue.usuario_id = ? AND ue.has_access = 1`,
                [user.id]
            );
        }

        if (companies.length === 0) {
            return res.status(403).json({ message: 'No tiene acceso a ninguna empresa' });
        }

        // Obtener sucursales por empresa
        for (let company of companies) {
            let branches;
            if (isSuperAdmin) {
                [branches] = await pool.query(
                    'SELECT id, nombre FROM branches WHERE company_id = ?',
                    [company.id]
                );
            } else {
                [branches] = await pool.query(
                    `SELECT b.id, b.nombre 
                     FROM usuario_sucursal us 
                     JOIN branches b ON us.sucursal_id = b.id 
                     WHERE us.usuario_id = ? AND b.company_id = ?`,
                    [user.id, company.id]
                );
            }
            company.branches = branches;
        }

        // Si solo tiene una empresa y una sucursal, entramos directo
        const allowConcurrent = Boolean(user.allow_concurrent_sessions);

        if (companies.length === 1 && companies[0].branches.length === 1) {
            const company = companies[0];
            const branch = company.branches[0];

            const sessionResult = await sessionService.createExclusiveSession({
                userId: user.id,
                companyId: company.id,
                branchId: branch.id,
                req,
                allowConcurrent
            });
            const sessionId = sessionResult.sessionId;
            
            const token = jwt.sign(
                { 
                    id: user.id, 
                    username: user.username, 
                    company_id: company.id,
                    branch_id: branch.id,
                    role: company.role_name,
                    session_id: sessionId
                },
                process.env.JWT_SECRET,
                { expiresIn: '8h' }
            );
            const userResponse = {
                id: user.id,
                username: user.username,
                nombre: user.nombre,
                email: user.email,
                role: company.role_name,
                permissions: parsePermissions(company.permissions),
                default_dashboard: company.default_dashboard || 'general',
                update_policy: company.update_policy || 'prompt',
                enabled_modules: parseModules(company.enabled_modules, company.razon_social, company.id),
                enable_workspace_tabs: Boolean(user.enable_workspace_tabs),
                company_id: company.id,
                branch_id: branch.id,
                company_name: company.razon_social,
                branch_name: branch.nombre
            };

            return res.json({
                token,
                user: userResponse,
                previousSessionClosed: sessionResult.previousSessionClosed,
                closedSessionsCount: sessionResult.closedSessionsCount,
                replacedSession: sessionResult.replacedSession
            });
        }

        // Si tiene múltiples, devolvemos un token temporal y la lista (sin cerrar aún la sesión del otro equipo)
        let activeOtherSessions = [];
        if (!allowConcurrent) {
            activeOtherSessions = await sessionService.findActiveOtherSessions(
                user.id,
                sessionService.extractDeviceId(req)
            );
        }

        const tempToken = jwt.sign(
            { id: user.id, isTemp: true },
            process.env.JWT_SECRET,
            { expiresIn: '15m' }
        );

        res.json({
            mustSelectContext: true,
            tempToken,
            companies,
            hasActiveOtherSession: activeOtherSessions.length > 0,
            activeOtherSession: activeOtherSessions[0] || null,
            user: {
                id: user.id,
                username: user.username,
                nombre: user.nombre
            }
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error en el servidor' });
    }
};

const selectContext = async (req, res) => {
    const { company_id, branch_id } = req.body;
    const userId = req.user.id;

    try {
        // 1. Verificar si es SuperAdmin
        const [userRoles] = await pool.query(
            'SELECT r.name FROM roles r JOIN usuario_empresa ue ON r.id = ue.role_id WHERE ue.usuario_id = ?',
            [userId]
        );
        const isSuperAdmin = userRoles.some(r => r.name === 'SuperAdmin');

        let empData;
        let sucData;

        if (!isSuperAdmin) {
            // Verificar acceso a empresa
            const [access] = await pool.query(
                'SELECT * FROM usuario_empresa WHERE usuario_id = ? AND empresa_id = ? AND has_access = 1',
                [userId, company_id]
            );

            if (access.length === 0) {
                return res.status(403).json({ message: 'No tiene acceso a esta empresa' });
            }

            // Verificar acceso a sucursal
            const [branchAccess] = await pool.query(
                'SELECT * FROM usuario_sucursal WHERE usuario_id = ? AND sucursal_id = ?',
                [userId, branch_id]
            );

            if (branchAccess.length === 0) {
                return res.status(403).json({ message: 'No tiene acceso a esta sucursal' });
            }

            // Get detailed company and branch info for non-SuperAdmin
            const [emp] = await pool.query(
                `SELECT ue.role_id, r.name as role_name, r.permissions, r.default_dashboard,
                        COALESCE(crup.update_policy, r.update_policy, 'prompt') as update_policy,
                        c.razon_social, c.enabled_modules 
                 FROM usuario_empresa ue 
                 JOIN roles r ON ue.role_id = r.id 
                 JOIN companies c ON ue.empresa_id = c.id
                 LEFT JOIN company_role_update_policies crup
                   ON crup.company_id = ue.empresa_id AND crup.role_id = ue.role_id
                 WHERE ue.usuario_id = ? AND ue.empresa_id = ? AND ue.has_access = 1`,
                [userId, company_id]
            );
            empData = emp[0];

            const [suc] = await pool.query(
                `SELECT b.nombre FROM usuario_sucursal us 
                 JOIN branches b ON us.sucursal_id = b.id 
                 WHERE us.usuario_id = ? AND us.sucursal_id = ? AND b.company_id = ?`,
                [userId, branch_id, company_id]
            );
            sucData = suc[0];

        } else {
            // For SuperAdmin, just get the company and branch names/roles
            const [companyInfo] = await pool.query(
                `SELECT razon_social, enabled_modules FROM companies WHERE id = ?`,
                [company_id]
            );
            const [branchInfo] = await pool.query(
                `SELECT nombre FROM branches WHERE id = ? AND company_id = ?`,
                [branch_id, company_id]
            );

            if (companyInfo.length === 0 || branchInfo.length === 0) {
                return res.status(404).json({ message: 'Empresa o sucursal no encontrada' });
            }

            const [saRole] = await pool.query(
                "SELECT id, update_policy FROM roles WHERE id = 1 OR name = 'SuperAdmin' LIMIT 1"
            );
            const saRoleId = saRole[0]?.id || 1;
            const [saCompanyOverride] = await pool.query(
                'SELECT update_policy FROM company_role_update_policies WHERE company_id = ? AND role_id = ? LIMIT 1',
                [company_id, saRoleId]
            );
            empData = { 
                role_name: 'SuperAdmin', 
                permissions: '[]', 
                default_dashboard: 'general',
                update_policy: saCompanyOverride[0]?.update_policy || saRole[0]?.update_policy || 'prompt',
                razon_social: companyInfo[0].razon_social,
                enabled_modules: companyInfo[0].enabled_modules
            };
            sucData = { nombre: branchInfo[0].nombre };
        }

        const [userRows] = await pool.query('SELECT * FROM users WHERE id = ?', [userId]);
        const user = userRows[0];
        const allowConcurrent = Boolean(user.allow_concurrent_sessions);

        let sessionId;
        let previousSessionClosed = false;
        let closedSessionsCount = 0;
        let replacedSession = null;

        if (!req.user.isTemp && req.user.session_id) {
            // Context switch within an already-authenticated session: reuse the same session_id
            const switched = await sessionService.switchSessionContext({
                sessionId: req.user.session_id,
                userId,
                companyId: company_id,
                branchId: branch_id,
                req
            });
            if (!switched) {
                return res.status(401).json({
                    message: getTerminationMessage('replaced_by_new_login'),
                    sessionTerminated: true,
                    reason: 'replaced_by_new_login'
                });
            }
            sessionId = req.user.session_id;
        } else {
            const sessionResult = await sessionService.createExclusiveSession({
                userId,
                companyId: company_id,
                branchId: branch_id,
                req,
                allowConcurrent
            });
            sessionId = sessionResult.sessionId;
            previousSessionClosed = sessionResult.previousSessionClosed;
            closedSessionsCount = sessionResult.closedSessionsCount;
            replacedSession = sessionResult.replacedSession;
        }

        const token = jwt.sign(
            { 
                id: userId, 
                username: user.username, 
                company_id, 
                branch_id, 
                role: empData.role_name,
                session_id: sessionId
            },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        const userResponse = {
            id: user.id,
            username: user.username,
            nombre: user.nombre,
            email: user.email,
            role: empData.role_name,
            permissions: parsePermissions(empData.permissions),
            default_dashboard: empData.default_dashboard || 'general',
            update_policy: empData.update_policy || 'prompt',
            enabled_modules: parseModules(empData.enabled_modules, empData.razon_social, company_id),
            enable_workspace_tabs: Boolean(user.enable_workspace_tabs),
            company_id,
            branch_id,
            company_name: empData.razon_social,
            branch_name: sucData.nombre
        };

        res.json({
            token,
            user: userResponse,
            previousSessionClosed,
            closedSessionsCount,
            replacedSession
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error al seleccionar contexto' });
    }
};

const getAccess = async (req, res) => {
    const userId = req.user.id;
    try {
        // 1. Obtener el rol del usuario para ver si es SuperAdmin
        const [roles] = await pool.query(
            'SELECT r.id, r.name FROM roles r JOIN usuario_empresa ue ON r.id = ue.role_id WHERE ue.usuario_id = ?',
            [userId]
        );
        const isSuperAdmin = roles.some(r => r.name === 'SuperAdmin');

        let companies;
        if (isSuperAdmin) {
            // Un SuperAdmin tiene acceso a TODAS las empresas
            [companies] = await pool.query(
                `SELECT c.id, c.razon_social, c.nombre_comercial, c.enabled_modules, 1 as role_id, 'SuperAdmin' as role_name 
                 FROM companies c`
            );
        } else {
            // Usuarios normales solo empresas vinculadas
            [companies] = await pool.query(
                `SELECT c.id, c.razon_social, c.nombre_comercial, c.enabled_modules, ue.role_id, r.name as role_name 
                 FROM usuario_empresa ue 
                 JOIN companies c ON ue.empresa_id = c.id 
                 JOIN roles r ON ue.role_id = r.id 
                 WHERE ue.usuario_id = ? AND ue.has_access = 1`,
                [userId]
            );
        }

        for (let company of companies) {
            let branches;
            if (isSuperAdmin) {
                [branches] = await pool.query(
                    'SELECT id, nombre FROM branches WHERE company_id = ?',
                    [company.id]
                );
            } else {
                [branches] = await pool.query(
                    `SELECT b.id, b.nombre 
                     FROM usuario_sucursal us 
                     JOIN branches b ON us.sucursal_id = b.id 
                     WHERE us.usuario_id = ? AND b.company_id = ?`,
                    [userId, company.id]
                );
            }
            company.branches = branches;
        }

        res.json(companies);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Error al obtener accesos' });
    }
};

const heartbeat = async (req, res) => {
    try {
        const sessionId = req.user.session_id;
        if (!sessionId) return res.json({ ok: true, forceLogout: false });

        const [sessions] = await pool.query(
            'SELECT id, is_active, terminated_reason, last_heartbeat FROM user_sessions WHERE id = ?',
            [sessionId]
        );

        if (sessions.length === 0 || !sessions[0].is_active) {
            const reason = sessions[0]?.terminated_reason || 'expired';
            return res.json({
                ok: true,
                forceLogout: true,
                reason,
                message: getTerminationMessage(reason)
            });
        }

        const lastHb = sessions[0].last_heartbeat ? new Date(sessions[0].last_heartbeat).getTime() : 0;
        if (!lastHb || (Date.now() - lastHb) >= 60000) {
            await pool.query(
                `UPDATE user_sessions
                 SET last_heartbeat = NOW()
                 WHERE id = ?
                   AND (last_heartbeat IS NULL OR last_heartbeat < NOW() - INTERVAL 60 SECOND)`,
                [sessionId]
            );
        }

        // Cleanup stale sessions every 30s
        if (!global._lastSessionCleanup || Date.now() - global._lastSessionCleanup > 30000) {
            global._lastSessionCleanup = Date.now();
            await pool.query(
                `UPDATE user_sessions
                 SET is_active = 0,
                     terminated_reason = COALESCE(terminated_reason, 'expired'),
                     terminated_at = COALESCE(terminated_at, NOW())
                 WHERE is_active = 1 AND last_heartbeat < NOW() - INTERVAL 2 HOUR`
            );
        }

        const [uPref] = await pool.query(
            'SELECT enable_workspace_tabs FROM users WHERE id = ? LIMIT 1',
            [req.user.id]
        );

        let updatePolicy = 'prompt';
        try {
            if (req.user.role === 'SuperAdmin') {
                const [saRole] = await pool.query(
                    "SELECT id, update_policy FROM roles WHERE id = 1 OR name = 'SuperAdmin' LIMIT 1"
                );
                const saRoleId = saRole[0]?.id || 1;
                let companyOverride = null;
                if (req.user.company_id) {
                    const [ovRows] = await pool.query(
                        'SELECT update_policy FROM company_role_update_policies WHERE company_id = ? AND role_id = ? LIMIT 1',
                        [req.user.company_id, saRoleId]
                    );
                    companyOverride = ovRows[0]?.update_policy || null;
                }
                updatePolicy = companyOverride || saRole[0]?.update_policy || 'prompt';
            } else if (req.user.company_id) {
                const [roleRows] = await pool.query(
                    `SELECT COALESCE(crup.update_policy, r.update_policy, 'prompt') as update_policy
                     FROM usuario_empresa ue
                     JOIN roles r ON ue.role_id = r.id
                     LEFT JOIN company_role_update_policies crup
                       ON crup.company_id = ue.empresa_id AND crup.role_id = ue.role_id
                     WHERE ue.usuario_id = ? AND ue.empresa_id = ? AND ue.has_access = 1
                     LIMIT 1`,
                    [req.user.id, req.user.company_id]
                );
                updatePolicy = roleRows[0]?.update_policy || 'prompt';
            }
        } catch {
            updatePolicy = 'prompt';
        }

        res.json({
            ok: true,
            forceLogout: false,
            enable_workspace_tabs: Boolean(uPref[0]?.enable_workspace_tabs),
            update_policy: ['prompt', 'auto', 'manual'].includes(updatePolicy) ? updatePolicy : 'prompt'
        });
    } catch (error) {
        console.error('Heartbeat error:', error);
        res.status(500).json({ message: 'Error en heartbeat' });
    }
};

const logout = async (req, res) => {
    try {
        const sessionId = req.user.session_id;
        if (sessionId) {
            await sessionService.revokeSession({
                sessionId,
                userId: req.user.id,
                reason: 'logout',
                disconnectSocket: true
            });
        }
        res.json({ message: 'Sesión cerrada' });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({ message: 'Error al cerrar sesión' });
    }
};

// Desbloqueo administrativo del rate-limit de login (solo SuperAdmin, validado en la ruta).
const unlockRateLimit = async (req, res) => {
    try {
        const { username, ip } = req.body || {};
        if (!username && !ip) {
            return res.status(400).json({ message: 'Indique un usuario y/o una IP a desbloquear' });
        }
        const affected = await loginRateLimit.unlock({ username, ip });
        res.json({
            success: true,
            message: affected > 0
                ? `Desbloqueado: ${affected} registro(s) eliminado(s)`
                : 'No había bloqueos activos para ese criterio',
            affected
        });
    } catch (error) {
        console.error('Unlock rate-limit error:', error);
        res.status(500).json({ message: 'Error al desbloquear' });
    }
};

module.exports = { login, selectContext, getAccess, heartbeat, logout, unlockRateLimit };
