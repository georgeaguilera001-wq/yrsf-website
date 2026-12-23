const crypto = require('crypto');

const DEFAULT_SUPABASE_URL = 'https://udacadmmeyvykiiptsvb.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

const SUPER_ADMIN_EMAILS = [
  'georgeaguilera001@gmail.com',
  'pay@sfyachtrentals.com',
  'admin@sfyachtrentals.com'
];

const VAULT_SETTING_KEY = 'admin_encrypted_secrets_v1';
const SAVED_QUOTES_SETTING_KEY = 'admin_saved_quotes_v1';
const MAX_SAVED_QUOTES = 500;
const LEGACY_GEMINI_SETTING_KEY = 'gemini_api_key';
// Prefix of the previously exposed & suspended Google key — never reuse or migrate it
const COMPROMISED_GOOGLE_KEY_PREFIX = 'AIzaSyDtEp1y';

let _cachedDropboxAccessToken = null;
let _cachedDropboxTokenExpiry = 0;
let _legacyScrubDone = false;

function isSafePublicUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getSupabaseConfig() {
  const supabaseUrl = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    DEFAULT_SUPABASE_ANON_KEY;
  return { supabaseUrl, serviceKey, anonKey };
}

function deriveVaultCipherKey() {
  const rawSecret =
    process.env.ADMIN_VAULT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.STRIPE_SECRET_KEY ||
    '';
  if (!rawSecret) return null;
  return crypto.createHash('sha256').update(`yrsf-admin-vault-v1:${rawSecret}`).digest();
}

function encryptVaultObject(plainObj, cipherKey) {
  if (!cipherKey) throw new Error('Server encryption secret is not configured.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cipherKey, iv);
  const json = JSON.stringify(plainObj || {});
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64')
  };
}

function decryptVaultObject(envelope, cipherKey) {
  if (!envelope || typeof envelope !== 'object' || !cipherKey) return {};
  if (envelope.v !== 1 || !envelope.iv || !envelope.tag || !envelope.ciphertext) return {};
  try {
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', cipherKey, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function maskSecret(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

function isCompromisedGoogleKey(val) {
  const s = String(val || '').trim();
  return Boolean(s && s.startsWith(COMPROMISED_GOOGLE_KEY_PREFIX));
}

function extractLegacyKeyString(rawVal) {
  if (!rawVal) return '';
  if (typeof rawVal === 'object') {
    const candidate = rawVal.key || rawVal.value || '';
    return typeof candidate === 'string' ? candidate.trim() : '';
  }
  if (typeof rawVal === 'string') {
    let s = rawVal.trim();
    if (s.startsWith('{')) {
      try {
        const parsed = JSON.parse(s);
        s = String(parsed.key || parsed.value || s).trim();
      } catch {}
    }
    if (s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).trim();
    return s;
  }
  return '';
}

async function verifyAdminAuth(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Unauthorized: admin session token required.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: empty session token.' };
  }

  const { supabaseUrl, serviceKey, anonKey } = getSupabaseConfig();
  const apiKeyToUse = serviceKey || anonKey;

  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: apiKeyToUse
    }
  });

  if (!userRes.ok) {
    return { ok: false, status: 401, error: 'Unauthorized: invalid or expired admin session.' };
  }

  const user = await userRes.json();
  if (!user || !user.id) {
    return { ok: false, status: 401, error: 'Unauthorized: user record missing.' };
  }

  const emailLower = String(user.email || '').trim().toLowerCase();
  if (
    SUPER_ADMIN_EMAILS.includes(emailLower) ||
    user.role === 'admin' ||
    user.user_metadata?.role === 'admin' ||
    user.app_metadata?.role === 'admin'
  ) {
    return { ok: true, user, token };
  }

  // Allow authenticated staff members registered in staff_users
  const queryHeaders = serviceKey
    ? { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    : { apikey: anonKey, Authorization: `Bearer ${token}` };

  const staffRes = await fetch(
    `${supabaseUrl}/rest/v1/staff_users?id=eq.${encodeURIComponent(user.id)}&select=id,role`,
    { headers: queryHeaders }
  );

  if (staffRes.ok) {
    const rows = await staffRes.json();
    if (Array.isArray(rows) && rows.length > 0) {
      return { ok: true, user, token };
    }
  }

  return { ok: false, status: 403, error: 'Forbidden: staff or admin account required.' };
}

