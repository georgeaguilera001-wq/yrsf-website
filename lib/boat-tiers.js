/**
 * YRSF — Boat Tier Categorization (Budget / Premium / Luxury) — CommonJS Server Helper
 */

const BOAT_TIER_SETTINGS_KEY = 'boat_tier_categories';
const VALID_BOAT_TIERS = ['budget', 'premium', 'luxury'];

const BOAT_TIER_META = {
  budget: {
    id: 'budget',
    label: 'Budget',
    badgeLabel: 'BUDGET',
    icon: 'savings',
    description: 'Best value for its size class'
  },
  premium: {
    id: 'premium',
    label: 'Premium',
    badgeLabel: 'PREMIUM',
    icon: 'workspace_premium',
    description: 'Upgraded comfort, styling & amenities'
  },
  luxury: {
    id: 'luxury',
    label: 'Luxury',
    badgeLabel: 'LUXURY',
    icon: 'diamond',
    description: 'Top-tier flagship & designer yachts'
  }
};

const INITIAL_BOAT_TIERS_BY_ID = {
  "ec8c7c52-3223-4af2-918e-02406e388bb5": "budget",
  "779d4d25-4b4c-4f07-bdae-93a2aae1aeac": "premium",
  "f57e9dff-f5bd-4e0d-99da-175ab2939ee6": "budget",
  "0d4b65ac-23f1-4f8c-a56b-4d963594d793": "premium",
  "6269c854-7bba-47ff-aee1-5da7bb675681": "budget",
  "b51ccec1-18a1-4ecf-b687-6a8bb02bc3bf": "premium",
  "c110ab8d-da0f-48db-9bdd-3f3aa402ec5c": "budget",
  "df662a0e-7589-4f35-a8dc-a7790c0dae85": "budget",
  "ddd83c0a-e9de-46aa-8b87-a655cf16090d": "budget",
  "3cce44d1-6d55-4752-9c16-5fd35bd86005": "premium",
  "39ba2656-c27f-42ab-a99d-37b28456e503": "budget",
  "a1d36028-9885-4270-83b7-0aef52c462b8": "premium",
  "20df2e55-76fa-44a0-8943-a472e6d30d04": "premium",
  "d2a861eb-a45b-4c34-bf60-f65e1b32e426": "premium",
  "bc41e0f9-562a-4859-902c-35def6bdf2ac": "budget",
  "5a7b410f-7de1-4962-b03f-cb3bdee3f5fd": "budget",
  "e2359e1e-7fcd-4277-9d18-8534b70225aa": "premium",
  "6f682ac7-ad8d-417e-be6e-89048dc4b736": "premium",
  "02a92d37-3b15-4647-a9cd-07c15ffd07c4": "luxury",
  "aae7d76c-d6d6-4ca6-8eaa-fb34326afb6b": "premium",
  "681c0795-62ef-4e2a-a513-f251885ab2d8": "premium",
  "7ba4bdb1-f0ea-4eaa-921b-3997d7a536ee": "premium",
  "a399120d-12b2-4d80-b97e-5ef18c0690ee": "premium",
  "005d577c-0ded-49e5-89ec-dc97e42693ad": "budget",
  "32f12a7d-f6f6-44cf-92e6-9cd6f159f248": "budget",
  "44cb2243-dd4c-4663-9523-8213965bd8ba": "premium",
  "713d155f-df49-4af3-a84a-40222d841117": "luxury",
  "c06749bd-9a4f-4e2a-a6fd-c05ea2e6be13": "luxury",
  "b39dd03b-7756-4713-93eb-5ab9636a8240": "budget",
  "9d5e9794-04cb-4abe-9c3b-03d9e8ddee6c": "premium",
  "4ce51332-8de3-4ea5-8127-517762e9f638": "luxury",
  "7d0da6da-b663-4271-8a07-962c0cefdade": "premium",
  "078b1a13-2dc0-4236-b658-857335eb6062": "budget",
  "362553c0-416e-4b21-99eb-c371d8e98080": "luxury",
  "4e0c36b1-6c1c-4768-96b7-1339a82c6d2c": "budget",
  "c050cf8b-ebb0-452e-9710-ce81eedda533": "premium",
  "53935e6e-4db8-4dc7-b0c0-37d741c3582a": "luxury",
  "12b336ef-461d-40db-ad84-23eb0556ab53": "budget",
  "427a0e1a-dc31-4b36-9d7e-86233ce3e3bd": "premium",
  "093df7bd-15ee-4d2b-9f19-2259e48d9214": "luxury",
  "3bd109ae-bcf5-43a1-8ebf-7fc673f62c42": "luxury",
  "14b4b8c7-bcef-48f7-afa5-af456860cc39": "premium",
  "0300c84b-53b9-42fd-b99e-9f41e5bc68ec": "luxury",
  "8cc92539-2b89-4ffa-9d6a-4cbea1f3bd90": "luxury",
  "41a4e677-8653-4d82-8736-c37adb69dffc": "budget",
  "81660eed-a127-411f-b202-50a89a8e21af": "budget",
  "717dae23-da85-4011-ba7b-e6db1c341c3a": "premium",
  "fdee25d6-443b-40d6-b92b-bbd0b55d185f": "luxury",
  "a92d7066-cecc-4d3d-96d7-d924ab08a30f": "premium",
  "89a315c0-e3c3-4635-a547-8ab232ed854f": "premium",
  "cc2de494-6a18-4299-85b5-f5efd0ccbc35": "luxury",
  "7414d8ef-ea32-4414-bdf6-320c377d78a9": "luxury",
  "b4376335-54da-4b33-94eb-7187084a448b": "luxury",
  "2a59a66c-3854-4d69-930c-674af8f31d00": "luxury",
  "c9100198-1b17-493d-b2df-141d641fc143": "luxury",
  "c9100001-5358-49bc-8c2e-03fd457c0167": "luxury",
  "c9100199-ba19-4389-b6fb-738d181f2e23": "premium",
  "c9100088-bec4-4bf7-a4d1-eaa48c8f8747": "premium",
  "c9100195-fe86-4718-a81b-01751edd872e": "luxury",
  "c9100017-207a-4712-96bd-9efca79ac4f4": "premium",
  "c9100192-f779-42ea-af05-8292ed96aad6": "premium",
  "c9100193-4a4b-4825-ac4e-9563d4cf7a46": "premium"
};

