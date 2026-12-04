/**
 * YRSF — Leaflet map library loader
 *
 * Loads Leaflet's CSS + JS from the CDN on demand (only on pages/dialogs that
 * actually show a map), and resolves once BOTH are ready. Creating a map before
 * the CSS has loaded produces a blank or scrambled map, so we wait for it.
 */
const LEAFLET_VERSION = '1.9.4';
const LEAFLET_CSS_URL = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.css`;
const LEAFLET_JS_URL = `https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.js`;

let loadingPromise = null;

function loadCss() {
  const existing = document.getElementById('leaflet-css') ||
    document.querySelector('link[rel="stylesheet"][href*="leaflet"]');
  if (existing) {
    // Already loaded (or loading) — resolve when its sheet is available.
    if (existing.sheet) return Promise.resolve();
    return new Promise(resolve => {
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 4000);
    });
  }
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = 'leaflet-css';
    link.rel = 'stylesheet';
    link.href = LEAFLET_CSS_URL;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('Could not load the map styles'));
    document.head.appendChild(link);
  });
}

function loadJs() {
  if (typeof window.L !== 'undefined' && window.L.map) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById('leaflet-js');
    const script = existing || document.createElement('script');
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Could not load the map library')), { once: true });
    if (!existing) {
      script.id = 'leaflet-js';
      script.src = LEAFLET_JS_URL;
      document.head.appendChild(script);
    }
  });
}

/** Resolve once Leaflet (window.L) and its stylesheet are ready to use. */
export function ensureLeaflet() {
  if (typeof window.L !== 'undefined' && window.L.map &&
      (document.getElementById('leaflet-css')?.sheet || document.querySelector('link[href*="leaflet"]')?.sheet)) {
    return Promise.resolve(window.L);
  }
  if (!loadingPromise) {
    loadingPromise = Promise.all([loadCss(), loadJs()])
      .then(() => window.L)
      .catch(err => {
        loadingPromise = null; // allow a retry next time
        throw err;
      });
  }
  return loadingPromise;
}
