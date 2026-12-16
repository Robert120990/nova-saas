/**
 * Company DTE Test Service
 * Handles test emission generation for DGII/Hacienda accreditation testing.
 */

const pool = require('../config/db');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const { TEST_CATALOG, buildTestPayload, buildFacturaPayload } = require('./companyDteTestPayloads');

const DTE_API_URL = process.env.DTE_API_URL || 'http://localhost:5000/api';
const DTE_JWT_SECRET = process.env.DTE_JWT_SECRET || process.env.JWT_SECRET;
const SANDBOX_CRT_DIR = path.resolve(__dirname, '../../certificados-crt-test');

function isTestAmbiente(ambiente) {
    const val = String(ambiente ?? '').trim().toLowerCase();
    return val === '1' || val === '00' || val === 'test';
}

function toBool(val, defaultValue = false) {
    if (val === undefined || val === null) return defaultValue;
    return val === true || val === 1 || val === '1' || val === 'true';
}

function buildSandboxConfigPayload(company) {
    const crtTestExists = Boolean(company.certificate_crt_test_path && fs.existsSync(company.certificate_crt_test_path));
    const crtProdExists = Boolean(company.certificate_crt_path && fs.existsSync(company.certificate_crt_path));
    return {
        useProdApiPassword: toBool(company.sandbox_use_prod_api_password, true),
        hasApiPasswordTest: Boolean(company.api_password_test),
        useProdCertPassword: toBool(company.sandbox_use_prod_cert_password, true),
        hasCertPasswordTest: Boolean(company.certificate_password_test),
        useProdCrt: toBool(company.sandbox_use_prod_crt, false),
        hasCrtTest: crtTestExists,
        crtTestFilename: crtTestExists ? path.basename(company.certificate_crt_test_path) : null,
        hasProdApiPassword: Boolean(company.api_password),
        hasProdCertPassword: Boolean(company.certificate_password),
        hasProdCrt: crtProdExists
    };
}

function formatHaciendaErrorMessage(res) {
    const payload = res?.data || res?.error || res;
    if (payload && typeof payload === 'object') {
        const code = payload.codigoMsg ? `[${payload.codigoMsg}] ` : '';
        const desc = payload.descripcionMsg || payload.mensaje || payload.message || '';
        const obsList = Array.isArray(payload.observaciones)
            ? payload.observaciones.filter(Boolean)
            : [];
        const obs = obsList.length > 0 ? ` — ${obsList.join(' | ')}` : '';
        const combined = `${code}${desc}${obs}`.trim();
        if (combined) return combined;
    }
    if (typeof res?.message === 'string' && res.message.trim()) return res.message.trim();
    if (typeof res?.error === 'string' && res.error.trim()) return res.error.trim();
    return 'Error en transmisión con Hacienda';
}

