/**
 * YRSF — Smart & Gemini AI SEO Yacht Description Generator
 *
 * Provides two layers of zero-effort, SEO-optimized copywriting when creating or editing a yacht:
 *  1. Instant Smart SEO Engine (`buildSmartBoatSeoCopy`): runs in 0ms as the user types
 *     Yacht Name, Length, Capacity, and Dock Location — automatically filling Short Description,
 *     Full HTML Description, SEO Title, SEO Meta Description, and SEO Keywords with rich,
 *     vessel-aware, South Florida local-SEO copy.
 *  2. Gemini AI SEO Copywriter (`generateAiBoatSeoCopy`): 1-click deep AI generation using
 *     the portal's Gemini API key (with automatic fallback to the Smart SEO Engine so it
 *     never fails or leaves fields empty).
 */

import { escapeHtml } from './dom.js';

const BRAND_PROFILES = [
  { match: /azimut/i, brand: 'Azimut', style: 'Italian-crafted flybridge motor yacht', vibe: 'sleek European styling, panoramic salon windows, and expansive sun pads' },
  { match: /sea\s*ray|sundancer/i, brand: 'Sea Ray', style: 'sport cruiser yacht', vibe: 'open-air cockpit seating, smooth coastal cruising, and effortless entertaining' },
  { match: /sunseeker/i, brand: 'Sunseeker', style: 'British performance motor yacht', vibe: 'bold sporty lines, plush lounge decks, and exhilarating open-water comfort' },
  { match: /princess/i, brand: 'Princess', style: 'luxury flybridge motor yacht', vibe: 'refined British craftsmanship, generous shaded lounging, and smooth stability' },
  { match: /ferretti/i, brand: 'Ferretti', style: 'bespoke Italian luxury yacht', vibe: 'superyacht-grade finishes, whisper-quiet cruising, and spacious outdoor decks' },
  { match: /pershing/i, brand: 'Pershing', style: 'high-performance Italian express yacht', vibe: 'head-turning aerodynamic profile, open aft deck, and thrilling Biscayne Bay cruising' },
  { match: /leopard|lagoon|fountaine|catamaran|aquila/i, brand: 'Luxury Catamaran', style: 'wide-beam power/sailing catamaran', vibe: 'ultra-stable twin-hull comfort, massive wrap-around deck space, and shallow-draft sandbar access' },
  { match: /regal|cruisers|formula|four\s*winns|monterey|chaparral/i, brand: 'Express Cruiser', style: 'modern express cruiser', vibe: 'versatile lounge seating, swim platform access, and breezy South Florida cruising' },
  { match: /yamaha|scarab|axopar|saxdor|vanquish|pardo|vandutch/i, brand: 'Day Yacht', style: 'modern walkaround day yacht', vibe: '360-degree walkaround deck access, chic sun lounges, and effortless water access' },
  { match: /meridian|carver|silverton|marquis/i, brand: 'Motor Yacht', style: 'spacious bridge motor yacht', vibe: 'elevated flybridge views, air-conditioned indoor salon, and roomy multi-level decks' },
  { match: /pontoon|tritoon|godfrey|bennington/i, brand: 'Luxury Lounge Boat', style: 'spacious sandbar cruiser', vibe: 'open wraparound seating, easy water entry, and laid-back sandbar party vibes' }
];

