/**
 * End-to-end API regression suite (Phases 1–4).
 *
 * Isolation guarantees:
 *  - DEVELOPMENT JSON DATABASE in the OS temp directory (never data/db.json)
 *  - Google Sheets disabled — production data is unreachable
 *  - The email provider is replaced by a recording stub that throws if used,
 *    so no real message can ever be sent
 */

'use strict';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const bcrypt = require('bcryptjs');

// ── Environment must be pinned BEFORE the server module is loaded ──
const TMP_DB = path.join(os.tmpdir(), `fitness-club-tarsadi-test-${process.pid}-${Date.now()}.json`);
process.env.LOCAL_DB_PATH = TMP_DB;
process.env.GOOGLE_SHEETS_ENABLED = 'false';
process.env.ENFORCE_GOOGLE_SHEETS = 'false';
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-only-session-secret-value-0123456789';
delete process.env.VERCEL;

// ── Stub the email provider factory before anything requires it ──
const stubCalls = { send: 0, getStatus: 0 };
const providerStub = {
  name: 'test-stub',
  isValidEmail: (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  getStatus: async () => {
    stubCalls.getStatus += 1;
    return { configured: false, provider: 'test-stub', status: 'NOT_CONFIGURED' };
  },
  send: async () => {
    stubCalls.send += 1;
    throw new Error('Email dispatch is forbidden during automated tests');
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
    getActiveProviderType: () => 'test-stub'
  }
};

const app = require('../server/server');
const { createSession, clearUserStateCache } = require('../server/middleware/auth.middleware');
const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');
const finance = require('../server/services/finance.service');

let server = null;
let port = 0;
let cookie = '';
let adminToken = '';

// Fixture credentials. They exist only inside this isolated temporary database.
const OPS_PASSWORD = 'TestPass!2026x';
const LOCK_PASSWORD = 'LockTest!2026x';

function request(method, requestPath, options = {}) {
  return new Promise((resolve, reject) => {
    const payload = options.body ? JSON.stringify(options.body) : null;
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (options.cookie) headers.Cookie = options.cookie;

    const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch (_) { /* non-JSON response */ }
        resolve({ status: res.statusCode, headers: res.headers, body: json, raw });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function ensureServer() {
  if (server) return;
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      resolve();
    });
  });

  // The authenticated surfaces re-read the AdminUsers worksheet (durable session
  // state), so the account behind the session must actually exist.
  const db = getDatabaseService();
  const seed = async (id, username, role, password) => {
    const passwordHash = await bcrypt.hash(password, 10);
    await db.create(WORKSHEETS.ADMIN_USERS, {
      id,
      username,
      role,
      fullName: username,
      email: `${username}@example.com`,
      status: 'Active',
      sessionVersion: 0,
      lockedUntil: '',
      passwordHash
    });
  };
  await seed('USR-000001', 'test-admin', 'Super Admin', OPS_PASSWORD);
  await seed('USR-000002', 'ops-admin', 'Manager', OPS_PASSWORD);
  await seed('USR-000003', 'lock-admin', 'Manager', LOCK_PASSWORD);
  clearUserStateCache();

  adminToken = createSession({
    id: 'USR-000001',
    username: 'test-admin',
    role: 'Super Admin',
    fullName: 'Test Admin',
    email: 'admin@example.com',
    sessionVersion: 0
  });
  cookie = `gym_session=${adminToken}`;
}

async function createMember({ name = 'Test Member', fee = 3000 } = {}) {
  const res = await request('POST', '/api/members', {
    cookie,
    body: {
      name,
      phone: '+91 98251 00000',
      planId: 'monthly',
      feeAmount: fee,
      joinDate: finance.todayIST()
    }
  });
  assert.strictEqual(res.status, 201, `member creation failed: ${res.raw}`);
  return res.body.member;
}

async function getMember(id) {
  const res = await request('GET', `/api/members/${id}`, { cookie });
  assert.strictEqual(res.status, 200, `member read failed: ${res.raw}`);
  return res.body.member;
}

