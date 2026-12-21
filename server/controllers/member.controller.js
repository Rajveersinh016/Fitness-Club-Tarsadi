/**
 * Fitness Club Tarsadi — Member Management Controller
 * Handles CRUD operations, monotonic ID assignment, financial status calculation,
 * and automated welcome email dispatch.
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, MEMBER_STATUS } = require('../config/constants');
const { sendTemplatedEmail } = require('../services/notification.service');
const finance = require('../services/finance.service');
const { memberPatch, text, isoDate, numeric, PAYMENT_METHODS } = require('../utils/validation');

/** Infers a plan duration from a free-text plan name (fallback only). */
function inferDurationFromName(membershipName) {
  const name = String(membershipName || '').toLowerCase();
  if (name.includes('annual') || name.includes('year')) return 12;
  if (name.includes('half')) return 6;
  if (name.includes('quarter')) return 3;
  return 1;
}

/**
 * Renewals currently in flight, keyed by member id.
 *
 * Google Sheets cannot lock a row across instances, so this is not a
 * transaction: it only stops a second renewal of the same member from being
 * computed off the same starting state while the first one is still writing
 * (double-click, two tabs, an impatient retry). The cross-instance race is
 * narrowed by the fresh read in renew() and documented in README §19.2.
 */
const RENEWALS_IN_FLIGHT = new Set();

