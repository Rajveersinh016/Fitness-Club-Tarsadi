/**
 * Fitness Club Tarsadi — Financial Domain Service
 * ============================================================
 * Single source of truth for every money calculation in the system.
 * Pure functions only: no database, no HTTP, no side effects, fully unit-testable.
 *
 * Money rules (approved business rules preserved):
 *  - A member's balance is DERIVED from the payment ledger, never from client input.
 *  - pendingAmount = max(0, feeAmount - paidAmount)
 *  - feeStatus     = Paid | Partial | Pending (Overdue once feeDueDate has passed)
 *  - advanceCredit = max(0, paidAmount - feeAmount)
 *  - Overpayments are rejected unless the caller explicitly opts in (allowCredit).
 */

'use strict';

const { FEE_STATUS, MEMBER_STATUS } = require('../config/constants');

const MAX_PAYMENT = 500000;
const MAX_FEE = 1000000;

/** Rounds to 2 decimals, killing IEEE-754 tails (0.1 + 0.2 style drift). */
function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function money(value) {
  const n = Number(value);
  return Number.isFinite(n) ? round2(n) : 0;
}

/** Today in Asia/Kolkata (IST) as YYYY-MM-DD — the gym's operating timezone. */
function todayIST(now = new Date()) {
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.toISOString().split('T')[0];
}

/**
 * Adds whole months to a YYYY-MM-DD date, clamping the day to the last day of
 * the target month. Prevents the classic 31 Jan + 1 month = 3 Mar bug.
 */
