const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const { dispatchBookingConfirmedNotifications } = require('./booking-notifications.js');

const TURNAROUND_BUFFER_MINS = 30;
const MIN_ADVANCE_NOTICE_HOURS = 6;
const SALES_TAX_RATE = 0.07;
const DEPOSIT_RATE = 0.50;
const NYE_FIREWORKS_MULTIPLIER = 5;
const NYE_FIREWORKS_START_MINS = 18 * 60; // 6:00 PM onward on Dec 31st
const HOLD_DURATION_MINUTES = 15;
const MIAMI_TZ = 'America/New_York';
const MIN_DEPARTURE_MINS = 8 * 60;       // 8:00 AM earliest online departure
const MAX_DEPARTURE_MINS = 21 * 60;      // 9:00 PM latest online departure
const MAX_CHARTER_FINISH_MINS = 26 * 60; // 2:00 AM next day latest finish

function roundCent(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';
  return createClient(supabaseUrl, supabaseKey);
}

// ─── Miami Timezone & Time Parsing Helpers ────────────────────────────────────

function getMiamiClockParts(epochMs = Date.now()) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: MIAMI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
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

function miamiLocalToEpochMs(dateStr, hour24, minute) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);

  let guessMs = Date.UTC(year, month - 1, day, hour24 + 5, minute, 0, 0);
  for (let i = 0; i < 2; i++) {
    const actual = getMiamiClockParts(guessMs);
    const targetWallUtc = Date.UTC(year, month - 1, day, hour24, minute, 0, 0);
    const actualWallUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, 0, 0);
    const diffMs = targetWallUtc - actualWallUtc;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }
  return guessMs;
}

function minsToTimeStr(mins) {
  const normalMins = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalMins / 60);
  const m = normalMins % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Extracts explicit human-written time ranges (and single departure times) from iCal SUMMARY strings.
 * Handles all real-world owner TimeTree / calendar shorthand formats, including:
 *   - "Uniese luis 9pm 2am500 dp"      -> 9:00 PM - 2:00 AM (glued deposit digits + space-separated AM/PM)
 *   - "Uniese 9pm 1am Elisavet 200 dp" -> 9:00 PM - 1:00 AM (space-separated AM/PM)
 *   - "Uniese 8pm /12am", "1pm/5pm"    -> 8:00 PM - 12:00 AM, 1:00 PM - 5:00 PM (slash separator)
 *   - "Uniese 3/7 100 dpDM", "1/5"     -> 3:00 PM - 7:00 PM, 1:00 PM - 5:00 PM (bare slash range)
 *   - "Uniese 6-10", "7-11", "3-9"     -> 6:00 PM - 10:00 PM, 7:00 PM - 11:00 PM, 3:00 PM - 9:00 PM
 *   - "Uniese 8-12 pm dm chárter"      -> 8:00 PM - 12:00 AM (colloquial evening "8-12 pm" = 8 PM to midnight)
 *   - "Uniese 430-830 Claudio"         -> 4:30 PM - 8:30 PM (compact HMM-HMM times)
 *   - "Booked 9pm"                     -> 9:00 PM - 1:00 AM (single explicit AM/PM time -> 4-hr default)
 */
