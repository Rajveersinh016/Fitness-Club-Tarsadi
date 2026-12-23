/**
 * Fitness Club Tarsadi — Google Sheets Database Service
 * Implements Google Sheets API v4 as the primary database.
 * Features: Service account auth, batching, exponential backoff, write queue,
 * monotonic zero-padded IDs, and structured logging.
 */
'use strict';

let _sheetsV4 = null;
let _JWT = null;
function getSheetsSDK() {
  if (!_sheetsV4) {
    // Load only sheets/v4 + google-auth-library instead of the full googleapis
    // monolith (~70 MB, ~12s cold-start require) for fast serverless cold starts.
    _sheetsV4 = require('googleapis/build/src/apis/sheets/v4').sheets_v4;
    _JWT = require('google-auth-library').JWT;
  }
  return { Sheets: _sheetsV4.Sheets, JWT: _JWT };
}

function cloneValue(val) {
  return typeof structuredClone === 'function'
    ? structuredClone(val)
    : JSON.parse(JSON.stringify(val));
}

function parseSheetRows(sheetName, rows) {
  const headers = SHEET_HEADERS[sheetName] || [];
  return rows.map((row, index) => {
    const item = { _rowNumber: index + 2 };
    headers.forEach((key, colIdx) => {
      let val = row[colIdx] !== undefined ? row[colIdx] : '';
      if (typeof val === 'string' && val.startsWith("'") && (val.startsWith("'+") || val.startsWith("'=") || /^\'\d{4}-\d{2}-\d{2}/.test(val))) {
        val = val.slice(1);
      }
      if (['joinDate', 'expiryDate', 'feeDueDate', 'date'].includes(key) && val !== '') {
        const numVal = Number(val);
        if (!isNaN(numVal) && numVal > 30000 && numVal < 60000) {
          const dateObj = new Date((numVal - 25569) * 86400 * 1000);
          val = dateObj.toISOString().split('T')[0];
        }
      }
      if (typeof val === 'string' && ((val.startsWith('{') && val.endsWith('}')) || (val.startsWith('[') && val.endsWith(']')))) {
        try { val = JSON.parse(val); } catch (_) {}
      }
      if (['amount', 'paidAmount', 'pendingAmount', 'feeAmount', 'price', 'age', 'durationMonths'].includes(key)) {
        if (val !== '' && !isNaN(val)) val = Number(val);
      }
      item[key] = val;
    });
    return item;
  }).filter(item => Boolean(item.id || item.key));
}
const path = require('path');
const fs = require('fs');
const WriteQueue = require('../../utils/write-queue');
const { WORKSHEETS, SHEET_HEADERS, ID_PREFIXES } = require('../../config/constants');

/**
 * Serialises a value for a Google Sheets cell.
 *
 * Two independent protections are applied to STRING values only (numbers are
 * written natively so arithmetic and currency formats keep working):
 *   1. Formula injection — a leading =, +, -, @, TAB or CR is escaped with a
 *      leading apostrophe so the cell is stored as literal text.
 *   2. Date literals — YYYY-MM-DD strings are prefixed so Sheets does not
 *      silently convert them into numeric date serials.
 */
function formatCellForSheet(val) {
  if (val === undefined || val === null) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  // Store YYYY-MM-DD dates as text literal so Google Sheets does not reformat to numeric serial
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/** Column letter for a 1-based column count (1 → A, 26 → Z, 27 → AA). */
function columnLetter(count) {
  let n = Math.max(1, Number(count) || 1);
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

class GoogleSheetsService {
  constructor(config = {}) {
    let rawId = config.spreadsheetId || process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '';
    if (rawId.includes('/d/')) {
      const match = rawId.match(/\/d\/([a-zA-Z0-9-_]+)/);
      this.spreadsheetId = match ? match[1] : rawId.trim();
    } else {
      this.spreadsheetId = rawId.trim();
    }

    this.serviceAccountEmail = config.serviceAccountEmail || process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    this.privateKey = config.privateKey || process.env.GOOGLE_PRIVATE_KEY;

    let keyPath = config.keyFilePath || process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH;
    if (!keyPath && this.privateKey && (this.privateKey.endsWith('.json') || fs.existsSync(this.privateKey))) {
      keyPath = this.privateKey;
    }
    const defaultLocalKey = path.resolve(__dirname, '../../config/google-service-account.json');
    if (!keyPath && fs.existsSync(defaultLocalKey)) {
      keyPath = defaultLocalKey;
    }
    this.keyFilePath = keyPath;

    this.sheets = null;
    this.auth = null;
    this.writeQueue = new WriteQueue(1); // Serialize writes to avoid conflicts
    this._cache = {};
    this._cacheExpiry = {};
    this._inflightGetAll = new Map();
    this._inflightBatch = null;
    const defaultTtl = process.env.VERCEL ? 15000 : 60000;
    this.CACHE_TTL_MS = process.env.SHEETS_CACHE_TTL_MS !== undefined
      ? parseInt(process.env.SHEETS_CACHE_TTL_MS, 10)
      : defaultTtl;
  }

  isConfigured() {
    const hasSpreadsheet = Boolean(this.spreadsheetId && this.spreadsheetId.length > 5);
    const hasKeyFile = Boolean(this.keyFilePath && fs.existsSync(this.keyFilePath));
    const hasCredentials = Boolean(this.serviceAccountEmail && this.privateKey && !this.privateKey.endsWith('.json'));
    return hasSpreadsheet && (hasKeyFile || hasCredentials);
  }

  async getClient() {
    if (this.sheets) return this.sheets;
    if (!this.isConfigured()) {
      throw new Error('Google Sheets database credentials are not configured in environment variables.');
    }

    const { Sheets, JWT } = getSheetsSDK();
    let email = (this.serviceAccountEmail || '').trim();
    let key = '';

    if (this.keyFilePath && fs.existsSync(this.keyFilePath)) {
      const account = JSON.parse(fs.readFileSync(path.resolve(this.keyFilePath), 'utf8'));
      email = account.client_email || email;
      key = account.private_key || '';
    } else {
      key = (this.privateKey || '').trim().replace(/^["']|["']$/g, '');
      if (key.includes('\\n')) {
        key = key.replace(/\\n/g, '\n');
      }
    }

    this.auth = new JWT({
      email,
      key,
      scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });
    this.sheets = new Sheets({ auth: this.auth });
    return this.sheets;
  }

  /**
   * Exponential backoff retry handler for Google Sheets API
   */
  async withRetry(operation, maxRetries = 4, delayMs = 500) {
    let lastError;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        return await operation();
      } catch (err) {
        lastError = err;
        const status = err.status || err.code || (err.response && err.response.status);
        const isRateLimit = status === 429 || (err.message && err.message.includes('Quota exceeded'));
        const isTransient = status >= 500 || status === 408 || err.code === 'ECONNRESET';

        if ((isRateLimit || isTransient) && attempt < maxRetries - 1) {
          const waitTime = delayMs * Math.pow(2, attempt) + Math.random() * 200;
          console.warn(`[GoogleSheets Retry] Attempt ${attempt + 1} failed with ${status}. Retrying in ${Math.round(waitTime)}ms...`);
          await new Promise(r => setTimeout(r, waitTime));
        } else {
          throw err;
        }
      }
    }
    throw lastError;
  }

  clearCache(sheetName) {
    if (sheetName) {
      delete this._cache[sheetName];
      delete this._cacheExpiry[sheetName];
    } else {
      this._cache = {};
      this._cacheExpiry = {};
    }
  }

  /**
   * Verifies connection to Google Sheets
   */
  async verifyConnection() {
    if (!this.isConfigured()) {
      return { connected: false, message: 'Google Sheets credentials not configured.' };
    }
    try {
      const sheets = await this.getClient();
      const meta = await this.withRetry(() => sheets.spreadsheets.get({
        spreadsheetId: this.spreadsheetId
      }));
      return {
        connected: true,
        title: meta.data.properties.title,
        sheetCount: meta.data.sheets.length,
        sheets: meta.data.sheets.map(s => s.properties.title)
      };
    } catch (err) {
      return { connected: false, error: err.message };
    }
  }

  /**
   * Initializes all required worksheets with standardized headers
   */
  async initializeSpreadsheet() {
    const sheets = await this.getClient();
    const meta = await this.withRetry(() => sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId
    }));

    const existingSheets = meta.data.sheets.map(s => s.properties.title);
    const requiredSheets = Object.values(WORKSHEETS);
    const sheetsToCreate = requiredSheets.filter(name => !existingSheets.includes(name));

    if (sheetsToCreate.length > 0) {
      const requests = sheetsToCreate.map(title => ({
        addSheet: { properties: { title } }
      }));
      await this.withRetry(() => sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests }
      }));
      console.log(`[GoogleSheets Init] Created missing worksheets: ${sheetsToCreate.join(', ')}`);
    }

    // Ensure header rows exist for each worksheet
    for (const sheetName of requiredSheets) {
      const headers = SHEET_HEADERS[sheetName];
      if (!headers) continue;

      const headerRes = await this.withRetry(() => sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A1:Z1`
      }));

      const existingHeaders = (headerRes.data.values && headerRes.data.values[0]) || [];
      if (existingHeaders.length === 0) {
        await this.withRetry(() => sheets.spreadsheets.values.update({
          spreadsheetId: this.spreadsheetId,
          range: `${sheetName}!A1`,
          valueInputOption: 'RAW',
          requestBody: { values: [headers] }
        }));
        console.log(`[GoogleSheets Init] Added header row to ${sheetName}`);
      } else {
        // Additive, idempotent schema evolution: append only the headers that are
        // genuinely missing, at the end, so existing columns never move.
        const present = existingHeaders.map(h => String(h || '').trim());
        const missing = headers.filter(h => !present.includes(h));
        if (missing.length > 0) {
          const startCol = columnLetter(present.length + 1);
          await this.withRetry(() => sheets.spreadsheets.values.update({
            spreadsheetId: this.spreadsheetId,
            range: `${sheetName}!${startCol}1`,
            valueInputOption: 'RAW',
            requestBody: { values: [missing] }
          }));
          console.log(`[GoogleSheets Init] Appended column(s) ${missing.join(', ')} to ${sheetName}`);
        }
      }
    }

    this.clearCache();
    return { initialized: true, sheets: requiredSheets };
  }

  /**
   * Fetch all records from a worksheet
   */
  async getAll(sheetName, options = {}) {
    const now = Date.now();
    const fresh = Boolean(options && options.fresh);
    if (!fresh && this._cache[sheetName] && this._cacheExpiry[sheetName] > now) {
      return cloneValue(this._cache[sheetName]);
    }

    if (!fresh && this._inflightGetAll.has(sheetName)) {
      const shared = await this._inflightGetAll.get(sheetName);
      return cloneValue(shared);
    }

    const fetchPromise = (async () => {
      const sheets = await this.getClient();
      const headers = SHEET_HEADERS[sheetName];
      if (!headers) throw new Error(`Unknown worksheet: ${sheetName}`);

      const res = await this.withRetry(() => sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A2:Z`
      }));

      const items = parseSheetRows(sheetName, res.data.values || []);
      this._cache[sheetName] = items;
      this._cacheExpiry[sheetName] = Date.now() + this.CACHE_TTL_MS;
      return items;
    })();

    if (!fresh) {
      this._inflightGetAll.set(sheetName, fetchPromise);
    }
    try {
      const items = await fetchPromise;
      return cloneValue(items);
    } finally {
      if (!fresh) {
        this._inflightGetAll.delete(sheetName);
      }
    }
  }

  /**
   * Batch fetch multiple worksheets in a single roundtrip
   */
  async batchGetAll(sheetNames) {
    const now = Date.now();
    const uncached = sheetNames.filter(name => !this._cache[name] || this._cacheExpiry[name] <= now);

    if (uncached.length === 0) {
      const res = {};
      for (const name of sheetNames) {
        res[name] = cloneValue(this._cache[name] || []);
      }
      return res;
    }

    if (this._inflightBatch) {
      await this._inflightBatch;
      const stillUncached = sheetNames.filter(name => !this._cache[name] || this._cacheExpiry[name] <= Date.now());
      if (stillUncached.length === 0) {
        const res = {};
        for (const name of sheetNames) {
          res[name] = cloneValue(this._cache[name] || []);
        }
        return res;
      }
    }

    const batchPromise = (async () => {
      const sheets = await this.getClient();
      const ranges = uncached.map(name => `${name}!A2:Z`);

      const res = await this.withRetry(() => sheets.spreadsheets.values.batchGet({
        spreadsheetId: this.spreadsheetId,
        ranges
      }));

      const valueRanges = res.data.valueRanges || [];
      const fetchedAt = Date.now();
      uncached.forEach((name, i) => {
        const vr = valueRanges[i];
        const items = parseSheetRows(name, (vr && vr.values) || []);
        this._cache[name] = items;
        this._cacheExpiry[name] = fetchedAt + this.CACHE_TTL_MS;
      });
    })();

    this._inflightBatch = batchPromise;
    try {
      await batchPromise;
    } finally {
      if (this._inflightBatch === batchPromise) {
        this._inflightBatch = null;
      }
    }

    const result = {};
    for (const name of sheetNames) {
      result[name] = cloneValue(this._cache[name] || []);
    }
    return result;
  }

  /**
   * Fetch single record by ID
   */
  async getById(sheetName, id, options = {}) {
    if (!id) return null;
    const all = await this.getAll(sheetName, options);
    return all.find(item => item.id === id || item.memberId === id || item.key === id) || null;
  }

  /**
   * Filter records by field value
   * Pass { fresh: true } on money paths so a cached snapshot cannot hide a
   * receipt that another instance has just appended.
   */
  async findByField(sheetName, field, value, options = {}) {
    const all = await this.getAll(sheetName, options);
    return all.filter(item => String(item[field]).toLowerCase() === String(value).toLowerCase());
  }

  /**
   * Generate next zero-padded monotonic unique ID (e.g. GYM-000001)
   */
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

  /**
   * Create a single record
   */
  async create(sheetName, data) {
    const record = await this.writeQueue.enqueue(async () => {
      const sheets = await this.getClient();
      const headers = SHEET_HEADERS[sheetName];
      if (!headers) throw new Error(`Unknown worksheet: ${sheetName}`);

      // Primary key allocation happens INSIDE the write queue so two requests on
      // this instance can never compute the same "next" id. memberId is only a
      // key source for the Members sheet; elsewhere it is just a foreign key.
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

      // Format row matching header ordering
      const rowValues = headers.map(key => formatCellForSheet(newRecord[key]));

      await this.withRetry(() => sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A1`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [rowValues] }
      }));

      this.clearCache(sheetName);
      return newRecord;
    });

    // Collision repair runs OUTSIDE the write queue (the queue is not re-entrant).
    await this.repairIdCollision(sheetName, record);
    return record;
  }

  /**
   * Detects a duplicate primary key produced when two cold instances computed
   * the same "next" id before either append landed. Google Sheets offers no
   * lock, so the loser is re-keyed instead of silently corrupting the table.
   * Best effort: never throws into the caller, always logs for manual review.
   */
  async repairIdCollision(sheetName, record) {
    try {
      const headers = SHEET_HEADERS[sheetName];
      const id = record && (record.id || record.memberId);
      if (!headers || !id) return;

      const rows = await this.getAll(sheetName, { fresh: true });
      const sameId = rows.filter(r => r.id === id || r.memberId === id);
      if (sameId.length < 2) return;

      // Appends land at the end of the sheet, so the last matching row is ours.
      const mine = sameId[sameId.length - 1];
      const repairedId = await this.generateUniqueId(sheetName);
      const merged = { ...mine, id: repairedId, updatedAt: new Date().toISOString() };
      if (sheetName === WORKSHEETS.MEMBERS) merged.memberId = repairedId;
      delete merged._rowNumber;

      await this.writeQueue.enqueue(async () => {
        const sheets = await this.getClient();
        const endCol = columnLetter(headers.length);
        await this.withRetry(() => sheets.spreadsheets.values.update({
          spreadsheetId: this.spreadsheetId,
          range: `${sheetName}!A${mine._rowNumber}:${endCol}${mine._rowNumber}`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: [headers.map(key => formatCellForSheet(merged[key]))] }
        }));
        this.clearCache(sheetName);
      });

      console.error(`[GoogleSheets] DUPLICATE ID ${id} in ${sheetName}: row ${mine._rowNumber} re-keyed to ${repairedId}. Two records were created concurrently — verify them manually.`);
      record.id = repairedId;
      if (sheetName === WORKSHEETS.MEMBERS) record.memberId = repairedId;
    } catch (err) {
      console.warn(`[GoogleSheets] ID collision repair failed for ${sheetName}: ${err.message}`);
    }
  }

  /**
   * Batch create multiple records
   */
  async batchCreate(sheetName, items) {
    if (!items || items.length === 0) return [];
    return this.writeQueue.enqueue(async () => {
      const sheets = await this.getClient();
      const headers = SHEET_HEADERS[sheetName];
      const now = new Date().toISOString();

      const createdItems = [];
      const rows = [];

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
        rows.push(headers.map(key => formatCellForSheet(record[key])));
      }

      await this.withRetry(() => sheets.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A1`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: rows }
      }));

      this.clearCache(sheetName);
      return createdItems;
    });
  }

  /**
   * Update an existing record by ID
   */
  async update(sheetName, id, updateData) {
    return this.writeQueue.enqueue(async () => {
      const sheets = await this.getClient();
      const headers = SHEET_HEADERS[sheetName];
      // Fresh read: a cached row map can be stale when another instance appended
      // rows, and a stale row number would overwrite the wrong record.
      const all = await this.getAll(sheetName, { fresh: true });

      const existingIndex = all.findIndex(item => item.id === id || item.memberId === id || item.key === id);
      if (existingIndex === -1) {
        throw new Error(`Record with ID "${id}" not found in ${sheetName}.`);
      }
      const existing = all[existingIndex];
      const rowNumber = existing._rowNumber;
      const now = new Date().toISOString();

      const updatedRecord = {
        ...existing,
        ...updateData,
        id: existing.id || id,
        updatedAt: now
      };
      delete updatedRecord._rowNumber;

      const rowValues = headers.map(key => formatCellForSheet(updatedRecord[key]));

      const endCol = columnLetter(headers.length);
      await this.withRetry(() => sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A${rowNumber}:${endCol}${rowNumber}`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [rowValues] }
      }));

      this.clearCache(sheetName);
      return updatedRecord;
    });
  }

  /**
   * Delete a record by ID (clears row or removes it)
   */
  async delete(sheetName, id) {
    return this.writeQueue.enqueue(async () => {
      const sheets = await this.getClient();
      const headers = SHEET_HEADERS[sheetName];
      const all = await this.getAll(sheetName, { fresh: true });

      const existingIndex = all.findIndex(item => item.id === id || item.memberId === id || item.key === id);
      if (existingIndex === -1) return false;

      const rowNumber = all[existingIndex]._rowNumber;
      const endCol = columnLetter(headers.length);

      // Overwrite row with blanks to safely clear without breaking surrounding indices
      const blankRow = headers.map(() => '');
      await this.withRetry(() => sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${sheetName}!A${rowNumber}:${endCol}${rowNumber}`,
        valueInputOption: 'RAW',
        requestBody: { values: [blankRow] }
      }));

      this.clearCache(sheetName);
      return true;
    });
  }

  /**
   * Health check for system diagnostics
   */
  async healthCheck() {
    if (!this.isConfigured()) {
      return {
        provider: 'GOOGLE_SHEETS',
        configured: false,
        status: 'CREDENTIALS_REQUIRED',
        message: 'Google Sheets credentials are not configured in environment.'
      };
    }
    const status = await this.verifyConnection();
    return {
      provider: 'GOOGLE_SHEETS',
      configured: true,
      status: status.connected ? 'HEALTHY' : 'UNREACHABLE',
      isProductionReady: Boolean(status.connected),
      ...status
    };
  }
}

module.exports = GoogleSheetsService;

