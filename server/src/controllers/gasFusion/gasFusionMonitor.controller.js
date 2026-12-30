const pool = require('../../config/db');
const fusionService = require('../../services/fusionFfc.service');
const fusionAgent = require('../../services/fusionAgent.service');
const reportPdfHelper = require('../../utils/reportPdfHelper');
const excelService = require('../../services/excel.service');
const fusionMonitorPdfService = require('../../services/fusionMonitorPdf.service');

function todayLocal() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

async function loadBranchNozzleMetadata(companyId, branchId) {
    const gradeNameByCode = new Map();
    const configuredPumps = new Set();
    let branchName = '';
    try {
        if (branchId) {
            const [bRows] = await pool.query('SELECT nombre FROM branches WHERE id = ? AND company_id = ? LIMIT 1', [branchId, companyId]);
            branchName = bRows[0]?.nombre || '';
        }
        const params = [companyId];
        let where = 'WHERE n.company_id = ?';
        if (branchId) {
            where += ' AND n.branch_id = ?';
            params.push(branchId);
        }
        const [rows] = await pool.query(
            `SELECT n.codigo, n.descripcion, p.nombre AS product_nombre, p.codigo AS product_codigo,
                    p.tipo_combustible, i.codigo AS island_codigo
             FROM gas_station_nozzles n
             LEFT JOIN products p ON n.product_id = p.id
             LEFT JOIN gas_station_islands i ON n.island_id = i.id
             ${where}`,
            params
        );
        for (const r of rows) {
            const name = r.product_nombre || r.tipo_combustible || '';
            if (name && r.product_codigo) gradeNameByCode.set(String(r.product_codigo).trim(), name);
            if (name && r.codigo) gradeNameByCode.set(String(r.codigo).trim(), name);
            const matchPump = String(r.codigo || '').match(/^(\d+)/);
            if (matchPump) configuredPumps.add(Number(matchPump[1]));
        }
    } catch (err) {
        console.warn('[FusionMonitor] Advertencia leyendo metadata de pistolas:', err.message);
    }
    return { gradeNameByCode, configuredPumps: Array.from(configuredPumps).sort((a, b) => a - b), branchName };
}

function resolveGradeName(rawGradeId, gradeNameByCode) {
    const raw = String(rawGradeId ?? '').trim();
    if (!raw) return 'Sin identificar';
    // Si Fusion ya envía texto descriptivo (ej. "Shell V-Power"), respetarlo directamente
    if (!/^\d+$/.test(raw)) return raw;
    return gradeNameByCode.get(raw) || `Grado #${raw}`;
}

function enrichTransaction(tx, gradeNameByCode) {
    return {
        ...tx,
        gradeName: resolveGradeName(tx.gradeId, gradeNameByCode)
    };
}

