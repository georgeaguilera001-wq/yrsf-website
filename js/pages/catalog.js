/**
 * YRSF — Boat Catalog Page Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { initToastContainer } from '../components/toast.js';
import { getBoats } from '../services/boats.js';
import { peekCachedFleetBundle } from '../services/fleet-bootstrap.js';
import { renderBoatCard, initBoatCards } from '../components/boat-card.js?v=20261223v1730';
import { renderFilterBar, initFilterBar } from '../components/filter-bar.js';
import { initLazyLoading } from '../utils/lazy-load.js';
import { getUrlParam, setUrlParams, renderSkeletons } from '../utils/dom.js';
import { getFavorites } from '../utils/favorites.js';

async function initCatalogPage() {
  initNavbar('boats');
  initFooter();
  initToastContainer();

  const grid = document.getElementById('boats-grid');
  const countEl = document.getElementById('results-count');
  const emptyState = document.getElementById('empty-state');
  const filterContainer = document.getElementById('filter-bar-container');
  const shareBanner = document.getElementById('favorites-share-banner');
  const shareWhatsappBtn = document.getElementById('share-whatsapp-btn');
  const shareSmsBtn = document.getElementById('share-sms-btn');
  const shareGroupBtn = document.getElementById('share-group-btn');

  // Check if showing favorites only
  const showFavorites = getUrlParam('favorites') === 'true';

  // Render filter bar
  if (filterContainer) {
    filterContainer.innerHTML = renderFilterBar(showFavorites);
  }
  
  if (showFavorites) {
    const header = document.querySelector('header');
    if (header) {
      const h1 = header.querySelector('h1');
      const span = header.querySelector('span');
      const p = header.querySelector('p');
      
      if (h1) h1.textContent = 'Your Favorites';
      if (span) span.classList.add('hidden');
      if (p) p.classList.add('hidden');
    }
  }

  // Restore search, sort & tier from URL
  const urlSearch = getUrlParam('search');
  if (urlSearch) {
    const searchInput = document.getElementById('search-input');
    if (searchInput) searchInput.value = urlSearch;
  }
  const urlSort = getUrlParam('sort');
  if (urlSort) {
    const sortSelect = document.getElementById('sort-select');
    if (sortSelect && Array.from(sortSelect.options).some(o => o.value === urlSort)) {
      sortSelect.value = urlSort;
    }
  }
  const urlTier = (getUrlParam('tier') || getUrlParam('category') || '').toLowerCase();

  let renderGeneration = 0;

  /** Progressive Grid Render: inserts boat cards batch by batch with cancellation guard so concurrent calls never duplicate cards */
  function renderProgressiveGrid(boats) {
    if (!grid) return;
    const myGen = ++renderGeneration;
    grid.innerHTML = '';
    let idx = 0;
    const firstBatchSize = window.innerWidth < 1024 ? 6 : 12;
    const nextBatchSize = 12;
    function nextBatch() {
      if (myGen !== renderGeneration) return;
      const size = idx === 0 ? firstBatchSize : nextBatchSize;
      const slice = boats.slice(idx, idx + size);
      if (slice.length === 0) return;
      const startIdx = idx;
      const html = slice.map((boat, localIdx) => {
        const gIdx = startIdx + localIdx;
        return renderBoatCard(boat, { eager: gIdx < 5, highPriority: gIdx < 2 });
      }).join('');
      grid.insertAdjacentHTML('beforeend', html);
      initBoatCards(grid);
      initLazyLoading();
      idx += size;
      if (idx < boats.length) {
        requestAnimationFrame(nextBatch);
      }
    }
    nextBatch();
  }

  /** Load and render boats */
  async function loadBoats(filters = {}) {
    if (!grid) return;

    // Check instant cache if no filters applied yet (populated even if visitor only opened homepage first!)
    const isDefaultFilter = !filters.search && !filters.tierCategory && (!filters.sortBy || filters.sortBy === 'length_asc') && !filters.minCapacity && !filters.maxCapacity && !filters.minLength && !filters.maxLength;
    if (isDefaultFilter && !showFavorites) {
      try {
        const instantBundle = peekCachedFleetBundle();
        if (instantBundle && Array.isArray(instantBundle.boats) && instantBundle.boats.length > 0) {
          renderProgressiveGrid(instantBundle.boats);
          if (countEl) countEl.textContent = `${instantBundle.boats.length}  yacht${instantBundle.boats.length !== 1 ? 's' : ''} found`;
        } else {
          const cachedPublic = localStorage.getItem('yrsf_public_fleet_cache');
          if (cachedPublic && cachedPublic !== 'undefined') {
            const parsed = JSON.parse(cachedPublic);
            if (parsed && parsed.length > 0) {
              renderProgressiveGrid(parsed);
            }
          }
        }
      } catch(e) {}
    }

    if (grid.innerHTML.trim() === '') {
      grid.innerHTML = renderSkeletons(6);
    }
    if (emptyState) emptyState.classList.add('hidden');

    try {
      const { data: boats, count } = await getBoats({
        search: filters.search || '',
        sortBy: filters.sortBy || 'length_asc',
        tierCategory: filters.tierCategory || '',
        minCapacity: filters.minCapacity,
        maxCapacity: filters.maxCapacity,
        minLength: filters.minLength,
        maxLength: filters.maxLength,
        limit: 60
      });

      if (isDefaultFilter && !showFavorites && boats && boats.length > 0) {
        try { localStorage.setItem('yrsf_public_fleet_cache', JSON.stringify(boats)); } catch(e) {}
      }

      // Filter favorites client-side if needed
      let displayBoats = boats;
      if (showFavorites) {
        const favIds = getFavorites();
        displayBoats = boats.filter(b => favIds.includes(b.id));
      }

      if (displayBoats.length > 0) {
        renderProgressiveGrid(displayBoats);
        if (emptyState) emptyState.classList.add('hidden');
        
        // Show share banner if viewing favorites
        if (showFavorites && shareBanner) {
          shareBanner.classList.remove('hidden');
          shareBanner.classList.add('flex');
          
          const buildShareData = async () => {
            let phone = '13059902192';
            try {
              const { getSetting } = await import('../services/settings.js');
              const waSetting = await getSetting('whatsapp_number');
              if (waSetting?.value) {
                phone = String(waSetting.value).replace(/\D/g, '');
              }
            } catch(e) {}
            
            const origin = window.location.origin;
            const boatLinks = displayBoats.map((b, i) => `${i+1}. ${b.name} - ${origin}/boats/${b.slug}`).join('\n');
            const text = `Check out these yachts I saved on YRSF!\n\n${boatLinks}`;
            return { phone, text };
          };

          // WhatsApp Share
          if (shareWhatsappBtn) {
            shareWhatsappBtn.onclick = async () => {
              const { phone, text } = await buildShareData();
              window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
            };
          }

          // SMS Share
          if (shareSmsBtn) {
            shareSmsBtn.onclick = async () => {
              const { phone, text } = await buildShareData();
              const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
              const separator = isIOS ? '&' : '?';
              window.open(`sms:${phone}${separator}body=${encodeURIComponent(text)}`, '_self');
            };
          }

          // Group Share
          if (shareGroupBtn) {
            shareGroupBtn.onclick = async () => {
              const { text } = await buildShareData();
              if (navigator.share) {
                try {
                  await navigator.share({
                    title: 'My Saved Yachts',
                    text: text
                  });
                } catch (err) {}
              } else {
                try {
                  await navigator.clipboard.writeText(text);
                  import('../components/toast.js').then(({ showToast }) => {
                    showToast('List copied to clipboard!', 'success');
                  });
                } catch (err) {
                  console.error('Failed to copy', err);
                }
              }
            };
          }
        }
      } else {
        grid.innerHTML = '';
        if (emptyState) emptyState.classList.remove('hidden');
        if (shareBanner) {
          shareBanner.classList.add('hidden');
          shareBanner.classList.remove('flex');
        }
      }

      // Update count
      if (countEl) {
        const label = showFavorites ? 'favorite' : '';
        countEl.textContent = `${displayBoats.length} ${label} yacht${displayBoats.length !== 1 ? 's' : ''} found`;
      }

      // Update URL params
      setUrlParams({
        search: filters.search || null,
        tier: filters.tierCategory || null,
        sort: filters.sortBy !== 'length_asc' ? filters.sortBy : null
      });

    } catch (error) {
      console.error('Error loading boats:', error);
      grid.innerHTML = `
        <div class="col-span-full text-center py-xl">
          <span class="material-symbols-outlined text-[48px] text-outline-variant mb-4 block">cloud_off</span>
          <p class="font-body-lg text-body-lg text-on-surface-variant">Unable to load fleet. Please try again later.</p>
        </div>
      `;
    }

    // Re-init lazy loading
    initLazyLoading();
  }

  // Initialize filter bar with callback
  initFilterBar((filters) => {
    loadBoats(filters);
  }, urlTier);

  // Grid size slider logic
  const gridSlider = document.getElementById('grid-size-slider');
  if (gridSlider && grid) {
    gridSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      
      // Remove all grid-cols classes for md, lg, and xl breakpoints
      const classesToRemove = Array.from(grid.classList).filter(c => 
        c.startsWith('xl:grid-cols-') || c.startsWith('lg:grid-cols-') || c.startsWith('md:grid-cols-')
      );
      grid.classList.remove(...classesToRemove);
      
      // Apply new grid columns (making cards smaller or larger)
      grid.classList.add(`xl:grid-cols-${val}`);
      grid.classList.add(`lg:grid-cols-${val}`);
      grid.classList.add(`md:grid-cols-${Math.max(2, val - 1)}`);
    });
  }

  // Initial load
  await loadBoats({ search: urlSearch || '', sortBy: urlSort || 'length_asc' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCatalogPage);
} else {
  initCatalogPage();
}

