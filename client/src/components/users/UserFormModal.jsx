import { IMaskInput } from 'react-imask';
import { toast } from 'sonner';
import Modal from '../ui/Modal';

const fieldCls = "w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-[13px] font-medium";
const labelCls = "block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5";

const parseAllowedIps = (raw) => {
    if (!raw) return '';
    if (Array.isArray(raw)) return raw.join('\n');
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.join('\n') : '';
    } catch {
        return '';
    }
};

const UserFormModal = ({
    open,
    onClose,
    onSave,
    selectedUser,
    isSubmitting = false,
}) => {
    if (!open) return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        const formData = new FormData(e.target);
        const data = Object.fromEntries(formData);

        if (data.telefono) {
            const placeholderLimpio = data.telefono.replace(/[_-]/g, '').trim();
            if (placeholderLimpio === '') {
                delete data.telefono;
            } else if (!/^\d{4}-\d{4}$/.test(data.telefono)) {
                toast.error('El teléfono debe tener el formato 0000-0000');
                return;
            }
        }

        data.allow_concurrent_sessions = formData.get('allow_concurrent_sessions') === 'on' ? 1 : 0;
        data.enable_workspace_tabs = formData.get('enable_workspace_tabs') === 'on' ? 1 : 0;

        onSave(data);
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={selectedUser ? 'Editar Miembro' : 'Nuevo Miembro del Equipo'}
            maxWidth="max-w-2xl"
        >
            <form key={selectedUser?.id ?? 'new'} onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className={labelCls}>Nombre Completo</label>
                        <input name="nombre" defaultValue={selectedUser?.nombre || ''} required placeholder="Juan Pérez" className={fieldCls} />
                    </div>
                    <div>
                        <label className={labelCls}>Nombre de Usuario</label>
                        <input name="username" defaultValue={selectedUser?.username || ''} required placeholder="jperez" className={fieldCls} />
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className={labelCls}>Correo Electrónico</label>
                        <input name="email" type="email" defaultValue={selectedUser?.email || ''} required placeholder="juan@ejemplo.com" className={fieldCls} />
                    </div>
                    <div>
                        <label className={labelCls}>Teléfono</label>
                        <IMaskInput
                            mask="0000-0000"
                            name="telefono"
                            defaultValue={selectedUser?.telefono || ''}
                            placeholder="2200-0000"
                            className={fieldCls}
                            lazy={false}
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className={labelCls}>{selectedUser ? 'Cambiar Contraseña (opcional)' : 'Contraseña'}</label>
                        <input name="password" type="password" required={!selectedUser} className={fieldCls} />
                    </div>
                    <div>
                        <label className={labelCls}>Estado</label>
                        <select name="status" defaultValue={selectedUser?.status || 'activo'} className={fieldCls}>
                            <option value="activo">Activo</option>
                            <option value="inactivo">Inactivo</option>
                        </select>
                    </div>
                </div>

                <div>
                    <label className={labelCls}>
                        IPs Permitidas <span className="text-[10px] font-normal normal-case text-slate-400">(opcional — una por línea, vacío = cualquier IP)</span>
                    </label>
                    <textarea
                        name="allowed_ips"
                        rows={3}
                        placeholder="192.168.1.100&#10;10.0.0.5"
                        className={`${fieldCls} resize-none`}
                        defaultValue={parseAllowedIps(selectedUser?.allowed_ips)}
                    />
                </div>

                <div className="space-y-3">
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                        <label className="flex items-start gap-3 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                name="allow_concurrent_sessions"
                                defaultChecked={Boolean(selectedUser?.allow_concurrent_sessions)}
                                className="mt-0.5 w-4 h-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                            />
                            <div className="space-y-0.5">
                                <span className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                                    Permitir múltiples sesiones simultáneas
                                </span>
                                <span className="block text-[11px] text-slate-500 font-medium">
                                    Por defecto, cada usuario solo puede mantener una sesión activa a la vez; al iniciar sesión en otro equipo se cerrará la sesión anterior automáticamente.
                                </span>
                            </div>
                        </label>
                    </div>

                    <div className="p-3.5 bg-indigo-50/60 border border-indigo-200/80 rounded-xl">
                        <label className="flex items-start gap-3 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                name="enable_workspace_tabs"
                                defaultChecked={Boolean(selectedUser?.enable_workspace_tabs)}
                                className="mt-0.5 w-4 h-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                            />
                            <div className="space-y-0.5">
                                <span className="block text-xs font-bold text-indigo-900 uppercase tracking-wider">
                                    Habilitar navegación por pestañas (Multitarea en escritorio)
                                </span>
                                <span className="block text-[11px] text-slate-600 font-medium">
                                    Permite abrir múltiples módulos simultáneamente en una barra superior con atajos rápidos (Alt+1..9, Alt+Q, Alt+RePág/AvPág, Alt+W) conservando formularios abiertos. Recomendado para perfiles administrativos y contables.
                                </span>
                            </div>
                        </label>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-6 py-2.5 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-10 py-2.5 rounded-xl font-bold transition-all text-sm shadow-lg shadow-indigo-600/20 active:scale-95 disabled:opacity-50"
                    >
                        {isSubmitting ? 'Guardando...' : (selectedUser ? 'Guardar Cambios' : 'Registrar Usuario')}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default UserFormModal;
