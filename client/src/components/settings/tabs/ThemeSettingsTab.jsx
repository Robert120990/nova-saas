import {
    Layers,
    Sun,
    Moon,
    Sparkles,
    Compass,
    Palette,
    Check,
    RotateCcw,
    Save,
    Eye,
    HeartPulse,
    ShieldCheck,
} from 'lucide-react';
import { useTheme } from '../../../context/ThemeContext';
import { THEMES, DEFAULT_CUSTOM_CONFIG } from '../../../utils/themeUtils';
import ThemeCustomPanel from '../ThemeCustomPanel';
import Money from '../../ui/Money';

const THEME_ICONS = {
    Layers,
    Sun,
    Moon,
    Sparkles,
    Compass,
    Palette,
};

const ThemeSettingsTab = ({ companyPreset, onSaveCompanyTheme, isSavingCompany }) => {
    const {
        theme,
        setTheme,
        customConfig,
        setCustomConfig,
        resetToDefault,
    } = useTheme();

    const activeTheme = theme || 'sipe';

    const handleUpdateCustomBase = (baseId) => {
        setCustomConfig({
            ...(customConfig || DEFAULT_CUSTOM_CONFIG),
            base: baseId,
        });
    };

    const handleUpdateCustomColor = (colorHex) => {
        setCustomConfig({
            ...(customConfig || DEFAULT_CUSTOM_CONFIG),
            primaryColor: colorHex,
        });
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            {/* Barra superior de acciones */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                        <Palette size={20} />
                    </div>
                    <div>
                        <h3 className="text-base font-bold text-slate-900">
                            Tema y Apariencia Visual
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Conserva la identidad oficial <strong className="text-slate-700">Color SIPE</strong> o alterna entre los temas ergonómicos de <strong className="text-slate-700">admin.sipesv.com</strong>.
                            {companyPreset && (
                                <span className="ml-1.5 inline-block text-indigo-600 font-semibold">
                                    (Predeterminado empresa: {THEMES.find(t => t.id === companyPreset)?.name || 'Color SIPE'})
                                </span>
                            )}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                        type="button"
                        onClick={resetToDefault}
                        className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                        title="Restablecer al tema oficial Color SIPE"
                    >
                        <RotateCcw size={14} />
                        Restablecer Color SIPE
                    </button>
                    {onSaveCompanyTheme && (
                        <button
                            type="button"
                            onClick={() => onSaveCompanyTheme(activeTheme, customConfig)}
                            disabled={isSavingCompany}
                            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-indigo-600/20 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                        >
                            <Save size={14} />
                            {isSavingCompany ? 'Guardando...' : 'Guardar para la Empresa'}
                        </button>
                    )}
                </div>
            </div>

            {/* Banner informativo de ergonomía */}
            <div className="bg-white rounded-2xl border border-slate-100 border-l-4 border-l-indigo-600 shadow-sm p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex items-center gap-2.5">
                    <Eye size={18} className="text-indigo-600 shrink-0" />
                    <div>
                        <div className="text-xs font-bold text-slate-900">Identidad Color SIPE</div>
                        <div className="text-[11px] text-slate-500">Diseño clásico oficial de sys.sipesv.com</div>
                    </div>
                </div>
                <div className="flex items-center gap-2.5">
                    <HeartPulse size={18} className="text-rose-500 shrink-0" />
                    <div>
                        <div className="text-xs font-bold text-slate-900">Filtro de Luz Azul</div>
                        <div className="text-[11px] text-slate-500">Lectura Cálida (Sepia) para jornadas largas</div>
                    </div>
                </div>
                <div className="flex items-center gap-2.5">
                    <ShieldCheck size={18} className="text-emerald-600 shrink-0" />
                    <div>
                        <div className="text-xs font-bold text-slate-900">Alto Contraste WCAG</div>
                        <div className="text-[11px] text-slate-500">Paletas calibradas sin fatiga visual</div>
                    </div>
                </div>
            </div>

            {/* Grid de 6 Temas */}
            <div className="space-y-3">
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Selecciona un Modo Visual
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {THEMES.map((item) => {
                        const isSelected = activeTheme === item.id;
                        const IconComponent = THEME_ICONS[item.icon] || Palette;

                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setTheme(item.id)}
                                className={`text-left rounded-2xl border-2 p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer ${
                                    isSelected
                                        ? 'border-indigo-600 bg-indigo-50 shadow-md'
                                        : 'border-slate-200 bg-white hover:border-slate-300'
                                }`}
                            >
                                <div className="flex items-start justify-between gap-2 w-full">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div
                                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                                isSelected
                                                    ? 'bg-indigo-600 text-white'
                                                    : 'bg-slate-100 text-slate-500'
                                            }`}
                                        >
                                            <IconComponent size={19} />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="font-bold text-sm text-slate-900">
                                                    {item.name}
                                                </span>
                                                {item.isOfficial && (
                                                    <span
                                                        data-theme-preserve="true"
                                                        className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-extrabold uppercase tracking-wide"
                                                    >
                                                        Oficial
                                                    </span>
                                                )}
                                            </div>
                                            <div className={`text-[11px] font-semibold mt-0.5 ${isSelected ? 'text-indigo-600' : 'text-slate-500'}`}>
                                                {item.tagline}
                                            </div>
                                        </div>
                                    </div>

                                    <div
                                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                            isSelected
                                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                                : 'border-slate-300 bg-transparent'
                                        }`}
                                    >
                                        {isSelected && <Check size={12} strokeWidth={3} />}
                                    </div>
                                </div>

                                <p className="text-xs text-slate-500 leading-relaxed">
                                    {item.description}
                                </p>

                                <div
                                    className="flex items-center gap-2 pt-3 border-t border-slate-100 w-full"
                                    data-theme-preserve="true"
                                >
                                    <span className="text-[11px] text-slate-400 font-semibold mr-1">
                                        Paleta:
                                    </span>
                                    {item.palette.map((colorHex, idx) => {
                                        const swatchColor =
                                            item.isCustom && idx === 1
                                                ? (customConfig?.primaryColor || colorHex)
                                                : colorHex;
                                        return (
                                            <span
                                                key={`${item.id}-${idx}`}
                                                style={{ backgroundColor: swatchColor }}
                                                className="w-5 h-5 rounded-full border border-slate-300/80 shadow-sm shrink-0"
                                                title={swatchColor}
                                            />
                                        );
                                    })}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Personalizador por colores */}
            {activeTheme === 'custom' && (
                <ThemeCustomPanel
                    customConfig={customConfig}
                    onUpdateBase={handleUpdateCustomBase}
                    onUpdateColor={handleUpdateCustomColor}
                />
            )}

            {/* Vista Previa en Vivo */}
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-4">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Vista Previa en Vivo de Componentes
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
                    >
                        Botón Primario
                    </button>
                    <button
                        type="button"
                        className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-bold transition-colors"
                    >
                        Botón Secundario
                    </button>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-bold border border-emerald-200">
                        Estado Activo
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold border border-indigo-200">
                        Tema Activo
                    </span>
                    <input
                        type="text"
                        readOnly
                        value="Entrada de ejemplo con contraste calibrado"
                        className="flex-1 min-w-[210px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[13px] font-medium text-slate-800 outline-none"
                    />
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 bg-slate-50">
                                <th className="text-left px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Sucursal</th>
                                <th className="text-right px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Volumen</th>
                                <th className="text-right px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Total Venta</th>
                                <th className="text-center px-3 py-2 font-bold text-slate-500 uppercase text-[10px]">Estado</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            <tr className="hover:bg-slate-50">
                                <td className="px-3 py-2.5 font-semibold text-slate-800">Puma San Martín II</td>
                                <td className="px-3 py-2.5 text-right text-slate-600">428,936 gal</td>
                                <td className="px-3 py-2.5 text-right font-bold text-indigo-600"><Money value={1930778} /></td>
                                <td className="px-3 py-2.5 text-center">
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">Operando</span>
                                </td>
                            </tr>
                            <tr className="hover:bg-slate-50">
                                <td className="px-3 py-2.5 font-semibold text-slate-800">Shell Poliedro</td>
                                <td className="px-3 py-2.5 text-right text-slate-600">398,553 gal</td>
                                <td className="px-3 py-2.5 text-right font-bold text-indigo-600"><Money value={1697425} /></td>
                                <td className="px-3 py-2.5 text-center">
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">Operando</span>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default ThemeSettingsTab;
