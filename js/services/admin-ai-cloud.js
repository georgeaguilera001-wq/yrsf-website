/**
 * YRSF — Admin AI & Cloud Media Client Service
 * Routes all Gemini AI generation, Google Drive folder imports, Dropbox folder transfers,
 * and encrypted credential management through the Admin-JWT-protected `/api/scrape-images`
 * server proxy so zero third-party API keys or refresh tokens ever exist in client code.
 */

import { supabase as defaultSupabase } from '../config/supabase.js';

async function buildAdminHeaders(supabaseClient, includeJson = true) {
  const sb = supabaseClient || defaultSupabase;
  const headers = includeJson ? { 'Content-Type': 'application/json' } : {};
  try {
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {}
  return headers;
}

export async function getAdminSecretsStatus({ supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, false);
  const res = await fetch('/api/scrape-images?action=secrets_status', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to load AI/Cloud key status (${res.status}).`);
  }
  return data;
}

export async function saveAdminSecrets(payload = {}, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=save_secrets', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'save_secrets', ...payload })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to save encrypted keys (${res.status}).`);
  }
  return data;
}

export async function callAdminGemini({
  supabase,
  prompt = '',
  parts = null,
  temperature,
  responseMimeType,
  models
} = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=gemini_generate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'gemini_generate',
      prompt,
      parts,
      temperature,
      responseMimeType,
      models
    })
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response.' }));
  if (!res.ok) {
    return {
      ok: false,
      configured: false,
      error: data.error || `Gemini proxy error (${res.status}).`
    };
  }
  return data;
}

export async function listAdminDriveFolder(folderId, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, false);
  const res = await fetch(
    `/api/scrape-images?action=drive_folder&folderId=${encodeURIComponent(folderId)}`,
    { headers }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(
      data.error || 'Google Drive folder access failed (ensure folder sharing is "Anyone with the link").'
    );
  }
  return data.files || [];
}

export async function downloadAdminDriveFile(fileId, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, false);
  const res = await fetch(
    `/api/scrape-images?action=drive_download&fileId=${encodeURIComponent(fileId)}`,
    { headers }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Drive download error (${res.status}).`);
  }
  return await res.blob();
}

export async function listAdminDropboxFolder(sharedUrl, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=dropbox_list', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'dropbox_list', url: sharedUrl })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Dropbox folder read failed (${res.status}).`);
  }
  return data.files || [];
}

export async function downloadAdminDropboxFile(sharedUrl, fileName, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=dropbox_download', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'dropbox_download', url: sharedUrl, fileName })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Dropbox file download failed (${res.status}).`);
  }
  return await res.blob();
}

export async function fetchAdminImageDataUrl(imageUrl, { supabase } = {}) {
  if (!imageUrl || typeof imageUrl !== 'string') return '';
  if (imageUrl.startsWith('data:image/')) return imageUrl;
  try {
    const headers = await buildAdminHeaders(supabase, true);
    const res = await fetch('/api/scrape-images?action=image_data_url', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'image_data_url', imageUrl })
    });
    const data = await res.json().catch(() => ({}));
    return data && data.ok && data.dataUrl ? data.dataUrl : '';
  } catch {
    return '';
  }
}

export async function listAdminSavedQuotes({ supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, false);
  const res = await fetch('/api/scrape-images?action=list_saved_quotes', { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to load saved quotes (${res.status}).`);
  }
  return Array.isArray(data.quotes) ? data.quotes : [];
}

export async function saveAdminQuoteRecord(quotePayload, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=save_quote', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'save_quote', quote: quotePayload })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to save quote (${res.status}).`);
  }
  return data;
}

export async function updateAdminSavedQuoteStatus(id, status, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=update_quote_status', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'update_quote_status', id, status })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to update quote status (${res.status}).`);
  }
  return Array.isArray(data.quotes) ? data.quotes : [];
}

export async function deleteAdminSavedQuote(id, { supabase } = {}) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=delete_saved_quote', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'delete_saved_quote', id })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to delete saved quote (${res.status}).`);
  }
  return Array.isArray(data.quotes) ? data.quotes : [];
}

export async function sendAdminQuoSms(
  { toPhone, content, bookingId = '', attachPdf = false, pdfUrl = '' } = {},
  { supabase } = {}
) {
  const headers = await buildAdminHeaders(supabase, true);
  const res = await fetch('/api/scrape-images?action=send_quo_sms', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'send_quo_sms',
      toPhone,
      content,
      bookingId,
      attachPdf,
      pdfUrl
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to send Quo SMS (${res.status}).`);
  }
  return data;
}
