/**
 * Phone Number Normalization & Validation Utility
 * ============================================================
 * Official Meta WhatsApp Cloud API requires recipient phone numbers
 * formatted as standard international digits (E.164 without '+' prefix).
 *
 * Example:
 * Indian Mobile: 9925862362 -> 919925862362
 * +91 99258 62362 -> 919925862362
 * 09925862362 -> 919925862362
 *
 * NOTE: Meta Cloud API does NOT use "@c.us" suffix.
 */

'use strict';

/**
 * Normalizes a raw phone number into a standard international format digits-only string.
 * @param {string|number} rawPhone - The input phone number.
 * @param {string} defaultCountryCode - Default country code without '+' (default: '91' for India).
 * @returns {{ valid: boolean, phone: string, error?: string }}
 */
function normalizePhoneNumber(rawPhone, defaultCountryCode = '91') {
  if (!rawPhone && rawPhone !== 0) {
    return { valid: false, phone: '', error: 'Phone number is required.' };
  }

  // Convert to string and remove all non-digit characters
  let digits = String(rawPhone).replace(/\D/g, '');

  if (!digits) {
    return { valid: false, phone: '', error: 'Phone number contains no valid digits.' };
  }

  // If starts with leading 0 (trunk prefix used in India / UK / etc.), strip it if followed by 10 digits
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.substring(1);
  }

  // Handle Indian standard 10-digit mobile numbers (starts with 6, 7, 8, 9)
  if (digits.length === 10) {
    digits = `${defaultCountryCode}${digits}`;
  }

  // E.164 length sanity check (ITU-T recommendation: 10 to 15 digits)
  if (digits.length < 10 || digits.length > 15) {
    return {
      valid: false,
      phone: digits,
      error: `Invalid phone number length (${digits.length} digits). Expected between 10 and 15 digits.`
    };
  }

  return {
    valid: true,
    phone: digits
  };
}

/**
 * Masks a phone number for privacy-safe logs and admin view.
 * e.g. 919925862362 -> 9199****2362
 * @param {string} phone
 * @returns {string}
 */
function maskPhoneNumber(phone) {
  if (!phone) return '—';
  const clean = String(phone).replace(/\D/g, '');
  if (clean.length <= 4) return '****';
  const start = clean.slice(0, 4);
  const end = clean.slice(-4);
  return `${start}****${end}`;
}

module.exports = {
  normalizePhoneNumber,
  maskPhoneNumber
};
