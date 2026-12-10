import { useState, useRef } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { AlertTriangle, MapPin, Camera, Trash2, ExternalLink, Loader2 } from 'lucide-react';
import Money, { MoneyInput } from '../../ui/Money';
import { WASTE_SUBTYPE_OPTIONS } from './constants';
import { getApiErrorMessage } from '../../../utils/apiUtils';

export default function ShrinkageDetailsSection({
    wasteSubtype,
    setWasteSubtype,
    containerLocation,
    setContainerLocation,
    unitCostPerLb,
    setUnitCostPerLb,
    referenceDoc,
    setReferenceDoc,
    evidenceUrl,
    setEvidenceUrl,
    totalLbs = 0,
    meta = {}
}) {
    const [uploading, setUploading] = useState(false);
    const fileInputRef = useRef(null);

    const containers = Array.isArray(meta.containers) ? meta.containers : [];
    const standardLocations = Array.isArray(meta.standard_locations)
        ? meta.standard_locations
        : ['Bodega Abajo', 'Bodega Arriba', 'Área de Carga / Despacho', 'Área de Pre-Quebraje', 'Recepción / Andén'];

    const estimatedLossUsd = Math.round((parseFloat(totalLbs) || 0) * (parseFloat(unitCostPerLb) || 0) * 100) / 100;

    const handleFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const formData = new FormData();
        formData.append('evidence', file);
        setUploading(true);
        try {
            const res = await axios.post('/api/egg-industrial/tarima-writeoffs/upload-evidence', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setEvidenceUrl(res.data?.url || '');
            toast.success('Evidencia adjuntada correctamente.');
        } catch (err) {
            toast.error(getApiErrorMessage(err, 'Error al subir la evidencia.'));
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    return (
        <div className="p-3.5 sm:p-4 bg-rose-50/50 border border-rose-200/80 rounded-2xl space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-rose-800">
                    <AlertTriangle size={16} className="shrink-0" />
                    <span className="text-[11px] font-black uppercase tracking-wider">
                        Clasificación de Merma de Huevo en Cáscara
                    </span>
                </div>
                {totalLbs > 0 && (
                    <div className="px-2.5 py-1 rounded-xl bg-white border border-rose-200 text-xs font-bold text-rose-800">
                        Pérdida estimada:{' '}
                        <Money value={estimatedLossUsd} className="font-black text-rose-700" />
                    </div>
                )}
            </div>

            {/* Sub-causa */}
            <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
                    Causa / Origen de la Merma *
                </label>
                <div className="flex flex-wrap gap-1.5">
                    {WASTE_SUBTYPE_OPTIONS.map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => setWasteSubtype(opt.value)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                                wasteSubtype === opt.value
                                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-rose-300 hover:text-rose-700'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Contenedor / Ubicación + Costo/Lb + Ref. Factura opcional */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                        <MapPin size={11} className="inline mr-1 -mt-0.5 text-rose-500" />
                        Contenedor / Ubicación
                    </label>
                    <select
                        value={containerLocation}
                        onChange={(e) => setContainerLocation(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 outline-none"
                    >
                        <option value="">Seleccionar ubicación...</option>
                        {containers.length > 0 && (
                            <optgroup label="Contenedores de Frío">
                                {containers.map((c) => (
                                    <option key={c.id} value={c.label}>
                                        {c.label}
                                    </option>
                                ))}
                            </optgroup>
                        )}
                        <optgroup label="Áreas de Planta / Bodega">
                            {standardLocations.map((loc) => (
                                <option key={loc} value={loc}>
                                    {loc}
                                </option>
                            ))}
                        </optgroup>
                    </select>
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                        Costo Referencial ($ / Lb)
                    </label>
                    <MoneyInput
                        step="0.0001"
                        min="0"
                        value={unitCostPerLb}
                        onChange={(e) => setUnitCostPerLb(e.target.value)}
                        placeholder="0.5435"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-bold text-slate-800 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 outline-none"
                    />
                    {meta.default_box_cost_usd > 0 && (
                        <span className="text-[10px] text-slate-500 block mt-0.5">
                            Ref. caja: <Money value={meta.default_box_cost_usd} /> (~{meta.avg_lbs_per_box || 47.88} lbs)
                        </span>
                    )}
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                        Ref. Factura / Ruta (Opcional)
                    </label>
                    <input
                        type="text"
                        value={referenceDoc}
                        onChange={(e) => setReferenceDoc(e.target.value)}
                        placeholder={wasteSubtype === 'averia_venta_despacho' ? 'Ej. DTE-03-...2421' : 'Ej. Despacho / Guía'}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-400 outline-none"
                    />
                </div>
            </div>

            {/* Evidencia Fotográfica / PDF */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-rose-200/60">
                <div className="flex items-center gap-2 flex-wrap">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,.pdf"
                        capture="environment"
                        onChange={handleFileChange}
                        className="hidden"
                    />
                    <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 bg-white hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                        {uploading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                        {evidenceUrl ? 'Cambiar Foto / Evidencia' : 'Adjuntar Foto de Evidencia (Opcional)'}
                    </button>

                    {evidenceUrl && (
                        <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-white border border-emerald-200 rounded-xl text-[11px] font-bold text-emerald-700">
                            <a
                                href={evidenceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 hover:underline"
                            >
                                Ver evidencia <ExternalLink size={11} />
                            </a>
                            <button
                                type="button"
                                onClick={() => setEvidenceUrl('')}
                                className="text-rose-500 hover:text-rose-700"
                                title="Quitar evidencia"
                            >
                                <Trash2 size={12} />
                            </button>
                        </div>
                    )}
                </div>
                <span className="text-[10px] text-slate-500 font-medium">
                    1 caja estándar = 12 cartones (360 huevos). Puede registrar cartones parciales sin descontar cajas completas.
                </span>
            </div>
        </div>
    );
}
