/**
 * Fitness Club Tarsadi — Settings Routes
 */
'use strict';

const express = require('express');
const router = express.Router();
const SettingsController = require('../controllers/settings.controller');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

router.get('/', requireAuth, SettingsController.getSettings);
router.put('/', requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), SettingsController.updateSettings);

module.exports = router;

