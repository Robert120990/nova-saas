// Utilidades matemáticas de color, paleta oficial Color SIPE y temas visuales (admin.sipesv.com / SIPEOFI)

export const DEFAULT_THEME = 'sipe';

export const DEFAULT_CUSTOM_CONFIG = {
    base: 'dark',
    primaryColor: '#4f46e5',
};

export function hexToRgb(hex) {
    if (!hex) return { r: 79, g: 70, b: 229 };
    let clean = String(hex).replace('#', '').trim();
    if (clean.length === 3) {
        clean = clean.split('').map(c => c + c).join('');
    }
    const num = parseInt(clean, 16);
    if (Number.isNaN(num)) return { r: 79, g: 70, b: 229 };
    return {
        r: (num >> 16) & 255,
        g: (num >> 8) & 255,
        b: num & 255,
    };
}

export function getLuminance(r, g, b) {
    const a = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
}

export function getContrastRatio(hex1, hex2) {
    const c1 = hexToRgb(hex1);
    const c2 = hexToRgb(hex2);
    const l1 = getLuminance(c1.r, c1.g, c1.b);
    const l2 = getLuminance(c2.r, c2.g, c2.b);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
}

export function adjustBrightness(hex, percent) {
    const rgb = hexToRgb(hex);
    const amount = Math.round(2.55 * percent);
    const r = Math.min(255, Math.max(0, rgb.r + amount));
    const g = Math.min(255, Math.max(0, rgb.g + amount));
    const b = Math.min(255, Math.max(0, rgb.b + amount));
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export const THEMES = [
    {
        id: 'sipe',
        name: 'Color SIPE',
        tagline: 'Identidad Oficial sys.sipesv.com',
        description: 'Tema clásico oficial de SIPE-WEB: barra lateral y superior azul marino oscuro (#0c1524 / #0f172a), espacio de trabajo claro (#f8fafc) y acento Índigo (#4f46e5).',
        icon: 'Layers',
        palette: ['#0c1524', '#f8fafc', '#ffffff', '#4f46e5'],
        isDark: false,
        isOfficial: true,
    },
    {
        id: 'light',
        name: 'Modo Claro',
        tagline: 'Luz Diurna & Alto Contraste',
        description: 'Entorno luminoso completo (#f8fafc) con tarjetas blancas puras, texto carbón nítido (#0f172a) y acento Azul SIPE (#2563eb). Ideal para oficinas y luz natural.',
        icon: 'Sun',
        palette: ['#f8fafc', '#ffffff', '#0f172a', '#2563eb'],
        isDark: false,
    },
    {
        id: 'dark',
        name: 'Modo Oscuro',
        tagline: 'Pizarra Noche & Descanso Visual',
        description: 'Fondo pizarra azulada (#0f172a) con tarjetas grafito (#1e293b) y tipografía suave (#f8fafc). Descanso visual supremo sin fatiga ni reflejos.',
        icon: 'Moon',
        palette: ['#0f172a', '#1e293b', '#f8fafc', '#3b82f6'],
        isDark: true,
    },
    {
        id: 'warm',
        name: 'Lectura Cálida (Sepia)',
        tagline: 'Anti-Fatiga & Filtro Luz Azul',
        description: 'Inspirado en e-readers y papel natural (#fbf7ee). Filtra la luz azul y protege la vista en jornadas extensas de análisis contable y facturación.',
        icon: 'Sparkles',
        palette: ['#fbf7ee', '#fffdf8', '#292524', '#c2410c'],
        isDark: false,
    },
    {
        id: 'midnight',
        name: 'Azul Medianoche',
        tagline: 'Cobalto Profundo & Claridad Ejecutiva',
        description: 'Fondo abisal marino (#060e1a) con acentos cian zafiro (#38bdf8). Máxima sofisticación con un ratio de contraste superior.',
        icon: 'Compass',
        palette: ['#060e1a', '#0d1b2e', '#f0f6fc', '#38bdf8'],
        isDark: true,
    },
    {
        id: 'custom',
        name: 'Personalizado por Colores',
        tagline: 'Tu Paleta & Acento a Medida',
        description: 'Configura tu propio entorno. Elige tu tono base (Oscuro, Claro, Medianoche u OLED) y tu color de acento con cálculo dinámico de contraste WCAG.',
        icon: 'Palette',
        palette: ['#1e293b', '#4f46e5', '#f8fafc', '#10b981'],
        isDark: true,
        isCustom: true,
    },
];

export const VALID_THEME_IDS = new Set(THEMES.map(t => t.id));

export const CUSTOM_BASES = [
    {
        id: 'dark',
        name: 'Pizarra Oscura',
        bg: '#0f172a',
        surface: '#162032',
        cardBg: '#1e293b',
        sidebar: '#0b1120',
        navbar: '#090f1d',
        text: '#f8fafc',
        textSecondary: '#cbd5e1',
        textMuted: '#94a3b8',
        border: '#334155',
        borderStrong: '#475569',
        inputBg: '#0f172a',
        isDark: true,
    },
    {
        id: 'light',
        name: 'Luz Suave',
        bg: '#f8fafc',
        surface: '#f1f5f9',
        cardBg: '#ffffff',
        sidebar: '#ffffff',
        navbar: '#ffffff',
        text: '#0f172a',
        textSecondary: '#334155',
        textMuted: '#64748b',
        border: '#e2e8f0',
        borderStrong: '#cbd5e1',
        inputBg: '#f8fafc',
        isDark: false,
    },
    {
        id: 'midnight',
        name: 'Medianoche',
        bg: '#060e1a',
        surface: '#0a1628',
        cardBg: '#0d1b2e',
        sidebar: '#040a14',
        navbar: '#040a14',
        text: '#f0f6fc',
        textSecondary: '#c9d7ea',
        textMuted: '#8da2c0',
        border: '#1e3557',
        borderStrong: '#2c4c7a',
        inputBg: '#081222',
        isDark: true,
    },
    {
        id: 'oled',
        name: 'Negro OLED',
        bg: '#000000',
        surface: '#0a0a0c',
        cardBg: '#121215',
        sidebar: '#050507',
        navbar: '#050507',
        text: '#f8fafc',
        textSecondary: '#d4d4d8',
        textMuted: '#a1a1aa',
        border: '#27272a',
        borderStrong: '#3f3f46',
        inputBg: '#09090b',
        isDark: true,
    },
];

export const ACCENT_PRESETS = [
    { name: 'Índigo SIPE', hex: '#4f46e5' },
    { name: 'Azul SIPE', hex: '#2563eb' },
    { name: 'Esmeralda', hex: '#059669' },
    { name: 'Violeta Real', hex: '#7c3aed' },
    { name: 'Ámbar Solar', hex: '#d97706' },
    { name: 'Rubí / Carmín', hex: '#e11d48' },
    { name: 'Cian Neón', hex: '#0891b2' },
    { name: 'Naranja Fuego', hex: '#ea580c' },
    { name: 'Verde Menta', hex: '#10b981' },
    { name: 'Fucsia Neón', hex: '#d946ef' },
    { name: 'Pizarra', hex: '#334155' },
];

const CUSTOM_CSS_PROPS = [
    '--sipe-primary',
    '--sipe-primary-hover',
    '--sipe-primary-rgb',
    '--sipe-primary-text',
    '--sipe-primary-soft',
    '--sipe-primary-border',
    '--sipe-bg',
    '--sipe-surface',
    '--sipe-card',
    '--sipe-sidebar',
    '--sipe-sidebar-border',
    '--sipe-sidebar-text',
    '--sipe-navbar',
    '--sipe-navbar-text',
    '--sipe-text',
    '--sipe-text-secondary',
    '--sipe-text-muted',
    '--sipe-border',
    '--sipe-border-strong',
    '--sipe-hover',
    '--sipe-input-bg',
];

export function isDarkTheme(themeId, customConfig) {
    if (themeId === 'dark' || themeId === 'midnight') return true;
    if (themeId === 'custom') {
        const baseId = customConfig?.base || DEFAULT_CUSTOM_CONFIG.base;
        const baseDef = CUSTOM_BASES.find(b => b.id === baseId) || CUSTOM_BASES[0];
        return Boolean(baseDef.isDark);
    }
    return false;
}

export function clearCustomThemeCSS() {
    if (typeof document === 'undefined') return;
    const rootStyle = document.documentElement.style;
    CUSTOM_CSS_PROPS.forEach(prop => rootStyle.removeProperty(prop));
    rootStyle.removeProperty('color-scheme');
}

export function applyCustomThemeCSS(customConfig) {
    if (typeof document === 'undefined') return;
    const config = { ...DEFAULT_CUSTOM_CONFIG, ...(customConfig || {}) };
    const baseDef = CUSTOM_BASES.find(b => b.id === config.base) || CUSTOM_BASES[0];
    const primary = config.primaryColor || DEFAULT_CUSTOM_CONFIG.primaryColor;
    const primaryHover = baseDef.isDark ? adjustBrightness(primary, 12) : adjustBrightness(primary, -12);
    const whiteContrast = getContrastRatio(primary, '#ffffff');
    const primaryText = whiteContrast >= 4.2 ? '#ffffff' : '#0f172a';
    const rgb = hexToRgb(primary);
    const primaryRgb = `${rgb.r}, ${rgb.g}, ${rgb.b}`;

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--sipe-primary', primary);
    rootStyle.setProperty('--sipe-primary-hover', primaryHover);
    rootStyle.setProperty('--sipe-primary-rgb', primaryRgb);
    rootStyle.setProperty('--sipe-primary-text', primaryText);
    rootStyle.setProperty('--sipe-primary-soft', `rgba(${primaryRgb}, ${baseDef.isDark ? '0.18' : '0.10'})`);
    rootStyle.setProperty('--sipe-primary-border', `rgba(${primaryRgb}, ${baseDef.isDark ? '0.42' : '0.28'})`);
    rootStyle.setProperty('--sipe-bg', baseDef.bg);
    rootStyle.setProperty('--sipe-surface', baseDef.surface);
    rootStyle.setProperty('--sipe-card', baseDef.cardBg);
    rootStyle.setProperty('--sipe-sidebar', baseDef.sidebar);
    rootStyle.setProperty('--sipe-sidebar-border', baseDef.border);
    rootStyle.setProperty('--sipe-sidebar-text', baseDef.textSecondary);
    rootStyle.setProperty('--sipe-navbar', baseDef.navbar);
    rootStyle.setProperty('--sipe-navbar-text', baseDef.text);
    rootStyle.setProperty('--sipe-text', baseDef.text);
    rootStyle.setProperty('--sipe-text-secondary', baseDef.textSecondary);
    rootStyle.setProperty('--sipe-text-muted', baseDef.textMuted);
    rootStyle.setProperty('--sipe-border', baseDef.border);
    rootStyle.setProperty('--sipe-border-strong', baseDef.borderStrong);
    rootStyle.setProperty('--sipe-hover', baseDef.isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.05)');
    rootStyle.setProperty('--sipe-input-bg', baseDef.inputBg);
    rootStyle.setProperty('color-scheme', baseDef.isDark ? 'dark' : 'light');
}

export function applyThemeToDocument(themeId, customConfig) {
    if (typeof document === 'undefined') return;
    const validTheme = VALID_THEME_IDS.has(themeId) ? themeId : DEFAULT_THEME;
    const dark = isDarkTheme(validTheme, customConfig);
    const root = document.documentElement;

    root.setAttribute('data-theme', validTheme);
    root.setAttribute('data-theme-mode', dark ? 'dark' : 'light');
    if (dark) {
        root.classList.add('dark');
    } else {
        root.classList.remove('dark');
    }

    if (validTheme === 'custom') {
        applyCustomThemeCSS(customConfig);
    } else {
        clearCustomThemeCSS();
    }
}
