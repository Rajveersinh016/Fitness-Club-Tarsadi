/**
 * J3 Fitness Studio — Persistent File Database Layer
 * Atomic JSON-backed persistence with memory cache and auto-recovery.
 */
'use strict';

const fs = require('fs').promises;
const path = require('path');

const DB_PATH = path.join(__dirname, '../../data/db.json');

// Default initial state (Clean production state — 0 members, 0 payments, etc.)
const DEFAULT_STATE = {
  members: [],
  memberships: [
    { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500 },
    { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000 },
    { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500 },
    { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000 }
  ],
  payments: [],
  inquiries: [],
  messages: [],
  reminders: [],
  audit_log: [],
  settings: {
    gymInfo: {
      name: 'J3 Fitness Studio',
      tagline: 'Train Hard. Live Strong.',
      address: 'Shop No. 309–318, Shrddha Plaza, Near V. S. Patel School, Tarsadi, Kosamba, Gujarat 394120',
      phone: '+91 99258 62362',
      email: '',
      currency: '₹'
    },
    reminderRules: {
      feeDueDays: [7, 3, 0],
      feeOverdue: true,
      expiringDays: [7, 3, 1, 0],
      expired: true,
      channels: {
        feeDue: { sms: true, email: true },
        feeOverdue: { sms: true, email: true },
        expiring: { sms: true, email: true },
        expired: { sms: true, email: true }
      }
    },
    smsConfig: { provider: 'MSG91', enabled: false, senderId: '', dltEntityId: '', dltTemplateIdFee: '', dltTemplateIdExpiry: '', hasCredentials: false },
    emailConfig: { provider: 'SMTP', enabled: false, senderEmail: '', senderName: 'J3 Fitness Studio' },
    environmentMode: 'PRODUCTION'
  }
};

async function ensureDb() {
  try {
    await fs.access(DB_PATH);
  } catch (err) {
    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    await fs.writeFile(DB_PATH, JSON.stringify(DEFAULT_STATE, null, 2), 'utf8');
  }
}

// Always reads from disk — no in-process caching.
// This prevents cross-process cache staleness (e.g. seed script writes to disk
// while the server process holds a different in-memory state).
async function readDb() {
  await ensureDb();
  try {
    const data = await fs.readFile(DB_PATH, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    console.error('[FileDB] Error reading DB:', err);
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

async function writeDb(data) {
  try {
    await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
    // Atomic write via temp file
    const tmpPath = `${DB_PATH}.${Date.now()}.tmp`;
    const jsonStr = JSON.stringify(data, null, 2);
    await fs.writeFile(tmpPath, jsonStr, 'utf8');
    await fs.rename(tmpPath, DB_PATH);
    return true;
  } catch (err) {
    console.error('[FileDB] Error writing DB:', err);
    return false;
  }
}

function generateId(prefix = 'REC') {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).substring(2, 6);
  return `${prefix}-${ts}-${rand}`.toUpperCase();
}

module.exports = {
  readDb,
  writeDb,
  generateId,
  ensureDb,
  invalidateCache: () => {}, // Safe no-op for external scripts
  DEFAULT_STATE,
  DB_PATH
};
