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
    console.log('--- Migration v330: Menu Configuracion -> Agentes y Conectores ---');

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Configuración' AND parent_id IS NULL LIMIT 1"
    );
    const parentId = parentRows[0]?.id || 121;

    const [existingMenu] = await pool.query(
        "SELECT id FROM menu_items WHERE permission_key = 'manage_local_agents' LIMIT 1"
    );
    if (existingMenu.length === 0) {
        await pool.query(
            `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
             VALUES (?, 'Agentes y Conectores', '/configuracion/agentes', 'Printer', 'manage_local_agents', 9, 1, 0)`,
            [parentId]
        );
        console.log('✅ Ítem de menú "Agentes y Conectores" agregado a menu_items.');
    } else {
        console.log('ℹ️ Ítem de menú "manage_local_agents" ya existe en menu_items.');
    }

    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        const shouldInherit =
            role.name === 'SuperAdmin' ||
            role.name === 'Admin' ||
            perms.includes('manage_system_settings') ||
            perms.includes('manage_pos_terminal');

        if (!shouldInherit) continue;
        if (!perms.includes('manage_local_agents')) {
            const merged = [...perms, 'manage_local_agents'];
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                JSON.stringify(merged),
                role.id
            ]);
            console.log(`✅ Rol "${role.name}" actualizado con permiso manage_local_agents.`);
        }
    }
}

module.exports = migrate;
