# Conector Local CCTV (`go2rtc`) — SIPE Web NovaSaaS

Conector ultraliviano para transmitir video en vivo (**fMP4/MSE**, con fallback **MJPEG**) y reproducción de grabaciones (**Playback RTSP**) desde DVRs/NVRs **Hikvision, Dahua, XMEye y ONVIF** hacia `https://sys.sipesv.com` **sin Internet Explorer, sin ActiveX y sin abrir puertos en el router**.

## Requisitos
- PC Windows en la misma red local (`192.168.1.x`) que los grabadores.
- **Node.js v22 LTS** o superior instalado.
- Acceso saliente HTTPS/WSS a `sys.sipesv.com`.

## Instalación rápida
1. Descargue el paquete `.ZIP` preconfigurado desde **SIPE Web → Seguridad → Cámaras / Monitoreo → Configuración → Instalar / Descargar Agente**.
2. Extraiga el archivo en una carpeta permanente (ej. `C:\SIPE-Camera-Agent`).
3. Ejecute `instalar-agente-camaras.bat` (descarga automáticamente `go2rtc.exe`, configura inicio automático en Windows y arranca el conector).
4. Verifique en SIPE Web que el indicador del conector de la sucursal aparezca **En línea**.

## Seguridad y consumo
- `go2rtc` escucha únicamente en `127.0.0.1:1984` (no expuesto a la LAN ni a Internet).
- Las credenciales de cada DVR se guardan cifradas con **AES-256-GCM** en la base de datos de SIPE y nunca viajan al navegador.
- Consumo **bajo demanda**: `0 KB/s` cuando ningún usuario está visualizando cámaras.
