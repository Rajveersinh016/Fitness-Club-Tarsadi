/**
 * MEMBERS JS — Table, Search, Filter, Pagination, Full Real-Time Backend CRUD
 * =========================================================================
 * Full CRUD operations directly synchronized with Google Sheets / GymDB.
 */
'use strict';

// ── State ──────────────────────────────────────────────────
let allMembers    = [];
let filteredData  = [];
let paginator     = null;
const PAGE_SIZE   = 10;
let sortField     = null;
let sortDir       = 'asc';

document.addEventListener('DOMContentLoaded', async function() {
  if (typeof window !== 'undefined' && window.GymDB) {
    await window.GymDB.ready;
  }
  allMembers   = getMembers();
  filteredData = [...allMembers];

  // Refresh when GymDB finishes initial server sync
  document.addEventListener('gymdb:ready', function() {
    allMembers   = getMembers();
    applyFilter(getActiveFilter(), document.getElementById('member-search')?.value || '');
    refreshPaymentSelect();
    refreshPlanDropdowns();
  });

  // Check URL params
  const params = new URLSearchParams(window.location.search);
  const searchQ  = params.get('search')  || '';
  const filterQ  = params.get('filter')  || 'all';
  const actionQ  = params.get('action')  || '';

  if (searchQ) {
    const searchEl = document.getElementById('member-search');
    if (searchEl) { searchEl.value = searchQ; }
    applyFilter(filterQ, searchQ);
  } else {
    applyFilter(filterQ, '');
  }

  if (actionQ === 'add') {
    setTimeout(() => {
      initAddMemberDates();
      openModal('add-member-modal');
    }, 300);
  }

  document.getElementById('add-member-btn')?.addEventListener('click', function() {
    initAddMemberDates();
  });

  // Event listeners for search & filters
  document.getElementById('member-search')?.addEventListener('input', debounce(function() {
    applyFilter(getActiveFilter(), this.value);
  }, 200));

  document.getElementById('status-filter')?.addEventListener('change', function() {
    applyFilter(this.value, document.getElementById('member-search')?.value || '');
  });

  document.getElementById('membership-filter')?.addEventListener('change', function() {
    applyFilter(getActiveFilter(), document.getElementById('member-search')?.value || '');
  });

  // Table header sorting
  document.querySelectorAll('th.sortable').forEach(th => {
    th.addEventListener('click', function() {
      const field = this.dataset.sort;
      if (sortField === field) {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        sortField = field;
        sortDir = 'asc';
      }
      document.querySelectorAll('th.sortable').forEach(h => h.classList.remove('sort-asc', 'sort-desc'));
      this.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
      applySorting();
      renderTable();
    });
  });

  // Add Member form & button
  const addForm = document.getElementById('add-member-form');
  if (addForm) {
    addForm.addEventListener('submit', handleAddMember);
  }
  document.getElementById('submit-add-member-btn')?.addEventListener('click', function(e) {
    if (addForm) {
      e.preventDefault();
      handleAddMember(e);
    }
  });

  // Edit Member form & button
  const editForm = document.getElementById('edit-member-form');
  if (editForm) {
    editForm.addEventListener('submit', handleEditMember);
  }
  document.getElementById('submit-edit-member-btn')?.addEventListener('click', function(e) {
    if (editForm) {
      e.preventDefault();
      handleEditMember(e);
    }
  });

  // Plan price & end-date auto-calculation listeners
  document.getElementById('add-plan')?.addEventListener('change', function() {
    updatePlanHint(this.value, 'add-plan-price-hint');
    syncAddEndDate();
  });
  document.getElementById('add-join-date')?.addEventListener('change', function() {
    syncAddEndDate();
  });
  document.getElementById('add-expiry-date')?.addEventListener('input', function() {
    addExpiryManual = true;
  });

  document.getElementById('edit-plan')?.addEventListener('change', function() {
    updatePlanHint(this.value, 'edit-plan-price-hint');
    syncEditEndDate();
  });
  document.getElementById('edit-join-date')?.addEventListener('change', function() {
    syncEditEndDate();
  });
  document.getElementById('edit-expiry-date')?.addEventListener('input', function() {
    editExpiryManual = true;
  });
  document.getElementById('edit-recalc-expiry-btn')?.addEventListener('click', function() {
    editExpiryManual = false;
    syncEditEndDate(true);
  });

  // Initial Render & Stats
  initAddMemberDates();
  renderTable();
  updateStats();
  refreshPaymentSelect();
  refreshPlanDropdowns();
});

