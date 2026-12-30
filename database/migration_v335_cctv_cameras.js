const pool = require('../server/src/config/db');

function parsePermissions(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const p1 = JSON.parse(raw);
            if (Array.isArray(p1)) return p1;
            if (typeof p1 === 'string') {
                const p2 = JSON.parse(p1);
                if (Array.isArray(p2)) return p2;
            }
        } catch {
            return [];
        }
    }
    return [];
}

async function migrate() {
    console.log('--- Migration v335: Tablas CCTV y permisos de Cámaras / Monitoreo ---');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS cctv_devices (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            nombre VARCHAR(120) NOT NULL,
            marca ENUM('hikvision','dahua','xmeye','onvif','generic') NOT NULL DEFAULT 'hikvision',
            ip VARCHAR(64) NOT NULL,
            puerto_rtsp INT NOT NULL DEFAULT 554,
            puerto_http INT NOT NULL DEFAULT 80,
            canales INT NOT NULL DEFAULT 8,
            usuario VARCHAR(100) NOT NULL DEFAULT 'admin',
            password_enc TEXT NOT NULL,
            status ENUM('activo','inactivo') NOT NULL DEFAULT 'activo',
            last_probe_at DATETIME NULL,
            last_probe_ok TINYINT(1) NULL,
            last_probe_ms INT NULL,
            last_probe_error VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_cctv_devices_company_branch (company_id, branch_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Tabla cctv_devices verificada/creada.');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS cctv_cameras (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            device_id INT NOT NULL,
            channel INT NOT NULL,
            nombre VARCHAR(120) NOT NULL,
            ubicacion VARCHAR(150) NULL,
            stream_profile ENUM('sub','main') NOT NULL DEFAULT 'sub',
            rtsp_path_main VARCHAR(255) NULL,
            rtsp_path_sub VARCHAR(255) NULL,
            activa TINYINT(1) NOT NULL DEFAULT 1,
            sort_order INT NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cctv_device_channel (device_id, channel),
            INDEX idx_cctv_cameras_company_branch (company_id, branch_id),
            CONSTRAINT fk_cctv_cameras_device
                FOREIGN KEY (device_id) REFERENCES cctv_devices(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Tabla cctv_cameras verificada/creada.');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS cctv_agents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            agent_key VARCHAR(96) NOT NULL,
            last_seen_at DATETIME NULL,
            last_ip VARCHAR(64) NULL,
            agent_version VARCHAR(32) NULL,
            go2rtc_version VARCHAR(32) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_cctv_agent_branch (company_id, branch_id),
            UNIQUE KEY uq_cctv_agent_key (agent_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Tabla cctv_agents verificada/creada.');

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Seguridad' AND parent_id IS NULL LIMIT 1"
    );
    const parentId = parentRows[0]?.id || 114;

    const menuEntries = [
        {
            label: 'Cámaras / Monitoreo',
            path: '/seguridad/camaras',
            icon: 'Video',
            permission_key: 'view_cctv_cameras',
            sort_order: 8,
            hide_in_menu: 0
        },
        {
            label: 'Configurar Grabadores y Cámaras CCTV',
            path: '/seguridad/camaras/config',
            icon: 'Settings',
            permission_key: 'manage_cctv_cameras',
            sort_order: 9,
            hide_in_menu: 1
        }
    ];

    for (const entry of menuEntries) {
        const [existing] = await pool.query(
            'SELECT id FROM menu_items WHERE permission_key = ? LIMIT 1',
            [entry.permission_key]
        );
        if (existing.length === 0) {
            await pool.query(
                `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
                 VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
                [parentId, entry.label, entry.path, entry.icon, entry.permission_key, entry.sort_order, entry.hide_in_menu]
            );
            console.log(`✅ Ítem de menú "${entry.label}" (${entry.permission_key}) agregado.`);
        } else {
            console.log(`ℹ️ Ítem de menú "${entry.permission_key}" ya existe.`);
        }
    }

    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        const shouldInherit =
            role.name === 'SuperAdmin' ||
            role.name === 'Admin' ||
            role.name === 'Gerencia' ||
            perms.includes('manage_system_settings');

        if (!shouldInherit) continue;
        const merged = Array.from(new Set([...perms, 'view_cctv_cameras', 'manage_cctv_cameras']));
        if (merged.length !== perms.length) {
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                JSON.stringify(merged),
                role.id
            ]);
            console.log(`✅ Rol "${role.name}" actualizado con permisos CCTV.`);
        }
    }
}

module.exports = migrate;