async function getTestSummary(companyId) {
    const [companies] = await pool.query(
        `SELECT id, razon_social, nombre_comercial, nit, nrc, ambiente, api_user,
                api_password, sandbox_use_prod_api_password, api_password_test,
                certificate_path, certificate_password, sandbox_use_prod_cert_password, certificate_password_test,
                certificate_crt_path, sandbox_use_prod_crt, certificate_crt_test_path
         FROM companies WHERE id = ?`,
        [companyId]
    );
    if (!companies.length) throw new Error('Empresa no encontrada');
    const company = companies[0];

    const [branches] = await pool.query(
        'SELECT id, codigo, nombre, codigo_mh, ambiente, departamento, municipio, distrito FROM branches WHERE company_id = ? ORDER BY es_casa_matriz DESC, id ASC LIMIT 1',
        [companyId]
    );
    const branch = branches[0] || null;
    const effectiveAmbiente = (branch && branch.ambiente) || company.ambiente;
    const isTestEnv = isTestAmbiente(effectiveAmbiente);

    // Conteo de DTEs en ambiente de pruebas (00 o 1)
    const [dteRows] = await pool.query(
        `SELECT tipo_dte, COUNT(*) as count 
         FROM dtes 
         WHERE company_id = ? AND status = 'ACCEPTED' AND (ambiente = '00' OR ambiente = '1' OR ambiente = 'test')
         GROUP BY tipo_dte`,
        [companyId]
    );
    const countMap = {};
    dteRows.forEach(r => { countMap[r.tipo_dte] = Number(r.count); });

    // Invalidaciones en ambiente de pruebas
    const [invRows] = await pool.query(
        `SELECT COUNT(*) as count 
         FROM dtes 
         WHERE company_id = ? AND status = 'INVALIDADO' AND (ambiente = '00' OR ambiente = '1' OR ambiente = 'test')`,
        [companyId]
    );
    const invalidationCount = Number(invRows[0]?.count || 0);

    // Contingencias de pruebas (si la empresa opera en Producción, solo contar contingencias marcadas con ambiente = '00')
    const contEnvFilter = isTestEnv ? `AND (ambiente = '00' OR ambiente IS NULL)` : `AND ambiente = '00'`;
    const [contRows] = await pool.query(
        `SELECT COUNT(*) as count FROM dte_contingencies WHERE company_id = ? AND (sello_recepcion IS NOT NULL OR estado = "CLOSED") ${contEnvFilter}`,
        [companyId]
    );
    const contingencyCount = Number(contRows[0]?.count || 0);

    let mandatoryCompleted = 0;
    let totalCompleted = 0;

    const tests = TEST_CATALOG.map(t => {
        let completed = 0;
        if (t.key === 'invalidacion') completed = invalidationCount;
        else if (t.key === 'contingencia') completed = contingencyCount;
        else if (t.key === 'retorno') completed = countMap['18'] || 0;
        else if (t.key === 'operaciones_especiales') completed = countMap['17'] || 0;
        else completed = countMap[t.code] || 0;

        const effectiveCompleted = Math.min(completed, t.required);
        if (t.isMandatory) mandatoryCompleted += effectiveCompleted;
        totalCompleted += effectiveCompleted;

        return {
            ...t,
            completed,
            pending: Math.max(0, t.required - completed),
            percentage: Math.min(100, Math.round((completed / t.required) * 100)),
            isFinished: completed >= t.required
        };
    });

    const sandboxConfig = buildSandboxConfigPayload(company);

    return {
        company: {
            id: company.id,
            razon_social: company.razon_social,
            nombre_comercial: company.nombre_comercial,
            nit: company.nit,
            nrc: company.nrc,
            ambiente: company.ambiente,
            effectiveAmbiente,
            isTestEnv,
            hasCertificate: Boolean(company.certificate_path || company.certificate_crt_path || sandboxConfig.hasCrtTest),
            hasApiUser: Boolean(company.api_user || company.nit)
        },
        sandboxConfig,
        branch: branch ? { id: branch.id, codigo: branch.codigo, nombre: branch.nombre, codigo_mh: branch.codigo_mh, ambiente: branch.ambiente } : null,
        tests,
        mandatorySummary: {
            required: 215,
            completed: mandatoryCompleted,
            percentage: Math.min(100, Math.round((mandatoryCompleted / 215) * 100)),
            isFinished: mandatoryCompleted >= 215
        },
        totalSummary: {
            required: 615,
            completed: totalCompleted,
            percentage: Math.min(100, Math.round((totalCompleted / 615) * 100)),
            isFinished: totalCompleted >= 615
        }
    };
}

