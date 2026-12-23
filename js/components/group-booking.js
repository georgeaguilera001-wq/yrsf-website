/**
 * YRSF — Multi-Boat Group / Tandem Charter Booking Controller
 *
 * Enables booking 2+ yachts under a single coordinated group reservation while:
 *  - Keeping each boat as its own `bookings` row (preserving calendar availability,
 *    per-boat dock balances, invoices, commissions, and owner settlements).
 *  - Syncing Date, Start Time, and Duration across all boats in the group.
 *  - Requiring a distinct representative (different full name, phone, and email) per boat.
 *  - Supporting BOTH 1-payer combined deposit links AND separate per-boat deposit links.
 *  - Rendering linked Group Charter badges & jump-highlighting on the Manifest.
 */

import { escapeHtml } from '../utils/dom.js';

export function generateGroupCharterId() {
  return 'GRP-' + Math.random().toString(36).substring(2, 8).toUpperCase();
}

export function normRepName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normRepPhone(s) {
  let digits = String(s || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits;
}

export function normRepEmail(s) {
  return String(s || '').trim().toLowerCase();
}

export function isPlaceholderRepName(name) {
  const n = normRepName(name);
  return !n || n === 'tbd' || n === 'guest' || /^boat\s*\d+\s*guest$/.test(n) || /^pending\b/.test(n);
}

export function parseGroupCharterTag(notesStr) {
  if (!notesStr) return null;
  const m = String(notesStr).match(/\[GroupCharter:([^\]|]+)(?:\|(\d+)\/(\d+))?\]/i);
  if (!m) return null;
  return {
    groupId: m[1].trim(),
    slotNum: m[2] ? parseInt(m[2], 10) : 1,
    totalSlots: m[3] ? parseInt(m[3], 10) : 2
  };
}

export function formatGroupCharterTag(groupId, slotNum, totalSlots) {
  return `[GroupCharter:${groupId}|${slotNum}/${totalSlots}]`;
}

export function getBookingGroupInfo(booking, allBookings = []) {
  const parsed = parseGroupCharterTag(booking?.special_requests);
  if (!parsed) return null;

  const members = (allBookings || [])
    .filter(b => {
      const p = parseGroupCharterTag(b?.special_requests);
      return p && p.groupId === parsed.groupId;
    })
    .sort((a, b) => {
      const pa = parseGroupCharterTag(a.special_requests)?.slotNum || 99;
      const pb = parseGroupCharterTag(b.special_requests)?.slotNum || 99;
      if (pa !== pb) return pa - pb;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });

  const siblings = members.filter(m => String(m.id) !== String(booking.id));
  const myIndex = members.findIndex(m => String(m.id) === String(booking.id));
  const pos = myIndex >= 0 ? myIndex + 1 : parsed.slotNum;
  const total = Math.max(members.length, parsed.totalSlots || 2);

  return {
    groupId: parsed.groupId,
    slotNum: pos,
    totalSlots: total,
    members,
    siblings
  };
}

export function getPortalUrlForBooking(booking, allBookings = [], origin = '') {
  const baseOrigin = origin || (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  if (!booking || !booking.id) return `${baseOrigin}/checkout.html`;
  const info = getBookingGroupInfo(booking, allBookings);
  if (info && info.members && info.members.length >= 2) {
    const allUnpaidGroup = info.members.every(m => m.status === 'inquiry');
    if (allUnpaidGroup) {
      return `${baseOrigin}/checkout.html?ids=${info.members.map(m => m.id).join(',')}`;
    }
  }
  return `${baseOrigin}/checkout.html?id=${booking.id}`;
}

export function renderGroupCharterBadgeHtml(booking, allBookings = [], { compact = false } = {}) {
  const info = getBookingGroupInfo(booking, allBookings);
  if (!info) return '';

  if (compact) {
    return `<span onclick="event.stopPropagation(); if(window.focusGroupCharterPartner) window.focusGroupCharterPartner('${escapeHtml(info.groupId)}', '${escapeHtml(String(booking.id))}')" title="Group Charter (${info.slotNum} of ${info.totalSlots}) — same party" class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-indigo-100 transition-colors"><span class="material-symbols-outlined text-[12px]">groups</span> Group ${info.slotNum}/${info.totalSlots}</span>`;
  }

  const sibDesc = info.siblings.length > 0
    ? info.siblings.map(s => {
        const guest = !isPlaceholderRepName(s.customer_name) ? ` (${s.customer_name})` : '';
        return `${s.boat_name || 'Yacht'}${guest}`;
      }).join(', ')
    : `${info.totalSlots} Yachts`;

  return `
    <button type="button" onclick="event.stopPropagation(); if(window.focusGroupCharterPartner) window.focusGroupCharterPartner('${escapeHtml(info.groupId)}', '${escapeHtml(String(booking.id))}')" title="Linked Group Charter — click to highlight sister boat(s)" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer max-w-full text-left">
      <span class="material-symbols-outlined text-[14px] text-indigo-600 shrink-0">groups</span>
      <span class="truncate">Group (${info.slotNum} of ${info.totalSlots}) &bull; w/ ${escapeHtml(sibDesc)}</span>
    </button>
  `;
}

export function validateDistinctBoatContacts(slots, { requireAllContacts = true } = {}) {
  const names = new Map();
  const phones = new Map();
  const emails = new Map();

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const label = `Boat ${i + 1}${s.boatName ? ` (${s.boatName})` : ''}`;

    if (!s.boatId) {
      return { ok: false, slotIndex: i, message: `Please select a yacht for Boat ${i + 1}.` };
    }

    const n = normRepName(s.custName);
    const p = normRepPhone(s.custPhone);
    const e = normRepEmail(s.custEmail);

    const mustHaveContact = requireAllContacts || i === 0;
    if (mustHaveContact) {
      if (!n || isPlaceholderRepName(n)) {
        return { ok: false, slotIndex: i, message: `Please enter the representative's full name for ${label}.` };
      }
      if (p.length < 7 || p === '0000000000') {
        return { ok: false, slotIndex: i, message: `Please enter a valid phone number for ${label}.` };
      }
    }

    if (n && !isPlaceholderRepName(n)) {
      if (names.has(n)) {
        return { ok: false, slotIndex: i, message: `${label} cannot use the same full name as ${names.get(n)}. Each boat must have its own person.` };
      }
      names.set(n, label);
    }

    if (p && p.length >= 7 && p !== '0000000000') {
      if (phones.has(p)) {
        return { ok: false, slotIndex: i, message: `${label} cannot use the same phone number as ${phones.get(p)}.` };
      }
      phones.set(p, label);
    }

    if (e && e.includes('@')) {
      if (emails.has(e)) {
        return { ok: false, slotIndex: i, message: `${label} cannot use the same email address as ${emails.get(e)}.` };
      }
      emails.set(e, label);
    }
  }

  return { ok: true };
}

