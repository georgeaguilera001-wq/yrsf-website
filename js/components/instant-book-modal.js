/**
 * YRSF — Customer Instant Online Booking Modal & Live Availability Client
 * =======================================================================
 * Enabled ONLY for active yachts with a verified live iCal feed (`ical_feed_url`).
 * Enforces:
 *   - Real-time server iCal + confirmed bookings + active holds conflict checks
 *   - 30-minute turnaround buffer before & after existing reservations
 *   - 6-hour minimum advance notice in Miami local time (`America/New_York`)
 *   - Deterministic pricing (Vessel + Licensed Captain + Add-ons + 7% FL Tax)
 *   - 50% online deposit via Stripe Checkout (remaining 50% due on charter day)
 */

import { escapeHtml, formatPrice } from '../utils/dom.js';
import { contactOnWhatsApp } from '../utils/share.js';
import { supabase } from '../config/supabase.js';

export const TURNAROUND_BUFFER_MINS = 30;
export const MIN_ADVANCE_NOTICE_HOURS = 6;
export const NYE_FIREWORKS_MULTIPLIER = 5;
export const NYE_FIREWORKS_START_MINS = 18 * 60; // 6:00 PM onward on Dec 31st
const SALES_TAX_RATE = 0.07;
const DEPOSIT_RATE = 0.50;
const MIAMI_TZ = 'America/New_York';

// Candidate departure times offered online (9:00 AM – 9:00 PM in 30-min increments)
const CANDIDATE_START_MINS = [];
for (let m = 9 * 60; m <= 21 * 60; m += 30) {
  CANDIDATE_START_MINS.push(m);
}

const availabilityCache = new Map();
let activeAddonsCache = null;
let modalEl = null;

function roundCent(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function formatMoney(val) {
  return '$' + roundCent(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export function minsToTimeStr(mins) {
  const normal = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normal / 60);
  const m = normal % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function timeStrToMinsSimple(str) {
  const s = String(str || '').trim();
  const m = s.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = m[3].toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + min;
}

export function getMiamiNowParts(epochMs = Date.now()) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: MIAMI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = {};
  for (const p of dtf.formatToParts(new Date(epochMs))) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  return {
    year: parseInt(parts.year, 10),
    month: parseInt(parts.month, 10),
    day: parseInt(parts.day, 10),
    hour: parseInt(parts.hour, 10) % 24,
    minute: parseInt(parts.minute, 10),
    dateStr: `${parts.year}-${parts.month}-${parts.day}`
  };
}

function getDefaultTomorrowMiamiDateStr() {
  return getMiamiNowParts(Date.now() + 24 * 3600 * 1000).dateStr;
}

function miamiLocalToEpochMs(dateStr, hour24, minute) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  let guessMs = Date.UTC(year, month - 1, day, hour24 + 5, minute, 0, 0);
  for (let i = 0; i < 2; i++) {
    const actual = getMiamiNowParts(guessMs);
    const targetWallUtc = Date.UTC(year, month - 1, day, hour24, minute, 0, 0);
    const actualWallUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, 0, 0);
    const diff = targetWallUtc - actualWallUtc;
    if (diff === 0) break;
    guessMs += diff;
  }
  return guessMs;
}

/**
 * Extract valid charter durations offered for a boat.
 */
export function getAvailableDurationsForBoat(boat) {
  const tiers = Array.isArray(boat?.boat_prices) ? boat.boat_prices : [];
  if (tiers.length > 0) {
    const sorted = [...tiers]
      .filter(t => parseInt(t.duration_hours, 10) > 0)
      .sort((a, b) => (parseInt(a.duration_hours, 10) || 0) - (parseInt(b.duration_hours, 10) || 0));
    const unique = [];
    const seen = new Set();
    for (const t of sorted) {
      const h = parseInt(t.duration_hours, 10);
      if (!seen.has(h)) {
        seen.add(h);
        unique.push({
          hours: h,
          label: t.duration_label || `${h} Hours`,
          isPopular: Boolean(t.is_popular)
        });
      }
    }
    if (unique.length > 0) return unique;
  }

  const minDur = parseInt(boat?.minimum_charter_duration, 10) || 4;
  const maxDur = Math.max(8, minDur);
  const list = [];
  for (let h = minDur; h <= maxDur; h += 2) {
    list.push({ hours: h, label: `${h} Hours`, isPopular: h === 4 });
  }
  if (!list.some(x => x.hours === minDur)) {
    list.unshift({ hours: minDur, label: `${minDur} Hours`, isPopular: true });
  }
  return list;
}

export function isDec31Date(dateStr) {
  return /^\d{4}-12-31$/.test(String(dateStr || '').trim());
}

export function isNyeFireworksTime(dateStr, startTimeOrMins) {
  if (!isDec31Date(dateStr)) return false;
  if (typeof startTimeOrMins === 'number' && Number.isFinite(startTimeOrMins)) {
    return startTimeOrMins >= NYE_FIREWORKS_START_MINS;
  }
  const s = String(startTimeOrMins || '').trim();
  if (!s) return false;
  if (/fireworks|6\s*pm\+|evening/i.test(s) && !/morning|afternoon/i.test(s)) {
    const explicitMins = timeStrToMinsSimple(s);
    if (explicitMins !== null) return explicitMins >= NYE_FIREWORKS_START_MINS;
    return true;
  }
  const mins = timeStrToMinsSimple(s);
  return mins !== null && mins >= NYE_FIREWORKS_START_MINS;
}

/**
 * Client-side mirror of server deterministic charter & 50% deposit pricing.
 * Applies 5x New Year's Eve Fireworks pricing on December 31st for departures at 6:00 PM onward.
 */
