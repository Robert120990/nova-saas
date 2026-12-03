import { toast } from 'sonner';
import Modal from '../ui/Modal';

const fieldCls = "w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-[13px] font-medium";
const labelCls = "block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5";

const UnlockAccessModal = ({
    open,
    onClose,
    onSubmit,
    isSubmitting = false,
}) => {
    if (!open) return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target));
        if (!data.username && !data.ip) {
            toast.error('Indique un usuario y/o una IP a desbloquear');
            return;
        }
        onSubmit(data);
    };

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title="Desbloquear acceso (login)"
            maxWidth="max-w-md"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <p className="text-xs text-slate-500 font-medium">
                    Elimina los bloqueos por intentos fallidos de inicio de sesión.
                    Indique el usuario, la IP, o ambos.
                </p>
                <div>
                    <label className={labelCls}>Usuario</label>
                    <input name="username" placeholder="jperez" autoComplete="off" className={fieldCls} />
                </div>
                <div>
                    <label className={labelCls}>
                        IP <span className="normal-case text-[10px] font-normal text-slate-400">(deja vacío para desbloquear toda la IP)</span>
                    </label>
                    <input name="ip" placeholder="190.5.20.10" autoComplete="off" className={fieldCls} />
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
                        className="bg-amber-500 hover:bg-amber-600 text-white px-8 py-2.5 rounded-xl font-bold transition-all text-sm shadow-lg shadow-amber-500/20 active:scale-95 disabled:opacity-50"
                    >
                        {isSubmitting ? 'Desbloqueando...' : 'Desbloquear'}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default UnlockAccessModal;
