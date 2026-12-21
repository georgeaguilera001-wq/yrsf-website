/**
 * YRSF — Multi-Boat & Multi-Hour Customer Quote PDF Builder
 * ==========================================================
 * Allows the admin to:
 *  1. Select 1 or more yachts in a single customer proposal.
 *  2. Automatically load ALL available duration/hour pricing options for each boat
 *     (e.g. 2, 3, 4, 6, 8 hours) so the customer can compare durations and choose.
 *  3. Keep every boat's pricing table 100% separate when 2+ boats are included
 *     (never summing multiple boats into a single combined grand total).
 *  4. Generate a pixel-perfect, mathematically centered native vector Letter PDF via jsPDF
 *     (completely immune to Windows DPI scaling, scroll offsets, or html2canvas shifts),
 *     plus live preview, Print-to-PDF, and WhatsApp summary copy.
 */

import { escapeHtml } from '../utils/dom.js';
import {
  fetchAdminImageDataUrl,
  listAdminSavedQuotes,
  saveAdminQuoteRecord,
  updateAdminSavedQuoteStatus,
  deleteAdminSavedQuote
} from '../services/admin-ai-cloud.js?v=20261216v1330';

export const FL_SALES_TAX_RATE = 0.07;
export const DEFAULT_DEPOSIT_RATE = 0.50;

const DAY_KEYS = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];
const DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function formatMoney(val, showCents = false) {
  const num = roundMoney(val);
  const hasCents = Math.abs(num - Math.round(num)) >= 0.005;
  const digits = showCents || hasCents ? 2 : 0;
  return '$' + num.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

/**
 * Sanitizes text for jsPDF built-in Helvetica (WinAnsi / Latin-1) so dashes,
 * bullets, smart quotes, and accented names never render garbled glyphs.
 */
export function sanitizePdfText(raw) {
  return String(raw ?? '')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    // Strip non-Latin-1 emojis/symbols unsupported by standard Helvetica
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const NYE_QUOTE_MULTIPLIER = 5;

function parseQuoteStartTimeMins(timeStr = '') {
  if (!timeStr) return null;
  const clean = String(timeStr).trim();
  const m12 = clean.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const mins = parseInt(m12[2] || '0', 10);
    const mer = m12[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return h * 60 + mins;
  }
  const m24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    const h = parseInt(m24[1], 10);
    const mins = parseInt(m24[2], 10);
    if (h >= 0 && h < 24 && mins >= 0 && mins < 60) return h * 60 + mins;
  }
  return null;
}

export function isQuoteNyeFireworks(charterDate = '', rateTier = 'auto', startTime = '') {
  if (rateTier === 'nye_fireworks') return true;
  if (rateTier === 'auto' && /^\d{4}-12-31$/.test(String(charterDate || '').trim())) {
    const mins = parseQuoteStartTimeMins(startTime);
    if (mins !== null && mins >= 18 * 60) return true;
  }
  return false;
}

export function resolveDayKeyFromConfig(charterDate = '', rateTier = 'auto', startTime = '') {
  if (rateTier === 'nye_fireworks') {
    const effectiveDate = (charterDate && /^\d{4}-\d{2}-\d{2}$/.test(charterDate))
      ? charterDate
      : `${new Date().getFullYear()}-12-31`;
    const [y, m, d] = effectiveDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    const dow = !isNaN(dt.getTime()) ? dt.getDay() : 4;
    return {
      dayKey: DAY_KEYS[dow] || 'price_thu',
      label: 'NYE Fireworks Show Rates (Dec 31 • 6:00 PM+ • 5x)'
    };
  }

  if (rateTier && rateTier !== 'auto' && rateTier !== 'both') {
    if (rateTier === 'weekday') return { dayKey: 'price_wed', label: 'Weekday (Mon-Thu) Rates' };
    if (rateTier === 'friday') return { dayKey: 'price_fri', label: 'Friday Rates' };
    if (rateTier === 'saturday') return { dayKey: 'price_sat', label: 'Saturday Rates' };
    if (rateTier === 'sunday') return { dayKey: 'price_sun', label: 'Sunday Rates' };
    if (rateTier === 'weekend') return { dayKey: 'price_sat', label: 'Weekend Rates' };
  }

  if (charterDate && /^\d{4}-\d{2}-\d{2}$/.test(charterDate)) {
    const [y, m, d] = charterDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!isNaN(dt.getTime())) {
      const dow = dt.getDay();
      const autoNye = isQuoteNyeFireworks(charterDate, rateTier, startTime);
      return {
        dayKey: DAY_KEYS[dow] || 'price',
        label: autoNye
          ? `NYE Fireworks Show 5x Rates (${formatDisplayDate(charterDate)} • 6:00 PM+)`
          : `${DAY_LABELS[dow]} Rates (${formatDisplayDate(charterDate)})`
      };
    }
  }

  return { dayKey: 'price', label: 'Standard Charter Rates' };
}

export function formatDisplayDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function getTierBaseBoatPrice(tierRow, dayKey) {
  if (!tierRow) return 0;
  const specific = dayKey && tierRow[dayKey] ? parseFloat(tierRow[dayKey]) : 0;
  if (specific > 0) return specific;

  const base = tierRow.price ? parseFloat(tierRow.price) : 0;
  if (base > 0) return base;

  for (const k of ['price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat', 'price_sun']) {
    const v = parseFloat(tierRow[k]) || 0;
    if (v > 0) return v;
  }
  return 0;
}

export function getBoatPrimaryPhotoUrl(boat) {
  if (!boat) return '';
  if (boat.primary_image_url) return boat.primary_image_url;
  const imgs = Array.isArray(boat.boat_images) ? [...boat.boat_images] : [];
  if (imgs.length === 0) return '';
  imgs.sort((a, b) => {
    if (Boolean(b.is_primary) !== Boolean(a.is_primary)) return b.is_primary ? 1 : -1;
    return (a.sort_order || 0) - (b.sort_order || 0);
  });
  const chosen = imgs[0];
  if (!chosen || !chosen.url) return '';
  if (String(chosen.url).startsWith('data:image/') && chosen.id) {
    return `/api/boat-image?id=${encodeURIComponent(chosen.id)}`;
  }
  return chosen.url;
}

export function extractBoatDurationOptions(boat, {
  charterDate = '',
  rateTier = 'auto',
  startTime = '',
  includeTax = true
} = {}) {
  if (!boat) return [];
  const captainRate = parseFloat(boat.captain_hourly_rate) || 0;
  const boatHourlyRate = parseFloat(boat.boat_hourly_rate || boat.hourly_rate || boat.price_per_hour) || 0;
  const minDur = Math.max(2, parseInt(boat.minimum_charter_duration, 10) || 4);
  const { dayKey } = resolveDayKeyFromConfig(charterDate, rateTier, startTime);
  const mult = isQuoteNyeFireworks(charterDate, rateTier, startTime) ? NYE_QUOTE_MULTIPLIER : 1;

  const rowsByHours = new Map();

  // 1. Primary source: boat_prices table rows
  if (Array.isArray(boat.boat_prices) && boat.boat_prices.length > 0) {
    const sortedPrices = [...boat.boat_prices].sort(
      (a, b) => (Number(a.duration_hours) || 0) - (Number(b.duration_hours) || 0)
    );
    for (const p of sortedPrices) {
      const hrs = Number(p.duration_hours);
      if (!hrs || hrs <= 0) continue;

      const baseBoat = getTierBaseBoatPrice(p, dayKey);
      const weekdayBase = getTierBaseBoatPrice(p, 'price_wed') || baseBoat;
      const weekendBase = getTierBaseBoatPrice(p, 'price_sat') || baseBoat;
      if (baseBoat <= 0 && weekdayBase <= 0 && weekendBase <= 0) continue;

      const captFee = roundMoney(captainRate * hrs);
      const charterSubtotal = roundMoney(((baseBoat || weekdayBase || weekendBase) + captFee) * mult);
      const weekdaySubtotal = roundMoney((weekdayBase + captFee) * mult);
      const weekendSubtotal = roundMoney((weekendBase + captFee) * mult);

      rowsByHours.set(hrs, buildDurationRowObject({
        durationHours: hrs,
        durationLabel: p.duration_label || `${hrs} Hours`,
        vesselPrice: roundMoney(charterSubtotal - captFee),
        captainRate,
        captainFee: captFee,
        charterSubtotal,
        weekdaySubtotal,
        weekendSubtotal,
        isPopular: Boolean(p.is_popular),
        includeTax
      }));
    }
  }

  // 2. Fallback: legacy direct columns (price_2hr..price_8hr)
  if (rowsByHours.size === 0) {
    const legacyCols = [
      [2, boat.price_2hr],
      [3, boat.price_3hr],
      [4, boat.price_4hr || boat.price_half_day || boat.half_day_price],
      [6, boat.price_6hr],
      [8, boat.price_8hr || boat.price_full_day || boat.full_day_price]
    ];
    for (const [hrs, val] of legacyCols) {
      const baseBoat = parseFloat(val) || 0;
      if (baseBoat > 0) {
        const captFee = roundMoney(captainRate * hrs);
        const subtotal = roundMoney((baseBoat + captFee) * mult);
        rowsByHours.set(hrs, buildDurationRowObject({
          durationHours: hrs,
          durationLabel: `${hrs} Hours`,
          vesselPrice: roundMoney(subtotal - captFee),
          captainRate,
          captainFee: captFee,
          charterSubtotal: subtotal,
          weekdaySubtotal: subtotal,
          weekendSubtotal: subtotal,
          isPopular: hrs === 4,
          includeTax
        }));
      }
    }
  }

  // 3. Fallback: boat_hourly_rate across standard charter durations
  if (rowsByHours.size === 0 && (boatHourlyRate > 0 || parseFloat(boat.price) > 0)) {
    const defaultDurs = [2, 3, 4, 6, 8].filter(h => h >= minDur);
    const dursToUse = defaultDurs.length > 0 ? defaultDurs : [4, 6, 8];
    for (const hrs of dursToUse) {
      const baseBoat = boatHourlyRate > 0
        ? roundMoney(boatHourlyRate * hrs)
        : roundMoney(parseFloat(boat.price) || 0);
      if (baseBoat <= 0) continue;
      const captFee = roundMoney(captainRate * hrs);
      const subtotal = roundMoney((baseBoat + captFee) * mult);
      rowsByHours.set(hrs, buildDurationRowObject({
        durationHours: hrs,
        durationLabel: `${hrs} Hours`,
        vesselPrice: roundMoney(subtotal - captFee),
        captainRate,
        captainFee: captFee,
        charterSubtotal: subtotal,
        weekdaySubtotal: subtotal,
        weekendSubtotal: subtotal,
        isPopular: hrs === 4,
        includeTax
      }));
    }
  }

  return Array.from(rowsByHours.values()).sort((a, b) => a.durationHours - b.durationHours);
}

export function buildDurationRowObject({
  durationHours,
  durationLabel,
  vesselPrice = 0,
  captainRate = 0,
  captainFee = 0,
  charterSubtotal,
  weekdaySubtotal,
  weekendSubtotal,
  isPopular = false,
  enabled = true,
  includeTax = true
}) {
  const hrs = Number(durationHours) || 4;
  const sub = roundMoney(charterSubtotal);
  const wkSub = roundMoney(weekdaySubtotal !== undefined ? weekdaySubtotal : sub);
  const weSub = roundMoney(weekendSubtotal !== undefined ? weekendSubtotal : sub);

  const taxAmount = roundMoney(sub * FL_SALES_TAX_RATE);
  const totalWithTax = roundMoney(sub + taxAmount);

  const wkTax = roundMoney(wkSub * FL_SALES_TAX_RATE);
  const wkTotal = roundMoney(wkSub + wkTax);

  const weTax = roundMoney(weSub * FL_SALES_TAX_RATE);
  const weTotal = roundMoney(weSub + weTax);

  const effectiveClientTotal = includeTax ? totalWithTax : sub;
  const depositAmount = roundMoney(effectiveClientTotal * DEFAULT_DEPOSIT_RATE);

  return {
    durationHours: hrs,
    label: durationLabel || `${hrs} Hours`,
    vesselPrice: roundMoney(vesselPrice),
    captainRate: roundMoney(captainRate),
    captainFee: roundMoney(captainFee),
    charterSubtotal: sub,
    taxAmount,
    totalWithTax,
    effectiveClientTotal,
    depositAmount,
    weekdaySubtotal: wkSub,
    weekdayTotalWithTax: wkTotal,
    weekdayEffectiveTotal: includeTax ? wkTotal : wkSub,
    weekdayDeposit: roundMoney((includeTax ? wkTotal : wkSub) * DEFAULT_DEPOSIT_RATE),
    weekendSubtotal: weSub,
    weekendTotalWithTax: weTotal,
    weekendEffectiveTotal: includeTax ? weTotal : weSub,
    weekendDeposit: roundMoney((includeTax ? weTotal : weSub) * DEFAULT_DEPOSIT_RATE),
    isPopular: Boolean(isPopular),
    enabled: Boolean(enabled)
  };
}

export function recomputeDurationRowFromSubtotal(row, newSubtotal, includeTax = true) {
  const sub = Math.max(0, roundMoney(newSubtotal));
  const captFee = Math.min(sub, roundMoney((row.captainRate || 0) * (row.durationHours || 4)));
  const vesselPrice = Math.max(0, roundMoney(sub - captFee));
  return buildDurationRowObject({
    durationHours: row.durationHours,
    durationLabel: row.label,
    vesselPrice,
    captainRate: row.captainRate || 0,
    captainFee: captFee,
    charterSubtotal: sub,
    weekdaySubtotal: sub,
    weekendSubtotal: sub,
    isPopular: row.isPopular,
    enabled: row.enabled,
    includeTax
  });
}

function getBoatIncludedList(boat) {
  if (Array.isArray(boat?.boat_amenities) && boat.boat_amenities.length > 0) {
    return boat.boat_amenities
      .map(a => String(a?.name || '').trim())
      .filter(Boolean)
      .slice(0, 6);
  }
  return [
    'USCG Licensed Captain & Fuel (Slow Cruise)',
    'Cooler, Ice & Bottled Water',
    'Bluetooth Marine Sound System',
    'Floating Water Mat'
  ];
}

