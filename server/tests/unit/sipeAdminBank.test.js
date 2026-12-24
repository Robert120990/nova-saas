const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
    toIsoDate,
    computeMovementFingerprint,
    assertDateNotInClosedPeriod
} = require('../../src/services/sipeAdminBank.service');

describe('sipeAdminBank.service - Integridad bancaria hacia db_sipe_admin', () => {
    it('convierte fechas DD/MM/YYYY y YYYY-MM-DD a ISO correctamente', () => {
        assert.strictEqual(toIsoDate('24/12/2026'), '2026-12-24');
        assert.strictEqual(toIsoDate('2026-12-24T10:00:00Z'), '2026-12-24');
        assert.strictEqual(toIsoDate(''), null);
    });

    it('genera fingerprint SHA-256 determinístico compatible con SIPE Admin', () => {
        const fp1 = computeMovementFingerprint({
            cuentaBancariaId: 541,
            fecha: '24/12/2026',
            documento: '  232555434 ',
            cargo: 0,
            abono: 9608.92,
            concepto: 'puma miraflores (24/12/2026)'
        });
        const fp2 = computeMovementFingerprint({
            cuentaBancariaId: '541',
            fecha: '2026-12-24',
            documento: '232555434',
            cargo: '0.00',
            abono: '9608.92',
            concepto: 'PUMA MIRAFLORES (24/12/2026)'
        });
        assert.strictEqual(fp1, fp2);
        assert.strictEqual(fp1.length, 64);
    });

    it('bloquea escrituras en fechas dentro de período de conciliación cerrado', async () => {
        const mockConnClosed = {
            query: async () => [[{ fecha_corte: '2026-12-20' }]]
        };
        await assert.rejects(
            () => assertDateNotInClosedPeriod(mockConnClosed, 541, '2026-12-20', '10000033001900'),
            /Período de conciliación cerrado hasta 2026-12-20/
        );

        await assert.doesNotReject(
            () => assertDateNotInClosedPeriod(mockConnClosed, 541, '2026-12-21', '10000033001900')
        );

        const mockConnMissingTable = {
            query: async () => {
                const err = new Error('no table');
                err.code = 'ER_NO_SUCH_TABLE';
                throw err;
            }
        };
        await assert.doesNotReject(
            () => assertDateNotInClosedPeriod(mockConnMissingTable, 541, '2026-12-20', '10000033001900')
        );
    });
});
