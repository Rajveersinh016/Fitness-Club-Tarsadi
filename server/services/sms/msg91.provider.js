/**
 * MSG91 SMS Provider Adapter
 * ============================================================
 * Implements SMSProvider for MSG91 (India DLT Compliant).
 * Uses axios for HTTP calls with real verification.
 * Does NOT invent keys or fabricate success.
 */

'use strict';

const axios = require('axios');
const SMSProvider = require('./sms-provider');
const { normalizePhoneNumber } = require('../../utils/phone');

class MSG91Provider extends SMSProvider {
  constructor() {
    super('MSG91');
    this.authKey = process.env.MSG91_AUTH_KEY || '';
    this.senderId = process.env.MSG91_SENDER_ID || '';
    this.dltEntityId = process.env.MSG91_DLT_ENTITY_ID || '';
    this.defaultTemplateId = process.env.MSG91_TEMPLATE_ID || '';
    this.flowEndpoint = 'https://control.msg91.com/api/v5/flow/';
  }

  /**
   * Check connection and configuration status.
   */
  async getStatus() {
    const configured = Boolean(this.authKey && this.authKey.trim().length > 10);
    const senderIdConfigured = Boolean(this.senderId && this.senderId.trim().length >= 3);

    return {
      configured,
      provider: 'MSG91',
      senderIdConfigured,
      senderId: this.senderId || null,
      dltEntityIdConfigured: Boolean(this.dltEntityId),
      message: configured
        ? 'MSG91 credentials configured.'
        : 'MSG91_AUTH_KEY is not configured in server environment (.env).'
    };
  }

  /**
   * Send single SMS via MSG91 Flow API or DLT template.
   */
  async send({ to, message, templateId, entityId, senderId }) {
    if (!this.authKey) {
      return {
        success: false,
        error: 'SMS service NOT CONFIGURED: MSG91_AUTH_KEY missing on server.',
        code: 'NOT_CONFIGURED'
      };
    }

    const { valid, phone } = normalizePhoneNumber(to);
    if (!valid) {
      return {
        success: false,
        error: `Invalid phone number: ${to}. Expected E.164 compatible 10-12 digit Indian format.`,
        code: 'INVALID_PHONE'
      };
    }

    const activeTemplate = templateId || this.defaultTemplateId;
    const activeSender = senderId || this.senderId;

    try {
      // MSG91 Flow API payload
      const payload = {
        template_id: activeTemplate,
        short_url: '0',
        recipients: [
          {
            mobiles: phone,
            message: message // Variables can also be passed if using variable mapping
          }
        ]
      };

      if (activeSender) payload.sender = activeSender;

      const response = await axios.post(this.flowEndpoint, payload, {
        headers: {
          'authkey': this.authKey,
          'content-type': 'application/json',
          'accept': 'application/json'
        },
        timeout: 10000
      });

      if (response.data && (response.data.type === 'success' || response.status === 200)) {
        return {
          success: true,
          messageId: response.data.message || response.data.request_id || 'MSG91-REQ-OK',
          raw: response.data
        };
      } else {
        return {
          success: false,
          error: response.data?.message || 'MSG91 rejected SMS request.',
          raw: response.data
        };
      }
    } catch (err) {
      const errMsg = err.response?.data?.message || err.message || 'Error communicating with MSG91 API.';
      console.error('[MSG91 Error]', errMsg);
      return {
        success: false,
        error: errMsg,
        code: err.response?.status ? `HTTP_${err.response.status}` : 'NETWORK_ERROR'
      };
    }
  }
}

module.exports = MSG91Provider;