function extractTimeRangeFromTitle(title, bookingDateStr = '') {
  if (!title || typeof title !== 'string') return null;

  // 1. Pre-normalize glued AM/PM digits ("2am500" -> "2am 500"), deposits ("500 dp", "$400"), and boat lengths ("80ft")
  let cleaned = title
    .replace(/([aApP][mM])(?=\d)/g, '$1 ')
    .replace(/\$\s*\d+(?:[.,]\d+)?/g, '   ')
    .replace(/\b\d{2,5}\s*(?:dp|dep|deposit|dlls|usd)(?=[a-zA-Z]|\b)/gi, '   ')
    .replace(/\b(?:dp|dep|deposit)\s*\$?\s*\d{2,5}\b/gi, '   ')
    .replace(/\b\d{2,3}\s*(?:ft|feet)\b/gi, '   ');

  // Expand compact 3/4-digit shorthand time ranges like "430-830" or "1030/230" -> "4:30-8:30", "10:30/2:30"
  cleaned = cleaned.replace(
    /\b(1[0-2]|[1-9])(00|15|30|45)(\s*(?:am|pm))?\s*(-|–|—|\/|\bto\b)\s*(1[0-2]|[1-9])(00|15|30|45)(\s*(?:am|pm))?\b/gi,
    '$1:$2$3 $4 $5:$6$7'
  );

  const to12hMins = (h12, min, ap) => {
    let h = h12;
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  };

  const resolveBestEndMins = (startMins, eNum, eMin, explicitEndAP) => {
    if (explicitEndAP) {
      let endMins = to12hMins(eNum, eMin, explicitEndAP);
      if (endMins <= startMins) endMins += 1440;
      return endMins;
    }
    let candAM = to12hMins(eNum, eMin, 'AM');
    if (candAM <= startMins) candAM += 1440;
    let candPM = to12hMins(eNum, eMin, 'PM');
    if (candPM <= startMins) candPM += 1440;

    const spanAM = candAM - startMins;
    const spanPM = candPM - startMins;
    const validAM = spanAM >= 60 && spanAM <= 12 * 60;
    const validPM = spanPM >= 60 && spanPM <= 12 * 60;

    if (validAM && validPM) return spanAM <= spanPM ? candAM : candPM;
    if (validPM) return candPM;
    if (validAM) return candAM;
    return Math.min(candAM, candPM);
  };

  // 2A. Explicit separator range ("-", "–", "—", "/", "to")
  // 2B. Space-separated range when BOTH sides specify AM/PM (e.g. "9pm 2am", "9pm 1am")
  const explicitSepRegex =
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(-|–|—|\/|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i;
  const spaceSepAmPmRegex =
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;

  let match = cleaned.match(explicitSepRegex);
  let sep = '';
  let startH;
  let startM;
  let startAP;
  let endH;
  let endM;
  let endAP;

  if (match) {
    [, startH, startM, startAP, sep, endH, endM, endAP] = match;
  } else {
    const spaceMatch = cleaned.match(spaceSepAmPmRegex);
    if (spaceMatch) {
      [, startH, startM, startAP, endH, endM, endAP] = spaceMatch;
      sep = ' ';
    }
  }

  if (startH && endH) {
    const sNum = parseInt(startH, 10);
    const eNum = parseInt(endH, 10);
    const sMin = startM ? parseInt(startM, 10) : 0;
    const eMin = endM ? parseInt(endM, 10) : 0;

    const validNums =
      Number.isFinite(sNum) &&
      Number.isFinite(eNum) &&
      sNum >= 0 &&
      sNum <= 23 &&
      eNum >= 0 &&
      eNum <= 23 &&
      sMin >= 0 &&
      sMin <= 59 &&
      eMin >= 0 &&
      eMin <= 59 &&
      !(sNum === 0 && !startM) &&
      !(eNum === 0 && !endM);

    let looksLikeDate = false;
    if (!startAP && !endAP && !startM && !endM) {
      if (sNum > 12 || eNum > 12) {
        looksLikeDate = true;
      } else if (sep === '/' && bookingDateStr) {
        const dParts = String(bookingDateStr).split('-').map(Number);
        if (dParts.length === 3 && dParts[1] === sNum && dParts[2] === eNum) {
          looksLikeDate = true;
        }
      }
    }

    if (validNums && !looksLikeDate) {
      const sAP = startAP ? startAP.toUpperCase() : null;
      let eAP = endAP ? endAP.toUpperCase() : null;
      let startMins = null;
      let endMins = null;

      // 24-hour explicit format (e.g. "14:00 - 18:00" or "21:00 - 01:00")
      if (!sAP && !eAP && (sNum > 12 || eNum > 12 || startH.startsWith('0') || endH.startsWith('0'))) {
        startMins = sNum * 60 + sMin;
        endMins = eNum * 60 + eMin;
        if (endMins <= startMins) endMins += 1440;
      } else if (sAP && eAP) {
        startMins = to12hMins(sNum, sMin, sAP);
        // Handle colloquial "8pm - 12pm" where 12 after an evening PM start means midnight (12:00 AM)
        const effectiveEndAP = (sAP === 'PM' && startMins >= 17 * 60 && eNum === 12 && eAP === 'PM') ? 'AM' : eAP;
        endMins = resolveBestEndMins(startMins, eNum, eMin, effectiveEndAP);
      } else if (!sAP && eAP) {
        // Only end has AM/PM (e.g. "11-3pm", "2-6pm", "8-12 pm", "9-1am")
        let inferredStartAP = eAP;
        if (eAP === 'PM') {
          if (sNum >= 8 && sNum <= 11 && eNum >= 1 && eNum <= 9) {
            inferredStartAP = 'AM';
          } else {
            inferredStartAP = 'PM';
          }
        } else if (eAP === 'AM') {
          if (sNum >= 5 && sNum <= 11 && eNum >= 1 && eNum <= 6) {
            inferredStartAP = 'PM';
          } else if (sNum === 12) {
            inferredStartAP = 'AM';
          }
        }
        startMins = to12hMins(sNum, sMin, inferredStartAP);
        // Colloquial "8-12 pm" / "7-12 pm": evening start (6 PM - 11 PM) ending at "12" means 12:00 AM midnight (4-6 hrs), not 12:00 PM noon next day (16-18 hrs)
        const effectiveEndAP =
          inferredStartAP === 'PM' && startMins >= 18 * 60 && eNum === 12 && eAP === 'PM'
            ? 'AM'
            : eAP;
        endMins = resolveBestEndMins(startMins, eNum, eMin, effectiveEndAP);
      } else if (sAP && !eAP) {
        // Only start has AM/PM (e.g. "10am-2", "7pm-11", "8pm-12", "9pm-1")
        startMins = to12hMins(sNum, sMin, sAP);
        endMins = resolveBestEndMins(startMins, eNum, eMin, null);
      } else {
        // Neither side has AM/PM (e.g. "11-3", "10:30/2:30", "1-5", "3-9", "6-10", "7-11", "8-12")
        const inferredStartAP = sNum >= 9 && sNum <= 11 ? 'AM' : 'PM';
        startMins = to12hMins(sNum, sMin, inferredStartAP);
        endMins = resolveBestEndMins(startMins, eNum, eMin, null);
      }

      if (startMins !== null && endMins !== null) {
        const spanMins = endMins - startMins;
        if (spanMins >= 30 && spanMins <= 16 * 60) {
          const sFmt = minsToTimeStr(startMins);
          const eFmt = minsToTimeStr(endMins);
          return {
            startMins,
            endMins,
            startTimeFormatted: sFmt,
            endTimeFormatted: eFmt,
            displayTime: `${sFmt} - ${eFmt}`
          };
        }
      }
    }
  }

  // 3. Single explicit AM/PM departure time in title (e.g. "Charter at 11am", "Uniese 9pm luis") -> 4-hour default charter
  const singleMatch = cleaned.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (singleMatch) {
    const sNum = parseInt(singleMatch[1], 10);
    const sMin = singleMatch[2] ? parseInt(singleMatch[2], 10) : 0;
    const sAP = singleMatch[3].toUpperCase();
    if (sNum >= 1 && sNum <= 12 && sMin >= 0 && sMin <= 59) {
      const startMins = to12hMins(sNum, sMin, sAP);
      const endMins = startMins + 4 * 60;
      const sFmt = minsToTimeStr(startMins);
      const eFmt = minsToTimeStr(endMins);
      return {
        startMins,
        endMins,
        startTimeFormatted: sFmt,
        endTimeFormatted: eFmt,
        displayTime: `${sFmt} - ${eFmt}`
      };
    }
  }

  return null;
}

function parseTimePointToMins(timeStr, allowEarlyMorningWrap = false) {
  const s = String(timeStr || '').trim();
  if (!s) return null;
  if (/all\s*day/i.test(s)) return { isAllDay: true };

  const ampm = s.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = ampm[2] ? parseInt(ampm[2], 10) : 0;
    const mer = ampm[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    let mins = h * 60 + m;
    if (allowEarlyMorningWrap && mins < 3 * 60) mins += 1440;
    return { isAllDay: false, mins };
  }

  const h24 = s.match(/^(\d{1,2}):(\d{2})$/);
  if (h24) {
    const h = parseInt(h24[1], 10);
    const m = parseInt(h24[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      let mins = h * 60 + m;
      if (allowEarlyMorningWrap && mins < 3 * 60) mins += 1440;
      return { isAllDay: false, mins };
    }
  }

  return null;
}

/**
 * Converts a booking, hold, or external iCal event into `{ startMins, endMins, isAllDay }`
 * on its `booking_date`.
 */
function eventToBlockedInterval(ev) {
  if (!ev) return null;
  const rawStart = String(ev.start_time || '').trim();
  const summary = String(ev.customer_name || ev.summary || '').trim();

  // 1. Check human-written time range in external event title (if external iCal event)
  if (ev.status === 'external' && summary) {
    const titleRange = extractTimeRangeFromTitle(summary, ev.booking_date || '');
    if (titleRange) {
      return {
        startMins: titleRange.startMins,
        endMins: titleRange.endMins,
        isAllDay: false
      };
    }
  }

  if (/all\s*day/i.test(rawStart) || (!rawStart && ev.status === 'external')) {
    return { startMins: 0, endMins: MAX_CHARTER_FINISH_MINS, isAllDay: true };
  }

  // 2. Check "11:00 AM - 3:00 PM" range inside `start_time`
  if (rawStart.includes(' - ')) {
    const [left, right] = rawStart.split(' - ').map(p => p.trim());
    const sPt = parseTimePointToMins(left, false);
    const ePt = parseTimePointToMins(right, true);
    if (sPt && !sPt.isAllDay && ePt && !ePt.isAllDay) {
      let endMins = ePt.mins;
      if (endMins <= sPt.mins) endMins += 1440;
      return { startMins: sPt.mins, endMins, isAllDay: false };
    }
  }

  // 3. Single start time + duration_hours (default 4 hours)
  const sPt = parseTimePointToMins(rawStart, false);
  if (!sPt) {
    // Try title range extraction on rawStart itself
    const range = extractTimeRangeFromTitle(rawStart);
    if (range) {
      return { startMins: range.startMins, endMins: range.endMins, isAllDay: false };
    }
    // Unparseable external block -> fail safe as All Day block so we never double-book
    if (ev.status === 'external') {
      return { startMins: 0, endMins: MAX_CHARTER_FINISH_MINS, isAllDay: true };
    }
    return null;
  }
  if (sPt.isAllDay) {
    return { startMins: 0, endMins: MAX_CHARTER_FINISH_MINS, isAllDay: true };
  }

  const durHrs = parseFloat(ev.duration_hours) > 0 ? parseFloat(ev.duration_hours) : 4;
  return {
    startMins: sPt.mins,
    endMins: Math.round(sPt.mins + durHrs * 60),
    isAllDay: false
  };
}

/**
 * Checks whether a candidate charter `[startMins, endMins]` conflicts with an existing
 * blocked interval, enforcing `bufferMins` (default 30 min) turnaround before & after.
 */
function intervalsConflictWithBuffer(newStartMins, newEndMins, existingBlock, bufferMins = TURNAROUND_BUFFER_MINS) {
  if (!existingBlock) return false;
  if (existingBlock.isAllDay) return true;
  return newStartMins < (existingBlock.endMins + bufferMins) && (newEndMins + bufferMins) > existingBlock.startMins;
}

// ─── Universal iCal / Render Proxy / TimeTree Parser ──────────────────────────

function parseIcsTimestampToMiami(dateDigits, timeDigits, isUtcZ) {
  if (!dateDigits || dateDigits.length !== 8) return null;
  const yr = parseInt(dateDigits.slice(0, 4), 10);
  const mo = parseInt(dateDigits.slice(4, 6), 10);
  const dy = parseInt(dateDigits.slice(6, 8), 10);
  const dateStr = `${dateDigits.slice(0, 4)}-${dateDigits.slice(4, 6)}-${dateDigits.slice(6, 8)}`;

  if (!timeDigits || timeDigits.length < 4) {
    return { dateStr, isDateOnly: true, mins: 0, formattedTime: 'All Day' };
  }

  const hh = parseInt(timeDigits.slice(0, 2), 10);
  const mm = parseInt(timeDigits.slice(2, 4), 10);

  if (isUtcZ) {
    const utcMs = Date.UTC(yr, mo - 1, dy, hh, mm, 0, 0);
    const miami = getMiamiClockParts(utcMs);
    const mins = miami.hour * 60 + miami.minute;
    return {
      dateStr: miami.dateStr,
      isDateOnly: false,
      mins,
      formattedTime: minsToTimeStr(mins)
    };
  }

  const mins = hh * 60 + mm;
  return {
    dateStr,
    isDateOnly: false,
    mins,
    formattedTime: minsToTimeStr(mins)
  };
}

function parseRawCalendarPayloadForBoat(rawText, boat, cutoffDateStr) {
  if (!rawText || typeof rawText !== 'string') return { validCalendar: false, events: [] };
  let text = rawText.trim();
  const parsedEvents = [];

  let filterKeyword = '';
  if (boat?.ical_feed_label) {
    const lblStr = String(boat.ical_feed_label).trim();
    const lowerLbl = lblStr.toLowerCase();
    if (
      lowerLbl.startsWith('filter:') ||
      lowerLbl.startsWith('match:') ||
      lowerLbl.startsWith('keyword:') ||
      lowerLbl.startsWith('only:')
    ) {
      filterKeyword = lblStr.slice(lblStr.indexOf(':') + 1).trim().toLowerCase();
    }
  }
  const matchesKeyword = (summary) => {
    if (!filterKeyword) return true;
    const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const nk = norm(filterKeyword);
    return !nk || norm(summary).includes(nk);
  };

  // Handle Render Proxy JSON wrapper or JSON event array
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        let unwrappedIcs = null;
        for (const val of Object.values(parsed)) {
          if (typeof val === 'string' && val.toUpperCase().includes('BEGIN:VCALENDAR')) {
            unwrappedIcs = val;
            break;
          }
        }
        if (unwrappedIcs) {
          text = unwrappedIcs.trim();
        } else {
          let evList = null;
          for (const val of Object.values(parsed)) {
            if (Array.isArray(val)) {
              evList = val;
              break;
            }
          }
          if (!evList) return { validCalendar: false, events: [] };
          for (const ev of evList) {
            if (ev && ev.status && /^cancel/i.test(String(ev.status))) continue;
            const cust = ev.summary || ev.title || ev.name || ev.firstName || ev.customer || ev.customer_name || boat.ical_feed_label || 'External Booking';
            if (!matchesKeyword(cust)) continue;
            const dt = ev.date || ev.startDate || ev.start_date || (ev.start_at ? String(ev.start_at).split('T')[0] : null) || (ev.start ? String(ev.start).split('T')[0] : null) || ev.booking_date;
            if (!dt || (cutoffDateStr && dt < cutoffDateStr)) continue;
            const durHrs = Number(ev.durationHours || ev.duration_hours) || 0;
            let tm = ev.time || ev.startTime || ev.start_time || 'All Day';
            if ((ev.start || ev.start_at) && String(ev.start || ev.start_at).includes('T') && tm === 'All Day') {
              tm = String(ev.start || ev.start_at).split('T')[1].slice(0, 5);
            }
            if (tm && !tm.includes(' - ') && !/all\s*day/i.test(tm)) {
              const sPt = parseTimePointToMins(tm, false);
              if (sPt && !sPt.isAllDay) {
                if (ev.endTime || ev.end_time) {
                  const ePt = parseTimePointToMins(ev.endTime || ev.end_time, true);
                  if (ePt && !ePt.isAllDay) {
                    const endM = ePt.mins <= sPt.mins ? ePt.mins + 1440 : ePt.mins;
                    tm = `${minsToTimeStr(sPt.mins)} - ${minsToTimeStr(endM)}`;
                  }
                } else if (durHrs > 0) {
                  tm = `${minsToTimeStr(sPt.mins)} - ${minsToTimeStr(sPt.mins + Math.round(durHrs * 60))}`;
                } else {
                  tm = minsToTimeStr(sPt.mins);
                }
              }
            }
            const titleOverride = extractTimeRangeFromTitle(cust, dt);
            if (titleOverride) tm = titleOverride.displayTime;
            parsedEvents.push({
              boat_id: boat.id,
              boat_name: boat.name,
              external_id: ev.id || ev.uid || `json_${boat.id}_${dt}_${tm}_${cust}`,
              booking_date: dt,
              start_time: tm,
              duration_hours: durHrs > 0 ? durHrs : undefined,
              status: 'external',
              customer_name: cust,
              source_label: filterKeyword ? 'TimeTree Sync' : (boat.ical_feed_label || 'Render Sync')
            });
          }
          return { validCalendar: true, events: parsedEvents };
        }
      } else if (Array.isArray(parsed)) {
        for (const ev of parsed) {
          if (ev && ev.status && /^cancel/i.test(String(ev.status))) continue;
          const cust = ev.summary || ev.title || ev.name || ev.firstName || ev.customer || ev.customer_name || boat.ical_feed_label || 'External Booking';
          if (!matchesKeyword(cust)) continue;
          const dt = ev.date || ev.startDate || ev.start_date || (ev.start_at ? String(ev.start_at).split('T')[0] : null) || (ev.start ? String(ev.start).split('T')[0] : null) || ev.booking_date;
          if (!dt || (cutoffDateStr && dt < cutoffDateStr)) continue;
          const durHrs = Number(ev.durationHours || ev.duration_hours) || 0;
          let tm = ev.time || ev.startTime || ev.start_time || 'All Day';
          if ((ev.start || ev.start_at) && String(ev.start || ev.start_at).includes('T') && tm === 'All Day') {
            tm = String(ev.start || ev.start_at).split('T')[1].slice(0, 5);
          }
          if (tm && !tm.includes(' - ') && !/all\s*day/i.test(tm)) {
            const sPt = parseTimePointToMins(tm, false);
            if (sPt && !sPt.isAllDay) {
              if (ev.endTime || ev.end_time) {
                const ePt = parseTimePointToMins(ev.endTime || ev.end_time, true);
                if (ePt && !ePt.isAllDay) {
                  const endM = ePt.mins <= sPt.mins ? ePt.mins + 1440 : ePt.mins;
                  tm = `${minsToTimeStr(sPt.mins)} - ${minsToTimeStr(endM)}`;
                }
              } else if (durHrs > 0) {
                tm = `${minsToTimeStr(sPt.mins)} - ${minsToTimeStr(sPt.mins + Math.round(durHrs * 60))}`;
              } else {
                tm = minsToTimeStr(sPt.mins);
              }
            }
          }
          const titleOverride = extractTimeRangeFromTitle(cust, dt);
          if (titleOverride) tm = titleOverride.displayTime;
          parsedEvents.push({
            boat_id: boat.id,
            boat_name: boat.name,
            external_id: ev.id || ev.uid || `json_${boat.id}_${dt}_${tm}_${cust}`,
            booking_date: dt,
            start_time: tm,
            duration_hours: durHrs > 0 ? durHrs : undefined,
            status: 'external',
            customer_name: cust,
            source_label: filterKeyword ? 'TimeTree Sync' : (boat.ical_feed_label || 'Render Sync')
          });
        }
        return { validCalendar: true, events: parsedEvents };
      }
    } catch (_) {
      return { validCalendar: false, events: [] };
    }
  }

  if (!text.toUpperCase().includes('BEGIN:VCALENDAR')) {
    return { validCalendar: false, events: [] };
  }

  // RFC 5545 line unfolding
  const cleanText = text.replace(/\r?\n[ \t]/g, '');
  const blocks = cleanText.split(/BEGIN:VEVENT/i);

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i].split(/END:VEVENT/i)[0];
    const statusMatch = block.match(/STATUS[^\r\n:]*:(.*)/i);
    if (statusMatch && /CANCELLED/i.test(statusMatch[1])) continue;

    const sumMatch = block.match(/SUMMARY[^\r\n:]*:(.*)/i);
    const summaryText = sumMatch ? sumMatch[1].replace(/\\,/g, ',').replace(/\\;/g, ';').trim() : '';
    if (!matchesKeyword(summaryText)) continue;

    const uidMatch = block.match(/UID[^\r\n:]*:(.*)/i);
    const uidStr = uidMatch ? uidMatch[1].trim() : '';
    const recMatch = block.match(/RECURRENCE-ID[^\r\n:]*:(.*)/i);
    const recStr = recMatch ? recMatch[1].trim() : '';

    const startMatch =
      block.match(/DTSTART[^\r\n:]*:(\d{8})(?:T(\d{4,6}))?(Z)?/i) ||
      block.match(/DTSTART[^\d\r\n]*(\d{8})(?:T(\d{4,6}))?(Z)?/i);
    const endMatch =
      block.match(/DTEND[^\r\n:]*:(\d{8})(?:T(\d{4,6}))?(Z)?/i) ||
      block.match(/DTEND[^\d\r\n]*(\d{8})(?:T(\d{4,6}))?(Z)?/i);

    if (!startMatch || !startMatch[1]) continue;

    const startParsed = parseIcsTimestampToMiami(startMatch[1], startMatch[2], Boolean(startMatch[3]));
    if (!startParsed) continue;

    const endParsed = (endMatch && endMatch[1])
      ? parseIcsTimestampToMiami(endMatch[1], endMatch[2], Boolean(endMatch[3]))
      : null;

    let datesToPush = [startParsed.dateStr];
    if (endParsed && endParsed.dateStr > startParsed.dateStr) {
      const cur = new Date(startParsed.dateStr + 'T12:00:00Z');
      const endD = new Date(endParsed.dateStr + 'T12:00:00Z');
      datesToPush = [];
      let days = 0;
      while (cur <= endD && days < 21) {
        datesToPush.push(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
        days++;
      }
      // Standard RFC 5545 all-day DTEND is exclusive (e.g. 20261220 -> 20261221 is single day 2026-12-20)
      if (startParsed.isDateOnly && datesToPush.length > 1) {
        datesToPush.pop();
      } else if (
        !startParsed.isDateOnly &&
        endParsed &&
        !endParsed.isDateOnly &&
        (endParsed.mins === 0 || (datesToPush.length === 2 && endParsed.mins <= 8 * 60)) &&
        datesToPush.length > 1
      ) {
        // Overnight evening charter finishing at midnight or early morning (e.g. 9:00 PM - 1:00 AM / 2:00 AM)
        // belongs to the departure evening date rather than blocking the entire next day as All Day.
        datesToPush.pop();
      }
    }

    let displayTime = 'All Day';
    if (!startParsed.isDateOnly) {
      if (datesToPush.length > 1) {
        displayTime = 'All Day';
      } else if (endParsed && !endParsed.isDateOnly) {
        displayTime = `${startParsed.formattedTime} - ${endParsed.formattedTime}`;
      } else {
        displayTime = `${startParsed.formattedTime} - ${minsToTimeStr(startParsed.mins + 4 * 60)}`;
      }
    }

    const titleOverride = extractTimeRangeFromTitle(summaryText, startParsed.dateStr);
    if (titleOverride) {
      displayTime = titleOverride.displayTime;
    }

    const custName = summaryText || boat.ical_feed_label || 'External Block';

    for (const dateStr of datesToPush) {
      if (cutoffDateStr && dateStr < cutoffDateStr) continue;
      let external_id = uidStr ? (recStr ? `${uidStr}_${recStr}_${dateStr}` : `${uidStr}_${dateStr}`) : '';
      if (!external_id) {
        external_id = `fb_${boat.id}_${dateStr}_${displayTime}_${custName}`;
      }
      parsedEvents.push({
        id: 'ics_' + Math.random().toString(36).slice(2, 11),
        boat_id: boat.id,
        boat_name: boat.name,
        external_id,
        booking_date: dateStr,
        start_time: displayTime,
        is_title_override: Boolean(titleOverride),
        status: 'external',
        customer_name: custName,
        source_label: filterKeyword ? 'TimeTree Sync' : (boat.ical_feed_label || 'External iCal')
      });
    }
  }

  return { validCalendar: true, events: parsedEvents };
}

