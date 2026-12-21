/**
 * Fitness Club Tarsadi — Database Reset Script
 * Resets database to clean initial state (0 members, 0 payments, 0 attendance).
 */
'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');

async function resetDb() {
  console.log('========================================');
  console.log('FITNESS CLUB TARSADI — RESET DATABASE');
  console.log('========================================\n');

  try {
    const db = getDatabaseService();
    console.log(`Resetting database engine: ${db.constructor.name}`);

    await db.initializeSpreadsheet();

    // Default clean memberships
    const defaultMemberships = [
      { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500, features: ['Full Gym Access', 'Strength & Cardio'] },
      { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000, features: ['Full Gym Access', 'Locker Room'] },
      { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500, features: ['Full Gym Access', 'Personal Advice'] },
      { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000, features: ['Full Gym Access', 'All Amenities'] }
    ];

    if (db.writeDb) {
      const cleanState = {
        [WORKSHEETS.MEMBERS]: [],
        [WORKSHEETS.MEMBERSHIPS]: defaultMemberships,
        [WORKSHEETS.PAYMENTS]: [],
        [WORKSHEETS.INQUIRIES]: [],
        [WORKSHEETS.REMINDERS]: [],
        [WORKSHEETS.MESSAGES]: [],
        [WORKSHEETS.SETTINGS]: [
          { key: 'gymInfo', value: JSON.stringify({ name: 'Fitness Club Tarsadi', address: 'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120', phone: '+91 99999 00000', currency: '₹' }) }
        ],
        [WORKSHEETS.ADMIN_USERS]: []
      };
      await db.writeDb(cleanState);
    }

    console.log('✅ Database reset to clean state.');
    console.log('   - Members:     0');
    console.log('   - Payments:    0');
    console.log('   - Attendance:  0');
    console.log('   - Inquiries:   0');
    console.log('   - Memberships: 4 default plans');
    console.log('\n========================================\n');
  } catch (err) {
    console.error('❌ Failed to reset database:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  resetDb();
}

module.exports = resetDb;
