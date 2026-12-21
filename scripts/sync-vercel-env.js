/**
 * Fitness Club Tarsadi — Vercel Environment Variable Sync
 * =====================================================
 * Pushes the production credentials from the local .env file (and the local
 * Google service-account JSON) into a linked Vercel project so the serverless
 * API can reach Google Sheets.
 *
 * Without these variables the API answers 500/503 on Vercel, because
 * server/services/database/index.js refuses to fall back to the local JSON
 * file when NODE_ENV=production.
 *
 * Usage:
 *   node scripts/sync-vercel-env.js [production|preview|development]
 */

'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const SERVICE_ACCOUNT_FILE = path.join(ROOT, 'server/config/google-service-account.json');
const TARGET_ENVS = (process.argv[2] || 'production').split(',').map(s => s.trim()).filter(Boolean);

function parseEnvFile(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function runVercel(args, input) {
  const result = spawnSync('vercel', args, {
    cwd: ROOT,
    input,
    encoding: 'utf8',
    shell: true
  });
  return {
    ok: result.status === 0,
    output: `${result.stdout || ''}${result.stderr || ''}`.trim()
  };
}

function buildVariables() {
  const env = parseEnvFile(ENV_FILE);
  const vars = [];

  // --- Google Sheets database (required) ---
  vars.push(['GOOGLE_SHEETS_ENABLED', 'true']);
  vars.push(['GOOGLE_SHEETS_SPREADSHEET_ID', env.GOOGLE_SHEETS_SPREADSHEET_ID]);
  vars.push(['GOOGLE_SERVICE_ACCOUNT_EMAIL', env.GOOGLE_SERVICE_ACCOUNT_EMAIL]);

  // The private key must survive as a single-line value with escaped newlines;
  // google-sheets.service.js converts "\\n" back to real newlines at runtime.
  let privateKey = env.GOOGLE_PRIVATE_KEY || '';
  if (!privateKey && fs.existsSync(SERVICE_ACCOUNT_FILE)) {
    const account = JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_FILE, 'utf8'));
    privateKey = account.private_key || '';
    if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL && account.client_email) {
      vars[2] = ['GOOGLE_SERVICE_ACCOUNT_EMAIL', account.client_email];
    }
  }
  if (privateKey) {
    vars.push(['GOOGLE_PRIVATE_KEY', privateKey.replace(/\r?\n/g, '\\n')]);
  }

  // --- Session signing key ---
  vars.push(['SESSION_SECRET', env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')]);

  // --- CORS allow-list ---
  const envOrigins = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(o => o && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o));
  const origins = [...new Set(['https://fitness-club-tarsadi.vercel.app', ...envOrigins])];
  vars.push(['ALLOWED_ORIGINS', origins.join(',')]);

  // --- Email, SMS & cache settings ---
  vars.push(['COMMUNICATION_TEST_MODE', env.COMMUNICATION_TEST_MODE || 'email_only']);

  const optionalVars = [
    'SHEETS_CACHE_TTL_MS',
    'EMAIL_PROVIDER',
    'GMAIL_SMTP_USER',
    'GMAIL_SMTP_APP_PASSWORD',
    'GMAIL_SMTP_HOST',
    'GMAIL_SMTP_PORT',
    'GMAIL_SMTP_SECURE',
    'EMAIL_FROM_NAME',
    'EMAIL_REPLY_TO',
    'RESEND_API_KEY',
    'RESEND_FROM_EMAIL',
    'RESEND_FROM_NAME',
    'RESEND_REPLY_TO',
    'MSG91_AUTH_KEY',
    'MSG91_SENDER_ID',
    'MSG91_TEMPLATE_ID'
  ];
  for (const key of optionalVars) {
    if (env[key]) vars.push([key, env[key]]);
  }

  return vars.filter(([, value]) => value !== undefined && value !== null && String(value).length > 0);
}

function main() {
  const vercelDir = path.join(ROOT, '.vercel');
  const isLinked = fs.existsSync(path.join(vercelDir, 'project.json')) || fs.existsSync(path.join(vercelDir, 'repo.json'));
  if (!isLinked) {
    console.error('❌ Project is not linked. Run: npx vercel link --yes --project fitness-club-tarsadi');
    process.exit(1);
  }

  const vars = buildVariables();
  const required = ['GOOGLE_SHEETS_SPREADSHEET_ID', 'GOOGLE_SERVICE_ACCOUNT_EMAIL', 'GOOGLE_PRIVATE_KEY'];
  const missing = required.filter(key => !vars.some(([k, v]) => k === key && v));
  if (missing.length) {
    console.error(`❌ Missing required local credentials: ${missing.join(', ')}`);
    process.exit(1);
  }

  console.log(`Syncing ${vars.length} variables to: ${TARGET_ENVS.join(', ')}`);

  let failures = 0;
  for (const targetEnv of TARGET_ENVS) {
    for (const [key, value] of vars) {
      const result = runVercel(['env', 'add', key, targetEnv, '--force', '--yes'], value);
      if (result.ok) {
        console.log(`  ✅ ${key} → ${targetEnv} (${String(value).length} chars)`);
      } else {
        failures += 1;
        console.error(`  ❌ ${key} → ${targetEnv}: ${result.output.split('\n').slice(-1)[0]}`);
      }
    }
  }

  if (failures) {
    console.error(`\n❌ ${failures} variable(s) failed to sync.`);
    process.exit(1);
  }
  console.log('\n✅ All environment variables synced. Redeploy for them to take effect.');
}

main();
