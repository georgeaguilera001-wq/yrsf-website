/**
 * YRSF — Sharing Utilities
 * WhatsApp contact, friend/family yacht sharing modal, favorites sharing, clipboard, and Web Share API.
 */

import { escapeHtml } from './dom.js';
import { showToast } from '../components/toast.js';

const DEFAULT_WHATSAPP = '13059902192';

/** Open WhatsApp with a pre-filled message to a specific phone number */
export function shareOnWhatsApp(message, whatsappNumber = DEFAULT_WHATSAPP) {
  const encoded = encodeURIComponent(message);
  window.open(`https://wa.me/${whatsappNumber}?text=${encoded}`, '_blank');
}

/** Open WhatsApp with a boat inquiry message to YRSF concierge */
export function contactOnWhatsApp(boatName, customMessage = null, whatsappNumber = DEFAULT_WHATSAPP) {
  const message = customMessage || `Hi! I'm interested in the ${boatName}. Could you share availability and pricing?`;
  shareOnWhatsApp(message, whatsappNumber);
}

/** Build the clean canonical public share URL for a boat */
export function buildBoatShareUrl(slug, baseUrl = window.location.origin) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const cleanSlug = String(slug || '').trim();
  if (!cleanSlug) return `${cleanBase}/ourfleet`;
  return `${cleanBase}/boats/${encodeURIComponent(cleanSlug)}`;
}

/** Build a friendly pre-filled message for sharing a boat with friends or family */
export function buildBoatShareMessage({
  name = 'Luxury Yacht',
  slug = '',
  lengthFt = '',
  capacity = '',
  startingPrice = '',
  baseUrl = window.location.origin
} = {}) {
  const url = buildBoatShareUrl(slug, baseUrl);
  const details = [];
  if (lengthFt) details.push(`${lengthFt}ft`);
  if (capacity) details.push(`up to ${capacity} guests`);
  if (startingPrice) details.push(`starting @ ${startingPrice}`);
  const detailSuffix = details.length > 0 ? ` (${details.join(' • ')})` : '';
  return {
    url,
    title: `${name} | Yacht Rentals of South Florida`,
    shortText: `Check out this yacht for our trip — ${name}${detailSuffix}:`,
    fullMessage: `Check out this yacht for our trip — ${name}${detailSuffix}:\n${url}`
  };
}

/** Build and share a favorites list via WhatsApp */
export function shareFavoritesOnWhatsApp(boats, baseUrl = window.location.origin) {
  if (!boats || boats.length === 0) return;

  let message = '🚤 Check out my favorite yachts on YRSF:\n\n';
  boats.forEach(boat => {
    message += `⚓ ${boat.name}`;
    if (boat.min_price) message += ` - $${Number(boat.min_price).toLocaleString()}`;
    message += `\n${baseUrl}/boats/${boat.slug}\n\n`;
  });
  message += `Browse the full fleet: ${baseUrl}/ourfleet`;

  shareOnWhatsApp(message);
}

/** Copy text to clipboard */
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for older browsers
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      return true;
    } catch {
      return false;
    } finally {
      document.body.removeChild(textarea);
    }
  }
}

/** Use Web Share API if available, fall back to clipboard */
export async function shareNative(title, text, url) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      // Fall through to clipboard
    }
  }
  // Fallback: copy URL to clipboard
  return copyToClipboard(url || text);
}

let shareBackdropEl = null;

function ensureShareModalBackdrop() {
  if (shareBackdropEl && document.body.contains(shareBackdropEl)) {
    return shareBackdropEl;
  }
  shareBackdropEl = document.createElement('div');
  shareBackdropEl.id = 'yrsf-share-boat-modal';
  shareBackdropEl.className = 'yrsf-share-backdrop hidden';
  shareBackdropEl.setAttribute('role', 'dialog');
  shareBackdropEl.setAttribute('aria-modal', 'true');
  document.body.appendChild(shareBackdropEl);
  return shareBackdropEl;
}

/**
 * Opens a Friends & Family Share Sheet for any boat card or boat detail page.
 * Lets customers send the yacht to their own WhatsApp contacts/groups, Text/iMessage,
 * Email, Native Share Sheet (AirDrop / Instagram / Telegram), or Copy Link.
 */
