import { formatDate, getTodayString } from '../../utils/dateUtils';

export const CCF_ADJUSTMENT_MAX_MONTHS = 3;

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Extracts a YYYY-MM-DD date string without timezone shift.
 */
export function extractYmdDate(rawDate) {
    if (!rawDate) return null;
    if (rawDate instanceof Date) {
        if (Number.isNaN(rawDate.getTime())) return null;
        return `${rawDate.getFullYear()}-${pad2(rawDate.getMonth() + 1)}-${pad2(rawDate.getDate())}`;
    }
    const match = String(rawDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Adds calendar months to a YYYY-MM-DD string, clamping to the end of the target month.
 */
export function addCalendarMonthsYmd(ymd, months = CCF_ADJUSTMENT_MAX_MONTHS) {
    const clean = extractYmdDate(ymd);
    if (!clean) return null;
    const [yearStr, monthStr, dayStr] = clean.split('-');
    const year = parseInt(yearStr, 10);
    const monthIndex = parseInt(monthStr, 10) - 1;
    const day = parseInt(dayStr, 10);

    const targetMonthTotal = monthIndex + months;
    const targetYear = year + Math.floor(targetMonthTotal / 12);
    const targetMonthIndex = ((targetMonthTotal % 12) + 12) % 12;
    const lastDayOfTargetMonth = new Date(targetYear, targetMonthIndex + 1, 0).getDate();
    const clampedDay = Math.min(day, lastDayOfTargetMonth);

    return `${targetYear}-${pad2(targetMonthIndex + 1)}-${pad2(clampedDay)}`;
}

function getNoteReferenceLabel(note) {
    if (!note) return '';
    return note.numero_control || note.codigo_generacion || (note.id ? `#${note.id}` : '');
}

/**
 * Evaluates whether a Crédito Fiscal (DTE-03) can be modified to emit a
 * Nota de Crédito (DTE-05) or Nota de Débito (DTE-06).
 *
 * Rules:
 * 1. Must be ACCEPTED and not voided/invalidated.
 * 2. Must not have any active Credit Note (05) or Debit Note (06).
 * 3. Must be within 3 calendar months from emission date.
 */
export function evaluateCcfModificationEligibility(sale, todayYmd = getTodayString()) {
    const docType = String(sale?.tipo_documento || sale?.dte_type || '').trim();
    const isCcf = docType === '03';
    const emissionYmd = extractYmdDate(sale?.fecha_emision);
    const deadlineYmd = emissionYmd ? addCalendarMonthsYmd(emissionYmd, CCF_ADJUSTMENT_MAX_MONTHS) : null;

    if (!isCcf) {
        return {
            eligible: true,
            isCcf: false,
            code: null,
            badge: null,
            reason: null,
            emissionYmd,
            deadlineYmd: null,
            existingNote: null
        };
    }

    const estadoLower = String(sale?.estado || '').trim().toLowerCase();
    const dteStatusUpper = String(sale?.dte_status || '').trim().toUpperCase();
    const isInvalidated = ['anulado', 'anulada', 'invalidado'].includes(estadoLower) || dteStatusUpper === 'INVALIDADO';

    if (isInvalidated || dteStatusUpper !== 'ACCEPTED') {
        return {
            eligible: false,
            isCcf: true,
            code: 'INVALID_STATUS',
            badge: isInvalidated ? 'Anulado' : 'No aceptado',
            reason: isInvalidated
                ? 'El Crédito Fiscal se encuentra anulado/invalidado y no admite modificaciones.'
                : 'Solo se pueden modificar Créditos Fiscales aceptados por Hacienda.',
            emissionYmd,
            deadlineYmd,
            existingNote: null
        };
    }

    const activeCreditNotes = Array.isArray(sale?.credit_notes) ? sale.credit_notes : [];
    const activeDebitNotes = Array.isArray(sale?.debit_notes) ? sale.debit_notes : [];
    const hasCreditNote = Boolean(sale?.has_credit_note) || activeCreditNotes.length > 0;
    const hasDebitNote = Boolean(sale?.has_debit_note) || activeDebitNotes.length > 0;

    if (hasCreditNote) {
        const existingNote = activeCreditNotes[0] || null;
        const refLabel = getNoteReferenceLabel(existingNote);
        return {
            eligible: false,
            isCcf: true,
            code: 'HAS_CREDIT_NOTE',
            badge: 'Con NC',
            reason: `Este Crédito Fiscal ya tiene una Nota de Crédito (DTE-05) activa${refLabel ? ` (${refLabel})` : ''}. No se permite emitir otra Nota de Crédito ni Nota de Débito.`,
            emissionYmd,
            deadlineYmd,
            existingNote
        };
    }

    if (hasDebitNote) {
        const existingNote = activeDebitNotes[0] || null;
        const refLabel = getNoteReferenceLabel(existingNote);
        return {
            eligible: false,
            isCcf: true,
            code: 'HAS_DEBIT_NOTE',
            badge: 'Con ND',
            reason: `Este Crédito Fiscal ya tiene una Nota de Débito (DTE-06) activa${refLabel ? ` (${refLabel})` : ''}. No se permite emitir otra Nota de Crédito ni Nota de Débito.`,
            emissionYmd,
            deadlineYmd,
            existingNote
        };
    }

    const cleanToday = extractYmdDate(todayYmd) || getTodayString();
    if (!emissionYmd) {
        return {
            eligible: false,
            isCcf: true,
            code: 'PERIOD_EXPIRED',
            badge: 'Sin fecha',
            reason: 'No se pudo determinar la fecha de emisión del Crédito Fiscal para validar el período de 3 meses.',
            emissionYmd: null,
            deadlineYmd: null,
            existingNote: null
        };
    }

    if (deadlineYmd && cleanToday > deadlineYmd) {
        return {
            eligible: false,
            isCcf: true,
            code: 'PERIOD_EXPIRED',
            badge: 'Fuera de plazo',
            reason: `Período vencido: el Crédito Fiscal del ${formatDate(emissionYmd)} superó el plazo válido de ${CCF_ADJUSTMENT_MAX_MONTHS} meses (venció el ${formatDate(deadlineYmd)}).`,
            emissionYmd,
            deadlineYmd,
            existingNote: null
        };
    }

    return {
        eligible: true,
        isCcf: true,
        code: null,
        badge: null,
        reason: null,
        emissionYmd,
        deadlineYmd,
        existingNote: null
    };
}

/**
 * Validates the emission date of a manually referenced CCF (03) against the 3-month window.
 */
export function validateManualCcfEmissionDate(emissionDateYmd, todayYmd = getTodayString()) {
    const emissionYmd = extractYmdDate(emissionDateYmd);
    const cleanToday = extractYmdDate(todayYmd) || getTodayString();

    if (!emissionYmd) {
        return {
            valid: false,
            deadlineYmd: null,
            reason: 'La fecha de emisión del Crédito Fiscal no es válida.'
        };
    }

    const deadlineYmd = addCalendarMonthsYmd(emissionYmd, CCF_ADJUSTMENT_MAX_MONTHS);
    if (deadlineYmd && cleanToday > deadlineYmd) {
        return {
            valid: false,
            deadlineYmd,
            reason: `El Crédito Fiscal emitido el ${formatDate(emissionYmd)} está fuera del período válido de ${CCF_ADJUSTMENT_MAX_MONTHS} meses (venció el ${formatDate(deadlineYmd)}).`
        };
    }

    return {
        valid: true,
        deadlineYmd,
        reason: null
    };
}