/**
 * Generates pure, centered HTML for the on-screen Preview & Print-to-PDF view.
 * Every selected boat is rendered as its own independent option card with its own
 * centered, equal-column duration pricing table.
 */
export function buildQuoteProposalHtml(state) {
  const {
    customerName = 'Valued Guest',
    customerPhone = '',
    customerEmail = '',
    charterDate = '',
    startTime = '',
    guestCount = '',
    rateTier = 'auto',
    customNote = '',
    includeTax = true,
    showDeposit = true,
    showPhotos = true,
    quoteValidityText = 'Quote valid for 48 hours, subject to yacht availability at time of deposit.',
    selectedBoats = []
  } = state || {};

  const activeBoats = (selectedBoats || []).filter(
    item => item && item.boat && Array.isArray(item.durations) && item.durations.some(d => d.enabled)
  );

  const isMultiBoat = activeBoats.length > 1;
  const issuedDateStr = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const { label: rateTierLabel } = resolveDayKeyFromConfig(charterDate, rateTier);
  const formattedCharterDate = charterDate ? formatDisplayDate(charterDate) : 'Flexible Date';
  const compareWeekdayWeekend = rateTier === 'both';

  const contactParts = [customerPhone, customerEmail].map(s => String(s || '').trim()).filter(Boolean);
  const contactDisplay = contactParts.join(' • ');

  const headerTitle = isMultiBoat
    ? `PRIVATE YACHT CHARTER OPTIONS (${activeBoats.length} YACHTS)`
    : 'PRIVATE YACHT CHARTER QUOTE';

  const introText = isMultiBoat
    ? `Below are ${activeBoats.length} hand-selected private yacht options for your charter. Each yacht shows its own separate pricing across all available hour durations — simply choose the yacht and duration that best fits your group.`
    : 'Below are the available charter hour durations and pricing options for your private yacht experience. Simply choose your preferred duration to reserve your departure.';

  const yachtCardsHtml = activeBoats.length === 0
    ? `
      <div style="padding: 36px 24px; text-align: center; border: 1.5px dashed #cbd5e1; border-radius: 14px; color: #64748b; font-size: 13px;">
        Select one or more yachts on the left to preview their hourly pricing options here.
      </div>
    `
    : activeBoats.map((entry, idx) => {
        const boat = entry.boat;
        const enabledDurations = entry.durations.filter(d => d.enabled);
        const photoUrl = showPhotos ? (entry.inlinedPhotoUrl || getBoatPrimaryPhotoUrl(boat)) : '';
        const boatTitle = boat.name || 'Luxury Charter Yacht';
        const lengthBadge = boat.length_ft ? `${boat.length_ft} FT` : '';
        const capBadge = boat.capacity ? `Up to ${boat.capacity} Guests` : '';
        const cabinsBadge = boat.cabins ? `${boat.cabins} Cabin${Number(boat.cabins) === 1 ? '' : 's'}` : '';
        const locationText = boat.location || 'Miami / South Florida Marina';
        const includedItems = getBoatIncludedList(boat);

        const specsPills = [lengthBadge, capBadge, cabinsBadge]
          .filter(Boolean)
          .map(
            s => `<span style="display:inline-block; padding:3px 9px; border-radius:999px; background:#e2e8f0; color:#0f172a; font-size:10.5px; font-weight:700; margin-right:5px;">${escapeHtml(s)}</span>`
          )
          .join('');

        let tableHeaderHtml = '';
        let tableRowsHtml = '';

        if (compareWeekdayWeekend) {
          const numCols = showDeposit ? 3 : 2;
          const numColWidth = `${Math.floor(62 / numCols)}%`;
          tableHeaderHtml = `
            <tr style="background:#0b1528; color:#ffffff;">
              <th style="width:38%; padding:10px 12px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:left; vertical-align:middle;">Charter Duration</th>
              <th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">Weekday (Mon–Thu)</th>
              <th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">Weekend (Fri–Sun)</th>
              ${showDeposit ? `<th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">50% Deposit</th>` : ''}
            </tr>
          `;
          tableRowsHtml = enabledDurations.map((d, rIdx) => {
            const zebra = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
            const depRange = d.weekdayDeposit === d.weekendDeposit
              ? formatMoney(d.weekdayDeposit, true)
              : `${formatMoney(d.weekdayDeposit)} – ${formatMoney(d.weekendDeposit)}`;
            return `
              <tr style="background:${zebra}; border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 12px; font-size:13px; font-weight:800; color:#0f172a; vertical-align:middle;">
                  ${escapeHtml(d.label)}
                  ${d.isPopular ? `<span style="margin-left:6px; padding:2px 6px; border-radius:4px; background:#e0f2fe; color:#0369a1; font-size:9.5px; font-weight:800; text-transform:uppercase;">Popular</span>` : ''}
                  <span style="display:block; font-size:10.5px; font-weight:500; color:#64748b; margin-top:2px;">Includes Vessel &amp; Licensed Captain</span>
                </td>
                <td style="padding:10px 8px; font-size:13px; font-weight:800; color:#0f172a; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">
                  ${formatMoney(d.weekdayEffectiveTotal, true)}
                  ${includeTax ? `<span style="display:block; font-size:9.5px; font-weight:500; color:#64748b;">(${formatMoney(d.weekdaySubtotal)} + tax)</span>` : ''}
                </td>
                <td style="padding:10px 8px; font-size:13px; font-weight:800; color:#0b1528; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">
                  ${formatMoney(d.weekendEffectiveTotal, true)}
                  ${includeTax ? `<span style="display:block; font-size:9.5px; font-weight:500; color:#64748b;">(${formatMoney(d.weekendSubtotal)} + tax)</span>` : ''}
                </td>
                ${showDeposit ? `<td style="padding:10px 8px; font-size:12.5px; font-weight:800; color:#0284c7; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">${depRange}</td>` : ''}
              </tr>
            `;
          }).join('');
        } else {
          const numCols = 1 + (includeTax ? 2 : 0) + (showDeposit ? 1 : 0);
          const numColWidth = `${(64 / numCols).toFixed(2)}%`;
          tableHeaderHtml = `
            <tr style="background:#0b1528; color:#ffffff;">
              <th style="width:36%; padding:10px 12px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:left; vertical-align:middle;">Charter Duration</th>
              ${includeTax ? `<th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">Charter Rate</th>` : ''}
              ${includeTax ? `<th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">7% FL Tax</th>` : ''}
              <th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">${includeTax ? 'Total Price' : 'Charter Total'}</th>
              ${showDeposit ? `<th style="width:${numColWidth}; padding:10px 8px; font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:center; vertical-align:middle; border-left:1px solid #1e293b;">50% Deposit</th>` : ''}
            </tr>
          `;
          tableRowsHtml = enabledDurations.map((d, rIdx) => {
            const zebra = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
            const subBreakdown = d.captainFee > 0
              ? `Vessel ${formatMoney(d.vesselPrice)} + Captain ${formatMoney(d.captainFee)}`
              : 'Includes Vessel & Licensed Captain';
            return `
              <tr style="background:${zebra}; border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 12px; font-size:13px; font-weight:800; color:#0f172a; vertical-align:middle;">
                  ${escapeHtml(d.label)}
                  ${d.isPopular ? `<span style="margin-left:6px; padding:2px 6px; border-radius:4px; background:#e0f2fe; color:#0369a1; font-size:9.5px; font-weight:800; text-transform:uppercase;">Popular</span>` : ''}
                  <span style="display:block; font-size:10.5px; font-weight:500; color:#64748b; margin-top:2px;">${escapeHtml(subBreakdown)}</span>
                </td>
                ${includeTax ? `<td style="padding:10px 8px; font-size:12.5px; font-weight:700; color:#334155; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">${formatMoney(d.charterSubtotal, true)}</td>` : ''}
                ${includeTax ? `<td style="padding:10px 8px; font-size:12px; font-weight:600; color:#64748b; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">${formatMoney(d.taxAmount, true)}</td>` : ''}
                <td style="padding:10px 8px; font-size:13.5px; font-weight:800; color:#0b1528; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">${formatMoney(d.effectiveClientTotal, true)}</td>
                ${showDeposit ? `<td style="padding:10px 8px; font-size:12.5px; font-weight:800; color:#0284c7; text-align:center; vertical-align:middle; border-left:1px solid #e2e8f0; font-variant-numeric:tabular-nums; white-space:nowrap;">${formatMoney(d.depositAmount, true)}</td>` : ''}
              </tr>
            `;
          }).join('');
        }

        const boatCustomNote = String(entry.note || '').trim();

        return `
          <div class="pdf-yacht-card" style="page-break-inside:avoid; break-inside:avoid; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; margin-bottom:20px; background:#ffffff;">
            <div style="display:flex; gap:16px; padding:16px; background:#f8fafc; border-bottom:1px solid #e2e8f0; align-items:center;">
              ${photoUrl ? `
                <div style="width:136px; height:94px; border-radius:10px; overflow:hidden; flex-shrink:0; background:#0b1528; border:1px solid #cbd5e1;">
                  <img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(boatTitle)}" crossorigin="anonymous" style="width:100%; height:100%; object-fit:cover; display:block;" />
                </div>
              ` : ''}
              <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px;">
                  <span style="display:inline-block; background:#0b1528; color:#38bdf8; font-size:10px; font-weight:800; padding:3px 9px; border-radius:6px; text-transform:uppercase; letter-spacing:0.8px;">
                    ${isMultiBoat ? `YACHT OPTION ${idx + 1} — SEPARATE QUOTE` : 'SELECTED YACHT'}
                  </span>
                  <span style="font-size:10.5px; font-weight:700; color:#475569;">${escapeHtml(compareWeekdayWeekend ? 'Weekday & Weekend Pricing' : rateTierLabel)}</span>
                </div>
                <h3 style="margin:2px 0 5px 0; font-size:18px; font-weight:800; color:#0f172a; line-height:1.25;">${escapeHtml(boatTitle)}</h3>
                <div style="margin-bottom:5px;">${specsPills}</div>
                <p style="margin:0; font-size:11.5px; color:#475569;">
                  <strong>Departure Marina:</strong> ${escapeHtml(locationText)}
                </p>
              </div>
            </div>

            <div style="padding:9px 16px; background:#ffffff; border-bottom:1px solid #f1f5f9; font-size:11px; color:#334155;">
              <strong style="color:#0f172a; text-transform:uppercase; font-size:10px; letter-spacing:0.5px; margin-right:6px;">Included Aboard:</strong>
              ${includedItems.map(item => escapeHtml(item)).join('  •  ')}
            </div>

            <div style="padding:14px 16px;">
              <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                <span style="font-size:11px; font-weight:800; color:#0b1528; text-transform:uppercase; letter-spacing:0.6px;">
                  Choose Your Charter Duration — ${escapeHtml(boatTitle)}
                </span>
                ${!includeTax ? `<span style="font-size:10.5px; color:#64748b; font-weight:600;">*7% FL sales tax applies at booking</span>` : ''}
              </div>
              <table style="width:100%; table-layout:fixed; border-collapse:collapse; border:1px solid #cbd5e1;">
                <thead>${tableHeaderHtml}</thead>
                <tbody>${tableRowsHtml}</tbody>
              </table>
              ${boatCustomNote ? `<p style="margin:8px 0 0 0; font-size:11.5px; color:#334155; background:#f0f9ff; border:1px solid #bae6fd; padding:7px 10px; border-radius:8px;"><strong>Note for ${escapeHtml(boatTitle)}:</strong> ${escapeHtml(boatCustomNote)}</p>` : ''}
            </div>
          </div>
        `;
      }).join('');

  return `
    <div id="yrsf-quote-pdf-document" style="width:760px; max-width:100%; margin:0 auto; background:#ffffff; color:#0f172a; padding:32px 34px; font-family:'Helvetica Neue', Arial, Helvetica, sans-serif; box-sizing:border-box; line-height:1.4;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:18px; margin-bottom:20px; border-bottom:3px solid #0b1528;">
        <div>
          <img src="/img/logo-wide.png" alt="Yacht Rentals of South Florida" style="height:42px; width:auto; object-fit:contain; margin-bottom:10px; display:block;" />
          <div style="font-size:18px; font-weight:900; color:#0b1528; letter-spacing:0.4px;">${escapeHtml(headerTitle)}</div>
          <div style="font-size:11.5px; color:#64748b; margin-top:2px;">Issued ${escapeHtml(issuedDateStr)} • Direct Private Yacht Concierge</div>
        </div>
        <div style="text-align:right; font-size:12px; color:#334155;">
          <div style="font-size:15px; font-weight:800; color:#0b1528; margin-bottom:2px;">Yacht Rentals of South Florida</div>
          <div>Miami &amp; Fort Lauderdale, FL</div>
          <div>Phone / WhatsApp: <strong>(305) 990-2192</strong></div>
          <div>Web: <strong>www.sfyachtrentals.com</strong></div>
          <div>Zelle / Inquiries: <strong>pay@sfyachtrentals.com</strong></div>
        </div>
      </div>

      <div class="pdf-avoid-break" style="display:flex; justify-content:space-between; gap:16px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:12px; padding:14px 18px; margin-bottom:16px;">
        <div style="flex:1;">
          <div style="font-size:10px; font-weight:800; color:#64748b; text-transform:uppercase; letter-spacing:0.8px; margin-bottom:3px;">Prepared Exclusively For</div>
          <div style="font-size:16px; font-weight:800; color:#0f172a;">${escapeHtml(customerName || 'Valued Guest')}</div>
          ${contactDisplay ? `<div style="font-size:12px; color:#475569; margin-top:2px;">${escapeHtml(contactDisplay)}</div>` : ''}
        </div>
        <div style="text-align:right;">
          <div style="font-size:10px; font-weight:800; color:#64748b; text-transform:uppercase; letter-spacing:0.8px; margin-bottom:3px;">Requested Charter Details</div>
          <div style="font-size:13.5px; font-weight:800; color:#0b1528;">
            ${escapeHtml(formattedCharterDate)}${startTime ? ` • ${escapeHtml(startTime)}` : ''}
          </div>
          <div style="font-size:12px; color:#475569; margin-top:2px;">
            ${guestCount ? `Group Size: Up to ${escapeHtml(String(guestCount))} Guests • ` : ''}${isMultiBoat ? `${activeBoats.length} Separate Yacht Quotes` : 'All Available Hour Options Listed Below'}
          </div>
        </div>
      </div>

      <p style="margin:0 0 14px 0; font-size:12.5px; color:#334155;">
        ${escapeHtml(introText)}
      </p>
      ${customNote ? `
        <div class="pdf-avoid-break" style="margin:0 0 16px 0; padding:11px 14px; background:#f0f9ff; border-left:4px solid #0284c7; border-radius:8px; font-size:12px; color:#0f172a;">
          <strong>Concierge Note:</strong> ${escapeHtml(customNote)}
        </div>
      ` : ''}

      ${yachtCardsHtml}

      <div class="pdf-avoid-break" style="page-break-inside:avoid; break-inside:avoid; background:#0b1528; color:#ffffff; border-radius:12px; padding:14px 18px; margin-top:8px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; margin-bottom:6px;">
          <div style="font-size:13px; font-weight:800; color:#38bdf8;">Ready to Lock In Your Yacht &amp; Hours?</div>
          <div style="font-size:12px; font-weight:700; color:#e2e8f0;">Reply via WhatsApp / Text: (305) 990-2192</div>
        </div>
        <div style="font-size:11px; color:#cbd5e1; line-height:1.5;">
          Reply with your preferred ${isMultiBoat ? 'yacht option and ' : ''}hour duration and we will send your reservation portal link immediately. A 50% deposit secures your date &amp; time on the calendar; the remaining 50% balance is due prior to boarding. ${escapeHtml(quoteValidityText)} Crew gratuity (customary 15%–20%) is not included unless specified.
        </div>
      </div>
    </div>
  `;
}

export function buildQuoteWhatsAppText(state) {
  const {
    customerName = '',
    charterDate = '',
    startTime = '',
    guestCount = '',
    rateTier = 'auto',
    includeTax = true,
    showDeposit = true,
    customNote = '',
    selectedBoats = []
  } = state || {};

  const activeBoats = (selectedBoats || []).filter(
    item => item && item.boat && Array.isArray(item.durations) && item.durations.some(d => d.enabled)
  );
  if (activeBoats.length === 0) return '';

  const isMulti = activeBoats.length > 1;
  const greetingName = customerName && customerName !== 'Valued Guest' ? ` ${customerName}` : '';
  const datePart = charterDate ? ` for *${formatDisplayDate(charterDate)}*${startTime ? ` (${startTime})` : ''}` : '';
  const guestPart = guestCount ? ` (${guestCount} guests)` : '';
  const compareBoth = rateTier === 'both';

  const lines = [
    `Hi${greetingName}! Here ${isMulti ? `are *${activeBoats.length} private yacht options*` : 'are the charter options & hourly pricing'}${datePart}${guestPart} with *Yacht Rentals of South Florida*:`
  ];

  if (customNote) {
    lines.push(`\n_${customNote}_`);
  }

  activeBoats.forEach((entry, idx) => {
    const boat = entry.boat;
    const enabledDurs = entry.durations.filter(d => d.enabled);
    const headerLabel = isMulti ? `*Option ${idx + 1}: ${boat.name}*` : `*${boat.name}*`;
    const meta = [
      boat.length_ft ? `${boat.length_ft} FT` : '',
      boat.capacity ? `Up to ${boat.capacity} Guests` : '',
      boat.location || ''
    ].filter(Boolean).join(' • ');

    lines.push(`\n🛥️ ${headerLabel}`);
    if (meta) lines.push(`📍 ${meta}`);

    enabledDurs.forEach(d => {
      if (compareBoth) {
        const depTxt = showDeposit ? ` (50% deposit: ${formatMoney(d.weekdayDeposit)}–${formatMoney(d.weekendDeposit)})` : '';
        lines.push(`• *${d.label}:* Weekday ${formatMoney(d.weekdayEffectiveTotal, true)} | Weekend ${formatMoney(d.weekendEffectiveTotal, true)}${includeTax ? ' (incl. tax)' : ' + 7% tax'}${depTxt}`);
      } else {
        const taxNote = includeTax ? ' all-in w/ tax' : ' + 7% FL tax';
        const depTxt = showDeposit ? ` — *${formatMoney(d.depositAmount, true)} deposit* to reserve` : '';
        lines.push(`• *${d.label}:* ${formatMoney(d.effectiveClientTotal, true)}${taxNote}${depTxt}`);
      }
    });

    if (entry.note) {
      lines.push(`  _${entry.note}_`);
    }
  });

  lines.push(
    `\nLet us know which ${isMulti ? 'yacht and ' : ''}duration (hours) you would like to go with and we'll send your reservation link right over!`
  );

  return lines.join('\n');
}

// ─── Image Loading & Canvas Normalization for Vector jsPDF ───────────────────

const _rawDataUrlCache = new Map();

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

async function fetchImageDataUrl(rawSrc, { supabase } = {}) {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  if (rawSrc.startsWith('data:image/')) return rawSrc;
  if (_rawDataUrlCache.has(rawSrc)) return _rawDataUrlCache.get(rawSrc);

  try {
    const absUrl = rawSrc.startsWith('/') ? `${window.location.origin}${rawSrc}` : rawSrc;
    const res = await fetch(absUrl, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob && blob.type && blob.type.startsWith('image/')) {
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl) {
          _rawDataUrlCache.set(rawSrc, dataUrl);
          return dataUrl;
        }
      }
    }
  } catch {}

  if (/^https?:\/\//i.test(rawSrc)) {
    const proxied = await fetchAdminImageDataUrl(rawSrc, { supabase });
    if (proxied) {
      _rawDataUrlCache.set(rawSrc, proxied);
      return proxied;
    }
  }

  return '';
}

