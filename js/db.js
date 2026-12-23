/**
 * Fitness Club Tarsadi — Frontend Repository Layer (GymDB)
 * ============================================================
 * Provides synchronous repository interfaces for the UI while
 * persisting all business data via the backend REST API (/api/...).
 * Single source of truth is backend database (Google Sheets).
 * Zero LocalStorage dependency for business data.
 */

(function(global) {
  'use strict';

  // Base API configuration
  const API_BASE = (typeof window !== 'undefined' && window.location && window.location.origin)
    ? `${window.location.origin}/api`
    : 'http://localhost:5000/api';

  // In-memory data store for sub-millisecond UI queries
  let _store = {
    members: [],
    memberships: [
      { id: 'monthly', name: 'Monthly Plan', durationMonths: 1, price: 1500, feeAmount: 1500 },
      { id: 'quarterly', name: 'Quarterly Plan', durationMonths: 3, price: 4000, feeAmount: 4000 },
      { id: 'halfyearly', name: 'Half-Yearly Plan', durationMonths: 6, price: 7500, feeAmount: 7500 },
      { id: 'annual', name: 'Annual Plan', durationMonths: 12, price: 13000, feeAmount: 13000 }
    ],
    payments: [],
    inquiries: [],
    messages: [],
    reminders: [],
    settings: {
      gymInfo: {
        name: 'Fitness Club Tarsadi',
        tagline: 'Train Hard. Live Strong.',
        address: 'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120',
        phone: '+91 99999 00000',
        email: 'fitnessclubtarsadi@gmail.com',
        currency: '₹'
      }
    }
  };

  let _isInitialized = false;
  let _initPromise = null;

  /**
   * Builds an error that preserves the backend's HTTP status and machine code,
   * so callers can show the server's own message instead of inventing one.
   */
  function apiError(message, status, code) {
    const err = new Error(message || 'Request failed.');
    err.name   = 'ApiError';
    err.status = Number(status) || 0;
    err.code   = code || 'REQUEST_FAILED';
    return err;
  }

  /**
   * Helper for async network requests with cookie credentials.
   * Always settles with a parsed payload or throws an ApiError — it never
   * returns null, because a silent null is what allowed the UI to show
   * "saved" for writes the backend never accepted.
   */
  async function apiRequest(endpoint, method = 'GET', body = null) {
    if (typeof fetch === 'undefined') {
      throw apiError('This browser does not support the API client.', 0, 'NO_FETCH');
    }

    let res;
    try {
      const options = {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        }
      };
      if (body) options.body = JSON.stringify(body);
      res = await fetch(`${API_BASE}${endpoint}`, options);
    } catch (networkErr) {
      console.warn(`[GymDB API] ${method} ${endpoint} network failure:`, networkErr.message);
      throw apiError('Network error — the server could not be reached.', 0, 'NETWORK_ERROR');
    }

    let payload = null;
    try { payload = await res.json(); } catch (_) { /* empty or non-JSON body */ }

    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined' && window.location &&
          window.location.pathname.includes('/admin/') && !window.location.pathname.endsWith('login.html')) {
        window.location.href = 'login.html';
      }
      const message = (payload && (payload.error || payload.errorMessage || payload.message)) || `Request failed (HTTP ${res.status}).`;
      throw apiError(message, res.status, (payload && payload.code) || `HTTP_${res.status}`);
    }

    return payload || {};
  }

  const GymDB = {
    get isInitialized() {
      return _isInitialized;
    },

    get ready() {
      if (!_initPromise) GymDB.init();
      return _initPromise;
    },

    getLocalDate() {
      const now = new Date();
      return now.toISOString().split('T')[0];
    },

    async init(force = false) {
      if (_isInitialized && !force) return _initPromise;

      _initPromise = (async () => {
        try {
          const data = await apiRequest('/sync/all', 'GET');
          if (data && typeof data === 'object') {
            if (Array.isArray(data.members)) _store.members = data.members;
            if (Array.isArray(data.memberships) && data.memberships.length) _store.memberships = data.memberships;
            if (Array.isArray(data.payments)) _store.payments = data.payments;
            if (Array.isArray(data.inquiries)) _store.inquiries = data.inquiries;
            if (Array.isArray(data.messages)) _store.messages = data.messages;
            if (Array.isArray(data.reminders)) _store.reminders = data.reminders;
            if (data.settings) _store.settings = { ..._store.settings, ...data.settings };
          }
        } catch (err) {
          console.warn('[GymDB] Init fetch error, using local state:', err);
        }

        _isInitialized = true;
        if (typeof document !== 'undefined' && document.dispatchEvent) {
          document.dispatchEvent(new CustomEvent('gymdb:ready', { detail: _store }));
        }
        return _store;
      })();

      return _initPromise;
    },

    async sync() {
      return GymDB.init(true);
    },

    // ── Members Repository ───────────────────────────────────────
    members: {
      getAll() {
        return [..._store.members];
      },

      getById(id) {
        if (!id) return null;
        return _store.members.find(m => m.id === id || m.memberId === id) || null;
      },

      async create(data) {
        const res = await apiRequest('/members', 'POST', data);
        if (!res || !res.success || !res.member) {
          throw apiError((res && res.error) || 'Member could not be created.', 0, 'MEMBER_CREATE_FAILED');
        }
        _store.members.push(res.member);
        return res.member;
      },

      async update(id, data) {
        const res = await apiRequest(`/members/${encodeURIComponent(id)}`, 'PUT', data);
        if (!res || !res.success || !res.member) {
          throw apiError((res && res.error) || 'Member could not be updated.', 0, 'MEMBER_UPDATE_FAILED');
        }
        const idx = _store.members.findIndex(m => m.id === id || m.memberId === id);
        if (idx !== -1) _store.members[idx] = res.member;
        else _store.members.push(res.member);
        return res.member;
      },

      async delete(id) {
        const res = await apiRequest(`/members/${encodeURIComponent(id)}`, 'DELETE');
        if (!res || !res.success) {
          throw apiError((res && res.error) || 'Member could not be deleted.', 0, 'MEMBER_DELETE_FAILED');
        }
        const idx = _store.members.findIndex(m => m.id === id || m.memberId === id);
        if (idx !== -1) _store.members.splice(idx, 1);
        return true;
      }
    },

    // ── Memberships Repository ───────────────────────────────────
    memberships: {
      getAll() {
        return [..._store.memberships];
      },

      getById(id) {
        return _store.memberships.find(m => m.id === id) || null;
      },

      async create(data) {
        const res = await apiRequest('/memberships', 'POST', data);
        if (!res || !res.success || !res.membership) {
          throw apiError((res && res.error) || 'Plan could not be created.', 0, 'PLAN_CREATE_FAILED');
        }
        _store.memberships.push(res.membership);
        return res.membership;
      },

      async update(id, data) {
        const res = await apiRequest(`/memberships/${encodeURIComponent(id)}`, 'PUT', data);
        if (!res || !res.success || !res.membership) {
          throw apiError((res && res.error) || 'Plan could not be updated.', 0, 'PLAN_UPDATE_FAILED');
        }
        const idx = _store.memberships.findIndex(m => m.id === id);
        if (idx !== -1) _store.memberships[idx] = res.membership;
        else _store.memberships.push(res.membership);
        return res.membership;
      },

      async delete(id) {
        const res = await apiRequest(`/memberships/${encodeURIComponent(id)}`, 'DELETE');
        if (!res || !res.success) {
          throw apiError((res && res.error) || 'Plan could not be deleted.', 0, 'PLAN_DELETE_FAILED');
        }
        const idx = _store.memberships.findIndex(m => m.id === id);
        if (idx !== -1) _store.memberships.splice(idx, 1);
        return true;
      }
    },

    // ── Payments Repository ──────────────────────────────────────
    payments: {
      getAll() {
        return [..._store.payments];
      },

      getById(id) {
        return _store.payments.find(p => p.id === id) || null;
      },

      getByMemberId(memberId) {
        return _store.payments.filter(p => p.memberId === memberId);
      },

      async create(data) {
        const res = await apiRequest('/payments', 'POST', data);
        if (!res || !res.success || !res.payment) {
          throw apiError((res && res.error) || 'Payment could not be recorded.', 0, 'PAYMENT_CREATE_FAILED');
        }
        _store.payments.push(res.payment);
        // The backend returns the reconciled member; mirror it so balances stay exact.
        if (res.member) {
          const mIdx = _store.members.findIndex(m => m.id === res.member.id);
          if (mIdx !== -1) _store.members[mIdx] = res.member;
          else _store.members.push(res.member);
        }
        return res.payment;
      },

      async update(id, data) {
        const res = await apiRequest(`/payments/${encodeURIComponent(id)}`, 'PUT', data);
        if (!res || !res.success || !res.payment) {
          throw apiError((res && res.error) || 'Payment could not be updated.', 0, 'PAYMENT_UPDATE_FAILED');
        }
        const idx = _store.payments.findIndex(p => p.id === id);
        if (idx !== -1) _store.payments[idx] = res.payment;
        else _store.payments.push(res.payment);
        if (res.member) {
          const mIdx = _store.members.findIndex(m => m.id === res.member.id);
          if (mIdx !== -1) _store.members[mIdx] = res.member;
        }
        return res.payment;
      }
    },

    // ── Inquiries Repository ─────────────────────────────────────
    inquiries: {
      getAll() {
        return [..._store.inquiries];
      },

      getById(id) {
        return _store.inquiries.find(i => i.id === id) || null;
      },

      async create(data) {
        const res = await apiRequest('/inquiries', 'POST', data);
        if (!res || !res.success || !res.inquiry) {
          throw apiError((res && res.error) || 'Inquiry could not be submitted.', 0, 'INQUIRY_CREATE_FAILED');
        }
        _store.inquiries.push(res.inquiry);
        return res.inquiry;
      },

      async update(id, data) {
        const res = await apiRequest(`/inquiries/${encodeURIComponent(id)}`, 'PUT', data);
        if (!res || !res.success || !res.inquiry) {
          throw apiError((res && res.error) || 'Inquiry could not be updated.', 0, 'INQUIRY_UPDATE_FAILED');
        }
        const idx = _store.inquiries.findIndex(i => i.id === id);
        if (idx !== -1) _store.inquiries[idx] = res.inquiry;
        else _store.inquiries.push(res.inquiry);
        return res.inquiry;
      },

      async convert(id, conversionData = {}) {
        const res = await apiRequest(`/inquiries/${encodeURIComponent(id)}/convert`, 'POST', conversionData);
        if (!res || !res.success) {
          throw apiError((res && res.error) || 'Failed to convert inquiry.', 0, 'INQUIRY_CONVERT_FAILED');
        }
        if (res.member) {
          const mIdx = _store.members.findIndex(m => m.id === res.member.id);
          if (mIdx !== -1) _store.members[mIdx] = res.member;
          else _store.members.push(res.member);
        }
        if (res.inquiry) {
          const iIdx = _store.inquiries.findIndex(i => i.id === res.inquiry.id);
          if (iIdx !== -1) _store.inquiries[iIdx] = res.inquiry;
        }
        return res;
      }
    },

    // ── Reminder & Message Cache ─────────────────────────────────
    // Durable rows are written by the backend (/api/email/send, /api/email/bulk).
    // These helpers only keep the in-memory view aligned for dedupe checks.
    reminders: {
      getAll() {
        return [..._store.reminders];
      },

      isDuplicate(memberId, reminderType, targetDate, channel) {
        return _store.reminders.some(r =>
          r.memberId === memberId &&
          r.reminderType === reminderType &&
          r.targetDate === targetDate &&
          (!channel || r.channel === channel)
        );
      },

      record(entry = {}) {
        _store.reminders.push({ ...entry, sentAt: entry.sentAt || new Date().toISOString() });
        return true;
      }
    },

    messages: {
      getAll() {
        return [..._store.messages];
      },

      log(entry = {}) {
        _store.messages.push({ ...entry, sentAt: entry.sentAt || new Date().toISOString() });
        return true;
      }
    },

    // ── Settings Repository ──────────────────────────────────────
    settings: {
      get() {
        return { ..._store.settings };
      },

      async update(data) {
        const res = await apiRequest('/settings', 'PUT', data);
        if (!res || !res.success) {
          throw apiError((res && res.error) || 'Settings could not be saved.', 0, 'SETTINGS_UPDATE_FAILED');
        }
        // The endpoint returns only a message, so mirror the accepted payload.
        _store.settings = { ..._store.settings, ...(res.settings || data) };
        return _store.settings;
      }
    }
  };

  // Expose GymDB to global
  global.GymDB = GymDB;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GymDB;
  }

  // Pre-start /api/sync/all immediately on authenticated admin pages so data
  // downloads in parallel with HTML parsing and /api/auth/me.
  if (typeof window !== 'undefined' && window.location &&
      window.location.pathname.includes('/admin/') &&
      !window.location.pathname.endsWith('login.html')) {
    GymDB.init();
  }
})(typeof window !== 'undefined' ? window : global);