function expandCandidateIcalUrls(rawUrl) {
  let u = String(rawUrl || '').trim().replace(/^(webcal|ical):\/\//i, 'https://');
  if (!u) return [];
  if (u.includes('yrsf-timetree-bridge.onrender.com')) {
    u = u.replace('yrsf-timetree-bridge.onrender.com', 'yrsf-website.onrender.com');
  }

  const list = [];
  const cleanCode = u.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  let extractedCode = cleanCode;
  const ttMatch =
    u.match(/(?:public_calendars|calendars|calendar|c=)\/([a-zA-Z0-9_-]+)/i) ||
    u.match(/[?&]c=([a-zA-Z0-9_-]+)/i);
  if (ttMatch && ttMatch[1]) {
    extractedCode = ttMatch[1];
  }

  if (/^[a-zA-Z0-9_-]{4,35}$/.test(extractedCode)) {
    list.push(`https://yrsf-website.onrender.com/timetree.ics?c=${extractedCode}`);
    list.push(`https://timetreeapp.com/public_calendars/${extractedCode}.ics`);
    list.push(`https://api.timetreeapp.com/v1/calendars/${extractedCode}/events.ics`);
  }

  if (!u.startsWith('http://') && !u.startsWith('https://') && !/^[a-zA-Z0-9_-]{4,35}$/.test(u)) {
    u = 'https://' + u;
  }
  if (u.startsWith('http://') || u.startsWith('https://')) {
    list.push(u);
  }
  if ((u.includes('timetreeapp.com') || u.includes('render')) && !u.endsWith('.ics') && !u.includes('?')) {
    const clean = u.replace(/\/$/, '');
    list.push(`${clean}.ics`);
    list.push(`${clean}/events.ics`);
  }
  return Array.from(new Set(list));
}

const recentRawFeedCache = new Map();
const RAW_FEED_CACHE_TTL_MS = 25000;

async function fetchSingleCalendarCandidate(url, timeoutMs = 9500) {
  const cachedEntry = recentRawFeedCache.get(url);
  if (cachedEntry && (Date.now() - cachedEntry.ts) < RAW_FEED_CACHE_TTL_MS) {
    return cachedEntry.promise;
  }

  const fetchPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'YRSF-CalendarSync/2.0',
          Accept: 'text/calendar, application/json, text/plain, */*'
        }
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const text = await res.text();
      if (!text) return null;

      if (
        text.toUpperCase().includes('BEGIN:VCALENDAR') ||
        text.trim().startsWith('[') ||
        text.trim().startsWith('{')
      ) {
        return text;
      }

      // If url was a TimeTree short link (e.g. https://timetr.ee/p/XXXX) that redirected to an HTML page,
      // extract the public_calendars/<CODE> slug and fetch its .ics feed via Render proxy / TimeTree .ics!
      const finalUrl = res.url || '';
      const codeMatch =
        finalUrl.match(/public_calendars\/([a-zA-Z0-9_-]+)/i) ||
        text.match(/public_calendars\/([a-zA-Z0-9_-]+)/i);
      if (codeMatch && codeMatch[1]) {
        const code = codeMatch[1];
        const subCandidates = [
          `https://yrsf-website.onrender.com/timetree.ics?c=${code}`,
          `https://timetreeapp.com/public_calendars/${code}.ics`
        ];
        const subResults = await Promise.all(subCandidates.map(async (subUrl) => {
          const subCtrl = new AbortController();
          const subTimer = setTimeout(() => subCtrl.abort(), 8500);
          try {
            const r = await fetch(subUrl, { signal: subCtrl.signal });
            clearTimeout(subTimer);
            if (!r.ok) return null;
            const t = await r.text();
            return (t && (t.toUpperCase().includes('BEGIN:VCALENDAR') || t.trim().startsWith('[') || t.trim().startsWith('{'))) ? t : null;
          } catch (_) {
            clearTimeout(subTimer);
            return null;
          }
        }));
        return subResults.find(Boolean) || null;
      }

      return null;
    } catch (_) {
      clearTimeout(timer);
      return null;
    }
  })();

  recentRawFeedCache.set(url, { ts: Date.now(), promise: fetchPromise });
  const result = await fetchPromise;
  if (!result) {
    recentRawFeedCache.delete(url);
  }
  return result;
}