export function computeAutoCharterTotal(boat, dateStr, durationHours, addons = [], customAddonPrice = 0, customAddonName = '', discount = 0, startTimeStr = '') {
  if (!boat || !durationHours) return null;
  const boatRate = parseFloat(boat.boat_hourly_rate) || 0;
  const captainRate = parseFloat(boat.captain_hourly_rate) || 0;
  const dur = parseInt(durationHours, 10) || 4;

  let dayKey = 'price';
  if (dateStr) {
    const parts = String(dateStr).split('-');
    if (parts.length === 3) {
      const dObj = new Date(parts[0], parts[1] - 1, parts[2]);
      const dayKeys = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];
      dayKey = dayKeys[dObj.getDay()];
    }
  }

  let baseBoatPrice = 0;
  let captainPrice = 0;
  let hasTieredPrice = false;

  if (Array.isArray(boat.boat_prices) && boat.boat_prices.length > 0) {
    const matching = boat.boat_prices.find(p => String(p.duration_hours) === String(dur));
    if (matching) {
      const spec = matching[dayKey] ? parseFloat(matching[dayKey]) : 0;
      const def = matching.price ? parseFloat(matching.price) : 0;
      const eff = spec > 0 ? spec : def;
      if (eff > 0) {
        baseBoatPrice = eff;
        captainPrice = captainRate * dur;
        hasTieredPrice = true;
      }
    }
  }

  if (!hasTieredPrice) {
    let colPrice = 0;
    if (dur === 2 && boat.price_2hr) colPrice = parseFloat(boat.price_2hr);
    else if (dur === 3 && boat.price_3hr) colPrice = parseFloat(boat.price_3hr);
    else if (dur === 4 && (boat.price_4hr || boat.price_half_day)) colPrice = parseFloat(boat.price_4hr || boat.price_half_day);
    else if (dur === 6 && boat.price_6hr) colPrice = parseFloat(boat.price_6hr);
    else if (dur === 8 && (boat.price_8hr || boat.price_full_day)) colPrice = parseFloat(boat.price_8hr || boat.price_full_day);
    if (colPrice > 0) {
      baseBoatPrice = colPrice;
      captainPrice = captainRate * dur;
      hasTieredPrice = true;
    }
  }

  if (!hasTieredPrice && (boatRate > 0 || captainRate > 0)) {
    baseBoatPrice = boatRate * dur;
    captainPrice = captainRate * dur;
  }

  // 5x NYE Fireworks Show (Dec 31 from 6:00 PM onward)
  if ((baseBoatPrice > 0 || captainPrice > 0) && /^\d{4}-12-31$/.test(String(dateStr || '').trim())) {
    const tm = String(startTimeStr || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (tm) {
      let h = parseInt(tm[1], 10);
      const mins = parseInt(tm[2] || '0', 10);
      const ap = tm[3].toUpperCase();
      if (ap === 'PM' && h < 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      if (h * 60 + mins >= 18 * 60) {
        const regPreTax = baseBoatPrice + captainPrice;
        baseBoatPrice = Math.max(0, Math.round((regPreTax * 5 - captainPrice) * 100) / 100);
      }
    }
  }

  const addonsSum = (addons || []).reduce((s, a) => s + ((parseFloat(a.price) || 0) * (parseInt(a.qty, 10) || 1)), 0);
  const customSum = (customAddonName && String(customAddonName).trim()) ? (parseFloat(customAddonPrice) || 0) : 0;
  const grossSubtotal = baseBoatPrice + captainPrice + addonsSum + customSum;
  const netSubtotal = Math.max(0, grossSubtotal - (parseFloat(discount) || 0));
  return netSubtotal * 1.07;
}

export function createEmptyGroupSlot() {
  return {
    id: '',
    boatId: '',
    boatName: '',
    custName: '',
    custPhone: '',
    custEmail: '',
    guests: '8',
    price: '',
    priceAuto: 'true',
    discount: '0',
    deposit: '0',
    depositAuto: 'true',
    addons: [],
    customAddonName: '',
    customAddonPrice: '',
    notes: '',
    holdId: null,
    holdShortUrl: '',
    holdExpiresAt: 0,
    holdPaid: false
  };
}

export function initGroupBookingController({
  supabase,
  getFleet,
  getBookings,
  getStaffUsers,
  reloadBookings,
  stripSystemTags,
  getAllSettings,
  showToast
}) {
  const state = {
    enabled: false,
    groupId: '',
    activeIdx: 0,
    linkMode: 'combined', // 'combined' | 'separate'
    sharedDate: '',
    sharedTime: '',
    sharedDuration: '4',
    slots: [],
    hydrating: false,
    combinedHoldIds: null,
    combinedHoldShortUrl: '',
    combinedHoldExpiresAt: 0,
    combinedHoldPaid: false,
    pollTimer: null
  };
  window.__groupBookingState = state;

  function stopGroupHoldPoll() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function readAddonsFromDom() {
    const arr = [];
    document.querySelectorAll('#booking-details-tab .dynamic-addon-row').forEach(row => {
      const cb = row.querySelector('.addon-cb');
      const qty = row.querySelector('.addon-qty');
      const priceInput = row.querySelector('.addon-price-input');
      const assigneeInput = row.querySelector('.addon-assignee-input');
      const notSureBtn = row.querySelector('.addon-not-sure-btn');
      if (cb && cb.checked) {
        const typedAssignee = (assigneeInput?.value || '').trim();
        arr.push({
          name: cb.dataset.name,
          qty: parseInt(qty?.value, 10) || 1,
          price: priceInput ? (parseFloat(priceInput.value) || 0) : (parseFloat(cb.dataset.price) || 0),
          assignee: typedAssignee,
          notSure: typedAssignee ? false : (notSureBtn?.dataset.notSure === 'true'),
          isCustom: row.dataset.isCustom === 'true'
        });
      }
    });
    return arr;
  }

  function writeAddonsToDom(addons = []) {
    document.querySelectorAll('#booking-details-tab .dynamic-addon-row').forEach(row => {
      const cb = row.querySelector('.addon-cb');
      const qty = row.querySelector('.addon-qty');
      const wrapper = row.querySelector('.addon-qty-wrap');
      const assigneeBox = row.querySelector('.addon-assignee-box');
      const assigneeInput = row.querySelector('.addon-assignee-input');
      const notSureBtn = row.querySelector('.addon-not-sure-btn');
      const found = cb
        ? (addons || []).find(a => String(a.name || '').trim().toLowerCase() === String(cb.dataset.name || '').trim().toLowerCase())
        : null;
      if (cb) cb.checked = Boolean(found);
      if (qty) qty.value = found ? String(found.qty || 1) : '1';
      if (wrapper) {
        wrapper.classList.toggle('opacity-100', Boolean(found));
        wrapper.classList.toggle('opacity-50', !found);
      }
      if (assigneeBox) {
        assigneeBox.classList.toggle('hidden', !found);
        assigneeBox.classList.remove('addon-assignee-invalid');
      }
      const hasTypedAssignee = Boolean(found && String(found.assignee || '').trim());
      const isNotSure = Boolean(found && !hasTypedAssignee && found.notSure);
      if (assigneeInput) {
        assigneeInput.value = hasTypedAssignee ? String(found.assignee).trim() : '';
        assigneeInput.placeholder = isNotSure
          ? 'Not sure yet (Push reminders active)'
          : 'Who is in charge? (e.g. Carlos)';
      }
      if (notSureBtn) {
        notSureBtn.dataset.notSure = isNotSure ? 'true' : 'false';
        notSureBtn.classList.toggle('active', isNotSure);
        notSureBtn.innerHTML = isNotSure ? '<span>⏳ Not sure yet ✓</span>' : '<span>⏳ Not sure yet</span>';
      }
    });
  }

  function snapshotActiveSlot() {
    if (!state.enabled || state.hydrating || !state.slots[state.activeIdx]) return;
    const s = state.slots[state.activeIdx];
    const boatSelect = document.getElementById('book-boat-select');
    const searchInput = document.getElementById('book-boat-search-input');
    const priceEl = document.getElementById('book-price');
    const depEl = document.getElementById('book-deposit');

    s.id = document.getElementById('booking-id')?.value || s.id || '';
    const rawBoatId = boatSelect?.value || '';
    s.boatId = rawBoatId === '__custom_boat__' ? '' : rawBoatId;
    s.boatName = boatSelect?.options[boatSelect.selectedIndex]?.getAttribute('data-name') || searchInput?.value.trim() || '';
    if (s.boatName === '-- Select Yacht --' || s.boatName === '-- Select Boat --') s.boatName = '';

    s.custName = document.getElementById('book-cust-name')?.value || '';
    s.custPhone = document.getElementById('book-cust-phone')?.value || '';
    s.custEmail = document.getElementById('book-cust-email')?.value || '';
    s.guests = document.getElementById('book-guests')?.value || '8';

    s.price = priceEl?.value || '';
    s.priceAuto = priceEl?.dataset.autoCalculated || 'false';
    s.discount = document.getElementById('book-discount')?.value || '0';
    s.deposit = depEl?.value || '0';
    s.depositAuto = depEl?.dataset.autoCalculated || 'false';

    s.addons = readAddonsFromDom();
    s.customAddonName = document.querySelector('#booking-details-tab #custom-addon-name')?.value || '';
    s.customAddonPrice = document.querySelector('#booking-details-tab #custom-addon-price')?.value || '';
    const typedCustomAssignee = (document.querySelector('#booking-details-tab #custom-addon-assignee')?.value || '').trim();
    s.customAddonAssignee = typedCustomAssignee;
    s.customAddonNotSure = typedCustomAssignee
      ? false
      : (document.querySelector('#booking-details-tab #custom-addon-not-sure-btn')?.dataset.notSure === 'true');
    s.notes = document.getElementById('book-notes')?.value || '';

    const dVal = document.getElementById('book-date')?.value;
    const tVal = document.getElementById('book-time')?.value;
    const durVal = document.getElementById('book-duration')?.value;
    if (dVal) state.sharedDate = dVal;
    if (tVal) state.sharedTime = tVal;
    if (durVal) state.sharedDuration = durVal;
  }

  function ensureDurationOption(durStr) {
    const durEl = document.getElementById('book-duration');
    if (!durEl || !durStr) return;
    const exists = Array.from(durEl.options).some(o => String(o.value) === String(durStr));
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = String(durStr);
      opt.textContent = `${durStr} Hours (Shared Group Duration)`;
      durEl.appendChild(opt);
    }
    durEl.value = String(durStr);
  }

  function refreshPortalButtonEligibility() {
    if (!state.enabled) return;
    const portalBtn = document.getElementById('top-send-portal-btn');
    if (!portalBtn) return;
    const allHaveBoats = state.slots.every(s => Boolean(s.boatId));
    portalBtn.disabled = !(allHaveBoats && state.sharedDate && state.sharedTime && state.sharedDuration);
  }

  function renderGroupUI() {
    const tabsBar = document.getElementById('group-charter-tabs-bar');
    const tabsList = document.getElementById('group-boat-tabs-list');
    const summaryCard = document.getElementById('group-booking-summary-card');
    const miniList = document.getElementById('group-boats-mini-list');
    const addBtn = document.getElementById('add-group-boat-btn');
    const custHint = document.getElementById('book-cust-group-hint');
    const boatLabel = document.getElementById('book-boat-select-label');
    const custTitle = document.getElementById('book-cust-section-title');
    const submitBtn = document.querySelector('#booking-form button[type="submit"]');
    const portalBtn = document.getElementById('top-send-portal-btn');
    const genHoldBtn = document.getElementById('generate-stripe-link-btn');

    if (!state.enabled) {
      tabsBar?.classList.add('hidden');
      summaryCard?.classList.add('hidden');
      custHint?.classList.add('hidden');
      if (boatLabel) boatLabel.textContent = 'Select Yacht / Vessel *';
      if (custTitle) custTitle.textContent = 'Customer / Passenger Info';
      if (submitBtn) submitBtn.innerHTML = '<span class="material-symbols-outlined text-[14px]">check_circle</span> Save Booking';
      if (portalBtn) portalBtn.innerHTML = '<span class="material-symbols-outlined text-[16px]">travel_explore</span> Generate & Send Portal';
      if (genHoldBtn) genHoldBtn.innerHTML = '<span class="material-symbols-outlined text-sm">magic_button</span> Generate Link for 5-Min Hold';
      return;
    }

    addBtn?.classList.add('hidden');
    tabsBar?.classList.remove('hidden');
    summaryCard?.classList.remove('hidden');
    custHint?.classList.remove('hidden');

    const activeNum = state.activeIdx + 1;
    if (boatLabel) boatLabel.textContent = `Boat ${activeNum} — Select Yacht / Vessel *`;
    if (custTitle) {
      custTitle.textContent = activeNum === 1
        ? 'Boat 1 — Primary Charterer / Organizer'
        : `Boat ${activeNum} — Separate Boat Representative`;
    }
    if (submitBtn) {
      submitBtn.innerHTML = `<span class="material-symbols-outlined text-[14px]">done_all</span> Save Group (${state.slots.length} Boats)`;
    }
    if (portalBtn) {
      portalBtn.innerHTML = state.linkMode === 'combined'
        ? `<span class="material-symbols-outlined text-[16px]">travel_explore</span> Send Combined Group Portal (${state.slots.length} Boats)`
        : `<span class="material-symbols-outlined text-[16px]">call_split</span> Send Separate Portals (${state.slots.length} Boats)`;
    }
    if (genHoldBtn) {
      genHoldBtn.innerHTML = state.linkMode === 'combined'
        ? `<span class="material-symbols-outlined text-sm">magic_button</span> Generate 1 Combined Hold Link (${state.slots.length} Boats)`
        : `<span class="material-symbols-outlined text-sm">magic_button</span> Generate Hold Link for Boat ${activeNum}`;
    }

    if (tabsList) {
      tabsList.innerHTML = state.slots.map((s, idx) => {
        const isActive = idx === state.activeIdx;
        const shortBoat = s.boatName || 'Choose Yacht';
        const shortRep = !isPlaceholderRepName(s.custName) ? ` • ${s.custName.trim().split(' ')[0]}` : '';
        return `
          <div class="inline-flex items-center rounded-xl border transition-all ${isActive ? 'bg-[#0b1528] text-white border-[#0b1528] shadow-sm' : 'bg-white text-slate-700 border-indigo-200 hover:bg-indigo-50'}">
            <button type="button" data-group-slot-tab="${idx}" class="px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <span class="w-4 h-4 rounded-full text-[10px] font-extrabold flex items-center justify-center ${isActive ? 'bg-[#38bdf8] text-slate-950' : 'bg-indigo-100 text-indigo-800'}">${idx + 1}</span>
              <span class="truncate max-w-[155px]">${escapeHtml(shortBoat + shortRep)}</span>
            </button>
            ${state.slots.length > 1 ? `
              <button type="button" data-group-slot-remove="${idx}" title="Remove Boat ${idx + 1} from group" class="pr-2 pl-0.5 py-1.5 text-xs opacity-70 hover:opacity-100 cursor-pointer">&times;</button>
            ` : ''}
          </div>
        `;
      }).join('');

      tabsList.querySelectorAll('[data-group-slot-tab]').forEach(btn => {
        btn.addEventListener('click', () => loadSlotIntoForm(parseInt(btn.dataset.groupSlotTab, 10)));
      });
      tabsList.querySelectorAll('[data-group-slot-remove]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          removeSlot(parseInt(btn.dataset.groupSlotRemove, 10));
        });
      });
    }

    const countPill = document.getElementById('group-summary-count-pill');
    if (countPill) countPill.textContent = `${state.slots.length} Boats • ${state.groupId}`;

    let totalSum = 0;
    let depSum = 0;
    if (miniList) {
      miniList.innerHTML = state.slots.map((s, idx) => {
        const p = parseFloat(s.price) || 0;
        const d = parseFloat(s.deposit) || 0;
        totalSum += p;
        depSum += d;
        const repLabel = !isPlaceholderRepName(s.custName) ? s.custName.trim() : 'Rep TBD on portal';
        const isCurrent = idx === state.activeIdx;
        return `
          <div data-mini-slot="${idx}" class="flex items-center justify-between gap-2 p-2 rounded-xl cursor-pointer transition-colors ${isCurrent ? 'bg-slate-800 border border-sky-400/50' : 'bg-slate-800/50 hover:bg-slate-800 border border-slate-800'}">
            <div class="min-w-0">
              <span class="font-bold text-white">Boat ${idx + 1}: ${escapeHtml(s.boatName || 'Select Yacht...')}</span>
              <span class="block text-[10.5px] text-slate-400 truncate">👤 ${escapeHtml(repLabel)}${s.custPhone ? ` • ${escapeHtml(s.custPhone)}` : ''}</span>
            </div>
            <div class="text-right font-mono tabular-nums shrink-0">
              <span class="font-bold text-white block">$${p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              <span class="text-[10px] text-sky-400 block">Dep $${d.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          </div>
        `;
      }).join('');
      miniList.querySelectorAll('[data-mini-slot]').forEach(el => {
        el.addEventListener('click', () => loadSlotIntoForm(parseInt(el.dataset.miniSlot, 10)));
      });
    }

    const balSum = Math.max(0, totalSum - depSum);
    const totEl = document.getElementById('group-sum-total');
    const depEl = document.getElementById('group-sum-deposit');
    const balEl = document.getElementById('group-sum-balance');
    if (totEl) totEl.textContent = `$${totalSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (depEl) depEl.textContent = `$${depSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (balEl) balEl.textContent = `$${balSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    // Link Mode Buttons
    const btnComb = document.getElementById('group-link-mode-combined');
    const btnSep = document.getElementById('group-link-mode-separate');
    const modeDesc = document.getElementById('group-link-mode-desc');
    if (btnComb && btnSep) {
      if (state.linkMode === 'combined') {
        btnComb.className = 'py-2 px-3 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 flex items-center justify-center gap-1.5 cursor-pointer transition-all';
        btnSep.className = 'py-2 px-3 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-all';
        if (modeDesc) modeDesc.textContent = "One combined deposit link sent to Boat 1's organizer for all boats. Portal still requires a different representative (name, phone & email) for each yacht.";
      } else {
        btnSep.className = 'py-2 px-3 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 flex items-center justify-center gap-1.5 cursor-pointer transition-all';
        btnComb.className = 'py-2 px-3 rounded-xl text-xs font-bold bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-all';
        if (modeDesc) modeDesc.textContent = 'Generates an individual deposit link & message for each boat representative so each person pays their own boat deposit.';
      }
    }

    refreshPortalButtonEligibility();
  }

  function loadSlotIntoForm(targetIdx, { skipSnapshot = false } = {}) {
    if (!state.enabled || !state.slots[targetIdx]) return;
    if (!skipSnapshot) snapshotActiveSlot();

    state.hydrating = true;
    state.activeIdx = targetIdx;
    const s = state.slots[targetIdx];

    const idEl = document.getElementById('booking-id');
    if (idEl) idEl.value = s.id || '';

    const dateEl = document.getElementById('book-date');
    if (dateEl && state.sharedDate) dateEl.value = state.sharedDate;

    const timeEl = document.getElementById('book-time');
    if (timeEl && state.sharedTime) timeEl.value = state.sharedTime;

    if (typeof window.selectBoatOption === 'function') {
      window.selectBoatOption(s.boatId || '', s.boatName || '');
    }
    ensureDurationOption(state.sharedDuration);

    const nameEl = document.getElementById('book-cust-name');
    const phoneEl = document.getElementById('book-cust-phone');
    const emailEl = document.getElementById('book-cust-email');
    const guestsEl = document.getElementById('book-guests');
    const discEl = document.getElementById('book-discount');
    const priceEl = document.getElementById('book-price');
    const depEl = document.getElementById('book-deposit');
    const notesEl = document.getElementById('book-notes');
    const cNameEl = document.querySelector('#booking-details-tab #custom-addon-name');
    const cPriceEl = document.querySelector('#booking-details-tab #custom-addon-price');

    if (nameEl) nameEl.value = s.custName || '';
    if (phoneEl) phoneEl.value = s.custPhone || '';
    if (emailEl) emailEl.value = s.custEmail || '';
    if (guestsEl) guestsEl.value = s.guests || '8';
    if (discEl) discEl.value = s.discount || '0';
    if (notesEl) notesEl.value = s.notes || '';
    if (cNameEl) cNameEl.value = s.customAddonName || '';
    if (cPriceEl) cPriceEl.value = s.customAddonPrice || '';
    const cAssignEl = document.querySelector('#booking-details-tab #custom-addon-assignee');
    const cNotSureBtn = document.querySelector('#booking-details-tab #custom-addon-not-sure-btn');
    const cAssignBox = document.querySelector('#booking-details-tab #custom-addon-assignee-box');
    const hasCustomName = Boolean((s.customAddonName || '').trim());
    if (cAssignBox) {
      cAssignBox.classList.toggle('hidden', !hasCustomName);
      cAssignBox.classList.remove('addon-assignee-invalid');
    }
    const hasTypedCustom = Boolean(hasCustomName && String(s.customAddonAssignee || '').trim());
    const isNs = Boolean(hasCustomName && !hasTypedCustom && s.customAddonNotSure);
    if (cAssignEl) {
      cAssignEl.value = hasTypedCustom ? String(s.customAddonAssignee).trim() : '';
      cAssignEl.placeholder = isNs
        ? 'Not sure yet (Push reminders active)'
        : 'Who is in charge? (e.g. Carlos / DJ Mike)';
    }
    if (cNotSureBtn) {
      cNotSureBtn.dataset.notSure = isNs ? 'true' : 'false';
      cNotSureBtn.classList.toggle('active', isNs);
      cNotSureBtn.innerHTML = isNs ? '<span>⏳ Not sure yet ✓</span>' : '<span>⏳ Not sure yet</span>';
    }
    writeAddonsToDom(s.addons);

    const restorePricing = () => {
      if (priceEl) {
        if (s.price !== '' && s.price !== undefined) {
          priceEl.value = s.price;
          priceEl.dataset.autoCalculated = s.priceAuto || 'false';
        } else if (!s.boatId) {
          priceEl.value = '';
          priceEl.dataset.autoCalculated = 'true';
          document.getElementById('itemized-breakdown')?.classList.add('hidden');
        }
      }
      if (depEl) {
        if (s.deposit !== '' && s.deposit !== undefined && (parseFloat(s.deposit) > 0 || !s.boatId)) {
          depEl.value = s.deposit;
          depEl.dataset.autoCalculated = s.depositAuto || 'true';
        }
      }
      if (typeof window.updateBalanceCalc === 'function') window.updateBalanceCalc();
      if (typeof window.updateEndTime === 'function') window.updateEndTime();
    };

    restorePricing();
    setTimeout(() => {
      restorePricing();
      state.hydrating = false;
      snapshotActiveSlot();
      renderGroupUI();
    }, 70);

    renderGroupUI();
  }

  function enableGroupAndAddSlot() {
    if (!state.enabled) {
      state.enabled = true;
      state.groupId = generateGroupCharterId();
      state.linkMode = 'combined';
      state.slots = [createEmptyGroupSlot()];
      state.activeIdx = 0;
      state.hydrating = false;

      state.sharedDate = document.getElementById('book-date')?.value || new Date().toLocaleDateString('sv-SE');
      state.sharedTime = document.getElementById('book-time')?.value || '10:00 AM';
      state.sharedDuration = document.getElementById('book-duration')?.value || '4';

      snapshotActiveSlot();
    } else {
      snapshotActiveSlot();
    }

    state.slots.push(createEmptyGroupSlot());
    loadSlotIntoForm(state.slots.length - 1, { skipSnapshot: true });
    showToast(`Added Boat ${state.slots.length} to Group Charter (${state.sharedDate} @ ${state.sharedTime}, ${state.sharedDuration} hrs).`, 'info');
  }

  function removeSlot(idx) {
    if (!state.enabled) return;
    snapshotActiveSlot();
    state.slots.splice(idx, 1);

    if (state.slots.length <= 1) {
      const remaining = state.slots[0] || createEmptyGroupSlot();
      state.slots = [remaining];
      loadSlotIntoForm(0, { skipSnapshot: true });
      setTimeout(() => {
        state.enabled = false;
        state.slots = [];
        document.getElementById('add-group-boat-btn')?.classList.remove('hidden');
        renderGroupUI();
      }, 80);
      return;
    }

    const nextIdx = Math.min(state.activeIdx, state.slots.length - 1);
    loadSlotIntoForm(nextIdx, { skipSnapshot: true });
  }

  function syncSharedScheduleFromDom() {
    if (!state.enabled || state.hydrating) return;
    const dVal = document.getElementById('book-date')?.value;
    const tVal = document.getElementById('book-time')?.value;
    const durVal = document.getElementById('book-duration')?.value;
    if (dVal) state.sharedDate = dVal;
    if (tVal) state.sharedTime = tVal;
    if (durVal) state.sharedDuration = durVal;

    const fleet = getFleet() || [];
    state.slots.forEach((slot, idx) => {
      if (idx === state.activeIdx) return;
      if (slot.boatId && slot.priceAuto === 'true') {
        const boatObj = fleet.find(b => b.id === slot.boatId);
        if (boatObj) {
          const calcTotal = computeAutoCharterTotal(
            boatObj,
            state.sharedDate,
            state.sharedDuration,
            slot.addons,
            slot.customAddonPrice,
            slot.customAddonName,
            slot.discount
          );
          if (calcTotal !== null) {
            slot.price = calcTotal.toFixed(2);
            if (slot.depositAuto === 'true') {
              slot.deposit = (calcTotal * 0.5).toFixed(2);
            }
          }
        }
      }
    });

    snapshotActiveSlot();
    renderGroupUI();
  }

  function validateGroupSlotsAddonAssignees(slots) {
    for (let idx = 0; idx < (slots || []).length; idx++) {
      const slot = slots[idx];
      for (const a of (slot.addons || [])) {
        const hasPerson = Boolean(a.assignee && String(a.assignee).trim());
        if (!hasPerson && !a.notSure) {
          return {
            ok: false,
            slotIndex: idx,
            message: `Boat ${idx + 1} (${slot.boatName || 'Yacht'}): Please enter who is in charge of "${a.name}", or select "Not sure yet".`
          };
        }
      }
      const cName = String(slot.customAddonName || '').trim();
      if (cName) {
        const hasCustomPerson = Boolean(slot.customAddonAssignee && String(slot.customAddonAssignee).trim());
        if (!hasCustomPerson && !slot.customAddonNotSure) {
          return {
            ok: false,
            slotIndex: idx,
            message: `Boat ${idx + 1} (${slot.boatName || 'Yacht'}): Please enter who is in charge of "${cName}", or select "Not sure yet".`
          };
        }
      }
    }
    return { ok: true };
  }

  function buildSpecialRequestsForSlot(slot, slotIndex, totalSlots, repTagToSave, existingBooking = null) {
    const tags = [];
    const assigneeTags = [];
    (slot.addons || []).forEach(a => {
      const qtyVal = parseInt(a.qty, 10) || 1;
      const lineTotal = (parseFloat(a.price) || 0) * qtyVal;
      const priceStr = lineTotal > 0 ? ` ($${lineTotal.toFixed(2)})` : '';
      if (a.isCustom && qtyVal === 1) {
        tags.push(`[Custom Addon: ${a.name}${priceStr}]`);
      } else {
        tags.push(`[Addon: ${qtyVal}x ${a.name}${priceStr}]`);
      }
      const typedWho = String(a.assignee || '').replace(/[\[\]|]/g, '').trim();
      const cleanWho = typedWho ? typedWho : 'NOT_SURE_YET';
      assigneeTags.push(`[AddonAssignee: ${a.name} | ${cleanWho}]`);
      if (cleanWho !== 'NOT_SURE_YET' && typeof window.rememberAddonProviderName === 'function') {
        window.rememberAddonProviderName(cleanWho);
      }
    });
    if (slot.customAddonName && String(slot.customAddonName).trim()) {
      const cName = String(slot.customAddonName).trim();
      const cp = parseFloat(slot.customAddonPrice) || 0;
      tags.push(`[Custom Addon: ${cName}${cp > 0 ? ` ($${cp.toFixed(2)})` : ''}]`);
      const typedCustomWho = String(slot.customAddonAssignee || '').replace(/[\[\]|]/g, '').trim();
      const cleanCustomWho = typedCustomWho ? typedCustomWho : 'NOT_SURE_YET';
      assigneeTags.push(`[AddonAssignee: ${cName} | ${cleanCustomWho}]`);
      if (cleanCustomWho !== 'NOT_SURE_YET' && typeof window.rememberAddonProviderName === 'function') {
        window.rememberAddonProviderName(cleanCustomWho);
      }
    }
    tags.push(...assigneeTags);
    let disc = parseFloat(slot.discount) || 0;
    if (!(disc > 0) && slot.boatId) {
      const fleet = (typeof getFleet === 'function' ? getFleet() : []) || [];
      const boatObj = fleet.find(b => b.id === slot.boatId);
      const actualSlotTotal = parseFloat(slot.price) || 0;
      if (boatObj && actualSlotTotal > 0) {
        const stdUndiscountedTotal = computeAutoCharterTotal(
          boatObj,
          state.sharedDate,
          state.sharedDuration,
          slot.addons,
          slot.customAddonPrice,
          slot.customAddonName,
          0,
          state.sharedTime
        );
        if (stdUndiscountedTotal && stdUndiscountedTotal - actualSlotTotal > 0.05) {
          disc = Math.round(((stdUndiscountedTotal - actualSlotTotal) / 1.07) * 100) / 100;
        }
      }
    }
    if (disc > 0) {
      tags.push(`[Discount: -$${disc.toFixed(2)}]`);
    }

    let cleanUserNotes = stripSystemTags(slot.notes || '');
    let combined = '';
    if (tags.length > 0) {
      combined = tags.join('\n') + (cleanUserNotes ? '\n\n' + cleanUserNotes : '');
    } else {
      combined = cleanUserNotes;
    }

    const sysLines = [formatGroupCharterTag(state.groupId, slotIndex + 1, totalSlots)];
    if (existingBooking?.special_requests) {
      existingBooking.special_requests.split('\n').forEach(l => {
        if (l.trim().startsWith('[OwnerPayout:')) sysLines.push(l.trim());
      });
    }
    if (repTagToSave) {
      sysLines.push(repTagToSave);
    } else {
      const fallbackBooker = window.currentStaffUser?.name || window.currentAdminDisplayName || 'George Aguilera';
      sysLines.push(`[Booked By Staff: ${fallbackBooker}]`);
    }

    combined = (combined ? combined + '\n' : '') + sysLines.join('\n');
    return combined.trim() || null;
  }

  function resolveRepAssignment() {
    const assignRepEl = document.getElementById('book-assigned-rep');
    const assignedRepId = assignRepEl?.value || null;
    const isOwnerGeorge = assignedRepId === 'owner_george';
    const effectiveStaffRepId = (assignedRepId && !isOwnerGeorge) ? assignedRepId : null;
    let assignedRepName = '';
    if (effectiveStaffRepId) {
      const staffPool = getStaffUsers() || [];
      const matched = staffPool.find(s => String(s.id) === String(effectiveStaffRepId));
      if (matched?.name) assignedRepName = matched.name.trim();
      else if (assignRepEl && assignRepEl.selectedIndex >= 0) {
        assignedRepName = (assignRepEl.options[assignRepEl.selectedIndex]?.text || '').replace(/\s*\(Comm\.\)\s*$/i, '').trim();
      }
    }
    const repTagToSave = effectiveStaffRepId
      ? `[AssignedRep:${effectiveStaffRepId}${assignedRepName ? '|' + assignedRepName : ''}]`
      : (isOwnerGeorge ? '[Booked By Staff: George Aguilera]' : '');
    return { effectiveStaffRepId, isOwnerGeorge, repTagToSave };
  }

  async function upsertDraftGroupBookings({ requireAllContacts }) {
    snapshotActiveSlot();
    const addonCheck = validateGroupSlotsAddonAssignees(state.slots);
    if (!addonCheck.ok) {
      if (typeof addonCheck.slotIndex === 'number' && addonCheck.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(addonCheck.slotIndex, { skipSnapshot: true });
      }
      if (typeof window.validateBookingAddonsAssignees === 'function') {
        setTimeout(() => window.validateBookingAddonsAssignees(), 90);
      } else {
        showToast(addonCheck.message, 'error', 6000);
      }
      return null;
    }
    const check = validateDistinctBoatContacts(state.slots, { requireAllContacts });
    if (!check.ok) {
      if (typeof check.slotIndex === 'number' && check.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(check.slotIndex, { skipSnapshot: true });
      }
      showToast(check.message, 'error', 6000);
      return null;
    }

    const { repTagToSave } = resolveRepAssignment();
    const allExisting = getBookings() || [];
    const savedIds = [];

    for (let i = 0; i < state.slots.length; i++) {
      const s = state.slots[i];
      const tot = parseFloat(s.price) || 0;
      const dep = parseFloat(s.deposit) || 0;
      const rem = Math.max(0, tot - dep);
      const existing = s.id ? allExisting.find(x => String(x.id) === String(s.id)) : null;

      const rowPayload = {
        boat_id: s.boatId || null,
        boat_name: s.boatName || `Boat ${i + 1}`,
        booking_date: state.sharedDate || new Date().toLocaleDateString('sv-SE'),
        start_time: state.sharedTime || '10:00 AM',
        duration_hours: parseInt(state.sharedDuration, 10) || 4,
        customer_name: s.custName?.trim() || 'TBD',
        customer_phone: s.custPhone?.trim() || '0000000000',
        customer_email: s.custEmail?.trim() || null,
        guest_count: parseInt(s.guests, 10) || 8,
        total_price: tot,
        deposit_amount: dep,
        remaining_balance: rem,
        status: existing?.status && existing.status !== 'inquiry' ? existing.status : 'inquiry',
        lead_status: 'quote_sent',
        special_requests: buildSpecialRequestsForSlot(s, i, state.slots.length, repTagToSave, existing),
        updated_at: new Date().toISOString()
      };

      if (s.id) {
        const { error } = await supabase.from('bookings').update(rowPayload).eq('id', s.id);
        if (error) throw error;
        savedIds.push(s.id);
      } else {
        const { data, error } = await supabase
          .from('bookings')
          .insert([{ ...rowPayload, created_at: new Date().toISOString() }])
          .select('id')
          .single();
        if (error) throw error;
        s.id = data.id;
        if (i === state.activeIdx) {
          const idEl = document.getElementById('booking-id');
          if (idEl) idEl.value = data.id;
        }
        savedIds.push(data.id);
      }
    }

    if (typeof reloadBookings === 'function') reloadBookings(true);
    if (typeof window !== 'undefined' && typeof window.initInquiriesSection === 'function') {
      window.initInquiriesSection();
    }
    return savedIds;
  }

  function openSeparatePortalLinksModal(items) {
    let modal = document.getElementById('group-multi-portal-modal');
    if (!modal) {
      document.body.insertAdjacentHTML('beforeend', `
        <div id="group-multi-portal-modal" style="z-index: 99999; backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);" class="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 hidden animate-fade-in">
          <div class="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
            <div class="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
              <div class="flex items-center gap-2.5">
                <div class="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
                  <span class="material-symbols-outlined text-xl">call_split</span>
                </div>
                <div>
                  <h3 class="font-headline text-base font-extrabold text-slate-900">Separate Boat Deposit Links Ready</h3>
                  <p class="text-xs text-slate-500">Send each representative their own boat's booking portal link</p>
                </div>
              </div>
              <button type="button" id="close-group-multi-portal-modal" class="text-slate-400 hover:text-slate-700 text-2xl font-bold leading-none cursor-pointer">&times;</button>
            </div>
            <div id="group-multi-portal-list" class="space-y-3"></div>
            <div class="mt-5 pt-3 border-t border-slate-200 flex justify-end">
              <button type="button" id="done-group-multi-portal-btn" class="px-5 py-2 rounded-xl bg-[#0b1528] text-white text-xs font-bold cursor-pointer">Done</button>
            </div>
          </div>
        </div>
      `);
      modal = document.getElementById('group-multi-portal-modal');
      const closeFn = () => modal.classList.add('hidden');
      document.getElementById('close-group-multi-portal-modal').onclick = closeFn;
      document.getElementById('done-group-multi-portal-btn').onclick = closeFn;
    }

    const listEl = document.getElementById('group-multi-portal-list');
    listEl.innerHTML = items.map((it, idx) => `
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="font-bold text-xs text-slate-900">Boat ${idx + 1}: ${escapeHtml(it.boatName)}</p>
            <p class="text-[11px] text-slate-500">👤 ${escapeHtml(it.custName)} &bull; ${escapeHtml(it.custPhone)}</p>
          </div>
          <span class="font-mono text-xs font-extrabold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full border border-indigo-200">Dep $${it.deposit.toFixed(2)}</span>
        </div>
        <input type="text" readonly value="${escapeHtml(it.url)}" class="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-mono text-slate-700"/>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" data-copy-idx="${idx}" class="py-2 px-3 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
            <span class="material-symbols-outlined text-[15px]">content_copy</span> Copy Message
          </button>
          <button type="button" data-sms-idx="${idx}" class="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
            <span class="material-symbols-outlined text-[15px]">sms</span> Quo SMS
          </button>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-copy-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const it = items[parseInt(btn.dataset.copyIdx, 10)];
        navigator.clipboard.writeText(it.message);
        btn.innerHTML = '<span class="material-symbols-outlined text-[15px] text-emerald-600">check_circle</span> Copied!';
        showToast(`Copied portal link for ${it.custName}!`, 'success');
      });
    });

    listEl.querySelectorAll('[data-sms-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const it = items[parseInt(btn.dataset.smsIdx, 10)];
        if (typeof window.openSmsPreviewModal === 'function') {
          window.openSmsPreviewModal(it.custPhone || '', it.message);
        } else {
          navigator.clipboard.writeText(it.message);
          showToast('SMS integration unavailable — copied message instead!', 'info');
        }
      });
    });

    modal.classList.remove('hidden');
  }

  // ── Public Hooks for admin-dashboard.js ─────────────────────────────────

  window.isGroupBookingActive = () => Boolean(state.enabled && state.slots.length >= 2);
  window.getGroupSharedDuration = () => (state.enabled ? state.sharedDuration : null);
  window.notifyGroupBoatChanged = () => {
    if (!state.enabled || state.hydrating) return;
    snapshotActiveSlot();
    renderGroupUI();
  };

  window.resetGroupBookingModal = ({ isEditExisting = false, existingBooking = null } = {}) => {
    stopGroupHoldPoll();
    state.enabled = false;
    state.groupId = '';
    state.activeIdx = 0;
    state.linkMode = 'combined';
    state.slots = [];
    state.hydrating = false;
    state.combinedHoldIds = null;
    state.combinedHoldShortUrl = '';
    state.combinedHoldExpiresAt = 0;
    state.combinedHoldPaid = false;

    const addBtn = document.getElementById('add-group-boat-btn');
    if (addBtn) addBtn.classList.toggle('hidden', Boolean(isEditExisting));

    const linkedBanner = document.getElementById('existing-group-linked-banner');
    if (linkedBanner) {
      if (isEditExisting && existingBooking) {
        const info = getBookingGroupInfo(existingBooking, getBookings() || []);
        if (info) {
          linkedBanner.classList.remove('hidden');
          linkedBanner.innerHTML = `
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-1.5 font-bold text-indigo-950">
                <span class="material-symbols-outlined text-[16px] text-indigo-600">groups</span>
                <span>Linked Group Charter (Boat ${info.slotNum} of ${info.totalSlots}) &bull; <span class="font-mono text-[11px]">${escapeHtml(info.groupId)}</span></span>
              </div>
            </div>
            ${info.siblings.length > 0 ? `
              <div class="flex flex-wrap items-center gap-1.5 pt-1">
                <span class="text-[11px] text-indigo-700 font-semibold">Sister Boat(s):</span>
                ${info.siblings.map(sib => `
                  <button type="button" onclick="window.editBooking('${escapeHtml(String(sib.id))}')" class="group-sister-jump-btn px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-900 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors">
                    <span class="material-symbols-outlined text-[13px]">directions_boat</span>
                    ${escapeHtml(sib.boat_name || 'Yacht')} (${escapeHtml(sib.customer_name || 'Guest')}) &rarr;
                  </button>
                `).join('')}
              </div>
              <label class="flex items-center gap-2 pt-2 border-t border-indigo-200 text-[11px] font-semibold text-indigo-950 cursor-pointer">
                <input type="checkbox" id="sync-group-schedule-cb" ${existingBooking.status === 'inquiry' ? 'checked' : ''} class="rounded text-secondary focus:ring-secondary"/>
                <span>Also update Date, Start Time &amp; Duration across all ${info.members.length} boats in this Group Charter</span>
              </label>
            ` : ''}
          `;
        } else {
          linkedBanner.classList.add('hidden');
        }
      } else {
        linkedBanner.classList.add('hidden');
      }
    }

    renderGroupUI();
  };

  window.handleGroupSendPortal = async () => {
    const portalBtn = document.getElementById('top-send-portal-btn');
    const origHtml = portalBtn?.innerHTML || '';
    try {
      if (portalBtn) {
        portalBtn.disabled = true;
        portalBtn.innerHTML = '<span class="admin-spinner w-4 h-4 border-blue-700"></span> Saving Group Drafts...';
      }

      const isCombined = state.linkMode === 'combined';
      const ids = await upsertDraftGroupBookings({ requireAllContacts: !isCombined });
      if (!ids) return;

      if (isCombined) {
        const organizer = state.slots[0];
        const totalDep = state.slots.reduce((s, slot) => s + (parseFloat(slot.deposit) || 0), 0);
        const boatsList = state.slots.map((s, i) => `Boat ${i + 1}: ${s.boatName}`).join(' & ');
        const portalUrl = `${window.location.origin}/checkout.html?ids=${ids.join(',')}`;
        const msg = `Hi ${organizer.custName?.trim() || 'there'}, here is your secure Group Charter booking portal for ${boatsList} on ${state.sharedDate} at ${state.sharedTime}.\n\nPlease enter each yacht's representative info and complete the combined deposit of $${totalDep.toLocaleString('en-US', { minimumFractionDigits: 2 })} here:\n\n${portalUrl}\n\nLet us know if you have any questions!`;
        if (typeof window.openPortalChoiceModal === 'function') {
          window.openPortalChoiceModal(organizer.custPhone || '', msg);
        }
      } else {
        const items = state.slots.map((s, idx) => {
          const url = `${window.location.origin}/checkout.html?id=${ids[idx]}`;
          const dep = parseFloat(s.deposit) || 0;
          const custName = s.custName?.trim() || `Boat ${idx + 1} Guest`;
          const message = `Hi ${custName}, here is your secure booking portal for ${s.boatName} (Group Charter Boat ${idx + 1} of ${state.slots.length}) on ${state.sharedDate} at ${state.sharedTime}.\n\nPlease confirm your guest details and complete your boat's $${dep.toLocaleString('en-US', { minimumFractionDigits: 2 })} deposit here:\n\n${url}\n\nLet us know if you have any questions!`;
          return {
            boatName: s.boatName || `Boat ${idx + 1}`,
            custName,
            custPhone: s.custPhone || '',
            deposit: dep,
            url,
            message
          };
        });
        openSeparatePortalLinksModal(items);
      }
    } catch (err) {
      showToast('Error generating group portal: ' + (err.message || err), 'error', 6000);
    } finally {
      if (portalBtn) {
        portalBtn.disabled = false;
        portalBtn.innerHTML = origHtml;
      }
      renderGroupUI();
    }
  };

  window.handleGroupStripeHoldLink = async () => {
    snapshotActiveSlot();
    const addonCheck = validateGroupSlotsAddonAssignees(state.slots);
    if (!addonCheck.ok) {
      if (typeof addonCheck.slotIndex === 'number' && addonCheck.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(addonCheck.slotIndex, { skipSnapshot: true });
      }
      if (typeof window.validateBookingAddonsAssignees === 'function') {
        setTimeout(() => window.validateBookingAddonsAssignees(), 90);
      } else {
        showToast(addonCheck.message, 'error', 6000);
      }
      return;
    }
    const isCombined = state.linkMode === 'combined';
    const check = validateDistinctBoatContacts(state.slots, { requireAllContacts: !isCombined });
    if (!check.ok) {
      if (typeof check.slotIndex === 'number' && check.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(check.slotIndex, { skipSnapshot: true });
      }
      showToast(check.message, 'error', 6000);
      return;
    }

    const genBtn = document.getElementById('generate-stripe-link-btn');
    const linkResultContainer = document.getElementById('stripe-link-result-container');
    const linkInput = document.getElementById('stripe-generated-link');
    const tmpl = document.getElementById('customer-message-template');
    const statusDisplay = document.getElementById('hold-status-display');
    const statusText = document.getElementById('hold-status-text');
    const countdownText = document.getElementById('hold-countdown');
    const submitBtn = document.querySelector('#booking-form button[type="submit"]');

    const slotsToHold = isCombined ? state.slots : [state.slots[state.activeIdx]];
    for (let i = 0; i < slotsToHold.length; i++) {
      const s = slotsToHold[i];
      if (!s.boatId || !state.sharedDate || !state.sharedTime || !state.sharedDuration || !(parseFloat(s.deposit) > 0) || !(parseFloat(s.price) > 0)) {
        showToast(`Please make sure yacht, date, time, total price, and deposit (> $0) are set for ${s.boatName || `Boat ${i + 1}`}.`, 'error', 6000);
        return;
      }
    }

    const origBtnHtml = genBtn?.innerHTML || '';
    if (genBtn) {
      genBtn.innerHTML = '<span class="admin-spinner w-4 h-4 border-white"></span>';
      genBtn.disabled = true;
    }

    try {
      const bodyPayload = isCombined
        ? {
            allow_double_booking: true,
            ignore_overlap: true,
            boats: state.slots.map(s => ({
              boat_id: s.boatId,
              boat_name: s.boatName,
              booking_date: state.sharedDate,
              start_time: state.sharedTime,
              duration_hours: state.sharedDuration,
              customer_name: s.custName?.trim() || '',
              customer_phone: s.custPhone?.trim() || '',
              customer_email: s.custEmail?.trim() || '',
              guest_count: s.guests || 8,
              deposit_amount: s.deposit,
              total_price: s.price
            }))
          }
        : {
            boat_id: slotsToHold[0].boatId,
            boat_name: slotsToHold[0].boatName,
            booking_date: state.sharedDate,
            start_time: state.sharedTime,
            duration_hours: state.sharedDuration,
            customer_name: slotsToHold[0].custName?.trim() || '',
            customer_phone: slotsToHold[0].custPhone?.trim() || '',
            customer_email: slotsToHold[0].custEmail?.trim() || '',
            guest_count: slotsToHold[0].guests || 8,
            deposit_amount: slotsToHold[0].deposit,
            total_price: slotsToHold[0].price,
            allow_double_booking: true,
            ignore_overlap: true
          };

      const res = await fetch('/api/create-hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate hold link');

      if (linkInput && linkResultContainer) {
        linkInput.value = data.short_url;
        linkResultContainer.classList.remove('hidden');
        linkResultContainer.style.display = 'flex';
      }

      if (tmpl) {
        if (isCombined) {
          const totalDep = state.slots.reduce((acc, s) => acc + (parseFloat(s.deposit) || 0), 0);
          const boatsDesc = state.slots.map((s, i) => `Boat ${i + 1}: ${s.boatName} ($${(parseFloat(s.deposit) || 0).toFixed(2)} dep)`).join(', ');
          tmpl.value = `Hello ${state.slots[0].custName?.trim() || 'Customer'},\n\nThank you for choosing Yacht Rentals of South Florida! To confirm your Group Charter (${boatsDesc}) on ${state.sharedDate} at ${state.sharedTime}, please complete the combined deposit payment of $${totalDep.toLocaleString('en-US', { minimumFractionDigits: 2 })} using the secure link below:\n\n${data.short_url}\n\nPlease note this link is active for 5 minutes.\n\nThank you!`;
        } else {
          const s = slotsToHold[0];
          tmpl.value = `Hello ${s.custName?.trim() || 'Customer'},\n\nTo confirm Boat ${state.activeIdx + 1} (${s.boatName}) for your Group Charter on ${state.sharedDate} at ${state.sharedTime}, please complete the deposit of $${(parseFloat(s.deposit) || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} here:\n\n${data.short_url}\n\nThis link is active for 5 minutes. Thank you!`;
        }
      }

      const expMs = new Date(data.expires_at).getTime();
      if (isCombined) {
        state.combinedHoldIds = data.hold_ids || [data.hold_id];
        state.combinedHoldShortUrl = data.short_url;
        state.combinedHoldExpiresAt = expMs;
        state.combinedHoldPaid = false;
      } else {
        const s = state.slots[state.activeIdx];
        s.holdId = data.hold_id;
        s.holdShortUrl = data.short_url;
        s.holdExpiresAt = expMs;
        s.holdPaid = false;
      }

      if (statusDisplay && statusText && countdownText) {
        statusDisplay.classList.remove('hidden', 'bg-green-50', 'text-green-800', 'border-green-200', 'bg-red-50', 'text-red-800', 'border-red-200');
        statusDisplay.classList.add('bg-blue-50', 'text-blue-800', 'border-blue-200');
        statusText.textContent = isCombined ? `Awaiting combined deposit (${state.slots.length} boats)...` : `Awaiting Boat ${state.activeIdx + 1} deposit...`;
        countdownText.classList.remove('hidden');
      }

      const pollHoldId = data.hold_id;
      stopGroupHoldPoll();
      state.pollTimer = setInterval(async () => {
        const left = Math.max(0, expMs - Date.now());
        if (countdownText) {
          const m = Math.floor(left / 60000);
          const sec = Math.floor((left % 60000) / 1000);
          countdownText.textContent = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
        }
        const { data: holdRow } = await supabase.from('booking_holds').select('status').eq('id', pollHoldId).single();
        if (holdRow?.status === 'paid') {
          stopGroupHoldPoll();
          if (isCombined) state.combinedHoldPaid = true;
          else state.slots[state.activeIdx].holdPaid = true;

          if (statusDisplay && statusText && countdownText) {
            statusDisplay.classList.remove('bg-blue-50', 'text-blue-800', 'border-blue-200');
            statusDisplay.classList.add('bg-green-50', 'text-green-800', 'border-green-200');
            statusText.textContent = 'Payment received! Ready to save group.';
            countdownText.classList.add('hidden');
          }
          const stEl = document.getElementById('book-status');
          if (stEl) stEl.value = 'confirmed';
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
          }
          showToast('Deposit payment confirmed! Click Save Group to finalize.', 'success');
        } else if (holdRow?.status === 'expired' || (left === 0 && holdRow?.status === 'pending_payment')) {
          stopGroupHoldPoll();
          if (statusDisplay && statusText && countdownText) {
            statusDisplay.classList.remove('bg-blue-50', 'text-blue-800', 'border-blue-200');
            statusDisplay.classList.add('bg-red-50', 'text-red-800', 'border-red-200');
            statusText.textContent = 'Payment link expired.';
            countdownText.classList.add('hidden');
          }
        }
      }, 2500);
    } catch (err) {
      showToast('Hold link error: ' + (err.message || err), 'error', 6000);
    } finally {
      if (genBtn) {
        genBtn.disabled = false;
        genBtn.innerHTML = origBtnHtml;
      }
      renderGroupUI();
    }
  };

  window.handleGroupBookingSubmit = async () => {
    snapshotActiveSlot();
    const addonCheck = validateGroupSlotsAddonAssignees(state.slots);
    if (!addonCheck.ok) {
      if (typeof addonCheck.slotIndex === 'number' && addonCheck.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(addonCheck.slotIndex, { skipSnapshot: true });
      }
      if (typeof window.validateBookingAddonsAssignees === 'function') {
        setTimeout(() => window.validateBookingAddonsAssignees(), 90);
      } else {
        showToast(addonCheck.message, 'error', 7000);
      }
      return;
    }
    const status = document.getElementById('book-status')?.value || 'confirmed';
    const paymentMethod = document.getElementById('book-pay-method')?.value || 'none';
    const leadStatus = document.getElementById('book-lead-status')?.value || 'new';
    const isDraft = status === 'inquiry';

    const check = validateDistinctBoatContacts(state.slots, { requireAllContacts: !isDraft });
    if (!check.ok) {
      if (typeof check.slotIndex === 'number' && check.slotIndex !== state.activeIdx) {
        loadSlotIntoForm(check.slotIndex, { skipSnapshot: true });
      }
      showToast(check.message, 'error', 7000);
      return;
    }

    if (!isDraft) {
      const hasPaidHold = state.combinedHoldPaid || state.slots.every(s => s.holdPaid);
      if (!hasPaidHold) {
        const msg = paymentMethod === 'stripe'
          ? `Save all ${state.slots.length} group reservations without a confirmed Stripe hold payment?`
          : `Create all ${state.slots.length} linked group reservations now?`;
        if (!confirm(msg)) return;
      }
    }

    const submitBtn = document.querySelector('#booking-form button[type="submit"]');
    const origHtml = submitBtn?.innerHTML || '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="admin-spinner w-4 h-4 border-white"></span> Saving Group...';
    }

    try {
      const { effectiveStaffRepId, isOwnerGeorge, repTagToSave } = resolveRepAssignment();
      const repToAssign = effectiveStaffRepId || (!isOwnerGeorge && window.currentStaffUser ? window.currentStaffUser.id : null);
      let staffData = null;
      if (repToAssign && !isDraft) {
        const { data: sd } = await supabase.from('staff_users').select('*').eq('id', repToAssign).single();
        staffData = sd;
      }

      const allExisting = getBookings() || [];

      for (let i = 0; i < state.slots.length; i++) {
        const s = state.slots[i];
        const tot = parseFloat(s.price) || 0;
        const dep = parseFloat(s.deposit) || 0;
        const rem = Math.max(0, tot - dep);
        const existing = s.id ? allExisting.find(x => String(x.id) === String(s.id)) : null;

        const payload = {
          boat_id: s.boatId || null,
          boat_name: s.boatName || `Boat ${i + 1}`,
          booking_date: state.sharedDate,
          start_time: state.sharedTime,
          duration_hours: parseInt(state.sharedDuration, 10) || 4,
          customer_name: s.custName?.trim() || 'TBD',
          customer_phone: s.custPhone?.trim() || '0000000000',
          customer_email: s.custEmail?.trim() || null,
          guest_count: parseInt(s.guests, 10) || 8,
          total_price: tot,
          deposit_amount: dep,
          remaining_balance: rem,
          payment_method: paymentMethod,
          status,
          lead_status: leadStatus,
          special_requests: buildSpecialRequestsForSlot(s, i, state.slots.length, repTagToSave, existing),
          updated_at: new Date().toISOString()
        };

        if (s.id) {
          const { error } = await supabase.from('bookings').update(payload).eq('id', s.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from('bookings').insert([{ ...payload, created_at: new Date().toISOString() }]);
          if (error) throw error;
        }

        if (staffData && staffData.pay_type === 'commission' && !s.id) {
          const commRate = parseFloat(staffData.commission_rate) || 0;
          if (commRate > 0 && tot > 0) {
            await supabase.from('staff_commissions').insert([{
              staff_id: repToAssign,
              boat_id: payload.boat_id,
              boat_name: payload.boat_name,
              charter_date: payload.booking_date,
              charter_price: tot,
              commission_rate: commRate,
              commission_amount: (tot * commRate) / 100,
              client_notes: `Auto-generated from Group Charter (${state.groupId}) for ${payload.customer_name}`
            }]);
          }
        }

        try {
          const settings = await getAllSettings();
          const webhookUrl = settings?.zapier_webhook_url?.value;
          if (webhookUrl && !isDraft) {
            fetch(webhookUrl, {
              method: 'POST',
              mode: 'no-cors',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ event: 'new_booking', data: { ...payload, group_id: state.groupId } })
            });
          }
        } catch {}
      }

      const holdIdsToFinalize = [
        ...(state.combinedHoldIds || []),
        ...state.slots.map(s => s.holdId).filter(Boolean)
      ];
      if (holdIdsToFinalize.length > 0) {
        await supabase.from('booking_holds').update({ status: 'finalized' }).in('id', holdIdsToFinalize);
      }

      stopGroupHoldPoll();
      showToast(`🛥️ Group Charter saved (${state.slots.length} linked boats on manifest)!`, 'success', 5000);
      if (typeof window.closeBookingModal === 'function') window.closeBookingModal();
      if (typeof reloadBookings === 'function') reloadBookings(true);
      if (typeof window.initInquiriesSection === 'function') window.initInquiriesSection();
    } catch (err) {
      showToast('Error saving group booking: ' + (err.message || err), 'error', 7000);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origHtml;
      }
    }
  };

  window.focusGroupCharterPartner = (groupId, currentBookingId) => {
    const els = Array.from(document.querySelectorAll(`[data-group-charter="${groupId}"]`));
    if (els.length === 0) return;

    const partnerEl = els.find(el => el.getAttribute('data-booking-row-id') !== String(currentBookingId)) || els[0];
    partnerEl.scrollIntoView({ behavior: 'smooth', block: 'center' });

    els.forEach(el => {
      el.style.transition = 'box-shadow 0.25s ease, transform 0.25s ease';
      el.style.boxShadow = '0 0 0 3px #6366f1, 0 10px 25px -5px rgba(99, 102, 241, 0.35)';
      setTimeout(() => {
        el.style.boxShadow = '';
      }, 2600);
    });

    showToast(`Highlighted all ${els.length} reservations in Group ${groupId}.`, 'info', 2500);
  };

  // ── Bind Modal Controls ─────────────────────────────────────────────────
  document.getElementById('add-group-boat-btn')?.addEventListener('click', enableGroupAndAddSlot);
  document.getElementById('group-add-another-tab-btn')?.addEventListener('click', enableGroupAndAddSlot);

  document.getElementById('group-link-mode-combined')?.addEventListener('click', () => {
    state.linkMode = 'combined';
    renderGroupUI();
  });
  document.getElementById('group-link-mode-separate')?.addEventListener('click', () => {
    state.linkMode = 'separate';
    renderGroupUI();
  });

  ['book-date', 'book-time', 'book-duration'].forEach(id => {
    const el = document.getElementById(id);
    el?.addEventListener('change', () => setTimeout(syncSharedScheduleFromDom, 80));
    el?.addEventListener('input', () => setTimeout(syncSharedScheduleFromDom, 80));
  });

  [
    'book-cust-name', 'book-cust-phone', 'book-cust-email', 'book-guests',
    'book-price', 'book-discount', 'book-deposit', 'book-notes'
  ].forEach(id => {
    const el = document.getElementById(id);
    el?.addEventListener('input', () => {
      if (!state.enabled || state.hydrating) return;
      setTimeout(() => {
        snapshotActiveSlot();
        renderGroupUI();
      }, 60);
    });
  });

  document.getElementById('booking-details-tab')?.addEventListener('change', (e) => {
    if (!state.enabled || state.hydrating) return;
    if (e.target.closest('.dynamic-addon-row') || e.target.id === 'custom-addon-name' || e.target.id === 'custom-addon-price') {
      setTimeout(() => {
        snapshotActiveSlot();
        renderGroupUI();
      }, 80);
    }
  });
}
