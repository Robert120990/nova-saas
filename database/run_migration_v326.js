const migrate = require('./migration_v326_sales_items_price_precision');

migrate()
    .then(() => {
        console.log('Migration v326 finished.');
        process.exit(0);
    })
    .catch((err) => {
        console.error('Migration v326 failed:', err);
        process.exit(1);
    });
