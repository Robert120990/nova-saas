import { useState, useEffect } from 'react';
import Modal from '../ui/Modal';
import { COMIDA_VISTA_COLORS } from './comidaVistaColors';

const ComidaVistaEditItemModal = ({
    isOpen,
    onClose,
    item,
    sections = [],
    onSubmit,
    isPending
}) => {
    const [displayName, setDisplayName] = useState('');
    const [sectionId, setSectionId] = useState('');
    const [color, setColor] = useState('');
    const [isActive, setIsActive] = useState(true);

    useEffect(() => {
        if (!isOpen || !item) return;
        setDisplayName(item.display_name || '');
        setSectionId(item.section_id ? String(item.section_id) : '');
        setColor(item.color || '');
        setIsActive(!!item.is_active);
    }, [isOpen, item]);

    const safeSections = Array.isArray(sections) ? sections : [];

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!item) return;
        onSubmit?.(item.id, {
            display_name: displayName.trim() || null,
            section_id: sectionId ? Number(sectionId) : item.section_id,
            color: color || null,
            is_active: isActive
        });
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Editar Ítem en Comida a la Vista" maxWidth="max-w-lg">
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <span className="font-mono font-bold text-slate-900 mr-2">{item?.codigo}</span>
                    <span className="font-semibold text-slate-600">{item?.nombre}</span>
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        Etiqueta Corta / Nombre Visible (Opcional)
                    </label>
                    <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={item?.nombre || 'Dejar vacío para usar el nombre del catálogo'}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-500"
                    />
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        Sección
                    </label>
                    <select
                        value={sectionId}
                        onChange={(e) => setSectionId(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-500"
                    >
                        {safeSections.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                    </select>
                </div>

                <div>
                    <div className="flex items-center justify-between mb-2">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                            Color Personalizado
                        </label>
                        {color && (
                            <button
                                type="button"
                                onClick={() => setColor('')}
                                className="text-[11px] font-bold text-indigo-600 hover:underline"
                            >
                                Usar color de la sección
                            </button>
                        )}
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                        {Object.entries(COMIDA_VISTA_COLORS).map(([key, cfg]) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setColor(key)}
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all ${
                                    color === key
                                        ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-500'
                                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                            >
                                <span className={`w-3 h-3 rounded-full shrink-0 ${cfg.dot}`} />
                                <span className="truncate">{cfg.label}</span>
                            </button>
                        ))}
                    </div>
                </div>

                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                        type="checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="w-4 h-4 accent-indigo-600"
                    />
                    <span className="text-xs font-bold text-slate-700">Disponible en el POS</span>
                </label>

                <div className="flex gap-3 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isPending}
                        className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                        {isPending ? 'Guardando...' : 'Guardar Cambios'}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default ComidaVistaEditItemModal;
