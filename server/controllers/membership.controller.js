/**
 * J3 Fitness Studio — Membership Plan Controller
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');

const MembershipController = {
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      const plans = await db.getAll(WORKSHEETS.MEMBERSHIPS);
      return res.json({ success: true, count: plans.length, memberships: plans });
    } catch (err) {
      console.error('[Memberships GetAll Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  async create(req, res) {
    try {
      const { id, name, durationMonths, price, feeAmount, features } = req.body;
      if (!name || !name.trim()) return res.status(400).json({ success: false, error: 'Plan name is required.' });

      const numericPrice = Number(price) || Number(feeAmount) || 0;
      const numDuration = Number(durationMonths) || 1;
      const db = getDatabaseService();
      const planId = id || await db.generateUniqueId(WORKSHEETS.MEMBERSHIPS);
      const parsedFeatures = Array.isArray(features)
        ? features
        : (typeof features === 'string' ? features.split('\n').map(s => s.trim()).filter(Boolean) : []);

      const newPlan = await db.create(WORKSHEETS.MEMBERSHIPS, {
        id: planId,
        name: name.trim(),
        durationMonths: numDuration,
        price: numericPrice,
        feeAmount: numericPrice,
        features: parsedFeatures,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      return res.status(201).json({ success: true, membership: newPlan });
    } catch (err) {
      console.error('[Memberships Create Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.MEMBERSHIPS, id);
      if (!existing) return res.status(404).json({ success: false, error: 'Plan not found.' });

      const updates = { ...req.body };
      delete updates.id;
      if (updates.name) updates.name = updates.name.trim();
      if (updates.durationMonths !== undefined) updates.durationMonths = Number(updates.durationMonths) || 1;
      if (updates.price !== undefined) {
        updates.price = Number(updates.price) || 0;
        updates.feeAmount = updates.price;
      }
      if (updates.feeAmount !== undefined && updates.price === undefined) {
        updates.feeAmount = Number(updates.feeAmount) || 0;
        updates.price = updates.feeAmount;
      }
      if (updates.features && typeof updates.features === 'string') {
        updates.features = updates.features.split('\n').map(s => s.trim()).filter(Boolean);
      }

      updates.updatedAt = new Date().toISOString();
      const updated = await db.update(WORKSHEETS.MEMBERSHIPS, existing.id, updates);
      return res.json({ success: true, membership: updated });
    } catch (err) {
      console.error('[Memberships Update Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  },

  async delete(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.MEMBERSHIPS, id);
      if (!existing) return res.status(404).json({ success: false, error: 'Plan not found.' });

      await db.delete(WORKSHEETS.MEMBERSHIPS, existing.id);
      return res.json({ success: true, message: 'Membership plan deleted.' });
    } catch (err) {
      console.error('[Memberships Delete Error]:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  }
};

module.exports = MembershipController;

