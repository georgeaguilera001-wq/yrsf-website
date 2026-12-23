/**
 * YRSF — Official Charter Confirmation & Receipt PDF Generator (Pure Node.js PDF 1.4)
 * ===================================================================================
 * Generates a crisp, multi-section US Letter (612 x 792 pt) native vector PDF binary
 * (`Content-Type: application/pdf`) with zero external dependencies, instant <15ms
 * serverless execution, and <15KB file size for fast SMS/MMS & mobile loading.
 */

const DEFAULT_MARINA_ADDRESS = '201 NW South River Dr, Miami, FL 33128';
const NYE_FIREWORKS_MULTIPLIER = 5;
const NYE_FIREWORKS_START_MINS = 18 * 60; // 6:00 PM onward on Dec 31

function roundCent(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseStartTimeToMins(timeStr) {
  if (!timeStr) return null;
  const clean = String(timeStr).trim();
  const m12 = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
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
    return parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
  }
  return null;
}

function isNyeFireworksCharter(bookingDateStr, startTimeStr) {
  const dateClean = String(bookingDateStr || '').split('T')[0].trim();
  if (!/^\d{4}-12-31$/.test(dateClean)) return false;
  const mins = parseStartTimeToMins(startTimeStr);
  return mins !== null && mins >= NYE_FIREWORKS_START_MINS;
}

/**
 * Computes the yacht's standard undiscounted pre-tax charter rate (baseBoatPrice + captainTotal)
 * for the given date, start time (incl. 5x NYE Fireworks), and duration.
 */
function computeStandardBoatCharterRate(boat, bookingDateStr, durationHours, startTimeStr = '', fallbackCaptainHourly = 0) {
  const dur = Math.max(1, parseInt(durationHours, 10) || parseInt(boat?.minimum_charter_duration, 10) || 4);
  const captainRate = boat
    ? Math.max(0, parseFloat(boat.captain_hourly_rate) || 0)
    : Math.max(0, parseFloat(fallbackCaptainHourly) || 0);
  const captainTotal = roundCent(captainRate * dur);

  if (!boat) {
    return { hasStandardRate: false, baseBoatPrice: 0, captainTotal, totalCharterPreTax: 0 };
  }

  let dayKey = 'price_mon';
  let dow = 1;
  const dateClean = String(bookingDateStr || '').split('T')[0].trim();
  const parts = dateClean.split('-').map(Number);
  if (parts.length === 3 && parts[0] > 1900) {
    dow = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0)).getUTCDay();
    const dayKeys = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];
    dayKey = dayKeys[dow] || 'price_mon';
  }

  let baseBoatPrice = 0;
  let hasTier = false;

  if (Array.isArray(boat.boat_prices) && boat.boat_prices.length > 0) {
    const matchingTier = boat.boat_prices.find(p => Number(p.duration_hours) === dur);
    if (matchingTier) {
      const daySpecific = parseFloat(matchingTier[dayKey]);
      const defaultPrice = parseFloat(matchingTier.price);
      const effective = daySpecific > 0 ? daySpecific : (defaultPrice > 0 ? defaultPrice : 0);
      if (effective > 0) {
        baseBoatPrice = roundCent(effective);
        hasTier = true;
      }
    }
  }

  if (!hasTier) {
    let colPrice = 0;
    if (dur === 2 && parseFloat(boat.price_2hr) > 0) colPrice = parseFloat(boat.price_2hr);
    else if (dur === 3 && parseFloat(boat.price_3hr) > 0) colPrice = parseFloat(boat.price_3hr);
    else if (dur === 4 && parseFloat(boat.price_4hr || boat.price_half_day) > 0) colPrice = parseFloat(boat.price_4hr || boat.price_half_day);
    else if (dur === 6 && parseFloat(boat.price_6hr) > 0) colPrice = parseFloat(boat.price_6hr);
    else if (dur === 8 && parseFloat(boat.price_8hr || boat.price_full_day) > 0) colPrice = parseFloat(boat.price_8hr || boat.price_full_day);

    if (colPrice > 0) {
      baseBoatPrice = roundCent(colPrice);
      hasTier = true;
    }
  }

  if (!hasTier && parseFloat(boat.boat_hourly_rate) > 0) {
    baseBoatPrice = roundCent(parseFloat(boat.boat_hourly_rate) * dur);
    hasTier = true;
  }

  if (!hasTier || !(baseBoatPrice > 0)) {
    return { hasStandardRate: false, baseBoatPrice: 0, captainTotal, totalCharterPreTax: 0 };
  }

  if (isNyeFireworksCharter(dateClean, startTimeStr)) {
    const regPreTax = roundCent(baseBoatPrice + captainTotal);
    baseBoatPrice = roundCent(Math.max(0, regPreTax * NYE_FIREWORKS_MULTIPLIER - captainTotal));
  }

  return {
    hasStandardRate: true,
    baseBoatPrice,
    captainTotal,
    totalCharterPreTax: roundCent(baseBoatPrice + captainTotal)
  };
}

