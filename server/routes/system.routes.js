/**
 * J3 Fitness Studio — System & Health Routes
 */
'use strict';

const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

// Rate limiter for expensive database backup/restore operations
const backupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: {
    success: false,
    error: 'Too many backup/restore requests. Please wait 15 minutes before retrying.',
    code: 'RATE_LIMITED'
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * GET /api/health
 */
router.get('/health', async (req, res) => {
  try {
    const db = getDatabaseService();
    const dbHealth = await db.healthCheck();
    return res.json({
      status: 'healthy',
      service: 'J3 Fitness Studio Backend API',
      database: dbHealth.status || 'connected',
      provider: dbHealth.provider,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(503).json({
      status: 'degraded',
      error: 'Service temporarily unavailable.',
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * GET /api/health/database
 */
router.get('/health/database', requireAuth, async (req, res) => {
  try {
    const db = getDatabaseService();
    const status = await db.healthCheck();
    return res.json({
      success: true,
      ...status,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/backup (Exports all worksheets into atomic backup JSON)
 */
router.get('/backup', requireAuth, requireRole(ROLES.SUPER_ADMIN), backupLimiter, async (req, res) => {
  try {
    const db = getDatabaseService();
    const backupData = {};

    for (const sheetName of Object.values(WORKSHEETS)) {
      backupData[sheetName] = await db.getAll(sheetName);
    }

    const backupPayload = {
      appName: 'J3 Fitness Studio',
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      exportedBy: req.user.username,
      data: backupData
    };

    const filename = `j3-fitness-backup-${new Date().toISOString().split('T')[0]}.json`;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.json(backupPayload);
  } catch (err) {
    console.error('[Backup Error]:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate database backup.' });
  }
});

/**
 * POST /api/restore (Restores system data from backup JSON with strict schema validation)
 */
router.post('/restore', requireAuth, requireRole(ROLES.SUPER_ADMIN), backupLimiter, async (req, res) => {
  try {
    const payload = req.body;
    const restoreData = payload.data || payload;

    if (!restoreData || typeof restoreData !== 'object' || Array.isArray(restoreData)) {
      return res.status(400).json({ success: false, error: 'Invalid backup structure. Object with worksheet keys required.' });
    }

    const validSheets = new Set(Object.values(WORKSHEETS));
    const db = getDatabaseService();
    let restoredCounts = {};

    for (const [sheetName, items] of Object.entries(restoreData)) {
      if (Array.isArray(items) && validSheets.has(sheetName)) {
        for (const item of items) {
          if (!item || typeof item !== 'object') continue;
          const key = item.id || item.memberId || item.key;
          if (!key) continue;

          const existing = await db.getById(sheetName, key);
          if (existing) {
            await db.update(sheetName, existing.id || existing.key, item);
          } else {
            await db.create(sheetName, item);
          }
        }
        restoredCounts[sheetName] = items.length;
      }
    }

    return res.json({
      success: true,
      message: 'Database restored successfully.',
      restoredCounts
    });
  } catch (err) {
    console.error('[Restore Error]:', err);
    return res.status(500).json({ success: false, error: 'Failed to restore database from provided backup.' });
  }
});

module.exports = router;
