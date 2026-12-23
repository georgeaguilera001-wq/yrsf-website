/**
 * YRSF — Post-Charter Completion & Owner Commission Settlement Reminder Engine
 * ============================================================================
 * Shared idempotent engine invoked by:
 *   1. Vercel Schedules (`api/schedules/post-charter-reminders.mjs`) every 15 min
 *      in the background (even when all admin devices/browsers are closed).
 *   2. Authenticated Admin Dashboard heartbeat (`api/post-charter-reminders.js`)
 *      for near-instant alerts while the portal is open.
 *
 * Business Rules:
 *   - Charter Finish Time = `booking_date` + `start_time` + `duration_hours`
 *     evaluated in Miami / Eastern Time (`America/New_York`, DST-aware).
 *   - Cutoff = `activated_on_date` stored in `site_settings.post_charter_reminder_state`
 *     (initialized on first run to today's Miami date so historical bookings never spam).
 *   - Eligible Bookings = `status` in `['confirmed', 'completed']` (ignores `inquiry` & `cancelled`)
 *     where finish date >= `activated_on_date` AND `now >= endTimeMs`.
 *   - Unresolved = `booking.status !== 'completed'` OR `!isBookingOwnerSettled(booking, settlementsMap)`.
 *   - Cadence = Alert #1 immediately upon finishing, then every 2 hours
 *     (paused during overnight quiet hours 11:15 PM – 7:59 AM Miami time) until BOTH
 *     booking is `completed` AND owner commission is `settled`.
 */

const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');

const VAPID_PUBLIC_KEY = 'BGtkbcjrO12YMoDuq2sCQeHlu47uPx3SHTgFKZFYiBW8Qr0D9vgyZSZPdw6_4ZFEI9Snk1VEAj2qTYI1I1YxBXE';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'I0_d0vnesxbBSUmlDdOKibGo6vEXRO-Vu88QlSlm5j0';

const REMINDER_INTERVAL_MS = 2 * 60 * 60 * 1000;          // 2 hours
const ADDON_REMINDER_INTERVAL_MS = 2 * 60 * 60 * 1000;    // Every 2 hours for upcoming "Not sure yet" add-ons
const SAME_DAY_ADDON_INTERVAL_MS = 60 * 60 * 1000;        // Every 1 hour when departing today with unassigned add-on
const CRON_TOLERANCE_MS = 2 * 60 * 1000;                  // 2-min tolerance for cron tick alignment
const STATE_SETTINGS_KEY = 'post_charter_reminder_state';
const LOCK_SETTINGS_KEY = 'post_charter_reminder_lock';
const MIAMI_TZ = 'America/New_York';

let vapidConfigured = false;
function ensureVapid() {
  if (vapidConfigured) return;
  webpush.setVapidDetails('mailto:admin@yrsf.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidConfigured = true;
}

function getDefaultSupabaseClient() {
  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';
  return createClient(supabaseUrl, supabaseKey);
}

// ─── Timezone & Charter Finish-Time Utilities ────────────────────────────────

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
  const year = parseInt(parts.year, 10);
  const month = parseInt(parts.month, 10);
  const day = parseInt(parts.day, 10);
  const hour = parseInt(parts.hour, 10) % 24;
  const minute = parseInt(parts.minute, 10);
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  return { year, month, day, hour, minute, dateStr };
}

/**
 * Overnight quiet hours in Miami: 11:15 PM (23:15) through 7:59 AM (07:59).
 * Allows a 7:00 PM – 11:00 PM charter to fire its immediate finish alert at 11:00 PM,
 * then pauses repeating reminders overnight until 8:00 AM sharp.
 */
function isMiamiQuietHours(epochMs = Date.now()) {
  const { hour, minute } = getMiamiClockParts(epochMs);
  if (hour < 8) return true;
  if (hour === 23 && minute >= 15) return true;
  return false;
}

