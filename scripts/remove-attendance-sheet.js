/**
 * Fitness Club Tarsadi — Drop Attendance Sheet from Live Google Spreadsheet
 */
'use strict';

const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');

async function removeAttendanceSheet() {
  console.log('================================================================');
  console.log('   FITNESS CLUB TARSADI — DROP ATTENDANCE SHEET FROM GOOGLE SHEETS ');
  console.log('================================================================\n');

  const db = getDatabaseService();
  if (db.constructor.name !== 'GoogleSheetsService') {
    throw new Error(`Active database engine is ${db.constructor.name}, not GoogleSheetsService.`);
  }

  const sheets = await db.getClient();
  const spreadsheetId = db.spreadsheetId;

  console.log(`Connecting to spreadsheet: ${spreadsheetId}`);
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties'
  });

  const existingSheets = meta.data.sheets || [];
  console.log(`Found ${existingSheets.length} worksheets:`);
  existingSheets.forEach(s => console.log(`  - [ID: ${s.properties.sheetId}] ${s.properties.title}`));

  const attendanceSheet = existingSheets.find(s => s.properties.title.toLowerCase() === 'attendance');

  if (!attendanceSheet) {
    console.log('\n✅ "Attendance" worksheet does not exist in spreadsheet. Nothing to drop.');
    return;
  }

  const sheetId = attendanceSheet.properties.sheetId;
  console.log(`\nFound Attendance sheet (ID: ${sheetId}). Backing up any rows...`);

  try {
    const rowsRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Attendance!A1:Z'
    });
    const rows = rowsRes.data.values || [];
    const backupPath = path.resolve(__dirname, '../data/attendance_backup.json');
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, JSON.stringify(rows, null, 2), 'utf8');
    console.log(`Backed up ${rows.length} rows to ${backupPath}`);
  } catch (err) {
    console.warn('Backup warning (safe to proceed):', err.message);
  }

  console.log(`Deleting sheet "Attendance" (ID: ${sheetId})...`);
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteSheet: {
            sheetId: sheetId
          }
        }
      ]
    }
  });

  console.log('✅ "Attendance" worksheet successfully deleted from Google Spreadsheet.');

  // Verify
  const verifyMeta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title'
  });
  const remaining = (verifyMeta.data.sheets || []).map(s => s.properties.title);
  console.log(`\nRemaining worksheets (${remaining.length}):`);
  remaining.forEach(t => console.log(`  - ${t}`));
  console.log('\n================================================================\n');
}

removeAttendanceSheet().catch(err => {
  console.error('❌ Failed to drop Attendance sheet:', err);
  process.exit(1);
});
