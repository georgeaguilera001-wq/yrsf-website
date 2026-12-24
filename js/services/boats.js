/**
 * YRSF — Boats Service
 * All Supabase queries for boat data. Public and admin functions.
 */

import { supabase } from '../config/supabase.js';
import { withCache, clearCache } from '../utils/cache.js';
import { getPublicFleetBundle, invalidatePublicFleetBundle, peekCachedFleetBundle } from './fleet-bootstrap.js';
import { BOAT_TIER_SETTINGS_KEY, extractTierMapFromSetting, normalizeBoatTier, resolveBoatTier } from '../utils/boat-tiers.js';

function normalizeImgUrl(url, id) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/') && id) {
    return `/api/boat-image?id=${encodeURIComponent(id)}`;
  }
  return trimmed;
}

export function invalidateAllBoatCaches() {
  clearCache('boats_');
  clearCache('boat_');
  clearCache('map_boats');
  clearCache('boat_tier_overrides');
  invalidatePublicFleetBundle();
}

async function getSavedBoatTierOverrides() {
  try {
    const cachedBundle = peekCachedFleetBundle();
    if (cachedBundle?.settings?.[BOAT_TIER_SETTINGS_KEY]) {
      return extractTierMapFromSetting(cachedBundle.settings[BOAT_TIER_SETTINGS_KEY]);
    }
  } catch (_) {}

  return withCache('boat_tier_overrides', async () => {
    try {
      const { data } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', BOAT_TIER_SETTINGS_KEY)
        .maybeSingle();
      return extractTierMapFromSetting(data?.value || null);
    } catch (_) {
      return {};
    }
  });
}