let addExpiryManual = false;
let editExpiryManual = false;

function getPlanDurationMonths(val) {
  const plans = getMemberships();
  const p = plans.find(x => x.name === val || x.id === val);
  if (p && Number(p.durationMonths) > 0) return Number(p.durationMonths);
  const lower = String(val || '').toLowerCase();
  if (lower.includes('annual') || lower.includes('year')) return 12;
  if (lower.includes('half')) return 6;
  if (lower.includes('quarter')) return 3;
  return 1;
}

function computeEndDate(joinDateStr, planVal) {
  if (!joinDateStr) return '';
  const months = getPlanDurationMonths(planVal);
  if (typeof addMonthsClamped === 'function') {
    return addMonthsClamped(joinDateStr, months);
  }
  return '';
}

function initAddMemberDates() {
  addExpiryManual = false;
  const joinEl = document.getElementById('add-join-date');
  if (joinEl && !joinEl.value) {
    joinEl.value = typeof getTodayDate === 'function'
      ? getTodayDate()
      : new Date().toISOString().split('T')[0];
  }
  syncAddEndDate(true);
}

function syncAddEndDate(force = false) {
  if (addExpiryManual && !force) return;
  const joinVal = document.getElementById('add-join-date')?.value;
  const planVal = document.getElementById('add-plan')?.value;
  const expEl = document.getElementById('add-expiry-date');
  const hintEl = document.getElementById('add-expiry-hint');
  if (!expEl || !joinVal) return;

  if (planVal) {
    const end = computeEndDate(joinVal, planVal);
    if (end) {
      expEl.value = end;
      const months = getPlanDurationMonths(planVal);
      if (hintEl) hintEl.textContent = `Auto-calculated: ${months} month${months === 1 ? '' : 's'} from Join Date (editable)`;
    }
  } else {
    const end = computeEndDate(joinVal, 'Monthly');
    if (end && !expEl.value) expEl.value = end;
    if (hintEl) hintEl.textContent = 'Select a plan to auto-calculate End Date (editable)';
  }
}

function syncEditEndDate(force = false) {
  if (editExpiryManual && !force) return;
  const joinVal = document.getElementById('edit-join-date')?.value;
  const planVal = document.getElementById('edit-plan')?.value;
  const expEl = document.getElementById('edit-expiry-date');
  if (!expEl || !joinVal || !planVal) return;
  const end = computeEndDate(joinVal, planVal);
  if (end) expEl.value = end;
}

function updatePlanHint(val, hintElId) {
  const hint = document.getElementById(hintElId);
  if (!hint) return;
  const plans = getMemberships();
  const p = plans.find(x => x.name === val || x.id === val);
  if (p) {
    const m = Number(p.durationMonths) || 1;
    const dur = m === 1 ? '1 Month' : (m === 12 ? '1 Year' : `${m} Months`);
    const price = Number(p.price) || Number(p.feeAmount) || 0;
    hint.textContent = `💰 Selected Plan Cost: ₹${price.toLocaleString('en-IN')} (Duration: ${dur})`;
    hint.style.display = 'block';
  } else {
    hint.textContent = '';
    hint.style.display = 'none';
  }
}

/**
 * Builds escaped <option> markup for the plan dropdowns.
 * Plan names are user-editable, so every interpolation is HTML-escaped.
 */
