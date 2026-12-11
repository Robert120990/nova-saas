const pool = require('../server/src/config/db');

async function runMigration() {
    try {
        console.log('🚀 Ejecutando migración v649: Control de Pozo - Cuotas Anuales m³...');

        // 1. Tabla pozo_cuotas_anuales
        await pool.query(`
            CREATE TABLE IF NOT EXISTS pozo_cuotas_anuales (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                branch_id INT NOT NULL DEFAULT 0,
                nombre_periodo VARCHAR(120) NOT NULL DEFAULT '',
                anio INT NOT NULL,
                fecha_inicio DATE NOT NULL,
                fecha_fin DATE NOT NULL,
                cuota_anual_m3 DECIMAL(14,2) NOT NULL DEFAULT 0,
                limite_mensual_m3 DECIMAL(14,2) NOT NULL DEFAULT 0,
                porcentaje_alerta DECIMAL(5,2) NOT NULL DEFAULT 80.00,
                activo TINYINT(1) NOT NULL DEFAULT 1,
                notas TEXT NULL,
                created_by INT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                KEY idx_pozo_cuotas_scope (company_id, branch_id, activo, fecha_inicio, fecha_fin),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('✅ Tabla pozo_cuotas_anuales verificada.');

        // 2. Ítem de menú bajo Control de Pozo
        const [existingMenu] = await pool.query(
            `SELECT id FROM menu_items WHERE path = '/pozo/cuotas' LIMIT 1`
        );
        if (existingMenu.length === 0) {
            const [parentRows] = await pool.query(
                `SELECT id FROM menu_items WHERE label = 'Control de Pozo' AND parent_id IS NULL LIMIT 1`
            );
            if (parentRows.length > 0) {
                await pool.query(
                    `INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
                     VALUES (?, 'Cuota Anual m³', '/pozo/cuotas', 'Gauge', 'manage_pozo_cuotas', 5, TRUE, FALSE)`,
                    [parentRows[0].id]
                );
                console.log(`✅ Ítem de menú /pozo/cuotas agregado (parent_id=${parentRows[0].id}).`);
            } else {
                console.warn('⚠️ No se encontró menú padre "Control de Pozo".');
            }
        } else {
            console.log('ℹ️ Ítem de menú /pozo/cuotas ya existe.');
        }

        // 3. Heredar permiso 'manage_pozo_cuotas' a roles SuperAdmin, Admin o que ya operen Pozo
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
                perms.includes('manage_pozo_despachos') ||
                perms.includes('manage_pozo_corte');

            if (hasPozoAccess && !perms.includes('manage_pozo_cuotas')) {
                perms.push('manage_pozo_cuotas');
                await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [
                    JSON.stringify(perms),
                    role.id,
                ]);
                updatedRoles++;
            }
        }
        console.log(`✅ Permiso manage_pozo_cuotas heredado en ${updatedRoles} rol(es).`);

        // 4. Acciones en notification_actions
        const actions = [
            {
                code: 'pozo_quota_warning',
                name: 'Alerta preventiva de cuota mensual de pozo',
                description: 'Cuando el consumo mensual del pozo alcanza el porcentaje preventivo configurado',
                category: 'pozo',
                icon: 'Gauge',
                color: '#f59e0b',
                available_variables: JSON.stringify([
                    'sucursal', 'mes', 'consumo_m3', 'limite_mensual_m3',
                    'disponible_m3', 'porcentaje', 'porcentaje_alerta', 'periodo', 'cuota_anual_m3'
                ]),
                default_title_template: '⚠️ Consumo de pozo al {{porcentaje}}% ({{mes}})',
                default_body_template: 'Sucursal: {{sucursal}}\nPeríodo: {{periodo}}\nConsumo del mes: {{consumo_m3}} m³ de {{limite_mensual_m3}} m³ ({{porcentaje}}%)\nDisponible: {{disponible_m3}} m³',
            },
            {
                code: 'pozo_quota_exceeded',
                name: 'Límite mensual de cuota de pozo excedido',
                description: 'Cuando el consumo mensual del pozo alcanza o supera el 100% del tope mensual',
                category: 'pozo',
                icon: 'AlertTriangle',
                color: '#ef4444',
                available_variables: JSON.stringify([
                    'sucursal', 'mes', 'consumo_m3', 'limite_mensual_m3',
                    'exceso_m3', 'porcentaje', 'periodo', 'cuota_anual_m3'
                ]),
                default_title_template: '🚨 Tope mensual de pozo superado ({{mes}})',
                default_body_template: 'Sucursal: {{sucursal}}\nPeríodo: {{periodo}}\nConsumo del mes: {{consumo_m3}} m³ / {{limite_mensual_m3}} m³ ({{porcentaje}}%)\nExceso: {{exceso_m3}} m³',
            },
        ];

        for (const a of actions) {
            const [existing] = await pool.query(
                'SELECT id FROM notification_actions WHERE code = ? LIMIT 1',
                [a.code]
            );
            if (existing.length === 0) {
                await pool.query(
                    `INSERT INTO notification_actions
                     (code, name, description, category, icon, color, available_variables, default_title_template, default_body_template, is_active)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
                    [
                        a.code, a.name, a.description, a.category, a.icon, a.color,
                        a.available_variables, a.default_title_template, a.default_body_template,
                    ]
                );
                console.log(`✅ Acción de notificación ${a.code} creada.`);
            } else {
                console.log(`ℹ️ Acción de notificación ${a.code} ya existe.`);
            }
        }

        console.log('✅ Migración v649 completada exitosamente.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v649:', error);
        process.exit(1);
    }
}

runMigration();
