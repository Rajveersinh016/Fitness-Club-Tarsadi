/**
 * Fitness Club Tarsadi — Test User Seeding Script
 * Inserts realistic test users using the primary Database Service with duplicate protection.
 */
'use strict';

const fs = require('fs').promises;
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');

async function seedTestUsers() {
  console.log('========================================');
  console.log('FITNESS CLUB TARSADI — TEST USER SEED');
  console.log('========================================\n');

  const seedFile = path.join(__dirname, '../../data/test-users.json');

  try {
    const rawSeed = await fs.readFile(seedFile, 'utf8');
    const parsed = JSON.parse(rawSeed);
    const users = parsed.users || parsed.members || [];

    if (!Array.isArray(users) || users.length === 0) {
      console.error('❌ Error: No valid test users found in data/test-users.json');
      process.exit(1);
    }

    const db = getDatabaseService();
    console.log(`Using Database Engine: ${db.constructor.name}`);

    const existingMembers = await db.getAll(WORKSHEETS.MEMBERS);
    let inserted = 0;
    let skipped = 0;

    for (const user of users) {
      if (!user.name || !user.phone) {
        continue;
      }

      const cleanPhone = String(user.phone).replace(/\D/g, '');
      const exists = existingMembers.some(m =>
        (m.phone && String(m.phone).replace(/\D/g, '') === cleanPhone) ||
        (m.email && user.email && m.email.toLowerCase() === user.email.toLowerCase())
      );

      if (exists) {
        skipped++;
        continue;
      }

      const newId = await db.generateUniqueId(WORKSHEETS.MEMBERS);
      await db.create(WORKSHEETS.MEMBERS, {
        ...user,
        id: newId,
        memberId: newId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      inserted++;
    }

    console.log(`✅ Test User Seed Complete:`);
    console.log(`   - Inserted: ${inserted}`);
    console.log(`   - Skipped (existing): ${skipped}`);
    console.log('========================================\n');
  } catch (err) {
    console.error('❌ Failed to seed test users:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  seedTestUsers();
}

module.exports = seedTestUsers;
