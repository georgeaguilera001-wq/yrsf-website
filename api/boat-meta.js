const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

module.exports = async (req, res) => {
  const { slug } = req.query;

  // Initialize Supabase client
  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  if (!slug) {
    // If no slug, just serve the raw HTML
    return serveRawHtml(res);
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey);
    
    function escapeAttr(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }

    // Fetch boat data + primary image from Supabase using actual schema columns
    const { data: boat, error } = await supabase
      .from('boats')
      .select('name, length_ft, capacity, short_description, seo_title, seo_description, seo_keywords, status, boat_images(id, url, is_primary, sort_order)')
      .eq('slug', slug)
      .eq('status', 'active')
      .single();

    if (error || !boat) {
      return serveRawHtml(res);
    }

    const reqHost = req.headers['x-forwarded-host'] || req.headers.host || 'www.sfyachtrentals.com';
    const proto = String(reqHost).startsWith('localhost') ? 'http' : 'https';
    const originUrl = `${proto}://${reqHost}`;

    // Prepare dynamic SEO & social share meta values
    const specBadge = [
      boat.length_ft ? `${boat.length_ft}ft` : '',
      boat.capacity ? `Up to ${boat.capacity} Guests` : ''
    ].filter(Boolean).join(' • ');
    const title = escapeAttr(boat.seo_title || `${boat.name || 'Luxury Yacht'}${specBadge ? ` (${specBadge})` : ''} | YRSF Miami`);
    const description = escapeAttr(boat.seo_description || boat.short_description || 'View photos, charter pricing, and availability for this private yacht rental in South Florida.');

    // Get primary image (or first non-video sorted image), converting data:image URIs to public /api/boat-image URLs
    let imageUrl = 'https://lh3.googleusercontent.com/aida-public/AB6AXuBqIjoMHtZEKlMGDicvmd77AkvUpTVFck9K9RKzshd08dW25kM-A-ave9FLIGovaRQc7ou8NqlwpBk1XIF1PXB0pgioKBQjyHvVFjj47Ut6115UWWvcSAQ4fkws1TfIj1E0PRzDQqdRJaQwiw9HPu6YAoi2xFI_la8bF2_2Hj7mG4Zd9w78R_Ydn9IoTuK1WmwFlYIOvEJrnFzXwg_WRglYz_Y9OsVKK-fO6UFjlBb8EPvax5zy3AOmnVnOpzEOr07EezkOirgItJs';
    if (Array.isArray(boat.boat_images) && boat.boat_images.length > 0) {
      const sorted = [...boat.boat_images].sort((a, b) => {
        if (Boolean(b.is_primary) !== Boolean(a.is_primary)) return b.is_primary ? 1 : -1;
        return (a.sort_order || 0) - (b.sort_order || 0);
      });
      const nonVideo = sorted.find(img => img?.url && !/\.(mp4|mov|webm|ogg)$/i.test(img.url) && !String(img.url).startsWith('data:video/'));
      const primary = nonVideo || sorted[0];
      if (primary?.url) {
        const rawUrl = String(primary.url);
        if (rawUrl.startsWith('data:image/') && primary.id) {
          imageUrl = escapeAttr(`${originUrl}/api/boat-image?id=${encodeURIComponent(primary.id)}`);
        } else if (rawUrl.startsWith('/')) {
          imageUrl = escapeAttr(`${originUrl}${rawUrl}`);
        } else if (!rawUrl.startsWith('data:')) {
          imageUrl = escapeAttr(rawUrl);
        }
      }
    }

    const canonicalShareUrl = escapeAttr(`${originUrl}/boats/${encodeURIComponent(String(slug))}`);

    // Read the raw HTML file
    let html = fs.readFileSync(path.join(process.cwd(), 'boat.html'), 'utf8');

    // Replace the meta tags (OpenGraph + Twitter/iMessage preview cards)
    html = html.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
    html = html.replace(/<meta name="description" content=".*?"\/>/, `<meta name="description" content="${description}"/>`);
    html = html.replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${title}" />\n  <meta property="og:url" content="${canonicalShareUrl}" />`);
    html = html.replace(/<meta property="og:description" content=".*?" \/>/, `<meta property="og:description" content="${description}" />`);
    html = html.replace(/<meta property="og:image" content=".*?" \/>/, `<meta property="og:image" content="${imageUrl}" />`);
    html = html.replace(/<meta name="twitter:title" content=".*?" \/>/, `<meta name="twitter:title" content="${title}" />`);
    html = html.replace(/<meta name="twitter:description" content=".*?" \/>/, `<meta name="twitter:description" content="${description}" />`);
    html = html.replace(/<meta name="twitter:image" content=".*?" \/>/, `<meta name="twitter:image" content="${imageUrl}" />`);

    // We also want the client side JS to still function as normal and read the slug from the URL.
    // The rewrite rule /boats/:slug -> /api/boat-meta.js?slug=:slug preserves the URL bar for the user as /boats/boat-name
    // We inject it into a global variable so the JS can easily read it
    const safeSlugLiteral = JSON.stringify(String(slug)).replace(/</g, '\\u003c');
    html = html.replace('<head>', `<head>\n  <script>window.INJECTED_BOAT_SLUG = ${safeSlugLiteral};</script>`);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300'); // Cache at edge for 5 mins
    return res.status(200).send(html);
  } catch (err) {
    console.error('Error generating boat meta tags:', err);
    return serveRawHtml(res);
  }
};

function serveRawHtml(res) {
  try {
    const html = fs.readFileSync(path.join(process.cwd(), 'boat.html'), 'utf8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (e) {
    return res.status(500).send('Internal Server Error');
  }
}