async function fetchSiteSettingRow(key, authToken) {
  const { supabaseUrl, serviceKey, anonKey } = getSupabaseConfig();
  const headers = serviceKey
    ? { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    : { apikey: anonKey, Authorization: `Bearer ${authToken || anonKey}` };

  const res = await fetch(
    `${supabaseUrl}/rest/v1/site_settings?key=eq.${encodeURIComponent(key)}&select=key,value`,
    { headers }
  );
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

async function upsertSiteSettingRow(key, valueObj, authToken) {
  const { supabaseUrl, serviceKey, anonKey } = getSupabaseConfig();
  const bearer = serviceKey || authToken;
  const apiKey = serviceKey || anonKey;
  if (!bearer) throw new Error('Missing credentials to update site_settings.');

  const res = await fetch(`${supabaseUrl}/rest/v1/site_settings?on_conflict=key`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify({
      key,
      value: valueObj,
      updated_at: new Date().toISOString()
    })
  });

  if (!res.ok) {
    throw new Error(`Failed saving encrypted settings (${res.status}).`);
  }
}

async function deleteSiteSettingRow(key, authToken) {
  const { supabaseUrl, serviceKey, anonKey } = getSupabaseConfig();
  const bearer = serviceKey || authToken;
  const apiKey = serviceKey || anonKey;
  if (!bearer) return;

  await fetch(`${supabaseUrl}/rest/v1/site_settings?key=eq.${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearer}`
    }
  }).catch(() => {});
}

async function loadAndScrubSecrets(authToken) {
  const cipherKey = deriveVaultCipherKey();
  let vaultSecrets = {};

  if (cipherKey) {
    const vaultRow = await fetchSiteSettingRow(VAULT_SETTING_KEY, authToken);
    if (vaultRow && vaultRow.value) {
      vaultSecrets = decryptVaultObject(vaultRow.value, cipherKey);
    }
  }

  // Scrub any legacy plaintext site_settings.gemini_api_key row so anonymous PostgREST queries can never read it
  if (!_legacyScrubDone) {
    const legacyRow = await fetchSiteSettingRow(LEGACY_GEMINI_SETTING_KEY, authToken);
    if (legacyRow) {
      const legacyKey = extractLegacyKeyString(legacyRow.value);
      if (
        cipherKey &&
        legacyKey &&
        legacyKey !== 'YOUR_GEMINI_API_KEY' &&
        !isCompromisedGoogleKey(legacyKey) &&
        !vaultSecrets.geminiApiKey
      ) {
        vaultSecrets.geminiApiKey = legacyKey;
        const encrypted = encryptVaultObject(vaultSecrets, cipherKey);
        await upsertSiteSettingRow(VAULT_SETTING_KEY, encrypted, authToken).catch(() => {});
      }
      await deleteSiteSettingRow(LEGACY_GEMINI_SETTING_KEY, authToken);
    }
    _legacyScrubDone = true;
  }

  const envGemini = String(process.env.GEMINI_API_KEY || '').trim();
  const envDrive = String(process.env.GOOGLE_DRIVE_API_KEY || '').trim();
  const envDbxKey = String(process.env.DROPBOX_APP_KEY || '').trim();
  const envDbxSecret = String(process.env.DROPBOX_APP_SECRET || '').trim();
  const envDbxRefresh = String(process.env.DROPBOX_REFRESH_TOKEN || '').trim();

  const rawGemini = envGemini || String(vaultSecrets.geminiApiKey || '').trim();
  const geminiApiKey = isCompromisedGoogleKey(rawGemini) ? '' : rawGemini;
  const geminiSource = envGemini && !isCompromisedGoogleKey(envGemini)
    ? 'vercel_env'
    : (geminiApiKey ? 'encrypted_vault' : 'none');

  const rawDrive = envDrive || String(vaultSecrets.googleDriveApiKey || '').trim();
  const googleDriveApiKey = isCompromisedGoogleKey(rawDrive) ? '' : rawDrive;
  const driveSource = envDrive && !isCompromisedGoogleKey(envDrive)
    ? 'vercel_env'
    : (googleDriveApiKey ? 'encrypted_vault' : 'none');

  const dropboxAppKey = envDbxKey || String(vaultSecrets.dropboxAppKey || '').trim();
  const dropboxAppSecret = envDbxSecret || String(vaultSecrets.dropboxAppSecret || '').trim();
  const dropboxRefreshToken = envDbxRefresh || String(vaultSecrets.dropboxRefreshToken || '').trim();
  const hasDropbox = Boolean(dropboxAppKey && dropboxAppSecret && dropboxRefreshToken);
  const dropboxSource = (envDbxKey && envDbxSecret && envDbxRefresh)
    ? 'vercel_env'
    : (hasDropbox ? 'encrypted_vault' : 'none');

  return {
    vaultSecrets,
    geminiApiKey,
    geminiSource,
    googleDriveApiKey,
    driveSource,
    dropboxAppKey,
    dropboxAppSecret,
    dropboxRefreshToken,
    hasDropbox,
    dropboxSource
  };
}

