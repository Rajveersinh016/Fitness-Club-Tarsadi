/**
 * J3 Fitness Studio — Member Management Controller
 * Handles CRUD operations, monotonic ID assignment, financial status calculation,
 * and automated welcome email dispatch.
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, MEMBER_STATUS, FEE_STATUS } = require('../config/constants');
const { getEmailProvider } = require('../services/email/provider.factory');
const { renderTemplate } = require('../services/email/email-templates');

const MemberController = {
  /**
   * GET /api/members
   */
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      let members = await db.getAll(WORKSHEETS.MEMBERS);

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
      return res.status(500).json({ success: false, error: err.message });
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
        member,
        payments
      });
    } catch (err) {
      console.error('[Members GetById Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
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
      const memberId = await db.generateUniqueId(WORKSHEETS.MEMBERS);
      const now = new Date();
      const formattedJoinDate = joinDate || now.toISOString().split('T')[0];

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

      let planName = matchedPlan ? matchedPlan.name : (membership || 'Monthly Plan');
      let planDuration = matchedPlan ? (Number(matchedPlan.durationMonths) || 1) : 1;
      let numericFee = Number(feeAmount) || (matchedPlan ? (Number(matchedPlan.price) || Number(matchedPlan.feeAmount) || 0) : 0);
      let calculatedExpiry = expiryDate;

      if (!calculatedExpiry) {
        const d = new Date(formattedJoinDate);
        if (matchedPlan) {
          d.setMonth(d.getMonth() + planDuration);
        } else if (planId === 'annual' || (membership && membership.toLowerCase().includes('annual'))) {
          d.setFullYear(d.getFullYear() + 1);
        } else if (planId === 'halfyearly' || (membership && membership.toLowerCase().includes('half'))) {
          d.setMonth(d.getMonth() + 6);
        } else if (planId === 'quarterly' || (membership && membership.toLowerCase().includes('quarter'))) {
          d.setMonth(d.getMonth() + 3);
        } else {
          d.setMonth(d.getMonth() + 1);
        }
        calculatedExpiry = d.toISOString().split('T')[0];
      }

      if (numericFee === 0) {
        if (planId === 'annual' || (membership && membership.toLowerCase().includes('annual'))) numericFee = 13000;
        else if (planId === 'halfyearly' || (membership && membership.toLowerCase().includes('half'))) numericFee = 7500;
        else if (planId === 'quarterly' || (membership && membership.toLowerCase().includes('quarter'))) numericFee = 4000;
        else numericFee = 1500;
      }

      const newMember = await db.create(WORKSHEETS.MEMBERS, {
        id: memberId,
        memberId: memberId,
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
        feeStatus: numericFee > 0 ? FEE_STATUS.PENDING : FEE_STATUS.PAID,
        feeDueDate: feeDueDate || formattedJoinDate,
        status: MEMBER_STATUS.ACTIVE,
        notes: notes || '',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });

      // Asynchronous Welcome Email Dispatch (never breaks or delays response)
      if (newMember.email) {
        setImmediate(async () => {
          try {
            const provider = getEmailProvider();
            const emailStatus = await provider.getStatus();
            if (emailStatus.configured) {
              const tmpl = renderTemplate('WELCOME', {
                name: newMember.name,
                memberId: newMember.memberId,
                membership: newMember.membership,
                joinDate: newMember.joinDate,
                expiryDate: newMember.expiryDate
              });
              await provider.send({
                to: newMember.email,
                subject: tmpl.subject,
                html: tmpl.html,
                text: tmpl.text
              });
              await db.create(WORKSHEETS.MESSAGES, {
                recipient: newMember.email,
                subject: tmpl.subject,
                template: 'WELCOME',
                channel: 'email',
                status: 'DELIVERED',
                provider: provider.name
              });
            }
          } catch (mailErr) {
            console.warn('[Welcome Email Async Notice]:', mailErr.message);
          }
        });
      }

      return res.status(201).json({
        success: true,
        message: 'Member registered successfully.',
        member: newMember
      });
    } catch (err) {
      console.error('[Members Create Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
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

      const updates = { ...req.body };
      delete updates.id;
      delete updates.memberId;

      // Recalculate financial balance if feeAmount changed
      if (updates.feeAmount !== undefined) {
        const fee = Number(updates.feeAmount) || 0;
        const paid = Number(updates.paidAmount !== undefined ? updates.paidAmount : existing.paidAmount) || 0;
        updates.feeAmount = fee;
        updates.paidAmount = paid;
        updates.pendingAmount = Math.max(0, fee - paid);
        if (updates.pendingAmount === 0 && fee > 0) updates.feeStatus = FEE_STATUS.PAID;
        else if (paid > 0 && updates.pendingAmount > 0) updates.feeStatus = FEE_STATUS.PARTIAL;
        else if (updates.pendingAmount > 0) updates.feeStatus = FEE_STATUS.PENDING;
      }

      const updated = await db.update(WORKSHEETS.MEMBERS, existing.id, updates);

      return res.json({
        success: true,
        message: 'Member updated successfully.',
        member: updated
      });
    } catch (err) {
      console.error('[Members Update Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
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
      const member = await db.getById(WORKSHEETS.MEMBERS, id);

      if (!member) {
        return res.status(404).json({ success: false, error: `Member "${id}" not found.` });
      }

      const months = Number(durationMonths) || 1;
      const renewalFee = Number(feeAmount) || 1500;
      const renewalPaid = Number(paidAmount) || 0;
      const now = new Date();
      const todayStr = now.toISOString().split('T')[0];

      // Base renewal start date: extend from current expiry if still active, or from today if already expired
      let baseDate = new Date();
      if (member.expiryDate && member.expiryDate >= todayStr) {
        baseDate = new Date(member.expiryDate);
      }
      baseDate.setMonth(baseDate.getMonth() + months);
      const newExpiryDate = baseDate.toISOString().split('T')[0];

      // Update financial balance
      const newTotalFee = (Number(member.feeAmount) || 0) + renewalFee;
      const newTotalPaid = (Number(member.paidAmount) || 0) + renewalPaid;
      const newPending = Math.max(0, newTotalFee - newTotalPaid);

      let newFeeStatus = FEE_STATUS.PAID;
      if (newPending > 0 && newTotalPaid > 0) newFeeStatus = FEE_STATUS.PARTIAL;
      else if (newPending > 0) newFeeStatus = FEE_STATUS.PENDING;

      // Update member
      const updatedMember = await db.update(WORKSHEETS.MEMBERS, member.id, {
        planId: planId || member.planId || 'monthly',
        membership: membership || member.membership || 'Monthly Plan',
        expiryDate: newExpiryDate,
        feeAmount: newTotalFee,
        paidAmount: newTotalPaid,
        pendingAmount: newPending,
        feeStatus: newFeeStatus,
        status: MEMBER_STATUS.ACTIVE,
        updatedAt: now.toISOString()
      });

      // Record renewal payment receipt if payment was made
      let paymentRecord = null;
      if (renewalPaid > 0) {
        const receiptId = await db.generateUniqueId(WORKSHEETS.PAYMENTS);
        paymentRecord = await db.create(WORKSHEETS.PAYMENTS, {
          id: receiptId,
          memberId: member.id,
          memberName: member.name,
          amount: renewalPaid,
          date: todayStr,
          method: paymentMethod || 'Cash',
          reference: paymentReference || 'Membership Renewal',
          plan: membership || member.membership,
          status: 'Paid',
          notes: `Renewal for ${months} month(s) until ${newExpiryDate}`,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }

      return res.json({
        success: true,
        message: `Membership renewed successfully until ${newExpiryDate}.`,
        member: updatedMember,
        payment: paymentRecord
      });
    } catch (err) {
      console.error('[Members Renew Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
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
      return res.status(500).json({ success: false, error: err.message });
    }
  }
};

module.exports = MemberController;

