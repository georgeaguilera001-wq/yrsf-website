const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');
const { fetchLiveIcalForBoat } = require('../lib/instant-booking-handler.js');

const VAPID_PUBLIC_KEY = 'BGtkbcjrO12YMoDuq2sCQeHlu47uPx3SHTgFKZFYiBW8Qr0D9vgyZSZPdw6_4ZFEI9Snk1VEAj2qTYI1I1YxBXE';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || 'I0_d0vnesxbBSUmlDdOKibGo6vEXRO-Vu88QlSlm5j0';

webpush.setVapidDetails(
  'mailto:admin@yrsf.com',
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY
);

const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';
const supabase = createClient(supabaseUrl, supabaseKey);

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // --- GLOBAL EXECUTION MUTEX ---
  const lockKey = 'ical_sync_execution_lock';
  const lockTime = Date.now();
  let lockAcquired = false;

  try {
    const { error: lockErr } = await supabase.from('site_settings').insert({
      key: lockKey,
      value: { time: lockTime }
    });

    if (lockErr) {
      // Lock already exists. Check if it's stale (> 5 minutes)
      const { data: existingLock } = await supabase.from('site_settings').select('value').eq('key', lockKey).single();
      if (existingLock && existingLock.value && (lockTime - existingLock.value.time) < 300000) {
        console.log('Concurrent sync in progress. Aborting to prevent race conditions.');
        return res.status(429).json({ message: 'Concurrent sync in progress. Aborted.' });
      }
      // Lock is stale. Overtake it safely.
      await supabase.from('site_settings').update({ value: { time: lockTime } }).eq('key', lockKey);
    }
    
    lockAcquired = true;

    // 1. Fetch active boats with iCal feeds
    const { data: fleetCache, error: fleetErr } = await supabase
      .from('boats')
      .select('*')
      .eq('status', 'active');

    if (fleetErr) throw fleetErr;

    const boatsWithIcal = fleetCache.filter(b => b.ical_feed_url);
    if (boatsWithIcal.length === 0) {
      return res.status(200).json({ message: 'No active yachts with iCal feeds found.' });
    }

    let externalIcsEvents = [];
    const successfulBoatIds = new Set();
    
    const cutoffDateObj = new Date();
    cutoffDateObj.setDate(1);
    cutoffDateObj.setMonth(cutoffDateObj.getMonth() - 1);
    cutoffDateObj.setHours(0, 0, 0, 0);
    const cutoffDateStr = cutoffDateObj.toISOString().split('T')[0];

    await Promise.all(boatsWithIcal.map(async (boat) => {
      try {
        const { liveSyncOk, events } = await fetchLiveIcalForBoat(boat, cutoffDateStr);
        if (liveSyncOk) {
          successfulBoatIds.add(boat.id);
          externalIcsEvents = externalIcsEvents.concat(events);
        } else {
          console.warn(`Could not fetch valid iCal data for ${boat.name}`);
        }
      } catch (err) {
        console.error('Error syncing boat ' + boat.name, err);
      }
    }));

    // Deduplicate exact matches using the stable external_id
    const deduped = [];
    const seen = new Set();
    for (const ev of externalIcsEvents) {
      const key = `${ev.boat_id}_${ev.external_id}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(ev);
      }
    }

    const { data: cachedSetting } = await supabase.from('site_settings').select('value').eq('key', 'cached_ical_events').single();
    const oldEvents = (cachedSetting && cachedSetting.value && Array.isArray(cachedSetting.value)) ? cachedSetting.value : [];
    
    let newNotificationsCreated = 0;
    let existingEventsCount = 0;
    let retriedEventsCount = 0;
    
    const trulyNewEvents = [];
    const eventsToNotify = [];
    
    const oldEventKeys = new Map();
    const oldContentSigs = new Map();
    const boatsWithHistory = new Set();
    const makeContentSig = (e) =>
      `sig_${e.boat_id}_${e.booking_date}_${String(e.start_time || '').trim()}_${String(e.customer_name || '').trim()}`;
    const makeDateNameSig = (e) =>
      `dn_${e.boat_id}_${e.booking_date}_${String(e.customer_name || '').trim()}`;

    oldEvents.forEach(ev => {
      boatsWithHistory.add(ev.boat_id);
      const extId = ev.external_id || `fb_${ev.boat_id}_${ev.booking_date}_${ev.start_time}_${ev.customer_name}`;
      oldEventKeys.set(`${ev.boat_id}_${extId}`, ev);
      oldContentSigs.set(makeContentSig(ev), ev);
      oldContentSigs.set(makeDateNameSig(ev), ev);
    });

    const todayMiamiStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
    const allowExternalPush = req.query?.notify_external === '1';

    // Determine what is new (matching both UID external_id and admin-dashboard content signature)
    for (const ev of deduped) {
      const key = `${ev.boat_id}_${ev.external_id}`;
      const matchedOld =
        oldEventKeys.get(key) ||
        oldContentSigs.get(makeContentSig(ev)) ||
        oldContentSigs.get(makeDateNameSig(ev)) ||
        null;

      if (matchedOld) {
        existingEventsCount++;
        ev.notified = true;
      } else {
        trulyNewEvents.push(ev);
        // External iCal feeds reflect owner calendar blocks (not YRSF customer bookings).
        // Do not spam push notifications unless notify_external=1 AND the date is today or in the future.
        if (allowExternalPush && boatsWithHistory.has(ev.boat_id) && ev.booking_date >= todayMiamiStr) {
          ev.notified = false;
          eventsToNotify.push(ev);
        } else {
          ev.notified = true;
        }
      }
    }

    if (eventsToNotify.length > 0) {
      const { data: notifSetting } = await supabase.from('site_settings').select('value').eq('key', 'admin_notifications').single();
      let adminNotifications = (notifSetting && notifSetting.value && Array.isArray(notifSetting.value)) ? notifSetting.value : [];
      
      const { data: subSettings } = await supabase.from('site_settings').select('value').eq('key', 'push_subscriptions').single();
      const subscriptions = (subSettings && subSettings.value && Array.isArray(subSettings.value)) ? subSettings.value : [];
      
      for (const newEv of eventsToNotify) {
        try {
          const dateObj = new Date(newEv.booking_date + 'T12:00:00');
          const formattedDate = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
          
          adminNotifications.unshift({
            id: 'notif_' + Math.random().toString(36).substr(2, 9),
            title: 'New Reservation',
            message: `A new reservation has been added to ${newEv.boat_name} on ${formattedDate}`,
            time: new Date().toISOString(),
            read: false
          });
          
          if (subscriptions.length > 0) {
            const payload = JSON.stringify({
              title: 'New Reservation!',
              body: `A new reservation has been added to ${newEv.boat_name} on ${formattedDate}`,
              url: '/admin/dashboard.html'
            });
            const pushPromises = subscriptions.map(sub => 
              webpush.sendNotification(sub, payload).catch(err => console.error('Push error:', err.statusCode))
            );
            await Promise.all(pushPromises);
          }
          
          newNotificationsCreated++;
          newEv.notified = true; // Safely mark as successfully notified!
        } catch (err) {
          console.error(`Notification pipeline failed for event ${newEv.external_id}:`, err);
          newEv.notified = false; // Preserves flag for next sync to retry
        }
      }

      if (newNotificationsCreated > 0) {
        if (adminNotifications.length > 50) adminNotifications = adminNotifications.slice(0, 50);
        await supabase.from('site_settings').upsert({
          key: 'admin_notifications',
          value: adminNotifications,
          updated_at: new Date().toISOString()
        });
      }
    }

    // Handle Cache Merging (Deletions strategy)
    const retainedOldEvents = oldEvents.filter(ev => !successfulBoatIds.has(ev.boat_id));
    const oldEventsForSuccessfulBoatsCount = oldEvents.length - retainedOldEvents.length;
    
    // Add all deduped events (which now include correct `notified` flags)
    const mergedEvents = [...retainedOldEvents, ...deduped];
    const deletedEventsCount = Math.max(0, oldEventsForSuccessfulBoatsCount - existingEventsCount);

    const nowIso = new Date().toISOString();
    const { data: prevVerifiedRes } = await supabase.from('site_settings').select('value').eq('key', 'ical_verified_boats').maybeSingle();
    const verifiedBoatsMap = (prevVerifiedRes?.value && typeof prevVerifiedRes.value === 'object' && !Array.isArray(prevVerifiedRes.value))
      ? { ...prevVerifiedRes.value }
      : {};
    for (const bid of successfulBoatIds) {
      verifiedBoatsMap[bid] = nowIso;
    }

    await supabase.from('site_settings').upsert([
      {
        key: 'cached_ical_events',
        value: mergedEvents,
        updated_at: nowIso
      },
      {
        key: 'ical_verified_boats',
        value: verifiedBoatsMap,
        updated_at: nowIso
      }
    ]);

    // Server-side Logging
    console.log('\n--- Calendar Sync Started ---');
    console.log(`Boats processed: ${successfulBoatIds.size} / ${boatsWithIcal.length}`);
    console.log(`Events fetched: ${deduped.length}`);
    console.log(`Existing events: ${existingEventsCount}`);
    console.log(`New events: ${trulyNewEvents.length}`);
    console.log(`Retried notifications: ${retriedEventsCount}`);
    console.log(`Deleted events: ${deletedEventsCount}`);
    console.log(`Successful Notifications: ${newNotificationsCreated}`);
    if (eventsToNotify.length > 0) {
      console.log('\nEvents processed for notification:');
      eventsToNotify.forEach(ev => console.log(`- ${ev.customer_name} (external ID: ${ev.external_id}) [Notified: ${ev.notified}]`));
    }
    console.log('-----------------------------\n');

    return res.status(200).json({ success: true, eventsCount: deduped.length, newEvents: trulyNewEvents.length });

  } catch (error) {
    console.error('Auto-sync Error:', error);
    return res.status(500).json({ error: error.message });
  } finally {
    if (lockAcquired) {
      await supabase.from('site_settings').delete().eq('key', lockKey);
    }
  }
}
