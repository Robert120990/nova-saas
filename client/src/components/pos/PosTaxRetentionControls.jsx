import Money from '../ui/Money';

/**
 * Manual toggle buttons for IVA Retention and Perception in the POS totals sidebar.
 * Both remain disabled ($0.00) unless fiscal eligibility and minimum amount conditions are met.
 */
const TaxToggleButton = ({
    label,
    isActive,
    isEligible,
    amount,
    signPrefix,
    disabledReason,
    activeTitle,
    inactiveTitle,
    activeClasses,
    eligibleHoverClasses,
    badgeActiveClasses,
    onToggle
}) => {
    const stateClasses = isActive && isEligible
        ? activeClasses
        : isEligible
            ? `bg-white/10 text-slate-100 border-white/20 ${eligibleHoverClasses}`
            : 'bg-white/5 text-slate-400 border-white/10 opacity-75 cursor-not-allowed';

    const badgeText = isActive && isEligible
        ? 'Activa'
        : isEligible
            ? 'Activar'
            : 'No aplica';

    const badgeClasses = isActive && isEligible
        ? badgeActiveClasses
        : isEligible
            ? 'bg-white/15 text-slate-200'
            : 'bg-white/10 text-slate-400';

    return (
        <button
            type="button"
            disabled={!isEligible}
            onClick={onToggle}
            title={isEligible ? (isActive ? activeTitle : inactiveTitle) : disabledReason}
            className={`w-full rounded-xl px-2 py-1.5 border text-left transition-all flex flex-col gap-1 ${stateClasses}`}
        >
            <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-black uppercase tracking-tight truncate">
                    {label}
                </span>
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${badgeClasses}`}>
                    {badgeText}
                </span>
            </div>
            <div className="text-xs font-mono font-black">
                {isActive && isEligible ? (
                    <>
                        {signPrefix}
                        <Money value={amount} />
                    </>
                ) : (
                    <Money value={0} />
                )}
            </div>
        </button>
    );
};

const PosTaxRetentionControls = ({
    tipoDte,
    retencionRate,
    percepcionRate,
    retencionAmount,
    percepcionAmount,
    applyRetencion,
    applyPercepcion,
    canApplyRetencion,
    isManualBelowMinRetencion = false,
    canApplyPercepcion,
    retencionDisabledReason,
    percepcionDisabledReason,
    onToggleRetencion,
    onTogglePercepcion
}) => {
    if (tipoDte === '07') return null;

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
            <TaxToggleButton
                label={`Retención (${retencionRate}%)`}
                isActive={applyRetencion}
                isEligible={canApplyRetencion}
                amount={retencionAmount}
                signPrefix="-"
                disabledReason={retencionDisabledReason}
                activeTitle="Desactivar retención"
                inactiveTitle={isManualBelowMinRetencion ? 'Activar retención manual (< $100.00)' : 'Activar retención'}
                activeClasses="bg-rose-500/25 text-rose-100 border-rose-400/60 hover:bg-rose-500/35"
                eligibleHoverClasses="hover:bg-rose-500/20 hover:border-rose-400/40"
                badgeActiveClasses="bg-rose-500/40 text-rose-100"
                onToggle={onToggleRetencion}
            />
            <TaxToggleButton
                label={`Percepción (${percepcionRate}%)`}
                isActive={applyPercepcion}
                isEligible={canApplyPercepcion}
                amount={percepcionAmount}
                signPrefix="+"
                disabledReason={percepcionDisabledReason}
                activeTitle="Desactivar percepción"
                inactiveTitle="Activar percepción"
                activeClasses="bg-emerald-500/25 text-emerald-100 border-emerald-400/60 hover:bg-emerald-500/35"
                eligibleHoverClasses="hover:bg-emerald-500/20 hover:border-emerald-400/40"
                badgeActiveClasses="bg-emerald-500/40 text-emerald-100"
                onToggle={onTogglePercepcion}
            />
        </div>
    );
};

export default PosTaxRetentionControls;
