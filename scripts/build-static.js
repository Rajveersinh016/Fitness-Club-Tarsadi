/**
 * Fitness Club Tarsadi — Static Deploy Allow-List Builder
 * ============================================================
 * SEC-01 remediation.
 *
 * Vercel publishes every file in the repository root as a public static asset
 * unless an explicit output directory is declared. That leaked backend source,
 * test scripts, internal documentation and environment templates.
 *
 * This script copies ONLY the intended public surface into `dist/`, which is
 * declared as `outputDirectory` in vercel.json. Everything else — server code,
 * scripts, docs, audit reports, data files, service-account keys — is never
 * served, because it is never copied.
 *
 * Usage:  node scripts/build-static.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');

// ── Explicit public allow-list ────────────────────────────────
// Individual files published as-is (Vercel rewrites /admin/* to the
// authenticated serverless function instead of serving it statically).
// 404.html must be published: without it Vercel answers unmatched paths with
// index.html and HTTP 200, which turns every bad URL into a soft success.
const PUBLIC_FILES = [
  'index.html',
  'about.html',
  'facilities.html',
  'gallery.html',
  'membership.html',
  'contact.html',
  '404.html',
  'robots.txt',
  'sitemap.xml'
];

// Directories copied recursively into the deploy output.
const PUBLIC_DIRS = [
  'css',
  'js',
  'assets'
];

// Security regression: nothing matching these patterns may ever reach dist/.
const FORBIDDEN_PATTERNS = [
  /^\.env/i,
  /\.env\./i,
  /service-account/i,
  /\.pem$/i,
  /\/server\//i,
  /^server\//i,
  /\/data\//i,
  /^data\//i,
  /^scripts\//i,
  /^audit\//i,
  /^docs\//i,
  /^admin\//i,
  /\.md$/i,
  /package(-lock)?\.json$/i,
  /\.log$/i
];

function rimraf(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyFileChecked(from, to, relativeForCheck) {
  const normalized = relativeForCheck.replace(/\\/g, '/');
  if (FORBIDDEN_PATTERNS.some(rx => rx.test(normalized))) {
    throw new Error(`Refusing to publish forbidden path: ${normalized}`);
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return fs.statSync(to).size;
}

function copyDir(dirName) {
  const srcDir = path.join(ROOT, dirName);
  if (!fs.existsSync(srcDir)) {
    console.warn(`[build-static] Skipping missing directory: ${dirName}`);
    return { files: 0, bytes: 0 };
  }
  let files = 0;
  let bytes = 0;

  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, entry.name);
      const rel = path.relative(ROOT, abs);
      if (entry.isDirectory()) {
        // Never publish source maps or the like from nested build folders.
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(abs);
      } else if (entry.isFile()) {
        const size = copyFileChecked(abs, path.join(OUT, rel), rel);
        files += 1;
        bytes += size;
      }
    }
  };

  walk(srcDir);
  return { files, bytes };
}

function build() {
  rimraf(OUT);
  fs.mkdirSync(OUT, { recursive: true });

  let totalFiles = 0;
  let totalBytes = 0;
  const missing = [];

  for (const file of PUBLIC_FILES) {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) {
      missing.push(file);
      continue;
    }
    totalBytes += copyFileChecked(abs, path.join(OUT, file), file);
    totalFiles += 1;
  }

  for (const dir of PUBLIC_DIRS) {
    const result = copyDir(dir);
    totalFiles += result.files;
    totalBytes += result.bytes;
  }

  // Post-build assertion: fail the deployment rather than leak a secret.
  const leaked = [];
  const scan = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, entry.name);
      const rel = path.relative(OUT, abs).replace(/\\/g, '/');
      if (entry.isDirectory()) scan(abs);
      else if (FORBIDDEN_PATTERNS.some(rx => rx.test(rel))) leaked.push(rel);
    }
  };
  scan(OUT);

  if (leaked.length > 0) {
    console.error('[build-static] SECURITY ABORT — forbidden files would be published:');
    leaked.forEach(f => console.error(`  - ${f}`));
    process.exit(1);
  }

  console.log(`[build-static] Published ${totalFiles} files (${(totalBytes / 1024).toFixed(1)} KB) to dist/`);
  if (missing.length) {
    console.warn(`[build-static] Optional files not found: ${missing.join(', ')}`);
  }
  console.log('[build-static] admin/** is intentionally excluded — served by the authenticated API function.');
}

if (require.main === module) {
  try {
    build();
  } catch (err) {
    console.error('[build-static] FAILED:', err.message);
    process.exit(1);
  }
}

module.exports = { build, PUBLIC_FILES, PUBLIC_DIRS, FORBIDDEN_PATTERNS, OUT, ROOT };
