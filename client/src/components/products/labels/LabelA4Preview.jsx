import { ChevronLeft, ChevronRight, Scissors } from 'lucide-react';
import LabelCardContent from './LabelCardContent';
import { PX_PER_MM } from './labelConstants';

/**
 * Miniature proportional preview of an A4 sheet showing arranged labels and manual cut guides.
 */
const LabelA4Preview = ({
    expandedLabels = [],
    a4Layout,
    config,
    cutGuides = 'dashed',
    zoomLevel = 100,
    previewPage = 0,
    onPageChange,
}) => {
    const perPage = Math.max(1, a4Layout.perPage || 1);
    const totalPages = Math.max(1, Math.ceil(expandedLabels.length / perPage));
    const safePage = Math.min(Math.max(0, previewPage), totalPages - 1);
    const startIdx = safePage * perPage;
    const pageLabels = expandedLabels.slice(startIdx, startIdx + perPage);

    // Compute proportional screen px per mm so the A4 sheet fits cleanly in the preview area
    const basePxPerMm = Math.min(310 / a4Layout.pageWidthMm, 390 / a4Layout.pageHeightMm);
    const pxPerMm = basePxPerMm * (zoomLevel / 100);
    const cellScale = pxPerMm / PX_PER_MM;

    const sheetWidthPx = a4Layout.pageWidthMm * pxPerMm;
    const sheetHeightPx = a4Layout.pageHeightMm * pxPerMm;
    const cellWidthPx = config.effectiveWidth * pxPerMm;
    const cellHeightPx = config.effectiveHeight * pxPerMm;

    const slots = Array.from({ length: perPage }, (_, idx) => {
        const row = Math.floor(idx / a4Layout.cols);
        const col = idx % a4Layout.cols;
        const xMm = a4Layout.startX + col * (config.effectiveWidth + a4Layout.gapMm);
        const yMm = a4Layout.startY + row * (config.effectiveHeight + a4Layout.gapMm);
        return {
            idx,
            xPx: xMm * pxPerMm,
            yPx: yMm * pxPerMm,
            item: pageLabels[idx] || null,
        };
    });

    return (
        <div className="w-full flex flex-col items-center gap-2.5">
            {/* Sheet info strip */}
            <div className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white/90 border border-slate-200 rounded-xl text-[10px] font-semibold text-slate-600">
                <span className="flex items-center gap-1.5">
                    <Scissors size={12} className="text-indigo-600" />
                    A4 {a4Layout.a4Orientation === 'landscape' ? 'Horizontal' : 'Vertical'} ({a4Layout.pageWidthMm}×{a4Layout.pageHeightMm} mm)
                </span>
                <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                    {a4Layout.cols}×{a4Layout.rows} = {perPage}/hoja • {pageLabels.length} llenas
                </span>
            </div>

            {/* Scrollable sheet stage */}
            <div className="w-full overflow-auto flex justify-center py-2">
                <div
                    style={{
                        width: `${sheetWidthPx}px`,
                        height: `${sheetHeightPx}px`,
                    }}
                    className="relative bg-white shadow-xl border border-slate-300 shrink-0 overflow-hidden"
                >
                    {slots.map((slot) => {
                        if (!slot.item) {
                            return (
                                <div
                                    key={slot.idx}
                                    style={{
                                        left: `${slot.xPx}px`,
                                        top: `${slot.yPx}px`,
                                        width: `${cellWidthPx}px`,
                                        height: `${cellHeightPx}px`,
                                    }}
                                    className="absolute border border-dashed border-slate-200/80 bg-slate-50/40"
                                />
                            );
                        }

                        return (
                            <div
                                key={slot.idx}
                                style={{
                                    left: `${slot.xPx}px`,
                                    top: `${slot.yPx}px`,
                                    width: `${cellWidthPx}px`,
                                    height: `${cellHeightPx}px`,
                                }}
                                className="absolute overflow-hidden"
                            >
                                <div
                                    style={{
                                        width: `${config.effectiveWidth * PX_PER_MM}px`,
                                        height: `${config.effectiveHeight * PX_PER_MM}px`,
                                        transform: `scale(${cellScale})`,
                                        transformOrigin: 'top left',
                                    }}
                                >
                                    <LabelCardContent
                                        item={slot.item}
                                        config={config}
                                        showShadow={false}
                                    />
                                </div>

                                {/* Cut guides overlay */}
                                {cutGuides === 'dashed' && (
                                    <div className="pointer-events-none absolute inset-0 border border-dashed border-slate-400/90" />
                                )}
                                {cutGuides === 'corners' && (
                                    <div className="pointer-events-none absolute inset-0">
                                        <span className="absolute top-0 left-0 w-1.5 h-1.5 border-t border-l border-slate-600" />
                                        <span className="absolute top-0 right-0 w-1.5 h-1.5 border-t border-r border-slate-600" />
                                        <span className="absolute bottom-0 left-0 w-1.5 h-1.5 border-b border-l border-slate-600" />
                                        <span className="absolute bottom-0 right-0 w-1.5 h-1.5 border-b border-r border-slate-600" />
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Pagination bar when multiple A4 sheets */}
            {totalPages > 1 && (
                <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-2.5 py-1 shadow-sm">
                    <button
                        type="button"
                        disabled={safePage === 0}
                        onClick={() => onPageChange(Math.max(0, safePage - 1))}
                        className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
                        title="Hoja anterior"
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <span className="text-[11px] font-bold text-slate-700 px-1">
                        Hoja {safePage + 1} de {totalPages}
                    </span>
                    <button
                        type="button"
                        disabled={safePage >= totalPages - 1}
                        onClick={() => onPageChange(Math.min(totalPages - 1, safePage + 1))}
                        className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none"
                        title="Hoja siguiente"
                    >
                        <ChevronRight size={14} />
                    </button>
                </div>
            )}
        </div>
    );
};

export default LabelA4Preview;
