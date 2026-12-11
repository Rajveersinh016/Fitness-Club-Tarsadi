/**
 * J3 Fitness Studio — Membership Plans Controller (plans.js)
 * ==========================================================
 * Manages full CRUD operations for membership plans and pricing:
 * Monthly (1m), Quarterly (3m), Half-Yearly (6m), Annual (12m), and custom plans.
 * Single source of truth is backend Google Sheets (Memberships worksheet).
 */
'use strict';

let allPlans = [];

document.addEventListener('DOMContentLoaded', async function() {
  if (typeof window !== 'undefined' && window.GymDB) {
    await window.GymDB.ready;
  }

  loadAndRenderPlans();
  setupLiveCalculators();

  document.addEventListener('gymdb:ready', function() {
    loadAndRenderPlans();
  });

  // Add Plan form handler
  const addForm = document.getElementById('add-plan-form');
  if (addForm) {
    addForm.addEventListener('submit', handleAddPlan);
  }
  document.getElementById('submit-add-plan-btn')?.addEventListener('click', function(e) {
    if (addForm) {
      e.preventDefault();
      handleAddPlan(e);
    }
  });

  // Edit Plan form handler
  const editForm = document.getElementById('edit-plan-form');
  if (editForm) {
    editForm.addEventListener('submit', handleEditPlan);
  }
  document.getElementById('submit-edit-plan-btn')?.addEventListener('click', function(e) {
    if (editForm) {
      e.preventDefault();
      handleEditPlan(e);
    }
  });
});

function loadAndRenderPlans() {
  allPlans = getMemberships();
  renderStats();
  renderPlanCards();
  renderPlansTable();
}

