/**
 * Fitness Club Tarsadi — Membership Plan Controller
 */
'use strict';

const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { planPatch } = require('../utils/validation');

const MembershipController = {
  async getAll(req, res) {
    try {
      const db = getDatabaseService();
      const plans = await db.getAll(WORKSHEETS.MEMBERSHIPS);
      return res.json({ success: true, count: plans.length, memberships: plans });
    } catch (err) {
      console.error('[Memberships GetAll Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  async create(req, res) {
    try {
      const { id, name, durationMonths, price, feeAmount, features } = req.body;
      if (!name || !name.trim()) return res.status(400).json({ success: false, error: 'Plan name is required.' });

      const numericPrice = Number(price) || Number(feeAmount) || 0;
      const numDuration = Number(durationMonths) || 1;
      const db = getDatabaseService();
      let planId = id || null;

      if (planId) {
        // A client-supplied id must not overwrite or duplicate an existing plan.
        if (await db.getById(WORKSHEETS.MEMBERSHIPS, planId)) {
          return res.status(409).json({
            success: false,
            code: 'PLAN_EXISTS',
            error: `A membership plan with id "${planId}" already exists.`
          });
        }
      } else {
        // Retry a couple of times: generateUniqueId is read-then-increment and two
        // instances can compute the same candidate before either append lands.
        for (let attempt = 0; attempt < 3 && !planId; attempt++) {
          const candidate = await db.generateUniqueId(WORKSHEETS.MEMBERSHIPS);
          if (!(await db.getById(WORKSHEETS.MEMBERSHIPS, candidate))) planId = candidate;
        }
        if (!planId) {
          return res.status(503).json({
            success: false,
            code: 'ID_ALLOCATION_FAILED',
            error: 'Unable to allocate a plan id right now. Please retry.'
          });
        }
      }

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
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  },

  async update(req, res) {
    try {
      const { id } = req.params;
      const db = getDatabaseService();
      const existing = await db.getById(WORKSHEETS.MEMBERSHIPS, id);
      if (!existing) return res.status(404).json({ success: false, error: 'Plan not found.' });

      // Allow-list: a plan row must never accept arbitrary client fields
      // (createdAt, id, unknown props) — only the editable ones are applied.
      const { patch, errors } = planPatch(req.body || {});
      if (errors.length > 0) {
        return res.status(400).json({ success: false, error: errors.join(' '), code: 'VALIDATION_ERROR' });
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ success: false, error: 'No editable plan fields were supplied.', code: 'VALIDATION_ERROR' });
      }

      patch.updatedAt = new Date().toISOString();
      const updated = await db.update(WORKSHEETS.MEMBERSHIPS, existing.id, patch);
      return res.json({ success: true, membership: updated });
    } catch (err) {
      console.error('[Memberships Update Error]:', err);
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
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
      return res.status(500).json({ success: false, error: 'An internal server error occurred. Please retry.', code: 'SERVER_ERROR' });
    }
  }
};

module.exports = MembershipController;