export function calculateClientInstantPricing(boat, dateStr, durationHours, selectedAddons = [], startTimeStr = '') {
  const dur = parseInt(durationHours, 10) || 4;
  const dateParts = String(dateStr || '').split('-').map(Number);
  const dow = dateParts.length === 3
    ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2], 12, 0, 0)).getUTCDay()
    : new Date().getDay();

  const dayKeys = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayKey = dayKeys[dow] || 'price_mon';
  const dayName = dayNames[dow] || 'Standard';

  const captainHourlyRate = roundCent(parseFloat(boat?.captain_hourly_rate) || 0);
  const tiers = Array.isArray(boat?.boat_prices) ? boat.boat_prices : [];

  let baseBoatPrice = 0;
  if (tiers.length > 0) {
    const tier = tiers.find(t => parseInt(t.duration_hours, 10) === dur) || tiers[0];
    if (tier) {
      const pDay = parseFloat(tier[dayKey]);
      const pBase = parseFloat(tier.price);
      baseBoatPrice = roundCent((pDay > 0 ? pDay : (pBase > 0 ? pBase : 0)));
    }
  } else {
    const boatHourly = parseFloat(boat?.boat_hourly_rate) || 0;
    const mult = (dow === 0 || dow === 6) ? 1.10 : 1.0;
    baseBoatPrice = roundCent(Math.round(boatHourly * mult * dur));
  }

  let captainPrice = roundCent(captainHourlyRate * dur);
  const isNyeFireworks = isNyeFireworksTime(dateStr, startTimeStr);
  const rateMultiplier = isNyeFireworks ? NYE_FIREWORKS_MULTIPLIER : 1;
  if (isNyeFireworks) {
    const regularPreTaxCharter = roundCent(baseBoatPrice + captainPrice);
    const nyePreTaxCharter = roundCent(regularPreTaxCharter * NYE_FIREWORKS_MULTIPLIER);
    baseBoatPrice = roundCent(Math.max(0, nyePreTaxCharter - captainPrice));
  }

  let addonsTotal = 0;
  for (const a of selectedAddons) {
    const price = roundCent(parseFloat(a.price_value) || 0);
    const qty = Math.max(1, parseInt(a.qty, 10) || 1);
    if (price > 0) addonsTotal = roundCent(addonsTotal + price * qty);
  }

  const subtotal = roundCent(baseBoatPrice + captainPrice + addonsTotal);
  const salesTax = roundCent(subtotal * SALES_TAX_RATE);
  const totalPrice = roundCent(subtotal + salesTax);
  const depositAmount = roundCent(totalPrice * DEPOSIT_RATE);
  const remainingBalance = roundCent(totalPrice - depositAmount);

  return {
    dayName,
    isNyeFireworks,
    rateMultiplier,
    durationHours: dur,
    baseBoatPrice,
    captainHourlyRate,
    captainPrice,
    addonsTotal,
    subtotal,
    salesTax,
    totalPrice,
    depositAmount,
    remainingBalance
  };
}

/**
 * Fetches live iCal + bookings + holds availability snapshot for a boat.
 * Falls back gracefully to Supabase public tables if running under a pure static dev server.
 */
export async function fetchBoatInstantAvailability(boat, { forceRefresh = false } = {}) {
  if (!boat || !boat.id) return null;
  const hasIcal = Boolean(boat.has_live_ical || (boat.ical_feed_url && String(boat.ical_feed_url).trim()));
  if (!hasIcal) {
    return { hasLiveIcal: false, instantBookable: false, blockedByDate: {} };
  }

  const cached = availabilityCache.get(boat.id);
  if (!forceRefresh && cached && (Date.now() - cached.fetchedAt) < 45000) {
    return cached.data;
  }

  try {
    const res = await fetch(`/api/create-hold?action=availability&boat_id=${encodeURIComponent(boat.id)}&_t=${Date.now()}`, {
      cache: 'no-store'
    });
    if (res.ok) {
      const data = await res.json();
      availabilityCache.set(boat.id, { fetchedAt: Date.now(), data });
      return data;
    }
  } catch (_) {
    // Fall through to direct PostgREST fallback (e.g. local static dev preview)
  }

  // Fallback for local static server preview where /api/* is not running
  try {
    const quotedName = `"${String(boat.name || '').replace(/"/g, '\\"')}"`;
    const todayStr = getMiamiNowParts().dateStr;
    const [bookingsRes, settingRes] = await Promise.all([
      supabase
        .from('bookings')
        .select('booking_date, start_time, duration_hours, status')
        .or(`boat_id.eq.${boat.id},boat_name.ilike.${quotedName}`)
        .gte('booking_date', todayStr)
        .in('status', ['confirmed', 'completed']),
      supabase
        .from('site_settings')
        .select('value')
        .eq('key', 'cached_ical_events')
        .maybeSingle()
    ]);

    const blockedByDate = {};
    const addInterval = (dStr, sMins, eMins, isAllDay = false) => {
      if (!dStr) return;
      if (!blockedByDate[dStr]) blockedByDate[dStr] = [];
      blockedByDate[dStr].push({ startMins: sMins, endMins: eMins, isAllDay });
    };

    for (const b of (bookingsRes.data || [])) {
      const dStr = String(b.booking_date || '').split('T')[0];
      const sMins = timeStrToMinsSimple(b.start_time);
      const dur = parseFloat(b.duration_hours) || 4;
      if (sMins !== null) addInterval(dStr, sMins, sMins + dur * 60, false);
    }

    const icalEvents = Array.isArray(settingRes.data?.value) ? settingRes.data.value : [];
    for (const ev of icalEvents) {
      if (ev.boat_id === boat.id || (ev.boat_name && ev.boat_name.toLowerCase() === String(boat.name || '').toLowerCase())) {
        const dStr = String(ev.booking_date || '').split('T')[0];
        if (!dStr || dStr < todayStr) continue;
        const raw = String(ev.start_time || '');
        if (/all\s*day/i.test(raw)) {
          addInterval(dStr, 0, 26 * 60, true);
        } else if (raw.includes(' - ')) {
          const [l, r] = raw.split(' - ');
          const s = timeStrToMinsSimple(l);
          let e = timeStrToMinsSimple(r);
          if (s !== null && e !== null) {
            if (e <= s) e += 1440;
            addInterval(dStr, s, e, false);
          }
        } else {
          const s = timeStrToMinsSimple(raw);
          if (s !== null) addInterval(dStr, s, s + 240, false);
          else addInterval(dStr, 0, 26 * 60, true);
        }
      }
    }

    const fallbackData = {
      hasLiveIcal: true,
      instantBookable: true,
      maxAllowedUnits: 1,
      turnaroundBufferMins: TURNAROUND_BUFFER_MINS,
      minAdvanceNoticeHours: MIN_ADVANCE_NOTICE_HOURS,
      serverNowMs: Date.now(),
      miamiToday: todayStr,
      blockedByDate
    };
    availabilityCache.set(boat.id, { fetchedAt: Date.now(), data: fallbackData });
    return fallbackData;
  } catch (_) {
    return { hasLiveIcal: true, instantBookable: false, blockedByDate: {} };
  }
}

