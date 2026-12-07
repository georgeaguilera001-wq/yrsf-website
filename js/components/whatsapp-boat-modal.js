/**
 * YRSF — AI WhatsApp Yacht Setup Agent Modal & Cloud Photo Importer
 * =================================================================
 * Provides:
 *  1. Embedded "Paste Owner WhatsApp Message" AI card inside "Add New Yacht"
 *  2. Standalone / full-modal multi-boat AI extraction, live broker-to-retail
 *     pricing review, automatic Google Drive / Dropbox / Gallery photo pulling,
 *     direct multi-photo WebP upload per yacht, and 1-click batch yacht creation.
 */

import { escapeHtml, formatPrice } from '../utils/dom.js';
import {
  extractBoatsFromWhatsApp,
  computeAgentPricingTiers,
  normalizeAmenities,
  pickAmenityIcon,
  buildBoatSpecs,
  ensureUniqueSlug,
  formatStandardBoatName
} from '../utils/whatsapp-boat-agent.js';
import { DEFAULT_CAPTAIN_HOURLY_RATE, DEFAULT_MARKUP_RATE } from '../utils/pricing.js';

// ─── Shared Client-Side WebP Image Optimizer ─────────────────────────────────

export async function compressBoatImageBlob(blob, origName = 'photo.jpg') {
  const mime = blob?.type || '';
  const isRaster = /^image\/(jpeg|jpg|png|webp)$/i.test(mime) || /\.(jpe?g|png|webp)$/i.test(origName);
  if (!isRaster || !blob || blob.size < 260 * 1024 || typeof document === 'undefined') {
    return { blob, ext: null, contentType: mime || 'image/jpeg' };
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      const maxDim = 1920;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve({ blob, ext: null, contentType: mime || 'image/jpeg' });
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((outBlob) => {
        if (outBlob && outBlob.size < blob.size) {
          resolve({ blob: outBlob, ext: '.webp', contentType: 'image/webp' });
        } else {
          resolve({ blob, ext: null, contentType: mime || 'image/jpeg' });
        }
      }, 'image/webp', 0.84);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve({ blob, ext: null, contentType: mime || 'image/jpeg' });
    };
    img.src = objUrl;
  });
}

// ─── Reusable Cloud Folder / Gallery Photo Puller ────────────────────────────

async function getDropboxAccessToken() {
  if (typeof window !== 'undefined' && window._cachedDropboxToken && Date.now() < window._dropboxTokenExpiry) {
    return window._cachedDropboxToken;
  }
  const APP_KEY = 'kmjfb3ppc5ehe08';
  const APP_SECRET = '79dyuepoujk7o3i';
  const REFRESH_TOKEN = 'oAZiFQJtSo4AAAAAAAAAAcyEQA0jHAYk2dZrIyIYictEe9_kHiLxe_OGnZCDkfV8';

  const authHeader = 'Basic ' + btoa(`${APP_KEY}:${APP_SECRET}`);
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: `grant_type=refresh_token&refresh_token=${REFRESH_TOKEN}`
  });
  if (!res.ok) {
    throw new Error('Dropbox token renewal failed: ' + await res.text());
  }
  const data = await res.json();
  if (typeof window !== 'undefined') {
    window._cachedDropboxToken = data.access_token;
    window._dropboxTokenExpiry = Date.now() + ((data.expires_in - 300) * 1000);
  }
  return data.access_token;
}

export async function pullPhotosFromCloudLink(rawLink, {
  supabase,
  getAdminAuthHeaders,
  onProgress = () => {}
} = {}) {
  let link = String(rawLink || '').trim();
  if (!link) return [];
  if (!link.startsWith('http://') && !link.startsWith('https://')) {
    link = 'https://' + link;
  }

  // 1. Direct image URL
  if (/\.(jpe?g|png|webp|avif)(\?.*)?$/i.test(link)) {
    return [{ url: link, alt_text: 'Yacht Photo' }];
  }

  // 2. Google Drive Folder or File URL
  if (link.includes('drive.google.com')) {
    const GOOGLE_KEY = 'AIzaSyDtEp1y-e-nV6HYM6S8H4qDU1ksb8DMFvM';
    const folderMatch = link.match(/folders\/([a-zA-Z0-9_-]+)/);
    if (folderMatch) {
      onProgress('Scanning Google Drive folder...');
      const folderId = folderMatch[1];
      const res = await fetch(`https://www.googleapis.com/drive/v3/files?q='${folderId}'+in+parents&fields=files(id,name,mimeType)&key=${GOOGLE_KEY}`);
      if (!res.ok) throw new Error('Google Drive folder access failed (make sure folder sharing is "Anyone with the link").');
      const data = await res.json();
      const driveFiles = (data.files || []).filter(f => f.mimeType && f.mimeType.startsWith('image/'));
      if (driveFiles.length === 0) {
        throw new Error('No image files found inside that Google Drive folder.');
      }
      return driveFiles.map(f => ({
        url: `https://lh3.googleusercontent.com/d/${f.id}=w1600`,
        alt_text: f.name || 'Yacht Photo'
      }));
    }

    const fileMatch = link.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || link.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (fileMatch) {
      return [{
        url: `https://lh3.googleusercontent.com/d/${fileMatch[1]}=w1600`,
        alt_text: 'Yacht Photo'
      }];
    }
    throw new Error('Could not find a folder or file ID in that Google Drive URL.');
  }

  // 3. Dropbox Shared Folder URL
  if (link.includes('dropbox.com')) {
    onProgress('Connecting to Dropbox...');
    let token = await getDropboxAccessToken();
    let res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ path: '', shared_link: { url: link } })
    });

    if (!res.ok && res.status === 401) {
      if (typeof window !== 'undefined') window._cachedDropboxToken = null;
      token = await getDropboxAccessToken();
      res = await fetch('https://api.dropboxapi.com/2/files/list_folder', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: '', shared_link: { url: link } })
      });
    }
    if (!res.ok) throw new Error('Dropbox folder read failed (' + res.status + ').');

    let data = await res.json();
    let entries = [...(data.entries || [])];
    while (data.has_more && data.cursor) {
      const contRes = await fetch('https://api.dropboxapi.com/2/files/list_folder/continue', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cursor: data.cursor })
      });
      if (!contRes.ok) break;
      data = await contRes.json();
      entries = entries.concat(data.entries || []);
    }

    const rawFiles = entries.filter(f => f['.tag'] === 'file' && /\.(jpg|jpeg|png|webp|gif|mp4|mov)$/i.test(f.name));
    if (rawFiles.length === 0) throw new Error('No photos found in that Dropbox folder.');

    const uploaded = [];
    const BATCH_SIZE = 4;
    for (let i = 0; i < rawFiles.length; i += BATCH_SIZE) {
      const batch = rawFiles.slice(i, i + BATCH_SIZE);
      onProgress(`Transferring Dropbox photos ${i + 1}–${Math.min(i + BATCH_SIZE, rawFiles.length)} of ${rawFiles.length}...`);
      await Promise.all(batch.map(async (f) => {
        try {
          const currentToken = await getDropboxAccessToken();
          const dlRes = await fetch('https://content.dropboxapi.com/2/sharing/get_shared_link_file', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${currentToken}`,
              'Dropbox-API-Arg': JSON.stringify({ url: link, path: '/' + f.name })
            }
          });
          if (!dlRes.ok) return;
          const rawBlob = await dlRes.blob();
          const optimized = await compressBoatImageBlob(rawBlob, f.name);
          let cleanName = f.name.replace(/[^a-zA-Z0-9.\-_]/g, '');
          if (optimized.ext) {
            cleanName = cleanName.replace(/\.[a-zA-Z0-9]+$/, '') + optimized.ext;
          }
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${cleanName}`;
          const filePath = `boats/${fileName}`;
          const contentType = optimized.ext ? optimized.contentType : (rawBlob.type || 'image/jpeg');

          const { error: uploadError } = await supabase.storage
            .from('images')
            .upload(filePath, optimized.blob, { cacheControl: '31536000', upsert: false, contentType });

          if (!uploadError) {
            const { data: { publicUrl } } = supabase.storage.from('images').getPublicUrl(filePath);
            uploaded.push({ url: publicUrl, alt_text: f.name });
          }
        } catch (err) {
          console.warn('[whatsapp-agent] Dropbox photo transfer error:', f.name, err);
        }
      }));
    }
    if (uploaded.length === 0) throw new Error('Could not transfer files from Dropbox link.');
    return uploaded;
  }

  // 4. Generic Web Gallery Scraper
  onProgress('Scanning gallery webpage for yacht photos...');
  const headers = typeof getAdminAuthHeaders === 'function' ? await getAdminAuthHeaders(false) : {};
  const scrapeRes = await fetch(`/api/scrape-images?url=${encodeURIComponent(link)}`, { headers });
  if (!scrapeRes.ok) throw new Error('Could not pull photos from that gallery link.');
  const scrapeData = await scrapeRes.json();
  const cleanUrls = Array.from(new Set(scrapeData.images || [])).filter(u => {
    if (!u || typeof u !== 'string') return false;
    const lower = u.toLowerCase();
    return !lower.includes('favicon') &&
           !lower.includes('apple-touch-icon') &&
           !lower.includes('tracking') &&
           !lower.includes('logo') &&
           !lower.includes('avatar') &&
           !lower.includes('mux.com');
  });
  if (cleanUrls.length === 0) throw new Error('No high-resolution yacht photos found on that webpage.');
  return cleanUrls.map(u => ({ url: u, alt_text: 'Yacht Photo' }));
}