function buildPlanOptions(plans) {
  return '<option value="">Select plan</option>' +
    plans.map(p => {
      const months = Number(p.durationMonths) || 1;
      const dur = months === 1 ? '1 Month' : (months === 12 ? '1 Year' : `${months} Months`);
      const price = Number(p.price) || Number(p.feeAmount) || 0;
      const label = `${p.name} (${dur}) — ₹${price.toLocaleString('en-IN')}`;
      return `<option value="${escapeHtml(p.name)}">${escapeHtml(label)}</option>`;
    }).join('');
}

function refreshPlanDropdowns() {
  const plans = getMemberships();
  if (!plans || plans.length === 0) return;

  const addSel = document.getElementById('add-plan');
  if (addSel) {
    const cur = addSel.value;
    addSel.innerHTML = buildPlanOptions(plans);
    if (cur) addSel.value = cur;
  }

  const editSel = document.getElementById('edit-plan');
  if (editSel) {
    const cur = editSel.value;
    editSel.innerHTML = buildPlanOptions(plans);
    if (cur) editSel.value = cur;
  }

  const filterSel = document.getElementById('membership-filter');
  if (filterSel) {
    const cur = filterSel.value;
    filterSel.innerHTML = '<option value="all">All Plans</option>' +
      plans.map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join('');
    if (cur) filterSel.value = cur;
  }
}

function debounce(fn, delay) {
  let t;
  return function(...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), delay); };
}

function getActiveFilter() {
  return document.getElementById('status-filter')?.value || 'all';
}

function applyFilter(status, search) {
  const membershipFilter = document.getElementById('membership-filter')?.value || 'all';
  const q = (search || '').toLowerCase().trim();

  filteredData = allMembers.filter(m => {
    const days = getDaysUntilExpiry(m.expiryDate);
    const matchStatus     = status === 'all' || (m.status && m.status.toLowerCase() === status.toLowerCase()) ||
                            (status === 'expiring7' && days !== null && days >= 0 && days <= 7) ||
                            (status === 'expiring'  && days !== null && days >= 0 && days <= 30) ||
                            (status === 'pending'   && (m.feeStatus === 'Pending' || m.pendingAmount > 0)) ||
                            (status === 'partial'   && m.feeStatus === 'Partial') ||
                            (status === 'overdue'   && m.feeStatus === 'Overdue');
    const matchMembership = membershipFilter === 'all' || m.membership === membershipFilter;
    const matchSearch     = !q || (m.name && m.name.toLowerCase().includes(q)) ||
                            (m.id && m.id.toLowerCase().includes(q)) ||
                            (m.phone && m.phone.includes(q)) ||
                            (m.email && m.email.toLowerCase().includes(q));
    return matchStatus && matchMembership && matchSearch;
  });

  if (sortField) applySorting();
  currentMemberPage = 1;
  renderTable();
  updateStats();
}

function applySorting() {
  filteredData.sort((a, b) => {
    let va = a[sortField] || '', vb = b[sortField] || '';
    if (typeof va === 'string') va = va.toLowerCase();
    if (typeof vb === 'string') vb = vb.toLowerCase();
    return sortDir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
  });
}

let currentMemberPage = 1;