async function fetchLiveIcalForBoat(boat, cutoffDateStr) {
  const rawUrls = String(boat?.ical_feed_url || '')
    .split(/[\r\n,;]+/)
    .map(u => u.trim())
    .filter(Boolean);

  if (rawUrls.length === 0) {
    return { liveSyncOk: false, events: [] };
  }

  let anyValid = false;
  const allEvents = [];

  await Promise.all(rawUrls.map(async (rawUrl) => {
    const candidates = expandCandidateIcalUrls(rawUrl);
    const payloads = await Promise.all(candidates.map(c => fetchSingleCalendarCandidate(c, 9500)));
    for (const payload of payloads) {
      if (!payload) continue;
      const parsed = parseRawCalendarPayloadForBoat(payload, boat, cutoffDateStr);
      if (parsed.validCalendar) {
        anyValid = true;
        allEvents.push(...parsed.events);
        break;
      }
    }
  }));

  // Deduplicate by (booking_date, start_time, customer_name)
  const seen = new Set();
  const deduped = [];
  for (const ev of allEvents) {
    const key = `${ev.booking_date}|${ev.start_time}|${ev.customer_name}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(ev);
    }
  }

  return { liveSyncOk: anyValid, events: deduped };
}

// ─── Deterministic Server-Side Charter & Deposit Pricing ─────────────────────

function isNyeFireworksCharter(bookingDate, startTimeOrMins = null) {
  const cleanDate = String(bookingDate || '').trim();
  if (!/^\d{4}-12-31$/.test(cleanDate)) return false;

  if (typeof startTimeOrMins === 'number' && Number.isFinite(startTimeOrMins)) {
    return startTimeOrMins >= NYE_FIREWORKS_START_MINS;
  }
  const s = String(startTimeOrMins || '').trim();
  if (!s) return false;
  const pt = parseTimePointToMins(s, false);
  if (!pt || pt.isAllDay) return false;
  return pt.mins >= NYE_FIREWORKS_START_MINS;
}

function calculateServerInstantCharterPricing({
  boat,
  bookingDate,
  startTime = '',
  durationHours,
  selectedAddons = []
}) {
  if (!boat || !bookingDate || !durationHours) {
    throw new Error('Missing boat, date, or duration for pricing.');
  }

  const dur = parseInt(durationHours, 10);
  if (!Number.isFinite(dur) || dur < 1 || dur > 24) {
    throw new Error('Invalid charter duration.');
  }

  const dateMatch = String(bookingDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    throw new Error('Invalid charter date format (expected YYYY-MM-DD).');
  }
  const yr = parseInt(dateMatch[1], 10);
  const mo = parseInt(dateMatch[2], 10);
  const dy = parseInt(dateMatch[3], 10);
  const dow = new Date(Date.UTC(yr, mo - 1, dy, 12, 0, 0)).getUTCDay();
  const dayKeys = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayKey = dayKeys[dow];
  const dayName = dayNames[dow];

  const captainHourlyRate = roundCent(parseFloat(boat.captain_hourly_rate) || 0);
  const tiers = Array.isArray(boat.boat_prices) ? boat.boat_prices : [];

  let baseBoatPrice = 0;
  let captainPrice = 0;

  if (tiers.length > 0) {
    const matchingTier = tiers.find(t => parseInt(t.duration_hours, 10) === dur);
    if (!matchingTier) {
      throw new Error(`${dur}-hour charters are not offered for instant online booking on ${boat.name}.`);
    }
    const daySpecific = parseFloat(matchingTier[dayKey]);
    const fallbackBase = parseFloat(matchingTier.price);
    const effective = (Number.isFinite(daySpecific) && daySpecific > 0)
      ? daySpecific
      : ((Number.isFinite(fallbackBase) && fallbackBase > 0) ? fallbackBase : 0);
    if (effective <= 0) {
      throw new Error(`No verified public rate found for ${dur} hours on ${dayName}. Please submit an inquiry.`);
    }
    baseBoatPrice = roundCent(effective);
    captainPrice = roundCent(captainHourlyRate * dur);
  } else {
    const boatHourly = parseFloat(boat.boat_hourly_rate) || 0;
    const minDur = parseInt(boat.minimum_charter_duration, 10) || 4;
    if (boatHourly <= 0 && captainHourlyRate <= 0) {
      throw new Error('No verified public rate found for this yacht. Please submit an inquiry.');
    }
    if (dur < minDur || dur > Math.max(8, minDur)) {
      throw new Error(`Minimum charter duration for ${boat.name} is ${minDur} hours.`);
    }
    const isWeekend = dow === 0 || dow === 6;
    const multiplier = isWeekend ? 1.10 : 1.0;
    baseBoatPrice = roundCent(Math.round(boatHourly * multiplier * dur));
    captainPrice = roundCent(captainHourlyRate * dur);
  }

  // New Year's Eve Fireworks Multiplier (Dec 31st from 6:00 PM onward = 5x regular charter price)
  const isNyeFireworks = isNyeFireworksCharter(bookingDate, startTime);
  const rateMultiplier = isNyeFireworks ? NYE_FIREWORKS_MULTIPLIER : 1;
  if (isNyeFireworks) {
    const regularPreTaxCharter = roundCent(baseBoatPrice + captainPrice);
    const nyePreTaxCharter = roundCent(regularPreTaxCharter * NYE_FIREWORKS_MULTIPLIER);
    baseBoatPrice = roundCent(Math.max(0, nyePreTaxCharter - captainPrice));
  }

  let addonsTotal = 0;
  const addonItems = [];
  for (const addon of selectedAddons) {
    const unitPrice = roundCent(parseFloat(addon.price_value) || 0);
    const qty = Math.max(1, Math.min(20, parseInt(addon.qty, 10) || 1));
    if (unitPrice <= 0) continue;
    const lineTotal = roundCent(unitPrice * qty);
    addonsTotal = roundCent(addonsTotal + lineTotal);
    addonItems.push({
      id: addon.id,
      name: addon.name,
      qty,
      unitPrice,
      lineTotal,
      tag: `[Addon: ${qty}x ${addon.name} ($${lineTotal.toFixed(2)})]`
    });
  }

  const subtotal = roundCent(baseBoatPrice + captainPrice + addonsTotal);
  const salesTax = roundCent(subtotal * SALES_TAX_RATE);
  const totalPrice = roundCent(subtotal + salesTax);
  const depositAmount = roundCent(totalPrice * DEPOSIT_RATE);
  const remainingBalance = roundCent(totalPrice - depositAmount);

  if (totalPrice <= 0 || depositAmount <= 0) {
    throw new Error('Invalid calculated charter total.');
  }

  return {
    dayName,
    isNyeFireworks,
    rateMultiplier,
    durationHours: dur,
    baseBoatPrice,
    captainHourlyRate,
    captainPrice,
    addonsTotal,
    addonItems,
    subtotal,
    salesTax,
    totalPrice,
    depositAmount,
    remainingBalance
  };
}

// ─── Unified Availability Snapshot for a Boat ────────────────────────────────

async function getBoatLiveAvailabilitySnapshot(supabase, boat) {
  const miamiNow = getMiamiClockParts();
  const cutoffDateStr = miamiNow.dateStr;
  const quotedName = `"${String(boat.name || '').replace(/"/g, '\\"')}"`;

  const [liveIcal, cachedSettingRes, verifiedSettingRes, bookingsRes, holdsRes] = await Promise.all([
    fetchLiveIcalForBoat(boat, cutoffDateStr),
    supabase.from('site_settings').select('value').eq('key', 'cached_ical_events').maybeSingle(),
    supabase.from('site_settings').select('value').eq('key', 'ical_verified_boats').maybeSingle(),
    supabase
      .from('bookings')
      .select('id, booking_date, start_time, duration_hours, status, stripe_session_id')
      .or(`boat_id.eq.${boat.id},boat_name.ilike.${quotedName}`)
      .gte('booking_date', cutoffDateStr)
      .in('status', ['confirmed', 'completed']),
    supabase
      .from('booking_holds')
      .select('id, booking_date, start_time, duration_hours, expires_at, status, stripe_session_id')
      .eq('boat_id', boat.id)
      .gte('booking_date', cutoffDateStr)
      .in('status', ['pending_payment', 'paid'])
  ]);

  const cachedAll = Array.isArray(cachedSettingRes.data?.value) ? cachedSettingRes.data.value : [];
  const verifiedMap = (verifiedSettingRes.data?.value && typeof verifiedSettingRes.data.value === 'object' && !Array.isArray(verifiedSettingRes.data.value))
    ? { ...verifiedSettingRes.data.value }
    : {};
  const cachedForBoat = cachedAll.filter(
    ev => ev && (ev.boat_id === boat.id || (ev.boat_name && String(ev.boat_name).toLowerCase() === String(boat.name || '').toLowerCase()))
  );

  // Opportunistically refresh cached_ical_events & ical_verified_boats for this boat when live sync succeeds
  if (liveIcal.liveSyncOk) {
    const nowIso = new Date().toISOString();
    const others = cachedAll.filter(ev => ev && ev.boat_id !== boat.id);
    const merged = [...others, ...liveIcal.events];
    verifiedMap[boat.id] = nowIso;
    supabase
      .from('site_settings')
      .upsert([
        { key: 'cached_ical_events', value: merged, updated_at: nowIso },
        { key: 'ical_verified_boats', value: verifiedMap, updated_at: nowIso }
      ])
      .then(() => {})
      .catch(() => {});
  }

  const calendarReachable = liveIcal.liveSyncOk || cachedForBoat.length > 0 || Boolean(verifiedMap[boat.id]);
  const externalEvents = liveIcal.liveSyncOk
    ? liveIcal.events
    : cachedForBoat.filter(ev => ev.booking_date >= cutoffDateStr);

  const confirmedBookings = bookingsRes.data || [];
  const confirmedSessionIds = new Set(
    confirmedBookings.map(b => b.stripe_session_id).filter(Boolean)
  );

  const nowMs = Date.now();
  const activeHolds = (holdsRes.data || []).filter(h => {
    if (h.stripe_session_id && confirmedSessionIds.has(h.stripe_session_id)) {
      return false; // Already represented in confirmedBookings
    }
    if (h.status === 'pending_payment') {
      return h.expires_at && new Date(h.expires_at).getTime() > nowMs;
    }
    return h.status === 'paid' || h.status === 'finalized';
  });

  const blockedByDate = {};
  const addBlock = (dateStr, interval) => {
    if (!dateStr || !interval) return;
    if (!blockedByDate[dateStr]) blockedByDate[dateStr] = [];
    blockedByDate[dateStr].push({
      startMins: interval.startMins,
      endMins: interval.endMins,
      isAllDay: Boolean(interval.isAllDay)
    });
  };

  for (const b of confirmedBookings) {
    const dStr = String(b.booking_date || '').split('T')[0];
    addBlock(dStr, eventToBlockedInterval({ ...b, status: 'confirmed' }));
  }
  for (const h of activeHolds) {
    const dStr = String(h.booking_date || '').split('T')[0];
    addBlock(dStr, eventToBlockedInterval({ ...h, status: 'hold' }));
  }
  for (const ev of externalEvents) {
    const dStr = String(ev.booking_date || '').split('T')[0];
    addBlock(dStr, eventToBlockedInterval({ ...ev, status: 'external' }));
  }

  const maxAllowedUnits = Math.max(
    1,
    parseInt(boat.quantity, 10) || (boat.allow_double_booking ? 99 : 1)
  );

  return {
    hasLiveIcal: Boolean(boat.ical_feed_url && String(boat.ical_feed_url).trim()),
    instantBookable: Boolean(boat.ical_feed_url && String(boat.ical_feed_url).trim()) && calendarReachable,
    liveSyncOk: liveIcal.liveSyncOk,
    calendarReachable,
    maxAllowedUnits,
    turnaroundBufferMins: TURNAROUND_BUFFER_MINS,
    minAdvanceNoticeHours: MIN_ADVANCE_NOTICE_HOURS,
    serverNowMs: nowMs,
    miamiToday: miamiNow.dateStr,
    blockedByDate
  };
}

