/**
 * Fitness Club Tarsadi — Admin Layout Controller
 * Handles sidebar drawer, responsive gestures, backend auth verification,
 * dynamic user profile rendering, and active page highlighting.
 */
'use strict';

// Back/Forward cache protection
window.addEventListener('pageshow', function(event) {
  if (event.persisted) {
    window.location.reload();
  }
});

// Start auth verification immediately (in parallel with DOM parsing & GymDB.init)
const _isAdminLoginPage = typeof window !== 'undefined' && window.location && window.location.pathname.endsWith('login.html');
const _earlyAuthPromise = (!_isAdminLoginPage && typeof checkAuthSession === 'function')
  ? checkAuthSession()
  : null;

function applyAdminUserProfile(user) {
  if (!user) return;
  document.querySelectorAll('.admin-profile-name').forEach(el => {
    el.textContent = user.fullName || user.username;
  });
  document.querySelectorAll('.admin-profile-role').forEach(el => {
    el.textContent = user.role || 'Staff';
  });
  document.querySelectorAll('.admin-avatar').forEach(el => {
    el.textContent = getInitials(user.fullName || user.username);
  });
}

document.addEventListener('DOMContentLoaded', async function() {
  const isLoginPage = window.location.pathname.endsWith('login.html');

  // Verify backend authentication before revealing any admin content
  if (!isLoginPage) {
    const user = await (_earlyAuthPromise || checkAuthSession());
    if (!user) {
      document.documentElement.innerHTML = '';
      sessionStorage.clear();
      window.location.replace('login.html');
      return;
    }

    // Authenticated: reveal page by removing head shield
    const shield = document.getElementById('auth-shield');
    if (shield) shield.remove();
    applyAdminUserProfile(user);
  }

  // Active sidebar link — highlight current page
  const currentPage = window.location.pathname.split('/').pop() || 'dashboard.html';
  document.querySelectorAll('.sidebar-item').forEach(item => {
    const href = item.getAttribute('href') || '';
    if (href && href.includes(currentPage)) {
      item.classList.add('active');
    }
  });

  // Mobile sidebar elements
  const menuBtn  = document.getElementById('topbar-menu-btn');
  const sidebar  = document.getElementById('sidebar') || document.getElementById('sidebar-container');
  const overlay  = document.getElementById('sidebar-overlay');
  const closeBtn = document.getElementById('sidebar-close');

  function isMobile() {
    return window.innerWidth <= 1024;
  }

  function openSidebar() {
    if (!sidebar) return;
    sidebar.classList.add('mobile-open');
    overlay?.classList.add('show');
    document.body.style.overflow = 'hidden';
    menuBtn?.setAttribute('aria-expanded', 'true');
  }

  function closeSidebar() {
    if (!sidebar) return;
    sidebar.classList.remove('mobile-open');
    overlay?.classList.remove('show');
    if (!document.querySelector('.modal-backdrop.open')) {
      document.body.style.overflow = '';
    }
    menuBtn?.setAttribute('aria-expanded', 'false');
  }

  // Hamburger toggle
  menuBtn?.addEventListener('click', function() {
    if (sidebar?.classList.contains('mobile-open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  overlay?.addEventListener('click', closeSidebar);
  closeBtn?.addEventListener('click', closeSidebar);

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      if (sidebar?.classList.contains('mobile-open')) {
        closeSidebar();
      }
    }
  });

  document.querySelectorAll('.sidebar-item').forEach(item => {
    item.addEventListener('click', function() {
      if (isMobile()) {
        setTimeout(closeSidebar, 80);
      }
    });
  });

  window.addEventListener('resize', function() {
    if (!isMobile()) {
      closeSidebar();
    }
  });

  // Logout handler
  document.querySelectorAll('[data-logout]').forEach(btn => {
    btn.addEventListener('click', async function(e) {
      e.preventDefault();
      if (confirm('Are you sure you want to logout?')) {
        await logout();
      }
    });
  });

  // Global search focus shortcut (/)
  document.addEventListener('keydown', function(e) {
    if (e.key === '/' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) {
      e.preventDefault();
      document.getElementById('global-search')?.focus();
    }
  });

  // Update page title and subtitle in topbar (if dynamically set)
  const titleEl    = document.getElementById('topbar-title');
  const subtitleEl = document.getElementById('topbar-subtitle');
  if (titleEl && window.PAGE_TITLE)       titleEl.textContent = window.PAGE_TITLE;
  if (subtitleEl && window.PAGE_SUBTITLE) subtitleEl.textContent = window.PAGE_SUBTITLE;
});
