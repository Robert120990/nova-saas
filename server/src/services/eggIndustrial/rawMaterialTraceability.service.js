const pool = require('../../config/db');
const {
    WASTE_SUBTYPE_LABELS,
    UNITS_PER_BOX,
    UNITS_PER_CARTON,
    ensureWriteOffSchema
} = require('./eggRawMaterialWriteOff.service');

function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
}

function parseJsonSafe(val, fallback = []) {
    if (val === null || val === undefined) return fallback;
    if (typeof val !== 'string') return Array.isArray(val) ? val : fallback;
    try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed : fallback;
    } catch {
        return fallback;
    }
}

function formatDateIso(val) {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString().slice(0, 10);
    return String(val).slice(0, 10);
}

/**
 * Combina códigos de lotes co-producto (ej: "LOTE 01-334-26" + "LOTE 02-334-26" -> "LOTE 01/02-334-26").
 */
function combineCoproductCodes(codes = []) {
    const clean = [...new Set(codes.filter(Boolean).map((c) => String(c).trim()))];
    if (clean.length <= 1) return clean[0] || 'Lote Producción';
    const parsed = clean.map((c) => {
        const m = c.match(/^(LOTE\s*)?(\d{1,2})([-\s].+)$/i);
        return m ? { prefix: (m[1] || '').trim(), num: m[2], suffix: m[3] } : null;
    });
    if (parsed.every(Boolean)) {
        const firstSuffix = parsed[0].suffix;
        if (parsed.every((p) => p.suffix === firstSuffix)) {
            const prefix = parsed[0].prefix ? `${parsed[0].prefix} ` : '';
            const nums = parsed.map((p) => p.num).join('/');
            return `${prefix}${nums}${firstSuffix}`;
        }
    }
    return clean.join(' / ');
}

function capitalizeWords(str) {
    return String(str || '')
        .trim()
        .replace(/\b\w/g, (l) => l.toUpperCase());
}

/**
 * Agrupa las filas de batch_raw_materials de un lote de MP evitando duplicar co-productos que comparten tarimas.
 */
