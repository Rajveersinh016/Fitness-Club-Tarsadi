const axios = require('axios');

async function testAdvancedSecurity() {
  const base = 'http://localhost:5000';
  let passed = 0;
  let failed = 0;

  function report(name, condition, details = '') {
    if (condition) {
      console.log('✅ PASS:', name, details);
      passed++;
    } else {
      console.error('❌ FAIL:', name, details);
      failed++;
    }
  }

  console.log('================================================================');
  console.log('  TESTING ENTERPRISE-GRADE SECURITY & BRUTE-FORCE LOCKOUT       ');
  console.log('================================================================\n');

  // Test 1: Route guard returns 302 with Cache-Control: no-store
  try {
    const res = await axios.get(base + '/admin/dashboard.html', { maxRedirects: 0, validateStatus: null });
    const cacheCtrl = res.headers['cache-control'] || '';
    report('1. Admin Route Guard with no-store cache headers', 
      res.status === 302 && cacheCtrl.includes('no-store') && res.headers.location === '/admin/login.html',
      `Status: ${res.status}, Cache-Control: ${cacheCtrl}`
    );
  } catch (e) {
    report('1. Admin Route Guard with no-store cache headers', false, e.message);
  }

  // Test 2: Brute force lockout test on a test username
  const testUser = 'lockout_test_user';
  let lockedOut = false;
  for (let i = 1; i <= 6; i++) {
    try {
      const res = await axios.post(base + '/api/auth/login', {
        username: testUser,
        password: 'wrong_password_attempt'
      }, { validateStatus: null });

      if (i < 5) {
        if (res.status === 401 && res.data.remainingAttempts === (5 - i)) {
          // Expected failed attempt with warning
        }
      } else if (i === 5 || i === 6) {
        if (res.status === 423 && res.data.code === 'ACCOUNT_LOCKED') {
          lockedOut = true;
        }
      }
    } catch (e) {
      console.error('Lockout test error:', e.message);
    }
  }
  report('2. Account Lockout on 5 consecutive failed attempts', lockedOut, 'Account locked out with HTTP 423');

  // Test 3: Password complexity validation on change-password
  // First login with admin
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
    console.error('Admin login error:', e.message);
  }

  // Attempt weak password change (< 10 chars, missing special char)
  try {
    const res = await axios.post(base + '/api/auth/change-password', {
      currentPassword: 'Admin@J3Studio2026!',
      newPassword: 'weakpassword1'
    }, { headers: { Cookie: sessionCookie }, validateStatus: null });

    report('3. Password Complexity Enforcer rejects weak password',
      res.status === 400 && res.data.code === 'PASSWORD_TOO_WEAK',
      `Rejected with: "${res.data.error}"`
    );
  } catch (e) {
    report('3. Password Complexity Enforcer rejects weak password', false, e.message);
  }

  // Attempt dictionary/common password
  try {
    const res = await axios.post(base + '/api/auth/change-password', {
      currentPassword: 'Admin@J3Studio2026!',
      newPassword: 'demo123'
    }, { headers: { Cookie: sessionCookie }, validateStatus: null });

    report('4. Disallowed password rejection (demo123)',
      res.status === 400,
      `Rejected with: "${res.data.error}"`
    );
  } catch (e) {
    report('4. Disallowed password rejection (demo123)', false, e.message);
  }

  console.log('\n================================================================');
  console.log(`ADVANCED SECURITY VERIFICATION: ${passed} PASSED, ${failed} FAILED.`);
  console.log('================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

testAdvancedSecurity();
