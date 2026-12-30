import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Cpu, Server, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { unwrapList } from '../utils/apiUtils';
import { GasFusionAgentModal, FusionStationConfigCard } from '../components/gas';

export default function FusionConfig() {
    const queryClient = useQueryClient();
    const [stationForm, setStationForm] = useState({});
    const [showPassword, setShowPassword] = useState({});
    const [testingBranchId, setTestingBranchId] = useState(null);
    const [testResults, setTestResults] = useState({});
    const [selectedAgentBranch, setSelectedAgentBranch] = useState(null);

    const { data: stations = [], isLoading } = useQuery({
        queryKey: ['gas-fusion-configs'],
        queryFn: async () => unwrapList(await axios.get('/api/gas-station/fusion/configs')),
    });

    useEffect(() => {
        if (Array.isArray(stations) && stations.length > 0) {
            setStationForm(prev => {
                const next = { ...prev };
                for (const s of stations) {
                    if (!next[s.branch_id]) {
                        next[s.branch_id] = {
                            fusion_host: s.fusion_host || '',
                            fusion_user: s.fusion_user || '',
                            fusion_password: '',
                            fusion_monitor_mode: s.fusion_monitor_mode || 'web_api',
                            fusion_live_endpoint: s.fusion_live_endpoint || '',
                            fusion_mrs_host: s.fusion_mrs_host || '',
                            fusion_mrs_port: s.fusion_mrs_port ?? 3011,
                        };
                    }
                }
                return next;
            });
        }
    }, [stations]);

    const handleAutofillDefaults = (branchId) => {
        setStationForm(prev => ({
            ...prev,
            [branchId]: {
                ...(prev[branchId] || {}),
                fusion_host: '10.19.4.15',
                fusion_user: 'MANAGER',
                fusion_password: 'MANAGER'
            }
        }));
        toast.info('Valores sugeridos asignados (10.19.4.15 / MANAGER). Puede probar la conexión o guardar.');
    };

    const saveMutation = useMutation({
        mutationFn: (payload) => axios.put('/api/gas-station/fusion/configs', payload),
        onSuccess: (_, variables) => {
            queryClient.invalidateQueries({ queryKey: ['gas-fusion-configs'] });
            toast.success('Parámetros guardados para la estación seleccionada');
            setTestResults(prev => ({ ...prev, [variables.branch_id]: null }));
        },
        onError: (err) => {
            toast.error(err.response?.data?.message || 'Error al guardar la configuración');
        }
    });

    const handleFieldChange = (branchId, field, val) => {
        setStationForm(prev => ({
            ...prev,
            [branchId]: {
                ...(prev[branchId] || {}),
                [field]: val
            }
        }));
    };

    const handleSaveStation = (branchId) => {
        const formData = stationForm[branchId] || {};
        saveMutation.mutate({
            branch_id: branchId,
            fusion_host: formData.fusion_host || '',
            fusion_user: formData.fusion_user || '',
            fusion_password: formData.fusion_password !== undefined ? formData.fusion_password : '',
            fusion_monitor_mode: formData.fusion_monitor_mode || 'web_api',
            fusion_live_endpoint: formData.fusion_live_endpoint || '',
            fusion_mrs_host: formData.fusion_mrs_host || '',
            fusion_mrs_port: formData.fusion_mrs_port ?? 3011
        });
    };

    const handleTestConnection = async (branchId) => {
        const formData = stationForm[branchId] || {};
        setTestingBranchId(branchId);
        setTestResults(prev => ({ ...prev, [branchId]: null }));

        try {
            const res = await axios.post('/api/gas-station/fusion/test-connection', {
                branch_id: branchId,
                host: formData.fusion_host,
                username: formData.fusion_user,
                password: formData.fusion_password
            });
            setTestResults(prev => ({
                ...prev,
                [branchId]: { success: true, message: res.data?.message || 'Conexión exitosa' }
            }));
            toast.success('Conexión con Fusion FFC establecida');
        } catch (error) {
            const msg = error.response?.data?.message || error.message || 'Error de conexión con Fusion';
            setTestResults(prev => ({
                ...prev,
                [branchId]: { success: false, message: msg }
            }));
            toast.error(msg);
        } finally {
            setTestingBranchId(null);
        }
    };

    return (
        <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                        <Cpu className="text-indigo-600" size={24} />
                        Controladores Fusion FFC
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Parametrización de conexión a Wayne Fusion Forecourt Controller (FFC) y modo de monitoreo por estación
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => queryClient.invalidateQueries({ queryKey: ['gas-fusion-configs'] })}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors flex items-center gap-1.5 shadow-sm"
                    >
                        <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
                        Actualizar
                    </button>
                </div>
            </div>

            <div className="bg-indigo-50/60 border border-indigo-100 rounded-2xl p-4 text-xs text-indigo-950 flex items-start gap-3">
                <Server size={18} className="text-indigo-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                    <p className="font-semibold text-indigo-900">Integración Directa con Wayne Fusion FFC</p>
                    <p className="text-indigo-700/90 text-[11px] leading-relaxed">
                        Configure la dirección IP, credenciales y el proveedor de monitoreo (Opción A API Web FusionJS activa por defecto; Opción B TCP/MRS lista para activación futura) para lecturas de cierres, visor de transacciones y monitor de surtidores.
                    </p>
                </div>
            </div>

            {isLoading ? (
                <div className="flex items-center justify-center py-20 bg-white rounded-2xl border border-slate-200">
                    <Loader2 size={24} className="animate-spin text-indigo-600" />
                    <span className="ml-3 text-xs font-medium text-slate-500">Cargando estaciones...</span>
                </div>
            ) : stations.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-xs space-y-3">
                    <p>No se encontraron estaciones (sucursales) registradas para esta empresa.</p>
                    <button
                        type="button"
                        onClick={() => queryClient.invalidateQueries({ queryKey: ['gas-fusion-configs'] })}
                        className="px-4 py-2 text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-colors inline-flex items-center gap-1.5"
                    >
                        <RefreshCw size={14} />
                        Reintentar carga de estaciones
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-5">
                    {(Array.isArray(stations) ? stations : []).map(st => (
                        <FusionStationConfigCard
                            key={st.branch_id}
                            station={st}
                            form={stationForm[st.branch_id] || {}}
                            result={testResults[st.branch_id]}
                            isTesting={testingBranchId === st.branch_id}
                            isSaving={saveMutation.isPending && saveMutation.variables?.branch_id === st.branch_id}
                            showPass={Boolean(showPassword[st.branch_id])}
                            onToggleShowPass={(id) => setShowPassword(p => ({ ...p, [id]: !p[id] }))}
                            onAutofill={handleAutofillDefaults}
                            onFieldChange={handleFieldChange}
                            onOpenAgent={setSelectedAgentBranch}
                            onTest={handleTestConnection}
                            onSave={handleSaveStation}
                        />
                    ))}
                </div>
            )}

            <GasFusionAgentModal
                isOpen={Boolean(selectedAgentBranch)}
                onClose={() => setSelectedAgentBranch(null)}
                branch={selectedAgentBranch}
            />
        </div>
    );
}
