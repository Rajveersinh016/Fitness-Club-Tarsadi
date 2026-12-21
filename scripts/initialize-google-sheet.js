/**
 * Fitness Club Tarsadi — Initialize Google Sheets Database Script
 * Creates the required 9 worksheets with proper headers in the configured Google Spreadsheet.
 *
 * Usage:
 *   node scripts/initialize-google-sheet.js
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { GoogleSheetsService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

async function main() {
  console.log('========================================================');
  console.log('FITNESS CLUB TARSADI — GOOGLE SHEETS DATABASE INITIALIZATION');
  console.log('========================================================');

  const sheetsService = new GoogleSheetsService();

  if (!sheetsService.isConfigured()) {
    console.error('❌ ERROR: Google Sheets credentials are not configured in .env!');
    console.error('Please configure:');
    console.error('  GOOGLE_SHEETS_SPREADSHEET_ID');
    console.error('  GOOGLE_SERVICE_ACCOUNT_EMAIL');
    console.error('  GOOGLE_PRIVATE_KEY (or GOOGLE_SERVICE_ACCOUNT_KEY_PATH)');
    process.exit(1);
  }

  console.log(`Target Spreadsheet ID: ${sheetsService.spreadsheetId}`);
  console.log(`Connecting via: ${sheetsService.serviceAccountEmail || sheetsService.keyFilePath}...`);

  try {
    const conn = await sheetsService.verifyConnection();
    if (!conn.connected) {
      console.error('❌ Connection verification failed:', conn.error);
      process.exit(1);
    }

    console.log(`✅ Connected successfully to: "${conn.title}"`);
    console.log(`Existing sheets: ${conn.sheets.join(', ')}`);
    console.log('\nInitializing required worksheets:');
    Object.values(WORKSHEETS).forEach(name => console.log(`  - ${name}`));

    const result = await sheetsService.initializeSpreadsheet();
    console.log('\n✅ All worksheets and headers successfully initialized!');
    console.log(result);
  } catch (err) {
    console.error('❌ Initialization failed:', err.message);
    process.exit(1);
  }
}

main();