function sanitizeWinAnsi(raw) {
  return String(raw ?? '')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, ' | ')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapePdfLiteral(str) {
  const clean = sanitizeWinAnsi(str);
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const code = clean.charCodeAt(i);
    if (ch === '\\') out += '\\\\';
    else if (ch === '(') out += '\\(';
    else if (ch === ')') out += '\\)';
    else if (code >= 32 && code <= 126) out += ch;
    else if (code >= 161 && code <= 255) out += '\\' + code.toString(8).padStart(3, '0');
  }
  return out;
}

function formatUsd(val) {
  const num = Number(val);
  const safe = Number.isFinite(num) ? num : 0;
  return (
    '$' +
    safe.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })
  );
}

function formatReadableDate(dateStr) {
  const clean = String(dateStr || '').split('T')[0].trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean || 'TBD';
  try {
    return new Date(`${clean}T12:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });
  } catch {
    return clean;
  }
}

function computeEndTimeLabel(startTimeStr, durationHours) {
  const clean = String(startTimeStr || '').trim();
  const dur = Math.max(1, parseInt(durationHours, 10) || 4);
  const m12 = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i);
  let startMins = null;
  if (m12) {
    let h = parseInt(m12[1], 10);
    const mins = parseInt(m12[2] || '0', 10);
    const mer = m12[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    startMins = h * 60 + mins;
  } else {
    const m24 = clean.match(/^(\d{1,2}):(\d{2})$/);
    if (m24) {
      startMins = parseInt(m24[1], 10) * 60 + parseInt(m24[2], 10);
    }
  }
  if (startMins === null) return '';
  const totalEnd = startMins + dur * 60;
  const nextDay = totalEnd >= 24 * 60;
  const wrapped = ((totalEnd % (24 * 60)) + 24 * 60) % (24 * 60);
  let endH = Math.floor(wrapped / 60);
  const endM = wrapped % 60;
  const mer = endH >= 12 ? 'PM' : 'AM';
  if (endH > 12) endH -= 12;
  if (endH === 0) endH = 12;
  return `${endH}:${String(endM).padStart(2, '0')} ${mer}${nextDay ? ' (+1)' : ''}`;
}

/**
 * Approximate Helvetica string width in points for accurate right-alignment & line wrapping.
 */
function measureTextWidth(text, fontSize, isBold = false) {
  const s = sanitizeWinAnsi(text);
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('ilI.,:;!\'| '.includes(ch)) units += 0.28;
    else if ('ftrj()[]-'.includes(ch)) units += 0.34;
    else if ('mwMW@%'.includes(ch)) units += 0.84;
    else if (ch >= 'A' && ch <= 'Z') units += 0.67;
    else if (ch >= '0' && ch <= '9' || ch === '$') units += 0.56;
    else units += 0.53;
  }
  return units * fontSize * (isBold ? 1.04 : 1.0);
}

function wrapTextToLines(text, maxWidthPt, fontSize, isBold = false, maxLines = 4) {
  const rawParagraphs = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(l => sanitizeWinAnsi(l))
    .filter(Boolean);

  const lines = [];
  for (const para of rawParagraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureTextWidth(candidate, fontSize, isBold) <= maxWidthPt || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
  }
  return lines.slice(0, maxLines);
}

/**
 * Parses booked add-ons, custom price overrides, discounts, and clean customer-facing notes
 * while stripping all internal staff/payout/assignee system tags.
 */
function parseConfirmationBreakdown(booking, captainHourlyRate = 0, boat = null) {
  const b = booking || {};
  const duration = Math.max(1, parseInt(b.duration_hours, 10) || 4);
  const resolvedCaptRate = boat && parseFloat(boat.captain_hourly_rate) > 0
    ? parseFloat(boat.captain_hourly_rate)
    : (parseFloat(captainHourlyRate) || 0);
  let captainTotal = roundCent(resolvedCaptRate * duration);
  const addonItems = [];
  const seenAddonKeys = new Set();
  let totalAddonsPrice = 0;
  let customBoatOverride = null;
  let customCaptainOverride = null;
  let explicitDiscountOverride = 0;
  const otherNotes = [];

  const pushAddon = (qty, name, lineTotal, isCustom = false) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) return;
    const q = Math.max(1, parseInt(qty, 10) || 1);
    const p = Math.max(0, parseFloat(lineTotal) || 0);
    const key = `${isCustom ? 'c' : 's'}:${q}:${cleanName.toLowerCase()}:${p.toFixed(2)}`;
    if (seenAddonKeys.has(key)) return;
    seenAddonKeys.add(key);
    totalAddonsPrice += p;
    addonItems.push({
      qty: q,
      name: cleanName,
      lineTotal: p,
      unitPrice: q > 0 ? p / q : p,
      isCustom
    });
  };

  const rawSpecial = String(b.special_requests || '').replace(/\r\n/g, '\n');
  if (rawSpecial) {
    const stdRx = /\[Addon:\s*(?:(\d+)x\s+)?([^\]]+?)\]/gi;
    let m;
    while ((m = stdRx.exec(rawSpecial)) !== null) {
      const q = m[1] ? parseInt(m[1], 10) || 1 : 1;
      let body = String(m[2] || '').trim();
      let p = 0;
      const tail = body.match(/\s*\(\$([0-9,]+(?:\.[0-9]+)?)\)\s*$/);
      if (tail) {
        p = parseFloat(tail[1].replace(/,/g, '')) || 0;
        body = body.slice(0, tail.index).trim();
      }
      pushAddon(q, body, p, false);
    }

    const custRx = /\[Custom Addon:\s*([^\]]+?)\]/gi;
    while ((m = custRx.exec(rawSpecial)) !== null) {
      let body = String(m[1] || '').trim();
      let p = 0;
      const tail = body.match(/\s*\(\$([0-9,]+(?:\.[0-9]+)?)\)\s*$/);
      if (tail) {
        p = parseFloat(tail[1].replace(/,/g, '')) || 0;
        body = body.slice(0, tail.index).trim();
      }
      pushAddon(1, body, p, true);
    }

    const boatMatch = rawSpecial.match(/\[CustomBoat:\s*\$([0-9.]+)\]/i);
    if (boatMatch) customBoatOverride = parseFloat(boatMatch[1]) || 0;

    const capMatch = rawSpecial.match(/\[CustomCaptain:\s*\$([0-9.]+)\]/i);
    if (capMatch) customCaptainOverride = parseFloat(capMatch[1]) || 0;

    const discMatch = rawSpecial.match(/\[Discount:\s*-\$([0-9.]+)\]/i);
    if (discMatch) explicitDiscountOverride = parseFloat(discMatch[1]) || 0;

    const cleanedLines = rawSpecial
      .replace(/\[(?:Custom\s+)?Addon:[^\]]*\]/gi, '')
      .replace(/\[AddonAssignee:[^\]]*\]/gi, '')
      .split('\n')
      .map(l => l.trim())
      .filter(
        t =>
          t &&
          !t.startsWith('[OwnerPayout:') &&
          !t.startsWith('[AssignedRep:') &&
          !t.startsWith('[Booked By Staff:') &&
          !t.startsWith('[GroupCharter:') &&
          !t.startsWith('[AddonAssignee:') &&
          !t.startsWith('[CustomBoat:') &&
          !t.startsWith('[CustomCaptain:') &&
          !t.startsWith('[Discount:') &&
          !t.startsWith('[Online Instant Booking') &&
          !t.startsWith('[PostCharter')
      );
    otherNotes.push(...cleanedLines);
  }

  if (Array.isArray(b.addons)) {
    b.addons.forEach(item => {
      if (typeof item === 'string') {
        pushAddon(1, item, 0, false);
      } else if (item && typeof item === 'object') {
        const q = Math.max(1, parseInt(item.qty || item.quantity, 10) || 1);
        const lp = parseFloat(item.lineTotal ?? item.total ?? ((parseFloat(item.price || item.price_value) || 0) * q)) || 0;
        pushAddon(q, item.name || item.title || '', lp, Boolean(item.isCustom));
      }
    });
  }

  if (customCaptainOverride !== null) captainTotal = roundCent(customCaptainOverride);
  totalAddonsPrice = roundCent(totalAddonsPrice);
  const totalPrice = roundCent(Math.max(0, parseFloat(b.total_price || b.amount || 0)));
  const subtotal = roundCent(totalPrice / 1.07);
  const tax = roundCent(Math.max(0, totalPrice - subtotal));
  const paid = roundCent(Math.max(0, parseFloat(b.deposit_amount ?? 0)));
  const refunded = roundCent(Math.max(0, parseFloat(b.refunded_amount || 0)));
  const rawBal = b.remaining_balance !== undefined && b.remaining_balance !== null ? parseFloat(b.remaining_balance) : null;
  const remainingBalance =
    rawBal !== null && (rawBal > 0 || paid >= totalPrice || b.status === 'completed')
      ? roundCent(Math.max(0, rawBal))
      : roundCent(Math.max(0, totalPrice - paid + refunded));

  // Automatic Discount Detection: compare actual total_price against the yacht's original standard price (+ booked add-ons + 7% FL tax)
  const standardRate = computeStandardBoatCharterRate(
    boat,
    b.booking_date,
    duration,
    b.start_time,
    resolvedCaptRate
  );
  const standardGrossPreTax = standardRate.hasStandardRate
    ? roundCent(standardRate.baseBoatPrice + captainTotal + totalAddonsPrice)
    : 0;
  const standardOriginalTotal = standardRate.hasStandardRate
    ? roundCent(standardGrossPreTax * 1.07)
    : 0;

  let charterBaseSubtotal = 0;
  let effectiveDiscount = 0;
  let originalTotalPrice = totalPrice;
  let totalDiscountSavings = 0;
  let isAutoInferredDiscount = false;

  if (
    customBoatOverride === null &&
    standardRate.hasStandardRate &&
    totalPrice > 0 &&
    standardOriginalTotal - totalPrice > 0.05
  ) {
    charterBaseSubtotal = standardRate.baseBoatPrice;
    effectiveDiscount = roundCent(Math.max(0, charterBaseSubtotal + captainTotal + totalAddonsPrice - subtotal));
    originalTotalPrice = standardOriginalTotal;
    totalDiscountSavings = roundCent(Math.max(0, originalTotalPrice - totalPrice));
    isAutoInferredDiscount = !(explicitDiscountOverride > 0);
  } else if (explicitDiscountOverride > 0) {
    effectiveDiscount = roundCent(explicitDiscountOverride);
    charterBaseSubtotal =
      customBoatOverride !== null
        ? roundCent(customBoatOverride)
        : roundCent(Math.max(0, subtotal - captainTotal - totalAddonsPrice + effectiveDiscount));
    originalTotalPrice = roundCent((charterBaseSubtotal + captainTotal + totalAddonsPrice) * 1.07);
    totalDiscountSavings = roundCent(Math.max(0, originalTotalPrice - totalPrice));
  } else {
    effectiveDiscount = 0;
    charterBaseSubtotal =
      customBoatOverride !== null
        ? roundCent(customBoatOverride)
        : roundCent(Math.max(0, subtotal - captainTotal - totalAddonsPrice));
    originalTotalPrice = totalPrice;
    totalDiscountSavings = 0;
  }

  const hasDiscount = effectiveDiscount > 0.01 && totalDiscountSavings > 0.05;

  return {
    duration,
    charterBaseSubtotal,
    captainTotal,
    addonItems,
    totalAddonsPrice,
    explicitDiscountOverride: effectiveDiscount,
    effectiveDiscount,
    hasDiscount,
    isAutoInferredDiscount,
    originalTotalPrice,
    totalDiscountSavings,
    subtotal,
    tax,
    totalPrice,
    paid,
    refunded,
    remainingBalance,
    cleanNotes: otherNotes.join('\n').trim()
  };
}

/**
 * Generates a complete PDF 1.4 Buffer for a booking confirmation & receipt.
 */
function generateCharterConfirmationPdfBuffer({
  booking,
  marinaAddress = '',
  captainHourlyRate = 0,
  boat = null
} = {}) {
  const b = booking || {};
  const W = 612; // US Letter width in pt
  const H = 792; // US Letter height in pt
  const M = 40;  // Left/right page margin
  const CW = W - M * 2; // 532 pt content width

  const breakdown = parseConfirmationBreakdown(b, captainHourlyRate, boat);
  const invoiceId = b.id ? String(b.id).slice(0, 8).toUpperCase() : 'CONF-001';
  const yachtName = sanitizeWinAnsi(b.boat_name || 'Luxury Charter Yacht');
  const guestName = sanitizeWinAnsi(b.customer_name || 'Charter Guest');
  const guestPhone = sanitizeWinAnsi(b.customer_phone || 'On File');
  const guestEmail = sanitizeWinAnsi(b.customer_email || '');
  const guestCount = Math.max(1, parseInt(b.guest_count || b.guests || b.passengers, 10) || 1);
  const readableDate = formatReadableDate(b.booking_date);
  const startTime = sanitizeWinAnsi(b.start_time || 'TBD');
  const endTime = computeEndTimeLabel(startTime, breakdown.duration);
  const timeRange = endTime ? `${startTime} - ${endTime}` : startTime;
  const resolvedMarina = sanitizeWinAnsi(marinaAddress || b.boat_location || DEFAULT_MARINA_ADDRESS);

  const isPaidInFull = breakdown.totalPrice > 0 && breakdown.remainingBalance <= 0.01 && breakdown.paid > 0;
  const statusUpper =
    b.status === 'completed' || isPaidInFull
      ? 'PAID IN FULL'
      : b.status === 'inquiry'
        ? 'CHARTER RESERVATION'
        : 'CONFIRMED';

  const ops = [];
  // Convert top-down coordinates (yFromTop) to PDF bottom-up coordinates
  const py = yTop => Number((H - yTop).toFixed(2));
  const rgb = (r, g, bCol) =>
    `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(bCol / 255).toFixed(3)}`;

  const fillRect = (x, yTop, w, h, colorRgb) => {
    ops.push(`q ${rgb(...colorRgb)} rg ${x.toFixed(2)} ${(H - yTop - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
  };

  const strokeRect = (x, yTop, w, h, strokeRgb, lineWidth = 1, fillRgb = null) => {
    if (fillRgb) {
      ops.push(
        `q ${lineWidth.toFixed(2)} w ${rgb(...strokeRgb)} RG ${rgb(...fillRgb)} rg ${x.toFixed(2)} ${(H - yTop - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B Q`
      );
    } else {
      ops.push(
        `q ${lineWidth.toFixed(2)} w ${rgb(...strokeRgb)} RG ${x.toFixed(2)} ${(H - yTop - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S Q`
      );
    }
  };

  const drawLine = (x1, yTop1, x2, yTop2, strokeRgb, lineWidth = 1) => {
    ops.push(
      `q ${lineWidth.toFixed(2)} w ${rgb(...strokeRgb)} RG ${x1.toFixed(2)} ${py(yTop1)} m ${x2.toFixed(2)} ${py(yTop2)} l S Q`
    );
  };

  const drawText = (text, x, yTop, { font = 'F1', size = 10, color = [15, 23, 42], align = 'left' } = {}) => {
    const clean = sanitizeWinAnsi(text);
    if (!clean) return;
    const isBold = font === 'F2';
    let drawX = x;
    if (align === 'right') {
      drawX = x - measureTextWidth(clean, size, isBold);
    } else if (align === 'center') {
      drawX = x - measureTextWidth(clean, size, isBold) / 2;
    }
    ops.push(
      `BT /${font} ${size.toFixed(2)} Tf ${rgb(...color)} rg 1 0 0 1 ${drawX.toFixed(2)} ${py(yTop)} Tm (${escapePdfLiteral(clean)}) Tj ET`
    );
  };

  // ── 1. Top Luxury Navy Header Banner ───────────────────────────────────
  fillRect(0, 0, W, 94, [11, 21, 40]);       // #0b1528 deep navy
  fillRect(0, 94, W, 4, [56, 189, 248]);     // #38bdf8 sky accent bar

  drawText('YACHT RENTALS OF SOUTH FLORIDA', M, 36, {
    font: 'F2',
    size: 15.5,
    color: [255, 255, 255]
  });
  drawText('OFFICIAL CHARTER CONFIRMATION & RECEIPT', M, 54, {
    font: 'F2',
    size: 9.5,
    color: [56, 189, 248]
  });
  drawText('Miami, FL  |  (305) 990-2192  |  pay@sfyachtrentals.com  |  sfyachtrentals.com', M, 72, {
    font: 'F1',
    size: 8.5,
    color: [203, 213, 225]
  });

  // Right status pill & Confirmation ID
  const badgeFill = isPaidInFull ? [6, 95, 70] : [3, 105, 161];
  fillRect(W - M - 134, 22, 134, 22, badgeFill);
  drawText(statusUpper, W - M - 67, 36.5, {
    font: 'F2',
    size: 9,
    color: [255, 255, 255],
    align: 'center'
  });
  drawText(`Confirmation #${invoiceId}`, W - M, 60, {
    font: 'F2',
    size: 10,
    color: [255, 255, 255],
    align: 'right'
  });
  const issuedDate = formatReadableDate(new Date().toISOString().slice(0, 10));
  drawText(`Issued: ${issuedDate}`, W - M, 74, {
    font: 'F1',
    size: 8.2,
    color: [148, 163, 184],
    align: 'right'
  });

  let y = 116;

  // ── 2. Two-Column Guest & Charter Schedule Cards ───────────────────────
  const colGap = 14;
  const colW = (CW - colGap) / 2; // 259 pt each
  const cardH = 92;

  strokeRect(M, y, colW, cardH, [226, 232, 240], 1, [248, 250, 252]);
  strokeRect(M + colW + colGap, y, colW, cardH, [226, 232, 240], 1, [248, 250, 252]);

  // Left card: Primary Guest
  drawText('PRIMARY GUEST', M + 14, y + 18, {
    font: 'F2',
    size: 8,
    color: [2, 132, 199]
  });
  drawText(guestName.slice(0, 34), M + 14, y + 36, {
    font: 'F2',
    size: 12,
    color: [15, 23, 42]
  });
  drawText(`Phone: ${guestPhone}`, M + 14, y + 53, {
    font: 'F1',
    size: 9.2,
    color: [71, 85, 105]
  });
  if (guestEmail) {
    drawText(`Email: ${guestEmail.slice(0, 38)}`, M + 14, y + 67, {
      font: 'F1',
      size: 8.8,
      color: [71, 85, 105]
    });
  }
  drawText(`Party Size: ${guestCount} ${guestCount === 1 ? 'Guest' : 'Guests'}`, M + 14, y + (guestEmail ? 81 : 69), {
    font: 'F2',
    size: 9.2,
    color: [15, 23, 42]
  });

  // Right card: Vessel & Schedule
  const rx = M + colW + colGap + 14;
  drawText('VESSEL & CHARTER SCHEDULE', rx, y + 18, {
    font: 'F2',
    size: 8,
    color: [2, 132, 199]
  });
  drawText(yachtName.slice(0, 32), rx, y + 36, {
    font: 'F2',
    size: 12,
    color: [15, 23, 42]
  });
  drawText(`Date: ${readableDate}`, rx, y + 53, {
    font: 'F2',
    size: 9.5,
    color: [15, 23, 42]
  });
  drawText(`Time: ${timeRange}`, rx, y + 68, {
    font: 'F1',
    size: 9.2,
    color: [51, 65, 85]
  });
  drawText(`Duration: ${breakdown.duration} Hours Private Charter`, rx, y + 82, {
    font: 'F1',
    size: 9,
    color: [71, 85, 105]
  });

  y += cardH + 12;

  // ── 3. Highlighted Departure Marina & Boarding Location Banner ─────────
  const marinaLines = wrapTextToLines(resolvedMarina, CW - 28, 10.5, true, 2);
  const marinaBoxH = marinaLines.length > 1 ? 66 : 54;
  strokeRect(M, y, CW, marinaBoxH, [186, 230, 253], 1.2, [240, 249, 255]);
  fillRect(M, y, 4, marinaBoxH, [2, 132, 199]);

  drawText('DEPARTURE MARINA & BOARDING ADDRESS', M + 14, y + 16, {
    font: 'F2',
    size: 8,
    color: [3, 105, 161]
  });
  marinaLines.forEach((mLine, idx) => {
    drawText(mLine, M + 14, y + 31 + idx * 13, {
      font: 'F2',
      size: 10.5,
      color: [15, 23, 42]
    });
  });
  drawText(
    'Please arrive 15-20 minutes prior to departure time for boarding & captain safety briefing.',
    M + 14,
    y + marinaBoxH - 9,
    { font: 'F1', size: 8.3, color: [71, 85, 105] }
  );

  y += marinaBoxH + 16;

  // ── 4. Itemized Financial Summary Table ────────────────────────────────
  fillRect(M, y, CW, 22, [15, 23, 42]);
  drawText('CHARTER & SERVICE DESCRIPTION', M + 12, y + 14.5, {
    font: 'F2',
    size: 8.2,
    color: [255, 255, 255]
  });
  drawText('AMOUNT (USD)', W - M - 12, y + 14.5, {
    font: 'F2',
    size: 8.2,
    color: [255, 255, 255],
    align: 'right'
  });
  y += 22;

  const lineRows = [];
  lineRows.push({
    title: `Private Yacht Charter - ${yachtName}`,
    subtitle: `${breakdown.duration} Hours Vessel Charter`,
    amount: formatUsd(breakdown.charterBaseSubtotal),
    color: [15, 23, 42]
  });

  if (breakdown.captainTotal > 0) {
    lineRows.push({
      title: 'Captain & Crew Services',
      subtitle: `Licensed Maritime Captain (${breakdown.duration} Hours)`,
      amount: formatUsd(breakdown.captainTotal),
      color: [15, 23, 42]
    });
  }

  const maxVisibleAddonRows = 6;
  const visibleAddons = breakdown.addonItems.slice(0, maxVisibleAddonRows);
  visibleAddons.forEach(item => {
    lineRows.push({
      title: `Add-On: ${item.name}`,
      subtitle: item.isCustom
        ? 'Custom Charter Service'
        : `Quantity: ${item.qty}${item.unitPrice > 0 ? ` (${formatUsd(item.unitPrice)} each)` : ''}`,
      amount: formatUsd(item.lineTotal),
      color: [15, 23, 42]
    });
  });
  if (breakdown.addonItems.length > maxVisibleAddonRows) {
    const extraAddons = breakdown.addonItems.slice(maxVisibleAddonRows);
    const extraSum = extraAddons.reduce((s, a) => s + a.lineTotal, 0);
    lineRows.push({
      title: `Additional Add-Ons (${extraAddons.length} more)`,
      subtitle: extraAddons.map(a => a.name).join(', ').slice(0, 70),
      amount: formatUsd(extraSum),
      color: [15, 23, 42]
    });
  }

  if (breakdown.hasDiscount) {
    lineRows.push({
      title: 'Special Charter Discount Applied',
      subtitle: `Original Total ${formatUsd(breakdown.originalTotalPrice)} - Total Savings ${formatUsd(breakdown.totalDiscountSavings)}`,
      amount: `-${formatUsd(breakdown.effectiveDiscount)}`,
      color: [185, 28, 28]
    });
  }

  lineRows.push({
    title: '7% Florida Sales Tax & Port Fees',
    subtitle: 'Standard maritime tax & dockage compliance',
    amount: formatUsd(breakdown.tax),
    color: [15, 23, 42]
  });

  const rowH = lineRows.length >= 6 ? 27 : 31;
  lineRows.forEach((r, idx) => {
    if (idx % 2 === 1) {
      fillRect(M, y, CW, rowH, [248, 250, 252]);
    }
    drawText(r.title.slice(0, 62), M + 12, y + 12, {
      font: 'F2',
      size: 9.4,
      color: r.color
    });
    if (r.subtitle) {
      drawText(r.subtitle.slice(0, 76), M + 12, y + 22.5, {
        font: 'F1',
        size: 7.9,
        color: [100, 116, 139]
      });
    }
    drawText(r.amount, W - M - 12, y + 16, {
      font: 'F2',
      size: 9.6,
      color: r.color,
      align: 'right'
    });
    drawLine(M, y + rowH, W - M, y + rowH, [226, 232, 240], 0.7);
    y += rowH;
  });

  y += 10;

  // ── 5. Totals & Balance Summary + Optional Notes ───────────────────────
  const sumW = 248;
  const sumX = W - M - sumW;
  let sumY = y;

  // Left side alongside totals: Special Requests / Guest Notes (if present)
  if (breakdown.cleanNotes) {
    const notesBoxW = CW - sumW - 14;
    const noteLines = wrapTextToLines(breakdown.cleanNotes, notesBoxW - 20, 8.5, false, 4);
    const notesH = Math.max(54, 24 + noteLines.length * 11.5);
    strokeRect(M, y, notesBoxW, notesH, [226, 232, 240], 0.9, [248, 250, 252]);
    drawText('SPECIAL REQUESTS & NOTES', M + 10, y + 14, {
      font: 'F2',
      size: 7.8,
      color: [100, 116, 139]
    });
    noteLines.forEach((nl, i) => {
      drawText(nl, M + 10, y + 28 + i * 11.5, {
        font: 'F1',
        size: 8.5,
        color: [51, 65, 85]
      });
    });
  }

  if (breakdown.hasDiscount) {
    strokeRect(sumX, sumY, sumW, 22, [254, 202, 202], 0.9, [254, 242, 242]);
    drawText(`Original Price (${formatUsd(breakdown.originalTotalPrice)})`, sumX + 12, sumY + 14.5, {
      font: 'F1',
      size: 8.6,
      color: [153, 27, 27]
    });
    drawText(`Save ${formatUsd(breakdown.totalDiscountSavings)}`, sumX + sumW - 12, sumY + 14.5, {
      font: 'F2',
      size: 9,
      color: [185, 28, 28],
      align: 'right'
    });
    sumY += 25;
  }

  // Total Charter Price row
  strokeRect(sumX, sumY, sumW, 24, [226, 232, 240], 0.9, [248, 250, 252]);
  drawText(breakdown.hasDiscount ? 'Discounted Charter Total' : 'Total Charter Price', sumX + 12, sumY + 15.5, {
    font: 'F2',
    size: 9.5,
    color: [15, 23, 42]
  });
  drawText(formatUsd(breakdown.totalPrice), sumX + sumW - 12, sumY + 15.5, {
    font: 'F2',
    size: 9.8,
    color: [15, 23, 42],
    align: 'right'
  });
  sumY += 28;

  // Deposit / Payments Received row
  strokeRect(sumX, sumY, sumW, 24, [167, 243, 208], 0.9, [236, 253, 245]);
  drawText('Deposit / Payments Received', sumX + 12, sumY + 15.5, {
    font: 'F2',
    size: 9,
    color: [6, 95, 70]
  });
  drawText(`-${formatUsd(breakdown.paid)}`, sumX + sumW - 12, sumY + 15.5, {
    font: 'F2',
    size: 9.5,
    color: [6, 95, 70],
    align: 'right'
  });
  sumY += 28;

  if (breakdown.refunded > 0) {
    strokeRect(sumX, sumY, sumW, 22, [254, 202, 202], 0.9, [254, 242, 242]);
    drawText('Refunded Amount', sumX + 12, sumY + 14.5, {
      font: 'F2',
      size: 8.8,
      color: [153, 27, 27]
    });
    drawText(`+${formatUsd(breakdown.refunded)}`, sumX + sumW - 12, sumY + 14.5, {
      font: 'F2',
      size: 9.2,
      color: [153, 27, 27],
      align: 'right'
    });
    sumY += 26;
  }

  // Remaining Balance Due box
  const balBg = isPaidInFull ? [6, 95, 70] : [11, 21, 40];
  fillRect(sumX, sumY, sumW, 30, balBg);
  drawText(
    isPaidInFull ? 'Balance Status' : 'Remaining Balance Due',
    sumX + 12,
    sumY + 19,
    { font: 'F2', size: 9.8, color: [255, 255, 255] }
  );
  drawText(
    isPaidInFull ? 'PAID IN FULL ($0.00)' : formatUsd(breakdown.remainingBalance),
    sumX + sumW - 12,
    sumY + 19,
    { font: 'F2', size: 10.5, color: [56, 189, 248], align: 'right' }
  );

  // ── 6. Boarding Checklist & Footer pinned cleanly near bottom ──────────
  const footerTop = Math.max(sumY + 44, H - 104);
  if (footerTop < H - 46) {
    strokeRect(M, footerTop, CW, 48, [226, 232, 240], 0.8, [248, 250, 252]);
    drawText('BOARDING CHECKLIST & IMPORTANT REMINDERS', M + 12, footerTop + 14, {
      font: 'F2',
      size: 7.8,
      color: [2, 132, 199]
    });
    drawText(
      '1. Bring a valid government photo ID matching the primary charter guest / cardholder.',
      M + 12,
      footerTop + 27,
      { font: 'F1', size: 8, color: [51, 65, 85] }
    );
    drawText(
      '2. Bottled water, ice, cooler & Bluetooth sound system are onboard. Towels & non-spray sunscreen recommended.',
      M + 12,
      footerTop + 39,
      { font: 'F1', size: 8, color: [51, 65, 85] }
    );
  }

  drawLine(M, H - 36, W - M, H - 36, [226, 232, 240], 0.8);
  drawText(
    'Thank you for chartering with Yacht Rentals of South Florida!  |  Concierge: (305) 990-2192  |  pay@sfyachtrentals.com',
    W / 2,
    H - 22,
    { font: 'F1', size: 8.2, color: [100, 116, 139], align: 'center' }
  );

  // ── Assemble Valid PDF 1.4 Binary Structure ────────────────────────────
  const contentStream = ops.join('\n');
  const streamByteLen = Buffer.byteLength(contentStream, 'latin1');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Title (${escapePdfLiteral(`YRSF Charter Confirmation #${invoiceId} - ${guestName}`)}) /Author (Yacht Rentals of South Florida) /Producer (YRSF Charter System) >>\nendobj\n`
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const chunks = [Buffer.from(header, 'latin1')];
  const offsets = [0]; // object 0 free entry
  let cursor = chunks[0].length;

  for (const objStr of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(objStr, 'latin1');
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));

  return Buffer.concat(chunks);
}

function extractBookingIdFromPdfParam(rawIdOrFile) {
  let s = String(rawIdOrFile || '').trim();
  if (!s) return '';
  s = s.replace(/\.pdf$/i, '');
  s = s.replace(/^YRSF-(?:Charter-)?Confirmation-/i, '');
  return s.trim();
}

module.exports = {
  generateCharterConfirmationPdfBuffer,
  parseConfirmationBreakdown,
  computeStandardBoatCharterRate,
  extractBookingIdFromPdfParam,
  DEFAULT_MARINA_ADDRESS
};
