let dirtyPages = {}; // { [pageKey]: { tabId: string | null } }
const listeners = new Set();

const notifyListeners = () => {
    listeners.forEach((listener) => {
        try {
            listener();
        } catch {
            /* ignore listener errors */
        }
    });
};

export const setDirty = (pageKey, isDirty, tabId = null) => {
    if (!pageKey) return;
    if (isDirty) {
        const prev = dirtyPages[pageKey];
        const normalizedTabId = tabId || null;
        if (!prev || prev.tabId !== normalizedTabId) {
            dirtyPages[pageKey] = { tabId: normalizedTabId };
            notifyListeners();
        }
    } else if (dirtyPages[pageKey]) {
        delete dirtyPages[pageKey];
        notifyListeners();
    }
};

export const isAnyDirty = () => Object.keys(dirtyPages).length > 0;

export const getDirtyPages = () => Object.keys(dirtyPages);

export const isTabDirty = (tabId) => {
    if (!tabId) return false;
    return Object.values(dirtyPages).some((entry) => entry?.tabId === tabId);
};

export const getDirtyTabIds = () => {
    const ids = new Set();
    Object.values(dirtyPages).forEach((entry) => {
        if (entry?.tabId) ids.add(entry.tabId);
    });
    return ids;
};

export const clearTabDirty = (tabId) => {
    if (!tabId) return;
    let changed = false;
    Object.keys(dirtyPages).forEach((key) => {
        if (dirtyPages[key]?.tabId === tabId) {
            delete dirtyPages[key];
            changed = true;
        }
    });
    if (changed) notifyListeners();
};

export const clearAllDirty = () => {
    if (Object.keys(dirtyPages).length > 0) {
        dirtyPages = {};
        notifyListeners();
    }
};

export const subscribeDirty = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

// Protección global nativa contra recarga accidental o cierre de pestaña cuando hay datos sin guardar
if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', (e) => {
        if (isAnyDirty()) {
            e.preventDefault();
            e.returnValue = '';
            return '';
        }
    });
}
