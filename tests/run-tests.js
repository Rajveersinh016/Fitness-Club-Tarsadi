/**
 * Fitness Club Tarsadi — Safe Automated Test Runner
 * ============================================================
 * Zero dependencies. Runs every suite in-process against an isolated temporary
 * JSON database with all external providers stubbed out.
 *
 * Nothing here can reach production Google Sheets or send a real email.
 *
 * Usage:  npm test
 */

'use strict';

const path = require('path');

const SUITES = [
  'finance.test.js',
  'validation.test.js',
  'api.test.js'
];

async function main() {
  console.log('\n================================================');
  console.log('  FITNESS CLUB TARSADI — SAFE AUTOMATED TEST SUITE');
  console.log('================================================');

  let passed = 0;
  const failures = [];

  for (const suiteFile of SUITES) {
    let suite;
    try {
      suite = require(path.join(__dirname, suiteFile));
    } catch (err) {
      console.error(`\n[LOAD FAILED] ${suiteFile}: ${err.message}`);
      failures.push(`${suiteFile} (load)`);
      continue;
    }

    console.log(`\n── ${suite.suite} ──`);
    for (const testCase of suite.cases) {
      const started = Date.now();
      try {
        await testCase.fn();
        passed += 1;
        console.log(`  PASS  ${testCase.name} (${Date.now() - started}ms)`);
      } catch (err) {
        failures.push(`${suiteFile} :: ${testCase.name}`);
        console.error(`  FAIL  ${testCase.name}`);
        console.error(`        ${err && err.message ? err.message : err}`);
      }
    }

    if (typeof suite.cleanup === 'function') {
      try {
        await suite.cleanup();
      } catch (err) {
        console.warn(`  [cleanup warning] ${err.message}`);
      }
    }
  }

  console.log('\n================================================');
  console.log(`  RESULT: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach(f => console.error(`   - ${f}`));
    console.log('================================================\n');
    process.exitCode = 1;
    return;
  }
  console.log('================================================\n');
}

main().catch(err => {
  console.error('[runner] Unexpected failure:', err);
  process.exitCode = 1;
});
