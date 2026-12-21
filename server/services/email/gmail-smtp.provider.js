/**
 * Gmail SMTP Email Provider Adapter
 * ============================================================
 * Implements EmailProvider interface using Nodemailer and Gmail SMTP.
 * Zero credentials exposed to frontend.
 * Accurately reports provider status, connection health, and delivery acceptance.
 * Supports single sends and controlled batch dispatches (individual emails, concurrency: 3).
 * Retries transient failures up to 3 times with exponential backoff.
 */

'use strict';

const nodemailer = require('nodemailer');
const EmailProvider = require('./email-provider');

class GmailSMTPProvider extends EmailProvider {
  constructor() {
    super('GMAIL_SMTP');
    this.host = (process.env.GMAIL_SMTP_HOST || 'smtp.gmail.com').trim();
    this.port = parseInt(process.env.GMAIL_SMTP_PORT || '465', 10);
    this.secure = process.env.GMAIL_SMTP_SECURE !== 'false'; // default true for port 465
    this.user = (process.env.GMAIL_SMTP_USER || '').trim();
    this.pass = (process.env.GMAIL_SMTP_APP_PASSWORD || '').trim();
    this.fromName = (process.env.EMAIL_FROM_NAME || 'Fitness Club Tarsadi').trim();
    this.replyTo = (process.env.EMAIL_REPLY_TO || this.user || '').trim();

    // Gmail sending characteristics
    this.dailyLimit = 500; // Typical personal Gmail SMTP limit (Workspace: 2,000)
    this.concurrency = 3; // Max parallel SMTP dispatches to avoid throttling
    this.maxRetries = 3;
    this.transporter = null;
    this._lastConfigHash = null;
  }