function groupProductionUsageForLot(brmRows = []) {
    const groupsMap = new Map();

    for (const row of brmRows) {
        const rootId = row.parent_batch_id || row.batch_id;
        if (!groupsMap.has(rootId)) {
            groupsMap.set(rootId, {
                root_batch_id: rootId,
                batches: [],
                primaryRow: null
            });
        }
        const grp = groupsMap.get(rootId);
        grp.batches.push(row);
        if (!grp.primaryRow || (!row.is_coproduct && grp.primaryRow.is_coproduct) || (row.batch_id === rootId && grp.primaryRow.batch_id !== rootId)) {
            grp.primaryRow = row;
        }
    }

    const groups = [];
    for (const grp of groupsMap.values()) {
        const primary = grp.primaryRow || grp.batches[0];
        const sortedBatches = [...grp.batches].sort((a, b) => Number(a.batch_id) - Number(b.batch_id));
        const codes = sortedBatches.map((b) => b.batch_code_display || b.batch_uuid || `#${b.batch_id}`);
        const products = [...new Set(sortedBatches.map((b) => capitalizeWords(b.product_type || 'Ovoproducto')))];

        // Deduplicar filas que pertenecen al mismo batch (por si hubo múltiples registros brm)
        // En co-productos compartidos, solo se toma la materia prima del lote principal + cualquier agregado no compartido
        const primaryBatchRows = grp.batches.filter((b) => Number(b.batch_id) === Number(primary.batch_id));
        const extraUnsharedRows = grp.batches.filter(
            (b) => Number(b.batch_id) !== Number(primary.batch_id) && Number(b.is_shared || 0) === 0 && !b.is_coproduct
        );
        const effectiveRows = [...primaryBatchRows, ...extraUnsharedRows];

        const tarimas = [];
        let boxesTotal = 0;
        let lbsTotal = 0;

        for (const r of effectiveRows) {
            const tList = parseJsonSafe(r.tarimas_json, []);
            if (tList.length > 0) {
                for (const t of tList) {
                    const num = parseInt(t.tarima_number ?? t.tarima ?? t.number ?? 0, 10);
                    const tBoxes = parseInt(t.boxes_count ?? t.boxes ?? 0, 10) || 0;
                    const tLbs = round2(t.quantity_lbs ?? t.weight_lbs ?? 0);
                    tarimas.push({
                        tarima_number: num || 0,
                        boxes_count: tBoxes,
                        quantity_lbs: tLbs,
                        is_added: Boolean(t.is_added || t.origin_type === 'agregada')
                    });
                    boxesTotal += tBoxes;
                    lbsTotal = round2(lbsTotal + tLbs);
                }
            } else {
                const rBoxes = parseInt(r.boxes_count, 10) || 0;
                const rLbs = round2(r.quantity_lbs);
                boxesTotal += rBoxes;
                lbsTotal = round2(lbsTotal + rLbs);
            }
        }

        // Si las tarimas no tenían boxes/lbs detallados, caer al total del registro brm
        const sumRowBoxes = effectiveRows.reduce((s, r) => s + (parseInt(r.boxes_count, 10) || 0), 0);
        const sumRowLbs = round2(effectiveRows.reduce((s, r) => s + (parseFloat(r.quantity_lbs) || 0), 0));
        if (boxesTotal === 0 && sumRowBoxes > 0) boxesTotal = sumRowBoxes;
        if (lbsTotal === 0 && sumRowLbs > 0) lbsTotal = sumRowLbs;

        const yieldLiquid = round2(sortedBatches.reduce((s, b) => s + (parseFloat(b.yield_liquid_lbs) || 0), 0));
        const packagedWeight = round2(sortedBatches.reduce((s, b) => s + (parseFloat(b.packaged_weight_lbs) || 0), 0));

        groups.push({
            root_batch_id: grp.root_batch_id,
            batch_ids: sortedBatches.map((b) => b.batch_id),
            is_coproduct_group: sortedBatches.length > 1,
            batch_code: combineCoproductCodes(codes),
            product_types: products.join(' / '),
            started_at: primary.started_at,
            date_iso: formatDateIso(primary.started_at),
            status: primary.batch_status || 'en_proceso',
            operator_name: primary.batch_operator || 'Operador Planta',
            tarimas,
            tarimas_numbers: [...new Set(tarimas.map((t) => t.tarima_number).filter((n) => n > 0))].sort((a, b) => a - b),
            boxes_used: boxesTotal,
            lbs_used: lbsTotal,
            yield_liquid_lbs: yieldLiquid,
            packaged_weight_lbs: packagedWeight
        });
    }

    return groups.sort((a, b) => String(a.date_iso || '').localeCompare(String(b.date_iso || '')) || a.root_batch_id - b.root_batch_id);
}

/**
 * Lista todos los lotes de materia prima con sus producciones asociadas, ventas en cáscara, mermas y saldo actual.
 */
