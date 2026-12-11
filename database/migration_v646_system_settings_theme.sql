-- Migración v646: Agregar soporte de temas visuales en system_settings (Color SIPE por defecto)
ALTER TABLE system_settings
    ADD COLUMN theme_preset VARCHAR(30) NOT NULL DEFAULT 'sipe' AFTER logo_url,
    ADD COLUMN theme_custom_json JSON NULL AFTER theme_preset;
