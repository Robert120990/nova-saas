const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const excelService = require('../excel.service');

const HEADER_IMAGE_PATH = path.join(__dirname, '../../assets/quotations/eggcelent_header.png');

function fmtDateSV(dateStr) {
    if (!dateStr) return '—';
    const clean = String(dateStr).slice(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return clean;
}

function fmtNum(val, decimals = 0) {
    const n = Number(val) || 0;
    return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function fmtNowSV() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
}

/**
 * Recorta un texto a una sola línea garantizada dentro de maxWidth usando widthOfString de PDFKit.
 */
function fitOneLine(doc, rawText, maxWidth) {
    const str = String(rawText ?? '—').replace(/\s+/g, ' ').trim();
    if (!str) return '—';
    if (doc.widthOfString(str) <= maxWidth) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (doc.widthOfString(`${str.slice(0, mid)}...`) <= maxWidth) {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    return lo > 0 ? `${str.slice(0, lo).trimEnd()}...` : '...';
}

/**
 * Genera el reporte ejecutivo PDF PRO-002 (Control de Salidas y Trazabilidad de Materia Prima por Lote).
 * Diseño moderno y ordenado con logo Eggcelent, tarjetas KPI, tabla por tarima y resumen por producción.
 */
async function generateRawMaterialLotTraceabilityPdf(data) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'LETTER',
                margins: { top: 20, bottom: 10, left: 32, right: 32 },
                bufferPages: true,
                autoFirstPage: true
            });

            const chunks = [];
            doc.on('data', (c) => chunks.push(c));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            const pageWidth = 612;
            const left = 32;
            const width = pageWidth - left * 2; // 548 pt
            const right = left + width;

            const { company, lot, totals, movements, productions_summary: prodSummary, tarimas_matrix: tarimasMatrix } = data;
            const companyName = String(company?.razon_social || 'ANDELSA, S.A. DE C.V.').toUpperCase();

            // 1. HEADER BANNER (Eggcelent / Empresa)
            let y = 0;
            if (fs.existsSync(HEADER_IMAGE_PATH)) {
                doc.image(HEADER_IMAGE_PATH, 0, 0, { width: pageWidth, height: 60 });
                y = 66;
            } else {
                doc.rect(0, 0, pageWidth, 56).fill('#0f172a');
                doc.font('Helvetica-Bold').fontSize(13).fillColor('#ffffff').text(companyName, left, 18, { width: width - 90 });
                doc.font('Helvetica').fontSize(8).fillColor('#cbd5e1').text('SISTEMA DE TRAZABILIDAD INDUSTRIAL', left, 35);
                y = 64;
            }

            // 2. TÍTULO DEL DOCUMENTO Y CÓDIGO PRO-002
            doc.roundedRect(left, y, width, 32, 6).fill('#0f172a');
            doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#ffffff')
                .text('CONTROL DE SALIDAS Y TRAZABILIDAD DE MATERIA PRIMA', left + 12, y + 7, { width: width - 115 });
            doc.font('Helvetica').fontSize(7.5).fillColor('#cbd5e1')
                .text(`${companyName}  •  Emitido: ${fmtNowSV()}`, left + 12, y + 20, { width: width - 115 });

            // Pill PRO-002
            doc.roundedRect(right - 92, y + 6, 82, 20, 4).fill('#f59e0b');
            doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a')
                .text('PRO-002', right - 92, y + 11.5, { width: 82, align: 'center' });
            y += 40;

            // 3. FICHA TÉCNICA DEL LOTE (TARJETA MODERNA 4 COLUMNAS)
            const metaH = 54;
            doc.roundedRect(left, y, width, metaH, 6)
                .lineWidth(0.75)
                .strokeColor('#cbd5e1')
                .fillColor('#f8fafc')
                .fillAndStroke();

            // Franja lateral índigo
            doc.roundedRect(left, y, 4, metaH, 2).fill('#4f46e5');

            const metaCols = [115, 195, 110, 108];
            const metaX = [left + 12, left + 12 + 115, left + 12 + 115 + 195, left + 12 + 115 + 195 + 110];
            const drawMetaField = (colIdx, rowIdx, label, value, accentColor = '#0f172a', boldValue = true) => {
                const fx = metaX[colIdx];
                const fw = metaCols[colIdx] - 8;
                const fy = y + 7 + rowIdx * 23;
                doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748b');
                doc.text(fitOneLine(doc, label.toUpperCase(), fw), fx, fy, { lineBreak: false });
                doc.font(boldValue ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.2).fillColor(accentColor);
                doc.text(fitOneLine(doc, value || '—', fw), fx, fy + 8.5, { lineBreak: false });
            };

            drawMetaField(0, 0, 'N° Lote Proveedor', lot.provider_lot, '#312e81', true);
            drawMetaField(1, 0, 'Proveedor / Granja', lot.provider_name, '#0f172a', true);
            drawMetaField(2, 0, 'Fecha Recepción', fmtDateSV(lot.reception_date), '#0f172a', true);
            drawMetaField(3, 0, 'Producto', String(lot.egg_type || 'Huevo Cáscara').toUpperCase(), '#0f172a', true);

            const classStr = [lot.egg_classification, lot.egg_size].filter(Boolean).join(' · ') || 'Estándar';
            drawMetaField(0, 1, 'Clasificación / Tamaño', classStr, '#334155', true);
            drawMetaField(1, 1, 'Presentación', `CAJA (360 u.) · ${lot.tarimas_total || 0} Tar.`, '#334155', false);
            drawMetaField(2, 1, 'Recibido Por', lot.operator_name || '—', '#334155', false);
            drawMetaField(3, 1, 'Remisión / Vence', `${lot.remission_note || 'N/A'} · ${fmtDateSV(lot.expiration_date)}`, '#334155', false);

            y += metaH + 8;

            // 4. 5 TARJETAS KPI EJECUTIVAS
            const kpiGap = 6;
            const kpiW = (width - kpiGap * 4) / 5;
            const kpiH = 42;
            const kpis = [
                {
                    label: 'RECIBIDO LOTE',
                    main: `${fmtNum(totals.received_boxes)} cjs`,
                    sub: `${fmtNum(totals.received_lbs, 1)} lbs`,
                    bg: '#f1f5f9', border: '#cbd5e1', title: '#475569', val: '#0f172a'
                },
                {
                    label: 'A PRODUCCIÓN',
                    main: `${fmtNum(totals.production_boxes)} cjs`,
                    sub: `${fmtNum(totals.production_lbs, 1)} lbs (${totals.production_pct}%)`,
                    bg: '#eef2ff', border: '#c7d2fe', title: '#4338ca', val: '#1e1b4b'
                },
                {
                    label: 'VENTA CÁSCARA',
                    main: `${fmtNum(totals.sold_boxes)} cjs`,
                    sub: `${fmtNum(totals.sold_lbs, 1)} lbs (${totals.sold_pct}%)`,
                    bg: '#ecfdf5', border: '#a7f3d0', title: '#047857', val: '#064e3b'
                },
                {
                    label: 'MERMA / BAJAS',
                    main: `${fmtNum(totals.shrinkage_boxes + totals.other_out_boxes)} cjs${totals.shrinkage_cartons > 0 ? ` +${totals.shrinkage_cartons}c` : ''}`,
                    sub: `${fmtNum(totals.shrinkage_lbs + totals.other_out_lbs, 1)} lbs`,
                    bg: (totals.shrinkage_lbs > 0) ? '#fff1f2' : '#f8fafc',
                    border: (totals.shrinkage_lbs > 0) ? '#fecdd3' : '#e2e8f0',
                    title: (totals.shrinkage_lbs > 0) ? '#be123c' : '#64748b',
                    val: (totals.shrinkage_lbs > 0) ? '#881337' : '#475569'
                },
                {
                    label: totals.is_depleted ? 'SALDO (AGOTADO)' : 'SALDO EN STOCK',
                    main: `${fmtNum(totals.stock_boxes)} cjs`,
                    sub: totals.is_depleted ? '0.0 lbs · Cerrado' : `${fmtNum(totals.stock_lbs, 1)} lbs disp.`,
                    bg: totals.is_depleted ? '#f0fdf4' : '#fffbeb',
                    border: totals.is_depleted ? '#86efac' : '#fde68a',
                    title: totals.is_depleted ? '#15803d' : '#b45309',
                    val: totals.is_depleted ? '#14532d' : '#78350f'
                }
            ];

            kpis.forEach((k, idx) => {
                const kx = left + idx * (kpiW + kpiGap);
                doc.roundedRect(kx, y, kpiW, kpiH, 5)
                    .lineWidth(0.75)
                    .strokeColor(k.border)
                    .fillColor(k.bg)
                    .fillAndStroke();
                doc.font('Helvetica-Bold').fontSize(6.2).fillColor(k.title)
                    .text(k.label, kx + 4, y + 6, { width: kpiW - 8, align: 'center', lineBreak: false });
                doc.font('Helvetica-Bold').fontSize(10.5).fillColor(k.val)
                    .text(k.main, kx + 4, y + 16, { width: kpiW - 8, align: 'center', lineBreak: false });
                doc.font('Helvetica').fontSize(6.5).fillColor(k.title)
                    .text(k.sub, kx + 4, y + 30, { width: kpiW - 8, align: 'center', ellipsis: true, lineBreak: false });
            });
            y += kpiH + 12;

            // 5. SECCIÓN I: TABLA DETALLADA DE SALIDAS POR TARIMA
            const drawSectionTitle = (title, subtitle) => {
                doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a').text(title, left, y);
                if (subtitle) {
                    doc.font('Helvetica').fontSize(7).fillColor('#64748b')
                        .text(subtitle, left, y + 1, { width, align: 'right' });
                }
                y += 13;
            };

            const cols = [
                { label: 'TARIMA', w: 38, align: 'center' },
                { label: 'FECHA', w: 56, align: 'center' },
                { label: 'TIPO', w: 66, align: 'center' },
                { label: 'LOTE PRODUCCIÓN / DESTINO', w: 124, align: 'left' },
                { label: 'PRODUCTO / CLIENTE', w: 108, align: 'left' },
                { label: 'CAJAS', w: 42, align: 'right' },
                { label: 'LIBRAS', w: 50, align: 'right' },
                { label: 'RESPONSABLE', w: 64, align: 'left' }
            ];

            const drawMovementsHeader = () => {
                doc.roundedRect(left, y, width, 16, 3).fill('#1e293b');
                let cx = left;
                doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#ffffff');
                for (const col of cols) {
                    doc.text(col.label, cx + 3, y + 5, { width: col.w - 6, align: col.align, lineBreak: false });
                    cx += col.w;
                }
                y += 17;
            };

            drawSectionTitle(
                'I. REGISTRO CRONOLÓGICO DE SALIDAS POR TARIMA (PRO-002)',
                `${movements.length} movimiento(s) registrado(s)`
            );
            drawMovementsHeader();

            if (movements.length === 0) {
                doc.rect(left, y, width, 22).fill('#f8fafc').stroke('#e2e8f0');
                doc.font('Helvetica-Oblique').fontSize(8).fillColor('#64748b')
                    .text('Este lote aún no registra salidas a producción ni ventas de huevo en cáscara.', left, y + 7, { width, align: 'center' });
                y += 26;
            } else {
                const rowH = 15.5;
                movements.forEach((m, idx) => {
                    if (y + rowH > 725) {
                        doc.addPage();
                        y = 30;
                        doc.font('Helvetica-Bold').fontSize(8).fillColor('#475569')
                            .text(`PRO-002 · LOTE ${lot.provider_lot} (Continuación)`, left, y);
                        y += 13;
                        drawMovementsHeader();
                    }

                    const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
                    doc.rect(left, y, width, rowH).fill(rowBg);
                    doc.moveTo(left, y + rowH).lineTo(right, y + rowH).lineWidth(0.35).strokeColor('#e2e8f0').stroke();

                    let cx = left;
                    // Tarima
                    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0f172a')
                        .text(m.tarima_label, cx + 2, y + 4.2, { width: cols[0].w - 4, align: 'center', lineBreak: false });
                    cx += cols[0].w;

                    // Fecha
                    doc.font('Helvetica').fontSize(7.2).fillColor('#334155')
                        .text(fmtDateSV(m.date), cx + 2, y + 4.2, { width: cols[1].w - 4, align: 'center', lineBreak: false });
                    cx += cols[1].w;

                    // Tipo Pill
                    const pillStyle = m.type === 'produccion'
                        ? { bg: '#e0e7ff', fg: '#3730a3', text: 'PRODUCCIÓN' }
                        : m.type === 'venta_cascara'
                            ? { bg: '#d1fae5', fg: '#065f46', text: 'VENTA CÁSC.' }
                            : m.type === 'merma'
                                ? { bg: '#ffe4e6', fg: '#9f1239', text: 'MERMA' }
                                : { bg: '#f1f5f9', fg: '#475569', text: 'BAJA' };
                    doc.roundedRect(cx + 4, y + 2.8, cols[2].w - 8, 10, 3).fill(pillStyle.bg);
                    doc.font('Helvetica-Bold').fontSize(6).fillColor(pillStyle.fg)
                        .text(pillStyle.text, cx + 4, y + 5, { width: cols[2].w - 8, align: 'center', lineBreak: false });
                    cx += cols[2].w;

                    // Lote producción / destino
                    doc.font('Helvetica-Bold').fontSize(7.3).fillColor(m.type === 'produccion' ? '#1e1b4b' : '#065f46');
                    doc.text(fitOneLine(doc, m.destination_code || '—', cols[3].w - 6), cx + 3, y + 4.2, { lineBreak: false });
                    cx += cols[3].w;

                    // Producto / cliente
                    doc.font('Helvetica').fontSize(7).fillColor('#475569');
                    doc.text(fitOneLine(doc, m.destination_detail || '—', cols[4].w - 6), cx + 3, y + 4.2, { lineBreak: false });
                    cx += cols[4].w;

                    // Cajas
                    const cajasTxt = m.cartons > 0 ? `${m.boxes}c+${m.cartons}` : fmtNum(m.boxes);
                    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0f172a')
                        .text(cajasTxt, cx + 2, y + 4.2, { width: cols[5].w - 5, align: 'right', lineBreak: false });
                    cx += cols[5].w;

                    // Libras
                    doc.font('Helvetica').fontSize(7.3).fillColor('#334155')
                        .text(fmtNum(m.lbs, 1), cx + 2, y + 4.2, { width: cols[6].w - 5, align: 'right', lineBreak: false });
                    cx += cols[6].w;

                    // Responsable
                    doc.font('Helvetica').fontSize(6.8).fillColor('#475569');
                    doc.text(fitOneLine(doc, m.operator_name || '—', cols[7].w - 6), cx + 3, y + 4.2, { lineBreak: false });

                    y += rowH;
                });

                // Fila de Totales
                if (y + 20 > 730) {
                    doc.addPage();
                    y = 30;
                }
                doc.roundedRect(left, y + 1, width, 18, 3).fill('#eef2ff');
                doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#1e1b4b')
                    .text('TOTAL SALIDAS ACUMULADAS', left + 8, y + 6, { width: 300 });
                const cajasX = left + cols[0].w + cols[1].w + cols[2].w + cols[3].w + cols[4].w;
                doc.text(`${fmtNum(totals.total_out_boxes)}`, cajasX + 2, y + 6, { width: cols[5].w - 5, align: 'right' });
                doc.text(`${fmtNum(totals.total_out_lbs, 1)}`, cajasX + cols[5].w + 2, y + 6, { width: cols[6].w - 5, align: 'right' });
                doc.font('Helvetica-Bold').fontSize(7).fillColor(totals.is_depleted ? '#047857' : '#b45309')
                    .text(`Saldo: ${fmtNum(totals.stock_boxes)} cjs`, cajasX + cols[5].w + cols[6].w + 3, y + 6, { width: cols[7].w - 4 });
                y += 26;
            }

            // 6. SECCIÓN II: RESUMEN CONSOLIDADO POR LOTE DE PRODUCCIÓN
            if (prodSummary.length > 0) {
                const estHeight = 28 + prodSummary.length * 16;
                if (y + Math.min(estHeight, 95) > 720) {
                    doc.addPage();
                    y = 30;
                }
                drawSectionTitle(
                    'II. RESUMEN CONSOLIDADO POR PRODUCCIÓN',
                    `${prodSummary.length} corrida(s) de producción alimentada(s) por este lote`
                );

                const pCols = [
                    { label: 'LOTE PRODUCCIÓN', w: 106, align: 'left' },
                    { label: 'FECHA', w: 56, align: 'center' },
                    { label: 'PRODUCTO ELABORADO', w: 118, align: 'left' },
                    { label: 'TARIMAS UTILIZADAS', w: 110, align: 'left' },
                    { label: 'CAJAS', w: 42, align: 'right' },
                    { label: 'LBS MP', w: 50, align: 'right' },
                    { label: 'ESTADO', w: 66, align: 'center' }
                ];

                const drawProdHeader = () => {
                    doc.roundedRect(left, y, width, 15, 3).fill('#334155');
                    let cx = left;
                    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#ffffff');
                    for (const c of pCols) {
                        doc.text(c.label, cx + 3, y + 4.5, { width: c.w - 6, align: c.align, lineBreak: false });
                        cx += c.w;
                    }
                    y += 16;
                };
                drawProdHeader();

                prodSummary.forEach((p, idx) => {
                    if (y + 15 > 725) {
                        doc.addPage();
                        y = 30;
                        drawProdHeader();
                    }
                    doc.rect(left, y, width, 15).fill(idx % 2 === 0 ? '#ffffff' : '#f8fafc');
                    doc.moveTo(left, y + 15).lineTo(right, y + 15).lineWidth(0.35).strokeColor('#e2e8f0').stroke();

                    const tarimaStr = p.tarimas_numbers.length > 0
                        ? p.tarimas_numbers.map((n) => `#${n}`).join(', ')
                        : `${p.boxes_used} cjs`;
                    let cx = left;
                    doc.font('Helvetica-Bold').fontSize(7.3).fillColor('#312e81');
                    doc.text(fitOneLine(doc, p.batch_code, pCols[0].w - 6), cx + 3, y + 4, { lineBreak: false });
                    cx += pCols[0].w;
                    doc.font('Helvetica').fontSize(7.2).fillColor('#334155')
                        .text(fmtDateSV(p.date_iso), cx + 2, y + 4, { width: pCols[1].w - 4, align: 'center', lineBreak: false });
                    cx += pCols[1].w;
                    doc.font('Helvetica').fontSize(7.2).fillColor('#0f172a');
                    doc.text(fitOneLine(doc, p.product_types, pCols[2].w - 6), cx + 3, y + 4, { lineBreak: false });
                    cx += pCols[2].w;
                    doc.font('Helvetica').fontSize(6.8).fillColor('#475569');
                    doc.text(fitOneLine(doc, tarimaStr, pCols[3].w - 6), cx + 3, y + 4, { lineBreak: false });
                    cx += pCols[3].w;
                    doc.font('Helvetica-Bold').fontSize(7.3).fillColor('#0f172a')
                        .text(fmtNum(p.boxes_used), cx + 2, y + 4, { width: pCols[4].w - 5, align: 'right', lineBreak: false });
                    cx += pCols[4].w;
                    doc.font('Helvetica').fontSize(7.2).fillColor('#334155')
                        .text(fmtNum(p.lbs_used, 1), cx + 2, y + 4, { width: pCols[5].w - 5, align: 'right', lineBreak: false });
                    cx += pCols[5].w;
                    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#047857');
                    doc.text(fitOneLine(doc, String(p.status || '').replace(/_/g, ' ').toUpperCase(), pCols[6].w - 4), cx + 2, y + 4.3, { width: pCols[6].w - 4, align: 'center', lineBreak: false });

                    y += 15;
                });
                y += 10;
            }

            // 7. SECCIÓN III: MAPA VISUAL DE TARIMAS + OBSERVACIONES + FIRMAS DE CONTROL
            if (tarimasMatrix.length > 0) {
                const perRow = 8;
                const rowsNeeded = Math.ceil(tarimasMatrix.length / perRow);
                const mapBlockH = 22 + rowsNeeded * 20;
                if (y + mapBlockH > 670) {
                    doc.addPage();
                    y = 30;
                }
                drawSectionTitle(
                    'III. MAPA DE CONTROL DE TARIMAS DEL LOTE',
                    'Índigo: Producción · Verde: Venta Cáscara · Rojo: Merma · Ámbar: En Stock'
                );
                const cellGap = 4;
                const cellW = (width - cellGap * (perRow - 1)) / perRow;
                const cellH = 17;
                tarimasMatrix.forEach((t, idx) => {
                    const row = Math.floor(idx / perRow);
                    const col = idx % perRow;
                    const tx = left + col * (cellW + cellGap);
                    const ty = y + row * (cellH + 3);
                    const st = t.status === 'produccion'
                        ? { bg: '#eef2ff', br: '#a5b4fc', fg: '#312e81' }
                        : t.status === 'venta_cascara' || t.status === 'mixto'
                            ? { bg: '#ecfdf5', br: '#6ee7b7', fg: '#065f46' }
                            : t.status === 'merma'
                                ? { bg: '#fff1f2', br: '#fda4af', fg: '#9f1239' }
                                : t.status === 'en_stock' || t.status === 'parcial'
                                    ? { bg: '#fffbeb', br: '#fcd34d', fg: '#92400e' }
                                    : { bg: '#f1f5f9', br: '#cbd5e1', fg: '#475569' };
                    doc.roundedRect(tx, ty, cellW, cellH, 3).lineWidth(0.5).strokeColor(st.br).fillColor(st.bg).fillAndStroke();
                    doc.font('Helvetica-Bold').fontSize(6.5).fillColor(st.fg)
                        .text(`T#${t.tarima_number} · ${t.initial_boxes}c`, tx + 2, ty + 2.5, { width: cellW - 4, align: 'center', lineBreak: false });
                    doc.font('Helvetica').fontSize(5.4).fillColor(st.fg)
                        .text(String(t.label || '').replace(/^LOTE\s*/i, ''), tx + 2, ty + 10, { width: cellW - 4, align: 'center', ellipsis: true, lineBreak: false });
                });
                y += rowsNeeded * (cellH + 3) + 10;
            }

            // Observaciones y bloque de firmas de control HACCP PRO-002
            if (y + 82 > 745) {
                doc.addPage();
                y = 30;
            }

            doc.roundedRect(left, y, width, 30, 5).lineWidth(0.6).strokeColor('#cbd5e1').fillColor('#f8fafc').fillAndStroke();
            doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#475569').text('OBSERVACIONES:', left + 8, y + 6);
            const autoObs = totals.is_depleted
                ? `Lote ${lot.provider_lot} conciliado y agotado en inventario físico (Stock actual: 0 cajas / 0.0 lbs). Producción: ${fmtNum(totals.production_boxes)} cjs · Venta Cáscara: ${fmtNum(totals.sold_boxes)} cjs · Merma: ${fmtNum(totals.shrinkage_boxes)} cjs.`
                : `Lote ${lot.provider_lot} activo con saldo disponible de ${fmtNum(totals.stock_boxes)} cajas (${fmtNum(totals.stock_lbs, 1)} lbs).`;
            doc.font('Helvetica').fontSize(7.2).fillColor('#1e293b').text(autoObs, left + 8, y + 15.5, { width: width - 16 });
            y += 42;

            // Firmas de control documental
            const sigGap = 24;
            const sigW = (width - sigGap * 2) / 3;
            const sigLabels = ['Entregado por (Bodega MP)', 'Recibido por (Producción)', 'Verificado por (Control de Calidad)'];
            sigLabels.forEach((lbl, idx) => {
                const sx = left + idx * (sigW + sigGap);
                doc.moveTo(sx + 10, y + 22).lineTo(sx + sigW - 10, y + 22).lineWidth(0.7).strokeColor('#94a3b8').stroke();
                doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#475569')
                    .text(lbl, sx, y + 26, { width: sigW, align: 'center' });
            });

            // 8. NUMERACIÓN DINÁMICA DE PÁGINAS EN TODAS LAS HOJAS (sin causar salto de página)
            const range = doc.bufferedPageRange();
            for (let i = range.start; i < range.start + range.count; i++) {
                doc.switchToPage(i);
                const pageNum = i - range.start + 1;
                doc.moveTo(left, 756).lineTo(right, 756).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
                doc.font('Helvetica').fontSize(6.8).fillColor('#64748b');
                doc.text(`${companyName}  •  Formato PRO-002 Control de Salidas MP  •  Lote ${lot.provider_lot}`, left, 761, { lineBreak: false });
                doc.font('Helvetica-Bold').fontSize(6.8).fillColor('#475569');
                const pgTxt = `Página ${pageNum} de ${range.count}`;
                doc.text(pgTxt, right - doc.widthOfString(pgTxt), 761, { lineBreak: false });
            }

            doc.end();
        } catch (err) {
            reject(err);
        }
    });
}

