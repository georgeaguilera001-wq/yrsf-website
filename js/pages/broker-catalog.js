/**
 * Private Partner & Broker Fleet Catalog — Frontend Application
 * =============================================================
 * Hidden B2B catalog (noindex, PIN / Admin-session gated):
 *   - Catalog Grid: /broker-catalog
 *   - Vessel Detail: /broker-catalog?boat=<slug>
 *   - Client-Safe Unbranded Photo Gallery: /broker-catalog?gallery=<slug>
 */

const PARTNER_TOKEN_KEY = 'yrsf_partner_catalog_token';
const SUPABASE_ADMIN_STORAGE_KEY = 'sb-udacadmmeyvykiiptsvb-auth-token';

const ICONS = {
  anchor: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="3"/><line x1="12" y1="22" x2="12" y2="8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/></svg>`,
  lock: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  calendar: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>`,
  clock: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  hourglass: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>`,
  users: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  dollar: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" x2="12" y1="2" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
  ruler: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/></svg>`,
  pin: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
  ext: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  back: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`,
  next: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
  link: `<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  image: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  expand: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>`,
  whatsapp: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>`,
  chevDown: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`
};

const appEl = document.getElementById('bc-app');
const lightboxEl = document.getElementById('bc-lightbox');

const state = {
  catalogData: null,
  detailCache: new Map(),
  filters: {
    date: '',
    startMins: '',
    lengthHrs: '',
    minPeople: 0,
    maxCost: 0
  },
  maxSliderCap: 5000
};

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDollars(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return 'Ask';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function fmtExactMoney(num) {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '$0';
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded)
    ? '$' + rounded.toLocaleString('en-US')
    : '$' + rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function minsToLabel(mins) {
  const normal = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normal / 60);
  const m = normal % 60;
  const ap = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

function getDayKeyForDateStr(dateStr) {
  if (!dateStr) return 'mon';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return 'mon';
  const dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0)).getUTCDay();
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][dow] || 'mon';
}

function getAdminAccessToken() {
  try {
    const raw = localStorage.getItem(SUPABASE_ADMIN_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return parsed?.access_token || parsed?.currentSession?.access_token || '';
  } catch (_) {
    return '';
  }
}

function getPartnerToken() {
  try {
    return localStorage.getItem(PARTNER_TOKEN_KEY) || '';
  } catch (_) {
    return '';
  }
}

function buildAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const partnerToken = getPartnerToken();
  const adminToken = getAdminAccessToken();
  if (partnerToken) headers['X-Partner-Token'] = partnerToken;
  if (adminToken) headers['X-Admin-Token'] = adminToken;
  return headers;
}

async function copyText(text, btnEl, copiedLabel = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (btnEl) {
    const prev = btnEl.innerHTML;
    btnEl.textContent = copiedLabel;
    setTimeout(() => {
      btnEl.innerHTML = prev;
    }, 1800);
  }
}

function openLightbox(url, type = 'image') {
  if (!url || !lightboxEl) return;
  lightboxEl.innerHTML = `
    <button type="button" class="bc-lb-close" aria-label="Close">&times;</button>
    ${type === 'video'
      ? `<video src="${escapeHtml(url)}" controls autoplay playsinline></video>`
      : `<img src="${escapeHtml(url)}" alt="Vessel media" />`
    }
  `;
  lightboxEl.classList.remove('hidden');
  const close = () => {
    lightboxEl.classList.add('hidden');
    lightboxEl.innerHTML = '';
  };
  lightboxEl.querySelector('.bc-lb-close').onclick = close;
  lightboxEl.onclick = (e) => {
    if (e.target === lightboxEl) close();
  };
}

// ─── 1. Unbranded Client Photo Gallery (?gallery=<slug>) ─────────────────────

async function renderClientGalleryView(slug) {
  document.title = 'Vessel Photo Gallery';
  appEl.innerHTML = `
    <div class="bc-loading-shell">
      <div class="bc-spinner"></div>
      <p class="bc-loading-text">Loading gallery...</p>
    </div>
  `;

  try {
    const res = await fetch(`/api/broker-catalog?action=gallery&slug=${encodeURIComponent(slug)}`, {
      cache: 'no-store'
    });
    const data = await res.json();
    if (!res.ok || !data.name) {
      throw new Error(data.error || 'Gallery not found.');
    }

    document.title = `${data.name} — Photo Gallery`;
    const videos = (data.media || []).filter(m => m.type === 'video');
    const photos = (data.media || []).filter(m => m.type !== 'video');

    const metaBits = [];
    if (data.length_ft) metaBits.push(`${data.length_ft} ft`);
    if (data.capacity) metaBits.push(`up to ${data.capacity} guests`);
    if (photos.length) metaBits.push(`${photos.length} photo${photos.length === 1 ? '' : 's'}`);
    if (videos.length) metaBits.push(`${videos.length} video${videos.length === 1 ? '' : 's'}`);

    appEl.innerHTML = `
      <div class="bc-detail-container">
        <h1 class="bc-detail-h1" style="margin-bottom: 4px;">${escapeHtml(data.name)}</h1>
        <p class="bc-subtitle tabular" style="font-size: 13px; margin-bottom: 24px;">${escapeHtml(metaBits.join(' · '))}</p>

        ${videos.length > 0 ? `
          <h2 class="bc-sec-h2" style="font-size: 16px; margin-bottom: 10px;">Videos</h2>
          <div class="bc-gallery-grid" style="margin-bottom: 28px;">
            ${videos.map(v => `
              <div class="bc-gallery-item">
                <video src="${escapeHtml(v.url)}" controls playsinline preload="metadata"></video>
              </div>
            `).join('')}
          </div>
        ` : ''}

        ${photos.length > 0 ? `
          ${videos.length > 0 ? `<h2 class="bc-sec-h2" style="font-size: 16px; margin-bottom: 10px;">Photos</h2>` : ''}
          <div class="bc-gallery-grid">
            ${photos.map(p => `
              <div class="bc-gallery-item" data-full-img="${escapeHtml(p.url)}">
                <img src="${escapeHtml(p.url)}" alt="${escapeHtml(data.name)}" loading="lazy" />
              </div>
            `).join('')}
          </div>
        ` : `<p class="bc-subtitle">No photos uploaded yet.</p>`}
      </div>
    `;

    appEl.querySelectorAll('[data-full-img]').forEach(el => {
      el.onclick = () => openLightbox(el.dataset.fullImg, 'image');
    });
  } catch (err) {
    appEl.innerHTML = `
      <div class="bc-detail-container">
        <p class="bc-subtitle" style="font-size: 14px;">${escapeHtml(err.message || 'Gallery unavailable.')}</p>
      </div>
    `;
  }
}

