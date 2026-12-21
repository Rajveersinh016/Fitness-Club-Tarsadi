/**
 * Fitness Club Tarsadi — tracked-credential gate (CI + pre-deploy)
 * =============================================================
 * Fails if Git tracks a file that could carry a real secret.
 *
 * Why this exists: `.vercelignore` and the static allow-list stop these files
 * from being *published*, but they do nothing about the repository history.
 * A committed service-account key is a permanent leak, so it is checked here,
 * in CI, and locally before a deploy.
 *
 * Allow-listed on purpose: `*.example` templates (a template holds variable
 * names only, never values) and this script's own documentation.
 *
 * Usage:
 *   node scripts/check-tracked-credentials.js
 * Exit codes: 0 = clean, 1 = a forbidden path is tracked, 2 = git unavailable.
 */
'use strict';

const { execFileSync } = require('child_process');

// A path is forbidden if any of these match. Kept deliberately narrow so the
// gate cannot produce false positives that people learn to ignore.
const FORBIDDEN = [
  { name: 'dotenv file', test: (p) => /(^|\/)\.env($|\.)/.test(p) },
  { name: 'service-account key', test: (p) => /service-account/i.test(p) },
  { name: 'service-account key', test: (p) => /google-service-account/i.test(p) },
  { name: 'private key', test: (p) => /\.(pem|p12|pfx|key)$/i.test(p) },
  { name: 'ssh private key', test: (p) => /(^|\/)id_(rsa|ed25519|ecdsa)$/i.test(p) }
];

// Templates carry no values, so they are allowed to be tracked.
function isTemplate(p) {
  return /\.(example|sample|template)$/i.test(p) || /\.example\./i.test(p);
}

function trackedFiles() {
  // -z avoids quoting problems with spaces in paths.
  const out = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

function main() {
  let files;
  try {
    files = trackedFiles();
  } catch (err) {
    console.error('[check-tracked-credentials] git is not available:', err.message);
    process.exit(2);
  }

  const offenders = [];
  for (const file of files) {
    if (isTemplate(file)) continue;
    for (const rule of FORBIDDEN) {
      if (rule.test(file)) {
        offenders.push({ file, rule: rule.name });
        break;
      }
    }
  }

  if (offenders.length) {
    console.error('[check-tracked-credentials] FAILED — these tracked files may contain real secrets:');
    for (const o of offenders) console.error(`  - ${o.file}  (${o.rule})`);
    console.error('');
    console.error('Remove them from the index (git rm --cached <path>), add them to .gitignore,');
    console.error('and rotate any credential they contained. They stay in Git history.');
    process.exit(1);
  }

  console.log(`[check-tracked-credentials] OK — ${files.length} tracked files, no credential file is tracked.`);
}

main();
