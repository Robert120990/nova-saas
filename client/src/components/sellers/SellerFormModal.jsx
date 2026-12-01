import { useState, useEffect } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Modal from '../ui/Modal';

/**
 * Modal controlado para crear o editar un vendedor de POS.
 * Al editar, mantiene vacío el PIN para evitar sobrescribir o re-hashear la contraseña actual.
 */
const SellerFormModal = ({
    isOpen,
    onClose,
    selectedSeller,
    branches = [],
    onSubmit,
    isPending
}) => {
    const [nombre, setNombre] = useState('');
    const [password, setPassword] = useState('');
    const [allowPriceEdit, setAllowPriceEdit] = useState(false);
    const [branchId, setBranchId] = useState('');
    const [status, setStatus] = useState('activo');
    const [showPassword, setShowPassword] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        setNombre(selectedSeller?.nombre || '');
        setPassword('');
        setAllowPriceEdit(!!selectedSeller?.allow_price_edit);
        setBranchId(selectedSeller?.branch_id ? String(selectedSeller.branch_id) : '');
        setStatus(selectedSeller?.status || 'activo');
        setShowPassword(false);
    }, [isOpen, selectedSeller]);

    const isEditing = !!selectedSeller;
    const branchList = Array.isArray(branches) ? branches : [];

    const handleSubmit = (e) => {
        e.preventDefault();
        const cleanPin = password.trim();
        const payload = {
            nombre: nombre.trim(),
            branch_id: branchId ? Number(branchId) : null,
            status,
            allow_price_edit: allowPriceEdit
        };
        if (cleanPin.length > 0) {
            payload.password = cleanPin;
        }
        onSubmit?.(payload);
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={isEditing ? 'Editar Vendedor' : 'Nuevo Vendedor'}
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                        Nombre Completo
                    </label>
                    <input
                        name="nombre"
                        value={nombre}
                        onChange={(e) => setNombre(e.target.value)}
                        placeholder="Ej: Juan Pérez"
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] outline-none focus:border-indigo-400 transition-all font-medium"
                        required
                    />
                </div>

                <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                        {isEditing ? 'Nueva Contraseña (PIN) — Opcional' : 'Contraseña (PIN)'}
                    </label>
                    <div className="relative">
                        <input
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={isEditing ? 'Dejar vacío para mantener el PIN actual' : 'Ej: 1234'}
                            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] outline-none focus:border-indigo-400 transition-all font-mono font-medium"
                            required={!isEditing}
                        />
                        <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                            title={showPassword ? 'Ocultar PIN' : 'Mostrar PIN'}
                        >
                            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                    </div>
                    <p className="text-[10px] text-slate-400 ml-1 italic">
                        {isEditing
                            ? 'Si no deseas cambiar la contraseña, deja este campo vacío.'
                            : 'Debe ser única por sucursal'}
                    </p>
                </div>

                <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                    <label className="relative inline-flex items-center cursor-pointer">
                        <input
                            type="checkbox"
                            name="allow_price_edit"
                            checked={allowPriceEdit}
                            onChange={(e) => setAllowPriceEdit(e.target.checked)}
                            className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                    <div className="flex flex-col">
                        <span className="text-sm font-bold text-slate-700">Permitir editar precio</span>
                        <span className="text-[10px] text-slate-500">El vendedor podrá modificar el precio unitario en el POS</span>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                            Sucursal
                        </label>
                        <select
                            name="branch_id"
                            value={branchId}
                            onChange={(e) => setBranchId(e.target.value)}
                            className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-400 transition-all cursor-pointer"
                            required
                        >
                            <option value="">Seleccionar...</option>
                            {branchList.map((b) => (
                                <option key={b.id} value={b.id}>{b.nombre}</option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider ml-1">
                            Estado
                        </label>
                        <select
                            name="status"
                            value={status}
                            onChange={(e) => setStatus(e.target.value)}
                            className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] font-medium outline-none focus:border-indigo-400 transition-all cursor-pointer"
                        >
                            <option value="activo">Activo</option>
                            <option value="inactivo">Inactivo</option>
                        </select>
                    </div>
                </div>

                <div className="pt-4 flex gap-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 py-3 rounded-xl font-bold transition-all"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isPending}
                        className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-xl font-bold transition-all shadow-lg shadow-indigo-600/20 disabled:opacity-50"
                    >
                        {isPending
                            ? 'Guardando...'
                            : (isEditing ? 'Guardar Cambios' : 'Crear Vendedor')}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default SellerFormModal;
