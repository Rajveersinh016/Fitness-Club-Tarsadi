/**
 * Fitness Club Tarsadi — Master Backend Server
 * ============================================================
 * Production-ready Express server powered by Google Sheets database service,
 * secure bcrypt session authentication, rate limiting, and dual email transports.
 */

'use strict';

const fs = require('fs');
const path = require('path');
// Load environment variables from project root .env, fallback to server/.env
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const { authenticate, requireAuth, destroySession, clearAuthCookies } = require('./middleware/auth.middleware');
const { getDatabaseService } = require('./services/database');
const { WORKSHEETS } = require('./config/constants');
const finance = require('./services/finance.service');

// Route modules
const authRoutes = require('./routes/auth.routes');
const memberRoutes = require('./routes/member.routes');
const paymentRoutes = require('./routes/payment.routes');
const inquiryRoutes = require('./routes/inquiry.routes');
const membershipRoutes = require('./routes/membership.routes');
const settingsRoutes = require('./routes/settings.routes');
const systemRoutes = require('./routes/system.routes');
const emailRoutes = require('./routes/email.routes');
const smsRoutes = require('./routes/sms.routes');
const internalRoutes = require('./routes/internal.routes');

const app = express();
const PORT = process.env.PORT || 5000;

// Admin portal pages are NEVER published as static assets. They are delivered by
// this function only after the session guard below has accepted the request.
const ADMIN_DIR = path.resolve(__dirname, '..', 'admin');
const ADMIN_PAGES = new Set([
  'login.html', 'dashboard.html', 'members.html', 'member-profile.html',
  'plans.html', 'fees.html', 'payments.html', 'receipts.html', 'reports.html',
  'inquiries.html', 'settings.html'
]);

// Trust reverse proxies (Vercel Edge / Nginx / Cloudflare) so rate-limit & req.secure work accurately
app.set('trust proxy', 1);

// Security hardening: Disable identifying HTTP headers
app.disable('x-powered-by');

// Force HTTPS in production environments behind proxies
if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    if (req.headers['x-forwarded-proto'] && req.headers['x-forwarded-proto'] !== 'https') {
      return res.redirect(301, `https://${req.hostname}${req.originalUrl}`);
    }
    next();
  });
}

