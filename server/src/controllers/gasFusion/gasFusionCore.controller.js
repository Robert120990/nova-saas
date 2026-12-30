const fs = require('fs');
const pool = require('../../config/db');
const fusionService = require('../../services/fusionFfc.service');
const fusionAgent = require('../../services/fusionAgent.service');

exports.getPeriods = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        const periods = await fusionService.getShiftPeriods(config, req.company_id, branchId);

        const [usedCloseouts] = await pool.query(
            `SELECT id, numero_turno, fecha_turno, estado, fusion_shift_id
             FROM gas_station_closeouts
             WHERE company_id = ? AND fusion_shift_id IS NOT NULL`,
            [req.company_id]
        );

        const usedMap = {};
        for (const c of usedCloseouts) {
            usedMap[c.fusion_shift_id] = {
                closeoutId: c.id,
                numero_turno: c.numero_turno,
                fecha_turno: c.fecha_turno,
                estado: c.estado
            };
        }
        for (const p of periods) p.usedInCloseout = usedMap[p.id] || null;

        const { status, limit = 3 } = req.query;
        let filtered = periods;
        if (status === 'cerrado') filtered = periods.filter(p => p.isClosed);
        else if (status === 'abierto') filtered = periods.filter(p => !p.isClosed);

        const limitNum = Number(limit) > 0 ? Number(limit) : 3;
        const limited = filtered.slice(0, limitNum);
        res.json({ data: limited, total: limited.length, totalAvailable: filtered.length });
    } catch (error) {
        console.error('Error getPeriods Fusion:', error);
        res.status(500).json({ message: error.message || 'Error al obtener los turnos desde el controlador Fusion FFC' });
    }
};

exports.getPeriodReadings = async (req, res) => {
    try {
        const { periodId } = req.params;
        const { closeoutId } = req.query;
        let branchId = req.query.branch_id || req.user?.branch_id;
        if (!branchId && closeoutId) {
            const [cRow] = await pool.query('SELECT branch_id FROM gas_station_closeouts WHERE id = ?', [closeoutId]);
            if (cRow.length && cRow[0].branch_id) branchId = cRow[0].branch_id;
        }

        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        const { periodInfo, totalizers, pumpSales } = await fusionService.getPeriodTotalizers(periodId, config, req.company_id, branchId);

        if (!closeoutId) {
            return res.json({ periodInfo, totalizers, pumpSales, total: totalizers.length });
        }

        const [readings] = await pool.query(
            `SELECT id, nozzle_id, codigo_pistola, codigo_producto, descripcion_producto, lectura_anterior, lectura_actual
             FROM gas_station_closeout_readings WHERE closeout_id = ?
             ORDER BY CAST(codigo_pistola AS UNSIGNED), codigo_pistola ASC`,
            [closeoutId]
        );

        const matched = [];
        const warnings = [];
        const unmatched = [];
        for (let i = 0; i < totalizers.length; i++) {
            const row = totalizers[i];
            const reading = readings[i];
            const nozzleLabel = `Bomba ${row.pumpId} / Manguera ${row.hoseId}`;
            if (!reading) {
                unmatched.push({ row: nozzleLabel, reason: `No hay lectura en la posición ${i + 1} del cierre` });
                continue;
            }
            const initialVolume = parseFloat(row.initialVolume) || 0;
            const finalVolume = parseFloat(row.finalVolume) || 0;
            const lecturaAnterior = parseFloat(reading.lectura_anterior) || 0;
            const antDiff = Math.abs(lecturaAnterior - initialVolume);
            if (antDiff >= 0.001) {
                warnings.push({
                    row: nozzleLabel,
                    reading: `${reading.codigo_pistola} — ${reading.descripcion_producto}`,
                    expected: lecturaAnterior,
                    actual: initialVolume,
                    diff: antDiff.toFixed(3)
                });
            }
            matched.push({
                readingId: reading.id,
                nozzle_id: reading.nozzle_id,
                codigo_pistola: reading.codigo_pistola,
                descripcion_producto: reading.descripcion_producto,
                lectura_anterior: lecturaAnterior,
                lectura_actual: finalVolume,
                initial_volume: initialVolume,
                final_volume: finalVolume,
                pumpId: row.pumpId,
                hoseId: row.hoseId
            });
        }

        res.json({ periodInfo, matched, warnings, unmatched, total: totalizers.length, totalizers, pumpSales });
    } catch (error) {
        console.error('Error getPeriodReadings Fusion:', error);
        res.status(500).json({ message: error.message || 'Error al obtener lecturas del turno desde Fusion' });
    }
};