async function listRawMaterialLotsTraceability(companyId, query = {}) {
    await ensureWriteOffSchema();
    const search = String(query.search || '').trim().toLowerCase();
    const statusFilter = String(query.status || 'all').trim().toLowerCase();
    const startDate = query.start_date ? String(query.start_date).slice(0, 10) : null;
    const endDate = query.end_date ? String(query.end_date).slice(0, 10) : null;
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));

    const [rmRows] = await pool.query(
        `SELECT rm.*,
                COALESCE(p.nombre, p.nombre_comercial, rm.farm_name, 'Proveedor General') AS provider_name
         FROM egg_raw_materials rm
         LEFT JOIN providers p ON p.id = rm.provider_id
         WHERE rm.company_id = ?
         ORDER BY COALESCE(rm.fecha, DATE(rm.created_at)) DESC, rm.id DESC`,
        [companyId]
    );

    if (rmRows.length === 0) {
        return {
            data: [],
            total: 0,
            page,
            totalPages: 1,
            summary: {
                total_lots: 0,
                lots_in_stock: 0,
                lots_depleted: 0,
                total_received_boxes: 0,
                total_production_boxes: 0,
                total_sold_boxes: 0,
                total_shrinkage_boxes: 0,
                total_stock_boxes: 0
            }
        };
    }

    const rmIds = rmRows.map((r) => r.id);

    const [brmRows] = await pool.query(
        `SELECT brm.id, brm.raw_material_id, brm.batch_id, brm.quantity_lbs, brm.boxes_count,
                brm.tarimas_json, brm.is_shared,
                b.batch_uuid, b.batch_code_display, b.product_type, b.presentation,
                b.started_at, b.status AS batch_status, b.operator_name AS batch_operator,
                b.is_coproduct, b.parent_batch_id, b.yield_liquid_lbs,
                COALESCE((SELECT SUM(pk.total_batch_weight_lbs) FROM egg_packaging_records pk WHERE pk.batch_id = b.id AND pk.company_id = b.company_id), 0) AS packaged_weight_lbs
         FROM batch_raw_materials brm
         JOIN egg_production_batches b ON b.id = brm.batch_id
         WHERE b.company_id = ? AND b.status != 'cancelado' AND brm.raw_material_id IN (?)
         ORDER BY b.started_at ASC, b.id ASC`,
        [companyId, rmIds]
    );

    const [woRows] = await pool.query(
        `SELECT *
         FROM egg_raw_material_writeoffs
         WHERE company_id = ? AND status = 'activo' AND raw_material_id IN (?)
         ORDER BY COALESCE(invoice_date, DATE(created_at)) ASC, id ASC`,
        [companyId, rmIds]
    );

    const brmByRm = new Map();
    for (const r of brmRows) {
        if (!brmByRm.has(r.raw_material_id)) brmByRm.set(r.raw_material_id, []);
        brmByRm.get(r.raw_material_id).push(r);
    }

    const woByRm = new Map();
    for (const w of woRows) {
        if (!woByRm.has(w.raw_material_id)) woByRm.set(w.raw_material_id, []);
        woByRm.get(w.raw_material_id).push(w);
    }

    let items = rmRows.map((rm) => {
        const tarimasInit = parseJsonSafe(rm.tarimas_json, []);
        const receivedBoxes = parseInt(rm.initial_boxes, 10) || tarimasInit.reduce((s, t) => s + (parseInt(t.boxes_count ?? t.boxes ?? 0, 10) || 0), 0) || parseInt(rm.total_boxes, 10) || 0;
        const receivedLbs = round2(rm.weight_lbs);
        const stockBoxes = parseInt(rm.total_boxes, 10) || 0;
        const stockLbs = round2(rm.stock_lbs);

        const productions = groupProductionUsageForLot(brmByRm.get(rm.id) || []);
        const prodBoxes = productions.reduce((s, p) => s + p.boxes_used, 0);
        const prodLbs = round2(productions.reduce((s, p) => s + p.lbs_used, 0));

        const lotWos = woByRm.get(rm.id) || [];
        let soldBoxes = 0;
        let soldCartons = 0;
        let soldUnits = 0;
        let soldLbs = 0;
        let shrinkageBoxes = 0;
        let shrinkageCartons = 0;
        let shrinkageUnits = 0;
        let shrinkageLbs = 0;
        let otherOutBoxes = 0;
        let otherOutCartons = 0;
        let otherOutUnits = 0;
        let otherOutLbs = 0;

        const mappedWriteoffs = lotWos.map((w) => {
            const b = parseInt(w.boxes_count, 10) || 0;
            const c = parseInt(w.cartons_count, 10) || 0;
            const u = parseInt(w.units_count, 10) || 0;
            const l = round2(w.quantity_lbs);
            if (w.reason_type === 'venta_factura') {
                soldBoxes += b;
                soldCartons += c;
                soldUnits += u;
                soldLbs = round2(soldLbs + l);
            } else if (w.reason_type === 'merma_dano') {
                shrinkageBoxes += b;
                shrinkageCartons += c;
                shrinkageUnits += u;
                shrinkageLbs = round2(shrinkageLbs + l);
            } else {
                otherOutBoxes += b;
                otherOutCartons += c;
                otherOutUnits += u;
                otherOutLbs = round2(otherOutLbs + l);
            }
            return {
                id: w.id,
                reason_type: w.reason_type,
                sale_unit_mode: w.sale_unit_mode || null,
                waste_subtype: w.waste_subtype,
                waste_subtype_label: w.waste_subtype ? (WASTE_SUBTYPE_LABELS[w.waste_subtype] || w.waste_subtype) : null,
                invoice_number: w.invoice_number,
                customer_name: w.customer_name,
                boxes_count: b,
                cartons_count: c,
                units_count: u,
                quantity_lbs: l,
                date: formatDateIso(w.invoice_date || w.created_at),
                operator_name: w.operator_name,
                notes: w.notes
            };
        });

        const hasSold = soldBoxes > 0 || soldCartons > 0 || soldUnits > 0 || soldLbs > 0;
        const isDepleted = stockBoxes <= 0 && stockLbs <= 0.05;
        let lotState = 'en_stock';
        if (isDepleted) {
            lotState = hasSold && prodBoxes === 0 ? 'vendido_cascara' : 'agotado';
        }
        const receptionDate = formatDateIso(rm.fecha || rm.created_at);

        return {
            id: rm.id,
            provider_lot: rm.provider_lot || `MP-${rm.id}`,
            provider_name: rm.provider_name,
            farm_name: rm.farm_name || rm.provider_name,
            egg_type: rm.egg_type || 'huevo cáscara',
            egg_size: rm.egg_size || '',
            egg_classification: rm.egg_classification || '',
            reception_date: receptionDate,
            expiration_date: formatDateIso(rm.expiration_date),
            remission_note: rm.remission_note || '',
            operator_name: rm.operator_name || 'Operador Recepción',
            status: rm.status,
            lot_state: lotState,
            is_depleted: isDepleted,
            tarimas_count: tarimasInit.length,
            received_boxes: receivedBoxes,
            received_lbs: receivedLbs,
            production_boxes: prodBoxes,
            production_lbs: prodLbs,
            sold_boxes: soldBoxes,
            sold_cartons: soldCartons,
            sold_units: soldUnits,
            sold_lbs: soldLbs,
            shrinkage_boxes: shrinkageBoxes,
            shrinkage_cartons: shrinkageCartons,
            shrinkage_units: shrinkageUnits,
            shrinkage_lbs: shrinkageLbs,
            other_out_boxes: otherOutBoxes,
            other_out_cartons: otherOutCartons,
            other_out_units: otherOutUnits,
            other_out_lbs: otherOutLbs,
            stock_boxes: stockBoxes,
            stock_lbs: stockLbs,
            productions_count: productions.length,
            productions: productions.map((p) => ({
                root_batch_id: p.root_batch_id,
                batch_ids: p.batch_ids,
                batch_code: p.batch_code,
                product_types: p.product_types,
                date: p.date_iso,
                status: p.status,
                boxes_used: p.boxes_used,
                lbs_used: p.lbs_used,
                tarimas_numbers: p.tarimas_numbers
            })),
            writeoffs: mappedWriteoffs
        };
    });

    if (startDate) items = items.filter((it) => !it.reception_date || it.reception_date >= startDate);
    if (endDate) items = items.filter((it) => !it.reception_date || it.reception_date <= endDate);

    if (statusFilter === 'en_stock') {
        items = items.filter((it) => !it.is_depleted);
    } else if (statusFilter === 'agotado') {
        items = items.filter((it) => it.is_depleted);
    } else if (statusFilter === 'con_venta') {
        items = items.filter((it) => it.sold_boxes > 0 || it.sold_cartons > 0 || it.sold_units > 0 || it.sold_lbs > 0);
    }

    if (search) {
        items = items.filter((it) => {
            if (it.provider_lot.toLowerCase().includes(search)) return true;
            if ((it.provider_name || '').toLowerCase().includes(search)) return true;
            if ((it.remission_note || '').toLowerCase().includes(search)) return true;
            if (it.productions.some((p) => p.batch_code.toLowerCase().includes(search) || p.product_types.toLowerCase().includes(search))) return true;
            if (it.writeoffs.some((w) => (w.customer_name || '').toLowerCase().includes(search) || (w.invoice_number || '').toLowerCase().includes(search))) return true;
            return false;
        });
    }

    const summary = {
        total_lots: items.length,
        lots_in_stock: items.filter((i) => !i.is_depleted).length,
        lots_depleted: items.filter((i) => i.is_depleted).length,
        total_received_boxes: items.reduce((s, i) => s + i.received_boxes, 0),
        total_production_boxes: items.reduce((s, i) => s + i.production_boxes, 0),
        total_sold_boxes: items.reduce((s, i) => s + i.sold_boxes, 0),
        total_shrinkage_boxes: items.reduce((s, i) => s + i.shrinkage_boxes, 0),
        total_stock_boxes: items.reduce((s, i) => s + i.stock_boxes, 0),
        total_stock_lbs: round2(items.reduce((s, i) => s + i.stock_lbs, 0))
    };

    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const data = items.slice(offset, offset + limit);

    return { data, total, page, totalPages, summary };
}

