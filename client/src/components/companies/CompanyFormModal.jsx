import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Lock, Unlock, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../ui/Modal';
import SearchableSelect from '../ui/SearchableSelect';
import Money, { MoneyInput } from '../ui/Money';
import { unwrapList } from '../../utils/apiUtils';
import { DEFAULT_FE_ID_LIMIT, resolveFeIdLimit } from '../../utils/dteFeLimit';

const formatNIT = (value = '') => {
    const digits = String(value).replace(/\D/g, '');
    let formatted = '';
    if (digits.length > 0) formatted += digits.substring(0, 4);
    if (digits.length > 4) formatted += '-' + digits.substring(4, 10);
    if (digits.length > 10) formatted += '-' + digits.substring(10, 13);
    if (digits.length > 13) formatted += '-' + digits.substring(13, 14);
    return formatted;
};

const buildInitialFormState = (company) => ({
    nit: company?.nit || '',
    nrc: company?.nrc || '',
    razon_social: company?.razon_social || '',
    nombre_comercial: company?.nombre_comercial || '',
    codigo_actividad: company?.codigo_actividad || '',
    departamento: company?.departamento || '',
    municipio: company?.municipio || '',
    distrito: company?.distrito || '',
    direccion: company?.direccion || '',
    tipo_persona: company?.tipo_persona || '',
    tipo_contribuyente: company?.tipo_contribuyente || '',
    dte_active: company ? company.dte_active === 1 : false,
    dte_fe_id_limit: String(company ? resolveFeIdLimit(company) : DEFAULT_FE_ID_LIMIT),
    ambiente: company?.ambiente || '',
    api_user: company?.api_user || '',
    certificate_password: '',
    api_password: '',
    clave_privada: ''
});

const getLogoSrc = (url) => {
    if (!url) return '';
    return url.startsWith('http') || url.startsWith('blob:') || url.startsWith('/') ? url : `/${url}`;
};