/**
 * Evaluates all candidate departure times on `dateStr` for `durationHours`,
 * enforcing the 30-minute turnaround buffer and 6-hour advance notice.
 */
export function computeAvailableStartTimes({ snapshot, dateStr, durationHours }) {
  const dur = parseInt(durationHours, 10) || 4;
  const bufferMins = snapshot?.turnaroundBufferMins ?? TURNAROUND_BUFFER_MINS;
  const minNoticeHrs = snapshot?.minAdvanceNoticeHours ?? MIN_ADVANCE_NOTICE_HOURS;
  const maxUnits = snapshot?.maxAllowedUnits ?? 1;
  const blocks = (snapshot?.blockedByDate && snapshot.blockedByDate[dateStr]) || [];
  const nowMs = Date.now();
  const minNoticeMs = minNoticeHrs * 3600 * 1000;

  const hasAllDayBlock = blocks.filter(b => b.isAllDay).length >= maxUnits;
  if (hasAllDayBlock) {
    return {
      openSlots: [],
      hasShortNoticeFiltered: false,
      isAllDayBlocked: true
    };
  }

  const openSlots = [];
  let hasShortNoticeFiltered = false;

  for (const startMins of CANDIDATE_START_MINS) {
    const endMins = startMins + dur * 60;
    if (endMins > 26 * 60) continue; // Keep online bookings finishing by 2:00 AM

    // 1. Check 30-minute turnaround buffer against existing blocks
    let conflicts = 0;
    for (const blk of blocks) {
      if (blk.isAllDay) {
        conflicts++;
      } else if (startMins < (blk.endMins + bufferMins) && (endMins + bufferMins) > blk.startMins) {
        conflicts++;
      }
    }
    if (conflicts >= maxUnits) continue;

    // 2. Check 6-hour minimum advance notice in Miami local time
    const depEpochMs = miamiLocalToEpochMs(dateStr, Math.floor(startMins / 60), startMins % 60);
    if (!depEpochMs || (depEpochMs - nowMs) < minNoticeMs) {
      hasShortNoticeFiltered = true;
      continue;
    }

    openSlots.push({
      startMins,
      endMins,
      startTime: minsToTimeStr(startMins),
      endTime: minsToTimeStr(endMins),
      rangeLabel: `${minsToTimeStr(startMins)} – ${minsToTimeStr(endMins)}`
    });
  }

  return {
    openSlots,
    hasShortNoticeFiltered,
    isAllDayBlocked: false
  };
}

async function fetchPricedAddons() {
  if (activeAddonsCache) return activeAddonsCache;
  try {
    const { data } = await supabase
      .from('addons')
      .select('id, name, description, price_text, price_value, status, sort_order')
      .eq('status', 'active')
      .order('sort_order', { ascending: true });
    activeAddonsCache = (data || []).filter(a => parseFloat(a.price_value) > 0);
  } catch (_) {
    activeAddonsCache = [];
  }
  return activeAddonsCache;
}

function ensureModalContainer() {
  if (modalEl && document.body.contains(modalEl)) return modalEl;
  modalEl = document.createElement('div');
  modalEl.id = 'instant-book-modal-container';
  modalEl.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm hidden opacity-0 transition-opacity duration-300';
  document.body.appendChild(modalEl);
  return modalEl;
}

