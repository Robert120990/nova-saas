import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import { escapeHtml } from './labelConstants';

const PT_TO_MM = 0.352778;

/**
 * Generates a serialized SVG string for a 1D barcode using JsBarcode with CODE128 fallback.
 */
export const generateBarcodeSvgString = (value, format = 'CODE128', opts = {}) => {
    const cleanVal = String(value || '').trim();
    if (!cleanVal) return null;

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const render = (fmt) => {
        JsBarcode(svg, cleanVal, {
            format: fmt,
            lineColor: '#000000',
            width: opts.width ?? 1.5,
            height: opts.height ?? 24,
            displayValue: opts.displayValue ?? true,
            fontSize: opts.fontSize ?? 10,
            font: opts.font ?? 'monospace',
            fontOptions: opts.fontOptions ?? '',
            textMargin: opts.textMargin ?? 1,
            margin: 0,
            valid: () => {},
        });
    };

    try {
        render(format || 'CODE128');
    } catch {
        try {
            render('CODE128');
        } catch {
            return null;
        }
    }

    return new XMLSerializer().serializeToString(svg);
};

/**
 * Converts an SVG markup string into a high-DPI PNG data URL and returns its natural aspect ratio.
 */
export const svgStringToPngDataUrl = (svgString, scale = 5) => {
    if (!svgString) return Promise.resolve({ dataUrl: null, aspect: 2.5 });

    return new Promise((resolve) => {
        const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
        const urlApi = window.URL || window.webkitURL || window;
        const blobURL = urlApi.createObjectURL(svgBlob);
        const img = new Image();

        img.onload = () => {
            const naturalW = img.naturalWidth || img.width || 320;
            const naturalH = img.naturalHeight || img.height || 100;
            const aspect = naturalH > 0 ? naturalW / naturalH : 2.5;

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(naturalW * scale));
            canvas.height = Math.max(1, Math.round(naturalH * scale));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            const dataUrl = canvas.toDataURL('image/png', 1.0);
            urlApi.revokeObjectURL(blobURL);
            resolve({ dataUrl, aspect });
        };

        img.onerror = () => {
            urlApi.revokeObjectURL(blobURL);
            resolve({ dataUrl: null, aspect: 2.5 });
        };

        img.src = blobURL;
    });
};

/**
 * Loads an image data URL into an HTMLImageElement for canvas drawing.
 */
const loadImageFromDataUrl = (dataUrl) => {
    if (!dataUrl) return Promise.resolve(null);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = dataUrl;
    });
};

/**
 * Builds a deduplicated asset map (SVG string + PNG dataUrl + aspect) keyed by `barcodeValue|barcodeType`.
 */
export const buildBarcodeAssetMap = async (items, config, qrSvgMap = {}) => {
    const map = new Map();
    if (!config.showBarcode) return map;

    const isSimple = config.templateFormat === 'simple';
    const bcWidth = isSimple
        ? config.effectiveWidth < 45
            ? 1.2
            : 1.4
        : config.effectiveWidth < 40
        ? 1.2
        : 1.6;
    const bcHeight = isSimple
        ? Math.max(14, Math.min(22, config.effectiveHeight * 0.24))
        : Math.max(16, Math.min(36, config.effectiveHeight * 0.32));

    const uniqueEntries = [];
    for (const item of items) {
        const bcType = item?.barcodeType || 'CODE128';
        const bcValue = String(item?.barcodeValue || item?.codigo || '').trim();
        if (!bcValue || bcType === 'NONE') continue;
        const key = `${bcValue}|${bcType}`;
        if (!map.has(key)) {
            map.set(key, null);
            uniqueEntries.push({ key, bcValue, bcType });
        }
    }

    await Promise.all(
        uniqueEntries.map(async ({ key, bcValue, bcType }) => {
            let svgString = null;
            if (bcType === 'QR') {
                svgString = qrSvgMap[bcValue] || null;
            } else {
                svgString = generateBarcodeSvgString(bcValue, bcType, {
                    width: bcWidth,
                    height: bcHeight,
                    displayValue: config.showBarcodeText,
                    fontSize: isSimple ? 11 : 10,
                    font: isSimple ? 'Arial, Helvetica, sans-serif' : 'monospace',
                    fontOptions: isSimple ? 'bold' : '',
                    textMargin: isSimple ? 2 : 1,
                });
            }

            if (!svgString) {
                map.set(key, { svgString: null, dataUrl: null, aspect: bcType === 'QR' ? 1 : 2.5 });
                return;
            }

            const png = await svgStringToPngDataUrl(svgString, 5);
            map.set(key, {
                svgString,
                dataUrl: png.dataUrl,
                aspect: bcType === 'QR' ? 1 : png.aspect,
            });
        })
    );

    return map;
};

/**
 * Shared self-contained CSS for both Direct Print and A4 Print HTML documents (offline safe, zero CDN).
 */
