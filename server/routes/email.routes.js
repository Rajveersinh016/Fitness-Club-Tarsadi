/**
 * Email Integration Routes (J3 Fitness Studio)
 * ============================================================
 * Handles /api/email/status, /api/email/test, /api/email/send, and /api/email/bulk
 * Unified with primary Database Service (Google Sheets / Fallback).
 * Zero secrets exposed in responses.
 */

'use strict';

const express = require('express');
const router = express.Router();
const { getEmailProvider, getActiveProviderType } = require('../services/email/provider.factory');
const { renderTemplate } = require('../services/email/email-templates');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { requireAuth } = require('../middleware/auth.middleware');

/**
 * GET /api/email/status
 * Check configuration status of active email service
 */
router.get('/status', requireAuth, async (req, res) => {
  try {
    const provider = getEmailProvider();
    const status = await provider.getStatus();
    return res.json(status);
  } catch (err) {
    return res.status(500).json({
      configured: false,
      provider: getActiveProviderType().toUpperCase(),
      status: 'SERVER_ERROR',
      message: err.message
    });
  }
});

/**
 * POST /api/email/test
 * Send a verification test email to specified recipient
 */
router.post('/test', requireAuth, async (req, res) => {
  const provider = getEmailProvider();
  const { to } = req.body || {};

  if (!to || !provider.isValidEmail(to)) {
    return res.status(400).json({
      success: false,
      status: 'FAILED',
      errorCode: 'INVALID_EMAIL',
      errorMessage: `Please provide a valid destination email address. Received: "${to || ''}"`
    });
  }

  const providerDisplayName = provider.name === 'GMAIL_SMTP' ? 'Gmail SMTP' : 'Resend';
  const testSubject = `J3 Fitness Studio — Integration Test Email (${providerDisplayName})`;
  const testHtml = `
    <div style="font-family:sans-serif; background:#0E100F; color:#FFFFFF; padding:24px; border-radius:8px; max-width:500px; margin:0 auto; border:1px solid #C8F536;">
      <h2 style="color:#C8F536; margin-top:0;">J3 Fitness Studio</h2>
      <p style="color:#D4D4D8;">This is a test email sent from the J3 Fitness Studio gym management system via <strong>${providerDisplayName}</strong>.</p>
      <div style="background:#1C221D; padding:12px 16px; border-radius:6px; font-size:13px; margin:16px 0;">
        <span style="color:#A1A1AA;">Provider:</span> <strong style="color:#C8F536;">${providerDisplayName}</strong><br>
        <span style="color:#A1A1AA;">Status:</span> <strong style="color:#C8F536;">Service Active</strong><br>
        <span style="color:#A1A1AA;">Timestamp:</span> ${new Date().toISOString()}<br>
        <span style="color:#A1A1AA;">Recipient:</span> ${to}
      </div>
      <p style="font-size:12px; color:#71717A; margin-bottom:0;">If you did not request this test, you may safely ignore this message.</p>
    </div>
  `;
  const testText = `J3 Fitness Studio — Integration Test Email\n\nThis is a test email sent from the J3 Fitness Studio gym management system via ${providerDisplayName}.\nTimestamp: ${new Date().toISOString()}\nRecipient: ${to}`;

  const result = await provider.send({
    to,
    subject: testSubject,
    html: testHtml,
    text: testText
  });

  if (!result.success) {
    const httpStatus = result.status === 'NOT_CONFIGURED' ? 503 : 400;
    return res.status(httpStatus).json(result);
  }

  return res.json(result);
});

/**
 * POST /api/email/send
 * Dispatch transactional email (reminder, confirmation, receipt)
 */
