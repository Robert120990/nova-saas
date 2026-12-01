import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import Pagination from '../components/ui/Pagination';
import { SellerFormModal } from '../components/sellers';
import { unwrapList } from '../utils/apiUtils';
import { Search, Edit, Trash2, Power, UserPlus } from 'lucide-react';
import { toast } from 'sonner';

const Sellers = () => {
    const queryClient = useQueryClient();
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(15);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedSeller, setSelectedSeller] = useState(null);
    const [sellerToDelete, setSellerToDelete] = useState(null);

    const { data, isLoading } = useQuery({
        queryKey: ['sellers', search, page, limit],
        queryFn: async () => (await axios.get('/api/sellers', { params: { search, page, limit } })).data
    });

    const { data: branches = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => unwrapList(await axios.get('/api/branches'))
    });

    const mutation = useMutation({
        mutationFn: (sellerData) => {
            if (selectedSeller) return axios.put(`/api/sellers/${selectedSeller.id}`, sellerData);
            return axios.post('/api/sellers', sellerData);
        },
        onSuccess: () => {
            queryClient.invalidateQueries(['sellers']);
            setIsModalOpen(false);
            setSelectedSeller(null);
            toast.success(selectedSeller ? 'Vendedor actualizado' : 'Vendedor creado');
        },
        onError: (error) => toast.error(error.response?.data?.message || 'Error al procesar la solicitud')
    });

    const toggleStatusMutation = useMutation({
        mutationFn: ({ id, status }) => axios.put(`/api/sellers/${id}`, { status: status === 'activo' ? 'inactivo' : 'activo' }),
        onSuccess: () => {
            queryClient.invalidateQueries(['sellers']);
            toast.success('Estado actualizado');
        }
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/sellers/${id}`),
        onSuccess: () => {
            queryClient.invalidateQueries(['sellers']);
            setSellerToDelete(null);
            toast.success('Vendedor eliminado');
        }
    });

    const handleEdit = (seller) => {
        setSelectedSeller(seller);
        setIsModalOpen(true);
    };

    const confirmDelete = () => {
        if (sellerToDelete) {
            deleteMutation.mutate(sellerToDelete.id);
        }
    };

    return (
        <div className="space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-slate-900 tracking-tight">Catálogo de Vendedores</h2>
                    <p className="text-slate-500 text-[11px] font-medium">Gestiona el personal de ventas y sus accesos al POS</p>
                </div>
                <button
                    onClick={() => { setSelectedSeller(null); setIsModalOpen(true); }}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
                >
                    <UserPlus size={20}/>
                    <span>Nuevo Vendedor</span>
                </button>
            </div>

            <div className="relative max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input 
                    type="text" 
                    placeholder="Buscar..." 
                    className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all outline-none font-medium shadow-sm"
                    value={search}
                    onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                />
            </div>

            <Table 
                headers={['Vendedor', 'Sucursal', 'Estado', 'Acciones']}
                data={data?.data || []}
                isLoading={isLoading}
                renderRow={(seller) => (
                    <tr key={seller.id} className="hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-0">
                        <td className="px-3 py-1">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 font-bold text-[10px] uppercase">
                                    {seller.nombre.charAt(0)}
                                </div>
                                <div className="flex flex-col">
                                    <span className="text-xs font-bold text-slate-900">{seller.nombre}</span>
                                    <span className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">PIN: ****</span>
                                </div>
                            </div>
                        </td>
                        <td className="px-3 py-1">
                            <span className="text-xs font-medium text-slate-700">{seller.branch_name || 'Sin sucursal'}</span>
                        </td>
                        <td className="px-3 py-1">
                            <button
                                onClick={() => toggleStatusMutation.mutate({ id: seller.id, status: seller.status })}
                                className={`group flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase transition-all border ${
                                    seller.status === 'activo' 
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-100 hover:bg-emerald-100' 
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                            >
                                <div className={`w-1.5 h-1.5 rounded-full ${seller.status === 'activo' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></div>
                                {seller.status}
                                <Power size={10} className="opacity-0 group-hover:opacity-100 transition-opacity ml-0.5" />
                            </button>
                        </td>
                        <td className="px-3 py-1">
                            <div className="flex items-center gap-1 justify-end">
                                <button onClick={() => handleEdit(seller)} className="p-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-all" title="Editar"><Edit size={15}/></button>
                                <button onClick={() => setSellerToDelete(seller)} className="p-1 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all" title="Eliminar"><Trash2 size={15}/></button>
                            </div>
                        </td>
                    </tr>
                )}
            />

            {data?.pagination && (
                <Pagination 
                    currentPage={page}
                    totalPages={data.pagination.totalPages}
                    onPageChange={setPage}
                    totalItems={data.pagination.total}
                    limit={limit}
                    onLimitChange={(l) => { setLimit(l); setPage(1); }}
                />
            )}

            {/* Modal de Creación/Edición */}
            <SellerFormModal
                isOpen={isModalOpen}
                onClose={() => { setIsModalOpen(false); setSelectedSeller(null); }}
                selectedSeller={selectedSeller}
                branches={branches}
                onSubmit={(payload) => mutation.mutate(payload)}
                isPending={mutation.isPending}
            />

            {/* Modal de Confirmación de Eliminación */}
            <Modal isOpen={!!sellerToDelete} onClose={() => setSellerToDelete(null)} title="Confirmar Eliminación">
                <div className="space-y-4">
                    <div className="bg-rose-50 p-4 rounded-xl border border-rose-100 flex gap-3 text-rose-700">
                        <Trash2 size={24} className="shrink-0" />
                        <div>
                            <p className="font-bold">¿Estás seguro?</p>
                            <p className="text-sm opacity-90 font-spanish">Estás a punto de eliminar al vendedor <strong>{sellerToDelete?.nombre}</strong>. Esta acción no se puede deshacer.</p>
                        </div>
                    </div>
                    <div className="flex gap-3">
                        <button onClick={() => setSellerToDelete(null)} className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 py-3 rounded-xl font-bold transition-all">Cancelar</button>
                        <button 
                            onClick={confirmDelete} 
                            disabled={deleteMutation.isPending}
                            className="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-3 rounded-xl font-bold transition-all shadow-lg shadow-rose-600/20 disabled:opacity-50"
                        >
                            {deleteMutation.isPending ? 'Eliminando...' : 'Eliminar Vendedor'}
                        </button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

export default Sellers;
