import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
    THEMES,
    VALID_THEME_IDS,
    DEFAULT_THEME,
    DEFAULT_CUSTOM_CONFIG,
    applyThemeToDocument,
} from '../utils/themeUtils';

const STORAGE_THEME_KEY = 'sipe_theme';
const STORAGE_CUSTOM_KEY = 'sipe_custom_theme';
const STORAGE_USER_CHOSEN_KEY = 'sipe_theme_user_chosen';

const ThemeContext = createContext(null);

export const useTheme = () => {
    const ctx = useContext(ThemeContext);
    if (!ctx) {
        return {
            theme: DEFAULT_THEME,
            setTheme: () => {},
            customConfig: DEFAULT_CUSTOM_CONFIG,
            setCustomConfig: () => {},
            resetToDefault: () => {},
            syncCompanyDefault: () => {},
            currentThemeMeta: THEMES[0],
        };
    }
    return ctx;
};

function readInitialTheme() {
    try {
        const stored = localStorage.getItem(STORAGE_THEME_KEY);
        return VALID_THEME_IDS.has(stored) ? stored : DEFAULT_THEME;
    } catch {
        return DEFAULT_THEME;
    }
}

function readInitialCustomConfig() {
    try {
        const raw = localStorage.getItem(STORAGE_CUSTOM_KEY);
        if (!raw) return DEFAULT_CUSTOM_CONFIG;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object'
            ? { ...DEFAULT_CUSTOM_CONFIG, ...parsed }
            : DEFAULT_CUSTOM_CONFIG;
    } catch {
        return DEFAULT_CUSTOM_CONFIG;
    }
}

export const ThemeProvider = ({ children }) => {
    const [theme, setThemeState] = useState(readInitialTheme);
    const [customConfig, setCustomConfigState] = useState(readInitialCustomConfig);

    // Aplicar de inmediato en montaje y ante cualquier cambio
    useEffect(() => {
        applyThemeToDocument(theme, customConfig);
        try {
            localStorage.setItem(STORAGE_THEME_KEY, theme);
            localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(customConfig));
        } catch {
            // Ignorar errores de cuota en modo privado
        }
    }, [theme, customConfig]);

    const setTheme = useCallback((nextTheme) => {
        const resolved = VALID_THEME_IDS.has(nextTheme) ? nextTheme : DEFAULT_THEME;
        setThemeState(resolved);
        try {
            localStorage.setItem(STORAGE_USER_CHOSEN_KEY, '1');
        } catch {
            // noop
        }
    }, []);

    const setCustomConfig = useCallback((nextConfig) => {
        setCustomConfigState((prev) => {
            const resolved = typeof nextConfig === 'function' ? nextConfig(prev) : nextConfig;
            return { ...DEFAULT_CUSTOM_CONFIG, ...(resolved || {}) };
        });
        try {
            localStorage.setItem(STORAGE_USER_CHOSEN_KEY, '1');
        } catch {
            // noop
        }
    }, []);

    const resetToDefault = useCallback(() => {
        setThemeState(DEFAULT_THEME);
        setCustomConfigState(DEFAULT_CUSTOM_CONFIG);
        try {
            localStorage.setItem(STORAGE_THEME_KEY, DEFAULT_THEME);
            localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(DEFAULT_CUSTOM_CONFIG));
            localStorage.removeItem(STORAGE_USER_CHOSEN_KEY);
        } catch {
            // noop
        }
    }, []);

    const syncCompanyDefault = useCallback((preset, customJson, force = false) => {
        try {
            const userChosen = localStorage.getItem(STORAGE_USER_CHOSEN_KEY) === '1';
            if (userChosen && !force) return;
        } catch {
            // noop
        }

        const resolvedPreset = VALID_THEME_IDS.has(preset) ? preset : DEFAULT_THEME;
        setThemeState(resolvedPreset);
        if (customJson && typeof customJson === 'object') {
            setCustomConfigState({ ...DEFAULT_CUSTOM_CONFIG, ...customJson });
        }
    }, []);

    const currentThemeMeta = useMemo(
        () => THEMES.find(t => t.id === theme) || THEMES[0],
        [theme]
    );

    const value = useMemo(() => ({
        theme,
        setTheme,
        customConfig,
        setCustomConfig,
        resetToDefault,
        syncCompanyDefault,
        currentThemeMeta,
    }), [theme, setTheme, customConfig, setCustomConfig, resetToDefault, syncCompanyDefault, currentThemeMeta]);

    return (
        <ThemeContext.Provider value={value}>
            {children}
        </ThemeContext.Provider>
    );
};
