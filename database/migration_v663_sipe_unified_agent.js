const pool = require('../server/src/config/db');

async function run() {
    console.log('[Migration v663] Creando tablas para Agente Unificado SIPE (sipe_branch_agents y sipe_branch_agent_nodes)...');

    await pool.query(`
        CREATE TABLE IF NOT EXISTS sipe_branch_agents (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            agent_key VARCHAR(128) NOT NULL,
            preferred_leader_machine_id VARCHAR(80) NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_sipe_branch_agent (company_id, branch_id),
            UNIQUE KEY uq_sipe_branch_agent_key (agent_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS sipe_branch_agent_nodes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_id INT NOT NULL,
            branch_id INT NOT NULL,
            machine_id VARCHAR(80) NOT NULL,
            hostname VARCHAR(120) NULL,
            os_user VARCHAR(100) NULL,
            platform VARCHAR(40) NULL,
            local_ip VARCHAR(64) NULL,
            remote_ip VARCHAR(64) NULL,
            agent_version VARCHAR(32) NULL,
            node_version VARCHAR(32) NULL,
            modules_status_json JSON NULL,
            active_leases_json JSON NULL,
            last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uq_sipe_agent_node (company_id, branch_id, machine_id),
            INDEX idx_sipe_agent_node_branch (company_id, branch_id, last_seen_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    console.log('[Migration v663] Tablas sipe_branch_agents y sipe_branch_agent_nodes verificadas/creadas correctamente.');
}

module.exports = { run };
