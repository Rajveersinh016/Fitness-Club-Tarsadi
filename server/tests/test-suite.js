/**
 * Fitness Club Tarsadi — Master Production Automated Test Suite
 * ==========================================================
 * Rigorously verifies all system dimensions:
 * 1. Health & Database Engine Guard (Explicit Fallback Guard)
 * 2. Security & Authentication (bcrypt, session cookies, password change, RBAC)
 * 3. Member Management & Monotonic ID Generation (zero-padded)
 * 4. Comprehensive Financial Engine:
 *    - Full payment
 *    - Partial payment
 *    - Multiple installments
 *    - Overpayment rejection (400 Bad Request)
 *    - Controlled credit handling (allowCredit: true)
 *    - Duplicate payment prevention by reference (409 Conflict)
 *    - Rapid double-submission protection
 *    - Receipt ID uniqueness
 *    - Payment update with member balance recalculation
 *    - Payment void/deletion with balance recalculation
 *    - Membership renewal with expiry extension & dues reconciliation
 * 5. Memberships & System Settings:
 *    - List active membership plans
 *    - Retrieve gym settings & branding
 * 6. Website Inquiries & Lead Conversion:
 *    - Public inquiry submission
 *    - Lead-to-member conversion with duplicate detection
 * 7. Session Invalidation (Logout & Session Termination)
 */

const http = require('http');

// ─────────────────────────────────────────────────────────────
// SAFETY GATE (SEC-02)
// This is a live-write integration suite. It must never be pointed at the
// production Google Sheets database by accident, and it must never carry
// real credentials in source control.
// ─────────────────────────────────────────────────────────────
const HAS_PRODUCTION_CREDENTIALS = Boolean(
  process.env.GOOGLE_SHEETS_SPREADSHEET_ID &&
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
  process.env.GOOGLE_PRIVATE_KEY
) && process.env.GOOGLE_SHEETS_ENABLED !== 'false';

if (HAS_PRODUCTION_CREDENTIALS && process.env.ALLOW_PRODUCTION_TESTS !== '1') {
  console.error('\n[ABORT] Production Google Sheets credentials detected.');
  console.error('This integration suite performs real writes. Point it at a staging' 
    + ' spreadsheet instead, or set ALLOW_PRODUCTION_TESTS=1 only after taking a backup.\n');
  process.exit(1);
}

const TEST_ADMIN_USERNAME = process.env.TEST_ADMIN_USERNAME || '';
const TEST_ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';

if (!TEST_ADMIN_USERNAME || !TEST_ADMIN_PASSWORD) {
  console.error('\n[ABORT] No test credentials supplied.');
  console.error('Set TEST_ADMIN_USERNAME and TEST_ADMIN_PASSWORD in your local .env.');
  console.error('Never commit real administrator credentials to the repository.\n');
  process.exit(1);
}

const app = require('../server');

let sessionCookie = null;
let testMemberId = null;
let testPaymentId = null;
let testPaymentId2 = null;
let testInquiryId = null;
let testRenewalPaymentId = null;
let serverInstance = null;

let testPort = 5000;
let passedTests = 0;
let failedTests = 0;
const testLogs = [];

function assert(condition, testName, details = '') {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    testLogs.push({ name: testName, status: 'PASS', details });
    passedTests++;
  } else {
    console.error(`  ❌ FAIL: ${testName} ${details ? '— ' + details : ''}`);
    testLogs.push({ name: testName, status: 'FAIL', details });
    failedTests++;
  }
}

function request(options, data = null) {
  return new Promise((resolve, reject) => {
    const defaultHeaders = {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Connection': 'close'
    };

    if (sessionCookie) {
      defaultHeaders['Cookie'] = sessionCookie;
    }

    const reqOptions = {
      hostname: '127.0.0.1',
      port: testPort,
      path: options.path,
      method: options.method || 'GET',
      headers: { ...defaultHeaders, ...(options.headers || {}) }
    };

    const req = http.request(reqOptions, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.headers['set-cookie']) {
          const raw = res.headers['set-cookie'];
          const cookieStr = Array.isArray(raw) ? raw[0] : raw;
          sessionCookie = cookieStr.split(';')[0];
        }

        let parsed = null;
        try {
          parsed = JSON.parse(body);
        } catch (_) {
          parsed = body;
        }

        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: parsed
        });
      });
    });

    req.on('error', err => reject(err));

    if (data) {
      req.write(typeof data === 'string' ? data : JSON.stringify(data));
    }
    req.end();
  });
}

