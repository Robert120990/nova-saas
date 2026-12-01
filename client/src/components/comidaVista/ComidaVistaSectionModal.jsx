import { useState, useEffect } from 'react';
import Modal from '../ui/Modal';
import { COMIDA_VISTA_COLORS } from './comidaVistaColors';

const ComidaVistaSectionModal = ({
    isOpen,
    onClose,
    section,
    branches = [],
    onSubmit,
    isPending
}) => {
    const [name, setName] = useState('');
    const [branchId, setBranchId] = useState('');
    const [color, setColor] = useState('amber');
    const [isActive, setIsActive] = useState(true);
    const [isPinned, setIsPinned] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        setName(section?.name || '');
        setBranchId(section?.branch_id ? String(section.branch_id) : '');
        setColor(section?.color || 'amber');
        setIsActive(section ? !!section.is_active : true);
        setIsPinned(!!section?.is_pinned);
    }, [isOpen, section]);

    const safeBranches = Array.isArray(branches) ? branches : [];

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSubmit?.({
            name: name.trim(),
            branch_id: branchId ? Number(branchId) : null,
            color,
            is_active: isPinned ? true : isActive,
            is_pinned: isPinned
        });
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={section ? 'Editar Sección de Comida a la Vista' : 'Nueva Sección de Comida a la Vista'}
            maxWidth="max-w-lg"
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        Nombre de la Sección
                    </label>
                    <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ej: Desayunos, Almuerzos, Bebidas Calientes..."
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-500"
                    />
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        Alcance por Sucursal
                    </label>
                    <select
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-500"
                    >
                        <option value="">Todas las sucursales</option>
                        {safeBranches.map((b) => (
                            <option key={b.id} value={b.id}>{b.nombre}</option>
                        ))}
                    </select>
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                        Color Distintivo
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                        {Object.entries(COMIDA_VISTA_COLORS).map(([key, cfg]) => {
                            const selected = color === key;
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => setColor(key)}
                                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all ${
                                        selected
                                            ? 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-500'
                                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    <span className={`w-3 h-3 rounded-full shrink-0 ${cfg.dot}`} />
                                    <span className="truncate">{cfg.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="space-y-2">
                    <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isPinned ? true : isActive}
                            disabled={isPinned}
                            onChange={(e) => setIsActive(e.target.checked)}
                            className="w-4 h-4 accent-indigo-600"
                        />
                        <span className="text-xs font-bold text-slate-700">Sección visible en el menú POS</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={isPinned}
                            onChange={(e) => setIsPinned(e.target.checked)}
                            className="w-4 h-4 accent-amber-600"
                        />
                        <span className="text-xs font-bold text-amber-900">
                            Fijar como menú predeterminado al abrir POS (Alt + M / F4)
                        </span>
                    </label>
                </div>

                <div className="flex gap-3 pt-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isPending}
                        className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                    >
                        {isPending ? 'Guardando...' : (section ? 'Guardar Cambios' : 'Crear Sección')}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default ComidaVistaSectionModal;