export async function openInstantBookModal({
  boat,
  preselectedDate = null,
  preselectedStartTime = null,
  preselectedDuration = null
}) {
  if (!boat) return;
  const container = ensureModalContainer();
  const miamiToday = getMiamiNowParts().dateStr;
  const initialDate = (preselectedDate && preselectedDate >= miamiToday)
    ? preselectedDate
    : getDefaultTomorrowMiamiDateStr();

  const durations = getAvailableDurationsForBoat(boat);
  const defaultDurObj =
    durations.find(d => d.hours === parseInt(preselectedDuration, 10)) ||
    durations.find(d => d.isPopular) ||
    durations.find(d => d.hours === 4) ||
    durations[0];
  const initialDur = defaultDurObj ? defaultDurObj.hours : 4;
  const maxGuests = parseInt(boat.capacity, 10) || 13;
  const defaultGuests = Math.min(8, maxGuests);

  container.innerHTML = `
    <div class="bg-surface-container-lowest border border-outline-variant rounded-2xl max-w-lg w-full p-4 md:p-6 shadow-2xl relative transform transition-all scale-95 duration-300 max-h-[90vh] overflow-y-auto">
      <button type="button" id="ib-modal-close-btn" class="absolute top-2 right-2 md:top-4 md:right-4 p-2 text-on-surface-variant hover:bg-surface-container rounded-full transition-colors flex items-center justify-center" aria-label="Close modal">
        <span class="material-symbols-outlined text-[20px]">close</span>
      </button>

      <div class="mb-4 pr-8">
        <span class="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-900 border border-emerald-200 text-[11px] font-bold rounded-full mb-2 uppercase tracking-wider">
          <span class="material-symbols-outlined text-[14px]">bolt</span>
          Instant Online Booking &bull; Live Schedule
        </span>
        <h2 class="font-headline font-bold text-xl md:text-2xl text-on-surface leading-tight">${escapeHtml(boat.name)}</h2>
        <p class="text-xs text-on-surface-variant mt-1 flex flex-wrap items-center gap-2">
          <span>Up to <strong>${maxGuests} guests</strong></span>
          ${boat.location ? `<span>&bull; ${escapeHtml(boat.location)}</span>` : ''}
        </p>
      </div>

      <form id="instant-book-form" class="space-y-4">
        <!-- Date & Duration -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Charter Date *</label>
            <input type="date" id="ib-date-input" name="bookingDate" required min="${miamiToday}" value="${initialDate}" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2.5 text-sm font-semibold text-on-surface focus:border-secondary focus:outline-none transition-colors" />
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Charter Duration *</label>
            <select id="ib-duration-select" name="durationHours" required class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2.5 text-sm font-bold text-on-surface focus:border-secondary focus:outline-none transition-colors">
              ${durations.map(d => `<option value="${d.hours}" ${d.hours === initialDur ? 'selected' : ''}>${escapeHtml(d.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        <!-- Live Available Departure Time -->
        <div>
          <div class="flex items-center justify-between mb-1">
            <label class="block text-xs font-bold text-on-surface">Available Departure Time *</label>
            <span id="ib-live-status-pill" class="text-[10.5px] font-semibold text-emerald-700">Checking live calendar...</span>
          </div>
          <select id="ib-time-select" name="startTime" required class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2.5 text-sm font-bold text-secondary focus:border-secondary focus:outline-none transition-colors">
            <option value="">Loading available departure times...</option>
          </select>
          <p class="text-[10.5px] text-on-surface-variant mt-1">Includes a 30-minute turnaround buffer around existing charters &bull; Minimum 6 hours advance notice.</p>
        </div>

        <!-- No-Slot / Short-Notice Helper Banner -->
        <div id="ib-no-slots-banner" class="hidden p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
          <p id="ib-no-slots-text" class="font-semibold"></p>
          <button type="button" id="ib-short-notice-wa-btn" class="w-full py-2 px-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors">
            <span class="material-symbols-outlined text-[16px]">chat</span>
            Ask Concierge on WhatsApp for Custom / Short-Notice Slot
          </button>
        </div>

        <!-- Guest Information -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-outline-variant/60">
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Your Full Name *</label>
            <input type="text" id="ib-cust-name" required placeholder="Jane Doe" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-sm text-on-surface focus:border-secondary focus:outline-none" />
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Total Guests (Max ${maxGuests}) *</label>
            <input type="number" id="ib-cust-guests" required min="1" max="${maxGuests}" value="${defaultGuests}" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-sm text-on-surface focus:border-secondary focus:outline-none" />
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Email Address *</label>
            <input type="email" id="ib-cust-email" required placeholder="you@example.com" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-sm text-on-surface focus:border-secondary focus:outline-none" />
          </div>
          <div>
            <label class="block text-xs font-bold text-on-surface mb-1">Phone Number *</label>
            <input type="tel" id="ib-cust-phone" required placeholder="(305) 555-0199" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-sm text-on-surface focus:border-secondary focus:outline-none" />
          </div>
        </div>

        <!-- Optional Add-ons -->
        <details id="ib-addons-details" class="group bg-surface-container-low border border-outline-variant rounded-xl overflow-hidden">
          <summary class="px-3.5 py-2.5 text-xs font-bold text-on-surface cursor-pointer flex items-center justify-between list-none [&::-webkit-details-marker]:hidden">
            <span class="flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[16px] text-secondary">extension</span>
              Optional Celebration &amp; Water-Toy Add-ons
            </span>
            <span class="material-symbols-outlined text-[18px] text-on-surface-variant group-open:rotate-180 transition-transform">expand_more</span>
          </summary>
          <div id="ib-addons-list" class="p-3 pt-2 border-t border-outline-variant space-y-2 bg-white text-xs">
            <p class="text-on-surface-variant italic">Loading add-ons...</p>
          </div>
        </details>

        <!-- Optional Note -->
        <div>
          <label class="block text-xs font-bold text-on-surface mb-1">Occasion / Special Notes (Optional)</label>
          <input type="text" id="ib-special-notes" maxlength="220" placeholder="e.g. Birthday celebration, arriving 15 mins early" class="w-full bg-surface-container-low border border-outline-variant rounded-xl px-3 py-2 text-xs text-on-surface focus:border-secondary focus:outline-none" />
        </div>

        <!-- New Year's Eve Fireworks 5x Pricing Banner (Shown when Dec 31 is selected) -->
        <div id="ib-nye-banner" class="hidden p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950">
          <p id="ib-nye-banner-text" class="font-bold"></p>
        </div>

        <!-- Live Itemized Breakdown & 50% Deposit Box -->
        <div class="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant space-y-1.5 text-xs">
          <div class="flex justify-between text-on-surface-variant">
            <span id="ib-line-boat-label">Vessel Charter</span>
            <span id="ib-line-boat-val" class="font-mono tabular-nums font-semibold text-on-surface">$0.00</span>
          </div>
          <div id="ib-line-capt-row" class="flex justify-between text-on-surface-variant">
            <span id="ib-line-capt-label">Licensed Captain</span>
            <span id="ib-line-capt-val" class="font-mono tabular-nums font-semibold text-on-surface">$0.00</span>
          </div>
          <div id="ib-line-addons-row" class="flex justify-between text-on-surface-variant hidden">
            <span>Optional Add-ons</span>
            <span id="ib-line-addons-val" class="font-mono tabular-nums font-semibold text-on-surface">$0.00</span>
          </div>
          <div class="flex justify-between text-on-surface-variant">
            <span>7% FL Sales Tax</span>
            <span id="ib-line-tax-val" class="font-mono tabular-nums font-semibold text-on-surface">$0.00</span>
          </div>
          <div class="flex justify-between pt-1.5 border-t border-outline-variant font-bold text-on-surface text-sm">
            <span>Total Charter Price</span>
            <span id="ib-line-total-val" class="font-mono tabular-nums">$0.00</span>
          </div>
          <div class="mt-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
            <div>
              <span class="font-extrabold text-emerald-900 text-xs block">50% Deposit Due Today</span>
              <span id="ib-line-balance-sub" class="text-[10.5px] text-emerald-800 block">Remaining 50% due on charter day</span>
            </div>
            <span id="ib-line-deposit-val" class="font-mono tabular-nums font-black text-lg text-emerald-800">$0.00</span>
          </div>
        </div>

        <!-- Inline Error Alert -->
        <div id="ib-error-box" class="hidden p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold flex items-start gap-2">
          <span class="material-symbols-outlined text-[16px] text-red-600 shrink-0">error</span>
          <span id="ib-error-text"></span>
        </div>

        <button type="submit" id="ib-submit-btn" class="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:opacity-90 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer">
          <span class="material-symbols-outlined text-[18px]">lock</span>
          <span id="ib-submit-label">Pay 50% Deposit &amp; Confirm Booking</span>
        </button>
        <p class="text-[10.5px] text-center text-on-surface-variant">Secure Stripe checkout &bull; Slot held for 15 minutes during payment &bull; Instant receipt</p>
      </form>
    </div>
  `;

  // Show modal
  container.classList.remove('hidden');
  setTimeout(() => {
    container.classList.remove('opacity-0');
    container.firstElementChild?.classList.remove('scale-95');
  }, 10);

  function closeModal() {
    container.classList.add('opacity-0');
    container.firstElementChild?.classList.add('scale-95');
    setTimeout(() => container.classList.add('hidden'), 280);
  }

  container.querySelector('#ib-modal-close-btn').onclick = closeModal;
  container.onclick = (e) => {
    if (e.target === container) closeModal();
  };

  const dateInput = container.querySelector('#ib-date-input');
  const durSelect = container.querySelector('#ib-duration-select');
  const timeSelect = container.querySelector('#ib-time-select');
  const statusPill = container.querySelector('#ib-live-status-pill');
  const noSlotsBanner = container.querySelector('#ib-no-slots-banner');
  const noSlotsText = container.querySelector('#ib-no-slots-text');
  const shortNoticeWaBtn = container.querySelector('#ib-short-notice-wa-btn');
  const errorBox = container.querySelector('#ib-error-box');
  const errorText = container.querySelector('#ib-error-text');
  const submitBtn = container.querySelector('#ib-submit-btn');
  const submitLabel = container.querySelector('#ib-submit-label');
  const addonsListEl = container.querySelector('#ib-addons-list');

  let liveSnapshot = null;
  let desiredPreselectedTime = preselectedStartTime;

  function showError(msg) {
    if (!msg) {
      errorBox.classList.add('hidden');
      errorText.textContent = '';
    } else {
      errorText.textContent = msg;
      errorBox.classList.remove('hidden');
    }
  }

  function getSelectedAddons() {
    const picked = [];
    container.querySelectorAll('.ib-addon-cb:checked').forEach(cb => {
      const id = cb.dataset.id;
      const name = cb.dataset.name;
      const priceVal = parseFloat(cb.dataset.price) || 0;
      const qtyEl = container.querySelector(`.ib-addon-qty[data-id="${id}"]`);
      const qty = Math.max(1, parseInt(qtyEl?.value, 10) || 1);
      if (id && priceVal > 0) {
        picked.push({ id, name, price_value: priceVal, qty });
      }
    });
    return picked;
  }

  function refreshPricingUI() {
    const dateVal = dateInput.value;
    const durVal = parseInt(durSelect.value, 10) || 4;
    const startVal = timeSelect.value || desiredPreselectedTime || '';
    const selectedAddons = getSelectedAddons();
    const p = calculateClientInstantPricing(boat, dateVal, durVal, selectedAddons, startVal);

    const nyeBanner = container.querySelector('#ib-nye-banner');
    const nyeBannerText = container.querySelector('#ib-nye-banner-text');
    if (nyeBanner && nyeBannerText) {
      if (p.isNyeFireworks) {
        nyeBanner.classList.remove('hidden');
        nyeBannerText.textContent = '🎆 New Year’s Eve Fireworks Charter (Dec 31 • 6:00 PM+): 5× holiday fireworks pricing is applied below.';
      } else if (isDec31Date(dateVal)) {
        nyeBanner.classList.remove('hidden');
        nyeBannerText.textContent = '🎆 Note: Daytime Dec 31 departures before 6:00 PM use regular rates. Departures from 6:00 PM onward for the fireworks show are 5× the regular price.';
      } else {
        nyeBanner.classList.add('hidden');
      }
    }

    container.querySelector('#ib-line-boat-label').textContent = p.isNyeFireworks
      ? `Vessel Charter (${p.durationHours} hrs • NYE 5× Fireworks Rate)`
      : `Vessel Charter (${p.durationHours} hrs • ${p.dayName})`;
    container.querySelector('#ib-line-boat-val').textContent = formatMoney(p.baseBoatPrice);

    const captRow = container.querySelector('#ib-line-capt-row');
    if (p.captainHourlyRate > 0) {
      captRow.classList.remove('hidden');
      container.querySelector('#ib-line-capt-label').textContent = `Licensed Captain (${p.durationHours} hrs × ${formatPrice(p.captainHourlyRate)}/hr)`;
      container.querySelector('#ib-line-capt-val').textContent = formatMoney(p.captainPrice);
    } else {
      captRow.classList.add('hidden');
    }

    const addonsRow = container.querySelector('#ib-line-addons-row');
    if (p.addonsTotal > 0) {
      addonsRow.classList.remove('hidden');
      container.querySelector('#ib-line-addons-val').textContent = formatMoney(p.addonsTotal);
    } else {
      addonsRow.classList.add('hidden');
    }

    container.querySelector('#ib-line-tax-val').textContent = formatMoney(p.salesTax);
    container.querySelector('#ib-line-total-val').textContent = formatMoney(p.totalPrice);
    container.querySelector('#ib-line-deposit-val').textContent = formatMoney(p.depositAmount);
    container.querySelector('#ib-line-balance-sub').textContent = `Remaining ${formatMoney(p.remainingBalance)} due on charter day`;
    submitLabel.textContent = `Pay 50% Deposit & Confirm (${formatMoney(p.depositAmount)})`;
  }

  function refreshTimeSlotsUI() {
    showError('');
    const dateVal = dateInput.value;
    const durVal = parseInt(durSelect.value, 10) || 4;

    if (!liveSnapshot) {
      timeSelect.innerHTML = '<option value="">Checking live calendar...</option>';
      submitBtn.disabled = true;
      return;
    }

    if (!liveSnapshot.instantBookable) {
      timeSelect.innerHTML = '<option value="">Live calendar requires concierge check</option>';
      noSlotsBanner.classList.remove('hidden');
      noSlotsText.textContent = 'Live calendar sync is temporarily unreachable for this yacht. Message us on WhatsApp and we will confirm your slot right away!';
      submitBtn.disabled = true;
      submitBtn.classList.add('opacity-50');
      return;
    }

    const { openSlots, hasShortNoticeFiltered, isAllDayBlocked } = computeAvailableStartTimes({
      snapshot: liveSnapshot,
      dateStr: dateVal,
      durationHours: durVal
    });

    if (openSlots.length === 0) {
      timeSelect.innerHTML = '<option value="">No instant online slots available on this date</option>';
      noSlotsBanner.classList.remove('hidden');
      if (isAllDayBlocked) {
        noSlotsText.textContent = `${boat.name} is booked for the full day on ${dateVal}. Please select another date above or ask our concierge for similar yachts!`;
      } else if (hasShortNoticeFiltered && dateVal === miamiToday) {
        noSlotsText.textContent = `Online bookings require at least ${MIN_ADVANCE_NOTICE_HOURS} hours advance notice for same-day departures. Tap below to message our concierge for immediate same-day availability!`;
      } else {
        noSlotsText.textContent = `No ${durVal}-hour windows are open on ${dateVal} (including our 30-minute turnaround buffer). Try a shorter duration, another date, or message our concierge.`;
      }
      statusPill.textContent = '0 slots open';
      statusPill.className = 'text-[10.5px] font-semibold text-amber-700';
      submitBtn.disabled = true;
      submitBtn.classList.add('opacity-50');
      return;
    }

    noSlotsBanner.classList.add('hidden');
    submitBtn.disabled = false;
    submitBtn.classList.remove('opacity-50');
    statusPill.textContent = `✓ ${openSlots.length} departure times open`;
    statusPill.className = 'text-[10.5px] font-semibold text-emerald-700';

    const previousChoice = desiredPreselectedTime || timeSelect.value;
    desiredPreselectedTime = null;

    // Default to 10:00 AM or 11:00 AM or first available slot
    const preferredMatch =
      openSlots.find(s => s.startTime === previousChoice) ||
      openSlots.find(s => s.startTime === '11:00 AM') ||
      openSlots.find(s => s.startTime === '10:00 AM') ||
      openSlots[0];

    timeSelect.innerHTML = openSlots
      .map(s => {
        const isNyeSlot = isNyeFireworksTime(dateVal, s.startMins);
        const slotTag = isNyeSlot ? ' • 🎆 5× NYE Fireworks Rate' : '';
        return `<option value="${escapeHtml(s.startTime)}" ${s.startTime === preferredMatch.startTime ? 'selected' : ''}>${escapeHtml(s.rangeLabel)} (${durVal} hrs${slotTag})</option>`;
      })
      .join('');

    refreshPricingUI();
  }

  shortNoticeWaBtn.onclick = () => {
    contactOnWhatsApp(
      boat.name,
      `Hi YRSF! I'd like to check availability for the ${boat.name} on ${dateInput.value} (${durSelect.value} hours). Can you help confirm an open departure time?`
    );
  };

  dateInput.addEventListener('change', () => {
    refreshTimeSlotsUI();
    refreshPricingUI();
  });
  durSelect.addEventListener('change', () => {
    refreshTimeSlotsUI();
    refreshPricingUI();
  });
  timeSelect.addEventListener('change', () => {
    refreshPricingUI();
  });

  refreshPricingUI();

  // Load live availability & add-ons concurrently
  const [snap, addons] = await Promise.all([
    fetchBoatInstantAvailability(boat),
    fetchPricedAddons()
  ]);
  liveSnapshot = snap;
  refreshTimeSlotsUI();

  if (addons.length === 0) {
    container.querySelector('#ib-addons-details')?.classList.add('hidden');
  } else {
    addonsListEl.innerHTML = addons.map(a => {
      const price = roundCent(parseFloat(a.price_value) || 0);
      return `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-outline-variant/40 last:border-0">
          <label class="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
            <input type="checkbox" class="ib-addon-cb rounded border-outline-variant text-secondary" data-id="${escapeHtml(a.id)}" data-name="${escapeHtml(a.name)}" data-price="${price}" />
            <span class="font-semibold text-on-surface truncate">${escapeHtml(a.name)}</span>
            <span class="text-secondary font-mono font-bold shrink-0">+${formatMoney(price)}</span>
          </label>
          <input type="number" min="1" max="10" value="1" data-id="${escapeHtml(a.id)}" class="ib-addon-qty w-14 px-2 py-1 border border-outline-variant rounded-lg text-center font-bold text-xs bg-surface-container-low" title="Quantity" />
        </div>
      `;
    }).join('');

    addonsListEl.querySelectorAll('.ib-addon-cb, .ib-addon-qty').forEach(el => {
      el.addEventListener('change', refreshPricingUI);
      el.addEventListener('input', refreshPricingUI);
    });
  }

  // Handle checkout submission
  const form = container.querySelector('#instant-book-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    showError('');

    const startTimeVal = timeSelect.value;
    if (!startTimeVal) {
      showError('Please select an available departure time.');
      return;
    }

    const payload = {
      action: 'instant_book',
      boat_id: boat.id,
      booking_date: dateInput.value,
      start_time: startTimeVal,
      duration_hours: parseInt(durSelect.value, 10) || 4,
      guest_count: parseInt(container.querySelector('#ib-cust-guests').value, 10) || 1,
      customer_name: container.querySelector('#ib-cust-name').value.trim(),
      customer_email: container.querySelector('#ib-cust-email').value.trim(),
      customer_phone: container.querySelector('#ib-cust-phone').value.trim(),
      special_notes: container.querySelector('#ib-special-notes').value.trim(),
      customer_addons: getSelectedAddons().map(a => ({ id: a.id, qty: a.qty }))
    };

    submitBtn.disabled = true;
    const prevHtml = submitBtn.innerHTML;
    submitBtn.innerHTML = `<span class="material-symbols-outlined text-[18px] animate-spin">progress_activity</span><span>Verifying Live Calendar &amp; Securing Slot...</span>`;

    try {
      const res = await fetch('/api/create-hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        if (res.status === 409 || data.code === 'SLOT_CONFLICT') {
          liveSnapshot = await fetchBoatInstantAvailability(boat, { forceRefresh: true });
          refreshTimeSlotsUI();
        }
        throw new Error(data.error || 'Could not initiate online booking checkout.');
      }

      window.location.href = data.url;
    } catch (err) {
      showError(err.message || 'Unable to start checkout. Please try again.');
      submitBtn.disabled = false;
      submitBtn.innerHTML = prevHtml;
    }
  };
}