function validateSlotAgainstSnapshot({
  snapshot,
  bookingDate,
  startTime,
  durationHours,
  nowMs = Date.now()
}) {
  if (!snapshot || !snapshot.instantBookable) {
    return {
      ok: false,
      code: 'CALENDAR_UNAVAILABLE',
      error: 'Live calendar verification is temporarily unavailable for this yacht. Please submit a charter inquiry so our concierge can confirm your slot.'
    };
  }

  const pt = parseTimePointToMins(startTime, false);
  if (!pt || pt.isAllDay) {
    return { ok: false, code: 'INVALID_TIME', error: 'Please select a valid departure time.' };
  }

  const dur = parseInt(durationHours, 10);
  const newStartMins = pt.mins;
  const newEndMins = newStartMins + dur * 60;

  if (newStartMins < MIN_DEPARTURE_MINS || newStartMins > MAX_DEPARTURE_MINS) {
    return {
      ok: false,
      code: 'OUTSIDE_HOURS',
      error: 'Online instant departures are available between 8:00 AM and 9:00 PM. For custom departure hours, please request via concierge.'
    };
  }
  if (newEndMins > MAX_CHARTER_FINISH_MINS) {
    return {
      ok: false,
      code: 'FINISH_TOO_LATE',
      error: 'Selected charter duration extends past 2:00 AM. Please choose an earlier departure time or shorter duration.'
    };
  }

  const hour24 = Math.floor(newStartMins / 60);
  const minute = newStartMins % 60;
  const departureEpochMs = miamiLocalToEpochMs(bookingDate, hour24, minute);
  if (!departureEpochMs) {
    return { ok: false, code: 'INVALID_DATE', error: 'Please select a valid charter date.' };
  }

  const minNoticeMs = MIN_ADVANCE_NOTICE_HOURS * 60 * 60 * 1000;
  if (departureEpochMs - nowMs < minNoticeMs) {
    return {
      ok: false,
      code: 'SHORT_NOTICE',
      error: `Instant online bookings require at least ${MIN_ADVANCE_NOTICE_HOURS} hours advance notice so the captain and crew can prepare the yacht. For departures within ${MIN_ADVANCE_NOTICE_HOURS} hours, please message our concierge on WhatsApp!`
    };
  }

  const blocks = snapshot.blockedByDate[bookingDate] || [];
  let conflictCount = 0;
  for (const blk of blocks) {
    if (intervalsConflictWithBuffer(newStartMins, newEndMins, blk, TURNAROUND_BUFFER_MINS)) {
      conflictCount++;
    }
  }

  if (conflictCount >= snapshot.maxAllowedUnits) {
    return {
      ok: false,
      code: 'SLOT_CONFLICT',
      error: `That departure window overlaps with an existing reservation or our ${TURNAROUND_BUFFER_MINS}-minute turnaround buffer between charters. Please choose another open time slot.`
    };
  }

  return {
    ok: true,
    startMins: newStartMins,
    endMins: newEndMins,
    formattedStartTime: minsToTimeStr(newStartMins),
    formattedEndTime: minsToTimeStr(newEndMins)
  };
}

// ─── Safe Booking Insert Helper (Resilient to CRM Check Constraints) ─────────

const BOOKING_CONFIRM_COLS =
  'id, boat_id, boat_name, booking_date, start_time, duration_hours, guest_count, total_price, deposit_amount, remaining_balance, status, customer_name, customer_email, customer_phone, special_requests, stripe_session_id';

async function insertBookingResilient(supabase, payload) {
  let { data: createdBooking, error: insertErr } = await supabase
    .from('bookings')
    .insert(payload)
    .select(BOOKING_CONFIRM_COLS)
    .single();

  if (
    insertErr &&
    (insertErr.code === '23514' ||
      String(insertErr.message || '').toLowerCase().includes('check constraint'))
  ) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.lead_status;
    delete fallbackPayload.lead_source;
    const retry = await supabase
      .from('bookings')
      .insert(fallbackPayload)
      .select(BOOKING_CONFIRM_COLS)
      .single();
    createdBooking = retry.data;
    insertErr = retry.error;
  }

  return { data: createdBooking, error: insertErr };
}

async function attachBoatLocationsToBookings(supabase, bookingList) {
  const list = Array.isArray(bookingList) ? bookingList.filter(Boolean) : [];
  const boatIds = [...new Set(list.filter(b => b.boat_id && !b.boat_location).map(b => b.boat_id))];
  if (boatIds.length === 0) return list;

  try {
    const { data: boatRows } = await supabase
      .from('boats')
      .select('id, name, location')
      .in('id', boatIds);
    const map = {};
    for (const r of boatRows || []) {
      if (r && r.id) map[r.id] = r;
    }
    for (const b of list) {
      const match = b.boat_id ? map[b.boat_id] : null;
      if (match) {
        if (!b.boat_location && match.location) b.boat_location = String(match.location).trim();
        if ((!b.boat_name || b.boat_name === 'Charter Yacht') && match.name) {
          b.boat_name = String(match.name).trim();
        }
      }
    }
  } catch (_) {}
  return list;
}

// ─── Idempotent Booking Creation & Notification Upon Stripe Payment ──────────

