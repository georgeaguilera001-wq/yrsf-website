/**
 * YRSF — Post-Charter Completion & Owner Commission Settlement Alert Controller
 * =============================================================================
 * Powers:
 *  1. Live "Action Required: Finished Charters" banner across the Admin Portal
 *  2. 2-minute heartbeat to `/api/post-charter-reminders` while the portal is open
 *     (complementing the every-15-min Vercel Schedule when the portal is closed)
 *  3. 1-click "Complete & Settle Owner" & deep-link handling from Web Push
 *     notifications (`/admin/dashboard.html?settleBooking=<bookingId>`)
 */

import { escapeHtml } from '../utils/dom.js';

const MIAMI_TZ = 'America/New_York';

export function getMiamiClockPartsClient(epochMs = Date.now()) {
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

export function parseStartTimeClient(startTimeRaw) {
  const str = String(startTimeRaw || '').trim();
  if (!str) return { hour24: 12, minute: 0 };

  const ampmMatch = str.match(/\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM)\b/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2] || '0', 10);
    const mer = ampmMatch[3].toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return { hour24: Math.min(23, Math.max(0, h)), minute: Math.min(59, Math.max(0, m)) };
  }

  const h24Match = str.match(/\b(\d{1,2}):(\d{2})\b/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (h >= 0 && h <= 23) return { hour24: h, minute: Math.min(59, Math.max(0, m)) };
  }

  return { hour24: 12, minute: 0 };
}

export function miamiLocalToEpochMsClient(dateStr, hour24, minute) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);

  let guessMs = Date.UTC(year, month - 1, day, hour24 + 5, minute, 0, 0);
  for (let i = 0; i < 2; i++) {
    const actual = getMiamiClockPartsClient(guessMs);
    const targetWallUtc = Date.UTC(year, month - 1, day, hour24, minute, 0, 0);
    const actualWallUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, 0, 0);
    const diffMs = targetWallUtc - actualWallUtc;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }
  return guessMs;
}

export function computeClientBookingWindow(booking) {
  if (!booking || !booking.booking_date) return null;
  const { hour24, minute } = parseStartTimeClient(booking.start_time);
  const startTimeMs = miamiLocalToEpochMsClient(booking.booking_date, hour24, minute);
  if (!startTimeMs) return null;
  const durationHrs = Math.max(0.5, parseFloat(booking.duration_hours) || 4);
  const endTimeMs = startTimeMs + Math.round(durationHrs * 3600 * 1000);
  const endMiamiDateStr = getMiamiClockPartsClient(endTimeMs).dateStr;
  return { startTimeMs, endTimeMs, durationHrs, endMiamiDateStr };
}

function formatElapsedClient(endTimeMs, nowMs = Date.now()) {
  const mins = Math.max(0, Math.round((nowMs - endTimeMs) / 60000));
  if (mins < 5) return 'just finished';
  if (mins < 60) return `finished ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins >= 15 ? `finished ${hrs}h ${remMins}m ago` : `finished ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `finished ${days}d ${remHrs}h ago` : `finished ${days}d ago`;
}