/**
 * Parses flexible `start_time` strings ("10:00 AM", "02:30 PM", "14:00", "Morning (10:00 AM)",
 * "10:00 AM - 2:00 PM") into `{ hour24, minute }`. Defaults to 12:00 PM if unspecified.
 */
function parseStartTimeTo24h(startTimeRaw) {
  const str = String(startTimeRaw || '').trim();
  if (!str) return { hour24: 12, minute: 0 };

  // Prefer explicit HH:MM AM/PM match first
  const ampmMatch = str.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2] || '0', 10);
    const mer = ampmMatch[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return { hour24: Math.min(23, Math.max(0, h)), minute: Math.min(59, Math.max(0, m)) };
  }

  // 24-hour HH:MM
  const h24Match = str.match(/\b(\d{1,2}):(\d{2})\b/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (h >= 0 && h <= 23) {
      return { hour24: h, minute: Math.min(59, Math.max(0, m)) };
    }
  }

  return { hour24: 12, minute: 0 };
}

/**
 * Converts a local Miami wall-clock date/time (`YYYY-MM-DD` + `hour24:minute`)
 * to an exact UTC epoch timestamp in ms (DST-accurate for both EST -05:00 and EDT -04:00).
 */
function miamiLocalToEpochMs(dateStr, hour24, minute) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);

  // Start with a UTC guess assuming -05:00 offset, then refine by comparing formatted Miami wall-clock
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

/**
 * Computes `{ startTimeMs, endTimeMs, endMiamiDateStr }` for a booking.
 */
function computeBookingWindow(booking) {
  if (!booking || !booking.booking_date) return null;
  const { hour24, minute } = parseStartTimeTo24h(booking.start_time);
  const startTimeMs = miamiLocalToEpochMs(booking.booking_date, hour24, minute);
  if (!startTimeMs) return null;
  const durationHrs = Math.max(0.5, parseFloat(booking.duration_hours) || 4);
  const endTimeMs = startTimeMs + Math.round(durationHrs * 3600 * 1000);
  const endMiamiDateStr = getMiamiClockParts(endTimeMs).dateStr;
  return { startTimeMs, endTimeMs, durationHrs, endMiamiDateStr };
}

/**
 * Checks whether a booking's owner payout / commission has been settled in either
 * `owner_payout_settlements` (`site_settings`) or the `[OwnerPayout: SETTLED|PAID ...]` tag.
 */