/**
 * Genera el reporte Excel PRO-002 de forma no bloqueante usando Worker Threads (excelService).
 */
async function generateRawMaterialLotTraceabilityExcel(data) {
    const { lot, totals, movements, productions_summary: prodSummary, tarimas_matrix: tarimasMatrix } = data;

    const sheets = [
        {
            name: 'Salidas Tarima PRO-002',
            columns: [
                { header: 'Tarima #', key: 'tarima', width: 12 },
                { header: 'Fecha', key: 'fecha', width: 14 },
                { header: 'Tipo Salida', key: 'tipo', width: 18 },
                { header: 'Lote Producción / Destino', key: 'destino', width: 28 },
                { header: 'Producto / Cliente', key: 'detalle', width: 32 },
                { header: 'Cajas', key: 'cajas', width: 12 },
                { header: 'Cartones', key: 'cartones', width: 12 },
                { header: 'Libras (Lbs)', key: 'libras', width: 14 },
                { header: 'Responsable', key: 'responsable', width: 22 }
            ],
            data: [
                ...movements.map((m) => ({
                    tarima: m.tarima_label,
                    fecha: fmtDateSV(m.date),
                    tipo: m.type_label,
                    destino: m.destination_code,
                    detalle: m.destination_detail,
                    cajas: m.boxes,
                    cartones: m.cartons || 0,
                    libras: m.lbs,
                    responsable: m.operator_name
                })),
                {
                    tarima: 'TOTAL',
                    fecha: '',
                    tipo: 'SALIDAS',
                    destino: `Recibido: ${totals.received_boxes} cjs / ${totals.received_lbs} lbs`,
                    detalle: `Saldo en Stock: ${totals.stock_boxes} cjs / ${totals.stock_lbs} lbs`,
                    cajas: totals.total_out_boxes,
                    cartones: totals.shrinkage_cartons || 0,
                    libras: totals.total_out_lbs,
                    responsable: totals.is_depleted ? 'AGOTADO' : 'EN STOCK'
                }
            ]
        },
        {
            name: 'Resumen por Producción',
            columns: [
                { header: 'Lote Producción', key: 'lote', width: 24 },
                { header: 'Fecha', key: 'fecha', width: 14 },
                { header: 'Producto Elaborado', key: 'producto', width: 28 },
                { header: 'Tarimas Usadas', key: 'tarimas', width: 24 },
                { header: 'Cajas', key: 'cajas', width: 12 },
                { header: 'Lbs Consumidas', key: 'lbs', width: 16 },
                { header: 'Estado', key: 'estado', width: 16 }
            ],
            data: prodSummary.map((p) => ({
                lote: p.batch_code,
                fecha: fmtDateSV(p.date_iso),
                producto: p.product_types,
                tarimas: p.tarimas_numbers.map((n) => `#${n}`).join(', '),
                cajas: p.boxes_used,
                lbs: p.lbs_used,
                estado: p.status
            }))
        },
        {
            name: 'Control de Tarimas',
            columns: [
                { header: 'Tarima #', key: 'tarima', width: 12 },
                { header: 'Cajas Iniciales', key: 'init_boxes', width: 15 },
                { header: 'Libras Iniciales', key: 'init_lbs', width: 16 },
                { header: 'Cajas Salidas', key: 'used_boxes', width: 15 },
                { header: 'Libras Salidas', key: 'used_lbs', width: 16 },
                { header: 'Estado / Destino', key: 'estado', width: 28 }
            ],
            data: tarimasMatrix.map((t) => ({
                tarima: `#${t.tarima_number}`,
                init_boxes: t.initial_boxes,
                init_lbs: t.initial_lbs,
                used_boxes: t.used_boxes,
                used_lbs: t.used_lbs,
                estado: t.label
            }))
        }
    ];

    return excelService.createExcelBuffer({
        title: `PRO-002 CONTROL DE SALIDAS MATERIA PRIMA — LOTE ${lot.provider_lot} (${lot.provider_name})`,
        sheets
    });
}

module.exports = {
    generateRawMaterialLotTraceabilityPdf,
    generateRawMaterialLotTraceabilityExcel
};
