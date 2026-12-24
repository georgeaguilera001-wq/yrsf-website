/**
 * YRSF — Homepage Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { initToastContainer } from '../components/toast.js';
import { getFeaturedBoats, getBoats, getBoatCount } from '../services/boats.js';
import { getPublicSettings } from '../services/settings.js';
import { peekCachedFleetBundle } from '../services/fleet-bootstrap.js';
import { renderBoatCard, initBoatCards } from '../components/boat-card.js?v=20261223v2335';
import { BOAT_TIER_META, resolveBoatTier } from '../utils/boat-tiers.js';
import { initLazyLoading } from '../utils/lazy-load.js';
import { renderSkeletons, debounce, optimizeImageUrl } from '../utils/dom.js';

const PRICE_SLIDER_MIN = 200;
const PRICE_SLIDER_MAX = 5000;
const PRICE_SLIDER_STEP = 50;

const SIZE_SLIDER_MIN = 25;
const SIZE_SLIDER_MAX = 120;
const INITIAL_VISIBLE_CARDS = 8;

function getBoatStartingPrice(boat) {
  const direct = Number(boat?.min_price);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const tiers = boat?.boat_prices || boat?.boat_pricing_tiers || [];
  if (Array.isArray(tiers) && tiers.length > 0) {
    const vals = [];
    for (const t of tiers) {
      const candidates = [t.price_mon, t.price_tue, t.price_wed, t.price_thu, t.price_fri, t.price_sat, t.price_sun, t.price]
        .map(Number)
        .filter(v => Number.isFinite(v) && v > 0);
      if (candidates.length) vals.push(Math.min(...candidates));
    }
    if (vals.length) return Math.round(Math.min(...vals));
  }
  const dur = Number(boat?.minimum_charter_duration) || 4;
  return Math.round((Number(boat?.boat_hourly_rate) || 0) * dur);
}

function matchesMarinaZone(locationStr, zone) {
  if (!zone) return true;
  const loc = String(locationStr || '').toLowerCase();
  if (!loc) return false;
  if (zone === 'river') {
    return /river|brickell|nw\s*\d|northwest|bayside|sea\s*isle|1635\s*n\s*bayshore|downtown|epic|biscayne\s*blvd/i.test(loc);
  }
  if (zone === 'beach') {
    return /miami\s*beach|alton|collins|venetian|purdy|sunset\s*harbou?r|fontainebleau|island\s*ave|macarthur|baywalk/i.test(loc);
  }
  if (zone === 'grove') {
    return /grove|monty|2550|2640|south\s*bayshore|s\s*bayshore|pan\s*american|dinner\s*key|rickenbacker|crandon|key\s*biscayne/i.test(loc);
  }
  if (zone === 'north') {
    return /haulover|10800|sunny\s*isles|aventura|north\s*miami|bal\s*harbour|lauderdale|hollywood/i.test(loc);
  }
  return true;
}

window.showBookingProcess = async (e) => {
  if (e) e.preventDefault();
  const { openModal } = await import('../components/modal.js');
  openModal(`
    <div class="text-center p-2">
      <div class="w-16 h-16 bg-surface-container rounded-full flex items-center justify-center text-primary mx-auto mb-4">
        <span class="material-symbols-outlined text-[32px]">touch_app</span>
      </div>
      <h3 class="font-display-md text-headline-sm text-on-surface mb-6">How to Book Your Yacht</h3>
      
      <div class="space-y-6 text-left">
        <div class="flex gap-4 items-start">
          <div class="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center flex-shrink-0 font-bold">1</div>
          <div>
            <h4 class="font-bold text-on-surface">Find Your Perfect Boat</h4>
            <p class="text-sm text-on-surface-variant mt-1">Browse our fleet and select the vessel that fits your group and style.</p>
          </div>
        </div>
        
        <div class="flex gap-4 items-start">
          <div class="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center flex-shrink-0 font-bold">2</div>
          <div>
            <h4 class="font-bold text-on-surface">Submit 50% Deposit</h4>
            <p class="text-sm text-on-surface-variant mt-1">Lock in your date and time by paying a secure 50% deposit online.</p>
          </div>
        </div>
        
        <div class="flex gap-4 items-start">
          <div class="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center flex-shrink-0 font-bold">3</div>
          <div>
            <h4 class="font-bold text-on-surface">Enjoy the Water</h4>
            <p class="text-sm text-on-surface-variant mt-1">Show up at the marina, step aboard, and enjoy your amazing yacht day!</p>
          </div>
        </div>
      </div>
      
      <button class="mt-8 w-full bg-secondary text-on-secondary py-3 rounded-lg font-bold hover:shadow-lg transition-all" onclick="document.querySelector('.modal-overlay')?.click()">Got it, let's go!</button>
    </div>
  `, { maxWidth: '450px' });
};

async function initHomePage() {
  initNavbar('home');
  initFooter();
  initToastContainer();

  const grid = document.getElementById('featured-boats');
  let lastRenderedSig = '';
  const buildGridSig = (list) =>
    (list || [])
      .map(b => `${b.id}:${b.min_price || 0}:${resolveBoatTier(b)}:${b.has_live_ical ? 1 : 0}`)
      .join('|');

  const populatePillCounts = (allList, featuredList) => {
    const counts = { budget: 0, premium: 0, luxury: 0 };
    for (const b of allList) {
      const t = resolveBoatTier(b);
      if (counts[t] !== undefined) counts[t]++;
    }
    const setCnt = (id, n) => {
      const el = document.getElementById(id);
      if (el) el.textContent = n > 0 ? `(${n})` : '';
    };
    setCnt('home-tier-count-featured', featuredList.length);
    setCnt('home-tier-count-all', allList.length);
    setCnt('home-tier-count-budget', counts.budget);
    setCnt('home-tier-count-premium', counts.premium);
    setCnt('home-tier-count-luxury', counts.luxury);
  };

  // 1. Instant 0ms SWR Pre-render from localStorage / memory bundle
  const instantBundle = peekCachedFleetBundle();
  if (instantBundle && typeof instantBundle.count === 'number' && instantBundle.count > 0) {
    const countEl = document.getElementById('dynamic-fleet-size');
    if (countEl) countEl.textContent = `${instantBundle.count} Boats`;
    const countDescEl = document.getElementById('dynamic-fleet-description-count');
    if (countDescEl) countDescEl.textContent = `${instantBundle.count}`;
  }
  if (grid) {
    try {
      let cachedList = null;
      if (instantBundle && Array.isArray(instantBundle.boats) && instantBundle.boats.length > 0) {
        const feat = instantBundle.boats
          .filter(b => b.is_featured || b.is_best_seller)
          .sort((a, b) => (a.length_ft || 0) - (b.length_ft || 0));
        populatePillCounts(instantBundle.boats, feat.length ? feat : instantBundle.boats);
        cachedList = (feat.length ? feat : instantBundle.boats).slice(0, INITIAL_VISIBLE_CARDS);
      } else {
        const cachedBoats = localStorage.getItem('yrsf_featured_boats');
        if (cachedBoats && cachedBoats !== 'undefined' && cachedBoats !== 'null') {
          cachedList = JSON.parse(cachedBoats);
        }
      }
      if (Array.isArray(cachedList) && cachedList.length > 0) {
        lastRenderedSig = buildGridSig(cachedList);
        grid.innerHTML = cachedList.map((boat, idx) => renderBoatCard(boat, { eager: idx < 4, highPriority: idx < 2 })).join('');
        initBoatCards(grid);
        initLazyLoading();
      } else {
        grid.innerHTML = renderSkeletons(4);
      }
    } catch (e) {
      grid.innerHTML = renderSkeletons(4);
    }
  }

  // 2. Load hero settings & boats concurrently
  const loadSettingsPromise = (async () => {
    try {
      const settings = await getPublicSettings();
      if (settings.hero_bg_image?.value) {
        const urls = String(settings.hero_bg_image.value).split(/(?<!;base64),(?=\s*(?:https?:\/\/|data:image\/|\/))/i).map(s => s.trim()).filter(Boolean);
        const videoEl = document.getElementById('hero-bg-video');
        const imgEl = document.getElementById('hero-bg-img');
        const bgContainer = imgEl ? imgEl.parentElement : null;
        
        if (urls.length > 1) {
          if (videoEl) videoEl.style.setProperty('display', 'none', 'important');
          // Keep Slide 0 visible on #hero-bg-img immediately (already preloaded in HTML)
          // and defer slideshow image downloads until after initial yacht cards paint!
          if (imgEl) {
            const firstOpt = optimizeImageUrl(urls[0], 1600);
            if (!imgEl.getAttribute('src')) {
              imgEl.src = firstOpt;
            }
            imgEl.classList.remove('hidden');
            imgEl.style.setProperty('display', 'block', 'important');
          }

          if (!document.getElementById('hero-slides') && bgContainer) {
            setTimeout(() => {
              if (document.getElementById('hero-slides') || !bgContainer.isConnected) return;
              const slideContainer = document.createElement('div');
              slideContainer.id = 'hero-slides';
              slideContainer.className = 'absolute inset-0 z-0';
              bgContainer.insertBefore(slideContainer, videoEl);

              const hydrated = new Set();
              const hydrateSlide = (i) => {
                if (hydrated.has(i)) return;
                const el = slideContainer.children[i];
                if (!el) return;
                hydrated.add(i);
                el.style.backgroundImage = `url('${optimizeImageUrl(urls[i], 1600)}')`;
              };

              urls.forEach((_, idx) => {
                const slide = document.createElement('div');
                slide.className = `absolute inset-0 w-full h-full bg-cover bg-center transition-opacity duration-[1500ms] ${idx === 0 ? 'opacity-100' : 'opacity-0'}`;
                slideContainer.appendChild(slide);
              });

              hydrateSlide(0);
              hydrateSlide(1);
              if (imgEl) imgEl.style.setProperty('display', 'none', 'important');

              let currentSlide = 0;
              const slides = slideContainer.children;
              if (window.heroSlideInterval) clearInterval(window.heroSlideInterval);
              window.heroSlideInterval = setInterval(() => {
                const nextIdx = (currentSlide + 1) % slides.length;
                hydrateSlide(nextIdx);
                hydrateSlide((nextIdx + 1) % slides.length);
                slides[currentSlide].classList.remove('opacity-100');
                slides[currentSlide].classList.add('opacity-0');
                currentSlide = nextIdx;
                slides[currentSlide].classList.remove('opacity-0');
                slides[currentSlide].classList.add('opacity-100');
              }, 4500);
            }, 3500);
          }
        } else {
          if (window.heroSlideInterval) clearInterval(window.heroSlideInterval);
          const slideContainer = document.getElementById('hero-slides');
          if (slideContainer) slideContainer.remove();
          
          const url = urls[0] || '';
          const isVid = url.match(/\.(mp4|mov|webm)$/i) || url.includes('video/');
          
          if (isVid) {
            if (videoEl) {
              if (videoEl.getAttribute('src') !== url && !videoEl.querySelector(`source[src="${url}"]`)) {
                videoEl.src = url;
                videoEl.load();
              }
              videoEl.classList.remove('hidden');
              videoEl.style.setProperty('display', 'block', 'important');
              videoEl.play().catch(() => {});
            }
            if (imgEl) imgEl.style.setProperty('display', 'none', 'important');
          } else if (url) {
            if (imgEl) {
              if (imgEl.getAttribute('src') !== url) imgEl.src = url;
              imgEl.classList.remove('hidden');
              imgEl.style.setProperty('display', 'block', 'important');
            }
            if (videoEl) videoEl.style.setProperty('display', 'none', 'important');
          }
        }
      }
      if (settings.hero_tagline?.value) {
        const el = document.getElementById('hero-tagline');
        if (el && el.textContent !== settings.hero_tagline.value) el.textContent = settings.hero_tagline.value;
      }
      if (settings.hero_title?.value) {
        const el = document.getElementById('hero-title');
        const nextTitleHtml = settings.hero_title.value.trim() + '&nbsp;<img src="/images/cursive-heart.png" alt="Heart" class="inline-block w-[1.2em] h-auto align-middle -mt-2 pointer-events-none select-none">';
        if (el && el.innerHTML !== nextTitleHtml) el.innerHTML = nextTitleHtml;
      }
      if (settings.hero_description?.value) {
        const el = document.getElementById('hero-description');
        if (el && el.textContent !== settings.hero_description.value) el.textContent = settings.hero_description.value;
      }

      // Instagram Embed Settings
      try {
        if (settings.instagram_embed_code?.value) {
          const container = document.getElementById('instagram-showcase-container');
          if (container) {
            const target = container.querySelector('.elfsight-target') || container;
            let embedCode = settings.instagram_embed_code.value;
            
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = embedCode;
            tempDiv.querySelectorAll('script').forEach(s => {
              if (s.src.includes('elfsightcdn.com')) s.remove();
            });
            
            if (!document.getElementById('elfsight-platform')) {
              let elfsightLoaded = false;
              const loadElfsight = () => {
                if (elfsightLoaded || document.getElementById('elfsight-platform')) return;
                elfsightLoaded = true;
                const elfsightScript = document.createElement('script');
                elfsightScript.id = 'elfsight-platform';
                elfsightScript.src = 'https://elfsightcdn.com/platform.js';
                elfsightScript.async = true;
                document.body.appendChild(elfsightScript);
              };
              if ('IntersectionObserver' in window) {
                const igObs = new IntersectionObserver((entries) => {
                  if (entries.some(e => e.isIntersecting)) {
                    igObs.disconnect();
                    loadElfsight();
                  }
                }, { rootMargin: '500px 0px' });
                igObs.observe(container);
                setTimeout(() => { igObs.disconnect(); loadElfsight(); }, 9000);
              } else {
                setTimeout(loadElfsight, 3500);
              }
            }
            
            target.insertAdjacentHTML('beforeend', tempDiv.innerHTML);
            
            const scripts = target.querySelectorAll('script');
            scripts.forEach(oldScript => {
              const newScript = document.createElement('script');
              Array.from(oldScript.attributes).forEach(attr => newScript.setAttribute(attr.name, attr.value));
              newScript.appendChild(document.createTextNode(oldScript.innerHTML));
              oldScript.parentNode.replaceChild(newScript, oldScript);
            });
            
            const skeleton = container.querySelector('.elfsight-skeleton-placeholder');
            if (skeleton) {
              const renderObserver = new MutationObserver(() => {
                const appDiv = target.querySelector('[class*="elfsight-app"]');
                if (appDiv && appDiv.children.length > 0) {
                  skeleton.style.opacity = '0';
                  setTimeout(() => skeleton.remove(), 300);
                  renderObserver.disconnect();
                }
              });
              renderObserver.observe(target, { childList: true, subtree: true });
              
              setTimeout(() => {
                if (skeleton && skeleton.parentNode) {
                  skeleton.style.opacity = '0';
                  setTimeout(() => skeleton.remove(), 300);
                  renderObserver.disconnect();
                }
              }, 6000);
            }
          }
        }
      } catch (err) {
        console.warn('Elfsight widget failed to initialize:', err);
      }

      // Expert Settings
      const expertSection = document.getElementById('expert-section');
      if (expertSection) {
        if (settings.expert_title?.value) {
          expertSection.classList.remove('hidden');
        } else {
          expertSection.classList.add('hidden');
        }
      }
      if (settings.expert_tagline?.value) {
        const el = document.getElementById('expert-tagline');
        if (el) el.textContent = settings.expert_tagline.value;
      }
      if (settings.expert_title?.value) {
        const el = document.getElementById('expert-title');
        if (el) el.textContent = settings.expert_title.value;
      }
      if (settings.expert_description?.value) {
        const el = document.getElementById('expert-description');
        if (el) el.textContent = settings.expert_description.value;
      }
      if (settings.expert_bullet_1?.value) {
        const el = document.getElementById('expert-bullet-1');
        if (el) el.textContent = settings.expert_bullet_1.value;
      }
      if (settings.expert_bullet_2?.value) {
        const el = document.getElementById('expert-bullet-2');
        if (el) el.textContent = settings.expert_bullet_2.value;
      }
      if (settings.expert_image_1?.value) {
        const el = document.getElementById('expert-image-1');
        if (el) {
          el.src = settings.expert_image_1.value;
          el.classList.add('loaded');
        }
      }
      if (settings.expert_image_2?.value) {
        const el = document.getElementById('expert-image-2');
        if (el) {
          el.src = settings.expert_image_2.value;
          el.classList.add('loaded');
        }
      }
    } catch (err) {
      console.warn('Hero settings load issue:', err);
    }
  })();

  const loadBoatsPromise = (async () => {
    try {
      const [featuredRes, fullFleetRes] = await Promise.all([
        getFeaturedBoats(60),
        getBoats({ limit: 200 })
      ]);
      const featuredBoats = Array.isArray(featuredRes) ? featuredRes : [];
      const fullFleetBoats = Array.isArray(fullFleetRes?.data) && fullFleetRes.data.length > 0
        ? fullFleetRes.data
        : featuredBoats;

      populatePillCounts(fullFleetBoats, featuredBoats.length ? featuredBoats : fullFleetBoats);

      try {
        localStorage.setItem('yrsf_featured_boats', JSON.stringify(featuredBoats.slice(0, INITIAL_VISIBLE_CARDS)));
      } catch {}

      let activeHomeTier = ''; // '' = Best Sellers, 'all' = All Fleet, 'budget' | 'premium' | 'luxury'
      let instantOnly = false;
      let visibleLimit = INITIAL_VISIBLE_CARDS;

      const searchEl = document.getElementById('home-search-input');
      const sortEl = document.getElementById('home-sort-select');
      const guestsEl = document.getElementById('home-guests-filter');
      const marinaEl = document.getElementById('home-marina-filter');
      const instantBtn = document.getElementById('home-instant-toggle');
      const resetBtn = document.getElementById('home-reset-filters');
      const resultsBadge = document.getElementById('home-results-badge');
      const showMoreBtn = document.getElementById('home-show-more-btn');
      const showMoreLabel = document.getElementById('home-show-more-label');
      const viewFleetBtn = document.getElementById('home-view-fleet-btn');

      const priceMinEl = document.getElementById('home-price-min');
      const priceMaxEl = document.getElementById('home-price-max');
      const priceFillEl = document.getElementById('home-price-fill');
      const priceLabelEl = document.getElementById('home-price-range-label');

      const sizeMinEl = document.getElementById('home-size-min');
      const sizeMaxEl = document.getElementById('home-size-max');
      const sizeFillEl = document.getElementById('home-size-fill');
      const sizeLabelEl = document.getElementById('home-size-range-label');

      const syncPriceSliderUI = (changedThumb = '') => {
        if (!priceMinEl || !priceMaxEl) return;
        let minV = parseInt(priceMinEl.value, 10) || PRICE_SLIDER_MIN;
        let maxV = parseInt(priceMaxEl.value, 10) || PRICE_SLIDER_MAX;
        if (minV > maxV - PRICE_SLIDER_STEP) {
          if (changedThumb === 'min') {
            minV = Math.max(PRICE_SLIDER_MIN, maxV - PRICE_SLIDER_STEP);
            priceMinEl.value = String(minV);
          } else {
            maxV = Math.min(PRICE_SLIDER_MAX, minV + PRICE_SLIDER_STEP);
            priceMaxEl.value = String(maxV);
          }
        }
        // Keep whichever thumb is near the right edge accessible on top
        priceMinEl.style.zIndex = minV > PRICE_SLIDER_MAX - 500 ? '4' : '2';
        priceMaxEl.style.zIndex = '3';

        const span = PRICE_SLIDER_MAX - PRICE_SLIDER_MIN;
        const leftPct = ((minV - PRICE_SLIDER_MIN) / span) * 100;
        const rightPct = 100 - ((maxV - PRICE_SLIDER_MIN) / span) * 100;
        if (priceFillEl) {
          priceFillEl.style.left = `${Math.max(0, leftPct)}%`;
          priceFillEl.style.right = `${Math.max(0, rightPct)}%`;
        }
        if (priceLabelEl) {
          const maxTxt = maxV >= PRICE_SLIDER_MAX ? `$${maxV.toLocaleString()}+` : `$${maxV.toLocaleString()}`;
          priceLabelEl.textContent = `$${minV.toLocaleString()} – ${maxTxt}`;
        }
      };

      const syncSizeSliderUI = (changedThumb = '') => {
        if (!sizeMinEl || !sizeMaxEl) return;
        let minFt = parseInt(sizeMinEl.value, 10) || SIZE_SLIDER_MIN;
        let maxFt = parseInt(sizeMaxEl.value, 10) || SIZE_SLIDER_MAX;
        if (minFt > maxFt) {
          if (changedThumb === 'min') {
            minFt = maxFt;
            sizeMinEl.value = String(minFt);
          } else {
            maxFt = minFt;
            sizeMaxEl.value = String(maxFt);
          }
        }
        sizeMinEl.style.zIndex = minFt > SIZE_SLIDER_MAX - 10 ? '4' : '2';
        sizeMaxEl.style.zIndex = '3';

        const span = SIZE_SLIDER_MAX - SIZE_SLIDER_MIN;
        const leftPct = ((minFt - SIZE_SLIDER_MIN) / span) * 100;
        const rightPct = 100 - ((maxFt - SIZE_SLIDER_MIN) / span) * 100;
        if (sizeFillEl) {
          sizeFillEl.style.left = `${Math.max(0, leftPct)}%`;
          sizeFillEl.style.right = `${Math.max(0, rightPct)}%`;
        }
        if (sizeLabelEl) {
          const maxTxt = maxFt >= SIZE_SLIDER_MAX ? `${maxFt}+ FT` : `${maxFt} FT`;
          sizeLabelEl.textContent = `${minFt} FT – ${maxTxt}`;
        }
      };

      syncPriceSliderUI();
      syncSizeSliderUI();

      const hasCustomFiltersActive = () => {
        const q = (searchEl?.value || '').trim();
        const sortVal = sortEl?.value || 'featured';
        const guestsVal = guestsEl?.value || '';
        const marinaVal = marinaEl?.value || '';
        const pMin = parseInt(priceMinEl?.value || String(PRICE_SLIDER_MIN), 10);
        const pMax = parseInt(priceMaxEl?.value || String(PRICE_SLIDER_MAX), 10);
        const sMin = parseInt(sizeMinEl?.value || String(SIZE_SLIDER_MIN), 10);
        const sMax = parseInt(sizeMaxEl?.value || String(SIZE_SLIDER_MAX), 10);

        return Boolean(
          activeHomeTier ||
          instantOnly ||
          q ||
          sortVal !== 'featured' ||
          guestsVal ||
          marinaVal ||
          pMin > PRICE_SLIDER_MIN ||
          pMax < PRICE_SLIDER_MAX ||
          sMin > SIZE_SLIDER_MIN ||
          sMax < SIZE_SLIDER_MAX
        );
      };

      const renderFiltered = () => {
        if (!grid) return;

        const q = (searchEl?.value || '').trim().toLowerCase();
        const sortVal = sortEl?.value || 'featured';
        const guestsVal = guestsEl?.value || '';
        const marinaVal = marinaEl?.value || '';
        const pMin = parseInt(priceMinEl?.value || String(PRICE_SLIDER_MIN), 10);
        const pMax = parseInt(priceMaxEl?.value || String(PRICE_SLIDER_MAX), 10);
        const sMin = parseInt(sizeMinEl?.value || String(SIZE_SLIDER_MIN), 10);
        const sMax = parseInt(sizeMaxEl?.value || String(SIZE_SLIDER_MAX), 10);

        const anyNonTierFilter = Boolean(
          q ||
          instantOnly ||
          guestsVal ||
          marinaVal ||
          pMin > PRICE_SLIDER_MIN ||
          pMax < PRICE_SLIDER_MAX ||
          sMin > SIZE_SLIDER_MIN ||
          sMax < SIZE_SLIDER_MAX ||
          sortVal !== 'featured'
        );

        // Use featured pool only when on pure default Best Sellers tab without custom filters;
        // otherwise search across the entire active fleet so no matching yacht is hidden!
        const sourcePool = (!activeHomeTier && !anyNonTierFilter && featuredBoats.length > 0)
          ? featuredBoats
          : fullFleetBoats;

        let filtered = sourcePool.filter(boat => {
          if (activeHomeTier && activeHomeTier !== 'all' && resolveBoatTier(boat) !== activeHomeTier) {
            return false;
          }

          if (instantOnly) {
            const canInstant = Boolean(boat.has_live_ical || (boat.ical_feed_url && String(boat.ical_feed_url).trim()));
            if (!canInstant) return false;
          }

          if (q) {
            const hay = `${boat.name || ''} ${boat.manufacturer || ''} ${boat.model || ''} ${boat.location || ''} ${boat.short_description || ''} ${resolveBoatTier(boat)}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }

          const price = getBoatStartingPrice(boat);
          if (pMin > PRICE_SLIDER_MIN && price < pMin) return false;
          if (pMax < PRICE_SLIDER_MAX && price > pMax) return false;

          const len = Number(boat.length_ft) || 0;
          if (sMin > SIZE_SLIDER_MIN && len < sMin) return false;
          if (sMax < SIZE_SLIDER_MAX && len > sMax) return false;

          const cap = Number(boat.capacity) || 0;
          if (guestsVal === 'min-6' && cap < 6) return false;
          if (guestsVal === 'min-10' && cap < 10) return false;
          if (guestsVal === 'min-13' && cap < 13) return false;
          if (guestsVal === 'max-11' && cap > 11) return false;

          if (marinaVal && !matchesMarinaZone(boat.location, marinaVal)) return false;

          return true;
        });

        filtered = [...filtered];
        if (sortVal === 'price_asc') {
          filtered.sort((a, b) => getBoatStartingPrice(a) - getBoatStartingPrice(b));
        } else if (sortVal === 'price_desc') {
          filtered.sort((a, b) => getBoatStartingPrice(b) - getBoatStartingPrice(a));
        } else if (sortVal === 'size_asc') {
          filtered.sort((a, b) => (Number(a.length_ft) || 0) - (Number(b.length_ft) || 0));
        } else if (sortVal === 'size_desc') {
          filtered.sort((a, b) => (Number(b.length_ft) || 0) - (Number(a.length_ft) || 0));
        } else if (sortVal === 'capacity_desc') {
          filtered.sort((a, b) => (Number(b.capacity) || 0) - (Number(a.capacity) || 0) || (Number(b.length_ft) || 0) - (Number(a.length_ft) || 0));
        } else {
          // Featured / Best Sellers: prioritize featured/best-seller flags, then size ascending
          filtered.sort((a, b) => {
            const af = (a.is_best_seller || a.is_featured) ? 1 : 0;
            const bf = (b.is_best_seller || b.is_featured) ? 1 : 0;
            if (bf !== af) return bf - af;
            return (Number(a.length_ft) || 0) - (Number(b.length_ft) || 0);
          });
        }

        const isCustom = hasCustomFiltersActive();
        if (resetBtn) {
          resetBtn.classList.toggle('is-hidden', !isCustom);
        }

        const toShow = filtered.slice(0, visibleLimit);
        const remainingCount = Math.max(0, filtered.length - toShow.length);

        if (resultsBadge) {
          if (!isCustom) {
            resultsBadge.textContent = `Top Picks · ${filtered.length} Yachts`;
          } else {
            resultsBadge.textContent = `${filtered.length} ${filtered.length === 1 ? 'Yacht' : 'Yachts'} Matched`;
          }
        }

        if (showMoreBtn && showMoreLabel) {
          if (remainingCount > 0) {
            showMoreBtn.classList.remove('is-hidden');
            const stepAdd = Math.min(8, remainingCount);
            showMoreLabel.textContent = `Show ${stepAdd} More (${remainingCount} remaining)`;
          } else {
            showMoreBtn.classList.add('is-hidden');
          }
        }

        if (viewFleetBtn) {
          const spanEl = viewFleetBtn.querySelector('span:first-child') || viewFleetBtn;
          if (activeHomeTier && activeHomeTier !== 'all' && BOAT_TIER_META[activeHomeTier]) {
            const meta = BOAT_TIER_META[activeHomeTier];
            spanEl.textContent = `Open Full ${meta.label} Catalog`;
            viewFleetBtn.onclick = () => { window.location.href = `/ourfleet?tier=${encodeURIComponent(activeHomeTier)}`; };
          } else {
            spanEl.textContent = `View Full Fleet (${fullFleetBoats.length})`;
            viewFleetBtn.onclick = () => { window.location.href = '/ourfleet'; };
          }
        }

        if (toShow.length > 0) {
          const nextSig = buildGridSig(toShow);
          if (nextSig !== lastRenderedSig || !grid.querySelector('[data-boat-id]')) {
            lastRenderedSig = nextSig;
            grid.innerHTML = toShow.map((boat, idx) => renderBoatCard(boat, { eager: idx < 4, highPriority: idx < 2 })).join('');
            initBoatCards(grid);
            initLazyLoading();
          }
        } else {
          lastRenderedSig = '';
          grid.innerHTML = `
            <div class="col-span-full text-center py-10 bg-white rounded-xl border border-outline-variant">
              <span class="material-symbols-outlined text-[40px] text-outline-variant mb-2">search_off</span>
              <p class="font-body-md text-on-surface font-bold mb-1">No yachts match those exact filters</p>
              <p class="text-xs text-on-surface-variant mb-3">Try widening your price or size range, or reset filters.</p>
              <button type="button" id="home-empty-reset-btn" class="home-view-all-btn" style="padding:6px 14px;font-size:12px;">Reset All Filters</button>
            </div>
          `;
          document.getElementById('home-empty-reset-btn')?.addEventListener('click', resetAllHomeFilters);
        }
      };

      function resetAllHomeFilters() {
        activeHomeTier = '';
        instantOnly = false;
        visibleLimit = INITIAL_VISIBLE_CARDS;
        if (searchEl) searchEl.value = '';
        if (sortEl) sortEl.value = 'featured';
        if (guestsEl) guestsEl.value = '';
        if (marinaEl) marinaEl.value = '';
        if (instantBtn) {
          instantBtn.classList.remove('active');
          instantBtn.setAttribute('aria-pressed', 'false');
        }
        if (priceMinEl) priceMinEl.value = String(PRICE_SLIDER_MIN);
        if (priceMaxEl) priceMaxEl.value = String(PRICE_SLIDER_MAX);
        if (sizeMinEl) sizeMinEl.value = String(SIZE_SLIDER_MIN);
        if (sizeMaxEl) sizeMaxEl.value = String(SIZE_SLIDER_MAX);
        document.querySelectorAll('[data-home-tier]').forEach(b => {
          b.classList.toggle('active', (b.getAttribute('data-home-tier') || '') === '');
        });
        syncPriceSliderUI();
        syncSizeSliderUI();
        renderFiltered();
      }

      if (featuredBoats.length > 0 || fullFleetBoats.length > 0) {
        renderFiltered();
      } else if (!grid?.querySelector('[data-boat-id]')) {
        grid.innerHTML = `
          <div class="col-span-full text-center py-xl">
            <span class="material-symbols-outlined text-[48px] text-outline-variant mb-4">sailing</span>
            <p class="font-body-lg text-body-lg text-on-surface-variant">Our fleet is being updated. Check back soon!</p>
          </div>
        `;
      }

      // Wire up category pills
      document.querySelectorAll('[data-home-tier]').forEach(btn => {
        btn.addEventListener('click', () => {
          activeHomeTier = btn.getAttribute('data-home-tier') || '';
          visibleLimit = INITIAL_VISIBLE_CARDS;
          document.querySelectorAll('[data-home-tier]').forEach(b => {
            b.classList.toggle('active', (b.getAttribute('data-home-tier') || '') === activeHomeTier);
          });
          renderFiltered();
        });
      });

      const debouncedRender = debounce(() => {
        visibleLimit = INITIAL_VISIBLE_CARDS;
        renderFiltered();
      }, 60);

      searchEl?.addEventListener('input', debouncedRender);
      sortEl?.addEventListener('change', () => {
        visibleLimit = INITIAL_VISIBLE_CARDS;
        renderFiltered();
      });
      guestsEl?.addEventListener('change', () => {
        visibleLimit = INITIAL_VISIBLE_CARDS;
        renderFiltered();
      });
      marinaEl?.addEventListener('change', () => {
        visibleLimit = INITIAL_VISIBLE_CARDS;
        renderFiltered();
      });

      instantBtn?.addEventListener('click', () => {
        instantOnly = !instantOnly;
        visibleLimit = INITIAL_VISIBLE_CARDS;
        instantBtn.classList.toggle('active', instantOnly);
        instantBtn.setAttribute('aria-pressed', instantOnly ? 'true' : 'false');
        renderFiltered();
      });

      resetBtn?.addEventListener('click', resetAllHomeFilters);

      priceMinEl?.addEventListener('input', () => {
        syncPriceSliderUI('min');
        debouncedRender();
      });
      priceMaxEl?.addEventListener('input', () => {
        syncPriceSliderUI('max');
        debouncedRender();
      });

      sizeMinEl?.addEventListener('input', () => {
        syncSizeSliderUI('min');
        debouncedRender();
      });
      sizeMaxEl?.addEventListener('input', () => {
        syncSizeSliderUI('max');
        debouncedRender();
      });

      showMoreBtn?.addEventListener('click', () => {
        visibleLimit += 8;
        renderFiltered();
      });

    } catch (error) {
      console.error('Error loading featured boats:', error);
      if (grid && !grid.querySelector('[data-boat-id]')) {
        grid.innerHTML = `
          <div class="col-span-full text-center py-xl">
            <span class="material-symbols-outlined text-[48px] text-outline-variant mb-4">cloud_off</span>
            <p class="font-body-lg text-body-lg text-on-surface-variant">Unable to load fleet. Please try again later.</p>
          </div>
        `;
      }
    }
  })();

  const loadBoatCountPromise = (async () => {
    try {
      const count = await getBoatCount();
      const countEl = document.getElementById('dynamic-fleet-size');
      if (countEl) {
        countEl.textContent = `${count} Boats`;
      }
      const countDescEl = document.getElementById('dynamic-fleet-description-count');
      if (countDescEl) {
        countDescEl.textContent = `${count}`;
      }
    } catch (err) {
      console.warn('Could not load boat count', err);
    }
  })();

  await Promise.all([loadSettingsPromise, loadBoatsPromise, loadBoatCountPromise]);

  // 3. Initialize lazy loading for all images immediately
  initLazyLoading();

  // 4. Lazy-load Leaflet & Marina Map only when user scrolls near #marina-map
  const mapEl = document.getElementById('marina-map');
  if (mapEl) {
    let mapStarted = false;
    const startMap = () => {
      if (mapStarted) return;
      mapStarted = true;
      Promise.all([
        import('../utils/leaflet-loader.js'),
        import('../components/map.js')
      ])
        .then(([{ ensureLeaflet }, { initMarinaMap }]) => ensureLeaflet().then(() => initMarinaMap()))
        .catch(() => {});
    };
    if ('IntersectionObserver' in window) {
      const mapObs = new IntersectionObserver((entries) => {
        if (entries.some(e => e.isIntersecting)) {
          mapObs.disconnect();
          startMap();
        }
      }, { rootMargin: '600px 0px' });
      mapObs.observe(mapEl);
    } else {
      setTimeout(startMap, 1200);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomePage);
} else {
  initHomePage();
}
