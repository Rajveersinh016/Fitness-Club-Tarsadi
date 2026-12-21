/**
 * Fitness Club Tarsadi — Local Fallback Database Service
 * Provides identical API interface to GoogleSheetsService for offline testing,
 * local development, and unconfigured environment safety.
 */
'use strict';

const fs = require('fs').promises;
const path = require('path');
const WriteQueue = require('../../utils/write-queue');
const { WORKSHEETS, ID_PREFIXES } = require('../../config/constants');

// Priority: explicit override (tests / isolated environments) -> serverless temp
// storage -> the workspace development database.
const DB_PATH = process.env.LOCAL_DB_PATH || (process.env.VERCEL
  ? '/tmp/fitness-club-tarsadi-db.json'
  : path.join(__dirname, '../../../data/db.json'));

const DEFAULT_STATE = {
  [WORKSHEETS.MEMBERS]: [],
  [WORKSHEETS.MEMBERSHIPS]: [
    { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500, features: ['Full Gym Access', 'Cardio & Strength'] },
    { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000, features: ['Full Gym Access', 'Locker Room'] },
    { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500, features: ['Full Gym Access', 'Personal Trainer Advice'] },
    { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000, features: ['Full Gym Access', 'All Amenities'] }
  ],
  [WORKSHEETS.PAYMENTS]: [],
  [WORKSHEETS.INQUIRIES]: [],
  [WORKSHEETS.REMINDERS]: [],
  [WORKSHEETS.MESSAGES]: [],
  [WORKSHEETS.SETTINGS]: [
    { key: 'gymInfo', value: JSON.stringify({ name: 'Fitness Club Tarsadi', address: 'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120', phone: '+91 99999 00000', currency: '₹' }) },
    { key: 'reminderRules', value: JSON.stringify({ feeDueDays: [7, 3, 0], feeOverdue: true, expiringDays: [7, 3, 1, 0], expired: true }) }
  ],
  [WORKSHEETS.ADMIN_USERS]: []
};

class LocalFileService {
  constructor() {
    this.writeQueue = new WriteQueue(1);
  }

  async ensureDb() {
    try {
      await fs.access(DB_PATH);
    } catch (_) {
      await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
      await fs.writeFile(DB_PATH, JSON.stringify(DEFAULT_STATE, null, 2), 'utf8');
    }
  }

