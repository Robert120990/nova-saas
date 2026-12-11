-- Migración v642: Política de actualización por rol (prompt | auto | manual)
ALTER TABLE roles
    ADD COLUMN IF NOT EXISTS update_policy VARCHAR(20) NOT NULL DEFAULT 'prompt' AFTER default_dashboard;
