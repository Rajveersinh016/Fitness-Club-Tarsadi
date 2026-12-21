/**
 * Fitness Club Tarsadi — Shared Input Validation & Sanitisation
 * ============================================================
 * Explicit field allow-lists replace `{ ...req.body }`-style mass assignment.
 * Every helper is side-effect free so it can be unit tested without a database.
 */
'use strict';

const { WORKSHEETS, FEE_STATUS, MEMBER_STATUS, INQUIRY_STATUS, ROLES } = require('../config/constants');

const MAX_TEXT = 500;
const MAX_NOTES = 2000;

/** Trim + clamp a string. Non-strings are rejected (returned as ''). */
function text(value, maxLength = MAX_TEXT) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, maxLength);
    return '';
  }
  return value.trim().slice(0, maxLength);
}

/** Strict numeric coercion: returns null when the input is not a finite number. */
function numeric(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Integer coercion with bounds. */
function integer(value, min, max) {
  const n = numeric(value);
  if (n === null) return null;
  const i = Math.trunc(n);
  if (min !== undefined && i < min) return null;
  if (max !== undefined && i > max) return null;
  return i;
}

/** Accepts YYYY-MM-DD (or an ISO timestamp) and normalises to YYYY-MM-DD. */
function isoDate(value) {
  if (!value || typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(value.trim()) && value.length <= 254;
}

function isPhone(value) {
  return typeof value === 'string' && /^[0-9+ -]{7,15}$/.test(value.trim());
}

/** Picks only allow-listed keys from a request body, ignoring everything else. */
function pick(source, allowedKeys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

/**
 * Neutralises spreadsheet formula injection for user-supplied text.
 * A leading =, +, -, @, tab or carriage return is prefixed with a single quote
 * so Google Sheets and spreadsheet clients treat the cell as literal text.
 */
function sanitizeCell(value) {
  if (value === undefined || value === null) return '';
  let cell = typeof value === 'string' ? value : String(value);
  if (/^[=+\-@\t\r]/.test(cell)) {
    cell = `'${cell}`;
  }
  return cell;
}

/** RFC4180 CSV cell with formula-injection protection. */
function csvCell(value) {
  if (value === undefined || value === null) return '""';
  let cell = typeof value === 'string' ? value : String(value);
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replace(/"/g, '""')}"`;
}

const MEMBER_EDITABLE_FIELDS = [
  'name', 'phone', 'email', 'gender', 'age', 'bloodGroup', 'address',
  'emergencyContact', 'planId', 'membership', 'joinDate', 'expiryDate',
  'feeAmount', 'feeDueDate', 'notes', 'status'
];

const PAYMENT_EDITABLE_FIELDS = ['amount', 'method', 'reference', 'plan', 'notes', 'status'];

const INQUIRY_EDITABLE_FIELDS = ['name', 'phone', 'email', 'plan', 'message', 'status', 'notes'];

const PLAN_EDITABLE_FIELDS = ['name', 'durationMonths', 'price', 'feeAmount', 'features'];

const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'];
const PAYMENT_STATUSES = ['Paid', 'Pending', 'Failed', 'Refunded'];
const MEMBER_STATUSES = Object.values(MEMBER_STATUS);
const INQUIRY_STATUSES = Object.values(INQUIRY_STATUS);
const FEE_STATUSES = Object.values(FEE_STATUS);

/**
 * Builds a validated member patch.
 * Financial fields (paidAmount/pendingAmount/feeStatus/advanceCredit) are NEVER
 * accepted from the client — they are derived from the payment ledger.
 */
function memberPatch(body, { allowFeeAmount = true } = {}) {
  const raw = pick(body, MEMBER_EDITABLE_FIELDS);
  const out = {};
  const errors = [];

  if (raw.name !== undefined) {
    const name = text(raw.name, 100);
    if (name.length < 2) errors.push('Member name must be 2-100 characters.');
    else out.name = name;
  }
  if (raw.phone !== undefined) {
    const phone = text(raw.phone, 20);
    if (!isPhone(phone)) errors.push('Valid phone number is required (7-15 digits).');
    else out.phone = phone;
  }
  if (raw.email !== undefined) {
    const email = text(raw.email, 254);
    if (email && !isEmail(email)) errors.push('Invalid email address format.');
    else out.email = email;
  }
  if (raw.gender !== undefined) out.gender = text(raw.gender, 30) || 'Not specified';
  if (raw.age !== undefined) {
    const age = integer(raw.age, 5, 120);
    out.age = age === null ? '' : age;
  }
  if (raw.bloodGroup !== undefined) out.bloodGroup = text(raw.bloodGroup, 8);
  if (raw.address !== undefined) out.address = text(raw.address, MAX_TEXT);
  if (raw.emergencyContact !== undefined) out.emergencyContact = text(raw.emergencyContact, 20);
  if (raw.planId !== undefined) out.planId = text(raw.planId, 64);
  if (raw.membership !== undefined) out.membership = text(raw.membership, 100);
  if (raw.joinDate !== undefined) {
    const d = isoDate(raw.joinDate);
    if (!d) errors.push('joinDate must be a valid YYYY-MM-DD date.');
    else out.joinDate = d;
  }
  if (raw.expiryDate !== undefined) {
    const d = isoDate(raw.expiryDate);
    if (!d) errors.push('expiryDate must be a valid YYYY-MM-DD date.');
    else out.expiryDate = d;
  }
  if (raw.feeDueDate !== undefined) {
    const d = isoDate(raw.feeDueDate);
    if (!d) errors.push('feeDueDate must be a valid YYYY-MM-DD date.');
    else out.feeDueDate = d;
  }
  if (raw.feeAmount !== undefined && allowFeeAmount) {
    const fee = numeric(raw.feeAmount);
    if (fee === null || fee < 0 || fee > 1000000) errors.push('feeAmount must be between 0 and 10,00,000.');
    else out.feeAmount = fee;
  }
  if (raw.status !== undefined) {
    const status = text(raw.status, 20);
    out.status = MEMBER_STATUSES.includes(status) ? status : MEMBER_STATUS.ACTIVE;
  }
  if (raw.notes !== undefined) out.notes = text(raw.notes, MAX_NOTES);

  return { patch: out, errors };
}

/** Builds a validated payment patch (amount validated separately for ledger maths). */
function paymentPatch(body) {
  const raw = pick(body, PAYMENT_EDITABLE_FIELDS);
  const out = {};
  const errors = [];

  if (raw.amount !== undefined) {
    const amount = numeric(raw.amount);
    if (amount === null || amount <= 0 || amount > 500000) {
      errors.push('Payment amount must be a valid number between 1 and 5,00,000.');
    } else {
      out.amount = amount;
    }
  }
  if (raw.method !== undefined) {
    const method = text(raw.method, 30);
    out.method = PAYMENT_METHODS.includes(method) ? method : 'Cash';
  }
  if (raw.reference !== undefined) out.reference = text(raw.reference, 120);
  if (raw.plan !== undefined) out.plan = text(raw.plan, 100);
  if (raw.notes !== undefined) out.notes = text(raw.notes, MAX_NOTES);
  if (raw.status !== undefined) {
    const status = text(raw.status, 20);
    out.status = PAYMENT_STATUSES.includes(status) ? status : 'Paid';
  }

  return { patch: out, errors };
}

function inquiryPatch(body) {
  const raw = pick(body, INQUIRY_EDITABLE_FIELDS);
  const out = {};
  const errors = [];

  if (raw.name !== undefined) {
    const name = text(raw.name, 100);
    if (name.length < 2) errors.push('Name must be 2-100 characters.');
    else out.name = name;
  }
  if (raw.phone !== undefined) {
    const phone = text(raw.phone, 20);
    if (!isPhone(phone)) errors.push('Valid phone number is required.');
    else out.phone = phone;
  }
  if (raw.email !== undefined) {
    const email = text(raw.email, 254);
    if (email && !isEmail(email)) errors.push('Invalid email address format.');
    else out.email = email;
  }
  if (raw.plan !== undefined) out.plan = text(raw.plan, 100);
  if (raw.message !== undefined) out.message = text(raw.message, MAX_NOTES);
  if (raw.notes !== undefined) out.notes = text(raw.notes, MAX_NOTES);
  if (raw.status !== undefined) {
    const status = text(raw.status, 20);
    const match = INQUIRY_STATUSES.find(s => s.toLowerCase() === status.toLowerCase());
    out.status = match || INQUIRY_STATUS.NEW;
  }

  return { patch: out, errors };
}

function planPatch(body) {
  const raw = pick(body, PLAN_EDITABLE_FIELDS);
  const out = {};
  const errors = [];

  if (raw.name !== undefined) {
    const name = text(raw.name, 100);
    if (name.length < 2) errors.push('Plan name must be 2-100 characters.');
    else out.name = name;
  }
  if (raw.durationMonths !== undefined) {
    const months = integer(raw.durationMonths, 1, 36);
    if (months === null) errors.push('durationMonths must be an integer between 1 and 36.');
    else out.durationMonths = months;
  }
  const price = raw.price !== undefined ? raw.price : raw.feeAmount;
  if (price !== undefined) {
    const p = numeric(price);
    if (p === null || p < 0 || p > 1000000) errors.push('price must be between 0 and 10,00,000.');
    else {
      out.price = p;
      out.feeAmount = p;
    }
  }
  if (raw.features !== undefined) {
    if (Array.isArray(raw.features)) {
      out.features = raw.features.slice(0, 20).map(f => text(f, 80)).filter(Boolean);
    } else if (typeof raw.features === 'string') {
      out.features = raw.features.split(',').map(f => text(f, 80)).filter(Boolean).slice(0, 20);
    }
  }

  return { patch: out, errors };
}

module.exports = {
  text,
  numeric,
  integer,
  isoDate,
  isEmail,
  isPhone,
  pick,
  sanitizeCell,
  csvCell,
  memberPatch,
  paymentPatch,
  inquiryPatch,
  planPatch,
  WORKSHEETS,
  ROLES,
  FEE_STATUSES,
  MEMBER_STATUSES,
  INQUIRY_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  MEMBER_EDITABLE_FIELDS,
  PAYMENT_EDITABLE_FIELDS,
  INQUIRY_EDITABLE_FIELDS,
  PLAN_EDITABLE_FIELDS
};