export function openShareBoatModal({
  name = 'Luxury Yacht',
  slug = '',
  imageUrl = '',
  lengthFt = '',
  capacity = '',
  startingPrice = ''
} = {}) {
  const backdrop = ensureShareModalBackdrop();
  const { url, title, shortText, fullMessage } = buildBoatShareMessage({
    name,
    slug,
    lengthFt,
    capacity,
    startingPrice
  });

  const displayUrl = url.replace(/^https?:\/\//i, '');
  const specsParts = [];
  if (lengthFt) specsParts.push(`${lengthFt}ft`);
  if (capacity) specsParts.push(`Up to ${capacity} guests`);
  const specsLine = specsParts.join(' • ');

  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const smsHref = `sms:${isIOS ? '&' : '?'}body=${encodeURIComponent(fullMessage)}`;
  const whatsappFriendHref = `https://wa.me/?text=${encodeURIComponent(fullMessage)}`;
  const emailHref = `mailto:?subject=${encodeURIComponent(`Check out this yacht: ${name}`)}&body=${encodeURIComponent(fullMessage)}`;
  const hasNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const safeImg = imageUrl || 'https://placehold.co/160x160/1e293b/94a3b8?text=Yacht';

  backdrop.innerHTML = `
    <div class="yrsf-share-dialog">
      <button type="button" class="yrsf-share-close" id="yrsf-share-close-btn" aria-label="Close share menu">
        <span class="material-symbols-outlined" style="font-size:18px;">close</span>
      </button>

      <div>
        <span style="display:inline-block; font-size:10px; font-weight:800; letter-spacing:0.08em; text-transform:uppercase; color:#455f88; background:#e9eef6; padding:3px 9px; border-radius:999px; margin-bottom:6px;">Share Yacht</span>
        <h3 style="margin:0; font-size:19px; font-weight:800; color:#0f172a; line-height:1.25;">Send to Family &amp; Friends</h3>
        <p style="margin:3px 0 0; font-size:12.5px; color:#64748b;">Share photos, specs, and charter pricing with your group.</p>
      </div>

      <div class="yrsf-share-preview">
        <img
          src="${escapeHtml(safeImg)}"
          alt="${escapeHtml(name)}"
          class="yrsf-share-thumb"
          onerror="this.onerror=null;this.src='https://placehold.co/160x160/1e293b/94a3b8?text=Yacht';"
        />
        <div style="min-width:0; flex:1;">
          <p style="margin:0; font-size:14px; font-weight:800; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(name)}</p>
          ${specsLine ? `<p style="margin:2px 0 0; font-size:11.5px; color:#475569; font-weight:600;">${escapeHtml(specsLine)}</p>` : ''}
          ${startingPrice ? `<p style="margin:2px 0 0; font-size:11.5px; color:#455f88; font-weight:800;">Starting @ ${escapeHtml(startingPrice)}</p>` : ''}
        </div>
      </div>

      <div class="yrsf-share-grid">
        <a href="${escapeHtml(whatsappFriendHref)}" target="_blank" rel="noopener noreferrer" class="yrsf-share-option" id="yrsf-share-wa-friend">
          <span class="yrsf-share-icon-pill" style="background:#dcfce7; color:#15803d;">
            <span class="material-symbols-outlined" style="font-size:18px;">chat</span>
          </span>
          <span>WhatsApp</span>
        </a>

        <a href="${escapeHtml(smsHref)}" class="yrsf-share-option" id="yrsf-share-sms">
          <span class="yrsf-share-icon-pill" style="background:#e0f2fe; color:#0369a1;">
            <span class="material-symbols-outlined" style="font-size:18px;">sms</span>
          </span>
          <span>Text / iMessage</span>
        </a>

        <a href="${escapeHtml(emailHref)}" class="yrsf-share-option" id="yrsf-share-email">
          <span class="yrsf-share-icon-pill" style="background:#f1f5f9; color:#334155;">
            <span class="material-symbols-outlined" style="font-size:18px;">mail</span>
          </span>
          <span>Email</span>
        </a>

        <button type="button" class="yrsf-share-option" id="yrsf-share-more-btn">
          <span class="yrsf-share-icon-pill" style="background:#ede9fe; color:#6d28d9;">
            <span class="material-symbols-outlined" style="font-size:18px;">${hasNativeShare ? 'ios_share' : 'content_copy'}</span>
          </span>
          <span>${hasNativeShare ? 'More Apps...' : 'Copy Message'}</span>
        </button>
      </div>

      <div class="yrsf-share-link-bar">
        <span class="material-symbols-outlined" style="font-size:16px; color:#64748b; flex-shrink:0;">link</span>
        <span class="yrsf-share-link-text" title="${escapeHtml(url)}">${escapeHtml(displayUrl)}</span>
        <button type="button" class="yrsf-share-copy-btn" id="yrsf-share-copy-link-btn">
          <span class="material-symbols-outlined" style="font-size:15px;">content_copy</span>
          <span id="yrsf-share-copy-label">Copy Link</span>
        </button>
      </div>
    </div>
  `;

  const closeShareModal = () => {
    backdrop.classList.remove('open');
    setTimeout(() => {
      backdrop.classList.add('hidden');
    }, 180);
  };

  backdrop.classList.remove('hidden');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
    });
  });

  backdrop.querySelector('#yrsf-share-close-btn')?.addEventListener('click', closeShareModal);
  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeShareModal();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', onKeyDown);
      closeShareModal();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  const copyBtn = backdrop.querySelector('#yrsf-share-copy-link-btn');
  const copyLabel = backdrop.querySelector('#yrsf-share-copy-label');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const ok = await copyToClipboard(url);
      if (ok) {
        copyBtn.classList.add('copied');
        if (copyLabel) copyLabel.textContent = 'Copied!';
        showToast('Yacht link copied to clipboard!', 'success');
        setTimeout(() => {
          copyBtn.classList.remove('copied');
          if (copyLabel) copyLabel.textContent = 'Copy Link';
        }, 2200);
      }
    };
  }

  const moreBtn = backdrop.querySelector('#yrsf-share-more-btn');
  if (moreBtn) {
    moreBtn.onclick = async () => {
      if (hasNativeShare) {
        try {
          await navigator.share({ title, text: shortText, url });
          closeShareModal();
        } catch (err) {
          if (err && err.name !== 'AbortError') {
            const ok = await copyToClipboard(url);
            if (ok) showToast('Yacht link copied to clipboard!', 'success');
          }
        }
      } else {
        const ok = await copyToClipboard(fullMessage);
        if (ok) {
          showToast('Share message & link copied!', 'success');
        }
      }
    };
  }
}
