/**
 * FITNESS CLUB TARSADI — CORE DATA ENGINE & ADAPTER LAYER
 * =========================================================
 * Bridges UI views to GymDB and backend REST APIs.
 * Zero LocalStorage dependency. All data is dynamically computed from live records.
 */

'use strict';

/**
 * Universal HTML entity escaping function to defeat Stored & Reflected XSS.
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
if (typeof window !== 'undefined') window.escapeHtml = escapeHtml;

/* ============================================================
   GYM CONFIGURATION
   ============================================================ */
const GYM_CONFIG = {
  name:         'Fitness Club Tarsadi',
  tagline:      'Train Hard. Live Strong.',
  description:  'Fitness Club Tarsadi is a premier fitness destination in Tarsadi, Kosamba, designed for functional training, strength building, and endurance conditioning.',
  phone:        '+91 99999 00000',
  email:        'fitnessclubtarsadi@gmail.com',
  address:      'Pgp Township, Kim - Kosamba Rd, Opp. Vaibhav Bungalows, Tarsadi, Kosamba, Gujarat 394120',
  mapsUrl:      'https://maps.app.goo.gl/hK9i2N3yXx6edGAd6',
  instagram:    'https://www.instagram.com/fitnessclubtarsadi/',
  currency:     '₹',
  membershipPlans: [
    {
      id: 'monthly',
      name: 'Monthly Plan',
      duration: '1 Month',
      price: '₹1,500',
      priceNote: 'Flexible monthly renewal',
      featured: false,
      features: ['Full Gym Access', 'Strength & Cardio Equipment', 'Locker Room Access']
    },
    {
      id: 'quarterly',
      name: 'Quarterly Plan',
      duration: '3 Months',
      price: '₹4,000',
      priceNote: 'Most popular option',
      featured: true,
      features: ['Full Gym Access', 'Strength & Cardio Equipment', 'Locker Room Access', 'Form Assessment']
    },
    {
      id: 'halfyearly',
      name: 'Half-Yearly Plan',
      duration: '6 Months',
      price: '₹7,500',
      priceNote: 'Semi-annual commitment',
      featured: false,
      features: ['Full Gym Access', 'All Equipment & Cardio', 'Locker Room Access', 'Trainer Guidance']
    },
    {
      id: 'annual',
      name: 'Annual Plan',
      duration: '12 Months',
      price: '₹13,000',
      priceNote: 'Best overall value',
      featured: false,
      features: ['Full Gym Access', 'Priority Machine Booking', 'Locker Room Access', 'Workout Routine Plan']
    }
  ],
  openingHours: [
    { day: 'Monday – Saturday', time: '6:00 AM – 9:30 PM' },
    { day: 'Sunday',            time: 'Closed / Special Workshops' }
  ],
  facilities: [
    {
      id: 1,
      name: 'Heavy Weights & Free Weights',
      icon: '🏋️',
      description: 'Progressive resistance training area with Olympic barbells, calibrated plates, and dumbbells.'
    },
    {
      id: 2,
      name: 'Cardio Suite',
      icon: '🏃',
      description: 'Endurance conditioning stations with treadmills, stationary cycles, and elliptical trainers.'
    },
    {
      id: 3,
      name: 'Cable & Machine Zone',
      icon: '💪',
      description: 'Dual adjustable pulleys, lat pulldowns, chest press, and leg press machines for targeted hypertrophy.'
    },
    {
      id: 4,
      name: 'Functional Training & Mobility',
      icon: '⚡',
      description: 'Dedicated functional floor for plyometrics, core conditioning, stretching, and mobility routines.'
    }
  ]
};

/* ============================================================
   HELPER UTILITIES
   ============================================================ */

