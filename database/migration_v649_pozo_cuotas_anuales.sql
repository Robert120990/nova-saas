-- Migración v649: Control de Pozo - Cuotas Anuales de m³ y Alertas Mensuales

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Menú bajo Control de Pozo
INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
SELECT id, 'Cuota Anual m³', '/pozo/cuotas', 'Gauge', 'manage_pozo_cuotas', 5, TRUE, FALSE
FROM menu_items
WHERE label = 'Control de Pozo' AND parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM menu_items WHERE path = '/pozo/cuotas')
LIMIT 1;

-- Acciones de notificación para alertas de consumo mensual de pozo
INSERT INTO notification_actions (
    code, name, description, category, icon, color,
    available_variables, default_title_template, default_body_template, is_active
)
SELECT
    'pozo_quota_warning',
    'Alerta preventiva de cuota mensual de pozo',
    'Cuando el consumo mensual del pozo alcanza el porcentaje preventivo configurado',
    'pozo',
    'Gauge',
    '#f59e0b',
    '["sucursal","mes","consumo_m3","limite_mensual_m3","disponible_m3","porcentaje","porcentaje_alerta","periodo","cuota_anual_m3"]',
    '⚠️ Consumo de pozo al {{porcentaje}}% ({{mes}})',
    'Sucursal: {{sucursal}}\nPeríodo: {{periodo}}\nConsumo del mes: {{consumo_m3}} m³ de {{limite_mensual_m3}} m³ ({{porcentaje}}%)\nDisponible: {{disponible_m3}} m³',
    1
WHERE NOT EXISTS (SELECT 1 FROM notification_actions WHERE code = 'pozo_quota_warning');

INSERT INTO notification_actions (
    code, name, description, category, icon, color,
    available_variables, default_title_template, default_body_template, is_active
)
SELECT
    'pozo_quota_exceeded',
    'Límite mensual de cuota de pozo excedido',
    'Cuando el consumo mensual del pozo alcanza o supera el 100% del tope mensual',
    'pozo',
    'AlertTriangle',
    '#ef4444',
    '["sucursal","mes","consumo_m3","limite_mensual_m3","exceso_m3","porcentaje","periodo","cuota_anual_m3"]',
    '🚨 Tope mensual de pozo superado ({{mes}})',
    'Sucursal: {{sucursal}}\nPeríodo: {{periodo}}\nConsumo del mes: {{consumo_m3}} m³ / {{limite_mensual_m3}} m³ ({{porcentaje}}%)\nExceso: {{exceso_m3}} m³',
    1
WHERE NOT EXISTS (SELECT 1 FROM notification_actions WHERE code = 'pozo_quota_exceeded');