async function finalizeInstantOnlineBookingFromSession(session, supabaseClient = null) {
  if (!session || !session.id) {
    throw new Error('Invalid Stripe session.');
  }
  if (session.payment_status && session.payment_status !== 'paid') {
    return { confirmed: false, status: session.payment_status };
  }

  const meta = session.metadata || {};
  if (meta.booking_flow !== 'instant_online') {
    return { confirmed: false, reason: 'not_instant_online' };
  }

  const supabase = supabaseClient || getSupabaseAdmin();

  // 1. Fast idempotency check: does a booking for this Stripe session already exist?
  const { data: existingBooking } = await supabase
    .from('bookings')
    .select(BOOKING_CONFIRM_COLS)
    .eq('stripe_session_id', session.id)
    .maybeSingle();

  if (existingBooking) {
    await attachBoatLocationsToBookings(supabase, [existingBooking]);
    // Ensure notifications were dispatched (safe no-op if already recorded in notified_booking_sessions_v1)
    await dispatchBookingConfirmedNotifications(supabase, {
      booking: existingBooking,
      stripeSessionId: session.id,
      amountPaid: session.amount_total ? roundCent(session.amount_total / 100) : existingBooking.deposit_amount,
      paymentType: 'deposit',
      sourceFlow: 'instant_online'
    }).catch(err => console.warn('[instant-booking] repeat notification check warning:', err.message));

    return { confirmed: true, created: false, booking: existingBooking };
  }

  // 2. Atomic compare-and-swap lock on booking_holds so concurrent webhook + browser redirect never double-insert
  const holdId = meta.hold_id || null;
  let holdRecord = null;
  let claimedHoldNow = false;

  if (holdId) {
    const { data: claimedRows } = await supabase
      .from('booking_holds')
      .update({ status: 'finalized' })
      .eq('id', holdId)
      .neq('status', 'finalized')
      .select('*');

    if (!claimedRows || claimedRows.length === 0) {
      // Another worker claimed finalization earlier — poll briefly for its inserted booking
      await new Promise(r => setTimeout(r, 450));
      const { data: afterWait } = await supabase
        .from('bookings')
        .select(BOOKING_CONFIRM_COLS)
        .eq('stripe_session_id', session.id)
        .maybeSingle();
      if (afterWait) {
        await attachBoatLocationsToBookings(supabase, [afterWait]);
        return { confirmed: true, created: false, booking: afterWait };
      }
      // If no booking row exists (e.g. an earlier attempt failed before inserting), recover from the hold row
      const { data: fetchedHold } = await supabase.from('booking_holds').select('*').eq('id', holdId).maybeSingle();
      holdRecord = fetchedHold;
    } else {
      holdRecord = claimedRows[0];
      claimedHoldNow = true;
    }
  } else {
    const { data: holdBySession } = await supabase
      .from('booking_holds')
      .select('*')
      .eq('stripe_session_id', session.id)
      .limit(1)
      .maybeSingle();
    if (holdBySession) holdRecord = holdBySession;
  }

  const boatId = holdRecord?.boat_id || meta.boat_id || null;
  let boatName = meta.boat_name || '';
  let boatLocation = '';
  if (boatId) {
    try {
      const { data: bRow } = await supabase
        .from('boats')
        .select('name, location')
        .eq('id', boatId)
        .maybeSingle();
      if (!boatName && bRow?.name) boatName = String(bRow.name).trim();
      if (bRow?.location) boatLocation = String(bRow.location).trim();
    } catch (_) {}
  }
  if (!boatName) boatName = 'Luxury Yacht';

  const bookingDate = holdRecord?.booking_date || meta.booking_date;
  const startTime = holdRecord?.start_time || meta.start_time || '10:00 AM';
  const durationHours = parseInt(holdRecord?.duration_hours || meta.duration_hours, 10) || 4;
  const guestCount = parseInt(meta.guest_count, 10) || 1;
  const customerName = holdRecord?.customer_name || meta.customer_name || session.customer_details?.name || 'Guest';
  const customerEmail = holdRecord?.customer_email || meta.customer_email || session.customer_details?.email || null;
  const customerPhone = holdRecord?.customer_phone || meta.customer_phone || session.customer_details?.phone || null;

  const totalPrice = roundCent(parseFloat(holdRecord?.total_price || meta.total_price) || 0);
  const depositPaid = session.amount_total
    ? roundCent(session.amount_total / 100)
    : roundCent(parseFloat(holdRecord?.deposit_amount || meta.deposit_amount) || 0);
  const remainingBalance = roundCent(Math.max(0, totalPrice - depositPaid));
  const specialRequests = meta.special_requests || '[Online Instant Booking — 50% Deposit Paid via Stripe]';

  const insertPayload = {
    boat_id: boatId,
    boat_name: boatName,
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_email: customerEmail,
    booking_date: bookingDate,
    start_time: startTime,
    duration_hours: durationHours,
    guest_count: guestCount,
    total_price: totalPrice,
    deposit_amount: depositPaid,
    remaining_balance: remainingBalance,
    status: remainingBalance <= 0.01 && totalPrice > 0 ? 'completed' : 'confirmed',
    payment_method: 'stripe',
    stripe_session_id: session.id,
    lead_source: 'web',
    lead_status: 'won',
    special_requests: specialRequests
  };

  const { data: createdBooking, error: insertErr } = await insertBookingResilient(
    supabase,
    insertPayload
  );

  if (insertErr) {
    // Check one last time if unique / race condition created it
    const { data: raceBooking } = await supabase
      .from('bookings')
      .select(BOOKING_CONFIRM_COLS)
      .eq('stripe_session_id', session.id)
      .maybeSingle();
    if (raceBooking) {
      await attachBoatLocationsToBookings(supabase, [raceBooking]);
      return { confirmed: true, created: false, booking: raceBooking };
    }
    if (claimedHoldNow && holdId) {
      await supabase
        .from('booking_holds')
        .update({ status: 'paid' })
        .eq('id', holdId)
        .catch(() => {});
    }
    throw insertErr;
  }

  // Ensure hold status is finalized
  if (holdRecord && holdRecord.status !== 'finalized') {
    await supabase
      .from('booking_holds')
      .update({ status: 'finalized' })
      .eq('id', holdRecord.id)
      .catch(() => {});
  }

  const enrichedBooking = {
    ...createdBooking,
    boat_location: boatLocation
  };

  // Dispatch Admin Alerts (Bell, Web Push, Email, Quo SMS) + Customer Instant Confirmation (Quo SMS + Email CC)
  const notificationReport = await dispatchBookingConfirmedNotifications(supabase, {
    booking: enrichedBooking,
    stripeSessionId: session.id,
    amountPaid: depositPaid,
    paymentType: 'deposit',
    sourceFlow: 'instant_online'
  }).catch(notifErr => {
    console.warn('[instant-booking] notification warning:', notifErr.message);
    return null;
  });

  return {
    confirmed: true,
    created: true,
    booking: enrichedBooking,
    notifications: notificationReport
  };
}

/**
 * Universal idempotent finalizer for ANY paid Stripe Checkout session:
 *   1. Instant Online Bookings (`metadata.booking_flow === 'instant_online'`)
 *   2. Multi-Boat or Single-Boat Portal Checkouts (`metadata.booking_ids` / `metadata.booking_id`)
 *   3. Admin 5-Minute Quick-Hold Payment Links (`metadata.hold_ids` / `metadata.hold_id` without a pre-created booking)
 */
async function finalizeAnyPaidStripeSession(session, supabaseClient = null) {
  if (!session || !session.id) {
    throw new Error('Invalid Stripe session.');
  }
  if (session.payment_status && session.payment_status !== 'paid') {
    return { confirmed: false, status: session.payment_status };
  }

  const supabase = supabaseClient || getSupabaseAdmin();
  const meta = session.metadata || {};

  // Flow 1: Instant Online Booking
  if (meta.booking_flow === 'instant_online') {
    return finalizeInstantOnlineBookingFromSession(session, supabase);
  }

  const bookingIdsRaw = meta.booking_ids ? String(meta.booking_ids) : '';
  const bookingId = meta.booking_id ? String(meta.booking_id).trim() : '';
  const holdIdsRaw = meta.hold_ids ? String(meta.hold_ids) : '';
  const holdId = meta.hold_id ? String(meta.hold_id).trim() : '';
  const paymentType = meta.payment_type || 'deposit';
  const totalPaidDollars = session.amount_total ? roundCent(session.amount_total / 100) : 0;

  // Flow 2A: Multi-Boat Group Portal Checkout
  if (bookingIdsRaw && bookingIdsRaw.includes(',')) {
    const groupIds = bookingIdsRaw.split(',').map(s => s.trim()).filter(Boolean);
    const { data: groupBookings, error: fetchErr } = await supabase
      .from('bookings')
      .select('*')
      .in('id', groupIds);

    if (fetchErr || !groupBookings || groupBookings.length === 0) {
      return { confirmed: false, reason: 'group_bookings_not_found' };
    }

    await supabase
      .from('booking_holds')
      .update({ status: 'paid' })
      .eq('stripe_session_id', session.id);

    const ordered = groupIds.map(id => groupBookings.find(b => b.id === id)).filter(Boolean);
    const alreadyUpdated = ordered.every(
      b => b.stripe_session_id === session.id && (b.status === 'confirmed' || b.status === 'completed')
    );

    if (!alreadyUpdated) {
      const plannedDepositsSum = ordered.reduce((sum, b) => sum + (parseFloat(b.deposit_amount) || 0), 0);
      const extraDelta = totalPaidDollars > 0 ? totalPaidDollars - plannedDepositsSum : 0;

      for (let idx = 0; idx < ordered.length; idx++) {
        const b = ordered[idx];
        const plannedDep = parseFloat(b.deposit_amount || 0);
        const boatDepositPaid = roundCent(Math.max(0, plannedDep + (idx === 0 ? extraDelta : 0)));
        const totPrice = parseFloat(b.total_price || b.amount || 0);
        const refAmount = parseFloat(b.refunded_amount || 0);
        const newRem = roundCent(Math.max(0, totPrice - (boatDepositPaid - refAmount)));
        const nextStatus = newRem <= 0.01 && totPrice > 0 ? 'completed' : 'confirmed';

        await supabase
          .from('bookings')
          .update({
            stripe_session_id: session.id,
            status: nextStatus,
            payment_method: 'stripe',
            deposit_amount: boatDepositPaid,
            remaining_balance: newRem,
            lead_status: 'won'
          })
          .eq('id', b.id);

        b.stripe_session_id = session.id;
        b.status = nextStatus;
        b.deposit_amount = boatDepositPaid;
        b.remaining_balance = newRem;
      }
    }

    await attachBoatLocationsToBookings(supabase, ordered);
    const notificationReport = await dispatchBookingConfirmedNotifications(supabase, {
      bookings: ordered,
      stripeSessionId: session.id,
      amountPaid: totalPaidDollars,
      paymentType,
      sourceFlow: 'portal_checkout'
    }).catch(() => null);

    return {
      confirmed: true,
      created: false,
      booking: ordered[0],
      bookings: ordered,
      notifications: notificationReport
    };
  }

  // Flow 2B: Single Existing Booking Portal Checkout (deposit / balance / full)
  if (bookingId) {
    const { data: booking, error: fetchError } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchError || !booking) {
      return { confirmed: false, reason: 'booking_not_found' };
    }

    await supabase
      .from('booking_holds')
      .update({ status: 'paid' })
      .eq('stripe_session_id', session.id);

    const alreadyApplied =
      booking.stripe_session_id === session.id &&
      booking.payment_method === 'stripe' &&
      ((paymentType === 'deposit' && (booking.status === 'confirmed' || booking.status === 'completed')) ||
        ((paymentType === 'balance' || paymentType === 'full') && Number(booking.remaining_balance || 0) <= 0.01));

    if (!alreadyApplied) {
      const updateData = {
        stripe_session_id: session.id,
        payment_method: 'stripe',
        lead_status: 'won'
      };
      if (paymentType === 'deposit') {
        const depositPaid = totalPaidDollars > 0 ? totalPaidDollars : parseFloat(booking.deposit_amount || 0);
        const totPrice = parseFloat(booking.total_price || booking.amount || 0);
        const refAmount = parseFloat(booking.refunded_amount || 0);
        const newRem = roundCent(Math.max(0, totPrice - (depositPaid - refAmount)));
        updateData.status = newRem <= 0.01 && totPrice > 0 ? 'completed' : 'confirmed';
        updateData.deposit_amount = roundCent(depositPaid);
        updateData.remaining_balance = newRem;
      } else if (paymentType === 'balance' || paymentType === 'full') {
        const currentDeposit =
          booking.stripe_session_id === session.id ? 0 : parseFloat(booking.deposit_amount || 0);
        const newDeposit = roundCent(currentDeposit + totalPaidDollars);
        const totPrice = parseFloat(booking.total_price || booking.amount || 0);
        const refAmount = parseFloat(booking.refunded_amount || 0);
        const newRem = roundCent(Math.max(0, totPrice - (newDeposit - refAmount)));
        updateData.deposit_amount = newDeposit;
        updateData.remaining_balance = newRem;
        updateData.status = newRem <= 0.01 ? 'completed' : 'confirmed';
      }

      const { error: updErr } = await supabase.from('bookings').update(updateData).eq('id', bookingId);
      if (updErr && updErr.code === '23514') {
        delete updateData.lead_status;
        await supabase.from('bookings').update(updateData).eq('id', bookingId);
      }
      Object.assign(booking, updateData);
    }

    await attachBoatLocationsToBookings(supabase, [booking]);
    const notificationReport = await dispatchBookingConfirmedNotifications(supabase, {
      booking,
      stripeSessionId: session.id,
      amountPaid: totalPaidDollars > 0 ? totalPaidDollars : booking.deposit_amount,
      paymentType,
      sourceFlow: 'portal_checkout'
    }).catch(() => null);

    return {
      confirmed: true,
      created: false,
      booking,
      notifications: notificationReport
    };
  }

  // Flow 3: Admin Quick-Hold Link Payment (hold_id / hold_ids without an existing booking_id)
  const targetHoldIds = holdIdsRaw
    ? holdIdsRaw.split(',').map(s => s.trim()).filter(Boolean)
    : holdId
      ? [holdId]
      : [];

  let holds = [];
  if (targetHoldIds.length > 0) {
    const { data } = await supabase.from('booking_holds').select('*').in('id', targetHoldIds);
    holds = data || [];
  } else {
    const { data } = await supabase
      .from('booking_holds')
      .select('*')
      .eq('stripe_session_id', session.id);
    holds = data || [];
  }

  if (holds.length === 0) {
    return { confirmed: false, reason: 'no_matching_booking_or_hold' };
  }

  // Mark holds finalized/paid
  await supabase
    .from('booking_holds')
    .update({ status: 'paid' })
    .in('id', holds.map(h => h.id));

  // Check if bookings already exist for this stripe session
  const { data: existingForHold } = await supabase
    .from('bookings')
    .select(BOOKING_CONFIRM_COLS)
    .eq('stripe_session_id', session.id);

  if (existingForHold && existingForHold.length > 0) {
    await attachBoatLocationsToBookings(supabase, existingForHold);
    await dispatchBookingConfirmedNotifications(supabase, {
      bookings: existingForHold,
      stripeSessionId: session.id,
      amountPaid: totalPaidDollars,
      paymentType: 'deposit',
      sourceFlow: 'quick_hold'
    }).catch(() => null);

    return {
      confirmed: true,
      created: false,
      booking: existingForHold[0],
      bookings: existingForHold
    };
  }

  // Insert missing booking row(s) from the paid hold(s)
  const createdBookings = [];
  for (let i = 0; i < holds.length; i++) {
    const h = holds[i];
    let resolvedBoatName = 'Luxury Yacht';
    let resolvedBoatLoc = '';
    if (h.boat_id) {
      try {
        const { data: bRow } = await supabase
          .from('boats')
          .select('name, location')
          .eq('id', h.boat_id)
          .maybeSingle();
        if (bRow?.name) resolvedBoatName = String(bRow.name).trim();
        if (bRow?.location) resolvedBoatLoc = String(bRow.location).trim();
      } catch (_) {}
    }

    const tot = roundCent(parseFloat(h.total_price) || 0);
    const dep =
      holds.length === 1 && totalPaidDollars > 0
        ? totalPaidDollars
        : roundCent(parseFloat(h.deposit_amount) || 0);
    const rem = roundCent(Math.max(0, tot - dep));

    const { data: insRow, error: insErr } = await insertBookingResilient(supabase, {
      boat_id: h.boat_id || null,
      boat_name: resolvedBoatName,
      customer_name: h.customer_name || session.customer_details?.name || 'Guest',
      customer_phone: h.customer_phone || session.customer_details?.phone || null,
      customer_email: h.customer_email || session.customer_details?.email || null,
      booking_date: h.booking_date,
      start_time: h.start_time || '10:00 AM',
      duration_hours: parseInt(h.duration_hours, 10) || 4,
      guest_count: 1,
      total_price: tot,
      deposit_amount: dep,
      remaining_balance: rem,
      status: rem <= 0.01 && tot > 0 ? 'completed' : 'confirmed',
      payment_method: 'stripe',
      stripe_session_id: session.id,
      lead_source: 'web',
      lead_status: 'won',
      special_requests: `[Online Deposit Link Paid via Stripe (${dep.toFixed(2)})]`
    });

    if (!insErr && insRow) {
      insRow.boat_location = resolvedBoatLoc;
      createdBookings.push(insRow);
    }
  }

  if (createdBookings.length === 0) {
    return { confirmed: false, reason: 'hold_booking_insert_failed' };
  }

  const notificationReport = await dispatchBookingConfirmedNotifications(supabase, {
    bookings: createdBookings,
    stripeSessionId: session.id,
    amountPaid: totalPaidDollars > 0 ? totalPaidDollars : undefined,
    paymentType: 'deposit',
    sourceFlow: 'quick_hold'
  }).catch(() => null);

  return {
    confirmed: true,
    created: true,
    booking: createdBookings[0],
    bookings: createdBookings,
    notifications: notificationReport
  };
}