  async readDb() {
    await this.ensureDb();
    let lastErr = null;
    // A concurrent atomic replace can make a read observe a transient state, so
    // retry briefly. If the file is still unreadable we throw rather than
    // return an empty database — silently continuing would overwrite real data.
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const content = await fs.readFile(DB_PATH, 'utf8');
        const data = JSON.parse(content);
        // Migrate legacy lowercase collection names if needed
        if (data.members && !data[WORKSHEETS.MEMBERS]) data[WORKSHEETS.MEMBERS] = data.members;
        if (data.memberships && !data[WORKSHEETS.MEMBERSHIPS]) data[WORKSHEETS.MEMBERSHIPS] = data.memberships;
        if (data.payments && !data[WORKSHEETS.PAYMENTS]) data[WORKSHEETS.PAYMENTS] = data.payments;
        if (data.inquiries && !data[WORKSHEETS.INQUIRIES]) data[WORKSHEETS.INQUIRIES] = data.inquiries;
        if (data.reminders && !data[WORKSHEETS.REMINDERS]) data[WORKSHEETS.REMINDERS] = data.reminders;
        if (data.messages && !data[WORKSHEETS.MESSAGES]) data[WORKSHEETS.MESSAGES] = data.messages;
        return data;
      } catch (err) {
        lastErr = err;
        if (attempt < 5) await new Promise(r => setTimeout(r, 20 * attempt));
      }
    }
    console.error('[LocalFileDB] Read error:', lastErr && lastErr.message);
    throw new Error(`Local database is unreadable: ${lastErr && lastErr.message}`);
  }

  /**
   * Atomically replaces the JSON file: write a sibling temp file, then rename.
   * A non-atomic write let a concurrent reader observe a truncated file (and a
   * retry could then persist that partial state over real data).
   */
  async writeDb(data) {
    const jsonStr = JSON.stringify(data, null, 2);
    const dir = path.dirname(DB_PATH);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fs.writeFile(tmpPath, jsonStr, 'utf8');
      await this.renameWithRetry(tmpPath, DB_PATH);
      return true;
    } catch (err) {
      try { await fs.unlink(tmpPath); } catch (_) { /* best effort */ }
      throw err;
    }
  }

  /**
   * Windows refuses or fails a rename whose destination is open for reading by
   * another request (EPERM/EBUSY/EACCES). Readers are concurrent with writes by
   * design, so treat those codes as transient and retry with a short backoff
   * instead of failing an otherwise committed transaction.
   */
  async renameWithRetry(from, to) {
    const retryable = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);
    const attempts = 15;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await fs.rename(from, to);
        return;
      } catch (err) {
        if (attempt >= attempts || !retryable.has(err.code)) throw err;
        await new Promise(r => setTimeout(r, 10 * attempt));
      }
    }
  }

  async initializeSpreadsheet() {
    await this.ensureDb();
    return { initialized: true, mode: 'LOCAL_FALLBACK' };
  }

  async verifyConnection() {
    return { connected: true, mode: 'LOCAL_FALLBACK', file: DB_PATH };
  }

  async getAll(sheetName) {
    const db = await this.readDb();
    const items = db[sheetName] || [];
    return JSON.parse(JSON.stringify(items));
  }

  async getById(sheetName, id) {
    const all = await this.getAll(sheetName);
    return all.find(item => item.id === id || item.memberId === id || item.key === id) || null;
  }

  async findByField(sheetName, field, value) {
    const all = await this.getAll(sheetName);
    return all.filter(item => String(item[field]).toLowerCase() === String(value).toLowerCase());
  }

  async generateUniqueId(sheetName, prefixOverride = null) {
    const prefix = prefixOverride || ID_PREFIXES[sheetName] || 'REC';
    const all = await this.getAll(sheetName);

    let maxNum = 0;
    const regex = new RegExp(`^${prefix}[-_]?0*(\\d+)$`, 'i');

    for (const item of all) {
      const idVal = item.id || item.memberId || '';
      const match = String(idVal).match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }

    const nextNum = maxNum + 1;
    return `${prefix}-${String(nextNum).padStart(6, '0')}`;
  }

  async create(sheetName, data) {
    return this.writeQueue.enqueue(async () => {
      const db = await this.readDb();
      if (!db[sheetName]) db[sheetName] = [];

      // Primary key allocation happens INSIDE the write queue so two concurrent
      // creates can never compute the same "next" id. memberId is only a key
      // source for the Members sheet; elsewhere it is just a foreign key.
      const id = data.id
        || (sheetName === WORKSHEETS.MEMBERS ? data.memberId : null)
        || await this.generateUniqueId(sheetName);
      const now = new Date().toISOString();

      const newRecord = {
        ...data,
        id,
        createdAt: data.createdAt || now,
        updatedAt: now
      };

      if (sheetName === WORKSHEETS.MEMBERS && !newRecord.memberId) {
        newRecord.memberId = id;
      }

      db[sheetName].push(newRecord);
      await this.writeDb(db);
      return newRecord;
    });
  }

  async batchCreate(sheetName, items) {
    if (!items || items.length === 0) return [];
    return this.writeQueue.enqueue(async () => {
      const db = await this.readDb();
      if (!db[sheetName]) db[sheetName] = [];

      const createdItems = [];
      const now = new Date().toISOString();

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const id = item.id
          || (sheetName === WORKSHEETS.MEMBERS ? item.memberId : null)
          || await this.generateUniqueId(sheetName);
        const record = {
          ...item,
          id,
          createdAt: item.createdAt || now,
          updatedAt: now
        };
        if (sheetName === WORKSHEETS.MEMBERS && !record.memberId) record.memberId = id;
        createdItems.push(record);
        db[sheetName].push(record);
      }

      await this.writeDb(db);
      return createdItems;
    });
  }

  async update(sheetName, id, updateData) {
    return this.writeQueue.enqueue(async () => {
      const db = await this.readDb();
      if (!db[sheetName]) db[sheetName] = [];

      const idx = db[sheetName].findIndex(item => item.id === id || item.memberId === id || item.key === id);
      if (idx === -1) {
        throw new Error(`Record with ID "${id}" not found in ${sheetName}.`);
      }

      const updated = {
        ...db[sheetName][idx],
        ...updateData,
        id: db[sheetName][idx].id || id,
        updatedAt: new Date().toISOString()
      };

      db[sheetName][idx] = updated;
      await this.writeDb(db);
      return updated;
    });
  }

  async delete(sheetName, id) {
    return this.writeQueue.enqueue(async () => {
      const db = await this.readDb();
      if (!db[sheetName]) return false;

      const idx = db[sheetName].findIndex(item => item.id === id || item.memberId === id || item.key === id);
      if (idx === -1) return false;

      db[sheetName].splice(idx, 1);
      await this.writeDb(db);
      return true;
    });
  }

  async healthCheck() {
    return {
      provider: 'LOCAL_FALLBACK',
      configured: false,
      status: 'FALLBACK_MODE',
      isProductionReady: false,
      productionDatabase: 'BLOCKED',
      message: 'Production Google Sheets database verification is BLOCKED. Google Cloud Service Account credentials (GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, GOOGLE_SHEETS_SPREADSHEET_ID) must be configured in .env.'
    };
  }
}

module.exports = LocalFileService;

