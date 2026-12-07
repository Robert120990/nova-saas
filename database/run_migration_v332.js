const migrate = require('./migration_v332_gas_creditos_sale_link');
const pool = require('../server/src/config/db');

async function run() {
    try {
        await migrate();
        console.log('Done');
        await pool.end();
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
}

run();
