export function triggerFileDownload(href, filename, revokeAfterMs = 0) {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeAfterMs > 0) {
        setTimeout(() => {
            try { URL.revokeObjectURL(href); } catch { /* ignore */ }
        }, revokeAfterMs);
    }
}

export async function extractBlobErrorMessage(err, fallback = 'No se pudo completar la descarga') {
    const data = err?.response?.data;
    if (data instanceof Blob) {
        try {
            const text = await data.text();
            const parsed = JSON.parse(text);
            if (parsed?.message) return parsed.message;
            if (parsed?.error) return parsed.error;
        } catch {
            // Blob no era JSON válido
        }
    }
    if (data?.message) return data.message;
    if (data?.error) return data.error;
    return fallback;
}
