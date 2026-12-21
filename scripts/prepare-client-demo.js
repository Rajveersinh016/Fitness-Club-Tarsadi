/**
 * Fitness Club Tarsadi — Client Demo Preparation
 * ============================================
 * Prepares the live Google Sheets database for a client-facing walkthrough:
 *
 *   1. Resets AdminUsers to exactly one clean account with a known password.
 *   2. De-duplicates the Memberships plans worksheet.
 *   3. Replaces Members / Payments / Inquiries with a realistic demo dataset.
 *
 * All writes go through the configured database service (Google Sheets in
 * production), so the live admin panel immediately shows the new data.
 *
 * Usage:
 *   node scripts/prepare-client-demo.js                 # admin + demo data
 *   node scripts/prepare-client-demo.js --admin-only
 *   node scripts/prepare-client-demo.js --data-only
 *   node scripts/prepare-client-demo.js --password "MyPass@2026"
 *   node scripts/prepare-client-demo.js --wipe          # remove demo records only
 */

'use strict';

const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS, ROLES } = require('../server/config/constants');

const ARGS = process.argv.slice(2);
const HAS = flag => ARGS.includes(flag);
const ARG_VALUE = flag => {
  const idx = ARGS.indexOf(flag);
  return idx !== -1 ? ARGS[idx + 1] : null;
};

const MODE_WIPE = HAS('--wipe');
const MODE_ADMIN_ONLY = HAS('--admin-only');
const MODE_DATA_ONLY = HAS('--data-only');
const ADMIN_USERNAME = ARG_VALUE('--username') || 'admin';
const ADMIN_PASSWORD = ARG_VALUE('--password') || process.env.ADMIN_INITIAL_PASSWORD || '';
const ADMIN_EMAIL = ARG_VALUE('--email') || process.env.GMAIL_SMTP_USER || 'admin@fitnessclubtarsadi.com';
const ADMIN_NAME = 'Fitness Club Tarsadi Admin';

const PLANS = [
  { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500, features: ['Full Gym Access', 'Cardio & Strength'] },
  { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000, features: ['Full Gym Access', 'Locker Room'] },
  { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500, features: ['Full Gym Access', 'Personal Trainer Advice'] },
  { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000, features: ['Full Gym Access', 'All Amenities'] }
];