function renderTable() {
  const tbody = document.getElementById('members-tbody');
  if (!tbody) return;

  if (filteredData.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state">
      <span class="empty-state-icon">👥</span>
      <h3>No Members Found</h3>
      <p>No members match the current search or filter criteria.</p>
    </div></td></tr>`;
    const pagInfo = document.getElementById('pagination-info');
    if (pagInfo) pagInfo.textContent = 'Showing 0 members';
    const pagCtrl = document.getElementById('pagination');
    if (pagCtrl) pagCtrl.innerHTML = '';
    return;
  }

  const totalPages = Math.ceil(filteredData.length / PAGE_SIZE) || 1;
  if (currentMemberPage > totalPages) currentMemberPage = totalPages;
  if (currentMemberPage < 1) currentMemberPage = 1;

  const startIdx = (currentMemberPage - 1) * PAGE_SIZE;
  const endIdx = Math.min(startIdx + PAGE_SIZE, filteredData.length);
  const pageSlice = filteredData.slice(startIdx, endIdx);

  renderPageRows(pageSlice);

  const pagInfo = document.getElementById('pagination-info');
  if (pagInfo) {
    pagInfo.textContent = `Showing ${startIdx + 1}–${endIdx} of ${filteredData.length} members`;
  }

  const pagCtrl = document.getElementById('pagination');
  if (pagCtrl) {
    if (totalPages <= 1) {
      pagCtrl.innerHTML = '';
    } else {
      let btns = `<button class="pagination-btn" ${currentMemberPage === 1 ? 'disabled' : ''} onclick="goToMemberPage(${currentMemberPage - 1})">‹ Prev</button>`;
      for (let i = 1; i <= totalPages; i++) {
        btns += `<button class="pagination-btn ${i === currentMemberPage ? 'active' : ''}" onclick="goToMemberPage(${i})">${i}</button>`;
      }
      btns += `<button class="pagination-btn ${currentMemberPage === totalPages ? 'disabled' : ''} onclick="goToMemberPage(${currentMemberPage + 1})">Next ›</button>`;
      pagCtrl.innerHTML = btns;
    }
  }
}

window.goToMemberPage = function(p) {
  currentMemberPage = p;
  renderTable();
};

