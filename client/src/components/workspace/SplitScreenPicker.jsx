import { useState, useMemo } from 'react';
import { Search, Columns2, X, Pin, ArrowRight, Layers } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useMenuItems } from '../../hooks/useMenuItems';
import iconMap from '../../config/iconMap';
import {
    STATIC_ROUTE_META,
    normalizeTabId,
    isPathAllowedForUser,
} from './tabRouteMeta';

/**
 * Selector estilo navegador (Edge Split Screen) para elegir qué pestaña o módulo
 * abrir en el panel izquierdo o derecho de la pantalla dividida.
 */
const SplitScreenPicker = ({
    side = 'right',
    otherTabId = null,
    tabs = [],
    isFocused = false,
    widthStyle,
    order = 3,
    onFocusPane,
    onSelectTab,
    onCancel,
}) => {
    const { user } = useAuth();
    const { flatItems = [] } = useMenuItems();
    const [query, setQuery] = useState('');
    const [highlightIdx, setHighlightIdx] = useState(0);

    const openCandidates = useMemo(() => {
        return tabs
            .filter((t) => t.id && t.id !== otherTabId)
            .map((t) => ({
                id: t.id,
                fullPath: t.fullPath || t.id,
                label: t.label,
                icon: t.icon,
                pinned: Boolean(t.pinned),
                groupLabel: 'Pestaña abierta',
                isOpenTab: true,
            }));
    }, [tabs, otherTabId]);

    const moduleCandidates = useMemo(() => {
        const byId = new Map();
        const openSet = new Set(tabs.map((t) => t.id));
        const itemMap = new Map(flatItems.map((i) => [i.id, i]));

        const getGroupLabel = (item) => {
            let curr = item;
            const visited = new Set();
            while (curr?.parent_id && !visited.has(curr.id)) {
                visited.add(curr.id);
                const parent = itemMap.get(curr.parent_id);
                if (!parent) break;
                curr = parent;
            }
            return curr && curr.id !== item.id ? curr.label : 'General';
        };

        flatItems.forEach((item) => {
            if (!item?.path || item.hide_in_menu) return;
            const id = normalizeTabId(item.path);
            if (!id || id === otherTabId || openSet.has(id) || byId.has(id)) return;
            if (!isPathAllowedForUser(id, user, flatItems)) return;
            byId.set(id, {
                id,
                fullPath: item.path,
                label: item.label || STATIC_ROUTE_META[id]?.label || id,
                icon: typeof item.icon === 'string' ? item.icon : (STATIC_ROUTE_META[id]?.icon || 'FileText'),
                groupLabel: getGroupLabel(item),
                isOpenTab: false,
            });
        });

        Object.entries(STATIC_ROUTE_META).forEach(([path, meta]) => {
            const id = normalizeTabId(path);
            if (!id || id === otherTabId || openSet.has(id) || byId.has(id)) return;
            if (!isPathAllowedForUser(id, user, flatItems)) return;
            byId.set(id, {
                id,
                fullPath: id,
                label: meta.label,
                icon: meta.icon,
                groupLabel: 'Acceso rápido',
                isOpenTab: false,
            });
        });

        return Array.from(byId.values());
    }, [flatItems, tabs, otherTabId, user]);

    const filtered = useMemo(() => {
        const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const matches = (entry) => {
            if (tokens.length === 0) return true;
            const hay = `${entry.label} ${entry.groupLabel} ${entry.id}`.toLowerCase();
            return tokens.every((tok) => hay.includes(tok));
        };
        const openList = openCandidates.filter(matches);
        const modList = moduleCandidates.filter(matches).slice(0, tokens.length > 0 ? 30 : 24);
        return {
            openList,
            modList,
            all: [...openList, ...modList],
        };
    }, [openCandidates, moduleCandidates, query]);

    const safeIdx = filtered.all.length > 0 ? Math.min(highlightIdx, filtered.all.length - 1) : 0;

    const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel?.();
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightIdx((prev) => (filtered.all.length > 0 ? (prev + 1) % filtered.all.length : 0));
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightIdx((prev) =>
                filtered.all.length > 0 ? (prev - 1 + filtered.all.length) % filtered.all.length : 0
            );
            return;
        }
        if (e.key === 'Enter' && filtered.all[safeIdx]) {
            e.preventDefault();
            onSelectTab?.(filtered.all[safeIdx].fullPath || filtered.all[safeIdx].id, side);
        }
    };

    const renderCard = (entry, globalIdx) => {
        const IconComp = iconMap[entry.icon] || iconMap.FileText || Layers;
        const isHighlighted = globalIdx === safeIdx;
        return (
            <button
                key={entry.id}
                type="button"
                onMouseEnter={() => setHighlightIdx(globalIdx)}
                onClick={() => onSelectTab?.(entry.fullPath || entry.id, side)}
                className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all group ${
                    isHighlighted
                        ? 'bg-indigo-50/90 border-indigo-400 shadow-xs'
                        : 'bg-white border-slate-200/80 hover:border-indigo-300 hover:bg-indigo-50/40'
                }`}
            >
                <div className="flex items-center gap-2.5 min-w-0">
                    <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                            isHighlighted
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600 group-hover:bg-indigo-100 group-hover:text-indigo-700'
                        }`}
                    >
                        <IconComp size={15} />
                    </span>
                    <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 truncate flex items-center gap-1.5">
                            <span className="truncate">{entry.label}</span>
                            {entry.pinned && <Pin size={10} className="text-amber-500 shrink-0" />}
                        </div>
                        <div className="text-[10px] font-medium text-slate-400 truncate">
                            {entry.groupLabel}
                        </div>
                    </div>
                </div>
                <ArrowRight
                    size={13}
                    className={`shrink-0 transition-transform ${
                        isHighlighted ? 'text-indigo-600 translate-x-0.5' : 'text-slate-300 group-hover:text-indigo-500'
                    }`}
                />
            </button>
        );
    };

    return (
        <div
            data-split-pane={side}
            style={{ ...widthStyle, order }}
            onMouseDownCapture={() => onFocusPane?.(side)}
            onFocusCapture={() => onFocusPane?.(side)}
            className={`relative flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-slate-100/90 ${
                isFocused ? 'ring-2 ring-inset ring-indigo-500/60' : ''
            }`}
        >
            {/* Mini cabecera del selector */}
            <div className="px-3 py-1.5 bg-slate-900 text-slate-200 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0 ${
                            isFocused ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-400'
                        }`}
                    >
                        {side === 'left' ? 'IZQ' : 'DER'} · {isFocused ? 'ACTIVO' : 'EN ESPERA'}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-300 truncate">
                        Elige qué pantalla abrir aquí
                    </span>
                </div>
                <button
                    type="button"
                    onClick={onCancel}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    title="Salir de pantalla dividida (Alt+S)"
                >
                    <X size={14} />
                </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
                <div className="max-w-2xl mx-auto space-y-5">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20 shrink-0">
                            <Columns2 size={20} />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
                                Pantalla Dividida
                            </h2>
                            <p className="text-xs text-slate-500">
                                Selecciona una pestaña abierta, un módulo o haz clic desde el menú lateral / <span className="font-mono font-bold">Ctrl+K</span>.
                            </p>
                        </div>
                    </div>

                    {/* Buscador */}
                    <div className="relative">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            autoFocus
                            type="text"
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setHighlightIdx(0);
                            }}
                            onKeyDown={handleKeyDown}
                            placeholder="Buscar pestaña o módulo (ej. POS, Compras, Kardex, Clientes)..."
                            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 shadow-xs"
                        />
                    </div>

                    {filtered.openList.length > 0 && (
                        <div className="space-y-2">
                            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                Pestañas abiertas
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {filtered.openList.map((entry, idx) => renderCard(entry, idx))}
                            </div>
                        </div>
                    )}

                    {filtered.modList.length > 0 && (
                        <div className="space-y-2">
                            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                Módulos y pantallas
                            </h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {filtered.modList.map((entry, idx) =>
                                    renderCard(entry, filtered.openList.length + idx)
                                )}
                            </div>
                        </div>
                    )}

                    {filtered.all.length === 0 && (
                        <div className="text-center py-10 bg-white rounded-2xl border border-slate-200/80">
                            <p className="text-xs font-bold text-slate-500">
                                No se encontraron pantallas que coincidan con &ldquo;{query}&rdquo;
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default SplitScreenPicker;