/**
 * Obtiene el expediente completo PRO-002 (salidas por tarima, producciones, ventas cáscara, mermas y mapa de tarimas)
 * para un lote específico de materia prima.
 */
async function getRawMaterialLotTraceabilityDetail(companyId, rawMaterialId) {
    await ensureWriteOffSchema();
    const rmId = parseInt(rawMaterialId, 10);
    if (!rmId) return null;

    const [[company]] = await pool.query(
        'SELECT id, razon_social, nombre_comercial, nit, nrc, direccion, telefono, correo FROM companies WHERE id = ?',
        [companyId]
    );

    const [rmRows] = await pool.query(
        `SELECT rm.*,
                COALESCE(p.nombre, p.nombre_comercial, rm.farm_name, 'Proveedor General') AS provider_name,
                p.nit AS provider_nit
         FROM egg_raw_materials rm
         LEFT JOIN providers p ON p.id = rm.provider_id
         WHERE rm.id = ? AND rm.company_id = ?
         LIMIT 1`,
        [rmId, companyId]
    );
    if (rmRows.length === 0) return null;
    const rm = rmRows[0];

    const [brmRows] = await pool.query(
        `SELECT brm.id, brm.raw_material_id, brm.batch_id, brm.quantity_lbs, brm.boxes_count,
                brm.tarimas_json, brm.is_shared,
                b.batch_uuid, b.batch_code_display, b.product_type, b.presentation,
                b.started_at, b.completed_at, b.status AS batch_status, b.operator_name AS batch_operator,
                b.is_coproduct, b.parent_batch_id, b.yield_liquid_lbs,
                COALESCE((SELECT SUM(pk.total_batch_weight_lbs) FROM egg_packaging_records pk WHERE pk.batch_id = b.id AND pk.company_id = b.company_id), 0) AS packaged_weight_lbs
         FROM batch_raw_materials brm
         JOIN egg_production_batches b ON b.id = brm.batch_id
         WHERE b.company_id = ? AND b.status != 'cancelado' AND brm.raw_material_id = ?
         ORDER BY b.started_at ASC, b.id ASC`,
        [companyId, rmId]
    );

    const [woRows] = await pool.query(
        `SELECT *
         FROM egg_raw_material_writeoffs
         WHERE company_id = ? AND status = 'activo' AND raw_material_id = ?
         ORDER BY COALESCE(invoice_date, DATE(created_at)) ASC, id ASC`,
        [companyId, rmId]
    );

    const productions = groupProductionUsageForLot(brmRows);
    const movements = [];
    const tarimaUsageMap = new Map();

    const pushTarimaUsage = (tarimaNum, usageEntry) => {
        if (!tarimaNum || tarimaNum <= 0) return;
        if (!tarimaUsageMap.has(tarimaNum)) tarimaUsageMap.set(tarimaNum, []);
        tarimaUsageMap.get(tarimaNum).push(usageEntry);
    };

    // 1. Movimientos de producción (uno por tarima consumida)
    for (const prod of productions) {
        if (prod.tarimas.length > 0) {
            const sortedTarimas = [...prod.tarimas].sort((a, b) => a.tarima_number - b.tarima_number);
            for (const t of sortedTarimas) {
                movements.push({
                    tarima_number: t.tarima_number || null,
                    tarima_label: t.tarima_number ? String(t.tarima_number) : '—',
                    date: prod.date_iso,
                    type: 'produccion',
                    type_label: 'Producción',
                    destination_code: prod.batch_code,
                    destination_detail: prod.product_types,
                    boxes: t.boxes_count,
                    cartons: 0,
                    lbs: t.quantity_lbs,
                    operator_name: prod.operator_name,
                    batch_id: prod.root_batch_id
                });
                pushTarimaUsage(t.tarima_number, { type: 'produccion', label: prod.batch_code, boxes: t.boxes_count, lbs: t.quantity_lbs });
            }
        } else {
            movements.push({
                tarima_number: null,
                tarima_label: 'Lote',
                date: prod.date_iso,
                type: 'produccion',
                type_label: 'Producción',
                destination_code: prod.batch_code,
                destination_detail: prod.product_types,
                boxes: prod.boxes_used,
                cartons: 0,
                lbs: prod.lbs_used,
                operator_name: prod.operator_name,
                batch_id: prod.root_batch_id
            });
        }
    }

    // 2. Movimientos de ventas en cáscara / mermas / bajas
    let soldBoxes = 0;
    let soldCartons = 0;
    let soldUnits = 0;
    let soldLbs = 0;
    let shrinkageBoxes = 0;
    let shrinkageCartons = 0;
    let shrinkageUnits = 0;
    let shrinkageLbs = 0;
    let otherOutBoxes = 0;
    let otherOutCartons = 0;
    let otherOutUnits = 0;
    let otherOutLbs = 0;

    const writeoffsSummary = [];
    for (const w of woRows) {
        const tList = parseJsonSafe(w.tarimas_json, []);
        const wDate = formatDateIso(w.invoice_date || w.created_at);
        const isSale = w.reason_type === 'venta_factura';
        const isShrinkage = w.reason_type === 'merma_dano';
        const movType = isSale ? 'venta_cascara' : (isShrinkage ? 'merma' : 'baja');
        const movTypeLabel = isSale ? 'Venta Cáscara' : (isShrinkage ? 'Merma Cáscara' : 'Baja / Ajuste');
        const destCode = isSale
            ? (w.invoice_number ? `Fact. ${w.invoice_number}` : 'Venta Huevo Cáscara')
            : (isShrinkage ? (WASTE_SUBTYPE_LABELS[w.waste_subtype] || 'Merma / Daño') : 'Ajuste / Donación');
        const destDetail = isSale
            ? (w.customer_name || w.notes || 'Venta a granel')
            : ([w.container_location, w.notes].filter(Boolean).join(' · ') || movTypeLabel);

        const wBoxes = parseInt(w.boxes_count, 10) || 0;
        const wCartons = parseInt(w.cartons_count, 10) || 0;
        const wUnits = parseInt(w.units_count, 10) || 0;
        const wLbs = round2(w.quantity_lbs);
        if (isSale) {
            soldBoxes += wBoxes;
            soldCartons += wCartons;
            soldUnits += wUnits;
            soldLbs = round2(soldLbs + wLbs);
        } else if (isShrinkage) {
            shrinkageBoxes += wBoxes;
            shrinkageCartons += wCartons;
            shrinkageUnits += wUnits;
            shrinkageLbs = round2(shrinkageLbs + wLbs);
        } else {
            otherOutBoxes += wBoxes;
            otherOutCartons += wCartons;
            otherOutUnits += wUnits;
            otherOutLbs = round2(otherOutLbs + wLbs);
        }

        writeoffsSummary.push({
            id: w.id,
            date: wDate,
            reason_type: w.reason_type,
            sale_unit_mode: w.sale_unit_mode || null,
            type: movType,
            type_label: movTypeLabel,
            destination_code: destCode,
            destination_detail: destDetail,
            boxes_count: wBoxes,
            cartons_count: wCartons,
            units_count: wUnits,
            quantity_lbs: wLbs,
            estimated_cost_usd: round2(w.estimated_cost_usd),
            operator_name: w.operator_name || 'Bodega MP',
            notes: w.notes || ''
        });

        if (tList.length > 0) {
            for (const t of tList) {
                const num = parseInt(t.tarima_number ?? t.tarima ?? 0, 10);
                const tb = parseInt(t.boxes_count ?? t.boxes ?? 0, 10) || 0;
                const tc = parseInt(t.cartons_count ?? 0, 10) || 0;
                const tu = parseInt(t.units_count ?? 0, 10) || 0;
                const tl = round2(t.quantity_lbs ?? t.weight_lbs ?? 0);
                movements.push({
                    tarima_number: num || null,
                    tarima_label: num > 0 ? String(num) : 'Saldo',
                    date: wDate,
                    type: movType,
                    type_label: movTypeLabel,
                    sale_unit_mode: t.sale_unit_mode || w.sale_unit_mode || null,
                    destination_code: destCode,
                    destination_detail: destDetail,
                    boxes: tb,
                    cartons: tc,
                    units: tu,
                    lbs: tl,
                    operator_name: w.operator_name || 'Bodega MP',
                    writeoff_id: w.id
                });
                if (num > 0) {
                    pushTarimaUsage(num, { type: movType, label: destCode, boxes: tb, cartons: tc, units: tu, lbs: tl });
                }
            }
        } else {
            movements.push({
                tarima_number: null,
                tarima_label: '—',
                date: wDate,
                type: movType,
                type_label: movTypeLabel,
                sale_unit_mode: w.sale_unit_mode || null,
                destination_code: destCode,
                destination_detail: destDetail,
                boxes: wBoxes,
                cartons: wCartons,
                units: wUnits,
                lbs: wLbs,
                operator_name: w.operator_name || 'Bodega MP',
                writeoff_id: w.id
            });
        }
    }

    const typeOrder = { produccion: 1, venta_cascara: 2, merma: 3, baja: 4 };
    movements.sort((a, b) => {
        const dCmp = String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99'));
        if (dCmp !== 0) return dCmp;
        const tCmp = (typeOrder[a.type] || 9) - (typeOrder[b.type] || 9);
        if (tCmp !== 0) return tCmp;
        return (a.tarima_number || 9999) - (b.tarima_number || 9999);
    });

    const tarimasInit = parseJsonSafe(rm.tarimas_json, []);
    const tarimasMatrix = tarimasInit.map((t, idx) => {
        const num = parseInt(t.tarima_number ?? t.tarima ?? (idx + 1), 10);
        const initBoxes = parseInt(t.boxes_count ?? t.boxes ?? 0, 10) || 0;
        const initLbs = round2(t.weight_lbs ?? t.quantity_lbs ?? 0);
        const initTotalUnits = initBoxes * UNITS_PER_BOX;
        const usages = tarimaUsageMap.get(num) || [];
        const usedTotalUnits = usages.reduce(
            (s, u) => s + ((u.boxes || 0) * UNITS_PER_BOX) + ((u.cartons || 0) * UNITS_PER_CARTON) + (u.units || 0),
            0
        );
        const usedBoxes = Math.floor(usedTotalUnits / UNITS_PER_BOX);
        const usedLbs = round2(usages.reduce((s, u) => s + (u.lbs || 0), 0));
        const hasProd = usages.some((u) => u.type === 'produccion');
        const hasSale = usages.some((u) => u.type === 'venta_cascara');
        const hasShrink = usages.some((u) => u.type === 'merma');

        const remUnitsTotal = Math.max(0, initTotalUnits - usedTotalUnits);
        const remB = Math.floor(remUnitsTotal / UNITS_PER_BOX);
        const remC = Math.floor((remUnitsTotal % UNITS_PER_BOX) / UNITS_PER_CARTON);
        const remU = remUnitsTotal % UNITS_PER_CARTON;
        const remParts = [];
        if (remB > 0) remParts.push(`${remB} cjs`);
        if (remC > 0) remParts.push(`${remC} ct`);
        if (remU > 0) remParts.push(`${remU} u`);

        let status = 'en_stock';
        let label = 'En Stock';
        if (parseInt(rm.total_boxes, 10) <= 0 && round2(rm.stock_lbs) <= 0.05) {
            if (hasProd && hasSale) { status = 'mixto'; label = 'Prod. + Venta'; }
            else if (hasProd) { status = 'produccion'; label = usages.find((u) => u.type === 'produccion').label; }
            else if (hasSale) { status = 'venta_cascara'; label = 'Venta Cáscara'; }
            else if (hasShrink) { status = 'merma'; label = 'Merma'; }
            else { status = 'agotado'; label = 'Cerrada'; }
        } else if (initTotalUnits > 0 && remUnitsTotal <= 0) {
            status = hasProd ? 'produccion' : (hasSale ? 'venta_cascara' : 'merma');
            label = usages[0]?.label || 'Consumida';
        } else if (usedTotalUnits > 0 || usedLbs > 0) {
            status = 'parcial';
            label = `Parcial (${remParts.length > 0 ? remParts.join('+') : '0'} disp.)`;
        }

        return {
            tarima_number: num,
            initial_boxes: initBoxes,
            initial_lbs: initLbs,
            used_boxes: usedBoxes,
            used_lbs: usedLbs,
            available_boxes: remB,
            available_loose_cartons: remC,
            available_loose_units: remU,
            available_total_units: remUnitsTotal,
            status,
            label
        };
    });

    const receivedBoxes = parseInt(rm.initial_boxes, 10) || tarimasInit.reduce((s, t) => s + (parseInt(t.boxes_count ?? t.boxes ?? 0, 10) || 0), 0) || parseInt(rm.total_boxes, 10) || 0;
    const receivedLbs = round2(rm.weight_lbs);
    const prodBoxes = productions.reduce((s, p) => s + p.boxes_used, 0);
    const prodLbs = round2(productions.reduce((s, p) => s + p.lbs_used, 0));
    const stockBoxes = parseInt(rm.total_boxes, 10) || 0;
    const stockLbs = round2(rm.stock_lbs);
    const totalOutBoxes = prodBoxes + soldBoxes + shrinkageBoxes + otherOutBoxes;
    const totalOutLbs = round2(prodLbs + soldLbs + shrinkageLbs + otherOutLbs);

    return {
        company: company || { razon_social: 'ANDELSA, S.A. DE C.V.', nombre_comercial: 'Andelsa' },
        lot: {
            id: rm.id,
            provider_lot: rm.provider_lot || `MP-${rm.id}`,
            provider_name: rm.provider_name,
            provider_nit: rm.provider_nit || null,
            farm_name: rm.farm_name || rm.provider_name,
            egg_type: rm.egg_type || 'huevo cáscara',
            egg_color: rm.egg_color || '',
            egg_size: rm.egg_size || '',
            egg_classification: rm.egg_classification || '',
            reception_date: formatDateIso(rm.fecha || rm.created_at),
            production_date: formatDateIso(rm.production_date),
            expiration_date: formatDateIso(rm.expiration_date),
            remission_note: rm.remission_note || '',
            operator_name: rm.operator_name || 'Operador Recepción',
            quality_inspector_name: rm.quality_inspector_name || '',
            storage_location: rm.storage_location || '',
            status: rm.status,
            tarimas_total: tarimasInit.length
        },
        totals: {
            received_boxes: receivedBoxes,
            received_lbs: receivedLbs,
            production_boxes: prodBoxes,
            production_lbs: prodLbs,
            production_pct: receivedBoxes > 0 ? round2((prodBoxes / receivedBoxes) * 100) : 0,
            sold_boxes: soldBoxes,
            sold_cartons: soldCartons,
            sold_units: soldUnits,
            sold_lbs: soldLbs,
            sold_pct: receivedBoxes > 0 ? round2((soldBoxes / receivedBoxes) * 100) : 0,
            shrinkage_boxes: shrinkageBoxes,
            shrinkage_cartons: shrinkageCartons,
            shrinkage_units: shrinkageUnits,
            shrinkage_lbs: shrinkageLbs,
            other_out_boxes: otherOutBoxes,
            other_out_cartons: otherOutCartons,
            other_out_units: otherOutUnits,
            other_out_lbs: otherOutLbs,
            total_out_boxes: totalOutBoxes,
            total_out_lbs: totalOutLbs,
            stock_boxes: stockBoxes,
            stock_lbs: stockLbs,
            is_depleted: stockBoxes <= 0 && stockLbs <= 0.05
        },
        movements,
        productions_summary: productions,
        writeoffs_summary: writeoffsSummary,
        tarimas_matrix: tarimasMatrix
    };
}

module.exports = {
    listRawMaterialLotsTraceability,
    getRawMaterialLotTraceabilityDetail
};
