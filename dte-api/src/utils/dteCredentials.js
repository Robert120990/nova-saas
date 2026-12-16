/**
 * Resolución unificada de credenciales DTE por ambiente (Producción '01' vs Pruebas/Sandbox '00').
 * Permite ejecutar pruebas ante Hacienda Sandbox (00) desde empresas que operan en Producción (01),
 * eligiendo qué credenciales reutilizar de Producción y cuáles usar exclusivas de Pruebas.
 */

const fs = require('fs');
const { getMHAmbiente } = require('../config/haciendaConfig');

function toBool(val, defaultValue = false) {
    if (val === undefined || val === null) return defaultValue;
    return val === true || val === 1 || val === '1' || val === 'true';
}

/**
 * Resuelve credenciales de API y firma según el ambiente efectivo de transmisión ('00' o '01').
 * @param {Object} company Fila de tabla companies
 * @param {string} targetAmbiente Ambiente objetivo ('00', '01', '1', '2', 'test', 'produccion')
 * @param {string|null} bodyCertPassword Contraseña opcional enviada en el request
 */
function resolveDteCredentials(company, targetAmbiente, bodyCertPassword = null) {
    const mhAmbiente = getMHAmbiente(targetAmbiente);
    const apiUser = (company.api_user || '').trim() || String(company.nit || '').replace(/\D/g, '');

    if (mhAmbiente === '01') {
        return {
            mhAmbiente: '01',
            apiUser,
            apiPassword: company.api_password,
            certificatePath: company.certificate_path || null,
            certificateCrtPath: company.certificate_crt_path || null,
            certificatePassword: bodyCertPassword || company.certificate_password,
            signerAmbiente: '01',
            preferNativeCrt: false,
            strictCustomCrt: false
        };
    }

    // Ambiente Pruebas / Sandbox ('00')
    const companyIsNativeTest = getMHAmbiente(company.ambiente) === '00';
    const useProdApiPwd = toBool(company.sandbox_use_prod_api_password, true);
    const useProdCertPwd = toBool(company.sandbox_use_prod_cert_password, true);
    const useProdCrt = toBool(company.sandbox_use_prod_crt, false);

    let apiPassword;
    if (useProdApiPwd) {
        apiPassword = company.api_password;
    } else {
        if (!company.api_password_test) {
            throw new Error(
                'Configuró usar una Clave API exclusiva para Pruebas (00), pero aún no la ha guardado en "Credenciales de Pruebas (Sandbox)".'
            );
        }
        apiPassword = company.api_password_test;
    }

    let certificatePassword;
    if (bodyCertPassword) {
        certificatePassword = bodyCertPassword;
    } else if (useProdCertPwd) {
        certificatePassword = company.certificate_password;
    } else {
        if (!company.certificate_password_test) {
            throw new Error(
                'Configuró usar una Clave de Certificado exclusiva para Pruebas (00), pero aún no la ha guardado en "Credenciales de Pruebas (Sandbox)".'
            );
        }
        certificatePassword = company.certificate_password_test;
    }

    let certificateCrtPath = null;
    let certificatePath = null;
    let signerAmbiente = '00';
    let preferNativeCrt = false;
    let strictCustomCrt = false;

    if (useProdCrt) {
        // Usuario indicó explícitamente reutilizar el CRT principal (Producción)
        certificateCrtPath = company.certificate_crt_path || null;
        certificatePath = company.certificate_path || null;
        signerAmbiente = '01';
        preferNativeCrt = Boolean(certificateCrtPath && fs.existsSync(certificateCrtPath));
        strictCustomCrt = false;
    } else if (company.certificate_crt_test_path && fs.existsSync(company.certificate_crt_test_path)) {
        // CRT de Pruebas subido directamente en el sistema -> firma nativa directa con ese CRT (sin sobrescribir Producción)
        certificateCrtPath = company.certificate_crt_test_path;
        signerAmbiente = '00';
        preferNativeCrt = true;
        strictCustomCrt = true;
    } else if (companyIsNativeTest) {
        // Empresa ya configurada nativamente en Pruebas: su certificate_crt_path estándar ya es el de pruebas
        certificateCrtPath = company.certificate_crt_path || null;
        certificatePath = company.certificate_path || null;
        signerAmbiente = '00';
        preferNativeCrt = false;
        strictCustomCrt = false;
    } else {
        // Empresa de Producción corriendo Sandbox sin CRT local de pruebas -> usa firmador externo de Pruebas (:8114)
        // strictCustomCrt=true impide caer silenciosamente al CRT de Producción si :8114 no tiene el certificado
        certificateCrtPath = null;
        certificatePath = null;
        signerAmbiente = '00';
        preferNativeCrt = false;
        strictCustomCrt = true;
    }

    return {
        mhAmbiente: '00',
        apiUser,
        apiPassword,
        certificatePath,
        certificateCrtPath,
        certificatePassword,
        signerAmbiente,
        preferNativeCrt,
        strictCustomCrt
    };
}

module.exports = {
    resolveDteCredentials
};
