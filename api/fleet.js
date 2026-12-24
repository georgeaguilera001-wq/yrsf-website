const { createClient } = require('@supabase/supabase-js');
const boatImageHandler = require('../lib/boat-image-handler.js');
const { BOAT_TIER_SETTINGS_KEY, extractTierMapFromSetting, resolveBoatTier } = require('../lib/boat-tiers.js');
const { ensurePartnerCatalogBoatsSeeded } = require('../lib/clientyachtlink-seed.js');

const PUBLIC_SETTING_KEYS = [
  'logo_desktop',
  'logo_mobile',
  'whatsapp_number',
  'hero_bg_image',
  'hero_tagline',
  'hero_title',
  'hero_description',
  'instagram_embed_code',
  'expert_tagline',
  'expert_title',
  'expert_description',
  'expert_bullet_1',
  'expert_bullet_2',
  'expert_image_1',
  'expert_image_2',
  'adsense_enabled',
  'adsense_publisher_id',
  'boat_location_coords',
  BOAT_TIER_SETTINGS_KEY
];

const IMAGE_SETTING_KEYS = new Set([
  'logo_desktop',
  'logo_mobile',
  'hero_bg_image',
  'expert_image_1',
  'expert_image_2'
]);

function rewriteImageUrl(url, id) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) {
    return id ? `/api/boat-image?id=${encodeURIComponent(id)}` : '';
  }
  return trimmed;
}

function computeMinPrice(boat) {
  const tiers = Array.isArray(boat.boat_prices) ? boat.boat_prices : [];
  if (tiers.length > 0) {
    const sorted = [...tiers].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const lowestTier = sorted[0];
    const dayPrices = [
      lowestTier.price_mon, lowestTier.price_tue, lowestTier.price_wed,
      lowestTier.price_thu, lowestTier.price_fri, lowestTier.price_sat, lowestTier.price_sun
    ].map(Number).filter(p => !isNaN(p) && p > 0);
    const min_price = dayPrices.length > 0 ? Math.min(...dayPrices) : (Number(lowestTier.price) || 0);
    return { min_price, min_price_label: `${lowestTier.duration_hours} Hours` };
  }
  const minDur = boat.minimum_charter_duration || 4;
  return {
    min_price: ((boat.boat_hourly_rate || 0) + (boat.captain_hourly_rate || 0)) * minDur,
    min_price_label: `${minDur} Hours`
  };
}

