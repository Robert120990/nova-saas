import { RotateCw } from 'lucide-react';

export default function RestartDteModal({ open, onClose, onConfirm, isLoading = false }) {
    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
                    <div className="p-2.5 bg-amber-50 dark:bg-amber-950/60 rounded-xl">
                        <RotateCw className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-white">
                        ¿Reiniciar Microservicio DTE?
                    </h3>
                </div>

                <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Se enviará una orden de reinicio al proceso del microservicio DTE en el puerto 5000. Cualquier transmisión de firma electrónica en curso se reiniciará inmediatamente.
                </p>

                <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isLoading}
                        className="px-4 py-2 text-[12px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={isLoading}
                        className="px-4 py-2 text-[12px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition-colors disabled:opacity-60"
                    >
                        {isLoading ? 'Reiniciando...' : 'Confirmar Reinicio'}
                    </button>
                </div>
            </div>
        </div>
    );
}