// ─── Embedded Banner Rendered at Top of "Add New Yacht" Modal ────────────────

export function renderEmbeddedWhatsAppAgentBannerHtml() {
  return `
    <div id="embedded-wa-agent-card" class="mb-5 p-4 rounded-2xl bg-purple-50 border border-purple-200 shadow-2xs">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <span class="material-symbols-outlined text-[20px]">smart_toy</span>
          </div>
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="font-headline text-sm font-extrabold text-purple-950">AI Yacht Setup Agent</h3>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white text-purple-700 border border-purple-200">1 Boat or Multi-Boat List</span>
            </div>
            <p class="text-xs text-purple-800">Paste the owner's WhatsApp message (specs, what's included, dock address, Drive/Dropbox link &amp; broker price). The AI calculates your <b>&times; 1.30</b> retail &amp; <b>$75/hr</b> captain split and sets up every yacht automatically.</p>
          </div>
        </div>
      </div>

      <textarea
        id="embedded-wa-message-input"
        rows="4"
        placeholder="Paste owner WhatsApp message here (or press Ctrl+V to paste a pricing screenshot)...&#10;Example: 55 FT Azimut - 13 guests - Miami Beach Marina. Includes ice, water, floating mat, Bluetooth. Broker price: 4h $1,400 / 6h $1,800 / 8h $2,200. Photos: https://drive.google.com/..."
        class="admin-field w-full px-3.5 py-2.5 bg-white border border-purple-200 rounded-xl text-xs text-slate-800 leading-relaxed mb-2.5 focus:ring-purple-500 focus:border-purple-500"
      ></textarea>

      <div id="embedded-wa-screenshots-strip" class="hidden flex flex-wrap gap-2 mb-2.5"></div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2.5">
        <input type="text" id="embedded-wa-owner-name" placeholder="Owner / Broker Name (optional — auto-detected if in message)" class="admin-field px-3 py-1.5 bg-white border border-purple-200 rounded-lg text-xs text-slate-800"/>
        <input type="text" id="embedded-wa-owner-contact" placeholder="Owner WhatsApp / Phone (optional)" class="admin-field px-3 py-1.5 bg-white border border-purple-200 rounded-lg text-xs text-slate-800"/>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <input type="file" id="embedded-wa-screenshot-input" accept="image/*" multiple class="hidden"/>
          <button type="button" id="embedded-wa-attach-btn" class="px-3 py-1.5 bg-white hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer">
            <span class="material-symbols-outlined text-[15px]">add_photo_alternate</span> Attach Rate Screenshot
          </button>
          <span class="text-[11px] text-purple-700 font-medium">Supports English &amp; Spanish messages</span>
        </div>
        <button type="button" id="embedded-wa-run-btn" class="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer">
          <span class="material-symbols-outlined text-[16px]">auto_awesome</span> Run AI Boat Agent
        </button>
      </div>
    </div>
  `;
}

// ─── Full AI Yacht Setup Agent Workspace Modal ───────────────────────────────