router.post('/send', requireAuth, async (req, res) => {
  const provider = getEmailProvider();
  const { to, subject, html, text, template, data, memberId, reminderType } = req.body || {};

  if (!to || !provider.isValidEmail(to)) {
    return res.status(400).json({
      success: false,
      status: 'FAILED',
      errorCode: 'INVALID_RECIPIENT',
      errorMessage: `Valid recipient email address is required. Received: "${to || ''}"`
    });
  }

  let finalSubject = subject;
  let finalHtml = html;
  let finalText = text;

  // Render predefined template if specified
  if (template) {
    try {
      const rendered = renderTemplate(template, data || {});
      finalSubject = subject || rendered.subject;
      finalHtml = html || rendered.html;
      finalText = text || rendered.text;
    } catch (tmplErr) {
      return res.status(400).json({
        success: false,
        status: 'FAILED',
        errorCode: 'TEMPLATE_ERROR',
        errorMessage: `Failed to render template "${template}": ${tmplErr.message}`
      });
    }
  }

  if (!finalSubject) {
    return res.status(400).json({
      success: false,
      status: 'FAILED',
      errorCode: 'MISSING_SUBJECT',
      errorMessage: 'Email subject is mandatory.'
    });
  }

  if (!finalHtml && !finalText) {
    return res.status(400).json({
      success: false,
      status: 'FAILED',
      errorCode: 'MISSING_CONTENT',
      errorMessage: 'Email body content (HTML or plain text) is required.'
    });
  }

  const result = await provider.send({
    to,
    subject: finalSubject,
    html: finalHtml,
    text: finalText
  });

  const responsePayload = {
    ...result,
    memberId: memberId || null,
    reminderType: reminderType || null,
    sentAt: new Date().toISOString()
  };

  if (!result.success) {
    const httpStatus = result.status === 'NOT_CONFIGURED' ? 503 : 400;
    return res.status(httpStatus).json(responsePayload);
  }

  // Persist dispatch record to database
  try {
    const db = getDatabaseService();
    const msgId = await db.generateUniqueId(WORKSHEETS.MESSAGES);
    await db.create(WORKSHEETS.MESSAGES, {
      id: msgId,
      recipient: to,
      subject: finalSubject,
      template: template || reminderType || 'CUSTOM',
      channel: 'email',
      status: 'DELIVERED',
      provider: provider.name,
      providerId: result.providerMessageId || '',
      errorDetails: '',
      sentAt: new Date().toISOString()
    });

    if (reminderType && memberId) {
      const remId = await db.generateUniqueId(WORKSHEETS.REMINDERS);
      await db.create(WORKSHEETS.REMINDERS, {
        id: remId,
        memberId,
        reminderType,
        channel: 'email',
        targetDate: (data && data.date) || new Date().toISOString().split('T')[0],
        campaignId: 'SINGLE_SEND',
        status: 'SENT',
        sentAt: new Date().toISOString()
      });
    }
  } catch (logErr) {
    console.warn('[Email Routes] Failed to log email dispatch to db:', logErr.message);
  }

  return res.json(responsePayload);
});

/**
 * POST /api/email/bulk
 * Batched campaign dispatch with idempotency & deduplication
 */
