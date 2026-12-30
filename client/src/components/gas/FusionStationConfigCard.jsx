import { Server, CheckCircle2, AlertCircle, Loader2, Save, Eye, EyeOff, Radio, Gauge } from 'lucide-react';

const labelCls = "block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1";
const fieldCls = "w-full border border-slate-300 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white";

export default function FusionStationConfigCard({
    station,
    form = {},
    result,
    isTesting,
    isSaving,
    showPass,
    onToggleShowPass,
    onAutofill,
    onFieldChange,
    onOpenAgent,
    onTest,
    onSave
}) {
    const monitorMode = form.fusion_monitor_mode || 'web_api';

    return (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden transition-all hover:border-slate-300">
            <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 text-[11px] font-black font-mono">
                        {station.codigo || 'S/C'}
                    </span>
                    <h3 className="text-sm font-bold text-slate-800">{station.nombre}</h3>
                    <button
                        type="button"
                        onClick={() => onAutofill(station.branch_id)}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-lg transition-colors"
                        title="Llenar con 10.19.4.15 / MANAGER / MANAGER"
                    >
                        Sugerir 10.19.4.15
                    </button>
                </div>
                <span className="text-[10px] font-bold uppercase text-slate-400">
                    ID Sucursal: #{station.branch_id}
                </span>
            </div>

            <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label className={labelCls}>Dirección IP / Host</label>
                        <input
                            type="text"
                            placeholder="Ej: 10.19.4.15"
                            value={form.fusion_host || ''}
                            onChange={(e) => onFieldChange(station.branch_id, 'fusion_host', e.target.value)}
                            className={fieldCls}
                        />
                        <span className="text-[10px] text-slate-400 mt-1 block">
                            IP de la consola (o URL https://IP)
                        </span>
                    </div>

                    <div>
                        <label className={labelCls}>Usuario Fusion</label>
                        <input
                            type="text"
                            placeholder="Opcional (ej: manager o en blanco)"
                            value={form.fusion_user || ''}
                            onChange={(e) => onFieldChange(station.branch_id, 'fusion_user', e.target.value)}
                            className={fieldCls}
                        />
                        <span className="text-[10px] text-slate-400 mt-1 block">
                            Opcional: puede dejarse en blanco
                        </span>
                    </div>

                    <div>
                        <label className={labelCls}>Contraseña</label>
                        <div className="relative">
                            <input
                                type={showPass ? 'text' : 'password'}
                                placeholder="Dejar en blanco si no tiene"
                                value={form.fusion_password !== undefined ? form.fusion_password : ''}
                                onChange={(e) => onFieldChange(station.branch_id, 'fusion_password', e.target.value)}
                                className={`${fieldCls} pr-10`}
                            />
                            <button
                                type="button"
                                onClick={() => onToggleShowPass(station.branch_id)}
                                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                                title={showPass ? 'Ocultar' : 'Mostrar'}
                            >
                                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                        <span className="text-[10px] text-slate-400 mt-1 block">
                            {station.has_password ? 'Contraseña configurada (borre para dejar en blanco)' : 'Sin contraseña (en blanco)'}
                        </span>
                    </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <Gauge size={15} className="text-indigo-600" />
                        Modo de Monitor de Pista (Opción A / Opción B)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="md:col-span-1">
                            <label className={labelCls}>Proveedor Activo</label>
                            <select
                                value={monitorMode}
                                onChange={(e) => onFieldChange(station.branch_id, 'fusion_monitor_mode', e.target.value)}
                                className={fieldCls}
                            >
                                <option value="web_api">Opción A — API Web FusionJS (Activo)</option>
                                <option value="mrs_tcp">Opción B — Tiempo Real TCP/MRS (Compatible / Futuro)</option>
                            </select>
                        </div>

                        {monitorMode === 'web_api' ? (
                            <div className="md:col-span-2">
                                <label className={labelCls}>Endpoint Live Console (opcional)</label>
                                <input
                                    type="text"
                                    placeholder="Ej: /fusion/console/pumps (dejar vacío para usar transacciones)"
                                    value={form.fusion_live_endpoint || ''}
                                    onChange={(e) => onFieldChange(station.branch_id, 'fusion_live_endpoint', e.target.value)}
                                    className={fieldCls}
                                />
                                <span className="text-[10px] text-slate-400 mt-1 block">
                                    Si en el futuro se identifica un endpoint REST live en FusionJS, ingréselo aquí para enriquecer estados en vivo.
                                </span>
                            </div>
                        ) : (
                            <>
                                <div>
                                    <label className={labelCls}>Host MRS (opcional)</label>
                                    <input
                                        type="text"
                                        placeholder="Usa la misma IP de Fusion"
                                        value={form.fusion_mrs_host || ''}
                                        onChange={(e) => onFieldChange(station.branch_id, 'fusion_mrs_host', e.target.value)}
                                        className={fieldCls}
                                    />
                                </div>
                                <div>
                                    <label className={labelCls}>Puerto TCP MRS</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="65535"
                                        placeholder="3011"
                                        value={form.fusion_mrs_port ?? 3011}
                                        onChange={(e) => onFieldChange(station.branch_id, 'fusion_mrs_port', e.target.value)}
                                        className={fieldCls}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {result && (
                    <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${result.success ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
                        {result.success ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0" /> : <AlertCircle size={16} className="text-rose-600 shrink-0" />}
                        <span className="font-medium">{result.message}</span>
                    </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
                    <button
                        type="button"
                        onClick={() => onOpenAgent(station)}
                        className="px-3.5 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-xs"
                        title="Ver estado del conector local y descargar archivos de instalación"
                    >
                        <Radio size={14} className="text-indigo-600" />
                        Conector Local (Puente LAN)
                    </button>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => onTest(station.branch_id)}
                            disabled={isTesting || !form.fusion_host}
                            className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all disabled:opacity-50 flex items-center gap-1.5"
                        >
                            {isTesting ? <Loader2 size={14} className="animate-spin text-indigo-600" /> : <Server size={14} />}
                            {isTesting ? 'Probando...' : 'Probar Conexión'}
                        </button>
                        <button
                            type="button"
                            onClick={() => onSave(station.branch_id)}
                            disabled={isSaving}
                            className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-md shadow-indigo-100"
                        >
                            {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            {isSaving ? 'Guardando...' : 'Guardar Parámetros'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