const buildSharedPrintStyles = (config) => {
    const { effectiveWidth, effectiveHeight, showBorder, textAlignment } = config;
    const borderCss = showBorder ? '0.25mm solid #0f172a' : 'none';
    const alignCss = textAlignment === 'center' ? 'center' : 'left';
    const alignItemsCss = textAlignment === 'center' ? 'center' : 'flex-start';

    return `
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }
        html, body {
            background: #ffffff;
            color: #0f172a;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        }
        .lbl-card {
            width: ${effectiveWidth}mm;
            height: ${effectiveHeight}mm;
            background: #ffffff;
            color: #0f172a;
            border: ${borderCss};
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
        }
        .lbl-simple {
            padding: 1.6mm 1.8mm;
        }
        .lbl-pro {
            padding: 1.8mm 2mm;
            text-align: ${alignCss};
            align-items: ${alignItemsCss};
        }
        .lbl-company {
            width: 100%;
            font-size: 7pt;
            font-weight: 900;
            text-transform: uppercase;
            line-height: 1.1;
            color: #1e293b;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lbl-name {
            width: 100%;
            color: #020617;
            line-height: 1.15;
            overflow: hidden;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
        }
        .lbl-name.sz-xs { font-size: 6pt; }
        .lbl-name.sz-sm { font-size: 7pt; }
        .lbl-name.sz-base { font-size: 8pt; }
        .lbl-name.sz-lg { font-size: 9pt; }
        .lbl-name.wt-bold { font-weight: 900; }
        .lbl-name.wt-normal { font-weight: 600; }
        .lbl-simple .lbl-name {
            text-align: left;
            text-transform: uppercase;
        }
        .lbl-sub {
            width: 100%;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 5.5pt;
            color: #475569;
            line-height: 1.15;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .lbl-bc-wrap {
            width: 100%;
            flex: 1 1 auto;
            min-height: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
            padding: 0.4mm 0;
        }
        .lbl-bc-wrap svg {
            max-width: 100%;
            max-height: 100%;
            width: auto;
            height: auto;
            display: block;
        }
        .lbl-bc-wrap.is-qr svg {
            width: ${Math.min(effectiveHeight * 0.42, effectiveWidth * 0.42)}mm;
            height: ${Math.min(effectiveHeight * 0.42, effectiveWidth * 0.42)}mm;
        }
        .lbl-price {
            width: 100%;
            font-weight: 900;
            color: #020617;
            line-height: 1.05;
        }
        .lbl-simple .lbl-price {
            text-align: right;
        }
        .lbl-simple .lbl-price.pr-normal { font-size: 10.5pt; }
        .lbl-simple .lbl-price.pr-large { font-size: 12.5pt; }
        .lbl-simple .lbl-price.pr-xlarge { font-size: 14.5pt; }
        .lbl-pro .lbl-price.pr-normal { font-size: 8.5pt; }
        .lbl-pro .lbl-price.pr-large { font-size: 10.5pt; }
        .lbl-pro .lbl-price.pr-xlarge { font-size: 12.5pt; }
        .lbl-date {
            width: 100%;
            text-align: right;
            font-size: 6pt;
            font-weight: 700;
            color: #0f172a;
            line-height: 1;
            margin-top: 0.3mm;
        }
        .lbl-note {
            width: 100%;
            font-size: 5.5pt;
            font-weight: 600;
            text-transform: uppercase;
            color: #64748b;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.1;
        }
    `;
};

/**
 * Builds self-contained HTML markup for one label card without external CSS dependencies.
 */
export const buildLabelInnerHtml = (item, config, barcodeSvgString = '') => {
    const numPrice = parseFloat(item?.price);
    const formattedPrice = Number.isFinite(numPrice) ? numPrice.toFixed(2) : '0.00';
    const nameSizeClass = `sz-${config.productNameSize || 'sm'}`;
    const nameWeightClass = config.productNameBold ? 'wt-bold' : 'wt-normal';
    const priceSizeClass = `pr-${config.priceSize || 'large'}`;
    const isQr = item?.barcodeType === 'QR';

    if (config.templateFormat === 'simple') {
        const nameHtml =
            config.showProductName && item?.nombre
                ? `<div class="lbl-name ${nameSizeClass} ${nameWeightClass}">${escapeHtml(item.nombre)}</div>`
                : '';
        const priceHtml = config.showPrice
            ? `<div class="lbl-price ${priceSizeClass}">${escapeHtml(config.pricePrefix)}${escapeHtml(formattedPrice)}</div>`
            : '';
        const bcHtml =
            config.showBarcode && item?.barcodeType !== 'NONE' && barcodeSvgString
                ? `<div class="lbl-bc-wrap ${isQr ? 'is-qr' : ''}">${barcodeSvgString}</div>`
                : '';
        const dateHtml =
            config.showDate && config.labelDate
                ? `<div class="lbl-date">${escapeHtml(config.labelDate)}</div>`
                : '';

        return `<div class="lbl-card lbl-simple">${nameHtml}${priceHtml}${bcHtml}${dateHtml}</div>`;
    }

    const companyHtml =
        config.showCompany && config.companyName
            ? `<div class="lbl-company">${escapeHtml(config.companyName)}</div>`
            : '';
    const nameHtml =
        config.showProductName && item?.nombre
            ? `<div class="lbl-name ${nameSizeClass} ${nameWeightClass}">${escapeHtml(item.nombre)}</div>`
            : '';

    const subInfos = [];
    if (config.showInternalCode && item?.codigo) {
        subInfos.push(`${config.internalCodePrefix}${item.codigo}`);
    }
    if (config.showCategory && item?.category_name) {
        subInfos.push(item.category_name);
    }
    if (config.showUnit && item?.unidad_medida) {
        subInfos.push(item.unidad_medida);
    }
    const subHtml =
        subInfos.length > 0 ? `<div class="lbl-sub">${escapeHtml(subInfos.join(' • '))}</div>` : '';

    const bcHtml =
        config.showBarcode && item?.barcodeType !== 'NONE' && barcodeSvgString
            ? `<div class="lbl-bc-wrap ${isQr ? 'is-qr' : ''}">${barcodeSvgString}</div>`
            : '';
    const priceHtml = config.showPrice
        ? `<div class="lbl-price ${priceSizeClass}">${escapeHtml(config.pricePrefix)}${escapeHtml(formattedPrice)}</div>`
        : '';
    const noteHtml =
        config.showCustomNote && config.customNoteText
            ? `<div class="lbl-note">${escapeHtml(config.customNoteText)}</div>`
            : '';

    return `<div class="lbl-card lbl-pro">${companyHtml}${nameHtml}${subHtml}${bcHtml}${priceHtml}${noteHtml}</div>`;
};

