/**
 * Fitness Club Tarsadi — Member Management Routes
 * Protected with RBAC: Destruction requires Super Admin privilege.
 */
'use strict';

const express = require('express');
const router = express.Router();
const MemberController = require('../controllers/member.controller');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

router.get('/', requireAuth, MemberController.getAll);
router.get('/:id', requireAuth, MemberController.getById);
router.post('/', requireAuth, MemberController.create);
router.post('/:id/renew', requireAuth, MemberController.renew);
router.put('/:id', requireAuth, MemberController.update);
router.delete('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN), MemberController.delete);

module.exports = router;