function applyClientFiltersAndSort(allBoats, {
  search = '',
  sortBy = 'length_asc',
  tierCategory = '',
  minCapacity = null,
  maxCapacity = null,
  minLength = null,
  maxLength = null,
  limit = 50,
  offset = 0
} = {}) {
  const q = String(search || '').trim().toLowerCase();
  const normTier = normalizeBoatTier(tierCategory);
  let list = (allBoats || []).map(b => ({
    ...b,
    tier_category: resolveBoatTier(b)
  })).filter(b => {
    if (normTier && b.tier_category !== normTier) return false;
    if (q) {
      const hay = `${b.name || ''} ${b.manufacturer || ''} ${b.model || ''} ${b.short_description || ''} ${b.tier_category || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (minCapacity && (b.capacity || 0) < Number(minCapacity)) return false;
    if (maxCapacity && (b.capacity || 0) > Number(maxCapacity)) return false;
    if (minLength && (b.length_ft || 0) < Number(minLength)) return false;
    if (maxLength && (b.length_ft || 0) > Number(maxLength)) return false;
    return true;
  });

  const totalMatched = list.length;

  list = [...list];
  if (sortBy === 'price_asc') {
    list.sort((a, b) => (a.min_price || 0) - (b.min_price || 0));
  } else if (sortBy === 'price_desc') {
    list.sort((a, b) => (b.min_price || 0) - (a.min_price || 0));
  } else if (sortBy === 'length_asc') {
    list.sort((a, b) => (a.length_ft || 0) - (b.length_ft || 0));
  } else if (sortBy === 'length_desc') {
    list.sort((a, b) => (b.length_ft || 0) - (a.length_ft || 0));
  } else if (sortBy === 'capacity_desc') {
    list.sort((a, b) => (b.capacity || 0) - (a.capacity || 0));
  } else {
    list.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }

  return {
    data: list.slice(offset, offset + limit),
    count: totalMatched
  };
}

// ─── Public Queries ───────────────────────────────────────

/**
 * Fetch boats with optional filters, search, and sorting.
 * Returns { data: boats[], count: number }
 */
export async function getBoats({
  search = '',
  sortBy = 'length_asc',
  sortOrder = 'asc',
  tierCategory = '',
  minCapacity = null,
  maxCapacity = null,
  minLength = null,
  maxLength = null,
  limit = 50,
  offset = 0
} = {}) {
  try {
    const bundle = await getPublicFleetBundle();
    if (bundle && Array.isArray(bundle.boats)) {
      const bundleOverrides = extractTierMapFromSetting(bundle.settings?.[BOAT_TIER_SETTINGS_KEY]);
      const enriched = bundle.boats.map(b => ({
        ...b,
        tier_category: resolveBoatTier(b, bundleOverrides)
      }));
      return applyClientFiltersAndSort(enriched, {
        search, sortBy, tierCategory, minCapacity, maxCapacity, minLength, maxLength, limit, offset
      });
    }
  } catch (_) {
    // Fallback to direct Supabase query below
  }

  const normTier = normalizeBoatTier(tierCategory);
  const cacheKey = 'boats_' + JSON.stringify({ search, sortBy, sortOrder, normTier, minCapacity, maxCapacity, minLength, maxLength, limit, offset });
  return withCache(cacheKey, async () => {
    const tierOverrides = await getSavedBoatTierOverrides();
    let query = supabase
      .from('boats')
      .select(`
        id, name, slug, short_description, manufacturer, model,
        length_ft, capacity, cabins, year, location, status,
        is_featured, is_best_seller, sort_order, ical_feed_url,
        boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
        boat_images(id, url, alt_text, is_primary, sort_order),
        boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
      `, { count: 'exact' })
      .eq('status', 'active');

    // Search (sanitize PostgREST .or() delimiters)
    const safeSearch = search ? String(search).replace(/[,()%]/g, ' ').trim() : '';
    if (safeSearch) {
      query = query.or(`name.ilike.%${safeSearch}%,manufacturer.ilike.%${safeSearch}%,model.ilike.%${safeSearch}%,short_description.ilike.%${safeSearch}%`);
    }

    // Filters
    if (minCapacity) query = query.gte('capacity', minCapacity);
    if (maxCapacity) query = query.lte('capacity', maxCapacity);
    if (minLength) query = query.gte('length_ft', minLength);
    if (maxLength) query = query.lte('length_ft', maxLength);

    // Sorting
    if (sortBy === 'price_asc' || sortBy === 'price_desc') {
      // Price sorting handled client-side after fetch
      query = query.order('sort_order', { ascending: true });
    } else if (sortBy === 'length_asc') {
      query = query.order('length_ft', { ascending: true });
    } else if (sortBy === 'length_desc') {
      query = query.order('length_ft', { ascending: false });
    } else if (sortBy === 'capacity_desc') {
      query = query.order('capacity', { ascending: false });
    } else {
      query = query.order('sort_order', { ascending: true });
    }

    query = query.range(offset, offset + limit - 1);

    let { data, error, count } = await query;

    if (error) {
      console.warn('Main join query returned error, falling back to direct boats table query:', error);
      
      let fbQuery = supabase
        .from('boats')
        .select('id, name, slug, short_description, manufacturer, model, length_ft, capacity, cabins, year, location, status, is_featured, is_best_seller, sort_order, ical_feed_url, boat_hourly_rate, captain_hourly_rate, minimum_charter_duration', { count: 'exact' })
        .eq('status', 'active');

      // Search
      if (safeSearch) {
        fbQuery = fbQuery.or(`name.ilike.%${safeSearch}%,manufacturer.ilike.%${safeSearch}%,model.ilike.%${safeSearch}%,short_description.ilike.%${safeSearch}%`);
      }

      // Filters
      if (minCapacity) fbQuery = fbQuery.gte('capacity', minCapacity);
      if (maxCapacity) fbQuery = fbQuery.lte('capacity', maxCapacity);
      if (minLength) fbQuery = fbQuery.gte('length_ft', minLength);
      if (maxLength) fbQuery = fbQuery.lte('length_ft', maxLength);

      // Sorting
      if (sortBy === 'price_asc' || sortBy === 'price_desc') {
        fbQuery = fbQuery.order('sort_order', { ascending: true });
      } else if (sortBy === 'length_asc') {
        fbQuery = fbQuery.order('length_ft', { ascending: true });
      } else if (sortBy === 'length_desc') {
        fbQuery = fbQuery.order('length_ft', { ascending: false });
      } else if (sortBy === 'capacity_desc') {
        fbQuery = fbQuery.order('capacity', { ascending: false });
      } else {
        fbQuery = fbQuery.order('sort_order', { ascending: true });
      }

      fbQuery = fbQuery.range(offset, offset + limit - 1);

      const fb = await fbQuery;
      
      if (fb.data && fb.data.length > 0) {
        data = fb.data;
        count = fb.count;
        // Fetch prices and images only for the matched boat IDs
        try {
          const boatIds = data.map(b => b.id);
          const [{ data: allPrices }, { data: allImages }] = await Promise.all([
            supabase.from('boat_prices').select('boat_id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order').in('boat_id', boatIds),
            supabase.from('boat_images').select('boat_id, url, alt_text, is_primary, sort_order').in('boat_id', boatIds)
          ]);
          data.forEach(b => {
            b.boat_prices = (allPrices || []).filter(p => p.boat_id === b.id);
            b.boat_images = (allImages || []).filter(i => i.boat_id === b.id);
          });
        } catch (e) {}
      }
    }

    if (!data) return { data: [], count: 0 };

    // Flatten the data
    const boats = (data || []).map(boat => {
      // Calculate min_price from pricing tiers if available, else fallback to hourly rates
      const tiers = boat.boat_prices || [];
      let min_price, min_price_label;
      if (tiers.length > 0) {
        const sorted = [...tiers].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
        const lowestTier = sorted[0];
        const dayPrices = [lowestTier.price_mon, lowestTier.price_tue, lowestTier.price_wed, lowestTier.price_thu, lowestTier.price_fri, lowestTier.price_sat, lowestTier.price_sun].map(Number);
        const validDayPrices = dayPrices.filter(p => !isNaN(p) && p > 0);
        min_price = validDayPrices.length > 0 ? Math.min(...validDayPrices) : (Number(lowestTier.price) || 0);
        min_price_label = `${lowestTier.duration_hours} Hours`;
      } else {
        min_price = ((boat.boat_hourly_rate || 0) + (boat.captain_hourly_rate || 0)) * (boat.minimum_charter_duration || 4);
        min_price_label = `${boat.minimum_charter_duration || 4} Hours`;
      }
      const slimImgs = (boat.boat_images || []).slice(0, 5).map(img => ({
        ...img,
        url: normalizeImgUrl(img.url, img.id)
      }));
      const primaryImg = slimImgs.find(img => img.is_primary) || slimImgs[0];
      return {
        ...boat,
        tier_category: resolveBoatTier(boat, tierOverrides),
        has_live_ical: Boolean(boat.has_live_ical || (boat.ical_feed_url && String(boat.ical_feed_url).trim())),
        boat_images: slimImgs,
        primary_image_url: primaryImg?.url || '',
        primary_image_alt: primaryImg?.alt_text || boat.name,
        min_price,
        min_price_label
      };
    }).filter(boat => !normTier || boat.tier_category === normTier);

    // Client-side price sorting
    if (sortBy === 'price_asc') {
      boats.sort((a, b) => (a.min_price || 0) - (b.min_price || 0));
    } else if (sortBy === 'price_desc') {
      boats.sort((a, b) => (b.min_price || 0) - (a.min_price || 0));
    }

    return { data: boats, count: normTier ? boats.length : (count || 0) };
  });
}

/**
 * Fetch lightweight boat data specifically for the Marina Map to avoid huge payloads.
 */
export async function getMapBoats({ limit = 500, offset = 0 } = {}) {
  try {
    const bundle = await getPublicFleetBundle();
    if (bundle && Array.isArray(bundle.boats)) {
      const slice = bundle.boats.slice(offset, offset + limit).map(boat => ({
        id: boat.id,
        name: boat.name,
        slug: boat.slug,
        length_ft: boat.length_ft,
        capacity: boat.capacity,
        location: boat.location,
        primary_image_url: boat.primary_image_url || ''
      }));
      return { data: slice, count: bundle.boats.length };
    }
  } catch (_) {}

  const cacheKey = 'map_boats_v2_' + limit + '_' + offset;
  return withCache(cacheKey, async () => {
    let { data, error, count } = await supabase
      .from('boats')
      .select('id, name, slug, length_ft, capacity, location, boat_images(id, url, is_primary)', { count: 'exact' })
      .eq('status', 'active')
      .range(offset, offset + limit - 1);

    if (error) {
      console.warn('Error fetching map boats:', error);
      return { data: [], count: 0 };
    }
    const mapped = (data || []).map(boat => {
      const primaryImg = boat.boat_images?.find(img => img.is_primary) || boat.boat_images?.[0];
      return {
        id: boat.id,
        name: boat.name,
        slug: boat.slug,
        length_ft: boat.length_ft,
        capacity: boat.capacity,
        location: boat.location,
        primary_image_url: normalizeImgUrl(primaryImg?.url || '', primaryImg?.id)
      };
    });
    return { data: mapped, count: count || 0 };
  });
}


/**
 * Fetch a single boat by slug with ALL related data (zero base64 JSON download).
 */
export async function getBoatBySlug(slug) {
  return withCache('boat_slug_' + slug, async () => {
    const [mainRes, b64Res] = await Promise.all([
      supabase
        .from('boats')
        .select(`
          id, name, slug, short_description, description, manufacturer, model, length_ft, capacity, cabins, year, location, status, is_featured, is_best_seller, sort_order,
          ical_feed_url, ical_feed_label, seo_title, seo_description, seo_keywords, photo_link, vessel_id, calendar_url,
          boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
          boat_images(id, url, alt_text, is_primary, sort_order),
          boat_amenities(id, name, icon),
          boat_specs(id, label, value, icon, sort_order),
          boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, is_popular, sort_order)
        `)
        .eq('slug', slug)
        .eq('status', 'active')
        .not('boat_images.url', 'like', 'data:%')
        .single(),
      supabase
        .from('boats')
        .select('id, boat_images(id, alt_text, is_primary, sort_order)')
        .eq('slug', slug)
        .eq('status', 'active')
        .like('boat_images.url', 'data:%')
        .maybeSingle()
    ]);

    let data = mainRes.data;
    if (mainRes.error || !data) {
      // Fallback query if embedded filter unsupported
      const fb = await supabase
        .from('boats')
        .select(`
          id, name, slug, short_description, description, manufacturer, model, length_ft, capacity, cabins, year, location, status, is_featured, is_best_seller, sort_order,
          ical_feed_url, ical_feed_label, seo_title, seo_description, seo_keywords, photo_link, vessel_id, calendar_url,
          boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
          boat_images(id, url, alt_text, is_primary, sort_order),
          boat_amenities(id, name, icon),
          boat_specs(id, label, value, icon, sort_order),
          boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, is_popular, sort_order)
        `)
        .eq('slug', slug)
        .eq('status', 'active')
        .single();
      if (fb.error || !fb.data) {
        console.warn('Error fetching boat by slug:', fb.error || mainRes.error);
        return null;
      }
      data = fb.data;
    } else if (b64Res?.data?.boat_images?.length) {
      const b64Mapped = b64Res.data.boat_images.map(img => ({
        id: img.id,
        url: `/api/boat-image?id=${encodeURIComponent(img.id)}`,
        alt_text: img.alt_text,
        is_primary: Boolean(img.is_primary),
        sort_order: img.sort_order || 0
      }));
      data.boat_images = [...(data.boat_images || []), ...b64Mapped];
    }

    // Sort related data and convert any remaining base64 blobs to streaming binary URLs
    if (data) {
      const tierOverrides = await getSavedBoatTierOverrides();
      data.tier_category = resolveBoatTier(data, tierOverrides);
      data.boat_images = (data.boat_images || [])
        .sort((a, b) => {
          if (Boolean(b.is_primary) !== Boolean(a.is_primary)) return b.is_primary ? 1 : -1;
          return (a.sort_order || 0) - (b.sort_order || 0);
        })
        .map(img => ({ ...img, url: normalizeImgUrl(img.url, img.id) }));
      data.boat_specs?.sort((a, b) => a.sort_order - b.sort_order);
      data.boat_prices?.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    }

    return data;
  });
}

/** Fetch featured, active boats with primary image and lowest price */
export async function getFeaturedBoats(limit = 6) {
  try {
    const bundle = await getPublicFleetBundle();
    if (bundle && Array.isArray(bundle.boats)) {
      const bundleOverrides = extractTierMapFromSetting(bundle.settings?.[BOAT_TIER_SETTINGS_KEY]);
      const featured = bundle.boats
        .filter(b => b.is_featured || b.is_best_seller)
        .map(b => ({ ...b, tier_category: resolveBoatTier(b, bundleOverrides) }))
        .sort((a, b) => (a.length_ft || 0) - (b.length_ft || 0))
        .slice(0, limit);
      return featured;
    }
  } catch (_) {}

  return withCache('boats_featured_' + limit, async () => {
    const tierOverrides = await getSavedBoatTierOverrides();
    let { data, error } = await supabase
      .from('boats')
      .select(`
        id, name, slug, short_description, manufacturer,
        length_ft, capacity, location, is_featured, is_best_seller, sort_order, ical_feed_url,
        boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
        boat_images(id, url, alt_text, is_primary),
        boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
      `)
      .eq('status', 'active')
      .or('is_featured.eq.true,is_best_seller.eq.true')
      .order('sort_order', { ascending: true })
      .limit(limit);

    if (error) {
      console.warn('Error fetching featured boats, falling back to legacy query:', error);
      const fallback = await supabase
        .from('boats')
        .select(`
          id, name, slug, short_description, manufacturer,
          length_ft, capacity, location, is_featured, is_best_seller, sort_order,
          boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
          boat_images(url, alt_text, is_primary)
        `)
        .eq('status', 'active')
        .or('is_featured.eq.true,is_best_seller.eq.true')
        .order('sort_order', { ascending: true })
        .limit(limit);
      
      data = fallback.data;
      if (fallback.error) {
         console.error('Fallback failed:', fallback.error);
         return [];
      }
    }

    const result = (data || []).map(boat => {
      const tiers = boat.boat_prices || [];
      let min_price, min_price_label;
      if (tiers.length > 0) {
        const sorted = [...tiers].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
        const lowestTier = sorted[0];
        const dayPrices = [lowestTier.price_mon, lowestTier.price_tue, lowestTier.price_wed, lowestTier.price_thu, lowestTier.price_fri, lowestTier.price_sat, lowestTier.price_sun].map(Number);
        const validDayPrices = dayPrices.filter(p => !isNaN(p) && p > 0);
        min_price = validDayPrices.length > 0 ? Math.min(...validDayPrices) : (Number(lowestTier.price) || 0);
        min_price_label = `${lowestTier.duration_hours} Hours`;
      } else {
        min_price = ((boat.boat_hourly_rate || 0) + (boat.captain_hourly_rate || 0)) * (boat.minimum_charter_duration || 4);
        min_price_label = `${boat.minimum_charter_duration || 4} Hours`;
      }
      const slimImgs = (boat.boat_images || []).slice(0, 5).map(img => ({
        ...img,
        url: normalizeImgUrl(img.url, img.id)
      }));
      const primaryImg = slimImgs.find(img => img.is_primary) || slimImgs[0];
      return {
        ...boat,
        tier_category: resolveBoatTier(boat, tierOverrides),
        has_live_ical: Boolean(boat.has_live_ical || (boat.ical_feed_url && String(boat.ical_feed_url).trim())),
        boat_images: slimImgs,
        primary_image_url: primaryImg?.url || '',
        primary_image_alt: primaryImg?.alt_text || boat.name,
        min_price,
        min_price_label
      };
    }).sort((a, b) => (a.length_ft || 0) - (b.length_ft || 0));

    try {
      localStorage.setItem('yrsf_featured_boats', JSON.stringify(result.slice(0, 6)));
    } catch(e) {}

    return result;
  });
}

/** Get total count of active boats */
export async function getBoatCount() {
  try {
    const bundle = await getPublicFleetBundle();
    if (bundle && typeof bundle.count === 'number') return bundle.count;
  } catch (_) {}

  return withCache('boats_active_count', async () => {
    const { count, error } = await supabase
      .from('boats')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'active');

    return error ? 0 : (count || 0);
  });
}

/** Quick search for autocomplete */
export async function searchBoats(query) {
  const { data, error } = await supabase
    .from('boats')
    .select('id, name, slug, boat_images(url, is_primary)')
    .eq('status', 'active')
    .ilike('name', `%${query}%`)
    .limit(5);

  return error ? [] : data || [];
}

// ─── Admin Queries ────────────────────────────────────────

/** Get ALL boats regardless of status (admin view) */
export async function getAllBoats() {
  let { data, error } = await supabase
    .from('boats')
    .select(`
      id, name, slug, vessel_id, manufacturer, length_ft, capacity, location,
      status, is_featured, is_best_seller, sort_order, ical_feed_url, ical_feed_label,
        boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
        boat_images(id, url, alt_text, is_primary),
        boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
      `)
      .order('sort_order', { ascending: true });

  if (error) {
    console.warn('Error fetching all boats, falling back to legacy query:', error);
    const fallback = await supabase
      .from('boats')
      .select(`
        id, name, slug, vessel_id, manufacturer, length_ft, capacity, location,
        status, is_featured, is_best_seller, sort_order, ical_feed_url, ical_feed_label,
        boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
        boat_images(id, url, alt_text, is_primary)
      `)
      .order('sort_order', { ascending: true });
    
    data = fallback.data;
    if (fallback.error) {
       console.error('Fallback failed:', fallback.error);
       return [];
    }
  }

  const tierOverrides = await getSavedBoatTierOverrides();

  return (data || []).map(boat => {
    const primaryObj = boat.boat_images?.find(img => img.is_primary) || boat.boat_images?.[0];
    const primaryUrl = normalizeImgUrl(primaryObj?.url || '', primaryObj?.id);
    const slimImages = (boat.boat_images || []).map(img => ({
      ...img,
      url: normalizeImgUrl(img.url, img.id)
    }));
    return {
      ...boat,
      tier_category: resolveBoatTier(boat, tierOverrides),
      boat_images: slimImages,
      primary_image_url: primaryUrl,
      min_price: ((boat.boat_hourly_rate || 0) + (boat.captain_hourly_rate || 0)) * (boat.minimum_charter_duration || 4)
    };
  });
}

/** Get a single boat by ID (admin - includes hidden boats) */
export async function getBoatById(id) {
  let { data, error } = await supabase
    .from('boats')
    .select(`
      *,
      boat_hourly_rate, captain_hourly_rate, minimum_charter_duration,
      boat_images(id, url, alt_text, is_primary, sort_order),
      boat_amenities(id, name, icon),
      boat_specs(id, label, value, icon, sort_order),
      boat_prices(id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order)
    `)
    .eq('id', id)
    .single();

  if (error) {
    console.warn('Error fetching boat by ID:', error);
    return null;
  }

  if (data) {
    const tierOverrides = await getSavedBoatTierOverrides();
    data.tier_category = resolveBoatTier(data, tierOverrides);
    data.boat_images?.sort((a, b) => a.sort_order - b.sort_order);
    data.boat_specs?.sort((a, b) => a.sort_order - b.sort_order);
    data.boat_prices?.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }

  return data;
}

/** Create a new boat */
export async function createBoat(boatData) {
  const { data, error } = await supabase
    .from('boats')
    .insert(boatData)
    .select()
    .single();

  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
  return data;
}

/** Update a boat by ID */
export async function updateBoat(id, boatData) {
  const { data, error } = await supabase
    .from('boats')
    .update(boatData)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
  return data;
}

/** Delete a boat by ID (cascade deletes related data) */
export async function deleteBoat(id) {
  const { error } = await supabase
    .from('boats')
    .delete()
    .eq('id', id);

  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}

/** Replace all images for a boat */
export async function updateBoatImages(boatId, images) {
  // Delete existing
  await supabase.from('boat_images').delete().eq('boat_id', boatId);

  if (images.length === 0) {
    clearCache('boats_');
    clearCache('boat_');
    return;
  }

  const rows = images.map((img, i) => ({
    boat_id: boatId,
    url: img.url,
    alt_text: img.alt_text || '',
    is_primary: img.is_primary || i === 0,
    sort_order: i
  }));

  const { error } = await supabase.from('boat_images').insert(rows);
  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}


/** Replace all amenities for a boat */
export async function updateBoatAmenities(boatId, amenities) {
  await supabase.from('boat_amenities').delete().eq('boat_id', boatId);

  if (amenities.length === 0) {
    clearCache('boats_');
    clearCache('boat_');
    return;
  }

  const rows = amenities.map(a => ({
    boat_id: boatId,
    name: a.name,
    icon: a.icon || 'check_circle'
  }));

  const { error } = await supabase.from('boat_amenities').insert(rows);
  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}

/** Replace all specs for a boat */
export async function updateBoatSpecs(boatId, specs) {
  await supabase.from('boat_specs').delete().eq('boat_id', boatId);

  if (!specs || specs.length === 0) {
    clearCache('boats_');
    clearCache('boat_');
    return;
  }

  const rows = specs.map((s, i) => ({
    boat_id: boatId,
    label: s.label,
    value: s.value,
    icon: s.icon || '',
    sort_order: i
  }));

  const { error } = await supabase.from('boat_specs').insert(rows);
  if (error) throw error;
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}

// ─── Dynamic Pricing CRUD ─────────────────────────────────

/** Replace all prices for a boat in boat_prices table */
export async function updateBoatPrices(boatId, prices) {
  // Delete existing prices for this boat
  const { error: delError } = await supabase.from('boat_prices').delete().eq('boat_id', boatId);
  if (delError) {
    console.warn('Warning deleting old boat_prices:', delError);
  }

  if (!prices || prices.length === 0) {
    clearCache('boats_');
    clearCache('boat_');
    return;
  }

  const rows = prices.map((p, i) => {
    const durationHrs = parseInt(p.duration_hours) || 4;
    // Derive single rate from price or day-of-week rates
    let rate = parseFloat(p.price);
    if (isNaN(rate) || rate <= 0) {
      rate = parseFloat(p.price_mon || p.price_thu || p.price_fri || p.price_sat || p.price_sun) || 0;
    }

    return {
      boat_id: boatId,
      duration_hours: durationHrs,
      duration_label: p.duration_label || `${durationHrs} Hours`,
      price: rate, // keep base price for fallback
      price_mon: parseFloat(p.price_mon) || rate,
      price_tue: parseFloat(p.price_tue) || rate,
      price_wed: parseFloat(p.price_wed) || rate,
      price_thu: parseFloat(p.price_thu) || rate,
      price_fri: parseFloat(p.price_fri) || rate,
      price_sat: parseFloat(p.price_sat) || rate,
      price_sun: parseFloat(p.price_sun) || rate,
      is_popular: Boolean(p.is_popular),
      sort_order: i
    };
  });

  const { error } = await supabase.from('boat_prices').insert(rows);
  if (error) {
    console.error('Failed inserting boat_prices:', error);
    throw error;
  }
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}

/** Legacy alias for backwards compatibility */
export async function updateBoatPricingTiers(boatId, tiers) {
  return await updateBoatPrices(boatId, tiers);
}

/** Replace all date overrides for a boat */
export async function updateBoatDateOverrides(boatId, overrides) {
  // await supabase.from('boat_pricing_date_overrides').delete().eq('boat_id', boatId);

  if (!overrides || overrides.length === 0) {
    clearCache('boats_');
    clearCache('boat_');
    return;
  }

  /*
  const rows = overrides.map(o => ({
    boat_id: boatId,
    override_date: o.override_date,
    label: o.label,
    duration_hours: o.duration_hours,
    price: o.price || 0
  }));

  const { error } = await supabase.from('boat_pricing_date_overrides').insert(rows);
  if (error) throw error;
  */
  clearCache('boats_');
  clearCache('boat_');
  invalidateAllBoatCaches();
}

/** Get pricing tiers for a boat */
export async function getBoatPricingTiers(boatId) {
  const { data, error } = await supabase
    .from('boat_prices')
    .select('id, duration_hours, duration_label, price, price_mon, price_tue, price_wed, price_thu, price_fri, price_sat, price_sun, sort_order')
    .eq('boat_id', boatId)
    .order('sort_order', { ascending: true });

  return error ? [] : (data || []);
}

/** Get date overrides for a boat */
export async function getBoatDateOverrides(boatId) {
  const { data, error } = await supabase
    .from('boat_pricing_date_overrides')
    .select('id, override_date, label, duration_hours, price')
    .eq('boat_id', boatId)
    .order('override_date', { ascending: true });

  return error ? [] : (data || []);
}


// CACHE BUSTER: 20260810124601
