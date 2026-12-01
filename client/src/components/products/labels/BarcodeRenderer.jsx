import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

/**
 * Dedicated subcomponent to ensure barcode SVG renders reliably on every mount and prop change.
 */
const BarcodeRenderer = ({
    value,
    format = 'CODE128',
    width = 1.6,
    height = 28,
    displayValue = true,
    fontSize = 10,
    font = 'monospace',
    fontOptions = '',
    textMargin = 1,
    className = '',
}) => {
    const svgRef = useRef(null);

    useEffect(() => {
        if (!svgRef.current || !value) return;

        const cleanVal = String(value).trim();
        if (!cleanVal) return;

        const renderBarcode = (fmt) => {
            JsBarcode(svgRef.current, cleanVal, {
                format: fmt,
                lineColor: '#000000',
                width,
                height,
                displayValue,
                fontSize,
                font,
                fontOptions,
                textMargin,
                margin: 0,
                valid: () => {},
            });
        };

        try {
            renderBarcode(format || 'CODE128');
        } catch (e) {
            console.warn(`JsBarcode fallback for format ${format}:`, e);
            try {
                renderBarcode('CODE128');
            } catch (err) {
                console.error('JsBarcode render failed:', err);
            }
        }
    }, [value, format, width, height, displayValue, fontSize, font, fontOptions, textMargin]);

    if (!value) return null;

    return <svg ref={svgRef} className={`max-w-full ${className}`} />;
};

export default BarcodeRenderer;