function renderPageRows(members) {
  const tbody = document.getElementById('members-tbody');
  if (!tbody) return;

  tbody.innerHTML = members.map(m => {
    const days = getDaysUntilExpiry(m.expiryDate);
    const feeCls = m.feeStatus === 'Paid' ? 'success' : (m.feeStatus === 'Partial' ? 'warning' : (m.feeStatus === 'Overdue' ? 'danger' : 'warning'));
    const statCls = m.status === 'Active' ? 'success' : (m.status === 'Expired' ? 'danger' : 'warning');

    return `
      <tr>
        <td style="font-family:monospace; font-size:var(--font-xs); color:var(--text-muted);">${escapeHtml(m.id)}</td>
        <td>
          <div class="member-cell">
            <div class="member-avatar" aria-hidden="true">${escapeHtml(getInitials(m.name))}</div>
            <div>
              <div style="font-weight:600; color:var(--text-primary);">${escapeHtml(m.name)}</div>
              <div style="font-size:var(--font-xs); color:var(--text-muted);">${escapeHtml(m.email || '—')}</div>
            </div>
          </div>
        </td>
        <td><a href="tel:${encodeURIComponent(m.phone)}" style="color:var(--text-secondary); text-decoration:none;">${escapeHtml(m.phone)}</a></td>
        <td><span class="badge badge-neutral">${escapeHtml(m.membership)}</span></td>
        <td style="font-size:var(--font-xs);">${formatDate(m.joinDate)}</td>
        <td style="font-size:var(--font-xs);">
          ${formatDate(m.expiryDate)}
          ${days !== null && days === 0 ? `<br><span style="color:var(--danger); font-size:10px; font-weight:700;">Ends today</span>` : ''}
          ${days !== null && days > 0 && days <= 7 ? `<br><span style="color:var(--warning); font-size:10px; font-weight:700;">Ends in ${days}d</span>` : ''}
          ${days !== null && days > 7 && days <= 30 ? `<br><span style="color:var(--text-muted); font-size:10px;">in ${days}d</span>` : ''}
          ${days !== null && days < 0 ? `<br><span style="color:var(--danger); font-size:10px; font-weight:700;">Expired ${Math.abs(days)}d ago</span>` : ''}
        </td>
        <td>
          <span class="badge badge-${feeCls}">${escapeHtml(m.feeStatus || 'Pending')}</span>
          ${m.pendingAmount > 0 ? `<div style="font-size:10px; color:var(--danger); margin-top:2px;">₹${Number(m.pendingAmount).toLocaleString('en-IN')} due</div>` : ''}
        </td>
        <td><span class="badge badge-${statCls}">${escapeHtml(m.status)}</span></td>
        <td>
          <div class="table-actions">
            <a href="member-profile.html?id=${encodeURIComponent(m.id)}" class="action-btn view" title="View Profile" aria-label="View profile of ${escapeHtml(m.name)}">👁</a>
            <button class="action-btn edit" onclick="openEditMember(${jsArg(m.id)})" title="Edit Member" aria-label="Edit ${escapeHtml(m.name)}">✏️</button>
            <button class="action-btn pay" onclick="openPaymentFor(${jsArg(m.id)})" title="Record Payment" aria-label="Record payment for ${escapeHtml(m.name)}">💳</button>
            <button class="action-btn" onclick="openEmailReminder(${jsArg(m.id)})" title="Send Email" aria-label="Send email to ${escapeHtml(m.name)}">✉️</button>
            <button class="action-btn delete" onclick="deleteMember(${jsArg(m.id)})" title="Delete Member" aria-label="Delete ${escapeHtml(m.name)}">🗑</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function updateStats() {
  const members = getMembers();
  const totalEl = document.getElementById('stat-total');
  if (totalEl) totalEl.textContent = members.length;

  const activeEl = document.getElementById('stat-active');
  if (activeEl) activeEl.textContent = members.filter(m => m.status === 'Active').length;

  const expiringEl = document.getElementById('stat-expiring');
  if (expiringEl) expiringEl.textContent = members.filter(m => {
    const d = getDaysUntilExpiry(m.expiryDate);
    return d !== null && d >= 0 && d <= 30;
  }).length;

  const pendingEl = document.getElementById('stat-pending') || document.getElementById('stat-irregular');
  if (pendingEl) {
    pendingEl.textContent = members.filter(m => (m.pendingAmount > 0 || m.feeStatus === 'Pending' || m.feeStatus === 'Partial' || m.feeStatus === 'Overdue')).length;
  }
}

function refreshPaymentSelect() {
  const sel = document.getElementById('payment-member-select');
  if (!sel) return;
  const currentVal = sel.value;
  const members = getMembers();
  sel.innerHTML = '<option value="">Select member</option>' +
    members.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)} (${escapeHtml(m.id)})</option>`).join('');
  if (currentVal) sel.value = currentVal;
}

function openPaymentFor(memberId) {
  const member = getMemberById(memberId);
  if (!member) return;
  refreshPaymentSelect();
  const el = document.getElementById('payment-member-select');
  if (el) el.value = memberId;
  const nameEl = document.getElementById('payment-member-name');
  if (nameEl) nameEl.textContent = member.name;
  const amtEl = document.getElementById('payment-amount');
  if (amtEl && member.pendingAmount > 0) amtEl.value = member.pendingAmount;
  openModal('payment-modal');
}

// ── CREATE MEMBER ───────────────────────────────────────────
async function handleAddMember(e) {
  if (e && e.preventDefault) e.preventDefault();
  const name       = document.getElementById('add-name')?.value.trim();
  const phone      = document.getElementById('add-phone')?.value.trim();
  const planVal    = document.getElementById('add-plan')?.value;
  const email      = document.getElementById('add-email')?.value.trim();
  const joinDate   = document.getElementById('add-join-date')?.value || (typeof getTodayDate === 'function' ? getTodayDate() : '');
  const expiryDate = document.getElementById('add-expiry-date')?.value || '';

  if (!name || !phone || !planVal || !joinDate) {
    showToast('Please fill in all required fields (Name, Phone, Plan, Join Date).', 'danger', 'Validation Error');
    return;
  }

  if (expiryDate && expiryDate < joinDate) {
    showToast('Membership End Date cannot be earlier than Join Date.', 'danger', 'Invalid Dates');
    return;
  }

  const plans = getMemberships();
  const planObj = plans.find(p => p.id === planVal || p.name === planVal);
  const planId = planObj ? planObj.id : planVal.toLowerCase();
  const planName = planObj ? planObj.name : planVal;
  const feeAmount = planObj ? (Number(planObj.price) || Number(planObj.feeAmount) || 0) : undefined;

  const submitBtn = document.getElementById('submit-add-member-btn') || document.querySelector('#add-member-modal .btn-primary');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Registering…'; }

  try {
    const res = await fetch('/api/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        phone,
        email,
        planId,
        membership: planName,
        feeAmount,
        joinDate,
        expiryDate: expiryDate || undefined,
        feeDueDate: joinDate
      })
    });
    const data = await res.json();

    if (res.ok && data.success && data.member) {
      if (window.GymDB) await window.GymDB.sync();
      allMembers = getMembers();
      closeModal('add-member-modal');
      document.getElementById('add-member-form')?.reset();
      addExpiryManual = false;
      initAddMemberDates();
      const hint = document.getElementById('add-plan-price-hint');
      if (hint) { hint.textContent = ''; hint.style.display = 'none'; }
      refreshPaymentSelect();
      applyFilter(getActiveFilter(), '');
      showToast(`${data.member.name} registered (${formatDate(data.member.joinDate)} → ${formatDate(data.member.expiryDate)}).`, 'success', 'Member Added');
    } else {
      showToast(data.error || 'Failed to register member.', 'danger', 'Registration Error');
    }
  } catch (err) {
    showToast('Network error while registering member: ' + err.message, 'danger', 'Network Error');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Add Member'; }
  }
}

