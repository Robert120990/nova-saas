import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { UtensilsCrossed, Eye, Keyboard, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { unwrapList } from '../utils/apiUtils';
import {
    ComidaVistaSectionsList,
    ComidaVistaItemsPanel,
    ComidaVistaSectionModal,
    ComidaVistaAddItemsModal,
    ComidaVistaEditItemModal
} from '../components/comidaVista';
import { PosComidaVistaModal } from '../components/pos';
import Modal from '../components/ui/Modal';

export default function ComidaVista() {
    const queryClient = useQueryClient();
    const [branchFilter, setBranchFilter] = useState('');
    const [selectedSectionId, setSelectedSectionId] = useState(null);
    const [sectionModalState, setSectionModalState] = useState({ open: false, section: null });
    const [addItemsState, setAddItemsState] = useState({ open: false, tab: 'select' });
    const [editItem, setEditItem] = useState(null);
    const [deleteSectionTarget, setDeleteSectionTarget] = useState(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);

    const { data: branches = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => unwrapList(await axios.get('/api/branches'))
    });

    const { data: categories = [] } = useQuery({
        queryKey: ['categories-comida-vista'],
        queryFn: async () => unwrapList(await axios.get('/api/categories', { params: { limit: 1000 } }))
    });

    const { data: adminData, isLoading } = useQuery({
        queryKey: ['comida-vista-admin', branchFilter],
        queryFn: async () => (await axios.get('/api/comida-vista/admin', {
            params: { branch_id: branchFilter || undefined }
        })).data
    });

    const sections = useMemo(
        () => (Array.isArray(adminData?.sections) ? adminData.sections : []),
        [adminData]
    );

    useEffect(() => {
        if (sections.length === 0) {
            setSelectedSectionId(null);
            return;
        }
        const exists = sections.some((s) => String(s.id) === String(selectedSectionId));
        if (!exists) {
            setSelectedSectionId(sections[0].id);
        }
    }, [sections, selectedSectionId]);

    const activeSection = useMemo(
        () => sections.find((s) => String(s.id) === String(selectedSectionId)) || null,
        [sections, selectedSectionId]
    );

    const invalidateMenu = () => {
        queryClient.invalidateQueries({ queryKey: ['comida-vista-admin'] });
        queryClient.invalidateQueries({ queryKey: ['comida-vista-pos-menu'] });
    };

    const saveSectionMutation = useMutation({
        mutationFn: (payload) => {
            if (sectionModalState.section) {
                return axios.put(`/api/comida-vista/sections/${sectionModalState.section.id}`, payload);
            }
            return axios.post('/api/comida-vista/sections', payload);
        },
        onSuccess: (res) => {
            invalidateMenu();
            if (!sectionModalState.section && res?.data?.id) {
                setSelectedSectionId(res.data.id);
            }
            setSectionModalState({ open: false, section: null });
            toast.success(sectionModalState.section ? 'Sección actualizada' : 'Sección creada');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al guardar sección')
    });

    const updateSectionQuickMutation = useMutation({
        mutationFn: ({ id, payload }) => axios.put(`/api/comida-vista/sections/${id}`, payload),
        onSuccess: invalidateMenu,
        onError: (err) => toast.error(err.response?.data?.message || 'Error al actualizar sección')
    });

    const deleteSectionMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/comida-vista/sections/${id}`),
        onSuccess: () => {
            invalidateMenu();
            setDeleteSectionTarget(null);
            toast.success('Sección eliminada');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al eliminar sección')
    });

    const addItemsMutation = useMutation({
        mutationFn: (items) => axios.post('/api/comida-vista/items', {
            section_id: activeSection.id,
            branch_id: branchFilter ? Number(branchFilter) : (activeSection.branch_id || null),
            items
        }),
        onSuccess: (res) => {
            invalidateMenu();
            setAddItemsState({ open: false, tab: 'select' });
            toast.success(`${res.data?.addedCount || 0} ítem(s) agregados a "${activeSection?.name}"`);
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al agregar ítems')
    });

    const importCategoryMutation = useMutation({
        mutationFn: (categoryId) => axios.post('/api/comida-vista/items/import-category', {
            section_id: activeSection.id,
            category_id: categoryId,
            branch_id: branchFilter ? Number(branchFilter) : (activeSection.branch_id || null)
        }),
        onSuccess: (res) => {
            invalidateMenu();
            setAddItemsState({ open: false, tab: 'select' });
            toast.success(`Se importaron ${res.data?.addedCount || 0} productos activos`);
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al importar categoría')
    });

    const updateItemMutation = useMutation({
        mutationFn: ({ id, payload }) => axios.put(`/api/comida-vista/items/${id}`, payload),
        onSuccess: () => {
            invalidateMenu();
            setEditItem(null);
            toast.success('Ítem actualizado');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al actualizar ítem')
    });

    const reorderItemsMutation = useMutation({
        mutationFn: (orderedIds) => axios.put('/api/comida-vista/items/reorder', { ordered_ids: orderedIds }),
        onSuccess: invalidateMenu,
        onError: (err) => toast.error(err.response?.data?.message || 'Error al reordenar ítems')
    });

    const deleteItemMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/comida-vista/items/${id}`),
        onSuccess: () => {
            invalidateMenu();
            toast.success('Ítem quitado del menú');
        },
        onError: (err) => toast.error(err.response?.data?.message || 'Error al quitar ítem')
    });

    const handleMoveSection = async (sec, dir) => {
        const idx = sections.findIndex((s) => s.id === sec.id);
        const swapIdx = idx + dir;
        if (idx < 0 || swapIdx < 0 || swapIdx >= sections.length) return;
        const other = sections[swapIdx];
        await Promise.all([
            axios.put(`/api/comida-vista/sections/${sec.id}`, { sort_order: swapIdx + 1 }),
            axios.put(`/api/comida-vista/sections/${other.id}`, { sort_order: idx + 1 })
        ]);
        invalidateMenu();
    };

    const handleMoveItem = (item, dir) => {
        const list = Array.isArray(activeSection?.items) ? [...activeSection.items] : [];
        const idx = list.findIndex((i) => i.id === item.id);
        const swapIdx = idx + dir;
        if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
        [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
        reorderItemsMutation.mutate(list.map((i) => i.id));
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                        <UtensilsCrossed size={22} className="text-amber-600" />
                        <span>Comida a la Vista (Menú Rápido POS)</span>
                    </h2>
                    <p className="text-slate-500 text-xs font-medium mt-0.5">
                        Organiza por secciones los platillos, códigos y combos visibles al instante desde la terminal de ventas.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <Building2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <select
                            value={branchFilter}
                            onChange={(e) => setBranchFilter(e.target.value)}
                            className="pl-8 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-400 shadow-2xs"
                        >
                            <option value="">Todas las sucursales</option>
                            {(Array.isArray(branches) ? branches : []).map((b) => (
                                <option key={b.id} value={b.id}>{b.nombre}</option>
                            ))}
                        </select>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsPreviewOpen(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95"
                    >
                        <Eye size={15} />
                        <span>Vista Previa POS</span>
                    </button>
                </div>
            </div>

            <div className="px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
                <div className="flex items-center gap-2">
                    <Keyboard size={16} className="text-amber-700 shrink-0" />
                    <span>
                        En la pantalla de <strong>Punto de Venta (POS)</strong>, el cajero puede desplegar este menú presionando{' '}
                        <kbd className="px-1.5 py-0.5 bg-white border border-amber-300 rounded font-mono font-bold text-amber-900">F4</kbd> o{' '}
                        <kbd className="px-1.5 py-0.5 bg-white border border-amber-300 rounded font-mono font-bold text-amber-900">Alt + M</kbd>.
                    </span>
                </div>
                <span className="text-[11px] font-bold text-amber-700">
                    {sections.length} {sections.length === 1 ? 'sección' : 'secciones'} configuradas
                </span>
            </div>

            {isLoading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs font-bold text-slate-400">
                    Cargando menú de Comida a la Vista...
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <div className="lg:col-span-4">
                        <ComidaVistaSectionsList
                            sections={sections}
                            selectedSectionId={selectedSectionId}
                            onSelectSection={setSelectedSectionId}
                            onNewSection={() => setSectionModalState({ open: true, section: null })}
                            onEditSection={(sec) => setSectionModalState({ open: true, section: sec })}
                            onDeleteSection={(sec) => setDeleteSectionTarget(sec)}
                            onToggleSectionActive={(sec) => updateSectionQuickMutation.mutate({
                                id: sec.id,
                                payload: { is_active: !sec.is_active }
                            })}
                            onMoveSection={handleMoveSection}
                        />
                    </div>

                    <div className="lg:col-span-8">
                        <ComidaVistaItemsPanel
                            section={activeSection}
                            onOpenAddItems={() => setAddItemsState({ open: true, tab: 'select' })}
                            onOpenImportCategory={() => setAddItemsState({ open: true, tab: 'import' })}
                            onEditItem={(it) => setEditItem(it)}
                            onDeleteItem={(it) => deleteItemMutation.mutate(it.id)}
                            onToggleItemActive={(it) => updateItemMutation.mutate({
                                id: it.id,
                                payload: { is_active: !it.is_active }
                            })}
                            onMoveItem={handleMoveItem}
                        />
                    </div>
                </div>
            )}

            <ComidaVistaSectionModal
                isOpen={sectionModalState.open}
                onClose={() => setSectionModalState({ open: false, section: null })}
                section={sectionModalState.section}
                branches={branches}
                onSubmit={(payload) => saveSectionMutation.mutate(payload)}
                isPending={saveSectionMutation.isPending}
            />

            <ComidaVistaAddItemsModal
                isOpen={addItemsState.open}
                onClose={() => setAddItemsState({ open: false, tab: 'select' })}
                section={activeSection}
                branchId={branchFilter || activeSection?.branch_id || undefined}
                initialTab={addItemsState.tab}
                categories={categories}
                onAddSelected={(items) => addItemsMutation.mutate(items)}
                onImportCategory={(catId) => importCategoryMutation.mutate(catId)}
                isSubmitting={addItemsMutation.isPending || importCategoryMutation.isPending}
            />

            <ComidaVistaEditItemModal
                isOpen={!!editItem}
                onClose={() => setEditItem(null)}
                item={editItem}
                sections={sections}
                onSubmit={(id, payload) => updateItemMutation.mutate({ id, payload })}
                isPending={updateItemMutation.isPending}
            />

            <Modal
                isOpen={!!deleteSectionTarget}
                onClose={() => setDeleteSectionTarget(null)}
                title="Eliminar Sección"
                maxWidth="max-w-md"
            >
                <div className="space-y-4">
                    <p className="text-xs text-slate-600 leading-relaxed">
                        ¿Seguro que deseas eliminar la sección <strong>{deleteSectionTarget?.name}</strong> y quitar todos los ítems asociados a ella? Los productos del catálogo no se verán afectados.
                    </p>
                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={() => setDeleteSectionTarget(null)}
                            className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            disabled={deleteSectionMutation.isPending}
                            onClick={() => deleteSectionMutation.mutate(deleteSectionTarget.id)}
                            className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
                        >
                            {deleteSectionMutation.isPending ? 'Eliminando...' : 'Eliminar'}
                        </button>
                    </div>
                </div>
            </Modal>

            <PosComidaVistaModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                branchId={branchFilter || undefined}
                previewMode
            />
        </div>
    );
}
