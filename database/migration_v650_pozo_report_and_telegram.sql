-- Migración v650: Control de Pozo - Reporte PDF/Excel y Notificación Telegram de Cortes

INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
SELECT id, 'Reporte de Pozo', '/pozo/reporte', 'FileText', 'view_pozo_report', 6, TRUE, FALSE
FROM menu_items
WHERE label = 'Control de Pozo' AND parent_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM menu_items WHERE path = '/pozo/reporte')
LIMIT 1;

INSERT INTO notification_actions (
    code, name, description, category, icon, color,
    available_variables, default_title_template, default_body_template, is_active
)
SELECT
    'pozo_corte_saved',
    'Corte de pozo guardado o cerrado',
    'Cuando se registra, actualiza o cierra un corte diario de control de pozo',
    'pozo',
    'Calculator',
    '#0284c7',
    '["sucursal","fecha","encargado","estado","evento","despachos","consumo_dia_m3","total_ventas","total_gastos","neto_dia","pendiente_entrega"]',
    '💧 Corte de Pozo {{evento}} ({{fecha}})',
    'Sucursal: {{sucursal}}\nEncargado: {{encargado}}\nConsumo del día: {{consumo_dia_m3}} m³\nVentas: ${{total_ventas}} | Gastos: ${{total_gastos}} | Neto: ${{neto_dia}}',
    1
WHERE NOT EXISTS (SELECT 1 FROM notification_actions WHERE code = 'pozo_corte_saved');