// Enterprise Content Security Policy & Security Headers via Helmet
//
// NOTE (verified by the browser suite): Helmet 8 defaults script-src-attr to
// 'none'. Because that directive does NOT inherit 'unsafe-inline' from
// script-src, every inline onclick handler in the admin pages was silently
// blocked — all action buttons, filters, modals and the gallery were dead.
// They are permitted explicitly below. Every value interpolated into a handler
// is encoded with jsArg() (see js/main.js), which is what actually removes the
// injection risk; moving the remaining handlers to delegated listeners is the
// documented follow-up in README ("Remaining limitations").
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      scriptSrcAttr: ["'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      connectSrc: ["'self'"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "same-origin" },
  frameguard: { action: 'sameorigin' },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

// Strict CORS: Restrict to configured origins & same-host origins (supports Vercel preview/prod domains cleanly)
const defaultOrigins = ['http://localhost:5000', 'http://127.0.0.1:5000', 'http://localhost:3000', 'http://localhost:5500'];
const configuredOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : [];
if (process.env.VERCEL_URL) configuredOrigins.push(`https://${process.env.VERCEL_URL}`);
if (process.env.VERCEL_PROJECT_PRODUCTION_URL) configuredOrigins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
const allowedOrigins = [...new Set([...defaultOrigins, ...configuredOrigins])];

app.use(cors((req, callback) => {
  const origin = req.headers.origin;
  const host = req.headers.host;

  // Allow requests without Origin header (same-origin navigation, curl, server-to-server)
  if (!origin) {
    return callback(null, { origin: true, credentials: true });
  }

  // Always allow same-host origin (matches current Vercel deployment or custom domain)
  const isSameHost = Boolean(host) && (origin === `https://${host}` || origin === `http://${host}`);

  if (isSameHost || allowedOrigins.includes(origin)) {
    return callback(null, {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Accept', 'Authorization', 'X-Requested-With']
    });
  }

  // Block untrusted third-party cross-origin requests
  return callback(null, { origin: false });
}));

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ─────────────────────────────────────────────────────────────
// CSRF DEFENCE: reject state-changing requests that a browser marks as coming
// from a foreign origin. SameSite=Lax already blocks most cookie-bearing
// cross-site POSTs; this closes the gap for browsers that still send them and
// for scripted clients that set Origin explicitly. Requests without an Origin
// header (curl, server-to-server, some mobile clients) are unaffected.
// ─────────────────────────────────────────────────────────────
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const isAllowedOrigin = (origin, host) => {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (!host) return false;
  return origin === `https://${host}` || origin === `http://${host}`;
};

app.use((req, res, next) => {
  if (!UNSAFE_METHODS.has(req.method)) return next();
  if (isAllowedOrigin(req.headers.origin, req.headers.host)) return next();
  return res.status(403).json({
    success: false,
    error: 'Cross-origin request blocked. Reload the application and try again.',
    code: 'ORIGIN_NOT_ALLOWED'
  });
});

// Global Authentication parser (populates req.user if session cookie/token present)
app.use(authenticate);

// General API Rate Limiter: 300 requests per minute
const globalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  message: {
    success: false,
    error: 'Too many requests. Please slow down and try again shortly.',
    code: 'RATE_LIMITED'
  },
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', globalApiLimiter);

// Internal bookkeeping fields must never leave the server. `_rowNumber` is a
// Google Sheets row pointer: leaking it discloses storage internals (SEC-11).
const INTERNAL_FIELDS = new Set(['_rowNumber']);

function stripInternalFields(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return value;
  if (Array.isArray(value)) return value.map(item => stripInternalFields(item, depth + 1));
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  const out = {};
  for (const key of Object.keys(value)) {
    if (INTERNAL_FIELDS.has(key)) continue;
    out[key] = stripInternalFields(value[key], depth + 1);
  }
  return out;
}

app.use('/api', (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => json(stripInternalFields(body));
  next();
});

// API payloads are session-scoped and change constantly: never let the browser or
// any proxy cache them, otherwise the dashboard can paint stale zeroed data.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

// Specific Rate Limiter on High-Cost Sync Bridge
const syncLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: {
    success: false,
    error: 'Too many sync requests. Please try again shortly.',
    code: 'RATE_LIMITED'
  },
  standardHeaders: true,
  legacyHeaders: false
});

// API Route Mounts
app.use('/api/auth', authRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/memberships', membershipRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/sms', smsRoutes);
// Optional automation surface — inert (404) unless an owner enables it with
// REMINDER_AUTOMATION_ENABLED + REMINDER_CRON_TOKEN.
app.use('/api/internal', internalRoutes);
app.use('/api', systemRoutes);

// High-performance single-roundtrip bridge for GymDB frontend sync (Strictly Protected)
app.get('/api/sync/all', requireAuth, syncLimiter, async (req, res) => {
  try {
    const db = getDatabaseService();
    const sheetsToFetch = [
      WORKSHEETS.MEMBERS,
      WORKSHEETS.MEMBERSHIPS,
      WORKSHEETS.PAYMENTS,
      WORKSHEETS.INQUIRIES,
      WORKSHEETS.MESSAGES,
      WORKSHEETS.REMINDERS,
      WORKSHEETS.SETTINGS
    ];

    let allData = {};
    if (typeof db.batchGetAll === 'function') {
      allData = await db.batchGetAll(sheetsToFetch);
    } else {
      const results = await Promise.all(sheetsToFetch.map(s => db.getAll(s)));
      sheetsToFetch.forEach((s, idx) => { allData[s] = results[idx] || []; });
    }

    const data = {
      // Status fields are derived at read time so "Expired" / "Overdue" appear
      // without a scheduler (serverless deployment — audit DB-09, FT-02).
      members: (allData[WORKSHEETS.MEMBERS] || []).map(m => finance.memberView(m)),
      memberships: allData[WORKSHEETS.MEMBERSHIPS] || [],
      payments: allData[WORKSHEETS.PAYMENTS] || [],
      inquiries: allData[WORKSHEETS.INQUIRIES] || [],
      messages: allData[WORKSHEETS.MESSAGES] || [],
      reminders: allData[WORKSHEETS.REMINDERS] || [],
      settings: {}
    };

    const settingsRows = allData[WORKSHEETS.SETTINGS] || [];
    settingsRows.forEach(r => {
      if (r.key) {
        let v = r.value;
        if (typeof v === 'string' && (v.startsWith('{') || v.startsWith('['))) {
          try { v = JSON.parse(v); } catch (_) {}
        }
        data.settings[r.key] = v;
      }
    });

    return res.json(data);
  } catch (err) {
    console.error('[Sync All Error]:', err);
    return res.status(500).json({ error: 'Failed to retrieve synchronized application data.' });
  }
});

