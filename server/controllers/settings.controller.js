/**
 * Fitness Club Tarsadi — Settings Controller
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');

const SettingsController = {
  async getSettings(req, res) {
    try {
      const db = getDatabaseService();
      const rows = await db.getAll(WORKSHEETS.SETTINGS);
      const settingsObj = {};

      rows.forEach(r => {
        if (r.key) {
          let val = r.value;
          if (typeof val === 'string' && (val.startsWith('{') || val.startsWith('['))) {
            try { val = JSON.parse(val); } catch (_) {}
          }
          settingsObj[r.key] = val;
        }
      });

      return res.json({ success: true, settings: settingsObj });
    } catch (err) {
      console.error('[Settings Get Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  async updateSettings(req, res) {
    try {
      const payload = req.body || {};
      const db = getDatabaseService();
      const now = new Date().toISOString();

      for (const [key, value] of Object.entries(payload)) {
        const existing = await db.getById(WORKSHEETS.SETTINGS, key);
        const serializedValue = typeof value === 'object' ? JSON.stringify(value) : String(value);

        if (existing) {
          await db.update(WORKSHEETS.SETTINGS, key, {
            value: serializedValue,
            updatedAt: now
          });
        } else {
          await db.create(WORKSHEETS.SETTINGS, {
            key,
            value: serializedValue,
            updatedAt: now
          });
        }
      }

      return res.json({ success: true, message: 'Settings saved successfully.' });
    } catch (err) {
      console.error('[Settings Update Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  }
};

module.exports = SettingsController;

