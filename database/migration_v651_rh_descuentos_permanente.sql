-- Migración v651: Agregar soporte de descuentos permanentes (sin límite de cuotas) en rh_empleado_descuentos
ALTER TABLE rh_empleado_descuentos
    ADD COLUMN es_permanente TINYINT(1) NOT NULL DEFAULT 0 AFTER numero_credito;
