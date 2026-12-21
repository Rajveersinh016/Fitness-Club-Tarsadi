/**
 * Fitness Club Tarsadi — Admin Account Creation / Reset Script
 * Securely hashes passwords using bcrypt and stores accounts in AdminUsers worksheet.
 *
 * Usage:
 *   node scripts/create-admin.js <username> <password> [role] [fullName] [email]
 *
 * Example:
 *   node scripts/create-admin.js admin admin123 "Super Admin" "Master Admin" "admin@fitnessclubtarsadi.com"
 */
'use strict';

const path = require('path');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS, ROLES } = require('../server/config/constants');

const crypto = require('crypto');

async function main() {
  const args = process.argv.slice(2);
  const username = args[0] || process.env.ADMIN_INITIAL_USERNAME || 'admin';
  let rawPassword = args[1] || process.env.ADMIN_INITIAL_PASSWORD;
  let wasGenerated = false;

  if (!rawPassword) {
    rawPassword = crypto.randomBytes(12).toString('base64url');
    wasGenerated = true;
  }

  const role = args[2] || ROLES.SUPER_ADMIN;
  const fullName = args[3] || 'Fitness Club Tarsadi Admin';
  const email = args[4] || 'admin@fitnessclubtarsadi.com';

  console.log('========================================================');
  console.log('FITNESS CLUB TARSADI — ADMIN USER PROVISIONING');
  console.log('========================================================');
  console.log(`Username:  ${username}`);
  console.log(`Role:      ${role}`);
  console.log(`Full Name: ${fullName}`);
  console.log(`Email:     ${email}`);
  if (wasGenerated) {
    console.log(`\n🔑 GENERATED SECURE PASSWORD: ${rawPassword}`);
    console.log('⚠️  Store this password in a secure password manager.');
  }

  if (rawPassword.length < 8) {
    console.error('❌ Error: Password must be at least 8 characters long.');
    process.exit(1);
  }

  const db = getDatabaseService();
  await db.initializeSpreadsheet();

  try {
    const existingUsers = await db.getAll(WORKSHEETS.ADMIN_USERS);
    const existingIndex = existingUsers.findIndex(u => u.username.toLowerCase() === username.toLowerCase());

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(rawPassword, salt);
    const now = new Date().toISOString();

    if (existingIndex >= 0) {
      const user = existingUsers[existingIndex];
      await db.update(WORKSHEETS.ADMIN_USERS, user.id, {
        passwordHash,
        role,
        fullName,
        email,
        status: 'Active',
        updatedAt: now
      });
      console.log(`\n✅ Successfully updated existing admin user: ${username} (ID: ${user.id})`);
    } else {
      const nextId = await db.generateUniqueId(WORKSHEETS.ADMIN_USERS);
      const newUser = await db.create(WORKSHEETS.ADMIN_USERS, {
        id: nextId,
        username,
        passwordHash,
        role,
        fullName,
        email,
        status: 'Active',
        lastLogin: null,
        createdAt: now,
        updatedAt: now
      });
      console.log(`\n✅ Successfully created new admin user: ${username} (ID: ${newUser.id})`);
    }

    console.log('Credentials are secure and ready for login.');
    console.log('========================================================');
  } catch (err) {
    console.error('❌ Error creating admin user:', err.message);
    process.exit(1);
  }
}

main();

