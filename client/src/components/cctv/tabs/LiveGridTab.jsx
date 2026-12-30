import { useMemo, useState, useEffect } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Play, Square, Grid2x2, Grid3x3, LayoutGrid, Maximize, Layers,
    Wifi, WifiOff, ChevronLeft, ChevronRight, AlertTriangle, Activity, Loader2
} from 'lucide-react';
import CctvVideoTile from '../CctvVideoTile';

const GRID_OPTIONS = [
    { key: '1', label: '1×1', count: 1, cls: 'grid-cols-1', icon: Maximize },
    { key: '4', label: '2×2', count: 4, cls: 'grid-cols-1 md:grid-cols-2', icon: Grid2x2 },
    { key: '9', label: '3×3', count: 9, cls: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3', icon: Grid3x3 },
    { key: '16', label: '4×4', count: 16, cls: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4', icon: LayoutGrid },
    { key: 'all', label: 'Todas', count: 999, cls: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5', icon: Layers }
];

const LiveGridTab = ({
    branches = [],
    selectedBranchId,
    onBranchChange,
    devices = [],
    selectedDeviceId,
    onDeviceChange,
    cameras = [],
    agentOnline = false,
    isTabActive = true,
    onExpandCamera,
    onGoPlayback,
    onRefreshAll
}) => {
    const [gridSize, setGridSize] = useState('4');
    const [page, setPage] = useState(1);
    const [globalPlaying, setGlobalPlaying] = useState(false);
    const [playSignal, setPlaySignal] = useState(0);
    const [checkingHealth, setCheckingHealth] = useState(false);

    const filteredCameras = useMemo(() => {
        if (!selectedDeviceId) return cameras;
        return cameras.filter(c => String(c.device_id) === String(selectedDeviceId));
    }, [cameras, selectedDeviceId]);

    const offlineCameras = useMemo(
        () => cameras.filter(c => c.last_health_status === 'offline'),
        [cameras]
    );

    useEffect(() => {
        setPage(1);
        setGlobalPlaying(false);
        setPlaySignal(s => s + 1);
    }, [selectedBranchId, selectedDeviceId, gridSize]);

    useEffect(() => {
        if (!isTabActive) {
            setGlobalPlaying(false);
            setPlaySignal(s => s + 1);
        }
    }, [isTabActive]);

    const currentGrid = GRID_OPTIONS.find(g => g.key === gridSize) || GRID_OPTIONS[1];
    const totalPages = Math.max(1, Math.ceil(filteredCameras.length / currentGrid.count));
    const visibleCameras = useMemo(() => {
        const start = (page - 1) * currentGrid.count;
        return filteredCameras.slice(start, start + currentGrid.count);
    }, [filteredCameras, page, currentGrid.count]);

    const handleToggleAll = () => {
        setGlobalPlaying(prev => !prev);
        setPlaySignal(s => s + 1);
    };

    const handleCheckHealth = async () => {
        if (!selectedBranchId) return;
        setCheckingHealth(true);
        try {
            const { data } = await axios.post(`/api/cctv/branches/${selectedBranchId}/health-check`);
            if (data.offline > 0) {
                toast.warning(`Salud verificada: ${data.online} en línea, ${data.offline} sin señal${data.alertsSent ? ` (${data.alertsSent} alertas enviadas)` : ''}.`);
            } else {
                toast.success(`Salud verificada: ${data.online} cámaras en línea, 0 caídas.`);
            }
            if (onRefreshAll) onRefreshAll();
        } catch (err) {
            toast.error(err.response?.data?.message || 'No se pudo verificar salud de cámaras');
        } finally {
            setCheckingHealth(false);
        }
    };

    return (
        <div className="space-y-3.5">
            {offlineCameras.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-rose-800">
                        <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                        <span>
                            {offlineCameras.length} cámara{offlineCameras.length === 1 ? '' : 's'} sin señal:{' '}
                            <span className="font-semibold text-rose-700">
                                {offlineCameras.slice(0, 4).map(c => `${c.device_name} CH${c.channel}`).join(', ')}
                                {offlineCameras.length > 4 ? ` y ${offlineCameras.length - 4} más` : ''}
                            </span>
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={handleCheckHealth}
                        disabled={checkingHealth || !agentOnline}
                        className="self-start sm:self-auto px-3 py-1.5 rounded-xl text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {checkingHealth ? <Loader2 size={12} className="animate-spin" /> : <Activity size={12} />}
                        Reverificar
                    </button>
                </div>
            )}

            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 flex-wrap">
                    <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-wrap">
                        <select
                            value={selectedBranchId || ''}
                            onChange={e => onBranchChange(e.target.value)}
                            className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-slate-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                            {(Array.isArray(branches) ? branches : []).map(b => (
                                <option key={b.id} value={b.id}>
                                    {b.nombre}{Number(b.devices_count) > 0 ? ` (${b.devices_count} DVR)` : ''}
                                </option>
                            ))}
                        </select>

                        <select
                            value={selectedDeviceId || ''}
                            onChange={e => onDeviceChange(e.target.value)}
                            className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-slate-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                        >
                            <option value="">Todos los grabadores ({devices.length})</option>
                            {(Array.isArray(devices) ? devices : []).map(d => (
                                <option key={d.id} value={d.id}>{d.nombre} ({d.ip})</option>
                            ))}
                        </select>

                        <div className="flex items-center gap-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                                agentOnline
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}>
                                {agentOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
                                {agentOnline ? 'Conector en línea' : 'Conector desconectado'}
                            </span>

                            <span className="inline-flex items-center px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                {visibleCameras.length} de {filteredCameras.length} cámaras
                            </span>
                        </div>
                    </div>

                    <div className="w-full md:w-auto flex items-center justify-between md:justify-end gap-2 flex-wrap">
                        <div className="inline-flex flex-wrap bg-slate-100 p-1 rounded-xl border border-slate-200">
                            {GRID_OPTIONS.map(opt => {
                                const Icon = opt.icon;
                                return (
                                    <button
                                        key={opt.key}
                                        type="button"
                                        onClick={() => setGridSize(opt.key)}
                                        className={`min-h-[34px] sm:min-h-0 px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all ${
                                            gridSize === opt.key ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                                        }`}
                                    >
                                        <Icon size={13} />
                                        <span className="text-[10px] sm:text-[11px]">{opt.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <button
                            type="button"
                            onClick={handleCheckHealth}
                            disabled={checkingHealth || !agentOnline || !cameras.length}
                            className="min-h-[36px] sm:min-h-0 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
                            title="Verificar si todas las cámaras tienen señal"
                        >
                            {checkingHealth ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />}
                            <span className="hidden sm:inline">Verificar Salud</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleToggleAll}
                            disabled={!filteredCameras.length}
                            className={`min-h-[36px] sm:min-h-0 px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all disabled:opacity-50 ${
                                globalPlaying
                                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                            }`}
                        >
                            {globalPlaying ? <Square size={13} /> : <Play size={13} />}
                            {globalPlaying ? 'Detener Todas' : 'Iniciar Vista'}
                        </button>
                    </div>
                </div>

                {devices.length >= 2 && (
                    <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase mr-1">Grabadores:</span>
                        <button
                            type="button"
                            onClick={() => onDeviceChange('')}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                !selectedDeviceId
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            Todos los DVR ({cameras.length})
                        </button>
                        {devices.map(d => {
                            const count = cameras.filter(c => String(c.device_id) === String(d.id)).length;
                            const active = String(selectedDeviceId) === String(d.id);
                            return (
                                <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => onDeviceChange(String(d.id))}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                        active
                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {d.nombre} ({count})
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {filteredCameras.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-1">
                    <p className="text-sm font-bold text-slate-700">No hay cámaras activas registradas</p>
                    <p className="text-xs text-slate-500">
                        Agregue un grabador DVR/NVR en la pestaña <strong>Configuración</strong> para generar sus canales automáticamente.
                    </p>
                </div>
            ) : (
                <>
                    <div className={`grid ${currentGrid.cls} gap-3`}>
                        {visibleCameras.map((cam, idx) => (
                            <CctvVideoTile
                                key={cam.id}
                                camera={cam}
                                globalPlaying={globalPlaying}
                                isTabActive={isTabActive}
                                playSignal={playSignal}
                                startDelayMs={globalPlaying ? idx * (visibleCameras.length > 6 ? 250 : 150) : 0}
                                onExpand={onExpandCamera}
                                onGoPlayback={onGoPlayback}
                            />
                        ))}
                    </div>

                    {totalPages > 1 && (
                        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={() => setPage(p => Math.max(1, p - 1))}
                                disabled={page <= 1}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
                            >
                                <ChevronLeft size={14} /> Anterior
                            </button>
                            <span className="text-xs font-bold text-slate-600">
                                Página {page} de {totalPages} ({filteredCameras.length} cámaras)
                            </span>
                            <button
                                type="button"
                                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                                disabled={page >= totalPages}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
                            >
                                Siguiente <ChevronRight size={14} />
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default LiveGridTab;