// ── EDIT / UPDATE MEMBER ─────────────────────────────────────
window.openEditMember = function(memberId) {
  const member = getMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'danger', 'Error');
    return;
  }

  editExpiryManual = Boolean(member.expiryDate);

  const idEl       = document.getElementById('edit-id');
  const nameEl     = document.getElementById('edit-name');
  const phoneEl    = document.getElementById('edit-phone');
  const emailEl    = document.getElementById('edit-email');
  const planEl     = document.getElementById('edit-plan');
  const joinEl     = document.getElementById('edit-join-date');
  const expiryEl   = document.getElementById('edit-expiry-date');
  const statusEl   = document.getElementById('edit-status');
  const notesEl    = document.getElementById('edit-notes');

  if (idEl) idEl.value = member.id;
  if (nameEl) nameEl.value = member.name || '';
  if (phoneEl) phoneEl.value = member.phone || '';
  if (emailEl) emailEl.value = member.email || '';
  if (planEl) {
    planEl.value = member.membership || 'Monthly Plan';
    updatePlanHint(planEl.value, 'edit-plan-price-hint');
  }
  if (joinEl) joinEl.value = member.joinDate ? String(member.joinDate).slice(0, 10) : '';
  if (expiryEl) expiryEl.value = member.expiryDate ? String(member.expiryDate).slice(0, 10) : '';
  if (statusEl) statusEl.value = member.status || 'Active';
  if (notesEl) notesEl.value = member.notes || '';

  openModal('edit-member-modal');
};

