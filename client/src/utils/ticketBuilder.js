/**
 * Generador centralizado del HTML exacto del ticket POS (72mm).
 * Mantiene intactas las dimensiones, tipografia y secciones contables/DTE del sistema.
 */

export function buildTicketHtml({
    sale,
    currentCompany,
    user,
    sellerSession,
    branchAddr = '',
    origin = window.location.origin,
    autoBrowserPrint = false
}) {
    const qrUrl = sale?.dte?.codigo_generacion
        ? `${origin}/api/print-agent/qr?data=${encodeURIComponent(origin + '/dte?codigo=' + encodeURIComponent(sale.dte.codigo_generacion))}`
        : '';

    const now = new Date();
    const fechaStr = now.toLocaleDateString('es-SV');
    const horaStr = now.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const items = Array.isArray(sale?.items) ? sale.items : [];
    const itemsHtml = items.map(item => {
        const precio = parseFloat(item.precio);
        const cantidad = parseFloat(item.cantidad);
        const descuento = parseFloat(item.descuento || 0);
        const showPrice = precio !== 0 && (cantidad * precio - descuento) !== 0;
        return `
            <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
                <div style="flex: 1;">${item.nombre}</div>
            </div>
            ${showPrice ? `
            <div style="text-align: right; font-size: 11px;">
                ${cantidad} x $${precio.toFixed(2)}
                ${descuento > 0 ? ` (-$${descuento.toFixed(2)})` : ''}
                = $${(cantidad * precio - descuento).toFixed(2)}
            </div>` : ''}
            ${item.promoApplied && descuento > 0 ? `
            <div style="font-size: 9px; color: #047857; margin-left: 8px; font-weight: bold;">
                ↳ 🏷️ PROMO ${item.promoApplied.name.toUpperCase()}: -$${descuento.toFixed(2)}
            </div>` : ''}
        `;
    }).join('');

    const totals = sale?.totals || {};
    const printTriggerAttrs = autoBrowserPrint
        ? ' onload="setTimeout(() => { window.print(); window.close(); }, 200);" onerror="setTimeout(() => { window.print(); window.close(); }, 200);"'
        : '';

    return `
        <html>
            <head>
                <meta charset="utf-8" />
                <title>Ticket de Venta</title>
                <style>
                    @page { margin: 0; }
                    body { width: 72mm; font-family: 'Courier New', monospace; font-size: 11px; font-weight: 600; margin: 0; padding: 5px 4px 5px 7px; }
                    .center { text-align: center; }
                    .bold { font-weight: bold; }
                    .dashed { border-top: 1px dashed #000; margin: 4px 0; }
                    .flex-between { display: flex; justify-content: space-between; }
                </style>
            </head>
            <body>
                <div class="center bold" style="font-size: 14px;">${currentCompany?.razon_social || user?.company_name || 'EMPRESA'}</div>
                ${sellerSession?.branch_name ? `<div class="center" style="font-size: 10px;">${sellerSession.branch_name}</div>` : ''}
                ${branchAddr ? `<div class="center" style="font-size: 8px;">${branchAddr}</div>` : ''}
                <div class="center" style="font-size: 9px;">NIT: ${currentCompany?.nit || ''} | NRC: ${currentCompany?.nrc || ''}</div>
                <div class="dashed"></div>
                <div class="flex-between"><span>TIPO DTE:</span><span>${sale?.tipoDteName || 'FACTURA'}</span></div>
                <div class="flex-between"><span>N° CONTROL:</span><span style="font-size: 9px;">${sale?.dte?.numero_control || '---'}</span></div>
                <div class="flex-between"><span>CÓDIGO GENERACIÓN:</span><span style="font-size: 7px;">${sale?.dte?.codigo_generacion || '---'}</span></div>
                ${sale?.dte?.sello_recepcion ? `<div class="flex-between"><span>SELLO:</span><span style="font-size: 7px;">${sale.dte.sello_recepcion}</span></div>` : ''}
                ${sale?.dte?.contingency || sale?.contingency ? `
                <div style="border: 2px solid #000; padding: 4px 2px; margin: 5px 0; text-align: center;">
                    <div class="bold" style="font-size: 10px; letter-spacing: 1px; color: #000;">
                        *** EMITIDO EN CONTINGENCIA ***
                    </div>
                    <div style="font-size: 8px; margin-top: 2px; color: #000; font-weight: bold;">
                        TRANSMISI&Oacute;N DIFERIDA A HACIENDA
                    </div>
                </div>` : ''}
                <div class="flex-between"><span>FECHA:</span><span>${fechaStr}</span></div>
                <div class="flex-between"><span>HORA:</span><span>${horaStr}</span></div>
                <div class="dashed"></div>
                <div><span class="bold">CLIENTE:</span> ${sale?.customer?.nombre || 'CONSUMIDOR FINAL'}</div>
                ${sale?.customer?.nit ? `<div><span class="bold">NIT:</span> ${sale.customer.nit}</div>` : ''}
                ${sale?.customer?.nrc ? `<div><span class="bold">NRC:</span> ${sale.customer.nrc}</div>` : ''}
                ${(sale?.vehicle_plate || sale?.fleet?.placa) ? `<div><span class="bold">PLACA:</span> ${sale.vehicle_plate || sale.fleet.placa}</div>` : ''}
                ${(sale?.transporter_name || sale?.fleet?.motorista) ? `<div><span class="bold">MOTORISTA:</span> ${sale.transporter_name || sale.fleet.motorista}</div>` : ''}
                <div class="dashed"></div>

                <div class="flex-between bold">
                    <div style="width: 50%;">DESCRIPCION</div>
                    <div>CANT.</div>
                    <div>PRECIO</div>
                    <div>SUBTOTAL</div>
                </div>

                <div class="dashed"></div>

                ${itemsHtml}

                <div class="dashed"></div>

                <div class="flex-between">
                    <div>TOTAL GRAVADAS</div>
                    <div>$${Number(totals.viewGravadas || 0).toFixed(2)}</div>
                </div>
                <div class="flex-between">
                    <div>TOTAL IVA</div>
                    <div>$${Number(totals.viewIva || 0).toFixed(2)}</div>
                </div>
                <div class="flex-between">
                    <div>TOTAL EXENTAS</div>
                    <div>$${Number(totals.exento || 0).toFixed(2)}</div>
                </div>
                <div class="flex-between">
                    <div>VENTAS NO SUJETAS</div>
                    <div>$${Number(totals.noSujeto || 0).toFixed(2)}</div>
                </div>
                ${parseFloat(totals.totalItemDiscounts || 0) > 0 ? `
                <div class="flex-between bold" style="color: #b91c1c;">
                    <div>DESCUENTOS ÍTEMS</div>
                    <div>-$${parseFloat(totals.totalItemDiscounts).toFixed(2)}</div>
                </div>` : ''}
                ${parseFloat(sale?.descuento_general || 0) > 0 ? `
                <div class="flex-between bold" style="color: #b91c1c;">
                    <div>DESCUENTO GENERAL</div>
                    <div>-$${parseFloat(sale.descuento_general).toFixed(2)}</div>
                </div>` : ''}
                ${Number(totals.cotrans || 0) > 0 ? `
                <div class="flex-between">
                    <div>COTRANS</div>
                    <div>$${Number(totals.cotrans).toFixed(2)}</div>
                </div>` : ''}
                ${Number(totals.fovial || 0) > 0 ? `
                <div class="flex-between">
                    <div>FOVIAL</div>
                    <div>$${Number(totals.fovial).toFixed(2)}</div>
                </div>` : ''}
                ${Number(totals.retencion || 0) > 0 ? `
                <div class="flex-between bold" style="color: #b91c1c;">
                    <div>(-) RETENCIÓN IVA (1%)</div>
                    <div>-$${parseFloat(totals.retencion).toFixed(2)}</div>
                </div>` : ''}
                ${Number(totals.percepcion || 0) > 0 ? `
                <div class="flex-between bold">
                    <div>(+) PERCEPCIÓN IVA (1%)</div>
                    <div>+$${parseFloat(totals.percepcion).toFixed(2)}</div>
                </div>` : ''}
                <div class="flex-between bold" style="font-size: 1.2em; margin-top: 5px;">
                    <div>TOTAL A PAGAR</div>
                    <div>$${Number(totals.total || 0).toFixed(2)}</div>
                </div>

                <div class="dashed"></div>

                <div class="center">ATENDIDO POR : ${sale?.seller || 'SISTEMA'}</div>
                <div class="center">GRACIAS POR SU COMPRA</div>

                <div class="dashed"></div>

                <div class="center" style="margin-top: 10px;">
                    <div style="margin-bottom: 5px;">DESCARGUE SU DTE</div>
                    ${qrUrl
                        ? `<img src="${qrUrl}" style="width: 120px; height: 120px;"${printTriggerAttrs} />`
                        : `<div style="font-size: 9px; color: #555;">DTE sin código de generación</div>${autoBrowserPrint ? '<script>setTimeout(() => { window.print(); window.close(); }, 200);</script>' : ''}`
                    }
                </div>

                <div style="height: 30px;"></div>
            </body>
        </html>
    `;
}

