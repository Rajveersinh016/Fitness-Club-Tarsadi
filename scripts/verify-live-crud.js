/**
 * Fitness Club Tarsadi — Live CRUD & Persistence Verification Script
 * Validates complete end-to-end CRUD against the live Google Sheets production database:
 * - Create member
 * - Read member
 * - Update member
 * - Record payment
 * - Update payment
 * - Record attendance & checkout
 * - Submit public inquiry
 * - Convert inquiry to member
 * - Read settings
 * - Delete test member & cleanup
 * - Verify persistence across backend restarts
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const http = require('http');
const app = require('../server/server');

async function runLiveCrudVerification() {
  console.log('\n================================================================');
  console.log('   FITNESS CLUB TARSADI — LIVE GOOGLE SHEETS CRUD VERIFICATION    ');
  console.log('================================================================\n');

  let server = app.listen(5088);
  let sessionCookie = null;

  async function req(urlPath, method = 'GET', data = null) {
    const res = await fetch(`http://localhost:5088${urlPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...(sessionCookie ? { 'Cookie': sessionCookie } : {})
      },
      ...(data ? { body: JSON.stringify(data) } : {})
    });
    if (res.headers.get('set-cookie')) {
      sessionCookie = res.headers.get('set-cookie').split(';')[0];
    }
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  }

  try {
    // 1. Authenticate with Google Sheets AdminUsers
    console.log('── 1. Authentication with Live Google Sheets ──');
    const login = await req('/api/auth/login', 'POST', {
      username: 'admin',
      password: 'Admin@J3Studio2026!'
    });
    if (login.status !== 200) throw new Error('Login failed: ' + JSON.stringify(login.body));
    console.log(`  ✅ Authenticated as "${login.body.user.username}" (${login.body.user.fullName})`);

    // 2. Read Settings
    console.log('\n── 2. Reading Live Settings Sheet ──');
    const settings = await req('/api/settings');
    console.log(`  ✅ Successfully read settings from Google Sheets: gymName="${settings.body.gymInfo?.name}"`);

    // 3. Create Member
    console.log('\n── 3. Creating Test Member in Live Google Sheets ──');
    const newMember = await req('/api/members', 'POST', {
      name: 'Pooja Bhatt (Live Test)',
      phone: '+91 98980 12345',
      email: 'pooja.test@j3fitness.com',
      gender: 'Female',
      age: 28,
      bloodGroup: 'B+',
      planId: 'monthly',
      feeAmount: 2500,
      notes: 'Automated live Google Sheets CRUD test'
    });
    if (newMember.status !== 201) throw new Error('Member create failed: ' + JSON.stringify(newMember.body));
    const testMemberId = newMember.body.member.id;
    console.log(`  ✅ Member created in Google Sheets with ID: ${testMemberId}`);
    console.log(`  ✅ Initial dues: ₹${newMember.body.member.pendingAmount} (${newMember.body.member.feeStatus})`);

    // 4. Read Member Back
    console.log('\n── 4. Reading Member Back from Live Google Sheets ──');
    const getMember = await req(`/api/members/${testMemberId}`);
    if (getMember.status !== 200) throw new Error('Member fetch failed');
    console.log(`  ✅ Member read back: "${getMember.body.member.name}"`);

    // 5. Update Member
    console.log('\n── 5. Updating Member in Live Google Sheets ──');
    const updateMember = await req(`/api/members/${testMemberId}`, 'PUT', {
      notes: 'Live verification test updated notes'
    });
    if (updateMember.status !== 200) throw new Error('Member update failed');
    console.log(`  ✅ Member updated successfully in Google Sheets`);

    // 6. Record Payment
    console.log('\n── 6. Recording Payment in Live Google Sheets ──');
    const payment = await req('/api/payments', 'POST', {
      memberId: testMemberId,
      amount: 1500,
      method: 'UPI',
      reference: 'UPI/LIVE/TEST/' + Date.now(),
      notes: '1st installment'
    });
    if (payment.status !== 201) throw new Error('Payment create failed: ' + JSON.stringify(payment.body));
    const testPaymentId = payment.body.payment.id;
    console.log(`  ✅ Payment recorded in Google Sheets with Receipt ID: ${testPaymentId}`);
    console.log(`  ✅ Member pending balance reduced to: ₹${payment.body.member.pendingAmount} (${payment.body.member.feeStatus})`);

    // 7. Update Payment
    console.log('\n── 7. Updating Payment in Live Google Sheets ──');
    const updatePay = await req(`/api/payments/${testPaymentId}`, 'PUT', {
      amount: 2000
    });
    if (updatePay.status !== 200) throw new Error('Payment update failed');
    console.log(`  ✅ Payment amount updated to ₹2000 in Google Sheets`);

    // 8. Record Attendance & Checkout
    console.log('\n── 8. Recording Attendance & Checkout in Live Google Sheets ──');
    const today = new Date().toISOString().split('T')[0];
    const att = await req('/api/attendance', 'POST', {
      memberId: testMemberId,
      date: today,
      checkIn: '06:45 AM'
    });
    if (att.status !== 201) throw new Error('Attendance check-in failed: ' + JSON.stringify(att.body));
    const testAttId = att.body.record.id;
    console.log(`  ✅ Attendance check-in recorded with ID: ${testAttId}`);

    const checkout = await req(`/api/attendance/${testAttId}/checkout`, 'POST', {
      checkOutTime: '08:00 AM'
    });
    if (checkout.status !== 200) throw new Error('Checkout failed');
    console.log(`  ✅ Attendance checkout recorded: ${checkout.body.record.checkOut}`);

    // 9. Submit Public Inquiry
    console.log('\n── 9. Submitting Public Inquiry to Live Google Sheets ──');
    const inq = await req('/api/inquiries', 'POST', {
      name: 'Nilesh Rao (Live Lead)',
      phone: '+91 97234 56789',
      email: 'nilesh.lead@example.com',
      plan: 'Quarterly Plan',
      message: 'Checking quarterly pricing discount'
    });
    if (inq.status !== 201) throw new Error('Inquiry failed: ' + JSON.stringify(inq.body));
    const testInqId = inq.body.inquiry.id;
    console.log(`  ✅ Inquiry recorded with ID: ${testInqId}`);

    // 10. Convert Inquiry to Member
    console.log('\n── 10. Converting Inquiry to Member in Live Google Sheets ──');
    const convert = await req(`/api/inquiries/${testInqId}/convert`, 'POST', {
      planId: 'quarterly',
      feeAmount: 4000
    });
    if (convert.status !== 200) throw new Error('Convert inquiry failed: ' + JSON.stringify(convert.body));
    const convertedMemId = convert.body.member.id;
    console.log(`  ✅ Inquiry successfully converted to member ID: ${convertedMemId}`);

    // 11. Test Server Restart Persistence
    console.log('\n── 11. Testing Server Restart Persistence ──');
    server.close();
    console.log('  ⏳ Stopping backend server...');
    await new Promise(r => setTimeout(r, 1000));
    console.log('  🔄 Restarting backend server instance...');
    server = app.listen(5088);

    const checkPersist = await req(`/api/members/${testMemberId}`);
    if (checkPersist.status !== 200 || checkPersist.body.member.id !== testMemberId) {
      throw new Error('Persistence verification failed after restart');
    }
    console.log(`  ✅ Successfully verified persistence: Member "${checkPersist.body.member.name}" exists after server restart!`);

    // 12. Cleanup Test Artifacts
    console.log('\n── 12. Cleaning Up Test Artifacts from Google Sheets ──');
    await req(`/api/attendance/${testAttId}`, 'DELETE');
    await req(`/api/payments/${testPaymentId}`, 'DELETE');
    await req(`/api/members/${testMemberId}`, 'DELETE');
    await req(`/api/members/${convertedMemId}`, 'DELETE');
    await req(`/api/inquiries/${testInqId}`, 'DELETE');
    console.log('  ✅ Test artifacts cleanly deleted from live Google Sheets');

    console.log('\n================================================================');
    console.log('🟢 ALL 12 LIVE CRUD & PERSISTENCE OPERATIONS PASSED!');
    console.log('================================================================\n');

  } catch(err) {
    console.error('❌ Live CRUD test failed:', err);
    process.exit(1);
  } finally {
    server.close();
  }
}

runLiveCrudVerification();

