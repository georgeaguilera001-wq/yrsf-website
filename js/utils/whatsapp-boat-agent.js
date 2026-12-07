/**
 * YRSF — AI WhatsApp Yacht Setup Agent
 * ====================================
 * Parses owner/broker WhatsApp messages (single boat or multi-boat fleet lists,
 * English or Spanish/Spanglish, plus optional pricing-sheet screenshots) into
 * ready-to-publish yacht records:
 *  - Vessel details, unique URL slugs, specs & South Florida marina addresses
 *  - Deterministic broker-to-retail pricing via `calculateCharterPricing`:
 *      Effective Wholesale = Owner Broker Price + (Extra Owner Crew Fee if "+ crew/captain")
 *      Retail Pre-Tax      = Effective Wholesale × 1.30
 *      Website Split       = Captain ($75/hr default) + Boat Price (Retail - Captain)
 *  - "What's Included" -> `boat_amenities` with Material Symbol icons
 *  - Vessel specifications -> `boat_specs`
 *  - Local-SEO Short Description, Full HTML Description, Title, Meta & Keywords
 *  - Automatic cloud photo link extraction (Google Drive / Dropbox / Gallery URLs)
 *  - Automatic status rule: `active` when photos exist, `hidden` when awaiting photos
 */

import {
  calculateCharterPricing,
  DEFAULT_MARKUP_RATE,
  DEFAULT_CAPTAIN_HOURLY_RATE
} from './pricing.js';
import { buildSmartBoatSeoCopy } from './seo-boat-generator.js';

// ─── Well-Known South Florida Marina Shorthand Expansion ─────────────────────

