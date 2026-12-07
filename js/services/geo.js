/**
 * YRSF — Shared Boat Location Service
 *
 * Single source of truth for turning a boat's dock address into map coordinates.
 *
 * Resolution order (most trusted first):
 *   1. Admin-confirmed coordinates stored in Supabase `site_settings`
 *      (key: `boat_location_coords`). These are shared with EVERY visitor,
 *      so pins land exactly where the admin confirmed / dragged them.
 *   2. This browser's cache of a previous successful lookup.
 *   3. A live OpenStreetMap (Nominatim) lookup, restricted to South Florida
 *      and rate-limited per Nominatim's usage policy.
 *
 * If none of these find the address, `null` is returned. Callers must NOT
 * invent a position (e.g. a generic "Miami" point) — a pin in the wrong place
 * is worse than no pin.
 */
import { supabase } from '../config/supabase.js';
import { getPublicFleetBundle, peekCachedFleetBundle, invalidatePublicFleetBundle } from './fleet-bootstrap.js';

export const BOAT_COORDS_SETTINGS_KEY = 'boat_location_coords';

const LOCAL_CACHE_PREFIX = 'yrsf_geo_v2_';
const LOCAL_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MISS_CACHE_PREFIX = 'yrsf_geo_miss_v2_';

// Anything outside this box is not a South Florida dock and is rejected.
const SOUTH_FLORIDA_BOUNDS = { minLat: 24.3, maxLat: 27.3, minLng: -82.3, maxLng: -79.7 };
// Nominatim viewbox: lon_min, lat_max, lon_max, lat_min
const NOMINATIM_VIEWBOX = '-82.3,27.3,-79.7,24.3';
const NOMINATIM_MIN_INTERVAL_MS = 1100; // Nominatim policy: max 1 request / second

let savedCoordsPromise = null;
let lastNominatimRequestAt = 0;
let nominatimQueue = Promise.resolve();

/** Normalize an address so small formatting differences map to the same key. */
export function normalizeAddress(address) {
  return String(address || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/,?\s*(united states( of america)?|usa)$/i, '')
    .replace(/,\s*$/, '')
    .trim();
}

function isValidCoords(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= SOUTH_FLORIDA_BOUNDS.minLat && lat <= SOUTH_FLORIDA_BOUNDS.maxLat &&
    lng >= SOUTH_FLORIDA_BOUNDS.minLng && lng <= SOUTH_FLORIDA_BOUNDS.maxLng;
}

function toCoords(entry) {
  if (!entry) return null;
  const lat = parseFloat(Array.isArray(entry) ? entry[0] : entry.lat);
  const lng = parseFloat(Array.isArray(entry) ? entry[1] : (entry.lng ?? entry.lon));
  return isValidCoords(lat, lng) ? { lat, lng } : null;
}

