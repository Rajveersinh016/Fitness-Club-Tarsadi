/**
 * Email Services Index
 * ============================================================
 * Re-exports email provider factory, templates, and concrete providers.
 */

'use strict';

const factory = require('./provider.factory');
const templates = require('./email-templates');
const EmailProvider = require('./email-provider');
const gmailSMTPProvider = require('./gmail-smtp.provider');
const resendProvider = require('./resend.provider');

module.exports = {
  ...factory,
  ...templates,
  EmailProvider,
  gmailSMTPProvider,
  resendProvider
};
