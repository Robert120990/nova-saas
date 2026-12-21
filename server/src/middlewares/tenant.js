const pool = require('../config/db');

const TENANT_ACCESS_CACHE_TTL_MS = 45000;
const TENANT_DENIED_CACHE_TTL_MS = 10000;
const MAX_CACHE_ENTRIES = 5000;
const tenantAccessCache = new Map();

const setCachedAccess = (key, entry) => {
    if (tenantAccessCache.size >= MAX_CACHE_ENTRIES && !tenantAccessCache.has(key)) {
        const oldestKey = tenantAccessCache.keys().next().value;
        if (oldestKey !== undefined) {
            tenantAccessCache.delete(oldestKey);
        }
    }
    tenantAccessCache.set(key, entry);
};

const invalidateTenantAccessCache = (userId, companyId) => {
    if (userId === undefined || userId === null) {
        tenantAccessCache.clear();
        return;
    }
    const uid = String(userId);
    if (companyId !== undefined && companyId !== null) {
        tenantAccessCache.delete(`${uid}:${companyId}`);
        return;
    }
    const prefix = `${uid}:`;
    for (const key of tenantAccessCache.keys()) {
        if (key.startsWith(prefix)) {
            tenantAccessCache.delete(key);
        }
    }
};

const tenantMiddleware = async (req, res, next) => {
    const companyId = req.headers['x-company-id'] 
        ? parseInt(req.headers['x-company-id']) 
        : (req.query.company_id ? parseInt(req.query.company_id) : (req.user?.company_id || req.company_id));
    if (!companyId) {
        return res.status(400).json({ message: 'Tenant context missing' });
    }

    // Validate multi-tenant isolation: non-SuperAdmin users must have active access to the company
    if (req.user && req.user.role !== 'SuperAdmin') {
        const cacheKey = `${req.user.id}:${companyId}`;
        const now = Date.now();
        let cached = tenantAccessCache.get(cacheKey);
        const ttl = cached?.hasAccess ? TENANT_ACCESS_CACHE_TTL_MS : TENANT_DENIED_CACHE_TTL_MS;

        if (!cached || (now - cached.ts) >= ttl) {
            try {
                const [access] = await pool.query(
                    `SELECT ue.role_id, r.name AS role_name
                     FROM usuario_empresa ue
                     LEFT JOIN roles r ON r.id = ue.role_id
                     WHERE ue.usuario_id = ? AND ue.empresa_id = ? AND ue.has_access = 1
                     LIMIT 1`,
                    [req.user.id, companyId]
                );
                if (access.length === 0) {
                    cached = { hasAccess: false, role_id: null, role_name: null, ts: now };
                } else {
                    cached = {
                        hasAccess: true,
                        role_id: access[0].role_id,
                        role_name: access[0].role_name || null,
                        ts: now
                    };
                }
                setCachedAccess(cacheKey, cached);
            } catch (dbErr) {
                console.error('Tenant access verification error:', dbErr);
                return res.status(500).json({ message: 'Error al verificar acceso de empresa' });
            }
        }

        if (!cached.hasAccess) {
            return res.status(403).json({ message: 'Acceso no autorizado a esta empresa' });
        }
        if (cached.role_name) {
            req.user = {
                ...req.user,
                role: cached.role_name,
                role_id: cached.role_id,
                company_id: companyId
            };
        }
    }

    req.company_id = companyId;
    req.companyId = companyId;
    req.branch_id = req.headers['x-branch-id'] 
        ? parseInt(req.headers['x-branch-id']) 
        : (req.query.branch_id ? parseInt(req.query.branch_id) : (req.user?.branch_id || req.branch_id || null));
    req.branchId = req.branch_id;
    next();
};

tenantMiddleware.invalidateTenantAccessCache = invalidateTenantAccessCache;

module.exports = tenantMiddleware;