function buildMaskedStatus(resolved) {
  return {
    ok: true,
    encryptionReady: Boolean(deriveVaultCipherKey()),
    gemini: {
      configured: Boolean(resolved.geminiApiKey),
      source: resolved.geminiSource,
      masked: maskSecret(resolved.geminiApiKey)
    },
    googleDrive: {
      configured: Boolean(resolved.googleDriveApiKey || resolved.geminiApiKey),
      source: resolved.googleDriveApiKey ? resolved.driveSource : (resolved.geminiApiKey ? `${resolved.geminiSource}_shared` : 'public_embed_fallback'),
      masked: maskSecret(resolved.googleDriveApiKey)
    },
    dropbox: {
      configured: resolved.hasDropbox,
      source: resolved.dropboxSource,
      masked: resolved.hasDropbox ? maskSecret(resolved.dropboxAppKey) : ''
    }
  };
}

async function readSavedQuotesVault(authToken) {
  const cipherKey = deriveVaultCipherKey();
  const row = await fetchSiteSettingRow(SAVED_QUOTES_SETTING_KEY, authToken);
  if (!row || !row.value) return [];

  if (cipherKey && row.value.v === 1 && row.value.ciphertext) {
    const dec = decryptVaultObject(row.value, cipherKey);
    return Array.isArray(dec.quotes) ? dec.quotes : [];
  }
  if (Array.isArray(row.value.quotes)) {
    return row.value.quotes;
  }
  return [];
}

async function writeSavedQuotesVault(quotesList, authToken) {
  const cipherKey = deriveVaultCipherKey();
  const normalized = (Array.isArray(quotesList) ? quotesList : [])
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, MAX_SAVED_QUOTES);

  const payloadToStore = cipherKey
    ? encryptVaultObject({ quotes: normalized }, cipherKey)
    : { quotes: normalized };

  await upsertSiteSettingRow(SAVED_QUOTES_SETTING_KEY, payloadToStore, authToken);
  return normalized;
}

