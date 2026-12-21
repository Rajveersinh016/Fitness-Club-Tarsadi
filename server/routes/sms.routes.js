/**
 * SMS API Routes
 * ============================================================
 * Express route handlers for SMS provider service.
 * Never leaks API keys or secrets to client.
 */

'use strict';

const express = require('express');
const router = express.Router();
const MSG91Provider = require('../services/sms/msg91.provider');
const { requireAuth } = require('../middleware/auth.middleware');

const smsProvider = new MSG91Provider();

// TEMPORARY FEATURE FLAG: Communication test mode (email_only)
// Keeps all SMS/MSG91 code and credentials intact, but prevents accidental external dispatches.
router.use((req, res, next) => {
  if (process.env.COMMUNICATION_TEST_MODE === 'email_only') {
    if (req.method === 'POST') {
      return res.status(200).json({
        success: false,
        status: 'PAUSED',
        code: 'CHANNEL_PAUSED',
        provider: 'MSG91',
        message: 'SMS sending is temporarily paused during Email-Only Live Testing mode.'
      });
    }
  }
  next();
});

// GET /api/sms/status - Check configuration without exposing secrets
router.get('/status', requireAuth, async (req, res) => {
  try {
    const status = await smsProvider.getStatus();
    if (process.env.COMMUNICATION_TEST_MODE === 'email_only') {
      return res.json({
        status: 'paused',
        mode: 'EMAIL_ONLY_TEST',
        configured: status.configured,
        provider: 'MSG91',
        senderIdConfigured: status.senderIdConfigured,
        message: 'SMS sending is temporarily paused during Email-Only Live Testing mode.'
      });
    }
    res.json({
      status: 'ok',
      ...status
    });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// POST /api/sms/send - Send single SMS
router.post('/send', requireAuth, async (req, res) => {
  const { to, message, templateId, entityId, senderId, memberId } = req.body;

  if (!to || !message) {
    return res.status(400).json({
      success: false,
      error: 'Missing required parameters: "to" and "message" are mandatory.'
    });
  }

  try {
    const result = await smsProvider.send({ to, message, templateId, entityId, senderId });
    res.json({
      ...result,
      memberId: memberId || null,
      provider: 'MSG91',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sms/test - Send a single test message
router.post('/test', requireAuth, async (req, res) => {
  const { phone, message } = req.body;

  if (!phone) {
    return res.status(400).json({ success: false, error: 'Recipient phone number is required.' });
  }

  const testMsg = message || 'Test SMS from Fitness Club Tarsadi reminder system.';

  try {
    const status = await smsProvider.getStatus();
    if (!status.configured) {
      return res.status(200).json({
        success: false,
        status: 'NOT_CONFIGURED',
        error: 'SMS provider NOT CONFIGURED. Please set MSG91_AUTH_KEY in server environment variables (.env).'
      });
    }

    const result = await smsProvider.send({ to: phone, message: testMsg });
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sms/bulk - Send batched SMS
router.post('/bulk', requireAuth, async (req, res) => {
  const { recipients } = req.body;

  if (!Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({ success: false, error: 'Recipients array is required.' });
  }

  if (recipients.length > 50) {
    return res.status(400).json({ success: false, error: 'Maximum 50 recipients allowed per batch request.' });
  }

  try {
    const result = await smsProvider.sendBulk(recipients);
    res.json({
      success: true,
      ...result,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
