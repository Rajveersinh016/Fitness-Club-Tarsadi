/**
 * Fitness Club Tarsadi — Reminder Engine
 * ============================================================
 * Coordinates transactional reminder dispatches, deduplication,
 * multi-channel routing, batch eligibility calculations, and audit logging.
 * Supports both browser window and Node.js test execution.
 */

(function(global) {
  'use strict';

  function getGymDB() {
    return global.GymDB || (typeof window !== 'undefined' ? window.GymDB : null);
  }

  function getEmailClient() {
    return global.EmailClient || (typeof window !== 'undefined' ? window.EmailClient : null);
  }

  function isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  /**
   * Operating date in Asia/Kolkata (UTC+05:30).
   * Reminder dedupe keys are per calendar day, so a UTC date would create a
   * second "day" bucket every evening between 18:30 and midnight IST.
   */
  function todayIST() {
    const now = new Date();
    const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
    return ist.toISOString().split('T')[0];
  }

  /**
   * A member owes money when the balance is positive, or when the stored
   * status still says Pending / Partial / Overdue.
   * Partial was previously excluded, so members who had paid part of their fee
   * silently stopped receiving reminders — audit FT-04.
   */
  function isFeeOutstanding(member) {
    if (!member) return false;
    if (Number(member.pendingAmount) > 0) return true;
    return member.feeStatus === 'Pending' || member.feeStatus === 'Partial' || member.feeStatus === 'Overdue';
  }

  const ReminderEngine = {
    /**
     * Generate unique campaign ID
     */
    generateCampaignId(prefix = 'FEE', date = null) {
      const d = date || todayIST();
      return `CAMP_${prefix}_${d}_${Date.now().toString(36).toUpperCase()}`;
    },

    /**
     * Calculate eligible fee reminder recipients
     */
    calculateEligibleFeeReminders(targetMembers = null, targetDate = null) {
      const db = getGymDB();
      const allMembers = targetMembers || (db ? db.members.getAll() : []);
      const d = targetDate || todayIST();

      const pendingMembers = allMembers.filter(isFeeOutstanding);
      const eligibleList = [];
      const missingEmailList = [];
      const alreadySentList = [];

      pendingMembers.forEach(m => {
        const email = (m.email || '').trim();
        if (!email || !isValidEmail(email)) {
          missingEmailList.push(m);
          return;
        }

        const isDup = db && db.reminders && db.reminders.isDuplicate(m.id, 'FEE_DUE', d, 'email');
        if (isDup) {
          alreadySentList.push(m);
        } else {
          eligibleList.push(m);
        }
      });

      return {
        totalPending: pendingMembers.length,
        validEmail: eligibleList.length + alreadySentList.length,
        eligibleList,
        missingEmailList,
        alreadySentList
      };
    },

    /**
     * Calculate members eligible for membership end-date reminders (expiring soon or expired).
     * Each member is evaluated against their own expiryDate (e.g. 1st vs 15th).
     */
    calculateEligibleExpiryReminders(targetMembers = null, thresholdDays = 7, includeExpired = true, targetDate = null) {
      const db = getGymDB();
      const allMembers = targetMembers || (db ? db.members.getAll() : []);
      const d = targetDate || todayIST();
      const todayMs = Date.parse(`${d}T00:00:00Z`);
      const maxDays = Math.max(0, Number(thresholdDays) || 7);

      const expiringList = [];
      const expiredList = [];
      const missingEmailList = [];
      const alreadySentList = [];

      allMembers.forEach(m => {
        if (!m || !m.expiryDate) return;
        const expStr = String(m.expiryDate).trim().slice(0, 10);
        const expMs = Date.parse(`${expStr}T00:00:00Z`);
        if (Number.isNaN(expMs)) return;

        const daysLeft = Math.round((expMs - todayMs) / 86400000);
        const isExpiringSoon = daysLeft >= 0 && daysLeft <= maxDays;
        const isExpired = includeExpired && daysLeft < 0;
        if (!isExpiringSoon && !isExpired) return;

        const reminderType = daysLeft < 0 ? 'MEMBERSHIP_EXPIRED' : 'MEMBERSHIP_EXPIRY';
        const email = (m.email || '').trim();
        if (!email || !isValidEmail(email)) {
          missingEmailList.push({ member: m, daysLeft, reminderType });
          return;
        }

        const isDup = db && db.reminders && db.reminders.isDuplicate(m.id, reminderType, d, 'email');
        if (isDup) {
          alreadySentList.push({ member: m, daysLeft, reminderType });
          return;
        }

        if (daysLeft < 0) expiredList.push(m);
        else expiringList.push(m);
      });

      return {
        thresholdDays: maxDays,
        expiringList,
        expiredList,
        eligibleList: [...expiringList, ...expiredList],
        missingEmailList,
        alreadySentList
      };
    },

    /**
     * Send single email reminder with deduplication & audit logging
     */
    async sendEmail(member, reminderType = 'FEE_DUE', targetDate = null, message = '') {
      if (!member) {
        return { success: false, status: 'FAILED', errorCode: 'INVALID_MEMBER', errorMessage: 'Member record required.' };
      }

      const email = (member.email || '').trim();
      if (!email) {
        return {
          success: false,
          status: 'SKIPPED',
          errorCode: 'MISSING_MEMBER_EMAIL',
          errorMessage: `Member ${member.name} has no registered email address.`
        };
      }

      if (!isValidEmail(email)) {
        return {
          success: false,
          status: 'FAILED',
          errorCode: 'INVALID_RECIPIENT',
          errorMessage: `Invalid recipient email address: "${email}"`
        };
      }

      const db = getGymDB();
      const client = getEmailClient();
      const d = targetDate || todayIST();

      // Deduplication check
      if (db && db.reminders && db.reminders.isDuplicate(member.id, reminderType, d, 'email')) {
        return {
          success: false,
          status: 'SKIPPED',
          errorCode: 'DUPLICATE',
          message: `Reminder "${reminderType}" already dispatched to ${member.name} on ${d}.`
        };
      }

      // Map reminderType to template
      const templateMap = {
        'FEE_DUE': 'FEE_REMINDER',
        'FEE_REMINDER': 'FEE_REMINDER',
        'FEE_OVERDUE': 'FEE_OVERDUE',
        'MEMBERSHIP_EXPIRY': 'MEMBERSHIP_EXPIRY',
        'MEMBERSHIP_EXPIRING': 'MEMBERSHIP_EXPIRY',
        'MEMBERSHIP_EXPIRED': 'MEMBERSHIP_EXPIRED',
        'WELCOME': 'WELCOME',
        'PAYMENT_RECEIPT': 'PAYMENT_RECEIPT',
        'RECEIPT': 'PAYMENT_RECEIPT'
      };

      const template = templateMap[reminderType] || 'CUSTOM';
      const isExpiryType = template === 'MEMBERSHIP_EXPIRY' || template === 'MEMBERSHIP_EXPIRED';
      const templateData = {
        name: member.name,
        memberId: member.id,
        membership: member.membership || 'Gym Membership',
        amount: Number(member.pendingAmount) > 0 ? member.pendingAmount : (member.feeAmount || '1,500'),
        date: isExpiryType ? (member.expiryDate || d) : (member.feeDueDate || d),
        expiryDate: member.expiryDate || 'N/A',
        joinDate: member.joinDate || 'Today',
        customMessage: message || undefined
      };

      let result;
      if (client && typeof client.send === 'function') {
        result = await client.send({
          to: email,
          template,
          data: templateData,
          memberId: member.id,
          reminderType
        });
      } else {
        // Direct fetch fallback
        try {
          const res = await fetch('/api/email/send', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: email,
              template,
              data: templateData,
              memberId: member.id,
              reminderType
            })
          });
          result = await res.json();
        } catch (err) {
          result = { success: false, status: 'NETWORK_ERROR', errorMessage: err.message };
        }
      }

      // Log to client GymDB
      if (result && result.success && db) {
        if (db.messages && typeof db.messages.log === 'function') {
          db.messages.log({
            channel: 'EMAIL',
            type: reminderType,
            recipient: email,
            memberId: member.id,
            status: 'SENT',
            providerMessageId: result.providerMessageId || null
          });
        }
        if (db.reminders && typeof db.reminders.record === 'function') {
          db.reminders.record({
            memberId: member.id,
            reminderType,
            targetDate: d,
            channel: 'email'
          });
        }
      }

      return result;
    },

    /**
     * Bulk dispatch to selected members list
     */
    async sendBulkToSelected({ members = [], type = 'FEE_REMINDER', customSubject = '', customMessage = '' }) {
      const client = getEmailClient();
      const db = getGymDB();
      const campaignId = this.generateCampaignId(type);
      const scheduledDate = todayIST();

      if (!Array.isArray(members) || members.length === 0) {
        return {
          success: false,
          summary: { requested: 0, eligible: 0, sent: 0, failed: 0, skipped: 0 },
          details: []
        };
      }

      // Separate eligible vs skipped
      const eligibleRecipients = [];
      const skippedDetails = [];
      const seenIds = new Set();

      members.forEach(m => {
        const memberId = m.id || m.memberId || 'N/A';
        const name = m.name || 'Member';
        const email = (m.email || '').trim();

        if (seenIds.has(memberId)) {
          skippedDetails.push({
            memberId, name, email,
            status: 'SKIPPED',
            reason: 'DUPLICATE_IN_SELECTION',
            errorMessage: 'Duplicate member in selection list.'
          });
          return;
        }
        seenIds.add(memberId);

        if (!email) {
          skippedDetails.push({
            memberId, name, email: '',
            status: 'SKIPPED',
            reason: 'MISSING_MEMBER_EMAIL',
            errorCode: 'MISSING_MEMBER_EMAIL',
            errorMessage: 'Member has no registered email address.'
          });
          return;
        }

        if (!isValidEmail(email)) {
          skippedDetails.push({
            memberId, name, email,
            status: 'FAILED',
            errorCode: 'INVALID_RECIPIENT',
            errorMessage: `Invalid recipient email address: "${email}"`
          });
          return;
        }

        eligibleRecipients.push({
          memberId,
          name,
          email,
          membership: m.membership || 'Gym Membership',
          amount: Number(m.pendingAmount) > 0 ? Number(m.pendingAmount) : (Number(m.feeAmount) || '1,500'),
          dueDate: m.feeDueDate || scheduledDate,
          date: (type === 'MEMBERSHIP_EXPIRY' || type === 'MEMBERSHIP_EXPIRED')
            ? (m.expiryDate || scheduledDate)
            : (m.feeDueDate || scheduledDate),
          expiryDate: m.expiryDate || ''
        });
      });

      let bulkResult = { summary: { requested: members.length, eligible: eligibleRecipients.length, sent: 0, failed: 0, skipped: skippedDetails.length }, details: [...skippedDetails] };

      if (eligibleRecipients.length > 0) {
        if (client && typeof client.sendBulk === 'function') {
          const res = await client.sendBulk({
            type,
            recipients: eligibleRecipients,
            campaignId,
            scheduledDate,
            customSubject,
            customMessage
          });
          if (res && res.summary) {
            bulkResult.summary.sent = res.summary.sent || 0;
            bulkResult.summary.failed = res.summary.failed || 0;
            bulkResult.summary.skipped += res.summary.skipped || 0;
            bulkResult.details = [...skippedDetails, ...(res.details || [])];
            bulkResult.success = (res.summary.failed === 0);
          }
        }
      } else {
        bulkResult.success = true;
      }

      // Log successful items to client GymDB
      if (db) {
        bulkResult.details.filter(d => d.status === 'SENT').forEach(d => {
          if (db.messages && typeof db.messages.log === 'function') {
            db.messages.log({
              campaignId,
              channel: 'EMAIL',
              type,
              recipient: d.email,
              memberId: d.memberId !== 'N/A' ? d.memberId : null,
              status: 'SENT'
            });
          }
          if (d.memberId && d.memberId !== 'N/A' && db.reminders && typeof db.reminders.record === 'function') {
            db.reminders.record({
              memberId: d.memberId,
              reminderType: type,
              targetDate: scheduledDate,
              channel: 'email'
            });
          }
        });
      }

      return bulkResult;
    },

    /**
     * Retry failed messages in a campaign
     */
    async retryFailedCampaign(campaignId) {
      const db = getGymDB();
      if (!db || !db.messages) return { retried: 0, success: true };
      const messages = db.messages.getAll();
      const failed = messages.filter(m => m.campaignId === campaignId && m.status === 'FAILED');

      if (failed.length === 0) {
        return { retried: 0, success: true, message: 'No failed messages found for campaign.' };
      }

      let retriedCount = 0;
      for (const msg of failed) {
        const member = db.members.getById(msg.memberId);
        if (member && member.email) {
          const res = await this.sendEmail(member, msg.type, null, 'Retry');
          if (res && res.success) retriedCount++;
        }
      }

      return { retried: retriedCount, totalFailed: failed.length, success: true };
    },

    /**
     * SMS Dispatch (Respects communication mode)
     */
    async sendSMS(member, reminderType, targetDate, message) {
      if (global.COMMUNICATION_TEST_MODE === 'email_only' || (typeof window !== 'undefined' && window.COMMUNICATION_TEST_MODE === 'email_only')) {
        return {
          success: false,
          status: 'PAUSED',
          code: 'CHANNEL_PAUSED',
          message: 'SMS sending is temporarily paused in Email-Only test mode.'
        };
      }
      return { success: false, status: 'NOT_IMPLEMENTED', message: 'SMS dispatch called.' };
    },

    /**
     * WhatsApp Click-to-Chat (Disabled)
     */
    triggerWhatsAppClick(member, reminderType, targetDate, message) {
      return {
        success: false,
        status: 'PAUSED',
        code: 'CHANNEL_PAUSED',
        message: 'WhatsApp functionality is removed. Communication via Email and SMS only.'
      };
    }
  };

  // Expose to global/window
  global.ReminderEngine = ReminderEngine;

  // CommonJS export for Node test suites
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ReminderEngine;
  }
})(typeof window !== 'undefined' ? window : global);
