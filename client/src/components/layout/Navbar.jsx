import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useUpdate } from '../../context/UpdateContext';
import { useTickets } from '../../context/TicketContext';
import { useSafeNavigate } from '../../hooks/useSafeNavigate';
import { LogOut, Building2, GitBranch, ChevronRight, ChevronDown, Check, X, Save, Eye, EyeOff, Menu, Sparkles, Ticket, GraduationCap } from 'lucide-react';
import NotificationBell from '../ui/NotificationBell';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';

const Navbar = ({ onToggleMobileMenu }) => {
    const { logout, user, selectContext, updateUser } = useAuth();
    const { updateAvailable, updateInfo, waitingForCleanState, openModal } = useUpdate();
    const { openQuickTicket } = useTickets();
    const { confirmAction, safeNavigate } = useSafeNavigate();
    const location = useLocation();
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    // Profile modal state
    const [showProfile, setShowProfile] = useState(false);
    const [profileForm, setProfileForm] = useState({});
    const [showPassword, setShowPassword] = useState(false);
    const [saving, setSaving] = useState(false);

    const openProfile = () => {
        setProfileForm({
            nombre: user?.nombre || '',
            email: user?.email || '',
            username: user?.username || '',
            password: '',
            enable_workspace_tabs: Boolean(user?.enable_workspace_tabs),
        });
        setShowPassword(false);
        setShowProfile(true);
    };

    const handleSaveProfile = async (e) => {
        e.preventDefault();
        if (!profileForm.nombre || !profileForm.username) {
            return toast.error('El nombre y usuario son requeridos');
        }
        if (Boolean(user?.enable_workspace_tabs) && !profileForm.enable_workspace_tabs) {
            const confirmed = await confirmAction(null, {
                title: '¿Desactivar modo multipestaña?',
                message: 'Tienes pestañas con cambios sin guardar. Al desactivar la navegación por pestañas se cerrarán las pestañas en segundo plano y esos cambios se perderán.',
                confirmLabel: 'Descartar y desactivar',
                cancelLabel: 'Cancelar'
            });
            if (!confirmed) return;
        }
        const identityChanged =
            profileForm.nombre !== (user?.nombre || '') ||
            profileForm.email !== (user?.email || '') ||
            profileForm.username !== (user?.username || '') ||
            Boolean(profileForm.password && profileForm.password.trim() !== '');

        setSaving(true);
        try {
            const { data } = await axios.put('/api/users/me', {
                ...profileForm,
                enable_workspace_tabs: profileForm.enable_workspace_tabs ? 1 : 0,
            });
            await updateUser({
                ...data,
                enable_workspace_tabs: Boolean(data?.enable_workspace_tabs ?? profileForm.enable_workspace_tabs),
            });
            toast.success('Perfil actualizado correctamente');
            setShowProfile(false);
            if (identityChanged) {
                window.location.reload(); // Bruteforce sync solo si cambió identidad/credenciales
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al actualizar perfil');
        } finally {
            setSaving(false);
        }
    };

    const { data: access = [] } = useQuery({
        queryKey: ['my-access'],
        queryFn: async () => (await axios.get('/api/auth/me/access')).data,
        staleTime: 5 * 60 * 1000,
    });

    // Sincronizar en caliente los enabled_modules de la empresa activa
    useEffect(() => {
        if (!access || access.length === 0 || !user?.company_id) return;
        const currentCompany = access.find(c => c.id === user.company_id);
        if (currentCompany && currentCompany.enabled_modules) {
            let mods = currentCompany.enabled_modules;
            if (typeof mods === 'string') {
                try { mods = JSON.parse(mods); } catch { mods = []; }
            }
            if (Array.isArray(mods)) {
                if (user.company_id === 9) {
                    if (!mods.includes('egg_industrial')) mods.push('egg_industrial');
                    if (!mods.includes('crm')) mods.push('crm');
                    if (!mods.includes('biometric')) mods.push('biometric');
                }
                const currentMods = user.enabled_modules || [];
                const isDifferent = mods.length !== currentMods.length || !mods.every(m => currentMods.includes(m));
                if (isDifferent) {
                    updateUser({ enabled_modules: mods });
                }
            }
        }
    }, [access, user?.company_id, user?.enabled_modules]);

    const handleSwitch = async (companyId, branchId) => {
        const confirmed = await confirmAction(null, {
            title: '¿Cambiar de empresa o sucursal?',
            message: 'Tienes información ingresada en esta pantalla que aún no ha sido guardada. Si cambias de empresa o sucursal, estos datos se perderán.',
            confirmLabel: 'Descartar y cambiar',
            cancelLabel: 'Permanecer aquí'
        });
        if (!confirmed) return;

        try {
            const company = access.find(c => c.id === companyId);
            const branch = company?.branches.find(b => b.id === branchId);
            
            await selectContext(companyId, branchId);
            setIsMenuOpen(false);
            
            toast.success(
                <div className="flex flex-col">
                    <span className="font-bold">Cambio de contexto exitoso</span>
                    <span className="text-xs opacity-80">{company?.razon_social} - {branch?.nombre}</span>
                </div>
            );
        } catch (error) {
            console.error('Error switching context:', error);
            toast.error('Error al cambiar de empresa');
        }
    };

    return (
        <header data-theme-shell="navbar" className="h-16 bg-[#0c1524] border-b border-slate-800/70 flex items-center justify-between px-2.5 sm:px-6 sticky top-0 z-40 shadow-lg gap-1.5 sm:gap-4">
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
                {/* Botón menú hamburguesa para móvil */}
                <button
                    onClick={onToggleMobileMenu}
                    className="md:hidden p-2 text-slate-300 hover:text-white bg-slate-800/50 hover:bg-slate-800 rounded-xl border border-slate-700/50 transition-colors shrink-0"
                    title="Abrir menú"
                >
                    <Menu size={18} />
                </button>

                {/* Context Switcher / Breadcrumb */}
                <div className="relative min-w-0 flex-1 md:flex-initial">
                    <button 
                        onClick={() => setIsMenuOpen(!isMenuOpen)}
                        className="flex items-center gap-1.5 sm:gap-4 bg-slate-800/40 hover:bg-slate-800/60 border border-slate-700/50 rounded-xl px-2 sm:px-5 py-1.5 sm:py-2 transition-all group w-full max-w-[170px] xs:max-w-[220px] sm:max-w-none md:min-w-[450px]"
                    >
                        <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-indigo-500/10 flex items-center justify-center border border-indigo-500/20 shrink-0">
                                <Building2 size={15} className="text-indigo-400" />
                            </div>
                            <div className="flex flex-col items-start leading-tight overflow-hidden min-w-0">
                                <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-widest">Empresa</span>
                                <span className="text-xs sm:text-sm font-bold text-slate-200 truncate w-full text-left">
                                    {user?.company_name || 'Empresa'}
                                </span>
                            </div>
                        </div>
                        
                        <ChevronRight size={14} className="text-slate-600 flex-shrink-0 hidden sm:block" />
                        
                        <div className="hidden sm:flex items-center gap-3 flex-1 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20 shrink-0">
                                <GitBranch size={16} className="text-emerald-400" />
                            </div>
                            <div className="flex flex-col items-start leading-tight overflow-hidden min-w-0">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Sucursal</span>
                                <span className="text-sm font-bold text-slate-200 truncate w-full text-left">
                                    {user?.branch_name || 'Sucursal'}
                                </span>
                            </div>
                        </div>

                        <ChevronDown size={16} className={`ml-1 sm:ml-2 text-slate-500 transition-transform flex-shrink-0 ${isMenuOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Dropdown Menu */}
                    {isMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-10" onClick={() => setIsMenuOpen(false)} />
                            <div data-theme-preserve="true" className="fixed left-2 right-2 top-16 sm:absolute sm:left-0 sm:top-full sm:mt-2 sm:w-[450px] sm:max-w-[500px] md:w-[500px] bg-[#0f172a] rounded-2xl shadow-2xl border border-slate-800 p-2 z-20 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
                                <div className="px-4 py-3 border-b border-slate-800/50 mb-2">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Cambiar de Contexto</span>
                                </div>
                                <div className="max-h-[350px] sm:max-h-[500px] overflow-y-auto custom-scrollbar px-1">
                                    {access.map(company => (
                                        <div key={company.id} className="mb-3">
                                            <div className="px-3 py-1.5 flex items-center gap-2 text-[10px] font-bold text-indigo-400 bg-indigo-500/5 rounded-lg mb-1 border border-indigo-500/10">
                                                <Building2 size={12} />
                                                {company.razon_social}
                                            </div>
                                            <div className="space-y-0.5">
                                                {company.branches.map(branch => {
                                                    const isActive = user?.company_id === company.id && user?.branch_id === branch.id;
                                                    return (
                                                        <button
                                                            key={branch.id}
                                                            onClick={() => !isActive && handleSwitch(company.id, branch.id)}
                                                            className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl transition-all ${
                                                                isActive 
                                                                ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-600/30 cursor-default' 
                                                                : 'hover:bg-slate-800 text-slate-400 hover:text-slate-100 group border border-transparent'
                                                            }`}
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                <GitBranch size={16} className={isActive ? 'text-indigo-400' : 'text-slate-500 group-hover:text-emerald-400'} />
                                                                <span className="text-sm font-medium">{branch.nombre}</span>
                                                            </div>
                                                            {isActive && <Check size={16} className="text-indigo-400" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Right actions */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                {updateAvailable && (
                    <button
                        type="button"
                        onClick={openModal}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#f95700]/15 border border-[#f95700]/40 text-[#f95700] hover:bg-[#f95700]/25 text-xs font-bold transition-all shadow-sm cursor-pointer animate-pulse"
                        title={
                            waitingForCleanState
                                ? 'Actualización lista: se aplicará automáticamente al finalizar la operación actual sin perder datos.'
                                : (updateInfo?.summary || 'Nueva actualización disponible en el servidor. Clic para ver detalles.')
                        }
                    >
                        <Sparkles size={13} className="text-[#f95700]" />
                        <span className="hidden sm:inline">
                            {waitingForCleanState ? 'Act. al terminar' : 'Actualización'}
                        </span>
                        <span className="font-mono text-[11px]">{updateInfo?.version || ''}</span>
                    </button>
                )}

                <button
                    type="button"
                    onClick={() => safeNavigate('/tutoriales')}
                    className={`h-10 px-2.5 sm:px-3 flex items-center justify-center gap-1.5 rounded-xl border transition-all cursor-pointer shrink-0 ${
                        location.pathname === '/tutoriales'
                            ? 'bg-indigo-600/25 text-indigo-300 border-indigo-500/40'
                            : 'text-slate-300 hover:text-indigo-300 bg-slate-800/30 hover:bg-indigo-500/15 border-slate-700/40'
                    }`}
                    title="Centro de Tutoriales de tu rol"
                >
                    <GraduationCap size={17} />
                    <span className="hidden sm:inline text-xs font-bold">Tutoriales</span>
                </button>

                <button
                    type="button"
                    onClick={() => openQuickTicket({ autoCapture: true })}
                    className="w-10 h-10 flex items-center justify-center text-slate-400 hover:text-indigo-400 bg-slate-800/30 hover:bg-indigo-500/15 rounded-xl relative transition-all cursor-pointer"
                    title="Crear Ticket de Soporte con Captura de Pantalla (Ctrl+Shift+K)"
                >
                    <Ticket size={19} />
                </button>

                <NotificationBell />

                <div className="hidden md:block h-8 w-px bg-slate-800/60" />

                <div className="flex items-center gap-1.5 sm:gap-3 bg-slate-800/20 p-1 sm:pl-3 sm:pr-1 sm:py-1 rounded-xl border border-slate-700/30 shrink-0">
                    <button onClick={openProfile} className="flex items-center gap-2.5 hover:opacity-80 transition-opacity text-left shrink-0">
                        <div className="hidden md:flex flex-col items-end leading-tight">
                            <span className="text-sm font-bold text-slate-200">{user?.nombre || user?.username}</span>
                            <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest">{user?.role}</span>
                        </div>
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-indigo-600 flex items-center justify-center text-white text-xs font-bold shadow-lg shadow-indigo-600/20 shrink-0">
                            {user?.nombre?.substring(0, 2).toUpperCase() || 'AD'}
                        </div>
                    </button>
                    <button
                        onClick={async () => {
                            await confirmAction(() => logout(), {
                                title: '¿Cerrar sesión?',
                                message: 'Tienes información ingresada en esta pantalla que aún no ha sido guardada. Si cierras sesión ahora, estos datos se perderán.',
                                confirmLabel: 'Descartar y cerrar sesión',
                                cancelLabel: 'Permanecer aquí'
                            });
                        }}
                        className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all group shrink-0"
                        title="Cerrar Sesión"
                    >
                        <LogOut size={16} />
                    </button>
                </div>
            </div>

            {showProfile && (
                <div role="dialog" aria-modal="true" data-global-dialog="true" data-theme-preserve="true" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                    <div className="w-full max-w-md bg-[#0f172a] border border-slate-700/50 rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
                        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-800 bg-[#1e293b]/30">
                            <div>
                                <h2 className="text-lg font-bold text-white">Mi Perfil</h2>
                                <p className="text-[11px] text-slate-500 mt-0.5">Actualiza tu información personal</p>
                            </div>
                            <button onClick={() => setShowProfile(false)} className="p-2 text-slate-500 hover:text-white transition-colors rounded-lg hover:bg-slate-800">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveProfile} className="p-6 space-y-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400">Nombre completo</label>
                                <input value={profileForm.nombre} onChange={e => setProfileForm(p => ({ ...p, nombre: e.target.value }))} className="w-full bg-[#1e293b]/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all" placeholder="Tu nombre..." />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400">Correo electrónico</label>
                                <input type="email" value={profileForm.email} onChange={e => setProfileForm(p => ({ ...p, email: e.target.value }))} className="w-full bg-[#1e293b]/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all" placeholder="correo@ejemplo.com" />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400">Nombre de usuario</label>
                                <input value={profileForm.username} onChange={e => setProfileForm(p => ({ ...p, username: e.target.value }))} className="w-full bg-[#1e293b]/60 border border-slate-700/50 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all" placeholder="username" />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-bold text-slate-400">Nueva contraseña <span className="text-slate-600 font-normal">(dejar en blanco para no cambiar)</span></label>
                                <div className="relative">
                                    <input type={showPassword ? 'text' : 'password'} value={profileForm.password} onChange={e => setProfileForm(p => ({ ...p, password: e.target.value }))} className="w-full bg-[#1e293b]/60 border border-slate-700/50 rounded-xl px-4 py-2.5 pr-12 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all" placeholder="••••••••" />
                                    <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors">
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </div>
                            <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 rounded-xl">
                                <label className="flex items-start gap-3 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(profileForm.enable_workspace_tabs)}
                                        onChange={e => setProfileForm(p => ({ ...p, enable_workspace_tabs: e.target.checked }))}
                                        className="mt-0.5 w-4 h-4 rounded accent-indigo-500 cursor-pointer shrink-0"
                                    />
                                    <div className="space-y-0.5">
                                        <span className="block text-xs font-bold text-indigo-200">
                                            Navegación por pestañas (Escritorio)
                                        </span>
                                        <span className="block text-[11px] text-slate-400">
                                            Mantén varios módulos abiertos en la barra superior con atajos Alt+1..9, Alt+Q y Alt+W.
                                        </span>
                                    </div>
                                </label>
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" onClick={() => setShowProfile(false)} className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-sm transition-colors">
                                    Cancelar
                                </button>
                                <button type="submit" disabled={saving} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-sm transition-all flex items-center gap-2 shadow-lg shadow-indigo-600/20 disabled:opacity-50 active:scale-95">
                                    <Save size={16} />
                                    {saving ? 'Guardando...' : 'Guardar cambios'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </header>
    );
};

export default Navbar;
