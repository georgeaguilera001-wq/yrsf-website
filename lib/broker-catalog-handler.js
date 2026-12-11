const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const {
  TURNAROUND_BUFFER_MINS,
  getMiamiClockParts,
  minsToTimeStr,
  eventToBlockedInterval,
  getBoatLiveAvailabilitySnapshot
} = require('./instant-booking-handler.js');

const RETAIL_MARKUP_RATE = 0.30;  // Regular customer markup (30%)
const PARTNER_MARKUP_RATE = 0.10; // Broker / Hotel / Agency markup (10%)
const FL_SALES_TAX_RATE = 0.07;   // 7% FL sales tax baked into displayed all-in prices

const SECRET_SETTING_KEY = 'broker_portal_secret_v1';
const DEFAULT_PARTNER_PIN = '1010';
const DEFAULT_ZELLE_EMAIL = 'pay@sfyachtrentals.com';
const DEFAULT_WHATSAPP = '13059902192';
const PARTNER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';
  return createClient(supabaseUrl, supabaseKey);
}

function getServerSecretKeyBytes() {
  const seed =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.STRIPE_SECRET_KEY ||
    process.env.VAPID_PRIVATE_KEY ||
    'yrsf-broker-portal-fallback-key-2026';
  return crypto.createHash('sha256').update(`yrsf-broker-catalog-v1:${seed}`).digest();
}

function encryptPortalConfig(configObj) {
  const key = getServerSecretKeyBytes();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const json = JSON.stringify(configObj);
  const enc = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    enc: enc.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    version: Number(configObj.version) || 1,
    updated_at: configObj.updated_at || new Date().toISOString()
  };
}

function decryptPortalConfig(storedVal) {
  if (!storedVal || typeof storedVal !== 'object' || !storedVal.enc || !storedVal.iv || !storedVal.tag) {
    return null;
  }
  try {
    const key = getServerSecretKeyBytes();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(storedVal.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(storedVal.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(storedVal.enc, 'base64')),
      decipher.final()
    ]);
    return JSON.parse(dec.toString('utf8'));
  } catch (_) {
    return null;
  }
}

async function loadBrokerPortalConfig(supabase) {
  try {
    const { data } = await supabase
      .from('site_settings')
      .select('value, updated_at')
      .eq('key', SECRET_SETTING_KEY)
      .maybeSingle();

    const decrypted = decryptPortalConfig(data?.value);
    if (decrypted && decrypted.pin) {
      return {
        pin: String(decrypted.pin),
        version: Number(decrypted.version) || 1,
        zelle_email: String(decrypted.zelle_email || DEFAULT_ZELLE_EMAIL),
        updated_at: decrypted.updated_at || data?.updated_at || null
      };
    }
  } catch (_) {}

  return {
    pin: DEFAULT_PARTNER_PIN,
    version: 1,
    zelle_email: DEFAULT_ZELLE_EMAIL,
    updated_at: null
  };
}

async function saveBrokerPortalConfig(supabase, nextPin, currentVersion = 1) {
  const cleanPin = String(nextPin || '').trim();
  if (cleanPin.length < 3 || cleanPin.length > 24) {
    throw new Error('Partner PIN must be between 3 and 24 characters.');
  }
  const nowIso = new Date().toISOString();
  const nextConfig = {
    pin: cleanPin,
    version: (Number(currentVersion) || 1) + 1,
    zelle_email: DEFAULT_ZELLE_EMAIL,
    updated_at: nowIso
  };
  const encryptedValue = encryptPortalConfig(nextConfig);
  const { error } = await supabase.from('site_settings').upsert({
    key: SECRET_SETTING_KEY,
    value: encryptedValue,
    updated_at: nowIso
  });
  if (error) throw error;
  return nextConfig;
}