async function handleEditMember(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id         = document.getElementById('edit-id')?.value;
  const name       = document.getElementById('edit-name')?.value.trim();
  const phone      = document.getElementById('edit-phone')?.value.trim();
  const email      = document.getElementById('edit-email')?.value.trim();
  const planVal    = document.getElementById('edit-plan')?.value;
  const joinDate   = document.getElementById('edit-join-date')?.value;
  const expiryDate = document.getElementById('edit-expiry-date')?.value;
  const status     = document.getElementById('edit-status')?.value;
  const notes      = document.getElementById('edit-notes')?.value.trim();

  if (!id || !name || !phone) {
    showToast('Please fill in required fields (Name and Phone).', 'danger', 'Validation Error');
    return;
  }

  if (joinDate && expiryDate && expiryDate < joinDate) {
    showToast('Membership End Date cannot be earlier than Join Date.', 'danger', 'Invalid Dates');
    return;
  }

  const plans = getMemberships();
  const planObj = plans.find(p => p.id === planVal || p.name === planVal);
  const planId = planObj ? planObj.id : (planVal ? planVal.toLowerCase() : undefined);
  const planName = planObj ? planObj.name : planVal;

  const submitBtn = document.getElementById('submit-edit-member-btn');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }

  try {
    const res = await fetch(`/api/members/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        phone,
        email,
        planId,
        membership: planName,
        joinDate: joinDate || undefined,
        expiryDate: expiryDate || undefined,
        status,
        notes
      })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      if (window.GymDB) await window.GymDB.sync();
      allMembers = getMembers();
      closeModal('edit-member-modal');
      refreshPaymentSelect();
      applyFilter(getActiveFilter(), document.getElementById('member-search')?.value || '');
      showToast(data.message || 'Member updated successfully.', 'success', 'Member Updated');
    } else {
      showToast(data.error || 'Failed to update member.', 'danger', 'Update Error');
    }
  } catch (err) {
    showToast('Network error updating member: ' + err.message, 'danger', 'Error');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Save Changes'; }
  }
}

// ── DELETE MEMBER ───────────────────────────────────────────
window.deleteMember = async function(id) {
  const member = getMemberById(id);
  if (!member) return;
  if (!confirm(`Are you sure you want to delete member "${member.name}" (${member.id})?`)) return;

  try {
    const res = await fetch(`/api/members/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json();
    if (res.ok && data.success) {
      if (window.GymDB) await window.GymDB.sync();
      allMembers = getMembers();
      refreshPaymentSelect();
      applyFilter(getActiveFilter(), document.getElementById('member-search')?.value || '');
      showToast(data.message, 'success', 'Member Deleted');
    } else {
      showToast(data.error || 'Failed to delete member.', 'danger', 'Error');
    }
  } catch (err) {
    showToast('Network error deleting member.', 'danger', 'Error');
  }
};

// ── EMAIL REMINDERS ─────────────────────────────────────────
function buildReminderDraft(member, type) {
  const amount  = member.pendingAmount > 0 ? formatCurrency(member.pendingAmount) : formatCurrency(member.feeAmount);
  const due     = member.feeDueDate ? formatDate(member.feeDueDate) : 'Check with front desk';
  const joined  = member.joinDate ? formatDate(member.joinDate) : '—';
  const endDate = member.expiryDate ? formatDate(member.expiryDate) : '—';
  const days    = getDaysUntilExpiry(member.expiryDate);

  if (type === 'MEMBERSHIP_EXPIRED') {
    return {
      subject: `Membership Expired (${endDate}) — Renew at Fitness Club Tarsadi`,
      body: `Dear ${member.name},\n\nYour ${member.membership || 'Gym Membership'} (Joined: ${joined}) expired on ${endDate}.\n\nPlease visit the front desk to renew your membership and continue your training.\n\nThank you,\nFitness Club Tarsadi`
    };
  }
  if (type === 'MEMBERSHIP_EXPIRY') {
    const timingText = days === 0
      ? `ends today (${endDate})`
      : (days !== null && days > 0 ? `is ending in ${days} day(s) on ${endDate}` : `is ending on ${endDate}`);
    return {
      subject: `Membership Ending Soon (${endDate}) — Fitness Club Tarsadi`,
      body: `Dear ${member.name},\n\nThis is a reminder that your ${member.membership || 'Gym Membership'} (Joined: ${joined}) ${timingText}.\n\nRenew at the front desk before your end date to continue without interruption.\n\nThank you,\nFitness Club Tarsadi`
    };
  }
  if (type === 'FEE_DUE') {
    return {
      subject: 'Fee Reminder — Fitness Club Tarsadi',
      body: `Dear ${member.name},\n\nThis is a reminder that your gym membership fee of ${amount} is currently ${member.feeStatus || 'Pending'}.\n\nPlan: ${member.membership}\nJoin Date: ${joined}\nEnd Date: ${endDate}\nFee Due Date: ${due}\n\nKindly make your payment at your earliest convenience.\n\nThank you,\nFitness Club Tarsadi`
    };
  }
  return {
    subject: 'Notice — Fitness Club Tarsadi',
    body: `Dear ${member.name},\n\nPlan: ${member.membership}\nJoin Date: ${joined}\nMembership End Date: ${endDate}\n\nThank you,\nFitness Club Tarsadi`
  };
}

