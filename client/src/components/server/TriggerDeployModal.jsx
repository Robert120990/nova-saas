import { GitBranch } from 'lucide-react';

export default function TriggerDeployModal({
    open,
    onClose,
    onConfirm,
    releaseNote,
    setReleaseNote,
    branch = 'main',
    isLoading = false,
}) {
    if (!open) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-3 text-indigo-600 dark:text-indigo-400">
                    <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl">
                        <GitBranch className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-bold text-slate-800 dark:text-white">
                        ¿Ejecutar Auto-Despliegue Ahora?
                    </h3>
                </div>

                <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    Se ordenará al servidor webhook sincronizar la rama <strong>{branch}</strong> desde GitHub, compilar el frontend, reiniciar backend y DTE API y verificar MySQL antes de notificar la actualización.
                </p>

                <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                        Resumen breve para los usuarios (opcional)
                    </label>
                    <textarea
                        rows={2}
                        maxLength={220}
                        value={releaseNote}
                        onChange={(e) => setReleaseNote(e.target.value)}
                        placeholder="Ej: Mejoras en facturación rápida y corrección de cierre de caja..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-[13px] font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                    <p className="text-[11px] text-slate-400">
                        Si lo dejas vacío, se mostrarán automáticamente los últimos cambios de Git.
                    </p>
                </div>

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
                        {isLoading ? 'Desplegando...' : 'Confirmar Despliegue'}
                    </button>
                </div>
            </div>
        </div>
    );
}