/**
 * Converts any image (including WebP/AVIF/PNG/JPEG) into a jsPDF-ready JPEG or PNG
 * with exact aspect ratio handling (`contain` for logos, rounded `cover` crop for yacht photos).
 */
async function prepareRasterSlotForPdf(rawSrc, {
  mode = 'cover', // 'cover' | 'contain'
  slotW = 116,
  slotH = 78,
  radiusPt = 6,
  supabase
} = {}) {
  if (typeof document === 'undefined') return null;
  const dataUrl = await fetchImageDataUrl(rawSrc, { supabase });
  if (!dataUrl) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 1;
        const natH = img.naturalHeight || img.height || 1;
        const scale = 3; // 3x DPI for crisp retina print

        if (mode === 'contain') {
          const ratio = Math.min(slotW / natW, slotH / natH);
          const drawWPt = Math.max(1, Math.round(natW * ratio * 10) / 10);
          const drawHPt = Math.max(1, Math.round(natH * ratio * 10) / 10);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(drawWPt * scale));
          canvas.height = Math.max(1, Math.round(drawHPt * scale));
          const ctx = canvas.getContext('2d');
          // White backdrop so dark/transparent logo pixels render cleanly in PDF
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            format: 'PNG',
            widthPt: drawWPt,
            heightPt: drawHPt
          });
          return;
        }

        // 'cover' center-crop with rounded corners baked onto white card bg (#f8fafc)
        const canvas = document.createElement('canvas');
        const cw = Math.round(slotW * scale);
        const ch = Math.round(slotH * scale);
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, cw, ch);

        const r = Math.round(radiusPt * scale);
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(cw - r, 0);
        ctx.quadraticCurveTo(cw, 0, cw, r);
        ctx.lineTo(cw, ch - r);
        ctx.quadraticCurveTo(cw, ch, cw - r, ch);
        ctx.lineTo(r, ch);
        ctx.quadraticCurveTo(0, ch, 0, ch - r);
        ctx.lineTo(0, r);
        ctx.quadraticCurveTo(0, 0, r, 0);
        ctx.closePath();
        ctx.clip();

        const imgAspect = natW / natH;
        const slotAspect = cw / ch;
        let sx = 0;
        let sy = 0;
        let sw = natW;
        let sh = natH;
        if (imgAspect > slotAspect) {
          sw = natH * slotAspect;
          sx = (natW - sw) / 2;
        } else {
          sh = natW / slotAspect;
          sy = (natH - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);

        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.92),
          format: 'JPEG',
          widthPt: slotW,
          heightPt: slotH
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function ensureJsPdfConstructor() {
  const existing = window.jspdf?.jsPDF || window.jsPDF;
  if (typeof existing === 'function') return existing;

  // Dynamically load jsPDF UMD if cached HTML didn't include the script tag yet
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load jsPDF library.'));
    document.head.appendChild(script);
  });

  const loaded = window.jspdf?.jsPDF || window.jsPDF;
  if (typeof loaded !== 'function') {
    throw new Error('jsPDF constructor unavailable.');
  }
  return loaded;
}

/**
 * Draws the entire multi-boat, multi-hour quote directly onto a 612 x 792 pt (US Letter)
 * vector jsPDF document with exact 36 pt left/right symmetry and centered equal-width pricing columns.
 */
