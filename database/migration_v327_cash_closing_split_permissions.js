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
    console.log('--- Migration v327: Split Corte de Caja permissions (open/close, view history, process arqueo) ---');

    const [parentRows] = await pool.query("SELECT id FROM menu_items WHERE permission_key = 'manage_cash_closure' LIMIT 1");
    const parentId = parentRows[0]?.id || 15;

    const newItems = [
        {
            label: 'Corte de Caja: Abrir y Finalizar Turnos',
            permission_key: 'manage_cash_open_close',
            sort_order: 1
        },
        {
            label: 'Corte de Caja: Ver Historial de Turnos',
            permission_key: 'view_shifts_history',
            sort_order: 2
        },
        {
            label: 'Corte de Caja: Procesar Arqueos en Historial',
            permission_key: 'process_shifts_arqueo',
            sort_order: 3
        }
    ];

    for (const item of newItems) {
        const [existing] = await pool.query('SELECT id FROM menu_items WHERE permission_key = ? LIMIT 1', [item.permission_key]);
        if (existing.length === 0) {
            await pool.query(
                `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
                 VALUES (?, ?, NULL, 'Calculator', ?, ?, 1, 1)`,
                [parentId, item.label, item.permission_key, item.sort_order]
            );
            console.log(`✅ Permiso agregado a menu_items: ${item.permission_key}`);
        } else {
            console.log(`ℹ️ Permiso ya existe en menu_items: ${item.permission_key}`);
        }
    }

    const newKeys = newItems.map(i => i.permission_key);
    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');

    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        const shouldInherit = role.name === 'SuperAdmin' || role.name === 'Admin' || perms.includes('manage_cash_closure');
        if (!shouldInherit) continue;

        const merged = Array.from(new Set([...perms, ...newKeys]));
        if (merged.length !== perms.length) {
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(merged), role.id]);
            console.log(`✅ Rol "${role.name}" actualizado con permisos divididos de Corte de Caja.`);
        }
    }

    console.log('✅ Migration v327 completada.');
}

module.exports = migrate;
