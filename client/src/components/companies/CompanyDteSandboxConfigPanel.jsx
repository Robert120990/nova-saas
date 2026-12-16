import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import {
    ShieldCheck,
    KeyRound,
    FileKey2,
    ChevronDown,
    ChevronUp,
    Upload,
    Trash2,
    Eye,
    EyeOff,
    Save,
    CheckCircle2,
    AlertTriangle
} from 'lucide-react';

export default function CompanyDteSandboxConfigPanel({
    companyId,
    sandboxConfig,
    isProdEnv = false,
    isRunning = false,
    onSaved
}) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [useProdApiPassword, setUseProdApiPassword] = useState(true);
    const [apiPasswordTest, setApiPasswordTest] = useState('');
    const [useProdCertPassword, setUseProdCertPassword] = useState(true);
    const [certPasswordTest, setCertPasswordTest] = useState('');
    const [useProdCrt, setUseProdCrt] = useState(false);
    const [crtFile, setCrtFile] = useState(null);
    const [removeCrtTest, setRemoveCrtTest] = useState(false);
    const [showApiPwd, setShowApiPwd] = useState(false);
    const [showCertPwd, setShowCertPwd] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const fileInputRef = useRef(null);
    const autoExpandedRef = useRef(false);

    useEffect(() => {
        if (!sandboxConfig) return;
        setUseProdApiPassword(Boolean(sandboxConfig.useProdApiPassword));
        setUseProdCertPassword(Boolean(sandboxConfig.useProdCertPassword));
        setUseProdCrt(Boolean(sandboxConfig.useProdCrt));
        setApiPasswordTest('');
        setCertPasswordTest('');
        setCrtFile(null);
        setRemoveCrtTest(false);
        if (fileInputRef.current) fileInputRef.current.value = '';

        // Expandir automáticamente una vez si falta alguna credencial personalizada o CRT en empresa de Producción
        const missingCustomApi = !sandboxConfig.useProdApiPassword && !sandboxConfig.hasApiPasswordTest;
        const missingCustomCert = !sandboxConfig.useProdCertPassword && !sandboxConfig.hasCertPasswordTest;
        const missingSandboxCrt = isProdEnv && !sandboxConfig.useProdCrt && !sandboxConfig.hasCrtTest;
        if (!autoExpandedRef.current && (missingCustomApi || missingCustomCert || missingSandboxCrt)) {
            setIsExpanded(true);
            autoExpandedRef.current = true;
        }
    }, [sandboxConfig, isProdEnv]);

    useEffect(() => {
        autoExpandedRef.current = false;
    }, [companyId]);

    if (!sandboxConfig) return null;

    const apiReady = useProdApiPassword ? sandboxConfig.hasProdApiPassword : (sandboxConfig.hasApiPasswordTest || apiPasswordTest.trim().length > 0);
    const certPwdReady = useProdCertPassword ? sandboxConfig.hasProdCertPassword : (sandboxConfig.hasCertPasswordTest || certPasswordTest.trim().length > 0);
    const effectiveHasCrtTest = Boolean((sandboxConfig.hasCrtTest && !removeCrtTest) || crtFile);

    const handleFileChange = (e) => {
        const selected = e.target.files?.[0];
        if (!selected) return;
        setCrtFile(selected);
        setRemoveCrtTest(false);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!companyId || isSaving) return;

        if (!useProdApiPassword && !sandboxConfig.hasApiPasswordTest && !apiPasswordTest.trim()) {
            toast.error('Ingresa la Clave API de Pruebas (00) o marca reutilizar la de Producción.');
            return;
        }
        if (!useProdCertPassword && !sandboxConfig.hasCertPasswordTest && !certPasswordTest.trim()) {
            toast.error('Ingresa la Clave de Certificado de Pruebas (00) o marca reutilizar la de Producción.');
            return;
        }

        setIsSaving(true);
        try {
            const formData = new FormData();
            formData.append('sandbox_use_prod_api_password', useProdApiPassword ? '1' : '0');
            formData.append('sandbox_use_prod_cert_password', useProdCertPassword ? '1' : '0');
            formData.append('sandbox_use_prod_crt', useProdCrt ? '1' : '0');

            if (!useProdApiPassword && apiPasswordTest.trim()) {
                formData.append('api_password_test', apiPasswordTest.trim());
            }
            if (!useProdCertPassword && certPasswordTest.trim()) {
                formData.append('certificate_password_test', certPasswordTest.trim());
            }
            if (!useProdCrt && crtFile) {
                formData.append('certificate_crt_test', crtFile);
            } else if (removeCrtTest) {
                formData.append('remove_crt_test', '1');
            }

            await axios.put(`/api/companies/${companyId}/dte-tests/sandbox-config`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            toast.success('Credenciales de Pruebas (Sandbox 00) guardadas');
            setApiPasswordTest('');
            setCertPasswordTest('');
            setCrtFile(null);
            setRemoveCrtTest(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
            if (onSaved) await onSaved();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Error al guardar credenciales Sandbox');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="mb-4 rounded-xl border border-indigo-200/80 bg-indigo-50/40 overflow-hidden">
            {/* Collapsible Header */}
            <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                className="w-full px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-indigo-50/80 transition-colors"
            >
                <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-900">
                        <ShieldCheck size={15} className="text-indigo-600 shrink-0" />
                        Credenciales de Pruebas (Sandbox 00)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            apiReady
                                ? 'bg-white text-indigo-700 border-indigo-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                            API: {useProdApiPassword ? 'Producción' : (sandboxConfig.hasApiPasswordTest ? 'Pruebas ✓' : 'Pendiente')}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            certPwdReady
                                ? 'bg-white text-indigo-700 border-indigo-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                            Clave CRT: {useProdCertPassword ? 'Producción' : (sandboxConfig.hasCertPasswordTest ? 'Pruebas ✓' : 'Pendiente')}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            useProdCrt
                                ? 'bg-white text-indigo-700 border-indigo-200'
                                : effectiveHasCrtTest
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                            CRT: {useProdCrt ? 'Producción' : (effectiveHasCrtTest ? 'Archivo Pruebas ✓' : 'Firmador :8114')}
                        </span>
                    </div>
                </div>

                <span className="flex items-center gap-1 text-[11px] font-bold text-indigo-600 shrink-0">
                    {isExpanded ? 'Ocultar' : 'Configurar'}
                    {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </span>
            </button>

            {/* Expanded Form */}
            {isExpanded && (
                <form onSubmit={handleSave} className="px-4 pb-4 pt-2 border-t border-indigo-200/70 bg-white space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* 1. API Password */}
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                                    <KeyRound size={12} className="text-indigo-500 shrink-0" />
                                    Clave API Hacienda
                                </span>
                                {apiReady ? (
                                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                                ) : (
                                    <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                                )}
                            </div>

                            <label className="flex items-start gap-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={useProdApiPassword}
                                    onChange={(e) => setUseProdApiPassword(e.target.checked)}
                                    disabled={isRunning || isSaving}
                                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-xs font-medium text-slate-700 leading-snug">
                                    Usar la misma clave API de Producción
                                </span>
                            </label>

                            {!useProdApiPassword && (
                                <div className="space-y-1 pt-1">
                                    <div className="relative">
                                        <input
                                            type={showApiPwd ? 'text' : 'password'}
                                            value={apiPasswordTest}
                                            onChange={(e) => setApiPasswordTest(e.target.value)}
                                            disabled={isRunning || isSaving}
                                            placeholder={sandboxConfig.hasApiPasswordTest ? '•••••••• (guardada, escribir para cambiar)' : 'Clave API de Pruebas (00)'}
                                            className="w-full pr-8 pl-2.5 py-1.5 text-[13px] font-medium bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowApiPwd(v => !v)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            tabIndex={-1}
                                        >
                                            {showApiPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                    <p className="text-[10px] text-slate-500">
                                        {sandboxConfig.hasApiPasswordTest
                                            ? 'Ya hay una clave API de pruebas guardada.'
                                            : 'Ingresa la clave API asignada para el ambiente de Pruebas.'}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* 2. Certificate Password */}
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                                    <KeyRound size={12} className="text-indigo-500 shrink-0" />
                                    Clave Certificado
                                </span>
                                {certPwdReady ? (
                                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                                ) : (
                                    <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                                )}
                            </div>

                            <label className="flex items-start gap-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={useProdCertPassword}
                                    onChange={(e) => setUseProdCertPassword(e.target.checked)}
                                    disabled={isRunning || isSaving}
                                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-xs font-medium text-slate-700 leading-snug">
                                    Usar la misma clave de Certificado de Producción
                                </span>
                            </label>

                            {!useProdCertPassword && (
                                <div className="space-y-1 pt-1">
                                    <div className="relative">
                                        <input
                                            type={showCertPwd ? 'text' : 'password'}
                                            value={certPasswordTest}
                                            onChange={(e) => setCertPasswordTest(e.target.value)}
                                            disabled={isRunning || isSaving}
                                            placeholder={sandboxConfig.hasCertPasswordTest ? '•••••••• (guardada, escribir para cambiar)' : 'Clave de Certificado de Pruebas'}
                                            className="w-full pr-8 pl-2.5 py-1.5 text-[13px] font-medium bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowCertPwd(v => !v)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            tabIndex={-1}
                                        >
                                            {showCertPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                    <p className="text-[10px] text-slate-500">
                                        {sandboxConfig.hasCertPasswordTest
                                            ? 'Ya hay una clave de certificado de pruebas guardada.'
                                            : 'Ingresa la contraseña del certificado .CRT de Pruebas.'}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* 3. Sandbox CRT File */}
                        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                                    <FileKey2 size={12} className="text-indigo-500 shrink-0" />
                                    Certificado .CRT Pruebas
                                </span>
                                {useProdCrt || effectiveHasCrtTest ? (
                                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                                ) : (
                                    <AlertTriangle size={14} className="text-slate-400 shrink-0" />
                                )}
                            </div>

                            <label className="flex items-start gap-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={useProdCrt}
                                    onChange={(e) => setUseProdCrt(e.target.checked)}
                                    disabled={isRunning || isSaving}
                                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="text-xs font-medium text-slate-700 leading-snug">
                                    Usar el mismo archivo .CRT de Producción
                                </span>
                            </label>

                            {!useProdCrt && (
                                <div className="space-y-1.5 pt-1">
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".crt,.xml,.pem"
                                        onChange={handleFileChange}
                                        disabled={isRunning || isSaving}
                                        className="hidden"
                                    />

                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            disabled={isRunning || isSaving}
                                            className="flex-1 px-2.5 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                                        >
                                            <Upload size={13} />
                                            <span>{effectiveHasCrtTest ? 'Cambiar .CRT Pruebas' : 'Subir .CRT de Pruebas'}</span>
                                        </button>

                                        {(sandboxConfig.hasCrtTest && !removeCrtTest) && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRemoveCrtTest(true);
                                                    setCrtFile(null);
                                                    if (fileInputRef.current) fileInputRef.current.value = '';
                                                }}
                                                disabled={isRunning || isSaving}
                                                title="Eliminar .CRT de pruebas"
                                                className="p-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        )}
                                    </div>

                                    {crtFile ? (
                                        <div className="text-[10px] font-mono text-indigo-700 bg-indigo-50 px-2 py-1 rounded border border-indigo-200 truncate">
                                            Nuevo: {crtFile.name}
                                        </div>
                                    ) : sandboxConfig.hasCrtTest && !removeCrtTest ? (
                                        <div className="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-1 rounded border border-emerald-200 truncate">
                                            Cargado: {sandboxConfig.crtTestFilename} (firma nativa)
                                        </div>
                                    ) : (
                                        <p className="text-[10px] text-slate-500 leading-tight">
                                            Sin .CRT local de pruebas: usará el firmador externo de Pruebas (:8114) sin tocar el de Producción.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Footer Action */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <span className="text-[11px] text-slate-500">
                            Estos ajustes aplican <strong>solo al simulador Sandbox (00)</strong> y nunca alteran la configuración ni el certificado de Producción.
                        </span>
                        <button
                            type="submit"
                            disabled={isRunning || isSaving}
                            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-95 disabled:opacity-50 shrink-0"
                        >
                            <Save size={13} />
                            <span>{isSaving ? 'Guardando...' : 'Guardar Credenciales Sandbox'}</span>
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}