const CompanyFormModal = ({
    isOpen,
    onClose,
    selectedCompany,
    departments = [],
    activities = [],
    personTypes = [],
    environments = [],
    onSubmit,
    isPending
}) => {
    const [activeTab, setActiveTab] = useState('general');
    const [formState, setFormState] = useState(() => buildInitialFormState(null));
    const [logoFile, setLogoFile] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [removeLogo, setRemoveLogo] = useState(false);
    const [certificateFile, setCertificateFile] = useState(null);
    const [certificateCrtFile, setCertificateCrtFile] = useState(null);
    const [unlockDteCredentials, setUnlockDteCredentials] = useState(false);
    const [showCertPwd, setShowCertPwd] = useState(false);
    const [showApiPwd, setShowApiPwd] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        setActiveTab('general');
        setFormState(buildInitialFormState(selectedCompany));
        setLogoFile(null);
        setPreviewUrl(null);
        setRemoveLogo(false);
        setCertificateFile(null);
        setCertificateCrtFile(null);
        setUnlockDteCredentials(!selectedCompany);
        setShowCertPwd(false);
        setShowApiPwd(false);
    }, [isOpen, selectedCompany]);

    const { data: municipalities = [] } = useQuery({
        queryKey: ['catalogs', 'municipalities', formState.departamento],
        queryFn: async () => unwrapList(await axios.get(`/api/catalogs/municipalities?dep_code=${formState.departamento}`)),
        enabled: isOpen && !!formState.departamento
    });

    const { data: distritos = [] } = useQuery({
        queryKey: ['catalogs', 'distritos', formState.departamento],
        queryFn: async () => unwrapList(await axios.get(`/api/catalogs/districts?dep_code=${formState.departamento}`)),
        enabled: isOpen && !!formState.departamento
    });

    const setField = (field, value) => {
        setFormState((prev) => ({ ...prev, [field]: value }));
    };

    const handleCancelUnlock = () => {
        setUnlockDteCredentials(false);
        setShowCertPwd(false);
        setShowApiPwd(false);
        setFormState((prev) => ({
            ...prev,
            certificate_password: '',
            api_password: '',
            clave_privada: ''
        }));
    };

    const handleSubmit = (e) => {
        e.preventDefault();

        const nitRegex = /^\d{4}-\d{6}-\d{3}-\d{1}$/;
        if (!nitRegex.test(String(formState.nit || '').trim())) {
            setActiveTab('general');
            toast.error('Formato de NIT inválido (0000-000000-000-0)');
            return;
        }
        if (!formState.ambiente) {
            setActiveTab('dte');
            toast.error('Debe seleccionar el ambiente de facturación en Configuración DTE');
            return;
        }

        const rawLimit = String(formState.dte_fe_id_limit ?? '').trim();
        const parsedLimit = rawLimit === '' ? DEFAULT_FE_ID_LIMIT : Number(rawLimit);
        if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
            setActiveTab('dte');
            toast.error('El límite para exigir identificación en Factura (01) debe ser un monto válido mayor o igual a 0');
            return;
        }

        const formData = new FormData();
        const generalAndDteFields = [
            'nit',
            'nrc',
            'razon_social',
            'nombre_comercial',
            'codigo_actividad',
            'departamento',
            'municipio',
            'distrito',
            'direccion',
            'tipo_persona',
            'tipo_contribuyente',
            'ambiente',
            'api_user'
        ];

        for (const key of generalAndDteFields) {
            formData.append(key, formState[key] ?? '');
        }
        formData.append('dte_active', formState.dte_active ? '1' : '0');
        formData.append('dte_fe_id_limit', parsedLimit.toFixed(2));

        if (logoFile) formData.append('logo', logoFile);
        if (removeLogo && !logoFile) formData.append('remove_logo', '1');
        if (certificateFile) formData.append('certificate', certificateFile);
        if (certificateCrtFile) formData.append('certificate_crt', certificateCrtFile);

        if (selectedCompany && !unlockDteCredentials) {
            formData.append('dte_credentials_locked', '1');
        } else {
            if (formState.certificate_password.trim()) {
                formData.append('certificate_password', formState.certificate_password.trim());
            }
            if (formState.api_password.trim()) {
                formData.append('api_password', formState.api_password.trim());
            }
            if (formState.clave_privada.trim()) {
                formData.append('clave_privada', formState.clave_privada.trim());
            }
        }

        onSubmit?.(formData);
    };

    const fieldCls = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-all text-sm';
    const labelCls = 'block text-xs font-semibold text-slate-500 mb-1';
    const safeDepts = Array.isArray(departments) ? departments : [];
    const safeActivities = Array.isArray(activities) ? activities : [];
    const safeTypes = Array.isArray(personTypes) ? personTypes : [];
    const safeEnvs = Array.isArray(environments) ? environments : [];

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={selectedCompany ? 'Editar Empresa' : 'Nueva Empresa'}
            maxWidth="max-w-lg"
        >
            <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
                <div className="flex border-b border-slate-100 mb-4 bg-slate-50/50 p-1 rounded-lg">
                    <button
                        type="button"
                        onClick={() => setActiveTab('general')}
                        className={`flex-1 px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-all rounded-md ${activeTab === 'general' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                        Información General
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('dte')}
                        className={`flex-1 px-4 py-2 text-[10px] font-black uppercase tracking-widest transition-all rounded-md ${activeTab === 'dte' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                        Configuración DTE
                    </button>
                </div>

                {activeTab === 'general' ? (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className={labelCls}>NIT</label>
                                <input
                                    name="nit"
                                    value={formState.nit}
                                    onChange={(e) => setField('nit', formatNIT(e.target.value))}
                                    required
                                    placeholder="0000-000000-000-0"
                                    className={fieldCls}
                                    maxLength={17}
                                />
                            </div>
                            <div>
                                <label className={labelCls}>NRC</label>
                                <input
                                    name="nrc"
                                    value={formState.nrc}
                                    onChange={(e) => setField('nrc', e.target.value)}
                                    required
                                    placeholder="000000-0"
                                    className={fieldCls}
                                />
                            </div>
                        </div>

                        <div>
                            <label className={labelCls}>Razón Social</label>
                            <input
                                name="razon_social"
                                value={formState.razon_social}
                                onChange={(e) => setField('razon_social', e.target.value)}
                                required
                                className={fieldCls}
                            />
                        </div>

                        <div>
                            <label className={labelCls}>Nombre Comercial</label>
                            <input
                                name="nombre_comercial"
                                value={formState.nombre_comercial}
                                onChange={(e) => setField('nombre_comercial', e.target.value)}
                                className={fieldCls}
                            />
                        </div>

                        <div>
                            <label className={labelCls}>Actividad Económica</label>
                            <SearchableSelect
                                name="codigo_actividad"
                                options={safeActivities}
                                value={formState.codigo_actividad}
                                onChange={(e) => setField('codigo_actividad', e.target.value)}
                                placeholder="Seleccionar actividad"
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className={labelCls}>Departamento</label>
                                <select
                                    name="departamento"
                                    className={fieldCls}
                                    value={formState.departamento}
                                    onChange={(e) => {
                                        setFormState((prev) => ({
                                            ...prev,
                                            departamento: e.target.value,
                                            municipio: '',
                                            distrito: ''
                                        }));
                                    }}
                                    required
                                >
                                    <option value="">Seleccionar</option>
                                    {safeDepts.map((d) => <option key={d.code} value={d.code}>{d.description}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className={labelCls}>Municipio</label>
                                <select
                                    name="municipio"
                                    value={formState.municipio}
                                    onChange={(e) => setField('municipio', e.target.value)}
                                    className={fieldCls}
                                    required
                                >
                                    <option value="">Seleccionar</option>
                                    {municipalities.map((m) => <option key={m.code} value={m.code}>{m.description}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className={labelCls}>Distrito</label>
                                <select
                                    name="distrito"
                                    value={formState.distrito}
                                    onChange={(e) => setField('distrito', e.target.value)}
                                    className={fieldCls}
                                    required
                                >
                                    <option value="">Seleccionar</option>
                                    {distritos.map((d) => <option key={d.code} value={d.code}>{d.description}</option>)}
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className={labelCls}>Dirección</label>
                            <textarea
                                name="direccion"
                                value={formState.direccion}
                                onChange={(e) => setField('direccion', e.target.value)}
                                className={`${fieldCls} h-16 resize-none`}
                            />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className={labelCls}>Tipo de Persona</label>
                                <select
                                    name="tipo_persona"
                                    value={formState.tipo_persona}
                                    onChange={(e) => setField('tipo_persona', e.target.value)}
                                    className={fieldCls}
                                    required
                                >
                                    <option value="">Seleccionar</option>
                                    {safeTypes.map((t) => <option key={t.code} value={t.code}>{t.description}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className={labelCls}>Tipo de Contribuyente</label>
                                <select
                                    name="tipo_contribuyente"
                                    value={formState.tipo_contribuyente}
                                    onChange={(e) => setField('tipo_contribuyente', e.target.value)}
                                    className={fieldCls}
                                >
                                    <option value="">Seleccionar</option>
                                    <option value="Otros">Otros</option>
                                    <option value="Mediano">Mediano</option>
                                    <option value="Grande">Grande</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className={labelCls}>Logo de la Empresa</label>
                            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center p-3 bg-slate-50 border border-slate-200 border-dashed rounded-xl">
                                <div className="flex-1 w-full">
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-[10px] file:font-black file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 transition-all cursor-pointer"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) {
                                                setLogoFile(file);
                                                setPreviewUrl(URL.createObjectURL(file));
                                                setRemoveLogo(false);
                                            }
                                        }}
                                    />
                                    <p className="mt-1 text-[10px] text-slate-400">Logotipo oficial. Se recomienda fondo transparente.</p>
                                </div>
                                {(previewUrl || selectedCompany?.logo_url) && !removeLogo && (
                                    <div className="w-16 h-16 bg-white border border-slate-200 rounded-lg overflow-hidden flex-shrink-0 shadow-sm relative group">
                                        <img
                                            src={getLogoSrc(previewUrl || selectedCompany.logo_url)}
                                            alt="Vista previa"
                                            className="w-full h-full object-contain"
                                        />
                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => { setRemoveLogo(true); setPreviewUrl(null); setLogoFile(null); }}
                                                className="text-[8px] bg-red-600 text-white font-bold uppercase px-1 py-0.5 rounded pointer-events-auto hover:bg-red-700 transition-colors"
                                            >
                                                Eliminar
                                            </button>
                                        </div>
                                    </div>
                                )}
                                {removeLogo && (
                                    <div className="w-16 h-16 bg-red-50 border border-red-200 rounded-lg flex items-center justify-center flex-shrink-0">
                                        <span className="text-[8px] text-red-600 font-bold uppercase text-center leading-tight px-1">Logo<br />eliminado</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="bg-indigo-50/50 p-4 rounded-xl border border-indigo-100 flex items-center justify-between gap-3">
                            <div>
                                <h4 className="text-xs font-black text-indigo-700 uppercase tracking-widest">Facturación Electrónica</h4>
                                <p className="text-[10px] text-indigo-600/70 font-medium">Habilitar emisión de Documentos Tributarios Electrónicos</p>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                <input
                                    type="checkbox"
                                    checked={formState.dte_active}
                                    onChange={(e) => setField('dte_active', e.target.checked)}
                                    className="sr-only peer"
                                />
                                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                            </label>
                        </div>

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 border-dashed space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <h4 className="text-xs font-black text-indigo-600 uppercase tracking-widest">Límite de Identificación en Factura (01)</h4>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                    {[200, 1095, 25000].map((preset) => (
                                        <button
                                            key={preset}
                                            type="button"
                                            onClick={() => setField('dte_fe_id_limit', String(preset))}
                                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                                                Number(formState.dte_fe_id_limit) === preset
                                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                                    : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-600'
                                            }`}
                                        >
                                            <Money value={preset} digits={0} />
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                                <div>
                                    <label className={labelCls}>Monto mínimo para exigir DUI / NIT ($)</label>
                                    <MoneyInput
                                        value={formState.dte_fe_id_limit}
                                        onChange={(e) => setField('dte_fe_id_limit', e.target.value)}
                                        min="0"
                                        step="0.01"
                                        placeholder="25000.00"
                                        className={fieldCls}
                                    />
                                </div>
                                <p className="text-[11px] text-slate-500 leading-relaxed sm:pt-5">
                                    A partir de este monto (inclusive), las Facturas de Consumidor Final (<span className="font-bold text-slate-700">DTE 01</span>) exigirán identificación y dirección del cliente. Normativa vigente MH: <Money value={DEFAULT_FE_ID_LIMIT} className="font-bold text-indigo-600" />.
                                </p>
                            </div>
                        </div>

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 border-dashed space-y-3">
                            <h4 className="text-xs font-black text-indigo-600 uppercase tracking-widest">Ambiente y Usuario API</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Ambiente de Facturación</label>
                                    <select
                                        value={formState.ambiente}
                                        onChange={(e) => setField('ambiente', e.target.value)}
                                        className={fieldCls}
                                        required
                                    >
                                        <option value="">Seleccionar</option>
                                        {safeEnvs.map((env) => <option key={env.code} value={env.code}>{env.description}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={labelCls}>API User</label>
                                    <input
                                        value={formState.api_user}
                                        onChange={(e) => setField('api_user', e.target.value)}
                                        className={fieldCls}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 border-dashed space-y-3">
                            <h4 className="text-xs font-black text-indigo-600 uppercase tracking-widest">Archivos de Certificado</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className={labelCls}>Archivo .p12 / .pfx</label>
                                    <input
                                        type="file"
                                        accept=".p12,.pfx"
                                        onChange={(e) => setCertificateFile(e.target.files?.[0] || null)}
                                        className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-[10px] file:font-black file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 transition-all cursor-pointer"
                                    />
                                    {selectedCompany?.certificate_path && (
                                        <p className="mt-1 text-[9px] text-amber-600 font-medium truncate italic" title={selectedCompany.certificate_path}>
                                            Guardado: ...{selectedCompany.certificate_path.split('\\').pop().split('/').pop()}
                                        </p>
                                    )}
                                </div>
                                <div>
                                    <label className={labelCls}>Archivo CRT (.crt / .pem)</label>
                                    <input
                                        type="file"
                                        accept=".crt,.pem"
                                        onChange={(e) => setCertificateCrtFile(e.target.files?.[0] || null)}
                                        className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-[10px] file:font-black file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 transition-all cursor-pointer"
                                    />
                                    {selectedCompany?.certificate_crt_path && (
                                        <p className="mt-1 text-[9px] text-amber-600 font-medium truncate italic" title={selectedCompany.certificate_crt_path}>
                                            Guardado: ...{selectedCompany.certificate_crt_path.split('\\').pop().split('/').pop()}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {selectedCompany && !unlockDteCredentials ? (
                            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-start gap-2.5">
                                        <ShieldCheck size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                                        <div>
                                            <h4 className="text-xs font-black text-emerald-900 uppercase tracking-wide">
                                                Credenciales DTE protegidas
                                            </h4>
                                            <p className="text-[11px] text-emerald-800/80 mt-0.5">
                                                Protegidas contra cambios accidentales o autocompletado del navegador al editar otros datos.
                                            </p>
                                        </div>
                                    </div>
                                    <Lock size={15} className="text-emerald-600 shrink-0" />
                                </div>

                                <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                                    <span className={`px-2 py-0.5 rounded-full border ${selectedCompany.has_certificate_password ? 'bg-white text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                        Contraseña Certificado: {selectedCompany.has_certificate_password ? 'Configurada' : 'Sin configurar'}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full border ${selectedCompany.has_api_password ? 'bg-white text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                        API Password: {selectedCompany.has_api_password ? 'Configurada' : 'Sin configurar'}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full border ${selectedCompany.has_clave_privada ? 'bg-white text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                        Clave Privada: {selectedCompany.has_clave_privada ? 'Configurada' : 'Sin configurar'}
                                    </span>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setUnlockDteCredentials(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100/60 text-emerald-800 border border-emerald-300 text-xs font-bold transition-colors"
                                >
                                    <Unlock size={13} />
                                    <span>Modificar credenciales DTE</span>
                                </button>
                            </div>
                        ) : (
                            <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-200 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h4 className="text-xs font-black text-amber-800 uppercase tracking-widest">
                                        Credenciales Sensibles DTE
                                    </h4>
                                    {selectedCompany && (
                                        <button
                                            type="button"
                                            onClick={handleCancelUnlock}
                                            className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline"
                                        >
                                            Cancelar cambio de credenciales
                                        </button>
                                    )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className={labelCls}>Contraseña del Certificado (Clave Privada CRT / P12)</label>
                                        <div className="relative">
                                            <input
                                                type={showCertPwd ? 'text' : 'password'}
                                                autoComplete="new-password"
                                                value={formState.certificate_password}
                                                onChange={(e) => setField('certificate_password', e.target.value)}
                                                placeholder={selectedCompany?.has_certificate_password ? 'Dejar vacío para mantener' : 'Ingrese contraseña privada'}
                                                className={`${fieldCls} pr-9`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowCertPwd((v) => !v)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            >
                                                {showCertPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                                            </button>
                                        </div>
                                    </div>

                                    <div>
                                        <label className={labelCls}>API Password</label>
                                        <div className="relative">
                                            <input
                                                type={showApiPwd ? 'text' : 'password'}
                                                autoComplete="new-password"
                                                value={formState.api_password}
                                                onChange={(e) => setField('api_password', e.target.value)}
                                                placeholder={selectedCompany?.has_api_password ? 'Dejar vacío para mantener' : 'Ingrese API Password'}
                                                className={`${fieldCls} pr-9`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowApiPwd((v) => !v)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            >
                                                {showApiPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div>
                                    <label className={labelCls}>Clave Privada (.key / PEM)</label>
                                    <textarea
                                        autoComplete="off"
                                        value={formState.clave_privada}
                                        onChange={(e) => setField('clave_privada', e.target.value)}
                                        placeholder={selectedCompany?.has_clave_privada ? '--- LLAVE PRIVADA CONFIGURADA (Dejar vacío para conservar) ---' : '---BEGIN PRIVATE KEY---'}
                                        className={`${fieldCls} h-16 font-mono text-[10px] resize-none bg-slate-800 text-emerald-400 border-slate-700`}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-slate-500 font-semibold hover:text-slate-700 transition-colors text-sm"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={isPending}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-lg font-bold transition-all text-sm active:scale-95 disabled:opacity-50"
                    >
                        {isPending ? 'Guardando...' : (selectedCompany ? 'Actualizar' : 'Registrar')}
                    </button>
                </div>
            </form>
        </Modal>
    );
};

export default CompanyFormModal;