function isBookingOwnerSettled(booking, settlementsMap = {}) {
  if (!booking) return false;
  const s = settlementsMap && booking.id ? settlementsMap[booking.id] : null;
  if (s) {
    if (s.is_settled === true || s.status === 'paid') return true;
    const hasWholesale = Number(s.wholesale_rate || s.wholesale_amount || 0) > 0;
    const ownerDep = Number(s.owner_deposit_amount || 0);
    if (hasWholesale && (ownerDep <= 0 || s.owner_deposit_status === 'sent') && s.commission_status === 'paid_to_yrsf') {
      return true;
    }
  }
  const notes = String(booking.special_requests || '');
  if (/\[OwnerPayout:\s*(?:SETTLED|PAID)\b/i.test(notes)) {
    return true;
  }
  return false;
}

function formatElapsedSince(endTimeMs, nowMs) {
  const mins = Math.max(0, Math.round((nowMs - endTimeMs) / 60000));
  if (mins < 5) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins >= 15 ? `${hrs}h ${remMins}m ago` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h ago` : `${days}d ago`;
}

/**
 * Extracts add-ons and their person-in-charge assignment status from `booking.special_requests`.
 * Any add-on tagged `[AddonAssignee: <Name> | NOT_SURE_YET]` or missing a real assignee is flagged unassigned.
 */
function extractServerBookingAddonsStatus(booking) {
  const rawNotes = String(booking?.special_requests || '');
  if (!rawNotes) {
    return {
      addons: [],
      unassignedAddons: [],
      explicitNotSureAddons: [],
      hasUnassigned: false,
      hasExplicitNotSure: false
    };
  }

  const assigneeByAddon = new Map();
  const assignRx = /\[AddonAssignee:\s*([^\]|]+?)\s*\|\s*([^\]]*?)\s*\]/gi;
  let am;
  while ((am = assignRx.exec(rawNotes)) !== null) {
    const aName = String(am[1] || '').trim().toLowerCase();
    const aVal = String(am[2] || '').trim();
    if (aName) assigneeByAddon.set(aName, aVal);
  }

  const addons = [];
  const seen = new Set();
  const pushItem = (qty, rawBody, isCustom) => {
    let body = String(rawBody || '').trim();
    const priceTail = body.match(/\s*\(\$([0-9]+(?:\.[0-9]+)?)\)\s*$/);
    if (priceTail) body = body.slice(0, priceTail.index).trim();
    if (!body) return;
    const key = `${isCustom ? 'c' : 's'}:${qty}:${body.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);

    const rawWho = assigneeByAddon.get(body.toLowerCase()) || '';
    const isNotSureYet = /^not_sure_yet$|^not\s+sure\s+yet$/i.test(rawWho);
    const isAssigned = Boolean(rawWho && !isNotSureYet);
    addons.push({
      qty,
      name: body,
      assignee: isAssigned ? rawWho : (isNotSureYet ? 'NOT_SURE_YET' : ''),
      isNotSureYet,
      isAssigned,
      isUnassigned: !isAssigned
    });
  };

  const stdRx = /\[Addon:\s*(?:(\d+)x\s+)?([^\]]+?)\]/gi;
  let m;
  while ((m = stdRx.exec(rawNotes)) !== null) {
    pushItem(m[1] ? (parseInt(m[1], 10) || 1) : 1, m[2], false);
  }
  const custRx = /\[Custom Addon:\s*([^\]]+?)\]/gi;
  while ((m = custRx.exec(rawNotes)) !== null) {
    pushItem(1, m[1], true);
  }

  const unassignedAddons = addons.filter(a => a.isUnassigned);
  const explicitNotSureAddons = addons.filter(a => a.isNotSureYet);
  return {
    addons,
    unassignedAddons,
    explicitNotSureAddons,
    hasUnassigned: unassignedAddons.length > 0,
    hasExplicitNotSure: explicitNotSureAddons.length > 0
  };
}

// ─── Main Idempotent Reminder Check & Dispatch ───────────────────────────────

