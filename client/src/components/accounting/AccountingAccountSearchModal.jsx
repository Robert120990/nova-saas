import { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Search, Plus, X, CheckCircle2, FolderTree } from 'lucide-react';
import Modal from '../ui/Modal';
import { useAuth } from '../../context/AuthContext';
import { unwrapList } from '../../utils/apiUtils';
import { filterAndRankAccounts } from '../../utils/accountSearch';
import QuickCreateAccountPanel from './QuickCreateAccountPanel';

const AccountingAccountSearchModal = ({
    open,
    onClose,
    onSelect,
    initialQuery = '',
    accounts: fallbackAccounts = [],
    defaultOnlyDetail = true
}) => {
    const { user } = useAuth();
    const companyId = user?.company_id;
    const headers = useMemo(() => ({ 'x-company-id': companyId }), [companyId]);

    const [mode, setMode] = useState('search'); // 'search' | 'create'
    const [searchText, setSearchText] = useState('');
    const [selectedTypeId, setSelectedTypeId] = useState('');
    const [onlyDetail, setOnlyDetail] = useState(defaultOnlyDetail);
    const [highlightedIdx, setHighlightedIdx] = useState(0);

    const searchInputRef = useRef(null);
    const listItemRefs = useRef([]);

    const { data: fetchedAccounts = [] } = useQuery({
        queryKey: ['accounts', companyId],
        queryFn: async ({ signal }) => unwrapList(await axios.get('/api/accounting/accounts', { headers, signal })),
        enabled: Boolean(open && companyId)
    });

    const { data: accountTypes = [] } = useQuery({
        queryKey: ['accountTypes', companyId],
        queryFn: async ({ signal }) => unwrapList(await axios.get('/api/accounting/account-types', { headers, signal })),
        enabled: Boolean(open && companyId)
    });

    const catalogAccounts = fetchedAccounts.length > 0
        ? fetchedAccounts
        : (Array.isArray(fallbackAccounts) ? fallbackAccounts : []);

    useEffect(() => {
        if (!open) return;
        setMode('search');
        setSearchText(initialQuery || '');
        setSelectedTypeId('');
        setOnlyDetail(defaultOnlyDetail);
        setHighlightedIdx(0);
        const timer = setTimeout(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        }, 40);
        return () => clearTimeout(timer);
    }, [open, initialQuery, defaultOnlyDetail]);

    const filteredAccounts = useMemo(() =>
        filterAndRankAccounts(catalogAccounts, searchText, {
            typeId: selectedTypeId,
            onlyDetail
        }),
    [catalogAccounts, searchText, selectedTypeId, onlyDetail]);

    useEffect(() => {
        setHighlightedIdx(0);
    }, [searchText, selectedTypeId, onlyDetail]);

    useEffect(() => {
        const el = listItemRefs.current[highlightedIdx];
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'nearest' });
        }
    }, [highlightedIdx]);

    const handleChooseAccount = (acc) => {
        if (!acc) return;
        const isDetail = acc.allows_entries === 1 || acc.allows_entries === true;
        if (!isDetail) return;
        onSelect?.(acc);
        onClose?.();
    };

    const handleSearchKeyDown = (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filteredAccounts.length > 0) {
                setHighlightedIdx(prev => Math.min(filteredAccounts.length - 1, prev + 1));
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (filteredAccounts.length > 0) {
                setHighlightedIdx(prev => Math.max(0, prev - 1));
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const candidate = filteredAccounts[highlightedIdx] || filteredAccounts[0];
            if (candidate && (candidate.allows_entries === 1 || candidate.allows_entries === true)) {
                handleChooseAccount(candidate);
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose?.();
        }
    };

    if (!open) return null;

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span>{mode === 'create' ? 'Agregar Nueva Cuenta Contable' : 'Búsqueda Avanzada de Cuentas'}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-700 font-mono text-[11px] font-black">
                        F3
                    </span>
                </div>
            }
            maxWidth="max-w-4xl"
            zIndex="z-[90]"
        >
            {mode === 'create' ? (
                <QuickCreateAccountPanel
                    initialSearch={searchText}
                    accounts={catalogAccounts}
                    onCancel={() => setMode('search')}
                    onCreated={(created) => {
                        const isDetail = created.allows_entries === 1 || created.allows_entries === true;
                        if (isDetail) {
                            onSelect?.(created);
                            onClose?.();
                        } else {
                            setMode('search');
                            setOnlyDetail(false);
                            setSearchText(created.code || '');
                        }
                    }}
                />
            ) : (
                <div className="space-y-3 pt-1">
                    {/* Barra de búsqueda + Botón Agregar Cuenta */}
                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <div className="relative flex-1">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                placeholder="Buscar por código o nombre (letras y números, ej: 1101 caja, iva 21, 510201)..."
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                onKeyDown={handleSearchKeyDown}
                                className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all"
                            />
                            {searchText && (
                                <button
                                    type="button"
                                    onClick={() => setSearchText('')}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                                    title="Limpiar búsqueda"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={() => setMode('create')}
                            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0"
                        >
                            <Plus size={15} />
                            <span>Agregar Cuenta</span>
                        </button>
                    </div>

                    {/* Filtros por Tipo + Detalle + Contador */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/70 rounded-xl px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setSelectedTypeId('')}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-colors ${
                                    !selectedTypeId ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                }`}
                            >
                                Todas
                            </button>
                            {(Array.isArray(accountTypes) ? accountTypes : []).map(t => (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setSelectedTypeId(prev => String(prev) === String(t.id) ? '' : String(t.id))}
                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase transition-colors ${
                                        String(selectedTypeId) === String(t.id)
                                            ? 'bg-indigo-600 text-white'
                                            : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {t.name}
                                </button>
                            ))}
                        </div>

                        <div className="flex items-center gap-3">
                            <label className="flex items-center gap-1.5 cursor-pointer select-none text-[11px] font-bold text-slate-600">
                                <input
                                    type="checkbox"
                                    checked={onlyDetail}
                                    onChange={(e) => setOnlyDetail(e.target.checked)}
                                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                                />
                                <span>Solo de detalle</span>
                            </label>
                            <span className="text-[10px] font-bold text-slate-400">
                                {filteredAccounts.length} resultado{filteredAccounts.length === 1 ? '' : 's'}
                            </span>
                        </div>
                    </div>

                    {/* Lista amplia con nombres completos sin recortar */}
                    <div className="max-h-[54vh] overflow-y-auto border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white">
                        {filteredAccounts.length === 0 ? (
                            <div className="py-10 px-4 text-center text-slate-400 space-y-3">
                                <Search size={36} className="mx-auto opacity-25" />
                                <div>
                                    <p className="font-black uppercase tracking-wider text-xs text-slate-500">
                                        No se encontraron cuentas para &quot;{searchText}&quot;
                                    </p>
                                    <p className="text-[11px] text-slate-400 mt-0.5">
                                        Puedes crearla directamente ahora sin salir de esta pantalla.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setMode('create')}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors"
                                >
                                    <Plus size={14} />
                                    <span>Crear cuenta {searchText ? `"${searchText}"` : ''}</span>
                                </button>
                            </div>
                        ) : (
                            (Array.isArray(filteredAccounts) ? filteredAccounts : []).map((a, idx) => {
                                const isDetail = a.allows_entries === 1 || a.allows_entries === true;
                                const isActiveHighlight = idx === highlightedIdx;
                                return (
                                    <button
                                        key={a.id}
                                        ref={el => { listItemRefs.current[idx] = el; }}
                                        type="button"
                                        disabled={!isDetail}
                                        onClick={() => handleChooseAccount(a)}
                                        onMouseEnter={() => setHighlightedIdx(idx)}
                                        className={`w-full text-left px-4 py-2.5 flex items-start gap-3 transition-colors ${
                                            !isDetail
                                                ? 'opacity-50 cursor-not-allowed bg-slate-50/40'
                                                : isActiveHighlight
                                                    ? 'bg-indigo-50 border-l-4 border-l-indigo-600 cursor-pointer'
                                                    : 'hover:bg-slate-50 cursor-pointer'
                                        }`}
                                    >
                                        <span className={`font-mono text-xs font-black px-2 py-0.5 rounded-md shrink-0 mt-0.5 ${
                                            isDetail ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70' : 'bg-slate-100 text-slate-500'
                                        }`}>
                                            {a.code}
                                        </span>

                                        <div className="flex-1 min-w-0">
                                            <div className={`text-[13px] font-bold whitespace-normal break-words leading-snug ${
                                                isDetail ? 'text-slate-800' : 'text-slate-500'
                                            }`}>
                                                {a.name}
                                            </div>
                                            {a.parent_name && (
                                                <div className="text-[10px] text-slate-400 font-medium mt-0.5 whitespace-normal break-words">
                                                    Padre: {a.parent_name}
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0 pt-0.5">
                                            {a.type_name && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 whitespace-nowrap">
                                                    {a.type_name}
                                                </span>
                                            )}
                                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                                                isDetail ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                                            }`}>
                                                {isDetail ? <CheckCircle2 size={11} /> : <FolderTree size={11} />}
                                                <span>{isDetail ? 'Detalle' : 'Grupo'}</span>
                                            </span>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 font-medium pt-0.5">
                        <span>
                            Usa <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-mono text-slate-600">↑</kbd> <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-mono text-slate-600">↓</kbd> para navegar y <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-mono text-slate-600">Enter</kbd> para seleccionar
                        </span>
                        <span>
                            Presiona <kbd className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded font-mono text-slate-600">ESC</kbd> para cerrar
                        </span>
                    </div>
                </div>
            )}
        </Modal>
    );
};

export default AccountingAccountSearchModal;
