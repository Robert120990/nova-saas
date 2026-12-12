const pool = require('../server/src/config/db');

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v650: Reporte de Control de Pozo y notificación Telegram...');

        const [existingMenu] = await pool.query(
            `SELECT id FROM menu_items WHERE path = '/pozo/reporte' LIMIT 1`
        );
        if (existingMenu.length === 0) {
            const [parentRows] = await pool.query(
                `SELECT id FROM menu_items WHERE label = 'Control de Pozo' AND parent_id IS NULL LIMIT 1`
            );
            if (parentRows.length > 0) {
                await pool.query(
                    `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
                     VALUES (?, 'Reporte de Pozo', '/pozo/reporte', 'FileText', 'view_pozo_report', 6, TRUE, FALSE)`,
                    [parentRows[0].id]
                );
                console.log(`✅ Ítem de menú /pozo/reporte agregado (parent_id=${parentRows[0].id}).`);
            } else {
                console.warn('⚠️ No se encontró el menú padre "Control de Pozo".');
            }
        } else {
            console.log('ℹ️ Ítem de menú /pozo/reporte ya existe.');
        }

        const [roles] = await pool.query('SELECT id, name, permissions FROM roles');
        let updatedRoles = 0;
        for (const role of roles) {
            let perms = [];
            try {
                perms = typeof role.permissions === 'string'
                    ? JSON.parse(role.permissions)
                    : (Array.isArray(role.permissions) ? role.permissions : []);
            } catch {
                perms = [];
            }
            const roleName = String(role.name || '');
            const hasPozoAccess =
                roleName === 'SuperAdmin' ||
                roleName === 'Admin' ||
                perms.includes('manage_pozo_corte') ||
                perms.includes('manage_pozo_despachos') ||
                perms.includes('manage_pozo_cuotas');

            if (hasPozoAccess && !perms.includes('view_pozo_report')) {
                perms.push('view_pozo_report');
                await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                    JSON.stringify(perms),
                    role.id,
                ]);
                updatedRoles++;
            }
        }
        console.log(`✅ Permiso view_pozo_report heredado en ${updatedRoles} rol(es).`);

        const [existingAction] = await pool.query(
            `SELECT id FROM notification_actions WHERE code = 'pozo_corte_saved' LIMIT 1`
        );
        if (existingAction.length === 0) {
            await pool.query(
                `INSERT INTO notification_actions
                 (code, name, description, category, icon, color, available_variables, default_title_template, default_body_template, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
                [
                    'pozo_corte_saved',
                    'Corte de pozo guardado o cerrado',
                    'Cuando se registra, actualiza o cierra un corte diario de control de pozo',
                    'pozo',
                    'Calculator',
                    '#0284c7',
                    JSON.stringify([
                        'sucursal', 'fecha', 'encargado', 'estado', 'evento',
                        'despachos', 'consumo_dia_m3', 'total_ventas', 'total_gastos', 'neto_dia', 'pendiente_entrega'
                    ]),
                    '💧 Corte de Pozo {{evento}} ({{fecha}})',
                    'Sucursal: {{sucursal}}\nEncargado: {{encargado}}\nConsumo del día: {{consumo_dia_m3}} m³\nVentas: ${{total_ventas}} | Gastos: ${{total_gastos}} | Neto: ${{neto_dia}}',
                ]
            );
            console.log('✅ Acción de notificación pozo_corte_saved creada.');
        } else {
            console.log('ℹ️ Acción de notificación pozo_corte_saved ya existe.');
        }

        console.log('✅ Migración v650 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v650:', error);
        process.exit(1);
    }
}

runMigration();
