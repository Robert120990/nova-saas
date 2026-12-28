# SIPE Agent Unificado (Cero Configuración)

Un solo conector automático para instalar en **todas las PCs** de una sucursal o estación de servicio.

## Cómo funciona (100% automático)
1. Descargue el paquete `.zip` de la sucursal desde **SIPE Web → Configuración → Agentes y Conectores**.
2. Descomprima y ejecute **`instalar-sipe-agent.bat`** en cada PC (cajas POS y oficina).
3. El agente:
   - Genera automáticamente un identificador único por PC (`machine-id.txt`).
   - Activa **Impresión POS (`127.0.0.1:18181`)** localmente en cada PC.
   - Se conecta al servidor SIPE por WebSocket seguro (`/ws/sipe-agent`).
   - El servidor descubre qué servicios existen en esa sucursal (**Fusion FFC**, **Cámaras CCTV**, **Biométrico ZKTeco**) y elige automáticamente **1 sola PC líder (`ACTIVE`)** mientras las demás permanecen en **`STANDBY`** (cero tráfico, cero duplicación, sin expulsiones entre PCs).
   - Si la PC líder se apaga, el servidor promueve automáticamente a otra PC conectada en segundos (**failover automático**).
   - Tanto el núcleo como todos los módulos se **auto-actualizan** con verificación SHA-256 y validación sintáctica (`node --check`).