function filterAndSummarizeTransactions(rawList, query, gradeNameByCode) {
    const list = (Array.isArray(rawList) ? rawList : []).map(tx => enrichTransaction(tx, gradeNameByCode));

    const availablePumps = Array.from(new Set(list.map(t => t.pumpId).filter(Boolean))).sort((a, b) => a - b);
    const availableGrades = Array.from(new Set(list.map(t => t.gradeName).filter(Boolean))).sort((a, b) => a.localeCompare(b));

    const hoseFilter = query.hoseId !== undefined && query.hoseId !== '' ? Number(query.hoseId) : null;
    const gradeFilter = String(query.grade || '').trim().toLowerCase();
    const search = String(query.search || '').trim().toLowerCase();

    let filtered = list;
    if (hoseFilter && Number.isFinite(hoseFilter)) {
        filtered = filtered.filter(t => Number(t.hoseId) === hoseFilter);
    }
    if (gradeFilter) {
        filtered = filtered.filter(t => t.gradeName.toLowerCase().includes(gradeFilter) || String(t.gradeId).toLowerCase() === gradeFilter);
    }
    if (search) {
        filtered = filtered.filter(t =>
            String(t.saleId).toLowerCase().includes(search) ||
            t.gradeName.toLowerCase().includes(search) ||
            String(t.pumpId).includes(search) ||
            String(t.hoseId).includes(search) ||
            String(t.paymentType || '').toLowerCase().includes(search) ||
            String(t.saleType || '').toLowerCase().includes(search)
        );
    }

    const sortBy = String(query.sortBy || 'timestampIso');
    const sortDir = String(query.sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
        if (sortBy === 'saleId' || sortBy === 'saleIdNum') return ((a.saleIdNum || 0) - (b.saleIdNum || 0)) * sortDir;
        if (['pumpId', 'hoseId', 'volume', 'amount', 'price', 'initialVolume', 'finalVolume'].includes(sortBy)) {
            return ((Number(a[sortBy]) || 0) - (Number(b[sortBy]) || 0)) * sortDir;
        }
        if (sortBy === 'gradeName' || sortBy === 'grade') {
            return String(a.gradeName || '').localeCompare(String(b.gradeName || '')) * sortDir;
        }
        const tA = a.timestampIso || '';
        const tB = b.timestampIso || '';
        if (tA !== tB) return tA.localeCompare(tB) * sortDir;
        return ((a.saleIdNum || 0) - (b.saleIdNum || 0)) * sortDir;
    });

    let totalVolume = 0;
    let totalAmount = 0;
    const byGradeMap = new Map();
    for (const tx of filtered) {
        totalVolume += Number(tx.volume) || 0;
        totalAmount += Number(tx.amount) || 0;
        const key = tx.gradeName;
        if (!byGradeMap.has(key)) byGradeMap.set(key, { gradeName: key, count: 0, volume: 0, amount: 0 });
        const acc = byGradeMap.get(key);
        acc.count += 1;
        acc.volume += Number(tx.volume) || 0;
        acc.amount += Number(tx.amount) || 0;
    }

    const byGrade = Array.from(byGradeMap.values())
        .map(g => ({
            ...g,
            volume: Number(g.volume.toFixed(3)),
            amount: Number(g.amount.toFixed(2))
        }))
        .sort((a, b) => b.amount - a.amount);

    return {
        filtered,
        availablePumps,
        availableGrades,
        summary: {
            totalCount: filtered.length,
            totalVolume: Number(totalVolume.toFixed(3)),
            totalAmount: Number(totalAmount.toFixed(2)),
            byGrade
        }
    };
}

exports.getTransactions = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        const { gradeNameByCode } = await loadBranchNozzleMetadata(req.company_id, branchId);

        const dateStart = req.query.dateStart || todayLocal();
        const dateEnd = req.query.dateEnd || dateStart;

        const raw = await fusionService.getAllTransactions({
            dateStart,
            dateEnd,
            timeStart: req.query.timeStart || '00:00:00',
            timeEnd: req.query.timeEnd || '23:59:59',
            pumpId: req.query.pumpId
        }, config, req.company_id, branchId);

        const { filtered, availablePumps, availableGrades, summary } = filterAndSummarizeTransactions(
            raw.transactions,
            req.query,
            gradeNameByCode
        );

        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 50));
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const offset = (page - 1) * limit;

        res.json({
            data: filtered.slice(offset, offset + limit),
            total,
            page,
            totalPages,
            limit,
            summary,
            availablePumps,
            availableGrades,
            fusionTotal: raw.total,
            monitorMode: config.monitorMode,
            fetchedAt: raw.fetchedAt || new Date().toISOString()
        });
    } catch (error) {
        console.error('Error getTransactions Fusion:', error);
        res.status(500).json({ message: error.message || 'Error al obtener transacciones desde Fusion FFC' });
    }
};

