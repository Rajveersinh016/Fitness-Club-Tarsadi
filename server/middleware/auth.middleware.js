/**
 * J3 Fitness Studio — Authentication & Authorization Middleware
 * Uses stateless cryptographically signed JWT HTTP-only session cookies
 * so authentication works seamlessly across Vercel serverless instances
 * as well as traditional Node.js deployments.
 */
'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ROLES } = require('../config/constants');

// Session limits: 2 hours lifetime with rolling refresh on active requests
const SESSION_MAX_LIFETIME_MS = 2 * 60 * 60 * 1000; // 2 hours
const SESSION_MAX_LIFETIME_SEC = 2 * 60 * 60;
const SESSION_REFRESH_THRESHOLD_SEC = 10 * 60; // Refresh cookie if older than 10 min

// In-memory revocation list for explicit logouts within active warm instance
const REVOKED_TOKENS = new Map();

let _warnedDefaultSecret = false;

function getJwtSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (!_warnedDefaultSecret && process.env.NODE_ENV === 'production') {
    _warnedDefaultSecret = true;
    console.warn('[Auth] SESSION_SECRET not explicitly set; deriving deterministic HMAC key from configured service credentials.');
  }
  const seed = [
    process.env.GOOGLE_PRIVATE_KEY || '',
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID || '',
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
    'j3-fitness-studio-jwt-key-v2'
  ].join('|');
  return crypto.createHash('sha256').update(seed).digest('hex');
}

function pruneRevokedTokens() {
  const now = Date.now();
  for (const [jti, expMs] of REVOKED_TOKENS.entries()) {
    if (expMs <= now) {
      REVOKED_TOKENS.delete(jti);
    }
  }
}

function getCookieOptions(req) {
  const isHttps = Boolean(
    req && (
      req.secure ||
      req.headers['x-forwarded-proto'] === 'https' ||
      process.env.VERCEL === '1'
    )
  );
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_LIFETIME_MS
  };
}

function createSession(user) {
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = {
    jti,
    userId: user.id,
    username: user.username,
    role: user.role || ROLES.STAFF,
    fullName: user.fullName || user.name || user.username,
    email: user.email || ''
  };
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: SESSION_MAX_LIFETIME_SEC
  });
}

function getSession(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || !decoded.userId) return null;
    if (decoded.jti && REVOKED_TOKENS.has(decoded.jti)) {
      return null;
    }
    return {
      jti: decoded.jti,
      userId: decoded.userId,
      username: decoded.username,
      role: decoded.role || ROLES.STAFF,
      fullName: decoded.fullName || decoded.username,
      email: decoded.email || '',
      iat: decoded.iat,
      exp: decoded.exp
    };
  } catch (_) {
    return null;
  }
}

function destroySession(token) {
  if (!token) return;
  try {
    pruneRevokedTokens();
    const decoded = jwt.decode(token);
    if (decoded && decoded.jti) {
      const expMs = decoded.exp ? decoded.exp * 1000 : Date.now() + SESSION_MAX_LIFETIME_MS;
      REVOKED_TOKENS.set(decoded.jti, expMs);
    }
  } catch (_) {}
}

/**
 * Middleware: Parses session from HTTP-only cookie or Authorization header
 */
async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  const bearerToken = (authHeader && authHeader.startsWith('Bearer '))
    ? authHeader.slice(7).trim()
    : null;
  const token = (req.cookies && req.cookies.gym_session) || bearerToken;

  if (token) {
    const session = getSession(token);
    if (session) {
      req.user = session;
      req.sessionToken = token;

      // Rolling session cookie refresh on active usage
      const nowSec = Math.floor(Date.now() / 1000);
      if (req.cookies && req.cookies.gym_session && session.iat && (nowSec - session.iat) >= SESSION_REFRESH_THRESHOLD_SEC) {
        const refreshed = createSession({
          id: session.userId,
          username: session.username,
          role: session.role,
          fullName: session.fullName,
          email: session.email
        });
        res.cookie('gym_session', refreshed, getCookieOptions(req));
      }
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
  getCookieOptions,
  authenticate,
  requireAuth,
  requireRole,
  ROLES,
  SESSION_MAX_LIFETIME_MS
};
