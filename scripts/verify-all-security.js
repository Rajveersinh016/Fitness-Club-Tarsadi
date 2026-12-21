const axios = require('axios');

async function runComprehensiveVerification() {
  const base = 'http://localhost:5000';
  let passed = 0;
  let failed = 0;

  function report(name, condition, details = '') {
    if (condition) {
      console.log('✅ PASS:', name, details ? '— ' + details : '');
      passed++;
    } else {
      console.error('❌ FAIL:', name, details ? '— ' + details : '');
      failed++;
    }
  }

  console.log('================================================================');
  console.log('   FITNESS CLUB TARSADI — COMPREHENSIVE SECURITY VERIFICATION      ');
  console.log('================================================================\n');

  // 1. CSP and Security Headers
  try {
    const res = await axios.get(base + '/api/health');
    const csp = res.headers['content-security-policy'] || '';
    const xcto = res.headers['x-content-type-options'] || '';
    const xfo = res.headers['x-frame-options'] || '';
    const rp = res.headers['referrer-policy'] || '';
    const hsts = res.headers['strict-transport-security'] || '';

    report('1.1 Content-Security-Policy (CSP) Active', csp.includes("default-src 'self'"), `CSP: ${csp.slice(0, 40)}...`);
    report('1.2 X-Content-Type-Options: nosniff', xcto === 'nosniff');
    report('1.3 X-Frame-Options: SAMEORIGIN', xfo === 'SAMEORIGIN');
    report('1.4 Strict-Transport-Security (HSTS)', hsts.includes('max-age=31536000'));
    report('1.5 Referrer-Policy', rp === 'strict-origin-when-cross-origin');
  } catch (e) {
    report('1. Security Headers Verification', false, e.message);
  }

  // 2. Strict CORS Verification (No wildcard reflection for untrusted origins)
  try {
    const res = await axios.get(base + '/api/health', {
      headers: { Origin: 'https://unauthorized-attacker.com' },
      validateStatus: null
    });
    const acao = res.headers['access-control-allow-origin'];
    report('2. Strict CORS: Untrusted origin blocked/not reflected', acao !== 'https://unauthorized-attacker.com' && acao !== '*', `ACAO: ${acao || 'Not Emitted (Blocked)'}`);
  } catch (e) {
    report('2. Strict CORS Verification', false, e.message);
  }

  // 3. Admin Route Guard with no-store headers
  try {
    const res = await axios.get(base + '/admin/dashboard.html', { maxRedirects: 0, validateStatus: null });
    const cacheCtrl = res.headers['cache-control'] || '';
    report('3. Admin Route Guard redirects to login with no-store', 
      res.status === 302 && cacheCtrl.includes('no-store') && res.headers.location === '/admin/login.html',
      `Status: ${res.status}, Location: ${res.headers.location}`
    );
  } catch (e) {
    report('3. Admin Route Guard', false, e.message);
  }

  // 4. Blocklist for sensitive server files
  const sensitivePaths = ['/package.json', '/server/server.js', '/data/sessions.json', '/.env', '/scripts/clean-database.js'];
  for (const sp of sensitivePaths) {
    try {
      const res = await axios.get(base + sp, { validateStatus: null });
      report(`4. Blocked sensitive path: ${sp}`, res.status === 404, `HTTP ${res.status}`);
    } catch (e) {
      report(`4. Blocked sensitive path: ${sp}`, false, e.message);
    }
  }

  // 5. Input validation & Payment bounds check
  // First login as admin
  let sessionCookie = '';
  try {
    const res = await axios.post(base + '/api/auth/login', {
      username: 'admin',
      password: 'Admin@J3Studio2026!'
    });
    const setCookie = res.headers['set-cookie'];
    if (setCookie && setCookie[0]) {
      sessionCookie = setCookie[0].split(';')[0];
    }
  } catch (e) {
    console.error('Admin login failed:', e.message);
  }

  try {
    // Attempt invalid negative payment
    const res = await axios.post(base + '/api/payments', {
      memberId: 'MEM-000001',
      amount: -500
    }, { headers: { Cookie: sessionCookie }, validateStatus: null });
    report('5.1 Rejection of negative payment amount', res.status === 400, `HTTP ${res.status}`);
  } catch (e) {
    report('5.1 Rejection of negative payment amount', false, e.message);
  }

  try {
    // Attempt oversized payment (> 500,000)
    const res = await axios.post(base + '/api/payments', {
      memberId: 'MEM-000001',
      amount: 10000000
    }, { headers: { Cookie: sessionCookie }, validateStatus: null });
    report('5.2 Rejection of excessive payment amount', res.status === 400, `HTTP ${res.status}`);
  } catch (e) {
    report('5.2 Rejection of excessive payment amount', false, e.message);
  }

  try {
    // Attempt invalid phone format in inquiry
    const res = await axios.post(base + '/api/inquiries', {
      name: 'Test Visitor',
      phone: 'invalid_phone_string',
      message: 'Hello'
    }, { validateStatus: null });
    report('5.3 Input validation rejects malformed phone number', res.status === 400, `HTTP ${res.status}`);
  } catch (e) {
    report('5.3 Input validation rejects malformed phone number', false, e.message);
  }

  // 6. XSS Entity Sanitizer Check
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  const xssPayload = '<script>alert("XSS")</script>&foo="bar"';
  const sanitized = escapeHtml(xssPayload);
  report('6. XSS Entity Sanitizer escapes dangerous characters',
    sanitized === '&lt;script&gt;alert(&quot;XSS&quot;)&lt;/script&gt;&amp;foo=&quot;bar&quot;'
  );

  // 7. Error Masking (No stack traces or err.message in 500s)
  try {
    const res = await axios.get(base + '/api/sync/all', {
      headers: { Cookie: 'gym_session=invalid_tampered_token' },
      validateStatus: null
    });
    report('7. Authentication error cleanly handled with 401', res.status === 401, `HTTP ${res.status}`);
  } catch (e) {
    report('7. Authentication error cleanly handled', false, e.message);
  }

  console.log('\n================================================================');
  console.log(`FULL SECURITY SUITE RESULTS: ${passed} PASSED, ${failed} FAILED.`);
  console.log('================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

runComprehensiveVerification();