async function updateSandboxConfig(companyId, body = {}, file = null) {
    try {
        const [companies] = await pool.query('SELECT * FROM companies WHERE id = ?', [companyId]);
        if (!companies.length) throw new Error('Empresa no encontrada');
        const company = companies[0];

        const updates = [];
        const params = [];

        if (body.sandbox_use_prod_api_password !== undefined) {
            updates.push('sandbox_use_prod_api_password = ?');
            params.push(toBool(body.sandbox_use_prod_api_password, true) ? 1 : 0);
        }
        if (body.sandbox_use_prod_cert_password !== undefined) {
            updates.push('sandbox_use_prod_cert_password = ?');
            params.push(toBool(body.sandbox_use_prod_cert_password, true) ? 1 : 0);
        }
        if (body.sandbox_use_prod_crt !== undefined) {
            updates.push('sandbox_use_prod_crt = ?');
            params.push(toBool(body.sandbox_use_prod_crt, false) ? 1 : 0);
        }

        if (typeof body.api_password_test === 'string' && body.api_password_test.trim() !== '') {
            updates.push('api_password_test = ?');
            params.push(body.api_password_test.trim());
        } else if (toBool(body.clear_api_password_test, false)) {
            updates.push('api_password_test = NULL');
        }

        if (typeof body.certificate_password_test === 'string' && body.certificate_password_test.trim() !== '') {
            updates.push('certificate_password_test = ?');
            params.push(body.certificate_password_test.trim());
        } else if (toBool(body.clear_cert_password_test, false)) {
            updates.push('certificate_password_test = NULL');
        }

        if (file && file.path && fs.existsSync(file.path)) {
            const cleanNit = String(company.nit || company.id).replace(/\D/g, '') || String(company.id);
            if (!fs.existsSync(SANDBOX_CRT_DIR)) {
                fs.mkdirSync(SANDBOX_CRT_DIR, { recursive: true });
            }
            const destPath = path.join(SANDBOX_CRT_DIR, `${cleanNit}.crt`);
            if (path.resolve(file.path) !== path.resolve(destPath)) {
                fs.copyFileSync(file.path, destPath);
                try { fs.unlinkSync(file.path); } catch (_) { /* noop */ }
            }
            updates.push('certificate_crt_test_path = ?');
            params.push(destPath);
        } else if (toBool(body.remove_crt_test, false)) {
            const existingPath = company.certificate_crt_test_path;
            if (existingPath && fs.existsSync(existingPath)) {
                const resolvedExisting = path.resolve(existingPath);
                const resolvedDir = path.resolve(SANDBOX_CRT_DIR);
                if (resolvedExisting.startsWith(resolvedDir)) {
                    try { fs.unlinkSync(resolvedExisting); } catch (_) { /* noop */ }
                }
            }
            updates.push('certificate_crt_test_path = NULL');
        }

        if (updates.length > 0) {
            params.push(companyId);
            await pool.query(`UPDATE companies SET ${updates.join(', ')} WHERE id = ?`, params);
        }

        const [updatedRows] = await pool.query('SELECT * FROM companies WHERE id = ?', [companyId]);
        return {
            sandboxConfig: buildSandboxConfigPayload(updatedRows[0])
        };
    } catch (error) {
        if (file && file.path && fs.existsSync(file.path)) {
            try { fs.unlinkSync(file.path); } catch (_) { /* noop */ }
        }
        throw error;
    }
}

function validateSandboxCredentialsBeforeEmit(company) {
    const useProdApiPwd = toBool(company.sandbox_use_prod_api_password, true);
    const useProdCertPwd = toBool(company.sandbox_use_prod_cert_password, true);

    if (useProdApiPwd && !company.api_password) {
        throw new Error('La empresa no tiene configurada la Clave API de Producción para reutilizar en Pruebas. Configure una clave en "Credenciales de Pruebas (Sandbox)".');
    }
    if (!useProdApiPwd && !company.api_password_test) {
        throw new Error('Seleccionó usar una Clave API diferente para Pruebas (00), pero aún no la ha guardado en "Credenciales de Pruebas (Sandbox)".');
    }
    if (useProdCertPwd && !company.certificate_password) {
        throw new Error('La empresa no tiene configurada la Clave de Certificado de Producción para reutilizar en Pruebas. Configure una clave en "Credenciales de Pruebas (Sandbox)".');
    }
    if (!useProdCertPwd && !company.certificate_password_test) {
        throw new Error('Seleccionó usar una Clave de Certificado diferente para Pruebas (00), pero aún no la ha guardado en "Credenciales de Pruebas (Sandbox)".');
    }
}

