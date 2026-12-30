import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import {
    Download, RefreshCw, Crown, Monitor, Wifi, WifiOff,
    Printer, Cpu, Video, Fingerprint, RotateCcw, Sparkles, KeyRound
} from 'lucide-react';
import Table from '../ui/Table';
import { unwrapList } from '../../utils/apiUtils';
import { formatDateTime } from '../../utils/dateUtils';
import { useConfirm } from '../../context/ConfirmContext';

const LEASE_BADGE = {
    ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    STANDBY: 'bg-amber-50 text-amber-700 border-amber-200',
    STANDBY_LEGACY: 'bg-slate-100 text-slate-600 border-slate-200',
    DISABLED: 'bg-slate-50 text-slate-400 border-slate-200'
};

const LEASE_LABEL = {
    ACTIVE: 'Activo',
    STANDBY: 'Respaldo',
    STANDBY_LEGACY: 'Legado',
    DISABLED: 'N/A'
};

const UnifiedAgentBranchPanel = () => {
    const queryClient = useQueryClient();
    const { confirm } = useConfirm();
    const [selectedBranchId, setSelectedBranchId] = useState('');
    const [downloading, setDownloading] = useState(false);
    const [updatingAll, setUpdatingAll] = useState(false);
    const [settingLeaderId, setSettingLeaderId] = useState(null);

    const { data: branches = [] } = useQuery({
        queryKey: ['sipe-agent-branches'],
        queryFn: async () => unwrapList(await axios.get('/api/sipe-agent/branches')),
        refetchInterval: 15000
    });

    useEffect(() => {
        if (!selectedBranchId && branches.length > 0) {
            const withOnline = branches.find(b => Number(b.onlineCount) > 0);
            setSelectedBranchId(String((withOnline || branches[0]).id));
        }
    }, [branches, selectedBranchId]);

    const { data: statusData, isLoading, refetch } = useQuery({
        queryKey: ['sipe-agent-status', selectedBranchId],
        queryFn: async () => (await axios.get('/api/sipe-agent/status', {
            params: { branch_id: selectedBranchId }
        })).data,
        enabled: Boolean(selectedBranchId),
        refetchInterval: 10000
    });

    const handleDownloadZip = async () => {
        if (!selectedBranchId) return toast.warning('Seleccione una sucursal');
        setDownloading(true);
        try {
            const res = await axios.get('/api/sipe-agent/package.zip', {
                params: { branch_id: selectedBranchId },
                responseType: 'blob'
            });
            const url = URL.createObjectURL(new Blob([res.data], { type: 'application/zip' }));
            const branchObj = branches.find(b => String(b.id) === String(selectedBranchId));
            const safeName = String(branchObj?.nombre || `Sucursal_${selectedBranchId}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
            const link = document.createElement('a');
            link.href = url;
            link.download = `SIPE-Agent-${safeName}.zip`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 15000);
            toast.success('Paquete SIPE Agent Unificado descargado');
            refetch();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al descargar paquete unificado');
        } finally {
            setDownloading(false);
        }
    };

    const handleUpdateAll = async () => {
        if (!selectedBranchId) return;
        setUpdatingAll(true);
        try {
            const { data } = await axios.post('/api/sipe-agent/update-all', { branch_id: Number(selectedBranchId) });
            toast.success(data.message);
            refetch();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error enviando actualización');
        } finally {
            setUpdatingAll(false);
        }
    };

    const handleSetLeader = async (machineId) => {
        if (!selectedBranchId) return;
        setSettingLeaderId(machineId || 'auto');
        try {
            const { data } = await axios.post('/api/sipe-agent/set-leader', {
                branch_id: Number(selectedBranchId),
                machine_id: machineId
            });
            toast.success(data.message);
            refetch();
            queryClient.invalidateQueries({ queryKey: ['sipe-agent-branches'] });
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error cambiando líder');
        } finally {
            setSettingLeaderId(null);
        }
    };

    const handleRotateKey = async () => {
        if (!selectedBranchId) return;
        const ok = await confirm({
            title: '¿Rotar clave del Agente Unificado?',
            message: 'Las PCs conectadas en esta sucursal se desconectarán y deberá reinstalar el nuevo paquete ZIP.',
            confirmText: 'Sí, rotar clave',
            variant: 'danger'
        });
        if (!ok) return;
        try {
            const { data } = await axios.post('/api/sipe-agent/rotate-key', { branch_id: Number(selectedBranchId) });
            toast.success(data.message);
            refetch();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error rotando clave');
        }
    };

    const nodes = Array.isArray(statusData?.nodes) ? statusData.nodes : [];
    const services = statusData?.services || {};
    const coreVer = statusData?.manifest?.core?.version || '1.0.0';

    const serviceCards = [
        {
            key: 'print',
            label: 'Impresión POS',
            icon: Printer,
            enabled: true,
            detail: 'Activa en todas las PCs (local 18181)'
        },
        {
            key: 'fusion',
            label: 'Wayne Fusion FFC',
            icon: Cpu,
            enabled: Boolean(services.fusion?.enabled),
            detail: services.fusion?.enabled
                ? (services.fusion.leaderHostname
                    ? `Líder: ${services.fusion.leaderHostname}`
                    : (services.fusion.liveConnected ? 'Conector legado activo' : 'En espera de PC'))
                : 'No configurado en esta sucursal'
        },
        {
            key: 'cctv',
            label: 'Cámaras CCTV',
            icon: Video,
            enabled: Boolean(services.cctv?.enabled),
            detail: services.cctv?.enabled
                ? (services.cctv.leaderHostname
                    ? `Líder: ${services.cctv.leaderHostname} (${services.cctv.devicesCount} DVR)`
                    : (services.cctv.liveConnected ? 'Conector legado activo' : `${services.cctv.devicesCount} DVR · En espera`))
                : 'Sin grabadores activos'
        },
        {
            key: 'biometric',
            label: 'Biométrico ZKTeco',
            icon: Fingerprint,
            enabled: Boolean(services.biometric?.enabled),
            detail: services.biometric?.enabled
                ? (services.biometric.leaderHostname
                    ? `Líder: ${services.biometric.leaderHostname} (${services.biometric.devicesCount} reloj)`
                    : `${services.biometric.devicesCount} reloj · En espera`)
                : 'Sin relojes biométricos'
        }
    ];

    const headers = [
        { label: 'Equipo (PC)', sortKey: 'hostname', sortType: 'string' },
        { label: 'Estado', sortKey: 'online', sortType: 'number' },
        { label: 'Versión', sortKey: 'agentVersion', sortType: 'string' },
        { label: 'Módulos Asignados', sortable: false },
        { label: 'Última Señal', sortKey: 'lastSeenAt', sortType: 'date' },
        { label: 'Acciones', sortable: false }
    ];

    const renderNodeRow = (n) => {
        const leases = n.activeLeases || {};
        const isLeader = ['cctv', 'fusion', 'biometric'].some(m => leases[m] === 'ACTIVE');
        const isPreferred = statusData?.preferredLeaderMachineId === n.machineId;
        const modList = [
            { k: 'print', label: 'POS' },
            { k: 'fusion', label: 'Fusion' },
            { k: 'cctv', label: 'CCTV' },
            { k: 'biometric', label: 'ZKTeco' }
        ];

        return (
            <tr key={n.machineId} className="hover:bg-slate-50/70 transition-colors">
                <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                        <Monitor size={15} className={n.online ? 'text-indigo-600 shrink-0' : 'text-slate-400 shrink-0'} />
                        <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                <span>{n.hostname || 'PC Local'}</span>
                                {isLeader && n.online && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-indigo-100 text-indigo-700">
                                        <Crown size={10} /> LÍDER
                                    </span>
                                )}
                                {isPreferred && (
                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                        Fijado
                                    </span>
                                )}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                                {n.localIp || '—'} · {String(n.machineId).slice(0, 8)}
                            </div>
                        </div>
                    </div>
                </td>
                <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        n.online ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                        {n.online ? <Wifi size={11} /> : <WifiOff size={11} />}
                        {n.online ? 'En línea' : 'Desconectado'}
                    </span>
                </td>
                <td className="px-4 py-2.5 text-xs font-mono text-slate-600">
                    v{n.agentVersion || '?'}
                </td>
                <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1 flex-wrap">
                        {modList.map(({ k, label }) => {
                            const role = n.online ? (leases[k] || 'DISABLED') : 'DISABLED';
                            if (role === 'DISABLED') return null;
                            return (
                                <span
                                    key={k}
                                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${LEASE_BADGE[role] || LEASE_BADGE.DISABLED}`}
                                >
                                    {label}: {LEASE_LABEL[role] || role}
                                </span>
                            );
                        })}
                        {!n.online && <span className="text-[11px] text-slate-400">—</span>}
                    </div>
                </td>
                <td className="px-4 py-2.5 text-[11px] text-slate-600">
                    {n.lastSeenAt ? formatDateTime(n.lastSeenAt) : '—'}
                </td>
                <td className="px-4 py-2.5">
                    {n.online && (
                        <button
                            type="button"
                            disabled={settingLeaderId === n.machineId}
                            onClick={() => handleSetLeader(isPreferred ? null : n.machineId)}
                            className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 disabled:opacity-50"
                            title={isPreferred ? 'Volver a elección 100% automática' : 'Priorizar esta PC como líder de estación'}
                        >
                            {isPreferred ? 'Usar Auto' : 'Hacer Líder'}
                        </button>
                    )}
                </td>
            </tr>
        );
    };

    return (
        <div className="bg-white rounded-2xl border-2 border-indigo-200/80 shadow-sm overflow-hidden">
            <div className="p-4 sm:p-5 bg-gradient-to-r from-indigo-50/90 via-white to-slate-50 border-b border-slate-200 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-600 text-white uppercase tracking-wide">
                                <Sparkles size={11} /> Nuevo · 100% Automático
                            </span>
                            <span className="text-[11px] font-mono font-bold text-slate-500">
                                Núcleo v{coreVer}
                            </span>
                        </div>
                        <h2 className="text-base md:text-lg font-bold text-slate-900">
                            Agente Unificado SIPE (Impresión + Fusion + CCTV + Biométrico)
                        </h2>
                        <p className="text-xs text-slate-600 max-w-2xl">
                            Instale el <strong>mismo paquete ZIP</strong> en todas las PCs de la sucursal sin configurar nada.
                            Cada caja imprime localmente y el servidor elige automáticamente <strong>1 sola PC líder</strong> para
                            Fusion, Cámaras y Biométrico (con respaldo automático si se apaga, sin duplicar datos).
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                        <select
                            value={selectedBranchId}
                            onChange={(e) => setSelectedBranchId(e.target.value)}
                            className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            {(Array.isArray(branches) ? branches : []).map(b => (
                                <option key={b.id} value={b.id}>
                                    {b.nombre} ({b.onlineCount || 0} PC en línea)
                                </option>
                            ))}
                        </select>

                        <button
                            type="button"
                            onClick={handleDownloadZip}
                            disabled={downloading || !selectedBranchId}
                            className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50"
                        >
                            <Download size={14} />
                            {downloading ? 'Generando...' : 'Descargar SIPE Agent (.zip)'}
                        </button>
                    </div>
                </div>

                {/* Tarjetas de servicios detectados automáticamente */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                    {serviceCards.map((s) => {
                        const Icon = s.icon;
                        return (
                            <div
                                key={s.key}
                                className={`p-3 rounded-xl border text-left ${
                                    s.enabled
                                        ? 'bg-white border-indigo-100 shadow-2xs'
                                        : 'bg-slate-50/70 border-slate-200/70 opacity-75'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                                        <Icon size={14} className={s.enabled ? 'text-indigo-600' : 'text-slate-400'} />
                                        {s.label}
                                    </span>
                                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                                        s.enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                                    }`}>
                                        {s.enabled ? 'AUTO' : 'INACTIVO'}
                                    </span>
                                </div>
                                <p className="text-[10px] text-slate-500 mt-1 truncate" title={s.detail}>
                                    {s.detail}
                                </p>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Tabla de equipos conectados en la sucursal */}
            <div className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Equipos en esta Sucursal ({statusData?.onlineCount || 0} en línea / {nodes.length} registrados)
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                        {statusData?.preferredLeaderMachineId && (
                            <button
                                type="button"
                                onClick={() => handleSetLeader(null)}
                                disabled={settingLeaderId === 'auto'}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 inline-flex items-center gap-1"
                            >
                                <RotateCcw size={12} /> Volver a Líder Automático
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleUpdateAll}
                            disabled={updatingAll || !selectedBranchId}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-slate-800 hover:bg-slate-900 text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <RefreshCw size={12} className={updatingAll ? 'animate-spin' : ''} />
                            Actualizar Todas las PCs
                        </button>
                        <button
                            type="button"
                            onClick={handleRotateKey}
                            disabled={!selectedBranchId}
                            className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 inline-flex items-center gap-1"
                            title="Rotar clave de seguridad de esta sucursal"
                        >
                            <KeyRound size={12} /> Rotar Clave
                        </button>
                    </div>
                </div>

                <Table
                    headers={headers}
                    data={nodes}
                    renderRow={renderNodeRow}
                    isLoading={isLoading}
                    emptyMessage="Aún no hay PCs conectadas con el Agente Unificado en esta sucursal. Descargue el paquete ZIP e instálelo en cualquier caja u oficina."
                />
            </div>
        </div>
    );
};

export default UnifiedAgentBranchPanel;
