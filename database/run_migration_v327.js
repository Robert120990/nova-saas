const migrate = require('./migration_v327_cash_closing_split_permissions');

migrate()
    .then(() => {
        console.log('Migration v327 finished.');
        process.exit(0);
    })
    .catch((err) => {
        console.error('Migration v327 failed:', err);
        process.exit(1);
    });
