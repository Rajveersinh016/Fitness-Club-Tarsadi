/**
 * Fitness Club Tarsadi — System & Health Routes
 */
'use strict';

const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, SHEET_HEADERS } = require('../config/constants');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

// Worksheets that may be exported. AdminUsers is intentionally excluded: its
// password hashes must never leave the database in a downloadable file.
const BACKUP_SHEETS = Object.values(WORKSHEETS).filter(s => s !== WORKSHEETS.ADMIN_USERS);

// Worksheets a restore may write to. Administrative accounts can only be
// provisioned through the audited CLI, never through an HTTP payload.
const RESTORE_SHEETS = BACKUP_SHEETS;
const RESTORE_ITEM_LIMIT = 5000;

/** Keeps only columns that are part of the declared worksheet schema. */
function projectToSchema(sheetName, item) {
  const headers = SHEET_HEADERS[sheetName] || [];
  const out = {};
  for (const key of headers) {
    if (item[key] !== undefined) out[key] = item[key];
  }
  return out;
}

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
      service: 'Fitness Club Tarsadi Backend API',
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

    for (const sheetName of BACKUP_SHEETS) {
      backupData[sheetName] = await db.getAll(sheetName);
    }

    const backupPayload = {
      appName: 'Fitness Club Tarsadi',
      version: '2.1.0',
      exportedAt: new Date().toISOString(),
      exportedBy: req.user.username,
      excludedSheets: [WORKSHEETS.ADMIN_USERS],
      data: backupData
    };

    const filename = `fitness-club-tarsadi-backup-${new Date().toISOString().split('T')[0]}.json`;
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

    const validSheets = new Set(RESTORE_SHEETS);
    const db = getDatabaseService();
    const restoredCounts = {};
    const rejected = [];
    let processed = 0;

    for (const [sheetName, items] of Object.entries(restoreData)) {
      if (!validSheets.has(sheetName)) {
        rejected.push(sheetName);
        continue;
      }
      if (!Array.isArray(items)) continue;

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        processed += 1;
        if (processed > RESTORE_ITEM_LIMIT) {
          return res.status(413).json({
            success: false,
            error: `Restore payload exceeds the ${RESTORE_ITEM_LIMIT} record limit. Split the backup into smaller batches.`
          });
        }

        const key = item.id || item.memberId || item.key;
        if (!key || typeof key !== 'string') continue;

        const projected = projectToSchema(sheetName, item);
        if (Object.keys(projected).length === 0) continue;

        const existing = await db.getById(sheetName, key);
        if (existing) {
          await db.update(sheetName, existing.id || existing.key, projected);
        } else {
          await db.create(sheetName, projected);
        }
      }
      restoredCounts[sheetName] = items.length;
    }

    return res.json({
      success: true,
      message: 'Database restored successfully.',
      restoredCounts,
      ...(rejected.length ? { skippedSheets: rejected } : {})
    });
  } catch (err) {
    console.error('[Restore Error]:', err);
    return res.status(500).json({ success: false, error: 'Failed to restore database from provided backup.' });
  }
});

module.exports = router;