/**
 * Self-Healing Reconciliation:
 * Scans recent `booking_holds` (last 21 days) with a `stripe_session_id` not yet present in `bookings`,
 * verifies `payment_status === 'paid'` directly with Stripe, creates any missing booking rows,
 * and dispatches Admin + Customer confirmations idempotently.
 */
async function reconcileOrphanedPaidHolds(supabaseClient = null, stripeClient = null) {
  const supabase = supabaseClient || getSupabaseAdmin();
  if (!stripeClient && !process.env.STRIPE_SECRET_KEY) {
    throw new Error('Stripe secret key is not configured.');
  }
  const stripe = stripeClient || Stripe(process.env.STRIPE_SECRET_KEY);

  const cutoffIso = new Date(Date.now() - 21 * 24 * 3600 * 1000).toISOString().split('T')[0];
  const { data: recentHolds, error: holdsErr } = await supabase
    .from('booking_holds')
    .select('id, boat_id, booking_date, start_time, stripe_session_id, status, created_at')
    .not('stripe_session_id', 'is', null)
    .gte('booking_date', cutoffIso)
    .order('booking_date', { ascending: false })
    .limit(60);

  if (holdsErr) {
    throw holdsErr;
  }

  const holdsList = recentHolds || [];
  const uniqueSessionIds = [
    ...new Set(holdsList.map(h => String(h.stripe_session_id || '').trim()).filter(Boolean))
  ];

  if (uniqueSessionIds.length === 0) {
    return { ok: true, checkedSessions: 0, recoveredCount: 0, recovered: [] };
  }

  const { data: existingBookings } = await supabase
    .from('bookings')
    .select('id, stripe_session_id')
    .in('stripe_session_id', uniqueSessionIds);

  const recordedSessions = new Set(
    (existingBookings || []).map(b => String(b.stripe_session_id || '').trim()).filter(Boolean)
  );

  const missingSessionIds = uniqueSessionIds.filter(sid => !recordedSessions.has(sid));
  const recovered = [];
  let checkedCount = 0;

  for (const sid of missingSessionIds) {
    checkedCount += 1;
    try {
      const session = await stripe.checkout.sessions.retrieve(sid);
      if (session && session.payment_status === 'paid') {
        const res = await finalizeAnyPaidStripeSession(session, supabase);
        if (res && res.confirmed && res.booking) {
          recovered.push({
            booking_id: res.booking.id,
            boat_name: res.booking.boat_name,
            booking_date: res.booking.booking_date,
            start_time: res.booking.start_time,
            duration_hours: res.booking.duration_hours,
            deposit_amount: res.booking.deposit_amount,
            remaining_balance: res.booking.remaining_balance,
            status: res.booking.status,
            created: Boolean(res.created),
            notifications: res.notifications
              ? {
                  adminBell: res.notifications.adminBell,
                  webPushSent: res.notifications.webPushSent,
                  adminEmailSent: Boolean(res.notifications.adminEmail?.sent),
                  adminSmsSent: Boolean(res.notifications.adminSms?.sent),
                  customerSmsSent: Array.isArray(res.notifications.customerSms)
                    ? res.notifications.customerSms.some(c => c.sent)
                    : false
                }
              : null
          });
        }
      }
    } catch (err) {
      console.warn(`[reconcile] Failed checking session ${sid.slice(0, 18)}:`, err.message);
    }
  }

  return {
    ok: true,
    checkedSessions: checkedCount,
    recoveredCount: recovered.length,
    recovered
  };
}

// ─── HTTP Route Handlers (Mounted on `/api/create-hold`) ─────────────────────

