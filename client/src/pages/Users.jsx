import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import Table from '../components/ui/Table';
import Pagination from '../components/ui/Pagination';
import { UserFormModal, UnlockAccessModal } from '../components/users';
import { Plus, Shield, Edit, User, Trash2, Search, Unlock, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useSafeNavigate } from '../hooks/useSafeNavigate';

const Users = () => {
    const queryClient = useQueryClient();
    const { user: currentUser, updateUser } = useAuth();
    const confirm = useConfirm();
    const { confirmAction } = useSafeNavigate();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isUnlockOpen, setIsUnlockOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(15);

    const [debouncedSearch, setDebouncedSearch] = useState('');
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const { data: response = { users: [], total: 0, totalPages: 0 }, isLoading } = useQuery({
        queryKey: ['users', debouncedSearch, page, limit],
        queryFn: async () => {
            const { data } = await axios.get('/api/users', {
                params: { search: debouncedSearch, page, limit }
            });
            return data;
        }
    });

    const users = Array.isArray(response?.users) ? response.users : [];

    const mutation = useMutation({
        mutationFn: (data) => {
            if (selectedUser) return axios.put(`/api/users/${selectedUser.id}`, data);
            return axios.post('/api/users', data);
        },
        onSuccess: (_res, submittedData) => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            if (selectedUser && Number(selectedUser.id) === Number(currentUser?.id)) {
                updateUser({
                    nombre: submittedData.nombre ?? currentUser.nombre,
                    username: submittedData.username ?? currentUser.username,
                    email: submittedData.email ?? currentUser.email,
                    enable_workspace_tabs: Boolean(submittedData.enable_workspace_tabs),
                });
            }
            setIsModalOpen(false);
            setSelectedUser(null);
            toast.success(selectedUser ? 'Usuario actualizado' : 'Usuario creado');
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al guardar usuario');
        }
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/users/${id}`),
        onSuccess: () => {
            toast.success('Usuario eliminado del sistema');
            queryClient.invalidateQueries({ queryKey: ['users'] });
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al eliminar usuario');
        }
    });

    const handleDelete = async (id, nombre) => {
        const ok = await confirm({
            title: '¿Eliminar usuario?',
            message: `El usuario "${nombre}" perderá acceso al sistema permanentemente. Esta acción no se puede deshacer.`,
            confirmLabel: 'Sí, eliminar',
            variant: 'danger',
        });
        if (ok) deleteMutation.mutate(id);
    };

    const toggleStatusMutation = useMutation({
        mutationFn: ({ id, status }) => axios.put(`/api/users/${id}`, { status: status === 'activo' ? 'inactivo' : 'activo' }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            toast.success('Estado actualizado');
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al cambiar estado');
        }
    });

    const unlockMutation = useMutation({
        mutationFn: (data) => axios.post('/api/auth/rate-limit/unlock', data),
        onSuccess: (res) => {
            toast.success(res.data?.message || 'Desbloqueo aplicado');
            setIsUnlockOpen(false);
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al desbloquear');
        }
    });

    const handleEdit = (u) => {
        setSelectedUser(u);
        setIsModalOpen(true);
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900">Gestión de Usuarios</h2>
                    <p className="text-slate-500 mt-1 font-medium italic">Empresa: {currentUser?.company_name}</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                    {(currentUser?.role === 'SuperAdmin' || currentUser?.role_name === 'SuperAdmin') && (
                        <button
                            onClick={() => setIsUnlockOpen(true)}
                            className="flex items-center justify-center gap-2 bg-white border border-slate-200 hover:border-amber-400 hover:text-amber-600 text-slate-600 px-4 py-2 rounded-xl font-bold transition-all text-sm active:scale-95"
                            title="Desbloquear logins bloqueados por intentos fallidos"
                        >
                            <Unlock size={16} />
                            <span>Desbloquear acceso</span>
                        </button>
                    )}
                    <button
                        onClick={() => { setSelectedUser(null); setIsModalOpen(true); }}
                        className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl font-bold transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
                    >
                        <Plus size={20} />
                        <span>Nuevo Integrante</span>
                    </button>
                </div>
            </div>

            <div className="flex items-center justify-between gap-4">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                        type="text"
                        placeholder="Buscar por nombre, usuario o correo..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-10 pr-3 py-2 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-xs font-medium shadow-sm"
                    />
                </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <Table
                    headers={['Usuario', 'Correo', 'Rol en Empresa', 'Estado', 'Acciones']}
                    data={users}
                    isLoading={isLoading}
                    renderRow={(u) => (
                        <tr key={u.id} className="hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-0">
                            <td className="px-5 py-2.5">
                                <div className="flex items-center gap-3">
                                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                                        <User size={16} />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-bold text-slate-900">{u.nombre}</span>
                                            {Boolean(u.enable_workspace_tabs) && (
                                                <span
                                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 text-[9px] font-bold uppercase tracking-wider border border-indigo-200/80"
                                                    title="Navegación por pestañas habilitada"
                                                >
                                                    <Layers size={10} /> Pestañas
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[11px] text-slate-500">@{u.username}</div>
                                    </div>
                                </div>
                            </td>
                            <td className="px-5 py-2.5">
                                <div className="text-sm text-slate-600 font-medium">{u.email}</div>
                            </td>
                            <td className="px-5 py-2.5">
                                {u.role_name ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold uppercase tracking-wider border border-indigo-100">
                                        <Shield size={12} /> {u.role_name}
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider border border-slate-200">
                                        Sin Acceso
                                    </span>
                                )}
                            </td>
                            <td className="px-5 py-2.5">
                                <button
                                    onClick={() => toggleStatusMutation.mutate({ id: u.id, status: u.status })}
                                    disabled={toggleStatusMutation.isPending}
                                    className={`px-3 py-1 text-[10px] font-bold rounded-full uppercase transition-all hover:scale-105 active:scale-95 disabled:opacity-50 ${
                                        u.status === 'activo'
                                            ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                            : 'bg-red-100 text-red-700 hover:bg-red-200'
                                    }`}
                                    title="Click para cambiar estado"
                                >
                                    {u.status}
                                </button>
                            </td>
                            <td className="px-5 py-2.5">
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => handleEdit(u)}
                                        className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all"
                                        title="Editar"
                                    >
                                        <Edit size={16} />
                                    </button>
                                    <button
                                        onClick={() => handleDelete(u.id, u.nombre)}
                                        className="p-1.5 text-slate-600 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                                        title="Eliminar"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                            </td>
                        </tr>
                    )}
                    renderCard={(u) => (
                        <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                        <User size={16} />
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="text-sm font-bold text-slate-900 truncate">{u.nombre}</h4>
                                        <p className="text-[11px] text-slate-500">@{u.username}</p>
                                    </div>
                                </div>
                                {u.role_name ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-[9px] font-bold uppercase tracking-wider border border-indigo-100 shrink-0">
                                        <Shield size={10} /> {u.role_name}
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[9px] font-bold uppercase tracking-wider border border-slate-200 shrink-0">
                                        Sin Acceso
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-1 gap-1.5 text-xs pt-1 border-t border-slate-100">
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Correo</span>
                                    <span className="text-slate-700 break-all">{u.email}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        onClick={() => toggleStatusMutation.mutate({ id: u.id, status: u.status })}
                                        disabled={toggleStatusMutation.isPending}
                                        className={`px-3 py-1 text-[10px] font-bold rounded-full uppercase transition-all hover:scale-105 active:scale-95 disabled:opacity-50 ${
                                            u.status === 'activo'
                                                ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                                                : 'bg-red-100 text-red-700 hover:bg-red-200'
                                        }`}
                                        title="Click para cambiar estado"
                                    >
                                        {u.status}
                                    </button>
                                    {Boolean(u.enable_workspace_tabs) && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 text-[10px] font-bold uppercase border border-indigo-200/80">
                                            <Layers size={10} /> Pestañas
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                                <button
                                    onClick={() => handleEdit(u)}
                                    className="px-3 py-1.5 bg-indigo-50 text-indigo-600 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-indigo-100"
                                >
                                    <Edit size={14} /> Editar
                                </button>
                                <button
                                    onClick={() => handleDelete(u.id, u.nombre)}
                                    className="px-3 py-1.5 bg-red-50 text-red-600 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-red-100"
                                >
                                    <Trash2 size={14} /> Eliminar
                                </button>
                            </div>
                        </div>
                    )}
                />
            </div>

            <Pagination
                currentPage={page}
                totalPages={response.totalPages}
                totalItems={response.total}
                onPageChange={setPage}
                itemsOnPage={users.length}
                isLoading={isLoading}
                limit={limit}
                onLimitChange={(l) => { setLimit(l); setPage(1); }}
            />

            <UserFormModal
                open={isModalOpen}
                onClose={() => { setIsModalOpen(false); setSelectedUser(null); }}
                onSave={async (data) => {
                    if (
                        selectedUser &&
                        Number(selectedUser.id) === Number(currentUser?.id) &&
                        Boolean(currentUser?.enable_workspace_tabs) &&
                        !data.enable_workspace_tabs
                    ) {
                        const ok = await confirmAction(null, {
                            title: '¿Desactivar modo multipestaña?',
                            message: 'Tienes pestañas con cambios sin guardar. Al desactivar la navegación por pestañas se perderán esos cambios.',
                            confirmLabel: 'Descartar y desactivar',
                            cancelLabel: 'Cancelar'
                        });
                        if (!ok) return;
                    }
                    mutation.mutate(data);
                }}
                selectedUser={selectedUser}
                isSubmitting={mutation.isPending}
            />

            <UnlockAccessModal
                open={isUnlockOpen}
                onClose={() => setIsUnlockOpen(false)}
                onSubmit={(data) => unlockMutation.mutate(data)}
                isSubmitting={unlockMutation.isPending}
            />
        </div>
    );
};

export default Users;