async function fetchSavedCoordsMap() {
  const { data, error } = await supabase
    .from('site_settings')
    .select('value')
    .eq('key', BOAT_COORDS_SETTINGS_KEY)
    .maybeSingle();
  if (error) throw error;
  const value = data?.value;
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/** Load the shared admin-confirmed coordinates (fetched once per page load). */
export function loadSavedCoords({ refresh = false } = {}) {
  if (!savedCoordsPromise || refresh) {
    if (!refresh) {
      const cachedBundle = peekCachedFleetBundle();
      if (cachedBundle && cachedBundle.coords && Object.keys(cachedBundle.coords).length > 0) {
        savedCoordsPromise = Promise.resolve(cachedBundle.coords);
        return savedCoordsPromise;
      }
    }
    savedCoordsPromise = (async () => {
      if (!refresh) {
        try {
          const bundle = await getPublicFleetBundle();
          if (bundle && bundle.coords) return bundle.coords;
        } catch (_) {}
      }
      return await fetchSavedCoordsMap();
    })().catch(err => {
      console.warn('[geo] Could not load saved boat coordinates:', err);
      savedCoordsPromise = null;
      return {};
    });
  }
  return savedCoordsPromise;
}

/** Return admin-confirmed coordinates for an address, or null. */
export async function getSavedCoords(address) {
  const key = normalizeAddress(address);
  if (!key) return null;
  const saved = await loadSavedCoords();
  return toCoords(saved[key]);
}

/**
 * Persist exact coordinates for an address so every visitor's map uses them.
 * Requires an authenticated admin session (site_settings write policy).
 */
export async function saveBoatCoords(address, lat, lng, source = 'admin') {
  const key = normalizeAddress(address);
  const coords = toCoords({ lat, lng });
  if (!key || !coords) throw new Error('Invalid address or coordinates outside South Florida');

  // Re-read the latest value so concurrent admin edits are not overwritten.
  const latest = await fetchSavedCoordsMap();
  latest[key] = {
    lat: Number(coords.lat.toFixed(7)),
    lng: Number(coords.lng.toFixed(7)),
    address: String(address).trim(),
    source,
    updated_at: new Date().toISOString()
  };

  const { error } = await supabase.from('site_settings').upsert({
    key: BOAT_COORDS_SETTINGS_KEY,
    value: latest,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;

  savedCoordsPromise = Promise.resolve(latest);
  writeLocalCache(key, coords);
  invalidatePublicFleetBundle();
  try { sessionStorage.removeItem(MISS_CACHE_PREFIX + key); } catch {}
  return coords;
}

function readLocalCache(key) {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - (parsed.t || 0) > LOCAL_CACHE_TTL_MS) {
      localStorage.removeItem(LOCAL_CACHE_PREFIX + key);
      return null;
    }
    return toCoords(parsed);
  } catch {
    return null;
  }
}

function writeLocalCache(key, coords) {
  try {
    localStorage.setItem(LOCAL_CACHE_PREFIX + key, JSON.stringify({ lat: coords.lat, lng: coords.lng, t: Date.now() }));
  } catch {}
}

/** Expand common street abbreviations that Nominatim struggles with. */
export function expandAddressAbbreviations(q) {
  let expanded = String(q || '');
  expanded = expanded.replace(/\b(\d+)\s+(St|Street|Ave|Avenue|Dr|Drive|Blvd|Boulevard|Ct|Court|Pl|Place|Rd|Road|Ter|Terrace|Way|Ln|Lane)\b/gi, (match, num, street) => {
    const n = parseInt(num, 10);
    let suffix = 'th';
    if (n % 100 !== 11 && n % 10 === 1) suffix = 'st';
    else if (n % 100 !== 12 && n % 10 === 2) suffix = 'nd';
    else if (n % 100 !== 13 && n % 10 === 3) suffix = 'rd';
    return `${num}${suffix} ${street}`;
  });
  return expanded
    .replace(/\bSt\b(?!\w)/gi, 'Street').replace(/\bDr\b(?!\w)/gi, 'Drive')
    .replace(/\bAve\b(?!\w)/gi, 'Avenue').replace(/\bBlvd\b(?!\w)/gi, 'Boulevard')
    .replace(/\bCt\b(?!\w)/gi, 'Court').replace(/\bPl\b(?!\w)/gi, 'Place')
    .replace(/\bRd\b(?!\w)/gi, 'Road').replace(/\bLn\b(?!\w)/gi, 'Lane')
    .replace(/\bTer\b(?!\w)/gi, 'Terrace')
    .replace(/\bNW\b/gi, 'Northwest').replace(/\bNE\b/gi, 'Northeast')
    .replace(/\bSW\b/gi, 'Southwest').replace(/\bSE\b/gi, 'Southeast');
}

/** Run Nominatim requests one at a time, at most one per second. */
function scheduleNominatim(task) {
  const run = async () => {
    const wait = Math.max(0, lastNominatimRequestAt + NOMINATIM_MIN_INTERVAL_MS - Date.now());
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNominatimRequestAt = Date.now();
    return task();
  };
  const result = nominatimQueue.then(run, run);
  nominatimQueue = result.catch(() => {});
  return result;
}

/**
 * Search OpenStreetMap for South Florida matches.
 * Returns raw Nominatim results that fall inside South Florida.
 */
export async function searchSouthFloridaAddresses(query, { limit = 5 } = {}) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const hasRegion = /\b(fl|florida|miami|beach|lauderdale|key|keys|hollywood|aventura|homestead)\b/.test(lower);
  const suffix = hasRegion ? '' : ', Miami, FL';

  const candidates = [trimmed + suffix];
  const expanded = expandAddressAbbreviations(trimmed);
  if (expanded.toLowerCase() !== lower) candidates.push(expanded + suffix);

  for (const q of candidates) {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      addressdetails: '1',
      limit: String(limit),
      countrycodes: 'us',
      viewbox: NOMINATIM_VIEWBOX,
      bounded: '1',
      'accept-language': 'en'
    });
    try {
      const results = await scheduleNominatim(async () => {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
        if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
        return res.json();
      });
      const inArea = (Array.isArray(results) ? results : [])
        .filter(r => isValidCoords(parseFloat(r.lat), parseFloat(r.lon)));
      if (inArea.length > 0) return inArea;
    } catch (err) {
      console.warn('[geo] Address search failed for', q, err);
    }
  }
  return [];
}

/** Geocode one address via OpenStreetMap. Returns {lat, lng} or null. */
export async function geocodeAddress(address) {
  const results = await searchSouthFloridaAddresses(address, { limit: 5 });
  if (results.length === 0) return null;
  // If the address has a house number, prefer a result that matched it exactly.
  const houseNumber = (String(address).match(/^\s*(\d+)/) || [])[1];
  const best = (houseNumber && results.find(r => r.address?.house_number === houseNumber)) || results[0];
  return toCoords({ lat: best.lat, lng: best.lon });
}

/**
 * Resolve a boat's dock address to coordinates.
 * Returns {lat, lng, source} or null if the address cannot be located.
 */
export async function resolveBoatCoords(address, { allowLookup = true } = {}) {
  const key = normalizeAddress(address);
  if (!key) return null;

  const saved = await getSavedCoords(address);
  if (saved) return { ...saved, source: 'saved' };

  const cached = readLocalCache(key);
  if (cached) return { ...cached, source: 'cache' };

  if (!allowLookup) return null;
  try { if (sessionStorage.getItem(MISS_CACHE_PREFIX + key)) return null; } catch {}

  const found = await geocodeAddress(address);
  if (found) {
    writeLocalCache(key, found);
    return { ...found, source: 'lookup' };
  }
  try { sessionStorage.setItem(MISS_CACHE_PREFIX + key, '1'); } catch {}
  return null;
}
