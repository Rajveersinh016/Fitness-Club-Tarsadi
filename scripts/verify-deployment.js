/**
 * Fitness Club Tarsadi — deployed-environment verification
 * ====================================================
 * Proves that what is actually running on Vercel works, not just that the build
 * succeeded. Run it after every deployment; it is read-only against production.
 *
 * What it checks
 *   1. HTTP   — six public pages, robots/sitemap, health, admin gating,
 *               sensitive paths, security headers, CSRF rejection.
 *   2. Auth   — signs in with the real administrator account, then reads
 *               members/plans/payments/settings/revenue and the admin pages.
 *   3. Browser — optional headless Chrome walkthrough with screenshots and
 *               console/network error capture.
 *
 * Credentials: read from `ADMIN_PASSWORD` (or `J3_ADMIN_PASSWORD`), or from
 * `admin-credentials.txt` in the repository root (git-ignored). The password is never printed.
 *
 * Usage
 *   node scripts/verify-deployment.js
 *   node scripts/verify-deployment.js --url https://fitness-club-tarsadi.vercel.app
 *   node scripts/verify-deployment.js --browser
 *
 * Exit codes: 0 = all checks passed, 1 = at least one failure, 2 = setup error.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = (flag('--url', 'https://fitness-club-tarsadi.vercel.app') || '').replace(/\/$/, '');
const WITH_BROWSER = args.includes('--browser');
const SHOTS = path.resolve(ROOT, flag('--screenshots', 'screenshots/verify-deployed'));

const results = [];
const record = (area, check, ok, detail = '') => {
  results.push({ area, check, ok, detail });
  const tag = ok ? 'PASS' : 'FAIL';
  const line = `  ${tag}  ${check}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
};

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD.trim();
  if (process.env.J3_ADMIN_PASSWORD) return process.env.J3_ADMIN_PASSWORD.trim();
  const file = path.join(ROOT, 'admin-credentials.txt');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  return null;
}

async function get(pathname, { cookie, origin, method = 'GET', body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual'
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

function cookiesFrom(res) {
  const list = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  return list.map(c => c.split(';')[0]).join('; ');
}

async function httpChecks() {
  console.log(`\nHTTP — ${BASE}`);

  const pages = [
    ['/', 'Fitness Club Tarsadi'],
    ['/index.html', 'Fitness Club Tarsadi'],
    ['/about.html', 'About'],
    ['/facilities.html', 'Facilities'],
    ['/membership.html', 'Membership'],
    ['/gallery.html', 'Gallery'],
    ['/contact.html', 'Contact']
  ];
  for (const [route, needle] of pages) {
    try {
      const r = await get(route);
      const ok = (r.status === 200 || r.status === 304) && r.text.toLowerCase().includes(needle.toLowerCase());
      record('http', `GET ${route}`, ok, `HTTP ${r.status}, ${r.text.length} bytes`);
    } catch (err) {
      record('http', `GET ${route}`, false, err.message);
    }
  }

  for (const asset of ['/robots.txt', '/sitemap.xml']) {
    const r = await get(asset);
    record('http', `GET ${asset}`, r.status === 200 && r.text.length > 0, `HTTP ${r.status}`);
  }

  const health = await get('/api/health');
  let healthJson = null;
  try { healthJson = JSON.parse(health.text); } catch { /* not JSON */ }
  record('http', 'GET /api/health', health.status === 200 && Boolean(healthJson),
    `HTTP ${health.status}${healthJson ? ` database=${healthJson.database}` : ''}`);

  const loginPage = await get('/admin/login.html');
  record('http', 'GET /admin/login.html (public)', loginPage.status === 200, `HTTP ${loginPage.status}`);

  const gated = await get('/admin/dashboard.html');
  const redirectsToLogin = [302, 303, 307, 308].includes(gated.status) &&
    String(gated.headers.get('location') || '').includes('login');
  record('http', 'GET /admin/dashboard.html without a session', redirectsToLogin,
    `HTTP ${gated.status} -> ${gated.headers.get('location') || 'no redirect'}`);

  const anonApi = await get('/api/members');
  record('http', 'GET /api/members without a session', anonApi.status === 401, `HTTP ${anonApi.status}`);

  // Unknown paths must 404. Vercel answers unmatched paths with index.html and
  // HTTP 200 when the deployment has no 404.html — a soft-404 for every bad URL.
  const ghost = await get(`/definitely-not-a-page-${Date.now()}.html`);
  record('http', 'unknown path returns a real 404', ghost.status === 404, `HTTP ${ghost.status}`);
  record('http', '404 page is served for unknown paths',
    ghost.status === 404 && ghost.text.includes('This page does not exist'),
    ghost.text.includes('This page does not exist') ? 'branded 404' : 'unexpected body');

  // A 404 status alone is not enough — the body must not contain the file.
  const sensitive = [
    ['/audit/IMPLEMENTATION_TRACKER.md', 'Implementation Tracker'],
    ['/.env', 'GOOGLE_PRIVATE_KEY'],
    ['/server/server.js', 'express-rate-limit'],
    ['/package.json', '"dependencies"'],
    ['/scripts/build-static.js', 'PUBLIC_FILES']
  ];
  for (const [route, needle] of sensitive) {
    const r = await get(route);
    record('http', `sensitive path not published: ${route}`,
      r.status === 404 && !r.text.includes(needle), `HTTP ${r.status}`);
  }

  const home = await get('/');
  const csp = home.headers.get('content-security-policy') || '';
  record('http', 'CSP present', csp.includes("default-src 'self'"), csp ? csp.slice(0, 48) + '…' : 'missing');
  record('http', 'CSP allows the inline handlers the pages use', csp.includes('script-src-attr'));
  record('http', 'X-Content-Type-Options nosniff', home.headers.get('x-content-type-options') === 'nosniff');
  record('http', 'X-Frame-Options DENY', home.headers.get('x-frame-options') === 'DENY');
  record('http', 'admin pages are no-store', String((await get('/admin/login.html')).headers.get('cache-control') || '').includes('no-store'));

  const evil = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ username: 'nobody', password: 'nobody' })
  });
  record('http', 'cross-origin write rejected (CSRF guard)', evil.status === 403, `HTTP ${evil.status}`);
}

