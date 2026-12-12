/**
 * Tutoriales Fase 4: Productividad, Espacio de Trabajo, Temas Visuales y POS Rápido (#45 - #47)
 */

const NOVEDADES_PRODUCTIVIDAD_TUTORIALS = [
    {
        slug: 'workspace-pestanas-pantalla-dividida',
        order: 45,
        category: 'operaciones_admin',
        categoryLabel: 'Pozo, Seguridad y Soporte',
        requiredModule: null,
        menuPath: 'Barra de Pestañas Superior / Pantalla Dividida (Alt + S) / Menú Lateral Contraído',
        title: 'Espacio de Trabajo: Pestañas, Pantalla Dividida (Split Screen) y Atajos',
        summary: 'Trabaja hasta con 10 pantallas simultáneas en pestañas sin perder lo que estás digitando, divide la pantalla en dos paneles con Alt + S y navega en segundos con el teclado y el menú contraído por módulos.',
        outcome: 'Comparar reportes contra capturas, facturar mientras consultas historial o cambiar rápidamente entre módulos sin perder avances sin guardar.',
        duration: '5 min',
        modulePath: '/seguridad/atajos',
        roles: ['Vendedor', 'Jefe Tienda', 'Jefe Pista', 'Supervisor', 'Gerencia', 'Contador', 'Auxiliar', 'Asistente', 'Auditor', 'Operaciones', 'Bodega', 'Produccion', 'Calidad', 'Admin'],
        requiredPermissions: [],
        coverImage: 'dashboard-main.png',
        prerequisites: [
            'Funciona automáticamente para todos los usuarios desde la barra superior del sistema.'
        ],
        steps: [
            {
                title: 'Abrir múltiples Pestañas simultáneas y usar el Menú Contraído por módulos',
                description: 'Al abrir distintas pantallas desde el menú o Ctrl + K se acumulan hasta 10 pestañas arriba sin perder formularios abiertos. Haz clic derecho sobre una pestaña para Fijar, Recargar, Abrir en Pantalla Dividida o Cerrar otras. Si contraes el menú lateral izquierdo, los íconos se agrupan por módulo con submenú flotante (flyout) para ganar más espacio horizontal.',
                image: 'dashboard-main.png',
                annotations: [
                    { n: 1, x: 18.5, y: 6.2, w: 66, h: 4.5, label: 'Barra de Pestañas (hasta 10): conserva estado por pantalla, avisa cambios sin guardar y permite fijar.' },
                    { n: 2, x: 1.1, y: 25, w: 14.8, h: 45, label: 'Menú lateral: al contraerlo agrupa las carpetas en íconos con menú flotante (flyout) por módulo.' },
                    { n: 3, x: 85, y: 6.2, w: 12, h: 4.5, label: 'Botón de Pantalla Dividida (Split Screen) y menú de pestañas abiertas.' }
                ],
                tip: 'Las pestañas con un punto indicador advierten que tienes cambios sin guardar antes de cerrar o recargar.'
            },
            {
                title: 'Dividir en dos paneles (Alt + S) con aislamiento inteligente de atajos (F3 / F4 / F10)',
                description: 'Presiona Alt + S (o el ícono de Split Screen arriba a la derecha) para ver dos pantallas lado a lado y arrastrar su divisor central. Al tener dos módulos abiertos (por ejemplo POS a la izquierda e Historial o Productos a la derecha), los atajos como F3, F4 o F10 actúan únicamente sobre el panel donde hiciste clic o tienes el cursor; alterna entre ambos paneles con Alt + X.',
                image: 'dashboard-main.png',
                annotations: [
                    { n: 1, x: 85, y: 6.2, w: 7, h: 4.5, label: 'Botón Pantalla Dividida (o Alt + S): abre un segundo visor paralelo con selector de pantalla.' },
                    { n: 2, x: 19.5, y: 12, w: 77, h: 78, label: 'En Split Screen cada panel mantiene su foco aislado: F3/F4/F10 solo operan en el panel activo.' }
                ],
                tip: 'También puedes hacer clic derecho sobre cualquier pestaña superior y elegir "Mover a panel derecho/izquierdo" para emparejar dos pantallas al instante.'
            },
            {
                title: 'Atajos de Teclado completos para Pestañas y Pantalla Dividida',
                description: 'Mantén presionado Alt izquierdo por un instante para ver los números 1..8 sobre tus pestañas. Atajos principales: Alt + 1..8 (ir a pestaña N), Alt + 9 (última pestaña), Alt + Q o Alt + ` (alternar última pestaña usada), Alt + RePág / AvPág (anterior / siguiente), Alt + W (cerrar pestaña), Alt + R (recargar solo esa pestaña), Alt + S (dividir pantalla) y Alt + X (cambiar foco izquierdo/derecho).',
                image: 'keyboard-shortcuts.png',
                annotations: [
                    { n: 1, x: 18.7, y: 37.8, w: 28, h: 4.8, label: 'Buscador por tecla (ej. Alt, Split, F3) dentro de Seguridad → Atajos y Trucos.' },
                    { n: 2, x: 85.4, y: 38.4, w: 10.3, h: 3.6, label: 'Pestaña "Navegación Global" con la tabla completa de atajos de pestañas y Split Screen.' }
                ],
                tip: 'Estos atajos usan Alt izquierdo para no chocar con Ctrl + Tab del navegador, Alt + Tab de Windows ni con la arroba o tildes (AltGr).'
            }
        ],
        troubleshooting: [
            { issue: 'Presiono F3 en pantalla dividida y no abre en el POS', fix: 'Asegúrate de hacer clic dentro del panel del POS o presionar Alt + X para pasar el borde de foco activo al panel donde quieres ejecutar F3/F4/F10.' },
            { issue: 'Un atajo con Alt no responde mientras edito en un recuadro', fix: 'Confirma usar Alt izquierdo (no AltGr) y verifica en Seguridad → Atajos y Trucos si ese atajo requiere salir brevemente de un campo de texto.' }
        ]
    },
    {
        slug: 'personalizacion-temas-actualizaciones',
        order: 46,
        category: 'operaciones_admin',
        categoryLabel: 'Pozo, Seguridad y Soporte',
        requiredModule: null,
        menuPath: 'Configuración → Tema y Apariencia / Pop-up de Actualización',
        title: 'Tema y Apariencia (Color SIPE / Modos Visuales) y Actualizaciones Seguras',
        summary: 'Elige tu tema visual personal (Color SIPE, Modo Claro, Modo Oscuro, Lectura Cálida Sepia, Azul Medianoche o Personalizado) y entiende cómo operan las actualizaciones seguras sin perder datos.',
        outcome: 'Trabajar con mayor comodidad visual según tu entorno y aplicar nuevas versiones del sistema de forma segura sin interrumpir facturación en curso.',
        duration: '4 min',
        modulePath: '/configuracion/tema',
        roles: ['Vendedor', 'Jefe Tienda', 'Jefe Pista', 'Supervisor', 'Gerencia', 'Contador', 'Auxiliar', 'Asistente', 'Auditor', 'Operaciones', 'Bodega', 'Produccion', 'Calidad', 'Admin'],
        requiredPermissions: [],
        coverImage: 'cfg-tema.png',
        prerequisites: [
            'Todos los roles tienen acceso a Configuración → Tema y Apariencia para elegir su preferencia visual.'
        ],
        steps: [
            {
                title: 'Personalizar tu apariencia visual en Configuración → Tema y Apariencia',
                description: 'Ingresa a Configuración → Tema y Apariencia (disponible para todos los usuarios). Selecciona entre "Color SIPE" (identidad clásica), "Modo Claro", "Modo Oscuro", "Lectura Cálida (Sepia)", "Azul Medianoche" o "Personalizado por Colores" con validación automática de contraste WCAG. Los administradores además pueden pulsar "Guardar para la Empresa" o "Restablecer Color SIPE".',
                image: 'cfg-tema.png',
                annotations: [
                    { n: 1, x: 64.4, y: 24.7, w: 25.7, h: 3.9, label: 'Controles "Restablecer Color SIPE" y "Guardar para la Empresa" (administradores).' },
                    { n: 2, x: 22.6, y: 49, w: 69.1, h: 25.8, label: 'Temas principales: Color SIPE Oficial, Modo Claro y Modo Oscuro.' },
                    { n: 3, x: 22.6, y: 76.6, w: 69.1, h: 23.4, label: 'Modos avanzados: Lectura Cálida (Sepia), Azul Medianoche y Personalizado por Colores.' }
                ],
                tip: 'Lectura Cálida (Sepia) filtra la luz azul y es ideal para largas jornadas revisando contabilidad, planillas o libros de IVA.'
            },
            {
                title: 'Aplicar Actualizaciones Seguras sin perder información en trabajo',
                description: 'Cuando se publica una mejora, verás en la parte inferior el aviso "Actualización disponible" con el resumen breve de qué incluye esa versión. Antes de habilitar la recarga, el sistema verifica automáticamente que Backend, MySQL y DTE API estén compilados y listos; además segmenta la entrega por empresa/rol y protege tus datos sin guardar en ventas/formularios antes de recargar.',
                image: 'dashboard-main.png',
                annotations: [
                    { n: 1, x: 69.5, y: 1.3, w: 28, h: 4.5, label: 'La recarga de actualización conserva tus borradores locales y verifica que la API esté lista.' },
                    { n: 2, x: 19.5, y: 12, w: 77, h: 68, label: 'En roles operativos como Ventas el sistema evita interrumpir una factura en proceso y muestra el resumen de cambios.' }
                ],
                tip: 'Si estás en medio de un cobro en POS cuando aparece la notificación, puedes pulsar "Más tarde" o terminar tu ticket y actualizar al instante.'
            }
        ],
        troubleshooting: [
            { issue: 'El botón de actualizar tarda unos segundos antes de recargar', fix: 'Es normal: la puerta de verificación espera a que el servidor termine de reiniciar sus servicios y la API DTE responda saludable para evitar pantallas en blanco.' },
            { issue: 'Quiero volver a los colores originales del sistema', fix: 'Entra a Configuración → Tema y Apariencia y selecciona la tarjeta "Color SIPE" (o pulsa "Restablecer Color SIPE").' }
        ]
    },
    {
        slug: 'comida-vista-impresion-directa-pos',
        order: 47,
        category: 'tienda',
        categoryLabel: 'Tienda y POS',
        requiredModule: 'sales',
        menuPath: 'Ventas → Comida a la Vista / Catálogos → Productos / Sistema → POS',
        title: 'Comida a la Vista en POS, Etiquetas A4 y Agente de Impresión Directa',
        summary: 'Crea menús visuales por categorías de "Comida a la Vista" para tocar con 1 clic en el POS, imprime etiquetas en hoja A4/PDF por lotes y configura la impresión térmica directa con el Agente Local.',
        outcome: 'Agilizar ventas de comida preparada sin escanear códigos, etiquetar estantería/productos en formato A4 y disparar tickets térmicos sin diálogo de impresión.',
        duration: '5 min',
        modulePath: '/ventas/comida-vista',
        roles: ['Jefe Tienda', 'Vendedor', 'Supervisor', 'Gerencia', 'Operaciones', 'Bodega', 'Admin'],
        requiredPermissions: ['manage_comida_vista', 'manage_pos_terminal', 'manage_pos'],
        coverImage: 'sales-comida-vista.png',
        prerequisites: [
            'Tener creados en Catálogos → Productos los platillos o artículos a incluir y asignados con precio a la sucursal.'
        ],
        steps: [
            {
                title: 'Organizar Secciones y usar el Panel Rápido de Comida a la Vista en POS',
                description: 'En Ventas → Comida a la Vista selecciona la sucursal arriba a la derecha, crea secciones con "+ Nueva Sección" y agrega los productos correspondientes; usa "Vista Previa POS" para verificar cómo lo verá el cajero. Ya en el Punto de Venta (POS) el botón de Comida a la Vista permite alternar vista Lista o Cuadrícula, elegir tamaños S / M / L compactos y fijarlo (Pin) para mantenerlo siempre abierto.',
                image: 'sales-comida-vista.png',
                annotations: [
                    { n: 1, x: 75.2, y: 11.5, w: 22.6, h: 4.1, label: 'Filtro por Sucursal y botón "Vista Previa POS" para probar el menú visual.' },
                    { n: 2, x: 18.7, y: 25.5, w: 24, h: 4.2, label: 'Panel "Secciones del Menú" y botón "Nueva Sección" para agrupar desayunos, combos o bebidas.' }
                ],
                tip: 'Si una caja atiende principalmente comida preparada, activa el botón Fijar (Pin) dentro del POS para agregar platillos con un solo toque.'
            },
            {
                title: 'Configurar el Agente Local de Impresión Directa y probar tirilla en POS',
                description: 'En Sistema → Puntos de Venta (POS) edita la terminal deseada y registra el nombre exacto de su impresora térmica local y ancho de papel. Con el Agente Local de Impresión Directa instalado y auto-actualizable en la PC de caja, puedes lanzar una impresión de prueba y emitir tickets automáticos sin abrir la ventana de impresión del navegador.',
                image: 'sys-pos.png',
                annotations: [
                    { n: 1, x: 19.5, y: 20.1, w: 77.2, h: 40, label: 'Configuración de Impresora y parámetros de impresión directa en cada Punto de Venta (POS).' },
                    { n: 2, x: 86, y: 11.6, w: 10.9, h: 5, label: 'Botón "Nuevo POS" o acciones de edición por caja para asociar impresora.' }
                ],
                tip: 'Verifica en la terminal que el papel térmico coincida con la configuración de impresora para que la tirilla corte al tamaño exacto.'
            },
            {
                title: 'Imprimir Etiquetas en Hoja A4, Lotes Múltiples y Exportación PDF',
                description: 'Desde Catálogos → Productos haz clic en "Imprimir Etiquetas" arriba (o en el ícono de impresora de cualquier fila). El renovado generador soporta modo hoja A4 con cuadrícula configurable, armado de lotes combinando múltiples productos y descarga directa en PDF lista para imprimir en papel adhesivo o estándar.',
                image: 'products-list.png',
                annotations: [
                    { n: 1, x: 72.9, y: 11.5, w: 12.1, h: 3.9, label: 'Botón "Imprimir Etiquetas" para armar lotes múltiples en hoja A4 o exportar PDF.' },
                    { n: 2, x: 86.9, y: 26.6, w: 1.6, h: 2.6, label: 'Acceso directo por fila para imprimir etiqueta individual de ese artículo.' }
                ],
                tip: 'Usa los lotes múltiples cuando recibas mercadería variada para imprimir todas las viñetas de góndola en una sola hoja A4.'
            }
        ],
        troubleshooting: [
            { issue: 'Un producto no aparece en Comida a la Vista en el POS', fix: 'Confirma que el ítem pertenezca a la misma Sucursal de la caja y que el producto esté Activo.' },
            { issue: 'El ticket térmico sale en diálogo del navegador en lugar de imprimir directo', fix: 'Revisa que el Agente Local de Impresión Directa esté corriendo en la PC de caja y que el nombre de impresora coincida en Sistema → Puntos de Venta.' }
        ]
    }
];

module.exports = NOVEDADES_PRODUCTIVIDAD_TUTORIALS;
