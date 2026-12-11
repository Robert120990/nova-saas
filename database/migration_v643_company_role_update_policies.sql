-- Migración v643: Overrides de política de actualización por empresa y rol
CREATE TABLE IF NOT EXISTS company_role_update_policies (
    company_id INT NOT NULL,
    role_id INT NOT NULL,
    update_policy VARCHAR(20) NOT NULL DEFAULT 'prompt',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (company_id, role_id),
    KEY idx_crup_role_id (role_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