/**
 * Abre una ventana emergente del navegador para probar impresión 72mm cuando el agente local no está instalado.
 */
export function openBrowserTestPrint({ companyName = 'SIPE WEB NOVASAAS' } = {}) {
    const now = new Date();
    const fechaStr = now.toLocaleDateString('es-SV');
    const horaStr = now.toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    const html = `
        <html>
            <head>
                <meta charset="utf-8" />
                <title>Prueba de Ticket POS</title>
                <style>
                    @page { margin: 0; }
                    body { width: 72mm; font-family: 'Courier New', monospace; font-size: 11px; font-weight: 600; margin: 0; padding: 5px 4px 5px 7px; }
                    .center { text-align: center; }
                    .bold { font-weight: bold; }
                    .dashed { border-top: 1px dashed #000; margin: 4px 0; }
                    .flex-between { display: flex; justify-content: space-between; }
                </style>
            </head>
            <body>
                <div class="center bold" style="font-size: 14px;">${companyName}</div>
                <div class="center" style="font-size: 10px;">PRUEBA DE IMPRESIÓN (NAVEGADOR)</div>
                <div class="dashed"></div>
                <div class="flex-between"><span>ANCHO TICKET:</span><span>72mm</span></div>
                <div class="flex-between"><span>FECHA:</span><span>${fechaStr}</span></div>
                <div class="flex-between"><span>HORA:</span><span>${horaStr}</span></div>
                <div class="dashed"></div>
                <div class="center bold" style="padding: 6px 0;">TICKET DE PRUEBA 72mm</div>
                <div class="center" style="font-size: 9px;">Para imprimir automático sin diálogo, instale el Agente Local de Impresión.</div>
                <div class="dashed"></div>
                <div style="border: 1px solid #000; text-align: center; padding: 2px 0; font-size: 9px;">|&lt;----- CALIBRACION 72mm -----&gt;|</div>
                <div style="height: 25px;"></div>
                <script>
                    setTimeout(function () { window.print(); }, 200);
                </script>
            </body>
        </html>
    `;

    const win = window.open('', '_blank', 'width=400,height=600');
    if (!win) return false;
    win.document.write(html);
    win.document.close();
    return true;
}