// Favicon handler
app.get('/favicon.ico', (req, res) => res.status(204).end());

// ─────────────────────────────────────────────────────────────
// CRITICAL SECURITY GUARD: Block access to backend code, secrets, dotfiles & data storage
// ─────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  const normalized = req.path.toLowerCase();

  // Block any dotfiles or hidden paths (.env, .git, etc.)
  if (/(?:^|\/)\.[^\/\.]/g.test(req.path)) {
    return res.status(404).end();
  }

  // Block server internals, data storage, node_modules, configs, source files
  if (
    normalized.startsWith('/server') ||
    normalized.startsWith('/data') ||
    normalized.startsWith('/node_modules') ||
    normalized.startsWith('/scripts') ||
    normalized.startsWith('/scratch') ||
    normalized.startsWith('/tests') ||
    normalized.startsWith('/audit') ||
    normalized.startsWith('/docs') ||
    normalized.startsWith('/backups') ||
    normalized.startsWith('/.git') ||
    // /js/ is the only public script surface. Anything else ending in a JS
    // extension is source: express.static would otherwise serve
    // /api/index.js from the function bundle, publishing the entry point.
    (/(\.js|\.cjs|\.mjs)$/.test(normalized) && !normalized.startsWith('/js/')) ||
    normalized.endsWith('.json') ||
    normalized.endsWith('.env') ||
    normalized.endsWith('.lock') ||
    normalized.endsWith('.md') ||
    normalized.endsWith('.log') ||
    normalized.endsWith('.yml') ||
    normalized.endsWith('.yaml') ||
    normalized.endsWith('.config.js')
  ) {
    return res.status(404).end();
  }
  next();
});

// ─────────────────────────────────────────────────────────────
// ADMIN ROUTE GUARD: Ensure unauthenticated users cannot load admin HTML pages
// ─────────────────────────────────────────────────────────────
app.use('/admin', (req, res, next) => {
  // Prevent any browser disk caching or bfcache history storing of admin pages
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, private',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Surrogate-Control': 'no-store'
  });
  next();
});

app.get('/admin', (req, res) => {
  // Always route /admin and /admin/ through the login gateway so returning
  // to the portal requires explicit credentials.
  return res.redirect('/admin/login.html');
});

app.use('/admin', (req, res, next) => {
  const normalizedPath = req.path.toLowerCase();

  if (normalizedPath === '/login') {
    return res.redirect('/admin/login.html');
  }

  // Allow login.html
  if (normalizedPath === '/login.html') {
    return next();
  }

  // Allow static web assets (css/js/images/fonts) if nested under /admin
  if (/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|map)$/i.test(normalizedPath)) {
    return next();
  }

  // Check valid active session (req.user includes the durable state check:
  // deactivated, revoked or password-changed sessions are already empty here).
  if (!req.user) {
    return res.redirect('/admin/login.html');
  }

  next();
});

