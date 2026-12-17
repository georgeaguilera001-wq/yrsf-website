/**
 * YRSF — Settings Service
 * Site settings, navigation, and configuration management.
 */

import { supabase } from '../config/supabase.js';
import { withCache, clearCache } from '../utils/cache.js';
import { getPublicFleetBundle, invalidatePublicFleetBundle } from './fleet-bootstrap.js';

// ─── Settings ─────────────────────────────────────────────

/** Fetch a single setting by key. Returns the JSONB value. */
export async function getSetting(key) {
  return withCache('setting_' + key, async () => {
    const { data, error } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', key)
      .single();

    if (error) {
      console.error(`Error fetching setting "${key}":`, error);
      return null;
    }

    return data?.value || null;
  });
}

/** Fetch multiple settings by keys. Returns { key: value } */
export async function getSettings(keys) {
  const cacheKey = 'settings_' + keys.slice().sort().join('_');
  return withCache(cacheKey, async () => {
    const { data, error } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', keys);

    if (error) {
      console.error('Error fetching settings:', error);
      return {};
    }

    const result = {};
    (data || []).forEach(row => {
      result[row.key] = row.value;
    });
    return result;
  });
}

export const PUBLIC_SETTING_KEYS = [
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
  'adsense_publisher_id'
];

function persistPublicSettingsToLocal(settingsMap) {
  try {
    const publicOnly = {};
    PUBLIC_SETTING_KEYS.forEach(k => {
      if (settingsMap[k] !== undefined) publicOnly[k] = settingsMap[k];
    });
    if (Object.keys(publicOnly).length > 0) {
      localStorage.setItem('yrsf_settings', JSON.stringify(publicOnly));
    }
  } catch (e) {}
}

/** Fetch public-safe settings only (avoids downloading large internal caches or sensitive keys on public pages). */
export async function getPublicSettings() {
  try {
    const bundle = await getPublicFleetBundle();
    if (bundle && bundle.settings && Object.keys(bundle.settings).length > 0) {
      persistPublicSettingsToLocal(bundle.settings);
      return bundle.settings;
    }
  } catch (_) {}

  return withCache('public_settings_v2', async () => {
    const { data, error } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', PUBLIC_SETTING_KEYS);

    if (error) {
      console.error('Error fetching public settings:', error);
      return {};
    }

    const result = {};
    (data || []).forEach(row => {
      result[row.key] = row.value;
    });

    persistPublicSettingsToLocal(result);
    return result;
  });
}

/** Fetch all settings (admin) excluding massive cached_ical_events blob. Returns { key: value } */
export async function getAllSettings() {
  return withCache('all_settings', async () => {
    const { data, error } = await supabase
      .from('site_settings')
      .select('key, value')
      .neq('key', 'cached_ical_events')
      .neq('key', 'admin_saved_quotes_v1')
      .neq('key', 'admin_encrypted_secrets_v1');

    if (error) {
      console.error('Error fetching all settings:', error);
      return {};
    }

    const result = {};
    (data || []).forEach(row => {
      result[row.key] = row.value;
    });
    
    persistPublicSettingsToLocal(result);
    
    return result;
  });
}

/** Upsert a single setting (admin) */
export async function updateSetting(key, value) {
  const { error } = await supabase
    .from('site_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

  if (error) throw error;
  clearCache();
  invalidatePublicFleetBundle();
}

/** Upsert multiple settings at once (admin) */
export async function updateSettings(settingsObject) {
  const promises = Object.entries(settingsObject).map(([key, value]) =>
    updateSetting(key, value)
  );
  await Promise.all(promises);
  clearCache();
  invalidatePublicFleetBundle();
}

// ─── Navigation ───────────────────────────────────────────

/** Fetch active nav items for a given location ('header' or 'footer') */
export async function getNavigation(location = 'header') {
  return withCache('nav_' + location, async () => {
    const { data, error } = await supabase
      .from('navigation')
      .select('id, label, url, location, section, sort_order, is_active, created_at')
      .eq('location', location)
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Error fetching navigation:', error);
      return [];
    }

    return data || [];
  });
}

/** Get all navigation items (admin) */
export async function getAllNavigation() {
  const { data, error } = await supabase
    .from('navigation')
    .select('id, label, url, location, section, sort_order, is_active, created_at')
    .order('location', { ascending: true })
    .order('sort_order', { ascending: true });

  if (error) {
    console.error('Error fetching all navigation:', error);
    return [];
  }

  return data || [];
}

/** Replace all navigation items (admin) */
export async function updateNavigation(items) {
  // Delete all existing
  await supabase.from('navigation').delete().neq('id', '00000000-0000-0000-0000-000000000000');

  if (items.length === 0) {
    clearCache('nav_');
    return;
  }

  const { error } = await supabase.from('navigation').insert(items);
  if (error) throw error;
  clearCache('nav_');
}