// Deterministic PRNG so repeated runs produce the same walkthrough data
function makeRandom(seed) {
  let state = seed;
  return function next() {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const rand = makeRandom(20261211);
const pick = list => list[Math.floor(rand() * list.length)];
const intBetween = (min, max) => min + Math.floor(rand() * (max - min + 1));

const TODAY = new Date('2026-12-11T00:00:00Z');

function toDateString(date) {
  return date.toISOString().split('T')[0];
}

function shiftDays(date, days) {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function addMonths(date, months) {
  const copy = new Date(date.getTime());
  copy.setUTCMonth(copy.getUTCMonth() + months);
  return copy;
}

// ── Demo dataset ────────────────────────────────────────────────
const FIRST_NAMES = [
  'Raj', 'Vaishali', 'Arjun', 'Priya', 'Rahul', 'Sneha', 'Vikram', 'Kavita', 'Mehul', 'Nisha',
  'Jayesh', 'Hetal', 'Kiran', 'Pooja', 'Manish', 'Riddhi', 'Chirag', 'Dhruvi', 'Bhavesh', 'Anjali',
  'Sagar', 'Krupa', 'Yash', 'Mitali', 'Hardik', 'Jinal', 'Rohan', 'Shruti', 'Nirav', 'Trupti',
  'Devang', 'Payal'
];
const LAST_NAMES = [
  'Patel', 'Desai', 'Shah', 'Naik', 'Chaudhari', 'Rana', 'Vaghela', 'Solanki', 'Bhatt', 'Mehta',
  'Joshi', 'Trivedi', 'Parmar', 'Rathod', 'Thakkar', 'Gajjar'
];
const AREAS = [
  'Pgp Township, Tarsadi', 'Kosamba Main Road', 'Station Road, Kosamba', 'Nava Bazaar, Tarsadi',
  'Sardar Chowk, Kosamba', 'V. S. Patel School Road, Tarsadi', 'GIDC Road, Kosamba', 'Bhatt Faliya, Tarsadi'
];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

function buildMembersAndPayments() {
  const members = [];
  const payments = [];
  let paymentSeq = 0;

  for (let i = 0; i < FIRST_NAMES.length; i++) {
    const plan = i % 6 === 5 ? PLANS[3] : i % 4 === 3 ? PLANS[2] : i % 3 === 2 ? PLANS[1] : PLANS[0];
    const statusRoll = rand();
    const target = statusRoll < 0.58 ? 'active' : statusRoll < 0.75 ? 'expiring' : 'expired';
    const planDays = plan.durationMonths * 30;

    let joinOffset;
    if (target === 'active') joinOffset = -intBetween(5, Math.max(6, planDays - 20));
    else if (target === 'expiring') joinOffset = -(planDays - intBetween(2, 12));
    else joinOffset = -(planDays + intBetween(4, 70));

    const joinDate = shiftDays(TODAY, joinOffset);
    const expiryDate = addMonths(joinDate, plan.durationMonths);

    const female = ['Vaishali', 'Priya', 'Sneha', 'Kavita', 'Nisha', 'Hetal', 'Pooja', 'Riddhi', 'Dhruvi', 'Anjali', 'Krupa', 'Mitali', 'Jinal', 'Shruti', 'Trupti', 'Payal', 'Kavita'].includes(FIRST_NAMES[i]);
    const name = `${FIRST_NAMES[i]} ${LAST_NAMES[(i * 5) % LAST_NAMES.length]}`;
    const memberId = `GYM-${String(i + 1).padStart(6, '0')}`;

    // Fee state drives the Accounts / Fees / Receipts screens
    const feeRoll = rand();
    let feeStatus;
    let paidRatio;
    let feeDueDate;
    if (feeRoll < 0.62) {
      feeStatus = 'Paid';
      paidRatio = 1;
      feeDueDate = joinDate;
    } else if (feeRoll < 0.80) {
      feeStatus = 'Partial';
      paidRatio = pick([0.4, 0.5, 0.6]);
      feeDueDate = shiftDays(TODAY, intBetween(3, 9));
    } else if (feeRoll < 0.92) {
      feeStatus = 'Pending';
      paidRatio = 0;
      feeDueDate = shiftDays(TODAY, pick([2, 4, 6, 8]));
    } else {
      feeStatus = 'Overdue';
      paidRatio = 0;
      feeDueDate = shiftDays(TODAY, -intBetween(2, 25));
    }

    // Expired members always look overdue on fees
    if (target === 'expired' && feeStatus !== 'Paid') {
      feeStatus = 'Overdue';
      feeDueDate = shiftDays(TODAY, -intBetween(3, 30));
    }

    const paidAmount = Math.round(plan.feeAmount * paidRatio);
    const pendingAmount = Math.max(0, plan.feeAmount - paidAmount);

    // One payment per member (cleared amount), plus a renewal payment for a few annual members
    const method = pick(['UPI', 'Cash', 'Card', 'UPI', 'UPI', 'Card']);
    if (paidAmount > 0) {
      paymentSeq += 1;
      payments.push({
        id: `RCP-${String(paymentSeq).padStart(6, '0')}`,
        memberId,
        memberName: name,
        amount: paidAmount,
        date: toDateString(joinDate),
        method,
        reference: method === 'Cash' ? '' : `${method === 'UPI' ? 'UPI' : 'CARD'}-${intBetween(10000000, 99999999)}`,
        plan: plan.name,
        status: 'Paid',
        dueDate: '',
        notes: paidRatio === 1 ? 'Full membership fee received' : `Part payment received (balance ₹${pendingAmount})`,
        createdAt: `${toDateString(joinDate)}T09:30:00.000Z`,
        updatedAt: `${toDateString(joinDate)}T09:30:00.000Z`
      });
    }

    members.push({
      id: memberId,
      memberId,
      name,
      phone: `9198${String(76000000 + i * 137731).slice(0, 8)}`,
      email: `${FIRST_NAMES[i].toLowerCase()}.${LAST_NAMES[(i * 5) % LAST_NAMES.length].toLowerCase()}@example.com`,
      gender: female ? 'Female' : 'Male',
      age: intBetween(19, 46),
      bloodGroup: BLOOD_GROUPS[i % BLOOD_GROUPS.length],
      address: `${pick(AREAS)}, Gujarat 394120`,
      emergencyContact: `9197${String(65000000 + i * 213457).slice(0, 8)}`,
      planId: plan.id,
      membership: plan.name,
      joinDate: toDateString(joinDate),
      expiryDate: toDateString(expiryDate),
      feeAmount: plan.feeAmount,
      paidAmount,
      pendingAmount,
      feeStatus,
      feeDueDate: toDateString(feeDueDate),
      status: expiryDate < TODAY ? 'Expired' : 'Active',
      notes: target === 'expiring' ? 'Renewal follow-up scheduled' : '',
      createdAt: `${toDateString(joinDate)}T09:30:00.000Z`,
      updatedAt: `${toDateString(TODAY)}T09:30:00.000Z`
    });
  }

  return { members, payments };
}

const INQUIRIES = [
  { name: 'Ajay Chauhan', phone: '919876501234', email: 'ajay.chauhan@example.com', plan: 'Monthly Plan', message: 'Wants to know the monthly fee and timings for evening batch.', status: 'New', dayOffset: -1 },
  { name: 'Falguni Pandya', phone: '919876505678', email: 'falguni.pandya@example.com', plan: 'Quarterly Plan', message: 'Asked about ladies-only batch timings and personal training.', status: 'New', dayOffset: -2 },
  { name: 'Mihir Bhatt', phone: '919876509012', email: 'mihir.bhatt@example.com', plan: 'Annual Plan', message: 'Comparing annual plan with half-yearly plan, wants a site visit.', status: 'Contacted', dayOffset: -4 },
  { name: 'Ripal Shah', phone: '919876503456', email: 'ripal.shah@example.com', plan: 'Half-Yearly Plan', message: 'Called regarding diet plan included with membership.', status: 'Contacted', dayOffset: -6 },
  { name: 'Sanjay Rathod', phone: '919876507890', email: 'sanjay.rathod@example.com', plan: 'Monthly Plan', message: 'Walk-in enquiry at reception, took a trial session.', status: 'Closed', dayOffset: -9 },
  { name: 'Komal Trivedi', phone: '919876504321', email: 'komal.trivedi@example.com', plan: 'Quarterly Plan', message: 'Enquired about student discount and locker facility.', status: 'Closed', dayOffset: -12 }
];

function buildInquiries() {
  return INQUIRIES.map((item, idx) => {
    const date = toDateString(shiftDays(TODAY, item.dayOffset));
    return {
      id: `INQ-${String(idx + 1).padStart(6, '0')}`,
      name: item.name,
      phone: item.phone,
      email: item.email,
      plan: item.plan,
      message: item.message,
      date,
      status: item.status,
      convertedMemberId: '',
      notes: item.status === 'Closed' ? 'Follow-up completed, joined later.' : '',
      createdAt: `${date}T11:15:00.000Z`,
      updatedAt: `${date}T11:15:00.000Z`
    };
  });
}

// ── Database helpers ────────────────────────────────────────────
async function clearWorksheet(db, sheetName, keepIds = []) {
  const rows = await db.getAll(sheetName);
  let removed = 0;
  for (const row of rows) {
    const key = row.id || row.memberId || row.key;
    if (!key || keepIds.includes(key)) continue;
    await db.delete(sheetName, row.id || key);
    removed += 1;
  }
  return removed;
}

async function resetAdminAccount(db) {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10) {
    throw new Error('Provide a strong password via --password "<Password>" or ADMIN_INITIAL_PASSWORD (min 10 chars).');
  }
  console.log('\n[1/3] Resetting administrator account…');
  const existing = await db.getAll(WORKSHEETS.ADMIN_USERS);
  for (const user of existing) {
    await db.delete(WORKSHEETS.ADMIN_USERS, user.id || user.username);
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, await bcrypt.genSalt(10));
  const now = new Date().toISOString();
  await db.create(WORKSHEETS.ADMIN_USERS, {
    id: 'USR-000001',
    username: ADMIN_USERNAME,
    passwordHash,
    role: ROLES.SUPER_ADMIN,
    fullName: ADMIN_NAME,
    email: ADMIN_EMAIL,
    status: 'Active',
    lastLogin: '',
    createdAt: now,
    updatedAt: now
  });

  console.log(`  ✅ Removed ${existing.length} existing account row(s)`);
  console.log(`  ✅ Admin account ready → username: ${ADMIN_USERNAME} | password: ${ADMIN_PASSWORD}`);
}

async function syncPlans(db) {
  console.log('\n[2/3] Normalising membership plans…');
  const existing = await db.getAll(WORKSHEETS.MEMBERSHIPS);
  const planIds = PLANS.map(p => p.id);
  await clearWorksheet(db, WORKSHEETS.MEMBERSHIPS, planIds);

  const existingIds = new Set(existing.map(p => p.id));
  const missing = PLANS.filter(p => !existingIds.has(p.id));
  if (missing.length) {
    const now = new Date().toISOString();
    await db.batchCreate(WORKSHEETS.MEMBERSHIPS, missing.map(p => ({ ...p, createdAt: now, updatedAt: now })));
  }
  console.log(`  ✅ Plans available: ${PLANS.map(p => p.name).join(', ')}`);
}

async function seedDemoData(db) {
  console.log('\n[3/3] Seeding demo members, payments and inquiries…');
  const removedMembers = await clearWorksheet(db, WORKSHEETS.MEMBERS);
  const removedPayments = await clearWorksheet(db, WORKSHEETS.PAYMENTS);
  const removedInquiries = await clearWorksheet(db, WORKSHEETS.INQUIRIES);
  console.log(`  ✅ Cleared old rows → members: ${removedMembers}, payments: ${removedPayments}, inquiries: ${removedInquiries}`);

  const { members, payments } = buildMembersAndPayments();
  const inquiries = buildInquiries();

  await db.batchCreate(WORKSHEETS.MEMBERS, members);
  await db.batchCreate(WORKSHEETS.PAYMENTS, payments);
  await db.batchCreate(WORKSHEETS.INQUIRIES, inquiries);

  const active = members.filter(m => m.status === 'Active').length;
  const dues = members.filter(m => m.pendingAmount > 0).length;
  console.log(`  ✅ Members: ${members.length} (${active} active, ${members.length - active} expired, ${dues} with pending fees)`);
  console.log(`  ✅ Payments: ${payments.length}`);
  console.log(`  ✅ Inquiries: ${inquiries.length}`);
}

async function wipeDemoData(db) {
  console.log('\nWiping demo records (members, payments, inquiries)…');
  const m = await clearWorksheet(db, WORKSHEETS.MEMBERS);
  const p = await clearWorksheet(db, WORKSHEETS.PAYMENTS);
  const i = await clearWorksheet(db, WORKSHEETS.INQUIRIES);
  console.log(`  ✅ Removed → members: ${m}, payments: ${p}, inquiries: ${i}`);
  console.log('  ℹ️  Administrator accounts and settings were left untouched.');
}

async function main() {
  const db = getDatabaseService();
  console.log('========================================================');
  console.log('FITNESS CLUB TARSADI — CLIENT DEMO PREPARATION');
  console.log('========================================================');
  console.log(`Database service: ${db.constructor.name}`);

  const health = await db.healthCheck();
  console.log(`Database status : ${health.status}`);
  if (health.status !== 'HEALTHY') {
    console.error('❌ Database is not healthy. Fix credentials before preparing the demo.');
    process.exit(1);
  }

  if (MODE_WIPE) {
    await wipeDemoData(db);
    return;
  }

  if (!MODE_DATA_ONLY) await resetAdminAccount(db);
  if (!MODE_ADMIN_ONLY) {
    await syncPlans(db);
    await seedDemoData(db);
  }

  console.log('\n========================================================');
  console.log('✅ DEMO DATA READY — open /admin/login.html and sign in.');
  console.log('========================================================');
}

main().catch(err => {
  console.error('❌ Preparation failed:', err.message || err);
  process.exit(1);
});
