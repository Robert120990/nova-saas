-- Migración v645: Agregar campo telefono_rh a rh_config para constancias de sueldo
ALTER TABLE rh_config ADD COLUMN telefono_rh VARCHAR(50) NULL AFTER responsable_nombre;
