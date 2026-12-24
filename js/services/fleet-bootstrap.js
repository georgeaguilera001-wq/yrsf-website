/**
 * YRSF — Shared Public Fleet & Settings Bootstrap
 *
 * Consolidates multiple concurrent homepage / catalog / footer / map queries
 * into ONE Edge-cached `/api/fleet` request (consumed from early `<head>`
 * prefetch when available), with instant 0ms localStorage SWR caching and a
 * fast static `/data/fleet-seed.json` fallback for cold first-time visits.
 */

const BUNDLE_STORAGE_KEY = 'yrsf_fleet_bundle_v4';
const BUNDLE_TTL_MS = 60 * 1000;

let memoryBundle = null;
let memoryBundleTime = 0;
let inFlightPromise = null;

function readStoredBundle() {
  try {
    const raw = localStorage.getItem(BUNDLE_STORAGE_KEY);
    if (!raw || raw === 'undefined' || raw === 'null') return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.boats)) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeStoredBundle(bundle) {
  try {
    localStorage.setItem(BUNDLE_STORAGE_KEY, JSON.stringify({
      boats: bundle.boats || [],
      count: bundle.count || (bundle.boats ? bundle.boats.length : 0),
      settings: bundle.settings || {},
      coords: bundle.coords || {},
      ts: Date.now()
    }));
    if (bundle.settings && Object.keys(bundle.settings).length > 0) {
      localStorage.setItem('yrsf_settings', JSON.stringify(bundle.settings));
    }
    if (Array.isArray(bundle.boats) && bundle.boats.length > 0) {
      const featured = bundle.boats
        .filter(b => b.is_featured || b.is_best_seller)
        .sort((a, b) => (a.length_ft || 0) - (b.length_ft || 0))
        .slice(0, 8);
      if (featured.length > 0) {
        localStorage.setItem('yrsf_featured_boats', JSON.stringify(featured));
      }
      localStorage.setItem('yrsf_public_fleet_cache', JSON.stringify(bundle.boats));
    }
  } catch {}
}

async function consumeHeadPrefetchOrFetch(forceFresh = false) {
  if (!forceFresh && typeof window !== 'undefined' && window.__yrsfFleetPrefetch) {
    const pre = window.__yrsfFleetPrefetch;
    window.__yrsfFleetPrefetch = null;
    try {
      const preData = await pre;
      if (preData && Array.isArray(preData.boats) && preData.boats.length > 0) {
        memoryBundle = preData;
        memoryBundleTime = Date.now();
        writeStoredBundle(preData);
        return preData;
      }
    } catch {}
  }

  const url = forceFresh ? `/api/fleet?fresh=1&_t=${Date.now()}` : '/api/fleet';
  const res = await fetch(url, forceFresh ? { cache: 'no-store' } : undefined);
  if (!res.ok) throw new Error(`Fleet API returned ${res.status}`);
  const data = await res.json();
  if (!data || !Array.isArray(data.boats)) throw new Error('Invalid fleet bundle response');
  memoryBundle = data;
  memoryBundleTime = Date.now();
  writeStoredBundle(data);
  return data;
}

async function fetchColdVisitWithStaticRace() {
  const livePromise = consumeHeadPrefetchOrFetch(false);

  // If /api/fleet resolves within 320ms (normal CDN HIT), use it directly.
  // If cold serverless miss takes >320ms, serve static /data/fleet-seed.json from Edge CDN (~15ms)
  // while /api/fleet finishes in the background and refreshes localStorage.
  let raceTimer = null;
  const seedFallbackPromise = new Promise((resolve) => {
    raceTimer = setTimeout(async () => {
      try {
        const seedRes = await fetch('/data/fleet-seed.json');
        if (seedRes.ok) {
          const seedData = await seedRes.json();
          if (seedData && Array.isArray(seedData.boats) && seedData.boats.length > 0) {
            if (!memoryBundle) {
              memoryBundle = seedData;
              memoryBundleTime = Date.now() - 30000;
              writeStoredBundle(seedData);
            }
            resolve(seedData);
            return;
          }
        }
      } catch {}
      resolve(null);
    }, 320);
  });

  const winner = await Promise.race([
    livePromise.then((live) => {
      if (raceTimer) clearTimeout(raceTimer);
      return live;
    }),
    seedFallbackPromise.then((seed) => seed || livePromise)
  ]);

  return winner;
}

/**
 * Synchronous instant read from memory or localStorage (0ms, zero network wait).
 */
export function peekCachedFleetBundle() {
  if (memoryBundle) return memoryBundle;
  const stored = readStoredBundle();
  if (stored) {
    memoryBundle = stored;
    memoryBundleTime = stored.ts || 0;
  }
  return stored;
}

/**
 * Fetch the combined public fleet + settings + map coordinates bundle.
 * Deduplicates concurrent calls across navbar, footer, homepage, catalog, and map.
 */
export async function getPublicFleetBundle({ forceFresh = false } = {}) {
  const now = Date.now();
  if (!forceFresh && memoryBundle && (now - memoryBundleTime < BUNDLE_TTL_MS)) {
    return memoryBundle;
  }

  if (!forceFresh && !memoryBundle) {
    const stored = readStoredBundle();
    if (stored && stored.boats.length > 0) {
      memoryBundle = stored;
      memoryBundleTime = stored.ts || 0;
      if (now - (stored.ts || 0) < 45000) {
        return stored;
      }
      if (!inFlightPromise) {
        inFlightPromise = consumeHeadPrefetchOrFetch(false)
          .catch(() => stored)
          .finally(() => { inFlightPromise = null; });
      }
      return stored;
    }
  }

  if (!inFlightPromise || forceFresh) {
    const loader = forceFresh ? consumeHeadPrefetchOrFetch(true) : fetchColdVisitWithStaticRace();
    inFlightPromise = loader.finally(() => {
      inFlightPromise = null;
    });
  }
  return inFlightPromise;
}

/**
 * Invalidate local fleet bundle cache (called when admin saves boat or setting edits).
 */
export function invalidatePublicFleetBundle() {
  memoryBundle = null;
  memoryBundleTime = 0;
  try {
    localStorage.removeItem(BUNDLE_STORAGE_KEY);
    localStorage.removeItem('yrsf_public_fleet_cache');
    localStorage.removeItem('yrsf_featured_boats');
  } catch {}
  try {
    if (typeof fetch === 'function') {
      fetch(`/api/fleet?fresh=1&_t=${Date.now()}`, { cache: 'no-store' }).catch(() => {});
    }
  } catch {}
}
