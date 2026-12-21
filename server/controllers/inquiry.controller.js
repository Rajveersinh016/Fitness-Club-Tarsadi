/**
 * Fitness Club Tarsadi — Inquiry Management Controller
 * Handles visitor inquiry submissions, notes updates, and safe lead-to-member conversion.
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, INQUIRY_STATUS, MEMBER_STATUS, FEE_STATUS } = require('../config/constants');

const InquiryController = {
  /**
   * GET /api/inquiries
   */
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      let inquiries = await db.getAll(WORKSHEETS.INQUIRIES);
      const { status, search } = req.query;

      if (status && status !== 'all') {
        inquiries = inquiries.filter(i => String(i.status).toLowerCase() === status.toLowerCase());
      }

      if (search) {
        const q = search.toLowerCase();
        inquiries = inquiries.filter(i =>
          (i.name && i.name.toLowerCase().includes(q)) ||
          (i.phone && i.phone.includes(q)) ||
          (i.email && i.email.toLowerCase().includes(q)) ||
          (i.id && i.id.toLowerCase().includes(q))
        );
      }

      inquiries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

      return res.json({
        success: true,
        count: inquiries.length,
        inquiries
      });
    } catch (err) {
      console.error('[Inquiries GetAll Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * POST /api/inquiries (Public & Admin entry point)
   */
  async create(req, res) {
    try {
      const { name, phone, email, plan, message } = req.body;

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
      const inqId = await db.generateUniqueId(WORKSHEETS.INQUIRIES);
      const now = new Date();

      const newInquiry = await db.create(WORKSHEETS.INQUIRIES, {
        id: inqId,
        name: name.trim(),
        phone: phone.trim(),
        email: email ? email.trim() : '',
        plan: plan || 'General Inquiry',
        message: message ? message.trim() : '',
        date: now.toISOString().split('T')[0],
        status: INQUIRY_STATUS.NEW,
        convertedMemberId: '',
        notes: '',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString()
      });

      return res.status(201).json({
        success: true,
        message: 'Your enquiry has been received. Our team will contact you shortly.',
        inquiry: newInquiry
      });
    } catch (err) {
      console.error('[Inquiries Create Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * PUT /api/inquiries/:id
   */
  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.INQUIRIES, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Inquiry "${id}" not found.` });
      }

      const updates = { ...req.body };
      delete updates.id;
      const updated = await db.update(WORKSHEETS.INQUIRIES, existing.id, updates);

      return res.json({
        success: true,
        message: 'Inquiry updated successfully.',
        inquiry: updated
      });
    } catch (err) {
      console.error('[Inquiries Update Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * POST /api/inquiries/:id/convert
   * Converts visitor inquiry into a full gym member while preventing duplicates
   */
  async convert(req, res) {
    try {
      const { id } = req.params;
      const { planId, feeAmount, joinDate } = req.body;
      const db = getDatabaseService();
      const inquiry = await db.getById(WORKSHEETS.INQUIRIES, id);

      if (!inquiry) {
        return res.status(404).json({ success: false, error: `Inquiry "${id}" not found.` });
      }

      // Check if already converted
      if (inquiry.status === INQUIRY_STATUS.CONVERTED && inquiry.convertedMemberId) {
        const existingMember = await db.getById(WORKSHEETS.MEMBERS, inquiry.convertedMemberId);
        return res.json({
          success: true,
          message: 'Inquiry was already converted to a member.',
          alreadyConverted: true,
          member: existingMember,
          inquiry
        });
      }

      // Duplicate Member Prevention: Check if member with identical phone or email exists
      const allMembers = await db.getAll(WORKSHEETS.MEMBERS);
      const inqPhoneDigits = inquiry.phone ? String(inquiry.phone).replace(/\D/g, '') : '';
      const inqEmailNorm = inquiry.email ? String(inquiry.email).trim().toLowerCase() : '';

      const duplicateMember = allMembers.find(m => {
        const mPhoneDigits = m.phone ? String(m.phone).replace(/\D/g, '') : '';
        const mEmailNorm = m.email ? String(m.email).trim().toLowerCase() : '';

        const phoneMatch = inqPhoneDigits.length >= 7 && mPhoneDigits.length >= 7 && mPhoneDigits === inqPhoneDigits;
        const emailMatch = inqEmailNorm.length > 3 && mEmailNorm.length > 3 && mEmailNorm === inqEmailNorm;

        return phoneMatch || emailMatch;
      });

      let memberRecord;
      const now = new Date();
      const effectiveJoinDate = joinDate || now.toISOString().split('T')[0];

      if (duplicateMember) {
        // Link to existing member without creating a duplicate record
        memberRecord = duplicateMember;
        console.log(`[Inquiry Convert] Matched existing member ${duplicateMember.id} by phone/email.`);
      } else {
        // Create new member record
        const newMemberId = await db.generateUniqueId(WORKSHEETS.MEMBERS);
        const selectedPlan = planId || 'monthly';
        let planName = inquiry.plan || 'Monthly Plan';
        let numericFee = Number(feeAmount) || 1500;

        const expiry = new Date(effectiveJoinDate);
        expiry.setMonth(expiry.getMonth() + 1);

        memberRecord = await db.create(WORKSHEETS.MEMBERS, {
          id: newMemberId,
          memberId: newMemberId,
          name: inquiry.name,
          phone: inquiry.phone,
          email: inquiry.email || '',
          gender: 'Not specified',
          age: '',
          bloodGroup: '',
          address: 'Kosamba, Gujarat',
          emergencyContact: '',
          planId: selectedPlan,
          membership: planName,
          joinDate: effectiveJoinDate,
          expiryDate: expiry.toISOString().split('T')[0],
          feeAmount: numericFee,
          paidAmount: 0,
          pendingAmount: numericFee,
          feeStatus: FEE_STATUS.PENDING,
          feeDueDate: effectiveJoinDate,
          status: MEMBER_STATUS.ACTIVE,
          notes: `Converted from Website Inquiry ${inquiry.id}. ${inquiry.message ? 'Original query: ' + inquiry.message : ''}`,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        });
      }

      // Update inquiry status to Converted and attach convertedMemberId
      const updatedInquiry = await db.update(WORKSHEETS.INQUIRIES, inquiry.id, {
        status: INQUIRY_STATUS.CONVERTED,
        convertedMemberId: memberRecord.id,
        notes: (inquiry.notes ? inquiry.notes + '\n' : '') + `Converted to member ${memberRecord.name} (${memberRecord.id}) on ${now.toISOString().split('T')[0]}.`
      });

      return res.json({
        success: true,
        message: `Inquiry successfully converted to member "${memberRecord.name}" (${memberRecord.id}).`,
        member: memberRecord,
        inquiry: updatedInquiry
      });
    } catch (err) {
      console.error('[Inquiry Convert Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  /**
   * DELETE /api/inquiries/:id
   */
  async delete(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.INQUIRIES, id);

      if (!existing) {
        return res.status(404).json({ success: false, error: `Inquiry "${id}" not found.` });
      }

      await db.delete(WORKSHEETS.INQUIRIES, existing.id);

      return res.json({
        success: true,
        message: 'Inquiry deleted successfully.'
      });
    } catch (err) {
      console.error('[Inquiries Delete Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  }
};

module.exports = InquiryController;

