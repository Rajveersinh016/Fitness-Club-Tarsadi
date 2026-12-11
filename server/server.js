/**
 * J3 Fitness Studio — Master Backend Server
 * ============================================================
 * Production-ready Express server powered by Google Sheets database service,
 * secure bcrypt session authentication, rate limiting, and dual email transports.
 */

'use strict';

const path = require('path');
// Load environment variables from project root .env, fallback to server/.env
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const { authenticate, requireAuth, getSession } = require('./middleware/auth.middleware');
const { getDatabaseService } = require('./services/database');
const { WORKSHEETS } = require('./config/constants');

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

const app = express();
const PORT = process.env.PORT || 5000;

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
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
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
  max: 60,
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
      members: allData[WORKSHEETS.MEMBERS] || [],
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
    normalized.startsWith('/.git') ||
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
  const token = req.cookies?.gym_session ||
    (req.headers.authorization && req.headers.authorization.replace('Bearer ', ''));
  const session = token ? getSession(token) : null;
  if (session) {
    return res.redirect('/admin/dashboard.html');
  }
  return res.redirect('/admin/login.html');
});

app.use('/admin', (req, res, next) => {
  const normalizedPath = req.path.toLowerCase();

  // Allow login.html
  if (normalizedPath === '/login.html' || normalizedPath === '/login') {
    return next();
  }

  // Allow static web assets (css/js/images/fonts) if nested under /admin
  if (/\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|map)$/i.test(normalizedPath)) {
    return next();
  }

  // Check valid active session
  const token = req.cookies?.gym_session ||
    (req.headers.authorization && req.headers.authorization.replace('Bearer ', ''));
  const session = token ? getSession(token) : null;

  if (!session) {
    return res.redirect('/admin/login.html');
  }

  next();
});

// Serve frontend static files
app.use(express.static(path.resolve(__dirname, '..'), {
  dotfiles: 'deny',
  index: ['index.html']
}));

// Fallback 404 handler for unmatched API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint "${req.method} ${req.originalUrl}" not found.` });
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
    console.log(`[J3 Fitness Studio Backend] Running on http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    const db = getDatabaseService();
    const health = await db.healthCheck();
    console.log(`Database Status: [${health.provider}] ${health.status}`);
    console.log(`========================================================`);
  });
}

module.exports = app;
