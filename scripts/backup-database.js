/**
 * Fitness Club Tarsadi — full database backup
 * ========================================
 * Dumps every worksheet to a timestamped JSON file under `backups/`.
 *
 * Why: Google Sheets is the only copy of the business data. Before any
 * schema change, deployment or repair, take this snapshot — it is the
 * recovery point referenced by the runbooks in README §47/§48/§51.
 *
 * The output contains member and payment data, so `backups/` is git-ignored
 * and must never be committed, published or shared.
 *
 * Usage:
 *   npm run db:backup
 *   node scripts/backup-database.js [--out <directory>]
 *
 * Exit codes: 0 = backup written, 1 = credentials missing or read failed.
 */
'use strict';

const path = require('path');
const fs = require('fs');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

function outDirectory() {
  const flag = process.argv.indexOf('--out');
  if (flag !== -1 && process.argv[flag + 1]) return path.resolve(process.argv[flag + 1]);
  return path.resolve(__dirname, '../backups');
}

async function main() {
  const db = getDatabaseService();
  const provider = typeof db.constructor === 'function' ? db.constructor.name : 'unknown';

  const directory = outDirectory();
  fs.mkdirSync(directory, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(directory, `db-${stamp}.json`);

  const payload = { takenAt: new Date().toISOString(), provider, sheets: {} };
  let totalRows = 0;

  for (const sheetName of Object.values(WORKSHEETS)) {
    // fresh:true bypasses the read cache so the snapshot is not a stale view.
    const rows = await db.getAll(sheetName, { fresh: true });
    // _rowNumber is an internal pointer; keep it out of the archive.
    payload.sheets[sheetName] = rows.map(({ _rowNumber, ...rest }) => rest);
    totalRows += rows.length;
    console.log(`  • ${sheetName}: ${rows.length} row(s)`);
  }

  fs.writeFileSync(file, JSON.stringify(payload, null, 2), { mode: 0o600 });

  console.log(`[backup] Provider: ${provider}`);
  console.log(`[backup] ${totalRows} row(s) written to ${file}`);
  console.log('[backup] This file contains personal data — it is git-ignored. Store it safely.');
}

main().catch(err => {
  console.error('[backup] FAILED:', err.message);
  process.exitCode = 1;
});
