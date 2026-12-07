/**
 * YRSF — Footer Component
 * Renders the 4-column footer matching the approved design.
 */

import { $, escapeHtml } from '../utils/dom.js';

function getCachedFooterLogo() {
  try {
    const raw = localStorage.getItem('yrsf_settings');
    if (raw && raw !== 'undefined' && raw !== 'null') {
      const s = JSON.parse(raw);
      if (s?.logo_desktop?.value) return s.logo_desktop.value;
    }
  } catch (e) {}
  return '/img/logo-wide.png';
}

/** Render the footer HTML */
export function renderFooter() {
  const year = new Date().getFullYear();
  const logoSrc = getCachedFooterLogo();

  return `
    <footer class="bg-secondary text-on-secondary mt-xl">
      <div class="w-full py-xl px-lg grid grid-cols-1 md:grid-cols-4 gap-lg max-w-container-max mx-auto">
        <div class="space-y-md">
          <div class="font-headline-md text-headline-md font-bold text-on-secondary flex items-center gap-2" id="footer-logo" data-logo-src="${escapeHtml(logoSrc)}">
            <img src="${escapeHtml(logoSrc)}" alt="YRSF Logo" loading="lazy" decoding="async" class="h-10 w-auto object-contain brightness-0 invert" />
          </div>
          <p class="font-body-md text-on-secondary opacity-80 max-w-xs">Miami's premier boat rental company. Providing professional charters and unforgettable memories since 2018.</p>
        </div>
        <div class="space-y-md">
          <h4 class="font-label-md text-secondary-fixed font-bold uppercase tracking-widest">Our Fleet</h4>
          <ul class="space-y-2 font-body-md">
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/ourfleet?sort=price_asc">Affordable Boats</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/luxury-yachts">Luxury Yachts</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/bachelor-bachelorette">Party Vessels</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/ourfleet">All Vessels</a></li>
          </ul>
        </div>
        <div class="space-y-md">
          <h4 class="font-label-md text-secondary-fixed font-bold uppercase tracking-widest">Marinas</h4>
          <ul class="space-y-2 font-body-md">
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/map">Miami River</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/map">Miami Beach</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/map">Coconut Grove</a></li>
            <li><a class="text-on-secondary opacity-80 hover:opacity-100 transition-opacity" href="/map">Haulover</a></li>
          </ul>
        </div>
        <div class="space-y-md">
          <h4 class="font-label-md text-secondary-fixed font-bold uppercase tracking-widest">Connect</h4>
          <ul class="space-y-3 font-body-md">
            <li class="flex items-center gap-2"><span class="material-symbols-outlined text-sm">call</span> <a href="tel:3059902192" class="hover:underline">305-990-2192</a></li>
            <li class="flex items-center gap-2"><span class="material-symbols-outlined text-sm">mail</span> <a href="mailto:pay@sfyachtrentals.com" class="hover:underline">pay@sfyachtrentals.com</a></li>
          </ul>
        </div>
      </div>
      <div class="max-w-container-max mx-auto px-lg py-md border-t border-white/10 flex flex-col md:flex-row justify-between items-center gap-md">
        <p class="font-body-md text-on-secondary opacity-60">&copy; ${year} Yacht Rentals of South Florida. All rights reserved.</p>
        <div class="flex flex-wrap items-center gap-lg font-caption text-caption opacity-60">
          <a class="hover:opacity-100" href="/list-your-boat">List Your Yacht</a>
          <a class="hover:opacity-100" href="/blog">Blog</a>
          <a href="/admin/index.html" class="hover:opacity-100 flex items-center gap-1">
            <span class="material-symbols-outlined text-[16px]">admin_panel_settings</span> Admin
          </a>
        </div>
      </div>
    </footer>
  `;
}

/** Initialize the footer: render and inject */
export function initFooter() {
  const container = $('#footer-container');
  if (container) {
    container.innerHTML = renderFooter();
  } else {
    document.body.insertAdjacentHTML('beforeend', renderFooter());
  }

  // Quietly sync custom logo if updated
  import('../services/settings.js').then(async ({ getPublicSettings }) => {
    try {
      const settings = await getPublicSettings();
      const desktopLogo = settings.logo_desktop?.value;

      const logoContainer = $('#footer-logo');
      if (logoContainer && desktopLogo && logoContainer.getAttribute('data-logo-src') !== desktopLogo) {
        logoContainer.setAttribute('data-logo-src', desktopLogo);
        logoContainer.innerHTML = `<img src="${escapeHtml(desktopLogo)}" alt="YRSF Logo" loading="lazy" decoding="async" class="h-10 w-auto object-contain brightness-0 invert" />`;
      }
    } catch (err) {
      console.error('Failed to load footer logo:', err);
    }
  }).catch(() => {});
}