function sanitizeSavedQuoteInput(raw, existingQuotes = []) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid quote payload.');
  }
  const nowIso = new Date().toISOString();
  const id = String(raw.id || '').trim() || `qt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existing = existingQuotes.find(q => q && String(q.id) === id);

  let quoteNumber = existing?.quoteNumber || String(raw.quoteNumber || '').trim();
  if (!quoteNumber) {
    let maxSeq = 1000;
    for (const q of existingQuotes) {
      const m = String(q?.quoteNumber || '').match(/^Q-(\d+)$/);
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    }
    quoteNumber = `Q-${maxSeq + 1}`;
  }

  const allowedStatuses = new Set(['sent', 'draft', 'booked', 'expired']);
  const status = allowedStatuses.has(String(raw.status || '').toLowerCase())
    ? String(raw.status).toLowerCase()
    : (existing?.status || 'sent');

  const boats = (Array.isArray(raw.boats) ? raw.boats : [])
    .filter(b => b && (b.boatId || b.boat?.id || b.boatName))
    .slice(0, 12)
    .map(b => ({
      boatId: String(b.boatId || b.boat?.id || ''),
      note: String(b.note || '').slice(0, 400),
      boat: {
        id: String(b.boat?.id || b.boatId || ''),
        name: String(b.boat?.name || b.boatName || 'Yacht').slice(0, 160),
        length_ft: b.boat?.length_ft ?? null,
        capacity: b.boat?.capacity ?? null,
        cabins: b.boat?.cabins ?? null,
        location: String(b.boat?.location || '').slice(0, 220),
        captain_hourly_rate: Number(b.boat?.captain_hourly_rate) || 0,
        primary_image_url: String(b.boat?.primary_image_url || '').slice(0, 600),
        boat_amenities: Array.isArray(b.boat?.boat_amenities)
          ? b.boat.boat_amenities.slice(0, 8).map(a => ({ name: String(a?.name || '').slice(0, 80) }))
          : []
      },
      durations: (Array.isArray(b.durations) ? b.durations : []).slice(0, 10).map(d => ({
        durationHours: Number(d.durationHours) || 4,
        label: String(d.label || '').slice(0, 40),
        vesselPrice: Number(d.vesselPrice) || 0,
        captainRate: Number(d.captainRate) || 0,
        captainFee: Number(d.captainFee) || 0,
        charterSubtotal: Number(d.charterSubtotal) || 0,
        taxAmount: Number(d.taxAmount) || 0,
        totalWithTax: Number(d.totalWithTax) || 0,
        effectiveClientTotal: Number(d.effectiveClientTotal) || 0,
        depositAmount: Number(d.depositAmount) || 0,
        weekdaySubtotal: Number(d.weekdaySubtotal) || 0,
        weekdayTotalWithTax: Number(d.weekdayTotalWithTax) || 0,
        weekdayEffectiveTotal: Number(d.weekdayEffectiveTotal) || 0,
        weekdayDeposit: Number(d.weekdayDeposit) || 0,
        weekendSubtotal: Number(d.weekendSubtotal) || 0,
        weekendTotalWithTax: Number(d.weekendTotalWithTax) || 0,
        weekendEffectiveTotal: Number(d.weekendEffectiveTotal) || 0,
        weekendDeposit: Number(d.weekendDeposit) || 0,
        isPopular: Boolean(d.isPopular),
        enabled: d.enabled !== false,
        manualOverride: Boolean(d.manualOverride)
      }))
    }));

  if (boats.length === 0) {
    throw new Error('Select at least 1 yacht before saving a quote.');
  }

  return {
    id,
    quoteNumber,
    status,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    customerName: String(raw.customerName || '').trim().slice(0, 140),
    customerPhone: String(raw.customerPhone || '').trim().slice(0, 60),
    customerEmail: String(raw.customerEmail || '').trim().slice(0, 140),
    charterDate: String(raw.charterDate || '').trim().slice(0, 20),
    startTime: String(raw.startTime || '').trim().slice(0, 40),
    guestCount: String(raw.guestCount || '').trim().slice(0, 10),
    rateTier: String(raw.rateTier || 'auto').trim().slice(0, 20),
    customNote: String(raw.customNote || '').trim().slice(0, 600),
    includeTax: raw.includeTax !== false,
    showDeposit: raw.showDeposit !== false,
    showPhotos: raw.showPhotos !== false,
    boats
  };
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return {};
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Parses public "Anyone with the link" Google Drive embedded folder view HTML
 * (https://drive.google.com/embeddedfolderview?id=<FOLDER_ID>#grid) without needing any Google API key.
 */
function parseGoogleDriveEmbeddedHtml(html) {
  const text = String(html || '');
  const files = [];
  const seen = new Set();

  // Match flip-entry blocks inside embeddedfolderview
  const entryRegex = /id="entry-([a-zA-Z0-9_-]{15,})"[\s\S]*?<div class="flip-entry-title">([\s\S]*?)<\/div>/gi;
  let match;
  while ((match = entryRegex.exec(text)) !== null) {
    const id = match[1];
    const title = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, '').trim());
    if (!id || seen.has(id)) continue;
    // Exclude non-image documents if extension is present
    if (/\.(pdf|docx?|xlsx?|csv|txt|zip|rar|mp3|wav)$/i.test(title)) continue;
    seen.add(id);
    files.push({
      id,
      name: title || `Drive Photo ${files.length + 1}`,
      mimeType: 'image/jpeg',
      url: `https://lh3.googleusercontent.com/d/${id}=w1600`
    });
  }

  // Secondary fallback: direct /file/d/<ID>/ links in Drive folder HTML
  if (files.length === 0) {
    const linkRegex = /\/file\/d\/([a-zA-Z0-9_-]{18,})/g;
    while ((match = linkRegex.exec(text)) !== null) {
      const id = match[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      files.push({
        id,
        name: `Drive Photo ${files.length + 1}`,
        mimeType: 'image/jpeg',
        url: `https://lh3.googleusercontent.com/d/${id}=w1600`
      });
    }
  }

  return files;
}