const INITIAL_BOAT_TIERS_BY_SLUG = {
  "26ft-sea-ray-sundecker": "budget",
  "26ft-daze": "premium",
  "26ft-sea-ray": "budget",
  "28ft-rincker": "premium",
  "30ft-hurricane-sundeck": "budget",
  "32ft-seadollar": "premium",
  "chaparral-signature-330": "budget",
  "37ft-monterrey-blue": "budget",
  "37ft-cruiser-miami": "budget",
  "37ft-sundancer": "premium",
  "37ft-monterrey-white": "budget",
  "40ft-flybridge-gregory": "premium",
  "40ft-meridian---valentina": "premium",
  "40ft-sea-ray-seacrecy": "premium",
  "42ft-pink-gun": "budget",
  "44ft-sea-ray-sundancer": "budget",
  "45ft-tempest": "premium",
  "45ft-sea-daze": "premium",
  "45ft-azimut": "luxury",
  "46ft-pink-maxum": "premium",
  "48ft-silverton-sport-bridge": "premium",
  "50ft-carver-livin-life": "premium",
  "50ft-remedy-cruiser-sport-fly-bridge": "premium",
  "50ft-sea-ray": "budget",
  "50ft-sea-ray-pink-last-fling": "budget",
  "50ft-sunseeker-manhattan": "premium",
  "52ft-the-ark-beneteau-flybridge": "luxury",
  "53ft-azimut": "luxury",
  "50ft-viking-princess": "budget",
  "55ft-sea-ray": "premium",
  "55ft-azimut-azure": "luxury",
  "55ft-summer-girl-cruiser-sport": "premium",
  "55ft-maxum---exsea-mer": "budget",
  "55ft-azimut-pink-panther": "luxury",
  "57ft-batman": "budget",
  "57ft-azimut": "premium",
  "58ft-prestige": "luxury",
  "60ft-sea-ray-lady-skarlet": "budget",
  "60ft-rodman-family-adventures": "premium",
  "60ft-absolute-disco": "luxury",
  "62ft-azimut-life-is-great": "luxury",
  "65ft-viking": "premium",
  "65ft-azimut-sea-la-vie": "luxury",
  "Marquis-660-sport": "luxury",
  "67ft-aicon": "budget",
  "azimut-70ft-victoria": "budget",
  "75ft-aicon-ronin": "premium",
  "78ft-numarine-happy-ending": "luxury",
  "80ft-uniese": "premium",
  "90ft-horizon-zues": "premium",
  "100ft-daniela-azimut-jumbo": "luxury",
  "102ft-leopard-sport": "luxury",
  "110ft-dominator": "luxury",
  "120ft-rex-baglietto": "luxury",
  "72ft-viking-princess": "luxury",
  "60ft-sunseeker-predator": "luxury",
  "44ft-sea-ray-fly-dont-blink": "premium",
  "44ft-meridian-crescendo": "premium",
  "42ft-schaefer": "luxury",
  "36ft-regal-commodore": "premium",
  "36ft-sea-ray-pink": "premium",
  "36ft-monterey": "premium"
};