  /**
   * Helper to get or create active Nodemailer transporter
   */
  getTransporter() {
    const user = (process.env.GMAIL_SMTP_USER || this.user || '').trim();
    const pass = (process.env.GMAIL_SMTP_APP_PASSWORD || this.pass || '').trim();
    const host = (process.env.GMAIL_SMTP_HOST || this.host || 'smtp.gmail.com').trim();
    const port = parseInt(process.env.GMAIL_SMTP_PORT || this.port || '465', 10);
    const secure = process.env.GMAIL_SMTP_SECURE !== 'false';

    const configHash = `${host}:${port}:${secure}:${user}:${pass}`;

    if (!user || !pass) {
      this.transporter = null;
      this._lastConfigHash = null;
      return null;
    }

    if (!this.transporter || this._lastConfigHash !== configHash) {
      this.user = user;
      this.pass = pass;
      this.host = host;
      this.port = port;
      this.secure = secure;
      this._lastConfigHash = configHash;

      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: {
          user,
          pass
        },
        pool: true, // Use pooled connections for reuse
        maxConnections: 3,
        maxMessages: 100,
        rateDelta: 1000,
        rateLimit: 5 // Max 5 messages/sec to be gentle on Gmail SMTP
      });
    }

    return this.transporter;
  }

  /**
   * Validate standard email address format
   */
  isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(email.trim());
  }

  /**
   * Get dynamic sender configuration
   */
  getSenderConfig() {
    const user = (process.env.GMAIL_SMTP_USER || this.user || '').trim();
    const fromName = (process.env.EMAIL_FROM_NAME || this.fromName || 'Fitness Club Tarsadi').trim();
    const replyTo = (process.env.EMAIL_REPLY_TO || this.replyTo || user || '').trim();
    const valid = this.isValidEmail(user);

    return {
      fromEmail: user,
      fromName,
      replyTo: replyTo || undefined,
      valid,
      formatted: valid ? `"${fromName}" <${user}>` : ''
    };
  }

  /**
   * Check connection and configuration status.
   * Never exposes the actual App Password.
   * @param {Object} [options]
   * @param {boolean} [options.verify] - If true, performs live SMTP connection handshake
   */
  async getStatus(options = {}) {
    const user = (process.env.GMAIL_SMTP_USER || this.user || '').trim();
    const pass = (process.env.GMAIL_SMTP_APP_PASSWORD || this.pass || '').trim();
    const host = (process.env.GMAIL_SMTP_HOST || this.host || 'smtp.gmail.com').trim();
    const port = parseInt(process.env.GMAIL_SMTP_PORT || this.port || '465', 10);
    const configured = Boolean(user && this.isValidEmail(user) && pass && pass.length >= 8);
    const sender = this.getSenderConfig();

    let connectionOk = configured;
    let connectionError = null;

    if (configured && options.verify === true) {
      try {
        const transporter = this.getTransporter();
        if (transporter) {
          await transporter.verify();
          connectionOk = true;
        }
      } catch (err) {
        connectionOk = false;
        const classified = this.classifyError(err);
        connectionError = classified.message;
      }
    }

    return {
      configured,
      provider: 'GMAIL_SMTP',
      status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      fromEmail: sender.fromEmail,
      fromName: sender.fromName,
      smtpHost: host,
      smtpPort: port,
      hasReplyTo: Boolean(sender.replyTo),
      senderValid: sender.valid,
      dailyLimit: this.dailyLimit,
      quotaStatus: 'Provider limits apply (~500 emails/day for standard Gmail)',
      batchSize: 50,
      connectionOk,
      message: configured
        ? (sender.valid ? 'Gmail SMTP service is configured with Google App Password authentication.' : 'Invalid GMAIL_SMTP_USER email format.')
        : 'Gmail SMTP credentials (GMAIL_SMTP_USER / GMAIL_SMTP_APP_PASSWORD) missing in server environment (.env).'
    };
  }

  /**
   * Normalize provider error codes into standard domain categories
   */
  classifyError(err) {
    if (!err) return { code: 'UNKNOWN_ERROR', message: 'Unknown Gmail SMTP error occurred.' };

    const msg = String(err.message || err.response || err || '');
    const code = String(err.code || err.responseCode || '');

    // Authentication failure (EAUTH / 535)
    if (code === 'EAUTH' || code === '535' || msg.includes('BadCredentials') || msg.includes('Username and Password not accepted') || msg.includes('Invalid credentials')) {
      return {
        code: 'AUTHENTICATION_ERROR',
        message: 'Gmail SMTP authentication failed. Check GMAIL_SMTP_USER and ensure GMAIL_SMTP_APP_PASSWORD is a valid 16-character Google App Password (not normal account password).'
      };
    }

    // Rate limiting / Quota exceeded
    if (code === '452' || code === '552' || msg.includes('Daily user sending quota exceeded') || msg.includes('rate limit') || msg.includes('exceeded')) {
      return {
        code: 'RATE_LIMITED',
        message: 'Gmail sending limit exceeded or rate limited. Please wait before dispatching further emails.'
      };
    }

    // Temporary rejection / Greylisting (421, 450, 451)
    if (code === '421' || code === '450' || code === '451' || msg.includes('Try again later') || msg.includes('Service not available')) {
      return {
        code: 'TEMPORARY_REJECTION',
        message: `Gmail temporarily rejected delivery (${code}). Delivery can be retried.`
      };
    }

    // Invalid / Rejected recipient
    if (code === '550' || code === '553' || code === 'EENVELOPE' || msg.includes('recipient') || msg.includes('does not exist')) {
      return {
        code: 'INVALID_RECIPIENT',
        message: `Recipient address rejected by mail server: ${msg}`
      };
    }

    // Network / Timeout
    if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ESOCKET') {
      return {
        code: 'NETWORK_ERROR',
        message: `Network failure connecting to Gmail SMTP (${code}): ${msg}`
      };
    }

    return {
      code: code || 'PROVIDER_ERROR',
      message: `Gmail SMTP dispatch error: ${msg}`
    };
  }

  /**
   * Determine if an error is temporary and eligible for retry
   */
  isTransientError(classified) {
    return (
      classified.code === 'NETWORK_ERROR' ||
      classified.code === 'TEMPORARY_REJECTION' ||
      classified.code === 'ETIMEDOUT' ||
      classified.code === 'ECONNRESET'
    );
  }

  /**
   * Dispatch single transactional email via Gmail SMTP
   */
  async send({ to, subject, html, text, from, replyTo, headers, idempotencyKey }) {
    const user = (process.env.GMAIL_SMTP_USER || this.user || '').trim();
    const pass = (process.env.GMAIL_SMTP_APP_PASSWORD || this.pass || '').trim();

    if (!user || !pass) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        provider: 'GMAIL_SMTP',
        errorCode: 'NOT_CONFIGURED',
        errorMessage: 'Email service NOT CONFIGURED: GMAIL_SMTP_USER or GMAIL_SMTP_APP_PASSWORD missing on server.'
      };
    }

    const senderConfig = this.getSenderConfig();
    if (!senderConfig.valid) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'GMAIL_SMTP',
        errorCode: 'INVALID_SENDER',
        errorMessage: `Configured sender email "${senderConfig.fromEmail}" is invalid.`
      };
    }

    if (!to || !this.isValidEmail(to)) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'GMAIL_SMTP',
        errorCode: 'INVALID_RECIPIENT',
        errorMessage: `Invalid recipient email address: "${to}".`
      };
    }

    if (!subject || typeof subject !== 'string' || !subject.trim()) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'GMAIL_SMTP',
        errorCode: 'MISSING_SUBJECT',
        errorMessage: 'Email subject line is required.'
      };
    }

    if (!html && !text) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'GMAIL_SMTP',
        errorCode: 'EMPTY_CONTENT',
        errorMessage: 'Email content (HTML or plaintext) cannot be empty.'
      };
    }

    const transporter = this.getTransporter();
    if (!transporter) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        provider: 'GMAIL_SMTP',
        errorCode: 'NOT_CONFIGURED',
        errorMessage: 'Failed to initialize Gmail SMTP transporter.'
      };
    }

    // Sender must use configured authenticated user to prevent arbitrary spoofing
    const sender = `"${senderConfig.fromName}" <${user}>`;
    const replyAddress = replyTo || senderConfig.replyTo;

    const mailOptions = {
      from: sender,
      to: to.trim(),
      subject: subject.trim(),
      html: html || undefined,
      text: text || undefined,
      replyTo: replyAddress || undefined,
      headers: headers || undefined
    };

    if (idempotencyKey) {
      mailOptions.headers = Object.assign({}, mailOptions.headers, {
        'X-Idempotency-Key': String(idempotencyKey)
      });
    }

    // Dispatch with retry logic for transient errors (up to 3 attempts)
    let lastError = null;
    let attempt = 0;

    while (attempt < this.maxRetries) {
      attempt++;
      try {
        const info = await transporter.sendMail(mailOptions);
        return {
          success: true,
          status: 'SENT',
          provider: 'GMAIL_SMTP',
          providerMessageId: info && info.messageId ? info.messageId : 'GMAIL-OK',
          raw: {
            messageId: info.messageId,
            response: info.response,
            accepted: info.accepted,
            rejected: info.rejected
          }
        };
      } catch (err) {
        lastError = err;
        const classified = this.classifyError(err);

        // If error is not transient (e.g. invalid password, invalid recipient), do not retry
        if (!this.isTransientError(classified) || attempt >= this.maxRetries) {
          return {
            success: false,
            status: 'FAILED',
            provider: 'GMAIL_SMTP',
            errorCode: classified.code,
            errorMessage: classified.message
          };
        }

        // Exponential backoff: 300ms, 800ms
        const delay = attempt * 300 + Math.floor(Math.random() * 200);
        await new Promise(res => setTimeout(res, delay));
      }
    }

    const finalClassified = this.classifyError(lastError);
    return {
      success: false,
      status: 'FAILED',
      provider: 'GMAIL_SMTP',
      errorCode: finalClassified.code,
      errorMessage: finalClassified.message
    };
  }

  /**
   * Dispatch a batch of emails with controlled concurrency.
   * Does NOT use CC/BCC: Every recipient receives an individual email.
   *
   * @param {Array<Object>} emailItems - Array of { to, subject, html, text, memberId, idempotencyKey, ... }
   * @param {Object} [options] - Options (e.g. onProgress callback)
   * @returns {Promise<{ success: boolean, results: Array<Object>, summary: Object }>}
   */
  async sendBatch(emailItems = [], options = {}) {
    if (!Array.isArray(emailItems) || emailItems.length === 0) {
      return {
        success: true,
        results: [],
        summary: { requested: 0, sent: 0, failed: 0, skipped: 0 }
      };
    }

    const user = (process.env.GMAIL_SMTP_USER || this.user || '').trim();
    const pass = (process.env.GMAIL_SMTP_APP_PASSWORD || this.pass || '').trim();

    if (!user || !pass) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        results: emailItems.map(item => ({
          to: item.to,
          memberId: item.memberId,
          status: 'NOT_CONFIGURED',
          errorCode: 'NOT_CONFIGURED',
          errorMessage: 'GMAIL_SMTP_USER or GMAIL_SMTP_APP_PASSWORD missing on server.'
        })),
        summary: { requested: emailItems.length, sent: 0, failed: emailItems.length, skipped: 0 }
      };
    }

    const senderConfig = this.getSenderConfig();
    if (!senderConfig.valid) {
      return {
        success: false,
        status: 'FAILED',
        results: emailItems.map(item => ({
          to: item.to,
          memberId: item.memberId,
          status: 'FAILED',
          errorCode: 'INVALID_SENDER',
          errorMessage: `Configured sender "${senderConfig.fromEmail}" is invalid.`
        })),
        summary: { requested: emailItems.length, sent: 0, failed: emailItems.length, skipped: 0 }
      };
    }

    const allResults = new Array(emailItems.length);
    const workerCount = Math.min(this.concurrency, emailItems.length);
    let currentIndex = 0;
    let completedCount = 0;

    const worker = async () => {
      while (true) {
        const index = currentIndex++;
        if (index >= emailItems.length) break;

        const item = emailItems[index];
        try {
          const res = await this.send(item);
          allResults[index] = {
            to: item.to,
            memberId: item.memberId,
            status: res.status,
            provider: 'GMAIL_SMTP',
            providerMessageId: res.providerMessageId,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage
          };
        } catch (err) {
          allResults[index] = {
            to: item.to,
            memberId: item.memberId,
            status: 'FAILED',
            provider: 'GMAIL_SMTP',
            errorCode: 'DISPATCH_EXCEPTION',
            errorMessage: err.message
          };
        }

        completedCount++;
        if (typeof options.onProgress === 'function') {
          options.onProgress(completedCount, emailItems.length);
        }

        // Modest 50ms stagger between worker items to avoid sudden socket spikes
        await new Promise(r => setTimeout(r, 50));
      }
    };

    // Run parallel workers (concurrency 3)
    const workers = [];
    for (let w = 0; w < workerCount; w++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    const sent = allResults.filter(r => r && r.status === 'SENT').length;
    const failed = allResults.filter(r => !r || r.status === 'FAILED' || r.status === 'NOT_CONFIGURED').length;
    const skipped = allResults.filter(r => r && r.status === 'SKIPPED').length;

    return {
      success: failed === 0,
      results: allResults,
      summary: {
        requested: emailItems.length,
        sent,
        failed,
        skipped
      }
    };
  }

  /**
   * Alias for sendBatch to satisfy base EmailProvider interface
   */
  async sendBulk(recipients) {
    const res = await this.sendBatch(recipients);
    return {
      total: res.summary.requested,
      successful: res.summary.sent,
      failed: res.summary.failed,
      results: res.results
    };
  }
}

const defaultInstance = new GmailSMTPProvider();
defaultInstance.GmailSMTPProvider = GmailSMTPProvider;
module.exports = defaultInstance;
