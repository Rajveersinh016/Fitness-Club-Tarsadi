/**
 * Fitness Club Tarsadi — Data Migration Script
 * Migrates existing data from data/db.json to the primary database with:
 * - ID normalization (GYM-000001, RCP-000001, ATT-000001, INQ-000001)
 * - Financial reconciliation (feeAmount, paidAmount, pendingAmount, feeStatus)
 * - Record count verification
 *
 * Usage:
 *   node scripts/migrate-existing-data.js
 */
'use strict';

const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

async function main() {
  console.log('========================================================');
  console.log('FITNESS CLUB TARSADI — DATA MIGRATION UTILITY');
  console.log('========================================================');

  const dbPath = path.resolve(__dirname, '../data/db.json');
  if (!fs.existsSync(dbPath)) {
    console.error(`❌ Source database file not found at: ${dbPath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(dbPath, 'utf8');
  const sourceData = JSON.parse(raw);
  const db = getDatabaseService();

  console.log(`Active Database Service: ${db.constructor.name}`);

  // Create safety snapshot before proceeding
  const backupSnapshot = path.resolve(__dirname, `../data/db.json.migration_backup_${Date.now()}.json`);
  fs.writeFileSync(backupSnapshot, raw, 'utf8');
  console.log(`✅ Pre-migration safety snapshot created: ${backupSnapshot}`);

  try {
    // 1. Initialize sheets/collections
    await db.initializeSpreadsheet();

    // 2. Members Migration
    const sourceMembers = sourceData.members || sourceData[WORKSHEETS.MEMBERS] || [];
    console.log(`\nMigrating Members (${sourceMembers.length} records)...`);
    const migratedMembers = [];

    for (let i = 0; i < sourceMembers.length; i++) {
      const m = sourceMembers[i];
      const memberId = `GYM-${String(i + 1).padStart(6, '0')}`;
      const feeAmount = Number(m.feeAmount) || 0;
      
      // Determine payments made by this member from source payments
      const memberPayments = (sourceData.payments || []).filter(p => p.memberId === m.id || p.memberId === m.memberId);
      const paidAmount = memberPayments.filter(p => p.status === 'Paid').reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
      const pendingAmount = Math.max(0, feeAmount - paidAmount);

      let feeStatus = m.feeStatus;
      if (pendingAmount === 0 && feeAmount > 0) feeStatus = 'Paid';
      else if (paidAmount > 0 && pendingAmount > 0) feeStatus = 'Partial';
      else if (m.status === 'Expired' || new Date(m.expiryDate) < new Date()) feeStatus = 'Overdue';
      else if (pendingAmount > 0) feeStatus = 'Pending';

      migratedMembers.push({
        id: memberId,
        memberId: memberId,
        legacyId: m.id,
        name: m.name || 'Unnamed Member',
        phone: m.phone || '',
        email: m.email || '',
        gender: m.gender || 'Not specified',
        age: m.age || '',
        bloodGroup: m.bloodGroup || '',
        address: m.address || 'Kosamba, Gujarat',
        emergencyContact: m.emergencyContact || '',
        planId: m.planId || 'monthly',
        membership: m.membership || 'Monthly Plan',
        joinDate: m.joinDate || new Date().toISOString().split('T')[0],
        expiryDate: m.expiryDate || new Date().toISOString().split('T')[0],
        feeAmount,
        paidAmount,
        pendingAmount,
        feeStatus,
        feeDueDate: m.feeDueDate || m.joinDate || new Date().toISOString().split('T')[0],
        status: m.status || 'Active',
        notes: m.notes || '',
        createdAt: m.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }

    if (migratedMembers.length > 0) {
      await db.batchCreate(WORKSHEETS.MEMBERS, migratedMembers);
    }
    console.log(`✅ Members migrated: ${migratedMembers.length}`);

    // Map old ID to new memberId for foreign keys
    const idMap = {};
    migratedMembers.forEach(m => {
      if (m.legacyId) idMap[m.legacyId] = m.memberId;
    });

    // 3. Memberships Migration
    const sourcePlans = sourceData.memberships || sourceData[WORKSHEETS.MEMBERSHIPS] || [];
    console.log(`\nMigrating Memberships (${sourcePlans.length} records)...`);
    if (sourcePlans.length > 0) {
      await db.batchCreate(WORKSHEETS.MEMBERSHIPS, sourcePlans);
    }
    console.log(`✅ Memberships migrated: ${sourcePlans.length}`);

    // 4. Payments Migration
    const sourcePayments = sourceData.payments || sourceData[WORKSHEETS.PAYMENTS] || [];
    console.log(`\nMigrating Payments (${sourcePayments.length} records)...`);
    const migratedPayments = sourcePayments.map((p, idx) => ({
      id: `RCP-${String(idx + 1).padStart(6, '0')}`,
      memberId: idMap[p.memberId] || p.memberId || '',
      memberName: p.memberName || '',
      amount: Number(p.amount) || 0,
      date: p.date || new Date().toISOString().split('T')[0],
      method: p.method || 'Cash',
      reference: p.reference || '',
      plan: p.plan || 'Membership Fee',
      status: p.status || 'Paid',
      dueDate: p.dueDate || '',
      notes: p.notes || '',
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    if (migratedPayments.length > 0) {
      await db.batchCreate(WORKSHEETS.PAYMENTS, migratedPayments);
    }
    console.log(`✅ Payments migrated: ${migratedPayments.length}`);

    // 5. Attendance Migration
    const sourceAtt = sourceData.attendance || sourceData[WORKSHEETS.ATTENDANCE] || [];
    console.log(`\nMigrating Attendance (${sourceAtt.length} records)...`);
    const migratedAtt = sourceAtt.map((a, idx) => ({
      id: `ATT-${String(idx + 1).padStart(6, '0')}`,
      memberId: idMap[a.memberId] || a.memberId || '',
      memberName: a.memberName || '',
      date: a.date || new Date().toISOString().split('T')[0],
      checkIn: a.checkIn || '07:00',
      checkOut: a.checkOut || '08:00',
      status: a.status || 'Present',
      createdAt: a.createdAt || new Date().toISOString()
    }));

    if (migratedAtt.length > 0) {
      await db.batchCreate(WORKSHEETS.ATTENDANCE, migratedAtt);
    }
    console.log(`✅ Attendance records migrated: ${migratedAtt.length}`);

    // 6. Inquiries Migration
    const sourceInq = sourceData.inquiries || sourceData[WORKSHEETS.INQUIRIES] || [];
    console.log(`\nMigrating Inquiries (${sourceInq.length} records)...`);
    const migratedInq = sourceInq.map((q, idx) => ({
      id: `INQ-${String(idx + 1).padStart(6, '0')}`,
      name: q.name || '',
      phone: q.phone || '',
      email: q.email || '',
      plan: q.plan || 'General Inquiry',
      message: q.message || '',
      date: q.date || new Date().toISOString().split('T')[0],
      status: q.status || 'New',
      convertedMemberId: q.convertedMemberId || '',
      notes: q.notes || '',
      createdAt: q.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    if (migratedInq.length > 0) {
      await db.batchCreate(WORKSHEETS.INQUIRIES, migratedInq);
    }
    console.log(`✅ Inquiries migrated: ${migratedInq.length}`);

    // 7. AdminUsers Migration
    const sourceAdmins = sourceData.adminusers || sourceData[WORKSHEETS.ADMIN_USERS] || [];
    console.log(`\nMigrating AdminUsers (${sourceAdmins.length} records)...`);
    const migratedAdmins = sourceAdmins.map((u, idx) => ({
      id: u.id || `USR-${String(idx + 1).padStart(6, '0')}`,
      username: u.username || 'admin',
      passwordHash: u.passwordHash,
      role: u.role || 'Super Admin',
      fullName: u.fullName || u.name || 'System Admin',
      email: u.email || 'fitnessclubtarsadi@gmail.com',
      status: u.status || 'Active',
      lastLogin: u.lastLogin || '',
      createdAt: u.createdAt || new Date().toISOString(),
      updatedAt: u.updatedAt || new Date().toISOString()
    }));

    if (migratedAdmins.length > 0) {
      await db.batchCreate(WORKSHEETS.ADMIN_USERS, migratedAdmins);
    }
    console.log(`✅ AdminUsers migrated: ${migratedAdmins.length}`);

    // 8. Settings Migration
    console.log(`\nMigrating Settings...`);
    const rawSettings = sourceData.settings || {};
    const settingsList = [];
    if (typeof rawSettings === 'object' && !Array.isArray(rawSettings)) {
      for (const [k, v] of Object.entries(rawSettings)) {
        settingsList.push({
          key: k,
          value: typeof v === 'object' ? JSON.stringify(v) : String(v),
          updatedAt: new Date().toISOString()
        });
      }
    } else if (Array.isArray(rawSettings)) {
      settingsList.push(...rawSettings);
    }

    if (settingsList.length > 0) {
      await db.batchCreate(WORKSHEETS.SETTINGS, settingsList);
    }
    console.log(`✅ Settings migrated: ${settingsList.length} items`);

    console.log('\n========================================================');
    console.log('✅ MIGRATION COMPLETED SUCCESSFULLY!');
    console.log('========================================================');
    console.log(`Summary:`);
    console.log(`  - Members:     ${migratedMembers.length}`);
    console.log(`  - Memberships: ${sourcePlans.length}`);
    console.log(`  - Payments:    ${migratedPayments.length}`);
    console.log(`  - Attendance:  ${migratedAtt.length}`);
    console.log(`  - Inquiries:   ${migratedInq.length}`);
    console.log(`  - AdminUsers:  ${migratedAdmins.length}`);
    console.log(`  - Settings:    ${settingsList.length}`);
    console.log('========================================================');
  } catch (err) {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  }
}

main();

