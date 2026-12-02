import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Plus, ArrowLeft, AlertTriangle, Loader2, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { unwrapList } from '../../utils/apiUtils';
import { compactAccountCode } from '../../utils/accountSearch';

const fieldCls = "w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all";
const labelCls = "text-[10px] font-black uppercase text-slate-400 tracking-wider ml-1 block mb-1";

const QuickCreateAccountPanel = ({
    initialSearch = '',
    accounts = [],
    onCancel,
    onCreated
}) => {
    const { user } = useAuth();
    const companyId = user?.company_id;
    const headers = useMemo(() => ({ 'x-company-id': companyId }), [companyId]);
    const queryClient = useQueryClient();

    const { data: accountTypes = [] } = useQuery({
        queryKey: ['accountTypes', companyId],
        queryFn: async ({ signal }) => unwrapList(await axios.get('/api/accounting/account-types', { headers, signal })),
        enabled: !!companyId
    });

    const { data: catalogAccounts = [] } = useQuery({
        queryKey: ['accounts', companyId],
        queryFn: async ({ signal }) => unwrapList(await axios.get('/api/accounting/accounts', { headers, signal })),
        enabled: !!companyId
    });

    const allAccounts = catalogAccounts.length > 0 ? catalogAccounts : (Array.isArray(accounts) ? accounts : []);

    const [accountTypeId, setAccountTypeId] = useState('');
    const [parentId, setParentId] = useState('');
    const [code, setCode] = useState('');
    const [name, setName] = useState('');
    const [allowsEntries, setAllowsEntries] = useState(true);
    const [active, setActive] = useState(true);

    // Pre-cargar código o nombre y sugerir padre según la búsqueda inicial
    useEffect(() => {
        const trimmed = String(initialSearch || '').trim();
        if (!trimmed) return;

        if (/^\d/.test(trimmed)) {
            const firstToken = trimmed.split(/\s+/)[0];
            const restText = trimmed.slice(firstToken.length).trim();
            setCode(firstToken);
            if (restText) setName(restText.toUpperCase());

            const targetCompact = compactAccountCode(firstToken);
            let bestParent = null;
            for (const acc of allAccounts) {
                const accCode = String(acc.code || '');
                const accCompact = compactAccountCode(accCode);
                if (
                    accCode &&
                    (firstToken.startsWith(accCode) || (targetCompact && accCompact && targetCompact.startsWith(accCompact))) &&
                    accCompact !== targetCompact
                ) {
                    if (!bestParent || String(acc.code).length > String(bestParent.code).length) {
                        bestParent = acc;
                    }
                }
            }
            if (bestParent) {
                setParentId(String(bestParent.id));
                if (bestParent.account_type_id) {
                    setAccountTypeId(String(bestParent.account_type_id));
                }
            }
        } else {
            setName(trimmed.toUpperCase());
        }
    }, [initialSearch, allAccounts]);

    useEffect(() => {
        if (!accountTypeId && accountTypes.length > 0) {
            setAccountTypeId(String(accountTypes[0].id));
        }
    }, [accountTypeId, accountTypes]);

    const parentOptions = useMemo(() =>
        allAccounts
            .filter(a => !accountTypeId || String(a.account_type_id) === String(accountTypeId))
            .sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), 'es', { numeric: true })),
    [allAccounts, accountTypeId]);

    const duplicateAccount = useMemo(() => {
        const c = String(code || '').trim().toLowerCase();
        if (!c) return null;
        return allAccounts.find(a => String(a.code || '').trim().toLowerCase() === c) || null;
    }, [allAccounts, code]);

    const handleParentChange = (nextParentId) => {
        setParentId(nextParentId);
        if (!nextParentId) return;
        const p = allAccounts.find(a => String(a.id) === String(nextParentId));
        if (p) {
            if (p.account_type_id) setAccountTypeId(String(p.account_type_id));
            if (!code.trim() && p.code) {
                setCode(p.code);
            }
        }
    };

    const createMutation = useMutation({
        mutationFn: async (payload) => (await axios.post('/api/accounting/accounts', payload, { headers })).data,
        onSuccess: async (created) => {
            const typeObj = accountTypes.find(t => String(t.id) === String(created.account_type_id));
            const parentObj = allAccounts.find(a => String(a.id) === String(created.parent_id));
            const enriched = {
                ...created,
                type_name: typeObj?.name || created.type_name || '',
                parent_name: parentObj?.name || created.parent_name || ''
            };

            await queryClient.invalidateQueries({ queryKey: ['accounts'] });
            await queryClient.refetchQueries({ queryKey: ['accounts'] });
            toast.success(`Cuenta ${enriched.code} - ${enriched.name} creada`);
            onCreated?.(enriched);
        },
        onError: (err) => {
            const msg = err?.response?.data?.message || err?.response?.data?.error || err.message || 'Error al crear cuenta';
            toast.error(msg);
        }
    });

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!accountTypeId) return toast.error('Selecciona el tipo de cuenta');
        if (!code.trim()) return toast.error('El código de cuenta es obligatorio');
        if (!name.trim()) return toast.error('El nombre de cuenta es obligatorio');
        if (duplicateAccount) return toast.error(`Ya existe una cuenta con el código ${duplicateAccount.code}`);

        createMutation.mutate({
            account_type_id: Number(accountTypeId),
            parent_id: parentId ? Number(parentId) : null,
            code: code.trim(),
            name: name.trim(),
            allows_entries: allowsEntries ? 1 : 0,
            active: active ? 1 : 0
        });
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <button
                    type="button"
                    onClick={onCancel}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-indigo-600 transition-colors"
                >
                    <ArrowLeft size={14} />
                    <span>Volver a búsqueda</span>
                </button>
                <span className="text-[10px] font-black uppercase text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
                    Nueva Cuenta Contable
                </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                    <label className={labelCls}>Tipo de Cuenta *</label>
                    <select
                        value={accountTypeId}
                        onChange={(e) => setAccountTypeId(e.target.value)}
                        required
                        className={fieldCls}
                    >
                        <option value="">Seleccionar tipo...</option>
                        {(Array.isArray(accountTypes) ? accountTypes : []).map(t => (
                            <option key={t.id} value={t.id}>{t.code} - {t.name}</option>
                        ))}
                    </select>
                </div>

                <div>
                    <label className={labelCls}>Cuenta Padre (Opcional)</label>
                    <select
                        value={parentId}
                        onChange={(e) => handleParentChange(e.target.value)}
                        className={fieldCls}
                    >
                        <option value="">Ninguna (cuenta raíz)</option>
                        {(Array.isArray(parentOptions) ? parentOptions : []).map(a => (
                            <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                        ))}
                    </select>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                    <label className={labelCls}>Código *</label>
                    <input
                        autoFocus
                        type="text"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="Ej: 1101.01.05"
                        required
                        className={`${fieldCls} font-mono`}
                    />
                    {duplicateAccount && (
                        <p className="text-[10px] font-bold text-rose-600 mt-1 flex items-center gap-1">
                            <AlertTriangle size={11} /> Ya existe: {duplicateAccount.name}
                        </p>
                    )}
                </div>

                <div className="sm:col-span-2">
                    <label className={labelCls}>Nombre Completo de la Cuenta *</label>
                    <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ej: CAJA CHICA SUCURSAL MIRAFLORES"
                        required
                        className={fieldCls}
                    />
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2.5">
                <label className="flex items-center gap-2 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={allowsEntries}
                        onChange={(e) => setAllowsEntries(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-700">
                        Permite asientos (cuenta de detalle)
                    </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => setActive(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-700">Activa</span>
                </label>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                    type="button"
                    onClick={onCancel}
                    disabled={createMutation.isPending}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                    Cancelar
                </button>
                <button
                    type="submit"
                    disabled={createMutation.isPending || Boolean(duplicateAccount)}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-black uppercase flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                    {createMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : (allowsEntries ? <Check size={14} /> : <Plus size={14} />)}
                    <span>{createMutation.isPending ? 'Guardando...' : (allowsEntries ? 'Crear y Seleccionar' : 'Guardar Cuenta')}</span>
                </button>
            </div>
        </form>
    );
};

export default QuickCreateAccountPanel;