async function handleInstantBookingHttp(req, res) {
  const action = req.query?.action || req.body?.action || '';

  // 1. GET /api/create-hold?action=availability&boat_id=<uuid>
  if (req.method === 'GET' && action === 'availability') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const boatId = String(req.query?.boat_id || '').trim();
    if (!boatId) {
      return res.status(400).json({ error: 'boat_id is required' });
    }
    try {
      const supabase = getSupabaseAdmin();
      const { data: boat, error } = await supabase
        .from('boats')
        .select('*')
        .eq('id', boatId)
        .eq('status', 'active')
        .maybeSingle();

      if (error || !boat) {
        return res.status(404).json({ error: 'Yacht not found or inactive.' });
      }
      if (!boat.ical_feed_url || !String(boat.ical_feed_url).trim()) {
        return res.status(200).json({
          hasLiveIcal: false,
          instantBookable: false,
          blockedByDate: {}
        });
      }

      const snapshot = await getBoatLiveAvailabilitySnapshot(supabase, boat);
      return res.status(200).json(snapshot);
    } catch (err) {
      console.error('[instant-booking:availability]', err);
      return res.status(500).json({ error: err.message || 'Failed to check live availability.' });
    }
  }

  // 2. GET /api/create-hold?action=confirm_session&session_id=cs_... (or &hold_id=...)
  if (req.method === 'GET' && action === 'confirm_session') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    let sessionId = String(req.query?.session_id || '').trim();
    const holdIdParam = String(req.query?.hold_id || '').trim();
    if (!process.env.STRIPE_SECRET_KEY) {
      return res.status(500).json({ error: 'Stripe server configuration missing.' });
    }
    try {
      const supabase = getSupabaseAdmin();
      if (!sessionId && holdIdParam) {
        const { data: holdRow } = await supabase
          .from('booking_holds')
          .select('stripe_session_id')
          .eq('id', holdIdParam)
          .maybeSingle();
        if (holdRow?.stripe_session_id) {
          sessionId = String(holdRow.stripe_session_id).trim();
        }
      }
      if (!sessionId) {
        return res.status(400).json({ error: 'session_id or hold_id is required' });
      }

      const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const result = await finalizeAnyPaidStripeSession(session, supabase);

      if (result.booking && result.booking.boat_id && !result.booking.boat_location) {
        const { data: bRow } = await supabase.from('boats').select('location').eq('id', result.booking.boat_id).maybeSingle();
        if (bRow?.location) result.booking.boat_location = String(bRow.location).trim();
      }
      return res.status(200).json(result);
    } catch (err) {
      console.error('[instant-booking:confirm_session]', err);
      return res.status(500).json({ error: err.message || 'Failed to confirm booking session.' });
    }
  }

  // 2B. GET or POST /api/create-hold?action=reconcile_paid_holds
  if ((req.method === 'GET' || req.method === 'POST') && action === 'reconcile_paid_holds') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    try {
      const supabase = getSupabaseAdmin();
      const result = await reconcileOrphanedPaidHolds(supabase);
      return res.status(200).json(result);
    } catch (err) {
      console.error('[instant-booking:reconcile_paid_holds]', err);
      return res.status(500).json({ ok: false, error: err.message || 'Reconciliation failed.' });
    }
  }

  // 3. POST /api/create-hold { action: 'instant_book', ... }
  if (req.method === 'POST' && action === 'instant_book') {
    if (!process.env.STRIPE_SECRET_KEY) {
      return res.status(500).json({ error: 'Stripe checkout is not configured on the server.' });
    }

    try {
      const body = req.body || {};
      const boatId = String(body.boat_id || '').trim();
      const bookingDate = String(body.booking_date || '').trim();
      const startTime = String(body.start_time || '').trim();
      const durationHours = parseInt(body.duration_hours, 10);
      const guestCount = parseInt(body.guest_count, 10) || 1;
      const customerName = String(body.customer_name || '').trim();
      const customerEmail = String(body.customer_email || '').trim();
      const customerPhone = String(body.customer_phone || '').trim();
      const specialNotes = String(body.special_notes || '').trim();
      const requestedAddons = Array.isArray(body.customer_addons) ? body.customer_addons : [];

      if (!boatId || !bookingDate || !startTime || !durationHours) {
        return res.status(400).json({ error: 'Please select a valid date, departure time, and charter duration.' });
      }
      if (!customerName || customerName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address for your receipt and confirmation.' });
      }
      if (customerPhone.replace(/\D/g, '').length < 7) {
        return res.status(400).json({ error: 'Please enter a valid phone number.' });
      }

      const supabase = getSupabaseAdmin();
      const { data: boat, error: boatErr } = await supabase
        .from('boats')
        .select(`
          *,
          boat_prices(duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
        `)
        .eq('id', boatId)
        .eq('status', 'active')
        .maybeSingle();

      if (boatErr || !boat) {
        return res.status(404).json({ error: 'Selected yacht is no longer available.' });
      }
      if (!boat.ical_feed_url || !String(boat.ical_feed_url).trim()) {
        return res.status(400).json({
          code: 'INQUIRY_REQUIRED',
          error: 'This yacht requires concierge schedule confirmation. Please submit a charter inquiry instead.'
        });
      }

      const maxGuests = parseInt(boat.capacity, 10) || 13;
      if (guestCount < 1 || guestCount > maxGuests) {
        return res.status(400).json({
          error: `${boat.name} accommodates up to ${maxGuests} guests maximum.`
        });
      }

      // Live iCal + Bookings + Active Holds validation (with 30-min turnaround buffer & 6-hr minimum notice)
      const snapshot = await getBoatLiveAvailabilitySnapshot(supabase, boat);
      const slotCheck = validateSlotAgainstSnapshot({
        snapshot,
        bookingDate,
        startTime,
        durationHours
      });
      if (!slotCheck.ok) {
        const statusCode = slotCheck.code === 'SLOT_CONFLICT' ? 409 : 400;
        return res.status(statusCode).json({ code: slotCheck.code, error: slotCheck.error });
      }

      // Fetch verified active add-ons if selected
      let verifiedAddons = [];
      if (requestedAddons.length > 0) {
        const addonIds = requestedAddons.map(a => a?.id).filter(Boolean);
        if (addonIds.length > 0) {
          const { data: dbAddons } = await supabase
            .from('addons')
            .select('id, name, price_value, status')
            .eq('status', 'active')
            .in('id', addonIds);
          if (Array.isArray(dbAddons)) {
            verifiedAddons = requestedAddons
              .map(reqItem => {
                const match = dbAddons.find(d => d.id === reqItem.id);
                if (!match || !(parseFloat(match.price_value) > 0)) return null;
                return {
                  id: match.id,
                  name: match.name,
                  price_value: parseFloat(match.price_value),
                  qty: Math.max(1, Math.min(20, parseInt(reqItem.qty, 10) || 1))
                };
              })
              .filter(Boolean);
          }
        }
      }

      // Calculate deterministic server-side pricing (incl. 5x NYE Fireworks rate on Dec 31 from 6:00 PM+)
      const pricing = calculateServerInstantCharterPricing({
        boat,
        bookingDate,
        startTime: slotCheck.formattedStartTime,
        durationHours,
        selectedAddons: verifiedAddons
      });

      // Generate unique hold ID & short token
      const holdId = crypto.randomUUID();
      let shortToken = crypto.randomBytes(3).toString('hex');
      for (let attempt = 0; attempt < 4; attempt++) {
        const { count } = await supabase
          .from('booking_holds')
          .select('id', { count: 'exact', head: true })
          .eq('short_token', shortToken);
        if (!count || count === 0) break;
        shortToken = crypto.randomBytes(3).toString('hex');
      }

      // Compose special_requests audit & add-on tags
      const specialLines = [
        ...pricing.addonItems.map(a => a.tag),
        pricing.isNyeFireworks
          ? `[Online Instant Booking — NYE Fireworks 5x Rate — 50% Deposit ($${pricing.depositAmount.toFixed(2)} of $${pricing.totalPrice.toFixed(2)})]`
          : `[Online Instant Booking — 50% Deposit ($${pricing.depositAmount.toFixed(2)} of $${pricing.totalPrice.toFixed(2)})]`
      ];
      if (specialNotes) {
        specialLines.push(`Customer Note: ${specialNotes.slice(0, 240)}`);
      }
      const specialRequestsMeta = specialLines.join('\n').slice(0, 490);

      const rawOrigin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : '') || 'https://www.sfyachtrentals.com';
      const origin = rawOrigin.replace(/\/$/, '');
      const slugParam = encodeURIComponent(boat.slug || '');

      const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        customer_email: customerEmail,
        payment_intent_data: {
          receipt_email: customerEmail,
          description: `Yacht Rentals of South Florida — ${boat.name} Charter Deposit (${bookingDate} @ ${slotCheck.formattedStartTime}, ${pricing.durationHours} hrs)`
        },
        mode: 'payment',
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: {
                name: `50% Charter Deposit — ${boat.name}`,
                description: `${bookingDate} @ ${slotCheck.formattedStartTime} (${pricing.durationHours} hrs • ${guestCount} guests) | Total: $${pricing.totalPrice.toFixed(2)} (incl. captain & 7% FL tax) • Dock Balance: $${pricing.remainingBalance.toFixed(2)}`
              },
              unit_amount: Math.round(pricing.depositAmount * 100)
            },
            quantity: 1
          }
        ],
        success_url: `${origin}/boat.html?slug=${slugParam}&payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/boat.html?slug=${slugParam}&booking_cancelled=true`,
        metadata: {
          booking_flow: 'instant_online',
          payment_type: 'deposit',
          hold_id: holdId,
          boat_id: boat.id,
          boat_name: String(boat.name || '').slice(0, 120),
          booking_date: bookingDate,
          start_time: slotCheck.formattedStartTime,
          duration_hours: String(pricing.durationHours),
          guest_count: String(guestCount),
          customer_name: customerName.slice(0, 120),
          customer_phone: customerPhone.slice(0, 50),
          customer_email: customerEmail.slice(0, 120),
          total_price: pricing.totalPrice.toFixed(2),
          deposit_amount: pricing.depositAmount.toFixed(2),
          remaining_balance: pricing.remainingBalance.toFixed(2),
          special_requests: specialRequestsMeta
        }
      });

      const expiresAt = new Date(Date.now() + HOLD_DURATION_MINUTES * 60000);
      const { error: holdErr } = await supabase.from('booking_holds').insert({
        id: holdId,
        short_token: shortToken,
        boat_id: boat.id,
        booking_date: bookingDate,
        start_time: slotCheck.formattedStartTime,
        duration_hours: pricing.durationHours,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        total_price: pricing.totalPrice,
        deposit_amount: pricing.depositAmount,
        stripe_session_id: session.id,
        stripe_session_url: session.url,
        status: 'pending_payment',
        expires_at: expiresAt.toISOString()
      });

      if (holdErr) throw holdErr;

      return res.status(200).json({
        url: session.url,
        session_id: session.id,
        hold_id: holdId,
        expires_at: expiresAt.toISOString(),
        pricing
      });
    } catch (err) {
      console.error('[instant-booking:create]', err);
      return res.status(400).json({ error: err.message || 'Unable to start online booking checkout.' });
    }
  }

  return null;
}

module.exports = {
  TURNAROUND_BUFFER_MINS,
  MIN_ADVANCE_NOTICE_HOURS,
  SALES_TAX_RATE,
  DEPOSIT_RATE,
  NYE_FIREWORKS_MULTIPLIER,
  NYE_FIREWORKS_START_MINS,
  isNyeFireworksCharter,
  getMiamiClockParts,
  miamiLocalToEpochMs,
  minsToTimeStr,
  extractTimeRangeFromTitle,
  parseTimePointToMins,
  eventToBlockedInterval,
  intervalsConflictWithBuffer,
  parseRawCalendarPayloadForBoat,
  expandCandidateIcalUrls,
  fetchLiveIcalForBoat,
  calculateServerInstantCharterPricing,
  getBoatLiveAvailabilitySnapshot,
  validateSlotAgainstSnapshot,
  insertBookingResilient,
  finalizeInstantOnlineBookingFromSession,
  finalizeAnyPaidStripeSession,
  reconcileOrphanedPaidHolds,
  handleInstantBookingHttp
};
