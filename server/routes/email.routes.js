/**
 * Email Integration Routes (Fitness Club Tarsadi)
 * ============================================================
 * Handles /api/email/status, /api/email/test, /api/email/send, and /api/email/bulk
 * Unified with primary Database Service (Google Sheets / Fallback).
 * Zero secrets exposed in responses.
 */

'use strict';

const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { getEmailProvider, getActiveProviderType } = require('../services/email/provider.factory');
const { renderTemplate, TEMPLATES } = require('../services/email/email-templates');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { requireAuth } = require('../middleware/auth.middleware');
const finance = require('../services/finance.service');

// Outbound email is expensive and abusable: cap per-instance send volume.
const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: {
    success: false,
    status: 'FAILED',
    errorCode: 'RATE_LIMITED',
    errorMessage: 'Too many email requests. Please wait before sending again.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

const KNOWN_TEMPLATES = new Set(Object.keys(TEMPLATES));
const MAX_HTML_CHARS = 100000;
// A single campaign must stay well inside the provider's daily quota and the
// serverless execution window (audit SEC-11).
const MAX_BULK_RECIPIENTS = 200;

/**
 * Removes active content from caller-supplied HTML.
 * Admin-authored emails are trusted to be styled, but never to run script or
 * embed remote frames — recipients must not be exposed to injected code.
 */
function sanitizeEmailHtml(input) {
  if (typeof input !== 'string') return '';
  return input
    .slice(0, MAX_HTML_CHARS)
    .replace(/<\s*(script|iframe|object|embed|form|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|form|link|meta)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')javascript:[^"']*(\2)/gi, '$1="#"');
}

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
router.post('/test', requireAuth, emailLimiter, async (req, res) => {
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
  const testSubject = `Fitness Club Tarsadi — Integration Test Email (${providerDisplayName})`;
  const testHtml = `
    <div style="font-family:sans-serif; background:#0E100F; color:#FFFFFF; padding:24px; border-radius:8px; max-width:500px; margin:0 auto; border:1px solid #C8F536;">
      <h2 style="color:#C8F536; margin-top:0;">Fitness Club Tarsadi</h2>
      <p style="color:#D4D4D8;">This is a test email sent from the Fitness Club Tarsadi gym management system via <strong>${providerDisplayName}</strong>.</p>
      <div style="background:#1C221D; padding:12px 16px; border-radius:6px; font-size:13px; margin:16px 0;">
        <span style="color:#A1A1AA;">Provider:</span> <strong style="color:#C8F536;">${providerDisplayName}</strong><br>
        <span style="color:#A1A1AA;">Status:</span> <strong style="color:#C8F536;">Service Active</strong><br>
        <span style="color:#A1A1AA;">Timestamp:</span> ${new Date().toISOString()}<br>
        <span style="color:#A1A1AA;">Recipient:</span> ${to}
      </div>
      <p style="font-size:12px; color:#71717A; margin-bottom:0;">If you did not request this test, you may safely ignore this message.</p>
    </div>
  `;
  const testText = `Fitness Club Tarsadi — Integration Test Email\n\nThis is a test email sent from the Fitness Club Tarsadi gym management system via ${providerDisplayName}.\nTimestamp: ${new Date().toISOString()}\nRecipient: ${to}`;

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
router.post('/send', requireAuth, emailLimiter, async (req, res) => {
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
    if (!KNOWN_TEMPLATES.has(String(template).toUpperCase())) {
      return res.status(400).json({
        success: false,
        status: 'FAILED',
        errorCode: 'UNKNOWN_TEMPLATE',
        errorMessage: 'Unsupported email template. Use one of the configured templates.'
      });
    }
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
        errorMessage: 'Failed to render the requested email template.'
      });
    }
  }

  // Caller-supplied HTML is neutralised before it leaves the server.
  finalHtml = sanitizeEmailHtml(finalHtml);
  if (typeof finalText === 'string' && finalText.length > MAX_HTML_CHARS) {
    finalText = finalText.slice(0, MAX_HTML_CHARS);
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
        targetDate: finance.todayIST(),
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
router.post('/bulk', requireAuth, emailLimiter, async (req, res) => {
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

  if (recipients.length > MAX_BULK_RECIPIENTS) {
    return res.status(413).json({
      success: false,
      status: 'FAILED',
      errorCode: 'TOO_MANY_RECIPIENTS',
      errorMessage: `A single campaign is limited to ${MAX_BULK_RECIPIENTS} recipients. Split the selection into smaller batches.`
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

  const todayStr = finance.todayIST();
  const effectiveCampaignId = campaignId || `CAMP_${type}_${todayStr}_${Date.now().toString(36).toUpperCase()}`;
  const effectiveScheduledDate = scheduledDate || todayStr;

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
      subject = customSubject || `Notification — Fitness Club Tarsadi`;
      html = `<div style="font-family:sans-serif; background:#0E100F; color:#FFFFFF; padding:24px;">${sanitizeEmailHtml(customMessage) || ''}</div>`;
      text = customMessage || '';
    } else {
      const isExpiryType = type === 'MEMBERSHIP_EXPIRY' || type === 'MEMBERSHIP_EXPIRED';
      const tmpl = renderTemplate(type, {
        name: r.name,
        amount: r.amount ? `₹${Number(r.amount).toLocaleString('en-IN')}` : undefined,
        date: isExpiryType
          ? (r.expiryDate || r.date || effectiveScheduledDate)
          : (r.dueDate || r.date || effectiveScheduledDate),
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
