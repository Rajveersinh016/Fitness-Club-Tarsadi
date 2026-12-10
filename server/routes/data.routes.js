/**
 * J3 Fitness Studio — REST Data Routes
 * Handles full CRUD operations, syncing, backup, and restore.
 */
'use strict';

const express = require('express');
const router = express.Router();
const db = require('../data/file-db');

// GET full database sync
router.get('/sync/all', async (req, res) => {
  try {
    const data = await db.readDb();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read database' });
  }
});

// Bulk update / sync an entire collection
router.post('/sync/:collection', async (req, res) => {
  try {
    const data = await db.readDb();
    const col = req.params.collection;
    data[col] = req.body;
    await db.writeDb(data);
    res.json({ success: true, count: Array.isArray(req.body) ? req.body.length : 1 });
  } catch (err) {
    res.status(500).json({ error: 'Failed to sync collection' });
  }
});

// Database Backup (JSON Export)
router.get('/backup', async (req, res) => {
  try {
    const data = await db.readDb(true);
    const backup = {
      version: 1,
      appName: 'J3 Fitness Studio',
      exportedAt: new Date().toISOString(),
      data
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="j3-fitness-backup-${new Date().toISOString().split('T')[0]}.json"`);
    res.json(backup);
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate backup' });
  }
});

// Database Restore (JSON Import)
router.post('/restore', async (req, res) => {
  try {
    const payload = req.body;
    const restoreData = payload.data ? payload.data : payload;

    if (!restoreData || typeof restoreData !== 'object') {
      return res.status(400).json({ error: 'Invalid backup format' });
    }

    // Required collections check
    const requiredKeys = ['members', 'payments', 'settings'];
    for (const k of requiredKeys) {
      if (restoreData[k] === undefined) {
        return res.status(400).json({ error: `Missing required collection: ${k}` });
      }
    }

    const currentDb = await db.readDb();
    const merged = {
      ...currentDb,
      ...restoreData,
      updatedAt: new Date().toISOString()
    };

    await db.writeDb(merged);
    res.json({
      success: true,
      message: 'Database restored successfully',
      memberCount: merged.members.length,
      paymentCount: merged.payments.length
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to restore database: ' + err.message });
  }
});

// GET all items in a collection
router.get('/:collection', async (req, res) => {
  try {
    const data = await db.readDb();
    const col = req.params.collection;
    if (data[col] === undefined) return res.status(404).json({ error: `Collection "${col}" not found` });
    res.json(data[col]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read database' });
  }
});

// GET a single item by ID from a collection
router.get('/:collection/:id', async (req, res) => {
  try {
    const data = await db.readDb();
    const { collection, id } = req.params;
    if (data[collection] === undefined) return res.status(404).json({ error: `Collection "${collection}" not found` });

    if (Array.isArray(data[collection])) {
      const item = data[collection].find(x => x.id === id || x.memberId === id);
      if (!item) return res.status(404).json({ error: 'Item not found' });
      res.json(item);
    } else {
      res.json(data[collection]);
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to read item' });
  }
});

// POST a new item to a collection
router.post('/:collection', async (req, res) => {
  try {
    const data = await db.readDb();
    const col = req.params.collection;
    if (data[col] === undefined) return res.status(404).json({ error: `Collection "${col}" not found` });

    const newItem = req.body;
    if (!newItem.id) {
      const prefix = col === 'members' ? 'GYM' : col === 'payments' ? 'RCP' : 'REC';
      if (col === 'members') {
        const nextNum = (data.members.length + 1).toString().padStart(3, '0');
        newItem.id = `GYM${nextNum}`;
      } else {
        newItem.id = db.generateId(prefix);
      }
    }

    newItem.createdAt = newItem.createdAt || new Date().toISOString();
    newItem.updatedAt = new Date().toISOString();

    if (Array.isArray(data[col])) {
      // Prevent duplicate ID
      const exists = data[col].some(x => x.id === newItem.id);
      if (exists) {
        return res.status(409).json({ error: `Item with ID ${newItem.id} already exists` });
      }
      data[col].push(newItem);
    } else {
      data[col] = { ...data[col], ...newItem };
    }

    // Optional audit log
    if (data.audit_log && Array.isArray(data.audit_log)) {
      data.audit_log.push({
        id: db.generateId('AUD'),
        action: `CREATE_${col.toUpperCase()}`,
        targetId: newItem.id,
        timestamp: new Date().toISOString()
      });
    }

    await db.writeDb(data);
    res.status(201).json(newItem);
  } catch (err) {
    res.status(500).json({ error: 'Failed to write to database: ' + err.message });
  }
});

// PUT (update) an existing item
router.put('/:collection/:id', async (req, res) => {
  try {
    const data = await db.readDb();
    const { collection, id } = req.params;
    if (data[collection] === undefined) return res.status(404).json({ error: `Collection "${collection}" not found` });

    if (Array.isArray(data[collection])) {
      const idx = data[collection].findIndex(item => item.id === id || item.memberId === id);
      if (idx === -1) return res.status(404).json({ error: 'Item not found' });

      data[collection][idx] = {
        ...data[collection][idx],
        ...req.body,
        id: data[collection][idx].id, // preserve ID
        updatedAt: new Date().toISOString()
      };

      if (data.audit_log && Array.isArray(data.audit_log)) {
        data.audit_log.push({
          id: db.generateId('AUD'),
          action: `UPDATE_${collection.toUpperCase()}`,
          targetId: id,
          timestamp: new Date().toISOString()
        });
      }

      await db.writeDb(data);
      res.json(data[collection][idx]);
    } else {
      data[collection] = { ...data[collection], ...req.body, updatedAt: new Date().toISOString() };
      await db.writeDb(data);
      res.json(data[collection]);
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to update item' });
  }
});

// DELETE an item
router.delete('/:collection/:id', async (req, res) => {
  try {
    const data = await db.readDb();
    const { collection, id } = req.params;
    if (data[collection] === undefined) return res.status(404).json({ error: `Collection "${collection}" not found` });

    if (Array.isArray(data[collection])) {
      const idx = data[collection].findIndex(item => item.id === id || item.memberId === id);
      if (idx === -1) return res.status(404).json({ error: 'Item not found' });

      data[collection].splice(idx, 1);

      if (data.audit_log && Array.isArray(data.audit_log)) {
        data.audit_log.push({
          id: db.generateId('AUD'),
          action: `DELETE_${collection.toUpperCase()}`,
          targetId: id,
          timestamp: new Date().toISOString()
        });
      }

      await db.writeDb(data);
      res.json({ success: true, deletedId: id });
    } else {
      res.status(400).json({ error: 'Cannot delete by ID on a non-array collection' });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete item' });
  }
});

module.exports = router;