export function initPostCharterAlertController({
  supabase,
  getBookingsCache,
  getOwnerPayoutForBooking,
  extractBookingAddonsDetails,
  openMarkOwnerPaidModal,
  openAssignAddonBooking,
  getAdminAuthHeaders,
  showToast,
  onBookingStatusMutated
}) {
  let activatedOnDate = (() => {
    try {
      return localStorage.getItem('yrsf_post_charter_cutoff_date') || getMiamiClockPartsClient().dateStr;
    } catch {
      return getMiamiClockPartsClient().dateStr;
    }
  })();

  let isPushSubscribed = false;
  let pendingDeepLinkBookingId = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('settleBooking') || '';
    } catch {
      return '';
    }
  })();
  let pendingAddonAssignBookingId = (() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('assignAddonBooking') || '';
    } catch {
      return '';
    }
  })();

  // Check push subscription state for banner helper pill
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
    navigator.serviceWorker.ready.then(async (reg) => {
      try {
        const sub = await reg.pushManager.getSubscription();
        isPushSubscribed = Boolean(sub);
        renderBanner();
      } catch {}
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg && msg.type === 'OPEN_POST_CHARTER_SETTLEMENT') {
        let settleId = msg.bookingId || '';
        let addonId = '';
        if (msg.url) {
          try {
            const u = new URL(msg.url, window.location.origin);
            settleId = settleId || u.searchParams.get('settleBooking') || '';
            addonId = u.searchParams.get('assignAddonBooking') || '';
          } catch {}
        }
        if (addonId) {
          openAddonAssignmentNow(addonId);
        } else if (settleId) {
          openBookingSettlementNow(settleId);
        }
      }
    });
  }

  // Load persisted cutoff date from site_settings so all devices share exact cutoff
  if (supabase) {
    supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'post_charter_reminder_state')
      .maybeSingle()
      .then(({ data }) => {
        if (data?.value?.activated_on_date) {
          activatedOnDate = data.value.activated_on_date;
          try { localStorage.setItem('yrsf_post_charter_cutoff_date', activatedOnDate); } catch {}
          renderBanner();
        }
      })
      .catch(() => {});
  }

  function getOverdueUnresolvedBookings() {
    const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
    const nowMs = Date.now();
    const list = [];

    for (const b of bookings) {
      if (!b || !b.id) continue;
      if (b.status !== 'confirmed' && b.status !== 'completed') continue;

      const win = computeClientBookingWindow(b);
      if (!win) continue;

      if (win.endMiamiDateStr < activatedOnDate && b.booking_date < activatedOnDate) {
        continue;
      }
      if (nowMs < win.endTimeMs) continue;

      const isCompleted = b.status === 'completed';
      const payout = typeof getOwnerPayoutForBooking === 'function'
        ? getOwnerPayoutForBooking(b)
        : { isSettled: false, hasWholesaleRate: false, commissionDueAmount: 0, balanceOwedToOwner: 0 };
      const isSettled = Boolean(payout?.isSettled);

      if (isCompleted && isSettled) continue;

      list.push({
        booking: b,
        win,
        isCompleted,
        isSettled,
        payout
      });
    }

    // Most recently finished first
    list.sort((a, b) => b.win.endTimeMs - a.win.endTimeMs);
    return list;
  }

  function getUnassignedAddonBookings() {
    if (typeof extractBookingAddonsDetails !== 'function') return [];
    const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
    const nowMs = Date.now();
    const todayMiami = getMiamiClockPartsClient(nowMs).dateStr;
    const list = [];

    for (const b of bookings) {
      if (!b || !b.id) continue;
      if (b.status !== 'confirmed') continue;
      if (b.booking_date < todayMiami) continue;

      const win = computeClientBookingWindow(b);
      if (win && nowMs >= win.endTimeMs) continue;

      const details = extractBookingAddonsDetails(b);
      if (!details || !details.hasUnassignedAddons) continue;
      if (!details.hasExplicitNotSure && b.booking_date < activatedOnDate) continue;

      list.push({
        booking: b,
        isSameDay: b.booking_date === todayMiami,
        unassignedAddons: details.unassignedAddons
      });
    }

    list.sort((a, b) => {
      if (a.isSameDay !== b.isSameDay) return a.isSameDay ? -1 : 1;
      return String(a.booking.booking_date || '').localeCompare(String(b.booking.booking_date || ''));
    });
    return list;
  }

  function openBookingSettlementNow(bookingId) {
    const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
    const found = bookings.find(x => String(x.id) === String(bookingId));
    if (!found) return false;
    if (typeof openMarkOwnerPaidModal === 'function') {
      openMarkOwnerPaidModal(found.id);
      return true;
    }
    return false;
  }

  function openAddonAssignmentNow(bookingId) {
    const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
    const found = bookings.find(x => String(x.id) === String(bookingId));
    if (!found) return false;
    if (typeof openAssignAddonBooking === 'function') {
      openAssignAddonBooking(found.id);
      return true;
    }
    return false;
  }

  function tryConsumeDeepLink() {
    if (pendingDeepLinkBookingId) {
      if (openBookingSettlementNow(pendingDeepLinkBookingId)) {
        pendingDeepLinkBookingId = '';
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('settleBooking');
          window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        } catch {}
      }
    }
    if (pendingAddonAssignBookingId) {
      if (openAddonAssignmentNow(pendingAddonAssignBookingId)) {
        pendingAddonAssignBookingId = '';
        try {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('assignAddonBooking');
          window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        } catch {}
      }
    }
  }

  async function quickMarkBookingCompleted(bookingId) {
    const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
    const found = bookings.find(x => String(x.id) === String(bookingId));
    if (!found) return;

    found.status = 'completed';
    renderBanner();
    try {
      const { error } = await supabase.from('bookings').update({ status: 'completed' }).eq('id', found.id);
      if (error) throw error;
      const payout = typeof getOwnerPayoutForBooking === 'function' ? getOwnerPayoutForBooking(found) : null;
      if (payout?.isSettled) {
        await clearNotificationsForBooking(found.id);
        showToast(`✓ ${found.boat_name || 'Charter'} marked Completed & fully settled!`, 'success');
      } else {
        showToast(`✓ ${found.boat_name || 'Charter'} marked Completed — remember to settle owner commissions.`, 'info');
      }
      if (typeof onBookingStatusMutated === 'function') onBookingStatusMutated();
      renderBanner();
    } catch (err) {
      found.status = 'confirmed';
      renderBanner();
      showToast('Error marking booking completed: ' + (err.message || err), 'error');
    }
  }

  async function clearNotificationsForBooking(bookingId) {
    try {
      let localNotifs = [];
      const rawN = localStorage.getItem('yrsf_admin_notifications');
      if (rawN && rawN !== 'undefined') localNotifs = JSON.parse(rawN);
      let changed = false;
      localNotifs = localNotifs.map(n => {
        if (n && n.booking_id === bookingId && !n.read) {
          changed = true;
          return { ...n, read: true };
        }
        return n;
      });
      if (changed) {
        localStorage.setItem('yrsf_admin_notifications', JSON.stringify(localNotifs));
        if (typeof window.updateGlobalNotifications === 'function') {
          window.updateGlobalNotifications(localNotifs);
        }
      }
      if (supabase) {
        const { data: currentDb } = await supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'admin_notifications')
          .maybeSingle();
        if (Array.isArray(currentDb?.value)) {
          const updatedDb = currentDb.value.map(n =>
            (n && n.booking_id === bookingId) ? { ...n, read: true } : n
          );
          await supabase
            .from('site_settings')
            .update({ value: updatedDb })
            .eq('key', 'admin_notifications');
        }
      }
    } catch {}
  }

  async function clearAddonNotificationsForBooking(bookingId) {
    try {
      let localNotifs = [];
      const rawN = localStorage.getItem('yrsf_admin_notifications');
      if (rawN && rawN !== 'undefined') localNotifs = JSON.parse(rawN);
      let changed = false;
      localNotifs = localNotifs.map(n => {
        if (n && n.booking_id === bookingId && n.action_type === 'addon_assign_required' && !n.read) {
          changed = true;
          return { ...n, read: true };
        }
        return n;
      });
      if (changed) {
        localStorage.setItem('yrsf_admin_notifications', JSON.stringify(localNotifs));
        if (typeof window.updateGlobalNotifications === 'function') {
          window.updateGlobalNotifications(localNotifs);
        }
      }
      if (supabase) {
        const { data: currentDb } = await supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'admin_notifications')
          .maybeSingle();
        if (Array.isArray(currentDb?.value)) {
          const updatedDb = currentDb.value.map(n =>
            (n && n.booking_id === bookingId && n.action_type === 'addon_assign_required') ? { ...n, read: true } : n
          );
          await supabase
            .from('site_settings')
            .update({ value: updatedDb })
            .eq('key', 'admin_notifications');
        }
      }
    } catch {}
  }

  function renderBanner() {
    tryConsumeDeepLink();
    const bannerEl = document.getElementById('post-charter-alerts-banner');
    if (!bannerEl) return;

    const overdue = getOverdueUnresolvedBookings();
    const unassignedAddonsList = getUnassignedAddonBookings();
    if (overdue.length === 0 && unassignedAddonsList.length === 0) {
      bannerEl.classList.add('hidden');
      bannerEl.innerHTML = '';
      return;
    }

    const nowMs = Date.now();
    bannerEl.classList.remove('hidden');

    const hasSameDayAddon = unassignedAddonsList.some(x => x.isSameDay);
    const addonBannerHtml = unassignedAddonsList.length > 0 ? `
      <div class="rounded-2xl border-2 ${hasSameDayAddon ? 'border-red-500 bg-red-50' : 'border-amber-300 bg-amber-50'} p-4 shadow-sm ${overdue.length > 0 ? 'mb-3' : ''}">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b ${hasSameDayAddon ? 'border-red-200' : 'border-amber-200'}">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl ${hasSameDayAddon ? 'bg-red-600' : 'bg-amber-500'} text-white flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[20px]">${hasSameDayAddon ? 'warning' : 'person_alert'}</span>
            </div>
            <div>
              <h3 class="font-headline text-sm font-extrabold text-slate-900">
                ${hasSameDayAddon ? '🚨 SAME-DAY URGENT: ' : ''}${unassignedAddonsList.length} Reservation${unassignedAddonsList.length === 1 ? '' : 's'} Need an Add-On Person Assigned
              </h3>
              <p class="text-xs ${hasSameDayAddon ? 'text-red-700 font-semibold' : 'text-amber-800'}">
                Push reminders repeat every 2 hours (and every 1 hour on the day of departure) until someone is assigned to every add-on.
              </p>
            </div>
          </div>
          ${!isPushSubscribed ? `
            <button type="button" class="banner-enable-push-shortcut px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer">
              <span class="material-symbols-outlined text-[15px]">notifications</span> Enable Push Alerts
            </button>
          ` : ''}
        </div>
        <div class="space-y-2">
          ${unassignedAddonsList.map(({ booking: b, isSameDay, unassignedAddons }) => `
            <div class="p-3 rounded-xl bg-white border ${isSameDay ? 'border-red-400' : 'border-amber-200'} flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2 mb-1">
                  ${isSameDay ? '<span class="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold uppercase">DEPARTING TODAY</span>' : ''}
                  <span class="font-headline font-extrabold text-sm text-slate-900">${escapeHtml(b.boat_name || 'Yacht Charter')}</span>
                  <span class="text-xs font-semibold text-slate-700">&bull; ${escapeHtml(b.customer_name || 'Guest')}</span>
                  <span class="font-mono text-xs text-slate-500">${escapeHtml(b.booking_date || '')} @ ${escapeHtml(b.start_time || 'TBD')}</span>
                </div>
                <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span class="font-bold ${isSameDay ? 'text-red-700' : 'text-amber-900'}">Unassigned Add-ons:</span>
                  ${unassignedAddons.map(a => `<span class="px-2 py-0.5 rounded-md ${isSameDay ? 'bg-red-100 text-red-800 border border-red-300' : 'bg-amber-100 text-amber-950 border border-amber-300'} text-[10.5px] font-bold">${a.qty > 1 ? `${a.qty}× ` : ''}${escapeHtml(a.name)}</span>`).join('')}
                </div>
              </div>
              <div class="shrink-0">
                <button type="button" data-assign-addon-booking="${escapeHtml(String(b.id))}" class="px-3.5 py-1.5 rounded-xl ${isSameDay ? 'bg-red-600 hover:bg-red-700' : 'bg-[#0b1528] hover:bg-[#162744]'} text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer">
                  <span class="material-symbols-outlined text-[15px]">person_add</span>
                  Assign Person in Charge
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : '';

    const overdueBannerHtml = overdue.length > 0 ? `
      <div class="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-amber-200">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[20px]">notifications_active</span>
            </div>
            <div>
              <h3 class="font-headline text-sm font-extrabold text-slate-900">
                Action Required: ${overdue.length} Finished Charter${overdue.length === 1 ? '' : 's'} Need Completion &amp; Commission Settlement
              </h3>
              <p class="text-xs text-amber-800">
                Push reminders repeat every 2 hours (8 AM – 11 PM) until each finished charter is marked <b>Completed</b> and <b>Owner Settled</b>.
              </p>
            </div>
          </div>
          ${!isPushSubscribed ? `
            <button type="button" id="banner-enable-push-shortcut" class="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer">
              <span class="material-symbols-outlined text-[15px]">notifications</span> Enable Push Alerts on Device
            </button>
          ` : `
            <span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 shrink-0">
              <span class="material-symbols-outlined text-[13px]">check_circle</span> Push Reminders Active
            </span>
          `}
        </div>

        <div class="space-y-2">
          ${overdue.map(({ booking: b, win, isCompleted, isSettled, payout }) => {
            const elapsed = formatElapsedClient(win.endTimeMs, nowMs);
            const commSummary = isSettled
              ? 'Commission Settled ✓'
              : (!payout.hasWholesaleRate
                  ? 'Commission: Set Wholesale Rate'
                  : (payout.commissionDueAmount > 0
                      ? `Owner Sends Back $${payout.commissionDueAmount.toFixed(2)}`
                      : (payout.balanceOwedToOwner > 0
                          ? `Owe Owner $${payout.balanceOwedToOwner.toFixed(2)}`
                          : 'Commission: Ready to Settle')));

            return `
              <div class="p-3 rounded-xl bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2 mb-1">
                    <span class="font-headline font-extrabold text-sm text-slate-900">${escapeHtml(b.boat_name || 'Yacht Charter')}</span>
                    <span class="text-xs font-semibold text-slate-700">&bull; ${escapeHtml(b.customer_name || 'Guest')}</span>
                    <span class="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold uppercase">${escapeHtml(elapsed)}</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span class="font-mono text-slate-500">${escapeHtml(b.booking_date || '')} @ ${escapeHtml(b.start_time || '12:00 PM')} (${win.durationHrs}h)</span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${isCompleted ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}">
                      ${isCompleted ? 'Booking: Completed ✓' : 'Booking: Needs Completion'}
                    </span>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${isSettled ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-purple-50 text-purple-900 border-purple-200'}">
                      ${escapeHtml(commSummary)}
                    </span>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-2 shrink-0">
                  ${!isCompleted ? `
                    <button type="button" data-post-charter-complete="${b.id}" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer">
                      <span class="material-symbols-outlined text-[15px]">task_alt</span> Mark Completed
                    </button>
                  ` : ''}
                  <button type="button" data-post-charter-settle="${b.id}" class="px-3.5 py-1.5 rounded-xl bg-[#0b1528] hover:bg-[#162744] text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer">
                    <span class="material-symbols-outlined text-[15px] text-[#38bdf8]">handshake</span>
                    ${!isCompleted && !isSettled ? 'Complete &amp; Settle Owner' : (!isSettled ? 'Settle Owner Commissions' : 'Complete Booking')}
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : '';

    bannerEl.innerHTML = addonBannerHtml + overdueBannerHtml;

    bannerEl.querySelector('#banner-enable-push-shortcut')?.addEventListener('click', () => {
      document.getElementById('enable-push-btn')?.click();
    });
    bannerEl.querySelectorAll('.banner-enable-push-shortcut').forEach(btn => {
      btn.addEventListener('click', () => document.getElementById('enable-push-btn')?.click());
    });
    bannerEl.querySelectorAll('[data-assign-addon-booking]').forEach(btn => {
      btn.addEventListener('click', () => {
        openAddonAssignmentNow(btn.getAttribute('data-assign-addon-booking'));
      });
    });

    bannerEl.querySelectorAll('[data-post-charter-complete]').forEach(btn => {
      btn.addEventListener('click', () => {
        quickMarkBookingCompleted(btn.getAttribute('data-post-charter-complete'));
      });
    });

    bannerEl.querySelectorAll('[data-post-charter-settle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const bId = btn.getAttribute('data-post-charter-settle');
        const bookings = (typeof getBookingsCache === 'function' ? getBookingsCache() : []) || [];
        const b = bookings.find(x => String(x.id) === String(bId));
        if (!b) return;
        const payout = typeof getOwnerPayoutForBooking === 'function' ? getOwnerPayoutForBooking(b) : null;
        if (payout?.isSettled && b.status !== 'completed') {
          quickMarkBookingCompleted(b.id);
        } else {
          openBookingSettlementNow(b.id);
        }
      });
    });
  }

  async function triggerServerReminderHeartbeat() {
    try {
      const headers = typeof getAdminAuthHeaders === 'function' ? await getAdminAuthHeaders(true) : {};
      if (!headers.Authorization) return;
      const res = await fetch('/api/post-charter-reminders', {
        method: 'POST',
        headers
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.activated_on_date) {
        activatedOnDate = data.activated_on_date;
        try { localStorage.setItem('yrsf_post_charter_cutoff_date', activatedOnDate); } catch {}
      }
      renderBanner();
    } catch {}
  }

  // Expose helper globally for notification bell clicks
  window.openPostCharterSettleFlow = (bookingId) => openBookingSettlementNow(bookingId);

  // Run server heartbeat shortly after boot and every 2 minutes while portal is open
  setTimeout(triggerServerReminderHeartbeat, 6000);
  setInterval(() => {
    renderBanner();
    triggerServerReminderHeartbeat();
  }, 120 * 1000);

  return {
    renderBanner,
    clearNotificationsForBooking,
    clearAddonNotificationsForBooking,
    isBookingPastFinishTime(booking) {
      const win = computeClientBookingWindow(booking);
      return Boolean(win && Date.now() >= win.endTimeMs);
    }
  };
}
