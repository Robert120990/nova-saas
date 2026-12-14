import { ShieldAlert, Zap } from 'lucide-react';
import Money from '../ui/Money';

/**
 * PosExemptBanner
 * Banner preventivo para hacer visible cuando una operación se está liquidando como EXENTO IVA
 * (y cuánto IVA 13% se está descontando del precio de bomba en combustibles), permitiendo
 * cambiarla a Gravada en un clic si la exención en la ficha del cliente fue accidental.
 */
const PosExemptBanner = ({
    isCustomerMarkedExento,
    isCustomerExentoActive,
    customerExemptOverride,
    exemptFuelIvaRemoved = 0,
    tipoDte,
    onOverrideChange,
    variant = 'dark'
}) => {
    if (!isCustomerMarkedExento || tipoDte === '11' || tipoDte === '07') {
        return null;
    }

    const isDark = variant === 'dark';

    if (isCustomerExentoActive) {
        return (
            <div className={`mb-2.5 p-2.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                isDark
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-100'
                    : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}>
                <div className="min-w-0">
                    <div className={`font-black uppercase tracking-wide text-[10px] flex items-center gap-1 ${
                        isDark ? 'text-sky-300' : 'text-sky-700'
                    }`}>
                        <ShieldAlert size={12} className="shrink-0" />
                        <span>Cliente EXENTO IVA activo</span>
                    </div>
                    <p className={`text-[10px] font-medium leading-tight mt-0.5 ${
                        isDark ? 'text-sky-100/90' : 'text-sky-800'
                    }`}>
                        {exemptFuelIvaRemoved > 0 ? (
                            <>
                                IVA 13% descontado en combustible: <strong className="font-mono">-<Money value={exemptFuelIvaRemoved} /></strong>
                            </>
                        ) : (
                            'Operación liquidada sin 13% de IVA.'
                        )}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => onOverrideChange(false)}
                    className={`px-2 py-1 rounded-lg font-extrabold text-[10px] uppercase tracking-wide border shrink-0 transition-colors cursor-pointer ${
                        isDark
                            ? 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border-amber-300/40'
                            : 'bg-white hover:bg-amber-50 text-amber-700 border-amber-300'
                    }`}
                    title="Desactivar exención únicamente en esta venta y cobrar como operación gravada con IVA"
                >
                    Cobrar Gravada
                </button>
            </div>
        );
    }

    if (customerExemptOverride === false) {
        return (
            <div className={`mb-2.5 px-2.5 py-1.5 rounded-xl border text-[10px] flex items-center justify-between gap-2 ${
                isDark
                    ? 'bg-amber-500/15 border-amber-400/40 text-amber-100'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}>
                <span className="font-bold flex items-center gap-1 min-w-0 truncate">
                    <Zap size={11} className="shrink-0 text-amber-400" />
                    <span className="truncate">Exención omitida en esta venta (Gravada)</span>
                </span>
                <button
                    type="button"
                    onClick={() => onOverrideChange(null)}
                    className={`px-2 py-0.5 rounded-md font-extrabold text-[9.5px] uppercase border shrink-0 transition-colors cursor-pointer ${
                        isDark
                            ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                            : 'bg-white hover:bg-amber-100 text-amber-800 border-amber-300'
                    }`}
                >
                    Restaurar
                </button>
            </div>
        );
    }

    return null;
};

export default PosExemptBanner;