export function drawVectorQuotePdf(doc, state, { logoAsset = null, boatPhotoAssets = new Map() } = {}) {
  const PAGE_W = 612; // 8.5 in * 72 pt
  const PAGE_H = 792; // 11.0 in * 72 pt
  const MARGIN_X = 36; // Exact 0.5 in left & 0.5 in right margins
  const MARGIN_TOP = 32;
  const MARGIN_BOTTOM = 34;
  const CONTENT_W = PAGE_W - MARGIN_X * 2; // Exact 540 pt centered content width (x: 36..576)
  const RIGHT_X = PAGE_W - MARGIN_X; // 576 pt
  const CENTER_X = PAGE_W / 2; // 306 pt

  const {
    customerName = 'Valued Guest',
    customerPhone = '',
    customerEmail = '',
    charterDate = '',
    startTime = '',
    guestCount = '',
    rateTier = 'auto',
    customNote = '',
    includeTax = true,
    showDeposit = true,
    showPhotos = true,
    quoteValidityText = 'Quote valid for 48 hours, subject to yacht availability at time of deposit.',
    selectedBoats = []
  } = state || {};

  const activeBoats = (selectedBoats || []).filter(
    item => item && item.boat && Array.isArray(item.durations) && item.durations.some(d => d.enabled)
  );
  const isMultiBoat = activeBoats.length > 1;
  const compareBoth = rateTier === 'both';

  const issuedDateStr = sanitizePdfText(
    new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  );
  const { label: rateTierLabelRaw } = resolveDayKeyFromConfig(charterDate, rateTier);
  const rateTierLabel = sanitizePdfText(compareBoth ? 'Weekday & Weekend Pricing' : rateTierLabelRaw);
  const formattedDate = sanitizePdfText(charterDate ? formatDisplayDate(charterDate) : 'Flexible Date');
  const cleanCustName = sanitizePdfText(customerName || 'Valued Guest') || 'Valued Guest';
  const contactStr = sanitizePdfText(
    [customerPhone, customerEmail].map(s => String(s || '').trim()).filter(Boolean).join('  |  ')
  );

  // Helper: baseline Y to vertically center single-line text of `fontSize` inside `[boxY, boxY + boxH]`
  const vCenterBaseline = (boxY, boxH, fontSize) => boxY + (boxH + fontSize * 0.72) / 2 - 0.4;

  let cursorY = MARGIN_TOP;

  function drawTopBrandHeader(compact = false) {
    if (compact) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(11, 21, 40);
      doc.text(
        isMultiBoat ? `YACHT RENTALS OF SOUTH FLORIDA  -  CHARTER OPTIONS (CONT.)` : 'YACHT RENTALS OF SOUTH FLORIDA  -  CHARTER QUOTE',
        MARGIN_X,
        cursorY + 10
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`Prepared for ${cleanCustName}  |  (305) 990-2192`, RIGHT_X, cursorY + 10, { align: 'right' });

      doc.setDrawColor(11, 21, 40);
      doc.setLineWidth(1.5);
      doc.line(MARGIN_X, cursorY + 16, RIGHT_X, cursorY + 16);
      cursorY += 28;
      return;
    }

    // Left: Brand Logo (or crisp fallback wordmark) + Document Title
    let leftTitleY = cursorY + 14;
    if (logoAsset && logoAsset.dataUrl) {
      doc.addImage(logoAsset.dataUrl, logoAsset.format, MARGIN_X, cursorY, logoAsset.widthPt, logoAsset.heightPt);
      leftTitleY = cursorY + logoAsset.heightPt + 15;
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(11, 21, 40);
      doc.text('YACHT RENTALS OF SOUTH FLORIDA', MARGIN_X, cursorY + 12);
      leftTitleY = cursorY + 28;
    }

    const docHeadline = isMultiBoat
      ? `PRIVATE YACHT CHARTER OPTIONS (${activeBoats.length} YACHTS)`
      : 'PRIVATE YACHT CHARTER QUOTE';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(11, 21, 40);
    doc.text(docHeadline, MARGIN_X, leftTitleY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Issued ${issuedDateStr}  |  Direct Private Yacht Concierge`, MARGIN_X, leftTitleY + 12);

    // Right: Company Contact Block (right-aligned to exact RIGHT_X = 576)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(11, 21, 40);
    doc.text('Yacht Rentals of South Florida', RIGHT_X, cursorY + 11, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Miami & Fort Lauderdale, FL', RIGHT_X, cursorY + 23, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Phone / WhatsApp: (305) 990-2192', RIGHT_X, cursorY + 34, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('www.sfyachtrentals.com  |  pay@sfyachtrentals.com', RIGHT_X, cursorY + 45, { align: 'right' });

    const dividerY = Math.max(leftTitleY + 21, cursorY + 55);
    doc.setDrawColor(11, 21, 40);
    doc.setLineWidth(2);
    doc.line(MARGIN_X, dividerY, RIGHT_X, dividerY);

    cursorY = dividerY + 14;
  }

  drawTopBrandHeader(false);

  // ── Client & Requested Charter Summary Card (x = 36, w = 540) ─────────────
  const summaryH = contactStr ? 52 : 42;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.8);
  doc.roundedRect(MARGIN_X, cursorY, CONTENT_W, summaryH, 6, 6, 'FD');

  // Subtle center divider line at x = 306
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.7);
  doc.line(CENTER_X, cursorY + 9, CENTER_X, cursorY + summaryH - 9);

  // Left half: Prepared For
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PREPARED EXCLUSIVELY FOR', MARGIN_X + 14, cursorY + 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  const custLines = doc.splitTextToSize(cleanCustName, 244);
  doc.text(custLines[0] || 'Valued Guest', MARGIN_X + 14, cursorY + 28);

  if (contactStr) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const cLines = doc.splitTextToSize(contactStr, 244);
    doc.text(cLines[0], MARGIN_X + 14, cursorY + 41);
  }

  // Right half: Requested Charter Details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('REQUESTED CHARTER DETAILS', RIGHT_X - 14, cursorY + 14, { align: 'right' });

  const cleanTime = sanitizePdfText(startTime);
  const dateAndTime = cleanTime ? `${formattedDate}  |  ${cleanTime}` : formattedDate;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 21, 40);
  doc.text(dateAndTime, RIGHT_X - 14, cursorY + 28, { align: 'right' });

  const guestSummary = [
    guestCount ? `Up to ${sanitizePdfText(guestCount)} Guests` : '',
    isMultiBoat ? `${activeBoats.length} Separate Yacht Quotes` : 'Compare Hourly Options Below'
  ].filter(Boolean).join('  |  ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(guestSummary, RIGHT_X - 14, cursorY + 41, { align: 'right' });

  cursorY += summaryH + 10;

  // Intro line
  const introStr = isMultiBoat
    ? `Below are ${activeBoats.length} private yacht options for your charter. Each yacht lists its own separate hourly pricing options - simply choose your preferred yacht and duration.`
    : 'Below are the available charter hour durations and pricing options for your private yacht charter. Simply choose the duration that best fits your plans.';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(51, 65, 85);
  const introLines = doc.splitTextToSize(introStr, CONTENT_W);
  doc.text(introLines, MARGIN_X, cursorY + 8);
  cursorY += introLines.length * 11 + 6;

  // Optional Concierge Note
  const cleanNote = sanitizePdfText(customNote);
  if (cleanNote) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const noteLines = doc.splitTextToSize(`Concierge Note: ${cleanNote}`, CONTENT_W - 24);
    const noteBoxH = noteLines.length * 11 + 12;
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    doc.setLineWidth(0.8);
    doc.roundedRect(MARGIN_X, cursorY, CONTENT_W, noteBoxH, 5, 5, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.text(noteLines, MARGIN_X + 12, cursorY + 13);
    cursorY += noteBoxH + 10;
  }

  // ── Per-Yacht Separate Option Cards ───────────────────────────────────────
  const CARD_PAD_X = 12;
  const TABLE_X = MARGIN_X + CARD_PAD_X; // 48 pt
  const TABLE_W = CONTENT_W - CARD_PAD_X * 2; // 516 pt (spans 48..564 — exact 12pt symmetry!)
  const TABLE_RIGHT = TABLE_X + TABLE_W; // 564 pt
  const DUR_COL_W = 196; // Left column width (48..244)
  const NUM_ZONE_X = TABLE_X + DUR_COL_W; // 244 pt
  const NUM_ZONE_W = TABLE_W - DUR_COL_W; // 320 pt (spans 244..564)

  activeBoats.forEach((entry, idx) => {
    const boat = entry.boat || {};
    const enabledDurs = entry.durations.filter(d => d.enabled);
    const photoAsset = showPhotos ? (boatPhotoAssets.get(String(entry.boatId)) || null) : null;
    const hasPhoto = Boolean(photoAsset && photoAsset.dataUrl);

    const boatName = sanitizePdfText(boat.name || 'Luxury Charter Yacht');
    const specsText = [
      boat.length_ft ? `${sanitizePdfText(boat.length_ft)} FT` : '',
      boat.capacity ? `Up to ${sanitizePdfText(boat.capacity)} Guests` : '',
      boat.cabins ? `${sanitizePdfText(boat.cabins)} Cabin${Number(boat.cabins) === 1 ? '' : 's'}` : ''
    ].filter(Boolean).join('   |   ');
    const marinaText = `Departure Marina: ${sanitizePdfText(boat.location || 'Miami / South Florida Marina')}`;
    const includedText = getBoatIncludedList(boat).map(sanitizePdfText).filter(Boolean).join('  |  ');
    const boatNoteClean = sanitizePdfText(entry.note || '');

    // Pre-measure heights for exact page-break protection
    const headerTextX = hasPhoto ? (MARGIN_X + 12 + 116 + 12) : (MARGIN_X + 14);
    const headerAvailW = RIGHT_X - 14 - headerTextX;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    const nameLines = doc.splitTextToSize(boatName, headerAvailW);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    const marinaLines = doc.splitTextToSize(marinaText, headerAvailW);

    const textBlockH = 18 + nameLines.length * 14 + (specsText ? 13 : 0) + marinaLines.length * 10.5 + 8;
    const topBandH = Math.max(hasPhoto ? 96 : 68, textBlockH + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const incLines = doc.splitTextToSize(`Included Aboard:  ${includedText}`, CONTENT_W - 28);
    const incBandH = incLines.length * 10 + 10;

    const tableTitleH = 16;
    const tableHeaderH = 22;
    const tableRowH = 31;
    const tableTotalH = tableHeaderH + enabledDurs.length * tableRowH;

    let boatNoteLines = [];
    let boatNoteH = 0;
    if (boatNoteClean) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      boatNoteLines = doc.splitTextToSize(`Note: ${boatNoteClean}`, TABLE_W - 18);
      boatNoteH = boatNoteLines.length * 10.5 + 10;
    }

    const cardBodyH = 10 + tableTitleH + tableTotalH + (boatNoteH ? boatNoteH + 7 : 0) + 12;
    const totalCardH = topBandH + incBandH + cardBodyH;

    // Page break BEFORE card if it wouldn't fit cleanly on the current page
    if (cursorY + totalCardH > PAGE_H - MARGIN_BOTTOM && cursorY > 110) {
      doc.addPage();
      cursorY = MARGIN_TOP;
      drawTopBrandHeader(true);
    }

    const cardY = cursorY;

    // 1. Top Header Band background
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(MARGIN_X, cardY, CONTENT_W, topBandH, 7, 7, 'F');
    // Square off bottom corners of top band so it joins seamlessly with body
    doc.rect(MARGIN_X, cardY + topBandH - 7, CONTENT_W, 7, 'F');

    // Yacht Photo (center-cropped JPEG with rounded corners)
    if (hasPhoto) {
      const photoY = cardY + (topBandH - photoAsset.heightPt) / 2;
      doc.addImage(photoAsset.dataUrl, photoAsset.format, MARGIN_X + 12, photoY, photoAsset.widthPt, photoAsset.heightPt);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.6);
      doc.roundedRect(MARGIN_X + 12, photoY, photoAsset.widthPt, photoAsset.heightPt, 6, 6, 'S');
    }

    // Option Pill Badge (vertically & horizontally centered inside pill!)
    let hy = cardY + 11;
    const badgeLabel = isMultiBoat ? `YACHT OPTION ${idx + 1} - SEPARATE QUOTE` : 'SELECTED YACHT';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const badgeW = doc.getTextWidth(badgeLabel) + 14;
    const badgeH = 15;
    doc.setFillColor(11, 21, 40);
    doc.roundedRect(headerTextX, hy, badgeW, badgeH, 4, 4, 'F');
    doc.setTextColor(56, 189, 248);
    doc.text(badgeLabel, headerTextX + badgeW / 2, vCenterBaseline(hy, badgeH, 7.5), { align: 'center' });

    // Rate Tier Label on right of top band
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(rateTierLabel, RIGHT_X - 14, vCenterBaseline(hy, badgeH, 8), { align: 'right' });

    hy += badgeH + 13;

    // Yacht Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text(nameLines, headerTextX, hy);
    hy += nameLines.length * 14;

    // Specs Line
    if (specsText) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(3, 105, 161);
      doc.text(specsText, headerTextX, hy);
      hy += 12.5;
    }

    // Marina Line
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.3);
    doc.setTextColor(71, 85, 105);
    doc.text(marinaLines, headerTextX, hy);

    // Divider under Top Band
    const incY = cardY + topBandH;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.7);
    doc.line(MARGIN_X, incY, RIGHT_X, incY);

    // 2. Included Aboard Strip
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(incLines, MARGIN_X + 14, incY + 11.5);

    const bodyY = incY + incBandH;
    doc.setDrawColor(241, 245, 249);
    doc.line(MARGIN_X, bodyY, RIGHT_X, bodyY);

    // 3. Pricing Section Title
    const titleBaselineY = bodyY + 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 21, 40);
    doc.text(`CHOOSE YOUR CHARTER DURATION  -  ${boatName.toUpperCase()}`, TABLE_X, titleBaselineY);

    if (!includeTax) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text('*7% FL sales tax applies at booking', TABLE_RIGHT, titleBaselineY, { align: 'right' });
    }

    // 4. Centered Equal-Column Hourly Pricing Table
    const tableY = bodyY + 10 + tableTitleH;
    const numericCols = [];
    if (compareBoth) {
      numericCols.push({ header: 'WEEKDAY (MON-THU)', key: 'weekday' });
      numericCols.push({ header: 'WEEKEND (FRI-SUN)', key: 'weekend' });
      if (showDeposit) numericCols.push({ header: '50% DEPOSIT', key: 'both_deposit' });
    } else {
      if (includeTax) {
        numericCols.push({ header: 'CHARTER RATE', key: 'subtotal' });
        numericCols.push({ header: '7% FL TAX', key: 'tax' });
      }
      numericCols.push({ header: includeTax ? 'TOTAL PRICE' : 'CHARTER TOTAL', key: 'total' });
      if (showDeposit) numericCols.push({ header: '50% DEPOSIT', key: 'deposit' });
    }

    const colW = NUM_ZONE_W / numericCols.length;

    // Navy Table Header Row
    doc.setFillColor(11, 21, 40);
    doc.rect(TABLE_X, tableY, TABLE_W, tableHeaderH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    const thBaseY = vCenterBaseline(tableY, tableHeaderH, 7.5);
    doc.text('CHARTER DURATION', TABLE_X + 10, thBaseY);

    numericCols.forEach((col, cIdx) => {
      const colLeft = NUM_ZONE_X + cIdx * colW;
      const colCenter = colLeft + colW / 2;
      doc.setDrawColor(30, 41, 59);
      doc.setLineWidth(0.6);
      doc.line(colLeft, tableY, colLeft, tableY + tableHeaderH);
      doc.text(col.header, colCenter, thBaseY, { align: 'center' });
    });

    // Data Rows (each hourly option)
    enabledDurs.forEach((d, rIdx) => {
      const ry = tableY + tableHeaderH + rIdx * tableRowH;
      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(TABLE_X, ry, TABLE_W, tableRowH, 'F');
      }

      // Row bottom line
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.6);
      doc.line(TABLE_X, ry + tableRowH, TABLE_RIGHT, ry + tableRowH);

      // Left Column: Duration Label + Popular Pill + Sub-breakdown (vertically balanced!)
      const durLabel = sanitizePdfText(d.label);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(durLabel, TABLE_X + 10, ry + 13.5);

      if (d.isPopular) {
        const durW = doc.getTextWidth(durLabel);
        const popX = TABLE_X + 10 + durW + 6;
        const popW = 38;
        const popH = 10.5;
        const popY = ry + 5.2;
        doc.setFillColor(224, 242, 254);
        doc.roundedRect(popX, popY, popW, popH, 2.5, 2.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.3);
        doc.setTextColor(3, 105, 161);
        doc.text('POPULAR', popX + popW / 2, vCenterBaseline(popY, popH, 6.3), { align: 'center' });
      }

      const subBreakdown = d.captainFee > 0 && !compareBoth
        ? `Vessel ${formatMoney(d.vesselPrice)} + Captain ${formatMoney(d.captainFee)}`
        : 'Includes Vessel & Licensed Captain';
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(100, 116, 139);
      doc.text(subBreakdown, TABLE_X + 10, ry + 23.8);

      // Numeric Columns — EVERY price centered horizontally & vertically inside its exact column box!
      numericCols.forEach((col, cIdx) => {
        const colLeft = NUM_ZONE_X + cIdx * colW;
        const colCenter = colLeft + colW / 2;

        // Vertical column gridline
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.6);
        doc.line(colLeft, ry, colLeft, ry + tableRowH);

        if (col.key === 'subtotal') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(51, 65, 85);
          doc.text(formatMoney(d.charterSubtotal, true), colCenter, vCenterBaseline(ry, tableRowH, 9), { align: 'center' });
        } else if (col.key === 'tax') {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(100, 116, 139);
          doc.text(formatMoney(d.taxAmount, true), colCenter, vCenterBaseline(ry, tableRowH, 8.5), { align: 'center' });
        } else if (col.key === 'total') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.setTextColor(11, 21, 40);
          doc.text(formatMoney(d.effectiveClientTotal, true), colCenter, vCenterBaseline(ry, tableRowH, 10), { align: 'center' });
        } else if (col.key === 'deposit') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(2, 132, 199);
          doc.text(formatMoney(d.depositAmount, true), colCenter, vCenterBaseline(ry, tableRowH, 9.2), { align: 'center' });
        } else if (col.key === 'weekday') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(15, 23, 42);
          if (includeTax) {
            doc.text(formatMoney(d.weekdayEffectiveTotal, true), colCenter, ry + 13.5, { align: 'center' });
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`(${formatMoney(d.weekdaySubtotal)} + tax)`, colCenter, ry + 23.5, { align: 'center' });
          } else {
            doc.text(formatMoney(d.weekdayEffectiveTotal, true), colCenter, vCenterBaseline(ry, tableRowH, 9.5), { align: 'center' });
          }
        } else if (col.key === 'weekend') {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(11, 21, 40);
          if (includeTax) {
            doc.text(formatMoney(d.weekendEffectiveTotal, true), colCenter, ry + 13.5, { align: 'center' });
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(`(${formatMoney(d.weekendSubtotal)} + tax)`, colCenter, ry + 23.5, { align: 'center' });
          } else {
            doc.text(formatMoney(d.weekendEffectiveTotal, true), colCenter, vCenterBaseline(ry, tableRowH, 9.5), { align: 'center' });
          }
        } else if (col.key === 'both_deposit') {
          const depRange = d.weekdayDeposit === d.weekendDeposit
            ? formatMoney(d.weekdayDeposit, true)
            : `${formatMoney(d.weekdayDeposit)} - ${formatMoney(d.weekendDeposit)}`;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.8);
          doc.setTextColor(2, 132, 199);
          doc.text(depRange, colCenter, vCenterBaseline(ry, tableRowH, 8.8), { align: 'center' });
        }
      });
    });

    // Outer table frame
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.8);
    doc.rect(TABLE_X, tableY, TABLE_W, tableTotalH, 'S');

    // Optional per-boat note
    if (boatNoteH > 0) {
      const ny = tableY + tableTotalH + 7;
      doc.setFillColor(240, 249, 255);
      doc.setDrawColor(186, 230, 253);
      doc.setLineWidth(0.7);
      doc.roundedRect(TABLE_X, ny, TABLE_W, boatNoteH, 4, 4, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(boatNoteLines, TABLE_X + 9, ny + 12);
    }

    // Outer Yacht Card Frame (drawn last so border sits crisp around top band + body)
    doc.setDrawColor(180, 194, 211);
    doc.setLineWidth(1);
    doc.roundedRect(MARGIN_X, cardY, CONTENT_W, totalCardH, 7, 7, 'S');

    cursorY += totalCardH + 14;
  });

  // ── Footer How-To-Reserve Box (x = 36, w = 540) ───────────────────────────
  const footerTerms = sanitizePdfText(
    `Reply with your preferred ${isMultiBoat ? 'yacht option and ' : ''}hour duration and we will send your reservation portal link immediately. A 50% deposit secures your date & time on the calendar; the remaining 50% balance is due prior to boarding. ${quoteValidityText} Crew gratuity (customary 15%-20%) is not included unless specified.`
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const footerLines = doc.splitTextToSize(footerTerms, CONTENT_W - 28);
  const footerH = 26 + footerLines.length * 10 + 8;

  if (cursorY + footerH > PAGE_H - MARGIN_BOTTOM) {
    doc.addPage();
    cursorY = MARGIN_TOP;
    drawTopBrandHeader(true);
  }

  doc.setFillColor(11, 21, 40);
  doc.roundedRect(MARGIN_X, cursorY, CONTENT_W, footerH, 7, 7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(56, 189, 248);
  doc.text('Ready to Lock In Your Yacht & Hours?', MARGIN_X + 14, cursorY + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(226, 232, 240);
  doc.text('Reply via WhatsApp / Text: (305) 990-2192', RIGHT_X - 14, cursorY + 16, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  doc.text(footerLines, MARGIN_X + 14, cursorY + 29);

  // Page Numbers centered at bottom if multi-page
  const pageCount = typeof doc.getNumberOfPages === 'function' ? doc.getNumberOfPages() : 1;
  if (pageCount > 1) {
    for (let p = 1; p <= pageCount; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(`Yacht Rentals of South Florida  |  Page ${p} of ${pageCount}`, CENTER_X, PAGE_H - 14, { align: 'center' });
    }
  }
}

export function openPrintQuoteFallback(proposalHtml, title = 'YRSF Charter Quote') {
  const win = window.open('', '_blank', 'width=860,height=960');
  if (!win) {
    if (typeof window.showToast === 'function') {
      window.showToast('Please allow pop-ups to open the print-to-PDF view.', 'warning');
    }
    return;
  }
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: letter portrait; margin: 0.4in; }
    html, body { margin: 0; padding: 0; background: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    #yrsf-quote-pdf-document { margin: 0 auto !important; padding: 8px 12px !important; width: 100% !important; max-width: 740px !important; }
    .pdf-yacht-card, .pdf-avoid-break { break-inside: avoid; page-break-inside: avoid; }
  </style>
</head>
<body>
  ${proposalHtml}
  <script>
    window.addEventListener('load', function() {
      setTimeout(function() { window.focus(); window.print(); }, 350);
    });
  </script>
</body>
</html>`);
  win.document.close();
}

