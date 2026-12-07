/**
 * YRSF — Data Caching & Request Deduplication
 * Drastically improves website loading speed by caching API responses
 * in memory and sessionStorage, and deduplicating simultaneous requests.
 */

const memoryCache = new Map();
const inFlightRequests = new Map();
const DEFAULT_TTL = 5 * 60 * 1000; // 5 minutes
const STORAGE_PREFIX = 'yrsf_cache_v5_';

function isCacheableValue(data) {
  if (data == null) return false;
  if (Array.isArray(data)) return data.length > 0;
  if (typeof data === 'object') {
    if (Array.isArray(data.data)) return data.data.length > 0;
    return Object.keys(data).length > 0;
  }
  return true;
}

function pruneExpiredSessionCache(now = Date.now(), ttlMs = DEFAULT_TTL) {
  try {
    const toDelete = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (!k || !k.startsWith('yrsf_cache_')) continue;
      if (!k.startsWith(STORAGE_PREFIX)) {
        toDelete.push(k);
        continue;
      }
      try {
        const parsed = JSON.parse(sessionStorage.getItem(k));
        if (!parsed || !parsed.time || now - parsed.time >= ttlMs) {
          toDelete.push(k);
        }
      } catch {
        toDelete.push(k);
      }
    }
    toDelete.forEach(k => sessionStorage.removeItem(k));
  } catch (e) {}
}

/**
 * Execute an async fetcher function with caching and request deduplication.
 * @param {string} key - Unique cache key
 * @param {Function} fetcher - Async function returning data
 * @param {number} ttlMs - Cache TTL in milliseconds (default 5 mins)
 */
export async function withCache(key, fetcher, ttlMs = DEFAULT_TTL) {
  const now = Date.now();

  // 1. Check in-memory cache first (instant 0ms retrieval)
  if (memoryCache.has(key)) {
    const item = memoryCache.get(key);
    if (now - item.time < ttlMs) {
      return item.data;
    }
    memoryCache.delete(key);
  }

  // 2. Check sessionStorage (instant retrieval across page navigations)
  const storageKey = STORAGE_PREFIX + key;
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (stored && stored !== 'undefined' && stored !== 'null') {
      const item = JSON.parse(stored);
      if (item && now - item.time < ttlMs) {
        memoryCache.set(key, item);
        return item.data;
      }
      sessionStorage.removeItem(storageKey);
    }
  } catch (e) {}

  // 3. Deduplicate simultaneous identical requests
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }

  // 4. Execute the actual network request
  const promise = (async () => {
    try {
      const data = await fetcher();
      if (isCacheableValue(data)) {
        const item = { time: Date.now(), data };
        memoryCache.set(key, item);
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(item));
        } catch (quotaErr) {
          pruneExpiredSessionCache(Date.now(), ttlMs);
          try {
            sessionStorage.setItem(storageKey, JSON.stringify(item));
          } catch (e) {}
        }
      }
      return data;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}

/** Clear cached data (useful after admin mutations or logout) */
export function clearCache(prefix = '') {
  if (!prefix) {
    memoryCache.clear();
  } else {
    for (const key of memoryCache.keys()) {
      if (key.startsWith(prefix)) memoryCache.delete(key);
    }
  }
  try {
    const keysToRemove = [];
    const targetPrefix = STORAGE_PREFIX + prefix;
    const legacyPrefix = 'yrsf_cache_' + prefix;
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith(targetPrefix) || (!prefix && k.startsWith('yrsf_cache_')) || k.startsWith(legacyPrefix))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => sessionStorage.removeItem(k));
  } catch (e) {}
}
