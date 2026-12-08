const CXC_MODE_OPTIONS = [
    {
        value: 'dte_only',
        title: 'Solo DTE (Facturación POS)',
        description: 'Únicamente las ventas al crédito emitidas como DTE afectan CxC. Los vales del cierre no entran a CxC.'
    },
    {
        value: 'hybrid',
        title: 'Híbrido (Vales + DTEs sin vincular)',
        description: 'Muestra los vales del cierre y los DTEs independientes; los DTEs vinculados a vales se ocultan para evitar doble cobro.'
    },
    {
        value: 'vales_only',
        title: 'Solo Vales de Cierres',
        description: 'Solo los vales del cierre entran a CxC (oculta DTEs al crédito de POS). Mantiene activa la vinculación automática y manual con DTE.'
    }
];

/**
 * Reusable branch CxC source mode selector used in GasStationConfig and BranchModal.
 */
const CxcModeSelector = ({
    mode = 'dte_only',
    onModeChange,
    desdeFecha = '',
    onDesdeFechaChange,
    includeHiddenInputs = false,
    compact = false
}) => {
    const activeMode = CXC_MODE_OPTIONS.some(o => o.value === mode) ? mode : 'dte_only';

    const handleSelectMode = (nextMode) => {
        onModeChange?.(nextMode);
        if (nextMode !== 'dte_only' && !desdeFecha) {
            onDesdeFechaChange?.(new Date().toISOString().split('T')[0]);
        }
    };

    return (
        <div className="space-y-3">
            <div>
                <span className={`block font-bold text-slate-800 ${compact ? 'text-xs uppercase tracking-wider text-slate-600' : 'text-[13px]'}`}>
                    Origen de Cuentas por Cobrar (CxC)
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                    Define qué documentos alimentan los saldos, estados de cuenta y cobros de clientes en esta sucursal.
                </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
                {CXC_MODE_OPTIONS.map((opt) => {
                    const selected = activeMode === opt.value;
                    return (
                        <button
                            key={opt.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleSelectMode(opt.value)}
                            className={`w-full text-left rounded-xl border transition-all flex items-start gap-2.5 ${compact ? 'p-2.5' : 'p-3'} ${
                                selected
                                    ? 'bg-indigo-50/80 border-indigo-300 ring-1 ring-indigo-200'
                                    : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                            }`}
                        >
                            <span
                                className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                    selected ? 'border-indigo-600' : 'border-slate-300'
                                }`}
                            >
                                {selected && <span className="w-2 h-2 rounded-full bg-indigo-600" />}
                            </span>
                            <span className="flex-1 min-w-0">
                                <span className={`block text-xs font-bold ${selected ? 'text-indigo-900' : 'text-slate-700'}`}>
                                    {opt.title}
                                </span>
                                <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">
                                    {opt.description}
                                </span>
                            </span>
                        </button>
                    );
                })}
            </div>

            {activeMode !== 'dte_only' && (
                <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-1.5 animate-in fade-in duration-200">
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        Afectar a partir de la fecha
                    </label>
                    <input
                        type="date"
                        value={desdeFecha || ''}
                        onChange={(e) => onDesdeFechaChange?.(e.target.value)}
                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                    <p className="text-[10px] text-slate-500">
                        Solo los créditos con fecha de turno igual o posterior a esta fecha entrarán a CxC. Si deja el campo vacío, se considerará todo el historial.
                    </p>
                </div>
            )}

            {includeHiddenInputs && (
                <>
                    <input type="hidden" name="cxc_source_mode" value={activeMode} />
                    <input
                        type="hidden"
                        name="creditos_afectan_cxc_desde"
                        value={activeMode === 'dte_only' ? '' : (desdeFecha || '')}
                    />
                </>
            )}
        </div>
    );
};

export default CxcModeSelector;