async function listGoogleDriveFolderImages(folderId, driveApiKey) {
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(String(folderId || ''))) {
    throw new Error('Invalid Google Drive folder ID.');
  }

  // 1. Try official Drive v3 API if an uncompromised API key is configured
  if (driveApiKey && !isCompromisedGoogleKey(driveApiKey)) {
    try {
      const apiUrl =
        `https://www.googleapis.com/drive/v3/files?q='${encodeURIComponent(folderId)}'+in+parents+and+trashed=false` +
        `&fields=files(id,name,mimeType)&pageSize=200&key=${encodeURIComponent(driveApiKey)}`;
      const apiRes = await fetch(apiUrl);
      if (apiRes.ok) {
        const data = await apiRes.json();
        const imageFiles = (data.files || [])
          .filter(f => f && f.id && String(f.mimeType || '').startsWith('image/'))
          .map(f => ({
            id: f.id,
            name: f.name || 'Yacht Photo',
            mimeType: f.mimeType || 'image/jpeg',
            url: `https://lh3.googleusercontent.com/d/${f.id}=w1600`
          }));
        if (imageFiles.length > 0) {
          return { ok: true, source: 'drive_api', files: imageFiles };
        }
      }
    } catch {
      // Fall through to zero-API-key public folder parser
    }
  }

  // 2. Zero-API-Key fallback for public "Anyone with the link" folders
  const embedUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#grid`;
  const embedRes = await fetch(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml'
    }
  });

  if (!embedRes.ok) {
    throw new Error(
      `Could not open Google Drive folder (${embedRes.status}). Make sure the folder sharing is set to "Anyone with the link".`
    );
  }

  const html = await embedRes.text();
  const files = parseGoogleDriveEmbeddedHtml(html);
  if (files.length === 0) {
    throw new Error('No image files found in that Google Drive folder (ensure sharing is set to "Anyone with the link").');
  }

  return { ok: true, source: 'public_embed', files };
}

