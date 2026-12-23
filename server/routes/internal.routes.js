/**
 * Fitness Club Tarsadi — Internal automation endpoints
 * ============================================================
 * There is NO scheduler in this deployment: membership expiry and overdue fees
 * are derived at read time, so no cron job is required for the dashboard to be
 * accurate (README §13). Manual reminders are sent by an administrator from the
 * Fees/Reports pages.
 *
 * This route exists so that OPTIONAL automatic reminder delivery can be enabled
 * later without rewriting the business logic. It is inert by default:
 *
 *   REMINDER_AUTOMATION_ENABLED=true
 *   REMINDER_CRON_TOKEN=<at least 32 characters>
 *
 * are BOTH required. Without them the route answers 404, exactly like any other
 * unknown path, so an un-configured deployment exposes nothing at all. Enabling
 * it also requires a configured email provider; otherwise every send is skipped
 * and recorded as SKIPPED, never attempted.
 *
 * Idempotency: one reminder per (member, template, day). The claim is written to
 * the Reminders worksheet, so a retried, duplicated or overlapping cron
 * invocation cannot send the same message twice.
 */
'use strict';

const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { sendTemplatedEmail } = require('../services/notification.service');
const finance = require('../services/finance.service');

// A single invocation must finish inside the serverless execution window, so a
// run is deliberately bounded and reports what is left for the next run.
const MAX_PER_RUN = 25;

const DEFAULT_RULES = {
  feeDueDays: [7, 3, 0],
  feeOverdue: true,
  expiringDays: [7, 3, 1, 0],
  expired: true
};

function configuredCronToken() {
  return String(process.env.REMINDER_CRON_TOKEN || process.env.CRON_SECRET || '').trim();
}

function automationEnabled() {
  return process.env.REMINDER_AUTOMATION_ENABLED === 'true'
    && configuredCronToken().length >= 32;
}

function tokenMatches(provided) {
  const expected = configuredCronToken();
  if (!expected || typeof provided !== 'string' || provided.length === 0) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Whole days from `today` (YYYY-MM-DD) to `dateStr`; negative means past. */
function dayDiff(today, dateStr) {
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function parseRules(settingsRows) {
  const row = (settingsRows || []).find(r => r && r.key === 'reminderRules');
  if (!row || !row.value) return { ...DEFAULT_RULES };
  try {
    const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    return { ...DEFAULT_RULES, ...(parsed || {}) };
  } catch (_) {
    return { ...DEFAULT_RULES };
  }
}

/**
 * Pure function: which reminders are due for this snapshot of members?
 * Kept separate from I/O so the rule set can be unit tested.
 */
function buildCandidates(members, rules, today) {
  const feeDays = (Array.isArray(rules.feeDueDays) ? rules.feeDueDays : DEFAULT_RULES.feeDueDays)
    .map(n => Number(n)).filter(n => !Number.isNaN(n));
  const expiryDays = (Array.isArray(rules.expiringDays) ? rules.expiringDays : DEFAULT_RULES.expiringDays)
    .map(n => Number(n)).filter(n => !Number.isNaN(n));

  const out = [];
  for (const member of members) {
    if (!member || !member.id || !member.email) continue;

    const pending = finance.money(member.pendingAmount);
    const feeIn = member.feeDueDate ? dayDiff(today, member.feeDueDate) : null;
    if (pending > 0 && feeIn !== null) {
      if (feeDays.includes(feeIn)) {
        out.push({ template: 'FEE_REMINDER', member, date: member.feeDueDate });
      } else if (feeIn < 0 && rules.feeOverdue !== false) {
        out.push({ template: 'FEE_OVERDUE', member, date: member.feeDueDate });
      }
    }

    const expIn = member.expiryDate ? dayDiff(today, member.expiryDate) : null;
    if (expIn !== null) {
      if (expiryDays.includes(expIn) && expIn >= 0) {
        out.push({ template: 'MEMBERSHIP_EXPIRY', member, date: member.expiryDate });
      } else if (expIn < 0 && rules.expired !== false) {
        out.push({ template: 'MEMBERSHIP_EXPIRED', member, date: member.expiryDate });
      }
    }
  }
  return out;
}

function templateData(candidate) {
  const m = candidate.member;
  return {
    name: m.name,
    memberId: m.id,
    membership: m.membership || m.planId || 'Gym Membership',
    amount: finance.money(m.pendingAmount).toLocaleString('en-IN'),
    date: candidate.date
  };
}

function extractCronToken(req) {
  const headerToken = req.get('x-cron-token');
  if (headerToken) return headerToken;
  const auth = req.get('authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

/**
 * GET / POST /api/internal/reminders/run
 * Header: x-cron-token: <REMINDER_CRON_TOKEN> OR Authorization: Bearer <REMINDER_CRON_TOKEN>
 */
async function handleReminderRun(req, res) {
  // Indistinguishable from any unknown path until an owner enables automation.
  if (!automationEnabled() || !tokenMatches(extractCronToken(req))) {
    return res.status(404).json({ success: false, error: 'Not found.' });
  }

  try {
    const db = getDatabaseService();
    const today = finance.todayIST();

    const [memberRows, settingsRows, reminderRows] = await Promise.all([
      db.getAll(WORKSHEETS.MEMBERS, { fresh: true }),
      db.getAll(WORKSHEETS.SETTINGS),
      db.getAll(WORKSHEETS.REMINDERS, { fresh: true })
    ]);

    const rules = parseRules(settingsRows);
    const members = (memberRows || []).map(m => finance.memberView(m));
    const claimed = new Set();
    for (const r of (reminderRows || [])) {
      if (!r) continue;
      if (r.campaignId) claimed.add(String(r.campaignId));
      if (r.memberId && r.reminderType && r.targetDate) {
        claimed.add(`${r.reminderType}-${r.memberId}-${String(r.targetDate).slice(0, 10)}`);
      }
    }

    const due = buildCandidates(members, rules, today)
      .filter(c => !claimed.has(`${c.template}-${c.member.id}-${today}`));
    const batch = due.slice(0, MAX_PER_RUN);

    let sent = 0;
    let skipped = 0;
    for (const candidate of batch) {
      const outcome = await sendTemplatedEmail(db, {
        to: candidate.member.email,
        template: candidate.template,
        data: templateData(candidate)
      });
      if (outcome.status === 'SENT') sent += 1;
      else skipped += 1;

      // Claim the slot for today so a retry cannot send a second copy.
      await db.create(WORKSHEETS.REMINDERS, {
        memberId: candidate.member.id,
        reminderType: candidate.template,
        channel: 'email',
        targetDate: today,
        campaignId: `${candidate.template}-${candidate.member.id}-${today}`,
        status: outcome.status === 'SENT' ? 'SENT' : 'SKIPPED',
        sentAt: new Date().toISOString()
      });
    }

    return res.json({
      success: true,
      today,
      considered: due.length,
      attempted: batch.length,
      sent,
      skipped,
      remaining: Math.max(0, due.length - batch.length)
    });
  } catch (err) {
    console.error('[Reminder Automation Error]:', err);
    return res.status(500).json({ success: false, error: 'Reminder run failed.', code: 'SERVER_ERROR' });
  }
}

router.post('/reminders/run', handleReminderRun);
router.get('/reminders/run', handleReminderRun);

module.exports = router;
module.exports.buildCandidates = buildCandidates;
module.exports.dayDiff = dayDiff;