// ─────────────────────────────────────────────────────────────
// ADMIN PAGE DELIVERY (deployment-compatible server-side protection)
// On Vercel, /admin/* is rewritten to this function instead of being
// published as a static asset (see vercel.json + scripts/build-static.js),
// so the authenticated guard above is the only route to these pages.
// Only allow-listed page names are resolvable — no path traversal is possible.
// ─────────────────────────────────────────────────────────────
app.get(/^\/admin\/([a-z0-9-]+)\.html$/i, (req, res, next) => {
  const page = `${req.params[0].toLowerCase()}.html`;
  if (!ADMIN_PAGES.has(page)) return next();

  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, private',
    'X-Robots-Tag': 'noindex, nofollow, noarchive'
  });

  if (page === 'login.html') {
    // Landing on the login page ends any existing session so returning from
    // the public site or via URL change always requires a fresh sign-in.
    if (req.sessionToken) destroySession(req.sessionToken);
    if (req.cookies?.gym_session || req.cookies?.gym_logged_in) {
      clearAuthCookies(req, res);
    }
    return res.sendFile(path.join(ADMIN_DIR, page));
  }

  const token = req.cookies?.gym_session ||
    (req.headers.authorization && req.headers.authorization.replace('Bearer ', ''));
  if (!req.user || !token) {
    return res.redirect('/admin/login.html');
  }

  return res.sendFile(path.join(ADMIN_DIR, page), (err) => {
    if (err && !res.headersSent) {
      console.error('[Admin] Unable to deliver page', page, 'from', ADMIN_DIR, '-', err.message);
      res.status(503).send('Admin portal is temporarily unavailable. Please contact the administrator.');
    }
  });
});

// Never fall through to express.static for any /admin path (blocks unknown
// filenames, trailing slashes, or case-variation attempts).
app.use('/admin', (req, res) => {
  return res.redirect('/admin/login.html');
});

// Visiting any public HTML page directly (when served by Express locally) also
// ends the admin session so switching back to /admin/* requires re-login.
app.use((req, res, next) => {
  if ((req.method === 'GET' || req.method === 'HEAD') &&
      (req.path === '/' || /^\/(?:index|about|facilities|gallery|membership|contact)\.html$/i.test(req.path))) {
    if (req.sessionToken) destroySession(req.sessionToken);
    if (req.cookies?.gym_session || req.cookies?.gym_logged_in) {
      clearAuthCookies(req, res);
    }
  }
  next();
});

// Serve frontend static files (registered AFTER the admin page route so that
// every /admin/*.html request goes through the authenticated handler above).
app.use(express.static(path.resolve(__dirname, '..'), {
  dotfiles: 'deny',
  index: ['index.html']
}));

// Fallback 404 handler for unmatched API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint "${req.method} ${req.originalUrl}" not found.` });
});

// Friendly 404 for any other unmatched path. Vercel answers these with
// dist/404.html; serving the same page locally keeps development identical
// to production instead of returning Express' default error page.
app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(404).json({ success: false, error: 'Not found.', code: 'NOT_FOUND' });
  }
  const notFoundPage = path.resolve(__dirname, '..', '404.html');
  if (!fs.existsSync(notFoundPage)) return res.status(404).type('text/plain').send('Not found.');
  return res.status(404).sendFile(notFoundPage, (err) => {
    if (err && !res.headersSent) res.status(404).type('text/plain').send('Not found.');
  });
});

// Global Error Handler - Masks error details to prevent information disclosure
app.use((err, req, res, next) => {
  console.error('[Server Error]:', err.stack || err.message || err);
  const isDev = process.env.NODE_ENV === 'development';
  res.status(err.status || 500).json({
    success: false,
    error: 'An unexpected internal server error occurred.',
    code: 'SERVER_ERROR',
    ...(isDev ? { details: err.message } : {})
  });
});

// Global Process Error Handlers to ensure high availability
process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]:', err.message || err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Unhandled Rejection]:', (reason && reason.message) || reason);
});

if (require.main === module) {
  app.listen(PORT, async () => {
    console.log(`========================================================`);
    console.log(`[Fitness Club Tarsadi Backend] Running on http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    const db = getDatabaseService();
    const health = await db.healthCheck();
    console.log(`Database Status: [${health.provider}] ${health.status}`);
    console.log(`========================================================`);
  });
}

module.exports = app;
