import { QRCodeSVG } from 'qrcode.react';
import BarcodeRenderer from './BarcodeRenderer';
import { PX_PER_MM } from './labelConstants';

/**
 * Pure presentational component that renders either the Simple (Góndola) or
 * Profesional (Corporativo) label layout at exact millimeter-to-pixel scale.
 */
const LabelCardContent = ({
    item,
    config,
    showShadow = true,
    className = '',
    style = {},
    innerRef = null,
}) => {
    const {
        templateFormat,
        effectiveWidth,
        effectiveHeight,
        showCompany,
        companyName,
        showProductName,
        productNameSize,
        productNameBold,
        showInternalCode,
        internalCodePrefix,
        showBarcode,
        showBarcodeText,
        showPrice,
        pricePrefix,
        priceSize,
        showCategory,
        showUnit,
        showCustomNote,
        customNoteText,
        showBorder,
        textAlignment,
        showDate,
        labelDate,
    } = config;

    const barcodeType = item?.barcodeType || 'CODE128';
    const barcodeValue = item?.barcodeValue || item?.codigo || '';
    const numPrice = parseFloat(item?.price);
    const formattedPrice = Number.isFinite(numPrice) ? numPrice.toFixed(2) : '0.00';

    const boxStyle = {
        width: `${effectiveWidth * PX_PER_MM}px`,
        height: `${effectiveHeight * PX_PER_MM}px`,
        ...style,
    };

    if (templateFormat === 'simple') {
        return (
            <div
                ref={innerRef}
                style={boxStyle}
                className={`bg-white text-slate-950 p-2 ${showShadow ? 'shadow-xl' : ''} transition-transform flex flex-col justify-between overflow-hidden select-none ${
                    showBorder ? 'border border-slate-950' : 'border border-slate-200'
                } ${className}`}
            >
                {showProductName && item?.nombre && (
                    <div
                        className={`w-full text-slate-950 leading-tight text-left line-clamp-2 uppercase tracking-tight ${
                            productNameBold ? 'font-black' : 'font-bold'
                        } ${
                            productNameSize === 'lg'
                                ? 'text-xs'
                                : productNameSize === 'base'
                                ? 'text-[11px]'
                                : productNameSize === 'sm'
                                ? 'text-[10px]'
                                : 'text-[9px]'
                        }`}
                    >
                        {item.nombre}
                    </div>
                )}

                {showPrice && (
                    <div className="w-full flex justify-end items-center my-0.5">
                        <span
                            className={`font-black text-slate-950 tracking-tight leading-none ${
                                priceSize === 'xlarge'
                                    ? 'text-xl sm:text-2xl'
                                    : priceSize === 'large'
                                    ? 'text-lg sm:text-xl'
                                    : 'text-base sm:text-lg'
                            }`}
                        >
                            {pricePrefix}
                            {formattedPrice}
                        </span>
                    </div>
                )}

                {showBarcode && barcodeType !== 'NONE' && (
                    <div className="w-full flex flex-col items-center justify-center my-0.5 shrink-0 overflow-hidden">
                        {barcodeType === 'QR' ? (
                            <div className="p-0.5 bg-white">
                                <QRCodeSVG
                                    value={barcodeValue || '0000'}
                                    size={Math.max(42, Math.min(84, effectiveHeight * 1.8))}
                                />
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center w-full max-w-full overflow-hidden px-0.5">
                                <BarcodeRenderer
                                    value={barcodeValue}
                                    format={barcodeType}
                                    width={effectiveWidth < 45 ? 1.2 : 1.4}
                                    height={Math.max(14, Math.min(22, effectiveHeight * 0.24))}
                                    displayValue={showBarcodeText}
                                    fontSize={11}
                                    font="Arial, Helvetica, sans-serif"
                                    fontOptions="bold"
                                    textMargin={2}
                                    className="w-full flex justify-center"
                                />
                            </div>
                        )}
                    </div>
                )}

                {showDate && labelDate && (
                    <div className="w-full flex justify-end items-center mt-auto pt-0.5">
                        <span className="text-[8.5px] sm:text-[9.5px] font-bold text-slate-900 tracking-tight leading-none">
                            {labelDate}
                        </span>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div
            ref={innerRef}
            style={boxStyle}
            className={`bg-white text-slate-900 p-2.5 ${showShadow ? 'shadow-xl' : ''} transition-transform flex flex-col justify-between overflow-hidden select-none ${
                showBorder ? 'border border-slate-900' : 'border border-slate-200'
            } ${textAlignment === 'center' ? 'text-center items-center' : 'text-left items-start'} ${className}`}
        >
            {showCompany && companyName && (
                <div className="w-full text-[10px] font-black uppercase tracking-tight text-slate-800 leading-tight truncate">
                    {companyName}
                </div>
            )}

            {showProductName && item?.nombre && (
                <div
                    className={`w-full text-slate-950 leading-tight my-0.5 line-clamp-2 ${
                        productNameBold ? 'font-black' : 'font-semibold'
                    } ${
                        productNameSize === 'lg'
                            ? 'text-xs'
                            : productNameSize === 'base'
                            ? 'text-[11px]'
                            : productNameSize === 'sm'
                            ? 'text-[10px]'
                            : 'text-[9px]'
                    }`}
                >
                    {item.nombre}
                </div>
            )}

            <div
                className={`w-full flex flex-wrap gap-1 text-[8px] font-mono text-slate-600 ${
                    textAlignment === 'center' ? 'justify-center' : 'justify-start'
                }`}
            >
                {showInternalCode && item?.codigo && (
                    <span className="font-bold">
                        {internalCodePrefix}
                        {item.codigo}
                    </span>
                )}
                {showCategory && item?.category_name && <span>• {item.category_name}</span>}
                {showUnit && item?.unidad_medida && <span>• {item.unidad_medida}</span>}
            </div>

            {showBarcode && barcodeType !== 'NONE' && (
                <div className="w-full flex flex-col items-center justify-center my-1 shrink-0 overflow-hidden">
                    {barcodeType === 'QR' ? (
                        <div className="p-0.5 bg-white">
                            <QRCodeSVG
                                value={barcodeValue || '0000'}
                                size={Math.max(48, Math.min(90, effectiveHeight * 2))}
                            />
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center w-full max-w-full overflow-hidden">
                            <BarcodeRenderer
                                value={barcodeValue}
                                format={barcodeType}
                                width={effectiveWidth < 40 ? 1.2 : 1.6}
                                height={Math.max(16, Math.min(36, effectiveHeight * 0.32))}
                                displayValue={showBarcodeText}
                            />
                        </div>
                    )}
                </div>
            )}

            {showPrice && (
                <div
                    className={`w-full font-black text-slate-950 tracking-tight leading-tight ${
                        priceSize === 'xlarge'
                            ? 'text-base font-black text-indigo-950'
                            : priceSize === 'large'
                            ? 'text-sm font-black'
                            : 'text-xs font-bold'
                    }`}
                >
                    <span>{pricePrefix}</span>
                    <span>{formattedPrice}</span>
                </div>
            )}

            {showCustomNote && customNoteText && (
                <div className="w-full text-[7.5px] font-semibold text-slate-500 uppercase tracking-tighter truncate mt-0.5">
                    {customNoteText}
                </div>
            )}
        </div>
    );
};

export default LabelCardContent;