async function authChecks() {
  console.log('\nAUTH — real administrator session');
  const password = adminPassword();
  if (!password) {
    record('auth', 'administrator credentials available', false,
      'set ADMIN_PASSWORD or create admin-credentials.txt');
    return;
  }

  const wrong = await get('/api/auth/login', {
    method: 'POST', origin: BASE, body: { username: 'admin', password: `${password}-wrong` }
  });
  record('auth', 'wrong password is rejected', wrong.status === 401, `HTTP ${wrong.status}`);

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE },
    body: JSON.stringify({ username: 'admin', password })
  });
  const cookie = cookiesFrom(login);
  record('auth', 'administrator signs in', login.status === 200, `HTTP ${login.status}`);
  if (!cookie) {
    record('auth', 'session cookie issued', false, 'no set-cookie');
    return;
  }
  record('auth', 'session cookie issued', /gym_session=/.test(cookie));

  const sync = await get('/api/sync/all', { cookie });
  let counts = '';
  try {
    const json = JSON.parse(sync.text);
    const data = json.data || json;
    counts = Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k}=${v.length}`).join(' ');
  } catch { /* ignore */ }
  record('auth', 'GET /api/sync/all', sync.status === 200 && counts.length > 0, counts || `HTTP ${sync.status}`);
  record('auth', 'internal _rowNumber never returned', !sync.text.includes('_rowNumber'));

  const reads = [
    ['/api/members', 200],
    ['/api/memberships', 200],
    ['/api/payments', 200],
    ['/api/inquiries', 200],
    ['/api/settings', 200],
    ['/api/auth/me', 200],
    ['/api/health/database', 200],
    ['/api/email/status', 200],
    ['/api/sms/status', 200]
  ];
  for (const [route, expected] of reads) {
    const r = await get(route, { cookie });
    record('auth', `GET ${route}`, r.status === expected, `HTTP ${r.status}`);
  }

  const adminPages = [
    'dashboard', 'members', 'member-profile', 'plans', 'fees',
    'payments', 'receipts', 'inquiries', 'reports', 'settings'
  ];
  for (const page of adminPages) {
    const r = await get(`/admin/${page}.html`, { cookie });
    record('auth', `admin page /admin/${page}.html`, r.status === 200 && r.text.includes('<html'), `HTTP ${r.status}`);
  }

  const out = await fetch(`${BASE}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: BASE, 'Content-Type': 'application/json' },
    body: '{}'
  });
  record('auth', 'logout', out.status === 200, `HTTP ${out.status}`);
  const after = await get('/api/members', { cookie });
  record('auth', 'session is dead after logout', after.status === 401, `HTTP ${after.status}`);
}

function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find(p => { try { return fs.existsSync(p); } catch { return false; } });
}