const MemberController = {
  /**
   * GET /api/members
   */
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      let members = await db.getAll(WORKSHEETS.MEMBERS);

      // Status is derived from dates on read, never trusted from the row.
      members = members.map(m => finance.memberView(m));

      const { status, feeStatus, search } = req.query;

      if (status && status !== 'all') {
        members = members.filter(m => String(m.status).toLowerCase() === status.toLowerCase());
      }
      if (feeStatus && feeStatus !== 'all') {
        members = members.filter(m => String(m.feeStatus).toLowerCase() === feeStatus.toLowerCase());
      }
      if (search) {
        const q = search.toLowerCase();
        members = members.filter(m =>
          (m.name && m.name.toLowerCase().includes(q)) ||
          (m.phone && m.phone.includes(q)) ||
          (m.id && m.id.toLowerCase().includes(q)) ||
          (m.email && m.email.toLowerCase().includes(q))
        );
      }

      return res.json({
        success: true,
        count: members.length,
        members
      });
    } catch (err) {
      console.error('[Members GetAll Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * GET /api/members/:id
   */
  async getById(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const member = await db.getById(WORKSHEETS.MEMBERS, id);

      if (!member) {
        return res.status(404).json({ success: false, error: `Member "${id}" not found.` });
      }

      // Attach payment history
      const payments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', member.id);

      return res.json({
        success: true,
        member: finance.memberView(member),
        payments
      });
    } catch (err) {
      console.error('[Members GetById Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * POST /api/members
   */
  async create(req, res) {
    try {
      const {
        name, phone, email, gender, age, bloodGroup, address,
        emergencyContact, planId, membership, joinDate, expiryDate,
        feeAmount, feeDueDate, notes
      } = req.body;

      if (!name || typeof name !== 'string' || name.trim().length < 2 || name.length > 100) {
        return res.status(400).json({ success: false, error: 'Full name is required (2-100 characters).' });
      }
      if (!phone || typeof phone !== 'string' || !/^[0-9+ -]{7,15}$/.test(phone.trim())) {
        return res.status(400).json({ success: false, error: 'Valid phone number is required (7-15 digits).' });
      }
      if (email && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
        return res.status(400).json({ success: false, error: 'Invalid email address format.' });
      }

      const db = getDatabaseService();
      const now = new Date();
      const formattedJoinDate = isoDate(joinDate) || finance.todayIST(now);

      // Match plan from database to use accurate configured price & duration
      const plans = await db.getAll(WORKSHEETS.MEMBERSHIPS);
      let matchedPlan = null;
      if (planId) {
        matchedPlan = plans.find(p => p.id === planId || String(p.id).toLowerCase() === String(planId).toLowerCase());
      }
      if (!matchedPlan && membership) {
        matchedPlan = plans.find(p => p.name && (
          p.name.toLowerCase() === membership.toLowerCase() ||
          p.name.toLowerCase().includes(membership.toLowerCase()) ||
          membership.toLowerCase().includes(p.name.toLowerCase())
        ));
      }

      // Plan configuration is authoritative for name, duration and price.
      const planName = matchedPlan ? matchedPlan.name : (membership || 'Monthly Plan');
      const planDuration = matchedPlan
        ? Math.max(1, Math.trunc(Number(matchedPlan.durationMonths) || 1))
        : inferDurationFromName(membership);

      const explicitFee = numeric(feeAmount);
      const numericFee = explicitFee !== null
        ? finance.money(explicitFee)
        : (matchedPlan ? finance.money(matchedPlan.price || matchedPlan.feeAmount) : 0);

      if (!matchedPlan && numericFee <= 0) {
        return res.status(400).json({
          success: false,
          code: 'PLAN_REQUIRED',
          error: 'A valid membership plan or an explicit fee amount is required to register a member.'
        });
      }

      // Month arithmetic is clamped so 31 Jan + 1 month resolves to 28/29 Feb.
      const requestedExpiry = isoDate(expiryDate);
      const calculatedExpiry = requestedExpiry || finance.addMonthsClamped(formattedJoinDate, planDuration);
      if (!calculatedExpiry) {
        return res.status(400).json({ success: false, error: 'Unable to compute a valid membership expiry date.', code: 'INVALID_DATES' });
      }

      const newMember = await db.create(WORKSHEETS.MEMBERS, {
        name: name.trim(),
        phone: phone.trim(),
        email: email ? email.trim() : '',
        gender: gender || 'Not specified',
        age: age ? Number(age) : '',
        bloodGroup: bloodGroup || '',
        address: address || 'Kosamba, Gujarat',
        emergencyContact: emergencyContact || '',
        planId: planId || 'monthly',
        membership: planName,
        joinDate: formattedJoinDate,
        expiryDate: calculatedExpiry,
        feeAmount: numericFee,
        paidAmount: 0,
        pendingAmount: numericFee,
        advanceCredit: 0,
        feeStatus: finance.deriveFeeStatus({
          feeAmount: numericFee,
          paidAmount: 0,
          feeDueDate: isoDate(feeDueDate) || formattedJoinDate,
          today: finance.todayIST(now)
        }),
        feeDueDate: isoDate(feeDueDate) || formattedJoinDate,
        status: MEMBER_STATUS.ACTIVE,
        notes: notes || '',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });

      // Welcome email is awaited: a serverless instance is frozen once the
      // response is flushed, so fire-and-forget sends are silently lost.
      let emailStatus = 'SKIPPED';
      if (newMember.email && req.body.sendEmail !== false) {
        const outcome = await sendTemplatedEmail(db, {
          to: newMember.email,
          template: 'WELCOME',
          data: {
            name: newMember.name,
            memberId: newMember.memberId,
            membership: newMember.membership,
            joinDate: newMember.joinDate,
            expiryDate: newMember.expiryDate
          }
        });
        emailStatus = outcome.status;
      }

      return res.status(201).json({
        success: true,
        message: 'Member registered successfully.',
        member: newMember,
        emailStatus
      });
    } catch (err) {
      console.error('[Members Create Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * PUT /api/members/:id
   */
  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.MEMBERS, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Member "${id}" not found.` });
      }

      // Explicit allow-list: blocks mass assignment of balances, ids and raw columns.
      const { patch, errors } = memberPatch(req.body || {});
      if (errors.length > 0) {
        return res.status(400).json({ success: false, error: errors[0], errors, code: 'VALIDATION_ERROR' });
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ success: false, error: 'No editable member fields were supplied.', code: 'EMPTY_UPDATE' });
      }

      const updates = { ...patch };

      // Any fee change re-derives balances from the payment ledger — never from client input.
      if (updates.feeAmount !== undefined) {
        const payments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', existing.id);
        const ledger = finance.reconcileFromLedger({ ...existing, ...updates }, payments);
        updates.paidAmount = ledger.paidAmount;
        updates.pendingAmount = ledger.pendingAmount;
        updates.advanceCredit = ledger.advanceCredit;
        updates.feeStatus = ledger.feeStatus;
      }

      updates.updatedAt = new Date().toISOString();
      const updated = await db.update(WORKSHEETS.MEMBERS, existing.id, updates);

      return res.json({
        success: true,
        message: 'Member updated successfully.',
        member: updated
      });
    } catch (err) {
      console.error('[Members Update Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * POST /api/members/:id/renew
   * Renews membership plan, extends expiry date, updates fee dues, and logs payment
   */
  async renew(req, res) {
    try {
      const { id } = req.params;
      const { planId, membership, durationMonths, feeAmount, paidAmount, paymentMethod, paymentReference } = req.body;

      const db = getDatabaseService();

      // Reject a second renewal of the same member while one is still writing.
      // The flag is released when the response finishes, on every exit path.
      if (RENEWALS_IN_FLIGHT.has(id)) {
        return res.status(409).json({
          success: false,
          code: 'RENEWAL_IN_PROGRESS',
          error: 'A renewal for this member is already being processed. Refresh in a moment to see the result.'
        });
      }
      RENEWALS_IN_FLIGHT.add(id);
      res.on('finish', () => RENEWALS_IN_FLIGHT.delete(id));
      res.on('close', () => RENEWALS_IN_FLIGHT.delete(id));

      // Fresh read: the term must extend from the newest committed expiry, not
      // from a cached snapshot another instance may already have advanced.
      const member = await db.getById(WORKSHEETS.MEMBERS, id, { fresh: true });

      if (!member) {
        return res.status(404).json({ success: false, error: `Member "${id}" not found.` });
      }

      // Resolve the requested plan so duration and price come from configuration,
      // never from a hard-coded fallback amount.
      let planRecord = null;
      if (planId || membership) {
        const plans = await db.getAll(WORKSHEETS.MEMBERSHIPS);
        planRecord = plans.find(p => planId && (p.id === planId || String(p.id).toLowerCase() === String(planId).toLowerCase()))
          || plans.find(p => p.name && membership && p.name.toLowerCase() === String(membership).toLowerCase())
          || null;
      }

      const requestedMonths = Math.trunc(Number(durationMonths) || 0);
      const renewalMonths = requestedMonths > 0
        ? requestedMonths
        : (planRecord ? Math.max(1, Math.trunc(Number(planRecord.durationMonths) || 1)) : inferDurationFromName(membership));

      if (!(renewalMonths >= 1 && renewalMonths <= 36)) {
        return res.status(400).json({ success: false, error: 'Renewal duration must be between 1 and 36 months.', code: 'INVALID_DURATION' });
      }

      const explicitFee = numeric(feeAmount);
      const renewalFee = explicitFee !== null
        ? finance.money(explicitFee)
        : (planRecord ? finance.money(planRecord.price || planRecord.feeAmount) : 0);

      if (!(renewalFee > 0) || renewalFee > finance.MAX_FEE) {
        return res.status(400).json({
          success: false,
          code: 'PLAN_REQUIRED',
          error: 'A valid membership plan or an explicit renewal fee amount is required.'
        });
      }

      const paidInput = numeric(paidAmount);
      const renewalPaid = paidInput === null ? 0 : finance.money(paidInput);
      const allowCredit = req.body.allowCredit === true || req.body.allowCredit === 'true';

      if (renewalPaid < 0 || renewalPaid > finance.MAX_PAYMENT) {
        return res.status(400).json({ success: false, error: 'Renewal payment must be between ₹0 and ₹5,00,000.', code: 'INVALID_AMOUNT' });
      }
      if (renewalPaid > renewalFee && !allowCredit) {
        return res.status(400).json({
          success: false,
          code: 'OVERPAYMENT_NOT_PERMITTED',
          error: `Renewal payment ₹${renewalPaid.toLocaleString('en-IN')} exceeds the renewal fee of ₹${renewalFee.toLocaleString('en-IN')}.`
        });
      }

      const now = new Date();
      const todayStr = finance.todayIST(now);

      // Extend from the current expiry while the membership is still valid, otherwise from today.
      const currentExpiry = isoDate(member.expiryDate);
      const baseDate = currentExpiry && currentExpiry >= todayStr ? currentExpiry : todayStr;
      const newExpiryDate = finance.addMonthsClamped(baseDate, renewalMonths);

      if (!newExpiryDate) {
        return res.status(400).json({ success: false, error: 'Unable to compute the new expiry date.', code: 'INVALID_DATES' });
      }

      // 1. Ledger first: the receipt is the record of money actually received.
      // The reference is deterministic for (member, new expiry) so a duplicate
      // submission of the same renewal is refused even after a cold start.
      const renewalReference = text(paymentReference, 120) || `RENEW-${member.id}-${newExpiryDate}`;
      let paymentRecord = null;
      if (renewalPaid > 0) {
        if (!paymentReference) {
          const alreadyRenewed = await db.findByField(
            WORKSHEETS.PAYMENTS, 'reference', renewalReference, { fresh: true }
          );
          if (alreadyRenewed.length > 0) {
            return res.status(409).json({
              success: false,
              duplicate: true,
              isDuplicate: true,
              code: 'DUPLICATE_RENEWAL',
              error: `This membership has already been renewed until ${newExpiryDate} (receipt ${alreadyRenewed[0].id}).`,
              existingReceipt: alreadyRenewed[0],
              member: finance.memberView(member)
            });
          }
        }

        // No id is supplied: the database allocates it inside its write queue.
        paymentRecord = await db.create(WORKSHEETS.PAYMENTS, {
          memberId: member.id,
          memberName: member.name,
          amount: renewalPaid,
          date: todayStr,
          method: PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : 'Cash',
          reference: renewalReference,
          plan: membership || (planRecord && planRecord.name) || member.membership,
          status: 'Paid',
          dueDate: '',
          notes: `Renewal for ${renewalMonths} month(s) until ${newExpiryDate}`,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }

      // 2. Extend the membership term and accumulate the lifetime fee.
      let updatedMember;
      try {
        updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, {
          planId: (planRecord && planRecord.id) || planId || member.planId || 'monthly',
          membership: (planRecord && planRecord.name) || membership || member.membership || 'Monthly Plan',
          expiryDate: newExpiryDate,
          feeAmount: finance.round2(finance.money(member.feeAmount) + renewalFee),
          feeDueDate: todayStr,
          status: MEMBER_STATUS.ACTIVE,
          updatedAt: now.toISOString()
        });
      } catch (updateErr) {
        // Compensate: void the receipt so no orphaned payment survives.
        if (paymentRecord) {
          try { await db.delete(WORKSHEETS.PAYMENTS, paymentRecord.id); } catch (_) {}
        }
        throw updateErr;
      }

      // 3. Derive every balance from the committed ledger.
      const memberPayments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', member.id, { fresh: true });
      const ledger = finance.reconcileFromLedger(updatedMember, memberPayments, { today: todayStr });
      updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, {
        paidAmount: ledger.paidAmount,
        pendingAmount: ledger.pendingAmount,
        advanceCredit: ledger.advanceCredit,
        feeStatus: ledger.feeStatus,
        updatedAt: new Date().toISOString()
      });

      return res.json({
        success: true,
        message: `Membership renewed successfully until ${newExpiryDate}.`,
        member: updatedMember,
        payment: paymentRecord
      });
    } catch (err) {
      console.error('[Members Renew Error]:', err);
      return res.status(500).json({
        success: false,
        error: 'The renewal could not be completed. No receipt was kept. Please retry.',
        code: 'SERVER_ERROR'
      });
    }
  },

  /**
   * DELETE /api/members/:id
   */
  async delete(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.MEMBERS, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Member "${id}" not found.` });
      }

      await db.delete(WORKSHEETS.MEMBERS, existing.id);

      // Cascade delete member's payments to prevent orphaned records
      try {
        const payments = await db.findByField(WORKSHEETS.PAYMENTS, 'memberId', existing.id);
        for (const p of payments) {
          await db.delete(WORKSHEETS.PAYMENTS, p.id);
        }
      } catch (cascadeErr) {
        console.warn('[Members Delete Cascade Warning]:', cascadeErr.message);
      }

      return res.json({
        success: true,
        message: `Member "${existing.name}" (${existing.id}) deleted successfully.`
      });
    } catch (err) {
      console.error('[Members Delete Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  }
};

module.exports = MemberController;

