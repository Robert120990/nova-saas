const CCF_ADJUSTMENT_MAX_MONTHS = 3;

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Extracts a normalized YYYY-MM-DD string from a Date object or string
 * without introducing UTC shift on MySQL DATE columns.
 */
function extractYmdDate(rawDate) {
    if (!rawDate) return null;
    if (rawDate instanceof Date) {
        if (Number.isNaN(rawDate.getTime())) return null;
        return `${rawDate.getFullYear()}-${pad2(rawDate.getMonth() + 1)}-${pad2(rawDate.getDate())}`;
    }
    const str = String(rawDate).trim();
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Returns the current date (YYYY-MM-DD) in America/El_Salvador timezone.
 */
function getElSalvadorTodayYmd(referenceDate = new Date()) {
    const ref = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/El_Salvador',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    const parts = formatter.formatToParts(ref);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
        return `${year}-${month}-${day}`;
    }
    return extractYmdDate(ref);
}

/**
 * Adds calendar months to a YYYY-MM-DD date, clamping to the last day
 * of the target month (e.g. 2026-11-30 + 3 months -> 2027-02-28).
 */
function addCalendarMonthsYmd(ymd, months = CCF_ADJUSTMENT_MAX_MONTHS) {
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

/**
 * Formats a YYYY-MM-DD string as DD/MM/YYYY for Spanish user-facing messages.
 */
function formatYmdToEsSv(ymd) {
    const clean = extractYmdDate(ymd);
    if (!clean) return '';
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
}

/**
 * Validates that a CCF (03) emission date is within the allowed 3 calendar months window.
 */
function validateCcfAdjustmentPeriod(emissionDate, referenceDate = new Date()) {
    const emissionYmd = extractYmdDate(emissionDate);
    const todayYmd = typeof referenceDate === 'string'
        ? extractYmdDate(referenceDate)
        : getElSalvadorTodayYmd(referenceDate);

    if (!emissionYmd) {
        return {
            valid: false,
            emissionYmd: null,
            deadlineYmd: null,
            todayYmd,
            reason: 'No se pudo determinar la fecha de emisión del Crédito Fiscal para validar el período permitido.'
        };
    }

    const deadlineYmd = addCalendarMonthsYmd(emissionYmd, CCF_ADJUSTMENT_MAX_MONTHS);
    if (todayYmd && deadlineYmd && todayYmd > deadlineYmd) {
        return {
            valid: false,
            emissionYmd,
            deadlineYmd,
            todayYmd,
            reason: `El Crédito Fiscal emitido el ${formatYmdToEsSv(emissionYmd)} se encuentra fuera del período válido de ${CCF_ADJUSTMENT_MAX_MONTHS} meses (venció el ${formatYmdToEsSv(deadlineYmd)}). No se puede emitir Nota de Crédito ni Nota de Débito.`
        };
    }

    return {
        valid: true,
        emissionYmd,
        deadlineYmd,
        todayYmd,
        reason: null
    };
}

function getNoteReferenceLabel(note) {
    if (!note) return '';
    return note.numero_control || note.codigo_generacion || (note.id ? `#${note.id}` : '');
}

/**
 * Validates full eligibility of a CCF (03) to receive a Credit Note (05) or Debit Note (06):
 * 1. Must not be voided/invalidated.
 * 2. Must be within 3 calendar months from emission date.
 * 3. Must not already have an active Credit Note (05).
 * 4. Must not already have an active Debit Note (06).
 */
function validateCcfAdjustmentEligibility({
    docType,
    estado,
    dteStatus,
    emissionDate,
    activeCreditNotes = [],
    activeDebitNotes = [],
    referenceDate = new Date()
}) {
    const normalizedType = String(docType || '').trim();
    if (normalizedType !== '03') {
        return {
            eligible: true,
            code: null,
            reason: null,
            emissionYmd: extractYmdDate(emissionDate),
            deadlineYmd: null,
            existingNote: null
        };
    }

    const estadoLower = String(estado || '').trim().toLowerCase();
    const dteStatusUpper = String(dteStatus || '').trim().toUpperCase();
    if (['anulado', 'anulada', 'invalidado'].includes(estadoLower) || dteStatusUpper === 'INVALIDADO') {
        return {
            eligible: false,
            code: 'VOIDED',
            reason: 'El Crédito Fiscal se encuentra anulado/invalidado y no admite Notas de Crédito ni Notas de Débito.',
            emissionYmd: extractYmdDate(emissionDate),
            deadlineYmd: null,
            existingNote: null
        };
    }

    if (Array.isArray(activeCreditNotes) && activeCreditNotes.length > 0) {
        const existing = activeCreditNotes[0];
        const refLabel = getNoteReferenceLabel(existing);
        return {
            eligible: false,
            code: 'HAS_CREDIT_NOTE',
            reason: `Este Crédito Fiscal ya posee una Nota de Crédito (DTE-05) activa${refLabel ? ` (${refLabel})` : ''}. No se permite emitir otra Nota de Crédito ni Nota de Débito sobre el mismo documento.`,
            emissionYmd: extractYmdDate(emissionDate),
            deadlineYmd: addCalendarMonthsYmd(emissionDate, CCF_ADJUSTMENT_MAX_MONTHS),
            existingNote: existing
        };
    }

    if (Array.isArray(activeDebitNotes) && activeDebitNotes.length > 0) {
        const existing = activeDebitNotes[0];
        const refLabel = getNoteReferenceLabel(existing);
        return {
            eligible: false,
            code: 'HAS_DEBIT_NOTE',
            reason: `Este Crédito Fiscal ya posee una Nota de Débito (DTE-06) activa${refLabel ? ` (${refLabel})` : ''}. No se permite emitir otra Nota de Crédito ni Nota de Débito sobre el mismo documento.`,
            emissionYmd: extractYmdDate(emissionDate),
            deadlineYmd: addCalendarMonthsYmd(emissionDate, CCF_ADJUSTMENT_MAX_MONTHS),
            existingNote: existing
        };
    }

    const periodCheck = validateCcfAdjustmentPeriod(emissionDate, referenceDate);
    if (!periodCheck.valid) {
        return {
            eligible: false,
            code: 'PERIOD_EXPIRED',
            reason: periodCheck.reason,
            emissionYmd: periodCheck.emissionYmd,
            deadlineYmd: periodCheck.deadlineYmd,
            existingNote: null
        };
    }

    return {
        eligible: true,
        code: null,
        reason: null,
        emissionYmd: periodCheck.emissionYmd,
        deadlineYmd: periodCheck.deadlineYmd,
        existingNote: null
    };
}

module.exports = {
    CCF_ADJUSTMENT_MAX_MONTHS,
    extractYmdDate,
    getElSalvadorTodayYmd,
    addCalendarMonthsYmd,
    formatYmdToEsSv,
    validateCcfAdjustmentPeriod,
    validateCcfAdjustmentEligibility
};