// ─── 2. Partner PIN Gate ─────────────────────────────────────────────────────

function renderPinGate(errorMessage = '') {
  document.title = 'Private Partner & Broker Catalog';
  appEl.innerHTML = `
    <div class="bc-pin-wrap">
      <div class="bc-pin-card">
        <div class="bc-pin-icon">${ICONS.lock}</div>
        <h1 class="bc-pin-title">Private Partner Catalog</h1>
        <p class="bc-pin-sub">Enter your Partner / Agency PIN to view live fleet availability alongside all-in partner (+10%) and retail (+30%) rates.</p>
        <form id="bc-pin-form">
          <input
            type="password"
            id="bc-pin-input"
            class="bc-pin-input"
            placeholder="Enter Partner PIN"
            autocomplete="off"
            autofocus
            required
          />
          <p id="bc-pin-err" class="bc-pin-error ${errorMessage ? '' : 'hidden'}">${escapeHtml(errorMessage)}</p>
          <button type="submit" id="bc-pin-submit" class="bc-btn-navy full">Unlock Inventory</button>
        </form>
      </div>
    </div>
  `;

  const form = document.getElementById('bc-pin-form');
  const input = document.getElementById('bc-pin-input');
  const errEl = document.getElementById('bc-pin-err');
  const btn = document.getElementById('bc-pin-submit');

  form.onsubmit = async (e) => {
    e.preventDefault();
    const pin = input.value.trim();
    if (!pin) return;
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    errEl.classList.add('hidden');

    try {
      const res = await fetch('/api/broker-catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_pin', pin })
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        throw new Error(data.error || 'Incorrect Partner PIN.');
      }
      localStorage.setItem(PARTNER_TOKEN_KEY, data.token);
      routeCurrentUrl();
    } catch (err) {
      errEl.textContent = err.message || 'Incorrect Partner PIN.';
      errEl.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = 'Unlock Inventory';
      input.select();
    }
  };
}

// ─── Availability & Price Evaluation Helpers for Catalog Filters ─────────────

function isBoatAvailableForFilter(boat, availabilityByBoat, dateStr, startMinsStr, lengthHrsStr, bufferMins = 30) {
  if (!dateStr) return true;
  const blocks = (availabilityByBoat && availabilityByBoat[boat.id] && availabilityByBoat[boat.id][dateStr]) || [];
  if (blocks.length === 0) return true;

  if (blocks.some(b => b.isAllDay)) {
    return false;
  }

  const durHrs = parseInt(lengthHrsStr, 10) || 4;
  if (startMinsStr !== '' && startMinsStr !== null) {
    const sMins = parseInt(startMinsStr, 10);
    const eMins = sMins + durHrs * 60;
    for (const blk of blocks) {
      if (sMins < (blk.endMins + bufferMins) && (eMins + bufferMins) > blk.startMins) {
        return false;
      }
    }
    return true;
  }

  // No specific start time chosen: check if AT LEAST ONE 30-min departure between 9:00 AM and 7:30 PM fits!
  for (let candStart = 9 * 60; candStart <= 19 * 60 + 30; candStart += 30) {
    const candEnd = candStart + durHrs * 60;
    if (candEnd > 25 * 60) continue;
    let conflict = false;
    for (const blk of blocks) {
      if (candStart < (blk.endMins + bufferMins) && (candEnd + bufferMins) > blk.startMins) {
        conflict = true;
        break;
      }
    }
    if (!conflict) return true;
  }
  return false;
}

const BC_NYE_MULTIPLIER = 5;
const BC_NYE_START_MINS = 18 * 60; // 6:00 PM onward

function isBrokerNyeFireworksSlot(dateStr, startMinsStr) {
  if (!dateStr || !/^\d{4}-12-31$/.test(String(dateStr).trim())) return false;
  if (startMinsStr === '' || startMinsStr === null || startMinsStr === undefined) return false;
  const sMins = parseInt(startMinsStr, 10);
  return !isNaN(sMins) && sMins >= BC_NYE_START_MINS;
}

function getBoatRatePairForFilter(boat, dateStr, lengthHrsStr, startMinsStr = '') {
  const tiers = boat.pricing?.durations || [];
  if (tiers.length === 0) return null;

  const dayKey = dateStr ? getDayKeyForDateStr(dateStr) : 'mon';
  const targetHrs = parseInt(lengthHrsStr, 10);

  let chosenTier = null;
  if (targetHrs > 0) {
    chosenTier = tiers.find(t => t.hours === targetHrs) || null;
    if (!chosenTier) return null; // Boat doesn't offer this exact length
  } else {
    chosenTier = tiers.find(t => t.hours === 4) || tiers[0];
  }

  const pair = chosenTier.days[dayKey] || chosenTier.days.mon || Object.values(chosenTier.days)[0] || null;
  if (!pair) return null;

  const mult = isBrokerNyeFireworksSlot(dateStr, startMinsStr) ? BC_NYE_MULTIPLIER : 1;

  return {
    hours: chosenTier.hours,
    dayKey,
    isNye5x: mult > 1,
    partner: Math.round(pair.partner * mult),
    retail: Math.round(pair.retail * mult),
    deposit50: Math.round(pair.deposit50 * mult * 100) / 100
  };
}

// ─── 3. Main Catalog Grid View (/broker-catalog) ─────────────────────────────

async function ensureCatalogLoaded() {
  if (state.catalogData) return { ok: true, data: state.catalogData };

  const res = await fetch('/api/broker-catalog?action=catalog', {
    headers: buildAuthHeaders(),
    cache: 'no-store'
  });

  if (res.status === 401) {
    localStorage.removeItem(PARTNER_TOKEN_KEY);
    return { ok: false, unauthorized: true };
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load catalog.');
  }

  // Compute dynamic max slider cap from fleet partner prices
  let highest = 2000;
  for (const b of (data.boats || [])) {
    for (const d of (b.pricing?.durations || [])) {
      for (const p of Object.values(d.days || {})) {
        if (p?.partner > highest) highest = p.partner;
      }
    }
  }
  state.maxSliderCap = Math.ceil(highest / 200) * 200;
  state.catalogData = data;
  return { ok: true, data };
}

