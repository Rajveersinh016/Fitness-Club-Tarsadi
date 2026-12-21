/**
 * Fitness Club Tarsadi — Database Service Factory
 * Selects GoogleSheetsService as primary database, with graceful fallback.
 */
'use strict';

const GoogleSheetsService = require('./google-sheets.service');
const LocalFileService = require('./local-file.service');

let instance = null;

function getDatabaseService() {
  if (instance) return instance;

  const isGoogleSheetsEnabled = process.env.GOOGLE_SHEETS_ENABLED !== 'false';
  const sheetsService = new GoogleSheetsService();
  const isProduction = process.env.NODE_ENV === 'production' || process.env.ENFORCE_GOOGLE_SHEETS === 'true';

  if (isGoogleSheetsEnabled && sheetsService.isConfigured()) {
    console.log('[Database] Selected Primary Engine: Google Sheets API v4');
    instance = sheetsService;
  } else if (isProduction) {
    const errorMsg = 'FATAL PRODUCTION ERROR: Google Sheets is enforced as the primary database in production, but Google Cloud credentials (GOOGLE_SHEETS_SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY) are missing or incomplete in .env. Silent fallback to local JSON is strictly disabled in production.';
    console.error(`[Database Error] ${errorMsg}`);
    throw new Error(errorMsg);
  } else {
    console.warn('[Database] Google Sheets credentials not fully configured or disabled.');
    console.warn('[Database] Using Local Fallback Storage Engine until credentials are provided in .env');
    instance = new LocalFileService();
  }

  return instance;
}

// Reset instance for testing
function resetDatabaseService() {
  instance = null;
}

module.exports = {
  getDatabaseService,
  resetDatabaseService,
  GoogleSheetsService,
  LocalFileService
};

