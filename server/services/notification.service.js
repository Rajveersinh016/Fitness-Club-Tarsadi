/**
 * Fitness Club Tarsadi — Notification Dispatch Service
 * ============================================================
 * Serverless-safe outbound email.
 *
 * A Vercel/Lambda instance is frozen the moment the HTTP response is flushed, so
 * `setImmediate(...)` background sends are silently lost. This service therefore
 * AWAITS the provider (with a hard timeout) and records the real outcome.
 *
 * Delivery reporting rules:
 *   SENT     — the provider accepted the message
 *   FAILED   — the provider rejected it or timed out (errorDetails captured)
 *   SKIPPED  — provider not configured / no recipient (no wasted API call)
 */

'use strict';

const { getEmailProvider } = require('./email/provider.factory');
const { renderTemplate } = require('./email/email-templates');
const { WORKSHEETS } = require('../config/constants');

const DEFAULT_TIMEOUT_MS = 8000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Sends one templated email and writes an accurate row to the Messages worksheet.
 * Never throws: notification failure must not roll back a committed business write.
 *
 * @returns {Promise<{status: 'SENT'|'FAILED'|'SKIPPED', provider?: string, error?: string}>}
 */
async function sendTemplatedEmail(db, { to, template, data, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const recipient = typeof to === 'string' ? to.trim() : '';
  if (!recipient) {
    return { status: 'SKIPPED', reason: 'NO_RECIPIENT' };
  }

  let rendered;
  try {
    rendered = renderTemplate(template, data || {});
  } catch (renderErr) {
    console.error('[Notify] Template render failed:', renderErr.message);
    await recordOutcome(db, {
      recipient, template, status: 'FAILED', provider: '', errorDetails: `Template error: ${renderErr.message}`
    });
    return { status: 'FAILED', error: renderErr.message };
  }

  let provider;
  try {
    provider = getEmailProvider();
    const providerStatus = await provider.getStatus();
    if (!providerStatus || !providerStatus.configured) {
      await recordOutcome(db, {
        recipient, template, subject: rendered.subject, status: 'SKIPPED', provider: provider.name || 'unknown', errorDetails: 'Provider not configured'
      });
      return { status: 'SKIPPED', reason: 'PROVIDER_NOT_CONFIGURED', provider: provider.name };
    }

    await withTimeout(
      provider.send({ to: recipient, subject: rendered.subject, html: rendered.html, text: rendered.text }),
      timeoutMs,
      `Email delivery to ${template}`
    );

    await recordOutcome(db, {
      recipient, template, subject: rendered.subject, status: 'SENT', provider: provider.name, providerId: ''
    });
    return { status: 'SENT', provider: provider.name };
  } catch (sendErr) {
    const message = (sendErr && sendErr.message) || 'Unknown provider failure';
    console.warn(`[Notify] ${template} delivery failed:`, message);
    await recordOutcome(db, {
      recipient, template, subject: rendered.subject, status: 'FAILED', provider: (provider && provider.name) || '', errorDetails: message.slice(0, 300)
    });
    return { status: 'FAILED', error: message };
  }
}

async function recordOutcome(db, { recipient, template, subject, status, provider, providerId, errorDetails }) {
  if (!db || typeof db.create !== 'function') return;
  try {
    await db.create(WORKSHEETS.MESSAGES, {
      recipient,
      subject: subject || '',
      template: template || 'CUSTOM',
      channel: 'email',
      status,
      provider: provider || '',
      providerId: providerId || '',
      errorDetails: errorDetails || '',
      sentAt: new Date().toISOString()
    });
  } catch (err) {
    console.warn('[Notify] Could not persist message log:', err.message);
  }
}

module.exports = {
  sendTemplatedEmail,
  recordOutcome,
  DEFAULT_TIMEOUT_MS
};