export async function exportQuoteStateToVectorPdf(state, {
  fileName = 'YRSF_Charter_Quote.pdf',
  supabase,
  onStatus = () => {}
} = {}) {
  try {
    onStatus('Loading PDF engine...');
    const JsPDFCtor = await ensureJsPdfConstructor();

    onStatus('Preparing logo & yacht photos...');
    const activeBoats = (state.selectedBoats || []).filter(
      item => item && item.boat && Array.isArray(item.durations) && item.durations.some(d => d.enabled)
    );

    const [logoAsset, ...photoResults] = await Promise.all([
      prepareRasterSlotForPdf('/img/logo-wide.png', {
        mode: 'contain',
        slotW: 135,
        slotH: 30,
        supabase
      }),
      ...activeBoats.map(async (entry) => {
        if (!state.showPhotos) return [String(entry.boatId), null];
        const url = getBoatPrimaryPhotoUrl(entry.boat);
        if (!url) return [String(entry.boatId), null];
        const asset = await prepareRasterSlotForPdf(url, {
          mode: 'cover',
          slotW: 116,
          slotH: 78,
          radiusPt: 6,
          supabase
        });
        return [String(entry.boatId), asset];
      })
    ]);

    const boatPhotoAssets = new Map(photoResults);

    onStatus('Building centered vector PDF...');
    const doc = new JsPDFCtor({
      unit: 'pt',
      format: 'letter',
      orientation: 'portrait',
      compress: true
    });

    drawVectorQuotePdf(doc, state, { logoAsset, boatPhotoAssets });

    const pdfBlob = doc.output('blob');
    if (!pdfBlob || pdfBlob.size < 1000) {
      throw new Error('Generated PDF blob was empty.');
    }

    const blobUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);

    return { ok: true, mode: 'jspdf_vector', bytes: pdfBlob.size };
  } catch (err) {
    console.warn('[quote-pdf-builder] Vector jsPDF export failed, opening Print-to-PDF fallback:', err);
    openPrintQuoteFallback(buildQuoteProposalHtml(state), fileName.replace(/\.pdf$/i, ''));
    return { ok: true, mode: 'print_fallback', warning: err.message };
  }
}

// ─── Saved Quote Serialization & Hydration Helpers ───────────────────────────

const LOCAL_SAVED_QUOTES_KEY = 'yrsf_saved_quotes_cache_v1';

export function serializeQuoteStateForVault(state, { status = 'sent', saveAsCopy = false } = {}) {
  const activeBoats = (state.selectedBoats || []).filter(
    item => item && item.boat && Array.isArray(item.durations) && item.durations.some(d => d.enabled)
  );

  return {
    id: saveAsCopy ? '' : (state.activeSavedQuoteId || ''),
    quoteNumber: saveAsCopy ? '' : (state.activeSavedQuoteNumber || ''),
    status: status || state.activeSavedQuoteStatus || 'sent',
    customerName: state.customerName || '',
    customerPhone: state.customerPhone || '',
    customerEmail: state.customerEmail || '',
    charterDate: state.charterDate || '',
    startTime: state.startTime || '',
    guestCount: state.guestCount || '',
    rateTier: state.rateTier || 'auto',
    customNote: state.customNote || '',
    includeTax: state.includeTax !== false,
    showDeposit: state.showDeposit !== false,
    showPhotos: state.showPhotos !== false,
    boats: activeBoats.map(entry => ({
      boatId: entry.boatId,
      note: entry.note || '',
      boat: {
        id: entry.boat.id,
        name: entry.boat.name || 'Yacht',
        length_ft: entry.boat.length_ft || null,
        capacity: entry.boat.capacity || null,
        cabins: entry.boat.cabins || null,
        location: entry.boat.location || '',
        captain_hourly_rate: parseFloat(entry.boat.captain_hourly_rate) || 0,
        primary_image_url: getBoatPrimaryPhotoUrl(entry.boat),
        boat_amenities: Array.isArray(entry.boat.boat_amenities)
          ? entry.boat.boat_amenities.slice(0, 6).map(a => ({ name: a?.name || '' }))
          : []
      },
      durations: entry.durations.map(d => ({ ...d }))
    }))
  };
}

export function hydrateSavedQuoteIntoStateObject(savedRecord, findBoatById = null) {
  const hydratedBoats = (Array.isArray(savedRecord.boats) ? savedRecord.boats : []).map(b => {
    const liveBoat = typeof findBoatById === 'function' ? findBoatById(b.boatId) : null;
    const mergedBoat = liveBoat
      ? {
          ...liveBoat,
          name: b.boat?.name || liveBoat.name,
          primary_image_url: b.boat?.primary_image_url || getBoatPrimaryPhotoUrl(liveBoat)
        }
      : (b.boat || { id: b.boatId, name: 'Yacht' });
    return {
      boatId: b.boatId || mergedBoat.id,
      boat: mergedBoat,
      note: b.note || '',
      durations: (Array.isArray(b.durations) ? b.durations : []).map(d => ({ ...d }))
    };
  });

  return {
    activeSavedQuoteId: savedRecord.id || '',
    activeSavedQuoteNumber: savedRecord.quoteNumber || '',
    activeSavedQuoteStatus: savedRecord.status || 'sent',
    customerName: savedRecord.customerName || '',
    customerPhone: savedRecord.customerPhone || '',
    customerEmail: savedRecord.customerEmail || '',
    charterDate: savedRecord.charterDate || '',
    startTime: savedRecord.startTime || '',
    guestCount: savedRecord.guestCount || '',
    rateTier: savedRecord.rateTier || 'auto',
    customNote: savedRecord.customNote || '',
    includeTax: savedRecord.includeTax !== false,
    showDeposit: savedRecord.showDeposit !== false,
    showPhotos: savedRecord.showPhotos !== false,
    selectedBoats: hydratedBoats
  };
}

function readLocalSavedQuotesCache() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_SAVED_QUOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalSavedQuotesCache(list) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_SAVED_QUOTES_KEY, JSON.stringify((list || []).slice(0, 200)));
  } catch {}
}

// ─── Interactive Admin Quote Builder Controller ──────────────────────────────

