const { reportPdfHelper, resolveCompanyInfo } = require('./pdfUtils');

function buildAnnexSections(data) {
    return [
        {
            key: 'remesas',
            title: '1. REMESAS BANCARIAS',
            items: data.remesas || [],
            sumField: 'monto',
            columns: [
                { label: 'DOCUMENTO', w: 100, getValue: it => it.documento || '—' },
                { label: 'DESPACHADOR', w: 180, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'TIPO DE OPERACIÓN', w: 172, getValue: it => it.tipo_operacion || '—' },
                { label: 'MONTO', w: 100, getValue: it => it.monto, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'gastos',
            title: '2. GASTOS DE TURNO',
            items: data.gastos || [],
            sumField: 'valor',
            columns: [
                { label: 'RUBRO', w: 90, getValue: it => it.rubro_nombre || it.rubro || '—' },
                { label: 'DOCUMENTO', w: 75, getValue: it => it.documento || '—' },
                { label: 'PROVEEDOR', w: 105, getValue: it => it.proveedor || it.proveedor_nombre || '—' },
                { label: 'DESPACHADOR', w: 95, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'DESCRIPCIÓN / COMENTARIO', w: 112, getValue: it => it.comentario || it.descripcion || '—' },
                { label: 'VALOR', w: 75, getValue: it => it.valor, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'creditos',
            title: '3. VENTAS A CRÉDITO',
            items: data.creditos || [],
            sumField: 'monto',
            columns: [
                { label: 'DOCUMENTO', w: 70, getValue: it => it.documento || it.comprobante || '—' },
                { label: 'CLIENTE', w: 162, getValue: it => it.cliente || it.cliente_nombre || it.cliente_nombre_db || '—' },
                { label: 'COMBUSTIBLE / PRODUCTO', w: 90, getValue: it => it.producto || it.producto_descripcion || it.producto_nombre_db || '—' },
                { label: 'DESPACHADOR', w: 95, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'GALONES', w: 42, getValue: it => it.cantidad || it.galones || 0, format: 'qty', align: 'right' },
                { label: 'PRECIO', w: 38, getValue: it => it.precio || 0, format: 'money', align: 'right' },
                { label: 'TOTAL', w: 55, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'cupones',
            title: '4. CUPONES',
            items: data.cupones || [],
            sumField: 'monto',
            columns: [
                { label: 'NO. CUPÓN', w: 85, getValue: it => it.cupon || '—' },
                { label: 'DISTRIBUIDORA', w: 130, getValue: it => it.distribuidora || it.distribuidora_nombre || '—' },
                { label: 'PRODUCTO', w: 120, getValue: it => it.producto || it.producto_descripcion || it.producto_nombre || '—' },
                { label: 'DESPACHADOR', w: 127, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'MONTO', w: 90, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'descuentos',
            title: '5. DESCUENTOS',
            items: data.descuentos || [],
            sumField: 'total',
            columns: [
                { label: 'DOCUMENTO', w: 75, getValue: it => it.documento || '—' },
                { label: 'CLIENTE', w: 147, getValue: it => it.cliente || it.cliente_nombre || it.cliente_nombre_db || '—' },
                { label: 'PRODUCTO', w: 105, getValue: it => it.producto || it.producto_descripcion || it.producto_nombre_db || '—' },
                { label: 'DESPACHADOR', w: 95, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'GALONES', w: 40, getValue: it => it.cantidad || 0, format: 'qty', align: 'right' },
                { label: 'DESC./GALÓN', w: 40, getValue: it => it.valor || 0, format: 'money', align: 'right' },
                { label: 'TOTAL', w: 50, getValue: it => it.total || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'adelantos',
            title: '6. ADELANTOS DE EMPLEADOS',
            items: data.adelantos || [],
            sumField: 'monto',
            columns: [
                { label: 'EMPLEADO', w: 220, getValue: it => it.empleado || '—' },
                { label: 'DESPACHADOR', w: 212, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'MONTO', w: 120, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'tarjetas',
            title: '7. PAGOS CON TARJETAS (POS)',
            items: data.tarjetas || [],
            sumField: 'monto',
            columns: [
                { label: 'NO. TARJETA', w: 115, getValue: it => it.num_tarjeta || it.numero_tarjeta || '—' },
                { label: 'AUTORIZACIÓN', w: 105, getValue: it => it.num_autorizacion || it.numero_autorizacion || '—' },
                { label: 'DESPACHADOR', w: 232, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'MONTO', w: 100, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ],
            compactColumns: [
                { label: 'NO. TARJETA', w: 58, getValue: it => it.num_tarjeta || it.numero_tarjeta || '—' },
                { label: 'AUTORIZ.', w: 55, getValue: it => it.num_autorizacion || it.numero_autorizacion || '—' },
                { label: 'DESPACHADOR', w: 103, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'MONTO', w: 55, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'cheques',
            title: '8. CHEQUES',
            items: data.cheques || [],
            sumField: 'monto',
            columns: [
                { label: 'NO. CHEQUE', w: 85, getValue: it => it.numero_cheque || it.num_cheque || '—' },
                { label: 'BANCO', w: 120, getValue: it => it.banco || '—' },
                { label: 'DESPACHADOR', w: 130, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'TIPO DE OPERACIÓN', w: 127, getValue: it => it.tipo_operacion === 'recuperacion_credito' ? 'Recup. Crédito' : 'Venta Combustible' },
                { label: 'MONTO', w: 90, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'vales',
            title: '9. VALES Y ÓRDENES DE DESPACHO',
            items: data.vales || [],
            sumField: 'monto',
            columns: [
                { label: 'DOCUMENTO', w: 60, getValue: it => it.documento || '—' },
                { label: 'CLIENTE', w: 135, getValue: it => it.cliente || it.cliente_nombre || it.cliente_nombre_db || '—' },
                { label: 'PRODUCTO', w: 85, getValue: it => it.producto || it.producto_descripcion || it.producto_nombre_db || '—' },
                { label: 'DESPACHADOR', w: 85, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'PLACA', w: 52, getValue: it => it.placa || '—' },
                { label: 'CANTIDAD', w: 40, getValue: it => it.cantidad || 0, format: 'qty', align: 'right' },
                { label: 'PRECIO', w: 40, getValue: it => it.precio || 0, format: 'money', align: 'right' },
                { label: 'TOTAL', w: 55, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'anticipos_desp',
            title: '10. ANTICIPOS DESPACHADOS',
            items: data.anticipos_desp || data.anticiposDesp || [],
            sumField: 'monto',
            columns: [
                { label: 'DOCUMENTO', w: 60, getValue: it => it.documento || '—' },
                { label: 'CLIENTE', w: 135, getValue: it => it.cliente || it.cliente_nombre || it.cliente_nombre_db || '—' },
                { label: 'PRODUCTO', w: 85, getValue: it => it.producto || it.producto_descripcion || it.producto_nombre_db || '—' },
                { label: 'DESPACHADOR', w: 85, getValue: it => it.despachador || it.despachador_descripcion || '—' },
                { label: 'PLACA', w: 52, getValue: it => it.placa || '—' },
                { label: 'CANTIDAD', w: 40, getValue: it => it.cantidad || 0, format: 'qty', align: 'right' },
                { label: 'PRECIO', w: 40, getValue: it => it.precio || 0, format: 'money', align: 'right' },
                { label: 'TOTAL', w: 55, getValue: it => it.monto || 0, format: 'money', align: 'right' }
            ]
        },
        {
            key: 'lubricantes',
            title: '11. VENTAS Y LECTURAS DE LUBRICANTES',
            items: (data.lubricantes || []).filter(it => (parseFloat(it.stock_final ?? it.lectura_final ?? 0) || 0) > 0 || (parseFloat(it.cantidad ?? it.ventas ?? 0) || 0) > 0),
            sumField: 'total',
            columns: [
                { label: 'CÓDIGO', w: 55, getValue: it => it.codigo || it.producto_codigo || '—' },
                { label: 'DESCRIPCIÓN', w: 162, getValue: it => it.producto || it.producto_descripcion || '—' },
                { label: 'LECT. ANT.', w: 47, getValue: it => it.stock_inicial || it.lectura_inicial || 0, format: 'qty', align: 'right' },
                { label: 'RECARGA', w: 40, getValue: it => it.recarga || 0, format: 'qty', align: 'right' },
                { label: 'LECT. ACT.', w: 47, getValue: it => it.stock_final || it.lectura_final || 0, format: 'qty', align: 'right' },
                { label: 'VENTAS', w: 46, getValue: it => it.cantidad || it.ventas || 0, format: 'qty', align: 'right' },
                { label: 'PRECIO', w: 55, getValue: it => it.precio || 0, format: 'money', align: 'right' },
                { label: 'TOTAL', w: 100, getValue: it => it.total || 0, format: 'money', align: 'right' }
            ]
        }
    ];
}

function groupTarjetasByPos(items) {
    const map = new Map();
    for (const it of items) {
        const name = String(it.tipo_pos || it.tipo_pos_nombre || 'SIN TIPO').trim() || 'SIN TIPO';
        if (!map.has(name)) map.set(name, []);
        map.get(name).push(it);
    }
    const groups = Array.from(map.entries()).map(([name, groupItems]) => ({
        name,
        items: groupItems,
        subtotal: groupItems.reduce((s, x) => s + (parseFloat(x.monto) || 0), 0)
    }));
    groups.sort((a, b) => {
        const aUnk = a.name.toUpperCase() === 'SIN TIPO';
        const bUnk = b.name.toUpperCase() === 'SIN TIPO';
        if (aUnk !== bUnk) return aUnk ? 1 : -1;
        return a.name.localeCompare(b.name, 'es');
    });

    const virtualRows = [];
    for (const g of groups) {
        virtualRows.push({ type: 'pos_header', name: g.name, count: g.items.length });
        for (const item of g.items) virtualRows.push({ type: 'item', item });
        virtualRows.push({ type: 'pos_subtotal', name: g.name, count: g.items.length, subtotal: g.subtotal });
    }
    return { groups, virtualRows };
}

function drawBannerAndTableHeader(doc, startX, width, y, titleText, columns, showBanner = true, fontSize = 6.5) {
    let cy = y;
    if (showBanner) {
        doc.rect(startX, cy, width, 14).fill('#0f172a');
        doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#ffffff');
        doc.text(titleText, startX + 6, cy + 3.5, { width: width - 12, lineBreak: false });
        cy += 15;
    }
    doc.rect(startX, cy, width, 13).fill('#f1f5f9');
    doc.fontSize(Math.min(6.5, fontSize)).font('Helvetica-Bold').fillColor('#0f172a');
    let hx = startX;
    for (const col of columns) {
        const align = col.align || 'left';
        const padX = align === 'right' ? hx : hx + 2;
        const w = align === 'right' ? col.w - 2 : col.w - 4;
        doc.text(col.label, padX, cy + 3.2, { width: w, align, lineBreak: false });
        hx += col.w;
    }
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(startX, cy + 13).lineTo(startX + width, cy + 13).stroke();
    return cy + 14;
}

function drawDataRow(doc, x, y, width, columns, item, rowIdx, rowH, fontSize, padY) {
    if (rowIdx % 2 === 1) doc.rect(x, y, width, rowH).fill('#f8fafc');
    doc.fontSize(fontSize).font('Helvetica').fillColor('#1e293b');
    let rx = x;
    for (const col of columns) {
        const rawVal = col.getValue ? col.getValue(item) : item[col.accessor];
        const align = col.align || 'left';
        const padX = align === 'right' ? rx : rx + 2;
        const w = align === 'right' ? col.w - 2 : col.w - 4;
        if (col.format === 'money') {
            doc.text(reportPdfHelper.fmt(rawVal), padX, y + padY, { width: w, align: 'right', lineBreak: false });
        } else if (col.format === 'qty') {
            const qStr = Number(rawVal || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            doc.text(qStr, padX, y + padY, { width: w, align: 'right', lineBreak: false });
        } else {
            const textStr = reportPdfHelper.fitText(doc, String(rawVal ?? '—'), w);
            doc.text(textStr, padX, y + padY, { width: w, align, lineBreak: false });
        }
        rx += col.w;
    }
    doc.strokeColor('#f1f5f9').lineWidth(0.4).moveTo(x, y + rowH).lineTo(x + width, y + rowH).stroke();
}

function getTarjetasSummaryHeight(groupsCount) {
    const dataRows = Math.max(1, groupsCount > 1 ? Math.ceil(groupsCount / 2) : 1);
    return 4 + 12 + (dataRows * 10) + 3 + 14 + 4;
}

function drawTarjetasSummary(doc, startX, pageW, y, groups, totalTarjetas, totalCount) {
    let cy = y + 4;
    doc.rect(startX, cy, pageW, 12).fill('#334155');
    doc.fontSize(6.5).font('Helvetica-Bold').fillColor('#ffffff');
    doc.text('RESUMEN POR POS', startX + 6, cy + 2.5, { width: pageW - 12, lineBreak: false });
    cy += 12;

    const twoCols = groups.length > 1;
    const colW = twoCols ? (pageW - 10) / 2 : pageW;
    const mid = twoCols ? Math.ceil(groups.length / 2) : groups.length;
    const halves = twoCols ? [groups.slice(0, mid), groups.slice(mid)] : [groups];

    let maxSubY = cy;
    halves.forEach((list, halfIdx) => {
        const ox = startX + halfIdx * (colW + 10);
        let sy = cy;
        list.forEach((g, idx) => {
            if (idx % 2 === 1) doc.rect(ox, sy, colW, 10).fill('#f8fafc');
            doc.fontSize(6.2).font('Helvetica-Bold').fillColor('#1e293b');
            doc.text(reportPdfHelper.fitText(doc, g.name.toUpperCase(), colW - 95), ox + 4, sy + 2, { width: colW - 95, lineBreak: false });
            doc.font('Helvetica').fillColor('#475569');
            doc.text(`${g.items.length} trans.`, ox + colW - 90, sy + 2, { width: 35, align: 'right', lineBreak: false });
            doc.font('Helvetica-Bold').fillColor('#0f172a');
            doc.text(reportPdfHelper.fmt(g.subtotal), ox + colW - 53, sy + 2, { width: 49, align: 'right', lineBreak: false });
            doc.strokeColor('#f1f5f9').lineWidth(0.4).moveTo(ox, sy + 10).lineTo(ox + colW, sy + 10).stroke();
            sy += 10;
        });
        if (sy > maxSubY) maxSubY = sy;
    });

    cy = maxSubY + 3;
    doc.rect(startX, cy, pageW, 14).fill('#e2e8f0');
    doc.strokeColor('#0f172a').lineWidth(0.8).moveTo(startX, cy).lineTo(startX + pageW, cy).stroke();
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0f172a');
    doc.text(`TOTAL TARJETAS (${totalCount} TRANSACCIONES):`, startX + 6, cy + 3, { width: pageW - 120, lineBreak: false });
    doc.text(reportPdfHelper.fmt(totalTarjetas), startX, cy + 3, { width: pageW - 6, align: 'right', lineBreak: false });
    doc.strokeColor('#0f172a').lineWidth(0.8).moveTo(startX, cy + 14).lineTo(startX + pageW, cy + 14).stroke();
    return cy + 18;
}

function renderTarjetasSection({ doc, sec, company, title, periodText, subtitle, startX, pageW, yBottomLimit, singlePagePerSection, initialY }) {
    const { groups, virtualRows } = groupTarjetasByPos(sec.items);
    const totalTarjetas = groups.reduce((s, g) => s + g.subtotal, 0);
    const summaryH = getTarjetasSummaryHeight(groups.length);
    const availableDetailH = yBottomLimit - initialY - summaryH;
    const useTwoCols = singlePagePerSection && virtualRows.length * 8.2 > availableDetailH;

    const drawVirtualRow = (x, y, width, columns, vr, rowIdx, rowH, fontSize, padY) => {
        if (vr.type === 'pos_header') {
            doc.rect(x, y, width, rowH).fill('#e2e8f0');
            doc.fontSize(fontSize).font('Helvetica-Bold').fillColor('#0f172a');
            const label = reportPdfHelper.fitText(doc, `POS: ${vr.name.toUpperCase()} (${vr.count} trans.)`, width - 8);
            doc.text(label, x + 4, y + padY, { width: width - 8, lineBreak: false });
        } else if (vr.type === 'pos_subtotal') {
            doc.rect(x, y, width, rowH).fill('#f1f5f9');
            doc.strokeColor('#cbd5e1').lineWidth(0.4).moveTo(x, y).lineTo(x + width, y).stroke();
            doc.fontSize(fontSize).font('Helvetica-Bold').fillColor('#0f172a');
            const labelW = Math.max(40, width - 66);
            doc.text(reportPdfHelper.fitText(doc, `SUBTOTAL ${vr.name.toUpperCase()} (${vr.count}):`, labelW), x + 4, y + padY, { width: labelW, lineBreak: false });
            doc.text(reportPdfHelper.fmt(vr.subtotal), x, y + padY, { width: width - 3, align: 'right', lineBreak: false });
            doc.strokeColor('#cbd5e1').lineWidth(0.4).moveTo(x, y + rowH).lineTo(x + width, y + rowH).stroke();
        } else {
            drawDataRow(doc, x, y, width, columns, vr.item, rowIdx, rowH, fontSize, padY);
        }
    };

    if (useTwoCols) {
        const subColW = 271;
        const rightX = startX + subColW + 10;
        let splitIdx = Math.ceil(virtualRows.length / 2);
        if (splitIdx > 1 && virtualRows[splitIdx - 1]?.type === 'pos_header') splitIdx--;
        else if (splitIdx < virtualRows.length - 1 && virtualRows[splitIdx]?.type === 'pos_subtotal') splitIdx++;

        const leftRows = virtualRows.slice(0, splitIdx);
        const rightRows = virtualRows.slice(splitIdx);
        const maxPerCol = Math.max(leftRows.length, rightRows.length, 1);
        const rowH = Math.min(10.5, Math.max(4.4, Math.floor((availableDetailH / maxPerCol) * 10) / 10));
        const fontSize = Math.min(6.2, Math.max(4.1, Number((rowH * 0.72).toFixed(2))));
        const padY = Math.max(0.4, (rowH - fontSize * 1.15) / 2);

        const bannerY = initialY - 29;
        drawBannerAndTableHeader(doc, startX, pageW, bannerY, `${sec.title} (${sec.items.length} registros)`, sec.compactColumns, true, fontSize);
        drawBannerAndTableHeader(doc, rightX, subColW, bannerY + 15, '', sec.compactColumns, false, fontSize);

        let ly = initialY;
        leftRows.forEach((vr, i) => { drawVirtualRow(startX, ly, subColW, sec.compactColumns, vr, i, rowH, fontSize, padY); ly += rowH; });
        let ry = initialY;
        rightRows.forEach((vr, i) => { drawVirtualRow(rightX, ry, subColW, sec.compactColumns, vr, i, rowH, fontSize, padY); ry += rowH; });

        const endY = Math.max(ly, ry);
        doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(startX + subColW + 5, bannerY + 15).lineTo(startX + subColW + 5, endY).stroke();
        return drawTarjetasSummary(doc, startX, pageW, endY, groups, totalTarjetas, sec.items.length);
    }

    const rowH = singlePagePerSection
        ? Math.min(11, Math.max(5.0, Math.floor((availableDetailH / Math.max(1, virtualRows.length)) * 10) / 10))
        : 11;
    const fontSize = Math.min(6.5, Math.max(4.5, Number((rowH * 0.66).toFixed(2))));
    const padY = Math.max(0.6, (rowH - fontSize * 1.15) / 2);

    let cy = drawBannerAndTableHeader(doc, startX, pageW, initialY - 29, `${sec.title} (${sec.items.length} registro${sec.items.length === 1 ? '' : 's'})`, sec.columns, true, 6.5);
    let itemIdx = 0;
    for (const vr of virtualRows) {
        if (!singlePagePerSection && cy + rowH > 700) {
            doc.addPage();
            const hy = reportPdfHelper.renderHeader(doc, company, `${title} — ${sec.title} (CONTINUACIÓN)`, periodText, 'portrait', subtitle);
            cy = drawBannerAndTableHeader(doc, startX, pageW, hy, `${sec.title} (Continuación)`, sec.columns, true, 6.5);
        }
        drawVirtualRow(startX, cy, pageW, sec.columns, vr, itemIdx, rowH, fontSize, padY);
        if (vr.type === 'item') itemIdx++;
        cy += rowH;
    }

    if (!singlePagePerSection && cy + summaryH > 735) {
        doc.addPage();
        cy = reportPdfHelper.renderHeader(doc, company, `${title} — ${sec.title} (RESUMEN POS)`, periodText, 'portrait', subtitle);
    }
    return drawTarjetasSummary(doc, startX, pageW, cy, groups, totalTarjetas, sec.items.length);
}

function renderStandardSection({ doc, sec, secTotal, company, title, periodText, subtitle, startX, pageW, yBottomLimit, singlePagePerSection, initialY }) {
    const totalRowH = 17;
    const availableH = yBottomLimit - initialY - totalRowH;
    let rowH = 11;
    let fontSize = 6.5;
    if (singlePagePerSection && sec.items.length * 11 > availableH) {
        rowH = Math.max(4.8, Math.floor((availableH / sec.items.length) * 10) / 10);
        fontSize = Math.min(6.5, Math.max(4.3, Number((rowH * 0.68).toFixed(2))));
    }
    const padY = Math.max(0.5, (rowH - fontSize * 1.15) / 2);

    let cy = drawBannerAndTableHeader(doc, startX, pageW, initialY - 29, `${sec.title} (${sec.items.length} registro${sec.items.length === 1 ? '' : 's'})`, sec.columns, true, 6.5);
    sec.items.forEach((item, idx) => {
        if (!singlePagePerSection && cy + rowH > 700) {
            doc.addPage();
            const hy = reportPdfHelper.renderHeader(doc, company, `${title} — ${sec.title} (CONTINUACIÓN)`, periodText, 'portrait', subtitle);
            cy = drawBannerAndTableHeader(doc, startX, pageW, hy, `${sec.title} (Continuación)`, sec.columns, true, 6.5);
        }
        drawDataRow(doc, startX, cy, pageW, sec.columns, item, idx, rowH, fontSize, padY);
        cy += rowH;
    });

    doc.rect(startX, cy + 1, pageW, 13).fill('#f1f5f9');
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(startX, cy + 1).lineTo(startX + pageW, cy + 1).stroke();
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#0f172a');
    doc.text(`TOTAL ${sec.title}:`, startX + 6, cy + 4, { width: pageW - 110, lineBreak: false });
    doc.text(reportPdfHelper.fmt(secTotal), startX, cy + 4, { width: pageW - 4, align: 'right', lineBreak: false });
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(startX, cy + 14).lineTo(startX + pageW, cy + 14).stroke();
    return cy + 18;
}

const generateCloseoutConsolidatedAnnexesPDF = async (data) => {
    const { doc, getBuffer } = reportPdfHelper.createPdfDocument('portrait');
    const company = await resolveCompanyInfo(data);
    const c = data.closeout || {};
    const titlePrefix = 'DETALLE DE CIERRE';
    const periodText = data.periodTextOverride || `TURNO #${c.numero_turno ?? '—'}    |    FECHA: ${reportPdfHelper.formatDate(c.fecha_turno)}`;
    const subtitle = `SUCURSAL: ${c.branch_name || data.branch_name || 'TODAS'}    |    BOMBERO/CAJERO: ${c.vendedor_nombre || '—'}    |    ESTADO: ${(c.estado || 'CERRADO').toUpperCase()}`;
    const singlePagePerSection = data.singlePagePerSection !== undefined ? Boolean(data.singlePagePerSection) : !data.periodTextOverride;

    const startX = 30;
    const pageW = 552;
    const yBottomLimit = data.sectionFilter ? 722 : 748;
    const sections = buildAnnexSections(data);
    const activeSections = data.sectionFilter
        ? sections.filter(s => s.key === data.sectionFilter || s.key === data.sectionFilter.replace(/s$/, '') || (data.sectionFilter === 'anticipos' && s.key === 'anticipos_desp') || s.title.toLowerCase().includes(data.sectionFilter.toLowerCase()))
        : sections;

    const summaryRows = [];
    let grandTotalMonto = 0;
    let totalItemsGlobal = 0;
    let renderedSectionsCount = 0;
    let currentY = 0;

    for (const sec of activeSections) {
        const secTotal = sec.items.reduce((s, it) => s + (parseFloat(it[sec.sumField]) || 0), 0);
        summaryRows.push({ title: sec.title.replace(/^\d+\.\s*/, ''), count: sec.items.length, total: secTotal });
        grandTotalMonto += secTotal;
        totalItemsGlobal += sec.items.length;
        if (sec.items.length === 0) continue;

        renderedSectionsCount++;
        if (renderedSectionsCount > 1) doc.addPage();
        const headerEndY = reportPdfHelper.renderHeader(doc, company, `${titlePrefix} — ${sec.title}`, periodText, 'portrait', subtitle);
        const tableStartY = headerEndY + 29;
        const renderer = sec.key === 'tarjetas' ? renderTarjetasSection : renderStandardSection;
        currentY = renderer({
            doc, sec, secTotal, company, title: titlePrefix, periodText, subtitle,
            startX, pageW, yBottomLimit, singlePagePerSection, initialY: tableStartY
        });
    }

    if (data.sectionFilter) {
        if (renderedSectionsCount === 0) {
            const filterSec = activeSections[0];
            currentY = reportPdfHelper.renderHeader(doc, company, `${titlePrefix} — ${filterSec?.title || 'ANEXO OPERATIVO'}`, periodText, 'portrait', subtitle);
            doc.rect(startX, currentY, pageW, 22).fill('#f8fafc');
            doc.fontSize(7.5).font('Helvetica-Oblique').fillColor('#64748b');
            doc.text('No se registraron movimientos en este anexo durante este turno.', startX + 12, currentY + 7, { lineBreak: false });
            currentY += 30;
        }
        reportPdfHelper.renderClosingFooter(doc, startX, currentY + 4, totalItemsGlobal, 'Registros');
        reportPdfHelper.renderPageNumbers(doc);
        doc.end();
        return await getBuffer();
    }

    if (renderedSectionsCount === 0) {
        currentY = reportPdfHelper.renderHeader(doc, company, 'DETALLE DE CIERRE DE TURNO - ANEXOS OPERATIVOS', periodText, 'portrait', subtitle);
        doc.rect(startX, currentY, pageW, 22).fill('#f8fafc');
        doc.fontSize(7.5).font('Helvetica-Oblique').fillColor('#64748b');
        doc.text('No se registraron movimientos en los anexos u operaciones detalladas durante este turno.', startX + 12, currentY + 7, { lineBreak: false });
        currentY += 30;
    } else {
        doc.addPage();
        currentY = reportPdfHelper.renderHeader(doc, company, 'DETALLE DE CIERRE — RESUMEN CONSOLIDADO DE ANEXOS', periodText, 'portrait', subtitle);
    }

    doc.rect(startX, currentY, pageW, 15).fill('#334155');
    doc.fontSize(8).font('Helvetica-Bold').fillColor('#ffffff');
    doc.text('RESUMEN CONSOLIDADO DE ANEXOS LIQUIDADOS DEL TURNO', startX + 6, currentY + 3.5, { lineBreak: false });
    currentY += 16;

    const colW = (pageW - 10) / 2;
    const midIdx = Math.ceil(summaryRows.length / 2);
    const renderSummaryCol = (rows, ox) => {
        let sy = currentY;
        doc.rect(ox, sy, colW, 12).fill('#f1f5f9');
        doc.fontSize(6.5).font('Helvetica-Bold').fillColor('#0f172a');
        doc.text('CONCEPTO', ox + 4, sy + 2.5, { lineBreak: false });
        doc.text('REG.', ox + colW - 90, sy + 2.5, { width: 30, align: 'center', lineBreak: false });
        doc.text('TOTAL', ox + colW - 55, sy + 2.5, { width: 50, align: 'right', lineBreak: false });
        sy += 13;
        rows.forEach((r, idx) => {
            if (idx % 2 === 1) doc.rect(ox, sy - 1, colW, 11).fill('#f8fafc');
            doc.fontSize(6.5).font('Helvetica').fillColor('#1e293b');
            doc.text(reportPdfHelper.fitText(doc, r.title, colW - 100), ox + 4, sy + 1, { width: colW - 100, lineBreak: false });
            doc.text(String(r.count), ox + colW - 90, sy + 1, { width: 30, align: 'center', lineBreak: false });
            doc.font('Helvetica-Bold').text(reportPdfHelper.fmt(r.total), ox + colW - 55, sy + 1, { width: 50, align: 'right', lineBreak: false });
            doc.strokeColor('#f1f5f9').lineWidth(0.5).moveTo(ox, sy + 10).lineTo(ox + colW, sy + 10).stroke();
            sy += 11;
        });
        return sy;
    };

    currentY = Math.max(renderSummaryCol(summaryRows.slice(0, midIdx), startX), renderSummaryCol(summaryRows.slice(midIdx), startX + colW + 10)) + 4;
    doc.rect(startX, currentY, pageW, 15).fill('#e2e8f0');
    doc.strokeColor('#0f172a').lineWidth(1).moveTo(startX, currentY).lineTo(startX + pageW, currentY).stroke();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#0f172a');
    doc.text(`TOTAL GENERAL DE ANEXOS / DESCARGOS (${totalItemsGlobal} REGISTROS TOTALES):`, startX + 6, currentY + 3.5, { lineBreak: false });
    doc.text(reportPdfHelper.fmt(grandTotalMonto), startX, currentY + 3.5, { width: pageW - 8, align: 'right', lineBreak: false });
    doc.strokeColor('#0f172a').lineWidth(1).moveTo(startX, currentY + 15).lineTo(startX + pageW, currentY + 15).stroke();

    reportPdfHelper.renderClosingFooter(doc, startX, currentY + 24, totalItemsGlobal, 'Registros Totales');
    reportPdfHelper.renderPageNumbers(doc);
    doc.end();
    return await getBuffer();
};

module.exports = {
    generateCloseoutConsolidatedAnnexesPDF
};
