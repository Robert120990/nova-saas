-- Migration v652: Credenciales y aislamiento de Sandbox (00) para Pruebas de Acreditación DTE
-- Permite ejecutar pruebas ante Hacienda Pruebas (00 / apitest) en empresas que ya operan en Producción (01),
-- seleccionando qué credenciales reutilizar de Producción y cuáles usar exclusivas de Pruebas (API, clave CRT y archivo .crt),
-- y manteniendo correlativos y contingencias de Pruebas aislados de Producción.

ALTER TABLE companies
    ADD COLUMN sandbox_use_prod_api_password TINYINT(1) NOT NULL DEFAULT 1 AFTER api_password,
    ADD COLUMN api_password_test VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_api_password,
    ADD COLUMN sandbox_use_prod_cert_password TINYINT(1) NOT NULL DEFAULT 1 AFTER certificate_password,
    ADD COLUMN certificate_password_test VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_cert_password,
    ADD COLUMN sandbox_use_prod_crt TINYINT(1) NOT NULL DEFAULT 0 AFTER certificate_crt_path,
    ADD COLUMN certificate_crt_test_path VARCHAR(255) NULL DEFAULT NULL AFTER sandbox_use_prod_crt;

ALTER TABLE dte_correlativos
    ADD COLUMN ambiente VARCHAR(2) NOT NULL DEFAULT '01' AFTER year,
    DROP INDEX uk_dte_correlativo,
    ADD UNIQUE KEY uk_dte_correlativo (company_id, branch_id, tipo_dte, year, ambiente);

ALTER TABLE dte_contingencies
    ADD COLUMN ambiente VARCHAR(2) NULL DEFAULT NULL AFTER estado;

ALTER TABLE dtes
    DROP INDEX idx_dtes_company_numero_control,
    ADD UNIQUE KEY idx_dtes_company_numero_control (company_id, numero_control, ambiente);