export function openWhatsAppBoatAgentModal({
  supabase,
  openModal,
  closeModal,
  showToast,
  getAllBoats,
  createBoat,
  updateBoatImages,
  updateBoatPrices,
  updateBoatAmenities,
  updateBoatSpecs,
  resolveBoatCoords,
  saveBoatCoords,
  getAdminAuthHeaders,
  boatOwnersCache,
  saveBoatOwnerPartners,
  onFleetUpdated,
  openBoatEditor,
  onPopulateManualEditor = null,
  initialMessage = '',
  initialScreenshots = [],
  initialOwnerName = '',
  initialOwnerContact = '',
  autoAnalyzeOnOpen = false
}) {
  let attachedScreenshots = [...(initialScreenshots || [])]; // [{ mimeType, data, previewUrl }]
  let boatDrafts = [];
  let aiEngineSource = '';
  let isCreatingBatch = false;

  const modalHtml = `
    <div class="max-h-[80vh] overflow-y-auto pr-1" id="wa-agent-modal-root">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 mb-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <span class="material-symbols-outlined text-[22px]">smart_toy</span>
          </div>
          <div>
            <h2 class="font-headline text-xl font-extrabold text-slate-900">AI Yacht Setup Agent</h2>
            <p class="text-xs text-slate-600">Paste an owner's WhatsApp message (1 yacht or multiple yachts) &rarr; review extracted specs, <b>&times; 1.30</b> pricing &amp; photos &rarr; create all in 1 click.</p>
          </div>
        </div>
        <button type="button" id="wa-agent-switch-manual-btn" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer">
          <span class="material-symbols-outlined text-[15px]">edit_note</span> Manual Yacht Form
        </button>
      </div>

      <!-- STEP 1: Input Panel -->
      <div id="wa-agent-input-section" class="p-4 rounded-2xl bg-purple-50 border border-purple-200 mb-5">
        <div class="flex items-center justify-between mb-2">
          <label class="font-label text-xs font-extrabold text-purple-950 flex items-center gap-1.5">
            <span class="material-symbols-outlined text-[16px] text-purple-600">chat</span> Owner WhatsApp Message &amp; Broker Pricing
          </label>
          <button type="button" id="wa-agent-clear-input-btn" class="text-[11px] font-bold text-purple-700 hover:underline cursor-pointer">Clear</button>
        </div>

        <textarea
          id="wa-agent-textarea"
          rows="6"
          placeholder="Paste the entire WhatsApp message from the boat owner here (supports 1 boat or an entire fleet list, in English or Spanish)...&#10;&#10;• Yacht size, brand/name, guest capacity, cabins, year&#10;• Marina or dock address (e.g. Miami Beach Marina or 201 NW South River Dr)&#10;• What's included (ice, water, floating mat, Bluetooth, jet ski, fuel, etc.)&#10;• Owner's broker price (e.g. 4h $1200 / 6h $1600 / 8h $2000, weekday/weekend, or + captain fee)&#10;• Google Drive or Dropbox photo link (photos pull automatically!)"
          class="admin-field w-full px-3.5 py-3 bg-white border border-purple-200 rounded-xl text-xs text-slate-800 leading-relaxed mb-3 focus:ring-purple-500 focus:border-purple-500"
        >${escapeHtml(initialMessage)}</textarea>

        <div id="wa-agent-screenshots-preview" class="hidden flex flex-wrap gap-2 mb-3"></div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-3">
          <div>
            <label class="block text-[10px] font-bold text-purple-900 uppercase mb-1">Owner / Broker Name</label>
            <input type="text" id="wa-agent-owner-name" value="${escapeHtml(initialOwnerName)}" placeholder="Auto-detected or type name" class="admin-field w-full px-3 py-2 bg-white border border-purple-200 rounded-lg text-xs text-slate-800"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-purple-900 uppercase mb-1">Owner Phone / WhatsApp</label>
            <input type="text" id="wa-agent-owner-contact" value="${escapeHtml(initialOwnerContact)}" placeholder="e.g. +1 (305) 555-0199" class="admin-field w-full px-3 py-2 bg-white border border-purple-200 rounded-lg text-xs text-slate-800"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-purple-900 uppercase mb-1">Default Captain Split ($/hr)</label>
            <input type="number" id="wa-agent-default-capt-rate" value="${DEFAULT_CAPTAIN_HOURLY_RATE}" min="0" step="5" class="admin-field w-full px-3 py-2 bg-white border border-purple-200 rounded-lg text-xs font-bold text-slate-800"/>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <input type="file" id="wa-agent-screenshot-file" accept="image/*" multiple class="hidden"/>
            <button type="button" id="wa-agent-attach-screenshot-btn" class="px-3 py-2 bg-white hover:bg-purple-100 border border-purple-200 text-purple-800 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer">
              <span class="material-symbols-outlined text-[16px]">add_photo_alternate</span> Attach Pricing Screenshot
            </button>
            <span class="text-[11px] text-purple-800">Tip: You can also paste screenshots with <b>Ctrl+V</b></span>
          </div>
          <button type="button" id="wa-agent-analyze-btn" class="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition-all cursor-pointer">
            <span class="material-symbols-outlined text-[17px]">auto_awesome</span> Analyze &amp; Prepare Yachts
          </button>
        </div>
      </div>

      <!-- STEP 2: Extracted Boats Preview & Auto-Setup Workspace -->
      <div id="wa-agent-preview-section" class="hidden">
        <div id="wa-agent-summary-bar" class="p-3.5 rounded-xl bg-slate-100 border border-slate-200 mb-4 flex flex-wrap items-center justify-between gap-2"></div>
        <div id="wa-agent-cards-container" class="space-y-5"></div>
      </div>

      <!-- Sticky Footer -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 sticky bottom-0 bg-white p-4 -mx-4 md:-mx-6 -mb-4 md:-mb-6 mt-5 rounded-b-2xl z-20">
        <div id="wa-agent-progress-label" class="text-xs font-bold text-slate-600">Paste a WhatsApp message above to begin.</div>
        <div class="flex items-center gap-2.5 ml-auto">
          <button type="button" id="wa-agent-cancel-btn" class="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer">Close</button>
          <button type="button" id="wa-agent-create-all-btn" class="hidden px-5 py-2.5 bg-[#0b1528] hover:bg-[#162744] text-white rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition-all cursor-pointer">
            <span class="material-symbols-outlined text-[17px] text-[#38bdf8]">rocket_launch</span>
            <span id="wa-agent-create-all-label">Create All Yachts</span>
          </button>
        </div>
      </div>
    </div>
  `;

  openModal(modalHtml, { maxWidth: '960px', closeOnOverlay: false });

  const textareaEl = document.getElementById('wa-agent-textarea');
  const screenshotsEl = document.getElementById('wa-agent-screenshots-preview');
  const screenshotFileEl = document.getElementById('wa-agent-screenshot-file');
  const analyzeBtn = document.getElementById('wa-agent-analyze-btn');
  const previewSection = document.getElementById('wa-agent-preview-section');
  const summaryBarEl = document.getElementById('wa-agent-summary-bar');
  const cardsContainerEl = document.getElementById('wa-agent-cards-container');
  const createAllBtn = document.getElementById('wa-agent-create-all-btn');
  const createAllLabelEl = document.getElementById('wa-agent-create-all-label');
  const progressLabelEl = document.getElementById('wa-agent-progress-label');

  // ── Screenshot Attachment Handling ─────────────────────────────────────────
  function renderScreenshotsStrip() {
    if (!screenshotsEl) return;
    if (attachedScreenshots.length === 0) {
      screenshotsEl.classList.add('hidden');
      screenshotsEl.innerHTML = '';
      return;
    }
    screenshotsEl.classList.remove('hidden');
    screenshotsEl.innerHTML = attachedScreenshots.map((img, i) => `
      <div class="relative w-20 h-20 rounded-lg overflow-hidden border border-purple-200 bg-white shadow-2xs">
        <img src="${img.previewUrl}" class="w-full h-full object-cover"/>
        <button type="button" data-rm-shot="${i}" class="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center text-xs cursor-pointer">&times;</button>
      </div>
    `).join('');
    screenshotsEl.querySelectorAll('[data-rm-shot]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-rm-shot'), 10);
        attachedScreenshots.splice(idx, 1);
        renderScreenshotsStrip();
      });
    });
  }

  function addScreenshotFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      if (!base64) return;
      attachedScreenshots.push({
        mimeType: file.type,
        data: base64,
        previewUrl: dataUrl
      });
      renderScreenshotsStrip();
    };
    reader.readAsDataURL(file);
  }

  renderScreenshotsStrip();

  document.getElementById('wa-agent-attach-screenshot-btn')?.addEventListener('click', () => {
    screenshotFileEl?.click();
  });

  screenshotFileEl?.addEventListener('change', (e) => {
    Array.from(e.target.files || []).forEach(addScreenshotFile);
    screenshotFileEl.value = '';
  });

  textareaEl?.addEventListener('paste', (e) => {
    const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items || [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          addScreenshotFile(f);
          showToast('Screenshot attached to AI Agent!', 'info');
        }
      }
    }
  });

  document.getElementById('wa-agent-clear-input-btn')?.addEventListener('click', () => {
    if (textareaEl) textareaEl.value = '';
    attachedScreenshots = [];
    renderScreenshotsStrip();
    textareaEl?.focus();
  });

  document.getElementById('wa-agent-cancel-btn')?.addEventListener('click', closeModal);

  document.getElementById('wa-agent-switch-manual-btn')?.addEventListener('click', () => {
    closeModal();
    if (typeof openBoatEditor === 'function') {
      openBoatEditor(null, { skipAiFocus: true });
    }
  });

  // ── Automatic Status & Summary Sync ────────────────────────────────────────
  function syncDraftAutoStatus(draft) {
    const readyPhotos = (draft.photos || []).filter(p => !p.uploading && p.url);
    if (draft.statusAutoManaged) {
      draft.status = readyPhotos.length > 0 ? 'active' : 'hidden';
    }
  }

  function updateSummaryAndCreateBtn() {
    const selected = boatDrafts.filter(d => d.selected);
    const activeCount = selected.filter(d => d.status === 'active').length;
    const hiddenCount = selected.filter(d => d.status !== 'active').length;

    if (summaryBarEl) {
      summaryBarEl.innerHTML = `
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span class="px-2.5 py-1 rounded-full bg-purple-100 text-purple-900 font-extrabold border border-purple-200">
            ${boatDrafts.length} Yacht${boatDrafts.length === 1 ? '' : 's'} Extracted
          </span>
          <span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
            ${activeCount} Active (Photos Ready)
          </span>
          <span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-bold border border-slate-200">
            ${hiddenCount} Hidden (Needs Photos)
          </span>
        </div>
        <div class="text-[11px] font-mono text-slate-500">
          Rule: Wholesale &times; 1.30 = Retail &rarr; Capt + Boat (${escapeHtml(aiEngineSource)})
        </div>
      `;
    }

    if (createAllBtn && createAllLabelEl) {
      if (boatDrafts.length > 0) {
        createAllBtn.classList.remove('hidden');
        createAllBtn.disabled = selected.length === 0 || isCreatingBatch;
        createAllLabelEl.textContent = selected.length === 1
          ? `Create 1 Yacht (${selected[0].status === 'active' ? 'Active' : 'Hidden'})`
          : `Create All ${selected.length} Yachts`;
      } else {
        createAllBtn.classList.add('hidden');
      }
    }

    if (progressLabelEl && !isCreatingBatch && boatDrafts.length > 0) {
      const pullingCount = boatDrafts.filter(d => d.photosLoading).length;
      if (pullingCount > 0) {
        progressLabelEl.textContent = `Pulling cloud photos for ${pullingCount} yacht${pullingCount === 1 ? '' : 's'}...`;
      } else {
        progressLabelEl.textContent = `Ready to create ${selected.length} yacht${selected.length === 1 ? '' : 's'}. Review or tweak any detail above.`;
      }
    }
  }

  // ── Recompute Single Draft's Pricing Tiers Live ────────────────────────────
  function recomputeDraftPricing(draft) {
    const rawFromUi = (draft.tiers || []).map((t, idx) => ({
      duration_hours: parseInt(t.duration_hours, 10) || 4,
      broker_weekday: parseFloat(t.broker_weekday) || 0,
      broker_weekend: parseFloat(t.broker_weekend) || parseFloat(t.broker_weekday) || 0,
      extra_crew_fee_total: parseFloat(t.extra_crew_fee_total) || 0,
      is_popular: Boolean(t.is_popular),
      sort_order: idx
    }));

    const res = computeAgentPricingTiers(rawFromUi, {
      captainHourlyRate: parseFloat(draft.captain_hourly_rate) >= 0 ? parseFloat(draft.captain_hourly_rate) : DEFAULT_CAPTAIN_HOURLY_RATE,
      markupRate: DEFAULT_MARKUP_RATE
    });

    draft.tiers = res.tiers;
    draft.captain_hourly_rate = res.effectiveCaptainHourlyRate;
    draft.captain_adjusted = res.captainAdjusted;
    draft.minimum_charter_duration = res.tiers.length > 0
      ? Math.min(...res.tiers.map(t => t.duration_hours))
      : 4;
  }

  // ── Cloud Photo Puller per Draft ───────────────────────────────────────────
  async function triggerCloudPhotoPullForDraft(draftIdx) {
    const draft = boatDrafts[draftIdx];
    if (!draft || !draft.photo_link || draft.photosLoading) return;

    draft.photosLoading = true;
    draft.photoPullError = '';
    renderDraftCard(draftIdx);
    updateSummaryAndCreateBtn();

    try {
      const pulled = await pullPhotosFromCloudLink(draft.photo_link, {
        supabase,
        getAdminAuthHeaders,
        onProgress: (msg) => {
          const statusSpan = document.querySelector(`[data-draft-photo-status="${draftIdx}"]`);
          if (statusSpan) statusSpan.textContent = msg;
        }
      });

      if (pulled.length > 0) {
        const existingUrls = new Set(draft.photos.map(p => p.url));
        for (const p of pulled) {
          if (!existingUrls.has(p.url)) {
            draft.photos.push(p);
            existingUrls.add(p.url);
          }
        }
        syncDraftAutoStatus(draft);
      }
    } catch (err) {
      draft.photoPullError = err.message || 'Could not auto-pull photos from link';
    } finally {
      draft.photosLoading = false;
      renderDraftCard(draftIdx);
      updateSummaryAndCreateBtn();
    }
  }

  // ── Direct File Upload per Draft Card ──────────────────────────────────────
  async function uploadFilesToDraft(draftIdx, files) {
    const draft = boatDrafts[draftIdx];
    if (!draft || !files || files.length === 0) return;

    draft.photosLoading = true;
    draft.photoPullError = '';
    for (const file of files) {
      const previewUrl = URL.createObjectURL(file);
      const placeholder = { url: previewUrl, uploading: true, alt_text: file.name };
      draft.photos.push(placeholder);
      renderDraftCard(draftIdx);

      try {
        const optimized = await compressBoatImageBlob(file, file.name);
        let cleanName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '');
        if (optimized.ext) {
          cleanName = cleanName.replace(/\.[a-zA-Z0-9]+$/, '') + optimized.ext;
        }
        const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}-${cleanName}`;
        const filePath = `boats/${fileName}`;
        const contentType = optimized.ext
          ? optimized.contentType
          : (file.type || (/\.(mp4|mov|webm)$/i.test(file.name) ? 'video/mp4' : 'image/jpeg'));

        const { error: uploadError } = await supabase.storage
          .from('images')
          .upload(filePath, optimized.blob, { cacheControl: '31536000', upsert: false, contentType });

        if (uploadError) throw new Error(uploadError.message);
        const { data: { publicUrl } } = supabase.storage.from('images').getPublicUrl(filePath);

        const pos = draft.photos.indexOf(placeholder);
        if (pos !== -1) {
          draft.photos[pos] = { url: publicUrl, alt_text: `${draft.name} photo` };
        }
      } catch (err) {
        const pos = draft.photos.indexOf(placeholder);
        if (pos !== -1) draft.photos.splice(pos, 1);
        showToast(`Failed to upload ${file.name}: ${err.message}`, 'error');
      }
      syncDraftAutoStatus(draft);
      renderDraftCard(draftIdx);
    }

    draft.photosLoading = false;
    syncDraftAutoStatus(draft);
    renderDraftCard(draftIdx);
    updateSummaryAndCreateBtn();
  }

  // ── Render Pricing Rows HTML for One Draft ─────────────────────────────────
  function renderDraftPricingTableHtml(draft, draftIdx) {
    if (!draft.tiers || draft.tiers.length === 0) {
      return `
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-2">
          <span>⚠️ No broker prices were found in the message for this yacht. Click <b>+ Add Duration</b> to enter its broker price.</span>
          <button type="button" data-add-tier="${draftIdx}" class="px-3 py-1.5 bg-white border border-amber-200 rounded-lg font-bold text-amber-800 hover:bg-amber-50 shrink-0 cursor-pointer">+ Add Duration</button>
        </div>
      `;
    }

    return `
      <div class="overflow-x-auto border border-slate-200 rounded-xl bg-white">
        <table class="w-full text-left text-xs border-collapse min-w-[700px]">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
              <th class="p-2 font-bold w-16">Hrs</th>
              <th class="p-2 font-bold">Broker Wkdy ($)</th>
              <th class="p-2 font-bold">Broker Wknd ($)</th>
              <th class="p-2 font-bold" title="Only used when owner charges captain/crew ON TOP of broker price">+ Extra Crew ($)</th>
              <th class="p-2 font-bold text-purple-900">Retail (&times;1.30)</th>
              <th class="p-2 font-bold text-emerald-800">Website Split (Capt + Boat)</th>
              <th class="p-2 w-8"></th>
            </tr>
          </thead>
          <tbody>
            ${draft.tiers.map((tier, tIdx) => {
              const sameRate = tier.price_mon === tier.price_sat;
              const retailDisplay = sameRate
                ? `$${formatPrice(tier.retail_weekday)}`
                : `Wkdy $${formatPrice(tier.retail_weekday)} / Wknd $${formatPrice(tier.retail_weekend)}`;
              const boatDisplay = sameRate
                ? `Boat $${formatPrice(tier.price_mon)}`
                : `Boat $${formatPrice(tier.price_mon)} / $${formatPrice(tier.price_sat)}`;

              return `
                <tr class="border-b border-slate-100 last:border-0">
                  <td class="p-2">
                    <input type="number" min="1" max="24" value="${tier.duration_hours}" data-tier-edit="${draftIdx}:${tIdx}:duration_hours" class="admin-field w-14 px-2 py-1 border border-slate-200 rounded-md text-center font-bold"/>
                  </td>
                  <td class="p-2">
                    <input type="number" min="0" step="10" value="${tier.broker_weekday}" data-tier-edit="${draftIdx}:${tIdx}:broker_weekday" class="admin-field w-24 px-2 py-1 border border-slate-200 rounded-md text-right font-mono"/>
                  </td>
                  <td class="p-2">
                    <input type="number" min="0" step="10" value="${tier.broker_weekend}" data-tier-edit="${draftIdx}:${tIdx}:broker_weekend" class="admin-field w-24 px-2 py-1 border border-slate-200 rounded-md text-right font-mono"/>
                  </td>
                  <td class="p-2">
                    <input type="number" min="0" step="10" value="${tier.extra_crew_fee_total || 0}" data-tier-edit="${draftIdx}:${tIdx}:extra_crew_fee_total" class="admin-field w-24 px-2 py-1 border border-slate-200 rounded-md text-right font-mono"/>
                  </td>
                  <td class="p-2 font-mono font-bold text-purple-900 whitespace-nowrap">${retailDisplay}</td>
                  <td class="p-2 font-mono text-[11px] text-emerald-800 font-bold whitespace-nowrap">
                    Capt $${formatPrice(tier.captain_fee)} + ${boatDisplay}
                  </td>
                  <td class="p-2 text-center">
                    <button type="button" data-rm-tier="${draftIdx}:${tIdx}" class="text-slate-400 hover:text-red-600 font-bold text-sm cursor-pointer" title="Remove row">&times;</button>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // ── Render One Draft Card ──────────────────────────────────────────────────
  function renderDraftCardHtml(draft, idx) {
    const readyPhotos = (draft.photos || []).filter(p => !p.uploading && p.url);
    const isActive = draft.status === 'active';

    return `
      <div class="rounded-2xl border ${draft.selected ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-60'} p-4 shadow-2xs transition-all" data-draft-card="${idx}">
        <!-- Card Header -->
        <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 mb-3 border-b border-slate-100">
          <div class="flex items-center gap-2.5 flex-1">
            <input type="checkbox" data-draft-check="${idx}" ${draft.selected ? 'checked' : ''} class="w-4 h-4 rounded text-secondary cursor-pointer"/>
            <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-bold">#${idx + 1}</span>
            <input type="text" value="${escapeHtml(draft.name)}" data-draft-field="${idx}:name" class="admin-field flex-1 px-3 py-1.5 border border-slate-200 rounded-lg font-headline font-extrabold text-sm text-slate-900" placeholder="Yacht Name"/>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <select data-draft-status="${idx}" class="px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${isActive ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}">
              <option value="active" ${isActive ? 'selected' : ''}>🟢 Active (${readyPhotos.length} Photo${readyPhotos.length === 1 ? '' : 's'})</option>
              <option value="hidden" ${!isActive ? 'selected' : ''}>⚪ Hidden (${readyPhotos.length === 0 ? 'Needs Photos' : 'Draft'})</option>
            </select>
            ${boatDrafts.length === 1 && typeof onPopulateManualEditor === 'function' ? `
              <button type="button" data-load-manual="${idx}" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold cursor-pointer" title="Load into full 2-tab yacht form">
                Open in Form
              </button>
            ` : ''}
          </div>
        </div>

        <!-- Core Specs & Marina Row -->
        <div class="grid grid-cols-2 md:grid-cols-6 gap-2.5 mb-3">
          <div>
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Length (ft)</label>
            <input type="number" value="${draft.length_ft || ''}" data-draft-field="${idx}:length_ft" class="admin-field w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-bold"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Max Guests</label>
            <input type="number" value="${draft.capacity || 13}" data-draft-field="${idx}:capacity" class="admin-field w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-bold"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Cabins</label>
            <input type="number" value="${draft.cabins || ''}" placeholder="-" data-draft-field="${idx}:cabins" class="admin-field w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Year</label>
            <input type="number" value="${draft.year || ''}" placeholder="-" data-draft-field="${idx}:year" class="admin-field w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"/>
          </div>
          <div class="col-span-2">
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Captain Split ($/hr)</label>
            <input type="number" min="0" step="5" value="${draft.captain_hourly_rate}" data-draft-capt="${idx}" class="admin-field w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-bold"/>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-3">
          <div class="md:col-span-2">
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Marina / Exact Dock Address (Auto-Pins on Map &amp; Customer Portal)</label>
            <input type="text" value="${escapeHtml(draft.location || '')}" placeholder="e.g. 300 Alton Rd, Miami Beach, FL 33139" data-draft-field="${idx}:location" class="admin-field w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs"/>
          </div>
          <div>
            <label class="block text-[10px] font-bold text-slate-500 uppercase mb-1">Owner Name &amp; Contact</label>
            <div class="flex gap-1.5">
              <input type="text" value="${escapeHtml(draft.owner_name || '')}" placeholder="Owner" data-draft-field="${idx}:owner_name" class="admin-field w-1/2 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"/>
              <input type="text" value="${escapeHtml(draft.owner_contact || '')}" placeholder="Phone" data-draft-field="${idx}:owner_contact" class="admin-field w-1/2 px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"/>
            </div>
          </div>
        </div>

        <!-- Pricing Breakdown Table -->
        <div class="mb-3">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px] text-purple-600">payments</span>
              Broker Cost &rarr; Website Pricing (&times; 1.30 Retail, $${draft.captain_hourly_rate}/hr Captain)
              ${draft.crew_pricing_note ? `<span class="text-[10px] font-normal text-purple-700 ml-1">(${escapeHtml(draft.crew_pricing_note)})</span>` : ''}
            </span>
            <button type="button" data-add-tier="${idx}" class="text-[11px] font-bold text-secondary hover:underline cursor-pointer">+ Add Duration</button>
          </div>
          <div data-draft-pricing-wrap="${idx}">
            ${renderDraftPricingTableHtml(draft, idx)}
          </div>
        </div>

        <!-- What's Included / Amenities -->
        <div class="mb-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span class="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
              <span class="material-symbols-outlined text-[15px] text-secondary">verified</span>
              What's Included / Onboard Amenities (${draft.amenities.length})
            </span>
            <div class="flex items-center gap-1.5">
              <input type="text" data-add-amenity-input="${idx}" placeholder="Add included item..." class="admin-field px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs w-40"/>
              <button type="button" data-add-amenity-btn="${idx}" class="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg text-xs font-bold text-slate-700 cursor-pointer">+ Add</button>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${draft.amenities.length === 0
              ? `<span class="text-xs text-slate-400">No amenities listed yet — type above to add.</span>`
              : draft.amenities.map((a, aIdx) => `
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-800">
                  <span class="material-symbols-outlined text-[13px] text-secondary">${escapeHtml(a.icon || 'check_circle')}</span>
                  ${escapeHtml(a.name)}
                  <button type="button" data-rm-amenity="${idx}:${aIdx}" class="text-slate-400 hover:text-red-600 font-bold ml-0.5 cursor-pointer">&times;</button>
                </span>
              `).join('')}
          </div>
        </div>

        <!-- Photos & Cloud Link Importer -->
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 mb-2">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span class="text-[11px] font-extrabold text-slate-800 flex items-center gap-1.5">
              <span class="material-symbols-outlined text-[15px] text-secondary">photo_library</span>
              Yacht Photos (${readyPhotos.length})
              <span data-draft-photo-status="${idx}" class="text-[11px] font-bold ${draft.photoPullError ? 'text-amber-600' : 'text-blue-700'}">
                ${draft.photosLoading ? 'Pulling photos...' : (draft.photoPullError ? `⚠️ ${escapeHtml(draft.photoPullError)}` : '')}
              </span>
            </span>
            <div class="flex items-center gap-1.5">
              <input type="file" data-draft-file-input="${idx}" accept="image/*,video/*" multiple class="hidden"/>
              <button type="button" data-draft-upload-btn="${idx}" class="px-3 py-1 bg-secondary text-on-secondary rounded-lg text-xs font-bold hover:opacity-90 flex items-center gap-1 cursor-pointer">
                <span class="material-symbols-outlined text-[14px]">cloud_upload</span> Upload Photos
              </button>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row gap-1.5 mb-2">
            <input type="text" value="${escapeHtml(draft.photo_link || '')}" data-draft-photo-link="${idx}" placeholder="Paste Google Drive or Dropbox folder link to pull all photos automatically..." class="admin-field flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"/>
            <button type="button" data-draft-pull-btn="${idx}" ${draft.photosLoading ? 'disabled' : ''} class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1 shrink-0 cursor-pointer">
              <span class="material-symbols-outlined text-[14px]">download</span> Pull Link Photos
            </button>
          </div>

          ${draft.photos.length > 0 ? `
            <div class="flex items-center gap-2 overflow-x-auto py-1">
              ${draft.photos.map((p, pIdx) => `
                <div class="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0 group">
                  <img src="${escapeHtml(p.url)}" class="w-full h-full object-cover ${p.uploading ? 'opacity-40' : 'cursor-pointer'}" data-promote-photo="${idx}:${pIdx}" title="Click to make Cover Photo"/>
                  ${pIdx === 0 ? `<span class="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-secondary text-on-secondary text-[8px] font-bold">COVER</span>` : ''}
                  ${!p.uploading ? `<button type="button" data-rm-photo="${idx}:${pIdx}" class="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center cursor-pointer">&times;</button>` : ''}
                </div>
              `).join('')}
            </div>
          ` : `
            <p class="text-[11px] text-slate-500">No photos attached yet — this yacht will be created as <b>Hidden</b> so you can add photos anytime, or upload/pull photos right now to publish it <b>Active</b>.</p>
          `}
        </div>

        <!-- Collapsible SEO Copy & iCal Preview -->
        <details class="text-xs bg-purple-50/70 border border-purple-200 rounded-xl p-2.5">
          <summary class="font-bold text-purple-900 cursor-pointer select-none">
            ✨ View / Edit Auto-Generated SEO Descriptions &amp; Calendar Link
          </summary>
          <div class="pt-2.5 space-y-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 uppercase mb-1">Short Description (Cards &amp; Search)</label>
              <textarea rows="2" data-draft-field="${idx}:short_description" class="admin-field w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs">${escapeHtml(draft.short_description || '')}</textarea>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 uppercase mb-1">Full SEO Description (HTML)</label>
              <textarea rows="4" data-draft-field="${idx}:description" class="admin-field w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono">${escapeHtml(draft.description || '')}</textarea>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 uppercase mb-1">External iCal (.ics) Feed URL (Optional)</label>
              <input type="text" value="${escapeHtml(draft.ical_feed_url || '')}" data-draft-field="${idx}:ical_feed_url" placeholder="https://calendar.google.com/calendar/ical/.../basic.ics" class="admin-field w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono"/>
            </div>
          </div>
        </details>
      </div>
    `;
  }

  function bindDraftCardEvents(cardEl, idx) {
    const draft = boatDrafts[idx];
    if (!cardEl || !draft) return;

    cardEl.querySelector(`[data-draft-check="${idx}"]`)?.addEventListener('change', (e) => {
      draft.selected = e.target.checked;
      renderDraftCard(idx);
      updateSummaryAndCreateBtn();
    });

    cardEl.querySelector(`[data-draft-status="${idx}"]`)?.addEventListener('change', (e) => {
      draft.status = e.target.value;
      draft.statusAutoManaged = false; // Respect manual override
      renderDraftCard(idx);
      updateSummaryAndCreateBtn();
    });

    cardEl.querySelectorAll(`[data-draft-field^="${idx}:"]`).forEach(input => {
      input.addEventListener('change', (e) => {
        const field = input.getAttribute('data-draft-field').split(':')[1];
        if (['length_ft', 'capacity', 'cabins', 'year'].includes(field)) {
          draft[field] = parseInt(e.target.value, 10) || null;
          if (field === 'length_ft' && draft.length_ft) {
            draft.name = formatStandardBoatName(draft.name, draft.length_ft, draft.manufacturer, draft.model);
            const nameEl = cardEl.querySelector(`[data-draft-field="${idx}:name"]`);
            if (nameEl) nameEl.value = draft.name;
          }
        } else {
          draft[field] = e.target.value;
        }
        draft.specs = buildBoatSpecs(draft);
      });
    });

    cardEl.querySelector(`[data-draft-capt="${idx}"]`)?.addEventListener('change', (e) => {
      draft.captain_hourly_rate = parseFloat(e.target.value) >= 0 ? parseFloat(e.target.value) : DEFAULT_CAPTAIN_HOURLY_RATE;
      recomputeDraftPricing(draft);
      renderDraftCard(idx);
    });

    // Pricing tier cell edits
    cardEl.querySelectorAll(`[data-tier-edit^="${idx}:"]`).forEach(input => {
      input.addEventListener('change', (e) => {
        const [, tIdxStr, field] = input.getAttribute('data-tier-edit').split(':');
        const tIdx = parseInt(tIdxStr, 10);
        if (!draft.tiers[tIdx]) return;
        const val = parseFloat(e.target.value) || 0;
        draft.tiers[tIdx][field] = val;
        recomputeDraftPricing(draft);
        const wrap = cardEl.querySelector(`[data-draft-pricing-wrap="${idx}"]`);
        if (wrap) {
          wrap.innerHTML = renderDraftPricingTableHtml(draft, idx);
          bindDraftPricingEvents(cardEl, idx);
        }
      });
    });

    bindDraftPricingEvents(cardEl, idx);

    // Add / Remove Amenity
    const amenityInput = cardEl.querySelector(`[data-add-amenity-input="${idx}"]`);
    const addAmenityNow = () => {
      const val = amenityInput?.value.trim();
      if (!val) return;
      draft.amenities = normalizeAmenities([...draft.amenities, { name: val, icon: pickAmenityIcon(val) }]);
      renderDraftCard(idx);
    };
    cardEl.querySelector(`[data-add-amenity-btn="${idx}"]`)?.addEventListener('click', addAmenityNow);
    amenityInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addAmenityNow();
      }
    });

    cardEl.querySelectorAll(`[data-rm-amenity^="${idx}:"]`).forEach(btn => {
      btn.addEventListener('click', () => {
        const aIdx = parseInt(btn.getAttribute('data-rm-amenity').split(':')[1], 10);
        draft.amenities.splice(aIdx, 1);
        renderDraftCard(idx);
      });
    });

    // Photos: upload, pull link, promote cover, delete
    const fileInput = cardEl.querySelector(`[data-draft-file-input="${idx}"]`);
    cardEl.querySelector(`[data-draft-upload-btn="${idx}"]`)?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      fileInput.value = '';
      uploadFilesToDraft(idx, files);
    });

    const linkInput = cardEl.querySelector(`[data-draft-photo-link="${idx}"]`);
    linkInput?.addEventListener('change', (e) => {
      draft.photo_link = e.target.value.trim();
    });
    cardEl.querySelector(`[data-draft-pull-btn="${idx}"]`)?.addEventListener('click', () => {
      if (linkInput) draft.photo_link = linkInput.value.trim();
      if (!draft.photo_link) {
        showToast('Paste a Google Drive, Dropbox, or gallery URL first.', 'warning');
        linkInput?.focus();
        return;
      }
      triggerCloudPhotoPullForDraft(idx);
    });

    cardEl.querySelectorAll(`[data-promote-photo^="${idx}:"]`).forEach(imgEl => {
      imgEl.addEventListener('click', () => {
        const pIdx = parseInt(imgEl.getAttribute('data-promote-photo').split(':')[1], 10);
        if (pIdx > 0 && pIdx < draft.photos.length) {
          const [moved] = draft.photos.splice(pIdx, 1);
          draft.photos.unshift(moved);
          renderDraftCard(idx);
        }
      });
    });

    cardEl.querySelectorAll(`[data-rm-photo^="${idx}:"]`).forEach(btn => {
      btn.addEventListener('click', () => {
        const pIdx = parseInt(btn.getAttribute('data-rm-photo').split(':')[1], 10);
        draft.photos.splice(pIdx, 1);
        syncDraftAutoStatus(draft);
        renderDraftCard(idx);
        updateSummaryAndCreateBtn();
      });
    });

    cardEl.querySelector(`[data-load-manual="${idx}"]`)?.addEventListener('click', () => {
      if (typeof onPopulateManualEditor === 'function') {
        closeModal();
        onPopulateManualEditor(draft);
      }
    });
  }

  function bindDraftPricingEvents(cardEl, idx) {
    const draft = boatDrafts[idx];
    cardEl.querySelectorAll(`[data-add-tier="${idx}"]`).forEach(btn => {
      if (btn._bound) return;
      btn._bound = true;
      btn.addEventListener('click', () => {
        const existingHrs = new Set((draft.tiers || []).map(t => t.duration_hours));
        const nextHrs = [4, 6, 8, 3, 2, 10].find(h => !existingHrs.has(h)) || 4;
        const sampleBroker = draft.tiers[0]?.broker_weekday || 1200;
        draft.tiers.push({
          duration_hours: nextHrs,
          broker_weekday: sampleBroker,
          broker_weekend: sampleBroker,
          extra_crew_fee_total: 0,
          is_popular: draft.tiers.length === 0
        });
        recomputeDraftPricing(draft);
        renderDraftCard(idx);
      });
    });

    cardEl.querySelectorAll(`[data-rm-tier^="${idx}:"]`).forEach(btn => {
      if (btn._bound) return;
      btn._bound = true;
      btn.addEventListener('click', () => {
        const tIdx = parseInt(btn.getAttribute('data-rm-tier').split(':')[1], 10);
        draft.tiers.splice(tIdx, 1);
        recomputeDraftPricing(draft);
        renderDraftCard(idx);
      });
    });
  }

  function renderDraftCard(idx) {
    if (!cardsContainerEl) return;
    const existingEl = cardsContainerEl.querySelector(`[data-draft-card="${idx}"]`);
    const html = renderDraftCardHtml(boatDrafts[idx], idx);
    const temp = document.createElement('div');
    temp.innerHTML = html.trim();
    const newEl = temp.firstElementChild;
    if (existingEl && newEl) {
      existingEl.replaceWith(newEl);
      bindDraftCardEvents(newEl, idx);
    }
  }

  function renderAllDraftCards() {
    if (!cardsContainerEl) return;
    cardsContainerEl.innerHTML = boatDrafts.map((d, idx) => renderDraftCardHtml(d, idx)).join('');
    boatDrafts.forEach((_, idx) => {
      const el = cardsContainerEl.querySelector(`[data-draft-card="${idx}"]`);
      bindDraftCardEvents(el, idx);
    });
    updateSummaryAndCreateBtn();
  }

  // ── Run AI Extraction ──────────────────────────────────────────────────────
  async function runExtraction() {
    const messageText = textareaEl?.value.trim() || '';
    if (!messageText && attachedScreenshots.length === 0) {
      showToast('Paste the owner WhatsApp message or attach a pricing screenshot first.', 'warning');
      textareaEl?.focus();
      return;
    }

    const defaultOwnerName = document.getElementById('wa-agent-owner-name')?.value.trim() || '';
    const defaultOwnerContact = document.getElementById('wa-agent-owner-contact')?.value.trim() || '';
    const captRate = parseFloat(document.getElementById('wa-agent-default-capt-rate')?.value);
    const captainHourlyRate = !isNaN(captRate) && captRate >= 0 ? captRate : DEFAULT_CAPTAIN_HOURLY_RATE;

    const origBtnHtml = analyzeBtn.innerHTML;
    analyzeBtn.disabled = true;
    analyzeBtn.innerHTML = `<span class="admin-spinner w-4 h-4 border-white"></span> AI Agent Reading Message...`;
    if (progressLabelEl) progressLabelEl.textContent = 'Extracting yachts, calculating retail & captain splits, and writing SEO copy...';

    try {
      let existingBoats = [];
      try {
        existingBoats = (await getAllBoats()) || [];
      } catch {}
      const existingSlugs = existingBoats.map(b => b.slug).filter(Boolean);

      const result = await extractBoatsFromWhatsApp({
        supabase,
        messageText,
        images: attachedScreenshots,
        existingSlugs,
        defaultOwnerName,
        defaultOwnerContact,
        captainHourlyRate,
        markupRate: DEFAULT_MARKUP_RATE
      });

      boatDrafts = result.boats;
      aiEngineSource = result.source;

      if (result.owner?.owner_name) {
        const oNameInput = document.getElementById('wa-agent-owner-name');
        if (oNameInput && !oNameInput.value.trim()) oNameInput.value = result.owner.owner_name;
      }
      if (result.owner?.owner_contact) {
        const oContactInput = document.getElementById('wa-agent-owner-contact');
        if (oContactInput && !oContactInput.value.trim()) oContactInput.value = result.owner.owner_contact;
      }

      previewSection?.classList.remove('hidden');
      renderAllDraftCards();
      previewSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      // Automatically pull cloud photos for every extracted yacht that has a Drive/Dropbox/Gallery link!
      boatDrafts.forEach((draft, idx) => {
        if (draft.photo_link) {
          triggerCloudPhotoPullForDraft(idx);
        }
      });

      showToast(`✨ Extracted ${boatDrafts.length} yacht${boatDrafts.length === 1 ? '' : 's'}! Review & click Create.`, 'success');
    } catch (err) {
      console.error('[whatsapp-boat-agent] Extraction error:', err);
      showToast(err.message || 'Could not extract boat details from message.', 'error', 6000);
      if (progressLabelEl) progressLabelEl.textContent = 'Could not extract yachts — check message and try again.';
    } finally {
      analyzeBtn.disabled = false;
      analyzeBtn.innerHTML = origBtnHtml;
    }
  }

  analyzeBtn?.addEventListener('click', runExtraction);

  // ── 1-Click Batch Yacht Creation Pipeline ──────────────────────────────────
  createAllBtn?.addEventListener('click', async () => {
    if (isCreatingBatch) return;
    const selected = boatDrafts.filter(d => d.selected);
    if (selected.length === 0) {
      showToast('Select at least one yacht to create.', 'warning');
      return;
    }

    if (selected.some(d => d.photosLoading || (d.photos || []).some(p => p.uploading))) {
      showToast('Photos are still finishing their upload/pull — give it a few seconds and click again.', 'info');
      return;
    }

    for (const d of selected) {
      if (!String(d.name || '').trim()) {
        showToast('Every selected yacht must have a Yacht Name.', 'warning');
        return;
      }
      if ((!d.tiers || d.tiers.length === 0) && d.status === 'active') {
        showToast(`"${d.name}" has no pricing tiers yet. Add a broker price or switch its status to Hidden first.`, 'warning', 6000);
        return;
      }
    }

    isCreatingBatch = true;
    createAllBtn.disabled = true;
    const origCreateHtml = createAllBtn.innerHTML;

    try {
      let existingBoats = [];
      try { existingBoats = (await getAllBoats()) || []; } catch {}
      const usedSlugs = new Set(existingBoats.map(b => String(b.slug || '').toLowerCase()).filter(Boolean));

      const createdResults = [];
      let ownersDirty = false;

      for (let i = 0; i < selected.length; i++) {
        const d = selected[i];
        const stepLabel = `Setting up ${i + 1} of ${selected.length}: ${d.name}...`;
        createAllBtn.innerHTML = `<span class="admin-spinner w-4 h-4 border-white"></span> ${escapeHtml(stepLabel)}`;
        if (progressLabelEl) progressLabelEl.textContent = stepLabel;

        const uniqueSlug = ensureUniqueSlug(d.name, usedSlugs);
        const readyPhotos = (d.photos || [])
          .filter(p => !p.uploading && p.url)
          .map((p, pIdx) => ({
            url: p.url,
            alt_text: p.alt_text || `${d.name} photo ${pIdx + 1}`,
            is_primary: pIdx === 0,
            sort_order: pIdx
          }));

        const finalStatus = d.statusAutoManaged
          ? (readyPhotos.length > 0 ? 'active' : 'hidden')
          : (d.status || (readyPhotos.length > 0 ? 'active' : 'hidden'));

        const boatPayload = {
          name: String(d.name).trim(),
          slug: uniqueSlug,
          length_ft: parseInt(d.length_ft, 10) || null,
          capacity: parseInt(d.capacity, 10) || 13,
          boat_hourly_rate: 0,
          captain_hourly_rate: parseFloat(d.captain_hourly_rate) >= 0 ? parseFloat(d.captain_hourly_rate) : DEFAULT_CAPTAIN_HOURLY_RATE,
          minimum_charter_duration: (d.tiers && d.tiers.length > 0) ? Math.min(...d.tiers.map(t => t.duration_hours || 4)) : 4,
          year: parseInt(d.year, 10) || null,
          cabins: parseInt(d.cabins, 10) || null,
          manufacturer: d.manufacturer ? String(d.manufacturer).trim() : null,
          location: d.location ? String(d.location).trim() : null,
          short_description: d.short_description || null,
          description: d.description || null,
          seo_title: d.seo_title || null,
          seo_description: d.seo_description || null,
          seo_keywords: d.seo_keywords || null,
          status: finalStatus,
          is_featured: false,
          is_best_seller: false,
          ical_feed_url: d.ical_feed_url ? String(d.ical_feed_url).trim() : null,
          ical_feed_label: d.ical_feed_label ? String(d.ical_feed_label).trim() : null,
          photo_link: d.photo_link ? String(d.photo_link).trim() : null
        };

        const savedBoat = await createBoat(boatPayload);

        // Save photos, pricing tiers, amenities & specs in parallel
        const subTasks = [];
        if (readyPhotos.length > 0) {
          subTasks.push(updateBoatImages(savedBoat.id, readyPhotos));
        }
        if (d.tiers && d.tiers.length > 0) {
          subTasks.push(updateBoatPrices(savedBoat.id, d.tiers));
        }
        if (d.amenities && d.amenities.length > 0) {
          subTasks.push(updateBoatAmenities(savedBoat.id, d.amenities));
        }
        const finalSpecs = buildBoatSpecs({ ...d, location: boatPayload.location });
        if (finalSpecs.length > 0) {
          subTasks.push(updateBoatSpecs(savedBoat.id, finalSpecs));
        }
        await Promise.all(subTasks);

        // Auto-geocode & save marina map pin so public map and checkout portal show exact location
        if (boatPayload.location && typeof resolveBoatCoords === 'function' && typeof saveBoatCoords === 'function') {
          try {
            const coords = await resolveBoatCoords(boatPayload.location);
            if (coords && coords.source !== 'saved') {
              await saveBoatCoords(boatPayload.location, coords.lat, coords.lng, 'auto');
            }
          } catch (geoErr) {
            console.warn('[whatsapp-agent] Auto-pin geocode skipped:', geoErr);
          }
        }

        // Save Owner / Broker settlement info + broker cost reference notes
        const brokerSummaryNote = (d.tiers || [])
          .map(t => `${t.duration_hours}h: $${t.wholesale_weekday}${t.wholesale_weekend !== t.wholesale_weekday ? `/$${t.wholesale_weekend} wknd` : ''}`)
          .join(' | ');

        if ((d.owner_name || d.owner_contact || brokerSummaryNote) && boatOwnersCache) {
          boatOwnersCache[savedBoat.id] = {
            boat_id: savedBoat.id,
            boat_name: savedBoat.name,
            owner_name: String(d.owner_name || 'Boat Owner').trim(),
            owner_phone: String(d.owner_contact || '').trim(),
            payout_type: 'percentage',
            payout_value: 0,
            notes: brokerSummaryNote ? `WhatsApp Broker Cost: ${brokerSummaryNote}` : '',
            updated_at: new Date().toISOString()
          };
          ownersDirty = true;
        }

        createdResults.push({
          id: savedBoat.id,
          name: savedBoat.name,
          slug: savedBoat.slug,
          status: finalStatus,
          photoCount: readyPhotos.length,
          tierCount: (d.tiers || []).length
        });
      }

      if (ownersDirty && typeof saveBoatOwnerPartners === 'function') {
        try { await saveBoatOwnerPartners(boatOwnersCache); } catch {}
      }

      if (typeof onFleetUpdated === 'function') {
        onFleetUpdated();
      }

      // Show crisp completion summary inside modal
      const activeCreated = createdResults.filter(r => r.status === 'active').length;
      const hiddenCreated = createdResults.length - activeCreated;

      openModal(`
        <div class="p-2">
          <div class="flex items-center gap-3 mb-4">
            <div class="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined text-[28px]">check_circle</span>
            </div>
            <div>
              <h3 class="font-headline text-lg font-extrabold text-slate-900">
                ${createdResults.length} Yacht${createdResults.length === 1 ? '' : 's'} Added Automatically!
              </h3>
              <p class="text-xs text-slate-600">
                <b>${activeCreated}</b> published live &bull; <b>${hiddenCreated}</b> saved as Hidden (ready whenever you add photos).
              </p>
            </div>
          </div>

          <div class="space-y-2 max-h-64 overflow-y-auto mb-5">
            ${createdResults.map(r => `
              <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <div>
                  <p class="font-headline text-sm font-bold text-slate-900">${escapeHtml(r.name)}</p>
                  <p class="text-[11px] text-slate-600">${r.tierCount} pricing tier${r.tierCount === 1 ? '' : 's'} &bull; ${r.photoCount} photo${r.photoCount === 1 ? '' : 's'}</p>
                </div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${r.status === 'active' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}">
                    ${r.status === 'active' ? 'Active' : 'Hidden'}
                  </span>
                  <button type="button" data-edit-created-boat="${r.id}" class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer">
                    Edit
                  </button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="flex justify-end">
            <button type="button" id="wa-agent-done-close-btn" class="px-5 py-2.5 rounded-xl bg-secondary text-on-secondary text-xs font-bold cursor-pointer">Done</button>
          </div>
        </div>
      `, { maxWidth: '540px', closeOnOverlay: true });

      document.getElementById('wa-agent-done-close-btn')?.addEventListener('click', closeModal);
      document.querySelectorAll('[data-edit-created-boat]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-edit-created-boat');
          closeModal();
          if (typeof openBoatEditor === 'function') openBoatEditor(id);
        });
      });
    } catch (err) {
      console.error('[whatsapp-boat-agent] Batch create failed:', err);
      showToast('Error creating yacht: ' + (err.message || err), 'error', 7000);
      createAllBtn.disabled = false;
      createAllBtn.innerHTML = origCreateHtml;
      isCreatingBatch = false;
    }
  });

  if (autoAnalyzeOnOpen && (initialMessage.trim() || attachedScreenshots.length > 0)) {
    runExtraction();
  } else {
    setTimeout(() => textareaEl?.focus(), 60);
  }
}
