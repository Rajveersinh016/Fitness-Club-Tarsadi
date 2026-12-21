/**
 * Phase 2 financial regression suite.
 * Covers audit Tests A–F plus month-end/leap-year clamping and money rounding.
 */

'use strict';

const assert = require('assert');
const finance = require('../server/services/finance.service');

const member = (fee, paid, dueDate) => ({
  feeAmount: fee,
  paidAmount: paid,
  feeDueDate: dueDate || ''
});

module.exports = {
  suite: 'Financial Domain (phase 2 / Tests A–F)',
  cases: [
    {
      name: 'round2 eliminates floating-point drift',
      fn: () => {
        assert.strictEqual(finance.round2(0.1 + 0.2), 0.3);
        assert.strictEqual(finance.round2(1000 / 3), 333.33);
        assert.strictEqual(finance.money('not-a-number'), 0);
      }
    },
    {
      name: 'Test A — 3000 fee paid in 1000 / 1500 / 500 installments',
      fn: () => {
        let state = member(3000, 0, '');
        const step1 = finance.applyPayment(state, 1000, { today: '2026-12-12' });
        assert.ok(step1.ok, 'first installment accepted');
        assert.strictEqual(step1.patch.pendingAmount, 2000);
        assert.strictEqual(step1.patch.feeStatus, 'Partial');

        state = { ...state, ...step1.patch };
        const step2 = finance.applyPayment(state, 1500, { today: '2026-12-12' });
        assert.ok(step2.ok);
        assert.strictEqual(step2.patch.pendingAmount, 500);
        assert.strictEqual(step2.patch.feeStatus, 'Partial');

        state = { ...state, ...step2.patch };
        const step3 = finance.applyPayment(state, 500, { today: '2026-12-12' });
        assert.ok(step3.ok);
        assert.strictEqual(step3.patch.pendingAmount, 0);
        assert.strictEqual(step3.patch.feeStatus, 'Paid');
        assert.strictEqual(step3.patch.advanceCredit, 0);
      }
    },
    {
      name: 'Test B — overpayment rejected, then accepted with allowCredit and persisted by the ledger',
      fn: () => {
        const state = member(3000, 0, '');

        const rejected = finance.applyPayment(state, 3500, { today: '2026-12-12' });
        assert.strictEqual(rejected.ok, false);
        assert.strictEqual(rejected.code, 'OVERPAYMENT_NOT_PERMITTED');

        const accepted = finance.applyPayment(state, 3500, { allowCredit: true, today: '2026-12-12' });
        assert.ok(accepted.ok);
        assert.strictEqual(accepted.patch.advanceCredit, 500);
        assert.strictEqual(accepted.patch.pendingAmount, 0);

        // A fresh read of the ledger must reproduce the same credit.
        const ledger = finance.reconcileFromLedger(
          { ...state, ...accepted.patch },
          [{ amount: 3500, status: 'Paid' }],
          { today: '2026-12-12' }
        );
        assert.strictEqual(ledger.advanceCredit, 500);
        assert.strictEqual(ledger.paidAmount, 3500);
        assert.strictEqual(ledger.pendingAmount, 0);
      }
    },
    {
      name: 'Test B2 — a further payment on a settled membership needs allowCredit',
      fn: () => {
        const settled = member(3000, 3000, '');
        const refused = finance.applyPayment(settled, 500, { today: '2026-12-12' });
        assert.strictEqual(refused.ok, false);
        assert.strictEqual(refused.code, 'OVERPAYMENT_NOT_PERMITTED');

        const allowed = finance.applyPayment(settled, 500, { allowCredit: true, today: '2026-12-12' });
        assert.ok(allowed.ok);
        assert.strictEqual(allowed.patch.paidAmount, 3500);
        assert.strictEqual(allowed.patch.advanceCredit, 500);
      }
    },
    {
      name: 'Test E — ledger reconciliation after editing/deleting a receipt',
      fn: () => {
        const m = member(3000, 0, '');
        const ledger = [
          { id: 'RCP-1', amount: 1000, status: 'Paid' },
          { id: 'RCP-2', amount: 500, status: 'Paid' }
        ];
        const before = finance.reconcileFromLedger(m, ledger, { today: '2026-12-12' });
        assert.strictEqual(before.paidAmount, 1500);
        assert.strictEqual(before.pendingAmount, 1500);

        const afterEdit = finance.reconcileFromLedger(m, [
          { id: 'RCP-1', amount: 1200, status: 'Paid' },
          { id: 'RCP-2', amount: 500, status: 'Paid' }
        ], { today: '2026-12-12' });
        assert.strictEqual(afterEdit.paidAmount, 1700);
        assert.strictEqual(afterEdit.pendingAmount, 1300);

        const afterDelete = finance.reconcileFromLedger(m, [
          { id: 'RCP-1', amount: 1200, status: 'Paid' }
        ], { today: '2026-12-12' });
        assert.strictEqual(afterDelete.paidAmount, 1200);
        assert.strictEqual(afterDelete.pendingAmount, 1800);
      }
    },
    {
      name: 'Voided receipts are excluded from collected revenue',
      fn: () => {
        const totals = finance.sumPaid([
          { amount: 1000, status: 'Paid' },
          { amount: 500, status: 'Refunded' },
          { amount: 250, status: 'Paid' }
        ]);
        assert.strictEqual(totals, 1250);
      }
    },
    {
      name: 'Month-end clamping: 31 Jan + 1 month never overflows into March',
      fn: () => {
        assert.strictEqual(finance.addMonthsClamped('2026-01-31', 1), '2026-02-28');
        assert.strictEqual(finance.addMonthsClamped('2024-01-31', 1), '2024-02-29');
        assert.strictEqual(finance.addMonthsClamped('2026-08-31', 3), '2026-11-30');
        assert.strictEqual(finance.addMonthsClamped('2026-12-31', 2), '2027-02-28');
        assert.strictEqual(finance.addMonthsClamped('2026-03-15', 12), '2027-03-15');
        assert.strictEqual(finance.addMonthsClamped('not-a-date', 1), null);
      }
    },
    {
      name: 'Fee status derives Overdue from the due date and outstanding balance',
      fn: () => {
        assert.strictEqual(finance.deriveFeeStatus({ feeAmount: 3000, paidAmount: 0, feeDueDate: '2026-01-01', today: '2026-12-12' }), 'Overdue');
        assert.strictEqual(finance.deriveFeeStatus({ feeAmount: 3000, paidAmount: 1000, feeDueDate: '2026-01-01', today: '2026-12-12' }), 'Overdue');
        assert.strictEqual(finance.deriveFeeStatus({ feeAmount: 3000, paidAmount: 0, feeDueDate: '2027-01-01', today: '2026-12-12' }), 'Pending');
        assert.strictEqual(finance.deriveFeeStatus({ feeAmount: 3000, paidAmount: 3000, feeDueDate: '2026-01-01', today: '2026-12-12' }), 'Paid');
      }
    },
    {
      name: 'Membership status is derived from expiry without a scheduler',
      fn: () => {
        assert.strictEqual(finance.deriveMemberStatus('2026-01-01', '2026-12-12', 'Active'), 'Expired');
        assert.strictEqual(finance.deriveMemberStatus('2027-01-01', '2026-12-12', 'Active'), 'Active');
        assert.strictEqual(finance.deriveMemberStatus('2026-01-01', '2026-12-12', 'Irregular'), 'Irregular');
      }
    },
    {
      name: 'Asia/Kolkata is the operating timezone for "today"',
      fn: () => {
        // 2026-12-12T20:00Z is already 2026-12-13 in IST.
        const istDate = finance.todayIST(new Date('2026-12-12T20:00:00Z'));
        assert.strictEqual(istDate, '2026-12-13');
      }
    }
  ]
};