/**
 * Checks URL query params after Stripe redirect (`?payment_success=true&session_id=...`),
 * confirms/finalizes the instant booking idempotently, and displays the confirmation & receipt modal.
 */
export async function checkAndShowInstantPaymentConfirmation() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('payment_success') !== 'true') return;
  const sessionId = params.get('session_id') || '';

  const container = ensureModalContainer();
  container.innerHTML = `
    <div class="bg-surface-container-lowest border border-outline-variant rounded-2xl max-w-md w-full p-6 shadow-2xl text-center space-y-4">
      <div class="w-16 h-16 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto">
        <span class="material-symbols-outlined text-[36px]">check_circle</span>
      </div>
      <h2 class="font-headline font-bold text-2xl text-on-surface" id="ib-conf-title">Confirming Your Charter...</h2>
      <p class="text-sm text-on-surface-variant" id="ib-conf-sub">Securing your reservation and generating your official charter receipt...</p>
      <div id="ib-conf-details" class="hidden text-left p-4 rounded-xl bg-surface-container-low border border-outline-variant text-xs space-y-1.5"></div>
      <div id="ib-conf-actions" class="space-y-2.5 pt-2">
        <button type="button" id="ib-conf-close" class="w-full py-3 rounded-xl bg-secondary text-on-secondary font-bold text-sm hover:opacity-90 transition-all">Done</button>
      </div>
    </div>
  `;

  container.classList.remove('hidden');
  setTimeout(() => container.classList.remove('opacity-0'), 10);

  const cleanUrl = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('payment_success');
    url.searchParams.delete('session_id');
    window.history.replaceState({}, document.title, url.pathname + (url.search ? url.search : ''));
  };

  container.querySelector('#ib-conf-close').onclick = () => {
    container.classList.add('opacity-0');
    setTimeout(() => container.classList.add('hidden'), 250);
    cleanUrl();
  };

  if (!sessionId) {
    container.querySelector('#ib-conf-title').textContent = 'Deposit Received!';
    container.querySelector('#ib-conf-sub').textContent = 'Your 50% charter deposit was processed successfully. Our team will reach out shortly with boarding instructions.';
    return;
  }

  try {
    const res = await fetch(`/api/create-hold?action=confirm_session&session_id=${encodeURIComponent(sessionId)}`, {
      cache: 'no-store'
    });
    const data = await res.json();
    if (res.ok && data.booking) {
      const b = data.booking;

      // Browser-origin email confirmation fallback (FormSubmit accepts real browser IPs reliably)
      try {
        const sentKey = `yrsf_conf_email_${b.id}`;
        if (!data.notifications?.adminEmail?.sent && !localStorage.getItem(sentKey)) {
          localStorage.setItem(sentKey, '1');
          const receiptUrl = `${window.location.origin}/api/receipt?id=${encodeURIComponent(b.id)}`;
          const emailPayload = {
            _subject: `🛥️ YRSF Charter Confirmed: ${b.boat_name || 'Luxury Yacht'} — ${b.booking_date || ''} @ ${b.start_time || ''}`,
            _template: 'table',
            _captcha: 'false',
            Confirmation_Status: 'Confirmed — Online Instant Booking (50% Deposit Paid)',
            Yacht: b.boat_name || 'Luxury Yacht',
            Charter_Date: b.booking_date || '',
            Departure_Time: `${b.start_time || ''} (${b.duration_hours || 4} Hours)`,
            Guests: String(b.guest_count || 1),
            Departure_Marina: b.boat_location || '201 NW South River Dr, Miami, FL 33128',
            Guest_Name: b.customer_name || 'Guest',
            Guest_Phone: b.customer_phone || 'N/A',
            Guest_Email: b.customer_email || 'N/A',
            Deposit_Paid: formatMoney(b.deposit_amount || 0),
            Remaining_Dock_Balance: formatMoney(b.remaining_balance || 0),
            Official_Receipt: receiptUrl
          };
          if (b.customer_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.customer_email)) {
            emailPayload._cc = b.customer_email;
          }
          fetch('https://formsubmit.co/ajax/georgeaguilera001%40gmail.com', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(emailPayload)
          }).catch(() => {});
        }
      } catch (_) {}

      container.querySelector('#ib-conf-title').textContent = 'Charter Confirmed!';
      container.querySelector('#ib-conf-sub').textContent = 'Your 50% deposit is paid and your yacht reservation is locked in.';

      const detailsEl = container.querySelector('#ib-conf-details');
      detailsEl.classList.remove('hidden');
      detailsEl.innerHTML = `
        <p><strong class="text-on-surface">Yacht:</strong> ${escapeHtml(b.boat_name || 'Luxury Yacht')}</p>
        <p><strong class="text-on-surface">Date &amp; Time:</strong> ${escapeHtml(b.booking_date || '')} @ ${escapeHtml(b.start_time || '')} (${escapeHtml(String(b.duration_hours || 4))} hrs)</p>
        <p><strong class="text-on-surface">Guests:</strong> ${escapeHtml(String(b.guest_count || 1))}</p>
        ${b.boat_location ? `<p><strong class="text-on-surface">Departure Marina:</strong> ${escapeHtml(b.boat_location)}</p>` : ''}
        <p class="pt-1.5 border-t border-outline-variant"><strong class="text-emerald-800">Deposit Paid:</strong> ${formatMoney(b.deposit_amount || 0)} &bull; <strong class="text-on-surface">Dock Balance:</strong> ${formatMoney(b.remaining_balance || 0)}</p>
      `;

      const actionsEl = container.querySelector('#ib-conf-actions');
      actionsEl.innerHTML = `
        <a href="/api/receipt?id=${encodeURIComponent(b.id)}" target="_blank" rel="noopener" class="w-full py-3 rounded-xl bg-emerald-600 hover:opacity-90 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-sm">
          <span class="material-symbols-outlined text-[18px]">receipt_long</span>
          View / Print Official Receipt
        </a>
        <button type="button" id="ib-conf-wa" class="w-full py-2.5 rounded-xl bg-green-50 hover:bg-green-100 text-green-800 border border-green-200 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors">
          <span class="material-symbols-outlined text-[16px]">chat</span>
          Message Concierge on WhatsApp
        </button>
        <button type="button" id="ib-conf-done" class="w-full py-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface font-bold text-xs transition-colors">
          Close Window
        </button>
      `;

      actionsEl.querySelector('#ib-conf-wa').onclick = () => {
        contactOnWhatsApp(
          b.boat_name,
          `Hi YRSF! I just booked the ${b.boat_name} online for ${b.booking_date} @ ${b.start_time} (${b.duration_hours} hrs, ${b.guest_count} guests) under ${b.customer_name}. Looking forward to our charter!`
        );
      };
      actionsEl.querySelector('#ib-conf-done').onclick = () => {
        container.classList.add('opacity-0');
        setTimeout(() => container.classList.add('hidden'), 250);
        cleanUrl();
      };
    } else {
      container.querySelector('#ib-conf-title').textContent = 'Deposit Received!';
      container.querySelector('#ib-conf-sub').textContent = 'Thank you! Your Stripe payment succeeded and your charter reservation is being finalized.';
    }
  } catch (_) {
    container.querySelector('#ib-conf-title').textContent = 'Deposit Received!';
    container.querySelector('#ib-conf-sub').textContent = 'Thank you! Your Stripe payment succeeded and our team has been notified.';
  }
}
