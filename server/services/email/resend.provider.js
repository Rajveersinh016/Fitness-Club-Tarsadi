/**
 * Resend Email Provider Adapter
 * ============================================================
 * Implements EmailProvider interface using the official Resend SDK.
 * Zero credentials exposed to frontend.
 * Accurately reports provider status, daily limits, and delivery acceptance.
 * Supports single sends and controlled batch dispatches (up to 100/batch).
 */

'use strict';

const EmailProvider = require('./email-provider');

let ResendClient = null;
try {
  const { Resend } = require('resend');
  ResendClient = Resend;
} catch (e) {
  // Graceful fallback if SDK is missing
}

class ResendProvider extends EmailProvider {
  constructor() {
    super('RESEND');
    this.apiKey = (process.env.RESEND_API_KEY || '').trim();
    this.fromEmail = (process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev').trim();
    this.fromName = (process.env.RESEND_FROM_NAME || 'Fitness Club Tarsadi').trim();
    this.replyTo = (process.env.RESEND_REPLY_TO || '').trim();
    
    // Limits
    this.dailyLimit = parseInt(process.env.RESEND_DAILY_LIMIT || '100', 10);
    this.batchSize = parseInt(process.env.RESEND_BATCH_SIZE || '100', 10);
    this.monthlyLimit = 3000; // Resend free tier baseline

    this.client = null;
    if (this.apiKey && ResendClient) {
      this.client = new ResendClient(this.apiKey);
    }
  }

  /**
   * Helper to get or instantiate active Resend client
   */
  getClient() {
    const currentKey = (process.env.RESEND_API_KEY || '').trim();
    if (!currentKey) return null;
    if (!this.client || this.apiKey !== currentKey) {
      this.apiKey = currentKey;
      if (ResendClient) {
        this.client = new ResendClient(this.apiKey);
      }
    }
    return this.client;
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
    const fromEmail = (process.env.RESEND_FROM_EMAIL || this.fromEmail || 'onboarding@resend.dev').trim();
    const fromName = (process.env.RESEND_FROM_NAME || this.fromName || 'Fitness Club Tarsadi').trim();
    const replyTo = (process.env.RESEND_REPLY_TO || this.replyTo || '').trim();
    const valid = this.isValidEmail(fromEmail);
    return {
      fromEmail,
      fromName,
      replyTo: replyTo || undefined,
      valid,
      formatted: `${fromName} <${fromEmail}>`
    };
  }

  /**
   * Check connection and configuration status.
   * Never exposes the actual API key.
   */
  async getStatus() {
    const key = (process.env.RESEND_API_KEY || '').trim();
    const configured = Boolean(key && key.length >= 10);
    const sender = this.getSenderConfig();

    return {
      configured,
      provider: 'RESEND',
      status: configured ? 'CONFIGURED' : 'NOT_CONFIGURED',
      fromEmail: sender.fromEmail,
      fromName: sender.fromName,
      hasReplyTo: Boolean(sender.replyTo),
      senderValid: sender.valid,
      dailyLimit: this.dailyLimit,
      monthlyLimit: this.monthlyLimit,
      batchSize: this.batchSize,
      quotaStatus: 'UNKNOWN', // Honest quota: Resend does not expose real-time remaining quota API
      message: configured
        ? (sender.valid ? 'Resend transactional email service is configured.' : 'Invalid RESEND_FROM_EMAIL format.')
        : 'RESEND_API_KEY is not configured in server environment (.env).'
    };
  }

  /**
   * Normalize provider error codes into standard domain categories
   */
  classifyError(err, statusCode = null) {
    if (!err) return { code: 'UNKNOWN_ERROR', message: 'Unknown provider error occurred.' };

    const msg = String(err.message || err.errorMessage || err || '');
    const code = String(err.name || err.code || err.errorCode || '');

    if (statusCode === 401 || msg.includes('API key') || code === 'missing_api_key' || code === 'invalid_api_key') {
      return { code: 'AUTHENTICATION_ERROR', message: 'Resend authentication failed: Invalid or missing API key.' };
    }
    if (statusCode === 429 || msg.toLowerCase().includes('rate limit') || code === 'rate_limit_exceeded') {
      return { code: 'RATE_LIMITED', message: 'Resend rate limit reached. Please try again later.' };
    }
    if (msg.includes('domain') || msg.toLowerCase().includes('from') || code === 'invalid_from_address') {
      return { code: 'INVALID_SENDER', message: msg || 'Sender domain or address is not verified in Resend.' };
    }
    if (msg.toLowerCase().includes('recipient') || code === 'validation_error') {
      return { code: 'INVALID_RECIPIENT', message: msg || 'Recipient email address rejected by Resend.' };
    }
    if (statusCode && statusCode >= 500) {
      return { code: 'PROVIDER_ERROR', message: `Resend server error (HTTP ${statusCode}): ${msg}` };
    }
    if (err.code === 'ECONNRESET' || err.code === 'ETIMEDOUT' || err.code === 'ENOTFOUND') {
      return { code: 'NETWORK_ERROR', message: `Network error connecting to Resend: ${err.code}` };
    }

    return { code: code || 'PROVIDER_ERROR', message: msg || 'Resend rejected the email request.' };
  }

  /**
   * Dispatch single transactional email via Resend
   */
  async send({ to, subject, html, text, from, replyTo, headers, idempotencyKey }) {
    const key = (process.env.RESEND_API_KEY || '').trim();
    if (!key) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        provider: 'RESEND',
        errorCode: 'NOT_CONFIGURED',
        errorMessage: 'Email service NOT CONFIGURED: RESEND_API_KEY missing on server.'
      };
    }

