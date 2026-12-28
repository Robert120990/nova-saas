const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });
const migrate = require('./migration_v335_cctv_cameras');
const pool = require('../server/src/config/db');

(async () => {
    try {
        await migrate();
        console.log('✅ Migración v335 completada con éxito.');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error en migración v335:', error);
        process.exit(1);
    } finally {
        try { await pool.end(); } catch { /* ignore */ }
    }
})();
