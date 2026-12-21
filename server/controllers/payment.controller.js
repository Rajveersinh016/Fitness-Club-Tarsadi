/**
 * Fitness Club Tarsadi — Payment Processing Controller
 * ============================================================
 * Handles payment recording, monotonic receipt generation, partial payment
 * reconciliation and receipt email dispatch.
 *
 * Write ordering (FIN-01):
 *   1. The payment ledger row is created FIRST — money received is the fact.
 *   2. The member balance is then DERIVED from the ledger.
 *   3. If step 2 fails the ledger row is compensated (voided) so balances can
 *      never drift from receipts.
 *
 * Google Sheets has no cross-request transactions. We therefore rely on
 * ledger-derived balances + idempotency + compensation rather than pretending
 * two separate writes are atomic.
 */

'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { sendTemplatedEmail } = require('../services/notification.service');
const finance = require('../services/finance.service');
const { text, numeric, paymentPatch, PAYMENT_METHODS } = require('../utils/validation');

/**
 * Payments currently being written, keyed by idempotency reference (or by
 * member+amount when no reference was supplied).
 *
 * The ledger check below is durable but read-then-act: two simultaneous
 * submissions inside one instance could both pass it before either append
 * lands. This set closes that window for the process; Google Sheets cannot
 * close it across instances, which is why duplicates are also reconciled from
 * the ledger (README §19.2).
 */
const PAYMENTS_IN_FLIGHT = new Set();

/** Rebuilds member balances from the payment ledger (authoritative). */
async function reconcileMember(db, memberId, { today } = {}) {
  // Fresh reads: the reconciliation must include the receipt that was appended a
  // moment ago, even if another instance wrote it inside our cache window.
  const member = await db.getById(WORKSHEETS.MEMBERS, memberId, { fresh: true });
  if (!member) return null;

  const payments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', member.id, { fresh: true });
  const ledger = finance.reconcileFromLedger(member, payments, { today });

  if (
    finance.money(member.paidAmount) === ledger.paidAmount &&
    finance.money(member.pendingAmount) === ledger.pendingAmount &&
    String(member.feeStatus || '') === String(ledger.feeStatus)
  ) {
    return member;
  }

  return db.update(WORKSHEETS.MEMBERS, member.id, {
    paidAmount: ledger.paidAmount,
    pendingAmount: ledger.pendingAmount,
    advanceCredit: ledger.advanceCredit,
    feeStatus: ledger.feeStatus,
    updatedAt: new Date().toISOString()
  });
}

