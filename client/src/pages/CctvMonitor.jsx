import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import { Video, History, Settings, Radio } from 'lucide-react';
import { unwrapList } from '../utils/apiUtils';
import { useAuth } from '../context/AuthContext';
import { useTabActive } from '../context/TabActivityContext';
import useWebSocket from '../hooks/useWebSocket';
import {
    LiveGridTab,
    PlaybackTab,
    CctvConfigTab,
    CctvDeviceModal,
    CctvCameraEditModal,
    CctvAgentSetupModal,
    CctvFullscreenModal
} from '../components/cctv';

const CctvMonitor = () => {
    const { user } = useAuth();
    const { isActive: isTabActive } = useTabActive();
    const queryClient = useQueryClient();

    // Configuración de grabadores, cámaras y conectores EXCLUSIVA de Admin / SuperAdmin
    const canManage = user?.role === 'SuperAdmin' || user?.role === 'Admin';

    const [activeTab, setActiveTab] = useState('live');
    const [selectedBranchId, setSelectedBranchId] = useState('');
    const [selectedDeviceId, setSelectedDeviceId] = useState('');
    const [playbackCameraId, setPlaybackCameraId] = useState('');

    // Modales
    const [deviceModalOpen, setDeviceModalOpen] = useState(false);
    const [editingDevice, setEditingDevice] = useState(null);
    const [editingCamera, setEditingCamera] = useState(null);
    const [agentModalOpen, setAgentModalOpen] = useState(false);
    const [fullscreenState, setFullscreenState] = useState(null);

    const { data: branches = [] } = useQuery({
        queryKey: ['cctv-branches'],
        queryFn: async () => unwrapList(await axios.get('/api/cctv/branches')),
        refetchInterval: isTabActive ? 15000 : false
    });

    useEffect(() => {
        if (!selectedBranchId && branches.length > 0) {
            const sessionBranch = user?.branch_id
                ? branches.find(b => String(b.id) === String(user.branch_id))
                : null;
            const sessionWithDevices = sessionBranch && Number(sessionBranch.devices_count) > 0 ? sessionBranch : null;
            const withDevices = branches.find(b => Number(b.devices_count) > 0);
            setSelectedBranchId(String((sessionWithDevices || withDevices || sessionBranch || branches[0]).id));
        }
    }, [branches, selectedBranchId, user?.branch_id]);

    const currentBranch = branches.find(b => String(b.id) === String(selectedBranchId)) || null;

    const { data: devices = [] } = useQuery({
        queryKey: ['cctv-devices', selectedBranchId],
        queryFn: async () => unwrapList(await axios.get('/api/cctv/devices', { params: { branch_id: selectedBranchId || undefined } })),
        enabled: Boolean(selectedBranchId)
    });

    const { data: activeCameras = [] } = useQuery({
        queryKey: ['cctv-cameras', selectedBranchId],
        queryFn: async () => unwrapList(await axios.get('/api/cctv/cameras', {
            params: { branch_id: selectedBranchId || undefined }
        })),
        enabled: Boolean(selectedBranchId)
    });

    const { data: allCameras = [] } = useQuery({
        queryKey: ['cctv-cameras-all', selectedBranchId],
        queryFn: async () => unwrapList(await axios.get('/api/cctv/cameras', {
            params: { branch_id: selectedBranchId || undefined, include_inactive: 1 }
        })),
        enabled: Boolean(selectedBranchId) && canManage && activeTab === 'config'
    });

    const refreshAll = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: ['cctv-branches'] });
        queryClient.invalidateQueries({ queryKey: ['cctv-devices'] });
        queryClient.invalidateQueries({ queryKey: ['cctv-cameras'] });
        queryClient.invalidateQueries({ queryKey: ['cctv-cameras-all'] });
    }, [queryClient]);

    useWebSocket({
        companyId: user?.company_id || null,
        onMessage: (event, data) => {
            if (event === 'cctv_camera_alert' && data) {
                toast.warning(`Cámara sin señal: ${data.deviceName || ''} CH${data.channel || ''} (${data.cameraName || ''})`);
                queryClient.invalidateQueries({ queryKey: ['cctv-cameras'] });
                queryClient.invalidateQueries({ queryKey: ['cctv-cameras-all'] });
            }
        }
    });

    const handleGoPlayback = (camera) => {
        setPlaybackCameraId(String(camera.id));
        setActiveTab('playback');
    };

    const tabs = [
        { key: 'live', label: 'En Vivo', icon: Radio },
        { key: 'playback', label: 'Grabaciones (Playback)', icon: History },
        ...(canManage ? [{ key: 'config', label: 'Configuración', icon: Settings }] : [])
    ];

    return (
        <div className="p-3 sm:p-4 md:p-6 max-w-[1600px] mx-auto space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl md:text-2xl font-bold text-slate-900 flex items-center gap-2.5">
                        <Video className="text-indigo-600" size={24} />
                        <span>Cámaras / Monitoreo CCTV</span>
                    </h1>
                    <p className="text-xs md:text-sm text-slate-500 mt-0.5">
                        Video en vivo y reproducción de grabaciones desde DVRs Hikvision/Dahua sin Internet Explorer ni plugins.
                    </p>
                </div>

                <div className="w-full md:w-auto flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 self-start md:self-auto gap-1">
                    {tabs.map(t => {
                        const Icon = t.icon;
                        return (
                            <button
                                key={t.key}
                                type="button"
                                onClick={() => setActiveTab(t.key)}
                                className={`flex-1 md:flex-initial justify-center min-h-[38px] md:min-h-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                                    activeTab === t.key
                                        ? 'bg-white text-indigo-700 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                <Icon size={14} />
                                <span>{t.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {activeTab === 'live' && (
                <LiveGridTab
                    branches={branches}
                    selectedBranchId={selectedBranchId}
                    onBranchChange={(v) => { setSelectedBranchId(v); setSelectedDeviceId(''); }}
                    devices={devices}
                    selectedDeviceId={selectedDeviceId}
                    onDeviceChange={setSelectedDeviceId}
                    cameras={activeCameras}
                    agentOnline={Boolean(currentBranch?.agent?.online)}
                    isTabActive={isTabActive}
                    onExpandCamera={(cam) => setFullscreenState({ camera: cam, mode: 'live' })}
                    onGoPlayback={handleGoPlayback}
                    onRefreshAll={refreshAll}
                />
            )}

            {activeTab === 'playback' && (
                <PlaybackTab
                    branches={branches}
                    selectedBranchId={selectedBranchId}
                    onBranchChange={(v) => { setSelectedBranchId(v); setPlaybackCameraId(''); }}
                    cameras={activeCameras}
                    initialCameraId={playbackCameraId}
                    isTabActive={isTabActive}
                    onExpandPlayback={(cam, start, end) => setFullscreenState({ camera: cam, mode: 'playback', playbackStart: start, playbackEnd: end })}
                />
            )}

            {activeTab === 'config' && canManage && (
                <CctvConfigTab
                    branches={branches}
                    selectedBranchId={selectedBranchId}
                    onBranchChange={setSelectedBranchId}
                    agentStatus={currentBranch?.agent || null}
                    devices={devices}
                    cameras={allCameras}
                    onRefreshAll={refreshAll}
                    onOpenAddDevice={() => { setEditingDevice(null); setDeviceModalOpen(true); }}
                    onOpenEditDevice={(dev) => { setEditingDevice(dev); setDeviceModalOpen(true); }}
                    onOpenEditCamera={(cam) => setEditingCamera(cam)}
                    onOpenAgentModal={() => setAgentModalOpen(true)}
                />
            )}

            <CctvDeviceModal
                open={deviceModalOpen}
                onClose={() => setDeviceModalOpen(false)}
                device={editingDevice}
                branches={branches}
                defaultBranchId={selectedBranchId}
                onSaved={refreshAll}
            />

            <CctvCameraEditModal
                open={Boolean(editingCamera)}
                onClose={() => setEditingCamera(null)}
                camera={editingCamera}
                onSaved={refreshAll}
            />

            <CctvAgentSetupModal
                open={agentModalOpen}
                onClose={() => setAgentModalOpen(false)}
                branch={currentBranch}
                status={currentBranch?.agent || null}
                onRefresh={refreshAll}
            />

            <CctvFullscreenModal
                open={Boolean(fullscreenState)}
                onClose={() => setFullscreenState(null)}
                camera={fullscreenState?.camera || null}
                mode={fullscreenState?.mode || 'live'}
                playbackStart={fullscreenState?.playbackStart || null}
                playbackEnd={fullscreenState?.playbackEnd || null}
                onGoPlayback={handleGoPlayback}
            />
        </div>
    );
};

export default CctvMonitor;
