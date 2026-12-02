# Agente Local de Impresión Directa POS — SIPE WEB

Permite imprimir tickets DTE de forma **instantánea y silenciosa** desde cualquier navegador (`https://sys.sipesv.com` o local) directo hacia la impresora configurada en cada computadora de caja, conservando exactamente las dimensiones y diseño del ticket (`72mm` / `80mm` o `58mm`).

## Ventajas clave
- **Múltiples cajas en la misma sucursal:** Cada computadora ejecuta su propio agente en `http://127.0.0.1:18181` leyendo su propio `config.json`. La Caja 1 siempre imprime en la impresora 1 y la Caja 2 en la impresora 2.
- **Sin `F10` + `Enter`:** Al cobrar la venta en el POS, el ticket se imprime automático en segundo plano y la terminal queda limpia y lista para la siguiente venta.
- **Cero dependencias npm / Java / certificados QZ:** Solo requiere **Node.js LTS** y **Microsoft Edge o Google Chrome** (ya incluidos en Windows 10/11).
- **Auto-actualizable:** Al arrancar (y cada 60 minutos), consulta `/api/print-agent/version` en el servidor SIPE, descarga la nueva versión si existe, valida su SHA-256 y se reinicia sin tocar `config.json`.

## Instalación rápida en cada PC de caja
1. Extrae los archivos en una carpeta fija, por ejemplo `C:\sipe-print-agent\`.
2. Haz doble clic en **`instalar-agente-impresion.bat`**.
3. Selecciona el número de la impresora conectada a esa caja (ej. `EPSON TM-m30III Receipt`).
4. ¡Listo! Quedará corriendo oculto en segundo plano y arrancará solo al encender Windows.

## Cambiar impresora o hacer prueba
Puedes cambiar la impresora desde:
- El sistema web: **Configuración → Agentes y Conectores** (en esa misma PC).
- O editando `config.json` y ejecutando `detener-agente.bat` + `run-hidden.vbs`.
