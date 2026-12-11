const pool = require('../server/src/config/db');

function parsePermissions(raw) {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const first = JSON.parse(raw);
            if (Array.isArray(first)) return first;
            if (typeof first === 'string') {
                const second = JSON.parse(first);
                if (Array.isArray(second)) return second;
            }
        } catch {
            return [];
        }
    }
    return [];
}

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v647: Menú Tema y Apariencia para todos los roles...');

        const [parents] = await pool.query(
            "SELECT id FROM menu_items WHERE parent_id IS NULL AND label = 'Configuración' ORDER BY id ASC LIMIT 1"
        );
        if (parents.length === 0) {
            throw new Error("No se encontró el grupo padre 'Configuración' en menu_items");
        }
        const configParentId = parents[0].id;

        const [existingItem] = await pool.query(
            "SELECT id FROM menu_items WHERE path = '/configuracion/tema' LIMIT 1"
        );
        if (existingItem.length === 0) {
            await pool.query(
                `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
                 VALUES (?, 'Tema y Apariencia', '/configuracion/tema', 'Palette', 'manage_theme_appearance', 2, 1, 0)`,
                [configParentId]
            );
            console.log("✅ Ítem 'Tema y Apariencia' (/configuracion/tema) agregado a menu_items.");
        } else {
            await pool.query(
                `UPDATE menu_items
                 SET parent_id = ?, label = 'Tema y Apariencia', icon = 'Palette', permission_key = 'manage_theme_appearance', is_active = 1, hide_in_menu = 0
                 WHERE id = ?`,
                [configParentId, existingItem[0].id]
            );
            console.log("ℹ️ Ítem 'Tema y Apariencia' ya existía y fue verificado/actualizado.");
        }

        const [roles] = await pool.query('SELECT id, name, permissions FROM roles ORDER BY id ASC');
        let updatedCount = 0;
        for (const role of roles) {
            const perms = parsePermissions(role.permissions);
            if (!perms.includes('manage_theme_appearance')) {
                perms.push('manage_theme_appearance');
                await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify(perms), role.id]);
                updatedCount += 1;
            }
        }
        console.log(`✅ Permiso 'manage_theme_appearance' verificado/agregado en ${roles.length} roles (${updatedCount} actualizados).`);

        console.log('✅ Migración v647 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v647:', error);
        process.exit(1);
    }
}

runMigration();
