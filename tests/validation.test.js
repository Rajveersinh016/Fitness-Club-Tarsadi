/**
 * Validation / mass-assignment / injection regression suite (Phase 1 + 3).
 */

'use strict';

const assert = require('assert');
const v = require('../server/utils/validation');

module.exports = {
  suite: 'Input Validation & Injection Guards',
  cases: [
    {
      name: 'member patch ignores financial and identity fields (mass assignment blocked)',
      fn: () => {
        const { patch, errors } = v.memberPatch({
          name: 'Test Member',
          paidAmount: 99999,
          pendingAmount: 0,
          feeStatus: 'Paid',
          advanceCredit: 5000,
          id: 'GYM-999999',
          memberId: 'GYM-999999',
          createdAt: '2000-01-01'
        });
        assert.deepStrictEqual(errors, []);
        assert.strictEqual(patch.name, 'Test Member');
        assert.strictEqual(patch.paidAmount, undefined);
        assert.strictEqual(patch.pendingAmount, undefined);
        assert.strictEqual(patch.feeStatus, undefined);
        assert.strictEqual(patch.advanceCredit, undefined);
        assert.strictEqual(patch.id, undefined);
        assert.strictEqual(patch.memberId, undefined);
        assert.strictEqual(patch.createdAt, undefined);
      }
    },
    {
      name: 'member patch rejects malformed phone numbers and emails',
      fn: () => {
        const bad = v.memberPatch({ phone: 'abc', email: 'not-an-email' });
        assert.ok(bad.errors.length >= 2);
        const good = v.memberPatch({ phone: '+91 99258 62362', email: 'a@b.co' });
        assert.deepStrictEqual(good.errors, []);
        assert.strictEqual(good.patch.phone, '+91 99258 62362');
      }
    },
    {
      name: 'member patch normalises dates and caps feeAmount',
      fn: () => {
        const ok = v.memberPatch({ joinDate: '2026-12-12T10:00:00.000Z', feeAmount: '1500' });
        assert.deepStrictEqual(ok.errors, []);
        assert.strictEqual(ok.patch.joinDate, '2026-12-12');
        assert.strictEqual(ok.patch.feeAmount, 1500);

        const tooBig = v.memberPatch({ feeAmount: 99999999 });
        assert.strictEqual(tooBig.errors.length, 1);

        const badDate = v.memberPatch({ expiryDate: '31/12/2026' });
        assert.strictEqual(badDate.errors.length, 1);
      }
    },
    {
      name: 'payment patch enforces the method allow-list and amount bounds',
      fn: () => {
        const p = v.paymentPatch({ amount: '250.5', method: 'Crypto', reference: 'R-1' });
        assert.deepStrictEqual(p.errors, []);
        assert.strictEqual(p.patch.amount, 250.5);
        assert.strictEqual(p.patch.method, 'Cash', 'unknown method falls back to Cash');

        const zero = v.paymentPatch({ amount: 0 });
        assert.strictEqual(zero.errors.length, 1);
        const huge = v.paymentPatch({ amount: 900000 });
        assert.strictEqual(huge.errors.length, 1);
      }
    },
    {
      name: 'plan patch accepts comma-separated features and maps price to feeAmount',
      fn: () => {
        const p = v.planPatch({ name: 'Monthly', durationMonths: '1', feeAmount: 1500, features: 'Locker, Cardio' });
        assert.deepStrictEqual(p.errors, []);
        assert.strictEqual(p.patch.price, 1500);
        assert.strictEqual(p.patch.feeAmount, 1500);
        assert.deepStrictEqual(p.patch.features, ['Locker', 'Cardio']);
      }
    },
    {
      name: 'spreadsheet cells neutralise formula injection',
      fn: () => {
        assert.strictEqual(v.sanitizeCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
        assert.strictEqual(v.sanitizeCell('+91 9999999999'), "'+91 9999999999");
        assert.strictEqual(v.sanitizeCell('-5'), "'-5");
        assert.strictEqual(v.sanitizeCell('@cmd'), "'@cmd");
        assert.strictEqual(v.sanitizeCell('normal text'), 'normal text');
      }
    },
    {
      name: 'CSV export quotes values and neutralises formulas',
      fn: () => {
        assert.strictEqual(v.csvCell('plain'), '"plain"');
        assert.strictEqual(v.csvCell('he said "hi"'), '"he said ""hi"""');
        assert.strictEqual(v.csvCell('=1+1'), '"\'=1+1"');
      }
    },
    {
      name: 'text() clamps length and rejects non-scalar input',
      fn: () => {
        assert.strictEqual(v.text('  abc  '), 'abc');
        assert.strictEqual(v.text({ a: 1 }), '');
        assert.strictEqual(v.text('x'.repeat(600)).length, 500);
        assert.strictEqual(v.text('x'.repeat(600), 10).length, 10);
      }
    }
  ]
};