async function emitSingleTest(companyId, testType, user) {
    const [companies] = await pool.query('SELECT * FROM companies WHERE id = ?', [companyId]);
    if (!companies.length) throw new Error('Empresa no encontrada');
    const company = companies[0];

    const [branches] = await pool.query(
        'SELECT * FROM branches WHERE company_id = ? ORDER BY es_casa_matriz DESC, id ASC LIMIT 1',
        [companyId]
    );
    const branch = branches[0];
    if (!branch) throw new Error('La empresa no tiene ninguna sucursal registrada');

    // Validar credenciales de Sandbox (00) sin exigir cambiar el ambiente de Producción de la empresa
    validateSandboxCredentialsBeforeEmit(company);

    const token = jwt.sign(
        { id: user.id || 1, username: user.username || 'admin', company_id: companyId, branch_id: branch.id },
        DTE_JWT_SECRET,
        { expiresIn: '15m' }
    );

    // 1. Evento de Invalidación (solo sobre DTEs emitidos en ambiente de Pruebas 00)
    if (testType === 'invalidacion') {
        const [acceptedDocs] = await pool.query(
            `SELECT codigo_generacion FROM dtes
             WHERE company_id = ? AND status = "ACCEPTED" AND ambiente IN ('00', '1', 'test')
             ORDER BY id DESC LIMIT 1`,
            [companyId]
        );
        let targetCodGen = acceptedDocs[0]?.codigo_generacion;
        if (!targetCodGen) {
            const prevTest = await executeTestEmit(token, companyId, buildFacturaPayload(company, branch));
            if (!prevTest.success) throw new Error(`No se pudo emitir documento previo para invalidación: ${prevTest.message || prevTest.error}`);
            targetCodGen = prevTest.codigoGeneracion;
        }

        const invPayload = {
            codigoGeneracion: targetCodGen,
            motivo: 2,
            descripcion: 'Prueba de invalidación para acreditación de Hacienda',
            nombreResponsable: company.razon_social || 'RESPONSABLE PRUEBA',
            tipDocResponsable: '36',
            numDocResponsable: (company.nit || '').replace(/\D/g, ''),
            nombreSolicita: 'MINISTERIO DE HACIENDA',
            tipDocSolicita: '36',
            numDocSolicita: (company.nit || '').replace(/\D/g, '')
        };

        const res = await callDteApi('/invalidation/invalidate', 'POST', invPayload, token, companyId);
        return {
            success: res.success,
            testType: 'invalidacion',
            codigoGeneracion: targetCodGen,
            estadoHacienda: res.data?.estado || (res.success ? 'PROCESADO' : 'RECHAZADO'),
            selloRecepcion: res.data?.selloRecibido || res.selloRecepcion || null,
            message: res.message || (res.success ? 'Invalidación procesada exitosamente por MH' : 'Rechazo de invalidación'),
            data: res.data || res
        };
    }

    // 2. Evento de Contingencia (19 — forzado exclusivamente en Sandbox 00)
    if (testType === 'contingencia') {
        const startRes = await callDteApi('/contingency/start', 'POST', {
            motivo: 'Prueba de contingencia acreditación MH',
            tipoContingencia: 1,
            forceAmbiente: '00'
        }, token, companyId);
        if (!startRes.success || !startRes.contingencyId) {
            throw new Error(`No se pudo iniciar modo contingencia: ${startRes.message || 'Error desconocido'}`);
        }
        const contingencyId = startRes.contingencyId;

        // Emitir DTE bajo contingencia en Sandbox (tipoModelo: 2, tipoOperacion: 2, ambiente: '00')
        const dtePayload = { ...buildFacturaPayload(company, branch), forceAmbiente: '00' };
        const dteRes = await callDteApi('/dte/emit', 'POST', dtePayload, token, companyId);
        if (!dteRes.success) {
            await pool.query('DELETE FROM dte_contingencies WHERE id = ?', [contingencyId]);
            throw new Error(`Falla al emitir DTE en contingencia: ${dteRes.message || dteRes.error}`);
        }

        // Cerrar período y transmitir reporte de contingencia firmado a Hacienda
        const stopRes = await callDteApi(`/contingency/stop/${contingencyId}`, 'POST', null, token, companyId);
        const report = stopRes.report || {};

        if (!stopRes.success) {
            // Limpiar el período de prueba abierto para no dejar el Sandbox bloqueado en contingencia
            await pool.query('DELETE FROM dte_contingency_documents WHERE contingency_id = ?', [contingencyId]).catch(() => {});
            await pool.query('DELETE FROM dte_contingencies WHERE id = ? AND ambiente = "00"', [contingencyId]).catch(() => {});
        }

        return {
            success: Boolean(stopRes.success && report.success),
            testType: 'contingencia',
            codigoGeneracion: report.reportCodigoGeneracion || dteRes.codigoGeneracion,
            numeroControl: null,
            estadoHacienda: report.haciendaResponse?.estado || (stopRes.success ? 'PROCESADO' : 'RECHAZADO'),
            selloRecepcion: report.selloRecepcion || report.haciendaResponse?.selloRecibido || null,
            message: report.success ? 'Evento de contingencia recibido y procesado por Hacienda' : (stopRes.message || 'Error en reporte de contingencia'),
            data: report.haciendaResponse || stopRes
        };
    }

    // 3. Evento de Retorno (ERET — solo sobre Facturas emitidas en ambiente de Pruebas 00)
    if (testType === 'retorno') {
        const [retDocs] = await pool.query(
            `SELECT codigo_generacion FROM dtes
             WHERE company_id = ? AND tipo_dte = "01" AND status = "ACCEPTED" AND ambiente IN ('00', '1', 'test')
             ORDER BY id DESC LIMIT 1`,
            [companyId]
        );
        let originalCodGen = retDocs[0]?.codigo_generacion;
        if (!originalCodGen) {
            const prevTest = await executeTestEmit(token, companyId, buildFacturaPayload(company, branch));
            if (!prevTest.success) throw new Error('No se pudo emitir factura previa para retorno');
            originalCodGen = prevTest.codigoGeneracion;
        }

        const res = await callDteApi('/retorno/emit', 'POST', {
            codigoGeneracionOriginal: originalCodGen,
            items: [{ numItem: 1, cantidad: 1, motivo: 'Devolución de mercadería de prueba' }]
        }, token, companyId);

        return {
            success: res.success,
            testType: 'retorno',
            codigoGeneracion: res.codigoGeneracion || originalCodGen,
            estadoHacienda: res.data?.estado || (res.success ? 'PROCESADO' : 'RECHAZADO'),
            selloRecepcion: res.data?.selloRecibido || null,
            message: res.message || (res.success ? 'Evento de Retorno procesado' : 'Rechazo de retorno'),
            data: res.data || res
        };
    }

    // 4. Documentos DTE Estándar (01, 03, 04, 05, 06, 07, 11, etc.)
    const dtePayload = await buildTestPayload(testType, company, branch);
    return await executeTestEmit(token, companyId, dtePayload, testType);
}