module.exports = {
  suite: 'HTTP API & Security Regression',
  cases: [
    {
      name: 'application boots against an isolated temporary database',
      fn: async () => {
        await ensureServer();
        assert.ok(port > 0);
        assert.strictEqual(path.resolve(TMP_DB).startsWith(path.resolve(os.tmpdir())), true);
        const health = await request('GET', '/api/health');
        assert.strictEqual(health.status, 200);
        assert.strictEqual(health.body.status, 'healthy');
      }
    },
    {
      name: 'protected API rejects unauthenticated requests',
      fn: async () => {
        const res = await request('GET', '/api/members');
        assert.strictEqual(res.status, 401);
        assert.strictEqual(res.body.code, 'UNAUTHORIZED');
      }
    },
    {
      name: 'admin dashboard page is not reachable without a session (SEC-04)',
      fn: async () => {
        const res = await request('GET', '/admin/dashboard.html');
        assert.strictEqual(res.status, 302);
        assert.strictEqual(res.headers.location, '/admin/login.html');
      }
    },
    {
      name: 'tampered JWT is rejected',
      fn: async () => {
        const parts = adminToken.split('.');
        const forgedPayload = Buffer.from(JSON.stringify({ userId: 'USR-9', role: 'Super Admin', jti: 'x' })).toString('base64url');
        const forged = `${parts[0]}.${forgedPayload}.${parts[2]}`;

        const api = await request('GET', '/api/members', { cookie: `gym_session=${forged}` });
        assert.strictEqual(api.status, 401);

        const page = await request('GET', '/admin/dashboard.html', { cookie: `gym_session=${forged}` });
        assert.strictEqual(page.status, 302);
      }
    },
    {
      name: 'valid session loads the admin dashboard',
      fn: async () => {
        const res = await request('GET', '/admin/dashboard.html', { cookie });
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers['cache-control'].includes('no-store'), true);
        assert.strictEqual(res.headers['x-robots-tag'].includes('noindex'), true);
      }
    },
    {
      name: 'admin login page stays public',
      fn: async () => {
        const res = await request('GET', '/admin/login.html');
        assert.strictEqual(res.status, 200);
        assert.ok(res.raw.length > 100);
      }
    },
    {
      name: 'direct URL tampering under /admin always redirects to login without a session',
      fn: async () => {
        for (const p of ['/admin', '/admin/', '/admin/DASHBOARD.HTML', '/admin/members.html', '/admin/settings.html', '/admin/unknown-page.html']) {
          const res = await request('GET', p);
          assert.strictEqual(res.status, 302, `${p} must redirect (got ${res.status})`);
          assert.strictEqual(res.headers.location, '/admin/login.html');
        }
      }
    },
    {
      name: 'visiting the public site or login page invalidates an active admin session',
      fn: async () => {
        const loginA = await request('POST', '/api/auth/login', {
          body: { username: 'ops-admin', password: OPS_PASSWORD }
        });
        assert.strictEqual(loginA.status, 200, loginA.raw);
        const cookieA = `gym_session=${loginA.body.token}`;

        // Visiting public site clears/revokes the session
        const pub = await request('GET', '/index.html', { cookie: cookieA });
        assert.strictEqual(pub.status, 200);
        const afterPubPage = await request('GET', '/admin/members.html', { cookie: cookieA });
        assert.strictEqual(afterPubPage.status, 302, 'returning to /admin/members.html must redirect to login');
        const afterPubApi = await request('GET', '/api/members', { cookie: cookieA });
        assert.strictEqual(afterPubApi.status, 401, 'old token must be rejected after visiting public page');

        // Visiting /admin/login.html also revokes any session passed to it
        const loginB = await request('POST', '/api/auth/login', {
          body: { username: 'ops-admin', password: OPS_PASSWORD }
        });
        assert.strictEqual(loginB.status, 200, loginB.raw);
        const cookieB = `gym_session=${loginB.body.token}`;
        const loginPage = await request('GET', '/admin/login.html', { cookie: cookieB });
        assert.strictEqual(loginPage.status, 200);
        const afterLoginPage = await request('GET', '/admin/dashboard.html', { cookie: cookieB });
        assert.strictEqual(afterLoginPage.status, 302, 'visiting login page must revoke prior session');
      }
    },
    {
      name: 'public page and API carry hardening headers',
      fn: async () => {
        const res = await request('GET', '/');
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers['x-content-type-options'], 'nosniff');
        assert.ok(res.headers['content-security-policy'], 'CSP header present');
        assert.strictEqual(res.headers['x-powered-by'], undefined);
      }
    },
    {
      name: 'unknown API route returns a JSON 404',
      fn: async () => {
        const res = await request('GET', '/api/does-not-exist');
        assert.strictEqual(res.status, 404);
        assert.ok(res.body && res.body.error);
      }
    },
    {
      name: 'internal paths are not served',
      fn: async () => {
        for (const p of ['/server/config/constants.js', '/data/db.json', '/.env', '/package.json']) {
          const res = await request('GET', p);
          assert.ok(res.status === 404, `${p} should not be served (got ${res.status})`);
        }
      }
    },
    {
      name: 'member creation derives the pending balance from the fee',
      fn: async () => {
        const member = await createMember({ fee: 3000 });
        assert.strictEqual(member.pendingAmount, 3000);
        assert.strictEqual(member.paidAmount, 0);
        assert.match(member.id, /^GYM-\d{6}$/);
      }
    },
    {
      name: 'Test A — three installments settle a ₹3,000 fee',
      fn: async () => {
        const member = await createMember({ name: 'Installment Member', fee: 3000 });

        const p1 = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 1000 } });
        assert.strictEqual(p1.status, 201, p1.raw);
        assert.strictEqual(p1.body.member.pendingAmount, 2000);
        assert.strictEqual(p1.body.member.feeStatus, 'Partial');

        const p2 = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 1500 } });
        assert.strictEqual(p2.status, 201, p2.raw);
        assert.strictEqual(p2.body.member.pendingAmount, 500);

        const p3 = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 500 } });
        assert.strictEqual(p3.status, 201, p3.raw);
        assert.strictEqual(p3.body.member.pendingAmount, 0);
        assert.strictEqual(p3.body.member.feeStatus, 'Paid');

        const refreshed = await getMember(member.id);
        assert.strictEqual(refreshed.paidAmount, 3000);
      }
    },
    {
      name: 'Test B — overpayment blocked, then persisted as advance credit',
      fn: async () => {
        const member = await createMember({ name: 'Credit Member', fee: 3000 });

        const refused = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 3500 } });
        assert.strictEqual(refused.status, 400);
        assert.strictEqual(refused.body.code, 'OVERPAYMENT_NOT_PERMITTED');

        const accepted = await request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount: 3500, allowCredit: true }
        });
        assert.strictEqual(accepted.status, 201, accepted.raw);
        assert.strictEqual(accepted.body.member.advanceCredit, 500);
        assert.strictEqual(accepted.body.member.pendingAmount, 0);

        // Persistence proof: a completely fresh read must return the credit.
        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.advanceCredit, 500, 'advanceCredit must survive a fresh database read');
      }
    },
    {
      name: 'Test C — duplicate reference is rejected with 409',
      fn: async () => {
        const member = await createMember({ name: 'Duplicate Member', fee: 3000 });

        const first = await request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount: 500, reference: 'BANK-REF-777' }
        });
        assert.strictEqual(first.status, 201, first.raw);

        const second = await request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount: 700, reference: 'BANK-REF-777' }
        });
        assert.strictEqual(second.status, 409);
        assert.strictEqual(second.body.isDuplicate, true);

        const payments = await request('GET', `/api/payments?memberId=${member.id}`, { cookie });
        assert.strictEqual(payments.body.payments.length, 1, 'only one receipt must exist');
      }
    },
    {
      name: 'Test C2 — Idempotency-Key replay resolves to the original receipt',
      fn: async () => {
        const member = await createMember({ name: 'Idempotent Member', fee: 3000 });

        const first = await request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount: 400 },
          headers: { 'Idempotency-Key': 'key-abc-123' }
        });
        assert.strictEqual(first.status, 201, first.raw);

        const replay = await request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount: 400 },
          headers: { 'Idempotency-Key': 'key-abc-123' }
        });
        assert.strictEqual(replay.status, 200);
        assert.strictEqual(replay.body.duplicate, true);
        assert.strictEqual(replay.body.payment.id, first.body.payment.id);
      }
    },
    {
      name: 'mass assignment on member update is ignored',
      fn: async () => {
        const member = await createMember({ name: 'Mass Assign', fee: 3000 });

        const res = await request('PUT', `/api/members/${member.id}`, {
          cookie,
          body: {
            name: 'Mass Assign Renamed',
            paidAmount: 99999,
            pendingAmount: 0,
            feeStatus: 'Paid',
            advanceCredit: 5000,
            id: 'GYM-999999'
          }
        });
        assert.strictEqual(res.status, 200, res.raw);

        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.name, 'Mass Assign Renamed');
        assert.strictEqual(fresh.id, member.id);
        assert.strictEqual(fresh.paidAmount, 0, 'client-supplied paidAmount must be ignored');
        assert.strictEqual(fresh.pendingAmount, 3000);
        assert.strictEqual(fresh.feeStatus, 'Pending');
        assert.strictEqual(fresh.advanceCredit, 0, 'client-supplied advanceCredit must be ignored');
      }
    },
    {
      name: 'Test D — a failure between ledger write and balance update leaves no orphan receipt',
      fn: async () => {
        const member = await createMember({ name: 'Failure Member', fee: 3000 });
        const db = getDatabaseService();
        const originalUpdate = db.update.bind(db);
        let failNext = true;

        db.update = async (sheetName, id, data) => {
          if (failNext && sheetName === WORKSHEETS.MEMBERS) {
            failNext = false;
            throw new Error('simulated database failure');
          }
          return originalUpdate(sheetName, id, data);
        };

        let response;
        try {
          response = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 800 } });
        } finally {
          db.update = originalUpdate;
        }

        assert.strictEqual(response.status, 503);
        assert.strictEqual(response.body.code, 'RECONCILIATION_FAILED');

        const payments = await request('GET', `/api/payments?memberId=${member.id}`, { cookie });
        assert.strictEqual(payments.body.payments.length, 0, 'compensated receipt must be voided');

        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.pendingAmount, 3000);
        assert.strictEqual(fresh.paidAmount, 0);

        // The same payment must succeed once the database recovers.
        const retry = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 800 } });
        assert.strictEqual(retry.status, 201, retry.raw);
        assert.strictEqual(retry.body.member.pendingAmount, 2200);
      }
    },
    {
      name: 'Test E — deleting a receipt restores the member balance',
      fn: async () => {
        const member = await createMember({ name: 'Delete Member', fee: 3000 });
        const paid = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 1200 } });
        assert.strictEqual(paid.status, 201);

        const paymentId = paid.body.payment.id;
        const del = await request('DELETE', `/api/payments/${paymentId}`, { cookie });
        assert.strictEqual(del.status, 200, del.raw);

        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.paidAmount, 0);
        assert.strictEqual(fresh.pendingAmount, 3000);
        assert.strictEqual(fresh.feeStatus, 'Pending');
      }
    },
    {
      name: 'Test F — renewal extends expiry and accumulates the fee without losing history',
      fn: async () => {
        const member = await createMember({ name: 'Renewal Member', fee: 3000 });
        const part = await request('POST', '/api/payments', { cookie, body: { memberId: member.id, amount: 1000 } });
        assert.strictEqual(part.status, 201);

        const before = await getMember(member.id);
        const renewal = await request('POST', `/api/members/${member.id}/renew`, {
          cookie,
          body: { planId: 'monthly', durationMonths: 1, feeAmount: 1500, paidAmount: 500, paymentMethod: 'UPI' }
        });
        assert.strictEqual(renewal.status, 200, renewal.raw);

        const after = renewal.body.member;
        assert.strictEqual(after.feeAmount, 4500, 'lifetime fee must accumulate');
        assert.strictEqual(after.paidAmount, 1500);
        assert.strictEqual(after.pendingAmount, 3000);

        const today = finance.todayIST();
        const base = before.expiryDate >= today ? before.expiryDate : today;
        assert.strictEqual(after.expiryDate, finance.addMonthsClamped(base, 1));

        // All historic receipts survive the renewal.
        const payments = await request('GET', `/api/payments?memberId=${member.id}`, { cookie });
        assert.strictEqual(payments.body.payments.length, 2);
      }
    },
    {
      name: 'Test G — six simultaneous payments keep the ledger and balances exact',
      fn: async () => {
        const member = await createMember({ name: 'Concurrent Payer', fee: 3000 });
        const amounts = [100, 200, 300, 400, 500, 600];

        const results = await Promise.all(amounts.map(amount => request('POST', '/api/payments', {
          cookie,
          body: { memberId: member.id, amount }
        })));

        for (const res of results) {
          assert.strictEqual(res.status, 201, `concurrent payment failed: ${res.raw}`);
        }

        const receipts = results.map(r => r.body.payment.id);
        assert.strictEqual(new Set(receipts).size, receipts.length, 'receipt ids must stay unique');

        const ledger = await request('GET', `/api/payments?memberId=${member.id}`, { cookie });
        assert.strictEqual(ledger.body.payments.length, amounts.length, 'every accepted payment must be in the ledger');

        const expectedPaid = amounts.reduce((sum, n) => sum + n, 0);
        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.paidAmount, expectedPaid);
        assert.strictEqual(fresh.pendingAmount, 3000 - expectedPaid);
        assert.strictEqual(fresh.feeStatus, 'Partial');
      }
    },
    {
      name: 'Test H — simultaneous identical idempotency keys create exactly one receipt',
      fn: async () => {
        const member = await createMember({ name: 'Parallel Idempotency', fee: 3000 });
        const body = { memberId: member.id, amount: 250 };
        const headers = { 'Idempotency-Key': 'parallel-key-77' };

        const results = await Promise.all(Array.from({ length: 4 }, () => (
          request('POST', '/api/payments', { cookie, body, headers })
        )));

        for (const res of results) {
          assert.ok([200, 201, 409].includes(res.status), `unexpected status ${res.status}: ${res.raw}`);
        }

        const ledger = await request('GET', `/api/payments?memberId=${member.id}`, { cookie });
        assert.strictEqual(ledger.body.payments.length, 1, 'replays must never double-charge the member');

        const fresh = await getMember(member.id);
        assert.strictEqual(fresh.paidAmount, 250);
        assert.strictEqual(fresh.pendingAmount, 2750);
      }
    },
    {
      name: 'Test I — simultaneous renewals apply exactly one term per accepted request',
      fn: async () => {
        const member = await createMember({ name: 'Concurrent Renewal', fee: 3000 });
        const before = await getMember(member.id);
        const today = finance.todayIST();
        const base = before.expiryDate >= today ? before.expiryDate : today;

        const body = { planId: 'monthly', durationMonths: 1, feeAmount: 1000, paidAmount: 0, paymentMethod: 'UPI' };
        const results = await Promise.all(Array.from({ length: 3 }, () => (
          request('POST', `/api/members/${member.id}/renew`, { cookie, body })
        )));

        const accepted = results.filter(r => r.status === 200);
        for (const res of results) {
          assert.ok([200, 409].includes(res.status), `unexpected renewal status ${res.status}: ${res.raw}`);
        }
        assert.ok(accepted.length >= 1, 'at least one renewal must be accepted');

        const fresh = await getMember(member.id);
        assert.strictEqual(
          fresh.expiryDate,
          finance.addMonthsClamped(base, accepted.length),
          'accepted renewals must advance the term exactly once each'
        );
        assert.strictEqual(fresh.feeAmount, 3000 + (1000 * accepted.length));
      }
    },
    {
      name: 'backup export never contains administrator password hashes',
      fn: async () => {
        const res = await request('GET', '/api/backup', { cookie });
        assert.strictEqual(res.status, 200, res.raw);
        assert.strictEqual(res.body.data.AdminUsers, undefined);
        assert.deepStrictEqual(res.body.excludedSheets, ['AdminUsers']);
        assert.ok(res.body.data.Members, 'member data is still exported');
      }
    },
    {
      name: 'restore refuses to write administrator accounts',
      fn: async () => {
        const res = await request('POST', '/api/restore', {
          cookie,
          body: {
            data: {
              AdminUsers: [{ id: 'USR-666', username: 'attacker', passwordHash: 'x', role: 'Super Admin' }],
              Members: []
            }
          }
        });
        assert.strictEqual(res.status, 200, res.raw);
        assert.deepStrictEqual(res.body.skippedSheets, ['AdminUsers']);

        const db = getDatabaseService();
        const users = await db.getAll(WORKSHEETS.ADMIN_USERS);
        assert.strictEqual(users.find(u => u.username === 'attacker'), undefined);
      }
    },
    {
      name: 'reminder automation stays disabled until an owner enables it',
      fn: async () => {
        // No REMINDER_AUTOMATION_ENABLED / REMINDER_CRON_TOKEN in this environment,
        // so the endpoint must be indistinguishable from an unknown path.
        const res = await request('POST', '/api/internal/reminders/run', {
          headers: { 'x-cron-token': 'not-the-real-token-value-0123456789' }
        });
        assert.strictEqual(res.status, 404, res.raw);
        assert.strictEqual(res.body.success, false);
      }
    },
    {
      name: 'reminder cron runs idempotently via Bearer token when enabled',
      fn: async () => {
        const prevEnabled = process.env.REMINDER_AUTOMATION_ENABLED;
        const prevToken = process.env.REMINDER_CRON_TOKEN;
        const cronToken = 'test-cron-token-at-least-32-characters-long-12345';
        process.env.REMINDER_AUTOMATION_ENABLED = 'true';
        process.env.REMINDER_CRON_TOKEN = cronToken;

        try {
          const db = getDatabaseService();
          const today = finance.todayIST();
          await db.create(WORKSHEETS.MEMBERS, {
            name: 'Cron Expiring Member',
            phone: '+91 98251 99901',
            email: 'cron.expiring@example.com',
            membership: 'Monthly Plan',
            joinDate: today,
            expiryDate: finance.addMonthsClamped(today, 0),
            feeAmount: 1500,
            paidAmount: 1500,
            pendingAmount: 0,
            feeStatus: 'Paid',
            status: 'Active'
          });

          const bad = await request('GET', '/api/internal/reminders/run', {
            headers: { Authorization: 'Bearer wrong-token' }
          });
          assert.strictEqual(bad.status, 404);

          const first = await request('GET', '/api/internal/reminders/run', {
            headers: { Authorization: `Bearer ${cronToken}` }
          });
          assert.strictEqual(first.status, 200, first.raw);
          assert.strictEqual(first.body.success, true);
          assert.ok(first.body.attempted >= 1, 'should process the expiring member');

          const second = await request('GET', '/api/internal/reminders/run', {
            headers: { Authorization: `Bearer ${cronToken}` }
          });
          assert.strictEqual(second.status, 200, second.raw);
          assert.strictEqual(second.body.considered, 0, 'same-day re-run must not re-send');
          assert.strictEqual(second.body.attempted, 0);
        } finally {
          if (prevEnabled === undefined) delete process.env.REMINDER_AUTOMATION_ENABLED;
          else process.env.REMINDER_AUTOMATION_ENABLED = prevEnabled;
          if (prevToken === undefined) delete process.env.REMINDER_CRON_TOKEN;
          else process.env.REMINDER_CRON_TOKEN = prevToken;
        }
      }
    },
    {
      name: 'reminder rules select fees and expiries without a scheduler',
      fn: async () => {
        const { buildCandidates } = require('../server/routes/internal.routes');
        const today = '2026-03-10';
        const members = [
          { id: 'GYM-000001', email: 'a@example.com', feeDueDate: '2026-03-17', pendingAmount: 500, expiryDate: '2026-04-10' },
          { id: 'GYM-000002', email: 'b@example.com', feeDueDate: '2026-03-01', pendingAmount: 900, expiryDate: '2026-03-12' },
          { id: 'GYM-000003', email: '', feeDueDate: '2026-03-17', pendingAmount: 500, expiryDate: '2026-04-10' },
          { id: 'GYM-000004', email: 'd@example.com', feeDueDate: '2026-03-17', pendingAmount: 0, expiryDate: '2026-06-30' }
        ];

        const picked = buildCandidates(members, { feeDueDays: [7], feeOverdue: true, expiringDays: [2], expired: true }, today);
        const keys = picked.map(c => `${c.template}:${c.member.id}`);

        assert.ok(keys.includes('FEE_REMINDER:GYM-000001'), 'fee due in 7 days');
        assert.ok(keys.includes('FEE_OVERDUE:GYM-000002'), 'overdue fee');
        assert.ok(keys.includes('MEMBERSHIP_EXPIRY:GYM-000002'), 'expires in 2 days');
        assert.strictEqual(keys.some(k => k.endsWith('GYM-000003')), false, 'members without email are skipped');
        assert.strictEqual(keys.some(k => k.endsWith('GYM-000004')), false, 'settled members are skipped');
      }
    },
    {
      name: 'internal row pointers never appear in API payloads (SEC-11)',
      fn: async () => {
        await createMember({ name: 'Row Pointer Probe', fee: 1000 });
        for (const p of ['/api/members', '/api/payments', '/api/sync/all']) {
          const res = await request('GET', p, { cookie });
          assert.strictEqual(res.status, 200, `${p} failed: ${res.raw}`);
          assert.strictEqual(res.raw.includes('_rowNumber'), false, `${p} leaked _rowNumber`);
        }
      }
    },
    {
      name: 'cross-origin state-changing requests are rejected (CSRF)',
      fn: async () => {
        const blocked = await request('POST', '/api/members', {
          cookie,
          headers: { Origin: 'https://evil.example' },
          body: { name: 'CSRF Probe', phone: '+91 98251 00001', planId: 'monthly', feeAmount: 1000 }
        });
        assert.strictEqual(blocked.status, 403, blocked.raw);
        assert.strictEqual(blocked.body.code, 'ORIGIN_NOT_ALLOWED');

        // Same-host origins (the real admin UI) must keep working.
        const allowed = await request('POST', '/api/members', {
          cookie,
          headers: { Origin: `http://127.0.0.1:${port}` },
          body: { name: 'Same Origin Member', phone: '+91 98251 00002', planId: 'monthly', feeAmount: 1000 }
        });
        assert.strictEqual(allowed.status, 201, allowed.raw);
      }
    },
    {
      name: 'security: a provisioned administrator can sign in and read data',
      fn: async () => {
        const res = await request('POST', '/api/auth/login', {
          body: { username: 'ops-admin', password: OPS_PASSWORD }
        });
        assert.strictEqual(res.status, 200, res.raw);
        assert.ok(res.body.token, 'a session token must be returned');
        const setCookie = String(res.headers['set-cookie'] || '');
        assert.ok(setCookie.includes('gym_session='), 'session cookie must be set');
        assert.ok(setCookie.toLowerCase().includes('httponly'), 'cookie must be httpOnly');

        const me = await request('GET', '/api/auth/me', {
          cookie: `gym_session=${res.body.token}`
        });
        assert.strictEqual(me.status, 200, me.raw);
        assert.strictEqual(me.body.authenticated, true);
        assert.strictEqual(me.body.user.username, 'ops-admin');
      }
    },
    {
      name: 'security: five failed logins persist a durable lockout on the account row',
      fn: async () => {
        let last = null;
        for (let i = 0; i < 5; i++) {
          last = await request('POST', '/api/auth/login', {
            body: { username: 'lock-admin', password: 'WrongPassword!2026' }
          });
        }
        assert.strictEqual(last.status, 423, last.raw);
        assert.strictEqual(last.body.code, 'ACCOUNT_LOCKED');

        // The lock must live in the database, not only in this process's memory,
        // otherwise a cold serverless instance would reset the counter.
        const db = getDatabaseService();
        const row = await db.getById(WORKSHEETS.ADMIN_USERS, 'USR-000003');
        const lockedUntil = Date.parse(row.lockedUntil || '');
        assert.ok(!Number.isNaN(lockedUntil), 'lockedUntil must be persisted');
        assert.ok(lockedUntil > Date.now(), 'lock window must be in the future');

        // Even the correct password is refused while the durable lock is open.
        const correct = await request('POST', '/api/auth/login', {
          body: { username: 'lock-admin', password: LOCK_PASSWORD }
        });
        assert.strictEqual(correct.status, 423, correct.raw);
        assert.strictEqual(correct.body.code, 'ACCOUNT_LOCKED');
      }
    },
    {
      name: 'security: deactivating an account rejects its existing session at once',
      fn: async () => {
        const login = await request('POST', '/api/auth/login', {
          body: { username: 'ops-admin', password: OPS_PASSWORD }
        });
        assert.strictEqual(login.status, 200, login.raw);
        const opsCookie = `gym_session=${login.body.token}`;

        const allowed = await request('GET', '/api/members', { cookie: opsCookie });
        assert.strictEqual(allowed.status, 200, allowed.raw);

        const db = getDatabaseService();
        await db.update(WORKSHEETS.ADMIN_USERS, 'USR-000002', { status: 'Inactive' });
        clearUserStateCache('USR-000002');

        const blocked = await request('GET', '/api/members', { cookie: opsCookie });
        assert.strictEqual(blocked.status, 401, 'a deactivated account must lose access');

        await db.update(WORKSHEETS.ADMIN_USERS, 'USR-000002', { status: 'Active' });
        clearUserStateCache('USR-000002');

        const restored = await request('GET', '/api/members', { cookie: opsCookie });
        assert.strictEqual(restored.status, 200, 'deactivation is state, not token destruction');
      }
    },
    {
      name: 'security: changing the password bumps sessionVersion and kills older sessions',
      fn: async () => {
        const login = await request('POST', '/api/auth/login', {
          body: { username: 'ops-admin', password: OPS_PASSWORD }
        });
        assert.strictEqual(login.status, 200, login.raw);
        const oldCookie = `gym_session=${login.body.token}`;

        const change = await request('POST', '/api/auth/change-password', {
          cookie: oldCookie,
          body: { currentPassword: OPS_PASSWORD, newPassword: 'TestPass!2026y' }
        });
        assert.strictEqual(change.status, 200, change.raw);
        assert.ok(change.body.token, 'a replacement token must be issued');

        const db = getDatabaseService();
        const row = await db.getById(WORKSHEETS.ADMIN_USERS, 'USR-000002');
        assert.strictEqual(Number(row.sessionVersion), 1, 'sessionVersion must be bumped');

        const oldUse = await request('GET', '/api/members', { cookie: oldCookie });
        assert.strictEqual(oldUse.status, 401, 'the pre-change token must be rejected');

        const newUse = await request('GET', '/api/members', {
          cookie: `gym_session=${change.body.token}`
        });
        assert.strictEqual(newUse.status, 200, 'the replacement token must work');
      }
    },
    {
      name: 'XSS-01: inline event handlers never interpolate data inside a quoted argument',
      fn: async () => {
        const ROOT = path.resolve(__dirname, '..');
        const files = [];
        for (const dir of ['admin', 'js']) {
          const abs = path.join(ROOT, dir);
          if (!fs.existsSync(abs)) continue;
          for (const name of fs.readdirSync(abs)) {
            if (/\.(html|js)$/i.test(name)) files.push(path.join(abs, name));
          }
        }
        for (const name of fs.readdirSync(ROOT)) {
          if (/\.html$/i.test(name)) files.push(path.join(ROOT, name));
        }

        // An inline handler builds a JavaScript string literal from the attribute
        // text. HTML escaping is useless there: &amp;#39; is decoded back to a quote
        // before the handler compiles, so `f('${value}')` is a code-injection sink.
        // Data must be emitted with jsArg(), which produces a JSON string literal.
        const HANDLER = /\bon(?:click|change|submit|input|keydown|keyup|load|error)="([^"]*)"/g;
        const offenders = [];

        for (const file of files) {
          const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
          lines.forEach((line, idx) => {
            HANDLER.lastIndex = 0;
            let match;
            while ((match = HANDLER.exec(line)) !== null) {
              if (/["']\s*\$\{/.test(match[1])) {
                offenders.push(`${path.relative(ROOT, file)}:${idx + 1}`);
              }
            }
          });
        }

        assert.deepStrictEqual(offenders, [],
          `unquoted-data handler interpolation at ${offenders.join(', ')}`);
      }
    },
    {
      name: 'XSS-02: jsArg() output cannot break out of the handler attribute',
      fn: async () => {
        const source = fs.readFileSync(path.resolve(__dirname, '..', 'js', 'main.js'), 'utf8');
        // Everything up to the toast module is self-contained: escapeHtml + jsArg.
        // The slice cuts through an opening comment block, so close it explicitly.
        const head = `${source.split('TOAST NOTIFICATION SYSTEM')[0]}\n*/\n`;
        const sandbox = { window: {} };
        vm.runInNewContext(head, sandbox);

        assert.strictEqual(typeof sandbox.window.jsArg, 'function', 'jsArg must be published');

        const hostile = "R'CP-0001\"><img src=x onerror=alert(1)></script>";
        const encoded = sandbox.window.jsArg(hostile);

        // The emitted attribute text must contain no raw quote, angle bracket or
        // ampersand-escaped-backslash sequence that could terminate the attribute.
        assert.ok(!/[<>"']/.test(encoded), `unsafe encoding: ${encoded}`);

        const decoded = encoded
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&');
        assert.strictEqual(JSON.parse(decoded), hostile, 'value must round-trip unchanged');
      }
    },
    {
      // SEC / soft-404: express.static is mounted on the application root, so any
      // source file that is not explicitly blocked becomes downloadable. On the
      // Vercel function bundle that included /api/index.js itself (the entry
      // point answered HTTP 200 with its own source).
      name: 'source files are never served over HTTP (SEC-01 static escape)',
      fn: async () => {
        const targets = [
          '/api/index.js',
          '/server/server.js',
          '/scripts/build-static.js',
          '/tests/api.test.js',
          '/package.json',
          '/README.md',
          '/.env'
        ];
        for (const target of targets) {
          const res = await request('GET', target);
          assert.strictEqual(res.status, 404, `${target} must 404, got ${res.status}`);
        }
        // Public scripts must still be delivered.
        const script = await request('GET', '/js/db.js');
        assert.strictEqual(script.status, 200, '/js/db.js must stay public');
      }
    },
    {
      name: 'per-member joinDate and expiryDate track individually (1st vs 15th) and update cleanly',
      fn: async () => {
        const m1 = await request('POST', '/api/members', {
          cookie,
          body: { name: 'Join First Member', phone: '+91 98251 11101', planId: 'monthly', feeAmount: 1500, joinDate: '2026-10-01' }
        });
        assert.strictEqual(m1.status, 201, m1.raw);
        assert.strictEqual(m1.body.member.joinDate, '2026-10-01');
        assert.strictEqual(m1.body.member.expiryDate, '2026-11-01');

        const m15 = await request('POST', '/api/members', {
          cookie,
          body: { name: 'Join Fifteenth Member', phone: '+91 98251 11115', planId: 'monthly', feeAmount: 1500, joinDate: '2026-10-15' }
        });
        assert.strictEqual(m15.status, 201, m15.raw);
        assert.strictEqual(m15.body.member.joinDate, '2026-10-15');
        assert.strictEqual(m15.body.member.expiryDate, '2026-11-15');

        const upd = await request('PUT', `/api/members/${m15.body.member.id}`, {
          cookie,
          body: { joinDate: '2026-10-16', expiryDate: '2026-11-16' }
        });
        assert.strictEqual(upd.status, 200, upd.raw);
        assert.strictEqual(upd.body.member.joinDate, '2026-10-16');
        assert.strictEqual(upd.body.member.expiryDate, '2026-11-16');
      }
    },
    {
      name: 'ReminderEngine selects end-date reminders based on each member expiryDate',
      fn: async () => {
        const ReminderEngine = require('../js/reminder-engine');
        const list = [
          { id: 'GYM-900001', name: 'Join 1st', email: 'm1@example.com', joinDate: '2026-10-01', expiryDate: '2026-11-01' },
          { id: 'GYM-900002', name: 'Join 15th', email: 'm15@example.com', joinDate: '2026-10-15', expiryDate: '2026-11-15' },
          { id: 'GYM-900003', name: 'Already Expired', email: 'exp@example.com', joinDate: '2026-09-15', expiryDate: '2026-10-15' }
        ];
        const res = ReminderEngine.calculateEligibleExpiryReminders(list, 7, true, '2026-10-28');
        const expSoonIds = res.expiringList.map(m => m.id);
        const expiredIds = res.expiredList.map(m => m.id);
        assert.deepStrictEqual(expSoonIds, ['GYM-900001'], 'only the 1st-joiner expires within 7d of Oct 28');
        assert.deepStrictEqual(expiredIds, ['GYM-900003'], 'expired member is flagged separately');
      }
    },
    {
      name: 'an unknown path answers 404 with the branded page',
      fn: async () => {
        const res = await request('GET', '/a-page-that-does-not-exist');
        assert.strictEqual(res.status, 404, 'unknown paths must not report 200');
        assert.ok(res.raw.includes('This page does not exist'), 'the 404 page must render');
      }
    },
    {
      name: 'no outbound email was dispatched during the suite',
      fn: async () => {
        assert.strictEqual(stubCalls.send, 0, 'the email provider must never be invoked in tests');
      }
    }
  ],
  cleanup: async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    try { if (fs.existsSync(TMP_DB)) fs.unlinkSync(TMP_DB); } catch (_) { /* best effort */ }
  }
};
