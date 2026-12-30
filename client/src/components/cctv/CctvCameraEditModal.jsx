import { useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { X, Save, Loader2 } from 'lucide-react';

const CctvCameraEditModal = ({ open, onClose, camera, onSaved }) => {
    const [form, setForm] = useState({
        nombre: '',
        ubicacion: '',
        stream_profile: 'sub',
        activa: true,
        rtsp_path_main: '',
        rtsp_path_sub: '',
        sort_order: 0
    });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open || !camera) return;
        setForm({
            nombre: camera.nombre || '',
            ubicacion: camera.ubicacion || '',
            stream_profile: camera.stream_profile || 'sub',
            activa: Boolean(camera.activa),
            rtsp_path_main: camera.rtsp_path_main || '',
            rtsp_path_sub: camera.rtsp_path_sub || '',
            sort_order: camera.sort_order ?? camera.channel ?? 0
        });
    }, [open, camera]);

    if (!open || !camera) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await axios.put(`/api/cctv/cameras/${camera.id}`, form);
            toast.success('Cámara actualizada');
            if (onSaved) onSaved();
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al actualizar cámara');
        } finally {
            setSaving(false);
        }
    };

    const labelCls = 'block text-[11px] font-bold text-slate-500 uppercase mb-1';
    const inputCls = 'w-full px-3 py-2 border border-slate-200 rounded-xl text-[13px] font-medium focus:ring-2 focus:ring-indigo-500 outline-none';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto border border-slate-200">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900">
                        Editar Canal {camera.channel} · {camera.device_name}
                    </h2>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
                    <div>
                        <label className={labelCls}>Nombre de Cámara *</label>
                        <input
                            type="text"
                            value={form.nombre}
                            onChange={e => setForm({ ...form, nombre: e.target.value })}
                            placeholder="Ej. Isla 1 - Sur"
                            className={inputCls}
                            required
                        />
                    </div>
                    <div>
                        <label className={labelCls}>Ubicación</label>
                        <input
                            type="text"
                            value={form.ubicacion}
                            onChange={e => setForm({ ...form, ubicacion: e.target.value })}
                            placeholder="Ej. Pista, Caja Tienda, Bodega"
                            className={inputCls}
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className={labelCls}>Perfil en Mosaico</label>
                            <select
                                value={form.stream_profile}
                                onChange={e => setForm({ ...form, stream_profile: e.target.value })}
                                className={inputCls}
                            >
                                <option value="sub">SD (Bajo consumo)</option>
                                <option value="main">HD (Alta definición)</option>
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Orden</label>
                            <input
                                type="number"
                                value={form.sort_order}
                                onChange={e => setForm({ ...form, sort_order: Number(e.target.value) })}
                                className={inputCls}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 pt-1">
                        <div>
                            <label className={labelCls}>Ruta RTSP Main (opcional)</label>
                            <input
                                type="text"
                                value={form.rtsp_path_main}
                                onChange={e => setForm({ ...form, rtsp_path_main: e.target.value })}
                                placeholder="/Streaming/Channels/101"
                                className={inputCls}
                            />
                        </div>
                        <div>
                            <label className={labelCls}>Ruta RTSP Sub (opcional)</label>
                            <input
                                type="text"
                                value={form.rtsp_path_sub}
                                onChange={e => setForm({ ...form, rtsp_path_sub: e.target.value })}
                                placeholder="/Streaming/Channels/102"
                                className={inputCls}
                            />
                        </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                        <input
                            type="checkbox"
                            checked={form.activa}
                            onChange={e => setForm({ ...form, activa: e.target.checked })}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        Cámara activa en el mosaico
                    </label>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200">
                            Cancelar
                        </button>
                        <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 inline-flex items-center gap-1.5 disabled:opacity-50">
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            Guardar
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default CctvCameraEditModal;