function addMonthsClamped(dateString, months) {
  const base = String(dateString || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(base)) return null;
  const [y, m, d] = base.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;

  const totalMonths = (y * 12) + (m - 1) + Number(months || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const day = Math.min(d, lastDay);

  const mm = String(targetMonth).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

/** Whole days between two YYYY-MM-DD dates (b - a). */
function daysBetween(a, b) {
  const da = new Date(`${String(a).slice(0, 10)}T00:00:00Z`);
  const db = new Date(`${String(b).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return 0;
  return Math.round((db.getTime() - da.getTime()) / 86400000);
}

/**
 * Derives the canonical fee status from balances and the due date.
 * Overdue only applies while money is still outstanding.
 */
function deriveFeeStatus({ feeAmount, paidAmount, feeDueDate, today }) {
  const fee = money(feeAmount);
  const paid = money(paidAmount);
  const pending = round2(Math.max(0, fee - paid));

  if (fee > 0 && pending <= 0 && paid > 0) return FEE_STATUS.PAID;
  if (fee <= 0) return FEE_STATUS.PAID;
  if (paid > 0 && pending > 0) {
    const overdue = feeDueDate && today && String(feeDueDate).slice(0, 10) < String(today).slice(0, 10);
    return overdue ? FEE_STATUS.OVERDUE : FEE_STATUS.PARTIAL;
  }
  const overdue = feeDueDate && today && String(feeDueDate).slice(0, 10) < String(today).slice(0, 10);
  return overdue ? FEE_STATUS.OVERDUE : FEE_STATUS.PENDING;
}

/** Membership status derived from the expiry date (no scheduler required). */
function deriveMemberStatus(expiryDate, today, currentStatus) {
  if (currentStatus === MEMBER_STATUS.IRREGULAR) return MEMBER_STATUS.IRREGULAR;
  const expiry = String(expiryDate || '').slice(0, 10);
  const now = String(today || '').slice(0, 10);
  if (!expiry || !now) return currentStatus || MEMBER_STATUS.ACTIVE;
  return expiry < now ? MEMBER_STATUS.EXPIRED : MEMBER_STATUS.ACTIVE;
}

/** Sums the ledger, ignoring voided/failed rows. */
function sumPaid(payments) {
  const list = Array.isArray(payments) ? payments : [];
  const total = list
    .filter(p => !p.status || String(p.status).toLowerCase() === 'paid')
    .reduce((acc, p) => acc + money(p.amount), 0);
  return round2(total);
}

/**
 * Rebuilds a member's financial fields from the payment ledger.
 * This is the authoritative reconciliation used by create/update/delete paths.
 */
function reconcileFromLedger(member, payments, { today } = {}) {
  const fee = money(member && member.feeAmount);
  const paid = sumPaid(payments);
  const pending = round2(Math.max(0, fee - paid));
  const advanceCredit = round2(Math.max(0, paid - fee));
  const feeStatus = deriveFeeStatus({
    feeAmount: fee,
    paidAmount: paid,
    feeDueDate: member && member.feeDueDate,
    today: today || todayIST()
  });

  return {
    feeAmount: fee,
    paidAmount: paid,
    pendingAmount: pending,
    advanceCredit,
    feeStatus
  };
}

/**
 * Applies a single incoming payment to a member snapshot.
 * Returns either an error descriptor or the derived member patch.
 */
function applyPayment(member, amount, { allowCredit = false, today } = {}) {
  const numericAmount = money(amount);
  if (!(numericAmount > 0) || numericAmount > MAX_PAYMENT) {
    return { ok: false, code: 'INVALID_AMOUNT', message: 'Payment amount must be a valid number between ₹1 and ₹5,00,000.' };
  }

  const fee = money(member && member.feeAmount);
  const alreadyPaid = money(member && member.paidAmount);
  const pending = round2(Math.max(0, fee - alreadyPaid));

  if (numericAmount > pending && !allowCredit) {
    return {
      ok: false,
      code: 'OVERPAYMENT_NOT_PERMITTED',
      message: pending > 0
        ? `Payment amount ₹${numericAmount.toLocaleString('en-IN')} exceeds current outstanding dues of ₹${pending.toLocaleString('en-IN')}. If recording an advance balance credit, pass allowCredit: true in the request.`
        : `This membership has no outstanding dues (already settled ₹${alreadyPaid.toLocaleString('en-IN')}). If recording an advance balance credit, pass allowCredit: true in the request.`
    };
  }

  const newPaid = round2(alreadyPaid + numericAmount);
  const newPending = round2(Math.max(0, fee - newPaid));
  const advanceCredit = round2(Math.max(0, newPaid - fee));

  return {
    ok: true,
    patch: {
      paidAmount: newPaid,
      pendingAmount: newPending,
      advanceCredit,
      feeStatus: deriveFeeStatus({
        feeAmount: fee,
        paidAmount: newPaid,
        feeDueDate: member && member.feeDueDate,
        today: today || todayIST()
      })
    },
    advanceCreditGained: round2(Math.max(0, numericAmount - pending))
  };
}

/** Revenue roll-up for dashboards/reports, based on the ledger only. */
function summariseRevenue(payments) {
  const list = Array.isArray(payments) ? payments : [];
  const total = sumPaid(list);
  const byMethod = {};
  for (const p of list) {
    if (p.status && String(p.status).toLowerCase() !== 'paid') continue;
    const key = p.method || 'Unspecified';
    byMethod[key] = round2((byMethod[key] || 0) + money(p.amount));
  }
  return { totalCollected: total, byMethod, transactions: list.length };
}

/**
 * Read-time projection of a member row.
 * Membership status and fee status are DERIVED from the expiry/due dates on every
 * read, so "Expired" and "Overdue" appear without any cron job or scheduler
 * (the platform is serverless — audit DB-09 / FT-02).
 */
function memberView(member, today) {
  if (!member || typeof member !== 'object') return member;
  const day = today || todayIST();
  return {
    ...member,
    status: deriveMemberStatus(member.expiryDate, day, member.status),
    feeStatus: deriveFeeStatus({
      feeAmount: member.feeAmount,
      paidAmount: member.paidAmount,
      feeDueDate: member.feeDueDate,
      today: day
    })
  };
}

module.exports = {
  MAX_PAYMENT,
  MAX_FEE,
  round2,
  money,
  todayIST,
  addMonthsClamped,
  daysBetween,
  deriveFeeStatus,
  deriveMemberStatus,
  memberView,
  sumPaid,
  reconcileFromLedger,
  applyPayment,
  summariseRevenue
};
