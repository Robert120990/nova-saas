const pool = require('../server/src/config/db');

const PERMISSION_KEY = 'view_gas_fusion_monitor';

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
    console.log('--- Migration v335: Menú Gasolinera -> Monitor y Transacciones Fusion ---');

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Gasolinera' AND parent_id IS NULL LIMIT 1"
    );
    if (parentRows.length === 0) {
        throw new Error('No se encontró el nodo padre "Gasolinera" en menu_items');
    }
    const parentId = parentRows[0].id;

    const [existingMenu] = await pool.query(
        "SELECT id FROM menu_items WHERE permission_key = ? OR path = '/gas-station/monitor-fusion' LIMIT 1",
        [PERMISSION_KEY]
    );

    if (existingMenu.length === 0) {
        await pool.query(
            `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
             VALUES (?, 'Monitor y Transacciones', '/gas-station/monitor-fusion', 'Activity', ?, 2, 1, 0)`,
            [parentId, PERMISSION_KEY]
        );
        console.log(`✅ Ítem de menú "Monitor y Transacciones" (${PERMISSION_KEY}) agregado a menu_items.`);
    } else {
        await pool.query(
            `UPDATE menu_items
             SET parent_id = ?,
                 label = 'Monitor y Transacciones',
                 path = '/gas-station/monitor-fusion',
                 icon = 'Activity',
                 permission_key = ?,
                 sort_order = 2,
                 is_active = 1,
                 hide_in_menu = 0
             WHERE id = ?`,
            [parentId, PERMISSION_KEY, existingMenu[0].id]
        );
        console.log(`ℹ️ Ítem de menú "${PERMISSION_KEY}" ya existía (id=${existingMenu[0].id}); actualizado.`);
    }

    const inheritKeys = [
        'manage_fusion_settings',
        'manage_gas_readings_closure',
        'view_gas_readings_history',
        'manage_gas_closeouts'
    ];

    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        const shouldInherit =
            role.name === 'SuperAdmin' ||
            role.name === 'Admin' ||
            inheritKeys.some(k => perms.includes(k));

        if (!shouldInherit) continue;
        if (!perms.includes(PERMISSION_KEY)) {
            const merged = [...perms, PERMISSION_KEY];
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                JSON.stringify(merged),
                role.id
            ]);
            console.log(`✅ Rol "${role.name}" actualizado con permiso ${PERMISSION_KEY}.`);
        }
    }
}

module.exports = migrate;