module.exports = async (req, res) => {
  if (req.query && req.query.__broker === '1') {
    const { handleBrokerCatalogHttp } = require('../lib/broker-catalog-handler.js');
    return handleBrokerCatalogHttp(req, res);
  }
  if (req.query && (req.query.__img === '1' || req.query.id || req.query.setting)) {
    return boatImageHandler(req, res);
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const isFresh = req.query?.fresh === '1';
  if (isFresh) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  } else {
    // Edge-cached globally on Vercel CDN with instant stale-while-revalidate background refresh
    res.setHeader('Cache-Control', 'public, max-age=20, s-maxage=120, stale-while-revalidate=1800');
  }

  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  try {
    const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY);
    const supabase = createClient(supabaseUrl, supabaseKey);

    if (isFresh && hasServiceRole) {
      await ensurePartnerCatalogBoatsSeeded(supabase, true);
    }

    const [boatsRes, settingsRes] = await Promise.all([
      supabase
        .from('boats')
        .select(`
          id, name, slug, short_description, manufacturer, model,
          length_ft, capacity, cabins, year, location, status,
          is_featured, is_best_seller, sort_order, ical_feed_url,
          boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
          boat_images(id, url, alt_text, is_primary, sort_order),
          boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
        `)
        .eq('status', 'active')
        .order('length_ft', { ascending: true }),
      supabase
        .from('site_settings')
        .select('key, value')
        .in('key', PUBLIC_SETTING_KEYS)
    ]);

    let rawBoats = boatsRes.data;
    if (boatsRes.error || !rawBoats) {
      const fb = await supabase
        .from('boats')
        .select('id, name, slug, short_description, manufacturer, model, length_ft, capacity, cabins, year, location, status, is_featured, is_best_seller, sort_order, ical_feed_url, boat_hourly_rate, captain_hourly_rate, minimum_charter_duration')
        .eq('status', 'active')
        .order('length_ft', { ascending: true });
      rawBoats = fb.data || [];
      if (rawBoats.length > 0) {
        const boatIds = rawBoats.map(b => b.id);
        const [{ data: allPrices }, { data: allImages }] = await Promise.all([
          supabase.from('boat_prices').select('id, boat_id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order').in('boat_id', boatIds),
          supabase.from('boat_images').select('id, boat_id, url, alt_text, is_primary, sort_order').in('boat_id', boatIds)
        ]);
        rawBoats.forEach(b => {
          b.boat_prices = (allPrices || []).filter(p => p.boat_id === b.id);
          b.boat_images = (allImages || []).filter(i => i.boat_id === b.id);
        });
      }
    }

    const tierSettingRow = (settingsRes.data || []).find(row => row.key === BOAT_TIER_SETTINGS_KEY);
    const tierOverrides = extractTierMapFromSetting(tierSettingRow ? tierSettingRow.value : null);

    const boats = (rawBoats || []).map(boat => {
      const sortedImages = [...(boat.boat_images || [])].sort((a, b) => {
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return (a.sort_order || 0) - (b.sort_order || 0);
      });

      // Keep max 5 slides per card and convert any giant base64 strings into compact immutable edge URLs
      const slimImages = sortedImages.slice(0, 5).map(img => ({
        id: img.id,
        url: rewriteImageUrl(img.url, img.id),
        alt_text: img.alt_text || boat.name,
        is_primary: Boolean(img.is_primary),
        sort_order: img.sort_order || 0
      })).filter(img => Boolean(img.url));

      const primaryImg = slimImages[0];
      const { min_price, min_price_label } = computeMinPrice(boat);
      const has_live_ical = Boolean(boat.ical_feed_url && String(boat.ical_feed_url).trim());
      const tier_category = resolveBoatTier(boat, tierOverrides);
      const { ical_feed_url: _omitFeedUrl, ...publicBoatFields } = boat;

      return {
        ...publicBoatFields,
        tier_category,
        has_live_ical,
        boat_images: slimImages,
        primary_image_url: primaryImg?.url || '',
        primary_image_alt: primaryImg?.alt_text || boat.name,
        min_price,
        min_price_label
      };
    });

    const settings = {};
    let coords = {};
    (settingsRes.data || []).forEach(row => {
      if (row.key === 'boat_location_coords') {
        coords = (row.value && typeof row.value === 'object' && !Array.isArray(row.value)) ? row.value : {};
        return;
      }
      let valObj = row.value;
      if (IMAGE_SETTING_KEYS.has(row.key) && valObj) {
        const strVal = typeof valObj === 'object' ? String(valObj.value || '') : String(valObj);
        if (strVal.includes('data:image/')) {
          if (row.key === 'hero_bg_image') {
            const parts = strVal.split(/(?<!;base64),(?=\s*(?:https?:\/\/|data:image\/|\/))/i).map(s => s.trim()).filter(Boolean);
            const rewritten = parts.map((part, idx) =>
              part.startsWith('data:image/')
                ? `/api/boat-image?setting=${encodeURIComponent(row.key)}&idx=${idx}`
                : part
            ).join(', ');
            valObj = typeof valObj === 'object' ? { ...valObj, value: rewritten } : rewritten;
          } else if (strVal.trim().startsWith('data:image/')) {
            const rewritten = `/api/boat-image?setting=${encodeURIComponent(row.key)}`;
            valObj = typeof valObj === 'object' ? { ...valObj, value: rewritten } : rewritten;
          }
        }
      }
      settings[row.key] = valObj;
    });

    return res.status(200).json({
      boats,
      count: boats.length,
      settings,
      coords
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
