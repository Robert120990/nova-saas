require('dotenv').config({ path: require('path').resolve(__dirname, '../server/.env') });
const { run } = require('./migration_v663_sipe_unified_agent');

run()
    .then(() => {
        console.log('Migration v663 completed successfully.');
        process.exit(0);
    })
    .catch((err) => {
        console.error('Migration v663 failed:', err);
        process.exit(1);
    });
