import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import { Plus, Edit, Trash2, Barcode, Store, Monitor, ShieldCheck, Tag, Box, Search, Printer, TrendingUp } from 'lucide-react';
import Money from '../components/ui/Money';
import { toast } from 'sonner';
import { useConfirm } from '../context/ConfirmContext';
import Pagination from '../components/ui/Pagination';
import ProductLabelModal from '../components/products/ProductLabelModal';
import ProductPriceAnalysisModal from '../components/products/ProductPriceAnalysisModal';
import ProductAdditionalBarcodes from '../components/products/ProductAdditionalBarcodes';
import SearchableSelect from '../components/ui/SearchableSelect';

const Products = () => {
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isLabelModalOpen, setIsLabelModalOpen] = useState(false);
    const [isPriceAnalysisOpen, setIsPriceAnalysisOpen] = useState(false);
    const [labelProduct, setLabelProduct] = useState(null);
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [selectedBranches, setSelectedBranches] = useState([]);
    const [branchPrices, setBranchPrices] = useState({});
    const [selectedPos, setSelectedPos] = useState([]);
    const [activeTab, setActiveTab] = useState('general');
    const [mappingSearch, setMappingSearch] = useState('');
    const [selectedProviderId, setSelectedProviderId] = useState('');
    const [selectedProviderName, setSelectedProviderName] = useState('');
    const [additionalBarcodes, setAdditionalBarcodes] = useState([]);
    const [mainBarcode, setMainBarcode] = useState('');

    const [searchTerm, setSearchTerm] = useState('');
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(15);
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('');
    const [selectedStatus, setSelectedStatus] = useState('');

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const { data: response = { data: [], total: 0, totalPages: 0 }, isLoading } = useQuery({
        queryKey: ['products', debouncedSearch, page, limit, selectedCategory, selectedStatus],
        queryFn: async () => (await axios.get('/api/products', {
            params: {
                search: debouncedSearch,
                page,
                limit,
                category_id: selectedCategory || undefined,
                status: selectedStatus || undefined
            }
        })).data
    });

    const products = response.data || [];

    const { data: branches = [] } = useQuery({
        queryKey: ['branches'],
        queryFn: async () => (await axios.get('/api/branches')).data
    });

    const { data: allPos = [] } = useQuery({
        queryKey: ['pos'],
        queryFn: async () => (await axios.get('/api/pos')).data
    });

    // Solo terminales activas para asignación de disponibilidad
    const activePos = allPos.filter(p => p.status === 'activo');

    // Catalogs
    const { data: catTipoItem = [] } = useQuery({
        queryKey: ['cat_011_tipo_item'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_011_tipo_item')).data
    });

    const { data: catUnidadMedida = [] } = useQuery({
        queryKey: ['cat_014_unidad_medida'],
        queryFn: async () => (await axios.get('/api/catalogs/cat_014_unidad_medida')).data
    });

    const { data: categories = [] } = useQuery({
        queryKey: ['categories'],
        queryFn: async () => (await axios.get('/api/categories', { params: { limit: 5000 } })).data?.data || []
    });

    const loadProvidersOptions = async (search, page) => {
        const { data } = await axios.get('/api/providers', {
            params: { search: search || undefined, page, limit: 50 }
        });
        const items = data?.data || [];
        if (page === 1 && !search) {
            return {
                ...data,
                data: [{ id: '', nombre: 'Sin Proveedor Habitual', nrc: '-' }, ...items]
            };
        }
        return data;
    };

    useEffect(() => {
        if (selectedProduct) {
            setSelectedBranches(selectedProduct.branches || []);
            setBranchPrices(selectedProduct.branchPrices || {});
            setSelectedPos(selectedProduct.pos || []);
            setSelectedProviderId(selectedProduct.provider_id || '');
            setSelectedProviderName(selectedProduct.provider_name || '');
        } else {
            setSelectedBranches([]);
            setBranchPrices({});
            setSelectedPos([]);
            setSelectedProviderId('');
            setSelectedProviderName('');
        }
    }, [selectedProduct]);

    // Fetch potential base products for mapping when editing/creating
    const { data: mappingProducts = [] } = useQuery({
        queryKey: ['products-mapping', mappingSearch],
        queryFn: async () => {
            if (mappingSearch.length < 2) return []; 
            const res = await axios.get('/api/products', { 
                params: { search: mappingSearch, limit: 20 } 
            });
            return res.data.data;
        },
        enabled: mappingSearch.length >= 2,
    });

    const mutation = useMutation({
        mutationFn: (data) => {
            if (selectedProduct) return axios.put(`/api/products/${selectedProduct.id}`, data);
            return axios.post('/api/products', data);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['purchase-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            setIsModalOpen(false);
            setSelectedProduct(null);
            toast.success(selectedProduct ? 'Producto actualizado' : 'Producto creado');
        },
        onError: (error) => {
            console.error('Error al guardar producto:', error);
            const message = error.response?.data?.message || 'Error al guardar producto';
            toast.error(message);
        }
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/products/${id}`),
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: ['products'] });
            queryClient.invalidateQueries({ queryKey: ['terminal-products'] });
            queryClient.invalidateQueries({ queryKey: ['purchase-products'] });
            queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
            queryClient.invalidateQueries({ queryKey: ['kardex'] });
            toast.success(res.data.message || 'Producto procesado');
        }
    });

    const handleDeleteProduct = async (id) => {
        const ok = await confirm({
            title: '¿Eliminar producto?',
            message: 'Si el producto tiene historial de uso será desactivado. Si no tiene uso será eliminado permanentemente.',
            confirmLabel: 'Sí, continuar',
            variant: 'danger',
        });
        if (ok) deleteMutation.mutate(id);
    };

    const handleBranchPriceChange = (branchId, value) => {
        setBranchPrices(prev => ({ ...prev, [branchId]: value }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        const formData = new FormData(e.target);
        const data = Object.fromEntries(formData.entries());

        // Handle multi-select fields (checkboxes)
        data.pos = formData.getAll('pos');
        data.tributes = formData.getAll('tributes');
        data.branches = selectedBranches.map(branchId => ({
            branch_id: parseInt(branchId),
            precio_unitario: parseFloat(branchPrices[branchId]) || 0
        }));

        data.tipo_operacion = isNaN(parseInt(data.tipo_operacion)) ? 1 : parseInt(data.tipo_operacion);
        data.tipo_combustible = isNaN(parseInt(data.tipo_combustible)) ? 0 : parseInt(data.tipo_combustible);

        data.afecta_inventario = parseInt(data.afecta_inventario) === 1 ? 1 : 0;
        data.costo = isNaN(parseFloat(data.costo)) ? 0 : parseFloat(data.costo);
        data.stock_minimo = isNaN(parseFloat(data.stock_minimo)) ? 0 : parseFloat(data.stock_minimo);
        data.permitir_existencia_negativa = parseInt(data.permitir_existencia_negativa) === 1 ? 1 : 0;

        // Convert empty strings to null for foreign key fields
        if (data.category_id === '' || data.category_id === 'null') data.category_id = null;
        if (data.provider_id === '' || data.provider_id === 'null' || !data.provider_id) data.provider_id = null;
        else data.provider_id = parseInt(data.provider_id, 10);
        if (data.unidad_medida === '') data.unidad_medida = null;
        if (data.tipo_item === '') data.tipo_item = null;
        if (data.codigo_barra === '') data.codigo_barra = null;
        if (data.discount_from_id === '' || data.discount_from_id === 'null') data.discount_from_id = null;
        else data.discount_from_id = parseInt(data.discount_from_id);

        data.additional_barcodes = additionalBarcodes;

        mutation.mutate(data);
    };

    const handleEdit = (product) => {
        setSelectedProduct(product);
        setSelectedProviderId(product.provider_id || '');
        setSelectedProviderName(product.provider_name || '');
        setMainBarcode(product.codigo_barra || '');
        setAdditionalBarcodes(
            Array.isArray(product.additional_barcodes)
                ? product.additional_barcodes.map(b => ({
                    barcode: b.barcode || '',
                    description: b.description || null
                }))
                : []
        );
        setActiveTab('general');
        setIsModalOpen(true);
    };

    const toggleBranch = (id) => {
        setSelectedBranches(prev => {
            const isCurrentlySelected = prev.includes(id);
            const newBranches = isCurrentlySelected ? prev.filter(b => b !== id) : [...prev, id];
            
            if (isCurrentlySelected) {
                // Uncheck all POS belonging to this branch
                const posOfBranch = activePos.filter(p => p.branch_id === id).map(p => p.id);
                setSelectedPos(prevPos => prevPos.filter(pId => !posOfBranch.includes(pId)));
            }
            
            return newBranches;
        });
    };

    const togglePos = (id) => {
        setSelectedPos(prev => 
            prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]
        );
    };


    const fieldCls = "w-full px-3 py-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-sm";
    const labelCls = "block text-xs font-semibold text-slate-500 mb-1";

    return (
        <div className="space-y-3 text-slate-900">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold tracking-tight">Catálogo de Productos</h2>
                    <p className="text-slate-500 text-[11px] font-medium">Gestión de inventario y sección fiscal</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button 
                        onClick={() => setIsPriceAnalysisOpen(true)}
                        className="flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3.5 py-1.5 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95"
                        title="Analizar precios, costos y márgenes de rentabilidad"
                    >
                        <TrendingUp size={18} className="text-indigo-600" />
                        <span>Rentabilidad y Precios</span>
                    </button>
                    <button 
                        onClick={() => { setLabelProduct(null); setIsLabelModalOpen(true); }}
                        className="flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3.5 py-1.5 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95"
                    >
                        <Printer size={18} className="text-slate-500" />
                        <span>Imprimir Etiquetas</span>
                    </button>
                    <button 
                        onClick={() => { 
                            setSelectedProduct(null); 
                            setSelectedProviderId(''); 
                            setSelectedProviderName(''); 
                            setMainBarcode('');
                            setAdditionalBarcodes([]);
                            setActiveTab('general'); 
                            setIsModalOpen(true); 
                        }}
                        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
                    >
                        <Plus size={20}/>
                        <span>Nuevo Producto</span>
                    </button>
                </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative max-w-sm flex-1 w-full">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                    <input 
                        type="text" 
                        placeholder="Buscar..." 
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-xs font-medium shadow-sm"
                        />
                </div>
                <select
                    value={selectedCategory}
                    onChange={(e) => { setSelectedCategory(e.target.value); setPage(1); }}
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-xs font-medium shadow-sm sm:max-w-[220px]"
                >
                    <option value="">Todas las categorías</option>
                    {categories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                </select>
                <select
                    value={selectedStatus}
                    onChange={(e) => { setSelectedStatus(e.target.value); setPage(1); }}
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-400 transition-all text-xs font-medium shadow-sm sm:max-w-[170px]"
                >
                    <option value="">Todos los estados</option>
                    <option value="activo">Activos</option>
                    <option value="inactivo">Inactivos</option>
                </select>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <Table 
                    headers={['Código', 'Nombre', 'Categoría', 'Precios', 'Acciones']}
                    data={products}
                    isLoading={isLoading}
                    renderRow={(p) => (
                        <tr key={p.id} className={`${p.status === 'inactivo' ? 'bg-red-50/40 hover:bg-red-50/60' : 'hover:bg-slate-50'} transition-colors border-b border-slate-100 last:border-0`}>
                            <td className="px-3 py-1">
                                <span className="text-[10px] font-mono font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">{p.codigo}</span>
                                {p.codigo_barra && <div className="text-[9px] text-slate-400 flex items-center gap-1"><Barcode size={9}/> {p.codigo_barra}</div>}
                                {Array.isArray(p.additional_barcodes) && p.additional_barcodes.length > 0 && (
                                    <div className="mt-0.5">
                                        <span 
                                            title={p.additional_barcodes.map(b => `${b.barcode}${b.description ? ` (${b.description})` : ''}`).join('\n')}
                                            className="inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200 cursor-help"
                                        >
                                            +{p.additional_barcodes.length} alias
                                        </span>
                                    </div>
                                )}
                            </td>
                            <td className="px-3 py-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <div className="text-xs font-bold text-slate-900">{p.nombre}</div>
                                    {p.status === 'inactivo' && (
                                        <span className="text-[9px] font-extrabold uppercase tracking-wide text-red-700 bg-red-100 border border-red-200 px-1.5 py-0.5 rounded">
                                            Inactivo
                                        </span>
                                    )}
                                </div>
                                {p.provider_name && (
                                    <div className="text-[10px] text-slate-400 font-medium">Prov: {p.provider_name}</div>
                                )}
                            </td>
                            <td className="px-3 py-1">
                                {p.category_name ? (
                                    <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded-md inline-block w-fit uppercase">
                                        {p.category_name}
                                    </span>
                                ) : (
                                    <span className="text-[10px] text-slate-400 italic">Sin categoría</span>
                                )}
                            </td>
                            <td className="px-3 py-1">
                                {p.branches && p.branches.length > 0 ? (
                                    <div className="flex flex-col gap-0.5">
                                        {branches.filter(b => p.branches.includes(b.id)).map(b => (
                                            <div key={b.id} className="flex items-center gap-1 text-[10px]">
                                                <span className="text-slate-500 font-medium truncate max-w-[100px]">{b.nombre}:</span>
                                                <Money value={p.branchPrices?.[b.id] ?? 0} />
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <span className="text-[10px] text-slate-400 italic">Sin asignar</span>
                                )}
                            </td>
                            <td className="px-3 py-1 flex gap-1 items-center">
                                <button 
                                    onClick={() => { setLabelProduct(p); setIsLabelModalOpen(true); }} 
                                    title="Imprimir Etiqueta" 
                                    className="p-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <Printer size={15}/>
                                </button>
                                <button onClick={() => handleEdit(p)} title="Editar" className="p-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"><Edit size={15}/></button>
                                <button onClick={() => handleDeleteProduct(p.id)} title="Eliminar" className="p-1 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"><Trash2 size={15}/></button>
                            </td>
                        </tr>
                    )}
                    renderCard={(p) => (
                        <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <span className="text-[10px] font-mono font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded mr-1.5">{p.codigo}</span>
                                    {p.status === 'inactivo' && (
                                        <span className="text-[9px] font-extrabold uppercase tracking-wide text-red-700 bg-red-100 border border-red-200 px-1.5 py-0.5 rounded mr-1.5 align-middle">
                                            Inactivo
                                        </span>
                                    )}
                                    <h4 className="text-sm font-bold text-slate-900 inline">{p.nombre}</h4>
                                    {p.provider_name && (
                                        <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                                            Prov: {p.provider_name}
                                        </p>
                                    )}
                                    {p.codigo_barra && (
                                        <p className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                                            <Barcode size={10}/> {p.codigo_barra}
                                        </p>
                                    )}
                                    {Array.isArray(p.additional_barcodes) && p.additional_barcodes.length > 0 && (
                                        <div className="mt-0.5">
                                            <span 
                                                title={p.additional_barcodes.map(b => `${b.barcode}${b.description ? ` (${b.description})` : ''}`).join('\n')}
                                                className="inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200 cursor-help"
                                            >
                                                +{p.additional_barcodes.length} alias
                                            </span>
                                        </div>
                                    )}
                                </div>
                                {p.category_name && (
                                    <span className="text-[9px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded uppercase shrink-0">
                                        {p.category_name}
                                    </span>
                                )}
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                                <div className="text-xs">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Precios</span>
                                    {p.branches && p.branches.length > 0 ? (
                                        <div className="flex flex-wrap gap-2 text-xs">
                                            {branches.filter(b => p.branches.includes(b.id)).map(b => (
                                                <span key={b.id} className="font-semibold text-slate-800">
                                                    {b.nombre}: <Money value={p.branchPrices?.[b.id] ?? 0} />
                                                </span>
                                            ))}
                                        </div>
                                    ) : (
                                        <span className="text-[10px] text-slate-400 italic">Sin asignar</span>
                                    )}
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    <button 
                                        onClick={() => { setLabelProduct(p); setIsLabelModalOpen(true); }} 
                                        className="p-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-bold flex items-center gap-1"
                                        title="Imprimir Etiqueta"
                                    >
                                        <Printer size={14}/>
                                    </button>
                                    <button 
                                        onClick={() => handleEdit(p)} 
                                        className="px-3 py-1.5 bg-indigo-50 text-indigo-600 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-indigo-100"
                                    >
                                        <Edit size={14}/> Editar
                                    </button>
                                    <button 
                                        onClick={() => handleDeleteProduct(p.id)} 
                                        className="p-1.5 bg-red-50 text-red-600 rounded-lg hover:bg-red-100"
                                    >
                                        <Trash2 size={14}/>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                />
            </div>

            <Pagination 
                currentPage={page}
                totalPages={response.totalPages}
                totalItems={response.total}
                onPageChange={setPage}
                itemsOnPage={products.length}
                isLoading={isLoading}
                limit={limit}
                onLimitChange={(l) => { setLimit(l); setPage(1); }}
            />

            <Modal 
                isOpen={isModalOpen} 
                onClose={() => setIsModalOpen(false)} 
                title={selectedProduct ? 'Editar Producto' : 'Nuevo Producto'}
                maxWidth="max-w-2xl"
            >
                <form key={selectedProduct?.id || 'new'} onSubmit={handleSubmit} className="space-y-6 pb-4">
                    {/* Header with Product Name */}
                    {selectedProduct && (
                        <div className="space-y-2 mb-2">
                            <div className="bg-indigo-50/50 p-3 rounded-xl border border-indigo-100 flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold text-xs uppercase shrink-0">
                                    {selectedProduct.nombre.substring(0, 2)}
                                </div>
                                <div className="flex flex-col min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest">Editando Producto</span>
                                        {selectedProduct.status === 'inactivo' && (
                                            <span className="text-[9px] font-extrabold uppercase tracking-wide text-red-700 bg-red-100 border border-red-200 px-1.5 py-0.5 rounded">
                                                Inactivo
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-sm font-bold text-slate-700 leading-none truncate">{selectedProduct.nombre}</span>
                                </div>
                            </div>
                            {selectedProduct.status === 'inactivo' && (
                                <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-800">
                                    <span className="font-medium">Este producto está <strong>inactivo</strong> y no aparece en las búsquedas del POS.</span>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab('inventario')}
                                        className="px-2.5 py-1 bg-white border border-red-300 text-red-700 hover:bg-red-100 rounded-lg font-bold text-[11px] shrink-0 self-start sm:self-auto transition-colors"
                                    >
                                        Ir a Inventario para activar
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Tab Navigation */}
                    <div className="flex flex-wrap bg-slate-100 p-1 rounded-xl mb-4">
                        {[
                            { id: 'general', label: 'General', icon: <Box size={14} /> },
                            { id: 'fiscal', label: 'Fiscal', icon: <ShieldCheck size={14} /> },
                            { id: 'inventario', label: 'Inventario', icon: <Tag size={14} /> },
                            { id: 'disponibilidad', label: 'Disponibilidad', icon: <Store size={14} /> }
                        ].map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex-1 min-w-[100px] px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                                    activeTab === tab.id ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                {tab.icon}
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <div className="min-h-[400px] relative">
                        {/* General Information */}
                        <div className={`space-y-4 animate-in fade-in slide-in-from-left-2 duration-200 ${activeTab === 'general' ? '' : 'hidden'}`}>
                            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                                <Box size={16} className="text-indigo-600" />
                                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Información General</h3>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Código</label>
                                    <input name="codigo" defaultValue={selectedProduct?.codigo} required placeholder="PROD-001" className={fieldCls} />
                                </div>
                                <div>
                                    <label className={labelCls}>Código de Barras Principal</label>
                                    <input 
                                        name="codigo_barra" 
                                        defaultValue={selectedProduct?.codigo_barra} 
                                        onChange={(e) => setMainBarcode(e.target.value)}
                                        placeholder="741000..." 
                                        className={fieldCls} 
                                    />
                                </div>
                            </div>
                            <ProductAdditionalBarcodes
                                key={selectedProduct?.id || 'new'}
                                barcodes={additionalBarcodes}
                                onChange={setAdditionalBarcodes}
                                mainBarcode={mainBarcode}
                            />
                            <div>
                                <label className={labelCls}>Nombre del Producto</label>
                                <input name="nombre" defaultValue={selectedProduct?.nombre} required placeholder="Nombre descriptivo" className={fieldCls} />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Categoría</label>
                                    <select name="category_id" defaultValue={selectedProduct?.category_id || ''} className={fieldCls}>
                                        <option value="">Sin Categoría</option>
                                        {categories.map(cat => (
                                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>Proveedor Habitual</label>
                                    <SearchableSelect 
                                        name="provider_id"
                                        loadOptions={loadProvidersOptions}
                                        value={selectedProviderId}
                                        onChange={(e, opt) => {
                                            setSelectedProviderId(e.target.value);
                                            setSelectedProviderName(opt?.nombre || '');
                                        }}
                                        valueKey="id"
                                        labelKey="nombre"
                                        displayKey="nombre"
                                        placeholder="Sin Proveedor Habitual"
                                        codeKey="nrc"
                                        codeLabel="NRC"
                                        selectedLabel={selectedProviderName}
                                        isClearable={true}
                                        className="!py-2 !rounded-lg"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Unidad de Medida</label>
                                    <select name="unidad_medida" defaultValue={selectedProduct?.unidad_medida || '59'} className={fieldCls}>
                                        {catUnidadMedida.map(um => (
                                            <option key={um.code} value={um.code}>{um.description}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>Tipo de Ítem</label>
                                    <select name="tipo_item" defaultValue={selectedProduct?.tipo_item || '1'} className={fieldCls}>
                                        {catTipoItem.map(ti => (
                                            <option key={ti.code} value={ti.code}>{ti.description}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        </div>

                        {/* Fiscal Section */}
                        <div className={`space-y-4 bg-slate-50/50 p-6 rounded-2xl border border-slate-100 animate-in fade-in slide-in-from-left-2 duration-200 ${activeTab === 'fiscal' ? '' : 'hidden'}`}>
                            <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                                <ShieldCheck size={16} className="text-indigo-600" />
                                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Configuración Fiscal</h3>
                            </div>
                            <div className="grid grid-cols-1 gap-6">
                                <div>
                                    <label className={labelCls}>Tipo de Operación</label>
                                    <select name="tipo_operacion" defaultValue={selectedProduct?.tipo_operacion || 1} className={fieldCls}>
                                        <option value={1}>Gravada</option>
                                        <option value={2}>Exenta</option>
                                        <option value={3}>No Sujeta</option>
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>Tipo de Combustible</label>
                                    <select name="tipo_combustible" defaultValue={selectedProduct?.tipo_combustible || 0} className={fieldCls}>
                                        <option value={0}>Ninguno</option>
                                        <option value={1}>Regular</option>
                                        <option value={2}>Especial</option>
                                        <option value={3}>Diesel</option>
                                        <option value={4}>Ion Diesel</option>
                                        <option value={5}>Master</option>
                                    </select>
                                </div>
                            </div>
                            <div className="mt-8 p-4 bg-blue-50 rounded-xl border border-blue-100 flex gap-3 text-blue-700">
                                <ShieldCheck size={20} className="shrink-0" />
                                <p className="text-xs font-medium">Esta configuración afecta cómo se reporta el producto en los Documentos Tributarios Electrónicos (DTE).</p>
                            </div>
                        </div>

                        {/* Inventory Section */}
                        <div className={`space-y-4 bg-indigo-50/30 p-6 rounded-2xl border border-indigo-100 animate-in fade-in slide-in-from-left-2 duration-200 ${activeTab === 'inventario' ? '' : 'hidden'}`}>
                            <div className="flex items-center gap-2 border-b border-indigo-100 pb-2">
                                <Tag size={16} className="text-indigo-600" />
                                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Configuración de Inventario</h3>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Estado del Producto</label>
                                    <select name="status" defaultValue={selectedProduct?.status || 'activo'} className={fieldCls}>
                                        <option value="activo">Activo</option>
                                        <option value="inactivo">Inactivo</option>
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>¿Afecta Inventario?</label>
                                    <select name="afecta_inventario" defaultValue={selectedProduct?.afecta_inventario ?? 1} className={fieldCls}>
                                        <option value={1}>Sí</option>
                                        <option value={0}>No</option>
                                    </select>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Costo Unitario</label>
                                    <div className="relative">
                                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">$</span>
                                        <input name="costo" type="number" step="0.0001" defaultValue={selectedProduct?.costo ?? 0} className={`${fieldCls} pl-7`} />
                                    </div>
                                </div>
                                <div>
                                    <label className={labelCls}>Stock Mínimo</label>
                                    <input name="stock_minimo" type="number" step="0.01" defaultValue={selectedProduct?.stock_minimo ?? 0} className={fieldCls} />
                                </div>
                            </div>
                            <div>
                                <label className={labelCls}>¿Permitir Existencia Negativa?</label>
                                <select name="permitir_existencia_negativa" defaultValue={selectedProduct?.permitir_existencia_negativa ?? 1} className={fieldCls}>
                                    <option value={1}>Sí (Permitir vender sin stock)</option>
                                    <option value={0}>No (Control estricto)</option>
                                </select>
                            </div>
                            <div>
                                <label className={labelCls}>Vincular Inventario (Descontar de...)</label>
                                <div className="space-y-2">
                                    <input 
                                        type="text" 
                                        placeholder="Buscar producto base (código o nombre)..." 
                                        className={`${fieldCls} h-8 text-xs bg-slate-50 border-dashed`}
                                        value={mappingSearch}
                                        onChange={(e) => setMappingSearch(e.target.value)}
                                    />
                                    <select name="discount_from_id" defaultValue={selectedProduct?.discount_from_id || ''} className={fieldCls}>
                                        <option value="">No vincular (Manejo Normal)</option>
                                        
                                        {/* If we have a selected base product already, always show it */}
                                        {selectedProduct?.discount_from_id && (
                                            <option value={selectedProduct.discount_from_id}>
                                                [ACTUAL] {selectedProduct.discount_from_name || `ID ${selectedProduct.discount_from_id}`}
                                            </option>
                                        )}

                                        {/* Show search results */}
                                        {mappingProducts
                                            .filter(p => p.id !== selectedProduct?.id && p.id !== selectedProduct?.discount_from_id)
                                            .map(p => (
                                                <option key={p.id} value={p.id}>{p.codigo} - {p.nombre}</option>
                                            ))
                                        }

                                        {/* Fallback to loaded products if search is empty */}
                                        {mappingSearch === '' && products
                                            .filter(p => p.id !== selectedProduct?.id && p.id !== selectedProduct?.discount_from_id)
                                            .map(p => (
                                                <option key={p.id} value={p.id}>{p.codigo} - {p.nombre}</option>
                                            ))
                                        }
                                    </select>
                                </div>
                                <p className="text-[10px] text-indigo-500 mt-1 font-medium italic">
                                    * Escribe al menos 2 caracteres arriba para cargar resultados del servidor.
                                </p>
                            </div>
                        </div>

                        {/* Availability Section */}
                        <div className={`space-y-6 animate-in fade-in slide-in-from-left-2 duration-200 ${activeTab === 'disponibilidad' ? '' : 'hidden'}`}>
                            <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                                <Store size={16} className="text-indigo-600" />
                                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Disponibilidad en Sucursales y POS</h3>
                            </div>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-2 mb-2">
                                        <Store size={14} className="text-indigo-600"/> Sucursales Autorizadas y Precios
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {branches.map(b => (
                                            <label key={b.id} className={`flex items-center gap-2 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                                selectedBranches.includes(b.id) ? 'bg-indigo-50 border-indigo-200 text-indigo-700 shadow-sm' : 'bg-white border-slate-100 text-slate-600 hover:border-slate-200'
                                            }`}>
                                                <input type="checkbox" checked={selectedBranches.includes(b.id)} onChange={() => toggleBranch(b.id)} className="sr-only" />
                                                <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${selectedBranches.includes(b.id) ? 'bg-indigo-600 border-indigo-600' : 'bg-white border-slate-300'}`}>
                                                    {selectedBranches.includes(b.id) && <div className="w-1.5 h-1.5 bg-white rounded-full"></div>}
                                                </div>
                                                <span className="text-[11px] font-bold truncate">{b.nombre}</span>
                                                {selectedBranches.includes(b.id) && (
                                                    <div className="relative ml-auto w-24" onClick={(e) => e.stopPropagation()}>
                                                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-[10px]">$</span>
                                                        <input
                                                            type="number"
                                                            step="0.0001"
                                                            value={branchPrices[b.id] ?? ''}
                                                            onChange={(e) => handleBranchPriceChange(b.id, e.target.value)}
                                                            placeholder="0.0000"
                                                            className="w-full pl-5 pr-1.5 py-1 bg-white border border-slate-200 rounded-lg text-right text-[11px] font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all"
                                                        />
                                                    </div>
                                                )}
                                            </label>
                                        ))}
                                    </div>
                                    {selectedBranches.length > 0 && (
                                        <p className="text-[10px] text-indigo-500 mt-1 font-medium italic">
                                            {selectedBranches.length} sucursal(es) seleccionada(s). Asigna un precio a cada una.
                                        </p>
                                    )}
                                    {selectedBranches.length === 0 && (
                                        <p className="text-[10px] text-amber-600 mt-1 font-medium italic">
                                            Selecciona al menos una sucursal y asigna su precio.
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <label className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-2 mb-2">
                                        <Monitor size={14} className="text-indigo-600"/> Puntos de Venta (POS)
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {activePos.filter(p => selectedBranches.includes(p.branch_id)).map(p => (
                                            <label key={p.id} className={`flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                                selectedPos.includes(p.id) ? 'bg-blue-50 border-blue-200 text-blue-700 shadow-sm' : 'bg-white border-slate-100 text-slate-600 hover:border-slate-200'
                                            }`}>
                                                <input type="checkbox" name="pos" value={p.id} checked={selectedPos.includes(p.id)} onChange={() => togglePos(p.id)} className="sr-only" />
                                                <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${selectedPos.includes(p.id) ? 'bg-blue-600 border-blue-600' : 'bg-white border-slate-300'}`}>
                                                    {selectedPos.includes(p.id) && <div className="w-1.5 h-1.5 bg-white rounded-full"></div>}
                                                </div>
                                                <div className="flex flex-col text-xs font-bold truncate">
                                                    <span>{p.nombre}</span>
                                                    <span className="text-[10px] font-semibold text-slate-400">{p.branch_name || 'Sucursal'}</span>
                                                </div>
                                            </label>
                                        ))}
                                        {selectedBranches.length === 0 && (
                                            <div className="col-span-2 py-8 text-center border-2 border-dashed border-slate-100 rounded-2xl bg-slate-50/50">
                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Selecciona una sucursal para ver terminales</p>
                                            </div>
                                        )}
                                        {selectedBranches.length > 0 && activePos.filter(p => selectedBranches.includes(p.branch_id)).length === 0 && (
                                            <div className="col-span-2 py-8 text-center border-2 border-dashed border-slate-100 rounded-2xl bg-slate-50/50">
                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">No hay terminales configuradas en estas sucursales</p>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-3 pt-6 border-t border-slate-100">
                        <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 text-slate-500 font-bold hover:text-slate-800 transition-colors text-sm">Cancelar</button>
                        <button type="submit" className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-2.5 rounded-xl font-bold transition-all text-sm shadow-lg shadow-indigo-600/20 active:scale-95">
                            {selectedProduct ? 'Guardar Cambios' : 'Registrar Producto'}
                        </button>
                    </div>
                </form>
            </Modal>

            <ProductLabelModal
                isOpen={isLabelModalOpen}
                onClose={() => setIsLabelModalOpen(false)}
                product={labelProduct}
                products={products}
                branches={branches}
                onSelectProduct={(p) => setLabelProduct(p)}
            />

            <ProductPriceAnalysisModal
                isOpen={isPriceAnalysisOpen}
                onClose={() => setIsPriceAnalysisOpen(false)}
                defaultBranchId={branches[0]?.id}
            />
        </div>
    );
};

export default Products;
