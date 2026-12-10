const migrate = require('./migration_v334_egg_real_batch_costing');

migrate()
    .then(() => {
        console.log('Migración v334 completada con éxito.');
        process.exit(0);
    })
    .catch((err) => {
        console.error('Error en migración v334:', err);
        process.exit(1);
    });