router.post('/bulk', requireAuth, async (req, res) => {
  const provider = getEmailProvider();
  const { type = 'FEE_REMINDER', recipients = [], campaignId, scheduledDate, customSubject, customMessage } = req.body || {};

  if (!Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({
      success: false,
      status: 'FAILED',
      errorCode: 'EMPTY_RECIPIENTS',
      errorMessage: 'Recipients array must contain at least one recipient.'
    });
  }

  const status = await provider.getStatus();
  if (!status.configured) {
    return res.status(503).json({
      success: false,
      status: 'NOT_CONFIGURED',
      errorCode: 'PROVIDER_NOT_CONFIGURED',
      errorMessage: `Email service (${provider.name}) is not configured.`
    });
  }

  const effectiveCampaignId = campaignId || `CAMP_${type}_${new Date().toISOString().split('T')[0]}_${Date.now().toString(36).toUpperCase()}`;
  const effectiveScheduledDate = scheduledDate || new Date().toISOString().split('T')[0];

  const db = getDatabaseService();
  const existingReminders = await db.getAll(WORKSHEETS.REMINDERS);

  const deduplicatedRecipients = [];
  const skippedRecipients = [];

  for (const r of recipients) {
    const isDup = existingReminders.some(item =>
      item.memberId === r.memberId &&
      item.reminderType === type &&
      item.targetDate === effectiveScheduledDate &&
      item.channel === 'email'
    );
    if (isDup) {
      skippedRecipients.push({ ...r, skipReason: 'DUPLICATE_SAME_DAY' });
    } else {
      deduplicatedRecipients.push(r);
    }
  }

  const messagesToDispatch = deduplicatedRecipients.map(r => {
    let subject = customSubject;
    let html, text;
    if (type === 'CUSTOM') {
      subject = customSubject || `Notification — J3 Fitness Studio`;
      html = `<div style="font-family:sans-serif; background:#0E100F; color:#FFFFFF; padding:24px;">${customMessage || ''}</div>`;
      text = customMessage || '';
    } else {
      const tmpl = renderTemplate(type, {
        name: r.name,
        amount: r.amount ? `₹${Number(r.amount).toLocaleString('en-IN')}` : undefined,
        date: r.dueDate || r.date || effectiveScheduledDate,
        membership: r.membership || 'Gym Membership'
      });
      subject = subject || tmpl.subject;
      html = tmpl.html;
      text = tmpl.text;
    }
    return { to: r.email, subject, html, text, memberId: r.memberId };
  });

  const batchResults = await provider.sendBatch(messagesToDispatch);
  const processedDetails = [];

  batchResults.forEach((r, idx) => {
    const orig = messagesToDispatch[idx];
    processedDetails.push({
      memberId: orig.memberId || 'N/A',
      email: orig.to,
      status: r.status,
      provider: provider.name,
      providerMessageId: r.providerMessageId || null,
      errorCode: r.errorCode || null,
      errorMessage: r.errorMessage || null
    });
  });

  const sentCount = processedDetails.filter(d => d.status === 'SENT').length;
  const failedCount = processedDetails.filter(d => d.status === 'FAILED' || d.status === 'NOT_CONFIGURED').length;
  const skippedCount = skippedRecipients.length;

  // Persist successful dispatches to database
  if (sentCount > 0) {
    try {
      const successful = processedDetails.filter(d => d.status === 'SENT');
      for (const d of successful) {
        const msgId = await db.generateUniqueId(WORKSHEETS.MESSAGES);
        await db.create(WORKSHEETS.MESSAGES, {
          id: msgId,
          recipient: d.email,
          subject: type,
          template: type,
          channel: 'email',
          status: 'DELIVERED',
          provider: d.provider,
          providerId: d.providerMessageId || '',
          errorDetails: '',
          sentAt: new Date().toISOString()
        });

        if (d.memberId && d.memberId !== 'N/A') {
          const remId = await db.generateUniqueId(WORKSHEETS.REMINDERS);
          await db.create(WORKSHEETS.REMINDERS, {
            id: remId,
            memberId: d.memberId,
            reminderType: type,
            channel: 'email',
            targetDate: effectiveScheduledDate,
            campaignId: effectiveCampaignId,
            status: 'SENT',
            sentAt: new Date().toISOString()
          });
        }
      }
    } catch (logErr) {
      console.warn('[Email Routes] Failed to log bulk dispatches to db:', logErr.message);
    }
  }

  return res.json({
    success: failedCount === 0,
    status: 'COMPLETED',
    campaignId: effectiveCampaignId,
    type,
    scheduledDate: effectiveScheduledDate,
    summary: {
      totalRequested: recipients.length,
      sentCount,
      failedCount,
      skippedCount
    },
    results: processedDetails,
    skipped: skippedRecipients
  });
});

module.exports = router;
