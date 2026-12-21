/**
 * Fitness Club Tarsadi — Inquiry Routes
 */
'use strict';

const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const InquiryController = require('../controllers/inquiry.controller');
const { requireAuth, requireRole, ROLES } = require('../middleware/auth.middleware');

// Anti-spam rate limiter for public inquiry form: max 10 per 15 minutes per IP
const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: {
    success: false,
    error: 'Too many inquiry submissions from this connection. Please try again after 15 minutes.',
    code: 'RATE_LIMITED'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// Public inquiry creation from website (rate limited)
router.post('/', inquiryLimiter, InquiryController.create);

// Protected admin inquiry management routes
router.get('/', requireAuth, InquiryController.getAll);
router.put('/:id', requireAuth, InquiryController.update);
router.post('/:id/convert', requireAuth, InquiryController.convert);
router.delete('/:id', requireAuth, requireRole(ROLES.SUPER_ADMIN, ROLES.MANAGER), InquiryController.delete);

module.exports = router;