exports.getForecourtSnapshot = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        const agentKey = branchId ? await fusionAgent.getOrGenerateAgentKey(req.company_id, branchId).catch(() => null) : null;
        const agentStatus = branchId ? fusionAgent.getAgentStatus(req.company_id, branchId, agentKey) : { connected: false };
        const { gradeNameByCode, configuredPumps } = await loadBranchNozzleMetadata(req.company_id, branchId);

        const snapshot = await fusionService.getForecourtSnapshot({ date: req.query.date || undefined }, config, req.company_id, branchId);

        const pumpMap = new Map();
        for (const p of (snapshot.pumps || [])) {
            pumpMap.set(Number(p.pumpId), {
                ...p,
                activeGradeName: p.activeGradeId ? resolveGradeName(p.activeGradeId, gradeNameByCode) : '',
                lastSale: p.lastSale ? enrichTransaction(p.lastSale, gradeNameByCode) : null,
                recentSales: (Array.isArray(p.recentSales) ? p.recentSales : []).map(tx => enrichTransaction(tx, gradeNameByCode)),
                nozzles: (Array.isArray(p.nozzles) ? p.nozzles : []).map(n => ({
                    ...n,
                    gradeName: resolveGradeName(n.gradeId, gradeNameByCode)
                }))
            });
        }

        // Incluir bombas configuradas en SIPE WEB aunque aún no hayan registrado ventas hoy
        for (const pumpId of configuredPumps) {
            if (!pumpMap.has(pumpId)) {
                pumpMap.set(pumpId, {
                    pumpId,
                    status: 'idle',
                    activeNozzle: null,
                    activeGradeId: '',
                    activeGradeName: '',
                    liveVolume: 0,
                    liveAmount: 0,
                    livePpu: 0,
                    lastSale: null,
                    recentSales: [],
                    nozzles: [],
                    secondsSinceLastSale: null,
                    source: snapshot.activeSource || 'web_api'
                });
            }
        }

        const pumps = Array.from(pumpMap.values()).sort((a, b) => a.pumpId - b.pumpId);
        const recentTransactions = (Array.isArray(snapshot.recentTransactions) ? snapshot.recentTransactions : [])
            .map(tx => enrichTransaction(tx, gradeNameByCode));

        res.json({
            pumps,
            recentTransactions,
            summary: {
                ...(snapshot.summary || {}),
                pumpCount: pumps.length
            },
            monitorMode: snapshot.monitorMode || config.monitorMode || 'web_api',
            activeSource: snapshot.activeSource || 'web_api',
            mrsStatus: snapshot.mrsStatus || 'standby',
            liveCapabilities: snapshot.liveCapabilities || {
                supportsRealTimeNozzle: false,
                provider: 'web_api',
                mrsReady: true
            },
            agentStatus,
            fetchedAt: snapshot.fetchedAt || new Date().toISOString()
        });
    } catch (error) {
        console.error('Error getForecourtSnapshot Fusion:', error);
        res.status(500).json({ message: error.message || 'Error al obtener estado de surtidores desde Fusion FFC' });
    }
};

exports.exportTransactions = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        const { gradeNameByCode, branchName } = await loadBranchNozzleMetadata(req.company_id, branchId);
        const company = await reportPdfHelper.getCompanyInfo(req.company_id);

        const dateStart = req.query.dateStart || todayLocal();
        const dateEnd = req.query.dateEnd || dateStart;
        const raw = await fusionService.getAllTransactions({
            dateStart,
            dateEnd,
            timeStart: req.query.timeStart || '00:00:00',
            timeEnd: req.query.timeEnd || '23:59:59',
            pumpId: req.query.pumpId
        }, config, req.company_id, branchId);

        const { filtered, summary } = filterAndSummarizeTransactions(raw.transactions, req.query, gradeNameByCode);
        const periodText = dateStart === dateEnd
            ? `Fecha: ${reportPdfHelper.formatDate(dateStart)}`
            : `Del ${reportPdfHelper.formatDate(dateStart)} al ${reportPdfHelper.formatDate(dateEnd)}`;

        if (String(req.query.format || '').toLowerCase() === 'excel') {
            const buffer = await fusionMonitorPdfService.buildTransactionsExcelBuffer({
                transactions: filtered,
                summary,
                company,
                branchName,
                periodText
            });
            return excelService.sendExcelResponse(res, buffer, `transacciones_fusion_${dateStart}_${dateEnd}.xlsx`);
        }

        fusionMonitorPdfService.sendTransactionsPdfResponse(res, {
            transactions: filtered,
            summary,
            company,
            branchName,
            periodText
        });
    } catch (error) {
        console.error('Error exportTransactions Fusion:', error);
        res.status(500).json({ message: error.message || 'Error al exportar transacciones de Fusion FFC' });
    }
};
