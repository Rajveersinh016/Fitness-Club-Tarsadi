/**
 * Fitness Club Tarsadi — Additive Schema Migration
 * ============================================================
 * Google Sheets is a header-driven database: the header row IS the schema.
 * This script compares the declared schema in `server/config/constants.js`
 * against the live header row of every worksheet and reports the difference.
 *
 * Safety rules:
 *   - DRY RUN by default. Nothing is written without `--apply`.
 *   - Additive only. Headers are appended at the end; existing columns are
 *     never reordered, renamed or removed, so existing rows keep their meaning.
 *   - Idempotent. Running it twice is a no-op.
 *
 * Usage:
 *   node scripts/migrate-schema.js            # report only
 *   node scripts/migrate-schema.js --apply    # append missing headers
 */

'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { GoogleSheetsService } = require('../server/services/database');
const { WORKSHEETS, SHEET_HEADERS } = require('../server/config/constants');

function colLetter(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const service = new GoogleSheetsService();

  if (!service.isConfigured()) {
    console.error('[migrate-schema] Google Sheets credentials are not configured.');
    console.error('Set GOOGLE_SHEETS_SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY.');
    process.exitCode = 1;
    return;
  }

  console.log(`[migrate-schema] Mode: ${apply ? 'APPLY (writes headers)' : 'DRY RUN (read only)'}`);
  console.log(`[migrate-schema] Spreadsheet: ${service.spreadsheetId.slice(0, 6)}…${service.spreadsheetId.slice(-4)}`);

  const sheets = await service.getClient();
  let totalMissing = 0;

  for (const sheetName of Object.values(WORKSHEETS)) {
    const required = SHEET_HEADERS[sheetName] || [];
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: service.spreadsheetId,
      range: `${sheetName}!A1:Z1`
    });
    const present = ((res.data.values && res.data.values[0]) || []).map(h => String(h || '').trim());
    const missing = required.filter(h => !present.includes(h));

    if (present.length === 0) {
      console.log(`  • ${sheetName}: EMPTY — header row will be created (${required.length} columns)`);
      totalMissing += required.length;
      continue;
    }
    if (missing.length === 0) {
      console.log(`  ✓ ${sheetName}: up to date (${present.length} columns)`);
      continue;
    }
    const startCol = colLetter(present.length);
    console.log(`  + ${sheetName}: append [${missing.join(', ')}] at ${startCol}1`);
    totalMissing += missing.length;
  }

  if (totalMissing === 0) {
    console.log('[migrate-schema] Schema is already up to date. Nothing to do.');
    return;
  }

  if (!apply) {
    console.log(`\n[migrate-schema] ${totalMissing} header(s) would be appended.`);
    console.log('[migrate-schema] Re-run with --apply to perform the additive migration.');
    console.log('[migrate-schema] Take a spreadsheet backup first (File → Make a copy).');
    return;
  }

  const result = await service.initializeSpreadsheet();
  console.log(`[migrate-schema] Migration applied to ${result.sheets.length} worksheet(s).`);
  console.log('[migrate-schema] Existing columns and rows were not modified.');
}

main().catch(err => {
  console.error('[migrate-schema] FAILED:', err.message);
  process.exitCode = 1;
});
