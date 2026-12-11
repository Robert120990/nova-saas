import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { RefreshCw, Save, Sparkles, ShieldCheck, Building2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../../context/AuthContext';

const POLICY_OPTIONS = [
    { value: 'inherit', label: 'Heredar del rol global' },
    { value: 'auto', label: 'Automática (sin perder datos)' },
    { value: 'prompt', label: 'Preguntar con pop-up' },
    { value: 'manual', label: 'Solo aviso en barra' },
];

const POLICY_BADGES = {
    auto: {
        label: 'Automática',
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    prompt: {
        label: 'Pop-up',
        cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    },
    manual: {
        label: 'Solo barra',
        cls: 'bg-slate-100 text-slate-700 border-slate-200',
    },
};

const getRecommendedPolicyForRole = (role) => {
    const name = String(role?.role_name || '').toLowerCase();
    const dash = String(role?.default_dashboard || '').toLowerCase();
    if (name.includes('superadmin') || name.includes('auditor')) return 'manual';
    if (
        name.includes('vendedor') ||
        name.includes('cajero') ||
        name.includes('caja') ||
        name.includes('tienda') ||
        name.includes('pista') ||
        dash === 'tienda' ||
        dash === 'pista'
    ) {
        return 'auto';
    }
    return 'prompt';
};

const UpdatePoliciesTab = () => {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const [draftPolicies, setDraftPolicies] = useState({});
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    const { data, isLoading } = useQuery({
        queryKey: ['company-update-policies', user?.company_id],
        queryFn: async () => (await axios.get('/api/settings/update-policies')).data,
        enabled: !!user?.company_id,
    });

    const roles = Array.isArray(data?.roles) ? data.roles : [];

    useEffect(() => {
        if (!Array.isArray(data?.roles)) return;
        const initial = {};
        data.roles.forEach((r) => {
            initial[r.role_id] = r.company_policy || 'inherit';
        });
        setDraftPolicies(initial);
        setHasUnsavedChanges(false);
    }, [data]);

    const saveMutation = useMutation({
        mutationFn: async (policies) => {
            const res = await axios.put('/api/settings/update-policies', { policies });
            return res.data;
        },
        onSuccess: (res) => {
            queryClient.setQueryData(['company-update-policies', user?.company_id], res);
            setHasUnsavedChanges(false);
            toast.success('Políticas de actualización de la empresa guardadas');
        },
        onError: (err) => {
            toast.error(err?.response?.data?.message || 'Error al guardar políticas de actualización');
        },
    });

    const handleSelectChange = (roleId, value) => {
        setDraftPolicies((prev) => ({ ...prev, [roleId]: value }));
        setHasUnsavedChanges(true);
    };

    const handleApplyRecommended = () => {
        const next = {};
        roles.forEach((r) => {
            next[r.role_id] = getRecommendedPolicyForRole(r);
        });
        setDraftPolicies(next);
        setHasUnsavedChanges(true);
        toast.info('Recomendación aplicada. Haz clic en "Guardar Políticas" para confirmar.');
    };

    const handleSave = (e) => {
        e.preventDefault();
        const payload = roles.map((r) => ({
            role_id: r.role_id,
            update_policy: draftPolicies[r.role_id] || 'inherit',
        }));
        saveMutation.mutate(payload);
    };

    if (isLoading) {
        return <div className="p-8 text-center text-sm text-slate-400">Cargando políticas de la empresa...</div>;
    }

    return (
        <form onSubmit={handleSave} className="space-y-6 animate-in fade-in duration-300">
            {/* Tarjeta informativa de jerarquía empresa -> rol */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 shrink-0">
                            <Building2 size={18} />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">
                                Actualizaciones para {user?.company_name || 'Empresa Actual'}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                Personaliza cómo recibe las actualizaciones cada rol dentro de esta empresa sin afectar a las demás empresas. Si seleccionas <em>Heredar del rol global</em>, usará la regla configurada en Seguridad → Roles.
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleApplyRecommended}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition-colors shrink-0 cursor-pointer"
                    >
                        <Sparkles size={14} />
                        Aplicar recomendado
                    </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-[11px]">
                    <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-3 py-2 text-emerald-800">
                        <strong>Automática:</strong> ideal para Ventas/Caja. Si hay un cobro o formulario abierto, espera a que termine y recarga preservando borrador y sesión.
                    </div>
                    <div className="rounded-xl bg-indigo-50/70 border border-indigo-200/80 px-3 py-2 text-indigo-800">
                        <strong>Pop-up:</strong> muestra el resumen de cambios para que administración o contabilidad decida cuándo recargar.
                    </div>
                    <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-slate-700">
                        <strong>Solo barra:</strong> no abre ventana emergente; deja el aviso discreto en la barra superior.
                    </div>
                </div>
            </div>

            {/* Tabla / Lista responsive por rol */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                                <th className="py-3 px-4">Rol</th>
                                <th className="py-3 px-4 text-center">Usuarios en empresa</th>
                                <th className="py-3 px-4">Política Global</th>
                                <th className="py-3 px-4">Política en esta Empresa</th>
                                <th className="py-3 px-4 text-center">Efectiva</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {(Array.isArray(roles) ? roles : []).map((role) => {
                                const selected = draftPolicies[role.role_id] || 'inherit';
                                const effective = selected === 'inherit' ? role.global_policy : selected;
                                const globalBadge = POLICY_BADGES[role.global_policy] || POLICY_BADGES.prompt;
                                const effBadge = POLICY_BADGES[effective] || POLICY_BADGES.prompt;

                                return (
                                    <tr key={role.role_id} className="hover:bg-slate-50/70 transition-colors">
                                        <td className="py-3 px-4">
                                            <div className="font-bold text-slate-900 text-[13px]">{role.role_name}</div>
                                            {role.default_dashboard && role.default_dashboard !== 'general' && (
                                                <span className="text-[10px] font-semibold text-slate-400 uppercase">
                                                    Vista: {role.default_dashboard}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 text-center">
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold text-[11px]">
                                                <Users size={11} />
                                                {role.users_count}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4">
                                            <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${globalBadge.cls}`}>
                                                {globalBadge.label}
                                            </span>
                                        </td>
                                        <td className="py-3 px-4">
                                            <select
                                                value={selected}
                                                onChange={(e) => handleSelectChange(role.role_id, e.target.value)}
                                                className="w-full max-w-[240px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                            >
                                                {POLICY_OPTIONS.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>
                                                        {opt.value === 'inherit' ? `${opt.label} (${globalBadge.label})` : opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                        <td className="py-3 px-4 text-center">
                                            <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${effBadge.cls}`}>
                                                {effBadge.label}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* Vista móvil (320px-767px) */}
                <div className="md:hidden divide-y divide-slate-100">
                    {(Array.isArray(roles) ? roles : []).map((role) => {
                        const selected = draftPolicies[role.role_id] || 'inherit';
                        const effective = selected === 'inherit' ? role.global_policy : selected;
                        const globalBadge = POLICY_BADGES[role.global_policy] || POLICY_BADGES.prompt;
                        const effBadge = POLICY_BADGES[effective] || POLICY_BADGES.prompt;

                        return (
                            <div key={role.role_id} className="p-4 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <div className="font-bold text-slate-900 text-sm">{role.role_name}</div>
                                        <div className="text-[11px] text-slate-500">
                                            {role.users_count} {role.users_count === 1 ? 'usuario' : 'usuarios'} · Global: {globalBadge.label}
                                        </div>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${effBadge.cls}`}>
                                        {effBadge.label}
                                    </span>
                                </div>

                                <select
                                    value={selected}
                                    onChange={(e) => handleSelectChange(role.role_id, e.target.value)}
                                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                >
                                    {POLICY_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.value === 'inherit' ? `${opt.label} (${globalBadge.label})` : opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Footer de guardado */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                    <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
                    <span>Los usuarios conectados reciben el cambio de política automáticamente vía heartbeat (~60s).</span>
                </div>

                <button
                    type="submit"
                    disabled={saveMutation.isPending || !hasUnsavedChanges}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                    {saveMutation.isPending ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
                    <span>{saveMutation.isPending ? 'Guardando...' : 'Guardar Políticas'}</span>
                </button>
            </div>
        </form>
    );
};

export default UpdatePoliciesTab;
