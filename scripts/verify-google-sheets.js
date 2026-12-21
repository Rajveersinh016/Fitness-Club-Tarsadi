/**
 * Fitness Club Tarsadi — Google Sheets Database Diagnostics & Live Verification
 * =========================================================================
 * Tests real Google Sheets API connection, service account authorization,
 * spreadsheet access permissions, worksheet presence, and CRUD operations.
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { GoogleSheetsService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

async function verifyGoogleSheets() {
  console.log('\n================================================================');
  console.log('   FITNESS CLUB TARSADI — GOOGLE SHEETS LIVE VERIFICATION AUDIT   ');
  console.log('================================================================\n');

  const sheetsService = new GoogleSheetsService();
  const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  const serviceEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY;

  console.log('── Step 1: Inspecting Configuration in .env ──');
  console.log(`  SPREADSHEET_ID:       ${spreadsheetId ? (spreadsheetId.slice(0, 10) + '...' + spreadsheetId.slice(-6)) : '❌ NOT CONFIGURED'}`);
  console.log(`  SERVICE_ACCOUNT_EMAIL: ${serviceEmail ? serviceEmail : '❌ NOT CONFIGURED'}`);
  console.log(`  SERVICE_ACCOUNT_AUTH:  ${sheetsService.keyFilePath ? '✅ KEY FILE (' + sheetsService.keyFilePath + ')' : (privateKey ? '✅ PRIVATE KEY' : '❌ NOT CONFIGURED')}`);

  if (!sheetsService.isConfigured()) {
    console.log('\n----------------------------------------------------------------');
    console.log('🔴 VERIFICATION RESULT: BLOCKED (Missing Google Credentials)');
    console.log('----------------------------------------------------------------');
    console.log('Google Cloud service account credentials are not populated in .env.');
    console.log('Production Google Sheets API verification cannot proceed until:');
    console.log('  1. GOOGLE_SHEETS_SPREADSHEET_ID is set in .env');
    console.log('  2. GOOGLE_SERVICE_ACCOUNT_EMAIL is set in .env');
    console.log('  3. GOOGLE_PRIVATE_KEY is set in .env');
    console.log('  4. The Google Spreadsheet is shared with the service account as Editor.');
    console.log('\nThe application is currently operating in LOCAL_FALLBACK mode (data/db.json).');
    console.log('Local fallback is strictly guarded and is marked NOT PRODUCTION READY.');
    console.log('----------------------------------------------------------------\n');
    return {
      status: 'BLOCKED',
      reason: 'MISSING_CREDENTIALS',
      configured: false
    };
  }

  console.log('\n── Step 2: Authenticating with Google Cloud OAuth2 ──');
  try {
    const client = await sheetsService.getClient();
    console.log('  ✅ Service account authentication token generated successfully.');

    console.log('\n── Step 3: Verifying Spreadsheet Access & Permissions ──');
    const meta = await client.spreadsheets.get({ spreadsheetId: sheetsService.spreadsheetId });
    console.log(`  ✅ Successfully accessed spreadsheet: "${meta.data.properties.title}"`);

    console.log('\n── Step 4: Verifying Required Worksheets ──');
    const existingSheets = (meta.data.sheets || []).map(s => s.properties.title);
    const requiredSheets = Object.values(WORKSHEETS);
    let allPresent = true;

    for (const sheet of requiredSheets) {
      if (existingSheets.includes(sheet)) {
        console.log(`  ✅ Worksheet "${sheet}" present.`);
      } else {
        console.log(`  ❌ Worksheet "${sheet}" MISSING.`);
        allPresent = false;
      }
    }

    if (!allPresent) {
      console.log('\n⚠️ Some worksheets are missing. Run: node scripts/initialize-google-sheet.js to create them.');
      return { status: 'PARTIAL', reason: 'MISSING_WORKSHEETS', existingSheets };
    }

    console.log('\n── Step 5: Testing Live CRUD Write & Rollback ──');
    const testKey = 'test_diag_' + Date.now();
    await sheetsService.create(WORKSHEETS.SETTINGS, {
      key: testKey,
      value: 'PASSED',
      updatedAt: new Date().toISOString()
    });
    console.log('  ✅ Live row insertion succeeded.');

    const readBack = await sheetsService.getById(WORKSHEETS.SETTINGS, testKey);
    if (!readBack || readBack.value !== 'PASSED') {
      throw new Error('Read-back verification failed for newly created test row.');
    }
    console.log('  ✅ Live row retrieval succeeded.');

    await sheetsService.delete(WORKSHEETS.SETTINGS, testKey);
    console.log('  ✅ Live test row deletion succeeded.');

    console.log('\n================================================================');
    console.log('🟢 VERIFICATION RESULT: PASS (Google Sheets Database Ready)');
    console.log('================================================================\n');

    return { status: 'PASS', configured: true, title: meta.data.properties.title };
  } catch (err) {
    console.error('\n❌ Google Sheets API Connection Failed:', err.message);
    if (err.message && err.message.includes('The caller does not have permission')) {
      console.error('👉 ACTION REQUIRED: Share your Google Sheet with: ' + serviceEmail + ' as "Editor".');
    }
    return { status: 'FAIL', error: err.message };
  }
}

if (require.main === module) {
  verifyGoogleSheets().then(res => {
    process.exit(res.status === 'PASS' ? 0 : (res.status === 'BLOCKED' ? 2 : 1));
  });
}

module.exports = verifyGoogleSheets;
