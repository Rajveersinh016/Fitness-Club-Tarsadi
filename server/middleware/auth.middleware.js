/**
 * Fitness Club Tarsadi — Authentication & Authorization Middleware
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

// Per-user revocation (immediate on this instance) and a short-lived cache of the
// durable user state stored in the AdminUsers worksheet. The cache keeps the
// Sheets read cost to at most one read per 30 s per user.
const USER_REVOKED_AT = new Map();
const USER_STATE_CACHE = new Map();
const USER_STATE_TTL_MS = 30 * 1000;
const STATE_CHECK_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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
    'fitness-club-tarsadi-jwt-key-v2'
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

function getIndicatorCookieOptions(req) {
  const base = getCookieOptions(req);
  return { ...base, httpOnly: false };
}

function setAuthCookies(req, res, token) {
  res.cookie('gym_session', token, getCookieOptions(req));
  // Non-sensitive indicator flag used by static public pages to know an admin
  // session is active so returning to the public site logs out cleanly.
  res.cookie('gym_logged_in', '1', getIndicatorCookieOptions(req));
}

function clearAuthCookies(req, res) {
  const sessionOpts = getCookieOptions(req);
  delete sessionOpts.maxAge;
  res.clearCookie('gym_session', sessionOpts);

  const indicatorOpts = getIndicatorCookieOptions(req);
  delete indicatorOpts.maxAge;
  res.clearCookie('gym_logged_in', indicatorOpts);
}

function createSession(user) {
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = {
    jti,
    userId: user.id,
    username: user.username,
    role: user.role || ROLES.STAFF,
    fullName: user.fullName || user.name || user.username,
    email: user.email || '',
    sessionVersion: Number(user.sessionVersion) || 0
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
      sessionVersion: decoded.sessionVersion,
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
 * Invalidates every outstanding token for one user on this instance, and clears
 * the cached state so the next request re-reads AdminUsers.
 * Used by password change, deactivation and role change.
 */
function revokeUserSessions(userId, atMs) {
  if (!userId) return false;
  USER_REVOKED_AT.set(String(userId), Number(atMs) || Date.now());
  USER_STATE_CACHE.delete(String(userId));
  return true;
}

function clearUserStateCache(userId) {
  if (userId === undefined) USER_STATE_CACHE.clear();
  else USER_STATE_CACHE.delete(String(userId));
}

/**
 * Reads the durable account state (existence, status, sessionVersion) for a
 * user, cached for USER_STATE_TTL_MS. Throws only if the database is unreachable.
 */
async function loadUserState(userId) {
  const key = String(userId);
  const now = Date.now();
  const cached = USER_STATE_CACHE.get(key);
  if (cached && (now - cached.checkedAt) < USER_STATE_TTL_MS) return cached;

  const { getDatabaseService } = require('../services/database');
  const { WORKSHEETS } = require('../config/constants');
  const users = await getDatabaseService().getAll(WORKSHEETS.ADMIN_USERS);
  // NOTE: getAll() is served from the shared read cache (60 s local / 2 s Vercel),
  // so state changes are visible within one cache window on other instances. The
  // per-request cache below is deliberately shorter for same-instance reads.
  const user = (users || []).find(u => String(u.id) === key);

  const rawVersion = user ? user.sessionVersion : undefined;
  const state = {
    checkedAt: now,
    active: Boolean(user) && String(user.status || 'Active').toLowerCase() !== 'inactive',
    version: (rawVersion === undefined || rawVersion === null || rawVersion === '') ? null : Number(rawVersion),
    role: user ? user.role : null
  };
  USER_STATE_CACHE.set(key, state);
  return state;
}

/**
 * Endpoints that must stay reachable regardless of the caller's account state.
 * login/logout are unauthenticated anyway; health is a liveness probe.
 */
const STATE_CHECK_EXEMPT = ['/api/health', '/api/auth/login', '/api/auth/logout'];

/**
 * Durable state is checked on every authenticated surface that can touch data:
 * all API traffic except the exempt endpoints above, plus admin document loads.
 * Read-only GETs are included on purpose — a revoked token must not keep reading
 * member PII and payment history until it expires.
 *
 * Cost is bounded: loadUserState() is memoised for USER_STATE_TTL_MS and the
 * underlying AdminUsers read is served by the database read cache.
 */
function needsStateCheck(req) {
  if (STATE_CHECK_METHODS.has(String(req.method || 'GET').toUpperCase())) return true;
  const p = String(req.path || req.originalUrl || '');
  if (p.startsWith('/admin/')) return true;
  if (!p.startsWith('/api/')) return false;
  return !STATE_CHECK_EXEMPT.some(exempt => p === exempt || p.startsWith(`${exempt}/`));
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
      // Per-user revocation (password change / deactivation / role change).
      // Instant on this instance; the sessionVersion claim covers other instances.
      const revokedAt = USER_REVOKED_AT.get(String(session.userId));
      if (revokedAt && session.iat && (session.iat * 1000) < revokedAt) {
        req.user = null;
        return next();
      }

      if (needsStateCheck(req)) {
        let state = null;
        try {
          state = await loadUserState(session.userId);
        } catch (_) {
          // Fail open on a database outage: an unreachable sheet must not lock
          // every admin out. The token signature and expiry still hold.
          state = null;
        }
        if (state) {
          const versionMismatch = state.version !== null
            && session.sessionVersion !== undefined
            && Number(session.sessionVersion) !== state.version;
          // A downgraded or changed role must not keep the privileges baked into
          // an older token; the two-hour token lifetime is too long for that.
          const roleMismatch = Boolean(state.role) && Boolean(session.role)
            && String(state.role).toLowerCase() !== String(session.role).toLowerCase();
          if (!state.active || versionMismatch || roleMismatch) {
            req.user = null;
            return next();
          }
        }
      }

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
          email: session.email,
          // Must be carried over: dropping it would silently disable the
          // version check for every refreshed token.
          sessionVersion: session.sessionVersion
        });
        setAuthCookies(req, res, refreshed);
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
  revokeUserSessions,
  clearUserStateCache,
  getCookieOptions,
  getIndicatorCookieOptions,
  setAuthCookies,
  clearAuthCookies,
  authenticate,
  requireAuth,
  requireRole,
  ROLES,
  SESSION_MAX_LIFETIME_MS
};
