/**
 * Email Provider Factory
 * ============================================================
 * Resolves the active email provider based on EMAIL_PROVIDER environment variable:
 * - EMAIL_PROVIDER=gmail  => GmailSMTPProvider (Nodemailer)
 * - EMAIL_PROVIDER=resend => ResendProvider (Resend SDK / API)
 * 
 * If EMAIL_PROVIDER is not explicitly specified, falls back automatically:
 * 1. If GMAIL_SMTP_USER & GMAIL_SMTP_APP_PASSWORD exist -> 'gmail'
 * 2. If RESEND_API_KEY exists -> 'resend'
 * 3. Otherwise defaults to 'gmail'
 * 
 * Preserves existing Resend support while adding seamless Gmail SMTP delivery.
 */

'use strict';

const gmailSMTPProvider = require('./gmail-smtp.provider');
const resendProvider = require('./resend.provider');

/**
 * Get active provider identifier (normalized lowercase)
 * @returns {'gmail'|'resend'|'unsupported'}
 */
function getActiveProviderType() {
  const envType = (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  if (!envType) {
    if (process.env.GMAIL_SMTP_USER && process.env.GMAIL_SMTP_APP_PASSWORD) {
      return 'gmail';
    }
    if (process.env.RESEND_API_KEY) {
      return 'resend';
    }
    return 'gmail';
  }

  if (envType === 'gmail' || envType === 'gmail_smtp' || envType === 'smtp') {
    return 'gmail';
  }
  if (envType === 'resend') {
    return 'resend';
  }

  return 'unsupported';
}

/**
 * Get the active email provider instance
 * @returns {import('./email-provider')}
 */
function getEmailProvider() {
  const type = getActiveProviderType();
  const rawProvider = (process.env.EMAIL_PROVIDER || '').trim();

  if (type === 'unsupported') {
    return {
      name: 'UNSUPPORTED',
      async getStatus() {
        return {
          configured: false,
          provider: rawProvider.toUpperCase(),
          status: 'UNSUPPORTED_PROVIDER',
          message: `Unsupported EMAIL_PROVIDER="${rawProvider}". Supported values: "gmail", "resend".`
        };
      },
      async send() {
        return {
          success: false,
          status: 'FAILED',
          provider: rawProvider.toUpperCase(),
          errorCode: 'UNSUPPORTED_PROVIDER',
          errorMessage: `Unsupported EMAIL_PROVIDER="${rawProvider}". Supported values: "gmail", "resend".`
        };
      },
      async sendBatch(items = []) {
        return {
          success: false,
          results: items.map(item => ({
            to: item.to,
            memberId: item.memberId,
            status: 'FAILED',
            errorCode: 'UNSUPPORTED_PROVIDER',
            errorMessage: `Unsupported EMAIL_PROVIDER="${rawProvider}". Supported values: "gmail", "resend".`
          })),
          summary: { requested: items.length, sent: 0, failed: items.length, skipped: 0 }
        };
      },
      isValidEmail(email) {
        if (!email || typeof email !== 'string') return false;
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
      }
    };
  }

  if (type === 'resend') {
    return resendProvider;
  }

  return gmailSMTPProvider;
}

module.exports = {
  getEmailProvider,
  getActiveProviderType,
  gmailSMTPProvider,
  resendProvider
};
