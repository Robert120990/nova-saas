import { Sliders, Check, CheckCircle2 } from 'lucide-react';
import {
    CUSTOM_BASES,
    ACCENT_PRESETS,
    DEFAULT_CUSTOM_CONFIG,
    getContrastRatio,
} from '../../utils/themeUtils';

const ThemeCustomPanel = ({ customConfig, onUpdateBase, onUpdateColor }) => {
    const activeBaseId = customConfig?.base || DEFAULT_CUSTOM_CONFIG.base;
    const customPrimary = customConfig?.primaryColor || DEFAULT_CUSTOM_CONFIG.primaryColor;
    const customBase = CUSTOM_BASES.find(b => b.id === activeBaseId) || CUSTOM_BASES[0];
    const contrastRatio = getContrastRatio(customPrimary, customBase.bg).toFixed(1);
    const isWcagCompliant = parseFloat(contrastRatio) >= 3.0;

    return (
        <div className="bg-white rounded-2xl border-2 border-indigo-200 shadow-sm p-6 space-y-5 animate-in fade-in duration-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Sliders size={18} className="text-indigo-600" />
                    <span>Personalizador de Paleta y Contrastes</span>
                </div>

                <div
                    data-theme-preserve="true"
                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full self-start sm:self-auto ${
                        isWcagCompliant
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                >
                    <CheckCircle2 size={14} />
                    <span>
                        Contraste {isWcagCompliant ? 'Óptimo (WCAG)' : 'Bajo'} ({contrastRatio}:1)
                    </span>
                </div>
            </div>

            {/* 1. Tono Base */}
            <div className="space-y-2.5">
                <label className="block text-[11px] font-bold text-slate-500 uppercase">
                    1. Tono Base de Fondo
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-theme-preserve="true">
                    {CUSTOM_BASES.map((base) => {
                        const isBaseActive = activeBaseId === base.id;
                        return (
                            <button
                                key={base.id}
                                type="button"
                                onClick={() => onUpdateBase(base.id)}
                                style={{
                                    backgroundColor: base.bg,
                                    color: base.text,
                                    borderColor: isBaseActive ? customPrimary : base.border,
                                    boxShadow: isBaseActive ? `0 0 0 2px ${customPrimary}` : 'none',
                                }}
                                className="px-3.5 py-2.5 rounded-xl border-2 text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer"
                            >
                                <span
                                    style={{
                                        backgroundColor: base.cardBg,
                                        borderColor: base.borderStrong,
                                    }}
                                    className="w-3.5 h-3.5 rounded-full border shrink-0"
                                />
                                <span>{base.name}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* 2. Color Principal / Acento */}
            <div className="space-y-2.5">
                <label className="block text-[11px] font-bold text-slate-500 uppercase">
                    2. Color Principal / Acento
                </label>
                <div className="flex flex-wrap items-center gap-2.5" data-theme-preserve="true">
                    {ACCENT_PRESETS.map((preset) => {
                        const isColorActive = customPrimary.toLowerCase() === preset.hex.toLowerCase();
                        const textOnPreset = getContrastRatio(preset.hex, '#ffffff') >= 4.2 ? '#ffffff' : '#0f172a';
                        return (
                            <button
                                key={preset.hex}
                                type="button"
                                onClick={() => onUpdateColor(preset.hex)}
                                style={{
                                    backgroundColor: preset.hex,
                                    color: textOnPreset,
                                    boxShadow: isColorActive ? '0 0 0 2px #ffffff, 0 0 0 4px #0f172a' : 'none',
                                }}
                                className="px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                            >
                                {isColorActive && <Check size={13} strokeWidth={3} />}
                                <span>{preset.name}</span>
                            </button>
                        );
                    })}

                    <label className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-slate-300 bg-white text-slate-800 cursor-pointer">
                        <input
                            type="color"
                            value={customPrimary}
                            onChange={(e) => onUpdateColor(e.target.value)}
                            className="w-6 h-6 border-0 bg-transparent p-0 cursor-pointer"
                            title="Elegir color personalizado"
                        />
                        <span className="text-xs font-mono font-bold">
                            {customPrimary.toUpperCase()}
                        </span>
                    </label>
                </div>
            </div>
        </div>
    );
};

export default ThemeCustomPanel;
