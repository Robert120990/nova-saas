const pool = require('../../config/db');
const PDFDocument = require('pdfkit');
const { generatePlanillaPDF, generatePlanillaReciboPDF } = require('../../services/pdf.service');
const { numberToWords } = require('../../utils/numberToWords');
const notificationService = require('../../services/notification.service');

const TABLE = 'rh_planillas';
const LABEL = 'Planilla';

const MESES = [
    '', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const isBonificacionCuenta = (c) => {
    return c.codigo === '02' || (c.descripcion || '').toUpperCase().includes('BONIF');
};

const parseIdList = (val) => {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(Number).filter(n => !isNaN(n) && n > 0);
    return String(val).split(',').map(s => Number(s.trim())).filter(n => !isNaN(n) && n > 0);
};

const normalizeDiscountText = (str) => String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const matchesDiscountAccount = (discount, accountOrDetail) => {
    if (!discount || !accountOrDetail) return false;
    const targetCuentaId = accountOrDetail.cuenta_id !== undefined ? accountOrDetail.cuenta_id : accountOrDetail.id;
    if (discount.cuenta_id && targetCuentaId && Number(discount.cuenta_id) === Number(targetCuentaId)) {
        return true;
    }
    const descD = normalizeDiscountText(discount.desc_nombre || discount.descuento_nombre || discount.descripcion);
    const descC = normalizeDiscountText(accountOrDetail.descripcion);
    if (descD.includes('prestamo') && descC.includes('prestamo')) return true;
    if (descD.includes('procuraduria') && descC.includes('procuraduria')) return true;
    if ((descD.includes('fondo social') || descD.includes('fsv')) && (descC.includes('fondo social') || descC.includes('fsv'))) return true;
    if (descD.includes('anticipo') && descC.includes('anticipo')) return true;
    return false;
};

module.exports = {
    pool,
    PDFDocument,
    generatePlanillaPDF,
    generatePlanillaReciboPDF,
    numberToWords,
    notificationService,
    TABLE,
    LABEL,
    MESES,
    isBonificacionCuenta,
    parseIdList,
    matchesDiscountAccount
};
