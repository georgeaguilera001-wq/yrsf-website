const fs = require('fs');
const path = require('path');

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function fetchPublicHeroSettings(supabaseUrl, supabaseKey) {
  if (!supabaseUrl || !supabaseKey) return {};
  const publicKeys = [
    'hero_title', 'hero_tagline', 'hero_description', 'hero_bg_image',
    'expert_title', 'expert_tagline', 'expert_description',
    'expert_bullet_1', 'expert_bullet_2', 'expert_image_1', 'expert_image_2'
  ];

  // 1. Prefer @supabase/supabase-js when installed (e.g. Vercel build environment)
  try {
    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(supabaseUrl, supabaseKey);
    const { data, error } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', publicKeys);
    if (!error && Array.isArray(data)) {
      const settings = {};
      data.forEach(row => {
        settings[row.key] = row.value?.value ?? row.value;
      });
      return settings;
    }
  } catch (_) {
    // Fall through to native fetch when node_modules is not installed locally
  }

  // 2. Fallback to built-in fetch
  if (typeof fetch !== 'function') return {};
  try {
    const url = `${supabaseUrl.replace(/\/$/, '')}/rest/v1/site_settings?select=key,value&key=in.(${publicKeys.join(',')})`;
    const res = await fetch(url, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Accept: 'application/json'
      }
    });

    if (!res.ok) {
      console.warn('Warning: could not fetch live site_settings during build, using defaults:', res.status);
      return {};
    }

    const data = await res.json();
    if (!Array.isArray(data)) return {};

    const settings = {};
    data.forEach(row => {
      settings[row.key] = row.value?.value ?? row.value;
    });
    return settings;
  } catch (err) {
    console.warn('Warning: offline or network unavailable during build, using defaults:', err.message);
    return {};
  }
}