async function runPostCharterReminderCheck({
  supabase = null,
  webpushClient = webpush,
  nowMs = Date.now(),
  executionId = ''
} = {}) {
  const db = supabase || getDefaultSupabaseClient();
  if (webpushClient === webpush) ensureVapid();

  // 1. Short concurrency mutex (prevents double-send if schedule & open dashboard fire together)
  let lockAcquired = false;
  try {
    const { error: lockErr } = await db.from('site_settings').insert({
      key: LOCK_SETTINGS_KEY,
      value: { time: nowMs }
    });
    if (lockErr) {
      const { data: existingLock } = await db
        .from('site_settings')
        .select('value')
        .eq('key', LOCK_SETTINGS_KEY)
        .maybeSingle();
      if (existingLock?.value?.time && (nowMs - existingLock.value.time) < 45000) {
        return { skipped: true, reason: 'concurrent_lock' };
      }
      await db.from('site_settings').update({ value: { time: nowMs } }).eq('key', LOCK_SETTINGS_KEY);
    }
    lockAcquired = true;

    // 2. Load state, settlements, push subscriptions, notifications, and active bookings in parallel
    const todayMiamiDate = getMiamiClockParts(nowMs).dateStr;

    const [settingsRes, bookingsRes] = await Promise.all([
      db
        .from('site_settings')
        .select('key, value')
        .in('key', [
          STATE_SETTINGS_KEY,
          'owner_payout_settlements',
          'push_subscriptions',
          'admin_notifications'
        ]),
      db
        .from('bookings')
        .select('id, boat_id, boat_name, booking_date, start_time, duration_hours, customer_name, customer_phone, total_price, deposit_amount, refunded_amount, status, special_requests')
        .in('status', ['confirmed', 'completed'])
        .order('booking_date', { ascending: false })
        .limit(300)
    ]);

    if (bookingsRes.error) throw bookingsRes.error;

    const settingsByKey = {};
    for (const row of (settingsRes.data || [])) {
      settingsByKey[row.key] = row.value;
    }

    const rawState = (settingsByKey[STATE_SETTINGS_KEY] && typeof settingsByKey[STATE_SETTINGS_KEY] === 'object')
      ? settingsByKey[STATE_SETTINGS_KEY]
      : {};

    // Idempotency guard for Vercel Schedule executionId
    if (executionId && rawState.last_execution_id === executionId) {
      return { skipped: true, reason: 'duplicate_execution_id', executionId };
    }

    const activatedOnDate = rawState.activated_on_date || todayMiamiDate;
    const stateBookings = (rawState.bookings && typeof rawState.bookings === 'object')
      ? { ...rawState.bookings }
      : {};
    const stateAddons = (rawState.addon_reminders && typeof rawState.addon_reminders === 'object')
      ? { ...rawState.addon_reminders }
      : {};
    let stateDirty = !rawState.activated_on_date || Boolean(executionId);
    let notificationsDirty = false;

    const settlementsMap = (settingsByKey.owner_payout_settlements && typeof settingsByKey.owner_payout_settlements === 'object')
      ? settingsByKey.owner_payout_settlements
      : {};
    let subscriptions = Array.isArray(settingsByKey.push_subscriptions)
      ? [...settingsByKey.push_subscriptions]
      : [];
    let adminNotifications = Array.isArray(settingsByKey.admin_notifications)
      ? [...settingsByKey.admin_notifications]
      : [];

    const quietNow = isMiamiQuietHours(nowMs);
    const overdueUnresolved = [];
    const unassignedAddonBookings = [];
    const alertsSent = [];
    const deadEndpoints = new Set();

    // ── A. Check Active Upcoming / Same-Day Bookings with Unassigned ("Not sure yet") Add-Ons ──
    for (const b of (bookingsRes.data || [])) {
      if (!b || !b.id) continue;
      const win = computeBookingWindow(b);
      if (!win) continue;

      const addonStatus = extractServerBookingAddonsStatus(b);
      const prevAddonEntry = stateAddons[b.id];
      const isUpcomingOrActiveConfirmed =
        b.status === 'confirmed' &&
        b.booking_date >= todayMiamiDate &&
        nowMs < win.endTimeMs;

      const eligibleForAddonReminder =
        isUpcomingOrActiveConfirmed &&
        addonStatus.hasUnassigned &&
        (addonStatus.hasExplicitNotSure || b.booking_date >= activatedOnDate);

      if (!eligibleForAddonReminder) {
        if (prevAddonEntry && !prevAddonEntry.resolved_at) {
          stateAddons[b.id] = {
            ...prevAddonEntry,
            resolved_at: new Date(nowMs).toISOString()
          };
          stateDirty = true;
          adminNotifications = adminNotifications.map(n => {
            if (n && n.booking_id === b.id && n.action_type === 'addon_assign_required' && !n.read) {
              notificationsDirty = true;
              return { ...n, read: true };
            }
            return n;
          });
        }
        continue;
      }

      const isSameDay = b.booking_date === todayMiamiDate;
      const intervalMs = isSameDay ? SAME_DAY_ADDON_INTERVAL_MS : ADDON_REMINDER_INTERVAL_MS;
      const unassignedNames = addonStatus.unassignedAddons
        .map(a => `${a.qty > 1 ? `${a.qty}x ` : ''}${a.name}`)
        .join(', ');

      unassignedAddonBookings.push({
        id: b.id,
        boat_name: b.boat_name || 'Yacht Charter',
        customer_name: b.customer_name || 'Guest',
        booking_date: b.booking_date,
        start_time: b.start_time,
        isSameDay,
        unassigned_addons: addonStatus.unassignedAddons.map(a => a.name),
        reminder_count: (prevAddonEntry && !prevAddonEntry.resolved_at) ? (prevAddonEntry.reminder_count || 0) : 0,
        last_alerted_at: (prevAddonEntry && !prevAddonEntry.resolved_at) ? (prevAddonEntry.last_alerted_at || null) : null
      });

      const isBrandNewTrack = !prevAddonEntry || Boolean(prevAddonEntry.resolved_at);
      if (isBrandNewTrack && !isSameDay && addonStatus.hasExplicitNotSure) {
        // Admin just selected "Not sure yet" on a future reservation: arm the 2-hour timer so the first
        // push notification arrives in 2 hours (and repeats every 2 hours until assigned).
        const nowIso = new Date(nowMs).toISOString();
        stateAddons[b.id] = {
          reminder_count: 0,
          first_seen_at: nowIso,
          last_alerted_at: nowIso,
          resolved_at: null
        };
        stateDirty = true;
        continue;
      }

      if (quietNow) continue;

      const activePrev = isBrandNewTrack ? null : prevAddonEntry;
      const countSoFar = activePrev?.reminder_count || 0;
      const lastAlertMs = activePrev?.last_alerted_at ? Date.parse(activePrev.last_alerted_at) : 0;
      const isDue = !lastAlertMs || ((nowMs - lastAlertMs) >= (intervalMs - CRON_TOLERANCE_MS));
      if (!isDue) continue;

      const nextCount = countSoFar + 1;
      const boatLabel = b.boat_name || 'Yacht Charter';
      const guestLabel = b.customer_name ? ` (${b.customer_name})` : '';
      const pushTitle = isSameDay
        ? `🚨 URGENT TODAY: Assign Add-On (${boatLabel})`
        : `⏳ Assign Add-On #${nextCount}: ${boatLabel} (${b.booking_date})`;
      const pushBody = isSameDay
        ? `${boatLabel}${guestLabel} departs TODAY @ ${b.start_time || 'TBD'} — nobody is assigned to: ${unassignedNames}! Tap to assign now.`
        : `"Not sure yet" is still selected for ${unassignedNames} on ${b.booking_date} @ ${b.start_time || 'TBD'}. Tap to assign who is in charge.`;
      const targetUrl = `/admin/dashboard.html?assignAddonBooking=${encodeURIComponent(b.id)}`;

      adminNotifications = adminNotifications.filter(
        n => !(n && n.booking_id === b.id && n.action_type === 'addon_assign_required' && !n.read)
      );
      adminNotifications.unshift({
        id: `addon_assign_${b.id}_${nextCount}`,
        booking_id: b.id,
        action_type: 'addon_assign_required',
        title: pushTitle,
        message: pushBody,
        url: targetUrl,
        time: new Date(nowMs).toISOString(),
        read: false
      });
      notificationsDirty = true;

      let pushDeliveredCount = 0;
      if (subscriptions.length > 0 && webpushClient) {
        const payload = JSON.stringify({
          title: pushTitle,
          body: pushBody,
          url: targetUrl,
          tag: `addon-assign-${b.id}`,
          renotify: true,
          requireInteraction: true
        });
        await Promise.all(subscriptions.map(async (sub) => {
          try {
            await webpushClient.sendNotification(sub, payload);
            pushDeliveredCount++;
          } catch (pushErr) {
            if (pushErr && (pushErr.statusCode === 404 || pushErr.statusCode === 410)) {
              deadEndpoints.add(sub.endpoint);
            } else {
              console.warn('[addon-assign-reminders] Push delivery warning:', pushErr?.statusCode || pushErr?.message);
            }
          }
        }));
      }

      const nowIso = new Date(nowMs).toISOString();
      stateAddons[b.id] = {
        reminder_count: nextCount,
        first_seen_at: activePrev?.first_seen_at || nowIso,
        last_alerted_at: nowIso,
        resolved_at: null
      };
      stateDirty = true;

      alertsSent.push({
        type: 'addon_assign_required',
        booking_id: b.id,
        boat_name: boatLabel,
        reminder_count: nextCount,
        push_delivered: pushDeliveredCount
      });
    }

    for (const b of (bookingsRes.data || [])) {
      if (!b || !b.id) continue;
      const win = computeBookingWindow(b);
      if (!win) continue;

      // Respect historical cutoff date (only alert for charters finishing from activatedOnDate onward)
      if (win.endMiamiDateStr < activatedOnDate && b.booking_date < activatedOnDate) {
        continue;
      }

      const isCompleted = b.status === 'completed';
      const isSettled = isBookingOwnerSettled(b, settlementsMap);
      const prevEntry = stateBookings[b.id];

      if (isCompleted && isSettled) {
        if (prevEntry && !prevEntry.resolved_at) {
          stateBookings[b.id] = {
            ...prevEntry,
            resolved_at: new Date(nowMs).toISOString()
          };
          stateDirty = true;
        }
        continue;
      }

      // Not finished yet
      if (nowMs < win.endTimeMs) {
        continue;
      }

      const missingLabel = (!isCompleted && !isSettled)
        ? 'mark booking Completed & settle owner commissions'
        : (!isCompleted
            ? 'mark booking Completed'
            : 'settle owner commissions');

      overdueUnresolved.push({
        id: b.id,
        boat_name: b.boat_name || 'Yacht Charter',
        customer_name: b.customer_name || 'Guest',
        booking_date: b.booking_date,
        start_time: b.start_time,
        duration_hours: win.durationHrs,
        endTimeMs: win.endTimeMs,
        isCompleted,
        isSettled,
        reminder_count: prevEntry?.reminder_count || 0,
        last_alerted_at: prevEntry?.last_alerted_at || null
      });

      // Check whether a new push/alert is due right now
      if (quietNow) continue;

      const countSoFar = prevEntry?.reminder_count || 0;
      const lastAlertMs = prevEntry?.last_alerted_at ? Date.parse(prevEntry.last_alerted_at) : 0;
      const isDue = countSoFar === 0 || !lastAlertMs || ((nowMs - lastAlertMs) >= (REMINDER_INTERVAL_MS - CRON_TOLERANCE_MS));

      if (!isDue) continue;

      const nextCount = countSoFar + 1;
      const elapsedText = formatElapsedSince(win.endTimeMs, nowMs);
      const boatLabel = b.boat_name || 'Yacht Charter';
      const guestLabel = b.customer_name ? ` (${b.customer_name})` : '';

      const pushTitle = nextCount === 1
        ? `⚓ Charter Finished: ${boatLabel}`
        : `⏰ Reminder #${nextCount}: Settle ${boatLabel}`;
      const pushBody = `${boatLabel}${guestLabel} finished ${elapsedText}. Tap to ${missingLabel}.`;
      const targetUrl = `/admin/dashboard.html?settleBooking=${encodeURIComponent(b.id)}`;

      // 1) Prepend to Admin Portal persistent notifications (replace any older unread reminder for same booking so list stays clean)
      adminNotifications = adminNotifications.filter(
        n => !(n && n.booking_id === b.id && n.action_type === 'post_charter_settle' && !n.read)
      );
      const notifId = `post_charter_${b.id}_${nextCount}`;
      adminNotifications.unshift({
        id: notifId,
        booking_id: b.id,
        action_type: 'post_charter_settle',
        title: pushTitle,
        message: pushBody,
        url: targetUrl,
        time: new Date(nowMs).toISOString(),
        read: false
      });

      // 2) Send Web Push Notification to all subscribed admin phones/browsers
      let pushDeliveredCount = 0;
      if (subscriptions.length > 0 && webpushClient) {
        const payload = JSON.stringify({
          title: pushTitle,
          body: pushBody,
          url: targetUrl,
          tag: `post-charter-${b.id}`,
          renotify: true,
          requireInteraction: true
        });
        await Promise.all(subscriptions.map(async (sub) => {
          try {
            await webpushClient.sendNotification(sub, payload);
            pushDeliveredCount++;
          } catch (pushErr) {
            if (pushErr && (pushErr.statusCode === 404 || pushErr.statusCode === 410)) {
              deadEndpoints.add(sub.endpoint);
            } else {
              console.warn('[post-charter-reminders] Push delivery warning:', pushErr?.statusCode || pushErr?.message);
            }
          }
        }));
      }

      stateBookings[b.id] = {
        reminder_count: nextCount,
        first_alerted_at: prevEntry?.first_alerted_at || new Date(nowMs).toISOString(),
        last_alerted_at: new Date(nowMs).toISOString(),
        resolved_at: null
      };
      stateDirty = true;

      alertsSent.push({
        booking_id: b.id,
        boat_name: boatLabel,
        reminder_count: nextCount,
        push_delivered: pushDeliveredCount
      });
    }

    // Prune resolved entries older than 30 days to keep site_settings JSON tiny
    const thirtyDaysAgoMs = nowMs - 30 * 24 * 3600 * 1000;
    for (const [bId, entry] of Object.entries(stateBookings)) {
      if (entry?.resolved_at && Date.parse(entry.resolved_at) < thirtyDaysAgoMs) {
        delete stateBookings[bId];
        stateDirty = true;
      }
    }
    for (const [bId, entry] of Object.entries(stateAddons)) {
      if (entry?.resolved_at && Date.parse(entry.resolved_at) < thirtyDaysAgoMs) {
        delete stateAddons[bId];
        stateDirty = true;
      }
    }

    const dbWrites = [];

    if (alertsSent.length > 0 || notificationsDirty) {
      if (adminNotifications.length > 50) {
        adminNotifications = adminNotifications.slice(0, 50);
      }
      dbWrites.push(
        db.from('site_settings').upsert({
          key: 'admin_notifications',
          value: adminNotifications,
          updated_at: new Date(nowMs).toISOString()
        })
      );
    }

    if (deadEndpoints.size > 0) {
      const cleanedSubs = subscriptions.filter(s => !deadEndpoints.has(s.endpoint));
      dbWrites.push(
        db.from('site_settings').upsert({
          key: 'push_subscriptions',
          value: cleanedSubs,
          updated_at: new Date(nowMs).toISOString()
        })
      );
    }

    if (stateDirty) {
      dbWrites.push(
        db.from('site_settings').upsert({
          key: STATE_SETTINGS_KEY,
          value: {
            activated_on_date: activatedOnDate,
            last_execution_id: executionId || rawState.last_execution_id || '',
            last_checked_at: new Date(nowMs).toISOString(),
            bookings: stateBookings,
            addon_reminders: stateAddons
          },
          updated_at: new Date(nowMs).toISOString()
        })
      );
    }

    if (dbWrites.length > 0) {
      await Promise.all(dbWrites);
    }

    return {
      ok: true,
      activated_on_date: activatedOnDate,
      quiet_hours: quietNow,
      overdue_count: overdueUnresolved.length,
      overdue_bookings: overdueUnresolved,
      unassigned_addon_count: unassignedAddonBookings.length,
      unassigned_addon_bookings: unassignedAddonBookings,
      alerts_sent_count: alertsSent.length,
      alerts_sent: alertsSent
    };
  } finally {
    if (lockAcquired) {
      try { await db.from('site_settings').delete().eq('key', LOCK_SETTINGS_KEY); } catch {}
    }
  }
}

module.exports = {
  REMINDER_INTERVAL_MS,
  ADDON_REMINDER_INTERVAL_MS,
  SAME_DAY_ADDON_INTERVAL_MS,
  STATE_SETTINGS_KEY,
  getMiamiClockParts,
  isMiamiQuietHours,
  parseStartTimeTo24h,
  miamiLocalToEpochMs,
  computeBookingWindow,
  isBookingOwnerSettled,
  extractServerBookingAddonsStatus,
  formatElapsedSince,
  runPostCharterReminderCheck
};
