const axios = require('axios');

async function runAudit() {
  const base = 'http://localhost:5000';
  let passed = 0;
  let failed = 0;

  function report(name, condition, details = '') {
    if (condition) {
      console.log('PASS:', name, details);
      passed++;
    } else {
      console.error('FAIL:', name, details);
      failed++;
    }
  }

  console.log('===========================================================');
  console.log('  FITNESS CLUB TARSADI — COMPREHENSIVE FULL SECURITY AUDIT  ');
  console.log('===========================================================\n');

  // 1. Health check
  try {
    const res = await axios.get(base + '/api/health', { timeout: 4000 });
    report('1. Health Check (Service & DB)', res.status === 200 && res.data.status === 'healthy', `Provider: ${res.data.provider}`);
  } catch (e) {
    report('1. Health Check (Service & DB)', false, e.message);
  }

  // 2. Unauthenticated GET /api/sync/all MUST return 401
  try {
    const res = await axios.get(base + '/api/sync/all', { timeout: 4000 });
    report('2. Unauth /api/sync/all protected', false, 'Unexpected status: ' + res.status);
  } catch (e) {
    report('2. Unauth /api/sync/all protected', e.response?.status === 401, 'Status: ' + (e.response?.status || e.message));
  }

  // 3. Blocklist: /package.json MUST return 404
  try {
    const res = await axios.get(base + '/package.json', { timeout: 4000 });
    report('3. Sensitive file /package.json blocked', false, 'Returned: ' + res.status);
  } catch (e) {
    report('3. Sensitive file /package.json blocked', e.response?.status === 404, 'Status: ' + (e.response?.status || e.message));
  }

  // 4. Blocklist: /server/server.js MUST return 404
  try {
    const res = await axios.get(base + '/server/server.js', { timeout: 4000 });
    report('4. Source file /server/server.js blocked', false, 'Returned: ' + res.status);
  } catch (e) {
    report('4. Source file /server/server.js blocked', e.response?.status === 404, 'Status: ' + (e.response?.status || e.message));
  }

  // 5. Blocklist: /data/sessions.json MUST return 404
  try {
    const res = await axios.get(base + '/data/sessions.json', { timeout: 4000 });
    report('5. Session file /data/sessions.json blocked', false, 'Returned: ' + res.status);
  } catch (e) {
    report('5. Session file /data/sessions.json blocked', e.response?.status === 404, 'Status: ' + (e.response?.status || e.message));
  }

  // 6. Admin static protection: GET /admin/dashboard.html without cookie MUST redirect (status 302)
  try {
    const res = await axios.get(base + '/admin/dashboard.html', { maxRedirects: 0, validateStatus: null, timeout: 4000 });
    report('6. Admin dashboard redirect unauth', res.status === 302 && res.headers.location === '/admin/login.html', 'Status: ' + res.status + ' -> ' + res.headers.location);
  } catch (e) {
    report('6. Admin dashboard redirect unauth', false, e.message);
  }

  // 7. Admin static protection: GET /admin/members.html without cookie MUST redirect (status 302)
  try {
    const res = await axios.get(base + '/admin/members.html', { maxRedirects: 0, validateStatus: null, timeout: 4000 });
    report('7. Admin members page redirect unauth', res.status === 302 && res.headers.location === '/admin/login.html', 'Status: ' + res.status + ' -> ' + res.headers.location);
  } catch (e) {
    report('7. Admin members page redirect unauth', false, e.message);
  }

  // 8. Public page: GET /admin/login.html MUST return 200
  try {
    const res = await axios.get(base + '/admin/login.html', { timeout: 4000 });
    report('8. Login page accessible', res.status === 200);
  } catch (e) {
    report('8. Login page accessible', false, e.message);
  }

  // 9. Public website: GET / and /membership.html MUST return 200
  try {
    const res1 = await axios.get(base + '/', { timeout: 4000 });
    const res2 = await axios.get(base + '/membership.html', { timeout: 4000 });
    report('9. Public website pages accessible', res1.status === 200 && res2.status === 200);
  } catch (e) {
    report('9. Public website pages accessible', false, e.message);
  }

  // 10. Public Membership Plans API: GET /api/memberships MUST return 200
  try {
    const res = await axios.get(base + '/api/memberships', { timeout: 4000 });
    report('10. Public Membership Plans API accessible', res.status === 200 && res.data.success === true, `Plans count: ${res.data.count || 0}`);
  } catch (e) {
    report('10. Public Membership Plans API accessible', false, e.message);
  }

  // 11. Unauthenticated API protections
  const protectedEndpoints = [
    { name: 'GET /api/members', path: '/api/members' },
    { name: 'GET /api/payments', path: '/api/payments' },
    { name: 'GET /api/inquiries', path: '/api/inquiries' },
    { name: 'GET /api/settings', path: '/api/settings' },
    { name: 'GET /api/email/status', path: '/api/email/status' },
    { name: 'GET /api/sms/status', path: '/api/sms/status' },
    { name: 'GET /api/backup', path: '/api/backup' }
  ];

  for (const ep of protectedEndpoints) {
    try {
      const res = await axios.get(base + ep.path, { timeout: 4000 });
      report(`11. Unauth ${ep.name} protected`, false, 'Returned 200 unexpectedly');
    } catch (e) {
      report(`11. Unauth ${ep.name} protected`, e.response?.status === 401, `HTTP ${e.response?.status || e.message}`);
    }
  }

  // 12. Login authentication flow
  let sessionCookie = '';
  try {
    const res = await axios.post(base + '/api/auth/login', {
      username: 'admin',
      password: 'Admin@J3Studio2026!'
    }, { timeout: 5000 });
    const setCookie = res.headers['set-cookie'];
    if (setCookie && setCookie[0]) {
      sessionCookie = setCookie[0].split(';')[0];
    }
    report('12. Admin login authentication', res.status === 200 && res.data.success === true, 'User: ' + res.data.user?.username);
  } catch (e) {
    report('12. Admin login authentication', false, e.response?.data?.error || e.message);
  }

  // 13. Authenticated GET /api/sync/all with session cookie MUST return 200 and data
  try {
    const res = await axios.get(base + '/api/sync/all', {
      headers: { Cookie: sessionCookie },
      timeout: 10000
    });
    report('13. Authenticated /api/sync/all accessible', res.status === 200 && Array.isArray(res.data.members), 'Members count: ' + (res.data.members ? res.data.members.length : 0));
  } catch (e) {
    report('13. Authenticated /api/sync/all accessible', false, e.response?.data?.error || e.message);
  }

  // 14. Authenticated access to /admin/dashboard.html MUST return 200
  try {
    const res = await axios.get(base + '/admin/dashboard.html', {
      headers: { Cookie: sessionCookie },
      timeout: 4000
    });
    report('14. Authenticated /admin/dashboard.html accessible', res.status === 200 && res.data.includes('Admin Dashboard'));
  } catch (e) {
    report('14. Authenticated /admin/dashboard.html accessible', false, e.message);
  }

  // 15. Authenticated access to protected APIs
  try {
    const resMembers = await axios.get(base + '/api/members', { headers: { Cookie: sessionCookie }, timeout: 5000 });
    const resSettings = await axios.get(base + '/api/settings', { headers: { Cookie: sessionCookie }, timeout: 5000 });
    const resEmail = await axios.get(base + '/api/email/status', { headers: { Cookie: sessionCookie }, timeout: 5000 });
    report('15. Authenticated APIs accessible (members, settings, email)', resMembers.status === 200 && resSettings.status === 200 && resEmail.status === 200);
  } catch (e) {
    report('15. Authenticated APIs accessible', false, e.response?.data?.error || e.message);
  }

  console.log('\n===========================================================');
  console.log(`AUDIT COMPLETE: ${passed} PASSED, ${failed} FAILED.`);
  console.log('===========================================================');
  process.exit(failed > 0 ? 1 : 0);
}

runAudit();
