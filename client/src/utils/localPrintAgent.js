/**
 * Cliente HTTP para comunicarse con el Agente Local de Impresión POS en 127.0.0.1.
 * Cada computadora de caja ejecuta su propia instancia con su propio config.json.
 */

const PORT_STORAGE_KEY = 'sipe_print_agent_port';
const AUTO_PRINT_STORAGE_KEY = 'sipe_pos_local_auto_print';
const DEFAULT_PORT = 18181;

export function getPrintAgentPort() {
    try {
        const stored = localStorage.getItem(PORT_STORAGE_KEY);
        const parsed = parseInt(stored, 10);
        if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
            return parsed;
        }
    } catch {
        // ignorar errores de storage
    }
    return DEFAULT_PORT;
}

export function getPrintAgentBaseUrl() {
    return `http://127.0.0.1:${getPrintAgentPort()}`;
}

export function getLocalAutoPrintPref() {
    try {
        const val = localStorage.getItem(AUTO_PRINT_STORAGE_KEY);
        if (val === null) return true; // Activo por defecto cuando el agente local está corriendo
        return val === 'true' || val === '1';
    } catch {
        return true;
    }
}

export function setLocalAutoPrintPref(enabled) {
    try {
        localStorage.setItem(AUTO_PRINT_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
        // ignorar
    }
}

async function fetchAgent(path, options = {}, timeoutMs = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(`${getPrintAgentBaseUrl()}${path}`, {
            ...options,
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                ...(options.headers || {})
            }
        });

        const text = await response.text();
        let data = {};
        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            data = { raw: text };
        }

        if (!response.ok) {
            throw new Error(data?.error || data?.message || `Error HTTP ${response.status}`);
        }
        return data;
    } finally {
        clearTimeout(timer);
    }
}

export async function checkPrintAgentHealth({ timeoutMs = 1500 } = {}) {
    try {
        const data = await fetchAgent('/health', { method: 'GET' }, timeoutMs);
        return {
            online: Boolean(data?.ok),
            ...data
        };
    } catch (error) {
        return {
            online: false,
            error: error?.name === 'AbortError' ? 'Tiempo de espera agotado' : (error?.message || 'Agente desconectado')
        };
    }
}

export async function getLocalPrinters({ timeoutMs = 15000 } = {}) {
    return fetchAgent('/printers', { method: 'GET' }, timeoutMs);
}

export async function updateLocalAgentConfig(partialConfig) {
    return fetchAgent('/config', {
        method: 'PUT',
        body: JSON.stringify(partialConfig || {})
    }, 5000);
}

export async function printViaLocalAgent({
    html,
    printerName,
    copies = 1,
    paperWidthMm,
    overrideLocalPrinter = false,
    title = 'Ticket DTE SIPE',
    timeoutMs = 35000
}) {
    try {
        const result = await fetchAgent('/print', {
            method: 'POST',
            body: JSON.stringify({
                html,
                printerName: printerName || undefined,
                copies,
                paperWidthMm,
                overrideLocalPrinter,
                title
            })
        }, timeoutMs);
        return { success: true, ...result };
    } catch (error) {
        return {
            success: false,
            error: error?.name === 'AbortError'
                ? 'La impresora tardó demasiado en responder'
                : (error?.message || 'No se pudo conectar con el agente local de impresión')
        };
    }
}

export async function sendTestPrintViaLocalAgent({ printerName, overrideLocalPrinter = false, paperWidthMm } = {}) {
    return fetchAgent('/test-print', {
        method: 'POST',
        body: JSON.stringify({
            printerName: printerName || undefined,
            overrideLocalPrinter,
            paperWidthMm: paperWidthMm || undefined
        })
    }, 35000);
}

export async function triggerLocalAgentUpdate() {
    return fetchAgent('/check-update', {
        method: 'POST',
        body: JSON.stringify({})
    }, 15000);
}
