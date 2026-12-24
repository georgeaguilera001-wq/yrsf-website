/**
 * YRSF — Boat Detail Page Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { initToastContainer, showToast } from '../components/toast.js';
import { getBoatBySlug, getBoats } from '../services/boats.js';
import { peekCachedFleetBundle } from '../services/fleet-bootstrap.js';
import { renderImageGallery, openLightbox } from '../components/image-gallery.js';
import { renderBoatCard, initBoatCards } from '../components/boat-card.js?v=20261223v2335';
import { BOAT_TIER_META, resolveBoatTier } from '../utils/boat-tiers.js';
import { showBoatLocationMap } from '../components/location-map-modal.js';
import { initLazyLoading } from '../utils/lazy-load.js';
import { formatPrice, escapeHtml, getUrlParam, $ } from '../utils/dom.js';
import { isFavorite, toggleFavorite } from '../utils/favorites.js';
import { contactOnWhatsApp, openShareBoatModal } from '../utils/share.js?v=20261222v1335';
import { updateMetaTags, generateBoatSchema, injectSchema } from '../utils/seo.js';
import { supabase } from '../config/supabase.js';
import { openInquiryModal } from '../components/inquiry-modal.js';
import {
  openInstantBookModal,
  fetchBoatInstantAvailability,
  computeAvailableStartTimes,
  getAvailableDurationsForBoat,
  checkAndShowInstantPaymentConfirmation,
  getMiamiNowParts,
  minsToTimeStr,
  isDec31Date,
  isNyeFireworksTime,
  calculateClientInstantPricing,
  NYE_FIREWORKS_MULTIPLIER
} from '../components/instant-book-modal.js';

async function initBoatDetailPage() {
  initNavbar('boats');
  initFooter();
  initToastContainer();
  checkAndShowInstantPaymentConfirmation();

  window.__showBoatLocationMap = (name, address) => showBoatLocationMap(name, address);

  // Get slug from URL: /boats/55ft-azimut or ?slug=55ft-azimut or SSR injected slug
  let slug = getUrlParam('slug') || window.INJECTED_BOAT_SLUG || '';
  if (!slug) {
    // Try to parse from path: /boats/55ft-azimut
    const pathParts = window.location.pathname.split('/').filter(Boolean);
    if (pathParts[0] === 'boats' && pathParts[1]) {
      slug = pathParts[1];
    }
  }

  if (!slug) {
    window.location.href = '/ourfleet';
    return;
  }

  // Instant 0ms hero preview if visitor already loaded fleet bundle on homepage / catalog
  try {
    const cachedBundle = peekCachedFleetBundle();
    const cachedBoat = cachedBundle?.boats?.find(b => b.slug === slug);
    if (cachedBoat) {
      const bc = $('#breadcrumb-name');
      if (bc) bc.textContent = cachedBoat.name;
      const nm = $('#boat-name');
      if (nm) nm.textContent = cachedBoat.name;
      const gal = $('#image-gallery');
      if (gal && Array.isArray(cachedBoat.boat_images) && cachedBoat.boat_images.length > 0) {
        gal.innerHTML = renderImageGallery(cachedBoat.boat_images);
        initLazyLoading();
      }
    }
  } catch {}

  try {
    const boat = await getBoatBySlug(slug);

    if (!boat) {
      show404();
      return;
    }

    populateBoatDetail(boat);
    loadSimilarBoats(boat.id, boat.length_ft);
    initLazyLoading();
  } catch (error) {
    console.error('Error loading boat:', error);
    show404();
  }
}

function show404() {
  const main = $('main');
  if (main) {
    main.innerHTML = `
      <div class="text-center py-xl">
        <span class="material-symbols-outlined text-[64px] text-outline-variant mb-4 block">sailing</span>
        <h1 class="font-headline-lg text-headline-lg text-on-surface mb-4">Yacht Not Found</h1>
        <p class="font-body-lg text-body-lg text-on-surface-variant mb-8">This yacht may no longer be available.</p>
        <a href="/ourfleet" class="bg-secondary text-on-secondary px-8 py-3 rounded-lg font-label-md hover:opacity-90 transition-all inline-flex items-center gap-2">
          <span class="material-symbols-outlined">arrow_back</span> Browse All Yachts
        </a>
      </div>
    `;
  }
}

async function loadSimilarBoats(boatId, boatLength) {
  try {
    const { data: allBoats } = await getBoats({ 
      minLength: boatLength ? boatLength - 5 : null,
      maxLength: boatLength ? boatLength + 5 : null,
      limit: 15 
    });
    
    const similarBoats = allBoats
      .filter(b => b.id !== boatId && b.primary_image_url && b.primary_image_url !== 'https://placehold.co/600x400/1e293b/94a3b8?text=No+Photo')
      .sort((a, b) => Math.abs(a.length_ft - boatLength) - Math.abs(b.length_ft - boatLength))
      .slice(0, 8);
    
    const similarSection = $('#similar-boats-section');
    const similarGrid = $('#similar-boats-grid');
    
    if (similarSection && similarGrid && similarBoats.length > 0) {
      similarGrid.innerHTML = similarBoats.map(b => `
        <div class="w-[55vw] md:w-[230px] shrink-0 snap-start flex flex-col">
          ${renderBoatCard(b, { showDescription: false })}
        </div>
      `).join('');
      
      similarSection.classList.remove('hidden');
      initBoatCards(similarGrid);
      initLazyLoading();
      
      let scrollInterval = null;
      let scrollDir = 0;
      similarGrid.addEventListener('mousemove', (e) => {
        const rect = similarGrid.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const edgeSize = 150;
        const nextDir = x > rect.width - edgeSize ? 1 : (x < edgeSize ? -1 : 0);
        if (nextDir === scrollDir) return;
        scrollDir = nextDir;
        clearInterval(scrollInterval);
        scrollInterval = null;
        if (scrollDir !== 0) {
          scrollInterval = setInterval(() => { similarGrid.scrollBy({ left: 4 * scrollDir, behavior: 'auto' }); }, 16);
        }
      });
      
      similarGrid.addEventListener('mouseleave', () => {
        scrollDir = 0;
        clearInterval(scrollInterval);
        scrollInterval = null;
      });
    }
  } catch (err) {
    console.error('Failed to load similar boats:', err);
  }
}

function populateBoatDetail(boat) {
  const images = boat.boat_images || [];
  const prices = boat.boat_prices || [];
  const amenities = boat.boat_amenities || [];
  const specs = boat.boat_specs || [];

  // --- SEO ---
  updateMetaTags({
    title: boat.seo_title || `${boat.name} | Yacht Charter Miami | YRSF`,
    description: boat.seo_description || boat.short_description || '',
    keywords: boat.seo_keywords || '',
    ogImage: images[0]?.url || '',
    canonicalUrl: `${window.location.origin}/boats/${boat.slug}`
  });
  injectSchema(generateBoatSchema(boat, prices, images));

  // --- Breadcrumb ---
  const breadcrumb = $('#breadcrumb-name');
  if (breadcrumb) breadcrumb.textContent = boat.name;

  // --- Image Gallery ---
  const galleryEl = $('#image-gallery');
  if (galleryEl) {
    galleryEl.innerHTML = renderImageGallery(images);

    // Click to open lightbox
    galleryEl.querySelectorAll('.gallery-image').forEach(el => {
      el.addEventListener('click', () => {
        const index = parseInt(el.dataset.index, 10) || 0;
        openLightbox(images, index);
      });
    });
  }

  // View all photos button
  const viewPhotosBtn = $('#view-photos-btn');
  if (viewPhotosBtn) {
    viewPhotosBtn.addEventListener('click', () => {
      if (boat.photo_link) {
        let link = boat.photo_link;
        if (!link.startsWith('http')) {
          link = 'https://' + link;
        }
        window.open(link, '_blank');
      } else {
        openLightbox(images, 0);
      }
    });
  }

  // --- Boat Name, Tier Badge & Location ---
  const nameEl = $('#boat-name');
  if (nameEl) {
    nameEl.textContent = boat.name;
    const tierId = resolveBoatTier(boat);
    const tierMeta = BOAT_TIER_META[tierId] || BOAT_TIER_META.premium;
    const existingBadge = document.getElementById('detail-tier-badge-wrap');
    if (existingBadge) existingBadge.remove();
    nameEl.insertAdjacentHTML(
      'beforebegin',
      `<div id="detail-tier-badge-wrap" class="mb-2">
        <a href="/ourfleet?tier=${encodeURIComponent(tierId)}" class="detail-tier-pill detail-tier-${tierId}" title="Browse all ${escapeHtml(tierMeta.label)} yachts">
          <span class="material-symbols-outlined">${tierMeta.icon}</span>
          <span>${escapeHtml(tierMeta.label)} Category</span>
        </a>
      </div>`
    );
  }

  const locationEl = $('#boat-location');
  if (locationEl && boat.location) {
    locationEl.innerHTML = `
      <button type="button" id="detail-location-map-btn" class="flex items-center gap-1.5 hover:text-secondary transition-colors cursor-pointer text-left max-w-full whitespace-nowrap overflow-hidden">
        <span class="material-symbols-outlined text-[16px] md:text-[20px] shrink-0">location_on</span>
        <span class="whitespace-nowrap overflow-hidden">${escapeHtml(boat.location)}</span>
      </button>
    `;
    document.getElementById('detail-location-map-btn')?.addEventListener('click', () => {
      showBoatLocationMap(boat.name || 'Yacht', boat.location);
    });
  }
  // --- Quick Specs ---
  const quickSpecs = $('#quick-specs');
  if (quickSpecs) {
    const specItems = [
      { icon: 'straighten', label: 'Length', value: `${boat.length_ft}ft` },
      { icon: 'group', label: 'Capacity', value: `${boat.capacity} guests` },
      boat.cabins ? { icon: 'bed', label: 'Cabins', value: `${boat.cabins}` } : null,
      boat.year ? { icon: 'calendar_today', label: 'Year', value: `${boat.year}` } : null
    ].filter(Boolean);

    quickSpecs.innerHTML = specItems.map(s => `
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-secondary">${s.icon}</span>
        <div>
          <p class="text-caption text-on-surface-variant">${s.label}</p>
          <p class="font-label-md text-label-md text-on-surface">${s.value}</p>
        </div>
      </div>
    `).join('') + `
      <button type="button" onclick="document.getElementById('pricing-card-container').scrollIntoView({behavior: 'smooth'})" class="lg:hidden ml-auto bg-secondary text-on-secondary px-4 py-2 rounded-lg font-label-md text-label-md font-bold hover:opacity-90 transition-all flex items-center justify-center shadow-sm">
        Charter Rates
      </button>
    `;
  }

  // --- Tab Content ---
  // Overview
  const overviewTab = $('#tab-overview');
  if (overviewTab) {
    let desc = boat.description || boat.short_description || '<p>No description available.</p>';
    if (desc && !/<[a-z][\s\S]*>/i.test(desc)) {
      desc = desc.split(/\n\s*\n/).map(p => `<p class="mb-4">${p.replace(/\n/g, '<br>')}</p>`).join('');
    }
    overviewTab.innerHTML = desc;
  }

  // Specifications
  const specsTab = $('#tab-specs');
  if (specsTab) {
    if (specs.length > 0) {
      specsTab.innerHTML = `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${specs.map(s => `
            <div class="flex items-center gap-3 p-4 bg-surface-container-low rounded-lg">
              ${s.icon ? `<span class="material-symbols-outlined text-secondary">${escapeHtml(s.icon)}</span>` : ''}
              <div>
                <p class="text-caption text-on-surface-variant">${escapeHtml(s.label)}</p>
                <p class="font-label-md text-label-md text-on-surface">${escapeHtml(s.value)}</p>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    } else {
      specsTab.innerHTML = '<p class="text-on-surface-variant">Specifications coming soon.</p>';
    }
  }

  // Amenities
  const amenitiesTab = $('#tab-amenities');
  if (amenitiesTab) {
    if (amenities.length > 0) {
      amenitiesTab.innerHTML = `
        <div class="grid grid-cols-2 md:grid-cols-3 gap-4">
          ${amenities.map(a => `
            <div class="flex items-center gap-3 p-4 bg-surface-container-low rounded-lg">
              <span class="material-symbols-outlined text-secondary">${escapeHtml(a.icon || 'check_circle')}</span>
              <span class="font-body-md text-body-md text-on-surface">${escapeHtml(a.name)}</span>
            </div>
          `).join('')}
        </div>
      `;
    } else {
      amenitiesTab.innerHTML = '<p class="text-on-surface-variant">Amenities list coming soon.</p>';
    }
  }

  const hasLiveIcal = Boolean(boat.has_live_ical || (boat.ical_feed_url && boat.ical_feed_url.trim().length > 0));
  const hasBookablePricing =
    (Array.isArray(prices) && prices.length > 0) ||
    parseFloat(boat.boat_hourly_rate) > 0 ||
    parseFloat(boat.captain_hourly_rate) > 0;
  const liveSnapPromise = (hasLiveIcal && hasBookablePricing)
    ? fetchBoatInstantAvailability(boat)
    : Promise.resolve(null);

  // --- Customer-Facing Live Availability & Demand Calendar ---
  async function renderAvailabilityCalendar(boat) {
    const availTab = $('#tab-availability');
    if (!availTab) return;

    let dailyEventsMap = new Map();
    let liveSnap = null;

    if (hasLiveIcal && hasBookablePricing) {
      try {
        liveSnap = await liveSnapPromise;
      } catch (err) {
        console.warn('Could not load live instant availability snapshot:', err);
      }
    }

    const isInstantBookable = Boolean(liveSnap && liveSnap.instantBookable);

    if (!isInstantBookable) {
      try {
        const quotedName = `"${String(boat.name || '').replace(/"/g, '\\"')}"`;
        const [bookingsRes, settingRes] = await Promise.all([
          supabase
            .from('bookings')
            .select('booking_date, start_time, status')
            .or(`boat_id.eq.${boat.id},boat_name.ilike.${quotedName}`)
            .in('status', ['confirmed', 'completed']),
          supabase
            .from('site_settings')
            .select('value')
            .eq('key', 'cached_ical_events')
            .single()
        ]);

        (bookingsRes.data || []).forEach(b => {
          if (b.booking_date) {
            const dStr = b.booking_date.split('T')[0];
            if (!dailyEventsMap.has(dStr)) dailyEventsMap.set(dStr, []);
            dailyEventsMap.get(dStr).push({
              time: b.start_time || 'Charter Window',
              source: 'Charter Booking'
            });
          }
        });

        const icalEvents = Array.isArray(settingRes.data?.value) ? settingRes.data.value : [];
        icalEvents.forEach(ev => {
          if (ev.boat_id === boat.id || (ev.boat_name && ev.boat_name.toLowerCase() === (boat.name || '').toLowerCase())) {
            if (ev.booking_date) {
              const dStr = ev.booking_date.split('T')[0];
              if (!dailyEventsMap.has(dStr)) dailyEventsMap.set(dStr, []);
              dailyEventsMap.get(dStr).push({
                time: ev.start_time || 'Charter Event',
                source: ev.source_label || 'iCal Sync'
              });
            }
          }
        });
      } catch (err) {
        console.warn('Could not fetch iCal events for availability calendar:', err);
      }
    }

    const durations = getAvailableDurationsForBoat(boat);
    const defaultDurObj =
      durations.find(d => d.isPopular) ||
      durations.find(d => d.hours === 4) ||
      durations[0];

    const miamiNow = getMiamiNowParts();
    let currentMonth = miamiNow.month - 1;
    let currentYear = miamiNow.year;
    let selectedDateStr = null;
    let selectedSlot = 'Morning (10:00 AM)';
    let selectedDurationHrs = defaultDurObj ? defaultDurObj.hours : 4;
    let selectedStartTime = null;

    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    function drawCalendar() {
      const firstDay = new Date(currentYear, currentMonth, 1).getDay();
      const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
      const todayStr = getMiamiNowParts().dateStr;

      let daysHtml = '';
      for (let i = 0; i < firstDay; i++) {
        daysHtml += `<div class="p-1 md:p-2 bg-surface-container-lowest/30 rounded-lg"></div>`;
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const y = currentYear;
        const m = String(currentMonth + 1).padStart(2, '0');
        const d = String(day).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;

        const isPast = dateStr < todayStr;
        const isSelected = selectedDateStr === dateStr;

        let statusBadge = '';
        let hasDemandDot = false;
        let cellClasses = 'p-1.5 md:p-2.5 rounded-lg md:rounded-xl border flex flex-col justify-between min-h-[56px] md:min-h-[70px] transition-all ';

        if (isPast) {
          cellClasses += 'bg-surface-container-lowest/50 border-outline-variant/40 opacity-40 cursor-not-allowed';
          statusBadge = `<span class="text-[10px] text-on-surface-variant font-medium">Past</span>`;
        } else if (!isInstantBookable) {
          cellClasses += isSelected
            ? 'bg-amber-500/10 border-amber-600 ring-2 ring-amber-500 cursor-pointer shadow-sm'
            : 'bg-surface-container-lowest hover:bg-amber-50/50 border-outline-variant cursor-pointer';
          statusBadge = `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100/90 text-amber-900 border border-amber-300/70 block text-center truncate" title="This boat requires concierge booking confirmation">Request Only</span>`;
        } else {
          const dayBlocks = (liveSnap?.blockedByDate && liveSnap.blockedByDate[dateStr]) || [];
          const slotEval = computeAvailableStartTimes({
            snapshot: liveSnap,
            dateStr,
            durationHours: selectedDurationHrs
          });
          const openCount = slotEval.openSlots.length;
          const blockCount = dayBlocks.length;

          if (slotEval.isAllDayBlocked || (openCount === 0 && !(dateStr === todayStr && slotEval.hasShortNoticeFiltered && blockCount === 0))) {
            cellClasses += isSelected
              ? 'bg-red-50 border-red-400 ring-2 ring-red-400 cursor-pointer shadow-sm'
              : 'bg-red-50 hover:bg-red-100 border-red-200 cursor-pointer';
            statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 border border-red-200 block text-center truncate">Booked</span>`;
          } else if (openCount === 0 && dateStr === todayStr && slotEval.hasShortNoticeFiltered) {
            cellClasses += isSelected
              ? 'bg-amber-500/15 border-amber-600 ring-2 ring-amber-500 cursor-pointer shadow-sm'
              : 'bg-amber-50/80 hover:bg-amber-100/90 border-amber-300/80 cursor-pointer';
            statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300/70 block text-center truncate">Same-Day</span>`;
          } else if (blockCount > 0) {
            hasDemandDot = true;
            cellClasses += isSelected
              ? 'bg-amber-500/15 border-amber-600 ring-2 ring-amber-500 cursor-pointer shadow-sm'
              : 'bg-amber-50/80 hover:bg-amber-100/90 border-amber-300/80 cursor-pointer shadow-2xs';
            statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-200/90 text-amber-950 border border-amber-400 block text-center truncate" title="${openCount} departure times open (${blockCount} existing charter)">${openCount}<span class="hidden md:inline"> Open</span></span>`;
          } else {
            cellClasses += isSelected
              ? 'bg-secondary/10 border-secondary ring-2 ring-secondary cursor-pointer shadow-sm'
              : 'bg-surface-container-lowest hover:bg-surface-container border-outline-variant cursor-pointer';
            statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300/70 block text-center truncate">Open</span>`;
          }
        }

        daysHtml += `
          <div class="${cellClasses}" ${!isPast ? `data-calendar-date="${dateStr}"` : ''}>
            <div class="flex items-center justify-between">
              <span class="font-bold text-sm ${isPast ? 'text-on-surface-variant' : 'text-on-surface'}">${day}</span>
              ${hasDemandDot && !isPast ? `<span class="w-2 h-2 rounded-full bg-amber-600 animate-pulse" title="Partial Day Booked"></span>` : ''}
            </div>
            <div class="mt-2">${statusBadge}</div>
          </div>
        `;
      }

      const selectedDayEvents = selectedDateStr ? (dailyEventsMap.get(selectedDateStr) || []) : [];
      let selectedInstantEval = null;
      let selectedDayBlocks = [];

      if (isInstantBookable && selectedDateStr) {
        selectedDayBlocks = (liveSnap?.blockedByDate && liveSnap.blockedByDate[selectedDateStr]) || [];
        selectedInstantEval = computeAvailableStartTimes({
          snapshot: liveSnap,
          dateStr: selectedDateStr,
          durationHours: selectedDurationHrs
        });
        if (selectedInstantEval.openSlots.length > 0) {
          const stillValid = selectedInstantEval.openSlots.some(s => s.startTime === selectedStartTime);
          if (!stillValid) {
            const defSlot =
              selectedInstantEval.openSlots.find(s => s.startTime === '11:00 AM') ||
              selectedInstantEval.openSlots.find(s => s.startTime === '10:00 AM') ||
              selectedInstantEval.openSlots[0];
            selectedStartTime = defSlot.startTime;
          }
        } else {
          selectedStartTime = null;
        }
      }

      const blockedWindowsLabels = selectedDayBlocks.map(blk => {
        if (blk.isAllDay) return 'Full Day Reserved';
        return `${minsToTimeStr(blk.startMins)} – ${minsToTimeStr(blk.endMins)}`;
      });

      availTab.innerHTML = `
        <div class="bg-surface-container-lowest border border-outline-variant rounded-2xl p-3 md:p-5 shadow-sm">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 pb-4 border-b border-outline-variant">
            <div>
              <h3 class="font-headline font-bold text-xl text-on-surface flex items-center gap-2">
                ${isInstantBookable ? 'Live Schedule &amp; Instant Online Booking' : 'Charter Schedule &amp; Concierge Request'}
              </h3>
              <p class="text-sm text-on-surface-variant">${isInstantBookable ? `Real-time calendar synced for the ${escapeHtml(boat.name)} &bull; Pick any open date &amp; time to book online` : `Select your preferred charter date for the ${escapeHtml(boat.name)} to check availability with our team`}</p>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" id="cal-prev-btn" class="p-2 rounded-lg border border-outline-variant hover:bg-surface-container text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">chevron_left</span>
              </button>
              <span class="font-bold text-base px-3 min-w-[150px] text-center">${monthNames[currentMonth]} ${currentYear}</span>
              <button type="button" id="cal-next-btn" class="p-2 rounded-lg border border-outline-variant hover:bg-surface-container text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">chevron_right</span>
              </button>
            </div>
          </div>

          ${!isInstantBookable ? `
            <div class="mb-5 p-3.5 bg-amber-50 border-2 border-amber-300 rounded-xl flex items-start gap-3 text-amber-950 shadow-xs animate-in fade-in duration-300">
              <span class="material-symbols-outlined text-amber-600 text-xl shrink-0 mt-0.5">info</span>
              <div class="text-xs">
                <p class="font-bold text-sm">This yacht requires a quick availability check before booking</p>
                <p class="mt-1 text-amber-900/90 leading-relaxed">Select your desired date below to send a charter request or message our concierge directly on WhatsApp.</p>
              </div>
            </div>
          ` : `
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div class="flex flex-wrap items-center gap-4 text-xs font-medium text-on-surface-variant">
                <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span> Open for Instant Booking</span>
                <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span> Partial Day Open</span>
                <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-red-500 inline-block"></span> Fully Booked</span>
              </div>
              <div class="flex items-center gap-1.5">
                <span class="text-[11px] font-bold text-on-surface-variant">Duration:</span>
                ${durations.map(d => `
                  <button type="button" class="cal-dur-btn px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${selectedDurationHrs === d.hours ? 'bg-secondary text-on-secondary shadow-sm' : 'bg-surface-container-low border border-outline-variant text-on-surface hover:bg-surface-container'}" data-dur="${d.hours}">${d.hours}h</button>
                `).join('')}
              </div>
            </div>
          `}

          <!-- Day Names -->
          <div class="grid grid-cols-7 gap-1 md:gap-2 mb-1 md:mb-2">
            ${dayNames.map(name => `<div class="text-center text-[10px] md:text-xs font-bold text-on-surface-variant py-1">${name}</div>`).join('')}
          </div>

          <!-- Calendar Grid -->
          <div class="grid grid-cols-7 gap-1 md:gap-2">
            ${daysHtml}
          </div>

          <!-- Interactive Slot & Booking Panel -->
          ${selectedDateStr ? (isInstantBookable ? `
            <div class="mt-6 pt-6 border-t border-outline-variant bg-surface-container-low/60 rounded-xl p-4 flex flex-col gap-4 animate-in fade-in duration-200">
              <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <p class="text-xs text-on-surface-variant uppercase tracking-wider font-bold">Selected Charter Date &bull; ${selectedDurationHrs} Hours</p>
                  <p class="text-lg font-bold text-on-surface">${new Date(selectedDateStr + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                </div>
                ${blockedWindowsLabels.length > 0 ? `
                  <div class="bg-amber-100/90 border border-amber-300 rounded-lg px-3 py-2 text-xs text-amber-950 font-medium">
                    <span class="font-bold">Reserved Windows:</span> ${blockedWindowsLabels.map(lbl => `[${escapeHtml(lbl)}]`).join(' ')}
                  </div>
                ` : `
                  <span class="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-full text-xs font-bold self-start">
                    <span class="material-symbols-outlined text-[14px]">bolt</span> All Departure Times Open
                  </span>
                `}
              </div>

              ${selectedInstantEval && selectedInstantEval.openSlots.length > 0 ? (() => {
                const isSelectedDec31 = isDec31Date(selectedDateStr);
                const isSelectedNye6pm = Boolean(selectedStartTime && isNyeFireworksTime(selectedDateStr, selectedStartTime));
                const liveSlotPricing = selectedStartTime
                  ? calculateClientInstantPricing(boat, selectedDateStr, selectedDurationHrs, [], selectedStartTime)
                  : null;
                return `
                <div>
                  <p class="text-xs font-bold text-on-surface mb-2">Choose Available Departure Time (${selectedDurationHrs}-Hour Charter):</p>
                  <div class="flex flex-wrap items-center gap-2">
                    ${selectedInstantEval.openSlots.map(slot => {
                      const slotIsNye = isNyeFireworksTime(selectedDateStr, slot.startTime);
                      const isActive = selectedStartTime === slot.startTime;
                      const btnClasses = isActive
                        ? (slotIsNye ? 'bg-amber-600 text-white shadow-sm' : 'bg-emerald-600 text-white shadow-sm')
                        : (slotIsNye ? 'bg-amber-50 border border-amber-400 text-amber-950 hover:bg-amber-100' : 'bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container');
                      return `
                      <button type="button" class="cal-instant-slot-btn px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${btnClasses}" data-start-time="${escapeHtml(slot.startTime)}">
                        ${escapeHtml(slot.startTime)}${slotIsNye ? ' 🎆 5×' : ''}
                      </button>
                      `;
                    }).join('')}
                  </div>
                  <p class="text-[10.5px] text-on-surface-variant mt-2">30-minute turnaround buffer &amp; 6-hour minimum notice automatically applied.</p>
                </div>

                ${isSelectedDec31 ? `
                  <div class="p-3 rounded-xl border ${isSelectedNye6pm ? 'bg-amber-50 border-amber-400 text-amber-950' : 'bg-surface-container-lowest border-outline-variant text-on-surface'} text-xs flex items-start gap-2.5">
                    <span class="text-base leading-none mt-0.5">🎆</span>
                    <div>
                      <p class="font-bold">${isSelectedNye6pm ? `New Year's Eve Fireworks Show Rate Active (${NYE_FIREWORKS_MULTIPLIER}× Regular Price)` : `December 31st Pricing Rule`}</p>
                      <p class="mt-0.5 text-[11px] opacity-90">${isSelectedNye6pm ? `Departures from 6:00 PM onward on Dec 31st are ${NYE_FIREWORKS_MULTIPLIER}× regular charter rates for the NYE Fireworks Show.` : `Daytime departures before 6:00 PM use regular charter rates. Departures from 6:00 PM onward (Fireworks Show) are ${NYE_FIREWORKS_MULTIPLIER}× regular price.`}</p>
                    </div>
                  </div>
                ` : ''}

                ${liveSlotPricing ? `
                  <div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-xs">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-bold text-on-surface">${selectedDurationHrs}h @ ${escapeHtml(selectedStartTime)}${isSelectedNye6pm ? ' (🎆 5× NYE Rate)' : ''}:</span>
                      <span class="text-on-surface-variant">Charter + Capt + 7% Tax</span>
                    </div>
                    <div class="font-bold text-on-surface">
                      Total: $${liveSlotPricing.totalPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} &bull; <span class="text-emerald-700">50% Deposit: $${liveSlotPricing.depositAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                ` : ''}

                <div class="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-outline-variant">
                  <button type="button" id="cal-instant-book-btn" class="w-full sm:w-auto bg-emerald-600 hover:opacity-90 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer">
                    <span class="material-symbols-outlined text-[18px]">bolt</span>
                    Book ${escapeHtml(selectedStartTime || '')} Online (${liveSlotPricing ? `$${liveSlotPricing.depositAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ` : '50% '}Deposit)
                  </button>
                  <button type="button" id="cal-book-whatsapp-btn" class="w-full sm:w-auto bg-surface-container hover:bg-surface-container-high text-on-surface px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5">
                    <span class="material-symbols-outlined text-[16px]">chat</span> Ask a Question First
                  </button>
                </div>
              `;
              })() : `
                <div class="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 font-medium">
                  ${selectedInstantEval?.isAllDayBlocked
                    ? `${escapeHtml(boat.name)} is fully booked on this date. Pick another date on the calendar or message our concierge for similar available yachts!`
                    : (selectedDateStr === todayStr && selectedInstantEval?.hasShortNoticeFiltered
                      ? 'Online instant booking requires at least 6 hours advance notice for same-day charters. Message our concierge on WhatsApp for immediate same-day departure options!'
                      : `No ${selectedDurationHrs}-hour windows are open on this date with our 30-minute turnaround buffer. Try a shorter duration above, another date, or message our concierge.`)}
                </div>
                <div class="flex justify-end">
                  <button type="button" id="cal-book-whatsapp-btn" class="w-full sm:w-auto bg-secondary text-on-secondary px-5 py-2.5 rounded-xl font-bold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 shadow-sm">
                    <span class="material-symbols-outlined text-[18px]">chat</span> Ask Concierge on WhatsApp
                  </button>
                </div>
              `}
            </div>
          ` : `
            <div class="mt-6 pt-6 border-t border-outline-variant bg-surface-container-low/60 rounded-xl p-4 flex flex-col gap-4 animate-in fade-in duration-200">
              <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <p class="text-xs text-on-surface-variant uppercase tracking-wider font-bold">Selected Date</p>
                  <p class="text-lg font-bold text-on-surface">${new Date(selectedDateStr + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                </div>
                ${selectedDayEvents.length > 0 ? `
                  <div class="bg-amber-100/90 border border-amber-300 rounded-lg px-3 py-2 text-xs text-amber-950 font-medium">
                    <span class="font-bold">📅 Existing Bookings on this date:</span> ${selectedDayEvents.map(e => `[${escapeHtml(e.time)}]`).join(' ')}
                  </div>
                ` : ''}
              </div>

              <p class="text-xs text-amber-900 font-medium bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                ℹ️ Because this yacht does not have a live self-checkout calendar connected, our concierge will verify open departure times right away upon request.
              </p>

              ${isDec31Date(selectedDateStr) ? `
                <div class="p-3 rounded-xl border ${selectedSlot.includes('6:00 PM') ? 'bg-amber-50 border-amber-400 text-amber-950' : 'bg-surface-container-lowest border-outline-variant text-on-surface'} text-xs flex items-start gap-2.5">
                  <span class="text-base leading-none mt-0.5">🎆</span>
                  <div>
                    <p class="font-bold">${selectedSlot.includes('6:00 PM') ? `New Year's Eve Fireworks Show Rate (${NYE_FIREWORKS_MULTIPLIER}× Regular Price)` : 'December 31st Pricing Notice'}</p>
                    <p class="mt-0.5 text-[11px] opacity-90">Departures before 6:00 PM use regular charter rates. Departures from 6:00 PM onward for the Fireworks Show are <strong>${NYE_FIREWORKS_MULTIPLIER}× the regular charter price</strong>.</p>
                  </div>
                </div>
              ` : ''}

              <div class="flex flex-col md:flex-row items-center justify-between gap-4">
                <div class="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  ${(isDec31Date(selectedDateStr)
                    ? ['Morning (10:00 AM)', 'Afternoon (2:00 PM)', 'Sunset (5:00 PM)', '🎆 NYE Fireworks (6:00 PM+)']
                    : ['Morning (10:00 AM)', 'Afternoon (2:00 PM)', 'Sunset Cruise (5:30 PM)']
                  ).map(slot => `
                    <button type="button" class="slot-select-btn px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${selectedSlot === slot ? 'bg-secondary text-on-secondary shadow-sm' : 'bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container'}" data-slot="${slot}">${slot}</button>
                  `).join('')}
                </div>
                <div class="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  <button type="button" id="cal-request-inquiry-btn" class="w-full sm:w-auto bg-secondary text-on-secondary px-5 py-2.5 rounded-xl font-bold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 shadow-sm whitespace-nowrap">
                    <span class="material-symbols-outlined text-[18px]">calendar_add_on</span> Request to Book
                  </button>
                  <button type="button" id="cal-book-whatsapp-btn" class="w-full sm:w-auto bg-surface-container hover:bg-surface-container-high text-on-surface px-4 py-2.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 whitespace-nowrap">
                    <span class="material-symbols-outlined text-[16px]">chat</span> WhatsApp
                  </button>
                </div>
              </div>
            </div>
          `) : `
            <div class="mt-6 pt-6 border-t border-outline-variant text-center text-sm text-on-surface-variant font-medium">
              ${isInstantBookable
                ? 'Click any open date tile above to choose your departure time and book online with a 50% deposit.'
                : 'Click any date tile above to select your preferred charter window and submit a booking request.'}
            </div>
          `}
        </div>
      `;

      const prevBtn = availTab.querySelector('#cal-prev-btn');
      if (prevBtn) prevBtn.onclick = () => {
        currentMonth--;
        if (currentMonth < 0) { currentMonth = 11; currentYear--; }
        drawCalendar();
      };
      const nextBtn = availTab.querySelector('#cal-next-btn');
      if (nextBtn) nextBtn.onclick = () => {
        currentMonth++;
        if (currentMonth > 11) { currentMonth = 0; currentYear++; }
        drawCalendar();
      };

      availTab.querySelectorAll('[data-calendar-date]').forEach(cell => {
        cell.onclick = () => {
          selectedDateStr = cell.dataset.calendarDate;
          drawCalendar();
        };
      });

      availTab.querySelectorAll('.cal-dur-btn').forEach(dbtn => {
        dbtn.onclick = () => {
          selectedDurationHrs = parseInt(dbtn.dataset.dur, 10) || 4;
          drawCalendar();
        };
      });

      availTab.querySelectorAll('.cal-instant-slot-btn').forEach(sbtn => {
        sbtn.onclick = () => {
          selectedStartTime = sbtn.dataset.startTime;
          drawCalendar();
        };
      });

      availTab.querySelectorAll('.slot-select-btn').forEach(sbtn => {
        sbtn.onclick = () => {
          selectedSlot = sbtn.dataset.slot;
          drawCalendar();
        };
      });

      const calInstantBookBtn = availTab.querySelector('#cal-instant-book-btn');
      if (calInstantBookBtn) {
        calInstantBookBtn.onclick = () => {
          openInstantBookModal({
            boat,
            preselectedDate: selectedDateStr,
            preselectedStartTime: selectedStartTime,
            preselectedDuration: selectedDurationHrs
          });
        };
      }

      const calReqInquiryBtn = availTab.querySelector('#cal-request-inquiry-btn');
      if (calReqInquiryBtn) {
        calReqInquiryBtn.onclick = () => {
          openInquiryModal({
            boatName: boat.name,
            boatId: boat.id,
            preselectedDate: selectedDateStr,
            preselectedSlot: selectedSlot
          });
        };
      }

      // Keep right-hand Charter Rates card synced with selected calendar date & departure time
      if (selectedDateStr && typeof window.__syncDetailPricingCard === 'function') {
        const isNyeActive = isInstantBookable
          ? Boolean(selectedStartTime && isNyeFireworksTime(selectedDateStr, selectedStartTime))
          : Boolean(isDec31Date(selectedDateStr) && selectedSlot && selectedSlot.includes('6:00 PM'));
        window.__syncDetailPricingCard({ dateStr: selectedDateStr, isNyeFireworks: isNyeActive });
      }

      const calBookBtn = availTab.querySelector('#cal-book-whatsapp-btn');
      if (calBookBtn) {
        calBookBtn.onclick = () => {
          const formattedDateObj = new Date(selectedDateStr + 'T12:00:00');
          const dateLabel = formattedDateObj.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
          const timeLabel = isInstantBookable && selectedStartTime ? `${selectedStartTime}, ${selectedDurationHrs} hrs` : selectedSlot;
          const noticeNote = !isInstantBookable ? ' (Request to book)' : '';
          contactOnWhatsApp(boat.name, `Hi! I checked the schedule for the ${boat.name} on ${dateLabel} (${timeLabel})${noticeNote} and would like to ask a quick question.`);
        };
      }
    }

    drawCalendar();
  }

  try {
    renderAvailabilityCalendar(boat);
  } catch (e) {
    console.warn('Calendar init warning:', e);
  }

  // Tab switching
  const tabs = document.querySelectorAll('#detail-tabs button');
  function switchToTab(targetTab) {
    tabs.forEach(t => {
      const active = t.dataset.tab === targetTab;
      t.classList.toggle('text-secondary', active);
      t.classList.toggle('border-b-2', active);
      t.classList.toggle('border-secondary', active);
      t.classList.toggle('text-on-surface-variant', !active);
    });
    ['overview', 'specs', 'amenities', 'availability'].forEach(name => {
      const el = $(`#tab-${name}`);
      if (el) el.classList.toggle('hidden', name !== targetTab);
    });
  }

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      switchToTab(tab.dataset.tab);
    });
  });

  const checkAvailBtn = $('#view-calendar-btn');
  if (checkAvailBtn) {
    checkAvailBtn.addEventListener('click', () => {
      switchToTab('availability');
      const tabsEl = $('#detail-tabs');
      if (tabsEl) tabsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // --- Pricing Tiers & Dynamic Day-of-Week Switcher ---
  const pricingEl = $('#pricing-tiers');
  const daySelectorEl = $('#detail-day-selector');
  if (pricingEl) {
    const captainRate = parseFloat(boat.captain_hourly_rate) || 0;
    const pricingTiers = boat.boat_prices || boat.boat_pricing_tiers || [];
    const dateOverrides = boat.boat_pricing_date_overrides || [];
    const boatRate = parseFloat(boat.boat_hourly_rate) || 0;
    const minDuration = parseInt(boat.minimum_charter_duration) || 4;

    // Check if we have new-style pricing tiers
    const hasNewPricing = pricingTiers.length > 0;
    const hasPricing = hasNewPricing || boatRate > 0 || captainRate > 0;

    if (hasPricing) {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const dayKeys = ['price_mon', 'price_tue', 'price_wed', 'price_thu', 'price_fri', 'price_sat', 'price_sun'];
      const currentDayName = days[(new Date().getDay() + 6) % 7];

      // Check for today's date override
      const todayStr = new Date().toLocaleDateString('sv-SE');
      const todayOverrides = dateOverrides.filter(o => o.override_date === todayStr);

      function getDayCodeForDateStr(dStr) {
        if (!dStr || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return currentDayName;
        const [y, m, d] = dStr.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        if (isNaN(dt.getTime())) return currentDayName;
        return days[(dt.getDay() + 6) % 7] || currentDayName;
      }

      function renderDayPrices(dayCode, opts = {}) {
        const isNyeMode = dayCode === 'NYE' || Boolean(opts.isNyeFireworks);
        const effectiveDateForNye = (opts.dateStr && isDec31Date(opts.dateStr))
          ? opts.dateStr
          : `${new Date().getFullYear()}-12-31`;
        const resolvedDayCode = isNyeMode ? getDayCodeForDateStr(effectiveDateForNye) : dayCode;
        const dayIndex = days.indexOf(resolvedDayCode);
        const dayKey = dayKeys[dayIndex] || 'price_mon';

        const nyeHeaderHtml = isNyeMode ? `
          <div class="mb-2 px-2.5 py-2 bg-amber-50 border border-amber-400 rounded-lg flex items-start gap-2">
            <span class="text-sm leading-none mt-0.5">🎆</span>
            <div class="text-[11px] leading-snug text-amber-950">
              <p class="font-extrabold">Dec 31 Fireworks Show (6:00 PM+): ${NYE_FIREWORKS_MULTIPLIER}× Regular Price</p>
              <p class="opacity-90 mt-0.5">Applies to New Year's Eve departures from 6:00 PM onward. Daytime trips before 6:00 PM use regular ${escapeHtml(resolvedDayCode)} rates.</p>
            </div>
          </div>
        ` : '';

        const nyeFooterHintHtml = !isNyeMode ? `
          <div class="mt-2 px-2.5 py-1.5 bg-amber-50/80 border border-amber-200 rounded-lg flex items-center justify-between gap-2 text-[10.5px] text-amber-950">
            <span>🎆 <strong>Dec 31 (6:00 PM+):</strong> ${NYE_FIREWORKS_MULTIPLIER}× regular price</span>
            <button type="button" class="preview-nye-rates-link font-extrabold underline text-amber-800 cursor-pointer shrink-0">View NYE 6PM+ Rates</button>
          </div>
        ` : '';

        if (hasNewPricing) {
          // Check for date overrides first (when not viewing 5x NYE mode)
          if (!isNyeMode && todayOverrides.length > 0 && dayCode === currentDayName) {
            const overrideLabel = todayOverrides[0]?.label || 'Special Date';
            pricingEl.innerHTML = `
              <div class="mb-2 px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                <span class="material-symbols-outlined text-amber-600 text-[15px]">celebration</span>
                <span class="text-[11px] font-bold text-amber-900">${escapeHtml(overrideLabel)} Pricing — Special rates apply today</span>
              </div>
            ` + pricingTiers.map((tier) => {
              const override = todayOverrides.find(o => o.duration_hours === tier.duration_hours);
              const pDay = override ? parseFloat(override.price) : parseFloat(tier[dayKey]);
              const pBase = parseFloat(tier.price);
              const boatPrice = (!isNaN(pDay) && pDay > 0) ? pDay : ((!isNaN(pBase) && pBase > 0) ? pBase : 0);
              const isPopular = tier.is_popular;
              return `
              <div class="flex items-center justify-between py-2 px-3 rounded-lg border ${isPopular ? 'border-secondary bg-secondary/5' : 'border-outline-variant'} transition-colors">
                <div>
                  <div class="flex items-center gap-1.5">
                    <p class="font-bold text-sm text-on-surface">${tier.duration_hours} Hours</p>
                    ${isPopular ? '<span class="text-[9.5px] bg-secondary/15 text-secondary font-extrabold px-1.5 py-0.5 rounded">Most Popular</span>' : ''}
                  </div>
                  ${captainRate > 0 ? `<p class="text-[11px] font-semibold text-secondary mt-0.5">+ Capt: ${formatPrice(captainRate)}/hr</p>` : ''}
                </div>
                <div class="text-right">
                  <p class="text-base sm:text-lg font-bold text-on-surface">Boat: ${formatPrice(Math.round(boatPrice))}</p>
                </div>
              </div>
              `;
            }).join('') + nyeFooterHintHtml;
            bindNyePreviewLink();
            return;
          }

          // Normal or 5x NYE Fireworks tier pricing
          pricingEl.innerHTML = nyeHeaderHtml + pricingTiers.map((tier) => {
            const hrs = Number(tier.duration_hours) || 4;
            const pDay = parseFloat(tier[dayKey]);
            const pBase = parseFloat(tier.price);
            const regBoatPrice = (!isNaN(pDay) && pDay > 0) ? pDay : ((!isNaN(pBase) && pBase > 0) ? pBase : 0);
            const captTotal = captainRate * hrs;
            const displayBoatPrice = isNyeMode
              ? Math.max(0, (regBoatPrice + captTotal) * NYE_FIREWORKS_MULTIPLIER - captTotal)
              : regBoatPrice;
            const isPopular = tier.is_popular;
            return `
            <div class="flex items-center justify-between py-2 px-3 rounded-lg border ${isNyeMode ? 'border-amber-300 bg-amber-50' : (isPopular ? 'border-secondary bg-secondary/5' : 'border-outline-variant')} transition-colors">
              <div>
                <div class="flex items-center gap-1.5">
                  <p class="font-bold text-sm text-on-surface">${hrs} Hours</p>
                  ${isNyeMode ? `<span class="text-[9.5px] bg-amber-200 text-amber-950 font-extrabold px-1.5 py-0.5 rounded">${NYE_FIREWORKS_MULTIPLIER}× NYE 6PM+</span>` : (isPopular ? '<span class="text-[9.5px] bg-secondary/15 text-secondary font-extrabold px-1.5 py-0.5 rounded">Most Popular</span>' : '')}
                </div>
                ${captainRate > 0 ? `<p class="text-[11px] font-semibold text-secondary mt-0.5">+ Capt: ${formatPrice(captainRate)}/hr</p>` : ''}
              </div>
              <div class="text-right">
                <p class="text-base sm:text-lg font-bold text-on-surface">Boat: ${formatPrice(Math.round(displayBoatPrice))}</p>
              </div>
            </div>
            `;
          }).join('') + nyeFooterHintHtml;
        } else {
          // Fallback: old-style hourly rate calculation
          const isWeekendDay = resolvedDayCode && ['Sat', 'Sun'].includes(resolvedDayCode);
          const multiplier = isWeekendDay ? 1.10 : 1.0;
          const baseHourly = boatRate;
          const adjustedHourly = baseHourly * multiplier;

          const durations = [];
          for (let i = minDuration; i <= Math.max(8, minDuration); i++) {
            durations.push(i);
          }

          pricingEl.innerHTML = nyeHeaderHtml + durations.map((d, index) => {
            const regBoatPrice = Math.round(adjustedHourly * d);
            const captTotal = captainRate * d;
            const tierBoatPrice = isNyeMode
              ? Math.round((regBoatPrice + captTotal) * NYE_FIREWORKS_MULTIPLIER - captTotal)
              : regBoatPrice;
            const isPopular = index === 0;
            return `
            <div class="flex items-center justify-between py-2 px-3 rounded-lg border ${isNyeMode ? 'border-amber-300 bg-amber-50' : (isPopular ? 'border-secondary bg-secondary/5' : 'border-outline-variant')} transition-colors">
              <div>
                <div class="flex items-center gap-1.5">
                  <p class="font-bold text-sm text-on-surface">${d} Hours</p>
                  ${isNyeMode ? `<span class="text-[9.5px] bg-amber-200 text-amber-950 font-extrabold px-1.5 py-0.5 rounded">${NYE_FIREWORKS_MULTIPLIER}× NYE 6PM+</span>` : (isPopular ? '<span class="text-[9.5px] bg-secondary/15 text-secondary font-extrabold px-1.5 py-0.5 rounded">Most Popular</span>' : '')}
                </div>
                ${captainRate > 0 ? `<p class="text-[11px] font-semibold text-secondary mt-0.5">+ Capt: ${formatPrice(captainRate)}/hr</p>` : ''}
              </div>
              <div class="text-right">
                <p class="text-base sm:text-lg font-bold text-on-surface">Boat: ${formatPrice(tierBoatPrice)}</p>
              </div>
            </div>
            `;
          }).join('') + nyeFooterHintHtml;
        }
        bindNyePreviewLink();
      }

      function setActiveSelectorButton(targetCode) {
        if (!daySelectorEl) return;
        daySelectorEl.querySelectorAll('.detail-day-btn').forEach(b => {
          const isNyeBtn = b.dataset.day === 'NYE';
          const isActive = b.dataset.day === targetCode;
          if (isActive) {
            b.className = isNyeBtn
              ? 'detail-day-btn px-2 py-1.5 rounded text-xs font-extrabold transition-all text-center bg-amber-500 text-amber-950 shadow-sm active-day cursor-pointer'
              : 'detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center bg-secondary text-on-secondary shadow-sm active-day cursor-pointer';
          } else {
            b.className = isNyeBtn
              ? 'detail-day-btn px-2 py-1.5 rounded text-xs font-extrabold transition-all text-center text-amber-900 bg-amber-100 hover:bg-amber-200 cursor-pointer'
              : 'detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container cursor-pointer';
          }
        });
      }

      function bindNyePreviewLink() {
        const linkBtn = pricingEl.querySelector('.preview-nye-rates-link');
        if (linkBtn) {
          linkBtn.onclick = () => {
            setActiveSelectorButton('NYE');
            renderDayPrices('NYE', { isNyeFireworks: true });
          };
        }
      }

      if (daySelectorEl) {
        daySelectorEl.classList.remove('hidden');
        daySelectorEl.innerHTML = days.map(d => `
          <button type="button" class="detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center cursor-pointer ${d === currentDayName ? 'bg-secondary text-on-secondary shadow-sm active-day' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'}" data-day="${d}">${d}</button>
        `).join('') + `
          <button type="button" class="detail-day-btn px-2 py-1.5 rounded text-xs font-extrabold transition-all text-center text-amber-900 bg-amber-100 cursor-pointer" data-day="NYE" title="December 31st Fireworks Show Rates (6:00 PM onward)">🎆 NYE</button>
        `;

        daySelectorEl.querySelectorAll('.detail-day-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const code = btn.dataset.day;
            setActiveSelectorButton(code);
            renderDayPrices(code, { isNyeFireworks: code === 'NYE' });
          });
        });
      }

      window.__syncDetailPricingCard = ({ dateStr = '', isNyeFireworks = false } = {}) => {
        if (isNyeFireworks) {
          setActiveSelectorButton('NYE');
          renderDayPrices('NYE', { dateStr, isNyeFireworks: true });
        } else {
          const code = getDayCodeForDateStr(dateStr);
          setActiveSelectorButton(code);
          renderDayPrices(code, { dateStr, isNyeFireworks: false });
        }
      };

      renderDayPrices(currentDayName);
    } else {
      if (daySelectorEl) daySelectorEl.classList.add('hidden');
      pricingEl.innerHTML = '<p class="text-on-surface-variant">Contact us for pricing.</p>';
    }
  }

  // --- Instant Online Booking vs. Request Charter Inquiry Buttons ---
  const instantBookBtn = $('#instant-book-btn');
  const inquireBtn = $('#inquire-popup-btn');
  const pricingSubnote = $('#pricing-card-subnote');

  if (inquireBtn) {
    inquireBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openInquiryModal({ boatName: boat.name, boatId: boat.id });
    });
  }

  if (instantBookBtn && hasLiveIcal && hasBookablePricing) {
    instantBookBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openInstantBookModal({ boat });
    });

    liveSnapPromise.then((liveSnap) => {
      if (liveSnap && liveSnap.instantBookable) {
        instantBookBtn.classList.remove('hidden');
        if (inquireBtn) {
          inquireBtn.className = 'w-full bg-surface-container hover:bg-surface-container-high text-on-surface py-2 rounded-xl font-label-md text-xs font-bold transition-all flex items-center justify-center gap-2';
          inquireBtn.innerHTML = '<span class="material-symbols-outlined text-[16px]">calendar_add_on</span> Have Questions? Send Inquiry';
        }
        if (pricingSubnote) {
          pricingSubnote.innerHTML = 'Live schedule verified &bull; 50% deposit locks your date';
        }

        if (getUrlParam('book') === '1' && getUrlParam('payment_success') !== 'true') {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('book');
          window.history.replaceState({}, document.title, cleanUrl.pathname + (cleanUrl.search ? cleanUrl.search : ''));
          openInstantBookModal({ boat });
        }
      }
    }).catch(() => {});
  }

  // --- WhatsApp Book Button ---
  const waBtn = $('#whatsapp-book-btn');
  if (waBtn) {
    waBtn.addEventListener('click', (e) => {
      e.preventDefault();
      contactOnWhatsApp(boat.name);
    });
  }

  // --- Favorite Button ---
  const favBtn = $('#detail-favorite-btn');
  if (favBtn) {
    if (isFavorite(boat.id)) favBtn.classList.add('active');
    favBtn.addEventListener('click', () => {
      const added = toggleFavorite(boat.id);
      favBtn.classList.toggle('active', added);
      showToast(added ? 'Added to favorites' : 'Removed from favorites', 'success');
    });
  }

  // --- Share Button ---
  const shareBtn = $('#share-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', () => {
      const sortedImgs = Array.isArray(boat.boat_images) ? [...boat.boat_images] : [];
      sortedImgs.sort((a, b) => (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) || (a.sort_order || 0) - (b.sort_order || 0));
      const coverUrl = boat.primary_image_url || sortedImgs[0]?.url || '';
      const pricingRows = boat.boat_prices || boat.boat_pricing_tiers || [];
      let minRateStr = '';
      if (pricingRows.length > 0) {
        const vals = pricingRows
          .map(r => parseFloat(r.price_mon || r.price) || 0)
          .filter(v => v > 0);
        if (vals.length > 0) minRateStr = formatPrice(Math.round(Math.min(...vals)));
      }
      openShareBoatModal({
        name: boat.name,
        slug: boat.slug,
        imageUrl: coverUrl,
        lengthFt: boat.length_ft || '',
        capacity: boat.capacity || '',
        startingPrice: minRateStr
      });
    });
  }

  // Initialize lazy loading
  initLazyLoading();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initBoatDetailPage);
} else {
  initBoatDetailPage();
}



// CACHE BUSTER: 20260810124601