function renderCatalogView() {
  const data = state.catalogData;
  if (!data) return;
  document.title = 'Private Boat Catalog | Partner & Broker Rates';

  const allBoats = data.boats || [];
  const f = state.filters;
  const hasDate = Boolean(f.date);

  // Collect all distinct charter lengths offered across active fleet
  const lengthSet = new Set();
  for (const b of allBoats) {
    for (const d of (b.pricing?.durations || [])) {
      if (d.hours > 0) lengthSet.add(d.hours);
    }
  }
  const availableLengths = [...lengthSet].sort((a, b) => a - b);

  const timeOptions = [];
  for (let m = 8 * 60; m <= 21 * 60; m += 30) {
    timeOptions.push({ mins: m, label: minsToLabel(m) });
  }

  let bookedOnDateCount = 0;
  const filteredBoats = [];

  for (const boat of allBoats) {
    // 1. Check date/time availability first so we can report accurate "X available · Y booked"
    if (hasDate) {
      const avail = isBoatAvailableForFilter(
        boat,
        data.availabilityByBoat,
        f.date,
        f.startMins,
        f.lengthHrs,
        data.turnaroundBufferMins || 30
      );
      if (!avail) {
        bookedOnDateCount++;
        continue;
      }
    }

    // 2. Check min capacity
    if (f.minPeople > 0 && (Number(boat.capacity) || 0) < f.minPeople) {
      continue;
    }

    // 3. Check duration & max partner cost
    const ratePair = getBoatRatePairForFilter(boat, f.date, f.lengthHrs, f.startMins);
    if (f.lengthHrs && !ratePair) {
      continue;
    }
    if (f.maxCost > 0 && ratePair && ratePair.partner > f.maxCost) {
      continue;
    }

    filteredBoats.push({ boat, ratePair });
  }

  const anyFilterActive = Boolean(f.date || f.startMins !== '' || f.lengthHrs || f.minPeople > 0 || f.maxCost > 0);
  let statusTextHtml = `<strong class="tabular">${filteredBoats.length}</strong> of <span class="tabular">${allBoats.length}</span> vessels`;
  if (hasDate) {
    const dLabel = new Date(f.date + 'T12:00:00').toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
    statusTextHtml = `<strong class="tabular">${filteredBoats.length}</strong> available ${escapeHtml(dLabel)} &middot; <span class="tabular">${bookedOnDateCount}</span> booked`;
  }

  const costLabelSuffix = f.lengthHrs ? `(${f.lengthHrs}H)` : '(4H BASE)';

  const isNyeFilterActive = isBrokerNyeFireworksSlot(f.date, f.startMins);
  const effectiveMaxSliderCap = isNyeFilterActive ? state.maxSliderCap * BC_NYE_MULTIPLIER : state.maxSliderCap;

  appEl.innerHTML = `
    <div class="bc-container">
      <div style="margin-bottom: 14px; padding: 10px 14px; border-radius: 10px; background: linear-gradient(90deg, #0b192c 0%, #162a47 100%); border: 1px solid rgba(251, 191, 36, 0.45); color: #f8fafc; font-size: 12.5px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;">
        <span>🎆 <strong style="color: #fde68a;">New Year's Pricing Notice:</strong> Holiday &amp; New Year's rates differ from regular days — <strong>Dec 31st Fireworks Show charters (6:00 PM onward) are 5&times; regular rates</strong>.</span>
        ${isNyeFilterActive ? `<span style="background:#f59e0b; color:#0f172a; font-weight:800; font-size:11px; padding:3px 8px; border-radius:999px;">5&times; NYE FIREWORKS RATES SHOWN</span>` : ''}
      </div>
      <header class="bc-header">
        <div>
          <div class="bc-title-row">
            <span style="color: var(--bc-navy); display: inline-flex;">${ICONS.anchor}</span>
            <h1 class="bc-title">Available inventory</h1>
            <span class="bc-pill-broker">BROKER &middot; PARTNER</span>
          </div>
          <p class="bc-subtitle tabular">${allBoats.length} vessels &middot; all-in single price (captain &amp; 7% FL tax included) &middot; tap any boat for full schedule &amp; rate sheet</p>
        </div>
        <div class="bc-header-right">
          ${data.isAdmin ? `<a href="/admin/dashboard.html" class="bc-mini-btn" style="text-decoration:none; display:inline-flex; align-items:center;">&larr; Admin Portal</a>` : ''}
          <div class="bc-count-badge"><strong>${filteredBoats.length}</strong> / ${allBoats.length}</div>
        </div>
      </header>

      <!-- Unified Filter Bar -->
      <section class="bc-toolbar" aria-label="Filter vessels">
        <div class="bc-filter-grid ${hasDate ? 'with-time' : ''}">
          <!-- DATE -->
          <div class="bc-filter-cell">
            <div class="bc-filter-label">
              <span class="bc-filter-label-left">${ICONS.calendar} DATE</span>
            </div>
            <div class="bc-date-row">
              <input type="date" id="bc-f-date" class="bc-input tabular" min="${escapeHtml(data.miamiToday)}" value="${escapeHtml(f.date)}" />
              ${hasDate
                ? `<button type="button" id="bc-f-date-clear" class="bc-mini-btn" title="Clear date">&times;</button>`
                : `<button type="button" id="bc-f-date-today" class="bc-mini-btn">Today</button>`
              }
            </div>
          </div>

          <!-- START TIME (shown when DATE is selected) -->
          ${hasDate ? `
            <div class="bc-filter-cell">
              <div class="bc-filter-label">
                <span class="bc-filter-label-left">${ICONS.clock} START</span>
              </div>
              <select id="bc-f-start" class="bc-select tabular">
                <option value="">Any time</option>
                ${timeOptions.map(t => `<option value="${t.mins}" ${String(f.startMins) === String(t.mins) ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
              </select>
            </div>
          ` : ''}

          <!-- LENGTH -->
          <div class="bc-filter-cell">
            <div class="bc-filter-label">
              <span class="bc-filter-label-left">${ICONS.hourglass} LENGTH</span>
            </div>
            <select id="bc-f-length" class="bc-select tabular">
              <option value="">Any length</option>
              ${availableLengths.map(h => `<option value="${h}" ${String(f.lengthHrs) === String(h) ? 'selected' : ''}>${h}h</option>`).join('')}
            </select>
          </div>

          <!-- MIN PEOPLE -->
          <div class="bc-filter-cell">
            <div class="bc-filter-label">
              <span class="bc-filter-label-left">${ICONS.users} MIN PEOPLE</span>
            </div>
            <select id="bc-f-people" class="bc-select tabular">
              <option value="0" ${f.minPeople === 0 ? 'selected' : ''}>Any size</option>
              ${[6, 8, 10, 12, 13].map(n => `<option value="${n}" ${f.minPeople === n ? 'selected' : ''}>${n}+</option>`).join('')}
            </select>
          </div>

          <!-- MAX PARTNER COST -->
          <div class="bc-filter-cell">
            <div class="bc-filter-label">
              <span class="bc-filter-label-left">${ICONS.dollar} MAX PARTNER COST ${escapeHtml(costLabelSuffix)}</span>
              <span id="bc-f-cost-readout" class="bc-filter-val-readout tabular">${f.maxCost > 0 ? fmtDollars(f.maxCost) : 'Any'}</span>
            </div>
              <input
                type="range"
                id="bc-f-cost"
                class="bc-slider"
                min="0"
                max="${effectiveMaxSliderCap}"
                step="100"
                value="${f.maxCost}"
              />
          </div>
        </div>

        <div class="bc-toolbar-status">
          <span>${statusTextHtml}</span>
          ${anyFilterActive ? `<button type="button" id="bc-f-clear-all" class="bc-clear-btn">Clear all</button>` : ''}
        </div>
      </section>

      <!-- Vessel Cards Grid -->
      ${filteredBoats.length === 0 ? `
        <div style="padding: 48px 20px; text-align: center; border: 1px dashed var(--bc-border-strong); border-radius: 10px;">
          <p style="margin: 0 0 10px; font-size: 14px; font-weight: 600;">No vessels match those exact filters.</p>
          <button type="button" id="bc-empty-reset" class="bc-btn-outline">Reset filters</button>
        </div>
      ` : `
        <div class="bc-grid">
          ${filteredBoats.map(({ boat, ratePair }) => {
            const imgSrc = boat.cover_image_url || 'https://placehold.co/600x360/e2e8f0/475569?text=Yacht';
            const hrsTag = ratePair ? `${ratePair.hours}h` : '';
            return `
              <a href="/broker-catalog?boat=${encodeURIComponent(boat.slug)}" class="bc-card" data-boat-slug="${escapeHtml(boat.slug)}">
                <div class="bc-card-media">
                  <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(boat.name)}" loading="lazy" onerror="this.onerror=null;this.src='https://placehold.co/600x360/e2e8f0/475569?text=Yacht';" />
                  ${boat.has_live_ical ? `<span class="bc-card-sync-pill"><span class="bc-dot-live"></span>Live Calendar</span>` : ''}
                  ${ratePair ? `<span class="bc-card-price-pill tabular">${fmtDollars(ratePair.partner)}</span>` : ''}
                </div>
                <div class="bc-card-body">
                  <div class="bc-card-title-row">
                    <h2 class="bc-card-title">${escapeHtml(boat.name)}</h2>
                    <span class="bc-card-ext">${ICONS.ext}</span>
                  </div>
                  <p class="bc-card-sub">${escapeHtml(boat.subtitle)}</p>
                  <div class="bc-card-specs tabular">
                    ${boat.length_ft ? `<span class="bc-spec-item">${ICONS.ruler} ${boat.length_ft}ft</span>` : ''}
                    ${boat.capacity ? `<span class="bc-spec-item">${ICONS.users} ${boat.capacity}</span>` : ''}
                    <span>${escapeHtml(boat.category)}</span>
                  </div>
                  ${boat.location ? `
                    <div class="bc-card-loc">
                      ${ICONS.pin}
                      <span>${escapeHtml(boat.location)}</span>
                    </div>
                  ` : ''}
                  <div class="bc-card-rates tabular">
                    ${ratePair ? `
                      <span class="bc-rate-partner">Partner <small>(${hrsTag})</small>: ${fmtDollars(ratePair.partner)}</span>
                      <span class="bc-rate-retail">Retail: <strong>${fmtDollars(ratePair.retail)}</strong></span>
                    ` : `
                      <span class="bc-rate-partner">Custom quote</span>
                      <span class="bc-rate-retail">Tap for details</span>
                    `}
                  </div>
                </div>
              </a>
            `;
          }).join('')}
        </div>
      `}

      <footer class="bc-footer-note">
        <span>Private partner &amp; broker catalog. All-in rates include vessel, licensed captain, and 7% FL sales tax — please do not share publicly.</span>
      </footer>
    </div>
  `;

  // Bind filter controls
  const dateEl = document.getElementById('bc-f-date');
  dateEl?.addEventListener('change', () => {
    state.filters.date = dateEl.value;
    if (!state.filters.date) state.filters.startMins = '';
    renderCatalogView();
  });

  document.getElementById('bc-f-date-today')?.addEventListener('click', () => {
    state.filters.date = data.miamiToday;
    renderCatalogView();
  });

  document.getElementById('bc-f-date-clear')?.addEventListener('click', () => {
    state.filters.date = '';
    state.filters.startMins = '';
    renderCatalogView();
  });

  const startEl = document.getElementById('bc-f-start');
  startEl?.addEventListener('change', () => {
    state.filters.startMins = startEl.value;
    renderCatalogView();
  });

  const lenEl = document.getElementById('bc-f-length');
  lenEl?.addEventListener('change', () => {
    state.filters.lengthHrs = lenEl.value;
    renderCatalogView();
  });

  const peopleEl = document.getElementById('bc-f-people');
  peopleEl?.addEventListener('change', () => {
    state.filters.minPeople = parseInt(peopleEl.value, 10) || 0;
    renderCatalogView();
  });

  const costEl = document.getElementById('bc-f-cost');
  const costReadout = document.getElementById('bc-f-cost-readout');
  costEl?.addEventListener('input', () => {
    const v = parseInt(costEl.value, 10) || 0;
    if (costReadout) costReadout.textContent = v > 0 ? fmtDollars(v) : 'Any';
  });
  costEl?.addEventListener('change', () => {
    state.filters.maxCost = parseInt(costEl.value, 10) || 0;
    renderCatalogView();
  });

  const resetAll = () => {
    state.filters = { date: '', startMins: '', lengthHrs: '', minPeople: 0, maxCost: 0 };
    renderCatalogView();
  };
  document.getElementById('bc-f-clear-all')?.addEventListener('click', resetAll);
  document.getElementById('bc-empty-reset')?.addEventListener('click', resetAll);

  document.getElementById('bc-lock-session')?.addEventListener('click', () => {
    localStorage.removeItem(PARTNER_TOKEN_KEY);
    state.catalogData = null;
    state.detailCache.clear();
    renderPinGate();
  });

  // SPA card click navigation
  appEl.querySelectorAll('.bc-card[data-boat-slug]').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const slug = card.dataset.boatSlug;
      window.history.pushState({}, '', `/broker-catalog?boat=${encodeURIComponent(slug)}`);
      window.scrollTo({ top: 0, behavior: 'instant' });
      routeCurrentUrl();
    });
  });
}

// ─── 4. Vessel Detail View (/broker-catalog?boat=<slug>) ─────────────────────

async function renderBoatDetailView(slug) {
  appEl.innerHTML = `
    <div class="bc-loading-shell">
      <div class="bc-spinner"></div>
      <p class="bc-loading-text">Checking live vessel schedule &amp; partner rates...</p>
    </div>
  `;

  try {
    let payload = state.detailCache.get(slug);
    if (!payload) {
      const res = await fetch(`/api/broker-catalog?action=boat_detail&slug=${encodeURIComponent(slug)}`, {
        headers: buildAuthHeaders(),
        cache: 'no-store'
      });
      if (res.status === 401) {
        localStorage.removeItem(PARTNER_TOKEN_KEY);
        renderPinGate();
        return;
      }
      payload = await res.json();
      if (!res.ok || !payload.boat) {
        throw new Error(payload.error || 'Vessel not found.');
      }
      state.detailCache.set(slug, payload);
    }

    const boat = payload.boat;
    const contact = payload.contact || { whatsapp_number: '13059902192', zelle_email: 'pay@sfyachtrentals.com' };
    document.title = `${boat.name} | Partner & Broker Rate Sheet`;

    const mediaList = boat.media && boat.media.length > 0
      ? boat.media
      : [{ id: 'fallback', url: 'https://placehold.co/800x600/e2e8f0/475569?text=Yacht', type: 'image', alt: boat.name }];

    const durations = boat.pricing?.durations || [];
    const columns = boat.pricing?.columns || [
      { key: 'monThu', label: 'Mon – Thu', sampleDay: 'mon' },
      { key: 'friSun', label: 'Fri & Sun', sampleDay: 'fri' },
      { key: 'sat', label: 'Saturday', sampleDay: 'sat' }
    ];

    // Pre-populate selection from catalog filter if user filtered before clicking
    const initialDate = state.filters.date || '';
    const defaultTier =
      durations.find(d => String(d.hours) === String(state.filters.lengthHrs)) ||
      durations.find(d => d.hours === 4) ||
      durations[0] ||
      null;

    const todayParts = (payload.miamiToday || new Date().toISOString().slice(0, 10)).split('-').map(Number);
    let calYear = initialDate ? Number(initialDate.split('-')[0]) : todayParts[0];
    let calMonth = initialDate ? Number(initialDate.split('-')[1]) - 1 : todayParts[1] - 1;
    let selectedDate = initialDate || '';
    let selectedDurationHrs = defaultTier ? defaultTier.hours : 4;
    let selectedColSampleDay = initialDate ? getDayKeyForDateStr(initialDate) : 'mon';
    let activeSlideIdx = 0;

    const clientGalleryUrl = `${window.location.origin}/broker-catalog?gallery=${encodeURIComponent(boat.slug)}`;
    const clientGalleryDisplay = `${window.location.host}/broker-catalog?gallery=${boat.slug}`;

    function getCurrentSelectedPair() {
      const tier = durations.find(d => d.hours === selectedDurationHrs) || durations[0];
      if (!tier) return null;
      const isNye = selectedColSampleDay === 'nye' || isBrokerNyeFireworksSlot(selectedDate, state.filters.startMins);
      const dayKey = isNye
        ? getDayKeyForDateStr(selectedDate && /^\d{4}-12-31$/.test(selectedDate) ? selectedDate : `${new Date().getFullYear()}-12-31`)
        : (selectedDate ? getDayKeyForDateStr(selectedDate) : selectedColSampleDay);
      const basePair = tier.days[dayKey] || tier.days.mon || Object.values(tier.days)[0] || null;
      if (!basePair) return null;
      if (!isNye) return basePair;
      return {
        partner: Math.round(basePair.partner * BC_NYE_MULTIPLIER),
        retail: Math.round(basePair.retail * BC_NYE_MULTIPLIER),
        deposit50: Math.round(basePair.deposit50 * BC_NYE_MULTIPLIER * 100) / 100
      };
    }

    function buildWhatsAppTemplateText() {
      const pair = getCurrentSelectedPair();
      const dateDisplay = selectedDate
        ? new Date(selectedDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
        : '';
      const timeDisplay = state.filters.startMins !== '' ? minsToLabel(Number(state.filters.startMins)) : '';
      const partnerTotalStr = pair ? fmtDollars(pair.partner) : '';
      const depositStr = pair ? fmtExactMoney(pair.deposit50) : '';
      const balanceStr = pair ? fmtExactMoney(pair.partner - pair.deposit50) : '';

      return [
        `BOAT: ${boat.name}${boat.length_ft ? ` (${boat.length_ft}ft)` : ''}`,
        `Date: ${dateDisplay}`,
        `Exact Time: ${timeDisplay}`,
        `Duration: ${selectedDurationHrs ? `${selectedDurationHrs} hrs` : ''}`,
        `Full name: `,
        `Phone no: `,
        `DATE OF BIRTH: `,
        `Email: `,
        `No. of guests: `,
        `Deposit (50%): ${depositStr}`,
        `Money to collect at dock: ${balanceStr}`,
        `Total for us (Partner all-in w/ tax): ${partnerTotalStr}`,
        `TOTAL U CHARGE CLIENT: `,
        `Additional instructions: `
      ].join('\n');
    }

    appEl.innerHTML = `
      <div class="bc-detail-container">
        <div class="bc-back-row">
          <button type="button" id="bc-back-btn" class="bc-back-link">
            ${ICONS.back} Available inventory
          </button>
          ${payload.isAdmin ? `<a href="/admin/dashboard.html" class="bc-mini-btn" style="text-decoration:none; display:inline-flex; align-items:center;">&larr; Admin Portal</a>` : ''}
        </div>

        <div class="bc-top-navy-pill">BROKER &amp; PARTNER VIEW &middot; ALL-IN W/ 7% TAX</div>

        <div style="margin: 10px 0 16px; padding: 10px 14px; border-radius: 10px; background: linear-gradient(90deg, #0b192c 0%, #162a47 100%); border: 1px solid rgba(251, 191, 36, 0.45); color: #f8fafc; font-size: 12.5px;">
          🎆 <strong style="color: #fde68a;">New Year's Pricing Notice:</strong> New Year's rates are not the same as regular days — <strong>Dec 31st Fireworks Show charters (6:00 PM onward) are 5&times; regular rates</strong>.
        </div>

        <!-- Hero Section -->
        <section class="bc-hero-grid">
          <div>
            <div class="bc-carousel-box" id="bc-carousel-stage"></div>
            ${mediaList.length > 1 ? `
              <div class="bc-thumbs" id="bc-carousel-thumbs">
                ${mediaList.map((m, idx) => `
                  <button type="button" class="bc-thumb ${idx === 0 ? 'active' : ''}" data-idx="${idx}" aria-label="Slide ${idx + 1}">
                    ${m.type === 'video'
                      ? `<span style="color:#fff; font-size:11px; font-weight:700;">&#9654;</span>`
                      : `<img src="${escapeHtml(m.url)}" alt="" loading="lazy" />`
                    }
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div>
            <h1 class="bc-detail-h1">${escapeHtml(boat.name)}</h1>
            <div class="bc-chip-row tabular">
              ${boat.length_ft ? `<span class="bc-chip">${ICONS.ruler} ${boat.length_ft} ft</span>` : ''}
              ${boat.capacity ? `<span class="bc-chip">${ICONS.users} Up to ${boat.capacity}</span>` : ''}
              ${boat.has_live_ical
                ? `<span class="bc-chip" style="background: var(--bc-emerald-tint); color: var(--bc-emerald-text);"><span class="bc-dot-live"></span> Live Calendar</span>`
                : `<span class="bc-chip" style="background: var(--bc-amber-tint); color: var(--bc-amber-text);">Confirm Time on WhatsApp</span>`
              }
            </div>
            ${boat.location ? `<div class="bc-detail-loc">${ICONS.pin} <span>${escapeHtml(boat.location)}</span></div>` : ''}

            <!-- Client-Safe Unbranded Photo Gallery Card -->
            <div class="bc-share-box">
              <p class="bc-share-title">${ICONS.image} Customer photo gallery</p>
              <p class="bc-share-desc">Safe to share with your client &mdash; no pricing, no branding. Just photos &amp; videos of ${escapeHtml(boat.name)}.</p>
              <div class="bc-share-actions">
                <div class="bc-url-pill" title="${escapeHtml(clientGalleryUrl)}">${escapeHtml(clientGalleryDisplay)}</div>
                <button type="button" id="bc-copy-gallery-btn" class="bc-btn-navy">${ICONS.link} Share link</button>
                <a href="${escapeHtml(clientGalleryUrl)}" target="_blank" rel="noopener" class="bc-btn-outline">Open (${mediaList.length})</a>
                ${boat.photo_link ? `
                  <a href="${escapeHtml(boat.photo_link.startsWith('http') ? boat.photo_link : 'https://' + boat.photo_link)}" target="_blank" rel="noopener" class="bc-btn-outline">HD Drive</a>
                ` : ''}
              </div>
            </div>
          </div>
        </section>

        ${boat.avg_booked_ahead_days !== null ? `
          <div class="bc-stat-card tabular">
            <div class="bc-stat-label">AVG BOOKED AHEAD</div>
            <div class="bc-stat-value">${boat.avg_booked_ahead_days} <span>days</span></div>
            <div class="bc-stat-sub">from booking to trip date</div>
          </div>
        ` : ''}

        <!-- Side-by-Side Partner (+10%) vs Retail (+30%) Pricing Table -->
        <section class="bc-section">
          <h2 class="bc-sec-h2">Partner vs. Retail pricing</h2>
          <p class="bc-sec-sub">All-in single price (vessel, licensed captain &amp; 7% FL sales tax included) &middot; <strong>Partner (+10%)</strong> shown alongside <strong>Public Retail (+30%)</strong> &middot; 50% deposit required</p>

          ${durations.length === 0 ? `
            <div class="bc-stat-card">
              <p style="margin:0; font-size:13px; color:var(--bc-text-secondary);">Custom charter quote required for this vessel &mdash; message on WhatsApp below.</p>
            </div>
          ` : `
            <div class="bc-table-card">
              <table class="bc-price-table tabular" id="bc-pricing-table">
                <thead>
                  <tr>
                    <th>Duration</th>
                    ${columns.map(col => `<th>${escapeHtml(col.label)}</th>`).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${durations.map(tier => `
                    <tr>
                      <td>${escapeHtml(tier.label)}</td>
                      ${columns.map(col => {
                        const pair = tier.days[col.sampleDay];
                        if (!pair) return `<td>&mdash;</td>`;
                        return `
                          <td>
                            <div
                              class="bc-price-pair"
                              data-dur="${tier.hours}"
                              data-sample-day="${col.sampleDay}"
                              title="Click to load ${tier.hours}h ${col.label} rate into booking template"
                            >
                              <span class="bc-price-partner-main">${fmtDollars(pair.partner)}</span>
                              <span class="bc-price-retail-sub">Retail ${fmtDollars(pair.retail)}</span>
                            </div>
                          </td>
                        `;
                      }).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </section>

        <!-- Booked Dates Calendar -->
        <section class="bc-section">
          <h2 class="bc-sec-h2">${ICONS.calendar} Booked dates</h2>
          <p class="bc-sec-sub">
            ${boat.has_live_ical
              ? 'Only the booked hours are blocked (plus a 30-minute turnaround buffer) &mdash; the rest of the day is open.'
              : 'Known reservations shown below &mdash; because this vessel does not have an automated live calendar feed, please confirm your exact time window on WhatsApp.'}
          </p>
          <div class="bc-cal-card" id="bc-calendar-mount"></div>
        </section>

        <!-- Policy Accordions -->
        <section class="bc-accordions">
          <details>
            <summary>
              <span>Cancellation policy</span>
              ${ICONS.chevDown}
            </summary>
            <div class="bc-accordion-body">
              Full refund or free reschedule if cancelled 7+ days prior to departure (excluding major holiday weekends). Within 7 days of charter, deposits are non-refundable unless rescheduled due to qualifying severe weather.
            </div>
          </details>
          <details>
            <summary>
              <span>Weather cancellation policy</span>
              ${ICONS.chevDown}
            </summary>
            <div class="bc-accordion-body">
              Charters operate rain or shine unless unsafe marine conditions occur during the scheduled charter window (Coast Guard Small Craft Advisory, lightning storms, sustained winds 25+ mph, or heavy continuous downpours &ge; 80% hourly forecast). Qualifying weather postponements may reschedule without penalty or receive a credit/refund if rescheduling is not possible.
            </div>
          </details>
        </section>

        <!-- Close the Deal: 3-Step Partner Workflow -->
        <section class="bc-deal-card">
          <div class="bc-deal-header">
            <h3>Close the deal: 3 steps to lock the booking</h3>
            <p>Partner net rate is locked at 10% markup all-in &mdash; sell to your client at retail or any price you choose.</p>
          </div>

          <div class="bc-deal-step">
            <span class="bc-step-num">1</span>
            <div class="bc-step-content">
              <h4 class="bc-step-title">Send us the booking info on WhatsApp</h4>
              <p class="bc-step-desc">Every line helps us issue the charter agreement and assign the captain quickly. Tap any date on the calendar or rate in the table above to auto-fill the numbers below.</p>
              <pre class="bc-template-pre" id="bc-wa-template"></pre>
              <div style="display:flex; flex-wrap:wrap; gap:8px;">
                <button type="button" id="bc-copy-template-btn" class="bc-btn-outline">Copy template</button>
                <a href="#" id="bc-send-wa-btn" target="_blank" rel="noopener" class="bc-btn-whatsapp">${ICONS.whatsapp} Send on WhatsApp</a>
              </div>
            </div>
          </div>

          <div class="bc-deal-step">
            <span class="bc-step-num">2</span>
            <div class="bc-step-content">
              <h4 class="bc-step-title">Pay the 50% deposit by Zelle</h4>
              <p class="bc-step-desc" style="margin-bottom:8px;">
                Send the 50% partner deposit via Zelle to <strong>${escapeHtml(contact.zelle_email)}</strong> and send a screenshot of the Zelle confirmation on WhatsApp so we lock the date immediately.
              </p>
              <button type="button" id="bc-copy-zelle-btn" class="bc-btn-outline" style="padding: 6px 13px; font-size: 11.5px;">Copy Zelle (${escapeHtml(contact.zelle_email)})</button>
            </div>
          </div>

          <div class="bc-deal-step" style="border-bottom: none;">
            <span class="bc-step-num">3</span>
            <div class="bc-step-content">
              <h4 class="bc-step-title">We confirm and lock the booking</h4>
              <p class="bc-step-desc" style="margin-bottom:0;">You receive written confirmation with the assigned captain and boarding details. The charter window is officially yours.</p>
            </div>
          </div>

          <div class="bc-deal-callout">
            <div class="bc-deal-callout-title">HOW WE HANDLE YOUR CUSTOMER</div>
            Whenever our dock crew or captain coordinates boarding with your guest, we always introduce ourselves strictly as <strong>representatives of the vessel</strong> &mdash; never mentioning pricing or acting as a competing retail broker. Your client relationship and your markup stay 100% protected.
          </div>
        </section>

        <footer class="bc-footer-note">
          <span>Private partner rate sheet for ${escapeHtml(boat.name)}. Please do not share publicly &mdash; use the unbranded Customer Photo Gallery link above when sending photos to clients.</span>
        </footer>
      </div>
    `;

    // Back navigation
    document.getElementById('bc-back-btn').onclick = async () => {
      window.history.pushState({}, '', '/broker-catalog');
      window.scrollTo({ top: 0, behavior: 'instant' });
      routeCurrentUrl();
    };

    // Customer photo gallery copy
    document.getElementById('bc-copy-gallery-btn').onclick = function () {
      copyText(clientGalleryUrl, this, 'Copied');
    };

    // Copy Zelle
    document.getElementById('bc-copy-zelle-btn').onclick = function () {
      copyText(contact.zelle_email, this, 'Copied Zelle');
    };

    // Carousel rendering
    const stageEl = document.getElementById('bc-carousel-stage');
    const thumbsEl = document.getElementById('bc-carousel-thumbs');

    function renderCarouselSlide() {
      const item = mediaList[activeSlideIdx] || mediaList[0];
      stageEl.innerHTML = `
        ${item.type === 'video'
          ? `<video id="bc-hero-vid" src="${escapeHtml(item.url)}" autoplay muted loop playsinline></video>`
          : `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.alt || boat.name)}" onerror="this.onerror=null;this.src='https://placehold.co/800x600/e2e8f0/475569?text=Yacht';" />`
        }
        ${mediaList.length > 1 ? `
          <button type="button" class="bc-car-arrow prev" id="bc-car-prev" aria-label="Previous">${ICONS.back}</button>
          <button type="button" class="bc-car-arrow next" id="bc-car-next" aria-label="Next">${ICONS.next}</button>
          <span class="bc-car-counter tabular">${activeSlideIdx + 1} / ${mediaList.length}</span>
        ` : ''}
        <div class="bc-car-tools">
          ${item.type === 'video' ? `<button type="button" class="bc-car-tool-btn" id="bc-vid-mute" title="Toggle sound">&#128263;</button>` : ''}
          <button type="button" class="bc-car-tool-btn" id="bc-car-full" title="View full screen">${ICONS.expand}</button>
        </div>
      `;

      document.getElementById('bc-car-prev')?.addEventListener('click', () => {
        activeSlideIdx = (activeSlideIdx - 1 + mediaList.length) % mediaList.length;
        renderCarouselSlide();
      });
      document.getElementById('bc-car-next')?.addEventListener('click', () => {
        activeSlideIdx = (activeSlideIdx + 1) % mediaList.length;
        renderCarouselSlide();
      });
      document.getElementById('bc-car-full')?.addEventListener('click', () => {
        openLightbox(item.url, item.type);
      });
      const muteBtn = document.getElementById('bc-vid-mute');
      if (muteBtn) {
        muteBtn.onclick = () => {
          const vid = document.getElementById('bc-hero-vid');
          if (!vid) return;
          vid.muted = !vid.muted;
          muteBtn.innerHTML = vid.muted ? '&#128263;' : '&#128266;';
        };
      }

      if (thumbsEl) {
        thumbsEl.querySelectorAll('.bc-thumb').forEach((t, idx) => {
          t.classList.toggle('active', idx === activeSlideIdx);
        });
      }
    }

    if (thumbsEl) {
      thumbsEl.querySelectorAll('.bc-thumb').forEach(btn => {
        btn.onclick = () => {
          activeSlideIdx = parseInt(btn.dataset.idx, 10) || 0;
          renderCarouselSlide();
        };
      });
    }
    renderCarouselSlide();

    // Sync WhatsApp Template & Pricing Table Selection
    const waPreEl = document.getElementById('bc-wa-template');
    const waSendBtn = document.getElementById('bc-send-wa-btn');

    function refreshBookingTemplateAndHighlight() {
      const effectiveSampleDay = selectedDate ? getDayKeyForDateStr(selectedDate) : selectedColSampleDay;
      appEl.querySelectorAll('.bc-price-pair').forEach(cell => {
        const cDur = parseInt(cell.dataset.dur, 10);
        const cDay = cell.dataset.sampleDay;
        const matchDay =
          cDay === effectiveSampleDay ||
          (cDay === 'mon' && ['mon', 'tue', 'wed', 'thu'].includes(effectiveSampleDay)) ||
          (cDay === 'fri' && ['fri', 'sun'].includes(effectiveSampleDay));
        cell.classList.toggle('selected', cDur === selectedDurationHrs && matchDay);
      });

      const txt = buildWhatsAppTemplateText();
      if (waPreEl) waPreEl.textContent = txt;
      if (waSendBtn) {
        waSendBtn.href = `https://wa.me/${encodeURIComponent(contact.whatsapp_number)}?text=${encodeURIComponent(txt)}`;
      }
    }

    appEl.querySelectorAll('.bc-price-pair').forEach(cell => {
      cell.onclick = () => {
        selectedDurationHrs = parseInt(cell.dataset.dur, 10) || 4;
        selectedColSampleDay = cell.dataset.sampleDay || 'mon';
        refreshBookingTemplateAndHighlight();
      };
    });

    document.getElementById('bc-copy-template-btn').onclick = function () {
      copyText(buildWhatsAppTemplateText(), this, 'Copied template');
    };

    // Monthly Booked Dates Calendar (Monday-first grid matching clientyachtlink.com)
    const calMount = document.getElementById('bc-calendar-mount');
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const weekHeaders = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

    function renderBookedCalendar() {
      const firstJsDay = new Date(calYear, calMonth, 1).getDay(); // 0=Sun..6=Sat
      const mondayOffset = (firstJsDay + 6) % 7;
      const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
      const todayStr = payload.miamiToday;
      const blockedByDate = boat.blockedByDate || {};

      let monthBookingCount = 0;
      let cellsHtml = '';

      for (let i = 0; i < mondayOffset; i++) {
        cellsHtml += `<div class="bc-cal-cell empty"></div>`;
      }

      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const isPast = dateStr < todayStr;
        const isToday = dateStr === todayStr;
        const isSelected = dateStr === selectedDate;
        const dayIntervals = blockedByDate[dateStr] || [];
        if (!isPast && dayIntervals.length > 0) monthBookingCount += dayIntervals.length;

        const cls = [
          'bc-cal-cell',
          isPast ? 'past' : (dayIntervals.length > 0 ? 'booked' : 'open'),
          isSelected ? 'selected' : ''
        ].filter(Boolean).join(' ');

        const firstSlot = dayIntervals[0];
        const extraCount = Math.max(0, dayIntervals.length - 1);

        cellsHtml += `
          <div class="${cls}" ${!isPast ? `data-cal-date="${dateStr}"` : ''}>
            <div class="bc-cal-day-top tabular">
              <span class="bc-cal-day-num ${isToday ? 'today' : ''}">${d}</span>
              ${dayIntervals.length > 1 ? `<span class="bc-cal-count">&times;${dayIntervals.length}</span>` : ''}
            </div>
            ${firstSlot ? `
              <div class="bc-cal-slot tabular">${escapeHtml(firstSlot.shortLabel)}</div>
              ${extraCount > 0 ? `<div class="bc-cal-more">+${extraCount} more</div>` : ''}
            ` : ''}
          </div>
        `;
      }

      const selIntervals = selectedDate ? (blockedByDate[selectedDate] || []) : [];
      const selDateFormatted = selectedDate
        ? new Date(selectedDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase()
        : '';

      calMount.innerHTML = `
        <div class="bc-cal-header">
          <span class="bc-cal-month">${monthNames[calMonth]} ${calYear}</span>
          <div class="bc-cal-nav">
            <button type="button" class="bc-cal-nav-btn" id="bc-cal-prev" aria-label="Previous month">${ICONS.back}</button>
            <button type="button" class="bc-cal-nav-btn" id="bc-cal-next" aria-label="Next month">${ICONS.next}</button>
          </div>
        </div>
        <div class="bc-cal-weekdays">
          ${weekHeaders.map(w => `<div>${w}</div>`).join('')}
        </div>
        <div class="bc-cal-grid">
          ${cellsHtml}
        </div>
        ${selectedDate ? `
          <div class="bc-cal-detail-strip tabular">
            <div>
              <strong>${escapeHtml(selDateFormatted)} &middot; ${selIntervals.length === 0 ? 'WIDE OPEN' : `${selIntervals.length} BOOKING${selIntervals.length > 1 ? 'S' : ''}`}</strong>
              <span style="color: var(--bc-text-muted); margin-left: 6px;">
                ${selIntervals.length === 0 ? 'All departure hours available' : 'Remaining non-overlapping hours (+30m buffer) are open'}
              </span>
            </div>
            ${selIntervals.length > 0 ? `
              <div class="bc-cal-chips">
                ${selIntervals.map(iv => `<span class="bc-cal-window-chip">${escapeHtml(iv.fullLabel)}</span>`).join('')}
              </div>
            ` : ''}
          </div>
        ` : (monthBookingCount === 0 ? `
          <div class="bc-cal-detail-strip">
            <span style="color: var(--bc-text-muted);">No bookings on file for ${monthNames[calMonth]} ${calYear}. Vessel is wide open &mdash; tap any date to load it into the booking template.</span>
          </div>
        ` : '')}
      `;

      document.getElementById('bc-cal-prev').onclick = () => {
        calMonth--;
        if (calMonth < 0) { calMonth = 11; calYear--; }
        renderBookedCalendar();
      };
      document.getElementById('bc-cal-next').onclick = () => {
        calMonth++;
        if (calMonth > 11) { calMonth = 0; calYear++; }
        renderBookedCalendar();
      };

      calMount.querySelectorAll('[data-cal-date]').forEach(cell => {
        cell.onclick = () => {
          selectedDate = cell.dataset.calDate;
          renderBookedCalendar();
          refreshBookingTemplateAndHighlight();
        };
      });
    }

    renderBookedCalendar();
    refreshBookingTemplateAndHighlight();
  } catch (err) {
    appEl.innerHTML = `
      <div class="bc-detail-container">
        <button type="button" id="bc-err-back" class="bc-back-link" style="margin-bottom: 18px;">${ICONS.back} Back to inventory</button>
        <p class="bc-subtitle" style="font-size: 14px;">${escapeHtml(err.message || 'Could not load vessel.')}</p>
      </div>
    `;
    document.getElementById('bc-err-back')?.addEventListener('click', () => {
      window.history.pushState({}, '', '/broker-catalog');
      routeCurrentUrl();
    });
  }
}

// ─── Router ──────────────────────────────────────────────────────────────────

async function routeCurrentUrl() {
  const params = new URLSearchParams(window.location.search);
  const gallerySlug = (params.get('gallery') || '').trim();
  const boatSlug = (params.get('boat') || '').trim();

  if (gallerySlug) {
    return renderClientGalleryView(gallerySlug);
  }

  if (boatSlug) {
    return renderBoatDetailView(boatSlug);
  }

  try {
    await ensureCatalogLoaded();
    renderCatalogView();
  } catch (err) {
    appEl.innerHTML = `
      <div class="bc-detail-container">
        <p class="bc-subtitle" style="font-size: 14px;">${escapeHtml(err.message || 'Unable to load catalog.')}</p>
      </div>
    `;
  }
}

window.addEventListener('popstate', () => {
  routeCurrentUrl();
});

routeCurrentUrl();
