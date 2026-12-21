/**
 * Fitness Club Tarsadi — Frontend Email Client
 * ============================================================
 * Provides client-side interface to Express backend Email API (/api/email/*).
 * Zero credentials or secrets exposed to client.
 * Supports both browser window and Node.js test execution.
 */

(function(global) {
  'use strict';

  function getApiBase() {
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
      return `${window.location.origin}/api/email`;
    }
    return 'http://127.0.0.1:5000/api/email';
  }

  async function postJson(endpoint, body) {
    const url = `${getApiBase()}${endpoint}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      console.warn(`[EmailClient] POST ${endpoint} error:`, err.message);
      return {
        ok: false,
        status: 0,
        data: {
          success: false,
          status: 'NETWORK_ERROR',
          errorCode: 'NETWORK_FAILURE',
          errorMessage: 'Unable to reach backend email server. Please check connection.'
        }
      };
    }
  }

  const EmailClient = {
    /**
     * Get email service configuration status
     */
    async getStatus() {
      const url = `${getApiBase()}/status`;
      try {
        const res = await fetch(url, {
          method: 'GET',
          credentials: 'include',
          headers: { 'Accept': 'application/json' }
        });
        return await res.json();
      } catch (err) {
        return {
          configured: false,
          provider: 'UNKNOWN',
          status: 'OFFLINE',
          message: 'Backend server is unreachable.'
        };
      }
    },

    /**
     * Send test verification email
     */
    async sendTest(to) {
      const res = await postJson('/test', { to });
      return res.data;
    },

    /**
     * Dispatch single transactional email
     */
    async send({ to, subject, html, text, template, data, memberId, reminderType }) {
      const payload = { to, subject, html, text, template, data, memberId, reminderType };
      const res = await postJson('/send', payload);
      return res.data;
    },

    /**
     * Dispatch bulk individual emails
     */
    async sendBulk({ type = 'FEE_REMINDER', recipients = [], campaignId, scheduledDate, customSubject, customMessage }) {
      const payload = { type, recipients, campaignId, scheduledDate, customSubject, customMessage };
      const res = await postJson('/bulk', payload);
      return res.data;
    }
  };

  // Expose to global/window
  global.EmailClient = EmailClient;

  // CommonJS module export for testing
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = EmailClient;
  }
})(typeof window !== 'undefined' ? window : global);