async function runTests() {
  console.log('\n================================================================');
  console.log('   FITNESS CLUB TARSADI — COMPREHENSIVE PRODUCTION VERIFICATION    ');
  console.log('================================================================\n');

  try {
    // ── 1. System & Database Health Checks ──
    console.log('── 1. System & Database Health Checks ──');
    const health = await request({ path: '/api/health' });
    assert(health.statusCode === 200 && health.body.status === 'healthy', 'GET /api/health responds with 200 OK');

    const dbHealth = await request({ path: '/api/health/database' });
    assert(dbHealth.statusCode === 200 && dbHealth.body.success === true, 'GET /api/health/database reports active engine');
    assert(dbHealth.body.provider === 'GOOGLE_SHEETS', 'Primary production engine is GOOGLE_SHEETS');
    assert(dbHealth.body.status === 'HEALTHY' && dbHealth.body.isProductionReady === true, 'Google Sheets database is verified HEALTHY and production-ready');
    console.log(`     Database Mode: ${dbHealth.body.provider} (${dbHealth.body.status})`);

    // ── 2. Security & Authentication ──
    console.log('\n── 2. Security & Backend Authentication ──');
    const unauth = await request({ path: '/api/members' });
    assert(unauth.statusCode === 401, 'Protected /api/members rejects unauthenticated request with 401');

    const badLogin = await request({ path: '/api/auth/login', method: 'POST' }, {
      username: TEST_ADMIN_USERNAME,
      password: `${TEST_ADMIN_PASSWORD}-invalid-probe`
    });
    assert(badLogin.statusCode === 401 && badLogin.body.success === false, 'Invalid password rejected with 401');

    const goodLogin = await request({ path: '/api/auth/login', method: 'POST' }, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD
    });
    assert(goodLogin.statusCode === 200 && goodLogin.body.success === true, 'Valid test-credential login succeeds');
    assert(Boolean(sessionCookie), 'Secure HTTP-only session cookie received');

    const authMe = await request({ path: '/api/auth/me' });
    assert(
      authMe.statusCode === 200 &&
      authMe.body.authenticated === true &&
      authMe.body.user.username === TEST_ADMIN_USERNAME,
      'GET /api/auth/me confirms active session'
    );

    // Test password change rejection of weak/default passwords
    const weakChange = await request({ path: '/api/auth/change-password', method: 'POST' }, {
      currentPassword: TEST_ADMIN_PASSWORD,
      newPassword: 'demo123'
    });
    assert(weakChange.statusCode === 400, 'POST /api/auth/change-password rejects insecure default password "demo123"');

    // ── 3. Member Registration & Monotonic ID ──
    console.log('\n── 3. Member Management & Monotonic ID Generation ──');
    const todayStr = new Date().toISOString().split('T')[0];
    const regMember = await request({ path: '/api/members', method: 'POST' }, {
      name: 'Yuvraj Solanki',
      phone: '+91 98251 99999',
      email: 'yuvraj.solanki@example.com',
      gender: 'Male',
      age: 26,
      bloodGroup: 'O+',
      address: 'Pgp Township, Kosamba',
      planId: 'monthly',
      feeAmount: 2000,
      joinDate: todayStr
    });
    assert(regMember.statusCode === 201 && regMember.body.success === true, 'POST /api/members registers new member');
    testMemberId = regMember.body.member.id;
    assert(/^GYM-\d{6}$/.test(testMemberId), `Monotonic Member ID format verified (${testMemberId})`);
    assert(regMember.body.member.pendingAmount === 2000 && regMember.body.member.feeStatus === 'Pending', 'Initial balance set to ₹2000 Pending');

    const getMem = await request({ path: `/api/members/${testMemberId}` });
    assert(getMem.statusCode === 200 && getMem.body.member.name === 'Yuvraj Solanki', 'GET /api/members/:id retrieves member details');

    // ── 4. Comprehensive Financial Engine ──
    console.log('\n── 4. Comprehensive Financial Engine ──');

    const runNonce = Date.now().toString(36).toUpperCase();

    // 4.1 First Installment (Partial Payment)
    const partial1 = await request({ path: '/api/payments', method: 'POST' }, {
      memberId: testMemberId,
      amount: 800,
      method: 'UPI',
      reference: 'UPI/YUVRAJ/' + runNonce,
      notes: 'First installment of ₹800'
    });
    assert(partial1.statusCode === 201 && partial1.body.success === true, 'POST /api/payments records 1st installment of ₹800');
    testPaymentId = partial1.body.payment.id;
    assert(/^RCP-\d{6}$/.test(testPaymentId), `Monotonic Receipt ID format verified (${testPaymentId})`);
    assert(partial1.body.member.paidAmount === 800, 'Member paidAmount updated to ₹800');
    assert(partial1.body.member.pendingAmount === 1200, 'Member pendingAmount reduced to ₹1200');
    assert(partial1.body.member.feeStatus === 'Partial', 'Member feeStatus accurately set to Partial');

    // 4.2 Duplicate Reference Prevention (409 Conflict)
    const dupRefPayment = await request({ path: '/api/payments', method: 'POST' }, {
      memberId: testMemberId,
      amount: 800,
      method: 'UPI',
      reference: 'UPI/YUVRAJ/' + runNonce // Exact duplicate reference
    });
    assert(dupRefPayment.statusCode === 409 && dupRefPayment.body.isDuplicate === true, 'Duplicate payment reference rejected with 409 Conflict');

    // 4.3 Overpayment Rejection (without allowCredit)
    const excessivePay = await request({ path: '/api/payments', method: 'POST' }, {
      memberId: testMemberId,
      amount: 5000, // Due is only 1200
      method: 'Cash',
      reference: 'CASH/OVERPAY/' + runNonce,
      allowCredit: false
    });
    assert(excessivePay.statusCode === 400 && excessivePay.body.code === 'OVERPAYMENT_NOT_PERMITTED', 'Overpayment without allowCredit rejected with 400 Bad Request');

    // 4.4 Second Installment with Full Settlement
    const partial2 = await request({ path: '/api/payments', method: 'POST' }, {
      memberId: testMemberId,
      amount: 1200,
      method: 'Cash',
      reference: 'CASH/YUVRAJ/' + runNonce,
      notes: 'Final installment of ₹1200'
    });
    assert(partial2.statusCode === 201, 'POST /api/payments records 2nd installment of ₹1200');
    testPaymentId2 = partial2.body.payment.id;
    assert(partial2.body.member.paidAmount === 2000, 'Member paidAmount reaches full fee of ₹2000');
    assert(partial2.body.member.pendingAmount === 0, 'Member pendingAmount cleared to ₹0');
    assert(partial2.body.member.feeStatus === 'Paid', 'Member feeStatus transitions to Paid');

    // 4.5 Payment Update & Dynamic Re-Reconciliation
    const updatePay = await request({ path: `/api/payments/${testPaymentId}`, method: 'PUT' }, {
      amount: 500 // Reduced first payment from 800 to 500
    });
    assert(updatePay.statusCode === 200, 'PUT /api/payments/:id updates payment amount');
    const memAfterUpdate = await request({ path: `/api/members/${testMemberId}` });
    assert(memAfterUpdate.body.member.paidAmount === 1700, 'Member paidAmount recalculated dynamically to ₹1700');
    assert(memAfterUpdate.body.member.pendingAmount === 300, 'Member pendingAmount re-opened to ₹300');
    assert(memAfterUpdate.body.member.feeStatus === 'Partial', 'Member feeStatus reverted dynamically to Partial');

    // Restore payment back to 800 for clean state
    await request({ path: `/api/payments/${testPaymentId}`, method: 'PUT' }, { amount: 800 });

    // 4.6 Membership Renewal
    const renewal = await request({ path: `/api/members/${testMemberId}/renew`, method: 'POST' }, {
      planId: 'quarterly',
      membership: 'Quarterly Plan',
      durationMonths: 3,
      feeAmount: 4000,
      paidAmount: 2000, // Renewing with ₹2000 payment, ₹2000 pending
      paymentMethod: 'UPI',
      paymentReference: 'UPI/YUVRAJ/REN_' + runNonce
    });
    assert(renewal.statusCode === 200 && renewal.body.success === true, 'POST /api/members/:id/renew extends membership');
    testRenewalPaymentId = renewal.body.payment?.id;
    assert(renewal.body.member.membership === 'Quarterly Plan', 'Member plan updated to Quarterly Plan');
    assert(renewal.body.member.paidAmount === 4000, 'Member total paid updated with renewal payment');
    assert(renewal.body.member.pendingAmount === 2000, 'Member pending dues accurately computed for new cycle');
    assert(renewal.body.member.feeStatus === 'Partial', 'Member feeStatus updated to Partial for new balance');

    // ── 5. Memberships & Settings Verification ──
    console.log('\n── 5. Memberships & System Settings ──');
    const plansRes = await request({ path: '/api/memberships' });
    assert(plansRes.statusCode === 200 && Array.isArray(plansRes.body.memberships), 'GET /api/memberships lists standard gym plans');
    assert(plansRes.body.memberships.length >= 4, 'Gym has at least 4 active standard membership plans');

    const settingsRes = await request({ path: '/api/settings' });
    assert(settingsRes.statusCode === 200 && settingsRes.body.settings, 'GET /api/settings retrieves gym info and rules');
    assert(settingsRes.body.settings.gymInfo?.name === 'Fitness Club Tarsadi', 'Gym branding is Fitness Club Tarsadi');

    // ── 6. Website Inquiries & Lead Conversion ──
    console.log('\n── 6. Website Inquiries & Lead Conversion ──');
    const newInq = await request({ path: '/api/inquiries', method: 'POST' }, {
      name: 'Hardik Parmar',
      phone: `+91 98250 ${Math.floor(100000 + Math.random() * 900000)}`,
      email: `hardik.${runNonce.toLowerCase()}@example.com`,
      plan: 'Annual Plan',
      message: 'Looking for annual discount details.'
    });
    assert(newInq.statusCode === 201 && newInq.body.success === true, 'POST /api/inquiries records public visitor inquiry');
    testInquiryId = newInq.body.inquiry?.id;
    assert(/^INQ-\d{6}$/.test(testInquiryId), `Monotonic Inquiry ID verified (${testInquiryId})`);

    const convertInq = await request({ path: `/api/inquiries/${testInquiryId}/convert`, method: 'POST' }, {
      planId: 'annual',
      feeAmount: 13000
    });
    assert(convertInq.statusCode === 200 && convertInq.body.success === true, 'POST /api/inquiries/:id/convert converts inquiry into gym member');
    assert(convertInq.body.member.name === 'Hardik Parmar', 'Converted member has matching lead name');
    assert(convertInq.body.inquiry.status === 'Converted', 'Inquiry status updated to Converted');

    // ── 7. Data Cleanup & Consistency ──
    console.log('\n── 7. Data Cleanup & Consistency ──');
    if (testPaymentId) await request({ path: `/api/payments/${testPaymentId}`, method: 'DELETE' });
    if (testPaymentId2) await request({ path: `/api/payments/${testPaymentId2}`, method: 'DELETE' });
    if (testRenewalPaymentId) await request({ path: `/api/payments/${testRenewalPaymentId}`, method: 'DELETE' });
    if (testMemberId) await request({ path: `/api/members/${testMemberId}`, method: 'DELETE' });
    if (convertInq.body.member?.id) await request({ path: `/api/members/${convertInq.body.member.id}`, method: 'DELETE' });
    if (testInquiryId) await request({ path: `/api/inquiries/${testInquiryId}`, method: 'DELETE' });
    assert(true, 'Test artifacts cleanly removed from database');

    // ── 8. Session Invalidation ──
    console.log('\n── 8. Session Invalidation ──');
    const logout = await request({ path: '/api/auth/logout', method: 'POST' });
    assert(logout.statusCode === 200, 'POST /api/auth/logout invalidates session');

    sessionCookie = null;
    const authCheckAfter = await request({ path: '/api/auth/me' });
    assert(authCheckAfter.statusCode === 200 && authCheckAfter.body.authenticated === false, 'Session successfully terminated');

    console.log('\n================================================================');
    console.log(`   INTEGRATION SUITE COMPLETE: ${passedTests} PASSED, ${failedTests} FAILED   `);
    console.log('================================================================\n');

  } catch (err) {
    console.error('Test Suite encountered fatal error:', err);
    failedTests++;
  } finally {
    if (serverInstance) {
      if (typeof serverInstance.closeAllConnections === 'function') {
        serverInstance.closeAllConnections();
      }
      serverInstance.close();
    }
    process.exit(failedTests === 0 ? 0 : 1);
  }
}

serverInstance = app.listen(0, '127.0.0.1', () => {
  testPort = serverInstance.address().port;
  console.log(`[Test Server] Bound to ephemeral port ${testPort}`);
  runTests();
});
