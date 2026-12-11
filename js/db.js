/**
 * J3 Fitness Studio — Frontend Repository Layer (GymDB)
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
        name: 'J3 Fitness Studio',
        tagline: 'Train Hard. Live Strong.',
        address: 'Shop No. 309–318, Shrddha Plaza, Near V. S. Patel School, Tarsadi, Kosamba, Gujarat 394120',
        phone: '+91 99258 62362',
        email: 'j3fitnessstudio@gmail.com',
        currency: '₹'
      }
    }
  };

  let _isInitialized = false;
  let _initPromise = null;

  // Helper for async network requests with cookie credentials
  async function apiRequest(endpoint, method = 'GET', body = null) {
    if (typeof fetch === 'undefined') return null;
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
      const res = await fetch(`${API_BASE}${endpoint}`, options);
      if (!res.ok) {
        if (res.status === 401) {
          if (typeof window !== 'undefined' && window.location && window.location.pathname.includes('/admin/') && !window.location.pathname.endsWith('login.html')) {
            window.location.href = 'login.html';
          }
        }
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      console.warn(`[GymDB API] ${method} ${endpoint} failed:`, err.message);
      return null;
    }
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
        if (res && res.success && res.member) {
          _store.members.push(res.member);
          return res.member;
        }
        // Fallback optimistic insert
        const fallback = { ...data, id: data.id || `GYM-${Date.now().toString(36).toUpperCase()}` };
        _store.members.push(fallback);
        return fallback;
      },

      async update(id, data) {
        const idx = _store.members.findIndex(m => m.id === id || m.memberId === id);
        const res = await apiRequest(`/members/${encodeURIComponent(id)}`, 'PUT', data);

        if (res && res.success && res.member) {
          if (idx !== -1) _store.members[idx] = res.member;
          return res.member;
        }

        if (idx !== -1) {
          _store.members[idx] = { ..._store.members[idx], ...data };
          return _store.members[idx];
        }
        return null;
      },

      async delete(id) {
        const idx = _store.members.findIndex(m => m.id === id || m.memberId === id);
        if (idx !== -1) _store.members.splice(idx, 1);
        const res = await apiRequest(`/members/${encodeURIComponent(id)}`, 'DELETE');
        return Boolean(res && res.success);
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
        if (res && res.success && res.membership) {
          _store.memberships.push(res.membership);
          return res.membership;
        }
        _store.memberships.push(data);
        return data;
      },

      async update(id, data) {
        const idx = _store.memberships.findIndex(m => m.id === id);
        const res = await apiRequest(`/memberships/${encodeURIComponent(id)}`, 'PUT', data);
        if (res && res.success && res.membership) {
          if (idx !== -1) _store.memberships[idx] = res.membership;
          return res.membership;
        }
        if (idx !== -1) {
          _store.memberships[idx] = { ..._store.memberships[idx], ...data };
          return _store.memberships[idx];
        }
        return null;
      },

      async delete(id) {
        const idx = _store.memberships.findIndex(m => m.id === id);
        if (idx !== -1) _store.memberships.splice(idx, 1);
        const res = await apiRequest(`/memberships/${encodeURIComponent(id)}`, 'DELETE');
        return Boolean(res && res.success);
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
        if (res && res.success && res.payment) {
          _store.payments.push(res.payment);
          // Update member balance in store
          if (res.member) {
            const mIdx = _store.members.findIndex(m => m.id === res.member.id);
            if (mIdx !== -1) _store.members[mIdx] = res.member;
          }
          return res.payment;
        }

        const fallback = {
          ...data,
          id: `RCP-${Date.now().toString(36).toUpperCase()}`,
          date: data.date || GymDB.getLocalDate(),
          status: 'Paid',
          createdAt: new Date().toISOString()
        };
        _store.payments.push(fallback);
        return fallback;
      },

      async update(id, data) {
        const idx = _store.payments.findIndex(p => p.id === id);
        const res = await apiRequest(`/payments/${encodeURIComponent(id)}`, 'PUT', data);
        if (res && res.success && res.payment) {
          if (idx !== -1) _store.payments[idx] = res.payment;
          return res.payment;
        }
        if (idx !== -1) {
          _store.payments[idx] = { ..._store.payments[idx], ...data };
          return _store.payments[idx];
        }
        return null;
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
        if (res && res.success && res.inquiry) {
          _store.inquiries.push(res.inquiry);
          return res.inquiry;
        }
        const fallback = {
          ...data,
          id: `INQ-${Date.now().toString(36).toUpperCase()}`,
          date: data.date || GymDB.getLocalDate(),
          status: 'New',
          createdAt: new Date().toISOString()
        };
        _store.inquiries.push(fallback);
        return fallback;
      },

      async update(id, data) {
        const idx = _store.inquiries.findIndex(i => i.id === id);
        const res = await apiRequest(`/inquiries/${encodeURIComponent(id)}`, 'PUT', data);
        if (res && res.success && res.inquiry) {
          if (idx !== -1) _store.inquiries[idx] = res.inquiry;
          return res.inquiry;
        }
        if (idx !== -1) {
          _store.inquiries[idx] = { ..._store.inquiries[idx], ...data };
          return _store.inquiries[idx];
        }
        return null;
      },

      async convert(id, conversionData = {}) {
        const res = await apiRequest(`/inquiries/${encodeURIComponent(id)}/convert`, 'POST', conversionData);
        if (res && res.success) {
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
        throw new Error((res && res.error) || 'Failed to convert inquiry.');
      }
    },

    // ── Reminders Repository ─────────────────────────────────────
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
      }
    },

    // ── Settings Repository ──────────────────────────────────────
    settings: {
      get() {
        return { ..._store.settings };
      },

      async update(data) {
        _store.settings = { ..._store.settings, ...data };
        await apiRequest('/settings', 'PUT', data);
        return _store.settings;
      }
    }
  };

  // Expose GymDB to global
  global.GymDB = GymDB;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GymDB;
  }
})(typeof window !== 'undefined' ? window : global);
