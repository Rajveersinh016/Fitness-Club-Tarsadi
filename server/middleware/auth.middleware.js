/**
 * J3 Fitness Studio — Authentication & Authorization Middleware
 * Verifies HTTP-only session cookies and enforces Role-Based Access Control (RBAC).
 * Enforces session inactivity rolling timeout and maximum lifetime.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS, ROLES } = require('../config/constants');

const SESSIONS_FILE = path.resolve(__dirname, '../../data/sessions.json');

// Persistent session store (mapped token -> user data + timestamps)
const SESSIONS = new Map();

// Session limits: 30 minutes idle timeout, 2 hours maximum lifetime
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const SESSION_MAX_LIFETIME_MS = 2 * 60 * 60 * 1000; // 2 hours

// Load existing valid sessions on server boot
try {
  if (fs.existsSync(SESSIONS_FILE)) {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    const now = Date.now();
    for (const [token, data] of Object.entries(raw)) {
      if (
        data &&
        data.expiresAt > now &&
        data.lastActivity &&
        (now - data.lastActivity) < SESSION_IDLE_TIMEOUT_MS
      ) {
        SESSIONS.set(token, data);
      }
    }
  }
} catch (_) {}

function saveSessionsToDisk() {
  try {
    const obj = {};
    const now = Date.now();
    for (const [token, data] of SESSIONS.entries()) {
      if (
        data &&
        data.expiresAt > now &&
        data.lastActivity &&
        (now - data.lastActivity) < SESSION_IDLE_TIMEOUT_MS
      ) {
        obj[token] = data;
      }
    }
    const dir = path.dirname(SESSIONS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (_) {}
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

function createSession(user) {
  const token = generateSessionToken();
  const now = Date.now();
  const sessionData = {
    userId: user.id,
    username: user.username,
    role: user.role || ROLES.STAFF,
    fullName: user.fullName || user.username,
    email: user.email || '',
    createdAt: now,
    lastActivity: now,
    expiresAt: now + SESSION_MAX_LIFETIME_MS
  };
  SESSIONS.set(token, sessionData);
  saveSessionsToDisk();
  return token;
}

function getSession(token) {
  if (!token) return null;
  const session = SESSIONS.get(token);
  if (!session) return null;

  const now = Date.now();

  // Check absolute max expiration (2 hours)
  if (session.expiresAt < now) {
    SESSIONS.delete(token);
    saveSessionsToDisk();
    return null;
  }

  // Check idle inactivity timeout (30 minutes)
  if (session.lastActivity && (now - session.lastActivity) > SESSION_IDLE_TIMEOUT_MS) {
    SESSIONS.delete(token);
    saveSessionsToDisk();
    return null;
  }

  // Rolling activity update
  session.lastActivity = now;
  return session;
}

function destroySession(token) {
  if (token) {
    SESSIONS.delete(token);
    saveSessionsToDisk();
  }
}

/**
 * Middleware: Parses session from HTTP-only cookie or Authorization header
 */
async function authenticate(req, res, next) {
  const token = req.cookies?.gym_session ||
    (req.headers.authorization && req.headers.authorization.replace('Bearer ', ''));

  if (token) {
    const session = getSession(token);
    if (session) {
      req.user = session;
      req.sessionToken = token;
      return next();
    }
  }

  req.user = null;
  next();
}

/**
 * Middleware: Requires an active authenticated session
 */
function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in to access this resource.',
      code: 'UNAUTHORIZED'
    });
  }
  next();
}

/**
 * Middleware: Requires specific role(s) (e.g. Super Admin, Manager)
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required.',
        code: 'UNAUTHORIZED'
      });
    }

    const userRole = (req.user.role || '').toLowerCase();
    const isSuper = userRole === 'super admin' || userRole === 'admin';
    const hasRole = allowedRoles.some(r => (r || '').toLowerCase() === userRole);

    if (!isSuper && !hasRole) {
      return res.status(403).json({
        success: false,
        error: `Access denied. Requires one of: ${allowedRoles.join(', ')}.`,
        code: 'FORBIDDEN'
      });
    }

    next();
  };
}

module.exports = {
  createSession,
  getSession,
  destroySession,
  authenticate,
  requireAuth,
  requireRole,
  ROLES,
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_MAX_LIFETIME_MS
};