function detectLocationContext(locationStr) {
  const loc = String(locationStr || '').toLowerCase();
  if (loc.includes('beach') || loc.includes('alton') || loc.includes('venetian') || loc.includes('fontainebleau') || loc.includes('collins')) {
    return {
      areaName: 'Miami Beach',
      marinaPhrase: 'departing directly from Miami Beach',
      routes: 'Star Island celebrity homes, Monument Island, Nixon Sandbar, Fisher Island, and the vibrant Biscayne Bay skyline'
    };
  }
  if (loc.includes('grove') || loc.includes('bayshore') || loc.includes('monty') || loc.includes('rickenbacker') || loc.includes('key biscayne')) {
    return {
      areaName: 'Coconut Grove & Key Biscayne',
      marinaPhrase: 'departing from scenic Biscayne Bay / Coconut Grove',
      routes: 'Nixon Sandbar, Key Biscayne, Miami Marine Stadium, Stiltsville, and Downtown Miami waterfront views'
    };
  }
  if (loc.includes('haulover') || loc.includes('sunny isles') || loc.includes('aventura') || loc.includes('north miami')) {
    return {
      areaName: 'North Miami & Haulover',
      marinaPhrase: 'departing near Haulover & North Miami',
      routes: 'the world-famous Haulover Sandbar, Bal Harbour, Indian Creek ("Billionaire Bunker"), and Sunny Isles waterways'
    };
  }
  if (loc.includes('lauderdale') || loc.includes('hollywood') || loc.includes('las olas') || loc.includes('pompano')) {
    return {
      areaName: 'Fort Lauderdale',
      marinaPhrase: 'departing in Fort Lauderdale ("Venice of America")',
      routes: 'Millionaire\'s Row, Las Olas Isles, Lake Boca, and the Fort Lauderdale Sandbar'
    };
  }
  if (loc.includes('river') || loc.includes('nw ') || loc.includes('northwest') || loc.includes('brickell') || loc.includes('sw miami')) {
    return {
      areaName: 'Miami River & Downtown Miami',
      marinaPhrase: 'departing from the iconic Miami River',
      routes: 'the glittering Brickell & Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars'
    };
  }
  return {
    areaName: 'Miami, FL',
    marinaPhrase: 'departing in the heart of South Florida',
    routes: 'Biscayne Bay, Star Island celebrity mansions, Monument Island, Miami Marine Stadium, and crystal-clear Miami sandbars'
  };
}

