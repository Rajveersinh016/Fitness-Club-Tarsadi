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
    setTimeout(() => openModal('add-member-modal'), 300);
  }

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

  // Plan price hint listeners
  document.getElementById('add-plan')?.addEventListener('change', function() {
    updatePlanHint(this.value, 'add-plan-price-hint');
  });
  document.getElementById('edit-plan')?.addEventListener('change', function() {
    updatePlanHint(this.value, 'edit-plan-price-hint');
  });

  // Initial Render & Stats
  renderTable();
  updateStats();
  refreshPaymentSelect();
  refreshPlanDropdowns();
});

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

function refreshPlanDropdowns() {
  const plans = getMemberships();
  if (!plans || plans.length === 0) return;

  const addSel = document.getElementById('add-plan');
  if (addSel) {
    const cur = addSel.value;
    addSel.innerHTML = '<option value="">Select plan</option>' +
      plans.map(p => {
        const m = Number(p.durationMonths) || 1;
        const dur = m === 1 ? '1 Month' : (m === 12 ? '1 Year' : `${m} Months`);
        const price = Number(p.price) || Number(p.feeAmount) || 0;
        return `<option value="${p.name}">${p.name} (${dur}) — ₹${price.toLocaleString('en-IN')}</option>`;
      }).join('');
    if (cur) addSel.value = cur;
  }

  const editSel = document.getElementById('edit-plan');
  if (editSel) {
    const cur = editSel.value;
    editSel.innerHTML = '<option value="">Select plan</option>' +
      plans.map(p => {
        const m = Number(p.durationMonths) || 1;
        const dur = m === 1 ? '1 Month' : (m === 12 ? '1 Year' : `${m} Months`);
        const price = Number(p.price) || Number(p.feeAmount) || 0;
        return `<option value="${p.name}">${p.name} (${dur}) — ₹${price.toLocaleString('en-IN')}</option>`;
      }).join('');
    if (cur) editSel.value = cur;
  }

  const filterSel = document.getElementById('membership-filter');
  if (filterSel) {
    const cur = filterSel.value;
    filterSel.innerHTML = '<option value="all">All Plans</option>' +
      plans.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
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
    const matchStatus     = status === 'all' || (m.status && m.status.toLowerCase() === status.toLowerCase()) ||
                            (status === 'expiring' && getDaysUntilExpiry(m.expiryDate) <= 30 && getDaysUntilExpiry(m.expiryDate) >= 0) ||
                            (status === 'pending'  && (m.feeStatus === 'Pending' || m.pendingAmount > 0)) ||
                            (status === 'partial'  && m.feeStatus === 'Partial') ||
                            (status === 'overdue'  && m.feeStatus === 'Overdue');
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
          ${days !== null && days <= 30 && days >= 0 ? `<br><span style="color:var(--warning); font-size:10px;">in ${days}d</span>` : ''}
          ${days !== null && days < 0 ? `<br><span style="color:var(--danger); font-size:10px;">expired</span>` : ''}
        </td>
        <td>
          <span class="badge badge-${feeCls}">${escapeHtml(m.feeStatus || 'Pending')}</span>
          ${m.pendingAmount > 0 ? `<div style="font-size:10px; color:var(--danger); margin-top:2px;">₹${Number(m.pendingAmount).toLocaleString('en-IN')} due</div>` : ''}
        </td>
        <td><span class="badge badge-${statCls}">${escapeHtml(m.status)}</span></td>
        <td>
          <div class="table-actions">
            <a href="member-profile.html?id=${encodeURIComponent(m.id)}" class="action-btn view" title="View Profile" aria-label="View profile of ${escapeHtml(m.name)}">👁</a>
            <button class="action-btn edit" onclick="openEditMember('${escapeHtml(m.id)}')" title="Edit Member" aria-label="Edit ${escapeHtml(m.name)}">✏️</button>
            <button class="action-btn pay" onclick="openPaymentFor('${escapeHtml(m.id)}')" title="Record Payment" aria-label="Record payment for ${escapeHtml(m.name)}">💳</button>
            <button class="action-btn" onclick="openEmailReminder('${escapeHtml(m.id)}')" title="Send Email" aria-label="Send email to ${escapeHtml(m.name)}">✉️</button>
            <button class="action-btn delete" onclick="deleteMember('${escapeHtml(m.id)}')" title="Delete Member" aria-label="Delete ${escapeHtml(m.name)}">🗑</button>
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
    members.map(m => `<option value="${m.id}">${m.name} (${m.id})</option>`).join('');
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
  const name  = document.getElementById('add-name')?.value.trim();
  const phone = document.getElementById('add-phone')?.value.trim();
  const planVal  = document.getElementById('add-plan')?.value;
  const email = document.getElementById('add-email')?.value.trim();

  if (!name || !phone || !planVal) {
    showToast('Please fill in all required fields (Name, Phone, Plan).', 'danger', 'Validation Error');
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
      body: JSON.stringify({ name, phone, email, planId, membership: planName, feeAmount })
    });
    const data = await res.json();

    if (res.ok && data.success && data.member) {
      if (window.GymDB) await window.GymDB.sync();
      allMembers = getMembers();
      closeModal('add-member-modal');
      document.getElementById('add-member-form')?.reset();
      const hint = document.getElementById('add-plan-price-hint');
      if (hint) { hint.textContent = ''; hint.style.display = 'none'; }
      refreshPaymentSelect();
      applyFilter(getActiveFilter(), '');
      showToast(`${data.member.name} registered successfully as ${data.member.id}.`, 'success', 'Member Added');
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

  const idEl = document.getElementById('edit-id');
  const nameEl = document.getElementById('edit-name');
  const phoneEl = document.getElementById('edit-phone');
  const emailEl = document.getElementById('edit-email');
  const planEl = document.getElementById('edit-plan');
  const statusEl = document.getElementById('edit-status');
  const notesEl = document.getElementById('edit-notes');

  if (idEl) idEl.value = member.id;
  if (nameEl) nameEl.value = member.name || '';
  if (phoneEl) phoneEl.value = member.phone || '';
  if (emailEl) emailEl.value = member.email || '';
  if (planEl) {
    planEl.value = member.membership || 'Monthly Plan';
    updatePlanHint(planEl.value, 'edit-plan-price-hint');
  }
  if (statusEl) statusEl.value = member.status || 'Active';
  if (notesEl) notesEl.value = member.notes || '';

  openModal('edit-member-modal');
};

async function handleEditMember(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id     = document.getElementById('edit-id')?.value;
  const name   = document.getElementById('edit-name')?.value.trim();
  const phone  = document.getElementById('edit-phone')?.value.trim();
  const email  = document.getElementById('edit-email')?.value.trim();
  const planVal = document.getElementById('edit-plan')?.value;
  const status = document.getElementById('edit-status')?.value;
  const notes  = document.getElementById('edit-notes')?.value.trim();

  if (!id || !name || !phone) {
    showToast('Please fill in required fields (Name and Phone).', 'danger', 'Validation Error');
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
window.openEmailReminder = function(memberId) {
  const members  = getMembers();
  const member   = members.find(m => m.id === memberId);
  if (!member) return;

  const amount   = member.pendingAmount > 0 ? formatCurrency(member.pendingAmount) : formatCurrency(member.feeAmount);
  const due      = member.feeDueDate ? formatDate(member.feeDueDate) : 'Check with front desk';
  const message  = `Dear ${member.name},\n\nThis is a reminder that your gym membership fee of ${amount} is currently ${member.feeStatus || 'Pending'}.\n\nDue Date: ${due}\nPlan: ${member.membership}\n\nKindly make your payment at your earliest convenience.\n\nThank you,\nJ3 Fitness Studio`;

  const avatarEl = document.getElementById('email-member-avatar');
  const nameEl   = document.getElementById('email-member-name');
  const addrEl   = document.getElementById('email-member-address');
  const bodyEl   = document.getElementById('email-body');

  if (avatarEl) avatarEl.textContent = getInitials(member.name);
  if (nameEl)   nameEl.textContent   = member.name;
  if (addrEl)   addrEl.textContent   = member.email || 'No email on file';
  if (bodyEl)   bodyEl.value = message;

  openModal('email-remind-modal');
};

document.getElementById('email-send-btn')?.addEventListener('click', async function() {
  const email   = document.getElementById('email-member-address')?.textContent;
  const subject = document.getElementById('email-subject')?.value || 'Fee Reminder — J3 Fitness Studio';
  const body    = document.getElementById('email-body')?.value || '';

  if (!email || email === 'No email on file') {
    showToast('No email address on file for this member.', 'warning', 'No Email');
    return;
  }

  this.disabled = true;
  this.textContent = '⏳ Sending…';

  try {
    const res = await fetch('/api/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        to: email,
        subject,
        text: body,
        html: '<p>' + body.replace(/\n/g, '<br>') + '</p>',
        reminderType: 'FEE_DUE'
      })
    });
    const result = await res.json();
    if (res.ok && result.success) {
      closeModal('email-remind-modal');
      showToast('Fee reminder sent to ' + email, 'success', 'Email Sent');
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