function createPartnerSessionToken(version) {
  const payload = {
    role: 'partner',
    v: Number(version) || 1,
    exp: Date.now() + PARTNER_TOKEN_TTL_MS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getServerSecretKeyBytes())
    .update(`p1.${payloadB64}`)
    .digest('base64url');
  return {
    token: `p1.${payloadB64}.${sig}`,
    expiresAt: payload.exp
  };
}

function verifyPartnerSessionToken(token, expectedVersion) {
  const raw = String(token || '').trim();
  if (!raw.startsWith('p1.')) return false;
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  const [, payloadB64, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getServerSecretKeyBytes())
    .update(`p1.${payloadB64}`)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (parsed.role !== 'partner') return false;
    if (Number(parsed.v) !== Number(expectedVersion)) return false;
    if (!parsed.exp || Date.now() > Number(parsed.exp)) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function constantTimePinEquals(inputPin, actualPin) {
  const a = crypto.createHash('sha256').update(String(inputPin || '').trim()).digest();
  const b = crypto.createHash('sha256').update(String(actualPin || '').trim()).digest();
  return crypto.timingSafeEqual(a, b);
}

function extractBearerOrHeaderToken(req, headerName) {
  if (headerName && req.headers?.[headerName]) {
    return String(req.headers[headerName]).trim();
  }
  const auth = String(req.headers?.authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

async function verifyAdminJwt(req, supabase) {
  const adminToken =
    extractBearerOrHeaderToken(req, 'x-admin-token') ||
    extractBearerOrHeaderToken(req, null);

  if (!adminToken || adminToken.startsWith('p1.')) {
    return { isAdmin: false, user: null };
  }

  try {
    const { data, error } = await supabase.auth.getUser(adminToken);
    if (!error && data?.user) {
      return { isAdmin: true, user: data.user };
    }
  } catch (_) {}

  return { isAdmin: false, user: null };
}

async function authenticateBrokerRequest(req, supabase, portalConfig) {
  const partnerHeader = extractBearerOrHeaderToken(req, 'x-partner-token');
  const bearer = extractBearerOrHeaderToken(req, null);

  const candidatePartnerToken = partnerHeader || (bearer.startsWith('p1.') ? bearer : '');
  if (candidatePartnerToken && verifyPartnerSessionToken(candidatePartnerToken, portalConfig.version)) {
    return { authorized: true, isAdmin: false };
  }

  const adminCheck = await verifyAdminJwt(req, supabase);
  if (adminCheck.isAdmin) {
    return { authorized: true, isAdmin: true, user: adminCheck.user };
  }

  return { authorized: false, isAdmin: false };
}

// ─── Deterministic All-In Tax-Included Pricing (10% Partner vs 30% Retail) ───

function computeAllInSlotPair(boatPricePreTax, captainHourlyRate, durationHours) {
  const dur = Number(durationHours) || 0;
  const boatPart = Number(boatPricePreTax) || 0;
  const captPart = Math.max(0, Number(captainHourlyRate) || 0) * dur;
  const retailPreTax = boatPart + captPart;

  if (dur <= 0 || retailPreTax <= 0) {
    return null;
  }

  // Exact inverse of js/utils/pricing.js invariant:
  // retailPreTax = boatPrice + captainFee = wholesalePrice * 1.30
  const wholesale = retailPreTax / (1 + RETAIL_MARKUP_RATE);
  const partnerPreTax = wholesale * (1 + PARTNER_MARKUP_RATE);

  const partnerAllIn = Math.round(partnerPreTax * (1 + FL_SALES_TAX_RATE));
  const retailAllIn = Math.round(retailPreTax * (1 + FL_SALES_TAX_RATE));
  const deposit50 = Math.round(partnerAllIn * 50) / 100;

  return {
    partner: partnerAllIn,
    retail: retailAllIn,
    deposit50
  };
}

function classifyVesselCategory(boat) {
  const text = `${boat.name || ''} ${boat.manufacturer || ''} ${boat.model || ''}`.toLowerCase();
  const len = Number(boat.length_ft) || 0;
  if (text.includes('catamaran') || text.includes('powercat')) return 'Catamaran';
  if (text.includes('flybridge') || text.includes('fly')) return 'Flybridge';
  if (len > 0 && len < 33) return 'Speedboat';
  if (len >= 33 && len <= 41) return 'Sport';
  if (len >= 65) return 'Superyacht';
  if (len >= 52) return 'Luxury';
  return 'Yacht';
}

function rewriteImageUrl(url, id) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) {
    return id ? `/api/boat-image?id=${encodeURIComponent(id)}` : '';
  }
  return trimmed;
}

/**
 * Builds deterministic side-by-side Partner (+10% w/ 7% FL tax) vs Retail (+30% w/ 7% FL tax)
 * pricing across all durations and days of the week for a yacht.
 */
function computeBrokerAndRetailPricingForBoat(boat) {
  const captainHourlyRate = parseFloat(boat.captain_hourly_rate) || 0;
  const rawTiers = Array.isArray(boat.boat_prices) ? [...boat.boat_prices] : [];
  const dayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const tierColumns = ['price_sun', 'price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat'];

  const durations = [];

  if (rawTiers.length > 0) {
    rawTiers.sort((a, b) => (parseInt(a.duration_hours, 10) || 0) - (parseInt(b.duration_hours, 10) || 0));
    const seen = new Set();
    for (const tier of rawTiers) {
      const hrs = parseInt(tier.duration_hours, 10);
      if (!hrs || hrs <= 0 || seen.has(hrs)) continue;
      seen.add(hrs);

      const fallbackBase = parseFloat(tier.price) || 0;
      const days = {};
      let anyValid = false;

      for (let idx = 0; idx < 7; idx++) {
        const dKey = dayNames[idx];
        const colVal = parseFloat(tier[tierColumns[idx]]);
        const effectiveBoatPrice = (Number.isFinite(colVal) && colVal > 0) ? colVal : fallbackBase;
        const pair = computeAllInSlotPair(effectiveBoatPrice, captainHourlyRate, hrs);
        if (pair) {
          days[dKey] = pair;
          anyValid = true;
        }
      }

      if (anyValid) {
        durations.push({
          hours: hrs,
          label: `${hrs} hrs`,
          is_popular: Boolean(tier.is_popular),
          days
        });
      }
    }
  } else {
    const boatHourly = parseFloat(boat.boat_hourly_rate) || 0;
    const minDur = parseInt(boat.minimum_charter_duration, 10) || 4;
    if (boatHourly > 0 || captainHourlyRate > 0) {
      const candidateHours = [];
      for (let h = minDur; h <= Math.max(8, minDur); h += 2) {
        candidateHours.push(h);
      }
      for (const hrs of candidateHours) {
        const days = {};
        let anyValid = false;
        for (let idx = 0; idx < 7; idx++) {
          const dKey = dayNames[idx];
          const isWeekend = idx === 0 || idx === 6;
          const mult = isWeekend ? 1.10 : 1.0;
          const boatPart = Math.round(boatHourly * mult * hrs);
          const pair = computeAllInSlotPair(boatPart, captainHourlyRate, hrs);
          if (pair) {
            days[dKey] = pair;
            anyValid = true;
          }
        }
        if (anyValid) {
          durations.push({
            hours: hrs,
            label: `${hrs} hrs`,
            is_popular: hrs === 4 || hrs === minDur,
            days
          });
        }
      }
    }
  }

  // Determine column grouping mode for detail table (matching clientyachtlink.com):
  // If Fri === Mon..Thu across all tiers -> columns: "Mon – Fri" | "Sunday" | "Saturday"
  // Otherwise -> columns: "Mon – Thu" | "Fri & Sun" | "Saturday"
  let friMatchesWeekday = durations.length > 0;
  for (const d of durations) {
    const monP = d.days.mon?.partner;
    const friP = d.days.fri?.partner;
    if (monP !== friP) {
      friMatchesWeekday = false;
      break;
    }
  }

  const columns = friMatchesWeekday
    ? [
        { key: 'monFri', label: 'Mon – Fri', sampleDay: 'mon' },
        { key: 'sun', label: 'Sunday', sampleDay: 'sun' },
        { key: 'sat', label: 'Saturday', sampleDay: 'sat' }
      ]
    : [
        { key: 'monThu', label: 'Mon – Thu', sampleDay: 'mon' },
        { key: 'friSun', label: 'Fri & Sun', sampleDay: 'fri' },
        { key: 'sat', label: 'Saturday', sampleDay: 'sat' }
      ];

  // Pick a clean default reference tier (prefer 4h, else lowest duration) for unfiltered card summary
  const refTier = durations.find(d => d.hours === 4) || durations[0] || null;
  const refDay = refTier ? (refTier.days.mon || Object.values(refTier.days)[0] || null) : null;

  return {
    durations,
    columns,
    referenceHours: refTier ? refTier.hours : null,
    startingPartner: refDay ? refDay.partner : null,
    startingRetail: refDay ? refDay.retail : null
  };
}

function formatCompactIntervalLabel(interval) {
  if (!interval || interval.isAllDay) return 'All Day';
  const fmtShort = (mins) => {
    const normal = ((mins % 1440) + 1440) % 1440;
    const h24 = Math.floor(normal / 60);
    const m = normal % 60;
    const ap = h24 >= 12 ? 'p' : 'a';
    const h12 = h24 % 12 || 12;
    return m === 0 ? `${h12}${ap}` : `${h12}:${String(m).padStart(2, '0')}${ap}`;
  };
  return `${fmtShort(interval.startMins)}–${fmtShort(interval.endMins)}`;
}

function formatFullIntervalLabel(interval) {
  if (!interval || interval.isAllDay) return 'All Day Reserved';
  return `${minsToTimeStr(interval.startMins)} – ${minsToTimeStr(interval.endMins)}`;
}

function deduplicateDayIntervals(intervals) {
  const seen = new Set();
  const out = [];
  const sorted = [...(intervals || [])].sort((a, b) => (a.startMins || 0) - (b.startMins || 0));
  for (const iv of sorted) {
    const key = iv.isAllDay ? 'ALL_DAY' : `${iv.startMins}-${iv.endMins}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({
        startMins: iv.startMins,
        endMins: iv.endMins,
        isAllDay: Boolean(iv.isAllDay),
        shortLabel: formatCompactIntervalLabel(iv),
        fullLabel: formatFullIntervalLabel(iv)
      });
    }
  }
  return out;
}

// ─── Main HTTP Handler ───────────────────────────────────────────────────────

async function handleBrokerCatalogHttp(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Partner-Token, X-Admin-Token');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const action = String(req.query?.action || req.body?.action || 'catalog').trim();
  const supabase = getSupabaseAdmin();

  // 1. Public unbranded Client Photo Gallery (zero pricing, zero branding — safe to share with end clients!)
  if (req.method === 'GET' && action === 'gallery') {
    const slug = String(req.query?.slug || '').trim();
    if (!slug) {
      return res.status(400).json({ error: 'Missing vessel slug.' });
    }
    try {
      const { data: boat, error } = await supabase
        .from('boats')
        .select('id, name, slug, length_ft, capacity, status, boat_images(id, url, alt_text, is_primary, sort_order)')
        .eq('slug', slug)
        .eq('status', 'active')
        .maybeSingle();

      if (error || !boat) {
        return res.status(404).json({ error: 'Gallery not found.' });
      }

      const sortedImages = [...(boat.boat_images || [])].sort((a, b) => {
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return (a.sort_order || 0) - (b.sort_order || 0);
      });

      const media = sortedImages
        .map(img => {
          const url = rewriteImageUrl(img.url, img.id);
          if (!url) return null;
          const isVideo = /\.(mp4|mov|webm|ogg)(\?|$)/i.test(url) || url.includes('/video/');
          return {
            id: img.id,
            url,
            type: isVideo ? 'video' : 'image'
          };
        })
        .filter(Boolean);

      return res.status(200).json({
        name: boat.name,
        slug: boat.slug,
        length_ft: boat.length_ft || null,
        capacity: boat.capacity || null,
        media
      });
    } catch (err) {
      return res.status(500).json({ error: 'Unable to load gallery.' });
    }
  }

  const portalConfig = await loadBrokerPortalConfig(supabase);

  // 2. Partner PIN Verification (returns signed 30-day token bound to current PIN version)
  if (req.method === 'POST' && action === 'verify_pin') {
    const submittedPin = String(req.body?.pin || '').trim();
    if (!submittedPin) {
      return res.status(400).json({ error: 'Please enter the Partner PIN.' });
    }
    if (!constantTimePinEquals(submittedPin, portalConfig.pin)) {
      return res.status(401).json({ error: 'Incorrect Partner PIN. Please check with YRSF Admin.' });
    }
    const sessionToken = createPartnerSessionToken(portalConfig.version);
    return res.status(200).json({
      ok: true,
      token: sessionToken.token,
      expiresAt: sessionToken.expiresAt
    });
  }

  // 3. Admin-Only Config Endpoints (view & rotate Partner PIN inside Admin Portal)
  if (action === 'admin_config' || action === 'update_pin') {
    const adminAuth = await verifyAdminJwt(req, supabase);
    if (!adminAuth.isAdmin) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }

    if (req.method === 'GET' && action === 'admin_config') {
      return res.status(200).json({
        ok: true,
        pin: portalConfig.pin,
        version: portalConfig.version,
        zelle_email: portalConfig.zelle_email,
        updated_at: portalConfig.updated_at
      });
    }

    if (req.method === 'POST' && action === 'update_pin') {
      try {
        const nextPin = String(req.body?.pin || '').trim();
        const updated = await saveBrokerPortalConfig(supabase, nextPin, portalConfig.version);
        return res.status(200).json({
          ok: true,
          pin: updated.pin,
          version: updated.version,
          updated_at: updated.updated_at
        });
      } catch (err) {
        return res.status(400).json({ error: err.message || 'Could not update Partner PIN.' });
      }
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  // 4. Protected Broker/Partner Routes (require valid Partner PIN token OR active Admin login)
  const auth = await authenticateBrokerRequest(req, supabase, portalConfig);
  if (!auth.authorized) {
    return res.status(401).json({
      code: 'PIN_REQUIRED',
      error: 'Partner PIN required to view broker inventory and pricing.'
    });
  }

  // 4A. GET /api/broker-catalog?action=catalog
  if (req.method === 'GET' && action === 'catalog') {
    try {
      const miamiToday = getMiamiClockParts().dateStr;
      const nowMs = Date.now();

      const [boatsRes, bookingsRes, holdsRes, cachedIcalRes, verifiedIcalRes, waSettingRes] = await Promise.all([
        supabase
          .from('boats')
          .select(`
            id, name, slug, manufacturer, model, length_ft, capacity, cabins, year,
            location, status, sort_order, photo_link, ical_feed_url,
            boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
            boat_images(id, url, alt_text, is_primary, sort_order),
            boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, is_popular, sort_order)
          `)
          .eq('status', 'active')
          .order('length_ft', { ascending: true }),
        supabase
          .from('bookings')
          .select('id, boat_id, boat_name, booking_date, start_time, duration_hours, status, stripe_session_id')
          .gte('booking_date', miamiToday)
          .in('status', ['confirmed', 'completed']),
        supabase
          .from('booking_holds')
          .select('id, boat_id, booking_date, start_time, duration_hours, expires_at, status, stripe_session_id')
          .gte('booking_date', miamiToday)
          .in('status', ['pending_payment', 'paid']),
        supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'cached_ical_events')
          .maybeSingle(),
        supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'ical_verified_boats')
          .maybeSingle(),
        supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'whatsapp_number')
          .maybeSingle()
      ]);

      let rawBoats = boatsRes.data;
      if (boatsRes.error || !rawBoats) {
        const fb = await supabase
          .from('boats')
          .select('*')
          .eq('status', 'active')
          .order('length_ft', { ascending: true });
        rawBoats = fb.data || [];
        if (rawBoats.length > 0) {
          const boatIds = rawBoats.map(b => b.id);
          const [{ data: allPrices }, { data: allImages }] = await Promise.all([
            supabase.from('boat_prices').select('*').in('boat_id', boatIds),
            supabase.from('boat_images').select('id, boat_id, url, alt_text, is_primary, sort_order').in('boat_id', boatIds)
          ]);
          rawBoats.forEach(b => {
            b.boat_prices = (allPrices || []).filter(p => p.boat_id === b.id);
            b.boat_images = (allImages || []).filter(i => i.boat_id === b.id);
          });
        }
      }

      const nameToIdMap = new Map();
      for (const b of (rawBoats || [])) {
        if (b.name) nameToIdMap.set(String(b.name).trim().toLowerCase(), b.id);
      }

      const rawAvailability = {};
      const pushInterval = (boatId, dateStr, interval) => {
        if (!boatId || !dateStr || !interval) return;
        if (!rawAvailability[boatId]) rawAvailability[boatId] = {};
        if (!rawAvailability[boatId][dateStr]) rawAvailability[boatId][dateStr] = [];
        rawAvailability[boatId][dateStr].push(interval);
      };

      const confirmedBookings = bookingsRes.data || [];
      const confirmedSessionIds = new Set(confirmedBookings.map(b => b.stripe_session_id).filter(Boolean));

      for (const bk of confirmedBookings) {
        const bid = bk.boat_id || (bk.boat_name ? nameToIdMap.get(String(bk.boat_name).trim().toLowerCase()) : null);
        const dStr = String(bk.booking_date || '').split('T')[0];
        pushInterval(bid, dStr, eventToBlockedInterval({ ...bk, status: 'confirmed' }));
      }

      for (const h of (holdsRes.data || [])) {
        if (h.stripe_session_id && confirmedSessionIds.has(h.stripe_session_id)) continue;
        if (h.status === 'pending_payment' && (!h.expires_at || new Date(h.expires_at).getTime() <= nowMs)) continue;
        const dStr = String(h.booking_date || '').split('T')[0];
        pushInterval(h.boat_id, dStr, eventToBlockedInterval({ ...h, status: 'hold' }));
      }

      const cachedEvents = Array.isArray(cachedIcalRes.data?.value) ? cachedIcalRes.data.value : [];
      for (const ev of cachedEvents) {
        const dStr = String(ev?.booking_date || '').split('T')[0];
        if (!dStr || dStr < miamiToday) continue;
        const bid = ev.boat_id || (ev.boat_name ? nameToIdMap.get(String(ev.boat_name).trim().toLowerCase()) : null);
        pushInterval(bid, dStr, eventToBlockedInterval({ ...ev, status: 'external' }));
      }

      const availabilityByBoat = {};
      for (const [bid, byDate] of Object.entries(rawAvailability)) {
        availabilityByBoat[bid] = {};
        for (const [dStr, list] of Object.entries(byDate)) {
          availabilityByBoat[bid][dStr] = deduplicateDayIntervals(list);
        }
      }

      const verifiedMap = (verifiedIcalRes.data?.value && typeof verifiedIcalRes.data.value === 'object')
        ? verifiedIcalRes.data.value
        : {};

      const boats = (rawBoats || []).map(boat => {
        const sortedImages = [...(boat.boat_images || [])].sort((a, b) => {
          if (a.is_primary && !b.is_primary) return -1;
          if (!a.is_primary && b.is_primary) return 1;
          return (a.sort_order || 0) - (b.sort_order || 0);
        });
        const primaryImg = sortedImages[0];
        const coverUrl = primaryImg ? rewriteImageUrl(primaryImg.url, primaryImg.id) : '';
        const pricing = computeBrokerAndRetailPricingForBoat(boat);
        const hasLiveIcal = Boolean(boat.ical_feed_url && String(boat.ical_feed_url).trim());

        const subtitleParts = [boat.manufacturer, boat.model]
          .map(s => String(s || '').trim())
          .filter(Boolean);

        return {
          id: boat.id,
          name: boat.name,
          slug: boat.slug,
          subtitle: subtitleParts.join(' ') || `${boat.length_ft ? boat.length_ft + 'ft ' : ''}Motor Yacht`,
          category: classifyVesselCategory(boat),
          length_ft: boat.length_ft || null,
          capacity: boat.capacity || null,
          cabins: boat.cabins || null,
          year: boat.year || null,
          location: boat.location || '',
          cover_image_url: coverUrl,
          media_count: sortedImages.length,
          has_live_ical: hasLiveIcal,
          calendar_verified: Boolean(verifiedMap[boat.id] || availabilityByBoat[boat.id]),
          pricing
        };
      });

      let rawWa = waSettingRes.data?.value;
      if (rawWa && typeof rawWa === 'object') rawWa = rawWa.value || rawWa.number || '';
      const whatsappNumber = String(rawWa || DEFAULT_WHATSAPP).replace(/\D/g, '') || DEFAULT_WHATSAPP;

      return res.status(200).json({
        ok: true,
        isAdmin: auth.isAdmin,
        miamiToday,
        turnaroundBufferMins: TURNAROUND_BUFFER_MINS,
        contact: {
          whatsapp_number: whatsappNumber,
          zelle_email: portalConfig.zelle_email || DEFAULT_ZELLE_EMAIL
        },
        boats,
        availabilityByBoat
      });
    } catch (err) {
      console.error('[broker-catalog:list]', err);
      return res.status(500).json({ error: err.message || 'Failed to load broker inventory.' });
    }
  }

  // 4B. GET /api/broker-catalog?action=boat_detail&slug=<slug>
  if (req.method === 'GET' && action === 'boat_detail') {
    const slug = String(req.query?.slug || '').trim();
    if (!slug) {
      return res.status(400).json({ error: 'slug is required' });
    }

    try {
      const miamiToday = getMiamiClockParts().dateStr;
      const [boatRes, waSettingRes] = await Promise.all([
        supabase
          .from('boats')
          .select(`
            *,
            boat_images(id, url, alt_text, is_primary, sort_order),
            boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, is_popular, sort_order)
          `)
          .eq('slug', slug)
          .eq('status', 'active')
          .maybeSingle(),
        supabase
          .from('site_settings')
          .select('value')
          .eq('key', 'whatsapp_number')
          .maybeSingle()
      ]);

      const boat = boatRes.data;
      if (boatRes.error || !boat) {
        return res.status(404).json({ error: 'Yacht not found or inactive.' });
      }

      // Live real-time calendar sync + bookings + active holds
      const hasLiveIcal = Boolean(boat.ical_feed_url && String(boat.ical_feed_url).trim());
      const liveSnap = await getBoatLiveAvailabilitySnapshot(supabase, boat);

      // Compute average days booked ahead from confirmed/completed bookings on this boat
      let avgBookedAheadDays = null;
      try {
        const { data: recentBookings } = await supabase
          .from('bookings')
          .select('booking_date, created_at')
          .eq('boat_id', boat.id)
          .in('status', ['confirmed', 'completed'])
          .not('created_at', 'is', null)
          .limit(40);

        const diffs = [];
        for (const r of (recentBookings || [])) {
          if (!r.booking_date || !r.created_at) continue;
          const tripMs = new Date(String(r.booking_date).split('T')[0] + 'T12:00:00Z').getTime();
          const createdMs = new Date(r.created_at).getTime();
          const daysAhead = (tripMs - createdMs) / (86400 * 1000);
          if (Number.isFinite(daysAhead) && daysAhead >= 0 && daysAhead <= 180) {
            diffs.push(daysAhead);
          }
        }
        if (diffs.length >= 2) {
          const avg = diffs.reduce((a, b) => a + b, 0) / diffs.length;
          avgBookedAheadDays = Math.round(avg * 10) / 10;
        }
      } catch (_) {}

      const sortedImages = [...(boat.boat_images || [])].sort((a, b) => {
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return (a.sort_order || 0) - (b.sort_order || 0);
      });

      const media = sortedImages
        .map(img => {
          const url = rewriteImageUrl(img.url, img.id);
          if (!url) return null;
          const isVideo = /\.(mp4|mov|webm|ogg)(\?|$)/i.test(url) || url.includes('/video/');
          return {
            id: img.id,
            url,
            alt: img.alt_text || boat.name,
            type: isVideo ? 'video' : 'image'
          };
        })
        .filter(Boolean);

      const blockedByDate = {};
      for (const [dStr, list] of Object.entries(liveSnap.blockedByDate || {})) {
        blockedByDate[dStr] = deduplicateDayIntervals(list);
      }

      let rawWa = waSettingRes.data?.value;
      if (rawWa && typeof rawWa === 'object') rawWa = rawWa.value || rawWa.number || '';
      const whatsappNumber = String(rawWa || DEFAULT_WHATSAPP).replace(/\D/g, '') || DEFAULT_WHATSAPP;

      const subtitleParts = [boat.manufacturer, boat.model]
        .map(s => String(s || '').trim())
        .filter(Boolean);

      return res.status(200).json({
        ok: true,
        isAdmin: auth.isAdmin,
        miamiToday,
        turnaroundBufferMins: TURNAROUND_BUFFER_MINS,
        contact: {
          whatsapp_number: whatsappNumber,
          zelle_email: portalConfig.zelle_email || DEFAULT_ZELLE_EMAIL
        },
        boat: {
          id: boat.id,
          name: boat.name,
          slug: boat.slug,
          subtitle: subtitleParts.join(' ') || `${boat.length_ft ? boat.length_ft + 'ft ' : ''}Motor Yacht`,
          category: classifyVesselCategory(boat),
          length_ft: boat.length_ft || null,
          capacity: boat.capacity || null,
          cabins: boat.cabins || null,
          year: boat.year || null,
          location: boat.location || '',
          photo_link: boat.photo_link || '',
          has_live_ical: hasLiveIcal,
          live_sync_ok: Boolean(liveSnap.liveSyncOk),
          calendar_reachable: Boolean(liveSnap.calendarReachable),
          avg_booked_ahead_days: avgBookedAheadDays,
          media,
          pricing: computeBrokerAndRetailPricingForBoat(boat),
          blockedByDate
        }
      });
    } catch (err) {
      console.error('[broker-catalog:detail]', err);
      return res.status(500).json({ error: err.message || 'Failed to load yacht details.' });
    }
  }

  return res.status(400).json({ error: 'Unsupported broker catalog action.' });
}

module.exports = {
  RETAIL_MARKUP_RATE,
  PARTNER_MARKUP_RATE,
  FL_SALES_TAX_RATE,
  DEFAULT_PARTNER_PIN,
  encryptPortalConfig,
  decryptPortalConfig,
  createPartnerSessionToken,
  verifyPartnerSessionToken,
  constantTimePinEquals,
  computeAllInSlotPair,
  computeBrokerAndRetailPricingForBoat,
  handleBrokerCatalogHttp
};