/**
 * Triggers browser printing from a self-contained HTML document inside an isolated hidden iframe.
 */
const printHtmlInHiddenIframe = (htmlContent) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(htmlContent);
    doc.close();

    iframe.contentWindow.focus();

    let printed = false;
    const triggerPrint = () => {
        if (printed) return;
        printed = true;
        try {
            iframe.contentWindow.print();
        } finally {
            setTimeout(() => {
                if (document.body.contains(iframe)) {
                    document.body.removeChild(iframe);
                }
            }, 1200);
        }
    };

    const timer = setTimeout(triggerPrint, 900);
    iframe.addEventListener('load', () => {
        clearTimeout(timer);
        setTimeout(triggerPrint, 180);
    });
};

/**
 * Direct thermal label print supporting Horizontal & Vertical output orientations.
 */
export const printLabelsDirect = async ({ items, config, directPage, qrSvgMap = {} }) => {
    const assetMap = await buildBarcodeAssetMap(items, config, qrSvgMap);

    const pagesHtml = items
        .map((item) => {
            const key = `${String(item?.barcodeValue || item?.codigo || '').trim()}|${item?.barcodeType || 'CODE128'}`;
            const asset = assetMap.get(key);
            const cardHtml = buildLabelInnerHtml(item, config, asset?.svgString || '');
            const inner = directPage.rotated
                ? `<div class="label-rotator">${cardHtml}</div>`
                : cardHtml;
            return `<div class="label-page">${inner}</div>`;
        })
        .join('');

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Impresión de Etiquetas</title>
            <style>
                @page {
                    size: ${directPage.pageW}mm ${directPage.pageH}mm;
                    margin: 0;
                }
                html, body {
                    width: ${directPage.pageW}mm;
                    margin: 0;
                    padding: 0;
                }
                ${buildSharedPrintStyles(config)}
                .label-page {
                    width: ${directPage.pageW}mm;
                    height: ${directPage.pageH}mm;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    overflow: hidden;
                }
                .label-page:not(:last-child) {
                    page-break-after: always;
                    break-after: page;
                }
                .label-rotator {
                    width: ${config.effectiveWidth}mm;
                    height: ${config.effectiveHeight}mm;
                    transform: rotate(90deg);
                    transform-origin: center center;
                    flex-shrink: 0;
                }
            </style>
        </head>
        <body>${pagesHtml}</body>
        </html>
    `;

    printHtmlInHiddenIframe(html);
};

/**
 * A4 sheet print arranging multiple labels in a millimeter grid with optional manual cut guides.
 */
export const printLabelsA4 = async ({
    items,
    config,
    a4Layout,
    cutGuides = 'dashed',
    qrSvgMap = {},
}) => {
    const assetMap = await buildBarcodeAssetMap(items, config, qrSvgMap);
    const perPage = Math.max(1, a4Layout.perPage || 1);
    const pages = [];

    for (let i = 0; i < items.length; i += perPage) {
        pages.push(items.slice(i, i + perPage));
    }

    const cornersHtml =
        cutGuides === 'corners'
            ? '<span class="cm cm-tl"></span><span class="cm cm-tr"></span><span class="cm cm-bl"></span><span class="cm cm-br"></span>'
            : '';

    const pagesHtml = pages
        .map((pageItems) => {
            const cellsHtml = pageItems
                .map((item, idx) => {
                    const row = Math.floor(idx / a4Layout.cols);
                    const col = idx % a4Layout.cols;
                    const xMm = a4Layout.startX + col * (config.effectiveWidth + a4Layout.gapMm);
                    const yMm = a4Layout.startY + row * (config.effectiveHeight + a4Layout.gapMm);
                    const key = `${String(item?.barcodeValue || item?.codigo || '').trim()}|${item?.barcodeType || 'CODE128'}`;
                    const asset = assetMap.get(key);
                    const cardHtml = buildLabelInnerHtml(item, config, asset?.svgString || '');
                    const guideClass = cutGuides === 'dashed' ? 'cut-dashed' : '';

                    return `<div class="a4-cell ${guideClass}" style="left:${xMm}mm;top:${yMm}mm;">${cardHtml}${cornersHtml}</div>`;
                })
                .join('');

            return `<div class="a4-page">${cellsHtml}</div>`;
        })
        .join('');

    const html = `
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="utf-8">
            <title>Etiquetas A4 - Recorte Manual</title>
            <style>
                @page {
                    size: A4 ${a4Layout.a4Orientation};
                    margin: 0;
                }
                html, body {
                    width: ${a4Layout.pageWidthMm}mm;
                    margin: 0;
                    padding: 0;
                }
                ${buildSharedPrintStyles(config)}
                .a4-page {
                    width: ${a4Layout.pageWidthMm}mm;
                    height: ${a4Layout.pageHeightMm}mm;
                    position: relative;
                    overflow: hidden;
                    background: #ffffff;
                }
                .a4-page:not(:last-child) {
                    page-break-after: always;
                    break-after: page;
                }
                .a4-cell {
                    position: absolute;
                    width: ${config.effectiveWidth}mm;
                    height: ${config.effectiveHeight}mm;
                }
                .a4-cell.cut-dashed {
                    outline: 0.25mm dashed #64748b;
                    outline-offset: 0;
                }
                .cm {
                    position: absolute;
                    width: 2.5mm;
                    height: 2.5mm;
                    pointer-events: none;
                }
                .cm-tl { top: 0; left: 0; border-top: 0.3mm solid #475569; border-left: 0.3mm solid #475569; }
                .cm-tr { top: 0; right: 0; border-top: 0.3mm solid #475569; border-right: 0.3mm solid #475569; }
                .cm-bl { bottom: 0; left: 0; border-bottom: 0.3mm solid #475569; border-left: 0.3mm solid #475569; }
                .cm-br { bottom: 0; right: 0; border-bottom: 0.3mm solid #475569; border-right: 0.3mm solid #475569; }
            </style>
        </head>
        <body>${pagesHtml}</body>
        </html>
    `;

    printHtmlInHiddenIframe(html);
};

/**
 * Draws a single vector label on jsPDF positioned at (offsetX, offsetY) in millimeters.
 */
const drawLabelVectorOnPdf = (doc, offsetX, offsetY, item, barcodeAsset, config) => {
    const w = config.effectiveWidth;
    const h = config.effectiveHeight;
    const centerX = offsetX + w / 2;
    const marginX = Math.max(1.5, w * 0.035);
    const numPrice = parseFloat(item?.price);
    const formattedPrice = Number.isFinite(numPrice) ? numPrice.toFixed(2) : '0.00';

    if (config.showBorder) {
        doc.setLineDashPattern([], 0);
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(config.templateFormat === 'simple' ? 0.35 : 0.2);
        doc.rect(offsetX + 0.5, offsetY + 0.5, w - 1, h - 1);
    }

    doc.setTextColor(0, 0, 0);

    if (config.templateFormat === 'simple') {
        let currentY = offsetY + 2.8;

        if (config.showProductName && item?.nombre) {
            doc.setFont('helvetica', config.productNameBold ? 'bold' : 'normal');
            const pFontSize =
                config.productNameSize === 'lg'
                    ? 8.5
                    : config.productNameSize === 'base'
                    ? 7.5
                    : config.productNameSize === 'sm'
                    ? 6.5
                    : 5.5;
            doc.setFontSize(pFontSize);
            const maxTextW = w - marginX * 2;
            const splitName = doc.splitTextToSize(String(item.nombre).toUpperCase(), maxTextW);
            const lines = splitName.slice(0, 2);
            doc.text(lines, offsetX + marginX, currentY);
            currentY += lines.length * (pFontSize * 0.38) + 0.5;
        }

        if (config.showPrice) {
            doc.setFont('helvetica', 'bold');
            const pSize = config.priceSize === 'xlarge' ? 14 : config.priceSize === 'large' ? 12 : 10;
            doc.setFontSize(pSize);
            const pText = `${config.pricePrefix}${formattedPrice}`;
            const priceY = currentY + pSize * 0.32;
            doc.text(pText, offsetX + w - marginX, priceY, { align: 'right' });
            currentY = priceY + 0.8;
        }

        const bottomDateY = offsetY + h - 1.4;
        if (config.showDate && config.labelDate) {
            doc.setFont('helvetica', 'bold');
            const dateFontSize = w < 45 ? 5 : 5.8;
            doc.setFontSize(dateFontSize);
            doc.text(config.labelDate, offsetX + w - marginX, bottomDateY, { align: 'right' });
        }

        if (barcodeAsset?.dataUrl && config.showBarcode && item?.barcodeType !== 'NONE') {
            const barcodeBottomLimit =
                config.showDate && config.labelDate ? bottomDateY - 2.2 : offsetY + h - 1.2;
            const availableH = Math.max(4.5, barcodeBottomLimit - currentY);
            const availableW = Math.max(10, w - marginX * 2);

            if (item?.barcodeType === 'QR') {
                const qrSize = Math.min(availableH, availableW, h * 0.45);
                const qrX = offsetX + (w - qrSize) / 2;
                const qrY = currentY + (availableH - qrSize) / 2;
                doc.addImage(barcodeAsset.dataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
            } else {
                const aspect = barcodeAsset.aspect > 0 ? barcodeAsset.aspect : 2.5;
                let bcH = availableH;
                let bcW = bcH * aspect;
                if (bcW > availableW) {
                    bcW = availableW;
                    bcH = bcW / aspect;
                }
                const bcX = offsetX + (w - bcW) / 2;
                const bcY = currentY + (availableH - bcH) / 2;
                doc.addImage(barcodeAsset.dataUrl, 'PNG', bcX, bcY, bcW, bcH);
            }
        }
        return;
    }

    // FORMAT: PROFESIONAL
    let topY = offsetY + 2.8;

    if (config.showCompany && config.companyName) {
        doc.setFont('helvetica', 'bold');
        const compFontSize = w < 45 ? 6 : 7.5;
        doc.setFontSize(compFontSize);
        const compText = String(config.companyName).toUpperCase();
        if (config.textAlignment === 'center') {
            doc.text(compText, centerX, topY, { align: 'center' });
        } else {
            doc.text(compText, offsetX + marginX, topY);
        }
        topY += w < 45 ? 2.4 : 3.0;
    }

    if (config.showProductName && item?.nombre) {
        doc.setFont('helvetica', config.productNameBold ? 'bold' : 'normal');
        const pFontSize =
            config.productNameSize === 'lg'
                ? 9
                : config.productNameSize === 'base'
                ? 8
                : config.productNameSize === 'sm'
                ? 7
                : 6;
        doc.setFontSize(pFontSize);
        const maxTextW = w - marginX * 2;
        const splitName = doc.splitTextToSize(String(item.nombre), maxTextW);
        const lines = splitName.slice(0, 2);
        if (config.textAlignment === 'center') {
            doc.text(lines, centerX, topY, { align: 'center' });
        } else {
            doc.text(lines, offsetX + marginX, topY);
        }
        topY += lines.length * (pFontSize * 0.38) + 0.4;
    }

    const subInfos = [];
    if (config.showInternalCode && item?.codigo) {
        subInfos.push(`${config.internalCodePrefix}${item.codigo}`);
    }
    if (config.showCategory && item?.category_name) {
        subInfos.push(item.category_name);
    }
    if (config.showUnit && item?.unidad_medida) {
        subInfos.push(item.unidad_medida);
    }

    if (subInfos.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.5);
        const subText = subInfos.join(' • ');
        if (config.textAlignment === 'center') {
            doc.text(subText, centerX, topY, { align: 'center' });
        } else {
            doc.text(subText, offsetX + marginX, topY);
        }
        topY += 2.4;
    }

    let bottomY = offsetY + h - 1.5;

    if (config.showCustomNote && config.customNoteText) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5);
        if (config.textAlignment === 'center') {
            doc.text(config.customNoteText, centerX, bottomY, { align: 'center' });
        } else {
            doc.text(config.customNoteText, offsetX + marginX, bottomY);
        }
        bottomY -= 2.2;
    }

    if (config.showPrice) {
        doc.setFont('helvetica', 'bold');
        const pSize = config.priceSize === 'xlarge' ? 12 : config.priceSize === 'large' ? 10 : 8;
        doc.setFontSize(pSize);
        const pText = `${config.pricePrefix}${formattedPrice}`;
        if (config.textAlignment === 'center') {
            doc.text(pText, centerX, bottomY, { align: 'center' });
        } else {
            doc.text(pText, offsetX + marginX, bottomY);
        }
        bottomY -= pSize * 0.36 + 1.2;
    }

    if (barcodeAsset?.dataUrl && config.showBarcode && item?.barcodeType !== 'NONE') {
        const availableH = Math.max(4, bottomY - topY - 1.0);
        const availableW = Math.max(10, w - marginX * 2);

        if (item?.barcodeType === 'QR') {
            const qrSize = Math.min(availableH, availableW, h * 0.45);
            const qrX = offsetX + (w - qrSize) / 2;
            const qrY = topY + 0.5 + (availableH - qrSize) / 2;
            doc.addImage(barcodeAsset.dataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
        } else {
            const aspect = barcodeAsset.aspect > 0 ? barcodeAsset.aspect : 2.5;
            let bcH = availableH;
            let bcW = bcH * aspect;
            if (bcW > availableW) {
                bcW = availableW;
                bcH = bcW / aspect;
            }
            const bcX = offsetX + (w - bcW) / 2;
            const bcY = topY + 0.5 + (availableH - bcH) / 2;
            doc.addImage(barcodeAsset.dataUrl, 'PNG', bcX, bcY, bcW, bcH);
        }
    }
};

/**
 * Wraps text onto a canvas into at most `maxLines` lines fitting within `maxWidth`.
 */
const wrapCanvasLines = (ctx, text, maxWidth, maxLines = 2) => {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';

    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
        } else {
            if (current) lines.push(current);
            current = word;
            if (lines.length === maxLines) break;
        }
    }
    if (current && lines.length < maxLines) {
        lines.push(current);
    }
    return lines.slice(0, maxLines);
};

/**
 * Renders a label at high DPI (12 px/mm) and rotates it 90 degrees clockwise for rotated Direct PDF export.
 */
const renderRotatedLabelDataUrl = async (item, barcodeAsset, config) => {
    const pxPerMm = 12;
    const wMm = config.effectiveWidth;
    const hMm = config.effectiveHeight;
    const wPx = Math.round(wMm * pxPerMm);
    const hPx = Math.round(hMm * pxPerMm);
    const ptToPx = (pt) => pt * PT_TO_MM * pxPerMm;

    const src = document.createElement('canvas');
    src.width = wPx;
    src.height = hPx;
    const ctx = src.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, wPx, hPx);

    if (config.showBorder) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1.5, (config.templateFormat === 'simple' ? 0.35 : 0.2) * pxPerMm);
        const pad = 0.5 * pxPerMm;
        ctx.strokeRect(pad, pad, wPx - pad * 2, hPx - pad * 2);
    }

    const marginXMm = Math.max(1.5, wMm * 0.035);
    const centerXMm = wMm / 2;
    const numPrice = parseFloat(item?.price);
    const formattedPrice = Number.isFinite(numPrice) ? numPrice.toFixed(2) : '0.00';
    const bcImg = await loadImageFromDataUrl(barcodeAsset?.dataUrl);

    ctx.fillStyle = '#000000';
    ctx.textBaseline = 'alphabetic';

    if (config.templateFormat === 'simple') {
        let currentY = 2.8;

        if (config.showProductName && item?.nombre) {
            const pFontSize =
                config.productNameSize === 'lg'
                    ? 8.5
                    : config.productNameSize === 'base'
                    ? 7.5
                    : config.productNameSize === 'sm'
                    ? 6.5
                    : 5.5;
            ctx.font = `${config.productNameBold ? 'bold' : 'normal'} ${ptToPx(pFontSize)}px Helvetica, Arial, sans-serif`;
            ctx.textAlign = 'left';
            const lines = wrapCanvasLines(
                ctx,
                String(item.nombre).toUpperCase(),
                (wMm - marginXMm * 2) * pxPerMm,
                2
            );
            lines.forEach((line, i) => {
                ctx.fillText(line, marginXMm * pxPerMm, (currentY + i * pFontSize * 0.38) * pxPerMm);
            });
            currentY += lines.length * (pFontSize * 0.38) + 0.5;
        }

        if (config.showPrice) {
            const pSize = config.priceSize === 'xlarge' ? 14 : config.priceSize === 'large' ? 12 : 10;
            ctx.font = `bold ${ptToPx(pSize)}px Helvetica, Arial, sans-serif`;
            ctx.textAlign = 'right';
            const priceY = currentY + pSize * 0.32;
            ctx.fillText(`${config.pricePrefix}${formattedPrice}`, (wMm - marginXMm) * pxPerMm, priceY * pxPerMm);
            currentY = priceY + 0.8;
        }

        const bottomDateY = hMm - 1.4;
        if (config.showDate && config.labelDate) {
            const dateFontSize = wMm < 45 ? 5 : 5.8;
            ctx.font = `bold ${ptToPx(dateFontSize)}px Helvetica, Arial, sans-serif`;
            ctx.textAlign = 'right';
            ctx.fillText(config.labelDate, (wMm - marginXMm) * pxPerMm, bottomDateY * pxPerMm);
        }

        if (bcImg && config.showBarcode && item?.barcodeType !== 'NONE') {
            const barcodeBottomLimit =
                config.showDate && config.labelDate ? bottomDateY - 2.2 : hMm - 1.2;
            const availableH = Math.max(4.5, barcodeBottomLimit - currentY);
            const availableW = Math.max(10, wMm - marginXMm * 2);

            if (item?.barcodeType === 'QR') {
                const qrSize = Math.min(availableH, availableW, hMm * 0.45);
                const qrX = (wMm - qrSize) / 2;
                const qrY = currentY + (availableH - qrSize) / 2;
                ctx.drawImage(bcImg, qrX * pxPerMm, qrY * pxPerMm, qrSize * pxPerMm, qrSize * pxPerMm);
            } else {
                const aspect = barcodeAsset.aspect > 0 ? barcodeAsset.aspect : 2.5;
                let bcH = availableH;
                let bcW = bcH * aspect;
                if (bcW > availableW) {
                    bcW = availableW;
                    bcH = bcW / aspect;
                }
                const bcX = (wMm - bcW) / 2;
                const bcY = currentY + (availableH - bcH) / 2;
                ctx.drawImage(bcImg, bcX * pxPerMm, bcY * pxPerMm, bcW * pxPerMm, bcH * pxPerMm);
            }
        }
    } else {
        let topY = 2.8;
        const isCenter = config.textAlignment === 'center';
        const textX = (isCenter ? centerXMm : marginXMm) * pxPerMm;
        ctx.textAlign = isCenter ? 'center' : 'left';

        if (config.showCompany && config.companyName) {
            const compFontSize = wMm < 45 ? 6 : 7.5;
            ctx.font = `bold ${ptToPx(compFontSize)}px Helvetica, Arial, sans-serif`;
            ctx.fillText(String(config.companyName).toUpperCase(), textX, topY * pxPerMm);
            topY += wMm < 45 ? 2.4 : 3.0;
        }

        if (config.showProductName && item?.nombre) {
            const pFontSize =
                config.productNameSize === 'lg'
                    ? 9
                    : config.productNameSize === 'base'
                    ? 8
                    : config.productNameSize === 'sm'
                    ? 7
                    : 6;
            ctx.font = `${config.productNameBold ? 'bold' : 'normal'} ${ptToPx(pFontSize)}px Helvetica, Arial, sans-serif`;
            const lines = wrapCanvasLines(ctx, String(item.nombre), (wMm - marginXMm * 2) * pxPerMm, 2);
            lines.forEach((line, i) => {
                ctx.fillText(line, textX, (topY + i * pFontSize * 0.38) * pxPerMm);
            });
            topY += lines.length * (pFontSize * 0.38) + 0.4;
        }

        const subInfos = [];
        if (config.showInternalCode && item?.codigo) {
            subInfos.push(`${config.internalCodePrefix}${item.codigo}`);
        }
        if (config.showCategory && item?.category_name) subInfos.push(item.category_name);
        if (config.showUnit && item?.unidad_medida) subInfos.push(item.unidad_medida);

        if (subInfos.length > 0) {
            ctx.font = `normal ${ptToPx(5.5)}px Helvetica, Arial, sans-serif`;
            ctx.fillText(subInfos.join(' • '), textX, topY * pxPerMm);
            topY += 2.4;
        }

        let bottomY = hMm - 1.5;

        if (config.showCustomNote && config.customNoteText) {
            ctx.font = `normal ${ptToPx(5)}px Helvetica, Arial, sans-serif`;
            ctx.fillText(config.customNoteText, textX, bottomY * pxPerMm);
            bottomY -= 2.2;
        }

        if (config.showPrice) {
            const pSize = config.priceSize === 'xlarge' ? 12 : config.priceSize === 'large' ? 10 : 8;
            ctx.font = `bold ${ptToPx(pSize)}px Helvetica, Arial, sans-serif`;
            ctx.fillText(`${config.pricePrefix}${formattedPrice}`, textX, bottomY * pxPerMm);
            bottomY -= pSize * 0.36 + 1.2;
        }

        if (bcImg && config.showBarcode && item?.barcodeType !== 'NONE') {
            const availableH = Math.max(4, bottomY - topY - 1.0);
            const availableW = Math.max(10, wMm - marginXMm * 2);

            if (item?.barcodeType === 'QR') {
                const qrSize = Math.min(availableH, availableW, hMm * 0.45);
                const qrX = (wMm - qrSize) / 2;
                const qrY = topY + 0.5 + (availableH - qrSize) / 2;
                ctx.drawImage(bcImg, qrX * pxPerMm, qrY * pxPerMm, qrSize * pxPerMm, qrSize * pxPerMm);
            } else {
                const aspect = barcodeAsset.aspect > 0 ? barcodeAsset.aspect : 2.5;
                let bcH = availableH;
                let bcW = bcH * aspect;
                if (bcW > availableW) {
                    bcW = availableW;
                    bcH = bcW / aspect;
                }
                const bcX = (wMm - bcW) / 2;
                const bcY = topY + 0.5 + (availableH - bcH) / 2;
                ctx.drawImage(bcImg, bcX * pxPerMm, bcY * pxPerMm, bcW * pxPerMm, bcH * pxPerMm);
            }
        }
    }

    // Rotate 90deg clockwise into (hPx, wPx)
    const dst = document.createElement('canvas');
    dst.width = hPx;
    dst.height = wPx;
    const dCtx = dst.getContext('2d');
    dCtx.fillStyle = '#ffffff';
    dCtx.fillRect(0, 0, dst.width, dst.height);
    dCtx.translate(dst.width / 2, dst.height / 2);
    dCtx.rotate(Math.PI / 2);
    dCtx.drawImage(src, -wPx / 2, -hPx / 2);

    return dst.toDataURL('image/png', 1.0);
};

/**
 * Draws A4 manual cut guides around a cell and immediately restores solid black stroke state.
 */
const drawA4CutGuidesOnPdf = (doc, x, y, w, h, cutGuides) => {
    if (cutGuides === 'none') return;

    if (cutGuides === 'dashed') {
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([1.2, 1.2], 0);
        doc.rect(x, y, w, h);
    } else if (cutGuides === 'corners') {
        const tick = 2.5;
        doc.setDrawColor(71, 85, 105);
        doc.setLineWidth(0.25);
        doc.setLineDashPattern([], 0);
        // Top-left
        doc.line(x, y, x + tick, y);
        doc.line(x, y, x, y + tick);
        // Top-right
        doc.line(x + w - tick, y, x + w, y);
        doc.line(x + w, y, x + w, y + tick);
        // Bottom-left
        doc.line(x, y + h, x + tick, y + h);
        doc.line(x, y + h - tick, x, y + h);
        // Bottom-right
        doc.line(x + w - tick, y + h, x + w, y + h);
        doc.line(x + w, y + h - tick, x + w, y + h - tick);
    }

    // Reset stroke pattern & color so subsequent solid borders never inherit dashed lines
    doc.setLineDashPattern([], 0);
    doc.setDrawColor(0, 0, 0);
};

/**
 * Generates and downloads a PDF for either Direct Thermal or A4 Manual-Cut mode.
 */
export const downloadLabelsPdf = async ({
    printMode,
    items,
    config,
    directPage,
    a4Layout,
    cutGuides = 'dashed',
    qrSvgMap = {},
    fileNameBase = 'etiqueta',
}) => {
    const assetMap = await buildBarcodeAssetMap(items, config, qrSvgMap);
    const cleanName = String(fileNameBase || 'etiqueta')
        .replace(/[^a-zA-Z0-9]/g, '_')
        .toLowerCase();

    if (printMode === 'a4') {
        const doc = new jsPDF({
            unit: 'mm',
            format: 'a4',
            orientation: a4Layout.a4Orientation,
        });

        const perPage = Math.max(1, a4Layout.perPage || 1);
        const totalPages = Math.max(1, Math.ceil(items.length / perPage));

        for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
            if (pageIdx > 0) {
                doc.addPage('a4', a4Layout.a4Orientation);
            }
            const pageItems = items.slice(pageIdx * perPage, (pageIdx + 1) * perPage);
            pageItems.forEach((item, slotIdx) => {
                const row = Math.floor(slotIdx / a4Layout.cols);
                const col = slotIdx % a4Layout.cols;
                const cellX = a4Layout.startX + col * (config.effectiveWidth + a4Layout.gapMm);
                const cellY = a4Layout.startY + row * (config.effectiveHeight + a4Layout.gapMm);

                drawA4CutGuidesOnPdf(
                    doc,
                    cellX,
                    cellY,
                    config.effectiveWidth,
                    config.effectiveHeight,
                    cutGuides
                );

                const key = `${String(item?.barcodeValue || item?.codigo || '').trim()}|${item?.barcodeType || 'CODE128'}`;
                const asset = assetMap.get(key);
                drawLabelVectorOnPdf(doc, cellX, cellY, item, asset, config);
            });
        }

        doc.save(`etiquetas_a4_${a4Layout.a4Orientation}_${cleanName}.pdf`);
        return { totalPages, totalLabels: items.length };
    }

    // Direct Mode PDF
    const jsPdfOri = directPage.pageW >= directPage.pageH ? 'landscape' : 'portrait';
    const doc = new jsPDF({
        unit: 'mm',
        format: [directPage.pageW, directPage.pageH],
        orientation: jsPdfOri,
    });

    if (!directPage.rotated) {
        items.forEach((item, idx) => {
            if (idx > 0) {
                doc.addPage([directPage.pageW, directPage.pageH], jsPdfOri);
            }
            const key = `${String(item?.barcodeValue || item?.codigo || '').trim()}|${item?.barcodeType || 'CODE128'}`;
            const asset = assetMap.get(key);
            drawLabelVectorOnPdf(doc, 0, 0, item, asset, config);
        });
    } else {
        const rotatedCache = new Map();
        for (let idx = 0; idx < items.length; idx++) {
            const item = items[idx];
            if (idx > 0) {
                doc.addPage([directPage.pageW, directPage.pageH], jsPdfOri);
            }
            const key = `${String(item?.barcodeValue || item?.codigo || '').trim()}|${item?.barcodeType || 'CODE128'}`;
            let rotatedDataUrl = rotatedCache.get(key);
            if (!rotatedDataUrl) {
                const asset = assetMap.get(key);
                rotatedDataUrl = await renderRotatedLabelDataUrl(item, asset, config);
                rotatedCache.set(key, rotatedDataUrl);
            }
            doc.addImage(rotatedDataUrl, 'PNG', 0, 0, directPage.pageW, directPage.pageH);
        }
    }

    doc.save(
        `etiqueta_${config.templateFormat}_${cleanName}_${directPage.pageW}x${directPage.pageH}mm.pdf`
    );
    return { totalPages: items.length, totalLabels: items.length };
};
