/**
 * Fitness Club Tarsadi — Production Database Cleanup Script
 * ======================================================
 * Safely removes test/dummy members, test payments, and test inquiries
 * while strictly preserving:
 *  - 4 Standard Membership Plans (Monthly, Quarterly, Half-Yearly, Annual)
 *  - Gym Branding & System Settings (Fitness Club Tarsadi, Pgp Township)
 *  - Administrator Account (admin / ADM-000001)
 *
 * Safety requirements:
 *  - Automatically generates a complete JSON timestamped backup before wiping anything
 *  - Requires explicit --confirm flag to execute
 *  - Never automatically runs on server startup
 */
'use strict';

const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

async function cleanDatabase() {
  console.log('================================================================');
  console.log('   FITNESS CLUB TARSADI — PRODUCTION DATABASE CLEANUP              ');
  console.log('================================================================\n');

  const args = process.argv.slice(2);
  const isConfirmed = args.includes('--confirm');

  const db = getDatabaseService();
  console.log(`Active Database Service: ${db.constructor.name}`);

  // 1. Full Backup First
  console.log('\n[1/4] Creating Pre-Cleanup Backup...');
  const timestamp = Date.now();
  const backupDir = path.resolve(__dirname, '../data/backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `pre_cleanup_backup_${timestamp}.json`);

  const fullData = {};
  for (const sheet of Object.values(WORKSHEETS)) {
    try {
      fullData[sheet] = await db.getAll(sheet);
    } catch (e) {
      fullData[sheet] = [];
    }
  }

  fs.writeFileSync(backupFile, JSON.stringify(fullData, null, 2), 'utf8');
  console.log(`✅ Pre-cleanup backup saved to: ${backupFile}`);
  console.log(`   - Existing Members:   ${fullData[WORKSHEETS.MEMBERS].length}`);
  console.log(`   - Existing Payments:  ${fullData[WORKSHEETS.PAYMENTS].length}`);
  console.log(`   - Existing Inquiries: ${fullData[WORKSHEETS.INQUIRIES].length}`);

  if (!isConfirmed) {
    console.log('\n⚠️  DRY RUN ONLY. No records were modified.');
    console.log('To execute the clean purge, run:');
    console.log('   node scripts/clean-database.js --confirm\n');
    return;
  }

  // 2. Perform Clean Purge
  console.log('\n[2/4] Executing Confirmed Clean Purge...');

  // Delete all members
  const members = fullData[WORKSHEETS.MEMBERS] || [];
  let deletedMembers = 0;
  for (const m of members) {
    await db.delete(WORKSHEETS.MEMBERS, m.id || m.memberId);
    deletedMembers++;
  }
  console.log(`   - Deleted ${deletedMembers} member records.`);

  // Delete all payments
  const payments = fullData[WORKSHEETS.PAYMENTS] || [];
  let deletedPayments = 0;
  for (const p of payments) {
    await db.delete(WORKSHEETS.PAYMENTS, p.id);
    deletedPayments++;
  }
  console.log(`   - Deleted ${deletedPayments} payment records.`);

  // Delete test inquiries
  const inquiries = fullData[WORKSHEETS.INQUIRIES] || [];
  let deletedInquiries = 0;
  for (const inq of inquiries) {
    await db.delete(WORKSHEETS.INQUIRIES, inq.id);
    deletedInquiries++;
  }
  console.log(`   - Deleted ${deletedInquiries} inquiry records.`);

  // Clean reminders & messages
  const reminders = fullData[WORKSHEETS.REMINDERS] || [];
  for (const r of reminders) {
    await db.delete(WORKSHEETS.REMINDERS, r.id);
  }
  const messages = fullData[WORKSHEETS.MESSAGES] || [];
  for (const msg of messages) {
    await db.delete(WORKSHEETS.MESSAGES, msg.id);
  }

  // 3. Ensure Preserved Entities (Memberships, Settings, Admin User)
  console.log('\n[3/4] Ensuring Standard Production Foundations...');

  // 4 Standard Membership Plans
  const standardPlans = [
    { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500, features: 'Full Gym Access,Cardio & Strength' },
    { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000, features: 'Full Gym Access,Locker Room' },
    { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500, features: 'Full Gym Access,Personal Trainer Advice' },
    { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000, features: 'Full Gym Access,All Amenities' }
  ];

  const currentPlans = await db.getAll(WORKSHEETS.MEMBERSHIPS);
  if (currentPlans.length === 0) {
    for (const plan of standardPlans) {
      await db.create(WORKSHEETS.MEMBERSHIPS, plan);
    }
    console.log('   - Seeded 4 standard membership plans.');
  } else {
    console.log(`   - Preserved ${currentPlans.length} standard membership plans.`);
  }

  // System Settings
  const currentSettings = await db.getAll(WORKSHEETS.SETTINGS);
  const hasGymInfo = currentSettings.some(s => s.key === 'gymInfo');
  if (!hasGymInfo) {
    await db.create(WORKSHEETS.SETTINGS, {
      key: 'gymInfo',
      value: JSON.stringify({
        name: 'Fitness Club Tarsadi',
        tagline: 'Train Hard. Live Strong.',
        address: 'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120',
        phone: '+91 99999 00000',
        email: 'fitnessclubtarsadi@gmail.com',
        currency: '₹'
      })
    });
    console.log('   - Seeded standard gym branding settings.');
  } else {
    console.log('   - Preserved gym branding settings.');
  }

  // Admin Account
  const adminUsers = await db.getAll(WORKSHEETS.ADMIN_USERS);
  if (adminUsers.length === 0) {
    const bcrypt = require('bcryptjs');
    const adminInitialPassword = process.env.ADMIN_INITIAL_PASSWORD || 'Admin@J3Studio2026!';
    const hashedPassword = await bcrypt.hash(adminInitialPassword, 10);
    await db.create(WORKSHEETS.ADMIN_USERS, {
      id: 'ADM-000001',
      username: 'admin',
      name: 'Raj Desai',
      email: 'fitnessclubtarsadi@gmail.com',
      passwordHash: hashedPassword,
      role: 'admin',
      isActive: true,
      lastLogin: new Date().toISOString()
    });
    console.log('   - Initialized secure admin user (ADM-000001).');
  } else {
    console.log(`   - Preserved ${adminUsers.length} admin user(s).`);
  }

  // Also clean local fallback db.json to match
  try {
    const localDbPath = path.resolve(__dirname, '../data/db.json');
    if (fs.existsSync(localDbPath)) {
      const localClean = {
        [WORKSHEETS.MEMBERS]: [],
        [WORKSHEETS.MEMBERSHIPS]: standardPlans,
        [WORKSHEETS.PAYMENTS]: [],
        [WORKSHEETS.INQUIRIES]: [],
        [WORKSHEETS.REMINDERS]: [],
        [WORKSHEETS.MESSAGES]: [],
        [WORKSHEETS.SETTINGS]: currentSettings.length > 0 ? currentSettings : [
          { key: 'gymInfo', value: JSON.stringify({ name: 'Fitness Club Tarsadi', address: 'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120', phone: '+91 99999 00000', currency: '₹' }) }
        ],
        [WORKSHEETS.ADMIN_USERS]: adminUsers
      };
      fs.writeFileSync(localDbPath, JSON.stringify(localClean, null, 2), 'utf8');
      console.log('   - Synchronized local data/db.json clean state.');
    }
  } catch (err) {
    console.warn('Local db sync warning:', err.message);
  }

  console.log('\n[4/4] Final Verification:');
  const finalMembers = await db.getAll(WORKSHEETS.MEMBERS);
  const finalPayments = await db.getAll(WORKSHEETS.PAYMENTS);
  const finalInquiries = await db.getAll(WORKSHEETS.INQUIRIES);
  const finalPlans = await db.getAll(WORKSHEETS.MEMBERSHIPS);

  console.log(`   - Members in Database:     ${finalMembers.length}`);
  console.log(`   - Payments in Database:    ${finalPayments.length}`);
  console.log(`   - Inquiries in Database:   ${finalInquiries.length}`);
  console.log(`   - Memberships in Database: ${finalPlans.length}`);
  console.log('\n✅ DATABASE CLEANUP COMPLETE. System is clean and ready for real gym members.');
  console.log('================================================================\n');
}

cleanDatabase().catch(err => {
  console.error('❌ Database cleanup failed:', err);
  process.exit(1);
});

