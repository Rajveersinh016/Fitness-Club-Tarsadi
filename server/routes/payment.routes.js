/**
 * Fitness Club Tarsadi — Payment Processing Routes
 * Protected with RBAC: Destruction requires Super Admin privilege.
 */
'use strict';

const express = require('express');
const router = express.Router();
const PaymentController = require('../controllers/payment.controller');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

router.get('/', requireAuth, PaymentController.getAll);
router.get('/:id', requireAuth, PaymentController.getById);
router.post('/', requireAuth, PaymentController.create);
router.put('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), PaymentController.update);
router.delete('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN), PaymentController.delete);

module.exports = router;
