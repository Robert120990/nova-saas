import Modal from '../ui/Modal';

const ComidaVistaDeleteSectionModal = ({
    section,
    onClose,
    onConfirm,
    isPending
}) => (
    <Modal
        isOpen={!!section}
        onClose={onClose}
        title="Eliminar Sección"
        maxWidth="max-w-md"
    >
        <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
                ¿Seguro que deseas eliminar la sección <strong>{section?.name}</strong> y quitar todos los ítems asociados a ella? Los productos del catálogo no se verán afectados.
            </p>
            <div className="flex gap-3">
                <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
                >
                    Cancelar
                </button>
                <button
                    type="button"
                    disabled={isPending}
                    onClick={() => onConfirm?.(section.id)}
                    className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                >
                    {isPending ? 'Eliminando...' : 'Eliminar'}
                </button>
            </div>
        </div>
    </Modal>
);

export default ComidaVistaDeleteSectionModal;
