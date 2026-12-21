import { Trash2 } from 'lucide-react';

export default function ResetSlowQueriesModal({ open, onClose, onConfirm, isLoading = false }) {
    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                    <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 rounded-xl">
                        <Trash2 className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-white">
                        ¿Reiniciar Contadores de Consultas?
                    </h3>
                </div>

                <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Se limpiará la tabla de estadísticas de <code>performance_schema</code> para volver a medir el rendimiento de MySQL desde cero. Esto <strong>no afecta ni borra datos de negocio</strong>.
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
                        className="px-4 py-2 text-[12px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition-colors disabled:opacity-60"
                    >
                        {isLoading ? 'Limpiando...' : 'Confirmar Reinicio'}
                    </button>
                </div>
            </div>
        </div>
    );
}
