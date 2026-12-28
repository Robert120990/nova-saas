import { useMemo, useState, useEffect } from 'react';
import { Play, Square, Grid2x2, Grid3x3, LayoutGrid, Maximize, Wifi, WifiOff, ChevronLeft, ChevronRight } from 'lucide-react';
import CctvVideoTile from '../CctvVideoTile';

const GRID_OPTIONS = [
    { key: '1', label: '1×1', count: 1, cls: 'grid-cols-1', icon: Maximize },
    { key: '4', label: '2×2', count: 4, cls: 'grid-cols-1 md:grid-cols-2', icon: Grid2x2 },
    { key: '9', label: '3×3', count: 9, cls: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3', icon: Grid3x3 },
    { key: '16', label: '4×4', count: 16, cls: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4', icon: LayoutGrid }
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
    onGoPlayback
}) => {
    const [gridSize, setGridSize] = useState('4');
    const [page, setPage] = useState(1);
    const [globalPlaying, setGlobalPlaying] = useState(false);
    const [playSignal, setPlaySignal] = useState(0);

    const filteredCameras = useMemo(() => {
        if (!selectedDeviceId) return cameras;
        return cameras.filter(c => String(c.device_id) === String(selectedDeviceId));
    }, [cameras, selectedDeviceId]);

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

    return (
        <div className="space-y-4">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 flex-wrap">
                <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-wrap">
                    <select
                        value={selectedBranchId || ''}
                        onChange={e => onBranchChange(e.target.value)}
                        className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-slate-50 focus:ring-2 focus:ring-indigo-500 outline-none"
                    >
                        {(Array.isArray(branches) ? branches : []).map(b => (
                            <option key={b.id} value={b.id}>{b.nombre}</option>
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
                    <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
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
                                startDelayMs={globalPlaying ? idx * 150 : 0}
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
