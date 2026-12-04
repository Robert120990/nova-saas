import { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';
import { createPortal } from 'react-dom';
import { Search, ChevronDown, Check, X, Loader2 } from 'lucide-react';
import { matchScore } from '../../utils/fuzzySearch';
import { analyzeFieldMatch, isNitFocusedSearch } from '../../utils/textHighlight';
import HighlightedText from './HighlightedText';
import { useTabActive } from '../../context/TabActivityContext';

/**
 * Super Defensive SearchableSelect
 * Prevents app crashes if options are null, opt is null, or properties missing.
 *
 * Modo local (por defecto): filtra `options` en el cliente.
 * Modo remoto: si se pasa `loadOptions(search, page) => Promise<{ data, total, totalPages }>`,
 * busca en el servidor con debounce y carga incremental (scroll). La llamada `onChange`
 * recibe `(event, option)` donde `option` es el objeto seleccionado.
 * `dropdownWidth` (px) hace el panel más ancho que el campo y lo posiciona con `fixed`
 * para evitar recortes por contenedores con overflow.
 */
const SearchableSelect = forwardRef(({
    options = [],
    value,
    onChange,
    placeholder = "Seleccionar...",
    name,
    valueKey = 'code',
    labelKey = 'description',
    displayKey = null, 
    codeKey = null,
    codeLabel = "CÓDIGO",
    secondaryCodeKey = null,
    secondaryCodeLabel = "",
    highlightMatches = true,
    showNitFocusHint = false,
    disabled = false,
    searchKeys = null,
    loadOptions = null,
    selectedLabel = null,
    dropdownWidth = null,
    debounceMs = 500,
    isClearable = false,
    allowClear = false,
    onSelect = null,
    onPressEnter = null,
    className = ''
}, ref) => {
    const { isActive: isTabActive } = useTabActive();
    const canClear = Boolean(isClearable || allowClear);
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        if (!isTabActive && isOpen) {
            setIsOpen(false);
        }
    }, [isTabActive, isOpen]);
    const [search, setSearch] = useState('');
    const [focusIdx, setFocusIdx] = useState(-1);
    const [isMobileViewport, setIsMobileViewport] = useState(() => (typeof window !== 'undefined' ? window.innerWidth < 640 : false));
    const [mobileViewportHeight, setMobileViewportHeight] = useState(() => (typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 640));
    const containerRef = useRef(null);
    const triggerRef = useRef(null);
    const dropdownRef = useRef(null);
    const searchInputRef = useRef(null);
    const listRef = useRef(null);

    const [remoteOptions, setRemoteOptions] = useState([]);
    const [remotePage, setRemotePage] = useState(1);
    const [remoteHasMore, setRemoteHasMore] = useState(false);
    const [remoteLoading, setRemoteLoading] = useState(false);
    const [panelPos, setPanelPos] = useState(null);
    const requestSeqRef = useRef(0);
    const skipDebounceRef = useRef(false);
    const lastLoadedSearchRef = useRef(null);
    const debounceTimerRef = useRef(null);

    // Mantener siempre la última referencia de loadOptions para evitar
    // que cambios de identidad (re-renders del padre) disparen re-fetch en bucle
    const loadOptionsRef = useRef(loadOptions);
    useEffect(() => {
        loadOptionsRef.current = loadOptions;
    }, [loadOptions]);

    // Ensure options is always an array
    const safeOptions = Array.isArray(options) ? options : [];

    const loadRemotePage = useCallback(async (searchTerm, page, append) => {
        const seq = ++requestSeqRef.current;
        setRemoteLoading(true);
        try {
            const res = await loadOptionsRef.current(searchTerm, page);
            if (seq !== requestSeqRef.current) return;
            const data = Array.isArray(res?.data) ? res.data : [];
            lastLoadedSearchRef.current = searchTerm;
            setRemotePage(page);
            setRemoteHasMore((res?.totalPages || 0) > page);
            setRemoteOptions(prev => (append ? [...prev, ...data] : data));
            if (!append) {
                setFocusIdx(String(searchTerm || '').trim() && data.length > 0 ? 0 : -1);
                if (listRef.current) listRef.current.scrollTop = 0;
            }
        } catch (err) {
            if (seq !== requestSeqRef.current) return;
            if (!append) setRemoteOptions([]);
        } finally {
            if (seq === requestSeqRef.current) setRemoteLoading(false);
        }
    }, []);

    const effectiveOptions = loadOptions ? remoteOptions : safeOptions;

    const resolveKeyValue = (opt, keySpec) => {
        if (!opt || !keySpec) return '';
        if (typeof keySpec === 'function') {
            const val = keySpec(opt);
            return val !== undefined && val !== null ? String(val).trim() : '';
        }
        if (Array.isArray(keySpec)) {
            for (const k of keySpec) {
                const val = opt[k];
                if (val !== undefined && val !== null && String(val).trim() !== '') {
                    return String(val).trim();
                }
            }
            return '';
        }
        const val = opt[keySpec];
        return val !== undefined && val !== null ? String(val).trim() : '';
    };

    const getOptionCode = (opt) => {
        if (!opt) return '';
        if (typeof codeKey === 'function' || Array.isArray(codeKey)) {
            return resolveKeyValue(opt, codeKey);
        }
        if (codeKey && opt[codeKey] !== undefined && opt[codeKey] !== null) return String(opt[codeKey]);
        if (valueKey && opt[valueKey] !== undefined && opt[valueKey] !== null && valueKey !== 'code') return String(opt[valueKey]);
        return opt.codigo || opt.codigo_barra || opt.code || opt.sku || (opt.id !== undefined && opt.id !== null ? String(opt.id) : '');
    };

    const getSecondaryOptionCode = (opt) => resolveKeyValue(opt, secondaryCodeKey);

    const getOptionLabel = (opt) => {
        if (!opt) return '';
        if (displayKey && opt[displayKey] !== undefined && opt[displayKey] !== null) return String(opt[displayKey]);
        if (labelKey && opt[labelKey] !== undefined && opt[labelKey] !== null && labelKey !== 'description') return String(opt[labelKey]);
        if (labelKey === 'description' && opt.description !== undefined && opt.description !== null) return String(opt.description);
        return opt.nombre || opt.descripcion || opt.description || opt.name || opt.label || 'Sin nombre';
    };

    const extractRawValue = (val) => {
        if (val === undefined || val === null) return '';
        if (typeof val === 'object') {
            if (val.target && val.target.value !== undefined) return val.target.value;
            if (val.value !== undefined) return val.value;
            if (valueKey && val[valueKey] !== undefined) return val[valueKey];
            if (val.id !== undefined) return val.id;
            if (val.code !== undefined) return val.code;
        }
        return val;
    };

    const rawValue = extractRawValue(value);

    const selectedOption = (rawValue !== undefined && rawValue !== null && rawValue !== '') 
        ? effectiveOptions.find(opt => {
            if (!opt) return false;
            const strVal = String(rawValue);
            if (opt[valueKey] !== undefined && String(opt[valueKey]) === strVal) return true;
            if (opt.id !== undefined && String(opt.id) === strVal) return true;
            if (opt.codigo !== undefined && String(opt.codigo) === strVal) return true;
            if (opt.code !== undefined && String(opt.code) === strVal) return true;
            return false;
        }) || null
        : null;

    const selectedCode = selectedOption ? getOptionCode(selectedOption) : '';
    const selectedText = selectedOption ? getOptionLabel(selectedOption) : '';
    const displayText = selectedOption
        ? (displayKey 
            ? selectedOption[displayKey] 
            : (selectedCode ? `${selectedCode} - ${selectedText}` : selectedText))
        : (selectedLabel || null);

    const filteredOptions = loadOptions
        ? effectiveOptions
        : safeOptions.map(opt => {
            if (!opt) return null;
            const s = (search || '').trim();
            if (!s) return { opt, score: 0 };
            let text;
            if (Array.isArray(searchKeys) && searchKeys.length > 0) {
                text = searchKeys.map(k => String(opt[k] ?? '')).join(' ');
            } else {
                const v = String(opt[valueKey] || opt.id || '');
                const l = String(opt[labelKey] || opt.nombre || opt.descripcion || '');
                const c = (typeof codeKey === 'function' || Array.isArray(codeKey))
                    ? resolveKeyValue(opt, codeKey)
                    : String((codeKey ? opt[codeKey] : '') || opt.codigo || opt.codigo_barra || '');
                const sc = getSecondaryOptionCode(opt);
                text = `${v} ${l} ${c} ${sc}`;
            }
            const score = matchScore(text, s);
            return score === null ? null : { opt, score };
        })
        .filter(Boolean)
        .sort((a, b) => a.score - b.score)
        .slice(0, 100)
        .map(x => x.opt);

    const computePanelPos = useCallback(() => {
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.visualViewport?.height || window.innerHeight;
        const mobile = viewportWidth < 640;
        if (mobile) {
            return {
                mobile: true,
                viewportHeight,
                maxHeight: Math.max(200, Math.min(440, Math.round(viewportHeight * 0.72))),
                placement: 'mobile'
            };
        }

        const rect = triggerRef.current?.getBoundingClientRect();
        if (!rect) return null;

        // Si el elemento está completamente fuera del viewport o invisible
        if (rect.bottom < 0 || rect.top > viewportHeight || rect.right < 0 || rect.left > viewportWidth) {
            return null;
        }

        const targetWidth = dropdownWidth ? Math.max(dropdownWidth, rect.width) : Math.max(rect.width, 220);
        const width = Math.min(targetWidth, viewportWidth - 16);

        let left = rect.left;
        if (left + width > viewportWidth - 8) {
            left = Math.max(8, viewportWidth - width - 8);
        }
        if (left < 8) left = 8;

        const spaceBelow = viewportHeight - rect.bottom;
        const spaceAbove = rect.top;

        const preferredHeight = 320;
        const minHeight = 140;

        // Desplegar hacia arriba si no hay espacio suficiente abajo y hay más espacio arriba
        const openUp = spaceBelow < 260 && spaceAbove > spaceBelow;

        if (openUp) {
            const availableHeight = spaceAbove - 12;
            const maxHeight = Math.min(preferredHeight, Math.max(minHeight, availableHeight));
            return {
                bottom: viewportHeight - rect.top + 4,
                left,
                width,
                maxHeight,
                placement: 'top'
            };
        } else {
            const availableHeight = spaceBelow - 12;
            const maxHeight = Math.min(preferredHeight, Math.max(minHeight, availableHeight));
            return {
                top: rect.bottom + 4,
                left,
                width,
                maxHeight,
                placement: 'bottom'
            };
        }
    }, [dropdownWidth]);

    useImperativeHandle(ref, () => ({
        focus: () => {
            triggerRef.current?.focus();
        },
        open: () => {
            if (disabled) return;
            setIsOpen(true);
            setSearch('');
            setFocusIdx(-1);
            if (loadOptionsRef.current) {
                skipDebounceRef.current = true;
                loadRemotePage('', 1, false);
            }
            setPanelPos(computePanelPos());
            setTimeout(() => {
                searchInputRef.current?.focus();
            }, 40);
        },
        close: () => {
            setIsOpen(false);
        }
    }), [disabled, computePanelPos, loadRemotePage]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            const inContainer = containerRef.current && containerRef.current.contains(event.target);
            const inDropdown = dropdownRef.current && dropdownRef.current.contains(event.target);
            if (!inContainer && !inDropdown) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('touchstart', handleClickOutside, { passive: true });
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, []);

    useEffect(() => {
        if (!isOpen) setFocusIdx(-1);
    }, [isOpen]);

    // Debounce de búsqueda remota
    useEffect(() => {
        if (!isOpen || !loadOptionsRef.current) return;
        if (skipDebounceRef.current) { skipDebounceRef.current = false; return; }
        debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null;
            loadRemotePage(search, 1, false);
        }, debounceMs);
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
        };
    }, [search, isOpen, loadRemotePage, debounceMs]);

    // Reposicionar panel dinámicamente al hacer scroll o resize
    useEffect(() => {
        if (!isOpen) return;
        const updateViewportMetrics = () => {
            const mobile = window.innerWidth < 640;
            const vh = window.visualViewport?.height || window.innerHeight;
            setIsMobileViewport(mobile);
            setMobileViewportHeight(vh);
        };
        const onScrollResize = (event) => {
            // Nunca cerrar ni recalcular por scroll interno del listado de opciones
            if (event?.type === 'scroll' && dropdownRef.current && event.target && dropdownRef.current.contains(event.target)) {
                return;
            }
            updateViewportMetrics();
            const mobile = window.innerWidth < 640;
            const pos = computePanelPos();
            if (mobile) {
                // En móvil, evitar cerrar al abrir teclado virtual o desplazar viewport
                if (pos) setPanelPos(pos);
                return;
            }
            if (pos) {
                setPanelPos(pos);
            } else if (event?.type !== 'resize') {
                setIsOpen(false);
            }
        };
        updateViewportMetrics();
        onScrollResize();
        window.addEventListener('scroll', onScrollResize, true);
        window.addEventListener('resize', onScrollResize);
        window.visualViewport?.addEventListener('resize', onScrollResize);
        return () => {
            window.removeEventListener('scroll', onScrollResize, true);
            window.removeEventListener('resize', onScrollResize);
            window.visualViewport?.removeEventListener('resize', onScrollResize);
        };
    }, [isOpen, computePanelPos]);

    // Autofocus en el input de búsqueda al abrir
    useEffect(() => {
        if (isOpen) {
            const timer = setTimeout(() => {
                searchInputRef.current?.focus();
            }, 20);
            return () => clearTimeout(timer);
        }
    }, [isOpen]);

    // Scroll automático del item enfocado con teclado
    useEffect(() => {
        if (focusIdx >= 0 && listRef.current) {
            const el = listRef.current.children[focusIdx];
            if (el && typeof el.scrollIntoView === 'function') {
                el.scrollIntoView({ block: 'nearest' });
            }
        }
    }, [focusIdx]);

    const toggleOpen = () => {
        if (disabled) return;
        const next = !isOpen;
        setIsOpen(next);
        if (next) {
            setSearch('');
            setFocusIdx(-1);
            if (loadOptions) {
                skipDebounceRef.current = true;
                loadRemotePage('', 1, false);
            }
            setPanelPos(computePanelPos());
            setTimeout(() => {
                searchInputRef.current?.focus();
            }, 40);
        }
    };

    const handleKeyDown = (e) => {
        if (!isOpen) {
            // Permitir desplegar con teclado sin hacer clic: Flecha Abajo, Arriba, F4, Alt+Abajo o Espacio
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown') || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                toggleOpen();
                return;
            }
            // Si el usuario escribe una letra o número directamente mientras está enfocado
            if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                e.preventDefault();
                setIsOpen(true);
                const char = e.key.toUpperCase();
                setSearch(char);
                setFocusIdx(-1);
                if (loadOptions) {
                    skipDebounceRef.current = true;
                    loadRemotePage(char, 1, false);
                }
                setPanelPos(computePanelPos());
                setTimeout(() => {
                    searchInputRef.current?.focus();
                }, 40);
                return;
            }
            if (e.key === 'Enter') {
                if (onPressEnter) {
                    e.preventDefault();
                    onPressEnter();
                    return;
                }
                e.preventDefault();
                toggleOpen();
                return;
            }
            return;
        }
        switch (e.key) {
            case 'Escape':
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
                triggerRef.current?.focus();
                break;
            case 'ArrowDown':
                e.preventDefault();
                setFocusIdx(prev => Math.min(prev + 1, filteredOptions.length - 1));
                break;
            case 'ArrowUp':
                e.preventDefault();
                setFocusIdx(prev => Math.max(prev - 1, 0));
                break;
            case 'Enter':
                e.preventDefault();
                e.stopPropagation();
                if (loadOptions && (remoteLoading || search !== lastLoadedSearchRef.current)) {
                    if (debounceTimerRef.current) {
                        clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                    }
                    if (search !== lastLoadedSearchRef.current) {
                        loadRemotePage(search, 1, false);
                    }
                    break;
                }
                if (focusIdx >= 0 && focusIdx < filteredOptions.length) {
                    handleSelect(filteredOptions[focusIdx]);
                } else if (filteredOptions.length > 0) {
                    handleSelect(filteredOptions[0]);
                }
                break;
            case 'Tab':
                setIsOpen(false);
                triggerRef.current?.focus();
                break;
            default:
                if (e.target === triggerRef.current && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    e.preventDefault();
                    const char = e.key.toUpperCase();
                    setSearch(prev => `${prev}${char}`);
                    searchInputRef.current?.focus();
                }
                break;
        }
    };

    const handleSelect = (option) => {
        if (!option) return;
        const optVal = option[valueKey];
        if (typeof onChange === 'function') {
            const syntheticEvent = {
                target: { name, value: optVal },
                currentTarget: { name, value: optVal },
                value: optVal,
                toString: () => String(optVal ?? ''),
                valueOf: () => optVal
            };
            onChange(syntheticEvent, option);
        }
        setIsOpen(false);
        setSearch('');
        if (onSelect) {
            onSelect(option);
        }
    };

    const handleListScroll = (e) => {
        if (!loadOptions || remoteLoading || !remoteHasMore) return;
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) {
            loadRemotePage(search, remotePage + 1, true);
        }
    };

    const isSelected = (opt) => {
        if (!opt || rawValue === undefined || rawValue === null || rawValue === '') return false;
        return String(rawValue) === String(opt[valueKey]);
    };

    const pos = panelPos || computePanelPos();
    const isTop = pos?.placement === 'top';
    const showMobileSheet = Boolean(isOpen && (pos?.mobile || isMobileViewport));
    const trimmedSearch = search.trim();
    const nitFocused = Boolean(showNitFocusHint && isNitFocusedSearch(trimmedSearch));
    const shouldHighlight = Boolean(highlightMatches && trimmedSearch);

    const searchPanelContent = (
        <>
            {showMobileSheet && (
                <div className="px-3 py-2 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
                    <span className="text-xs font-black uppercase tracking-wide truncate">
                        {placeholder || 'Seleccionar opción'}
                    </span>
                    <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                        aria-label="Cerrar selector"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}
            <div className="p-2 border-b border-slate-100 bg-slate-50 flex items-center gap-2 shrink-0">
                <Search size={14} className="text-slate-400 ml-2 shrink-0" />
                <input 
                    ref={searchInputRef}
                    autoFocus
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value.toUpperCase())}
                    onKeyDown={handleKeyDown}
                    placeholder="Buscar..."
                    className="w-full bg-transparent border-none outline-none py-1.5 sm:py-1 text-sm text-slate-700 placeholder:text-slate-400 focus:ring-0 uppercase"
                    onClick={(e) => e.stopPropagation()}
                />
                {nitFocused && (
                    <span
                        className="inline-flex items-center px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide rounded-md bg-emerald-100 text-emerald-700 border border-emerald-200 shrink-0 whitespace-nowrap"
                        title="Más de 9 dígitos: búsqueda enfocada en NIT"
                    >
                        Enfoque NIT
                    </span>
                )}
                {search && (
                    <button type="button" onClick={() => setSearch('')} className="p-1.5 sm:p-1 hover:text-slate-600 rounded text-slate-400 transition-colors">
                        <X size={14} />
                    </button>
                )}
                {loadOptions && remoteLoading && (
                    <Loader2 size={14} className="text-indigo-500 animate-spin shrink-0" />
                )}
            </div>
            <div ref={listRef} onScroll={handleListScroll} className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y">
                {filteredOptions.length > 0 ? (
                    filteredOptions.map((opt, i) => {
                        const optCode = getOptionCode(opt);
                        const optSecondaryCode = getSecondaryOptionCode(opt);
                        const optLabel = getOptionLabel(opt);
                        const codeMatch = shouldHighlight && optCode
                            ? analyzeFieldMatch(optCode, trimmedSearch, { docField: true })
                            : { matchType: 'none' };
                        const secondaryMatch = shouldHighlight && optSecondaryCode && !nitFocused
                            ? analyzeFieldMatch(optSecondaryCode, trimmedSearch, { docField: true })
                            : { matchType: 'none' };
                        const codeIsStrong = codeMatch.matchType === 'exact' || codeMatch.matchType === 'prefix';
                        const secondaryIsStrong = secondaryMatch.matchType === 'exact' || secondaryMatch.matchType === 'prefix';
                        const codeToneClass = codeIsStrong
                            ? 'text-emerald-700 font-bold'
                            : codeMatch.matchType === 'contains'
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-400';
                        const secondaryToneClass = secondaryIsStrong
                            ? 'text-emerald-700 font-black'
                            : secondaryMatch.matchType === 'contains'
                                ? 'text-amber-700 font-bold'
                                : nitFocused
                                    ? 'text-slate-400 font-medium'
                                    : 'text-indigo-500 font-bold';
                        return (
                            <div 
                                key={opt[valueKey] || opt.id || i}
                                onClick={() => handleSelect(opt)}
                                onMouseEnter={() => setFocusIdx(i)}
                                className={`px-4 py-3 sm:py-2.5 text-sm cursor-pointer flex items-center justify-between hover:bg-indigo-50 active:bg-indigo-100 transition-colors ${
                                    focusIdx === i ? 'bg-indigo-50' : ''
                                } ${
                                    isSelected(opt) ? 'text-indigo-700 font-bold' : 'text-slate-600'
                                }`}
                            >
                                <div className="flex items-center justify-between w-full min-w-0">
                                    <div className="flex flex-col flex-1 min-w-0 pr-2">
                                        {(optCode || optSecondaryCode) ? (
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-mono uppercase">
                                                {optCode ? (
                                                    <span className={codeToneClass}>
                                                        {codeLabel ? `${codeLabel}: ` : ''}
                                                        {shouldHighlight ? (
                                                            <HighlightedText text={optCode} query={trimmedSearch} docField />
                                                        ) : optCode}
                                                    </span>
                                                ) : null}
                                                {optCode && optSecondaryCode ? (
                                                    <span className="text-slate-300" aria-hidden="true">|</span>
                                                ) : null}
                                                {optSecondaryCode ? (
                                                    <span className={secondaryToneClass}>
                                                        {secondaryCodeLabel ? `${secondaryCodeLabel}: ` : ''}
                                                        {shouldHighlight && !nitFocused ? (
                                                            <HighlightedText text={optSecondaryCode} query={trimmedSearch} docField />
                                                        ) : optSecondaryCode}
                                                    </span>
                                                ) : null}
                                            </div>
                                        ) : null}
                                        <span className="truncate text-xs sm:text-[10px] font-bold text-slate-700">
                                            {shouldHighlight ? (
                                                <HighlightedText text={optLabel} query={trimmedSearch} />
                                            ) : optLabel}
                                        </span>
                                    </div>
                                    {opt.precio_unitario !== undefined && opt.precio_unitario !== null && (
                                        <span className="text-[11px] font-bold text-emerald-600 font-mono shrink-0 ml-2">
                                            ${parseFloat(opt.precio_unitario || 0).toFixed(2)}
                                        </span>
                                    )}
                                    {isSelected(opt) && <Check size={14} className="text-indigo-600 shrink-0 ml-2" />}
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <div className="px-4 py-8 text-center text-slate-400 text-sm italic">
                        {remoteLoading && loadOptions ? 'Cargando...' : 'No se encontraron resultados'}
                    </div>
                )}
            </div>
            {loadOptions && !remoteLoading && remoteHasMore && (
                <div className="p-1.5 border-t border-slate-100 text-center text-[9px] font-bold text-slate-400 uppercase tracking-widest shrink-0 bg-slate-50/50">
                    Deslice para cargar más...
                </div>
            )}
        </>
    );

    const dropdownPanel = (isOpen && (pos || showMobileSheet)) ? (
        showMobileSheet ? (
            <div
                className="fixed inset-0 z-[99999] bg-slate-950/50 backdrop-blur-xs flex items-start justify-center p-2 pt-3"
                onClick={(e) => {
                    if (e.target === e.currentTarget) setIsOpen(false);
                }}
            >
                <div
                    ref={dropdownRef}
                    className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col"
                    style={{
                        maxHeight: `${Math.max(200, Math.min(440, Math.round((pos?.viewportHeight || mobileViewportHeight || window.innerHeight) * 0.72)))}px`
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {searchPanelContent}
                </div>
            </div>
        ) : (
            <div 
                ref={dropdownRef}
                className={`z-[9999] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in duration-150 ${
                    isTop ? 'slide-in-from-bottom-2' : 'slide-in-from-top-2'
                }`}
                style={{
                    position: 'fixed',
                    left: `${pos.left}px`,
                    width: `${pos.width}px`,
                    maxHeight: `${pos.maxHeight}px`,
                    ...(isTop ? { bottom: `${pos.bottom}px` } : { top: `${pos.top}px` })
                }}
            >
                {searchPanelContent}
            </div>
        )
    ) : null;

    return (
        <div className="relative" ref={containerRef}>
            <div 
                ref={triggerRef}
                tabIndex={disabled ? -1 : 0}
                role="button"
                onClick={toggleOpen}
                onKeyDown={disabled ? undefined : handleKeyDown}
                className={`w-full px-3 py-1.5 bg-white border rounded-xl flex items-center justify-between transition-all text-[11px] font-bold uppercase outline-none shadow-xs ${
                    disabled
                    ? 'border-slate-100 text-slate-300 cursor-not-allowed'
                    : 'cursor-pointer focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 focus:bg-indigo-50/20 hover:border-slate-400'
                } ${isOpen ? 'border-indigo-600 ring-2 ring-indigo-600/30 bg-indigo-50/20' : 'border-slate-300'} ${className}`}
            >
                <div className="truncate pr-2">
                    {displayText ? (
                        <span className="truncate">{displayText}</span>
                    ) : (
                        <span className="text-slate-400">{placeholder}</span>
                    )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    {canClear && rawValue !== undefined && rawValue !== null && rawValue !== '' && !disabled && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                const syntheticClear = {
                                    target: { name, value: '' },
                                    currentTarget: { name, value: '' },
                                    value: '',
                                    toString: () => '',
                                    valueOf: () => ''
                                };
                                if (typeof onChange === 'function') {
                                    onChange(syntheticClear, null);
                                }
                            }}
                            className="p-0.5 hover:bg-slate-100 rounded text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                            title="Limpiar selección"
                            aria-label="Limpiar selección"
                        >
                            <X size={13} />
                        </button>
                    )}
                    <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[8px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/80 rounded" title="Presione Flecha Abajo o F4 para desplegar">
                        ↓ F4
                    </span>
                    <ChevronDown size={14} className={`text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </div>
            </div>

            {typeof document !== 'undefined' && isTabActive && dropdownPanel && createPortal(dropdownPanel, document.body)}

            <input type="hidden" name={name} value={rawValue || ''} />
        </div>
    );
});

SearchableSelect.displayName = 'SearchableSelect';

export default SearchableSelect;
