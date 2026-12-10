/**
 * J3 Fitness Studio — Payment Processing Controller
 * Handles payment recording, monotonic receipt generation, partial payment calculations,
 * and automated digital receipt dispatch.
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, FEE_STATUS } = require('../config/constants');
const { getEmailProvider } = require('../services/email/provider.factory');
const { renderTemplate } = require('../services/email/email-templates');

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

      // Sort newest to oldest
      payments.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

      return res.json({
        success: true,
        count: payments.length,
        payments
      });
    } catch (err) {
      console.error('[Payments GetAll Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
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
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  /**
   * POST /api/payments
   * Records payment and reconciles member's balance (partial vs full payment)
   */
  async create(req, res) {
    try {
      const { memberId, amount, method, reference, plan, notes, sendEmail } = req.body;

      if (!memberId) {
        return res.status(400).json({ success: false, error: 'Member ID is required.' });
      }

      const numericAmount = Number(amount);
      if (isNaN(numericAmount) || numericAmount <= 0 || numericAmount > 500000) {
        return res.status(400).json({ success: false, error: 'Payment amount must be a valid number between ₹1 and ₹5,00,000.' });
      }

      const ALLOWED_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'];
      const validMethod = ALLOWED_METHODS.includes(method) ? method : 'Cash';
      const db = getDatabaseService();
      const member = await db.getById(WORKSHEETS.MEMBERS, memberId);

      if (!member) {
        return res.status(404).json({ success: false, error: `Member "${memberId}" not found.` });
      }

      // 1. Duplicate Transaction Prevention
      const allPayments = await db.getAll(WORKSHEETS.PAYMENTS);
      if (reference && reference.trim()) {
        const dupRef = allPayments.find(p => p.reference && p.reference.trim().toLowerCase() === reference.trim().toLowerCase());
        if (dupRef) {
          return res.status(409).json({
            success: false,
            isDuplicate: true,
            error: `Duplicate payment rejected: A transaction with reference "${reference}" was already recorded as receipt ${dupRef.id}.`,
            existingReceipt: dupRef
          });
        }
      }

      // Double-submission guard (same member, same amount within 30 seconds)
      const thirtySecsAgo = new Date(Date.now() - 30 * 1000).toISOString();
      const rapidDup = allPayments.find(p =>
        p.memberId === member.id &&
        Number(p.amount) === numericAmount &&
        (p.createdAt || p.date) >= thirtySecsAgo
      );
      if (rapidDup) {
        return res.status(409).json({
          success: false,
          isDuplicate: true,
          error: `Duplicate payment detected: A payment of ₹${numericAmount} for ${member.name} was just recorded as receipt ${rapidDup.id}.`,
          existingReceipt: rapidDup
        });
      }

      // 2. Overpayment and Credit Handling
      const currentPending = Number(member.pendingAmount) || 0;
      let advanceCredit = 0;
      if (numericAmount > currentPending && currentPending > 0 && !req.body.allowCredit) {
        return res.status(400).json({
          success: false,
          code: 'OVERPAYMENT_NOT_PERMITTED',
          error: `Payment amount ₹${numericAmount.toLocaleString('en-IN')} exceeds current outstanding dues of ₹${currentPending.toLocaleString('en-IN')}. If recording an advance balance credit, pass allowCredit: true in the request.`
        });
      }
      if (numericAmount > currentPending && currentPending > 0 && req.body.allowCredit) {
        advanceCredit = numericAmount - currentPending;
      }

      const receiptId = await db.generateUniqueId(WORKSHEETS.PAYMENTS);
      const now = new Date();
      const todayDate = now.toISOString().split('T')[0];

      // 3. Calculate updated member financial balance
      const currentPaid = Number(member.paidAmount) || 0;
      const totalFee = Number(member.feeAmount) || numericAmount;
      const updatedPaid = currentPaid + numericAmount;
      const updatedPending = Math.max(0, totalFee - updatedPaid);

      let newFeeStatus = FEE_STATUS.PAID;
      if (updatedPending > 0 && updatedPaid > 0) {
        newFeeStatus = FEE_STATUS.PARTIAL;
      } else if (updatedPending > 0) {
        newFeeStatus = FEE_STATUS.PENDING;
      }

      // 4. Update member record in database
      const updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, {
        paidAmount: updatedPaid,
        pendingAmount: updatedPending,
        advanceCredit: advanceCredit > 0 ? (Number(member.advanceCredit || 0) + advanceCredit) : (member.advanceCredit || 0),
        feeStatus: newFeeStatus,
        updatedAt: now.toISOString()
      });

      // 3. Create payment record
      const newPayment = await db.create(WORKSHEETS.PAYMENTS, {
        id: receiptId,
        memberId: member.id,
        memberName: member.name,
        amount: numericAmount,
        date: todayDate,
        method: validMethod,
        reference: reference || '',
        plan: plan || member.membership || 'Membership Fee',
        status: 'Paid',
        notes: notes || '',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });

      // 4. Asynchronously send digital receipt email if requested or member has email
      if (member.email && sendEmail !== false) {
        setImmediate(async () => {
          try {
            const provider = getEmailProvider();
            const emailStatus = await provider.getStatus();
            if (emailStatus.configured) {
              const tmpl = renderTemplate('PAYMENT_RECEIPT', {
                name: member.name,
                memberId: member.id,
                amount: `₹${numericAmount.toLocaleString('en-IN')}`,
                receiptId: newPayment.id,
                plan: newPayment.plan,
                date: todayDate,
                method: validMethod
              });
              await provider.send({
                to: member.email,
                subject: tmpl.subject,
                html: tmpl.html,
                text: tmpl.text
              });
              await db.create(WORKSHEETS.MESSAGES, {
                recipient: member.email,
                subject: tmpl.subject,
                template: 'PAYMENT_RECEIPT',
                channel: 'email',
                status: 'DELIVERED',
                provider: provider.name
              });
            }
          } catch (mailErr) {
            console.warn('[Payment Receipt Async Notice]:', mailErr.message);
          }
        });
      }

      return res.status(201).json({
        success: true,
        message: `Payment of ₹${numericAmount.toLocaleString('en-IN')} recorded successfully.`,
        payment: newPayment,
        member: updatedMember
      });
    } catch (err) {
      console.error('[Payments Create Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  /**
   * PUT /api/payments/:id
   * Updates payment details and recalculates member financial balance
   */
  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.PAYMENTS, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Payment receipt "${id}" not found.` });
      }

      const updates = { ...req.body };
      delete updates.id;
      const updated = await db.update(WORKSHEETS.PAYMENTS, existing.id, updates);

      // Re-reconcile member financial status if payment amount changed
      if (updates.amount !== undefined && existing.memberId) {
        const member = await db.getById(WORKSHEETS.MEMBERS, existing.memberId);
        if (member) {
          const allMemberPayments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', member.id);
          const totalPaid = allMemberPayments
            .filter(p => p.status === 'Paid')
            .reduce((s, p) => s + (Number(p.amount) || 0), 0);
          const totalFee = Number(member.feeAmount) || totalPaid;
          const newPending = Math.max(0, totalFee - totalPaid);

          let newFeeStatus = FEE_STATUS.PAID;
          if (newPending > 0 && totalPaid > 0) newFeeStatus = FEE_STATUS.PARTIAL;
          else if (newPending > 0) newFeeStatus = FEE_STATUS.PENDING;

          await db.update(WORKSHEETS.MEMBERS, member.id, {
            paidAmount: totalPaid,
            pendingAmount: newPending,
            feeStatus: newFeeStatus,
            updatedAt: new Date().toISOString()
          });
        }
      }

      return res.json({
        success: true,
        message: 'Payment updated and member balance reconciled successfully.',
        payment: updated
      });
    } catch (err) {
      console.error('[Payments Update Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  /**
   * DELETE /api/payments/:id
   * Voids/deletes payment receipt and reconciles member balance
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

      // Re-reconcile member balance
      if (existing.memberId) {
        const member = await db.getById(WORKSHEETS.MEMBERS, existing.memberId);
        if (member) {
          const allMemberPayments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', member.id);
          const totalPaid = allMemberPayments
            .filter(p => p.id !== existing.id && p.status === 'Paid')
            .reduce((s, p) => s + (Number(p.amount) || 0), 0);
          const totalFee = Number(member.feeAmount) || totalPaid;
          const newPending = Math.max(0, totalFee - totalPaid);

          let newFeeStatus = FEE_STATUS.PAID;
          if (newPending > 0 && totalPaid > 0) newFeeStatus = FEE_STATUS.PARTIAL;
          else if (newPending > 0) newFeeStatus = FEE_STATUS.PENDING;

          await db.update(WORKSHEETS.MEMBERS, member.id, {
            paidAmount: totalPaid,
            pendingAmount: newPending,
            feeStatus: newFeeStatus,
            updatedAt: new Date().toISOString()
          });
        }
      }

      return res.json({
        success: true,
        message: `Payment receipt "${id}" deleted and member balance reconciled successfully.`
      });
    } catch (err) {
      console.error('[Payments Delete Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
};

module.exports = PaymentController;