function normalizeFusionHost(rawHost) {
    return String(rawHost || '').trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

exports.testConnection = async (req, res) => {
    try {
        let config;
        const { host, username, password, branch_id } = req.body || {};
        if (host !== undefined && host !== null && String(host).trim()) {
            let h = String(host).trim();
            if (!h.startsWith('http://') && !h.startsWith('https://')) h = `https://${h}`;
            const uName = username !== undefined && username !== null ? String(username).trim() : '';
            let pwd = password !== undefined && password !== null ? String(password).trim() : '';
            const isOmittedOrMasked = password === undefined || password === null || pwd === '' || /^\*+$/.test(pwd);
            if (isOmittedOrMasked && branch_id) {
                const saved = await fusionService.getFusionConfig(req.company_id, branch_id);
                if (normalizeFusionHost(saved.host) && normalizeFusionHost(h) !== normalizeFusionHost(saved.host)) {
                    return res.status(400).json({
                        success: false,
                        message: 'Por seguridad, al probar un servidor Fusion distinto al guardado debe ingresar la contraseña explícitamente.'
                    });
                }
                pwd = saved.password;
            }
            config = { host: h, username: uName, password: pwd };
        } else {
            config = await fusionService.getFusionConfig(req.company_id, branch_id || req.user?.branch_id);
        }

        const result = await fusionService.testConnection(config, req.company_id, branch_id || req.user?.branch_id);
        res.json({ success: true, message: `Conexión exitosa con el controlador Fusion (${config.host})`, result });
    } catch (error) {
        console.error('Error testConnection Fusion:', error);
        res.status(400).json({ success: false, message: error.message || 'No se pudo conectar con el controlador Fusion' });
    }
};

exports.getStationConfigs = async (req, res) => {
    try {
        const [branches] = await pool.query(
            `SELECT id, codigo, nombre FROM branches WHERE company_id = ? ORDER BY codigo ASC, id ASC`,
            [req.company_id]
        );
        const [settingsRows] = await pool.query(
            `SELECT branch_id, setting_key, setting_value FROM gas_station_settings
             WHERE company_id = ? AND setting_key IN (
                 'fusion_host', 'fusion_user', 'fusion_password',
                 'fusion_monitor_mode', 'fusion_live_endpoint', 'fusion_mrs_host', 'fusion_mrs_port'
             )`,
            [req.company_id]
        );

        const settingsByBranch = {};
        for (const s of settingsRows) {
            const bId = s.branch_id || 0;
            if (!settingsByBranch[bId]) settingsByBranch[bId] = {};
            settingsByBranch[bId][s.setting_key] = s.setting_value;
        }

        const stations = branches.map(b => {
            const bs = settingsByBranch[b.id] || settingsByBranch[0] || {};
            const mode = (bs.fusion_monitor_mode || 'web_api').trim().toLowerCase();
            return {
                branch_id: b.id,
                codigo: b.codigo,
                nombre: b.nombre,
                fusion_host: bs.fusion_host || '',
                fusion_user: bs.fusion_user || '',
                fusion_password: '',
                has_password: Boolean(bs.fusion_password),
                fusion_monitor_mode: (mode === 'mrs_tcp' || mode === 'web_api') ? mode : 'web_api',
                fusion_live_endpoint: bs.fusion_live_endpoint || '',
                fusion_mrs_host: bs.fusion_mrs_host || '',
                fusion_mrs_port: bs.fusion_mrs_port ? Number(bs.fusion_mrs_port) : 3011
            };
        });

        res.json({ data: stations });
    } catch (error) {
        console.error('Error getStationConfigs Fusion:', error);
        res.status(500).json({ message: 'Error al obtener la configuración de estaciones Fusion' });
    }
};

exports.saveStationConfig = async (req, res) => {
    try {
        const {
            branch_id, fusion_host, fusion_user, fusion_password, clear_password,
            fusion_monitor_mode, fusion_live_endpoint, fusion_mrs_host, fusion_mrs_port
        } = req.body;
        if (!branch_id) {
            return res.status(400).json({ message: 'El ID de la estación / sucursal es requerido' });
        }

        const toSave = [
            { key: 'fusion_host', val: (fusion_host || '').trim() },
            { key: 'fusion_user', val: (fusion_user || '').trim() }
        ];
        if (clear_password === true) {
            toSave.push({ key: 'fusion_password', val: '' });
        } else if (fusion_password !== undefined && fusion_password !== null && String(fusion_password).trim() !== '' && !/^\*+$/.test(String(fusion_password).trim())) {
            toSave.push({ key: 'fusion_password', val: String(fusion_password).trim() });
        }
        if (fusion_monitor_mode !== undefined) {
            const m = String(fusion_monitor_mode).trim().toLowerCase();
            toSave.push({ key: 'fusion_monitor_mode', val: m === 'mrs_tcp' ? 'mrs_tcp' : 'web_api' });
        }
        if (fusion_live_endpoint !== undefined) {
            toSave.push({ key: 'fusion_live_endpoint', val: String(fusion_live_endpoint || '').trim() });
        }
        if (fusion_mrs_host !== undefined) {
            toSave.push({ key: 'fusion_mrs_host', val: String(fusion_mrs_host || '').trim() });
        }
        if (fusion_mrs_port !== undefined && fusion_mrs_port !== '') {
            const port = parseInt(fusion_mrs_port, 10);
            if (Number.isInteger(port) && port > 0 && port <= 65535) {
                toSave.push({ key: 'fusion_mrs_port', val: String(port) });
            }
        }

        for (const item of toSave) {
            await pool.query(
                `INSERT INTO gas_station_settings (company_id, branch_id, setting_key, setting_value)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()`,
                [req.company_id, branch_id, item.key, item.val]
            );
        }

        res.json({ success: true, message: 'Parámetros de conexión a Fusion FFC guardados correctamente' });
    } catch (error) {
        console.error('Error saveStationConfig Fusion:', error);
        res.status(500).json({ message: 'Error al guardar la configuración de Fusion' });
    }
};

exports.getAgentStatus = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        if (!branchId) return res.status(400).json({ message: 'Se requiere branch_id' });
        const agentKey = await fusionAgent.getOrGenerateAgentKey(req.company_id, branchId);
        const status = fusionAgent.getAgentStatus(req.company_id, branchId, agentKey);
        const config = await fusionService.getFusionConfig(req.company_id, branchId);
        res.json({
            ...status,
            agentKey,
            companyId: Number(req.company_id),
            branchId: Number(branchId),
            fusionHost: config.host,
            monitorMode: config.monitorMode,
            serverUrl: `${req.protocol}://${req.get('host')}`
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

async function buildAgentPayload(req, branchId) {
    const config = await fusionService.getFusionConfig(req.company_id, branchId);
    const agentKey = await fusionAgent.getOrGenerateAgentKey(req.company_id, branchId);
    return {
        serverUrl: `${req.protocol}://${req.get('host')}`,
        companyId: Number(req.company_id),
        branchId: Number(branchId),
        agentKey,
        fusionHost: config.host || 'https://10.19.4.15',
        fusionUser: config.username !== undefined && config.username !== null ? config.username : '',
        fusionPassword: config.password !== undefined && config.password !== null ? config.password : '',
        monitorMode: config.monitorMode || 'web_api',
        liveEndpoint: config.liveEndpoint || '',
        mrsHost: config.mrsHost || '',
        mrsPort: Number(config.mrsPort) || 3011
    };
}

exports.getAgentConfig = async (req, res) => {
    try {
        const branchId = req.query.branch_id || req.user?.branch_id;
        if (!branchId) return res.status(400).json({ message: 'Se requiere branch_id' });
        const payload = await buildAgentPayload(req, branchId);
        res.setHeader('Content-Disposition', 'attachment; filename="config.json"');
        res.setHeader('Content-Type', 'application/json');
        res.send(JSON.stringify(payload, null, 2));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

exports.getAgentLauncher = async (req, res) => {
    const branchId = req.query?.branch_id || req.user?.branch_id;
    const payload = (req.company_id && branchId) ? await buildAgentPayload(req, branchId).catch(() => null) : null;
    res.setHeader('Content-Disposition', 'attachment; filename="iniciar-agente.bat"');
    res.setHeader('Content-Type', 'application/x-bat');
    res.send(fusionAgent.getLauncherBatContent(payload));
};

exports.getAgentScript = (req, res) => {
    const scriptPath = fusionAgent.getAgentScriptPath();
    if (scriptPath) {
        res.setHeader('Content-Disposition', 'attachment; filename="fusion-agent.js"');
        res.setHeader('Content-Type', 'application/javascript');
        return res.sendFile(scriptPath);
    }
    res.status(404).json({ message: 'Script conector no encontrado' });
};

exports.syncAgentConfig = async (req, res) => {
    try {
        const branchId = req.body?.branch_id || req.query.branch_id || req.user?.branch_id;
        if (!branchId) return res.status(400).json({ message: 'Se requiere branch_id' });
        const newConfig = await buildAgentPayload(req, branchId);
        const status = fusionAgent.getAgentStatus(req.company_id, branchId, newConfig.agentKey);
        if (!status.connected) {
            return res.status(400).json({ message: 'El conector local no está en línea en este momento. Inícielo en la PC de la estación primero.' });
        }
        const scriptPath = fusionAgent.getAgentScriptPath();
        const newScript = scriptPath ? fs.readFileSync(scriptPath, 'utf8') : null;
        try {
            await fusionAgent.callAgent(req.company_id, branchId, 'updateAgent', { newConfig, newScript }, 10000);
            return res.json({ success: true, updatedOnDisk: true, message: 'Conector local actualizado exitosamente en la PC de la estación.' });
        } catch {
            return res.json({ success: true, updatedOnDisk: false, message: 'Conector vinculado en línea para esta estación correctamente.' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
