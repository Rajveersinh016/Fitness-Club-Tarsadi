/**
 * Fitness Club Tarsadi — Admin Password Reset & Recovery CLI
 * ========================================================
 * Allows server administrators to securely update/reset an admin password.
 *
 * Usage:
 *   node scripts/reset-admin-password.js <username> [newPassword]
 *   node scripts/reset-admin-password.js <username> --out <file>
 *
 * `--out` writes the generated password to a file (mode 0600) instead of
 * printing it, so the secret never lands in a terminal log, a CI transcript or
 * a chat message. Use it when an operator or an agent must rotate a password
 * without ever seeing it.
 */
'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../server/.env') });

const { getDatabaseService } = require('../server/services/database');
const { WORKSHEETS } = require('../server/config/constants');

async function resetPassword() {
  const args = process.argv.slice(2);

  // `--out <file>` keeps the secret out of stdout.
  const outIndex = args.indexOf('--out');
  const outFile = outIndex !== -1 ? args[outIndex + 1] : null;
  if (outIndex !== -1) {
    args.splice(outIndex, 2);
    if (!outFile) {
      console.error('❌ Error: --out requires a file path.');
      process.exit(1);
    }
  }

  const username = args[0] || 'admin';
  let newPassword = args[1];
  let wasGenerated = false;

  if (!newPassword) {
    newPassword = crypto.randomBytes(18).toString('base64url');
    wasGenerated = true;
  }

  if (newPassword.length < 8) {
    console.error('❌ Error: Password must be at least 8 characters.');
    process.exit(1);
  }

  const db = getDatabaseService();
  await db.initializeSpreadsheet();

  const users = await db.getAll(WORKSHEETS.ADMIN_USERS);
  const user = users.find(u => u.username.toLowerCase() === username.toLowerCase());

  if (!user) {
    console.error(`❌ Error: Admin user "${username}" was not found.`);
    process.exit(1);
  }

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(newPassword, salt);

  // Bumping sessionVersion revokes every token issued with the old password, and
  // clearing lockedUntil lifts any brute-force lock still in force.
  const nextVersion = (Number(user.sessionVersion) || 0) + 1;
  await db.update(WORKSHEETS.ADMIN_USERS, user.id, {
    passwordHash,
    sessionVersion: nextVersion,
    lockedUntil: '',
    updatedAt: new Date().toISOString()
  });

  console.log('========================================================');
  console.log(`✅ Admin password for "${username}" has been updated.`);
  if (wasGenerated && outFile) {
    const target = path.resolve(outFile);
    fs.writeFileSync(target, `${newPassword}\n`, { mode: 0o600 });
    console.log(`🔑 New password written to ${target} (not printed).`);
    console.log('⚠️  Move it into a password manager, then delete the file.');
  } else if (wasGenerated) {
    console.log(`🔑 NEW SECURE PASSWORD: ${newPassword}`);
    console.log('⚠️  Store this password in a secure password manager.');
  } else {
    console.log('Password updated successfully.');
  }
  console.log('========================================================');
}

resetPassword();

