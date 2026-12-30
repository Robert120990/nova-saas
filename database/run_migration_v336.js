const { migrate } = require('./migration_v336_cctv_health_and_roles');
const pool = require('../server/src/config/db');

(async () => {
    try {
        await migrate();
        await pool.end();
        process.exit(0);
    } catch (err) {
        console.error('Migration v336 failed:', err);
        try { await pool.end(); } catch { /* ignore */ }
        process.exit(1);
    }
})();