async function getServerDropboxAccessToken(resolved) {
  if (_cachedDropboxAccessToken && Date.now() < _cachedDropboxTokenExpiry) {
    return _cachedDropboxAccessToken;
  }
  if (!resolved.hasDropbox) {
    throw new Error(
      'Dropbox API credentials are not configured on the server yet. Add DROPBOX_APP_KEY, DROPBOX_APP_SECRET, and DROPBOX_REFRESH_TOKEN in Admin Settings → AI & Cloud Media Keys (or Vercel Environment Variables).'
    );
  }

  const basic = Buffer.from(`${resolved.dropboxAppKey}:${resolved.dropboxAppSecret}`).toString('base64');
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(resolved.dropboxRefreshToken)}`
  });

  if (!res.ok) {
    throw new Error(`Dropbox server OAuth token refresh failed (${res.status}).`);
  }

  const data = await res.json();
  _cachedDropboxAccessToken = data.access_token;
  _cachedDropboxTokenExpiry = Date.now() + Math.max(60, (Number(data.expires_in) || 14400) - 300) * 1000;
  return _cachedDropboxAccessToken;
}

async function handleAdminAiCloudAction(req, res, action) {
  const auth = await verifyAdminAuth(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const body = parseBody(req);

  if (action === 'secrets_status') {
    const resolved = await loadAndScrubSecrets(auth.token);
    return res.status(200).json(buildMaskedStatus(resolved));
  }

  if (action === 'save_secrets') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const cipherKey = deriveVaultCipherKey();
    if (!cipherKey) {
      return res.status(500).json({ error: 'Server encryption secret (SUPABASE_SERVICE_ROLE_KEY) is missing.' });
    }

    const resolved = await loadAndScrubSecrets(auth.token);
    const nextVault = { ...(resolved.vaultSecrets || {}) };

    const applyField = (fieldName, rawInput, checkGoogleKey = false) => {
      if (rawInput === undefined || rawInput === null) return;
      const trimmed = String(rawInput).trim();
      if (!trimmed) return; // Empty input keeps existing stored secret
      if (trimmed === '__CLEAR__') {
        delete nextVault[fieldName];
        return;
      }
      if (checkGoogleKey && isCompromisedGoogleKey(trimmed)) {
        throw new Error('That Google API key was previously exposed and suspended. Please create and paste a brand-new API key.');
      }
      nextVault[fieldName] = trimmed;
    };

    try {
      applyField('geminiApiKey', body.geminiApiKey, true);
      applyField('googleDriveApiKey', body.googleDriveApiKey, true);
      applyField('dropboxAppKey', body.dropboxAppKey, false);
      applyField('dropboxAppSecret', body.dropboxAppSecret, false);
      applyField('dropboxRefreshToken', body.dropboxRefreshToken, false);
    } catch (validationErr) {
      return res.status(400).json({ error: validationErr.message });
    }

    const encrypted = encryptVaultObject(nextVault, cipherKey);
    await upsertSiteSettingRow(VAULT_SETTING_KEY, encrypted, auth.token);
    await deleteSiteSettingRow(LEGACY_GEMINI_SETTING_KEY, auth.token);
    _cachedDropboxAccessToken = null;
    _cachedDropboxTokenExpiry = 0;

    const refreshed = await loadAndScrubSecrets(auth.token);
    return res.status(200).json(buildMaskedStatus(refreshed));
  }

  if (action === 'gemini_generate') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const resolved = await loadAndScrubSecrets(auth.token);
    if (!resolved.geminiApiKey) {
      return res.status(200).json({
        ok: false,
        configured: false,
        error: 'Gemini API key is not configured yet. Add a new key in General Settings → AI & Cloud Media Keys.'
      });
    }

    const rawParts = Array.isArray(body.parts) && body.parts.length > 0
      ? body.parts
      : [{ text: String(body.prompt || '').trim() }];

    if (!rawParts[0] || (!rawParts[0].text && !rawParts[0].inlineData)) {
      return res.status(400).json({ ok: false, error: 'Missing prompt or parts payload.' });
    }

    const requestedModels = Array.isArray(body.models)
      ? body.models.filter(m => typeof m === 'string' && /^gemini-[a-z0-9.-]+$/i.test(m))
      : [];
    const modelsToTry = requestedModels.length > 0
      ? requestedModels
      : ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];

    const generationConfig = {};
    if (typeof body.temperature === 'number') {
      generationConfig.temperature = body.temperature;
    }
    if (body.responseMimeType && typeof body.responseMimeType === 'string') {
      generationConfig.responseMimeType = body.responseMimeType;
    }

    let lastError = 'Gemini AI request failed.';
    for (const model of modelsToTry) {
      try {
        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': resolved.geminiApiKey
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: rawParts }],
              ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {})
            })
          }
        );

        if (geminiRes.ok) {
          const data = await geminiRes.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (text) {
            return res.status(200).json({ ok: true, configured: true, model, text });
          }
        } else {
          const errText = await geminiRes.text();
          try {
            const errJson = JSON.parse(errText);
            lastError = errJson?.error?.message || lastError;
          } catch {
            if (errText) lastError = errText.slice(0, 240);
          }
        }
      } catch (err) {
        lastError = err.message || lastError;
      }
    }

    return res.status(200).json({ ok: false, configured: true, error: lastError });
  }

  if (action === 'drive_folder') {
    const folderId = String(req.query?.folderId || body.folderId || '').trim();
    const resolved = await loadAndScrubSecrets(auth.token);
    const driveKey = resolved.googleDriveApiKey || resolved.geminiApiKey || '';
    const result = await listGoogleDriveFolderImages(folderId, driveKey);
    return res.status(200).json(result);
  }

  if (action === 'drive_download') {
    const fileId = String(req.query?.fileId || body.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      return res.status(400).json({ error: 'Invalid Google Drive fileId.' });
    }
    const resolved = await loadAndScrubSecrets(auth.token);
    const driveKey = resolved.googleDriveApiKey || resolved.geminiApiKey || '';

    const candidateUrls = [];
    if (driveKey && !isCompromisedGoogleKey(driveKey)) {
      candidateUrls.push(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(driveKey)}`);
    }
    candidateUrls.push(`https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=w2000`);
    candidateUrls.push(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`);

    for (const dlUrl of candidateUrls) {
      try {
        const dlRes = await fetch(dlUrl);
        if (dlRes.ok) {
          const ct = dlRes.headers.get('content-type') || 'image/jpeg';
          if (ct.includes('text/html')) continue;
          const buf = Buffer.from(await dlRes.arrayBuffer());
          res.setHeader('Content-Type', ct);
          res.setHeader('Content-Length', buf.length);
          return res.status(200).send(buf);
        }
      } catch {}
    }

    return res.status(404).json({ error: 'Could not download Google Drive image file.' });
  }

  if (action === 'dropbox_list') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const sharedUrl = String(body.url || '').trim();
    if (!sharedUrl || !isSafePublicUrl(sharedUrl)) {
      return res.status(400).json({ error: 'Valid Dropbox shared folder URL is required.' });
    }

    const resolved = await loadAndScrubSecrets(auth.token);
    let token = await getServerDropboxAccessToken(resolved);

    let listRes = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ path: '', shared_link: { url: sharedUrl } })
    });

    if (!listRes.ok && listRes.status === 401) {
      _cachedDropboxAccessToken = null;
      token = await getServerDropboxAccessToken(resolved);
      listRes = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ path: '', shared_link: { url: sharedUrl } })
      });
    }

    if (!listRes.ok) {
      const errText = await listRes.text();
      return res.status(listRes.status).json({ error: `Dropbox folder listing failed: ${errText.slice(0, 240)}` });
    }

    let data = await listRes.json();
    let entries = [...(data.entries || [])];
    while (data.has_more && data.cursor) {
      const contRes = await fetch('https://api.dropboxapi.com/2/files/list_folder/continue', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ cursor: data.cursor })
      });
      if (!contRes.ok) break;
      data = await contRes.json();
      entries = entries.concat(data.entries || []);
    }

    const files = entries
      .filter(f => f && f['.tag'] === 'file' && /\.(jpg|jpeg|png|gif|webp|heic|mov|mp4)$/i.test(f.name || ''))
      .map(f => ({ id: f.id || f.name, name: f.name }));

    return res.status(200).json({ ok: true, files });
  }

  if (action === 'dropbox_download') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const sharedUrl = String(body.url || '').trim();
    const fileName = String(body.fileName || '').trim().replace(/^\/+/, '');
    if (!sharedUrl || !isSafePublicUrl(sharedUrl) || !fileName) {
      return res.status(400).json({ error: 'Valid Dropbox shared URL and fileName are required.' });
    }

    const resolved = await loadAndScrubSecrets(auth.token);
    let token = await getServerDropboxAccessToken(resolved);

    let dlRes = await fetch('https://content.dropboxapi.com/2/sharing/get_shared_link_file', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': JSON.stringify({ url: sharedUrl, path: `/${fileName}` })
      }
    });

    if (!dlRes.ok && dlRes.status === 401) {
      _cachedDropboxAccessToken = null;
      token = await getServerDropboxAccessToken(resolved);
      dlRes = await fetch('https://content.dropboxapi.com/2/sharing/get_shared_link_file', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Dropbox-API-Arg': JSON.stringify({ url: sharedUrl, path: `/${fileName}` })
        }
      });
    }

    if (!dlRes.ok) {
      const errText = await dlRes.text();
      return res.status(dlRes.status).json({ error: `Dropbox file download failed: ${errText.slice(0, 200)}` });
    }

    const ct = dlRes.headers.get('content-type') || 'application/octet-stream';
    const buf = Buffer.from(await dlRes.arrayBuffer());
    res.setHeader('Content-Type', ct);
    res.setHeader('Content-Length', buf.length);
    return res.status(200).send(buf);
  }

  if (action === 'image_data_url') {
    const rawImageUrl = String(req.query?.imageUrl || body.imageUrl || '').trim();
    if (!rawImageUrl || !isSafePublicUrl(rawImageUrl)) {
      return res.status(400).json({ ok: false, error: 'Invalid public image URL.' });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const imgRes = await fetch(rawImageUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; YRSFQuoteGenerator/1.0)',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
        }
      });
      clearTimeout(timer);
      if (!imgRes.ok) {
        return res.status(200).json({ ok: false, error: `Image fetch returned ${imgRes.status}` });
      }
      const ct = (imgRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!ct.startsWith('image/')) {
        return res.status(200).json({ ok: false, error: 'URL did not return an image.' });
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length > 6 * 1024 * 1024) {
        return res.status(200).json({ ok: false, error: 'Image exceeds 6MB inline limit.' });
      }
      const dataUrl = `data:${ct};base64,${buf.toString('base64')}`;
      return res.status(200).json({ ok: true, dataUrl });
    } catch (err) {
      clearTimeout(timer);
      return res.status(200).json({ ok: false, error: err.message || 'Image fetch failed.' });
    }
  }

  if (action === 'list_saved_quotes') {
    const quotes = await readSavedQuotesVault(auth.token);
    return res.status(200).json({ ok: true, quotes });
  }

  if (action === 'save_quote') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const existingQuotes = await readSavedQuotesVault(auth.token);
    let record;
    try {
      record = sanitizeSavedQuoteInput(body.quote, existingQuotes);
    } catch (validationErr) {
      return res.status(400).json({ ok: false, error: validationErr.message });
    }
    const filtered = existingQuotes.filter(q => q && String(q.id) !== record.id);
    const updatedList = await writeSavedQuotesVault([record, ...filtered], auth.token);
    return res.status(200).json({ ok: true, quote: record, quotes: updatedList });
  }

  if (action === 'update_quote_status') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const targetId = String(body.id || '').trim();
    const nextStatus = String(body.status || '').trim().toLowerCase();
    const allowedStatuses = new Set(['sent', 'draft', 'booked', 'expired']);
    if (!targetId || !allowedStatuses.has(nextStatus)) {
      return res.status(400).json({ ok: false, error: 'Valid quote id and status are required.' });
    }
    const existingQuotes = await readSavedQuotesVault(auth.token);
    const nowIso = new Date().toISOString();
    const nextList = existingQuotes.map(q =>
      q && String(q.id) === targetId ? { ...q, status: nextStatus, updatedAt: nowIso } : q
    );
    const saved = await writeSavedQuotesVault(nextList, auth.token);
    return res.status(200).json({ ok: true, quotes: saved });
  }

  if (action === 'delete_saved_quote') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const targetId = String(body.id || '').trim();
    if (!targetId) {
      return res.status(400).json({ ok: false, error: 'Quote id is required.' });
    }
    const existingQuotes = await readSavedQuotesVault(auth.token);
    const nextList = existingQuotes.filter(q => q && String(q.id) !== targetId);
    const saved = await writeSavedQuotesVault(nextList, auth.token);
    return res.status(200).json({ ok: true, quotes: saved });
  }

  if (action === 'send_quo_sms') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const {
      sendQuoSmsServer,
      buildConfirmationPdfUrl,
      normalizeE164Phone
    } = require('./booking-notifications.js');

    const toPhone = String(body.toPhone || '').trim();
    const content = String(body.content || '').trim();
    const bookingId = String(body.bookingId || '').trim();
    const attachPdf = Boolean(body.attachPdf);
    const customPdfUrl = String(body.pdfUrl || '').trim();

    if (!normalizeE164Phone(toPhone)) {
      return res.status(400).json({ ok: false, error: 'A valid recipient phone number is required.' });
    }
    if (!content && !attachPdf) {
      return res.status(400).json({ ok: false, error: 'Message content cannot be empty.' });
    }

    const [keyRow, phoneRow] = await Promise.all([
      fetchSiteSettingRow('quo_api_key', auth.token),
      fetchSiteSettingRow('quo_phone', auth.token)
    ]);
    const quoApiKey = String(process.env.QUO_API_KEY || extractLegacyKeyString(keyRow?.value) || '').trim();
    const quoFromPhone = String(process.env.QUO_PHONE || extractLegacyKeyString(phoneRow?.value) || '').trim();

    if (!quoApiKey || !quoFromPhone) {
      return res.status(400).json({
        ok: false,
        error: 'Quo API Key or From Phone missing! Please configure in Settings.'
      });
    }

    const resolvedPdfUrl = attachPdf
      ? (customPdfUrl && isSafePublicUrl(customPdfUrl)
          ? customPdfUrl
          : (bookingId ? buildConfirmationPdfUrl(bookingId) : ''))
      : '';

    const result = await sendQuoSmsServer({
      apiKey: quoApiKey,
      fromPhone: quoFromPhone,
      toPhone,
      content,
      pdfUrl: resolvedPdfUrl
    });

    if (!result.sent) {
      const detailMsg = result.detail || result.reason || 'Failed to send Quo SMS.';
      return res.status(502).json({
        ok: false,
        error: detailMsg
      });
    }

    return res.status(200).json({
      ok: true,
      ...result
    });
  }

  return res.status(400).json({ error: `Unsupported action: ${action}` });
}

module.exports = {
  handleAdminAiCloudAction,
  verifyAdminAuth,
  isSafePublicUrl,
  encryptVaultObject,
  decryptVaultObject,
  parseGoogleDriveEmbeddedHtml,
  maskSecret,
  isCompromisedGoogleKey,
  sanitizeSavedQuoteInput
};