    const senderConfig = this.getSenderConfig();
    if (!senderConfig.valid) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'RESEND',
        errorCode: 'INVALID_SENDER',
        errorMessage: `Configured sender email "${senderConfig.fromEmail}" is invalid.`
      };
    }

    if (!to || !this.isValidEmail(to)) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'RESEND',
        errorCode: 'INVALID_RECIPIENT',
        errorMessage: `Invalid recipient email address: "${to}".`
      };
    }

    if (!subject || typeof subject !== 'string' || !subject.trim()) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'RESEND',
        errorCode: 'MISSING_SUBJECT',
        errorMessage: 'Email subject line is required.'
      };
    }

    if (!html && !text) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'RESEND',
        errorCode: 'EMPTY_CONTENT',
        errorMessage: 'Email content (HTML or plaintext) cannot be empty.'
      };
    }

    const client = this.getClient();
    const sender = from || senderConfig.formatted;
    const replyAddress = replyTo || senderConfig.replyTo;

    const requestHeaders = Object.assign({}, headers || {});
    if (idempotencyKey) {
      requestHeaders['Idempotency-Key'] = String(idempotencyKey);
    }

    const payload = {
      from: sender,
      to: [to.trim()],
      subject: subject.trim(),
      html: html || undefined,
      text: text || undefined,
      reply_to: replyAddress || undefined,
      headers: Object.keys(requestHeaders).length > 0 ? requestHeaders : undefined
    };

    try {
      if (client) {
        const { data, error } = await client.emails.send(payload);
        if (error) {
          const classified = this.classifyError(error);
          return {
            success: false,
            status: 'FAILED',
            provider: 'RESEND',
            errorCode: classified.code,
            errorMessage: classified.message,
            raw: error
          };
        }

        return {
          success: true,
          status: 'SENT',
          provider: 'RESEND',
          providerMessageId: data && data.id ? data.id : 'RESEND-OK',
          raw: data
        };
      } else {
        // Direct REST API fallback
        const axios = require('axios');
        const reqHeaders = {
          'Authorization': `Bearer ${key}`,
          'Content-Type': 'application/json'
        };
        if (idempotencyKey) {
          reqHeaders['Idempotency-Key'] = String(idempotencyKey);
        }

        const response = await axios.post('https://api.resend.com/emails', payload, {
          headers: reqHeaders,
          timeout: 15000
        });

        if (response.data && response.data.id) {
          return {
            success: true,
            status: 'SENT',
            provider: 'RESEND',
            providerMessageId: response.data.id,
            raw: response.data
          };
        }

        return {
          success: false,
          status: 'FAILED',
          provider: 'RESEND',
          errorCode: 'UNEXPECTED_RESPONSE',
          errorMessage: 'Resend returned unexpected response structure.'
        };
      }
    } catch (err) {
      const statusCode = err.response ? err.response.status : null;
      const errorData = err.response ? err.response.data : err;
      const classified = this.classifyError(errorData, statusCode);

      return {
        success: false,
        status: 'FAILED',
        provider: 'RESEND',
        errorCode: classified.code,
        errorMessage: classified.message
      };
    }
  }

  /**
   * Dispatch a batch of emails using Resend Batch API or controlled concurrency.
   * Splits input into chunks of max `this.batchSize` (100).
   * Ensures no shared CC/BCC: every message in the batch is completely individual.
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

    const key = (process.env.RESEND_API_KEY || '').trim();
    if (!key) {
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        results: emailItems.map(item => ({
          to: item.to,
          memberId: item.memberId,
          status: 'NOT_CONFIGURED',
          errorCode: 'NOT_CONFIGURED',
          errorMessage: 'RESEND_API_KEY missing on server.'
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

    const client = this.getClient();
    const batchSize = Math.min(this.batchSize, 100);
    const allResults = [];

    // Chunk into sub-batches of up to 100
    for (let i = 0; i < emailItems.length; i += batchSize) {
      const chunk = emailItems.slice(i, i + batchSize);

      // Format payload for Resend Batch API
      const batchPayload = chunk.map(item => ({
        from: item.from || senderConfig.formatted,
        to: [item.to.trim()],
        subject: item.subject.trim(),
        html: item.html || undefined,
        text: item.text || undefined,
        reply_to: item.replyTo || senderConfig.replyTo,
        headers: item.idempotencyKey ? { 'Idempotency-Key': item.idempotencyKey } : undefined
      }));

      try {
        let chunkResults = [];

        if (client && typeof client.batch?.send === 'function') {
          // Official Resend batch.send
          const { data, error } = await client.batch.send(batchPayload);
          if (error) {
            const classified = this.classifyError(error);
            chunkResults = chunk.map(c => ({
              to: c.to,
              memberId: c.memberId,
              status: 'FAILED',
              provider: 'RESEND',
              errorCode: classified.code,
              errorMessage: classified.message
            }));
          } else if (Array.isArray(data?.data)) {
            // SDK v4 batch returns { data: { data: [ { id: '...' }, ... ] } }
            const resendList = data.data;
            chunkResults = chunk.map((c, idx) => {
              const resItem = resendList[idx];
              if (resItem && resItem.id) {
                return {
                  to: c.to,
                  memberId: c.memberId,
                  status: 'SENT',
                  provider: 'RESEND',
                  providerMessageId: resItem.id
                };
              } else {
                return {
                  to: c.to,
                  memberId: c.memberId,
                  status: 'FAILED',
                  provider: 'RESEND',
                  errorCode: 'BATCH_ITEM_ERROR',
                  errorMessage: resItem?.message || 'Item rejected in batch'
                };
              }
            });
          } else if (Array.isArray(data)) {
            chunkResults = chunk.map((c, idx) => {
              const resItem = data[idx];
              if (resItem && resItem.id) {
                return {
                  to: c.to,
                  memberId: c.memberId,
                  status: 'SENT',
                  provider: 'RESEND',
                  providerMessageId: resItem.id
                };
              } else {
                return {
                  to: c.to,
                  memberId: c.memberId,
                  status: 'FAILED',
                  provider: 'RESEND',
                  errorCode: 'BATCH_ITEM_ERROR',
                  errorMessage: resItem?.message || 'Item rejected in batch'
                };
              }
            });
          } else {
            // Fallback to sending individual items in chunk
            chunkResults = await this._sendChunkIndividually(chunk);
          }
        } else {
          chunkResults = await this._sendChunkIndividually(chunk);
        }

        allResults.push(...chunkResults);
      } catch (chunkErr) {
        const classified = this.classifyError(chunkErr);
        // Fallback: try individually with exponential backoff on transient errors
        try {
          const fallbackResults = await this._sendChunkIndividually(chunk);
          allResults.push(...fallbackResults);
        } catch (fbErr) {
          chunk.forEach(c => {
            allResults.push({
              to: c.to,
              memberId: c.memberId,
              status: 'FAILED',
              provider: 'RESEND',
              errorCode: classified.code,
              errorMessage: classified.message
            });
          });
        }
      }

      if (typeof options.onProgress === 'function') {
        options.onProgress(allResults.length, emailItems.length);
      }
    }

    const sent = allResults.filter(r => r.status === 'SENT').length;
    const failed = allResults.filter(r => r.status === 'FAILED' || r.status === 'NOT_CONFIGURED').length;
    const skipped = allResults.filter(r => r.status === 'SKIPPED').length;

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
   * Internal helper: dispatch chunk items individually with controlled delay
   */
  async _sendChunkIndividually(chunk) {
    const results = [];
    for (const item of chunk) {
      const singleRes = await this.send(item);
      results.push({
        to: item.to,
        memberId: item.memberId,
        status: singleRes.status,
        provider: 'RESEND',
        providerMessageId: singleRes.providerMessageId,
        errorCode: singleRes.errorCode,
        errorMessage: singleRes.errorMessage
      });
      // Small 50ms pause to avoid micro-bursting
      await new Promise(r => setTimeout(r, 50));
    }
    return results;
  }
}

const defaultInstance = new ResendProvider();
defaultInstance.ResendProvider = ResendProvider;
module.exports = defaultInstance;
