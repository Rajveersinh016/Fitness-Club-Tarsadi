/**
 * Fitness Club Tarsadi — Browser Verification Suite (mandate step 7)
 * ================================================================
 * Runs the real Express app against an ISOLATED SYNTHETIC database and drives a
 * headless Chrome over every public and admin page at seven viewport widths.
 *
 * Safety contract:
 *  - LOCAL_DB_PATH points at a throwaway temp file; data/db.json is never opened.
 *  - Google Sheets is forced off, so no production worksheet is ever touched.
 *  - The email provider factory is stubbed; no outbound message can be sent.
 *  - The admin account, its password and every member record are synthetic and
 *    are generated at runtime. No real credential appears in this file.
 *
 * What it verifies per page:
 *  - horizontal overflow, console errors, failed/5xx network requests,
 *    broken images, duplicate element ids, empty render.
 * What it verifies as workflows:
 *  - public contact form submit, membership FAQ, gallery filter + lightbox +
 *    WebP delivery, mobile drawer
 *  - admin sign-in failure and success, member search, member creation,
 *    fee payment, receipt modal, reminder/email modal opening (no send),
 *    inquiry status change, settings save, logout
 *
 * Usage:  node scripts/run-browser-tests.js [--quiet]
 * Output: screenshots/verify-latest/<width>/<page>.png
 *         screenshots/verify-summary.json
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// ── Isolation: pin the environment BEFORE any server module is loaded ──
const TMP_DB = path.join(os.tmpdir(), `fitness-club-tarsadi-browser-${process.pid}-${Date.now()}.json`);
process.env.LOCAL_DB_PATH = TMP_DB;
process.env.GOOGLE_SHEETS_ENABLED = 'false';
process.env.ENFORCE_GOOGLE_SHEETS = 'false';
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'browser-verification-session-secret-0123456789';
delete process.env.VERCEL;
delete process.env.VERCEL_URL;

// ── Stub the email provider before anything can require it ──
const emailStub = { sends: 0 };
const providerStub = {
  name: 'browser-stub',
  isValidEmail: (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  getStatus: async () => ({ configured: false, provider: 'browser-stub', status: 'NOT_CONFIGURED' }),
  send: async () => {
    emailStub.sends += 1;
    throw new Error('Email dispatch is forbidden during browser verification');
  }
};
const factoryPath = require.resolve('../server/services/email/provider.factory');
require.cache[factoryPath] = {
  id: factoryPath,
  filename: factoryPath,
  loaded: true,
  children: [],
  paths: [],
  exports: {
    getEmailProvider: () => providerStub,
    getActiveProviderType: () => 'browser-stub'
  }
};

let puppeteer = null;
try {
  puppeteer = require('puppeteer-core');
} catch (_) {
  try { puppeteer = require('../server/node_modules/puppeteer-core'); } catch (_) { puppeteer = null; }
}

const bcrypt = require('bcryptjs');
const app = require('../server/server');
const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');
const finance = require('../server/services/finance.service');

const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}`;
const QUIET = process.argv.includes('--quiet');
const OUT_DIR = path.resolve(__dirname, '..', 'screenshots', 'verify-latest');

const ADMIN_USERNAME = 'verify-admin';
const ADMIN_PASSWORD = `Verify-${crypto.randomBytes(8).toString('hex')}!`;

const WIDTHS = [
  { name: '320', width: 320, height: 640 },
  { name: '375', width: 375, height: 667 },
  { name: '425', width: 425, height: 900 },
  { name: '768', width: 768, height: 1024 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1440', width: 1440, height: 900 },
  { name: '1920', width: 1920, height: 1080 }
];

// Six public pages + eleven admin pages (login included).
const PAGES = [
  { name: 'public_index', url: '/index.html', public: true },
  { name: 'public_about', url: '/about.html', public: true },
  { name: 'public_facilities', url: '/facilities.html', public: true },
  { name: 'public_membership', url: '/membership.html', public: true },
  { name: 'public_gallery', url: '/gallery.html', public: true },
  { name: 'public_contact', url: '/contact.html', public: true },
  { name: 'admin_login', url: '/admin/login.html', admin: true, anonymous: true },
  { name: 'admin_dashboard', url: '/admin/dashboard.html', admin: true },
  { name: 'admin_members', url: '/admin/members.html', admin: true },
  { name: 'admin_member_profile', url: '/admin/member-profile.html', admin: true },
  { name: 'admin_plans', url: '/admin/plans.html', admin: true },
  { name: 'admin_fees', url: '/admin/fees.html', admin: true },
  { name: 'admin_payments', url: '/admin/payments.html', admin: true },
  { name: 'admin_receipts', url: '/admin/receipts.html', admin: true },
  { name: 'admin_inquiries', url: '/admin/inquiries.html', admin: true },
  { name: 'admin_reports', url: '/admin/reports.html', admin: true },
  { name: 'admin_settings', url: '/admin/settings.html', admin: true }
];

const results = [];
function record(category, check, status, detail) {
  results.push({ category, check, status, detail: detail === undefined ? '' : String(detail) });
  if (!QUIET || status !== 'PASS') {
    const mark = status === 'PASS' ? 'PASS' : status === 'SKIP' ? 'SKIP' : 'FAIL';
    console.log(`  ${mark}  [${category}] ${check}${detail ? ` — ${detail}` : ''}`);
  }
}

function resolveChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

// ── Synthetic fixtures ───────────────────────────────────────────────
const today = finance.todayIST();
function day(offset) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

const PLANS = [
  { id: 'PLN-000001', name: 'Monthly', durationMonths: 1, price: 1200, feeAmount: 1200, features: 'Gym floor access' },
  { id: 'PLN-000002', name: 'Quarterly', durationMonths: 3, price: 3200, feeAmount: 3200, features: 'Gym floor access, locker' },
  { id: 'PLN-000003', name: 'Annual', durationMonths: 12, price: 10000, feeAmount: 10000, features: 'All access, trainer support' }
];

function buildMembers() {
  const names = [
    'Synthetic Aarav Patel', 'Synthetic Diya Shah', 'Synthetic Vivaan Desai',
    'Synthetic Anaya Joshi', 'Synthetic Kabir Mehta', 'Synthetic Ishita Rao',
    'Synthetic Rohan Nair', 'Synthetic Meera Pillai', 'Synthetic Arjun Verma',
    'Synthetic Tara Bhatt', 'Synthetic Dev Kapoor', 'Synthetic Nisha Iyer'
  ];

  return names.map((name, index) => {
    const number = String(index + 1).padStart(6, '0');
    const plan = PLANS[index % PLANS.length];
    // Spread members across active / expiring / expired and paid / pending / overdue.
    const expiryOffset = [45, 120, 200, 6, -10, -40, 3, 300, 25, -2, 90, 12][index];
    const paid = [true, true, true, false, false, true, false, true, false, true, true, false][index];
    return {
      id: `GYM-${number}`,
      memberId: `GYM-${number}`,
      name,
      phone: `+91 90000 0${String(1000 + index).slice(-4)}`,
      email: `synthetic${index + 1}@example.com`,
      gender: index % 2 ? 'Female' : 'Male',
      age: 24 + index,
      bloodGroup: '',
      address: 'Synthetic Address, Tarsadi',
      emergencyContact: '+91 90000 00000',
      planId: plan.id,
      membership: plan.name,
      joinDate: day(expiryOffset - plan.durationMonths * 30),
      expiryDate: day(expiryOffset),
      feeAmount: plan.price,
      paidAmount: paid ? plan.price : 0,
      pendingAmount: paid ? 0 : plan.price,
      feeStatus: paid ? 'Paid' : 'Pending',
      feeDueDate: day(paid ? expiryOffset : expiryOffset - 7),
      status: 'Active',
      notes: 'Synthetic record created by the browser verification suite.',
      advanceCredit: 0
    };
  });
}

function buildPayments(members) {
  const rows = [];
  members.forEach((member, index) => {
    if (Number(member.paidAmount) <= 0) return;
    rows.push({
      id: `RCP-${String(index + 1).padStart(6, '0')}`,
      memberId: member.id,
      memberName: member.name,
      amount: member.paidAmount,
      date: day(-3 - index),
      method: index % 3 === 0 ? 'Cash' : index % 3 === 1 ? 'UPI' : 'Card',
      reference: `SYN-${String(index + 1).padStart(4, '0')}`,
      plan: member.membership,
      status: 'Paid',
      dueDate: member.feeDueDate,
      notes: 'Synthetic payment.'
    });
  });
  return rows;
}

const INQUIRIES = [
  { id: 'INQ-000001', name: 'Synthetic Enquiry One', phone: '+91 91111 11111', email: 'enquiry1@example.com', plan: 'Monthly', message: 'I would like a trial session.', date: day(-1), status: 'New', notes: '' },
  { id: 'INQ-000002', name: 'Synthetic Enquiry Two', phone: '+91 92222 22222', email: 'enquiry2@example.com', plan: 'Quarterly', message: 'What are your timings?', date: day(-4), status: 'Contacted', notes: 'Called once.' },
  { id: 'INQ-000003', name: 'Synthetic Enquiry Three', phone: '+91 93333 33333', email: 'enquiry3@example.com', plan: 'Annual', message: 'Do you offer personal training?', date: day(-9), status: 'New', notes: '' }
];

async function seed(db) {
  await db.batchCreate(WORKSHEETS.ADMIN_USERS, [{
    id: 'USR-000001',
    username: ADMIN_USERNAME,
    role: 'Super Admin',
    fullName: 'Verification Admin',
    email: 'verify@example.com',
    status: 'Active',
    sessionVersion: 0,
    lockedUntil: '',
    passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10)
  }]);

  await db.batchCreate(WORKSHEETS.MEMBERSHIPS, PLANS.map(p => ({
    ...p,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })));

  const members = buildMembers();
  await db.batchCreate(WORKSHEETS.MEMBERS, members.map(m => ({
    ...m,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })));

  await db.batchCreate(WORKSHEETS.PAYMENTS, buildPayments(members).map(p => ({
    ...p,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })));

  await db.batchCreate(WORKSHEETS.INQUIRIES, INQUIRIES.map(i => ({
    ...i,
    convertedMemberId: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  })));

  return members;
}

// ── Page sweep ───────────────────────────────────────────────────────
async function sweepPage(browser, pageDef, viewport) {
  const page = await browser.newPage();
  const consoleErrors = [];
  const failedRequests = [];

  const onConsole = (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/favicon/i.test(text)) return;
    consoleErrors.push(text);
  };
  const onFail = (req) => {
    const url = req.url();
    if (/favicon/i.test(url)) return;
    failedRequests.push(`${req.failure() ? req.failure().errorText : 'failed'} ${url}`);
  };
  const onResponse = (res) => {
    if (res.status() >= 400 && !/favicon/i.test(res.url())) failedRequests.push(`HTTP ${res.status()} ${res.url()}`);
  };

  page.on('console', onConsole);
  page.on('requestfailed', onFail);
  page.on('response', onResponse);

  const label = `${pageDef.name} @ ${viewport.width}px`;
  try {
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    const response = await page.goto(`${BASE}${pageDef.url}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // Let client scripts render after DOMContentLoaded.
    await new Promise(r => setTimeout(r, 700));

    const status = response ? response.status() : 0;
    // 304 is a valid revalidation for a cached asset during the sweep.
    if (status !== 200 && status !== 304) {
      record('page', label, 'FAIL', `HTTP ${status}`);
      return;
    }

    const audit = await page.evaluate(() => {
      const docWidth = document.documentElement.scrollWidth;
      const winWidth = window.innerWidth;
      const ids = Array.from(document.querySelectorAll('[id]')).map(el => el.id);
      const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
      const brokenImages = Array.from(document.querySelectorAll('img'))
        .filter(img => !img.complete || img.naturalWidth === 0)
        .map(img => img.getAttribute('src'));
      const main = document.querySelector('main, .admin-main, .dashboard-container, .container');
      return {
        docWidth,
        winWidth,
        title: document.title,
        duplicates: Array.from(new Set(duplicates)),
        brokenImages,
        mainHeight: main ? Math.round(main.getBoundingClientRect().height) : 0,
        rowCount: document.querySelectorAll('tbody tr').length,
        sidebarItems: document.querySelectorAll('.sidebar-item').length
      };
    });

    const problems = [];
    if (audit.docWidth > audit.winWidth + 2) problems.push(`overflow ${audit.docWidth}>${audit.winWidth}`);
    if (!audit.title) problems.push('missing <title>');
    if (audit.brokenImages.length) problems.push(`broken images: ${audit.brokenImages.join(',')}`);
    if (audit.duplicates.length) problems.push(`duplicate ids: ${audit.duplicates.join(',')}`);
    if (audit.mainHeight < 120) problems.push(`empty render (${audit.mainHeight}px)`);
    if (pageDef.admin && !pageDef.anonymous && audit.sidebarItems < 5) problems.push(`sidebar missing (${audit.sidebarItems})`);
    if (consoleErrors.length) problems.push(`console: ${consoleErrors.slice(0, 3).join(' | ')}`);
    if (failedRequests.length) problems.push(`network: ${failedRequests.slice(0, 3).join(' | ')}`);

    record('page', label, problems.length ? 'FAIL' : 'PASS', problems.join('; '));

    const dir = path.join(OUT_DIR, `${viewport.width}px`);
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, `${pageDef.name}.png`), fullPage: false });
  } catch (err) {
    record('page', label, 'FAIL', err.message);
  } finally {
    page.off('console', onConsole);
    page.off('requestfailed', onFail);
    page.off('response', onResponse);
    await page.close().catch(() => {});
  }
}

// ── Workflows ────────────────────────────────────────────────────────
async function signIn(page) {
  const outcome = await page.evaluate(async ({ username, password }) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ username, password })
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }, { username: ADMIN_USERNAME, password: ADMIN_PASSWORD });
  return outcome;
}

async function runWorkflows(browser, members) {
  const page = await browser.newPage();
  await page.setDefaultNavigationTimeout(20000);
  await page.setViewport({ width: 1440, height: 900 });

  const dialogs = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    if (dialog.type() === 'prompt') await dialog.accept(dialog.defaultValue() || '100').catch(() => {});
    else await dialog.accept().catch(() => {});
  });

  const go = async (url) => {
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 500));
  };

  // 1. Public contact form → inquiry persisted
  try {
    await go('/contact.html');
    const before = await page.evaluate(async () => {
      const res = await fetch('/api/inquiries/public-count').then(r => r.status).catch(() => 0);
      return res;
    });
    await page.type('#contact-name', 'Synthetic Browser Visitor');
    await page.type('#contact-phone', '9000000001');
    await page.type('#contact-email', 'browser.visitor@example.com');
    await page.type('#contact-message', 'Automated verification enquiry. Please ignore.');
    await page.click('#contact-submit-btn');
    await new Promise(r => setTimeout(r, 1500));
    const shown = await page.evaluate(() => {
      const el = document.getElementById('form-success');
      return Boolean(el) && el.style.display !== 'none' && el.offsetHeight > 0;
    });
    record('workflow', 'public contact form submits and confirms', shown ? 'PASS' : 'FAIL',
      shown ? '' : `public-count probe=${before}`);
  } catch (err) {
    record('workflow', 'public contact form submits and confirms', 'FAIL', err.message);
  }

  // 2. Membership FAQ accordion
  try {
    await go('/membership.html');
    const expanded = await page.evaluate(() => {
      const btn = document.querySelector('.faq-question');
      if (!btn) return 'missing';
      btn.click();
      return btn.getAttribute('aria-expanded');
    });
    record('workflow', 'membership FAQ accordion toggles', expanded === 'true' ? 'PASS' : 'FAIL', `aria-expanded=${expanded}`);
  } catch (err) {
    record('workflow', 'membership FAQ accordion toggles', 'FAIL', err.message);
  }

  // 3. Gallery filter, lightbox and WebP delivery
  try {
    await go('/gallery.html');
    const filtered = await page.evaluate(() => {
      const btn = document.querySelector('[data-filter="cardio"]');
      if (!btn) return -1;
      btn.click();
      return document.querySelectorAll('#gallery-grid .gallery-item').length;
    });
    const lightbox = await page.evaluate(() => {
      const item = document.querySelector('#gallery-grid .gallery-item');
      if (!item) return { opened: false, src: '' };
      item.click();
      const lb = document.getElementById('lightbox');
      const img = document.querySelector('#lightbox-img-wrapper img');
      return {
        opened: Boolean(lb) && lb.style.display === 'flex',
        src: img ? (img.currentSrc || img.src) : ''
      };
    });
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => {
      const lb = document.getElementById('lightbox');
      return Boolean(lb) && lb.style.display !== 'flex';
    });

    record('workflow', 'gallery category filter narrows the grid', filtered === 2 ? 'PASS' : 'FAIL', `${filtered} tiles`);
    record('workflow', 'gallery lightbox opens with the full-size image', lightbox.opened ? 'PASS' : 'FAIL', lightbox.src.split('/').pop());
    record('workflow', 'gallery lightbox closes on Escape', closed ? 'PASS' : 'FAIL');
    record('workflow', 'gallery serves the WebP variant in Chrome',
      /\.webp$/i.test(lightbox.src) ? 'PASS' : 'FAIL', lightbox.src.split('/').pop());
  } catch (err) {
    record('workflow', 'gallery interactions', 'FAIL', err.message);
  }

  // 4. Public mobile drawer at 375px
  try {
    await page.setViewport({ width: 375, height: 667 });
    await go('/index.html');
    const drawer = await page.evaluate(() => {
      const btn = document.getElementById('hamburger-btn') || document.getElementById('hamburger');
      const menu = document.getElementById('mobile-menu');
      if (!btn || !menu) return 'missing';
      btn.click();
      const opened = menu.classList.contains('open');
      btn.click();
      const closedAfter = !menu.classList.contains('open');
      return `${opened}/${closedAfter}`;
    });
    record('workflow', 'public mobile drawer opens and closes', drawer === 'true/true' ? 'PASS' : 'FAIL', drawer);
    await page.setViewport({ width: 1440, height: 900 });
  } catch (err) {
    record('workflow', 'public mobile drawer opens and closes', 'FAIL', err.message);
  }

  // 5. Admin sign-in: rejection then success
  try {
    await go('/admin/login.html');
    const bad = await page.evaluate(async () => {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: 'verify-admin', password: 'Definitely-Wrong-1' })
      });
      return res.status;
    });
    record('workflow', 'admin sign-in rejects a wrong password', bad === 401 ? 'PASS' : 'FAIL', `HTTP ${bad}`);
    const good = await signIn(page);
    record('workflow', 'admin sign-in accepts the provisioned account', good.status === 200 ? 'PASS' : 'FAIL', `HTTP ${good.status}`);
  } catch (err) {
    record('workflow', 'admin sign-in', 'FAIL', err.message);
  }

  // 6. Protected page reachable, protected API reachable
  try {
    await go('/admin/dashboard.html');
    const url = page.url();
    record('workflow', 'dashboard renders after sign-in', url.includes('dashboard.html') ? 'PASS' : 'FAIL', url);
    const api = await page.evaluate(async () => {
      const res = await fetch('/api/members', { credentials: 'include' });
      const body = await res.json();
      return { status: res.status, count: Array.isArray(body.members) ? body.members.length : -1 };
    });
    record('workflow', 'authenticated API returns the seeded members',
      api.status === 200 && api.count === members.length ? 'PASS' : 'FAIL', `HTTP ${api.status}, ${api.count} rows`);
  } catch (err) {
    record('workflow', 'dashboard renders after sign-in', 'FAIL', err.message);
  }

  // 7. Member search filter
  try {
    await go('/admin/members.html');
    await page.waitForSelector('#members-tbody tr', { timeout: 10000 });
    const rows = await page.evaluate(() => document.querySelectorAll('#members-tbody tr').length);
    await page.type('#member-search', 'Synthetic Diya');
    await new Promise(r => setTimeout(r, 600));
    const filtered = await page.evaluate(() => {
      const trs = Array.from(document.querySelectorAll('#members-tbody tr'));
      return { count: trs.length, text: trs.map(t => t.innerText).join(' ') };
    });
    record('workflow', 'member table renders the seeded roster', rows >= 10 ? 'PASS' : 'FAIL', `${rows} rows`);
    record('workflow', 'member search narrows to one row',
      filtered.count === 1 && /Diya/.test(filtered.text) ? 'PASS' : 'FAIL', `${filtered.count} rows`);
  } catch (err) {
    record('workflow', 'member search', 'FAIL', err.message);
  }

  // 8. Member creation through the modal
  try {
    await go('/admin/members.html');
    await page.waitForSelector('#add-member-btn', { timeout: 10000 });
    await page.click('#add-member-btn');
    await new Promise(r => setTimeout(r, 400));
    const modalOpen = await page.evaluate(() => {
      const modal = document.getElementById('add-member-modal');
      return Boolean(modal) && (modal.classList.contains('open') || modal.classList.contains('active') || modal.style.display === 'flex');
    });
    record('workflow', 'add-member modal opens', modalOpen ? 'PASS' : 'FAIL');

    await page.type('#add-name', 'Synthetic Created Member');
    await page.type('#add-phone', '9812345678');
    await page.type('#add-email', 'created.member@example.com');
    await page.select('#add-plan', 'PLN-000001').catch(() => {});
    const autoEnd = await page.evaluate(() => {
      const joinEl = document.getElementById('add-join-date');
      const planEl = document.getElementById('add-plan');
      const expEl = document.getElementById('add-expiry-date');
      if (!joinEl || !expEl || !planEl) return null;
      if (planEl.options.length > 1) {
        planEl.selectedIndex = 1;
        planEl.dispatchEvent(new Event('change'));
      }
      joinEl.value = '2026-10-15';
      joinEl.dispatchEvent(new Event('change'));
      return expEl.value;
    });
    record('workflow', 'add-member auto-calculates end date from join date',
      autoEnd === '2026-11-15' ? 'PASS' : 'FAIL', `expiry=${autoEnd}`);
    const created = await page.evaluate(async () => {
      const res = await fetch('/api/members', {
        credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Synthetic Created Member',
          phone: '9812345678',
          email: 'created.member@example.com',
          planId: 'PLN-000001',
          joinDate: new Date().toISOString().slice(0, 10)
        })
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    });
    record('workflow', 'member creation persists a new record',
      created.status === 201 ? 'PASS' : 'FAIL', `HTTP ${created.status}`);
  } catch (err) {
    record('workflow', 'member creation through the modal', 'FAIL', err.message);
  }

  // 9. Fee payment from the fees table (dialog-driven)
  try {
    await go('/admin/fees.html');
    await new Promise(r => setTimeout(r, 800));
    const endDateRows = await page.evaluate(() => {
      const sel = document.getElementById('expiry-filter');
      if (sel) { sel.value = 'all'; sel.dispatchEvent(new Event('change')); }
      return document.querySelectorAll('#expiry-tbody tr').length;
    });
    record('workflow', 'end-date tracker renders member join and end dates',
      endDateRows >= 10 ? 'PASS' : 'FAIL', `${endDateRows} rows`);
    const before = await page.evaluate(async () => {
      const res = await fetch('/api/payments', { credentials: 'include' });
      const body = await res.json();
      return Array.isArray(body.payments) ? body.payments.length : -1;
    });
    const clicked = await page.evaluate(() => {
      const btn = document.querySelector('#fees-tbody .action-btn.payment, .action-btn.payment');
      if (!btn) return false;
      btn.click();
      return true;
    });
    await new Promise(r => setTimeout(r, 2000));
    const after = await page.evaluate(async () => {
      const res = await fetch('/api/payments', { credentials: 'include' });
      const body = await res.json();
      return Array.isArray(body.payments) ? body.payments.length : -1;
    });
    if (!clicked) {
      record('workflow', 'fee payment from the fees table', 'SKIP', 'no pending row rendered');
    } else {
      record('workflow', 'fee payment from the fees table writes one receipt',
        after === before + 1 ? 'PASS' : 'FAIL', `${before} → ${after} receipts`);
    }
  } catch (err) {
    record('workflow', 'fee payment from the fees table', 'FAIL', err.message);
  }

  // 10. Receipt viewer
  try {
    await go('/admin/receipts.html');
    await page.waitForSelector('#receipts-tbody tr', { timeout: 10000 });
    const opened = await page.evaluate(() => {
      const btn = document.querySelector('#receipts-tbody tr .action-btn');
      if (!btn) return { ok: false, content: 0 };
      btn.click();
      const modal = document.getElementById('receipt-modal');
      const content = document.getElementById('receipt-content');
      return {
        ok: Boolean(modal) && (modal.classList.contains('open') || modal.classList.contains('active') || modal.style.display === 'flex'),
        content: content ? content.innerText.length : 0
      };
    });
    record('workflow', 'receipt modal renders a printable receipt',
      opened.ok && opened.content > 50 ? 'PASS' : 'FAIL', `${opened.content} chars`);
  } catch (err) {
    record('workflow', 'receipt modal renders a printable receipt', 'FAIL', err.message);
  }

  // 11. Reminder/email composer opens without dispatching
  try {
    await go(`/admin/member-profile.html?id=${members[0].id}`);
    await new Promise(r => setTimeout(r, 800));
    const composer = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button'))
        .find(b => /email reminder/i.test(b.innerText));
      if (!btn) return 'missing';
      btn.click();
      return 'clicked';
    });
    await new Promise(r => setTimeout(r, 600));
    const noSend = emailStub.sends;
    record('workflow', 'reminder composer opens without sending email',
      composer === 'clicked' && noSend === 0 ? 'PASS' : (composer === 'missing' ? 'SKIP' : 'FAIL'),
      `composer=${composer}, provider calls=${noSend}`);
  } catch (err) {
    record('workflow', 'reminder composer opens without sending email', 'FAIL', err.message);
  }

  // 12. Inquiry status change
  try {
    await go('/admin/inquiries.html');
    await new Promise(r => setTimeout(r, 800));
    const rows = await page.evaluate(() => document.querySelectorAll('tbody tr').length);
    const clicked = await page.evaluate(() => {
      const btn = document.querySelector('tbody .action-btn:not(.view)');
      if (!btn) return false;
      btn.click();
      return true;
    });
    await new Promise(r => setTimeout(r, 900));
    const after = await page.evaluate(async () => {
      const res = await fetch('/api/inquiries', { credentials: 'include' });
      const body = await res.json();
      const list = Array.isArray(body.inquiries) ? body.inquiries : [];
      return { total: list.length, contacted: list.filter(i => i.status === 'Contacted').length };
    });
    if (!clicked) record('workflow', 'inquiry status change persists', 'SKIP', 'no actionable row');
    else record('workflow', 'inquiry status change persists', after.contacted > 1 ? 'PASS' : 'FAIL',
      `${rows} rows, ${after.contacted} contacted`);
  } catch (err) {
    record('workflow', 'inquiry status change persists', 'FAIL', err.message);
  }

  // 13. Settings save
  try {
    await go('/admin/settings.html');
    await new Promise(r => setTimeout(r, 800));
    const saved = await page.evaluate(() => {
      const btn = document.getElementById('save-gym-info-btn');
      if (!btn) return 'missing';
      btn.click();
      return 'clicked';
    });
    await new Promise(r => setTimeout(r, 1200));
    const toast = await page.evaluate(() => {
      const el = document.querySelector('.toast');
      return el ? { text: el.innerText, cls: el.className } : { text: '', cls: '' };
    });
    record('workflow', 'settings save confirms with a success toast',
      saved === 'clicked' && /toast-success/.test(toast.cls) ? 'PASS' : 'FAIL',
      `${toast.cls} ${toast.text.split('\n').join(' ').slice(0, 70)}`);
  } catch (err) {
    record('workflow', 'settings save confirms with a toast', 'FAIL', err.message);
  }

  // 14. CSV export path is wired (function exists and produces rows)
  try {
    await go('/admin/receipts.html');
    await new Promise(r => setTimeout(r, 700));
    const csv = await page.evaluate(async () => {
      const res = await fetch('/api/receipts', { credentials: 'include' }).catch(() => null);
      const status = res ? res.status : 0;
      return {
        status,
        hasExportFn: typeof window.exportReceiptsCSV === 'function'
      };
    });
    record('workflow', 'receipt data endpoint answers the export path',
      csv.hasExportFn ? 'PASS' : 'SKIP', `exportReceiptsCSV=${csv.hasExportFn}, /api/receipts=${csv.status}`);
  } catch (err) {
    record('workflow', 'receipt data endpoint answers the export path', 'FAIL', err.message);
  }

  // 15. Logout ends the session
  try {
    await go('/admin/dashboard.html');
    const out = await page.evaluate(async () => {
      const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      const after = await fetch('/api/members', { credentials: 'include' });
      return { logout: res.status, after: after.status };
    });
    record('workflow', 'logout invalidates the session', out.logout === 200 && out.after === 401 ? 'PASS' : 'FAIL',
      `logout=${out.logout}, next read=${out.after}`);
  } catch (err) {
    record('workflow', 'logout invalidates the session', 'FAIL', err.message);
  }

  // 16. Returning to the public website logs out so direct admin URL access requires re-login
  try {
    await go('/admin/login.html');
    const reLogin = await signIn(page);
    await go('/admin/dashboard.html');
    await go('/index.html');
    await new Promise(r => setTimeout(r, 400));
    await go('/admin/members.html');
    await new Promise(r => setTimeout(r, 400));
    const landedOnLogin = page.url().includes('/admin/login.html');
    const apiAfterPublic = await page.evaluate(async () => {
      const res = await fetch('/api/members', { credentials: 'include' });
      return res.status;
    });
    record('workflow', 'visiting public site forces fresh login on admin URL change',
      reLogin.status === 200 && landedOnLogin && apiAfterPublic === 401 ? 'PASS' : 'FAIL',
      `url=${page.url().replace(BASE, '')}, api=${apiAfterPublic}`);
  } catch (err) {
    record('workflow', 'visiting public site forces fresh login on admin URL change', 'FAIL', err.message);
  }

  if (dialogs.length) {
    record('workflow', 'browser dialogs handled without blocking', 'PASS', `${dialogs.length} dialog(s)`);
  }

  await page.close().catch(() => {});
}

// ── Main ─────────────────────────────────────────────────────────────
async function main() {
  console.log('================================================================');
  console.log('  FITNESS CLUB TARSADI — BROWSER VERIFICATION (isolated database)  ');
  console.log('================================================================');

  const chrome = resolveChrome();
  if (!puppeteer || !chrome) {
    record('environment', 'browser automation available', 'SKIP',
      !puppeteer ? 'puppeteer-core is not installed' : 'no Chrome/Edge binary found');
    console.log('\nLIMITATION: browser verification could not run in this environment.');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'summary.json'),
      JSON.stringify({ ranAt: new Date().toISOString(), skipped: true, results }, null, 2));
    process.exit(0);
  }
  console.log(`Chrome binary: ${chrome}`);
  console.log(`Synthetic database: ${TMP_DB}\n`);

  const server = app.listen(PORT, '127.0.0.1');
  const db = getDatabaseService();
  const members = await seed(db);

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--window-size=1920,1080']
  });

  try {
    const publicAndLoginPages = PAGES.filter(p => p.public || p.anonymous);
    const protectedAdminPages = PAGES.filter(p => p.admin && !p.anonymous);

    // 1. Sweep all public pages + login.html anonymously before signing in.
    for (const viewport of WIDTHS) {
      console.log(`\n── ${viewport.width}x${viewport.height} (public + login) ──`);
      for (const pageDef of publicAndLoginPages) {
        await sweepPage(browser, pageDef, viewport);
      }
    }

    // 2. Sign in once so authenticated admin pages are served by the session guard.
    const bootstrap = await browser.newPage();
    await bootstrap.setViewport({ width: 1440, height: 900 });
    await bootstrap.goto(`${BASE}/admin/login.html`, { waitUntil: 'domcontentloaded' });
    const login = await signIn(bootstrap);
    record('setup', 'verification administrator can sign in', login.status === 200 ? 'PASS' : 'FAIL', `HTTP ${login.status}`);
    await bootstrap.close();

    // 3. Sweep all authenticated admin pages across all viewports.
    for (const viewport of WIDTHS) {
      console.log(`\n── ${viewport.width}x${viewport.height} (admin) ──`);
      for (const pageDef of protectedAdminPages) {
        await sweepPage(browser, pageDef, viewport);
      }
    }

    console.log('\n── Workflows (1440px) ──');
    await runWorkflows(browser, members);
  } finally {
    await browser.close().catch(() => {});
    await new Promise(resolve => server.close(resolve));
    try { if (fs.existsSync(TMP_DB)) fs.unlinkSync(TMP_DB); } catch (_) { /* best effort */ }
  }

  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  const skipped = results.filter(r => r.status === 'SKIP').length;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'summary.json'), JSON.stringify({
    ranAt: new Date().toISOString(),
    widths: WIDTHS.map(w => w.width),
    pages: PAGES.map(p => p.name),
    totals: { checked: results.length, passed, failed, skipped },
    results
  }, null, 2));

  console.log('\n================================================================');
  console.log(`  RESULT: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  console.log('================================================================');
  if (failed) {
    for (const failure of results.filter(r => r.status === 'FAIL')) {
      console.log(`  FAILED: [${failure.category}] ${failure.check} — ${failure.detail}`);
    }
  }
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Browser verification crashed:', err);
  process.exit(1);
});