async function browserChecks() {
  console.log('\nBROWSER — headless Chrome against the live site');
  let puppeteer;
  try { puppeteer = require('puppeteer-core'); } catch { /* not installed */ }
  const chrome = resolveChrome();
  if (!puppeteer || !chrome) {
    record('browser', 'headless browser available', false,
      !puppeteer ? 'puppeteer-core is not installed' : 'no Chrome/Edge binary found');
    return;
  }

  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  let consoleErrors = [];
  let failedRequests = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', r => failedRequests.push(`${r.url()} ${r.failure()?.errorText || ''}`));
  page.on('response', r => { if (r.status() >= 500) failedRequests.push(`${r.url()} HTTP ${r.status()}`); });

  const shot = async name => {
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
  };

  try {
    const publicPages = [['index', '/'], ['about', '/about.html'], ['facilities', '/facilities.html'],
      ['membership', '/membership.html'], ['gallery', '/gallery.html'], ['contact', '/contact.html'],
      ['not-found', '/a-page-that-does-not-exist']];
    for (const [name, route] of publicPages) {
      consoleErrors = [];
      failedRequests = [];
      const res = await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle2', timeout: 45000 });
      await shot(`public_${name}`);
      const title = await page.title();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      const expectedStatus = name === 'not-found' ? 404 : 200;
      record('browser', `live page ${route}`, Boolean(res && res.status() === expectedStatus) && title.length > 0 && !overflow,
        `HTTP ${res ? res.status() : 'n/a'}, "${title}", overflow=${overflow}`);
      // A 404 document is itself logged as a failed resource, so that one line is
      // expected on the not-found probe and must not mask a real console error.
      const consoleNoise = name === 'not-found'
        ? consoleErrors.filter(message => !/status of 404/i.test(message))
        : consoleErrors;
      if (consoleNoise.length) record('browser', `console clean on ${route}`, false, consoleNoise.slice(0, 2).join(' | '));
      if (failedRequests.length) record('browser', `network clean on ${route}`, false, failedRequests.slice(0, 2).join(' | '));
    }

    const password = adminPassword();
    if (!password) {
      record('browser', 'live admin walkthrough', false, 'no administrator credentials available');
    } else {
      consoleErrors = [];
      failedRequests = [];
      await page.goto(`${BASE}/admin/login.html`, { waitUntil: 'networkidle2' });
      await shot('admin_login');
      await page.type('#username', 'admin', { delay: 20 });
      await page.type('#password', password, { delay: 20 });
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 45000 }).catch(() => null),
        page.click('#login-btn')
      ]);
      await new Promise(r => setTimeout(r, 2500));
      const url = page.url();
      record('browser', 'sign in through the real form', url.includes('dashboard'), url.replace(BASE, ''));
      await shot('admin_dashboard');

      const adminPages = ['members', 'plans', 'fees', 'payments', 'receipts', 'inquiries', 'reports', 'settings', 'member-profile'];
      for (const name of adminPages) {
        consoleErrors = [];
        failedRequests = [];
        const res = await page.goto(`${BASE}/admin/${name}.html`, { waitUntil: 'networkidle2', timeout: 45000 });
        await new Promise(r => setTimeout(r, 1200));
        await shot(`admin_${name}`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        const heading = await page.title();
        record('browser', `live admin page ${name}`, Boolean(res && res.status() === 200) && !overflow,
          `HTTP ${res ? res.status() : 'n/a'}, "${heading}", overflow=${overflow}`);
        if (consoleErrors.length) record('browser', `console clean on admin/${name}`, false, consoleErrors.slice(0, 2).join(' | '));
        if (failedRequests.length) record('browser', `network clean on admin/${name}`, false, failedRequests.slice(0, 2).join(' | '));
      }

      // Mobile width pass over the public site
      await page.setViewport({ width: 375, height: 812 });
      for (const [name, route] of [['index', '/'], ['membership', '/membership.html'], ['contact', '/contact.html']]) {
        await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle2' });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        await shot(`mobile_${name}`);
        record('browser', `mobile 375px ${route}`, !overflow, `overflow=${overflow}`);
      }
    }
  } finally {
    await browser.close();
  }
}

(async () => {
  console.log(`Verifying ${BASE}`);
  console.log(`Screenshots: ${WITH_BROWSER ? SHOTS : '(skipped — pass --browser)'}`);

  await httpChecks();
  await authChecks();
  if (WITH_BROWSER) await browserChecks();

  const failed = results.filter(r => !r.ok);
  const passed = results.length - failed.length;
  console.log('\n' + '='.repeat(64));
  console.log(`  RESULT: ${passed} passed, ${failed.length} failed`);
  if (failed.length) {
    console.log('  Failures:');
    for (const f of failed) console.log(`   - [${f.area}] ${f.check}${f.detail ? ` — ${f.detail}` : ''}`);
  }
  console.log('='.repeat(64));

  fs.writeFileSync(path.join(ROOT, 'audit', 'deployment-verification.json'),
    JSON.stringify({ verifiedAt: new Date().toISOString(), url: BASE, passed, failed: failed.length, results }, null, 2));

  process.exit(failed.length ? 1 : 0);
})().catch(err => {
  console.error('verification failed to run:', err.message);
  process.exit(2);
});
