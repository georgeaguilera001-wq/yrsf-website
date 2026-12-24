const fs = require('fs');
const path = require('path');

let cachedBoatHtmlTemplate = null;

function getBoatHtmlTemplate() {
  if (!cachedBoatHtmlTemplate) {
    cachedBoatHtmlTemplate = fs.readFileSync(path.join(process.cwd(), 'boat.html'), 'utf8');
  }
  return cachedBoatHtmlTemplate;
}

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

module.exports = async (req, res) => {
  const { slug } = req.query || {};

  if (!slug) {
    return serveRawHtml(res);
  }

  const supabaseUrl = (process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co').replace(/\/$/, '');
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    Accept: 'application/json'
  };

  try {
    const cleanSlug = encodeURIComponent(String(slug));
    // Fetch boat SEO columns + up to 3 non-base64 images & up to 1 base64 image ID (zero base64 bytes transferred!)
    const nonB64Url =
      `${supabaseUrl}/rest/v1/boats?select=${encodeURIComponent('name,length_ft,capacity,short_description,seo_title,seo_description,seo_keywords,status,boat_images(id,url,is_primary,sort_order)')}` +
      `&slug=eq.${cleanSlug}&status=eq.active` +
      `&boat_images.url=not.like.data:%25&boat_images.order=is_primary.desc,sort_order.asc&boat_images.limit=3&limit=1`;

    const b64IdUrl =
      `${supabaseUrl}/rest/v1/boats?select=${encodeURIComponent('id,boat_images(id,is_primary,sort_order)')}` +
      `&slug=eq.${cleanSlug}&status=eq.active` +
      `&boat_images.url=like.data:%25&boat_images.order=is_primary.desc,sort_order.asc&boat_images.limit=1&limit=1`;

    const [r1, r2] = await Promise.all([
      fetch(nonB64Url, { headers }),
      fetch(b64IdUrl, { headers })
    ]);

    if (!r1.ok) {
      return serveRawHtml(res);
    }

    const rows1 = await r1.json();
    const boat = Array.isArray(rows1) ? rows1[0] : null;
    if (!boat) {
      return serveRawHtml(res);
    }

    const b64Rows = r2.ok ? await r2.json() : [];
    const b64Imgs = (Array.isArray(b64Rows) && b64Rows[0]?.boat_images ? b64Rows[0].boat_images : []).map(img => ({
      id: img.id,
      url: `/api/boat-image?id=${encodeURIComponent(img.id)}`,
      is_primary: Boolean(img.is_primary),
      sort_order: img.sort_order || 0
    }));

    const combinedImages = [...(boat.boat_images || []), ...b64Imgs].sort((a, b) => {
      if (Boolean(b.is_primary) !== Boolean(a.is_primary)) return b.is_primary ? 1 : -1;
      return (a.sort_order || 0) - (b.sort_order || 0);
    });

    const reqHost = req.headers['x-forwarded-host'] || req.headers.host || 'www.sfyachtrentals.com';
    const proto = String(reqHost).startsWith('localhost') ? 'http' : 'https';
    const originUrl = `${proto}://${reqHost}`;

    const specBadge = [
      boat.length_ft ? `${boat.length_ft}ft` : '',
      boat.capacity ? `Up to ${boat.capacity} Guests` : ''
    ].filter(Boolean).join(' • ');
    const title = escapeAttr(boat.seo_title || `${boat.name || 'Luxury Yacht'}${specBadge ? ` (${specBadge})` : ''} | YRSF Miami`);
    const description = escapeAttr(boat.seo_description || boat.short_description || 'View photos, charter pricing, and availability for this private yacht rental in South Florida.');

    let imageUrl = 'https://www.sfyachtrentals.com/images/social_preview.jpg';
    if (combinedImages.length > 0) {
      const nonVideo = combinedImages.find(img => img?.url && !/\.(mp4|mov|webm|ogg)$/i.test(img.url) && !String(img.url).startsWith('data:video/'));
      const primary = nonVideo || combinedImages[0];
      if (primary?.url) {
        const rawUrl = String(primary.url);
        if (rawUrl.startsWith('/')) {
          imageUrl = escapeAttr(`${originUrl}${rawUrl}`);
        } else if (!rawUrl.startsWith('data:')) {
          imageUrl = escapeAttr(rawUrl);
        }
      }
    }

    const canonicalShareUrl = escapeAttr(`${originUrl}/boats/${encodeURIComponent(String(slug))}`);

    let html = getBoatHtmlTemplate();

    html = html.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
    html = html.replace(/<meta name="description" content=".*?"\/>/, `<meta name="description" content="${description}"/>`);
    html = html.replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${title}" />\n  <meta property="og:url" content="${canonicalShareUrl}" />`);
    html = html.replace(/<meta property="og:description" content=".*?" \/>/, `<meta property="og:description" content="${description}" />`);
    html = html.replace(/<meta property="og:image" content=".*?" \/>/, `<meta property="og:image" content="${imageUrl}" />`);
    html = html.replace(/<meta name="twitter:title" content=".*?" \/>/, `<meta name="twitter:title" content="${title}" />`);
    html = html.replace(/<meta name="twitter:description" content=".*?" \/>/, `<meta name="twitter:description" content="${description}" />`);
    html = html.replace(/<meta name="twitter:image" content=".*?" \/>/, `<meta name="twitter:image" content="${imageUrl}" />`);

    const safeSlugLiteral = JSON.stringify(String(slug)).replace(/</g, '\\u003c');
    html = html.replace('<head>', `<head>\n  <script>window.INJECTED_BOAT_SLUG = ${safeSlugLiteral};</script>`);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=900, stale-while-revalidate=86400');
    return res.status(200).send(html);
  } catch (err) {
    console.error('Error generating boat meta tags:', err);
    return serveRawHtml(res);
  }
};

function serveRawHtml(res) {
  try {
    const html = getBoatHtmlTemplate();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600');
    return res.status(200).send(html);
  } catch (e) {
    return res.status(500).send('Internal Server Error');
  }
}
