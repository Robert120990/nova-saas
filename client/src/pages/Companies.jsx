import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import Table from '../components/ui/Table';
import { Plus, Edit, Trash2, Building2, Layers, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { useConfirm } from '../context/ConfirmContext';
import { CompanyDteTestModal, CompanyFormModal } from '../components/companies';
import Money from '../components/ui/Money';
import { unwrapList } from '../utils/apiUtils';
import { resolveFeIdLimit } from '../utils/dteFeLimit';

const Companies = () => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const confirm = useConfirm();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedCompany, setSelectedCompany] = useState(null);
    const [isTestModalOpen, setIsTestModalOpen] = useState(false);
    const [testingCompany, setTestingCompany] = useState(null);

    const { data: companies = [] } = useQuery({
        queryKey: ['companies'],
        queryFn: async () => unwrapList(await axios.get('/api/companies'))
    });

    const { data: departments = [] } = useQuery({
        queryKey: ['catalogs', 'departments'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/departments'))
    });

    const { data: activities = [] } = useQuery({
        queryKey: ['catalogs', 'actividades'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/actividades'))
    });

    const { data: personTypes = [] } = useQuery({
        queryKey: ['catalogs', 'person-types'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/cat_029_tipo_persona'))
    });

    const { data: environments = [] } = useQuery({
        queryKey: ['catalogs', 'environments'],
        queryFn: async () => unwrapList(await axios.get('/api/catalogs/cat_001_ambiente'))
    });

    const mutation = useMutation({
        mutationFn: (formData) => {
            if (selectedCompany) return axios.put(`/api/companies/${selectedCompany.id}`, formData);
            return axios.post('/api/companies', formData);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['companies'] });
            queryClient.invalidateQueries({ queryKey: ['company'] });
            setIsModalOpen(false);
            setSelectedCompany(null);
            toast.success(selectedCompany ? 'Empresa actualizada' : 'Empresa creada');
        },
        onError: (error) => {
            toast.error(error.response?.data?.message || 'Error al procesar la solicitud');
        }
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => axios.delete(`/api/companies/${id}`),
        onSuccess: () => {
            queryClient.invalidateQueries(['companies']);
            toast.success('Empresa eliminada');
        }
    });

    const handleDeleteCompany = async (id) => {
        const ok = await confirm({
            title: '¿Eliminar empresa?',
            message: 'Esta empresa y su configuración DTE serán eliminadas permanentemente. Esta acción no se puede deshacer.',
            confirmLabel: 'Sí, eliminar',
            variant: 'danger'
        });
        if (ok) deleteMutation.mutate(id);
    };

    const handleEdit = (company) => {
        setSelectedCompany(company);
        setIsModalOpen(true);
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Gestión de Empresas</h2>
                    <p className="text-slate-500 mt-1 font-medium">Administra las identidades legales en tu plataforma</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        onClick={() => navigate('/configuracion/modulos-empresa')}
                        className="flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 px-4 py-2.5 rounded-xl font-bold transition-all shadow-sm border border-slate-200 active:scale-95 text-xs"
                    >
                        <Layers size={16} className="text-indigo-600" />
                        <span>Módulos por Empresa</span>
                    </button>
                    <button
                        onClick={() => {
                            setSelectedCompany(null);
                            setIsModalOpen(true);
                        }}
                        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl font-bold transition-all shadow-lg shadow-indigo-600/20 active:scale-95 text-xs"
                    >
                        <Plus size={18} />
                        <span>Nueva Empresa</span>
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <Table
                    headers={['Empresa', 'NIT / NRC', 'Ubicación', 'Ambiente / Tipo Persona', 'Acciones']}
                    data={Array.isArray(companies) ? companies : []}
                    renderRow={(company) => (
                        <tr key={company.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-slate-100 rounded-lg flex-shrink-0 overflow-hidden border border-slate-200">
                                        {company.logo_url ? (
                                            <>
                                                <img
                                                    src={company.logo_url.startsWith('http') || company.logo_url.startsWith('/') ? company.logo_url : `/${company.logo_url}`}
                                                    alt="Logo"
                                                    className="w-full h-full object-contain"
                                                    onError={(e) => {
                                                        e.currentTarget.style.display = 'none';
                                                        if (e.currentTarget.nextElementSibling) e.currentTarget.nextElementSibling.style.display = 'flex';
                                                    }}
                                                />
                                                <div style={{ display: 'none' }} className="w-full h-full items-center justify-center text-slate-400">
                                                    <Building2 size={20} />
                                                </div>
                                            </>
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                                                <Building2 size={20} />
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <div className="text-sm font-bold text-slate-900">{company.razon_social}</div>
                                        <div className="text-xs text-slate-500 font-medium italic">{company.nombre_comercial}</div>
                                    </div>
                                </div>
                            </td>
                            <td className="px-6 py-4">
                                <div className="text-sm font-bold text-slate-900">{company.nit}</div>
                                <div className="text-[10px] font-mono text-slate-500 mt-1 bg-slate-100 px-1.5 py-0.5 rounded inline-block">{company.nrc}</div>
                            </td>
                            <td className="px-6 py-4">
                                <div className="text-xs text-slate-600 font-medium">
                                    {company.distrito_nombre || company.distrito || 'Distrito no definido'}, {company.municipio_nombre || company.municipio}, {company.departamento_nombre || company.departamento}
                                </div>
                                <div className="text-[10px] text-indigo-600 font-bold">{company.actividad_nombre}</div>
                            </td>
                            <td className="px-6 py-4 text-center">
                                <span
                                    className={`px-2 py-1 text-[10px] font-bold rounded-full uppercase border ${
                                        company.ambiente === '2'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                            : 'bg-amber-50 text-amber-700 border-amber-100'
                                    }`}
                                >
                                    {company.ambiente_nombre || company.ambiente}
                                </span>
                                <div className="text-[9px] text-indigo-600 mt-1 uppercase font-black tracking-wider">
                                    {company.tipo_persona_nombre}
                                </div>
                                {Boolean(company.dte_active) && (
                                    <div className="text-[10px] text-slate-500 mt-1 font-semibold">
                                        Límite FE (01): <Money value={resolveFeIdLimit(company)} className="font-bold text-slate-700" />
                                    </div>
                                )}
                            </td>
                            <td className="px-6 py-4 flex gap-1">
                                <button
                                    onClick={() => { setTestingCompany(company); setIsTestModalOpen(true); }}
                                    title="Pruebas de Acreditación Hacienda (DTE)"
                                    className="p-2 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                >
                                    <FlaskConical size={18} />
                                </button>
                                <button
                                    onClick={() => navigate(`/configuracion/modulos-empresa?company_id=${company.id}`)}
                                    title="Configurar módulos de esta empresa"
                                    className="p-2 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <Layers size={18} />
                                </button>
                                <button onClick={() => handleEdit(company)} className="p-2 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors">
                                    <Edit size={18} />
                                </button>
                                <button onClick={() => handleDeleteCompany(company.id)} className="p-2 text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                                    <Trash2 size={18} />
                                </button>
                            </td>
                        </tr>
                    )}
                />
            </div>

            <CompanyFormModal
                isOpen={isModalOpen}
                onClose={() => { setIsModalOpen(false); setSelectedCompany(null); }}
                selectedCompany={selectedCompany}
                departments={departments}
                activities={activities}
                personTypes={personTypes}
                environments={environments}
                onSubmit={(formData) => mutation.mutate(formData)}
                isPending={mutation.isPending}
            />

            <CompanyDteTestModal
                isOpen={isTestModalOpen}
                onClose={() => setIsTestModalOpen(false)}
                company={testingCompany}
            />
        </div>
    );
};

export default Companies;
