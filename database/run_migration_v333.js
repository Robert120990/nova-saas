const migrate = require('./migration_v333_egg_shell_shrinkage_fields');

migrate()
    .then(() => {
        console.log('Migración v333 completada con éxito.');
        process.exit(0);
    })
    .catch((err) => {
        console.error('Error en migración v333:', err);
        process.exit(1);
    });
