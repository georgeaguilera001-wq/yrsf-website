/**
 * YRSF — Map Page Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { initToastContainer } from '../components/toast.js';
import { initMarinaMap } from '../components/map.js';
import { ensureLeaflet } from '../utils/leaflet-loader.js';

function initMapPage() {
  initNavbar('map');
  initFooter();
  initToastContainer();

  ensureLeaflet()
    .then(() => initMarinaMap())
    .catch((err) => console.error('Map init error:', err));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMapPage);
} else {
  initMapPage();
}
