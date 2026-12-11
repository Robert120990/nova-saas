import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Gauge, Plus, Edit3, Trash2, AlertTriangle, CheckCircle2, Droplets, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import Table from '../components/ui/Table';
import { PozoCuotaModal, PozoCuotaMonthlyBreakdown } from '../components/pozo';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { unwrapList } from '../utils/apiUtils';
import { formatDate, getTodayString } from '../utils/dateUtils';

const fmtM3 = (val) =>
    Number(val || 0).toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
    });

const PozoCuotas = () => {
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const { user } = useAuth();

    const [selectedCuotaId, setSelectedCuotaId] = useState(null);
    const [showModal, setShowModal] = useState(false);
    const [editingCuota, setEditingCuota] = useState(null);

    const { data: cuotas = [], isLoading: cuotasLoading } = useQuery({
        queryKey: ['pozo-cuotas', user?.company_id, user?.branch_id],
        queryFn: async () => unwrapList(await axios.get('/api/pozo/cuotas')),
    });

    const activeOrFirstId = useMemo(() => {
        if (!Array.isArray(cuotas) || cuotas.length === 0) return null;
        const active = cuotas.find((c) => c.activo);
        return (active || cuotas[0])?.id || null;
    }, [cuotas]);

    useEffect(() => {
        if (selectedCuotaId && cuotas.some((c) => c.id === selectedCuotaId)) return;
        setSelectedCuotaId(activeOrFirstId);
    }, [cuotas, selectedCuotaId, activeOrFirstId]);

    const { data: resumen, isLoading: resumenLoading } = useQuery({
        queryKey: ['pozo-cuota-resumen-detail', user?.company_id, user?.branch_id, selectedCuotaId],
        queryFn: async () =>
            (await axios.get('/api/pozo/cuotas/resumen', {
                params: {
                    fecha: getTodayString(),
                    ...(selectedCuotaId ? { cuota_id: selectedCuotaId } : {}),
                },
            })).data,
        enabled: cuotas.length > 0,
    });

    const invalidateAll = () => {
        queryClient.invalidateQueries({ queryKey: ['pozo-cuotas'] });
        queryClient.invalidateQueries({ queryKey: ['pozo-cuota-resumen'] });
        queryClient.invalidateQueries({ queryKey: ['pozo-cuota-resumen-detail'] });
    };

    const createMutation = useMutation({
        mutationFn: (payload) => axios.post('/api/pozo/cuotas', payload),
        onSuccess: (res) => {
            invalidateAll();
            setShowModal(false);
            setEditingCuota(null);
            if (res?.data?.id) setSelectedCuotaId(res.data.id);
            toast.success('Cuota anual guardada exitosamente');
        },
        onError: (err) => toast.error(err?.response?.data?.message || 'Error al registrar cuota'),
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, payload }) => axios.put(`/api/pozo/cuotas/${id}`, payload),
        onSuccess: () => {
            invalidateAll();
            setShowModal(false);
            setEditingCuota(null);
            toast.success('Cuota anual actualizada exitosamente');
        },
        onError: (err) => toast.error(err?.response?.data?.message || 'Error al actualizar cuota'),
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/pozo/cuotas/${id}`),
        onSuccess: () => {
            invalidateAll();
            toast.success('Cuota anual eliminada');
        },
        onError: (err) => toast.error(err?.response?.data?.message || 'Error al eliminar cuota'),
    });

    const handleSave = (payload) => {
        if (editingCuota?.id) {
            updateMutation.mutate({ id: editingCuota.id, payload });
        } else {
            createMutation.mutate(payload);
        }
    };

    const handleDelete = async (item) => {
        const ok = await confirm({
            title: '¿Eliminar cuota anual?',
            message: `Se eliminará la configuración "${item.nombre_periodo}" (${item.anio}). Los despachos no se ven afectados.`,
            confirmLabel: 'Sí, eliminar',
            variant: 'danger',
        });
        if (ok) deleteMutation.mutate(item.id);
    };

    const cuota = resumen?.cuota;
    const mesActual = resumen?.mes_actual;
    const anual = resumen?.anual;

    return (
        <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-indigo-100 rounded-xl">
                        <Gauge size={22} className="text-indigo-600" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-slate-900">Cuota Anual de Pozo (m³)</h2>
                        <p className="text-slate-500 text-[11px] font-medium">
                            Control de rango anual autorizado y alertas de tope mensual por sucursal
                        </p>
                        {user?.branch_name && (
                            <p className="text-[10px] font-bold text-indigo-500 mt-0.5">Sucursal: {user.branch_name}</p>
                        )}
                    </div>
                </div>
                <button
                    onClick={() => {
                        setEditingCuota(null);
                        setShowModal(true);
                    }}
                    className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
                >
                    <Plus size={18} />
                    <span>Nueva Cuota Anual</span>
                </button>
            </div>

            {resumen?.configured && mesActual && mesActual.status !== 'ok' && (
                <div
                    className={`rounded-2xl border p-3.5 flex items-start gap-3 ${
                        mesActual.status === 'exceeded'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                >
                    <AlertTriangle
                        size={18}
                        className={`shrink-0 mt-0.5 ${mesActual.status === 'exceeded' ? 'text-red-600' : 'text-amber-600'}`}
                    />
                    <div className="text-xs leading-relaxed">
                        <p className="font-bold">
                            {mesActual.status === 'exceeded'
                                ? (mesActual.exceso_m3 > 0
                                    ? `Tope mensual excedido en ${mesActual.mes}: ${fmtM3(mesActual.consumo_m3)} m³ de ${fmtM3(mesActual.limite_mensual_m3)} m³ (${mesActual.porcentaje}%)`
                                    : `Tope mensual alcanzado al 100% en ${mesActual.mes}: ${fmtM3(mesActual.consumo_m3)} m³ de ${fmtM3(mesActual.limite_mensual_m3)} m³`)
                                : `Alerta preventiva en ${mesActual.mes}: consumo al ${mesActual.porcentaje}% (${fmtM3(mesActual.consumo_m3)} m³ de ${fmtM3(mesActual.limite_mensual_m3)} m³)`}
                        </p>
                        <p className="opacity-85 mt-0.5">
                            Las alertas se notifican automáticamente al registrar o modificar despachos sin bloquear la operación.
                        </p>
                    </div>
                </div>
            )}

            {resumen?.configured && cuota && anual && mesActual && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Cuota Anual Autorizada</p>
                        <p className="text-lg font-bold text-slate-900 font-mono mt-1">{fmtM3(cuota.cuota_anual_m3)} m³</p>
                        <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                            <Calendar size={12} className="text-indigo-500" />
                            {formatDate(cuota.fecha_inicio)} – {formatDate(cuota.fecha_fin)}
                        </p>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Tope Mensual ({cuota.porcentaje_alerta}% alerta)</p>
                        <p className="text-lg font-bold text-indigo-700 font-mono mt-1">{fmtM3(cuota.limite_mensual_m3)} m³</p>
                        <p className="text-[11px] text-slate-500 mt-1">
                            Meses en alerta: <strong>{anual.meses_en_alerta}</strong> · Excedidos: <strong className="text-red-600">{anual.meses_excedidos}</strong>
                        </p>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Consumido del Período</p>
                        <p className="text-lg font-bold text-slate-900 font-mono mt-1">
                            {fmtM3(anual.consumo_m3)} m³ <span className="text-xs font-semibold text-slate-500">({anual.porcentaje}%)</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">
                            Disponible anual: <strong className="font-mono text-emerald-700">{fmtM3(anual.disponible_m3)} m³</strong>
                        </p>
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Mes Actual ({mesActual.mes})</p>
                        <p className={`text-lg font-bold font-mono mt-1 ${mesActual.status === 'exceeded' ? 'text-red-600' : mesActual.status === 'warning' ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {fmtM3(mesActual.consumo_m3)} m³ ({mesActual.porcentaje}%)
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                            {mesActual.status === 'ok' ? <CheckCircle2 size={12} className="text-emerald-600" /> : <AlertTriangle size={12} className="text-amber-600" />}
                            {mesActual.exceso_m3 > 0 ? `Exceso: +${fmtM3(mesActual.exceso_m3)} m³` : `Disponible: ${fmtM3(mesActual.disponible_m3)} m³`}
                        </p>
                    </div>
                </div>
            )}

            {resumen?.configured ? (
                <PozoCuotaMonthlyBreakdown
                    meses={resumen.meses}
                    currentMonth={resumen.mes_referencia}
                    isLoading={resumenLoading}
                />
            ) : !cuotasLoading && (
                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center">
                    <Droplets size={28} className="mx-auto text-indigo-400 mb-2" />
                    <h3 className="text-sm font-bold text-slate-800">Aún no hay cuotas configuradas para esta sucursal</h3>
                    <p className="text-xs text-slate-500 mt-1">
                        Crea el rango anual en m³ para monitorear automáticamente cada despacho y cierre diario.
                    </p>
                </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-900">Períodos Anuales Configurados</h3>
                </div>
                <Table
                    headers={['Período', 'Año', 'Vigencia', 'Cuota Anual (m³)', 'Tope Mensual (m³)', 'Consumido (m³)', 'Alerta', 'Estado', 'Acciones']}
                    data={Array.isArray(cuotas) ? cuotas : []}
                    isLoading={cuotasLoading}
                    emptyMessage="No hay períodos configurados."
                    renderRow={(item) => {
                        const isSelected = item.id === selectedCuotaId;
                        return (
                            <tr
                                key={item.id}
                                className={`border-b border-slate-100 last:border-0 transition-colors ${isSelected ? 'bg-indigo-50/40' : 'hover:bg-slate-50'}`}
                            >
                                <td className="px-3 py-2">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedCuotaId(item.id)}
                                        className="text-xs font-bold text-indigo-600 hover:underline text-left"
                                    >
                                        {item.nombre_periodo}
                                    </button>
                                </td>
                                <td className="px-3 py-2 text-xs font-mono font-bold text-slate-800">{item.anio}</td>
                                <td className="px-3 py-2 text-xs text-slate-600">
                                    {formatDate(item.fecha_inicio)} – {formatDate(item.fecha_fin)}
                                </td>
                                <td className="px-3 py-2 text-xs font-mono font-bold text-slate-800">{fmtM3(item.cuota_anual_m3)} m³</td>
                                <td className="px-3 py-2 text-xs font-mono text-slate-700">{fmtM3(item.limite_mensual_m3)} m³</td>
                                <td className="px-3 py-2 text-xs font-mono font-bold text-emerald-700">{fmtM3(item.consumo_anual_m3)} m³</td>
                                <td className="px-3 py-2 text-xs font-mono text-slate-600">{item.porcentaje_alerta}%</td>
                                <td className="px-3 py-2">
                                    <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${item.activo ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                        {item.activo ? 'Activo' : 'Inactivo'}
                                    </span>
                                </td>
                                <td className="px-3 py-2">
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEditingCuota(item);
                                                setShowModal(true);
                                            }}
                                            className="p-1 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                                            title="Editar"
                                        >
                                            <Edit3 size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(item)}
                                            className="p-1 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                            title="Eliminar"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        );
                    }}
                />
            </div>

            <PozoCuotaModal
                isOpen={showModal}
                onClose={() => {
                    setShowModal(false);
                    setEditingCuota(null);
                }}
                initialData={editingCuota}
                onSave={handleSave}
                isSaving={createMutation.isPending || updateMutation.isPending}
            />
        </div>
    );
};

export default PozoCuotas;