const MARINA_SHORTHANDS = [
  { match: /\bmiami\s+beach\s+marina\b/i, address: '300 Alton Rd, Miami Beach, FL 33139' },
  { match: /\b(?:bayside\s+marina|miamarina(?:\s+at\s+bayside)?)\b/i, address: '401 Biscayne Blvd, Miami, FL 33132' },
  { match: /\b(?:sea\s+isle\s+marina|marriott\s+biscayne\s+bay\s+marina)\b/i, address: '1635 N Bayshore Dr, Miami, FL 33132' },
  { match: /\b(?:haulover\s+marina|haulover\s+marine\s+center|bill\s+bird\s+marina)\b/i, address: '10800 Collins Ave, Miami Beach, FL 33154' },
  { match: /\bdinner\s+key\s+marina\b/i, address: '3400 Pan American Dr, Miami, FL 33133' },
  { match: /\b(?:prime\s+marina\s+miami|bayshore\s+landing|monty'?s\s+coconut\s+grove)\b/i, address: '2550 S Bayshore Dr, Miami, FL 33133' },
  { match: /\bsunset\s+harbou?r(?:\s+yacht\s+club|\s+marina)?\b/i, address: '1928 Purdy Ave, Miami Beach, FL 33139' },
  { match: /\bisland\s+gardens(?:\s+deep\s+harbou?r|\s+marina)?\b/i, address: '888 MacArthur Causeway, Miami, FL 33132' },
  { match: /\b(?:crandon\s+(?:park\s+)?marina)\b/i, address: '4000 Crandon Blvd, Key Biscayne, FL 33149' },
  { match: /\bepic\s+marina\b/i, address: '270 Biscayne Blvd Way, Miami, FL 33131' },
  { match: /\b(?:fontainebleau\s+marina|eden\s+roc\s+marina)\b/i, address: '4441 Collins Ave, Miami Beach, FL 33140' },
  { match: /\bone\s+island\s+park\b/i, address: '1 Island Ave, Miami Beach, FL 33139' },
  { match: /\bbahia\s+mar(?:\s+yachting\s+center|\s+marina)?\b/i, address: '801 Seabreeze Blvd, Fort Lauderdale, FL 33316' },
  { match: /\b(?:15th\s+st(?:reet)?\s+fisheries|lauderdale\s+marina)\b/i, address: '1900 SE 15th St, Fort Lauderdale, FL 33316' },
  { match: /\bpier\s+66(?:\s+marina)?\b/i, address: '2301 SE 17th St, Fort Lauderdale, FL 33316' }
];

export function normalizeSouthFloridaLocation(rawLoc) {
  const trimmed = String(rawLoc || '').trim();
  if (!trimmed) return '';
  // If the owner already gave a street number (e.g. "201 NW South River Dr"), keep it intact
  if (/^\d+\s+[a-zA-Z0-9]/.test(trimmed)) {
    const hasRegion = /\b(fl|florida|miami|beach|lauderdale|aventura|hollywood|key\s+biscayne)\b/i.test(trimmed);
    return hasRegion ? trimmed : `${trimmed}, Miami, FL`;
  }
  for (const item of MARINA_SHORTHANDS) {
    if (item.match.test(trimmed)) return item.address;
  }
  return trimmed;
}

// ─── Slug & Standard "X FT" Yacht Name Formatting ───────────────────────────

/**
 * Ensures every yacht name starts with "<SIZE> FT " by default (e.g. "55 FT Azimut Flybridge")
 * whenever the vessel length is known, without duplicating trailing/leading size markers.
 */
export function formatStandardBoatName(rawName, lengthFt, manufacturer = '', model = '') {
  const raw = String(rawName || '').trim();
  const len = parseInt(lengthFt, 10) || (() => {
    const m = raw.match(/\b(\d{2,3})\s*(?:ft\.?|foot|feet|['’])/i) || raw.match(/^(\d{2,3})\b/);
    return m ? parseInt(m[1], 10) : null;
  })();

  if (!len || len <= 0) {
    return raw || [manufacturer, model].filter(Boolean).join(' ').trim() || 'Luxury Yacht';
  }

  let remainder = raw
    .replace(new RegExp(`^${len}\\s*[-–]?\\s*(?:ft\\.?|foot|feet|['’])?(?=\\s|[-–:]|$)\\s*[-–:]?\\s*`, 'i'), '')
    .replace(/^\d{2,3}\s*[-–]?\s*(?:ft\.?|foot|feet|['’])\s*[-–:]?\s*/i, '')
    .replace(/\s+[-–]?\s*\d{2,3}\s*(?:ft\.?|foot|feet|['’])\.?$/i, '')
    .replace(new RegExp(`\\s+${len}$`), '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!remainder) {
    remainder = [manufacturer, model].filter(Boolean).join(' ').trim() || 'Luxury Yacht';
  }

  return `${len} FT ${remainder}`.trim();
}

export function slugifyBoatName(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\b(\d{2,3})\s*ft\b/g, '$1ft')
    .replace(/['’]/g, 'ft-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'luxury-yacht';
}

export function ensureUniqueSlug(desiredNameOrSlug, usedSlugsSet = new Set()) {
  const base = slugifyBoatName(desiredNameOrSlug);
  if (!usedSlugsSet.has(base)) {
    usedSlugsSet.add(base);
    return base;
  }
  let n = 2;
  while (usedSlugsSet.has(`${base}-${n}`)) {
    n++;
  }
  const unique = `${base}-${n}`;
  usedSlugsSet.add(unique);
  return unique;
}

// ─── Amenity Icon Mapping & Normalization ────────────────────────────────────

const AMENITY_ICON_RULES = [
  { match: /bluetooth|sound|speaker|jl\s*audio|music|stereo|fusion/i, icon: 'speaker' },
  { match: /float(?:ing)?\s*mat|water\s*mat|lily\s*pad|inflatable|island|raft|float/i, icon: 'pool' },
  { match: /jet\s*ski|waverunner|seabob|e-?foil|foil/i, icon: 'surfing' },
  { match: /paddle\s*board|sup\b|kayak/i, icon: 'kayaking' },
  { match: /snorkel|mask|fin|diving|scuba/i, icon: 'scuba_diving' },
  { match: /\bice\b|cooler/i, icon: 'kitchen' },
  { match: /champagne|wine|alcohol|bar|prosecco|tequila|beer/i, icon: 'liquor' },
  { match: /water|soda|soft\s*drink|beverage|drink|juice/i, icon: 'local_drink' },
  { match: /\ba\/?c\b|air\s*condition|climate/i, icon: 'ac_unit' },
  { match: /cabin|stateroom|bedroom|berth|master\s*suite/i, icon: 'bed' },
  { match: /bath|restroom|head\b|toilet/i, icon: 'wc' },
  { match: /shower/i, icon: 'shower' },
  { match: /captain|crew|mate|stew(?:ardess)?/i, icon: 'badge' },
  { match: /fuel|gas/i, icon: 'local_gas_station' },
  { match: /towel/i, icon: 'dry_cleaning' },
  { match: /wifi|wi-fi|starlink|internet/i, icon: 'wifi' },
  { match: /\btv\b|television/i, icon: 'tv' },
  { match: /jacuzzi|hot\s*tub/i, icon: 'hot_tub' },
  { match: /grill|bbq|barbecue|galley|kitchen/i, icon: 'outdoor_grill' },
  { match: /sun\s*pad|sunbed|flybridge|bow|deck|lounge|shade|bimini/i, icon: 'wb_sunny' },
  { match: /swim\s*platform|ladder/i, icon: 'pool' }
];

export function pickAmenityIcon(name) {
  const s = String(name || '');
  for (const r of AMENITY_ICON_RULES) {
    if (r.match.test(s)) return r.icon;
  }
  return 'check_circle';
}

function titleCaseAmenity(raw) {
  const trimmed = String(raw || '')
    .replace(/^[-•*✓✔☑️👉🔹🔸]+\s*/, '')
    .trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function normalizeAmenities(rawList = []) {
  const items = Array.isArray(rawList)
    ? rawList
    : String(rawList || '').split(/[\n,;•]+/);

  const seen = new Set();
  const out = [];
  for (const item of items) {
    const rawName = typeof item === 'object' && item !== null ? item.name : item;
    const clean = titleCaseAmenity(rawName);
    if (!clean || clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: clean,
      icon: (typeof item === 'object' && item?.icon) ? item.icon : pickAmenityIcon(clean)
    });
  }
  return out;
}

// ─── Vessel Specifications Builder ───────────────────────────────────────────

export function buildBoatSpecs(draft = {}) {
  const specs = [];
  if (draft.length_ft) {
    specs.push({ label: 'Length', value: `${draft.length_ft} ft`, icon: 'straighten' });
  }
  if (draft.capacity) {
    specs.push({ label: 'Max Capacity', value: `Up to ${draft.capacity} Guests`, icon: 'group' });
  }
  if (draft.manufacturer) {
    specs.push({ label: 'Builder', value: String(draft.manufacturer).trim(), icon: 'directions_boat' });
  }
  if (draft.model) {
    specs.push({ label: 'Model', value: String(draft.model).trim(), icon: 'sailing' });
  }
  if (draft.year) {
    specs.push({ label: 'Year', value: String(draft.year).trim(), icon: 'calendar_today' });
  }
  if (draft.cabins) {
    specs.push({ label: 'Cabins', value: `${draft.cabins}`, icon: 'bed' });
  }
  if (draft.bathrooms) {
    specs.push({ label: 'Restrooms', value: `${draft.bathrooms}`, icon: 'wc' });
  }
  if (draft.location) {
    specs.push({ label: 'Marina / Dock', value: String(draft.location).trim(), icon: 'location_on' });
  }
  return specs;
}

// ─── Deterministic Broker-to-Retail Pricing Mapper ───────────────────────────

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * Deterministically converts raw extracted broker/wholesale tiers into YRSF
 * retail & boat_prices rows using `calculateCharterPricing`.
 *
 * Rules confirmed by owner:
 *  1. If the owner message quotes "broker price + captain/crew/mate fee", add that
 *     owner crew fee into wholesale BEFORE applying the 1.30 markup.
 *  2. Total Retail Pre-Tax = Wholesale × (1 + markupRate) [default 1.30].
 *  3. Website Split: Captain ($75/hr default) + Boat Price (Retail - Captain).
 *  4. Safely lowers effectiveCaptainHourlyRate only on ultra-low-cost boats where
 *     Wholesale × 1.30 would otherwise be <= Hours × $75 (preventing negative boat prices).
 */
export function computeAgentPricingTiers(rawTiers = [], {
  captainHourlyRate = DEFAULT_CAPTAIN_HOURLY_RATE,
  markupRate = DEFAULT_MARKUP_RATE
} = {}) {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return { tiers: [], effectiveCaptainHourlyRate: captainHourlyRate, captainAdjusted: false };
  }

  // 1. Normalize raw numbers per tier & day
  const normalized = rawTiers
    .map((t, idx) => {
      const hrs = parseInt(t.duration_hours, 10);
      if (!hrs || hrs <= 0) return null;

      const fallbackBase =
        Number(t.broker_price) ||
        Number(t.wholesale_price) ||
        Number(t.broker_weekday) ||
        Number(t.broker_mon) ||
        Number(t.broker_weekend) ||
        Number(t.broker_sat) ||
        0;

      const wkdyFallback =
        Number(t.broker_weekday) ||
        Number(t.broker_mon) ||
        Number(t.wholesale_price_mon) ||
        fallbackBase;

      const wkndFallback =
        Number(t.broker_weekend) ||
        Number(t.broker_sat) ||
        Number(t.wholesale_price_sat) ||
        wkdyFallback;

      const extraCrewTotal =
        Number(t.extra_crew_fee_total) > 0
          ? Number(t.extra_crew_fee_total)
          : (Number(t.extra_crew_hourly) > 0 ? Number(t.extra_crew_hourly) * hrs : 0);

      const baseByDay = {};
      const wholesaleByDay = {};
      for (const d of DAYS) {
        const isWknd = d === 'fri' || d === 'sat' || d === 'sun';
        const explicit = Number(t[`broker_${d}`] ?? t[`wholesale_price_${d}`]);
        const base = (!isNaN(explicit) && explicit > 0)
          ? explicit
          : (isWknd ? wkndFallback : wkdyFallback);
        baseByDay[d] = base;
        wholesaleByDay[d] = base > 0 ? base + extraCrewTotal : 0;
      }

      if (wholesaleByDay.mon <= 0 && wholesaleByDay.sat <= 0) return null;

      // Fill any missing day with whichever valid side exists
      const anyValid = wholesaleByDay.mon > 0 ? wholesaleByDay.mon : wholesaleByDay.sat;
      for (const d of DAYS) {
        if (wholesaleByDay[d] <= 0) wholesaleByDay[d] = anyValid;
        if (baseByDay[d] <= 0) baseByDay[d] = Math.max(0, anyValid - extraCrewTotal);
      }

      return {
        duration_hours: hrs,
        baseByDay,
        extraCrewTotal,
        wholesaleByDay,
        is_popular: typeof t.is_popular === 'boolean' ? t.is_popular : hrs === 4,
        sort_order: idx
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.duration_hours - b.duration_hours);

  if (normalized.length === 0) {
    return { tiers: [], effectiveCaptainHourlyRate: captainHourlyRate, captainAdjusted: false };
  }

  // Ensure at least one tier is marked popular if none matched 4h
  if (!normalized.some(t => t.is_popular)) {
    normalized[0].is_popular = true;
  }

  // 2. Verify captainHourlyRate doesn't exceed Retail Pre-Tax on ultra-low wholesale boats
  let effectiveCaptRate = Number(captainHourlyRate);
  if (isNaN(effectiveCaptRate) || effectiveCaptRate < 0) {
    effectiveCaptRate = DEFAULT_CAPTAIN_HOURLY_RATE;
  }
  let captainAdjusted = false;

  for (const tier of normalized) {
    const minWholesale = Math.min(...DAYS.map(d => tier.wholesaleByDay[d]));
    const minRetail = minWholesale * (1 + markupRate);
    // Keep at least $50 positive Boat Price so website never displays $0 or negative boat price
    const maxSafeCaptHourly = Math.floor(((minRetail - 50) / tier.duration_hours) / 5) * 5;
    if (tier.duration_hours * effectiveCaptRate >= minRetail - 10) {
      effectiveCaptRate = Math.max(0, maxSafeCaptHourly);
      captainAdjusted = true;
    }
  }

  // 3. Run every day & duration through centralized cent-accurate `calculateCharterPricing`
  const tiers = normalized.map((t, idx) => {
    const calcs = {};
    for (const d of DAYS) {
      calcs[d] = calculateCharterPricing({
        wholesalePrice: t.wholesaleByDay[d],
        durationHours: t.duration_hours,
        markupRate,
        captainHourlyRate: effectiveCaptRate
      });
    }

    return {
      duration_hours: t.duration_hours,
      duration_label: `${t.duration_hours} Hours`,
      // Editable source numbers for live preview adjustments
      broker_weekday: t.baseByDay.mon,
      broker_weekend: t.baseByDay.sat,
      extra_crew_fee_total: t.extraCrewTotal,
      // Effective wholesales & retails for full transparency
      wholesale_weekday: calcs.mon.wholesalePrice,
      wholesale_weekend: calcs.sat.wholesalePrice,
      retail_weekday: calcs.mon.retailPreTax,
      retail_weekend: calcs.sat.retailPreTax,
      captain_fee: calcs.mon.captainFee,
      // Exact database fields for `boat_prices`
      price: calcs.mon.boatPrice,
      price_mon: calcs.mon.boatPrice,
      price_tue: calcs.tue.boatPrice,
      price_wed: calcs.wed.boatPrice,
      price_thu: calcs.thu.boatPrice,
      price_fri: calcs.fri.boatPrice,
      price_sat: calcs.sat.boatPrice,
      price_sun: calcs.sun.boatPrice,
      is_popular: Boolean(t.is_popular),
      sort_order: idx
    };
  });

  return {
    tiers,
    effectiveCaptainHourlyRate: effectiveCaptRate,
    captainAdjusted
  };
}

// ─── Gemini API Key & Model Discovery Helpers ────────────────────────────────

let cachedModelsList = null;

function extractGeminiKey(settingVal) {
  let apiKey = settingVal?.key || settingVal?.value || settingVal;
  if (typeof apiKey === 'string') {
    apiKey = apiKey.trim();
    if (apiKey.startsWith('{')) {
      try {
        const p = JSON.parse(apiKey);
        apiKey = p.key || p.value || apiKey;
      } catch {}
    }
    if (apiKey.startsWith('"') && apiKey.endsWith('"')) {
      apiKey = apiKey.slice(1, -1);
    }
  }
  return typeof apiKey === 'string' ? apiKey.trim() : '';
}

async function resolveGeminiModels(apiKey) {
  if (cachedModelsList && cachedModelsList.length > 0) return cachedModelsList;
  const preferredOrder = [
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-2.5-pro',
    'gemini-1.5-flash',
    'gemini-1.5-pro'
  ];
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    if (res.ok) {
      const data = await res.json();
      const available = (data.models || [])
        .filter(m =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          m.name.includes('gemini') &&
          !m.name.includes('vision') &&
          !m.name.includes('embedding') &&
          !m.name.includes('tts') &&
          !m.name.includes('image')
        )
        .map(m => m.name.replace('models/', ''));

      if (available.length > 0) {
        const ranked = [
          ...preferredOrder.filter(p => available.includes(p)),
          ...available.filter(a => !preferredOrder.includes(a))
        ];
        cachedModelsList = ranked;
        return ranked;
      }
    }
  } catch {}
  return preferredOrder;
}

// ─── Deterministic Fallback Parser (Offline / No-Key Safety Net) ─────────────

const KNOWN_BRANDS = [
  'Azimut', 'Sea Ray', 'Sunseeker', 'Princess', 'Ferretti', 'Pershing',
  'Leopard', 'Lagoon', 'Aquila', 'Fountaine Pajot', 'Regal', 'Cruisers',
  'Formula', 'Four Winns', 'Monterey', 'Chaparral', 'Yamaha', 'Scarab',
  'Axopar', 'Saxdor', 'Vanquish', 'Pardo', 'VanDutch', 'Meridian', 'Carver',
  'Silverton', 'Marquis', 'Benetti', 'Mangusta', 'Riva', 'Cranchi', 'Galeon',
  'Absolute', 'Prestige', 'Jeanneau', 'Beneteau', 'Hatteras', 'Viking',
  'Tiara', 'Chris-Craft', 'Cobalt', 'Boston Whaler', 'Grady-White'
];

function splitMessageIntoBoatBlocks(text) {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const lines = clean.split('\n');
  // Detect lines that clearly start a new boat entry (e.g. "1) 55ft Azimut", "🛥️ 65' Sunseeker", "• 45 ft Sea Ray")
  const headerIndices = [];
  const boatHeaderRe = /^(?:\s*(?:\d+[.)]|[-•*🛥️⚓🚤⛵🔥✨💎]+)\s*)?(?:(\d{2,3})\s*(?:ft|foot|feet|['’])\s+[A-Za-z]|[A-Za-z]+\s+(\d{2,3})\s*(?:ft|foot|feet|['’]))/i;

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    // Don't treat a pricing line like "4hrs $1200" or address line like "300 Alton Rd" as a boat header
    if (/\$|\b(?:hrs?|hours?|horas?)\b/i.test(trimmed) && !/\b(?:azimut|sea\s*ray|sunseeker|princess|ferretti|pershing|leopard|catamaran|yacht|sundancer|flybridge|predator)\b/i.test(trimmed)) {
      return;
    }
    if (boatHeaderRe.test(trimmed)) {
      headerIndices.push(idx);
    }
  });

  if (headerIndices.length <= 1) {
    return [clean];
  }

  // Keep any shared intro lines (owner name, shared marina, shared rules) to attach as context
  const sharedIntro = lines.slice(0, headerIndices[0]).join('\n').trim();
  const blocks = [];
  for (let i = 0; i < headerIndices.length; i++) {
    const start = headerIndices[i];
    const end = i + 1 < headerIndices.length ? headerIndices[i + 1] : lines.length;
    const chunk = lines.slice(start, end).join('\n').trim();
    blocks.push(sharedIntro ? `${chunk}\n[Shared Context: ${sharedIntro}]` : chunk);
  }
  return blocks;
}

export function parseWhatsAppBoatsFallback(messageText = '') {
  const blocks = splitMessageIntoBoatBlocks(messageText);
  if (blocks.length === 0) return [];

  return blocks.map((block, idx) => {
    const mainBlock = block.split('\n[Shared Context:')[0];
    const firstLine = mainBlock.split('\n').map(l => l.trim()).find(Boolean) || `Luxury Yacht ${idx + 1}`;

    // Length
    const lenMatch = mainBlock.match(/\b(\d{2,3})\s*(?:ft|foot|feet|['’])/i);
    const length_ft = lenMatch ? parseInt(lenMatch[1], 10) : null;

    // Brand
    let manufacturer = '';
    for (const b of KNOWN_BRANDS) {
      if (new RegExp(`\\b${b.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i').test(mainBlock)) {
        manufacturer = b;
        break;
      }
    }

    // Clean Yacht Name from first line
    let cleanTitle = firstLine
      .replace(/^\s*(?:\[\d+.*?\]\s*[^:]+:\s*)?/, '')
      .replace(/^\s*(?:\d+[.)]|[-•*🛥️⚓🚤⛵🔥✨💎]+)\s*/, '')
      .split(/\s+[-–|]\s+(?:\d+\s*(?:pax|guests?|people|personas)|\$)/i)[0]
      .trim();
    if (cleanTitle.length > 60) {
      cleanTitle = `${length_ft ? `${length_ft} FT ` : ''}${manufacturer || 'Luxury Yacht'}`.trim();
    }
    cleanTitle = formatStandardBoatName(cleanTitle, length_ft, manufacturer);

    // Capacity
    const capMatch = block.match(/\b(?:max\.?\s*|up\s*to\s*|hasta\s*)?(\d{1,2})\s*(?:guests?|pax|people|passengers?|ppl|personas?)\b/i);
    const capacity = capMatch ? parseInt(capMatch[1], 10) : 13;

    // Cabins & Bathrooms & Year
    const cabMatch = mainBlock.match(/\b(\d)\s*(?:cabins?|staterooms?|bedrooms?|camarotes?|cabinas?)\b/i);
    const cabins = cabMatch ? parseInt(cabMatch[1], 10) : null;
    const bathMatch = mainBlock.match(/\b(\d)\s*(?:bath(?:room)?s?|restrooms?|heads?|baños?)\b/i);
    const bathrooms = bathMatch ? parseInt(bathMatch[1], 10) : null;
    const yearMatch = mainBlock.match(/\b(20[0-2]\d)\b/);
    const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

    // Cloud photo link & iCal link
    const urlMatches = mainBlock.match(/https?:\/\/[^\s)>\]]+/gi) || block.match(/https?:\/\/[^\s)>\]]+/gi) || [];
    let photo_link = '';
    let ical_feed_url = '';
    for (const u of urlMatches) {
      if (/drive\.google\.com|dropbox\.com|photos\.app\.goo\.gl|icloud\.com\/photos/i.test(u)) {
        if (!photo_link) photo_link = u;
      } else if (/\.ics\b|calendar\.google\.com|timetree|boatsetter\.com.*calendar/i.test(u)) {
        if (!ical_feed_url) ical_feed_url = u;
      } else if (!photo_link) {
        photo_link = u;
      }
    }

    // Location
    let location = '';
    const locLabelMatch = block.match(/(?:location|marina|dock|address|ubicaci[oó]n|salida|depart(?:ing|ure)?)\s*[:\-]\s*([^\n|]+)/i);
    if (locLabelMatch) {
      location = locLabelMatch[1].trim();
    } else {
      for (const m of MARINA_SHORTHANDS) {
        if (m.match.test(block)) {
          location = m.address;
          break;
        }
      }
      if (!location) {
        const streetMatch = block.match(/\b(\d{2,5}\s+(?:NW|NE|SW|SE|N|S|E|W)?\s*[A-Za-z0-9\s]{3,30}\s+(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Boulevard|Way|Causeway)[^\n|]*)/i);
        if (streetMatch) location = streetMatch[1].trim();
      }
    }

    // Extra owner crew fee detection ("+ $300 captain", "+ captain $75/hr", "plus crew $100/hr")
    let extraCrewHourly = 0;
    let extraCrewFlatByHrs = {};
    const crewHrMatch = block.match(/(?:\+|plus|m[aá]s|extra)\s*(?:captain|capt|crew|mate|capit[aá]n)?\s*\$?\s*(\d{2,3})\s*\/\s*(?:hr|hour|h|hora)/i)
      || block.match(/(?:\+|plus|m[aá]s)\s*\$?\s*(\d{2,3})\s*(?:\/hr|per\s*hour)\s*(?:captain|crew|mate|capit[aá]n)/i);
    if (crewHrMatch) {
      extraCrewHourly = parseFloat(crewHrMatch[1]) || 0;
    }

    // Parse pricing tiers (weekday vs weekend or flat)
    const tierMap = new Map(); // hrs -> { duration_hours, broker_weekday, broker_weekend, extra_crew_fee_total, extra_crew_hourly }
    const ensureTier = (hrs) => {
      if (!tierMap.has(hrs)) {
        tierMap.set(hrs, {
          duration_hours: hrs,
          broker_weekday: 0,
          broker_weekend: 0,
          extra_crew_fee_total: 0,
          extra_crew_hourly: extraCrewHourly
        });
      }
      return tierMap.get(hrs);
    };

    let currentDayMode = 'all'; // 'all' | 'weekday' | 'weekend'
    for (const rawLine of mainBlock.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;

      if (/\b(?:weekday|mon\s*[-–to]+\s*thu|mon\s*[-–to]+\s*fri|lunes\s*a\s*jueves|entre\s*semana)\b/i.test(line)) {
        currentDayMode = 'weekday';
      } else if (/\b(?:weekend|fri\s*[-–to]+\s*sun|sat\s*(?:&|and|[-–to]+)\s*sun|fin\s*de\s*semana|sabado|s[aá]bado)\b/i.test(line)) {
        currentDayMode = 'weekend';
      }

      // Match patterns like "4 hrs: $1,200 + $300 captain" or "4h $1200 / 6h $1600 / 8h $2000" or "$1,200 for 4 hours"
      const pairRe1 = /\b(\d{1,2})\s*(?:hrs?|hours?|h|horas?)\b[^$\d\n]{0,18}\$?\s*(\d{1,2},?\d{3}|\d{3,5})(?:\s*\+\s*\$?\s*(\d{2,4})\s*(?:capt(?:ain)?|crew|mate|capit[aá]n))?/gi;
      let pm;
      let matchedOnLine = false;
      while ((pm = pairRe1.exec(line)) !== null) {
        const hrs = parseInt(pm[1], 10);
        const price = parseFloat(pm[2].replace(/,/g, ''));
        const plusCrew = pm[3] ? parseFloat(pm[3].replace(/,/g, '')) : 0;
        if (hrs >= 2 && hrs <= 24 && price >= 150) {
          matchedOnLine = true;
          const t = ensureTier(hrs);
          if (currentDayMode === 'weekday') {
            t.broker_weekday = price;
            if (!t.broker_weekend) t.broker_weekend = price;
          } else if (currentDayMode === 'weekend') {
            t.broker_weekend = price;
            if (!t.broker_weekday) t.broker_weekday = price;
          } else {
            t.broker_weekday = price;
            t.broker_weekend = price;
          }
          if (plusCrew > 0) t.extra_crew_fee_total = plusCrew;
        }
      }

      if (!matchedOnLine) {
        const pairRe2 = /\$\s*(\d{1,2},?\d{3}|\d{3,5})\s*(?:for|\/|-|por)?\s*(\d{1,2})\s*(?:hrs?|hours?|h|horas?)\b/gi;
        while ((pm = pairRe2.exec(line)) !== null) {
          const price = parseFloat(pm[1].replace(/,/g, ''));
          const hrs = parseInt(pm[2], 10);
          if (hrs >= 2 && hrs <= 24 && price >= 150) {
            const t = ensureTier(hrs);
            if (currentDayMode === 'weekday') {
              t.broker_weekday = price;
              if (!t.broker_weekend) t.broker_weekend = price;
            } else if (currentDayMode === 'weekend') {
              t.broker_weekend = price;
              if (!t.broker_weekday) t.broker_weekday = price;
            } else {
              t.broker_weekday = price;
              t.broker_weekend = price;
            }
          }
        }
      }

      // Also detect standalone crew fee breakdown lines like "Captain: $300 (4h) / $450 (6h) / $600 (8h)"
      if (/\b(?:captain|crew|mate|capit[aá]n)\b/i.test(line) && /\b(?:extra|not\s+included|paid\s+separately|additional|\+)/i.test(block)) {
        for (const cm of line.matchAll(/\$?\s*(\d{2,4})\s*\(?(\d{1,2})\s*h(?:rs?|ours?)?\)?/gi)) {
          const fee = parseFloat(cm[1]);
          const hrs = parseInt(cm[2], 10);
          if (fee > 0 && hrs >= 2 && hrs <= 24) extraCrewFlatByHrs[hrs] = fee;
        }
      }
    }

    for (const [hrs, fee] of Object.entries(extraCrewFlatByHrs)) {
      const t = tierMap.get(Number(hrs));
      if (t && !t.extra_crew_fee_total && !t.extra_crew_hourly) {
        t.extra_crew_fee_total = fee;
      }
    }

    // Amenities extraction
    const amenitiesRaw = [];
    const incMatch = mainBlock.match(/(?:includes?|included|what'?s\s+included|amenities|incluye|incluido)\s*[:\-]\s*([^\n]+(?:\n(?![\d$]|(?:location|marina|price|broker|rate|photo|http))[^\n]+)*)/i);
    if (incMatch) {
      incMatch[1]
        .split(/[\n,•|\/]+/)
        .map(s => s.trim())
        .filter(s => s.length >= 2 && !/https?:\/\//i.test(s) && !/\$\d/.test(s))
        .forEach(s => amenitiesRaw.push(s));
    }
    // Bullet lines that aren't prices
    for (const rawLine of mainBlock.split('\n')) {
      const t = rawLine.trim();
      if (/^[-•*✓✔☑️]+/.test(t) && !/\$\s*\d/.test(t) && !/\b\d\s*(?:hrs?|hours?)\b/i.test(t) && !/https?:\/\//i.test(t)) {
        amenitiesRaw.push(t);
      }
    }

    return {
      name: cleanTitle,
      length_ft,
      capacity,
      manufacturer,
      model: '',
      year,
      cabins,
      bathrooms,
      location,
      photo_link,
      ical_feed_url,
      amenities: amenitiesRaw,
      tiers: [...tierMap.values()]
    };
  });
}

// ─── Main AI WhatsApp Extraction Pipeline ────────────────────────────────────

/**
 * Extracts 1 or multiple ready-to-create yacht drafts from a pasted WhatsApp
 * message and/or attached pricing screenshots.
 */
export async function extractBoatsFromWhatsApp({
  supabase,
  messageText = '',
  images = [], // [{ mimeType, data }]
  existingSlugs = [],
  defaultOwnerName = '',
  defaultOwnerContact = '',
  captainHourlyRate = DEFAULT_CAPTAIN_HOURLY_RATE,
  markupRate = DEFAULT_MARKUP_RATE
} = {}) {
  const usedSlugs = new Set((existingSlugs || []).map(s => String(s || '').toLowerCase()).filter(Boolean));

  let apiKey = '';
  try {
    if (supabase) {
      const { data: setting } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', 'gemini_api_key')
        .maybeSingle();
      apiKey = extractGeminiKey(setting?.value);
    }
  } catch {}

  let rawBoats = null;
  let extractedOwner = {
    owner_name: defaultOwnerName || '',
    owner_contact: defaultOwnerContact || ''
  };
  let aiSource = 'smart-parser';

  if (apiKey && apiKey !== 'YOUR_GEMINI_API_KEY') {
    const prompt = `You are the Senior Yacht Fleet Onboarding AI Agent for "Yacht Rentals of South Florida" (YRSF) in Miami & Fort Lauderdale.
The broker/admin has pasted a raw WhatsApp message (and/or pricing screenshot) sent by a boat owner or fleet manager.
The message may contain ONE yacht OR MULTIPLE yachts, and may be written in English, Spanish, or Spanglish.

Your job is to extract EVERY yacht in the message into clean, complete, English structured data so YRSF can publish every yacht automatically.

CRITICAL EXTRACTION RULES:
1. MULTI-BOAT DETECTION: Extract every distinct boat/yacht mentioned. If the owner states a shared marina/location, shared "what's included" list, or owner contact info once at the top/bottom of the message, inherit those shared values onto each boat unless a boat specifies its own.
2. TRANSLATE TO POLISHED ENGLISH: If any amenities, notes, or details are in Spanish (e.g. "hielo, agua, tapete flotante, sonido bluetooth, 2 camarotes, gasolina incluida a velocidad lenta"), translate them into clean luxury English ("Ice & Water", "Floating Water Mat", "Bluetooth Sound System", "2 Cabins", "Fuel Included (Slow Cruise)").
3. YACHT NAME FORMAT (MANDATORY): Every yacht "name" MUST start with the vessel size followed by a space and uppercase "FT", then the brand/model or yacht name — for example "55 FT Azimut Flybridge", "48 FT Sea Ray Sundancer", or "68 FT Sunseeker Predator".
4. CAPACITY DEFAULT: Use the exact max guest capacity stated (e.g. "13 pax", "12 guests"). Only if omitted, default to 13.
5. BROKER / WHOLESALE PRICING (NO MARKUP MATH!):
   - Extract ONLY the owner's raw broker/wholesale cost per duration (e.g. 4, 6, 8 hours) across Monday–Sunday ("broker_mon" through "broker_sun").
   - If only one price is given for a duration, put that same number in broker_mon through broker_sun.
   - If weekday vs weekend prices are given, map Mon–Thu to weekday and Fri–Sun to weekend (unless specific days are stated, e.g. Sat–Sun only).
   - CAPTAIN / CREW COST RULE:
     * If captain/crew is ALREADY INCLUDED in the owner's broker price (or not mentioned as extra), set "extra_crew_fee_total": 0 and "extra_crew_hourly": 0.
     * ONLY if the owner explicitly says captain/crew/mate is EXTRA on top of their broker price (e.g. "$1,000 broker + $300 captain", "+ $75/hr crew", "bareboat $1,200 plus crew $400"), put that extra flat dollar amount in "extra_crew_fee_total" (or per-hour rate in "extra_crew_hourly") WITHOUT adding it into broker_mon..broker_sun yourself.
   - NEVER multiply by 1.30 or compute retail prices yourself. Our deterministic engine does all math.
6. LINKS:
   - Put any Google Drive, Dropbox, iCloud Photos, Google Photos, or web gallery URL for that boat in "photo_link".
   - Put any .ics calendar URL, Google Calendar feed, Boatsetter feed, or TimeTree link/code in "ical_feed_url".
7. HIGH-CONVERTING LOCAL SEO COPY (PER BOAT):
   - "short_description": 135–165 chars plain text (NO HTML) highlighting yacht size/name, max guests, departure area, and Miami/South Florida charter appeal.
   - "full_description_html": 170–240 words of semantic HTML using ONLY <p>, <h3>, <ul>, <li>, and <strong> tags (NO markdown backticks, NO <h1>/<h2>, NO prices). Include:
     * Opening <p> introducing the yacht, capacity, vibe, and marina/departure area.
     * <h3>What's Included &amp; Onboard Highlights</h3> followed by a <ul> of 4–6 <li> items incorporating the real amenities from the owner's message.
     * <h3>Popular South Florida Charter Itineraries</h3> followed by a <p> mentioning nearby cruising spots (Biscayne Bay, Star Island, Monument Island, Nixon/Haulover Sandbar, or Fort Lauderdale waterways depending on marina) and inviting guests to book with Yacht Rentals of South Florida.
   - "seo_title": 50–62 chars ending with "| YRSF".
   - "seo_description": 145–160 chars meta description.
   - "seo_keywords": 6–8 comma-separated local yacht charter keywords.

Return ONLY valid raw JSON matching this exact schema:
{
  "owner": {
    "owner_name": "string or empty",
    "owner_contact": "phone/email string or empty"
  },
  "boats": [
    {
      "name": "55 FT Azimut Flybridge",
      "length_ft": 55,
      "capacity": 13,
      "manufacturer": "Azimut",
      "model": "Flybridge",
      "year": 2021,
      "cabins": 2,
      "bathrooms": 2,
      "location": "300 Alton Rd, Miami Beach, FL 33139",
      "photo_link": "",
      "ical_feed_url": "",
      "crew_pricing_note": "Captain included in broker rate",
      "amenities": ["Ice, Water & Cooler", "Floating Water Mat", "Bluetooth Sound System"],
      "tiers": [
        {
          "duration_hours": 4,
          "broker_mon": 1400,
          "broker_tue": 1400,
          "broker_wed": 1400,
          "broker_thu": 1400,
          "broker_fri": 1600,
          "broker_sat": 1600,
          "broker_sun": 1600,
          "extra_crew_fee_total": 0,
          "extra_crew_hourly": 0
        }
      ],
      "short_description": "...",
      "full_description_html": "<p>...</p>",
      "seo_title": "... | YRSF",
      "seo_description": "...",
      "seo_keywords": "..."
    }
  ]
}`;

    const parts = [
      {
        text: `${prompt}\n\n--- OWNER WHATSAPP MESSAGE ---\n${messageText || '(See attached pricing/yacht image)'}`
      }
    ];

    for (const img of (images || [])) {
      if (img && img.mimeType && img.data) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data
          }
        });
      }
    }

    const models = await resolveGeminiModels(apiKey);
    for (const model of models) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json'
            }
          })
        });

        if (!res.ok) continue;
        const json = await res.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed && Array.isArray(parsed.boats) && parsed.boats.length > 0) {
          rawBoats = parsed.boats;
          if (parsed.owner) {
            extractedOwner = {
              owner_name: defaultOwnerName || String(parsed.owner.owner_name || '').trim(),
              owner_contact: defaultOwnerContact || String(parsed.owner.owner_contact || '').trim()
            };
          }
          aiSource = `gemini (${model})`;
          break;
        }
      } catch (err) {
        console.warn(`[whatsapp-boat-agent] ${model} attempt failed:`, err);
      }
    }
  }

  // Fallback to deterministic parser if Gemini wasn't available or returned empty
  if (!rawBoats || rawBoats.length === 0) {
    rawBoats = parseWhatsAppBoatsFallback(messageText);
    aiSource = 'smart-parser';
  }

  if (!rawBoats || rawBoats.length === 0) {
    throw new Error('Could not detect any yacht details in that message. Include at least the boat name/size and broker pricing.');
  }

  // Finalize every draft through deterministic pricing, marina normalization, unique slugs & SEO safety net
  const finalizedBoats = rawBoats.map((raw, idx) => {
    const initialRawName = String(raw.name || '').trim() || `Luxury Yacht ${idx + 1}`;
    const length_ft = parseInt(raw.length_ft, 10) || (() => {
      const m = initialRawName.match(/\b(\d{2,3})\s*(?:ft\.?|foot|feet|['’])/i);
      return m ? parseInt(m[1], 10) : null;
    })();
    const capacity = parseInt(raw.capacity, 10) || 13;
    const manufacturer = String(raw.manufacturer || '').trim();
    const model = String(raw.model || '').trim();
    const rawName = formatStandardBoatName(initialRawName, length_ft, manufacturer, model);
    const year = parseInt(raw.year, 10) || null;
    const cabins = parseInt(raw.cabins, 10) || null;
    const bathrooms = parseInt(raw.bathrooms, 10) || null;
    const location = normalizeSouthFloridaLocation(raw.location || '');
    const photo_link = String(raw.photo_link || '').trim();

    // Normalize iCal / TimeTree code if present
    let ical_feed_url = String(raw.ical_feed_url || '').trim();
    let ical_feed_label = '';
    if (ical_feed_url) {
      if (!ical_feed_url.includes('/') && !ical_feed_url.includes('.') && /^[a-zA-Z0-9_-]{6,35}$/.test(ical_feed_url)) {
        ical_feed_url = `https://yrsf-website.onrender.com/timetree.ics?c=${ical_feed_url}`;
        ical_feed_label = 'TimeTree';
      } else if (/timetree/i.test(ical_feed_url)) {
        ical_feed_label = 'TimeTree';
      } else if (/google/i.test(ical_feed_url)) {
        ical_feed_label = 'Google Cal';
      } else if (/boatsetter/i.test(ical_feed_url)) {
        ical_feed_label = 'Boatsetter';
      }
    }

    const amenities = normalizeAmenities(raw.amenities || []);

    const pricingResult = computeAgentPricingTiers(raw.tiers || [], {
      captainHourlyRate,
      markupRate
    });

    const minDurationHours = pricingResult.tiers.length > 0
      ? Math.min(...pricingResult.tiers.map(t => t.duration_hours))
      : 4;

    const smartSeo = buildSmartBoatSeoCopy({
      name: rawName,
      lengthFt: length_ft || '',
      capacity,
      location,
      manufacturer,
      highlights: amenities.slice(0, 6).map(a => a.name),
      customNotes: raw.crew_pricing_note || '',
      minDurationHours
    });

    const short_description = String(raw.short_description || '').trim() || smartSeo.shortDescription;
    const description = String(raw.full_description_html || raw.description || '').trim() || smartSeo.fullDescription;
    const seo_title = String(raw.seo_title || '').trim() || smartSeo.seoTitle;
    const seo_description = String(raw.seo_description || '').trim() || smartSeo.seoDescription;
    const seo_keywords = String(raw.seo_keywords || '').trim() || smartSeo.seoKeywords;

    const slug = ensureUniqueSlug(rawName, usedSlugs);

    const draft = {
      _draftId: `draft-${Date.now()}-${idx}`,
      selected: true,
      name: rawName,
      slug,
      length_ft,
      capacity,
      manufacturer,
      model,
      year,
      cabins,
      bathrooms,
      location,
      photo_link,
      ical_feed_url,
      ical_feed_label,
      crew_pricing_note: String(raw.crew_pricing_note || '').trim(),
      captain_hourly_rate: pricingResult.effectiveCaptainHourlyRate,
      captain_adjusted: pricingResult.captainAdjusted,
      minimum_charter_duration: minDurationHours,
      tiers: pricingResult.tiers,
      amenities,
      specs: [],
      photos: [], // Populated by automatic cloud link puller or direct card upload
      photosLoading: false,
      photoPullError: '',
      status: 'hidden', // Flips to 'active' automatically as soon as photos.length > 0!
      statusAutoManaged: true,
      short_description,
      description,
      seo_title,
      seo_description,
      seo_keywords,
      owner_name: extractedOwner.owner_name,
      owner_contact: extractedOwner.owner_contact
    };

    draft.specs = buildBoatSpecs(draft);
    return draft;
  });

  return {
    source: aiSource,
    owner: extractedOwner,
    boats: finalizedBoats
  };
}
