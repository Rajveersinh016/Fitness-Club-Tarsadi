/**
 * Fitness Club Tarsadi — Authentication Controller
 * Handles user login, logout, session verification, brute-force account lockout,
 * and strict password complexity policy enforcement.
 */
'use strict';

const bcrypt = require('bcryptjs');
const { getDatabaseService } = require('../services/database');
const { WORKSHEETS } = require('../config/constants');
const { createSession, destroySession, getCookieOptions, revokeUserSessions, clearUserStateCache } = require('../middleware/auth.middleware');

// In-memory account lockout tracker (username -> { attempts, lockedUntil, lastFailed }).
// This is the fast path; the authoritative lock timestamp is persisted on the
// AdminUsers row (lockedUntil) so a cold serverless instance cannot reset it.
const LOGIN_ATTEMPTS = new Map();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout

// Disallowed weak passwords / common patterns
const DISALLOWED_PASSWORDS = new Set([
  'demo123',
  'admin123',
  'password',
  'password123',
  '12345678',
  '123456789',
  'j3fitness',
  'j3fitness123',
  'admin@123',
  'admin2026'
]);

/**
 * Validates password strength:
 * - Minimum 10 characters
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one digit
 * - At least one special symbol
 * - Not in common dictionary / default list
 */
function validatePasswordComplexity(password) {
  if (typeof password !== 'string' || password.length < 10) {
    return { valid: false, error: 'Password must be at least 10 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password must not exceed 128 characters.' };
  }
  if (DISALLOWED_PASSWORDS.has(password.toLowerCase())) {
    return { valid: false, error: 'This password is too common and is disallowed for security.' };
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    return {
      valid: false,
      error: 'Password must include uppercase, lowercase, numbers, and special characters (!@#$%^&*).'
    };
  }
  return { valid: true };
}