const PaymentController = {
  /**
   * GET /api/payments
   */
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      let payments = await db.getAll(WORKSHEETS.PAYMENTS);
      const { memberId, method, status } = req.query;

      if (memberId) {
        payments = payments.filter(p => p.memberId === memberId);
      }
      if (method && method !== 'all') {
        payments = payments.filter(p => String(p.method).toLowerCase() === method.toLowerCase());
      }
      if (status && status !== 'all') {
        payments = payments.filter(p => String(p.status).toLowerCase() === status.toLowerCase());
      }

      payments.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

      return res.json({ success: true, count: payments.length, payments });
    } catch (err) {
      console.error('[Payments GetAll Error]:', err);
      return res.status(500).json({ success: false, error: 'Unable to load payments. Please retry.' });
    }
  },

  /**
   * GET /api/payments/:id
   */
  async getById(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const payment = await db.getById(WORKSHEETS.PAYMENTS, id);

      if (!payment) {
        return res.status(404).json({ success: false, error: `Payment receipt "${id}" not found.` });
      }

      return res.json({ success: true, payment });
    } catch (err) {
      console.error('[Payments GetById Error]:', err);
      return res.status(500).json({ success: false, error: 'Unable to load the payment receipt. Please retry.' });
    }
  },

  /**
   * POST /api/payments
   * Records the payment first, then reconciles the member balance from the ledger.
   */
  async create(req, res) {
    let createdPayment = null;
    let db = null;

    try {
      const body = req.body || {};
      const memberId = text(body.memberId, 64);
      const rawAmount = numeric(body.amount);

      if (!memberId) {
        return res.status(400).json({ success: false, error: 'Member ID is required.' });
      }
      if (rawAmount === null || rawAmount <= 0 || rawAmount > finance.MAX_PAYMENT) {
        return res.status(400).json({ success: false, error: 'Payment amount must be a valid number between ₹1 and ₹5,00,000.' });
      }
      const amount = finance.money(rawAmount);

      const method = PAYMENT_METHODS.includes(body.method) ? body.method : 'Cash';
      const reference = text(body.reference, 120);
      // Idempotency: replays of the same key resolve to the original receipt.
      const idempotencyKey = text(req.get('Idempotency-Key') || body.idempotencyKey, 120);
      const effectiveReference = reference || (idempotencyKey ? `IDEM-${idempotencyKey}` : '');
      const allowCredit = body.allowCredit === true || body.allowCredit === 'true';

      // Same-instance concurrency guard (see PAYMENTS_IN_FLIGHT).
      const flightKey = effectiveReference
        ? `ref:${effectiveReference.toLowerCase()}`
        : `amt:${memberId}:${amount}`;
      if (PAYMENTS_IN_FLIGHT.has(flightKey)) {
        return res.status(409).json({
          success: false,
          duplicate: true,
          code: 'PAYMENT_IN_PROGRESS',
          error: 'An identical payment is already being recorded. Refresh in a moment to see the receipt.'
        });
      }
      PAYMENTS_IN_FLIGHT.add(flightKey);
      res.on('finish', () => PAYMENTS_IN_FLIGHT.delete(flightKey));
      res.on('close', () => PAYMENTS_IN_FLIGHT.delete(flightKey));

      db = getDatabaseService();
      // Money path: both reads bypass the read cache. A stale snapshot could let
      // an overpayment through or hide a receipt recorded by another instance.
      const member = await db.getById(WORKSHEETS.MEMBERS, memberId, { fresh: true });
      if (!member) {
        return res.status(404).json({ success: false, error: `Member "${memberId}" not found.` });
      }

      const allPayments = await db.getAll(WORKSHEETS.PAYMENTS, { fresh: true });

      // 1. Idempotency / duplicate transaction prevention
      if (effectiveReference) {
        const dupRef = allPayments.find(p =>
          p.reference && String(p.reference).trim().toLowerCase() === effectiveReference.trim().toLowerCase()
        );
        if (dupRef) {
          const replay = Boolean(idempotencyKey) && !reference;
          return res.status(replay ? 200 : 409).json({
            success: true,
            duplicate: true,
            isDuplicate: true,
            message: `Payment already recorded as receipt ${dupRef.id}.`,
            error: replay ? undefined : `Duplicate payment rejected: A transaction with reference "${effectiveReference}" was already recorded as receipt ${dupRef.id}.`,
            existingReceipt: dupRef,
            payment: dupRef,
            member
          });
        }
      }

      // Double-submission guard (same member, same amount within 30 seconds)
      const thirtySecsAgo = new Date(Date.now() - 30 * 1000).toISOString();
      const rapidDup = allPayments.find(p =>
        p.memberId === member.id &&
        finance.money(p.amount) === amount &&
        (p.createdAt || p.date) >= thirtySecsAgo
      );
      if (rapidDup) {
        return res.status(409).json({
          success: false,
          duplicate: true,
          isDuplicate: true,
          error: `Duplicate payment detected: A payment of ₹${amount} for ${member.name} was just recorded as receipt ${rapidDup.id}.`,
          existingReceipt: rapidDup
        });
      }

      // 2. Validate against derived dues (overpayment policy)
      const applied = finance.applyPayment(member, amount, { allowCredit });
      if (!applied.ok) {
        return res.status(400).json({ success: false, code: applied.code, error: applied.message });
      }

      // 3. Persist the ledger row FIRST — this is the record of money received.
      // No id is supplied: the database allocates the receipt number inside its
      // write queue, so concurrent payments can never be issued the same one.
      const now = new Date();
      const todayDate = finance.todayIST(now);

      createdPayment = await db.create(WORKSHEETS.PAYMENTS, {
        memberId: member.id,
        memberName: member.name,
        amount,
        date: todayDate,
        method,
        reference: effectiveReference,
        plan: text(body.plan, 100) || member.membership || 'Membership Fee',
        status: 'Paid',
        dueDate: '',
        notes: text(body.notes, 2000),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });

      // 4. Reconcile the member balance from the (now committed) ledger
      const receiptId = createdPayment.id;
      let updatedMember;
      try {
        updatedMember = await reconcileMember(db, member.id, { today: todayDate });
      } catch (reconcileErr) {
        console.error('[Payments] Member reconciliation failed after ledger write:', reconcileErr.message);
        // Compensate: void the ledger row so money is never double-counted later.
        try {
          await db.delete(WORKSHEETS.PAYMENTS, createdPayment.id);
          createdPayment = null;
        } catch (rollbackErr) {
          console.error('[Payments] CRITICAL: compensation failed, manual reconciliation required for receipt', receiptId, rollbackErr.message);
        }
        return res.status(503).json({
          success: false,
          code: 'RECONCILIATION_FAILED',
          error: 'The payment could not be applied to the member balance. No receipt was kept. Please retry.',
          receiptId
        });
      }

      // 5. Receipt email — awaited so the serverless instance cannot freeze mid-send
      let emailStatus = 'SKIPPED';
      if (member.email && body.sendEmail !== false) {
        const outcome = await sendTemplatedEmail(db, {
          to: member.email,
          template: 'RECEIPT_EMAIL',
          data: {
            name: member.name,
            memberId: member.id,
            amount: `₹${amount.toLocaleString('en-IN')}`,
            receiptId: createdPayment.id,
            plan: createdPayment.plan,
            date: todayDate,
            method
          }
        });
        emailStatus = outcome.status;
      }

      return res.status(201).json({
        success: true,
        message: `Payment of ₹${amount.toLocaleString('en-IN')} recorded successfully.`,
        payment: createdPayment,
        member: updatedMember || member,
        emailStatus
      });
    } catch (err) {
      console.error('[Payments Create Error]:', err);
      // If the ledger row was created but something later failed unexpectedly,
      // void it so the books stay balanced with the member record.
      if (createdPayment && db) {
        try {
          await db.delete(WORKSHEETS.PAYMENTS, createdPayment.id);
        } catch (rollbackErr) {
          console.error('[Payments] CRITICAL: unable to void orphan receipt', createdPayment.id, rollbackErr.message);
        }
      }
      return res.status(500).json({ success: false, error: 'Unable to record the payment. Please retry.' });
    }
  },

  /**
   * PUT /api/payments/:id
   * Updates allow-listed payment fields, then re-derives the member balance.
   */
  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.PAYMENTS, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Payment receipt "${id}" not found.` });
      }

      const { patch, errors } = paymentPatch(req.body || {});
      if (errors.length) {
        return res.status(400).json({ success: false, error: errors[0], errors, code: 'VALIDATION_ERROR' });
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ success: false, error: 'No editable payment fields were supplied.', code: 'EMPTY_UPDATE' });
      }

      const updated = await db.update(WORKSHEETS.PAYMENTS, existing.id, {
        ...patch,
        updatedAt: new Date().toISOString()
      });

      let reconciliationWarning = null;
      if (existing.memberId) {
        try {
          await reconcileMember(db, existing.memberId);
        } catch (reconcileErr) {
          console.error('[Payments] Reconciliation after update failed:', reconcileErr.message);
          reconciliationWarning = 'Payment saved but the member balance could not be refreshed. Re-open the payment to retry reconciliation.';
        }
      }

      return res.json({
        success: true,
        message: 'Payment updated and member balance reconciled successfully.',
        payment: updated,
        ...(reconciliationWarning ? { reconciliationWarning } : {})
      });
    } catch (err) {
      console.error('[Payments Update Error]:', err);
      return res.status(500).json({ success: false, error: 'Unable to update the payment. Please retry.' });
    }
  },

  /**
   * DELETE /api/payments/:id
   * Voids the receipt, then re-derives the member balance from the remaining ledger.
   */
  async delete(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.PAYMENTS, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Payment receipt "${id}" not found.` });
      }

      await db.delete(WORKSHEETS.PAYMENTS, existing.id);

      let reconciliationWarning = null;
      if (existing.memberId) {
        try {
          await reconcileMember(db, existing.memberId);
        } catch (reconcileErr) {
          console.error('[Payments] Reconciliation after delete failed:', reconcileErr.message);
          reconciliationWarning = 'Receipt deleted but the member balance could not be refreshed. Open the member profile to retry reconciliation.';
        }
      }

      return res.json({
        success: true,
        message: `Payment receipt "${id}" deleted and member balance reconciled successfully.`,
        ...(reconciliationWarning ? { reconciliationWarning } : {})
      });
    } catch (err) {
      console.error('[Payments Delete Error]:', err);
      return res.status(500).json({ success: false, error: 'Unable to delete the payment. Please retry.' });
    }
  },

  /** Internal helper reused by other controllers (membership renewals). */
  reconcileMember
};

module.exports = PaymentController;
