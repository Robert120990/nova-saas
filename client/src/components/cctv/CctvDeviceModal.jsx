import { useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { X, Save, Loader2 } from 'lucide-react';

const EMPTY_FORM = {
    branch_id: '',
    nombre: '',
    marca: 'hikvision',
    ip: '',
    puerto_rtsp: 554,
    puerto_http: 80,
    canales: 8,
    usuario: 'admin',
    password: '',
    status: 'activo'
};

const CctvDeviceModal = ({ open, onClose, device, branches = [], defaultBranchId = '', onSaved }) => {
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        if (device) {
            setForm({
                branch_id: String(device.branch_id || ''),
                nombre: device.nombre || '',
                marca: device.marca || 'hikvision',
                ip: device.ip || '',
                puerto_rtsp: device.puerto_rtsp || 554,
                puerto_http: device.puerto_http || 80,
                canales: device.canales || 8,
                usuario: device.usuario || 'admin',
                password: '',
                status: device.status || 'activo'
            });
        } else {
            setForm({
                ...EMPTY_FORM,
                branch_id: String(defaultBranchId || branches[0]?.id || '')
            });
        }
    }, [open, device, defaultBranchId, branches]);

    if (!open) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.branch_id || !form.nombre.trim() || !form.ip.trim()) {
            toast.warning('Complete sucursal, nombre e IP del grabador');
            return;
        }
        setSaving(true);
        try {
            if (device?.id) {
                const payload = { ...form };
                if (!payload.password) delete payload.password;
                await axios.put(`/api/cctv/devices/${device.id}`, payload);
                toast.success('Grabador actualizado correctamente');
            } else {
                await axios.post('/api/cctv/devices', form);
                toast.success('Grabador registrado y canales generados');
            }
            if (onSaved) onSaved();
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al guardar grabador');
        } finally {
            setSaving(false);
        }
    };

    const labelCls = 'block text-[11px] font-bold text-slate-500 uppercase mb-1';
    const inputCls = 'w-full px-3 py-2 border border-slate-200 rounded-xl text-[13px] font-medium focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto border border-slate-200">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900">
                        {device ? 'Editar Grabador DVR / NVR' : 'Nuevo Grabador DVR / NVR'}
                    </h2>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className={labelCls}>Sucursal *</label>
                            <select
                                value={form.branch_id}
                                onChange={e => setForm({ ...form, branch_id: e.target.value })}
                                className={inputCls}
                                required
                            >
                                <option value="">Seleccione...</option>
                                {(Array.isArray(branches) ? branches : []).map(b => (
                                    <option key={b.id} value={b.id}>{b.nombre}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Marca / Protocolo</label>
                            <select
                                value={form.marca}
                                onChange={e => setForm({ ...form, marca: e.target.value })}
                                className={inputCls}
                            >
                                <option value="hikvision">Hikvision / Epcom / HiLook</option>
                                <option value="dahua">Dahua</option>
                                <option value="xmeye">XMEye / NetSurveillance</option>
                                <option value="onvif">ONVIF</option>
                                <option value="generic">Genérico RTSP</option>
                            </select>
                        </div>
                    </div>

                    <div>
                        <label className={labelCls}>Nombre del Grabador *</label>
                        <input
                            type="text"
                            value={form.nombre}
                            onChange={e => setForm({ ...form, nombre: e.target.value })}
                            placeholder="Ej. DVR 1 San Martín (8 PoE)"
                            className={inputCls}
                            required
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div className="sm:col-span-2">
                            <label className={labelCls}>IP Local LAN *</label>
                            <input
                                type="text"
                                value={form.ip}
                                onChange={e => setForm({ ...form, ip: e.target.value })}
                                placeholder="192.168.1.21"
                                className={inputCls}
                                required
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Canales</label>
                            <select
                                value={form.canales}
                                onChange={e => setForm({ ...form, canales: Number(e.target.value) })}
                                className={inputCls}
                            >
                                <option value={4}>4</option>
                                <option value={8}>8</option>
                                <option value={16}>16</option>
                                <option value={32}>32</option>
                                <option value={64}>64</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                        <div>
                            <label className={labelCls}>Puerto RTSP</label>
                            <input
                                type="number"
                                value={form.puerto_rtsp}
                                onChange={e => setForm({ ...form, puerto_rtsp: Number(e.target.value) })}
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Puerto HTTP (ISAPI)</label>
                            <input
                                type="number"
                                value={form.puerto_http}
                                onChange={e => setForm({ ...form, puerto_http: Number(e.target.value) })}
                                className={inputCls}
                            />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                            <label className={labelCls}>Estado</label>
                            <select
                                value={form.status}
                                onChange={e => setForm({ ...form, status: e.target.value })}
                                className={inputCls}
                            >
                                <option value="activo">Activo</option>
                                <option value="inactivo">Inactivo</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                            <label className={labelCls}>Usuario DVR</label>
                            <input
                                type="text"
                                autoComplete="off"
                                value={form.usuario}
                                onChange={e => setForm({ ...form, usuario: e.target.value })}
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>
                                Contraseña DVR {device ? '(opcional)' : ''}
                            </label>
                            <input
                                type="password"
                                autoComplete="new-password"
                                value={form.password}
                                onChange={e => setForm({ ...form, password: e.target.value })}
                                placeholder={device ? 'Dejar vacío para conservar' : 'Se cifra con AES-256-GCM'}
                                className={inputCls}
                            />
                        </div>
                    </div>

                    <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                        La contraseña se almacena cifrada con <strong>AES-256-GCM</strong> y nunca se envía al navegador de los usuarios.
                    </p>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {saving ? 'Guardando...' : (device ? 'Actualizar' : 'Registrar Grabador')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default CctvDeviceModal;
