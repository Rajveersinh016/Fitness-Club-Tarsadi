/**
 * Email Provider Interface (Base Abstract Class)
 * ============================================================
 * Defines standard contract for transactional email providers (e.g. Resend, SendGrid).
 * Decouples email sending logic from application core.
 */

'use strict';

class EmailProvider {
  constructor(name = 'GenericEmail') {
    this.name = name;
  }

  /**
   * Check whether provider credentials and configurations are active.
   * @returns {Promise<{ configured: boolean, provider: string, status: string, fromEmail?: string, fromName?: string, message?: string }>}
   */
  async getStatus() {
    throw new Error('Method getStatus() must be implemented by email provider adapter.');
  }

  /**
   * Dispatch single transactional email.
   * @param {Object} params
   * @param {string} params.to - Recipient email address
   * @param {string} params.subject - Email subject line
   * @param {string} [params.html] - HTML content
   * @param {string} [params.text] - Plaintext fallback
   * @param {string} [params.from] - Sender override
   * @param {string} [params.replyTo] - Reply-to email
   * @param {Object} [params.headers] - Custom email headers
   * @returns {Promise<{ success: boolean, status: string, provider: string, providerMessageId?: string, errorCode?: string, errorMessage?: string, raw?: any }>}
   */
  async send({ to, subject, html, text, from, replyTo, headers }) {
    throw new Error('Method send() must be implemented by email provider adapter.');
  }

  /**
   * Dispatch batch of emails with controlled rate limiting.
   * @param {Array<{ to: string, subject: string, html: string, text?: string }>} recipients
   * @returns {Promise<{ total: number, successful: number, failed: number, results: Array<any> }>}
   */
  async sendBulk(recipients) {
    const results = [];
    let successful = 0;
    let failed = 0;

    for (const item of recipients) {
      try {
        const res = await this.send(item);
        if (res.success) {
          successful++;
          results.push({ to: item.to, success: true, providerMessageId: res.providerMessageId });
        } else {
          failed++;
          results.push({ to: item.to, success: false, errorCode: res.errorCode, errorMessage: res.errorMessage });
        }
      } catch (err) {
        failed++;
        results.push({ to: item.to, success: false, errorCode: 'DISPATCH_EXCEPTION', errorMessage: err.message });
      }
      // Stagger dispatch by 100ms
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    return {
      total: recipients.length,
      successful,
      failed,
      results
    };
  }
}

module.exports = EmailProvider;