let _activeReminderMember = null;

window.openEmailReminder = function(memberId) {
  const members  = getMembers();
  const member   = members.find(m => m.id === memberId);
  if (!member) return;

  _activeReminderMember = member;
  const days = getDaysUntilExpiry(member.expiryDate);
  const threshold = Number((window.GymDB && GymDB.settings.get().reminderThresholdDays) || 7) || 7;
  let defaultType = 'FEE_DUE';
  if (days !== null && days < 0) defaultType = 'MEMBERSHIP_EXPIRED';
  else if (days !== null && days <= threshold) defaultType = 'MEMBERSHIP_EXPIRY';
  else if (Number(member.pendingAmount) <= 0 && member.feeStatus === 'Paid') defaultType = 'MEMBERSHIP_EXPIRY';

  const draft = buildReminderDraft(member, defaultType);

  const idEl     = document.getElementById('email-member-id');
  const avatarEl = document.getElementById('email-member-avatar');
  const nameEl   = document.getElementById('email-member-name');
  const addrEl   = document.getElementById('email-member-address');
  const typeEl   = document.getElementById('email-reminder-type');
  const subjEl   = document.getElementById('email-subject');
  const bodyEl   = document.getElementById('email-body');

  if (idEl)     idEl.value = member.id;
  if (avatarEl) avatarEl.textContent = getInitials(member.name);
  if (nameEl)   nameEl.textContent   = member.name;
  if (addrEl)   addrEl.textContent   = member.email || 'No email on file';
  if (typeEl)   typeEl.value         = defaultType;
  if (subjEl)   subjEl.value         = draft.subject;
  if (bodyEl)   bodyEl.value         = draft.body;

  openModal('email-remind-modal');
};

document.getElementById('email-reminder-type')?.addEventListener('change', function() {
  if (!_activeReminderMember) return;
  const draft = buildReminderDraft(_activeReminderMember, this.value);
  const subjEl = document.getElementById('email-subject');
  const bodyEl = document.getElementById('email-body');
  if (subjEl) subjEl.value = draft.subject;
  if (bodyEl) bodyEl.value = draft.body;
});

document.getElementById('email-send-btn')?.addEventListener('click', async function() {
  const memberId     = document.getElementById('email-member-id')?.value || (_activeReminderMember && _activeReminderMember.id);
  const email        = document.getElementById('email-member-address')?.textContent;
  const reminderType = document.getElementById('email-reminder-type')?.value || 'FEE_DUE';
  const subject      = document.getElementById('email-subject')?.value || 'Membership Reminder — Fitness Club Tarsadi';
  const body         = document.getElementById('email-body')?.value || '';

  if (!email || email === 'No email on file') {
    showToast('No email address on file for this member.', 'warning', 'No Email');
    return;
  }

  this.disabled = true;
  this.textContent = '⏳ Sending…';

  try {
    const member = _activeReminderMember || (memberId ? getMemberById(memberId) : null);
    const res = await fetch('/api/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        to: email,
        subject,
        text: body,
        html: '<p>' + escapeHtml(body).replace(/\n/g, '<br>') + '</p>',
        memberId: member ? member.id : undefined,
        reminderType,
        data: member ? {
          date: (reminderType === 'MEMBERSHIP_EXPIRY' || reminderType === 'MEMBERSHIP_EXPIRED')
            ? member.expiryDate
            : member.feeDueDate
        } : undefined
      })
    });
    const result = await res.json();
    if (res.ok && result.success) {
      if (window.GymDB) await window.GymDB.sync();
      closeModal('email-remind-modal');
      showToast('Reminder sent to ' + email, 'success', 'Email Sent');
    } else {
      showToast(result.errorMessage || result.error || 'Email dispatch failed.', 'danger', 'Email Failed');
    }
  } catch (err) {
    showToast('Network error: ' + err.message, 'danger', 'Error');
  } finally {
    this.disabled = false;
    this.textContent = '✉️ Send Email';
  }
});