function renderStats() {
  const totalEl = document.getElementById('stat-total-plans');
  if (totalEl) totalEl.textContent = `${allPlans.length} Plans`;

  const countBadge = document.getElementById('plans-count-badge');
  if (countBadge) countBadge.textContent = `${allPlans.length} Active Package${allPlans.length === 1 ? '' : 's'}`;

  const prices = allPlans.map(p => Number(p.price) || 0).filter(p => p > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
  const avgPrice = prices.length > 0 ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;

  const minEl = document.getElementById('stat-min-price');
  if (minEl) minEl.textContent = prices.length > 0 ? formatCurrency(minPrice) : '—';

  const maxEl = document.getElementById('stat-max-price');
  if (maxEl) maxEl.textContent = prices.length > 0 ? formatCurrency(maxPrice) : '—';

  const avgEl = document.getElementById('stat-avg-price');
  if (avgEl) avgEl.textContent = prices.length > 0 ? formatCurrency(avgPrice) : '—';

  const enrolledEl = document.getElementById('stat-enrolled-count');
  if (enrolledEl) {
    const totalMembers = (window.GymDB && GymDB.members) ? GymDB.members.getAll().length : 0;
    enrolledEl.textContent = `${totalMembers} Members`;
  }
}

function renderPlanCards() {
  const container = document.getElementById('plans-cards-grid');
  if (!container) return;

  if (allPlans.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; padding: var(--space-8); text-align: center; background: var(--bg-card); border-radius: var(--radius-card); border: 1px dashed var(--border-light);">
        <span style="font-size: 32px;">📋</span>
        <h3 style="margin-top: 8px;">No Membership Plans Configured</h3>
        <p style="color: var(--text-muted); font-size: var(--font-sm);">Click "Add New Plan" to create your first gym membership package.</p>
      </div>
    `;
    return;
  }

  // Sort by duration ascending
  const sorted = [...allPlans].sort((a, b) => (Number(a.durationMonths) || 1) - (Number(b.durationMonths) || 1));

  container.innerHTML = sorted.map(plan => {
    const months = Number(plan.durationMonths) || 1;
    const price = Number(plan.price) || 0;
    const perMonth = months > 0 ? Math.round(price / months) : price;
    const durationLabel = months === 1 ? '1 Month' : (months === 12 ? '1 Year (12 Mo)' : `${months} Months`);
    
    // Default features if empty
    let feats = [];
    if (Array.isArray(plan.features) && plan.features.length > 0) {
      feats = plan.features;
    } else if (typeof plan.features === 'string' && plan.features.trim()) {
      feats = plan.features.split('\n').map(s => s.trim()).filter(Boolean);
    } else {
      if (months === 1) feats = ['Full Gym Access', 'Strength & Cardio Floor', 'Locker Room Access'];
      else if (months === 3) feats = ['Full Gym Access', 'All Equipment & Cardio', 'Form Assessment', 'Locker Room Access'];
      else if (months === 6) feats = ['Full Gym Access', 'Cardio & Strength Floor', 'Trainer Guidance', 'Diet Tips'];
      else feats = ['Full Gym Access', 'Priority Floor Access', 'Routine Consultation', 'Locker Room Access'];
    }

    const isFeatured = months === 3 || (months === 12 && !sorted.some(p => p.durationMonths === 3));

    return `
      <div class="plan-card-pro ${isFeatured ? 'featured' : ''}">
        <div>
          <div class="plan-card-header">
            <span class="plan-duration-chip">⏱ ${durationLabel}</span>
            ${isFeatured ? `<span class="plan-popular-badge">⭐ Most Popular</span>` : `<span style="font-size:11px; color:var(--text-muted); font-weight:600;">Standard</span>`}
          </div>

          <h3 class="plan-card-title">${escapeHtml(plan.name)}</h3>

          <div class="plan-price-box">
            <div class="plan-price-row">
              <span class="plan-currency">₹</span>
              <span class="plan-amount">${price.toLocaleString('en-IN')}</span>
              <span class="plan-period">/ ${months === 1 ? 'month' : `${months}mo`}</span>
            </div>
            ${months > 1 ? `<div class="plan-effective-rate">⚡ Effective ₹${perMonth.toLocaleString('en-IN')} / month</div>` : ''}
          </div>

          <div>
            <div class="plan-benefits-label">Included Amenities & Perks:</div>
            <ul class="plan-benefits-list">
              ${feats.map(f => `
                <li class="plan-benefit-item">
                  <span class="plan-benefit-check">✓</span>
                  <span>${escapeHtml(f)}</span>
                </li>
              `).join('')}
            </ul>
          </div>
        </div>

        <div class="plan-actions-footer">
          <button class="plan-btn-edit" onclick="openEditPlan('${escapeHtml(plan.id)}')">
            ✏️ Edit Price & Plan
          </button>
          <button class="plan-btn-delete" onclick="deletePlan('${escapeHtml(plan.id)}')" title="Delete Plan" aria-label="Delete ${escapeHtml(plan.name)}">
            🗑
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function setupLiveCalculators() {
  function updateCalc(durId, priceId, previewId) {
    const durEl = document.getElementById(durId);
    const priceEl = document.getElementById(priceId);
    const prevEl = document.getElementById(previewId);
    if (!durEl || !priceEl || !prevEl) return;

    const months = Number(durEl.value) || 1;
    const price = Number(priceEl.value) || 0;

    if (price > 0) {
      const perMonth = Math.round(price / months);
      prevEl.style.display = 'flex';
      prevEl.innerHTML = `💡 <strong>Live Pricing Preview:</strong> ₹${price.toLocaleString('en-IN')} total (≈ ₹${perMonth.toLocaleString('en-IN')} / month for ${months} Month${months > 1 ? 's' : ''})`;
    } else {
      prevEl.style.display = 'none';
      prevEl.innerHTML = '';
    }
  }

  // Add modal inputs
  document.getElementById('plan-add-duration')?.addEventListener('change', () => updateCalc('plan-add-duration', 'plan-add-price', 'add-plan-calc-preview'));
  document.getElementById('plan-add-price')?.addEventListener('input', () => updateCalc('plan-add-duration', 'plan-add-price', 'add-plan-calc-preview'));

  // Edit modal inputs
  document.getElementById('plan-edit-duration')?.addEventListener('change', () => updateCalc('plan-edit-duration', 'plan-edit-price', 'edit-plan-calc-preview'));
  document.getElementById('plan-edit-price')?.addEventListener('input', () => updateCalc('plan-edit-duration', 'plan-edit-price', 'edit-plan-calc-preview'));
}

function renderPlansTable() {
  const tbody = document.getElementById('plans-tbody');
  if (!tbody) return;

  if (allPlans.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><h3>No Plans Found</h3></div></td></tr>`;
    return;
  }

  const sorted = [...allPlans].sort((a, b) => (Number(a.durationMonths) || 1) - (Number(b.durationMonths) || 1));

  tbody.innerHTML = sorted.map(plan => {
    const months = Number(plan.durationMonths) || 1;
    const price = Number(plan.price) || 0;
    const perMonth = months > 0 ? Math.round(price / months) : price;

    return `
      <tr>
        <td style="font-family:monospace; font-size:var(--font-xs); color:var(--text-muted);">${escapeHtml(plan.id)}</td>
        <td style="font-weight:700; color:var(--text-dark);">${escapeHtml(plan.name)}</td>
        <td><span class="badge badge-neutral">${months} Month${months > 1 ? 's' : ''}</span></td>
        <td style="font-weight:800; font-family:monospace; color:var(--text-dark);">₹${price.toLocaleString('en-IN')}</td>
        <td style="color:var(--accent); font-weight:700; font-size:var(--font-xs);">₹${perMonth.toLocaleString('en-IN')}/mo</td>
        <td style="font-size:var(--font-xs); color:var(--text-muted); max-width:240px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
          ${escapeHtml(Array.isArray(plan.features) ? plan.features.join(', ') : (plan.features || 'Standard gym amenities'))}
        </td>
        <td>
          <div class="table-actions">
            <button class="action-btn edit" onclick="openEditPlan('${escapeHtml(plan.id)}')" title="Edit Plan">✏️</button>
            <button class="action-btn delete" onclick="deletePlan('${escapeHtml(plan.id)}')" title="Delete Plan">🗑</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

// ── CREATE PLAN ─────────────────────────────────────────────
async function handleAddPlan(e) {
  if (e && e.preventDefault) e.preventDefault();
  const name     = document.getElementById('plan-add-name')?.value.trim();
  const duration = document.getElementById('plan-add-duration')?.value;
  const price    = document.getElementById('plan-add-price')?.value;
  const features = document.getElementById('plan-add-features')?.value.trim();

  if (!name || !duration || !price) {
    showToast('Please fill in Plan Name, Duration, and Price.', 'danger', 'Validation Error');
    return;
  }

  const submitBtn = document.getElementById('submit-add-plan-btn');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving…'; }

  try {
    const res = await fetch('/api/memberships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        durationMonths: Number(duration),
        price: Number(price),
        feeAmount: Number(price),
        features: features ? features.split('\n').map(s => s.trim()).filter(Boolean) : []
      })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      if (window.GymDB) await window.GymDB.sync();
      allPlans = getMemberships();
      closeModal('add-plan-modal');
      document.getElementById('add-plan-form')?.reset();
      loadAndRenderPlans();
      showToast(`Plan "${name}" created successfully at ₹${Number(price).toLocaleString('en-IN')}.`, 'success', 'Plan Created');
    } else {
      showToast(data.error || 'Failed to create plan.', 'danger', 'Error');
    }
  } catch (err) {
    showToast('Network error while creating plan: ' + err.message, 'danger', 'Network Error');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Create Plan'; }
  }
}

// ── EDIT PLAN ───────────────────────────────────────────────
window.openEditPlan = function(planId) {
  const plan = allPlans.find(p => p.id === planId);
  if (!plan) {
    showToast('Plan not found.', 'danger', 'Error');
    return;
  }

  const idEl   = document.getElementById('plan-edit-id');
  const nameEl = document.getElementById('plan-edit-name');
  const durEl  = document.getElementById('plan-edit-duration');
  const priEl  = document.getElementById('plan-edit-price');
  const featEl = document.getElementById('plan-edit-features');

  if (idEl) idEl.value = plan.id;
  if (nameEl) nameEl.value = plan.name || '';
  if (durEl) durEl.value = plan.durationMonths || 1;
  if (priEl) priEl.value = plan.price || '';
  if (featEl) {
    if (Array.isArray(plan.features)) {
      featEl.value = plan.features.join('\n');
    } else if (typeof plan.features === 'string') {
      featEl.value = plan.features;
    } else {
      featEl.value = '';
    }
  }

  const prevEl = document.getElementById('edit-plan-calc-preview');
  if (prevEl && plan.price) {
    const months = Number(plan.durationMonths) || 1;
    const price = Number(plan.price) || 0;
    const perMonth = Math.round(price / months);
    prevEl.style.display = 'flex';
    prevEl.innerHTML = `💡 <strong>Live Pricing Preview:</strong> ₹${price.toLocaleString('en-IN')} total (≈ ₹${perMonth.toLocaleString('en-IN')} / month for ${months} Month${months > 1 ? 's' : ''})`;
  }

  openModal('edit-plan-modal');
};

async function handleEditPlan(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id       = document.getElementById('plan-edit-id')?.value;
  const name     = document.getElementById('plan-edit-name')?.value.trim();
  const duration = document.getElementById('plan-edit-duration')?.value;
  const price    = document.getElementById('plan-edit-price')?.value;
  const features = document.getElementById('plan-edit-features')?.value.trim();

  if (!id || !name || !price) {
    showToast('Please fill in Plan Name and Price.', 'danger', 'Validation Error');
    return;
  }

  const submitBtn = document.getElementById('submit-edit-plan-btn');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Updating…'; }

  try {
    const res = await fetch(`/api/memberships/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        name,
        durationMonths: Number(duration),
        price: Number(price),
        feeAmount: Number(price),
        features: features ? features.split('\n').map(s => s.trim()).filter(Boolean) : []
      })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      if (window.GymDB) await window.GymDB.sync();
      allPlans = getMemberships();
      closeModal('edit-plan-modal');
      loadAndRenderPlans();
      showToast(`Plan "${name}" updated successfully.`, 'success', 'Plan Updated');
    } else {
      showToast(data.error || 'Failed to update plan.', 'danger', 'Update Error');
    }
  } catch (err) {
    showToast('Network error updating plan: ' + err.message, 'danger', 'Error');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Save Changes'; }
  }
}

// ── DELETE PLAN ─────────────────────────────────────────────
window.deletePlan = async function(planId) {
  const plan = allPlans.find(p => p.id === planId);
  if (!plan) return;

  if (!confirm(`Are you sure you want to delete the plan "${plan.name}" (₹${plan.price})?`)) return;

  try {
    const res = await fetch(`/api/memberships/${encodeURIComponent(planId)}`, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await res.json();

    if (res.ok && data.success) {
      if (window.GymDB) await window.GymDB.sync();
      allPlans = getMemberships();
      loadAndRenderPlans();
      showToast(`Plan "${plan.name}" deleted successfully.`, 'success', 'Plan Deleted');
    } else {
      showToast(data.error || 'Failed to delete plan.', 'danger', 'Delete Error');
    }
  } catch (err) {
    showToast('Network error deleting plan: ' + err.message, 'danger', 'Error');
  }
};
