const { createClient } = require('@supabase/supabase-js');

const ALLOWED_PUBLIC_SETTINGS = new Set([
  'logo_desktop',
  'logo_mobile',
  'hero_bg_image',
  'expert_image_1',
  'expert_image_2'
]);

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

  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  try {
    const supabase = createClient(supabaseUrl, supabaseKey);
    let rawUrl = '';

    if (id) {
      const { data, error } = await supabase
        .from('boat_images')
        .select('url')
        .eq('id', String(id))
        .maybeSingle();
      if (error || !data || !data.url) {
        return res.status(404).end();
      }
      rawUrl = String(data.url).trim();
    } else if (setting) {
      const { data, error } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', String(setting))
        .maybeSingle();
      const val = data?.value?.value ?? data?.value ?? '';
      if (error || !val) {
        return res.status(404).end();
      }
      const idx = Math.max(0, parseInt(req.query.idx, 10) || 0);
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

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', buffer.length);
      if (id) {
        // boat_images rows get brand-new UUIDs whenever updated, so safe to cache immutably at edge
        res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
      }
      return res.status(200).send(buffer);
    }

    if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('/')) {
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      return res.redirect(302, rawUrl);
    }

    return res.status(404).end();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