function parseLengthFromName(name, explicitLength) {
  if (explicitLength && parseInt(explicitLength, 10) > 0) return parseInt(explicitLength, 10);
  const m = String(name || '').match(/\b(\d{2,3})\s*(?:ft|foot|feet|')/i) || String(name || '').match(/^(\d{2,3})\b/);
  return m ? parseInt(m[1], 10) : null;
}

function detectBrandProfile(name, manufacturer) {
  const combined = `${name || ''} ${manufacturer || ''}`;
  for (const p of BRAND_PROFILES) {
    if (p.match.test(combined)) return p;
  }
  return {
    brand: manufacturer ? String(manufacturer).trim() : 'Luxury',
    style: 'private charter yacht',
    vibe: 'spacious sun lounges, shaded cockpit seating, and smooth coastal performance'
  };
}

/**
 * Deterministic, instant SEO copy builder. Generates unique, natural, local-SEO-focused
 * Short Description, Full HTML Description, and SEO Meta tags from whatever fields are entered.
 */
export function buildSmartBoatSeoCopy({
  name = '',
  lengthFt = '',
  capacity = '',
  location = '',
  manufacturer = '',
  highlights = [],
  customNotes = '',
  minDurationHours = 4
} = {}) {
  const cleanName = String(name || '').trim() || 'Luxury Miami Yacht';
  const len = parseLengthFromName(cleanName, lengthFt);
  const cap = parseInt(capacity, 10) || 13;
  const locCtx = detectLocationContext(location);
  const profile = detectBrandProfile(cleanName, manufacturer);
  const sizeLabel = len ? `${len}ft ` : '';
  const vesselTitle = cleanName.toLowerCase().includes('ft') ? cleanName : `${sizeLabel}${cleanName}`.trim();

  const chosenHighlights = Array.isArray(highlights) && highlights.length > 0
    ? highlights
    : [
        'Premium Bluetooth sound system',
        'Floating water mat, cooler & ice ready',
        'Shaded lounge seating & bow sun pads',
        len && len >= 42 ? 'Air-conditioned interior cabin & restroom' : 'Swim platform with easy water ladder'
      ];

  const extraSentence = customNotes && String(customNotes).trim()
    ? ` Notable highlights include ${escapeHtml(String(customNotes).trim().replace(/\.$/, ''))}.`
    : '';

  // 1. Short Description (~145-165 chars, punchy & keyword-rich for cards + meta fallback)
  const shortDescription = `Charter the ${vesselTitle} in ${locCtx.areaName} for up to ${cap} guests. Private ${profile.style} ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.`;

  // 2. Full Description (Semantic, scannable HTML built for both human conversion & Google SEO)
  const bulletItems = [
    `<strong>Capacity &amp; Vessel:</strong> Up to ${cap} guests aboard a ${len ? `${len}-foot ` : ''}${escapeHtml(profile.style)} ${escapeHtml(locCtx.marinaPhrase)}.`,
    ...chosenHighlights.map(h => `<strong>Onboard Comfort:</strong> ${escapeHtml(h)}.`),
    `<strong>Flexible Charter Durations:</strong> Available for ${minDurationHours}-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.`,
    `<strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.`
  ];

  const fullDescription = [
    `<p>Experience South Florida on the water aboard the <strong>${escapeHtml(vesselTitle)}</strong>, a premier ${escapeHtml(profile.style)} available for private yacht rental in <strong>${escapeHtml(locCtx.areaName)}</strong>. Designed for groups of up to <strong>${cap} guests</strong>, this yacht combines ${escapeHtml(profile.vibe)}—making every hour on Biscayne Bay effortless and unforgettable.${extraSentence}</p>`,
    `<h3>Yacht Highlights &amp; Charter Experience</h3>`,
    `<ul>`,
    ...bulletItems.map(li => `  <li>${li}</li>`),
    `</ul>`,
    `<h3>Popular ${escapeHtml(locCtx.areaName)} Charter Itineraries</h3>`,
    `<p>Cruising ${escapeHtml(locCtx.marinaPhrase)}, your private charter puts you minutes away from ${escapeHtml(locCtx.routes)}. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>${escapeHtml(vesselTitle)}</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>`
  ].join('\n');

  // 3. Dedicated SEO Title, Meta Description & Keywords
  const seoTitle = `${vesselTitle} Yacht Rental ${locCtx.areaName} (${cap} Guests) | YRSF`;
  const seoDescription = `Book the ${vesselTitle} private yacht charter in ${locCtx.areaName} for up to ${cap} guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.`;
  const seoKeywords = [
    `${vesselTitle} charter Miami`,
    `${len ? `${len}ft ` : ''}yacht rental ${locCtx.areaName}`,
    `${profile.brand} yacht charter South Florida`,
    `private boat rental ${locCtx.areaName} ${cap} guests`,
    `Biscayne Bay sandbar yacht rental`,
    `Yacht Rentals of South Florida`
  ].join(', ');

  return {
    shortDescription,
    fullDescription,
    seoTitle,
    seoDescription,
    seoKeywords,
    source: 'smart'
  };
}

function extractGeminiKey(settingVal) {
  let apiKey = settingVal?.key || settingVal?.value || settingVal;
  if (typeof apiKey === 'string') {
    apiKey = apiKey.trim();
    if (apiKey.startsWith('{')) {
      try {
        const p = JSON.parse(apiKey);
        apiKey = p.key || p.value || apiKey;
      } catch {}
    }
    if (apiKey.startsWith('"') && apiKey.endsWith('"')) {
      apiKey = apiKey.slice(1, -1);
    }
  }
  return typeof apiKey === 'string' ? apiKey.trim() : '';
}

/**
 * Uses Gemini AI (if configured in `site_settings.gemini_api_key`) to craft bespoke,
 * SEO-focused yacht descriptions, falling back automatically to `buildSmartBoatSeoCopy`
 * if the API key is absent or rate-limited.
 */
export async function generateAiBoatSeoCopy(supabase, boatContext = {}) {
  const smartFallback = buildSmartBoatSeoCopy(boatContext);

  try {
    const { data: setting } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'gemini_api_key')
      .maybeSingle();

    const apiKey = extractGeminiKey(setting?.value);
    if (!apiKey || apiKey === 'YOUR_GEMINI_API_KEY') {
      return smartFallback;
    }

    const {
      name = '',
      lengthFt = '',
      capacity = '',
      location = '',
      manufacturer = '',
      highlights = [],
      customNotes = '',
      minDurationHours = 4
    } = boatContext;

    const locCtx = detectLocationContext(location);

    const prompt = `You are a senior luxury yacht charter SEO copywriter for "Yacht Rentals of South Florida" (YRSF) in Miami & South Florida.
Write high-converting, original, local-SEO-optimized descriptions for this yacht listing.

Yacht Details:
- Yacht Name: ${name || 'Luxury Yacht'}
- Length: ${lengthFt ? `${lengthFt} ft` : 'Infer from yacht name if present'}
- Max Guest Capacity: ${capacity || 13} guests
- Marina / Departure Area: ${location || locCtx.areaName} (${locCtx.areaName}; nearby routes: ${locCtx.routes})
- Manufacturer / Builder: ${manufacturer || 'Infer from yacht name if recognizable'}
- Minimum Charter Duration: ${minDurationHours || 4} hours
- Selected Amenities / Perks: ${(highlights || []).join(', ') || 'Bluetooth sound system, floating mat, cooler, shaded lounge & sun pads'}
- Additional Notes from Broker: ${customNotes || 'None'}

SEO & Copywriting Requirements:
1. "shortDescription": 135 to 165 characters plain text (NO HTML). Compelling listing card summary naturally including the yacht name/size, guest capacity, and "${locCtx.areaName}" / "Miami yacht charter" or "boat rental".
2. "fullDescription": 180 to 260 words of clean semantic HTML using ONLY <p>, <h3>, <ul>, <li>, and <strong> tags (no <h1>, no <h2>, no markdown backticks). Structure:
   - Opening <p> highlighting the yacht, guest capacity, luxury comfort, and ${locCtx.areaName} departure.
   - <h3>Yacht Highlights &amp; Onboard Amenities</h3> followed by a <ul> of 4–5 scannable <li> items.
   - <h3>Popular ${locCtx.areaName} Charter Destinations</h3> followed by a <p> mentioning local landmarks (${locCtx.routes}) and occasions (birthdays, bachelorettes, sunset cruises, sandbar trips) ending with a warm call to book with Yacht Rentals of South Florida.
3. "seoTitle": 50–62 characters SEO title tag ending with "| YRSF".
4. "seoDescription": 145–160 characters meta description optimized for Google click-through rate.
5. "seoKeywords": comma-separated list of 6–8 high-intent local yacht rental keywords.

Return ONLY raw valid JSON matching this exact shape (no markdown fences):
{
  "shortDescription": "...",
  "fullDescription": "...",
  "seoTitle": "...",
  "seoDescription": "...",
  "seoKeywords": "..."
}`;

    const modelsToTry = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'];
    for (const model of modelsToTry) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.65 }
          })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed && parsed.shortDescription && parsed.fullDescription) {
          return {
            shortDescription: String(parsed.shortDescription).trim(),
            fullDescription: String(parsed.fullDescription).trim(),
            seoTitle: String(parsed.seoTitle || smartFallback.seoTitle).trim(),
            seoDescription: String(parsed.seoDescription || smartFallback.seoDescription).trim(),
            seoKeywords: String(parsed.seoKeywords || smartFallback.seoKeywords).trim(),
            source: 'gemini'
          };
        }
      } catch (innerErr) {
        console.warn(`[seo-ai] ${model} fallback:`, innerErr);
      }
    }
  } catch (err) {
    console.warn('[seo-ai] Falling back to Smart SEO generator:', err);
  }

  return smartFallback;
}