const AuthController = {
  /**
   * POST /api/auth/login
   * Enforces brute-force lockout and timing attack resilience.
   */
  async login(req, res) {
    try {
      const { username, password } = req.body || {};

      // Type & size bounds validation
      if (!username || typeof username !== 'string' || !password || typeof password !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Valid username and password are required.',
          code: 'VALIDATION_ERROR'
        });
      }

      if (username.length > 64 || password.length > 128) {
        return res.status(400).json({
          success: false,
          error: 'Credentials exceed permissible length.',
          code: 'INPUT_TOO_LONG'
        });
      }

      const normalizedUsername = username.trim().toLowerCase();
      const now = Date.now();

      // Check account lockout status
      const attemptRecord = LOGIN_ATTEMPTS.get(normalizedUsername);
      if (attemptRecord && attemptRecord.lockedUntil && attemptRecord.lockedUntil > now) {
        const remainingMinutes = Math.ceil((attemptRecord.lockedUntil - now) / 60000);
        return res.status(423).json({
          success: false,
          error: `Account is temporarily locked due to ${MAX_FAILED_ATTEMPTS} consecutive failed attempts. Please try again in ${remainingMinutes} minute(s).`,
          code: 'ACCOUNT_LOCKED',
          retryAfterMinutes: remainingMinutes
        });
      }

      const db = getDatabaseService();
      const users = await db.getAll(WORKSHEETS.ADMIN_USERS);
      const user = users.find(u => u.username && u.username.toLowerCase() === normalizedUsername);

      // Durable lockout: an instance that has never seen this username still
      // refuses to authenticate while the persisted lock window is open.
      const durableLockUntil = user && user.lockedUntil ? Date.parse(user.lockedUntil) : NaN;
      if (!Number.isNaN(durableLockUntil) && durableLockUntil > now) {
        const remainingMinutes = Math.max(1, Math.ceil((durableLockUntil - now) / 60000));
        return res.status(423).json({
          success: false,
          error: `Account is temporarily locked due to ${MAX_FAILED_ATTEMPTS} consecutive failed attempts. Please try again in ${remainingMinutes} minute(s).`,
          code: 'ACCOUNT_LOCKED',
          retryAfterMinutes: remainingMinutes
        });
      }

      // Dummy hash comparison to mitigate user enumeration timing attacks
      const dummyHash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
      const hashToCompare = user ? user.passwordHash : dummyHash;
      const isMatch = await bcrypt.compare(password, hashToCompare);

      if (!user || !isMatch) {
        // Track failed attempt
        const record = attemptRecord || { attempts: 0, lockedUntil: 0, lastFailed: now };
        record.attempts += 1;
        record.lastFailed = now;

        if (record.attempts >= MAX_FAILED_ATTEMPTS) {
          record.lockedUntil = now + LOCKOUT_DURATION_MS;
          LOGIN_ATTEMPTS.set(normalizedUsername, record);
          // Persist the lock so every instance honours it. Only known accounts are
          // written to — an unknown username must not create a sheet row.
          if (user) {
            try {
              await db.update(WORKSHEETS.ADMIN_USERS, user.id, {
                lockedUntil: new Date(record.lockedUntil).toISOString()
              });
              clearUserStateCache(user.id);
            } catch (err) {
              console.warn('[Auth] Failed to persist lockout timestamp:', err.message);
            }
          }
          return res.status(423).json({
            success: false,
            error: `Account locked: ${MAX_FAILED_ATTEMPTS} failed attempts reached. Please wait 15 minutes before retrying.`,
            code: 'ACCOUNT_LOCKED',
            retryAfterMinutes: 15
          });
        } else {
          LOGIN_ATTEMPTS.set(normalizedUsername, record);
          const remainingAttempts = MAX_FAILED_ATTEMPTS - record.attempts;
          return res.status(401).json({
            success: false,
            error: `Invalid username or password. (${remainingAttempts} attempt(s) remaining before temporary lockout).`,
            code: 'INVALID_CREDENTIALS',
            remainingAttempts
          });
        }
      }

      // Check deactivated user status
      if (user.status && user.status.toLowerCase() === 'inactive') {
        return res.status(403).json({
          success: false,
          error: 'This account has been deactivated. Please contact the administrator.',
          code: 'ACCOUNT_DEACTIVATED'
        });
      }

      // Successful login: Reset failed attempts counter
      LOGIN_ATTEMPTS.delete(normalizedUsername);

      // Update last login timestamp and lift any expired lock (one write).
      const loginPatch = { lastLogin: new Date().toISOString() };
      if (user.lockedUntil) loginPatch.lockedUntil = '';
      try {
        await db.update(WORKSHEETS.ADMIN_USERS, user.id, loginPatch);
        if (user.lockedUntil) clearUserStateCache(user.id);
      } catch (err) {
        console.warn('[Auth] Failed to update lastLogin timestamp:', err.message);
      }

      const token = createSession(user);

      // Set hardened HTTP-only cookie with environment-aware Secure flag
      res.cookie('gym_session', token, getCookieOptions(req));

      return res.json({
        success: true,
        message: 'Authentication successful.',
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          fullName: user.fullName || user.name || user.username,
          email: user.email || ''
        }
      });
    } catch (err) {
      console.error('[Auth Login Error]:', err);
      return res.status(500).json({
        success: false,
        error: 'An internal error occurred during authentication.',
        code: 'SERVER_ERROR'
      });
    }
  },

  /**
   * POST /api/auth/logout
   */
  async logout(req, res) {
    if (req.sessionToken) {
      destroySession(req.sessionToken);
    }
    const cookieOpts = getCookieOptions(req);
    delete cookieOpts.maxAge;
    res.clearCookie('gym_session', cookieOpts);
    return res.json({
      success: true,
      message: 'Logged out successfully.'
    });
  },

  /**
   * GET /api/auth/me
   */
  async getMe(req, res) {
    if (!req.user) {
      return res.status(200).json({
        success: true,
        authenticated: false,
        user: null
      });
    }

    return res.json({
      success: true,
      authenticated: true,
      user: req.user
    });
  },

  /**
   * POST /api/auth/change-password
   * Enforces current password validation & strict password complexity policy.
   */
  async changePassword(req, res) {
    try {
      if (!req.user || !req.user.userId) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }

      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Both current password and new password are required.'
        });
      }

      // Validate complexity of new password
      const complexity = validatePasswordComplexity(newPassword);
      if (!complexity.valid) {
        return res.status(400).json({
          success: false,
          error: complexity.error,
          code: 'PASSWORD_TOO_WEAK'
        });
      }

      if (currentPassword === newPassword) {
        return res.status(400).json({
          success: false,
          error: 'New password must be different from current password.',
          code: 'PASSWORD_REUSED'
        });
      }

      const db = getDatabaseService();
      const user = await db.getById(WORKSHEETS.ADMIN_USERS, req.user.userId);
      if (!user) {
        return res.status(404).json({ success: false, error: 'User record not found.' });
      }

      const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          error: 'Current password is incorrect.',
          code: 'INVALID_CURRENT_PASSWORD'
        });
      }

      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newPassword, salt);
      // Bumping sessionVersion invalidates every token issued before this change,
      // on every instance, because each token carries its issuing version.
      const nextVersion = (Number(user.sessionVersion) || 0) + 1;
      await db.update(WORKSHEETS.ADMIN_USERS, user.id, {
        passwordHash,
        sessionVersion: nextVersion,
        updatedAt: new Date().toISOString()
      });

      // Drop the cached state and this instance's revocation timestamp so the
      // freshly issued cookie below is accepted immediately.
      clearUserStateCache(user.id);
      revokeUserSessions(user.id, Date.now() - 1000);

      const token = createSession({ ...user, passwordHash: undefined, sessionVersion: nextVersion });
      res.cookie('gym_session', token, getCookieOptions(req));

      return res.json({
        success: true,
        message: 'Password changed successfully. Other devices have been signed out.',
        token
      });
    } catch (err) {
      console.error('[ChangePassword Error]:', err);
      // Never surface internal error text (may include sheet names or paths).
      return res.status(500).json({
        success: false,
        error: 'An internal error occurred while changing the password.',
        code: 'SERVER_ERROR'
      });
    }
  }
};

module.exports = AuthController;
