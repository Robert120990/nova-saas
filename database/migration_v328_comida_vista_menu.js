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
    console.log('--- Migration v328: Comida a la Vista (tablas, menu y permiso) ---');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS pos_comida_vista_sections (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NULL,
            name VARCHAR(100) NOT NULL,
            color VARCHAR(30) NOT NULL DEFAULT 'amber',
            icon VARCHAR(40) NULL DEFAULT 'UtensilsCrossed',
            sort_order INT NOT NULL DEFAULT 0,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_cv_sec_company_branch (company_id, branch_id, is_active, sort_order)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Tabla pos_comida_vista_sections verificada.');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS pos_comida_vista_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NULL,
            section_id INT NOT NULL,
            product_id INT NULL,
            combo_id INT NULL,
            display_name VARCHAR(150) NULL,
            color VARCHAR(30) NULL,
            sort_order INT NOT NULL DEFAULT 0,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_cv_item_company_sec (company_id, section_id, is_active, sort_order),
            INDEX idx_cv_item_product (product_id),
            INDEX idx_cv_item_combo (combo_id),
            CONSTRAINT fk_cv_item_section FOREIGN KEY (section_id)
                REFERENCES pos_comida_vista_sections(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Tabla pos_comida_vista_items verificada.');

    const [parentRows] = await pool.query(
        "SELECT id FROM menu_items WHERE label = 'Ventas' AND parent_id IS NULL LIMIT 1"
    );
    const parentId = parentRows[0]?.id || 6;

    const [existingMenu] = await pool.query(
        "SELECT id FROM menu_items WHERE permission_key = 'manage_comida_vista' LIMIT 1"
    );
    if (existingMenu.length === 0) {
        await pool.query(
            `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
             VALUES (?, 'Comida a la Vista', '/ventas/comida-vista', 'UtensilsCrossed', 'manage_comida_vista', 4, 1, 0)`,
            [parentId]
        );
        console.log('✅ Ítem de menú "Comida a la Vista" agregado a menu_items.');
    } else {
        console.log('ℹ️ Ítem de menú "manage_comida_vista" ya existe en menu_items.');
    }

    const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
    for (const role of roles) {
        const perms = parsePermissions(role.permissions);
        const shouldInherit =
            role.name === 'SuperAdmin' ||
            role.name === 'Admin' ||
            perms.includes('manage_pos_terminal') ||
            perms.includes('manage_sales_settings');

        if (!shouldInherit) continue;
        if (!perms.includes('manage_comida_vista')) {
            const merged = [...perms, 'manage_comida_vista'];
            await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                JSON.stringify(merged),
                role.id
            ]);
            console.log(`✅ Rol "${role.name}" actualizado con permiso manage_comida_vista.`);
        }
    }

    console.log('✅ Migration v328 completada.');
}

module.exports = migrate;
