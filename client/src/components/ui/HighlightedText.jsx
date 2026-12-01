import { getHighlightSegments } from '../../utils/textHighlight';

const DEFAULT_PRIMARY_MARK_CLASS =
    'bg-emerald-100 text-emerald-900 underline decoration-emerald-500 decoration-2 underline-offset-2 font-black rounded-[2px] px-0.5';

const DEFAULT_PARTIAL_MARK_CLASS =
    'bg-amber-100 text-amber-950 underline decoration-amber-500 decoration-2 underline-offset-2 font-extrabold rounded-[2px] px-0.5';

/**
 * Renderiza texto pintando y subrayando los fragmentos que coinciden con la búsqueda.
 * - Coincidencia exacta o de prefijo (inicio): verde esmeralda resaltado + subrayado.
 * - Coincidencia parcial interna: ámbar resaltado + subrayado.
 */
const HighlightedText = ({
    text,
    query,
    docField = false,
    primaryMarkClass = DEFAULT_PRIMARY_MARK_CLASS,
    partialMarkClass = DEFAULT_PARTIAL_MARK_CLASS
}) => {
    const rawText = String(text ?? '');
    if (!rawText || !String(query || '').trim()) {
        return rawText;
    }

    const { matchType, segments } = getHighlightSegments(rawText, query, { docField });
    if (matchType === 'none') {
        return rawText;
    }

    const markClass = (matchType === 'exact' || matchType === 'prefix')
        ? primaryMarkClass
        : partialMarkClass;

    return (
        <>
            {segments.map((seg, idx) =>
                seg.highlighted ? (
                    <mark key={idx} className={markClass}>
                        {seg.text}
                    </mark>
                ) : (
                    <span key={idx}>{seg.text}</span>
                )
            )}
        </>
    );
};

export default HighlightedText;