function normalizeBoatTier(value) {
  const clean = String(value || '').trim().toLowerCase();
  return VALID_BOAT_TIERS.includes(clean) ? clean : '';
}

function extractTierMapFromSetting(rawSetting) {
  if (!rawSetting || typeof rawSetting !== 'object') return {};
  const candidate = (rawSetting.value && typeof rawSetting.value === 'object' && !Array.isArray(rawSetting.value))
    ? rawSetting.value
    : rawSetting;
  const out = {};
  for (const [k, v] of Object.entries(candidate)) {
    if (k === 'value') continue;
    const norm = normalizeBoatTier(v);
    if (norm) out[k] = norm;
  }
  return out;
}

function inferBoatTierFromPricing(boat) {
  if (!boat || typeof boat !== 'object') return 'premium';
  const tiers = [...(boat.boat_prices || boat.boat_pricing_tiers || [])]
    .sort((x, y) => (Number(x.duration_hours) || 0) - (Number(y.duration_hours) || 0));
  const t4 = tiers.find(t => Number(t.duration_hours) === 4) || tiers[0];
  const capt = Number(boat.captain_hourly_rate || 0);
  const dur = t4 ? (Number(t4.duration_hours) || 4) : (Number(boat.minimum_charter_duration) || 4);
  const wkdy = t4
    ? Number(t4.price_mon || t4.price || 0)
    : (Number(boat.boat_hourly_rate || 0) * dur);
  const wknd = t4
    ? Number(t4.price_sat || t4.price || wkdy || 0)
    : wkdy;
  const b4w = dur > 0 ? Math.round(((wknd || wkdy || Number(boat.min_price || 0)) / dur) * 4) : 0;
  const a4w = b4w + capt * 4;
  const len = Number(boat.length_ft || 0);
  if (len <= 0 || a4w <= 0) return 'premium';
  const bpf = b4w / len;
  const apf = a4w / len;
  if (apf >= 32 || bpf >= 28.3) return 'luxury';
  if (len >= 75 && a4w >= 2000) return 'premium';
  if (apf <= 25.4 || bpf <= 20.1 || (len >= 55 && bpf <= 22.7 && a4w <= 1560)) return 'budget';
  return 'premium';
}

function resolveBoatTier(boat, overridesMap = null) {
  if (!boat || typeof boat !== 'object') return 'premium';
  const map = overridesMap ? extractTierMapFromSetting(overridesMap) : null;
  if (map) {
    const byIdMatch = boat.id ? normalizeBoatTier(map[boat.id]) : '';
    if (byIdMatch) return byIdMatch;
    const bySlugMatch = boat.slug ? normalizeBoatTier(map[boat.slug]) : '';
    if (bySlugMatch) return bySlugMatch;
  }
  const direct = normalizeBoatTier(boat.tier_category || boat.category);
  if (direct) return direct;
  if (boat.id && INITIAL_BOAT_TIERS_BY_ID[boat.id]) return INITIAL_BOAT_TIERS_BY_ID[boat.id];
  if (boat.slug && INITIAL_BOAT_TIERS_BY_SLUG[boat.slug]) return INITIAL_BOAT_TIERS_BY_SLUG[boat.slug];
  return inferBoatTierFromPricing(boat);
}

module.exports = {
  BOAT_TIER_SETTINGS_KEY,
  VALID_BOAT_TIERS,
  BOAT_TIER_META,
  INITIAL_BOAT_TIERS_BY_ID,
  INITIAL_BOAT_TIERS_BY_SLUG,
  normalizeBoatTier,
  extractTierMapFromSetting,
  inferBoatTierFromPricing,
  resolveBoatTier
};
