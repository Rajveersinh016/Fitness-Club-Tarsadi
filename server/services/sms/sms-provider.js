/**
 * SMS Provider Interface (Base Abstract Class)
 * ============================================================
 * Defines standard contract for SMS providers (e.g. MSG91, Twilio).
 * Prevents tight-coupling of SMS provider logic to application core.
 */

'use strict';

class SMSProvider {
  constructor(name = 'GenericSMS') {
    this.name = name;
  }

  /**
   * Check whether provider credentials and configurations are active.
   * @returns {Promise<{ configured: boolean, provider: string, senderIdConfigured: boolean, details?: any }>}
   */
  async getStatus() {
    throw new Error('Method getStatus() must be implemented by provider adapter.');
  }

  /**
   * Dispatch single SMS message.
   * @param {Object} params
   * @param {string} params.to - Recipient phone number (E.164 compatible)
   * @param {string} params.message - SMS message text
   * @param {string} [params.templateId] - DLT Template ID
   * @param {string} [params.entityId] - DLT Principal Entity ID
   * @param {string} [params.senderId] - Approved Sender ID header
   * @returns {Promise<{ success: boolean, messageId?: string, error?: string, raw?: any }>}
   */
  async send({ to, message, templateId, entityId, senderId }) {
    throw new Error('Method send() must be implemented by provider adapter.');
  }

  /**
   * Dispatch batch of SMS messages with controlled rate limiting.
   * @param {Array<{ to: string, message: string, templateId?: string }>} recipients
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
          results.push({ to: item.to, success: true, messageId: res.messageId });
        } else {
          failed++;
          results.push({ to: item.to, success: false, error: res.error });
        }
      } catch (err) {
        failed++;
        results.push({ to: item.to, success: false, error: err.message });
      }
      // Stagger dispatch by 100ms to avoid throttling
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

module.exports = SMSProvider;
