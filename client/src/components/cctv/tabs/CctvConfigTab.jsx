import { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Plus, Download, Activity, Edit2, Trash2, RefreshCw, Wifi, WifiOff, CheckCircle2, AlertCircle
} from 'lucide-react';
import Table from '../../ui/Table';
import { useConfirm } from '../../../context/ConfirmContext';
import { formatDateTime } from '../../../utils/dateUtils';

const CctvConfigTab = ({
    branches = [],
    selectedBranchId,
    onBranchChange,
    agentStatus,
    devices = [],
    cameras = [],
    onRefreshAll,
    onOpenAddDevice,
    onOpenEditDevice,
    onOpenEditCamera,
    onOpenAgentModal
}) => {
    const [selectedDeviceFilter, setSelectedDeviceFilter] = useState('');
    const [probingId, setProbingId] = useState(null);
    const [checkingHealth, setCheckingHealth] = useState(false);
    const { confirm } = useConfirm();

    const handleCheckHealth = async () => {
        if (!selectedBranchId) return;
        setCheckingHealth(true);
        try {
            const { data } = await axios.post(`/api/cctv/branches/${selectedBranchId}/health-check`);
            toast[data.offline > 0 ? 'warning' : 'success'](
                `Salud: ${data.online} en línea, ${data.offline} sin señal, ${data.unknown} sin detalle.`
            );
            if (onRefreshAll) onRefreshAll();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al verificar salud de cámaras');
        } finally {
            setCheckingHealth(false);
        }
    };

    const filteredCameras = selectedDeviceFilter
        ? cameras.filter(c => String(c.device_id) === String(selectedDeviceFilter))
        : cameras;

    const handleProbe = async (device) => {
        setProbingId(device.id);
        try {
            const { data } = await axios.post(`/api/cctv/devices/${device.id}/probe`);
            if (data.ok) {
                toast.success(`${device.nombre}: TCP OK (${data.ms} ms)${data.snapshotOk === true ? ' · Snapshot OK' : ''}`);
            } else {
                toast.error(`${device.nombre}: ${data.error || 'Sin respuesta'}`);
            }
            if (onRefreshAll) onRefreshAll();
        } catch (err) {
            toast.error(err.response?.data?.error || err.response?.data?.message || 'Error probando grabador');
        } finally {
            setProbingId(null);
        }
    };

    const handleSyncChannels = async (device) => {
        try {
            const { data } = await axios.post(`/api/cctv/devices/${device.id}/sync-channels`);
            toast.success(data.message);
            if (onRefreshAll) onRefreshAll();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error sincronizando canales');
        }
    };

    const handleDeleteDevice = async (device) => {
        const ok = await confirm({
            title: `¿Eliminar grabador "${device.nombre}"?`,
            message: 'Se eliminarán también todos sus canales configurados.',
            confirmText: 'Sí, eliminar',
            variant: 'danger'
        });
        if (!ok) return;
        try {
            await axios.delete(`/api/cctv/devices/${device.id}`);
            toast.success('Grabador eliminado');
            if (onRefreshAll) onRefreshAll();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al eliminar grabador');
        }
    };

    const deviceHeaders = [
        { label: 'Grabador', sortKey: 'nombre', sortType: 'string' },
        { label: 'Marca', sortKey: 'marca', sortType: 'string' },
        { label: 'IP / RTSP', sortKey: 'ip', sortType: 'string' },
        { label: 'Canales', sortKey: 'canales', sortType: 'number' },
        { label: 'Última Prueba', sortKey: 'last_probe_at', sortType: 'date' },
        { label: 'Acciones', sortable: false }
    ];

    const renderDeviceRow = (r) => (
        <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
            <td className="px-4 py-2.5 text-xs font-semibold text-slate-800">{r.nombre}</td>
            <td className="px-4 py-2.5">
                <span className="uppercase text-[11px] font-bold text-slate-700">{r.marca}</span>
            </td>
            <td className="px-4 py-2.5">
                <span className="font-mono text-xs text-slate-700">{r.ip}:{r.puerto_rtsp}</span>
            </td>
            <td className="px-4 py-2.5 text-xs font-medium text-slate-700">
                {r.active_cameras_count || 0}/{r.canales}
            </td>
            <td className="px-4 py-2.5">
                {r.last_probe_at ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-700">
                        {r.last_probe_ok
                            ? <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                            : <AlertCircle size={13} className="text-rose-500 shrink-0" />}
                        <span>{r.last_probe_ok ? `${r.last_probe_ms}ms` : 'Falla'} · {formatDateTime(r.last_probe_at)}</span>
                    </div>
                ) : (
                    <span className="text-[11px] text-slate-400">Sin probar</span>
                )}
            </td>
            <td className="px-4 py-2.5">
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => handleProbe(r)}
                        disabled={probingId === r.id}
                        className="p-2 sm:p-1.5 shrink-0 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                        title="Probar conexión vía conector local"
                    >
                        <Activity size={13} className={probingId === r.id ? 'animate-pulse' : ''} />
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSyncChannels(r)}
                        className="p-2 sm:p-1.5 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                        title="Generar canales faltantes"
                    >
                        <RefreshCw size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenEditDevice(r)}
                        className="p-2 sm:p-1.5 shrink-0 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700"
                        title="Editar grabador"
                    >
                        <Edit2 size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={() => handleDeleteDevice(r)}
                        className="p-2 sm:p-1.5 shrink-0 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700"
                        title="Eliminar grabador"
                    >
                        <Trash2 size={13} />
                    </button>
                </div>
            </td>
        </tr>
    );

    const cameraHeaders = [
        { label: 'CH', sortKey: 'channel', sortType: 'number' },
        { label: 'Grabador', sortKey: 'device_name', sortType: 'string' },
        { label: 'Nombre', sortKey: 'nombre', sortType: 'string' },
        { label: 'Ubicación', sortKey: 'ubicacion', sortType: 'string' },
        { label: 'Perfil', sortKey: 'stream_profile', sortType: 'string' },
        { label: 'Salud', sortKey: 'last_health_status', sortType: 'string' },
        { label: 'Estado', sortKey: 'activa', sortType: 'number' },
        { label: 'Acciones', sortable: false }
    ];

    const renderCameraRow = (r) => (
        <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
            <td className="px-4 py-2.5">
                <span className="font-mono text-xs font-bold text-slate-800">{String(r.channel).padStart(2, '0')}</span>
            </td>
            <td className="px-4 py-2.5 text-xs text-slate-700">{r.device_name}</td>
            <td className="px-4 py-2.5 text-xs font-semibold text-slate-800">{r.nombre}</td>
            <td className="px-4 py-2.5 text-xs text-slate-600">{r.ubicacion || '—'}</td>
            <td className="px-4 py-2.5">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    r.stream_profile === 'main' ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600'
                }`}>
                    {r.stream_profile === 'main' ? 'HD' : 'SD'}
                </span>
            </td>
            <td className="px-4 py-2.5">
                {r.last_health_status === 'online' ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">En línea</span>
                ) : r.last_health_status === 'offline' ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700" title={r.last_health_error || 'Sin señal'}>
                        Sin señal
                    </span>
                ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">Sin verificar</span>
                )}
            </td>
            <td className="px-4 py-2.5">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    r.activa ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                }`}>
                    {r.activa ? 'Activa' : 'Oculta'}
                </span>
            </td>
            <td className="px-4 py-2.5">
                <button
                    type="button"
                    onClick={() => onOpenEditCamera(r)}
                    className="p-2 sm:p-1.5 shrink-0 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700"
                    title="Editar cámara"
                >
                    <Edit2 size={13} />
                </button>
            </td>
        </tr>
    );

    return (
        <div className="space-y-5">
            {/* Estado del conector local de la sucursal */}
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 flex-wrap">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full md:w-auto">
                    <select
                        value={selectedBranchId || ''}
                        onChange={e => onBranchChange(e.target.value)}
                        className="w-full sm:w-auto min-w-0 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold bg-slate-50 outline-none"
                    >
                        {(Array.isArray(branches) ? branches : []).map(b => (
                            <option key={b.id} value={b.id}>
                                {b.nombre}{Number(b.devices_count) > 0 ? ` (${b.devices_count} DVR)` : ''}
                            </option>
                        ))}
                    </select>
                    <span className={`self-start sm:self-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                        agentStatus?.online
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                        {agentStatus?.online ? <Wifi size={13} /> : <WifiOff size={13} />}
                        {agentStatus?.online ? `En línea (v${agentStatus.agentVersion || '1.0.0'})` : 'Desconectado'}
                    </span>
                </div>

                <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={handleCheckHealth}
                        disabled={checkingHealth || !agentStatus?.online}
                        className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                        <Activity size={14} className={checkingHealth ? 'animate-pulse' : ''} /> Verificar Salud
                    </button>
                    <button
                        type="button"
                        onClick={onOpenAgentModal}
                        className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white inline-flex items-center gap-1.5"
                    >
                        <Download size={14} /> Instalar / Descargar Agente
                    </button>
                    <button
                        type="button"
                        onClick={onOpenAddDevice}
                        className="flex-1 sm:flex-initial justify-center min-h-[38px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
                    >
                        <Plus size={14} /> Nuevo Grabador
                    </button>
                </div>
            </div>

            {/* Tabla de Grabadores */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Grabadores DVR / NVR ({devices.length})
                </h3>
                <Table headers={deviceHeaders} data={devices} renderRow={renderDeviceRow} emptyMessage="No hay grabadores registrados en esta sucursal." />
            </div>

            {/* Tabla de Cámaras */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                        Canales y Cámaras ({filteredCameras.length})
                    </h3>
                    <select
                        value={selectedDeviceFilter}
                        onChange={e => setSelectedDeviceFilter(e.target.value)}
                        className="w-full sm:w-auto min-w-0 px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-medium bg-slate-50 outline-none"
                    >
                        <option value="">Todos los grabadores</option>
                        {(Array.isArray(devices) ? devices : []).map(d => (
                            <option key={d.id} value={d.id}>{d.nombre}</option>
                        ))}
                    </select>
                </div>
                <Table headers={cameraHeaders} data={filteredCameras} renderRow={renderCameraRow} emptyMessage="Sin canales generados." />
            </div>
        </div>
    );
};

export default CctvConfigTab;
