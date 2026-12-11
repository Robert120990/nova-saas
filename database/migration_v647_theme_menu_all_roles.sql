-- Migración v647: Agregar menú 'Tema y Apariencia' (/configuracion/tema) y habilitarlo para todos los roles
INSERT INTO menu_items (parent_id, label, path, icon, permission_key, sort_order, is_active, hide_in_menu)
SELECT
    p.id,
    'Tema y Apariencia',
    '/configuracion/tema',
    'Palette',
    'manage_theme_appearance',
    2,
    1,
    0
FROM menu_items p
WHERE p.parent_id IS NULL AND p.label = 'Configuración'
  AND NOT EXISTS (SELECT 1 FROM menu_items m WHERE m.path = '/configuracion/tema')
LIMIT 1;
