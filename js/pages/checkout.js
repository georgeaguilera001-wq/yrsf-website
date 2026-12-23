import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { showBoatLocationMap } from '../components/location-map-modal.js';
import { escapeHtml } from '../utils/dom.js';

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normPhone(s) {
  let digits = String(s || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  return digits;
}

function normEmail(s) {
  return String(s || '').trim().toLowerCase();
}

function isPlaceholderName(name) {
  const n = normName(name);
  return !n || n === 'tbd' || n === 'guest' || /^boat\s*\d+\s*guest$/.test(n) || /^pending\b/.test(n);
}

async function initCheckoutPage() {
  initNavbar();
  initFooter();

  const params = new URLSearchParams(window.location.search);
  const bookingId = params.get('id');
  const groupIdsParam = params.get('ids');
  const groupIdList = groupIdsParam
    ? groupIdsParam.split(',').map(s => s.trim()).filter(Boolean)
    : [];
  const isCombinedGroup = groupIdList.length >= 2;

  const loadingState = document.getElementById('loading-state');
  const errorState = document.getElementById('error-state');
  const contentState = document.getElementById('checkout-content');
  const errorBanner = document.getElementById('rep-validation-error');
  const errorBannerText = document.getElementById('rep-validation-error-text');

  function showValidationError(msg) {
    if (!errorBanner || !errorBannerText) return;
    if (msg) {
      errorBannerText.textContent = msg;
      errorBanner.classList.remove('hidden');
    } else {
      errorBannerText.textContent = '';
      errorBanner.classList.add('hidden');
    }
  }

  if (!bookingId && groupIdList.length === 0) {
    loadingState.classList.add('hidden');
    errorState.classList.remove('hidden');
    document.getElementById('error-message').textContent = 'No booking ID provided in URL.';
    return;
  }

  let bookingData = null;
  let groupBookings = [];
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  let totalAddonsPrice = 0;
  let lastRefreshAt = 0;

  const queryUrl = isCombinedGroup
    ? `/api/checkout?ids=${encodeURIComponent(groupIdList.join(','))}`
    : `/api/checkout?id=${encodeURIComponent(bookingId || groupIdList[0])}`;

  function updateSummary() {
    if (!bookingData && groupBookings.length === 0) return;
    const list = isCombinedGroup && groupBookings.length >= 2 ? groupBookings : [bookingData];
    const baseTotal = list.reduce((s, b) => s + (parseFloat(b?.total_price) || 0), 0);
    const baseDep = list.reduce((s, b) => s + (parseFloat(b?.deposit_amount) || 0), 0);
    const baseOriginalTotal = list.reduce((s, b) => {
      const actual = parseFloat(b?.total_price) || 0;
      const orig = parseFloat(b?.original_total_price);
      return s + (b?.has_discount && orig > actual ? orig : actual);
    }, 0);
    const totalDiscountSavings = Math.max(0, Math.round((baseOriginalTotal - baseTotal) * 100) / 100);
    const hasPortalDiscount = totalDiscountSavings > 0.05;

    const newTotal = baseTotal + totalAddonsPrice;
    const newOriginalTotal = baseOriginalTotal + totalAddonsPrice;
    const newDep = baseDep + (totalAddonsPrice / 2);
    const newBal = Math.max(0, newTotal - newDep);

    document.getElementById('summ-total').textContent = formatter.format(newTotal);
    document.getElementById('summ-deposit').textContent = formatter.format(newDep);
    document.getElementById('summ-balance').textContent = formatter.format(newBal);
    document.getElementById('summ-addons').textContent = formatter.format(totalAddonsPrice);

    const origRow = document.getElementById('summ-original-row');
    const origValEl = document.getElementById('summ-original-total');
    const discRow = document.getElementById('summ-discount-row');
    const discValEl = document.getElementById('summ-discount');
    const totalLabelEl = document.getElementById('summ-total-label');

    if (origRow && origValEl && discRow && discValEl) {
      if (hasPortalDiscount) {
        origValEl.textContent = formatter.format(newOriginalTotal);
        discValEl.textContent = `-${formatter.format(totalDiscountSavings)}`;
        origRow.classList.remove('hidden');
        discRow.classList.remove('hidden');
        if (totalLabelEl) totalLabelEl.textContent = 'Discounted Charter Price';
      } else {
        origRow.classList.add('hidden');
        discRow.classList.add('hidden');
        if (totalLabelEl) totalLabelEl.textContent = 'Total Charter Price';
      }
    }

    const addonsRow = document.getElementById('summ-addons-row');
    if (addonsRow) {
      if (totalAddonsPrice > 0) addonsRow.classList.remove('hidden');
      else addonsRow.classList.add('hidden');
    }
  }

  function renderSingleSummary() {
    if (!bookingData) return;
    document.getElementById('summ-boat').textContent = bookingData.boat_name || 'Luxury Yacht';
    const boatImg = document.getElementById('summ-boat-img');
    if (boatImg) {
      if (bookingData.boat_image) {
        boatImg.src = bookingData.boat_image;
        boatImg.classList.remove('hidden');
      } else {
        boatImg.classList.add('hidden');
      }
    }
    document.getElementById('summ-date').textContent = bookingData.booking_date || 'TBD';
    document.getElementById('summ-time').textContent = bookingData.start_time || 'TBD';
    document.getElementById('summ-duration').textContent = bookingData.duration_hours || '4';

    const locBlock = document.getElementById('summ-location-block');
    const locText = document.getElementById('summ-location');
    const locBtn = document.getElementById('summ-location-btn');
    const addr = String(bookingData.boat_location || '').trim();
    if (locBlock && locText) {
      if (addr) {
        locText.textContent = addr;
        locBlock.classList.remove('hidden');
        if (locBtn) {
          locBtn.style.cursor = 'pointer';
          locBtn.title = 'Click to view boat location on map';
          locBtn.onclick = () => showBoatLocationMap(bookingData.boat_name || 'Luxury Yacht', addr);
        }
      } else {
        locText.textContent = '';
        locBlock.classList.add('hidden');
      }
    }
  }

  function renderGroupSummary() {
    document.getElementById('single-summary-vessel-block')?.classList.add('hidden');
    const groupSummBlock = document.getElementById('group-summary-vessels-block');
    if (!groupSummBlock || groupBookings.length === 0) return;

    groupSummBlock.classList.remove('hidden');
    const first = groupBookings[0];
    const uniqueLocations = Array.from(
      new Set(groupBookings.map(b => String(b.boat_location || '').trim()).filter(Boolean))
    );
    const singleSharedLocation = uniqueLocations.length === 1 ? uniqueLocations[0] : '';

    groupSummBlock.innerHTML = `
      <div class="pb-3 border-b border-outline-variant">
        <p class="text-xs text-on-surface-variant font-bold uppercase tracking-wider mb-1">Shared Departure</p>
        <p class="font-bold text-on-surface flex items-center gap-2 text-sm"><span class="material-symbols-outlined text-secondary text-sm">calendar_month</span> ${escapeHtml(first.booking_date || 'TBD')}</p>
        <p class="font-bold text-on-surface flex items-center gap-2 text-sm mt-1"><span class="material-symbols-outlined text-secondary text-sm">schedule</span> ${escapeHtml(first.start_time || 'TBD')} (${escapeHtml(String(first.duration_hours || 4))} hours)</p>
        ${singleSharedLocation ? `
          <div class="mt-2 pt-2 border-t border-outline-variant">
            <p class="text-xs text-on-surface-variant font-bold uppercase tracking-wider mb-0.5">Boat Address</p>
            <button type="button" class="group-map-btn font-bold text-on-surface hover:text-secondary transition-colors flex items-start gap-2 text-left text-xs" style="cursor:pointer" data-boat-name="${escapeHtml(first.boat_name || 'Group Charter')}" data-boat-addr="${escapeHtml(singleSharedLocation)}">
              <span class="material-symbols-outlined text-secondary text-sm shrink-0 mt-0.5">location_on</span>
              <span>${escapeHtml(singleSharedLocation)}</span>
            </button>
          </div>
        ` : ''}
      </div>
      <div class="space-y-3">
        <p class="text-xs text-on-surface-variant font-bold uppercase tracking-wider">Yachts in Group (${groupBookings.length})</p>
        ${groupBookings.map((b, idx) => {
          const bAddr = String(b.boat_location || '').trim();
          return `
            <div class="p-3 rounded-xl bg-white border border-outline-variant space-y-1.5">
              <div class="flex items-center gap-3">
                ${b.boat_image ? `<img src="${escapeHtml(b.boat_image)}" alt="" class="w-12 h-10 object-cover rounded shadow-sm shrink-0"/>` : ''}
                <div class="min-w-0 flex-1">
                  <p class="font-bold text-xs text-on-surface truncate">Boat ${idx + 1}: ${escapeHtml(b.boat_name || 'Yacht')}</p>
                  <p class="text-xs text-on-surface-variant">
                    ${b.has_discount && parseFloat(b.original_total_price) > parseFloat(b.total_price)
                      ? `<span class="line-through mr-1">${formatter.format(parseFloat(b.original_total_price))}</span><span class="font-bold text-red-600">${formatter.format(parseFloat(b.total_price) || 0)}</span>`
                      : `Total ${formatter.format(parseFloat(b.total_price) || 0)}`
                    } &bull; Dep ${formatter.format(parseFloat(b.deposit_amount) || 0)}
                  </p>
                </div>
              </div>
              ${(!singleSharedLocation && bAddr) ? `
                <button type="button" class="group-map-btn text-xs text-on-surface hover:text-secondary transition-colors flex items-start gap-1.5 text-left font-semibold pt-1 border-t border-outline-variant w-full" style="cursor:pointer" data-boat-name="${escapeHtml(b.boat_name || `Boat ${idx + 1}`)}" data-boat-addr="${escapeHtml(bAddr)}">
                  <span class="material-symbols-outlined text-secondary text-sm shrink-0">location_on</span>
                  <span>${escapeHtml(bAddr)}</span>
                </button>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    groupSummBlock.querySelectorAll('.group-map-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        showBoatLocationMap(btn.dataset.boatName || 'Yacht', btn.dataset.boatAddr || '');
      });
    });

    // Keep per-boat header title and deposit badge synced on the left representative cards
    const cards = Array.from(document.querySelectorAll('#group-guests-section .group-rep-card'));
    cards.forEach((card, idx) => {
      const b = groupBookings[idx];
      if (!b) return;
      card.dataset.boatName = b.boat_name || `Boat ${idx + 1}`;
      const h4 = card.querySelector('h4');
      if (h4) h4.textContent = b.boat_name || `Yacht ${idx + 1}`;
      const depPill = card.querySelector('.group-rep-deposit-pill');
      if (depPill) depPill.textContent = `Deposit: ${formatter.format(parseFloat(b.deposit_amount) || 0)}`;
    });
  }

  async function refreshPortalDetailsLive() {
    const now = Date.now();
    if (now - lastRefreshAt < 2500) return;
    lastRefreshAt = now;
    try {
      const res = await fetch(`${queryUrl}&_t=${now}`, { cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      if (isCombinedGroup && Array.isArray(fresh.bookings) && fresh.bookings.length >= 2) {
        groupBookings = fresh.bookings;
        bookingData = groupBookings[0];
        renderGroupSummary();
      } else if (fresh.booking || (Array.isArray(fresh.bookings) && fresh.bookings[0])) {
        bookingData = fresh.booking || fresh.bookings[0];
        renderSingleSummary();
      }
      updateSummary();
    } catch {
      // Silent background refresh — ignore transient offline errors
    }
  }

  try {
    lastRefreshAt = Date.now();
    const res = await fetch(`${queryUrl}&_t=${lastRefreshAt}`, { cache: 'no-store' });
    const data = await res.json();

    if (!res.ok || (!data.booking && (!data.bookings || data.bookings.length === 0))) {
      throw new Error(data.error || 'Failed to fetch booking details');
    }

    const activeAddons = data.available_addons || data.booking?.available_addons || [];

    if (isCombinedGroup && Array.isArray(data.bookings) && data.bookings.length >= 2) {
      groupBookings = data.bookings;
      bookingData = groupBookings[0];

      // Switch UI into Multi-Boat Group Charter mode
      const titleEl = document.getElementById('checkout-page-title');
      const subtitleEl = document.getElementById('checkout-page-subtitle');
      if (titleEl) titleEl.textContent = `Complete Your Group Charter (${groupBookings.length} Yachts)`;
      if (subtitleEl) {
        subtitleEl.textContent = 'Each yacht requires its own separate representative (different full name, phone number, and email address) before paying the combined group deposit.';
      }

      const singleSection = document.getElementById('single-guest-section');
      if (singleSection) {
        singleSection.classList.add('hidden');
        singleSection.querySelectorAll('input').forEach(inp => { inp.required = false; inp.disabled = true; });
      }

      const groupSection = document.getElementById('group-guests-section');
      if (groupSection) {
        groupSection.classList.remove('hidden');
        const firstNormName = normName(groupBookings[0].customer_name);
        const firstNormPhone = normPhone(groupBookings[0].customer_phone);
        const firstNormEmail = normEmail(groupBookings[0].customer_email);

        groupSection.innerHTML = `
          <div class="p-4 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex items-start gap-3">
            <span class="material-symbols-outlined text-blue-700 text-lg shrink-0 mt-0.5">groups</span>
            <div>
              <p class="font-bold">Maritime Bareboat Requirement — One Distinct Representative Per Yacht</p>
              <p class="mt-0.5 text-blue-800">Please enter a separate person for each yacht below. Two boats in the same group cannot share the same <b>full name</b>, <b>phone number</b>, or <b>email address</b>.</p>
            </div>
          </div>
        ` + groupBookings.map((b, idx) => {
          // For Boat 2+, clear any placeholder or accidentally duplicated Boat 1 contact info so they enter the real 2nd person
          let preName = isPlaceholderName(b.customer_name) ? '' : (b.customer_name || '');
          let prePhone = b.customer_phone || '';
          let preEmail = b.customer_email || '';
          if (idx > 0) {
            if (normName(preName) && normName(preName) === firstNormName) preName = '';
            if (normPhone(prePhone) && normPhone(prePhone) === firstNormPhone) prePhone = '';
            if (normEmail(preEmail) && normEmail(preEmail) === firstNormEmail) preEmail = '';
            if (normPhone(prePhone) === '0000000000') prePhone = '';
          }
          const preGuests = b.guest_count || 8;
          const badgeLabel = idx === 0 ? 'Primary Organizer (Boat 1)' : `Boat ${idx + 1} Representative (Must Be Different Person)`;

          return `
            <div class="group-rep-card p-5 rounded-2xl border border-outline-variant bg-surface-container-lowest space-y-4" data-booking-id="${escapeHtml(b.id)}" data-boat-name="${escapeHtml(b.boat_name || `Boat ${idx + 1}`)}">
              <div class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-3">
                <div class="flex items-center gap-2">
                  <span class="w-7 h-7 rounded-lg bg-secondary text-white text-xs font-extrabold flex items-center justify-center">${idx + 1}</span>
                  <div>
                    <h4 class="font-bold text-base text-on-surface">${escapeHtml(b.boat_name || `Yacht ${idx + 1}`)}</h4>
                    <p class="text-xs text-on-surface-variant">${badgeLabel}</p>
                  </div>
                </div>
                <span class="group-rep-deposit-pill text-xs font-bold px-3 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                  Deposit: ${formatter.format(parseFloat(b.deposit_amount) || 0)}
                </span>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label class="block font-bold text-sm text-on-surface mb-1">Full Name *</label>
                  <input type="text" required value="${escapeHtml(preName)}" placeholder="${idx === 0 ? 'e.g. John Doe' : 'Different person full name'}" class="rep-name w-full px-4 py-2 bg-white border border-outline-variant rounded-lg focus:ring-2 focus:ring-secondary"/>
                </div>
                <div>
                  <label class="block font-bold text-sm text-on-surface mb-1">Guests on Boat ${idx + 1} *</label>
                  <input type="number" required min="1" max="150" value="${escapeHtml(String(preGuests))}" class="rep-guests w-full px-4 py-2 bg-white border border-outline-variant rounded-lg focus:ring-2 focus:ring-secondary"/>
                </div>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label class="block font-bold text-sm text-on-surface mb-1">Email Address *</label>
                  <input type="email" required value="${escapeHtml(preEmail)}" placeholder="${idx === 0 ? 'john@example.com' : 'Different email address'}" class="rep-email w-full px-4 py-2 bg-white border border-outline-variant rounded-lg focus:ring-2 focus:ring-secondary"/>
                </div>
                <div>
                  <label class="block font-bold text-sm text-on-surface mb-1">Phone Number *</label>
                  <input type="tel" required value="${escapeHtml(prePhone)}" placeholder="(305) 555-5555" class="rep-phone w-full px-4 py-2 bg-white border border-outline-variant rounded-lg focus:ring-2 focus:ring-secondary"/>
                </div>
              </div>
            </div>
          `;
        }).join('');

        // Live validation as customer types
        groupSection.querySelectorAll('input').forEach(inp => {
          inp.addEventListener('input', () => validateGroupInputs({ checkComplete: false }));
          inp.addEventListener('blur', () => validateGroupInputs({ checkComplete: false }));
        });
      }

      // Render Multi-Boat Summary on Right Column
      renderGroupSummary();
    } else {
      // Single-Boat Checkout Mode
      bookingData = data.booking || data.bookings[0];
      renderSingleSummary();

      if (bookingData.customer_name && !isPlaceholderName(bookingData.customer_name)) {
        document.getElementById('cust-name').value = bookingData.customer_name;
      }
      if (bookingData.customer_email) document.getElementById('cust-email').value = bookingData.customer_email;
      if (bookingData.customer_phone && normPhone(bookingData.customer_phone) !== '0000000000') {
        document.getElementById('cust-phone').value = bookingData.customer_phone;
      }
      if (bookingData.guest_count) document.getElementById('cust-guests').value = bookingData.guest_count;

      // If this single boat is linked to a group charter, live-check against sibling representatives
      if (Array.isArray(bookingData.group_siblings) && bookingData.group_siblings.length > 0) {
        ['cust-name', 'cust-email', 'cust-phone'].forEach(id => {
          document.getElementById(id)?.addEventListener('input', () => validateSingleAgainstSiblings());
        });
      }
    }

    updateSummary();

    // Auto-refresh summary when customer returns to tab (e.g. after admin edits time or details)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshPortalDetailsLive();
    });
    window.addEventListener('focus', refreshPortalDetailsLive);

    // Load Add-ons
    const addonsContainer = document.getElementById('checkout-addons-container');
    if (addonsContainer) {
      try {
        if (activeAddons.length === 0) {
          addonsContainer.innerHTML = '<div class="text-sm text-on-surface-variant italic">No optional add-ons available.</div>';
        } else {
          addonsContainer.innerHTML = activeAddons.map(addon => `
            <div class="checkout-addon-row flex items-start justify-between p-3 rounded-xl bg-surface-container-lowest border border-outline-variant">
              <label class="flex flex-1 items-start gap-3 cursor-pointer text-sm font-bold text-on-surface">
                <input type="checkbox" data-id="${addon.id}" data-name="${addon.name.replace(/"/g, '&quot;')}" data-price="${addon.price_value || 0}" class="checkout-addon-cb mt-0.5 w-5 h-5 text-secondary rounded focus:ring-secondary focus:ring-offset-0">
                <span class="flex flex-col">
                  <span>${escapeHtml(addon.name)}</span>
                  <span class="text-xs font-normal text-on-surface-variant mt-0.5">${escapeHtml(addon.description || '')}</span>
                </span>
              </label>
              <div class="flex items-center gap-3 ml-4">
                <span class="text-sm font-bold text-secondary w-16 text-right whitespace-nowrap">$${(parseFloat(addon.price_value) || 0).toFixed(2)}</span>
                <select class="checkout-addon-qty bg-surface-container border border-outline-variant rounded-lg px-2 py-1 text-sm outline-none" disabled>
                  ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option value="${n}">${n}</option>`).join('')}
                </select>
              </div>
            </div>
          `).join('');

          function recalc() {
            totalAddonsPrice = 0;
            addonsContainer.querySelectorAll('.checkout-addon-row').forEach(r => {
              const c = r.querySelector('.checkout-addon-cb');
              const q = r.querySelector('.checkout-addon-qty');
              if (c.checked) {
                totalAddonsPrice += (parseFloat(c.dataset.price) || 0) * (parseInt(q.value, 10) || 1);
              }
            });
            updateSummary();
          }

          addonsContainer.querySelectorAll('.checkout-addon-row').forEach(row => {
            const cb = row.querySelector('.checkout-addon-cb');
            const qty = row.querySelector('.checkout-addon-qty');
            cb.addEventListener('change', () => {
              qty.disabled = !cb.checked;
              recalc();
            });
            qty.addEventListener('change', recalc);
          });
        }
      } catch (e) {
        console.error(e);
        addonsContainer.innerHTML = '<div class="text-sm text-red-600 italic">Failed to load add-ons.</div>';
      }
    }

    loadingState.classList.add('hidden');
    contentState.classList.remove('hidden');
  } catch (err) {
    console.error(err);
    loadingState.classList.add('hidden');
    errorState.classList.remove('hidden');
    document.getElementById('error-message').textContent = err.message;
  }

  function markFieldInvalid(inputEl, isBad) {
    if (!inputEl) return;
    if (isBad) {
      inputEl.classList.add('bg-red-50');
      inputEl.style.borderColor = '#ef4444';
    } else {
      inputEl.classList.remove('bg-red-50');
      inputEl.style.borderColor = '';
    }
  }

  function validateSingleAgainstSiblings() {
    if (!bookingData || !Array.isArray(bookingData.group_siblings) || bookingData.group_siblings.length === 0) {
      showValidationError('');
      return true;
    }
    const nameEl = document.getElementById('cust-name');
    const phoneEl = document.getElementById('cust-phone');
    const emailEl = document.getElementById('cust-email');
    const n = normName(nameEl?.value);
    const p = normPhone(phoneEl?.value);
    const e = normEmail(emailEl?.value);

    markFieldInvalid(nameEl, false);
    markFieldInvalid(phoneEl, false);
    markFieldInvalid(emailEl, false);

    for (const sib of bookingData.group_siblings) {
      if (n && n === normName(sib.customer_name)) {
        markFieldInvalid(nameEl, true);
        showValidationError(`Each boat in your group requires a different representative. "${nameEl.value.trim()}" is already the representative for ${sib.boat_name || 'the other yacht'}.`);
        return false;
      }
      if (p && p.length >= 7 && p === normPhone(sib.customer_phone)) {
        markFieldInvalid(phoneEl, true);
        showValidationError(`Each boat in your group requires a different phone number than ${sib.boat_name || 'the other yacht'}.`);
        return false;
      }
      if (e && e === normEmail(sib.customer_email)) {
        markFieldInvalid(emailEl, true);
        showValidationError(`Each boat in your group requires a different email address than ${sib.boat_name || 'the other yacht'}.`);
        return false;
      }
    }
    showValidationError('');
    return true;
  }

  function validateGroupInputs({ checkComplete = true } = {}) {
    const cards = Array.from(document.querySelectorAll('#group-guests-section .group-rep-card'));
    const seenNames = new Map();
    const seenPhones = new Map();
    const seenEmails = new Map();
    let firstErr = '';

    cards.forEach((card, idx) => {
      const boatLabel = `Boat ${idx + 1} (${card.dataset.boatName || 'Yacht'})`;
      const nameEl = card.querySelector('.rep-name');
      const phoneEl = card.querySelector('.rep-phone');
      const emailEl = card.querySelector('.rep-email');

      markFieldInvalid(nameEl, false);
      markFieldInvalid(phoneEl, false);
      markFieldInvalid(emailEl, false);

      const n = normName(nameEl?.value);
      const p = normPhone(phoneEl?.value);
      const e = normEmail(emailEl?.value);

      if (checkComplete) {
        if (!n || isPlaceholderName(n)) {
          markFieldInvalid(nameEl, true);
          if (!firstErr) firstErr = `Please enter the representative's full name for ${boatLabel}.`;
        } else if (p.length < 7) {
          markFieldInvalid(phoneEl, true);
          if (!firstErr) firstErr = `Please enter a valid phone number for ${boatLabel}.`;
        } else if (!e || !e.includes('@')) {
          markFieldInvalid(emailEl, true);
          if (!firstErr) firstErr = `Please enter a valid email address for ${boatLabel}.`;
        }
      }

      if (n && !isPlaceholderName(n)) {
        if (seenNames.has(n)) {
          markFieldInvalid(nameEl, true);
          if (!firstErr) firstErr = `${boatLabel} cannot have the same full name as ${seenNames.get(n)}. Each yacht needs its own separate representative.`;
        } else {
          seenNames.set(n, boatLabel);
        }
      }

      if (p && p.length >= 7) {
        if (seenPhones.has(p)) {
          markFieldInvalid(phoneEl, true);
          if (!firstErr) firstErr = `${boatLabel} cannot use the same phone number as ${seenPhones.get(p)}. Please provide that representative's own phone number.`;
        } else {
          seenPhones.set(p, boatLabel);
        }
      }

      if (e && e.includes('@')) {
        if (seenEmails.has(e)) {
          markFieldInvalid(emailEl, true);
          if (!firstErr) firstErr = `${boatLabel} cannot use the same email address as ${seenEmails.get(e)}. Please provide that representative's own email address.`;
        } else {
          seenEmails.set(e, boatLabel);
        }
      }
    });

    showValidationError(firstErr);
    return !firstErr;
  }

  // Handle Form Submission
  const form = document.getElementById('checkout-form');
  const payBtn = document.getElementById('pay-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!bookingData) return;

    const customer_addons = [];
    const addonsContainerDOM = document.getElementById('checkout-addons-container');
    if (addonsContainerDOM) {
      addonsContainerDOM.querySelectorAll('.checkout-addon-row').forEach(row => {
        const cb = row.querySelector('.checkout-addon-cb');
        const qty = row.querySelector('.checkout-addon-qty');
        if (cb.checked) {
          customer_addons.push({
            id: cb.dataset.id,
            name: cb.dataset.name,
            qty: parseInt(qty.value, 10) || 1
          });
        }
      });
    }

    let requestBody;
    if (isCombinedGroup && groupBookings.length >= 2) {
      if (!validateGroupInputs({ checkComplete: true })) {
        errorBanner?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const cards = Array.from(document.querySelectorAll('#group-guests-section .group-rep-card'));
      requestBody = {
        payment_type: 'deposit',
        customer_addons,
        group_bookings: cards.map(card => ({
          booking_id: card.dataset.bookingId,
          customer_name: card.querySelector('.rep-name').value.trim(),
          customer_email: card.querySelector('.rep-email').value.trim(),
          customer_phone: card.querySelector('.rep-phone').value.trim(),
          guest_count: parseInt(card.querySelector('.rep-guests').value, 10) || 1
        }))
      };
    } else {
      if (!validateSingleAgainstSiblings()) {
        errorBanner?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      requestBody = {
        booking_id: bookingData.id,
        payment_type: 'deposit',
        customer_name: document.getElementById('cust-name').value.trim(),
        customer_email: document.getElementById('cust-email').value.trim(),
        customer_phone: document.getElementById('cust-phone').value.trim(),
        guest_count: parseInt(document.getElementById('cust-guests').value, 10) || 1,
        customer_addons
      };
    }

    payBtn.disabled = true;
    const originalText = payBtn.innerHTML;
    payBtn.innerHTML = '<div class="spinner mr-2"></div> Processing...';

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Failed to initialize payment gateway.');

      window.location.href = data.url;
    } catch (err) {
      console.error(err);
      showValidationError(err.message);
      errorBanner?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      payBtn.disabled = false;
      payBtn.innerHTML = originalText;
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCheckoutPage);
} else {
  initCheckoutPage();
}