export function initQuotePdfBuilder({
  supabase,
  getBoatsList,
  ensureBoatsLoaded,
  onConvertToBooking = null,
  showToast = () => {}
} = {}) {
  const state = {
    activeSavedQuoteId: '',
    activeSavedQuoteNumber: '',
    activeSavedQuoteStatus: 'sent',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    charterDate: new Date().toLocaleDateString('sv-SE'),
    startTime: '',
    guestCount: '10',
    rateTier: 'auto',
    customNote: '',
    includeTax: true,
    showDeposit: true,
    showPhotos: true,
    boatSearchQuery: '',
    selectedBoats: []
  };

  let savedQuotesList = readLocalSavedQuotesCache();
  let savedSearchQuery = '';
  let savedStatusFilter = 'all';
  let savedQuotesLoadedOnce = false;

  function getSortedActiveFleet() {
    const raw = (typeof getBoatsList === 'function' ? getBoatsList() : []) || [];
    return [...raw]
      .filter(b => b && b.id && b.status !== 'hidden' && b.status !== 'maintenance')
      .sort((a, b) => (parseFloat(a.length_ft) || 0) - (parseFloat(b.length_ft) || 0));
  }

  function findBoatById(boatId) {
    const raw = (typeof getBoatsList === 'function' ? getBoatsList() : []) || [];
    return raw.find(b => String(b.id) === String(boatId)) || null;
  }

  function resetToBlankQuote() {
    state.activeSavedQuoteId = '';
    state.activeSavedQuoteNumber = '';
    state.activeSavedQuoteStatus = 'sent';
    state.customerName = '';
    state.customerPhone = '';
    state.customerEmail = '';
    state.charterDate = new Date().toLocaleDateString('sv-SE');
    state.startTime = '';
    state.guestCount = '10';
    state.rateTier = 'auto';
    state.customNote = '';
    state.selectedBoats = [];
    rerenderAllBuilderContainers();
  }

  async function refreshSavedQuotesFromServer() {
    try {
      const remote = await listAdminSavedQuotes({ supabase });
      if (Array.isArray(remote)) {
        savedQuotesList = remote;
        writeLocalSavedQuotesCache(savedQuotesList);
        savedQuotesLoadedOnce = true;
        renderSavedQuotesHistoryPanel();
      }
    } catch (err) {
      console.warn('[quote-pdf-builder] Could not fetch remote saved quotes, using local cache:', err);
      renderSavedQuotesHistoryPanel();
    }
  }

  async function saveCurrentQuote({
    status = 'sent',
    saveAsCopy = false,
    silent = false,
    btnEl = null
  } = {}) {
    const activeCount = state.selectedBoats.filter(b => b.durations.some(d => d.enabled)).length;
    if (activeCount === 0) {
      if (!silent) {
        showToast('Please select at least 1 yacht (with at least 1 hour option checked) before saving.', 'warning');
      }
      return null;
    }

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = `<span class="admin-spinner w-4 h-4"></span> Saving...`;
    }

    try {
      const payload = serializeQuoteStateForVault(state, { status, saveAsCopy });
      const res = await saveAdminQuoteRecord(payload, { supabase });
      if (res && res.quote) {
        state.activeSavedQuoteId = res.quote.id;
        state.activeSavedQuoteNumber = res.quote.quoteNumber;
        state.activeSavedQuoteStatus = res.quote.status;
        if (Array.isArray(res.quotes)) {
          savedQuotesList = res.quotes;
          writeLocalSavedQuotesCache(savedQuotesList);
        }
        rerenderAllBuilderContainers();
        renderSavedQuotesHistoryPanel();
        if (!silent) {
          showToast(`✓ Saved quote ${res.quote.quoteNumber} for ${res.quote.customerName || 'Valued Guest'}!`, 'success');
        }
        return res.quote;
      }
    } catch (err) {
      // Fallback: persist locally so user never loses work if offline
      const fallbackRecord = {
        ...serializeQuoteStateForVault(state, { status, saveAsCopy }),
        id: (!saveAsCopy && state.activeSavedQuoteId) ? state.activeSavedQuoteId : `local_${Date.now()}`,
        quoteNumber: (!saveAsCopy && state.activeSavedQuoteNumber) ? state.activeSavedQuoteNumber : `Q-${1001 + savedQuotesList.length}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      state.activeSavedQuoteId = fallbackRecord.id;
      state.activeSavedQuoteNumber = fallbackRecord.quoteNumber;
      savedQuotesList = [fallbackRecord, ...savedQuotesList.filter(q => q.id !== fallbackRecord.id)];
      writeLocalSavedQuotesCache(savedQuotesList);
      rerenderAllBuilderContainers();
      renderSavedQuotesHistoryPanel();
      if (!silent) {
        showToast(`Saved quote ${fallbackRecord.quoteNumber} locally (${err.message || 'offline'}).`, 'warning');
      }
      return fallbackRecord;
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origHtml;
      }
    }
    return null;
  }

  function loadSavedQuoteById(quoteId) {
    const found = savedQuotesList.find(q => String(q.id) === String(quoteId));
    if (!found) return;
    const hydrated = hydrateSavedQuoteIntoStateObject(found, findBoatById);
    Object.assign(state, hydrated);
    rerenderAllBuilderContainers();
    document.getElementById('standalone-quote-builder-controls')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(`Loaded saved quote ${found.quoteNumber || ''} for ${found.customerName || 'Valued Guest'}.`, 'info');
  }

  function renderSavedQuotesHistoryPanel() {
    const count = savedQuotesList.length;
    const pill1 = document.getElementById('saved-quotes-count-pill');
    const pill2 = document.getElementById('jump-saved-quotes-badge');
    if (pill1) pill1.textContent = String(count);
    if (pill2) pill2.textContent = String(count);

    const listEl = document.getElementById('saved-quotes-list-container');
    if (!listEl) return;

    const q = (savedSearchQuery || '').trim().toLowerCase();
    const filtered = savedQuotesList.filter(item => {
      if (!item) return false;
      if (savedStatusFilter !== 'all' && String(item.status || 'sent') !== savedStatusFilter) {
        return false;
      }
      if (q) {
        const boatNames = (item.boats || []).map(b => b.boat?.name || '').join(' ');
        const hay = `${item.quoteNumber || ''} ${item.customerName || ''} ${item.customerPhone || ''} ${item.customerEmail || ''} ${item.charterDate || ''} ${boatNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (savedQuotesList.length === 0) {
      listEl.innerHTML = `
        <div class="p-8 text-center text-xs text-slate-500">
          No saved quotes yet. Click <strong>Save Sent Quote</strong> or <strong>Download PDF Quote</strong> above and every quote you send will be saved right here.
        </div>
      `;
      return;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="p-6 text-center text-xs text-slate-400">
          No saved quotes match your current search/filter.
        </div>
      `;
      return;
    }

    const statusBadgeMap = {
      sent: 'bg-sky-50 text-sky-800 border-sky-200',
      draft: 'bg-amber-50 text-amber-800 border-amber-200',
      booked: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      expired: 'bg-slate-100 text-slate-600 border-slate-200'
    };

    listEl.innerHTML = filtered.map(item => {
      const boats = Array.isArray(item.boats) ? item.boats : [];
      const isEditingThis = String(state.activeSavedQuoteId) === String(item.id);
      const savedTs = item.updatedAt
        ? new Date(item.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
        : '';
      const dateDisplay = item.charterDate ? formatDisplayDate(item.charterDate) : 'Flexible Date';
      const statusKey = String(item.status || 'sent').toLowerCase();
      const statusClasses = statusBadgeMap[statusKey] || statusBadgeMap.sent;

      const boatSummariesHtml = boats.map((b, idx) => {
        const enabledDurs = (b.durations || []).filter(d => d.enabled !== false);
        const hrsText = enabledDurs.map(d => `${d.durationHours}h`).join('/');
        const totals = enabledDurs.map(d => Number(d.effectiveClientTotal) || Number(d.totalWithTax) || Number(d.charterSubtotal) || 0).filter(v => v > 0);
        const minP = totals.length ? Math.min(...totals) : 0;
        const maxP = totals.length ? Math.max(...totals) : 0;
        const priceRange = minP > 0
          ? (minP === maxP ? formatMoney(minP) : `${formatMoney(minP)}–${formatMoney(maxP)}`)
          : '';
        return `
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-800">
            ${boats.length > 1 ? `<strong class="text-secondary">Opt ${idx + 1}:</strong>` : ''}
            <span>${escapeHtml(b.boat?.name || 'Yacht')}</span>
            ${hrsText ? `<span class="text-slate-500 font-mono">(${escapeHtml(hrsText)})</span>` : ''}
            ${priceRange ? `<span class="font-bold font-mono text-slate-900">${escapeHtml(priceRange)}</span>` : ''}
          </span>
        `;
      }).join('');

      const activeRowHighlight = isEditingThis ? 'bg-sky-50/50' : 'bg-white hover:bg-slate-50/60';

      return `
        <div class="p-4 transition-colors ${activeRowHighlight}">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="space-y-1.5 min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded-md bg-[#0b1528] text-[#38bdf8] font-mono text-[11px] font-extrabold">${escapeHtml(item.quoteNumber || 'QUOTE')}</span>
                <span class="font-bold text-sm text-slate-900">${escapeHtml(item.customerName || 'Valued Guest')}</span>
                ${item.customerPhone ? `<span class="text-xs font-mono text-slate-600">${escapeHtml(item.customerPhone)}</span>` : ''}
                ${item.customerEmail ? `<span class="text-xs text-slate-500">${escapeHtml(item.customerEmail)}</span>` : ''}
                <select data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-status-select px-2 py-0.5 rounded-full border text-[10.5px] font-extrabold uppercase tracking-wider cursor-pointer ${statusClasses}">
                  <option value="sent" ${statusKey === 'sent' ? 'selected' : ''}>Sent</option>
                  <option value="draft" ${statusKey === 'draft' ? 'selected' : ''}>Draft</option>
                  <option value="booked" ${statusKey === 'booked' ? 'selected' : ''}>Booked</option>
                  <option value="expired" ${statusKey === 'expired' ? 'selected' : ''}>Expired</option>
                </select>
                ${isEditingThis ? `<span class="text-[10.5px] font-bold text-secondary">Currently Open in Editor</span>` : ''}
              </div>

              <div class="text-xs text-slate-500 flex flex-wrap items-center gap-3">
                <span><strong>Charter Date:</strong> ${escapeHtml(dateDisplay)}${item.startTime ? ` at ${escapeHtml(item.startTime)}` : ''}</span>
                ${item.guestCount ? `<span><strong>Guests:</strong> ${escapeHtml(String(item.guestCount))}</span>` : ''}
                <span><strong>Yachts:</strong> ${boats.length} (${boats.length > 1 ? 'Separate Quotes' : 'Single Yacht'})</span>
                ${savedTs ? `<span><strong>Saved:</strong> ${escapeHtml(savedTs)}</span>` : ''}
              </div>

              <div class="flex flex-wrap gap-1.5 pt-0.5">${boatSummariesHtml}</div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-load-btn px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 flex items-center gap-1 cursor-pointer">
                <span class="material-symbols-outlined text-sm text-secondary">edit_document</span> Open / Edit
              </button>
              <button type="button" data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-pdf-btn px-3 py-1.5 bg-[#0b1528] hover:bg-[#162744] text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer">
                <span class="material-symbols-outlined text-sm text-[#38bdf8]">picture_as_pdf</span> PDF
              </button>
              <button type="button" data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-wa-btn px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer" title="Copy WhatsApp Summary">
                <span class="material-symbols-outlined text-sm text-emerald-600">chat</span> Copy
              </button>
              <button type="button" data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-book-btn px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center gap-1 cursor-pointer" title="Convert Quote into Booking / Portal">
                <span class="material-symbols-outlined text-sm">event_available</span> Book
              </button>
              <button type="button" data-quote-id="${escapeHtml(String(item.id))}" class="qb-saved-del-btn p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer" title="Delete Saved Quote">
                <span class="material-symbols-outlined text-base">delete</span>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.qb-saved-load-btn').forEach(btn => {
      btn.addEventListener('click', () => loadSavedQuoteById(btn.dataset.quoteId));
    });

    listEl.querySelectorAll('.qb-saved-pdf-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const rec = savedQuotesList.find(q => String(q.id) === String(btn.dataset.quoteId));
        if (!rec) return;
        const tempState = hydrateSavedQuoteIntoStateObject(rec, findBoatById);
        const cleanCust = (rec.customerName || 'Client').trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Client';
        const fileName = `${rec.quoteNumber ? rec.quoteNumber + '_' : ''}YRSF_Quote_${cleanCust}.pdf`;
        const orig = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = `<span class="admin-spinner w-3.5 h-3.5"></span> PDF...`;
        try {
          await exportQuoteStateToVectorPdf(tempState, { fileName, supabase });
          showToast(`✓ Downloaded ${fileName}!`, 'success');
        } finally {
          btn.disabled = false;
          btn.innerHTML = orig;
        }
      });
    });

    listEl.querySelectorAll('.qb-saved-wa-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const rec = savedQuotesList.find(q => String(q.id) === String(btn.dataset.quoteId));
        if (!rec) return;
        const tempState = hydrateSavedQuoteIntoStateObject(rec, findBoatById);
        const txt = buildQuoteWhatsAppText(tempState);
        navigator.clipboard.writeText(txt);
        showToast(`✓ Copied WhatsApp quote ${rec.quoteNumber || ''}!`, 'success');
      });
    });

    listEl.querySelectorAll('.qb-saved-book-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const rec = savedQuotesList.find(q => String(q.id) === String(btn.dataset.quoteId));
        if (!rec) return;
        if (typeof onConvertToBooking === 'function') {
          onConvertToBooking(rec);
        }
      });
    });

    listEl.querySelectorAll('.qb-saved-status-select').forEach(sel => {
      sel.addEventListener('change', async () => {
        const qId = sel.dataset.quoteId;
        const nextStatus = sel.value;
        try {
          const updated = await updateAdminSavedQuoteStatus(qId, nextStatus, { supabase });
          savedQuotesList = updated;
          writeLocalSavedQuotesCache(savedQuotesList);
          if (String(state.activeSavedQuoteId) === String(qId)) {
            state.activeSavedQuoteStatus = nextStatus;
          }
          renderSavedQuotesHistoryPanel();
          showToast(`Quote status updated to ${nextStatus.toUpperCase()}.`, 'success');
        } catch (err) {
          showToast(err.message || 'Failed updating status.', 'error');
        }
      });
    });

    listEl.querySelectorAll('.qb-saved-del-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const rec = savedQuotesList.find(q => String(q.id) === String(btn.dataset.quoteId));
        if (!rec) return;
        if (!window.confirm(`Delete saved quote ${rec.quoteNumber || ''} for ${rec.customerName || 'this customer'}?`)) {
          return;
        }
        try {
          const updated = await deleteAdminSavedQuote(rec.id, { supabase });
          savedQuotesList = updated;
        } catch {
          savedQuotesList = savedQuotesList.filter(q => String(q.id) !== String(rec.id));
        }
        writeLocalSavedQuotesCache(savedQuotesList);
        if (String(state.activeSavedQuoteId) === String(rec.id)) {
          state.activeSavedQuoteId = '';
          state.activeSavedQuoteNumber = '';
        }
        rerenderAllBuilderContainers();
        renderSavedQuotesHistoryPanel();
        showToast('Saved quote deleted.', 'info');
      });
    });
  }

  function bindSavedQuotesToolbarOnce() {
    const searchEl = document.getElementById('saved-quotes-search-input');
    if (searchEl && !searchEl.dataset.bound) {
      searchEl.dataset.bound = 'true';
      searchEl.addEventListener('input', () => {
        savedSearchQuery = searchEl.value;
        renderSavedQuotesHistoryPanel();
      });
    }

    const filterEl = document.getElementById('saved-quotes-status-filter');
    if (filterEl && !filterEl.dataset.bound) {
      filterEl.dataset.bound = 'true';
      filterEl.addEventListener('change', () => {
        savedStatusFilter = filterEl.value;
        renderSavedQuotesHistoryPanel();
      });
    }

    const refreshBtn = document.getElementById('saved-quotes-refresh-btn');
    if (refreshBtn && !refreshBtn.dataset.bound) {
      refreshBtn.dataset.bound = 'true';
      refreshBtn.addEventListener('click', () => refreshSavedQuotesFromServer());
    }
  }

  function refreshAllSelectedBoatDurations(preserveManualOverrides = false) {
    state.selectedBoats = state.selectedBoats.map(entry => {
      const freshBoat = findBoatById(entry.boatId) || entry.boat;
      const freshDurations = extractBoatDurationOptions(freshBoat, {
        charterDate: state.charterDate,
        rateTier: state.rateTier,
        startTime: state.startTime,
        includeTax: state.includeTax
      });

      if (!preserveManualOverrides) {
        const prevMap = new Map((entry.durations || []).map(d => [d.durationHours, d]));
        return {
          ...entry,
          boat: freshBoat,
          durations: freshDurations.map(fd => {
            const prev = prevMap.get(fd.durationHours);
            return prev ? { ...fd, enabled: prev.enabled } : fd;
          })
        };
      }

      return {
        ...entry,
        boat: freshBoat,
        durations: (entry.durations || []).map(d =>
          d.manualOverride
            ? { ...recomputeDurationRowFromSubtotal(d, d.charterSubtotal, state.includeTax), manualOverride: true }
            : (freshDurations.find(fd => fd.durationHours === d.durationHours) ||
               recomputeDurationRowFromSubtotal(d, d.charterSubtotal, state.includeTax))
        )
      };
    });
  }

  function addBoatToQuote(boatId) {
    if (!boatId) return;
    if (state.selectedBoats.some(item => String(item.boatId) === String(boatId))) {
      return;
    }
    const boat = findBoatById(boatId);
    if (!boat) return;
    const durations = extractBoatDurationOptions(boat, {
      charterDate: state.charterDate,
      rateTier: state.rateTier,
      startTime: state.startTime,
      includeTax: state.includeTax
    });
    state.selectedBoats.push({
      boatId: boat.id,
      boat,
      note: '',
      durations
    });
  }

  function removeBoatFromQuote(boatId) {
    state.selectedBoats = state.selectedBoats.filter(item => String(item.boatId) !== String(boatId));
  }

  function buildPdfFileName() {
    const cleanCust = (state.customerName || 'Client')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Client';
    const numPrefix = state.activeSavedQuoteNumber ? `${state.activeSavedQuoteNumber}_` : '';
    const prefix = state.selectedBoats.length > 1 ? 'YRSF_Multi_Yacht_Quote' : 'YRSF_Yacht_Quote';
    return `${numPrefix}${prefix}_${cleanCust}.pdf`;
  }

  async function triggerPdfDownload(btnEl = null) {
    const activeCount = state.selectedBoats.filter(b => b.durations.some(d => d.enabled)).length;
    if (activeCount === 0) {
      showToast('Please select at least 1 yacht (with at least 1 hour option checked) first.', 'warning');
      return;
    }

    const origHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = `<span class="admin-spinner w-4 h-4"></span> Generating PDF...`;
    }

    try {
      // Auto-save / update in Sent Quotes archive so every exported PDF is automatically preserved
      const savedRec = await saveCurrentQuote({
        status: state.activeSavedQuoteStatus || 'sent',
        silent: true
      });
      const fileName = buildPdfFileName();
      const res = await exportQuoteStateToVectorPdf(state, {
        fileName,
        supabase,
        onStatus: (msg) => {
          if (btnEl) btnEl.innerHTML = `<span class="admin-spinner w-4 h-4"></span> ${escapeHtml(msg)}`;
        }
      });
      if (res.mode === 'jspdf_vector') {
        const tag = savedRec?.quoteNumber ? ` & saved as ${savedRec.quoteNumber}` : '';
        showToast(`✓ Downloaded ${fileName}${tag}!`, 'success');
      } else {
        showToast('Opened Print / Save as PDF window & saved quote.', 'info');
      }
    } catch (err) {
      showToast('PDF Export Error: ' + (err.message || err), 'error');
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = origHtml;
      }
    }
  }

  function openPreviewModal() {
    const activeCount = state.selectedBoats.filter(b => b.durations.some(d => d.enabled)).length;
    if (activeCount === 0) {
      showToast('Please select at least 1 yacht (with at least 1 hour option checked) first.', 'warning');
      return;
    }

    const previewModal = document.getElementById('quote-preview-modal');
    const previewBody = document.getElementById('quote-preview-body');
    if (!previewModal || !previewBody) return;

    const proposalHtml = buildQuoteProposalHtml(state);
    previewBody.innerHTML = `<div class="shadow-xl rounded-xl overflow-hidden bg-white" style="margin:0 auto;">${proposalHtml}</div>`;
    previewModal.style.zIndex = '10050';
    previewModal.classList.remove('hidden');

    const dlBtn = document.getElementById('download-quote-pdf-btn');
    if (dlBtn) {
      dlBtn.onclick = () => triggerPdfDownload(dlBtn);
    }
    const printBtn = document.getElementById('print-quote-pdf-btn');
    if (printBtn) {
      printBtn.onclick = () => openPrintQuoteFallback(buildQuoteProposalHtml(state), buildPdfFileName().replace(/\.pdf$/i, ''));
    }
    const copyWaBtn = document.getElementById('copy-quote-whatsapp-btn');
    if (copyWaBtn) {
      copyWaBtn.onclick = () => {
        const text = buildQuoteWhatsAppText(state);
        navigator.clipboard.writeText(text);
        showToast('✓ Copied WhatsApp quote message to clipboard!', 'success');
      };
    }
  }

  function renderSelectedBoatsCardsHtml() {
    if (state.selectedBoats.length === 0) {
      return `
        <div class="p-5 text-center border border-slate-200 rounded-2xl bg-slate-50 text-xs text-slate-500">
          No yachts selected yet. Click any yacht from the fleet picker above to add its hourly pricing table to this quote.
        </div>
      `;
    }

    const isMulti = state.selectedBoats.length > 1;
    const compareBoth = state.rateTier === 'both';

    return state.selectedBoats.map((entry, idx) => {
      const boat = entry.boat;
      const photo = getBoatPrimaryPhotoUrl(boat);

      const rowStateTruthy = 'bg-white border-slate-200';
      const rowStateFalsy = 'bg-slate-50 border-slate-200/60 opacity-60';

      const durationRowsHtml = entry.durations.map((d, dIdx) => `
        <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border ${d.enabled ? rowStateTruthy : rowStateFalsy}">
          <label class="flex items-center gap-2 cursor-pointer" style="min-width: 115px;">
            <input type="checkbox" class="qb-dur-toggle rounded text-secondary" data-boat-id="${escapeHtml(String(entry.boatId))}" data-dur-idx="${dIdx}" ${d.enabled ? 'checked' : ''} />
            <span class="font-bold text-xs text-slate-900">${escapeHtml(d.label)}</span>
          </label>
          ${compareBoth ? `
            <div class="text-[11px] font-mono text-slate-700 ml-auto">
              Wkday: <strong>${formatMoney(d.weekdayEffectiveTotal, true)}</strong> • Wkend: <strong>${formatMoney(d.weekendEffectiveTotal, true)}</strong>
            </div>
          ` : `
            <div class="flex items-center gap-2 ml-auto">
              <div class="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1" title="Pre-tax Charter Rate (Vessel + Captain)">
                <span class="text-[10px] font-bold text-slate-400">Pre-Tax $</span>
                <input type="number" step="1" min="0" value="${Math.round(d.charterSubtotal)}" data-boat-id="${escapeHtml(String(entry.boatId))}" data-dur-idx="${dIdx}" class="qb-dur-subtotal w-20 bg-transparent border-none p-0 text-right text-xs font-bold font-mono text-slate-900 focus:ring-0" />
              </div>
              <div class="text-right" style="min-width: 105px;">
                <span class="block text-xs font-extrabold font-mono text-slate-900">${formatMoney(d.effectiveClientTotal, true)}</span>
                <span class="block text-[10px] font-semibold text-sky-700">${state.includeTax ? 'w/ 7% tax' : 'pre-tax'}${state.showDeposit ? ` • ${formatMoney(d.depositAmount)} dep` : ''}</span>
              </div>
            </div>
          `}
        </div>
      `).join('');

      return `
        <div class="border border-slate-200 rounded-2xl bg-white shadow-2xs overflow-hidden">
          <div class="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0">
              ${photo ? `<img src="${escapeHtml(photo)}" alt="" class="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0" />` : ''}
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="px-2 py-0.5 rounded-md bg-[#0b1528] text-[#38bdf8] text-[10px] font-extrabold uppercase tracking-wider">
                    ${isMulti ? `Option ${idx + 1} (Separate Quote)` : 'Selected Yacht'}
                  </span>
                  ${boat.capacity ? `<span class="text-[10px] font-bold text-slate-500">Up to ${escapeHtml(String(boat.capacity))} Guests</span>` : ''}
                </div>
                <h4 class="font-bold text-sm text-slate-900 truncate mt-0.5">${escapeHtml(boat.name || 'Yacht')}</h4>
              </div>
            </div>
            <button type="button" class="qb-remove-boat-btn text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors cursor-pointer shrink-0" data-boat-id="${escapeHtml(String(entry.boatId))}" title="Remove Yacht from Quote">
              <span class="material-symbols-outlined text-base">delete</span>
            </button>
          </div>

          <div class="p-3 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-bold text-slate-600">Available Hour Options (check the hours you want the customer to choose from):</span>
              <button type="button" class="qb-add-custom-dur-btn text-[11px] font-bold text-secondary hover:underline cursor-pointer" data-boat-id="${escapeHtml(String(entry.boatId))}">+ Custom Hours</button>
            </div>
            <div class="space-y-1.5">${durationRowsHtml}</div>
            <input type="text" value="${escapeHtml(entry.note || '')}" data-boat-id="${escapeHtml(String(entry.boatId))}" placeholder="Optional note specific to ${escapeHtml(boat.name || 'this yacht')} (e.g. Jet ski included, Dock fee $100)..." class="qb-boat-note w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800" />
          </div>
        </div>
      `;
    }).join('');
  }

  function renderBoatPickerHtml() {
    const fleet = getSortedActiveFleet();
    const q = (state.boatSearchQuery || '').trim().toLowerCase();
    const selectedIds = new Set(state.selectedBoats.map(s => String(s.boatId)));

    const filtered = fleet.filter(b => {
      if (!q) return true;
      const hay = `${b.name || ''} ${b.length_ft || ''} ${b.location || ''} ${b.manufacturer || ''}`.toLowerCase();
      return hay.includes(q);
    });

    if (fleet.length === 0) {
      return `<div class="p-3 text-xs text-slate-400 text-center">Loading active yachts...</div>`;
    }
    if (filtered.length === 0) {
      return `<div class="p-3 text-xs text-slate-400 text-center">No yachts match "${escapeHtml(state.boatSearchQuery)}".</div>`;
    }

    return filtered.map(b => {
      const isSelected = selectedIds.has(String(b.id));
      const durs = Array.isArray(b.boat_prices) && b.boat_prices.length > 0
        ? [...b.boat_prices].map(p => Number(p.duration_hours)).filter(Boolean).sort((x, y) => x - y).map(h => `${h}h`).join('/')
        : 'Hourly';
      const btnStateClasses = isSelected
        ? 'bg-sky-50 border-sky-200 text-slate-900'
        : 'bg-white hover:bg-slate-50 border-slate-200/80 text-slate-700';
      const iconColorClass = isSelected ? 'text-secondary' : 'text-slate-300';
      return `
        <button type="button" data-boat-id="${escapeHtml(String(b.id))}" class="qb-toggle-fleet-boat w-full flex items-center justify-between gap-2 px-3 py-2 text-left rounded-xl border transition-all cursor-pointer ${btnStateClasses}">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-base ${iconColorClass}">${isSelected ? 'check_box' : 'check_box_outline_blank'}</span>
            <div class="min-w-0">
              <div class="font-bold text-xs truncate">${escapeHtml(b.name || 'Yacht')}</div>
              <div class="text-[10px] text-slate-500 truncate">${b.capacity ? `Up to ${b.capacity} guests • ` : ''}${escapeHtml(b.location || 'Miami')}</div>
            </div>
          </div>
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-mono text-[10px] font-bold shrink-0">${escapeHtml(durs)}</span>
        </button>
      `;
    }).join('');
  }

  function updateLivePreviewPanes() {
    const html = buildQuoteProposalHtml(state);
    const livePane = document.getElementById('standalone-quote-live-preview');
    if (livePane) {
      livePane.innerHTML = `<div class="bg-white rounded-2xl shadow-md border border-slate-200 overflow-x-auto">${html}</div>`;
    }
    const badgeEls = document.querySelectorAll('.qb-selected-count-badge');
    badgeEls.forEach(el => {
      const count = state.selectedBoats.length;
      el.textContent = count === 0 ? '0 Yachts Selected' : (count === 1 ? '1 Yacht Selected' : `${count} Yachts (Separate Pricing)`);
    });
  }

  function renderBuilderIntoContainer(containerEl, { compact = false } = {}) {
    if (!containerEl) return;

    const editingSavedBannerHtml = state.activeSavedQuoteId
      ? `
        <div class="p-3 rounded-2xl bg-sky-50 border border-sky-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded-md bg-[#0b1528] text-[#38bdf8] font-mono text-[11px] font-extrabold">${escapeHtml(state.activeSavedQuoteNumber || 'SAVED')}</span>
            <span class="font-bold text-slate-900">Editing Saved Quote${state.customerName ? ` for ${escapeHtml(state.customerName)}` : ''}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" class="qb-update-saved-btn px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer">Update Saved</button>
            <button type="button" class="qb-save-copy-btn px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-sky-200 text-slate-800 font-bold text-[11px] cursor-pointer">Save as Copy</button>
            <button type="button" class="qb-start-new-btn px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-bold text-[11px] cursor-pointer">+ New Blank</button>
          </div>
        </div>
      `
      : '';

    containerEl.innerHTML = `
      <div class="space-y-4">
        ${editingSavedBannerHtml}
        <div class="p-4 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-2xs">
          <div class="flex items-center justify-between gap-2">
            <h4 class="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base text-secondary">person</span> 1. Customer &amp; Charter Details
            </h4>
            <span class="qb-selected-count-badge px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[11px] font-bold">0 Yachts Selected</span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Customer Name</label>
              <input type="text" class="qb-input-cust-name w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900" placeholder="e.g. Sarah Jenkins" value="${escapeHtml(state.customerName)}" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Phone / WhatsApp</label>
              <input type="text" class="qb-input-cust-phone w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900" placeholder="(305) 555-0199" value="${escapeHtml(state.customerPhone)}" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Email (Optional)</label>
              <input type="email" class="qb-input-cust-email w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900" placeholder="client@email.com" value="${escapeHtml(state.customerEmail)}" />
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Target Date</label>
              <input type="date" class="qb-input-date w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900" value="${escapeHtml(state.charterDate)}" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Pricing Day Tier</label>
              <select class="qb-input-rate-tier w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800">
                <option value="auto" ${state.rateTier === 'auto' ? 'selected' : ''}>Auto (Match Date)</option>
                <option value="both" ${state.rateTier === 'both' ? 'selected' : ''}>Weekday &amp; Weekend</option>
                <option value="weekday" ${state.rateTier === 'weekday' ? 'selected' : ''}>Weekday (Mon–Thu)</option>
                <option value="friday" ${state.rateTier === 'friday' ? 'selected' : ''}>Friday Rates</option>
                <option value="saturday" ${state.rateTier === 'saturday' ? 'selected' : ''}>Saturday Rates</option>
                <option value="sunday" ${state.rateTier === 'sunday' ? 'selected' : ''}>Sunday Rates</option>
                <option value="nye_fireworks" ${state.rateTier === 'nye_fireworks' ? 'selected' : ''}>🎆 NYE Fireworks (Dec 31 • 6PM+ • 5×)</option>
              </select>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Preferred Time</label>
              <input type="text" class="qb-input-time w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900" placeholder="e.g. 12:00 PM or Flexible" value="${escapeHtml(state.startTime)}" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 mb-1">Guests</label>
              <input type="number" min="1" max="100" class="qb-input-guests w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono text-slate-900" value="${escapeHtml(String(state.guestCount || ''))}" />
            </div>
          </div>

          <div>
            <label class="block text-[11px] font-bold text-slate-600 mb-1">Custom Message / Note on PDF (Optional)</label>
            <input type="text" class="qb-input-note w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800" placeholder="e.g. Happy 30th Birthday! All options include captain, slow-cruise fuel, ice, water & floating mat." value="${escapeHtml(state.customNote)}" />
          </div>

          <div class="flex flex-wrap items-center gap-4 pt-1 text-xs">
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
              <input type="checkbox" class="qb-opt-tax rounded text-secondary" ${state.includeTax ? 'checked' : ''} />
              <span>Include 7% FL Tax &amp; Total</span>
            </label>
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
              <input type="checkbox" class="qb-opt-deposit rounded text-secondary" ${state.showDeposit ? 'checked' : ''} />
              <span>Show 50% Deposit Column</span>
            </label>
            <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
              <input type="checkbox" class="qb-opt-photos rounded text-secondary" ${state.showPhotos ? 'checked' : ''} />
              <span>Show Yacht Photos</span>
            </label>
          </div>
        </div>

        <div class="p-4 bg-white border border-slate-200 rounded-2xl space-y-3 shadow-2xs">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 class="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <span class="material-symbols-outlined text-base text-secondary">directions_boat</span> 2. Select 1 or More Yachts
              </h4>
              <p class="text-[11px] text-slate-500 mt-0.5">Select multiple yachts to compare — each yacht gets its own separate hourly pricing table on the PDF.</p>
            </div>
            ${state.selectedBoats.length > 0 ? `
              <button type="button" class="qb-clear-boats-btn text-[11px] font-bold text-slate-500 hover:text-red-600 cursor-pointer self-end sm:self-auto">Clear Selection</button>
            ` : ''}
          </div>

          <div class="relative">
            <span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-base">search</span>
            <input type="text" class="qb-fleet-search w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800" placeholder="Search fleet by size (e.g. 50 FT), yacht name, or marina..." value="${escapeHtml(state.boatSearchQuery)}" />
          </div>

          <div class="qb-fleet-picker-list grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1 custom-scrollbar">
            ${renderBoatPickerHtml()}
          </div>
        </div>

        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <h4 class="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base text-secondary">schedule</span> 3. Hourly Pricing Per Selected Yacht
            </h4>
          </div>
          <div class="qb-selected-boats-cards space-y-3">
            ${renderSelectedBoatsCardsHtml()}
          </div>
        </div>

        <div class="p-4 bg-[#0b1528] text-white rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
          <div>
            <h4 class="font-bold text-sm text-white flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base text-[#38bdf8]">picture_as_pdf</span> Save &amp; Export Proposal PDF
            </h4>
            <p class="text-[11px] text-slate-300">Downloading a PDF automatically saves it to your Sent Quotes list.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="qb-save-quote-btn px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm">bookmark_added</span> ${state.activeSavedQuoteId ? 'Update Saved' : 'Save Quote'}
            </button>
            <button type="button" class="qb-copy-wa-btn px-3.5 py-2.5 bg-slate-800 hover:opacity-90 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm text-emerald-400">chat</span> Copy Text
            </button>
            <button type="button" class="qb-preview-pdf-btn px-3.5 py-2.5 bg-slate-800 hover:opacity-90 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm text-[#38bdf8]">visibility</span> Preview
            </button>
            <button type="button" class="qb-download-pdf-btn px-4 py-2.5 bg-sky-500 hover:bg-sky-400 text-[#0b1528] font-extrabold text-xs rounded-xl shadow transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm">download</span> Download PDF
            </button>
          </div>
        </div>
      </div>
    `;

    bindContainerEvents(containerEl, { compact });
    updateLivePreviewPanes();
  }

  function rerenderAllBuilderContainers() {
    const pageContainer = document.getElementById('standalone-quote-builder-controls');
    const modalContainer = document.getElementById('booking-quote-builder-mount');
    if (pageContainer) renderBuilderIntoContainer(pageContainer, { compact: false });
    if (modalContainer) renderBuilderIntoContainer(modalContainer, { compact: true });
    updateLivePreviewPanes();
    renderSavedQuotesHistoryPanel();
  }

  function bindContainerEvents(containerEl) {
    const syncField = (selector, prop, onAfterChange = null) => {
      const el = containerEl.querySelector(selector);
      if (!el) return;
      el.addEventListener('input', () => {
        state[prop] = el.value;
        if (onAfterChange) onAfterChange();
        updateLivePreviewPanes();
      });
    };

    syncField('.qb-input-cust-name', 'customerName');
    syncField('.qb-input-cust-phone', 'customerPhone');
    syncField('.qb-input-cust-email', 'customerEmail');
    syncField('.qb-input-time', 'startTime');
    containerEl.querySelector('.qb-input-time')?.addEventListener('change', () => {
      if (/^\d{4}-12-31$/.test(String(state.charterDate || '').trim()) && state.rateTier === 'auto') {
        refreshAllSelectedBoatDurations(false);
        rerenderAllBuilderContainers();
      }
    });
    syncField('.qb-input-guests', 'guestCount');
    syncField('.qb-input-note', 'customNote');

    containerEl.querySelector('.qb-update-saved-btn')?.addEventListener('click', (e) => {
      saveCurrentQuote({ status: state.activeSavedQuoteStatus || 'sent', saveAsCopy: false, btnEl: e.currentTarget });
    });
    containerEl.querySelector('.qb-save-copy-btn')?.addEventListener('click', (e) => {
      saveCurrentQuote({ status: 'sent', saveAsCopy: true, btnEl: e.currentTarget });
    });
    containerEl.querySelector('.qb-start-new-btn')?.addEventListener('click', () => resetToBlankQuote());

    const dateInput = containerEl.querySelector('.qb-input-date');
    if (dateInput) {
      dateInput.addEventListener('change', () => {
        state.charterDate = dateInput.value;
        refreshAllSelectedBoatDurations(false);
        rerenderAllBuilderContainers();
      });
    }

    const tierSelect = containerEl.querySelector('.qb-input-rate-tier');
    if (tierSelect) {
      tierSelect.addEventListener('change', () => {
        state.rateTier = tierSelect.value;
        refreshAllSelectedBoatDurations(false);
        rerenderAllBuilderContainers();
      });
    }

    const bindCheckboxOpt = (selector, prop, recompute = false) => {
      const cb = containerEl.querySelector(selector);
      if (!cb) return;
      cb.addEventListener('change', () => {
        state[prop] = cb.checked;
        if (recompute) refreshAllSelectedBoatDurations(true);
        rerenderAllBuilderContainers();
      });
    };
    bindCheckboxOpt('.qb-opt-tax', 'includeTax', true);
    bindCheckboxOpt('.qb-opt-deposit', 'showDeposit', false);
    bindCheckboxOpt('.qb-opt-photos', 'showPhotos', false);

    const searchInput = containerEl.querySelector('.qb-fleet-search');
    const pickerList = containerEl.querySelector('.qb-fleet-picker-list');
    if (searchInput && pickerList) {
      searchInput.addEventListener('input', () => {
        state.boatSearchQuery = searchInput.value;
        pickerList.innerHTML = renderBoatPickerHtml();
        bindFleetPickerButtons(containerEl);
      });
    }

    bindFleetPickerButtons(containerEl);

    const clearBtn = containerEl.querySelector('.qb-clear-boats-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.selectedBoats = [];
        rerenderAllBuilderContainers();
      });
    }

    containerEl.querySelectorAll('.qb-remove-boat-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        removeBoatFromQuote(btn.dataset.boatId);
        rerenderAllBuilderContainers();
      });
    });

    containerEl.querySelectorAll('.qb-dur-toggle').forEach(cb => {
      cb.addEventListener('change', () => {
        const entry = state.selectedBoats.find(s => String(s.boatId) === String(cb.dataset.boatId));
        const idx = Number(cb.dataset.durIdx);
        if (entry && entry.durations[idx]) {
          entry.durations[idx].enabled = cb.checked;
          rerenderAllBuilderContainers();
        }
      });
    });

    containerEl.querySelectorAll('.qb-dur-subtotal').forEach(inp => {
      inp.addEventListener('change', () => {
        const entry = state.selectedBoats.find(s => String(s.boatId) === String(inp.dataset.boatId));
        const idx = Number(inp.dataset.durIdx);
        if (entry && entry.durations[idx]) {
          const updated = recomputeDurationRowFromSubtotal(
            entry.durations[idx],
            parseFloat(inp.value) || 0,
            state.includeTax
          );
          updated.manualOverride = true;
          entry.durations[idx] = updated;
          rerenderAllBuilderContainers();
        }
      });
    });

    containerEl.querySelectorAll('.qb-boat-note').forEach(inp => {
      inp.addEventListener('input', () => {
        const entry = state.selectedBoats.find(s => String(s.boatId) === String(inp.dataset.boatId));
        if (entry) {
          entry.note = inp.value;
          updateLivePreviewPanes();
        }
      });
    });

    containerEl.querySelectorAll('.qb-add-custom-dur-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = state.selectedBoats.find(s => String(s.boatId) === String(btn.dataset.boatId));
        if (!entry) return;
        const hrsRaw = window.prompt(`Enter duration in hours to add for ${entry.boat?.name || 'this yacht'} (e.g. 5):`, '5');
        const hrs = parseFloat(hrsRaw);
        if (!hrs || hrs <= 0) return;
        const rateRaw = window.prompt(`Enter pre-tax charter rate (Vessel + Captain) for ${hrs} Hours ($):`, '1800');
        const sub = parseFloat(rateRaw);
        if (isNaN(sub) || sub <= 0) return;

        const captRate = parseFloat(entry.boat?.captain_hourly_rate) || 0;
        const captFee = Math.min(sub, roundMoney(captRate * hrs));
        const newRow = buildDurationRowObject({
          durationHours: hrs,
          durationLabel: `${hrs} Hours`,
          vesselPrice: Math.max(0, roundMoney(sub - captFee)),
          captainRate: captRate,
          captainFee: captFee,
          charterSubtotal: sub,
          weekdaySubtotal: sub,
          weekendSubtotal: sub,
          isPopular: false,
          enabled: true,
          includeTax: state.includeTax
        });
        newRow.manualOverride = true;
        entry.durations.push(newRow);
        entry.durations.sort((a, b) => a.durationHours - b.durationHours);
        rerenderAllBuilderContainers();
      });
    });

    containerEl.querySelector('.qb-save-quote-btn')?.addEventListener('click', (e) => {
      saveCurrentQuote({ status: state.activeSavedQuoteStatus || 'sent', btnEl: e.currentTarget });
    });
    containerEl.querySelector('.qb-preview-pdf-btn')?.addEventListener('click', () => openPreviewModal());
    containerEl.querySelector('.qb-download-pdf-btn')?.addEventListener('click', (e) => triggerPdfDownload(e.currentTarget));
    containerEl.querySelector('.qb-copy-wa-btn')?.addEventListener('click', () => {
      const text = buildQuoteWhatsAppText(state);
      if (!text) {
        showToast('Select at least 1 yacht first to copy quote pricing.', 'warning');
        return;
      }
      navigator.clipboard.writeText(text);
      showToast('✓ Copied WhatsApp quote pricing summary!', 'success');
    });
  }

  function bindFleetPickerButtons(containerEl) {
    containerEl.querySelectorAll('.qb-toggle-fleet-boat').forEach(btn => {
      btn.addEventListener('click', () => {
        const boatId = btn.dataset.boatId;
        const already = state.selectedBoats.some(s => String(s.boatId) === String(boatId));
        if (already) removeBoatFromQuote(boatId);
        else addBoatToQuote(boatId);
        rerenderAllBuilderContainers();
      });
    });
  }

  async function syncFromBookingModalForm({ resetBoats = true } = {}) {
    if (typeof ensureBoatsLoaded === 'function') {
      await ensureBoatsLoaded();
    }

    const custName = document.getElementById('book-cust-name')?.value?.trim() || '';
    const custPhone = document.getElementById('book-cust-phone')?.value?.trim() || '';
    const custEmail = document.getElementById('book-cust-email')?.value?.trim() || '';
    const dateVal = document.getElementById('book-date')?.value || '';
    const timeVal = document.getElementById('book-time')?.value?.trim() || '';
    const guestsVal = document.getElementById('book-guests')?.value || '';
    const notesVal = document.getElementById('book-notes')?.value?.trim() || '';
    const boatId = document.getElementById('book-boat-select')?.value || '';

    if (resetBoats) {
      state.activeSavedQuoteId = '';
      state.activeSavedQuoteNumber = '';
      state.activeSavedQuoteStatus = 'sent';
    }

    if (custName) state.customerName = custName;
    if (custPhone) state.customerPhone = custPhone;
    if (custEmail) state.customerEmail = custEmail;
    if (dateVal) state.charterDate = dateVal;
    if (timeVal) state.startTime = timeVal;
    if (guestsVal) state.guestCount = guestsVal;
    if (notesVal) state.customNote = notesVal;

    if (resetBoats) {
      state.selectedBoats = [];
      if (boatId) addBoatToQuote(boatId);
    } else if (boatId && state.selectedBoats.length === 0) {
      addBoatToQuote(boatId);
    }

    refreshAllSelectedBoatDurations(false);
    rerenderAllBuilderContainers();
  }

  async function mountStandaloneSection() {
    if (typeof ensureBoatsLoaded === 'function') {
      await ensureBoatsLoaded();
    }
    bindSavedQuotesToolbarOnce();
    refreshAllSelectedBoatDurations(true);
    rerenderAllBuilderContainers();
    if (!savedQuotesLoadedOnce) {
      refreshSavedQuotesFromServer();
    }
  }

  return {
    getState: () => state,
    mountStandaloneSection,
    syncFromBookingModalForm,
    openPreviewModal,
    triggerPdfDownload,
    saveCurrentQuote,
    resetToBlankQuote,
    refreshSavedQuotesFromServer,
    rerenderAllBuilderContainers,
    addBoatToQuote
  };
}
