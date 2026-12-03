import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Search, Plus } from 'lucide-react';
import { filterAndRankAccounts } from '../../utils/accountSearch';
import AccountingAccountSearchModal from './AccountingAccountSearchModal';
import { useTabActive } from '../../context/TabActivityContext';

const defaultInputCls = "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all";
const compactInputCls = "w-full px-2 py-0.5 bg-white hover:bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded text-[11px] font-mono font-bold outline-none transition-all";

const AccountSelect = ({
    value,
    onChange,
    accounts,
    placeholder = 'Buscar cuenta (código o nombre)...',
    compact = false,
    showCodeOnly = false,
    className = ''
}) => {
    const { isActive: isTabActive } = useTabActive();
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!isTabActive && open) {
            setOpen(false);
        }
    }, [isTabActive, open]);
    const [query, setQuery] = useState('');
    const [panelPos, setPanelPos] = useState(null);
    const [highlightedIdx, setHighlightedIdx] = useState(0);
    const [f3Open, setF3Open] = useState(false);
    const [f3InitialQuery, setF3InitialQuery] = useState('');

    const ref = useRef(null);
    const inputRef = useRef(null);
    const dropdownRef = useRef(null);
    const itemRefs = useRef([]);

    const updatePanelPos = useCallback(() => {
        if (!ref.current) return;
        const rect = ref.current.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        const targetWidth = Math.max(540, rect.width);
        const width = Math.min(targetWidth, viewportWidth - 20);

        let left = rect.left;
        if (left + width > viewportWidth - 10) {
            left = Math.max(10, viewportWidth - width - 10);
        }
        if (left < 10) left = 10;

        const spaceBelow = viewportHeight - rect.bottom;
        const spaceAbove = rect.top;
        const openUp = spaceBelow < 260 && spaceAbove > spaceBelow;

        if (openUp) {
            const maxHeight = Math.min(360, Math.max(160, spaceAbove - 16));
            setPanelPos({
                bottom: viewportHeight - rect.top + 4,
                left,
                width,
                maxHeight,
                placement: 'top'
            });
        } else {
            const maxHeight = Math.min(360, Math.max(160, spaceBelow - 16));
            setPanelPos({
                top: rect.bottom + 4,
                left,
                width,
                maxHeight,
                placement: 'bottom'
            });
        }
    }, []);

    useEffect(() => {
        if (!open) return;
        updatePanelPos();

        const handleScrollResize = () => {
            updatePanelPos();
        };

        window.addEventListener('scroll', handleScrollResize, true);
        window.addEventListener('resize', handleScrollResize);
        return () => {
            window.removeEventListener('scroll', handleScrollResize, true);
            window.removeEventListener('resize', handleScrollResize);
        };
    }, [open, updatePanelPos]);

    useEffect(() => {
        const handler = (e) => {
            const inContainer = ref.current && ref.current.contains(e.target);
            const inDropdown = dropdownRef.current && dropdownRef.current.contains(e.target);
            if (!inContainer && !inDropdown) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    const safeAccounts = useMemo(() => (Array.isArray(accounts) ? accounts : []), [accounts]);
    const filtered = useMemo(
        () => filterAndRankAccounts(safeAccounts, query),
        [safeAccounts, query]
    );
    const selected = safeAccounts.find(a => String(a.id) === String(value));

    useEffect(() => {
        setHighlightedIdx(0);
    }, [query, open]);

    useEffect(() => {
        if (!open) return;
        const el = itemRefs.current[highlightedIdx];
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'nearest' });
        }
    }, [highlightedIdx, open]);

    const openF3Modal = useCallback((seed = '') => {
        setOpen(false);
        setF3InitialQuery(seed || query);
        setF3Open(true);
    }, [query]);

    const handleSelectAccount = useCallback((acc) => {
        if (!acc) return;
        onChange?.(String(acc.id), acc);
        setOpen(false);
        setQuery('');
    }, [onChange]);

    const handleKeyDown = (e) => {
        if (e.key === 'F3') {
            e.preventDefault();
            e.stopPropagation();
            openF3Modal(query);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!open) {
                setOpen(true);
                return;
            }
            if (filtered.length > 0) {
                setHighlightedIdx(prev => Math.min(filtered.length - 1, prev + 1));
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (open && filtered.length > 0) {
                setHighlightedIdx(prev => Math.max(0, prev - 1));
            }
        } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            const candidate = filtered[highlightedIdx] || filtered[0];
            if (candidate) handleSelectAccount(candidate);
        } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            setOpen(false);
        }
    };

    const displayValue = open
        ? query
        : selected
            ? (showCodeOnly ? selected.code : `${selected.code} - ${selected.name}`)
            : '';

    const dropdownPanel = open && panelPos ? (
        <div
            ref={dropdownRef}
            style={{
                position: 'fixed',
                ...(panelPos.top !== undefined ? { top: panelPos.top } : {}),
                ...(panelPos.bottom !== undefined ? { bottom: panelPos.bottom } : {}),
                left: panelPos.left,
                width: panelPos.width,
                maxHeight: panelPos.maxHeight,
                zIndex: 9999
            }}
            className="flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
        >
            {/* Cabecera informativa */}
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold text-slate-500 shrink-0">
                <span>Mostrando {filtered.length} de {safeAccounts.length} cuentas</span>
                <span className="text-slate-400">↑↓ navegar · Enter elegir</span>
            </div>

            {/* Lista amplia con nombre completo sin truncate */}
            <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
                {filtered.length === 0 ? (
                    <div className="px-4 py-4 text-center space-y-2">
                        <div className="text-xs text-slate-400 font-medium">Sin resultados para &quot;{query}&quot;</div>
                        <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => openF3Modal(query)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold transition-colors"
                        >
                            <Plus size={12} />
                            <span>Crear o buscar con F3</span>
                        </button>
                    </div>
                ) : (
                    (Array.isArray(filtered) ? filtered : []).map((a, idx) => {
                        const isSelected = String(a.id) === String(value);
                        const isHighlighted = idx === highlightedIdx;
                        return (
                            <button
                                key={a.id}
                                ref={el => { itemRefs.current[idx] = el; }}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onMouseEnter={() => setHighlightedIdx(idx)}
                                onClick={() => handleSelectAccount(a)}
                                className={`w-full text-left px-3.5 py-2 flex items-start gap-2.5 transition-colors ${
                                    isSelected
                                        ? 'bg-indigo-50 text-indigo-800'
                                        : isHighlighted
                                            ? 'bg-slate-100/90 text-slate-900'
                                            : 'text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <span className="font-mono text-[11px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded shrink-0 mt-0.5">
                                    {a.code}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-xs font-bold whitespace-normal break-words leading-snug">
                                        {a.name}
                                    </div>
                                    {(a.parent_name || a.type_name) && (
                                        <div className="text-[10px] text-slate-400 font-medium mt-0.5 whitespace-normal break-words">
                                            {[a.parent_name ? `Padre: ${a.parent_name}` : '', a.type_name].filter(Boolean).join(' · ')}
                                        </div>
                                    )}
                                </div>
                            </button>
                        );
                    })
                )}
            </div>

            {/* Footer fijo F3 */}
            <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openF3Modal(query)}
                className="w-full px-3.5 py-2 bg-indigo-50/80 hover:bg-indigo-100 border-t border-indigo-100 text-indigo-700 text-[11px] font-black flex items-center justify-between transition-colors shrink-0"
            >
                <span className="inline-flex items-center gap-1.5">
                    <Plus size={13} />
                    <span>Búsqueda avanzada / Agregar nueva cuenta</span>
                </span>
                <kbd className="px-1.5 py-0.5 bg-white border border-indigo-200 rounded font-mono text-[10px]">F3</kbd>
            </button>
        </div>
    ) : null;

    return (
        <div ref={ref} className={`relative ${className}`}>
            <div className="relative">
                <input
                    ref={inputRef}
                    data-account-select="true"
                    value={displayValue}
                    title={selected ? `${selected.code} - ${selected.name}` : undefined}
                    onChange={e => { setQuery(e.target.value); setOpen(true); }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholder}
                    className={`${compact ? compactInputCls : defaultInputCls} ${compact ? 'pr-6' : 'pr-16'}`}
                />
                <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => openF3Modal(query)}
                    title="Búsqueda avanzada y crear cuenta (F3)"
                    className={`absolute ${compact ? 'right-1 px-1 py-0.5' : 'right-2 px-2 py-1'} top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors`}
                >
                    <Search size={compact ? 11 : 13} />
                    {!compact && <span className="text-[10px] font-black font-mono">F3</span>}
                </button>
            </div>
            {typeof document !== 'undefined' && isTabActive && dropdownPanel && createPortal(dropdownPanel, document.body)}
            {f3Open && (
                <AccountingAccountSearchModal
                    open={f3Open}
                    onClose={() => {
                        setF3Open(false);
                        inputRef.current?.focus();
                    }}
                    initialQuery={f3InitialQuery}
                    accounts={safeAccounts}
                    onSelect={(acc) => handleSelectAccount(acc)}
                />
            )}
        </div>
    );
};

export default AccountSelect;