async function callDteApi(endpoint, method, body, token, companyId) {
    try {
        const res = await fetch(`${DTE_API_URL}${endpoint}`, {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
                'x-company-id': String(companyId)
            },
            body: body ? JSON.stringify(body) : undefined
        });
        return await res.json();
    } catch (e) {
        if (e.code === 'ECONNREFUSED' || e.message?.includes('fetch failed')) {
            throw new Error('El microservicio dte-api (puerto 5000) no responde o está apagado. Inícialo con pnpm run dev en dte-api.');
        }
        throw e;
    }
}

async function executeTestEmit(token, companyId, payload, testType = '01') {
    const sandboxPayload = { ...payload, forceAmbiente: '00' };
    const res = await callDteApi('/dte/emit', 'POST', sandboxPayload, token, companyId);
    const success = Boolean(res.success);
    return {
        success,
        testType: payload.tipoDte || testType,
        codigoGeneracion: res.codigoGeneracion || null,
        numeroControl: res.numeroControl || null,
        selloRecepcion: res.data?.selloRecibido || null,
        fhProcesamiento: res.data?.fhProcesamiento || null,
        estadoHacienda: res.estadoHacienda || res.data?.estado || (success ? 'PROCESADO' : 'RECHAZADO'),
        message: success
            ? (res.message || 'DTE de prueba procesado por Hacienda')
            : formatHaciendaErrorMessage(res),
        details: res.data || res
    };
}

module.exports = {
    getTestSummary,
    updateSandboxConfig,
    emitSingleTest
};
