/**
 * YRSF — Multi-Boat & Multi-Hour Customer Quote PDF Builder
 * ==========================================================
 * Allows the admin to:
 *  1. Select 1 or more yachts in a single customer proposal.
 *  2. Automatically load ALL available duration/hour pricing options for each boat
 *     (e.g. 2, 3, 4, 6, 8 hours) so the customer can compare durations and choose.
 *  3. Keep every boat's pricing table 100% separate when 2+ boats are included
 *     (never summing multiple boats into a single combined grand total).
 *  4. Preview live and export a reliable, CORS-safe branded PDF + Print/WhatsApp summary.
 */

import { escapeHtml } from '../utils/dom.js';
import { fetchAdminImageDataUrl } from '../services/admin-ai-cloud.js';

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

export function resolveDayKeyFromConfig(charterDate = '', rateTier = 'auto') {
  if (rateTier && rateTier !== 'auto' && rateTier !== 'both') {
    if (rateTier === 'weekday') return { dayKey: 'price_wed', label: 'Weekday (Mon–Thu) Rates' };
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
      return {
        dayKey: DAY_KEYS[dow] || 'price',
        label: `${DAY_LABELS[dow]} Rates (${formatDisplayDate(charterDate)})`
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

  // Fallback to first positive day column on the row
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

/**
 * Computes all available duration pricing rows for a single yacht.
 * Each row has:
 *  - durationHours (e.g. 4, 6, 8)
 *  - label (e.g. "4 Hours")
 *  - vesselPrice (retail vessel portion before tax)
 *  - captainFee (captainHourlyRate * durationHours)
 *  - charterSubtotal (vesselPrice + captainFee — i.e. retail pre-tax rate)
 *  - weekdaySubtotal / weekendSubtotal (when rateTier === 'both')
 *  - taxAmount (7% FL tax)
 *  - totalWithTax (charterSubtotal + taxAmount)
 *  - depositAmount (50% of effective total)
 */
export function extractBoatDurationOptions(boat, {
  charterDate = '',
  rateTier = 'auto',
  includeTax = true
} = {}) {
  if (!boat) return [];
  const captainRate = parseFloat(boat.captain_hourly_rate) || 0;
  const boatHourlyRate = parseFloat(boat.boat_hourly_rate || boat.hourly_rate || boat.price_per_hour) || 0;
  const minDur = Math.max(2, parseInt(boat.minimum_charter_duration, 10) || 4);
  const { dayKey } = resolveDayKeyFromConfig(charterDate, rateTier);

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
      const charterSubtotal = roundMoney((baseBoat || weekdayBase || weekendBase) + captFee);
      const weekdaySubtotal = roundMoney(weekdayBase + captFee);
      const weekendSubtotal = roundMoney(weekendBase + captFee);

      rowsByHours.set(hrs, buildDurationRowObject({
        durationHours: hrs,
        durationLabel: p.duration_label || `${hrs} Hours`,
        vesselPrice: roundMoney(baseBoat || weekdayBase || weekendBase),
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
        const subtotal = roundMoney(baseBoat + captFee);
        rowsByHours.set(hrs, buildDurationRowObject({
          durationHours: hrs,
          durationLabel: `${hrs} Hours`,
          vesselPrice: roundMoney(baseBoat),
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

  // 3. Fallback: boat_hourly_rate across standard charter durations (4, 6, 8 hrs)
  if (rowsByHours.size === 0 && (boatHourlyRate > 0 || parseFloat(boat.price) > 0)) {
    const defaultDurs = [2, 3, 4, 6, 8].filter(h => h >= minDur);
    const dursToUse = defaultDurs.length > 0 ? defaultDurs : [4, 6, 8];
    for (const hrs of dursToUse) {
      const baseBoat = boatHourlyRate > 0
        ? roundMoney(boatHourlyRate * hrs)
        : roundMoney(parseFloat(boat.price) || 0);
      if (baseBoat <= 0) continue;
      const captFee = roundMoney(captainRate * hrs);
      const subtotal = roundMoney(baseBoat + captFee);
      rowsByHours.set(hrs, buildDurationRowObject({
        durationHours: hrs,
        durationLabel: `${hrs} Hours`,
        vesselPrice: baseBoat,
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
 * Generates pure, self-styled HTML for the Customer Quote Proposal PDF.
 * Every selected boat is rendered as its own independent option card with its own
 * duration/hours pricing table — boats are NEVER combined into one summed price.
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
            s => `<span style="display:inline-block; padding:3px 9px; border-radius:999px; background:#f1f5f9; color:#0f172a; font-size:10.5px; font-weight:700; margin-right:5px;">${escapeHtml(s)}</span>`
          )
          .join('');

        let tableHeaderHtml = '';
        let tableRowsHtml = '';

        if (compareWeekdayWeekend) {
          tableHeaderHtml = `
            <tr style="background:#0b1528; color:#ffffff;">
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:left;">Duration</th>
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">Weekday (Mon–Thu)${includeTax ? ' Total' : ''}</th>
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">Weekend (Fri–Sun)${includeTax ? ' Total' : ''}</th>
              ${showDeposit ? `<th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">50% Deposit</th>` : ''}
            </tr>
          `;
          tableRowsHtml = enabledDurations.map((d, rIdx) => {
            const zebra = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
            const depRange = d.weekdayDeposit === d.weekendDeposit
              ? formatMoney(d.weekdayDeposit, true)
              : `${formatMoney(d.weekdayDeposit)} – ${formatMoney(d.weekendDeposit)}`;
            return `
              <tr style="background:${zebra}; border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 12px; font-size:13px; font-weight:800; color:#0f172a;">
                  ${escapeHtml(d.label)}
                  ${d.isPopular ? `<span style="margin-left:6px; padding:2px 6px; border-radius:4px; background:#e0f2fe; color:#0369a1; font-size:9.5px; font-weight:800; text-transform:uppercase;">Popular</span>` : ''}
                  <span style="display:block; font-size:10.5px; font-weight:500; color:#64748b; margin-top:1px;">Includes Vessel &amp; Licensed Captain</span>
                </td>
                <td style="padding:10px 12px; font-size:13.5px; font-weight:800; color:#0f172a; text-align:right;">
                  ${formatMoney(d.weekdayEffectiveTotal, true)}
                  ${includeTax ? `<span style="display:block; font-size:10px; font-weight:500; color:#64748b;">(${formatMoney(d.weekdaySubtotal)} + 7% tax)</span>` : ''}
                </td>
                <td style="padding:10px 12px; font-size:13.5px; font-weight:800; color:#0b1528; text-align:right;">
                  ${formatMoney(d.weekendEffectiveTotal, true)}
                  ${includeTax ? `<span style="display:block; font-size:10px; font-weight:500; color:#64748b;">(${formatMoney(d.weekendSubtotal)} + 7% tax)</span>` : ''}
                </td>
                ${showDeposit ? `<td style="padding:10px 12px; font-size:12.5px; font-weight:700; color:#0284c7; text-align:right;">${depRange}</td>` : ''}
              </tr>
            `;
          }).join('');
        } else {
          tableHeaderHtml = `
            <tr style="background:#0b1528; color:#ffffff;">
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:left;">Charter Duration</th>
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">Charter Rate</th>
              ${includeTax ? `<th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">7% FL Tax</th>` : ''}
              <th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">${includeTax ? 'Total Price' : 'Charter Total'}</th>
              ${showDeposit ? `<th style="padding:9px 12px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; text-align:right;">50% Deposit</th>` : ''}
            </tr>
          `;
          tableRowsHtml = enabledDurations.map((d, rIdx) => {
            const zebra = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
            const subBreakdown = d.captainFee > 0
              ? `Vessel ${formatMoney(d.vesselPrice)} + Captain ${formatMoney(d.captainFee)}`
              : 'Includes Vessel & Licensed Captain';
            return `
              <tr style="background:${zebra}; border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 12px; font-size:13px; font-weight:800; color:#0f172a;">
                  ${escapeHtml(d.label)}
                  ${d.isPopular ? `<span style="margin-left:6px; padding:2px 6px; border-radius:4px; background:#e0f2fe; color:#0369a1; font-size:9.5px; font-weight:800; text-transform:uppercase;">Popular</span>` : ''}
                  <span style="display:block; font-size:10.5px; font-weight:500; color:#64748b; margin-top:1px;">${escapeHtml(subBreakdown)}</span>
                </td>
                <td style="padding:10px 12px; font-size:12.5px; font-weight:700; color:#334155; text-align:right;">${formatMoney(d.charterSubtotal, true)}</td>
                ${includeTax ? `<td style="padding:10px 12px; font-size:12px; font-weight:600; color:#64748b; text-align:right;">${formatMoney(d.taxAmount, true)}</td>` : ''}
                <td style="padding:10px 12px; font-size:14px; font-weight:800; color:#0b1528; text-align:right;">${formatMoney(d.effectiveClientTotal, true)}</td>
                ${showDeposit ? `<td style="padding:10px 12px; font-size:12.5px; font-weight:800; color:#0284c7; text-align:right;">${formatMoney(d.depositAmount, true)}</td>` : ''}
              </tr>
            `;
          }).join('');
        }

        const boatCustomNote = String(entry.note || '').trim();

        return `
          <div class="pdf-yacht-card" style="page-break-inside:avoid; break-inside:avoid; border:1.5px solid #cbd5e1; border-radius:14px; overflow:hidden; margin-bottom:20px; background:#ffffff;">
            <!-- Yacht Card Header -->
            <div style="display:flex; gap:16px; padding:16px; background:#f8fafc; border-bottom:1px solid #e2e8f0; align-items:center;">
              ${photoUrl ? `
                <div style="width:136px; height:96px; border-radius:10px; overflow:hidden; flex-shrink:0; background:#0b1528; border:1px solid #cbd5e1;">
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

            <!-- Included Highlights Strip -->
            <div style="padding:9px 16px; background:#ffffff; border-bottom:1px solid #f1f5f9; font-size:11px; color:#334155;">
              <strong style="color:#0f172a; text-transform:uppercase; font-size:10px; letter-spacing:0.5px; margin-right:6px;">Included Aboard:</strong>
              ${includedItems.map(item => escapeHtml(item)).join('  •  ')}
            </div>

            <!-- Hourly Duration Pricing Table for THIS Boat Only -->
            <div style="padding:14px 16px 14px 16px;">
              <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                <span style="font-size:11px; font-weight:800; color:#0b1528; text-transform:uppercase; letter-spacing:0.6px;">
                  Choose Your Charter Duration — ${escapeHtml(boatTitle)}
                </span>
                ${!includeTax ? `<span style="font-size:10.5px; color:#64748b; font-weight:600;">*7% FL sales tax applies at booking</span>` : ''}
              </div>
              <table style="width:100%; border-collapse:collapse; border:1px solid #e2e8f0; border-radius:8px; overflow:hidden;">
                <thead>${tableHeaderHtml}</thead>
                <tbody>${tableRowsHtml}</tbody>
              </table>
              ${boatCustomNote ? `<p style="margin:8px 0 0 0; font-size:11.5px; color:#334155; background:#f0f9ff; border:1px solid #bae6fd; padding:7px 10px; border-radius:8px;"><strong>Note for ${escapeHtml(boatTitle)}:</strong> ${escapeHtml(boatCustomNote)}</p>` : ''}
            </div>
          </div>
        `;
      }).join('');

  return `
    <div id="yrsf-quote-pdf-document" style="width:794px; max-width:100%; background:#ffffff; color:#0f172a; padding:34px 36px; font-family:'Helvetica Neue', Arial, Helvetica, sans-serif; box-sizing:border-box; line-height:1.4;">
      <!-- Top Branded Header -->
      <div style="display:flex; justify-content:space-between; align-items:flex-start; padding-bottom:18px; margin-bottom:20px; border-bottom:3px solid #0b1528;">
        <div>
          <img src="/img/logo-wide.png" alt="Yacht Rentals of South Florida" style="height:44px; width:auto; object-fit:contain; margin-bottom:10px; display:block;" />
          <div style="font-size:19px; font-weight:900; color:#0b1528; letter-spacing:0.4px;">${escapeHtml(headerTitle)}</div>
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

      <!-- Client & Charter Summary Box -->
      <div class="pdf-avoid-break" style="display:flex; justify-content:space-between; gap:16px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:14px 18px; margin-bottom:16px;">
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

      <!-- Intro & Optional Concierge Note -->
      <p style="margin:0 0 14px 0; font-size:12.5px; color:#334155;">
        ${escapeHtml(introText)}
      </p>
      ${customNote ? `
        <div class="pdf-avoid-break" style="margin:0 0 16px 0; padding:11px 14px; background:#f0f9ff; border-left:4px solid #0284c7; border-radius:8px; font-size:12px; color:#0f172a;">
          <strong>Concierge Note:</strong> ${escapeHtml(customNote)}
        </div>
      ` : ''}

      <!-- Per-Yacht Separate Option Cards -->
      ${yachtCardsHtml}

      <!-- How to Reserve & Terms Footer -->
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

/**
 * Generates a clean text / WhatsApp message summary with each boat's separate hourly pricing.
 */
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

// ─── Image Inlining & Bulletproof PDF Export Helpers ─────────────────────────

const _inlinedImageCache = new Map();

async function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

async function resolveImageAsDataUrl(rawSrc, { supabase } = {}) {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  if (rawSrc.startsWith('data:image/')) return rawSrc;
  if (_inlinedImageCache.has(rawSrc)) return _inlinedImageCache.get(rawSrc);

  // 1. Try direct browser CORS/same-origin fetch first (works for /img/logo-wide.png, /api/boat-image, Supabase storage)
  try {
    const absUrl = rawSrc.startsWith('/') ? `${window.location.origin}${rawSrc}` : rawSrc;
    const res = await fetch(absUrl, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob && blob.type && blob.type.startsWith('image/')) {
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl) {
          _inlinedImageCache.set(rawSrc, dataUrl);
          return dataUrl;
        }
      }
    }
  } catch {}

  // 2. Server-side image_data_url proxy fallback (handles Google Drive lh3.googleusercontent.com etc.)
  if (/^https?:\/\//i.test(rawSrc)) {
    const proxied = await fetchAdminImageDataUrl(rawSrc, { supabase });
    if (proxied) {
      _inlinedImageCache.set(rawSrc, proxied);
      return proxied;
    }
  }

  return '';
}

async function inlineImagesInsideElement(rootEl, { supabase } = {}) {
  const imgs = Array.from(rootEl.querySelectorAll('img'));
  await Promise.all(imgs.map(async (img) => {
    const src = img.getAttribute('src') || '';
    if (!src || src.startsWith('data:image/')) return;
    const dataUrl = await resolveImageAsDataUrl(src, { supabase });
    if (dataUrl) {
      img.setAttribute('src', dataUrl);
      img.removeAttribute('crossorigin');
    } else {
      // Prevent tainted canvas or broken image icon in PDF
      const wrapper = img.parentElement;
      if (wrapper && wrapper.style && wrapper.style.width === '136px') {
        wrapper.style.display = 'none';
      } else {
        img.style.display = 'none';
      }
    }
  }));

  // Wait for decoded images
  await Promise.all(imgs.map(img => {
    if (img.style.display === 'none') return Promise.resolve();
    if (typeof img.decode === 'function') {
      return img.decode().catch(() => {});
    }
    return Promise.resolve();
  }));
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
    @page { size: letter portrait; margin: 0.35in; }
    html, body { margin: 0; padding: 0; background: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    #yrsf-quote-pdf-document { margin: 0 auto !important; padding: 12px 16px !important; width: 100% !important; max-width: 780px !important; }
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

export async function exportProposalHtmlToPdf(proposalHtml, {
  fileName = 'YRSF_Charter_Quote.pdf',
  supabase,
  onStatus = () => {}
} = {}) {
  if (typeof window.html2pdf === 'undefined') {
    onStatus('Opening Print / Save as PDF...');
    openPrintQuoteFallback(proposalHtml, fileName.replace(/\.pdf$/i, ''));
    return { ok: true, mode: 'print_fallback' };
  }

  onStatus('Preparing high-resolution photos & layout...');

  // Stage inside a visible, un-scrolled 794px viewport container so html2canvas never clips scrolled modals
  const stageOverlay = document.createElement('div');
  stageOverlay.id = 'yrsf-pdf-render-stage';
  stageOverlay.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'width:794px',
    'background:#ffffff',
    'z-index:-1',
    'opacity:1',
    'pointer-events:none',
    'overflow:visible'
  ].join(';');
  stageOverlay.innerHTML = proposalHtml;
  document.body.appendChild(stageOverlay);

  try {
    const docEl = stageOverlay.querySelector('#yrsf-quote-pdf-document') || stageOverlay;
    await inlineImagesInsideElement(docEl, { supabase });
    await new Promise(r => requestAnimationFrame(() => setTimeout(r, 60)));

    onStatus('Rendering PDF pages...');
    const opt = {
      margin: [0.28, 0.28, 0.28, 0.28],
      filename: fileName,
      image: { type: 'jpeg', quality: 0.96 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        width: 794,
        windowWidth: 794,
        scrollX: 0,
        scrollY: 0
      },
      pagebreak: {
        mode: ['css', 'legacy'],
        avoid: ['.pdf-yacht-card', '.pdf-avoid-break']
      },
      jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' }
    };

    const worker = window.html2pdf().set(opt).from(docEl);
    const pdfBlob = await worker.outputPdf('blob');

    if (!pdfBlob || pdfBlob.size < 1200) {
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

    return { ok: true, mode: 'html2pdf_blob', bytes: pdfBlob.size };
  } catch (err) {
    console.warn('[quote-pdf-builder] html2pdf failed, opening native Print-to-PDF fallback:', err);
    openPrintQuoteFallback(proposalHtml, fileName.replace(/\.pdf$/i, ''));
    return { ok: true, mode: 'print_fallback', warning: err.message };
  } finally {
    stageOverlay.remove();
  }
}

// ─── Interactive Admin Quote Builder Controller ──────────────────────────────

export function initQuotePdfBuilder({
  supabase,
  getBoatsList,
  ensureBoatsLoaded,
  showToast = () => {}
} = {}) {
  const state = {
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
    selectedBoats: [] // [{ boatId, boat, note, durations: [...] }]
  };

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

  function refreshAllSelectedBoatDurations(preserveManualOverrides = false) {
    state.selectedBoats = state.selectedBoats.map(entry => {
      const freshBoat = findBoatById(entry.boatId) || entry.boat;
      const freshDurations = extractBoatDurationOptions(freshBoat, {
        charterDate: state.charterDate,
        rateTier: state.rateTier,
        includeTax: state.includeTax
      });

      if (!preserveManualOverrides) {
        // Keep enabled toggles if same duration exists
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
    const prefix = state.selectedBoats.length > 1 ? 'YRSF_Multi_Yacht_Quote' : 'YRSF_Yacht_Quote';
    return `${prefix}_${cleanCust}.pdf`;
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
      const html = buildQuoteProposalHtml(state);
      const fileName = buildPdfFileName();
      const res = await exportProposalHtmlToPdf(html, {
        fileName,
        supabase,
        onStatus: (msg) => {
          if (btnEl) btnEl.innerHTML = `<span class="admin-spinner w-4 h-4"></span> ${escapeHtml(msg)}`;
        }
      });
      if (res.mode === 'html2pdf_blob') {
        showToast(`✓ Downloaded ${fileName}!`, 'success');
      } else {
        showToast('Opened Print / Save as PDF window.', 'info');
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
    previewBody.innerHTML = `<div class="shadow-xl rounded-xl overflow-hidden bg-white">${proposalHtml}</div>`;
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

  function renderSelectedBoatsCardsHtml(prefix) {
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

      const durationRowsHtml = entry.durations.map((d, dIdx) => `
        <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border ${d.enabled ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200/60 opacity-60'}">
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
      return `
        <button type="button" data-boat-id="${escapeHtml(String(b.id))}" class="qb-toggle-fleet-boat w-full flex items-center justify-between gap-2 px-3 py-2 text-left rounded-xl border transition-all cursor-pointer ${btnStateClasses}">
          <div class="flex items-center gap-2 min-w-0">
            <span class="material-symbols-outlined text-base ${isSelected ? 'text-secondary' : 'text-slate-300'}">${isSelected ? 'check_box' : 'check_box_outline_blank'}</span>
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
    const prefix = compact ? 'modal-qb' : 'page-qb';

    containerEl.innerHTML = `
      <div class="space-y-4">
        <!-- 1. Customer & Trip Context -->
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

        <!-- 2. Select 1 or More Yachts -->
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

        <!-- 3. Per-Boat Separate Hourly Pricing Tables -->
        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <h4 class="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base text-secondary">schedule</span> 3. Hourly Pricing Per Selected Yacht
            </h4>
          </div>
          <div class="qb-selected-boats-cards space-y-3">
            ${renderSelectedBoatsCardsHtml(prefix)}
          </div>
        </div>

        <!-- 4. Export / Preview Actions Bar -->
        <div class="p-4 bg-[#0b1528] text-white rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
          <div>
            <h4 class="font-bold text-sm text-white flex items-center gap-1.5">
              <span class="material-symbols-outlined text-base text-[#38bdf8]">picture_as_pdf</span> Export Customer Proposal PDF
            </h4>
            <p class="text-[11px] text-slate-300">Each yacht's hourly pricing options are shown separately so your customer can pick their favorite.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="qb-copy-wa-btn px-3.5 py-2.5 bg-slate-800 hover:opacity-90 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm text-emerald-400">chat</span> Copy Text
            </button>
            <button type="button" class="qb-preview-pdf-btn px-4 py-2.5 bg-slate-800 hover:opacity-90 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm text-[#38bdf8]">visibility</span> Preview
            </button>
            <button type="button" class="qb-download-pdf-btn px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-[#0b1528] font-extrabold text-xs rounded-xl shadow transition-all flex items-center gap-1.5 cursor-pointer">
              <span class="material-symbols-outlined text-sm">download</span> Download PDF Quote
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
  }

  function bindContainerEvents(containerEl, { compact }) {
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
    syncField('.qb-input-guests', 'guestCount');
    syncField('.qb-input-note', 'customNote');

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
    refreshAllSelectedBoatDurations(true);
    rerenderAllBuilderContainers();
  }

  return {
    getState: () => state,
    mountStandaloneSection,
    syncFromBookingModalForm,
    openPreviewModal,
    triggerPdfDownload,
    rerenderAllBuilderContainers,
    addBoatToQuote
  };
}
