const ALLOWED_PUBLIC_SETTINGS = new Set([
  'logo_desktop',
  'logo_mobile',
  'hero_bg_image',
  'expert_image_1',
  'expert_image_2'
]);

const memImageCache = new Map();
const MAX_CACHE_ITEMS = 32;
const SETTING_MEM_TTL_MS = 5 * 60 * 1000;

function readMemCache(key) {
  const entry = memImageCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt && Date.now() > entry.expiresAt) {
    memImageCache.delete(key);
    return null;
  }
  return entry;
}

function writeMemCache(key, entry) {
  if (entry.buffer && entry.buffer.length > 1500000) return;
  if (memImageCache.size >= MAX_CACHE_ITEMS) {
    const oldestKey = memImageCache.keys().next().value;
    if (oldestKey) memImageCache.delete(oldestKey);
  }
  memImageCache.set(key, entry);
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { id, setting } = req.query || {};
  if (!id && !setting) {
    return res.status(400).json({ error: 'id or setting is required' });
  }
  if (setting && !ALLOWED_PUBLIC_SETTINGS.has(String(setting))) {
    return res.status(403).json({ error: 'Forbidden setting key' });
  }

  const idx = Math.max(0, parseInt(req.query?.idx, 10) || 0);
  const cacheKey = id ? `id:${id}` : `setting:${setting}:${idx}`;
  const cached = readMemCache(cacheKey);
  if (cached) {
    if (cached.redirectUrl) {
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      return res.redirect(302, cached.redirectUrl);
    }
    res.setHeader('Content-Type', cached.mimeType);
    res.setHeader('Content-Length', cached.buffer.length);
    res.setHeader('Cache-Control', cached.cacheControl);
    return res.status(200).send(cached.buffer);
  }

  const supabaseUrl = (process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co').replace(/\/$/, '');
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    Accept: 'application/json'
  };

  try {
    let rawUrl = '';

    if (id) {
      const r = await fetch(
        `${supabaseUrl}/rest/v1/boat_images?select=url&id=eq.${encodeURIComponent(String(id))}&limit=1`,
        { headers }
      );
      if (!r.ok) return res.status(404).end();
      const rows = await r.json();
      if (!Array.isArray(rows) || !rows[0]?.url) return res.status(404).end();
      rawUrl = String(rows[0].url).trim();
    } else if (setting) {
      const r = await fetch(
        `${supabaseUrl}/rest/v1/site_settings?select=value&key=eq.${encodeURIComponent(String(setting))}&limit=1`,
        { headers }
      );
      if (!r.ok) return res.status(404).end();
      const rows = await r.json();
      const val = rows?.[0]?.value?.value ?? rows?.[0]?.value ?? '';
      if (!val) return res.status(404).end();
      const parts = String(val).split(/(?<!;base64),(?=\s*(?:https?:\/\/|data:image\/|\/))/i);
      rawUrl = parts[idx]?.trim() || parts[0]?.trim() || String(val).trim();
    }

    if (rawUrl.startsWith('data:image/')) {
      const match = rawUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
      if (!match) {
        return res.status(400).end();
      }
      const mimeType = match[1];
      const buffer = Buffer.from(match[2], 'base64');
      const cacheControl = id
        ? 'public, max-age=31536000, s-maxage=31536000, immutable'
        : 'public, max-age=600, s-maxage=86400, stale-while-revalidate=604800';

      writeMemCache(cacheKey, {
        mimeType,
        buffer,
        cacheControl,
        expiresAt: id ? 0 : Date.now() + SETTING_MEM_TTL_MS
      });

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('Cache-Control', cacheControl);
      return res.status(200).send(buffer);
    }

    if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/')) {
      writeMemCache(cacheKey, {
        redirectUrl: rawUrl,
        expiresAt: Date.now() + SETTING_MEM_TTL_MS
      });
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      return res.redirect(302, rawUrl);
    }

    return res.status(404).end();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
