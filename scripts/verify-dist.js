/**
 * Fitness Club Tarsadi — Deploy Output Verifier
 * ============================================================
 * Guards Step 12 of the production checklist: a successful static build is not
 * the same thing as a safe deployment. This script re-verifies the generated
 * `dist/` directory against the same allow-list as scripts/build-static.js and
 * fails if anything private would be published.
 *
 * Usage:  node scripts/verify-dist.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');

// Must stay in sync with PUBLIC_FILES / PUBLIC_DIRS in scripts/build-static.js.
const ALLOWED_ROOT_FILES = new Set([
  'index.html', 'about.html', 'facilities.html', 'gallery.html',
  'membership.html', 'contact.html', '404.html', 'robots.txt', 'sitemap.xml'
]);
const ALLOWED_ROOT_DIRS = ['css/', 'js/', 'assets/'];

const FORBIDDEN = [
  /^\.env/i,
  /\.env\./i,
  /service-account/i,
  /\.pem$/i,
  /^server\//i,
  /^api\//i,
  /^data\//i,
  /^scripts\//i,
  /^audit\//i,
  /^docs\//i,
  /^admin\//i,
  /^tests\//i,
  /^scratch\//i,
  /^screenshots\//i,
  /^backup_pre_migration\//i,
  /\.md$/i,
  /package(-lock)?\.json$/i,
  /\.log$/i,
  /^vercel\.json$/i
];

function listFiles(dir, base = dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(abs, base, acc);
    else acc.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return acc;
}

function verify() {
  if (!fs.existsSync(OUT)) {
    console.error('[verify-dist] dist/ does not exist — run `npm run build` first.');
    process.exit(1);
  }

  const files = listFiles(OUT);
  const problems = [];

  for (const rel of files) {
    if (FORBIDDEN.some(rx => rx.test(rel))) {
      problems.push(`forbidden path published: ${rel}`);
      continue;
    }
    const isRootFile = !rel.includes('/') && ALLOWED_ROOT_FILES.has(rel);
    const isAllowedDir = ALLOWED_ROOT_DIRS.some(prefix => rel.startsWith(prefix));
    if (!isRootFile && !isAllowedDir) problems.push(`unexpected path published: ${rel}`);
  }

  // Every public page must actually be present.
  for (const page of ALLOWED_ROOT_FILES) {
    if (!files.includes(page)) problems.push(`missing public asset: ${page}`);
  }

  if (problems.length > 0) {
    console.error('[verify-dist] DEPLOYMENT OUTPUT REJECTED:');
    problems.forEach(p => console.error(`  - ${p}`));
    process.exit(1);
  }

  const bytes = files.reduce((sum, rel) => sum + fs.statSync(path.join(OUT, rel)).size, 0);
  console.log(`[verify-dist] OK — ${files.length} public files, ${(bytes / 1024).toFixed(1)} KB. No private file is published.`);
  console.log('[verify-dist] admin/** is absent by design and is served only by the authenticated API function.');
}

if (require.main === module) {
  try {
    verify();
  } catch (err) {
    console.error('[verify-dist] FAILED:', err.message);
    process.exit(1);
  }
}

module.exports = { verify, FORBIDDEN, ALLOWED_ROOT_FILES, ALLOWED_ROOT_DIRS };
