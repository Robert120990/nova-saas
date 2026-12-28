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

async function columnExists(table, column) {
    const [rows] = await pool.query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
        [table, column]
    );
    return rows.length > 0;
}

async function migrate() {
    console.log('--- Migration v336: Salud CCTV, notificaciones y permisos de Roles ---');

    const healthCols = [
        ['last_health_status', "ENUM('unknown','online','offline') NOT NULL DEFAULT 'unknown'"],
        ['last_health_at', 'DATETIME NULL'],
        ['last_health_error', 'VARCHAR(255) NULL'],
        ['last_alert_at', 'DATETIME NULL']
    ];
    for (const [colName, colDef] of healthCols) {
        if (!(await columnExists('cctv_cameras', colName))) {
            await pool.query(`ALTER TABLE cctv_cameras ADD COLUMN ${colName} ${colDef}`);
            console.log(`✅ Columna cctv_cameras.${colName} agregada.`);
        } else {
            console.log(`ℹ️ Columna cctv_cameras.${colName} ya existe.`);
        }
    }

    const [actExists] = await pool.query(
        "SELECT id FROM notification_actions WHERE code = 'cctv_camera_offline' LIMIT 1"
    );
    if (actExists.length === 0) {
        await pool.query(
            `INSERT INTO notification_actions
             (code, name, description, category, icon, color, available_variables, default_title_template, default_body_template, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
            [
                'cctv_camera_offline',
                'Cámara CCTV sin señal / fuera de línea',
                'Notifica cuando una cámara o grabador DVR/NVR deja de responder o pierde señal.',
                'seguridad',
                'VideoOff',
                '#e11d48',
                JSON.stringify(['sucursal', 'grabador', 'camara', 'canal', 'motivo', 'fecha']),
                '⚠️ Cámara sin señal: {{camara}}',
                'La cámara {{camara}} (CH {{canal}} - {{grabador}}) en {{sucursal}} dejó de funcionar. Motivo: {{motivo}}'
            ]
        );
        console.log('✅ Acción notification_actions.cctv_camera_offline creada.');
    } else {
        console.log('ℹ️ Acción notification_actions.cctv_camera_offline ya existe.');
    }

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Seguridad' AND parent_id IS NULL LIMIT 1"
    );
    const parentId = parentRows[0]?.id || 114;

    const [viewRows] = await pool.query(
        "SELECT id FROM menu_items WHERE permission_key = 'view_cctv_cameras' LIMIT 1"
    );
    if (viewRows.length === 0) {
        await pool.query(
            `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, hide_in_menu, is_active)
             VALUES (?, 'Ver Cámaras / Monitoreo', '/seguridad/camaras', 'Video', 'view_cctv_cameras', 8, 0, 1)`,
            [parentId]
        );
        console.log('✅ menu_items.view_cctv_cameras creado.');
    } else {
        await pool.query(
            `UPDATE menu_items
             SET parent_id = ?, label = 'Ver Cámaras / Monitoreo', path = '/seguridad/camaras', icon = 'Video', hide_in_menu = 0, is_active = 1
             WHERE id = ?`,
            [parentId, viewRows[0].id]
        );
        console.log('✅ menu_items.view_cctv_cameras actualizado.');
    }

    await pool.query(
        "UPDATE menu_items SET is_active = 0, hide_in_menu = 1 WHERE permission_key = 'manage_cctv_cameras'"
    );
    console.log('✅ menu_items.manage_cctv_cameras desactivado (configuración exclusiva de Admin/SuperAdmin).');

    const [roles] = await pool.query("SELECT id, name, permissions FROM roles WHERE name IN ('SuperAdmin', 'Admin')");
    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        if (!perms.includes('view_cctv_cameras')) {
            perms.push('view_cctv_cameras');
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(perms), role.id]);
            console.log(`✅ Rol ${role.name}: agregado view_cctv_cameras.`);
        }
    }

    console.log('--- Migration v336 completada ---');
}

module.exports = { migrate };