function getTodayDate() {
  // The gym operates on Asia/Kolkata time (UTC+05:30). Using the UTC date directly
  // made every late-evening IST action roll over to "tomorrow" — audit FIN-06.
  const now = new Date();
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.toISOString().split('T')[0];
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatCurrency(amount) {
  if (amount === null || amount === undefined || isNaN(amount)) return '—';
  return '₹' + Number(amount).toLocaleString('en-IN');
}

function addMonthsClamped(dateString, months) {
  const base = String(dateString || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(base)) return '';
  const [y, m, d] = base.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const totalMonths = (y * 12) + (m - 1) + Number(months || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getDaysUntilExpiry(dateStr) {
  if (!dateStr) return null;
  const raw = String(dateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const parsed = new Date(dateStr);
    if (isNaN(parsed.getTime())) return null;
    const fallback = parsed.toISOString().split('T')[0];
    return getDaysUntilExpiry(fallback);
  }
  const todayStr = getTodayDate();
  const a = Date.parse(`${todayStr}T00:00:00Z`);
  const b = Date.parse(`${raw}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function getInitials(name) {
  return (name || 'Member').split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

/* ============================================================
   ACTIVE REPOSITORY ACCESSORS (POWERED BY GYMDB)
   ============================================================ */

function getMembers() {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.members.getAll();
  }
  return [];
}

function getMemberships() {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.memberships.getAll();
  }
  return GYM_CONFIG.membershipPlans || [];
}

function getMembershipById(id) {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.memberships.getById(id);
  }
  return (GYM_CONFIG.membershipPlans || []).find(p => p.id === id) || null;
}



function getPayments() {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.payments.getAll();
  }
  return [];
}

function getInquiries() {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.inquiries.getAll();
  }
  return [];
}

function getMemberById(id) {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.members.getById(id);
  }
  return null;
}

function getPaymentsByMember(memberId) {
  if (typeof window !== 'undefined' && window.GymDB) {
    return window.GymDB.payments.getByMemberId(memberId);
  }
  return [];
}







function getExpiringMembers(days = 30) {
  return getMembers().filter(m => {
    const d = getDaysUntilExpiry(m.expiryDate);
    return d !== null && d >= 0 && d <= days;
  }).sort((a, b) => getDaysUntilExpiry(a.expiryDate) - getDaysUntilExpiry(b.expiryDate));
}

function getPendingFees() {
  return getMembers().filter(m => m.pendingAmount > 0 || m.feeStatus === 'Pending' || m.feeStatus === 'Partial' || m.feeStatus === 'Overdue');
}

/* ============================================================
   DYNAMIC ANALYTICS COMPUTATIONS (ZERO SYNTHETIC VALUES)
   ============================================================ */

function getDashboardStats() {
  const members = getMembers();
  const payments = getPayments();
  const total = members.length;
  const active = members.filter(m => m.status === 'Active').length;
  const expired = members.filter(m => m.status === 'Expired').length;

  const pendingMembers = getPendingFees();
  const pendingAmount = pendingMembers.reduce((s, m) => s + (Number(m.pendingAmount) || (Number(m.feeAmount) || 0)), 0);
  const collected = payments.filter(p => p.status === 'Paid').reduce((s, p) => s + (Number(p.amount) || 0), 0);

  const expiring7 = members.filter(m => {
    const d = getDaysUntilExpiry(m.expiryDate);
    return d !== null && d >= 0 && d <= 7;
  }).length;

  return { total, active, expired, pendingAmount, collected, expiring7 };
}



function getRevenueData() {
  const payments = getPayments().filter(p => p.status === 'Paid');
  const members  = getMembers();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const months = [];
  const collected = [];
  const pending = [];

  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mLabel = monthNames[d.getMonth()];
    months.push(mLabel);

    const monthSum = payments
      .filter(p => p.date && p.date.startsWith(mStr))
      .reduce((s, p) => s + (Number(p.amount) || 0), 0);
    collected.push(monthSum);

    // Outstanding dues attributed to the month their due date falls in.
    // Previously this series was hard-coded to 0 (audit FIN-04).
    const monthPending = members
      .filter(m => m.feeDueDate && String(m.feeDueDate).startsWith(mStr))
      .reduce((s, m) => s + (Number(m.pendingAmount) || 0), 0);
    pending.push(Math.round(monthPending * 100) / 100);
  }

  return { months, collected, pending };
}

/**
 * RFC 4180 cell encoder with spreadsheet formula neutralisation.
 * A member named "=HYPERLINK(...)" must never execute when the export is opened.
 */
function csvCell(value) {
  if (value === null || value === undefined) return '""';
  let cell = String(value);
  if (/^[=+\-@\t\r]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replace(/"/g, '""') + '"';
}

function exportCSV(headers, rows, filename = 'data.csv') {
  const lines = [
    (headers || []).map(csvCell).join(','),
    ...(rows || []).map(row => (row || []).map(csvCell).join(','))
  ];

  // BOM keeps Excel reading the file as UTF-8 (₹ and Devanagari names).
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/* ============================================================
   SECURE AUTHENTICATION CLIENT INTERFACE
   ============================================================ */

function getCurrentUser() {
  try {
    const raw = sessionStorage.getItem('gym_admin_user');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function isAuthenticated() {
  return Boolean(getCurrentUser());
}

let _authCheckPromise = null;
async function checkAuthSession() {
  if (_authCheckPromise) return _authCheckPromise;
  _authCheckPromise = (async () => {
    try {
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Accept': 'application/json' }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.authenticated && data.user) {
          sessionStorage.setItem('gym_admin_user', JSON.stringify(data.user));
          return data.user;
        }
      }
    } catch (_) {}
    sessionStorage.removeItem('gym_admin_user');
    return null;
  })();
  try {
    return await _authCheckPromise;
  } finally {
    _authCheckPromise = null;
  }
}

async function logout() {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include'
    });
  } catch (_) {}
  sessionStorage.clear();
  window.location.replace('login.html');
}

// Global Exports
if (typeof window !== 'undefined') {
  window.GYM_CONFIG = GYM_CONFIG;
  window.getMembers = getMembers;
  window.getMemberships = getMemberships;
  window.getMembershipById = getMembershipById;
  window.getPayments = getPayments;
  window.getInquiries = getInquiries;
  window.getMemberById = getMemberById;
  window.getPaymentsByMember = getPaymentsByMember;
  window.getExpiringMembers = getExpiringMembers;
  window.getPendingFees = getPendingFees;
  window.getDashboardStats = getDashboardStats;
  window.getRevenueData = getRevenueData;
  window.getTodayDate = getTodayDate;
  window.addMonthsClamped = addMonthsClamped;
  window.formatDate = formatDate;
  window.formatCurrency = formatCurrency;
  window.getDaysUntilExpiry = getDaysUntilExpiry;
  window.getInitials = getInitials;
  window.exportCSV = exportCSV;
  window.csvCell = csvCell;
  window.getCurrentUser = getCurrentUser;
  window.isAuthenticated = isAuthenticated;
  window.checkAuthSession = checkAuthSession;
  window.logout = logout;
}
