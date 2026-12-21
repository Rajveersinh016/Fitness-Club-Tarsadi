/**
 * Fitness Club Tarsadi — Membership Routes
 */
'use strict';

const express = require('express');
const router = express.Router();
const MembershipController = require('../controllers/membership.controller');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

// Public can read plans for membership display
router.get('/', MembershipController.getAll);

// Only admin/manager can modify membership plans
router.post('/', requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), MembershipController.create);
router.put('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), MembershipController.update);
router.delete('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN), MembershipController.delete);

module.exports = router;

