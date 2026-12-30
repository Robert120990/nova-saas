import { useState, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Activity, Fuel, ListOrdered, Radio, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import { unwrapList } from '../utils/apiUtils';
import { createAuthenticatedSocket } from '../utils/webSocketUtils';
import { formatTime } from '../utils/dateUtils';
import { GasFusionAgentModal } from '../components/gas';
import {
    FusionPumpsMonitorTab,
    FusionTransactionsTab,
    FusionTransactionDetailModal
} from '../components/gas/fusionMonitor';

export default function GasFusionMonitor() {
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    const queryClient = useQueryClient();

    const [activeTab, setActiveTab] = useState('pumps');
    const [selectedBranchId, setSelectedBranchId] = useState(user?.branch_id ? Number(user.branch_id) : null);
    const [refreshMs, setRefreshMs] = useState(5000);
    const [selectedTx, setSelectedTx] = useState(null);
    const [showAgentModal, setShowAgentModal] = useState(false);
    const [wsConnected, setWsConnected] = useState(false);

    const { data: branches = [] } = useQuery({
        queryKey: ['fusion-monitor-branches'],
        queryFn: async () => {
            try {
                return unwrapList(await axios.get('/api/gas-station/fusion/configs'));
            } catch {
                return unwrapList(await axios.get('/api/branches'));
            }
        }
    });

    const normalizedBranches = useMemo(
        () => (Array.isArray(branches) ? branches : []).map(b => ({
            branch_id: Number(b.branch_id || b.id),
            nombre: b.nombre || b.name || `Sucursal #${b.branch_id || b.id}`,
            codigo: b.codigo || ''
        })),
        [branches]
    );

    useEffect(() => {
        if (!selectedBranchId && normalizedBranches.length > 0) {
            setSelectedBranchId(normalizedBranches[0].branch_id);
        }
    }, [normalizedBranches, selectedBranchId]);

    const currentBranch = useMemo(
        () => normalizedBranches.find(b => b.branch_id === Number(selectedBranchId)) || null,
        [normalizedBranches, selectedBranchId]
    );

    const { data: agentStatus } = useQuery({
        queryKey: ['gas-fusion-agent-status-monitor', selectedBranchId],
        queryFn: async () => (await axios.get('/api/gas-station/fusion/agent-status', {
            params: { branch_id: selectedBranchId }
        })).data,
        enabled: Boolean(selectedBranchId) && isTabActive,
        refetchInterval: Boolean(selectedBranchId) && isTabActive ? 10000 : false
    });

    const {
        data: snapshot,
        isLoading: snapshotLoading,
        isFetching: snapshotFetching,
        isError: snapshotError,
        error: snapshotErrObj,
        refetch: refetchSnapshot
    } = useQuery({
        queryKey: ['gas-fusion-forecourt-snapshot', selectedBranchId],
        queryFn: async () => (await axios.get('/api/gas-station/fusion/forecourt-snapshot', {
            params: { branch_id: selectedBranchId }
        })).data,
        enabled: Boolean(selectedBranchId),
        refetchInterval: Boolean(selectedBranchId) && isTabActive && activeTab === 'pumps' && refreshMs > 0 && !wsConnected ? refreshMs : false,
        staleTime: 3000
    });

    // Canal WebSocket dedicado /ws/gas-forecourt para actualizaciones en vivo
    useEffect(() => {
        const companyId = user?.company_id;
        if (!companyId || !selectedBranchId || !isTabActive) {
            setWsConnected(false);
            return;
        }
        let socket;
        try {
            const path = `/ws/gas-forecourt?branch_id=${encodeURIComponent(selectedBranchId)}`;
            socket = createAuthenticatedSocket(path, companyId);
            socket.onopen = () => setWsConnected(true);
            socket.onclose = () => setWsConnected(false);
            socket.onerror = () => setWsConnected(false);
            socket.onmessage = (evt) => {
                try {
                    const parsed = JSON.parse(evt.data);
                    if (parsed.event === 'forecourt_pumps_update' && parsed.data) {
                        if (Number(parsed.data.branchId) === Number(selectedBranchId)) {
                            queryClient.setQueryData(['gas-fusion-forecourt-snapshot', selectedBranchId], (prev) => ({
                                ...(prev || {}),
                                ...parsed.data,
                                agentStatus: prev?.agentStatus || { connected: true }
                            }));
                        }
                    }
                } catch { /* ignore invalid frame */ }
            };
        } catch {
            setWsConnected(false);
        }
        return () => {
            if (socket) {
                socket.onclose = null;
                try { socket.close(); } catch { /* ignore */ }
            }
            setWsConnected(false);
        };
    }, [user?.company_id, selectedBranchId, isTabActive, queryClient]);

    const isAgentOnline = Boolean(agentStatus?.connected || snapshot?.agentStatus?.connected);

    return (
        <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-4">
            {/* Cabecera */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                        <Activity className="text-indigo-600" size={24} />
                        Monitor de Pista y Transacciones
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Supervisión de surtidores y consulta de transacciones del controlador Wayne / Dover Fusion FFC
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <select
                        value={selectedBranchId || ''}
                        onChange={(e) => setSelectedBranchId(Number(e.target.value) || null)}
                        className="border border-slate-200 bg-white rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    >
                        {normalizedBranches.map(b => (
                            <option key={b.branch_id} value={b.branch_id}>
                                {b.codigo ? `[${b.codigo}] ` : ''}{b.nombre}
                            </option>
                        ))}
                    </select>

                    <button
                        type="button"
                        onClick={() => setShowAgentModal(true)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${isAgentOnline ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'}`}
                        title="Estado del Conector Local Fusion"
                    >
                        <Radio size={13} className={isAgentOnline ? 'text-emerald-600 animate-pulse' : 'text-amber-600'} />
                        {isAgentOnline ? 'Conector en línea' : 'Conector desconectado'}
                    </button>

                    <select
                        value={refreshMs}
                        onChange={(e) => setRefreshMs(Number(e.target.value))}
                        className="border border-slate-200 bg-white rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                        title="Frecuencia de auto-actualización"
                    >
                        <option value={5000}>Auto: 5s</option>
                        <option value={10000}>Auto: 10s</option>
                        <option value={30000}>Auto: 30s</option>
                        <option value={0}>Manual</option>
                    </select>

                    <button
                        type="button"
                        onClick={() => refetchSnapshot()}
                        disabled={snapshotFetching}
                        className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl flex items-center gap-1.5"
                    >
                        <RefreshCw size={13} className={snapshotFetching ? 'animate-spin' : ''} />
                        Refrescar
                    </button>
                </div>
            </div>

            {/* Tabs y última actualización */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2 overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveTab('pumps')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'pumps' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
                    >
                        <Fuel size={14} />
                        Monitor de Surtidores
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('transactions')}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 ${activeTab === 'transactions' ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
                    >
                        <ListOrdered size={14} />
                        Visor de Transacciones
                    </button>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                    {wsConnected && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            WS en vivo
                        </span>
                    )}
                    {snapshot?.fetchedAt && (
                        <span>Actualizado: {formatTime(snapshot.fetchedAt)}</span>
                    )}
                </div>
            </div>

            {/* Contenido de pestaña activa */}
            {activeTab === 'pumps' ? (
                <FusionPumpsMonitorTab
                    snapshot={snapshot}
                    isLoading={snapshotLoading}
                    isError={snapshotError}
                    errorMessage={snapshotErrObj?.response?.data?.message || snapshotErrObj?.message}
                    onSelectTransaction={setSelectedTx}
                    onRefresh={() => refetchSnapshot()}
                />
            ) : (
                <FusionTransactionsTab
                    branchId={selectedBranchId}
                    refreshMs={refreshMs}
                    onSelectTransaction={setSelectedTx}
                />
            )}

            <FusionTransactionDetailModal
                isOpen={Boolean(selectedTx)}
                onClose={() => setSelectedTx(null)}
                transaction={selectedTx}
            />

            <GasFusionAgentModal
                isOpen={showAgentModal}
                onClose={() => setShowAgentModal(false)}
                branch={currentBranch}
            />
        </div>
    );
}