async function build() {
  console.log('Starting static generation of index.html...');

  let supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  let supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    try {
      const configPath = path.join(__dirname, 'js/config/supabase.js');
      const configContent = fs.readFileSync(configPath, 'utf8');
      if (!supabaseUrl) supabaseUrl = configContent.match(/SUPABASE_URL\s*=\s*['"]([^'"]+)['"]/)?.[1];
      if (!supabaseKey) supabaseKey = configContent.match(/SUPABASE_ANON_KEY\s*=\s*['"]([^'"]+)['"]/)?.[1];
    } catch (e) {}
  }

  const settings = await fetchPublicHeroSettings(supabaseUrl, supabaseKey);

  const templatePath = path.join(__dirname, 'src/index.template.html');
  const indexPath = path.join(__dirname, 'index.html');
  if (!fs.existsSync(templatePath)) {
    console.warn('Template src/index.template.html not found; keeping existing index.html.');
    return;
  }
  let html = fs.readFileSync(templatePath, 'utf8');

  const rawTitle = settings.hero_title ? String(settings.hero_title).trim() : '';
  const tagline = settings.hero_tagline ? String(settings.hero_tagline).trim() : '';
  const rawDescription = settings.hero_description ? String(settings.hero_description).trim() : '';

  const fallbackPlainTitle = "Miami's Trusted Choice for Boat & Yacht Rentals";
  const fallbackPlainDesc = "Explore Miami's top yacht charters with transparent pricing and instant WhatsApp booking.";

  const plainTitleText = (rawTitle ? rawTitle.replace(/<[^>]*>?/gm, '').trim() : '') || fallbackPlainTitle;
  const plainDescText = (rawDescription ? rawDescription.replace(/<[^>]*>?/gm, '').trim() : '') || fallbackPlainDesc;

  const escapedPlainTitle = escapeAttr(plainTitleText);
  const escapedPlainDesc = escapeAttr(plainDescText);

  const bgImageUrls = String(settings.hero_bg_image || '');
  const rawFirstUrl = (bgImageUrls.split(/(?<!;base64),(?=\s*(?:https?:\/\/|data:image\/|\/))/i)[0] || '').trim();
  const firstUrl = rawFirstUrl.startsWith('data:image/')
    ? '/api/boat-image?setting=hero_bg_image&idx=0'
    : rawFirstUrl;
  const isVid = Boolean(firstUrl && (/\.(mp4|mov|webm)$/i.test(firstUrl) || firstUrl.includes('video/')));

  const ogImage = (!isVid && firstUrl)
    ? escapeAttr(firstUrl.startsWith('/') ? `https://www.sfyachtrentals.com${firstUrl}` : firstUrl)
    : 'https://www.sfyachtrentals.com/images/social_preview.jpg';

  html = html.replace(/<title>.*?<\/title>/, `<title>${escapedPlainTitle} | YRSF</title>`);
  html = html.replace(/\{\{HERO_PLAIN_TITLE\}\}/g, () => escapedPlainTitle);
  html = html.replace(/\{\{HERO_PLAIN_DESCRIPTION\}\}/g, () => escapedPlainDesc);
  html = html.replace(/\{\{HERO_OG_IMAGE\}\}/g, () => ogImage);

  html = html.replace(/\{\{HERO_TAGLINE\}\}/g, () => tagline);
  html = html.replace(
    /\{\{HERO_TITLE\}\}/g,
    () => rawTitle
      ? `${rawTitle}&nbsp;<img src="/images/cursive-heart.png" alt="Heart" class="inline-block w-[1.2em] h-auto align-middle -mt-2 pointer-events-none select-none">`
      : ''
  );
  html = html.replace(/\{\{HERO_DESCRIPTION\}\}/g, () => rawDescription);

  if (isVid) {
    const safeVid = escapeAttr(firstUrl);
    html = html.replace(/\{\{HERO_VIDEO_SOURCE\}\}/g, () => `<source src="${safeVid}" type="video/mp4">`);
    html = html.replace(/\{\{HERO_IMAGE_SRC_ATTR\}\}/g, () => '');
    html = html.replace(/\{\{HERO_IMAGE_DISPLAY\}\}/g, () => 'hidden');
    html = html.replace(/\{\{HERO_VIDEO_DISPLAY\}\}/g, () => 'block');
    html = html.replace(/\{\{HERO_PRELOAD\}\}/g, () => '');
  } else if (firstUrl) {
    const safeImg = escapeAttr(firstUrl);
    html = html.replace(/\{\{HERO_IMAGE_SRC_ATTR\}\}/g, () => ` src="${safeImg}"`);
    html = html.replace(/\{\{HERO_VIDEO_SOURCE\}\}/g, () => '');
    html = html.replace(/\{\{HERO_IMAGE_DISPLAY\}\}/g, () => 'block');
    html = html.replace(/\{\{HERO_VIDEO_DISPLAY\}\}/g, () => 'hidden');
    html = html.replace(/\{\{HERO_PRELOAD\}\}/g, () => `<link rel="preload" as="image" href="${safeImg}" fetchpriority="high">`);
  } else {
    html = html.replace(/\{\{HERO_IMAGE_SRC_ATTR\}\}/g, () => '');
    html = html.replace(/\{\{HERO_VIDEO_SOURCE\}\}/g, () => '');
    html = html.replace(/\{\{HERO_IMAGE_DISPLAY\}\}/g, () => 'hidden');
    html = html.replace(/\{\{HERO_VIDEO_DISPLAY\}\}/g, () => 'hidden');
    html = html.replace(/\{\{HERO_PRELOAD\}\}/g, () => '');
  }

  const rawExpImg1 = String(settings.expert_image_1 || '').trim();
  const rawExpImg2 = String(settings.expert_image_2 || '').trim();
  const expImg1 = rawExpImg1.startsWith('data:image/') ? '/api/boat-image?setting=expert_image_1' : rawExpImg1;
  const expImg2 = rawExpImg2.startsWith('data:image/') ? '/api/boat-image?setting=expert_image_2' : rawExpImg2;

  html = html.replace(/\{\{EXPERT_SECTION_DISPLAY\}\}/g, () => settings.expert_title ? '' : 'hidden');
  html = html.replace(/\{\{EXPERT_TAGLINE\}\}/g, () => settings.expert_tagline ? String(settings.expert_tagline) : '');
  html = html.replace(/\{\{EXPERT_TITLE\}\}/g, () => settings.expert_title ? String(settings.expert_title) : '');
  html = html.replace(/\{\{EXPERT_DESCRIPTION\}\}/g, () => settings.expert_description ? String(settings.expert_description) : '');
  html = html.replace(/\{\{EXPERT_BULLET_1\}\}/g, () => settings.expert_bullet_1 ? String(settings.expert_bullet_1) : '');
  html = html.replace(/\{\{EXPERT_BULLET_2\}\}/g, () => settings.expert_bullet_2 ? String(settings.expert_bullet_2) : '');
  html = html.replace(/\{\{EXPERT_IMG_1_ATTR\}\}/g, () => expImg1 ? ` src="${escapeAttr(expImg1)}"` : '');
  html = html.replace(/\{\{EXPERT_IMG_2_ATTR\}\}/g, () => expImg2 ? ` src="${escapeAttr(expImg2)}"` : '');

  // Guarantee zero leftover {{...}} placeholders ever survive
  html = html.replace(/\{\{[A-Z0-9_]+\}\}/g, '');

  fs.writeFileSync(indexPath, html, 'utf8');
  console.log('Successfully generated static index.html.');
}

build().catch(err => {
  console.error('Error during static generation:', err);
  process.exit(1);
});
