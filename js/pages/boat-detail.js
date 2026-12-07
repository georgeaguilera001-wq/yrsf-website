/**
 * YRSF — Boat Detail Page Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { initToastContainer, showToast } from '../components/toast.js';
import { getBoatBySlug, getBoats } from '../services/boats.js';
import { renderImageGallery, openLightbox } from '../components/image-gallery.js';
import { renderBoatCard, initBoatCards } from '../components/boat-card.js';
import { showBoatLocationMap } from '../components/location-map-modal.js';
import { initLazyLoading } from '../utils/lazy-load.js';
import { formatPrice, escapeHtml, getUrlParam, $ } from '../utils/dom.js';
import { isFavorite, toggleFavorite } from '../utils/favorites.js';
import { contactOnWhatsApp, shareNative } from '../utils/share.js';
import { updateMetaTags, generateBoatSchema, injectSchema } from '../utils/seo.js';
import { supabase } from '../config/supabase.js';
import { openInquiryModal } from '../components/inquiry-modal.js';

async function initBoatDetailPage() {
  initNavbar('boats');
  initFooter();
  initToastContainer();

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

  // --- Boat Name & Location ---
  const nameEl = $('#boat-name');
  if (nameEl) nameEl.textContent = boat.name;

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

  // --- Customer-Facing Live Availability & Demand Calendar ---
  async function renderAvailabilityCalendar(boat) {
    const availTab = $('#tab-availability');
    if (!availTab) return;

    const hasLiveIcal = !!(boat.ical_feed_url && boat.ical_feed_url.trim().length > 0);
    let dailyEventsMap = new Map();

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

    let currDate = new Date();
    let currentMonth = currDate.getMonth();
    let currentYear = currDate.getFullYear();
    let selectedDateStr = null;
    let selectedSlot = 'Morning (10:00 AM)';

    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    function drawCalendar() {
      const firstDay = new Date(currentYear, currentMonth, 1).getDay();
      const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
      const todayStr = new Date().toLocaleDateString('sv-SE');

      let daysHtml = '';
      for (let i = 0; i < firstDay; i++) {
        daysHtml += `<div class="p-1 md:p-2 bg-surface-container-lowest/30 rounded-lg"></div>`;
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const dateObj = new Date(currentYear, currentMonth, day);
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${d}`;

        const isPast = dateStr < todayStr;
        const events = dailyEventsMap.get(dateStr) || [];
        const bookingCount = events.length;
        const isSelected = selectedDateStr === dateStr;

        let statusBadge = '';
        let cellClasses = 'p-1.5 md:p-2.5 rounded-lg md:rounded-xl border flex flex-col justify-between min-h-[56px] md:min-h-[70px] transition-all ';

        if (isPast) {
          cellClasses += 'bg-surface-container-lowest/50 border-outline-variant/40 opacity-40 cursor-not-allowed';
          statusBadge = `<span class="text-[10px] text-on-surface-variant font-medium">Past</span>`;
        } else if (!hasLiveIcal) {
          cellClasses += isSelected
            ? 'bg-amber-500/10 border-amber-600 ring-2 ring-amber-500 cursor-pointer shadow-sm'
            : 'bg-surface-container-lowest hover:bg-amber-50/50 border-outline-variant cursor-pointer';
          statusBadge = `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100/90 text-amber-900 border border-amber-300/70 block text-center truncate" title="This boat does not have live availability set up">No Live Feed</span>`;
        } else if (bookingCount > 0) {
          cellClasses += isSelected
            ? 'bg-amber-500/15 border-amber-600 ring-2 ring-amber-500 cursor-pointer shadow-sm'
            : 'bg-amber-50/80 hover:bg-amber-100/90 border-amber-300/80 cursor-pointer shadow-2xs';
          statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-200/90 text-amber-950 border border-amber-400 block text-center truncate" title="${bookingCount} Charter(s) Booked on this date">${bookingCount}<span class="hidden md:inline"> ${bookingCount === 1 ? 'Booking' : 'Bookings'}</span></span>`;
        } else {
          cellClasses += isSelected
            ? 'bg-secondary/10 border-secondary ring-2 ring-secondary cursor-pointer shadow-sm'
            : 'bg-surface-container-lowest hover:bg-surface-container border-outline-variant cursor-pointer';
          statusBadge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300/70 block text-center truncate">0<span class="hidden md:inline"> Bookings</span></span>`;
        }

        daysHtml += `
          <div class="${cellClasses}" ${!isPast ? `data-calendar-date="${dateStr}"` : ''}>
            <div class="flex items-center justify-between">
              <span class="font-bold text-sm ${isPast ? 'text-on-surface-variant' : 'text-on-surface'}">${day}</span>
              ${bookingCount > 0 && !isPast ? `<span class="w-2 h-2 rounded-full bg-amber-600 animate-pulse" title="High Demand"></span>` : ''}
            </div>
            <div class="mt-2">${statusBadge}</div>
          </div>
        `;
      }

      const selectedDayEvents = selectedDateStr ? (dailyEventsMap.get(selectedDateStr) || []) : [];

      availTab.innerHTML = `
        <div class="bg-surface-container-lowest border border-outline-variant rounded-2xl p-3 md:p-5 shadow-sm">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4 pb-4 border-b border-outline-variant">
            <div>
              <h3 class="font-headline font-bold text-xl text-on-surface flex items-center gap-2">
                Live Charter Demand & Schedule
              </h3>
              <p class="text-sm text-on-surface-variant">Check daily bookings and departure windows for the ${escapeHtml(boat.name)}</p>
            </div>
            <div class="flex items-center gap-2">
              <button id="cal-prev-btn" class="p-2 rounded-lg border border-outline-variant hover:bg-surface-container text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">chevron_left</span>
              </button>
              <span class="font-bold text-base px-3 min-w-[150px] text-center">${monthNames[currentMonth]} ${currentYear}</span>
              <button id="cal-next-btn" class="p-2 rounded-lg border border-outline-variant hover:bg-surface-container text-on-surface flex items-center justify-center">
                <span class="material-symbols-outlined text-[18px]">chevron_right</span>
              </button>
            </div>
          </div>

          ${!hasLiveIcal ? `
            <div class="mb-5 p-3.5 bg-amber-50 border-2 border-amber-300 rounded-xl flex items-start gap-3 text-amber-950 shadow-xs animate-in fade-in duration-300">
              <span class="material-symbols-outlined text-amber-600 text-xl shrink-0 mt-0.5">info</span>
              <div class="text-xs">
                <p class="font-bold text-sm">This boat does not have live availability set up</p>
                <p class="mt-1 text-amber-900/90 leading-relaxed">To check specific charter times or request an itinerary, please select your desired date below to connect directly with our sales concierge.</p>
              </div>
            </div>
          ` : `
            <div class="flex flex-wrap items-center gap-4 mb-4 text-xs font-medium text-on-surface-variant">
              <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block"></span> 0 Bookings<span class="hidden md:inline"> • Open for Charter</span></span>
              <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span> Charters Booked<span class="hidden md:inline"> (Alternative time slots may still be open)</span></span>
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
          ${selectedDateStr ? `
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

              ${!hasLiveIcal ? `
                <p class="text-xs text-amber-900 font-medium bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                  ℹ️ Because this boat does not have live availability set up, our concierge will verify open schedule windows immediately upon inquiry.
                </p>
              ` : selectedDayEvents.length > 0 ? `
                <p class="text-xs text-amber-900 font-medium bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                  ⚡ High Demand Date! Even though this yacht has ${selectedDayEvents.length} active charter(s) scheduled above, alternative departure times (Morning, Afternoon, or Sunset) may still be available. Select your preferred time below:
                </p>
              ` : ''}

              <div class="flex flex-col md:flex-row items-center justify-between gap-4">
                <div class="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  ${['Morning (10:00 AM)', 'Afternoon (2:00 PM)', 'Sunset Cruise (5:30 PM)'].map(slot => `
                    <button type="button" class="slot-select-btn px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${selectedSlot === slot ? 'bg-secondary text-on-secondary shadow-sm' : 'bg-surface-container-lowest border border-outline-variant text-on-surface hover:bg-surface-container'}" data-slot="${slot}">${slot}</button>
                  `).join('')}
                </div>
                <button id="cal-book-whatsapp-btn" class="w-full md:w-auto bg-secondary text-on-secondary px-5 py-2.5 rounded-xl font-bold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 shadow-sm whitespace-nowrap">
                  <span class="material-symbols-outlined text-[18px]">chat</span> Request This Date
                </button>
              </div>
            </div>
          ` : `
            <div class="mt-6 pt-6 border-t border-outline-variant text-center text-sm text-on-surface-variant font-medium">
              Click any date tile above to view current charter schedule and select your preferred time slot.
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

      availTab.querySelectorAll('.slot-select-btn').forEach(sbtn => {
        sbtn.onclick = () => {
          selectedSlot = sbtn.dataset.slot;
          drawCalendar();
        };
      });

      const calBookBtn = availTab.querySelector('#cal-book-whatsapp-btn');
      if (calBookBtn) {
        calBookBtn.onclick = () => {
          const formattedDateObj = new Date(selectedDateStr + 'T12:00:00');
          const dateLabel = formattedDateObj.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
          const noticeNote = !hasLiveIcal ? ' (Note: Checked on yacht without live availability set up)' : '';
          contactOnWhatsApp(boat.name, `Hi! I checked charter demand and would like to request a reservation for the ${boat.name} on ${dateLabel} (${selectedSlot})${noticeNote}. Is this departure window available?`);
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

      function renderDayPrices(dayCode) {
        const dayIndex = days.indexOf(dayCode);
        const dayKey = dayKeys[dayIndex] || 'price_mon';

        if (hasNewPricing) {
          // Check for date overrides first
          if (todayOverrides.length > 0 && dayCode === currentDayName) {
            // Group overrides by duration
            const overrideLabel = todayOverrides[0]?.label || 'Special Date';
            pricingEl.innerHTML = `
              <div class="mb-2 px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                <span class="material-symbols-outlined text-amber-600 text-[15px]">celebration</span>
                <span class="text-[11px] font-bold text-amber-900">${escapeHtml(overrideLabel)} Pricing — Special rates apply today</span>
              </div>
            ` + pricingTiers.map((tier, index) => {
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
            }).join('');
            return;
          }

          // Normal tier pricing for selected day
          pricingEl.innerHTML = pricingTiers.map((tier, index) => {
            const pDay = parseFloat(tier[dayKey]);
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
          }).join('');
        } else {
          // Fallback: old-style hourly rate calculation
          const isWeekendDay = dayCode && ['Sat', 'Sun'].includes(dayCode);
          const multiplier = isWeekendDay ? 1.10 : 1.0;
          const baseHourly = boatRate;
          const adjustedHourly = baseHourly * multiplier;

          const durations = [];
          for (let i = minDuration; i <= Math.max(8, minDuration); i++) {
            durations.push(i);
          }

          pricingEl.innerHTML = durations.map((d, index) => {
            const tierBoatPrice = Math.round(adjustedHourly * d);
            const isPopular = index === 0;
            return `
            <div class="flex items-center justify-between py-2 px-3 rounded-lg border ${isPopular ? 'border-secondary bg-secondary/5' : 'border-outline-variant'} transition-colors">
              <div>
                <div class="flex items-center gap-1.5">
                  <p class="font-bold text-sm text-on-surface">${d} Hours</p>
                  ${isPopular ? '<span class="text-[9.5px] bg-secondary/15 text-secondary font-extrabold px-1.5 py-0.5 rounded">Most Popular</span>' : ''}
                </div>
                ${captainRate > 0 ? `<p class="text-[11px] font-semibold text-secondary mt-0.5">+ Capt: ${formatPrice(captainRate)}/hr</p>` : ''}
              </div>
              <div class="text-right">
                <p class="text-base sm:text-lg font-bold text-on-surface">Boat: ${formatPrice(tierBoatPrice)}</p>
              </div>
            </div>
            `;
          }).join('');
        }
      }

      if (daySelectorEl) {
        daySelectorEl.classList.remove('hidden');
        daySelectorEl.innerHTML = days.map(d => `
          <button type="button" class="detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center ${d === currentDayName ? 'bg-secondary text-on-secondary shadow-sm active-day' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'}" data-day="${d}">${d}</button>
        `).join('');

        daySelectorEl.querySelectorAll('.detail-day-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            daySelectorEl.querySelectorAll('.detail-day-btn').forEach(b => {
              b.className = 'detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container';
            });
            btn.className = 'detail-day-btn flex-1 py-1.5 rounded text-xs font-bold transition-all text-center bg-secondary text-on-secondary shadow-sm active-day';
            renderDayPrices(btn.dataset.day);
          });
        });
      }

      renderDayPrices(currentDayName);
    } else {
      if (daySelectorEl) daySelectorEl.classList.add('hidden');
      pricingEl.innerHTML = '<p class="text-on-surface-variant">Contact us for pricing.</p>';
    }
  }

  // --- Request Charter Inquiry Button ---
  const inquireBtn = $('#inquire-popup-btn');
  if (inquireBtn) {
    inquireBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openInquiryModal({ boatName: boat.name, boatId: boat.id });
    });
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
    shareBtn.addEventListener('click', async () => {
      const shared = await shareNative(
        boat.name,
        `Check out ${boat.name} on YRSF!`,
        `${window.location.origin}/boats/${boat.slug}`
      );
      if (shared) showToast('Link copied!', 'success');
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
