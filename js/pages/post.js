/**
 * YRSF — Individual Blog Post Logic
 */

import { initNavbar } from '../components/navbar.js';
import { initFooter } from '../components/footer.js';
import { getBlogBySlug } from '../services/blogs.js';
import { getSettings } from '../services/settings.js';
import { escapeHtml } from '../utils/dom.js';

async function initPostPage() {
  initNavbar();
  initFooter();

  const params = new URLSearchParams(window.location.search);
  const slug = params.get('slug');

  const loading = document.getElementById('loading-state');
  const error = document.getElementById('error-state');
  const wrapper = document.getElementById('blog-content-wrapper');

  if (!slug) {
    loading?.classList.add('hidden');
    error?.classList.remove('hidden');
    return;
  }

  try {
    const blog = await getBlogBySlug(slug);
    loading?.classList.add('hidden');

    if (!blog) {
      error?.classList.remove('hidden');
      return;
    }

    document.title = blog.seo_title || `${blog.title} | YRSF Blog`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.content = blog.seo_description || blog.excerpt || '';

    const titleEl = document.getElementById('post-title');
    if (titleEl) titleEl.textContent = blog.title || '';

    const excerptEl = document.getElementById('post-excerpt');
    if (excerptEl) {
      if (blog.excerpt) {
        excerptEl.textContent = blog.excerpt;
      } else {
        excerptEl.style.display = 'none';
      }
    }

    const dateEl = document.getElementById('post-date');
    if (dateEl && blog.created_at) {
      dateEl.textContent = new Date(blog.created_at).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
    }

    const imgWrapper = document.getElementById('post-image-wrapper');
    const img = document.getElementById('post-image');
    if (blog.image_url && img && imgWrapper) {
      img.src = blog.image_url;
      img.alt = blog.title || 'Article image';
      img.decoding = 'async';
      imgWrapper.classList.remove('hidden');
    }

    const body = document.getElementById('post-body');
    if (body) {
      if (blog.content && typeof marked !== 'undefined') {
        marked.setOptions({ breaks: true, gfm: true });
        body.innerHTML = marked.parse(String(blog.content));
      } else if (blog.content) {
        body.innerHTML = `<p>${escapeHtml(blog.content).replace(/\n/g, '<br>')}</p>`;
      } else {
        body.innerHTML = '<p class="text-on-surface-variant">No content available.</p>';
      }
    }

    // Reveal post immediately without blocking on optional monetization lookup
    wrapper?.classList.remove('hidden');

    // Non-blocking monetization check (fetches only AdSense keys)
    getSettings(['adsense_enabled', 'adsense_publisher_id']).then((settings) => {
      if (settings.adsense_enabled?.value === true && settings.adsense_publisher_id?.value) {
        const pubId = String(settings.adsense_publisher_id.value).trim();
        if (pubId.startsWith('ca-pub-')) {
          const script = document.createElement('script');
          script.async = true;
          script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(pubId)}`;
          script.crossOrigin = 'anonymous';
          document.head.appendChild(script);
        }
      }
    }).catch(() => {});
  } catch (err) {
    console.error('Error rendering blog post:', err);
    loading?.classList.add('hidden');
    error?.classList.remove('hidden');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPostPage);
} else {
  initPostPage();
}
