/**
 * YRSF — One-Time Partner Fleet Seed (8 Missing Vessels)
 * ======================================================
 * Executed server-side once via SUPABASE_SERVICE_ROLE_KEY and permanently recorded
 * under site_settings ('partner_catalog_seed_b5baa71f_v1') so subsequent admin
 * edits, status toggles, or deletions in the Admin Portal are never overwritten.
 * Contains ONLY pre-calculated customer retail pricing (+30% markup split into boat + captain).
 */

const SEED_MARKER_KEY = 'partner_catalog_seed_b5baa71f_v2';
let _seedMemoDone = false;

const PARTNER_BOATS_SEED = [
  {
    "id": "c9100193-4a4b-4825-ac4e-9563d4cf7a46",
    "tier": "premium",
    "boatRecord": {
      "id": "c9100193-4a4b-4825-ac4e-9563d4cf7a46",
      "name": "36 FT Monterey",
      "slug": "36ft-monterey",
      "description": "<p>Experience South Florida on the water aboard the <strong>36 FT Monterey</strong>, a premier modern express cruiser available for private yacht rental in <strong>Miami River &amp; Downtown Miami</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines versatile lounge seating, swim platform access, and breezy South Florida cruising—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 36-foot modern express cruiser departing from the iconic Miami River.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Floating Water Mat.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 2-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami River &amp; Downtown Miami Charter Itineraries</h3>\n<p>Cruising departing from the iconic Miami River, your private charter puts you minutes away from the glittering Brickell &amp; Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>36 FT Monterey</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 36 FT Monterey in Miami River & Downtown Miami for up to 13 guests. Private modern express cruiser ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 36,
      "capacity": 13,
      "cabins": 1,
      "year": 2015,
      "manufacturer": "Monterey",
      "model": "360 Sport Yacht",
      "location": "555, Northwest South River Drive, Miami",
      "boat_hourly_rate": 166.25,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 2,
      "status": "active",
      "is_featured": false,
      "sort_order": 100,
      "photo_link": "https://clientyachtlink.com/l/d4cf7a467f75a214",
      "calendar_url": "https://clientyachtlink.com/api/link/4a4b6825ac4e9563/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/4a4b6825ac4e9563/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "36 FT Monterey Yacht Rental Miami River & Downtown Miami (13 Guests) | YRSF",
      "seo_description": "Book the 36 FT Monterey private yacht charter in Miami River & Downtown Miami for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "36 FT Monterey charter Miami, 36ft yacht rental Miami River & Downtown Miami, Express Cruiser yacht charter South Florida, private boat rental Miami River & Downtown Miami 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 2,
        "duration_label": "2 Hours",
        "price": 417,
        "price_mon": 417,
        "price_tue": 417,
        "price_wed": 417,
        "price_thu": 417,
        "price_fri": 443,
        "price_sat": 508,
        "price_sun": 443,
        "is_popular": false,
        "sort_order": 0
      },
      {
        "duration_hours": 3,
        "duration_label": "3 Hours",
        "price": 541,
        "price_mon": 541,
        "price_tue": 541,
        "price_wed": 541,
        "price_thu": 541,
        "price_fri": 567,
        "price_sat": 632,
        "price_sun": 567,
        "is_popular": false,
        "sort_order": 1
      },
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 665,
        "price_mon": 665,
        "price_tue": 665,
        "price_wed": 665,
        "price_thu": 665,
        "price_fri": 691,
        "price_sat": 756,
        "price_sun": 691,
        "is_popular": true,
        "sort_order": 2
      },
      {
        "duration_hours": 5,
        "duration_label": "5 Hours",
        "price": 769.5,
        "price_mon": 769.5,
        "price_tue": 769.5,
        "price_wed": 769.5,
        "price_thu": 769.5,
        "price_fri": 802,
        "price_sat": 880,
        "price_sun": 802,
        "is_popular": false,
        "sort_order": 3
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 913,
        "price_mon": 913,
        "price_tue": 913,
        "price_wed": 913,
        "price_thu": 913,
        "price_fri": 939,
        "price_sat": 1004,
        "price_sun": 939,
        "is_popular": false,
        "sort_order": 4
      },
      {
        "duration_hours": 8,
        "duration_label": "8 Hours",
        "price": 998.5,
        "price_mon": 998.5,
        "price_tue": 998.5,
        "price_wed": 998.5,
        "price_thu": 998.5,
        "price_fri": 1024.5,
        "price_sat": 1187,
        "price_sun": 1024.5,
        "is_popular": false,
        "sort_order": 5
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/136547b2-7a01-48db-b39f-d1720dcf395c",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/a4222ae4-e057-4224-afab-03db064ec607",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d5108ec0-891c-47c5-91c2-f2cabeb96240",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/1cfa612e-71ab-4388-bb80-8d8ad3bc7114",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/59b76042-48b1-4f7e-82d6-73bc7a9c2dbb",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/c35eba58-6357-43aa-9b82-8984a5968bbb",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/c3428626-943f-4e5a-a6cf-a414cd8c2423",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/b82634bb-073d-463b-b056-0bb0f6632396",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/e403b469-4f51-4e67-9c63-200bb3890522",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/8ae47b10-4a76-4dcc-83bb-b45370dc46e9",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/2374a417-d473-4aaa-8fb7-66f186037825",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/4d05dd6e-698e-4c84-b27c-089866276432",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/0ce87b7e-7709-4b78-8d70-cd3f8b7a2807",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/e3ed8b9d-e15d-4bf3-ad64-7a613d045c1a",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6bb42095-9303-43fe-ab92-ee35a8ee15e1",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/46624970-89ab-4359-aedb-499fd4cad689",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/7baf4967-0bdb-412c-befd-5fff3b55b610",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3956ebd5-2396-49f9-a63d-447a8b257e35",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5bfb3601-4ca3-49c1-a496-4977c262b0f8",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/57c6674a-c2bc-42cd-ab78-f0d36e2f130a",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/59ad064b-f0de-4d96-8658-1abe8f443546",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5da6a05a-0470-4373-ae20-c480b5f49c5c",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/e1405bd4-e231-4639-9582-c69be465d79b",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 23",
        "is_primary": false,
        "sort_order": 22
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/fe754674-f43c-4ee4-ba1e-abd528fe68ce",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 24",
        "is_primary": false,
        "sort_order": 23
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3a231a07-ab36-4f98-ab8e-cdc1621a1739",
        "alt_text": "36 FT Monterey Miami Yacht Charter — Photo 25",
        "is_primary": false,
        "sort_order": 24
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Floating Water Mat",
        "icon": "pool"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "36 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Monterey",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "360 Sport Yacht",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2015",
        "icon": "calendar_today",
        "sort_order": 4
      },
      {
        "label": "Cabins",
        "value": "1 Cabin",
        "icon": "bed",
        "sort_order": 5
      },
      {
        "label": "Restrooms",
        "value": "1 Head",
        "icon": "wc",
        "sort_order": 6
      }
    ]
  },
  {
    "id": "c9100192-f779-42ea-af05-8292ed96aad6",
    "tier": "premium",
    "boatRecord": {
      "id": "c9100192-f779-42ea-af05-8292ed96aad6",
      "name": "36 FT Sea Ray \"Pink\"",
      "slug": "36ft-sea-ray-pink",
      "description": "<p>Experience South Florida on the water aboard the <strong>36 FT Sea Ray &quot;Pink&quot;</strong>, a premier sport cruiser yacht available for private yacht rental in <strong>Miami River &amp; Downtown Miami</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines open-air cockpit seating, smooth coastal cruising, and effortless entertaining—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 36-foot sport cruiser yacht departing from the iconic Miami River.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Floating Water Mat.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 2-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami River &amp; Downtown Miami Charter Itineraries</h3>\n<p>Cruising departing from the iconic Miami River, your private charter puts you minutes away from the glittering Brickell &amp; Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>36 FT Sea Ray &quot;Pink&quot;</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 36 FT Sea Ray \"Pink\" in Miami River & Downtown Miami for up to 13 guests. Private sport cruiser yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 36,
      "capacity": 13,
      "cabins": 1,
      "year": 2015,
      "manufacturer": "Sea Ray",
      "model": "360 Sundancer",
      "location": "555, Northwest South River Drive, Miami",
      "boat_hourly_rate": 166.25,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 2,
      "status": "active",
      "is_featured": false,
      "sort_order": 101,
      "photo_link": "https://clientyachtlink.com/l/ed96aad6baeb2ad8",
      "calendar_url": "https://clientyachtlink.com/api/link/f779a2ea6f058292/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/f779a2ea6f058292/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "36 FT Sea Ray \"Pink\" Yacht Rental Miami River & Downtown Miami (13 Guests) | YRSF",
      "seo_description": "Book the 36 FT Sea Ray \"Pink\" private yacht charter in Miami River & Downtown Miami for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "36 FT Sea Ray \"Pink\" charter Miami, 36ft yacht rental Miami River & Downtown Miami, Sea Ray yacht charter South Florida, private boat rental Miami River & Downtown Miami 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 2,
        "duration_label": "2 Hours",
        "price": 417,
        "price_mon": 417,
        "price_tue": 417,
        "price_wed": 417,
        "price_thu": 417,
        "price_fri": 443,
        "price_sat": 508,
        "price_sun": 443,
        "is_popular": false,
        "sort_order": 0
      },
      {
        "duration_hours": 3,
        "duration_label": "3 Hours",
        "price": 541,
        "price_mon": 541,
        "price_tue": 541,
        "price_wed": 541,
        "price_thu": 541,
        "price_fri": 567,
        "price_sat": 632,
        "price_sun": 567,
        "is_popular": false,
        "sort_order": 1
      },
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 665,
        "price_mon": 665,
        "price_tue": 665,
        "price_wed": 665,
        "price_thu": 665,
        "price_fri": 691,
        "price_sat": 756,
        "price_sun": 691,
        "is_popular": true,
        "sort_order": 2
      },
      {
        "duration_hours": 5,
        "duration_label": "5 Hours",
        "price": 769.5,
        "price_mon": 769.5,
        "price_tue": 769.5,
        "price_wed": 769.5,
        "price_thu": 769.5,
        "price_fri": 802,
        "price_sat": 880,
        "price_sun": 802,
        "is_popular": false,
        "sort_order": 3
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 913,
        "price_mon": 913,
        "price_tue": 913,
        "price_wed": 913,
        "price_thu": 913,
        "price_fri": 939,
        "price_sat": 1004,
        "price_sun": 939,
        "is_popular": false,
        "sort_order": 4
      },
      {
        "duration_hours": 8,
        "duration_label": "8 Hours",
        "price": 998.5,
        "price_mon": 998.5,
        "price_tue": 998.5,
        "price_wed": 998.5,
        "price_thu": 998.5,
        "price_fri": 1024.5,
        "price_sat": 1187,
        "price_sun": 1024.5,
        "is_popular": false,
        "sort_order": 5
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/0c9c8d8c-030a-4222-bc66-23700d4e6eb5",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/a2225cc9-c010-46eb-bb72-2d09933eef67",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/0c3183ee-1302-4dce-bf66-c2baf72d5962",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5c962cf6-c3ea-40ab-9295-a26a08aa04f1",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/fb0c2dfb-b9ed-42e5-b935-68d4b16ff25f",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d243c7fb-6428-468e-8fbc-cc341e7801ad",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/bbd5e149-982d-4b3b-b42a-6604b8055a8a",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/fb4173b1-34f5-4264-9d1c-4a330d8aecbc",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f6314863-9da1-4921-8067-a97420b36f8b",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d13cbecf-4eb8-46d1-851b-d071aee4204b",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/286d2392-6844-4384-9eca-5b364abb6237",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/302c90ca-9dd5-4e57-9219-db48979d45fa",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/7e2cfb89-3896-4f7f-8cb4-9d419321e2c4",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/e45e9652-8123-4446-babd-c5554268cac1",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/efaff33b-5394-4632-8430-865ece00810d",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/98b7d81a-ba77-4caf-88f9-45cf6897908a",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d0726857-4f0c-4217-ab9c-f91cdd7ae232",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/bfa0caf8-623e-4ca7-b2df-e304d5c4fad9",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/dc292098-d104-45b1-9cd2-de77021ccee0",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f92060e9-5cde-4df8-a27c-ab3e7f314b02",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/a782aa49-eeec-4adc-8ec2-96b2185c56d8",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/39f342ff-c58d-497c-838d-e07ad2258e71",
        "alt_text": "36 FT Sea Ray \"Pink\" Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Floating Water Mat",
        "icon": "pool"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "36 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Sea Ray",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "360 Sundancer",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2015",
        "icon": "calendar_today",
        "sort_order": 4
      }
    ]
  },
  {
    "id": "c9100017-207a-4712-96bd-9efca79ac4f4",
    "tier": "premium",
    "boatRecord": {
      "id": "c9100017-207a-4712-96bd-9efca79ac4f4",
      "name": "36 FT Regal Commodore",
      "slug": "36ft-regal-commodore",
      "description": "<p>Experience South Florida on the water aboard the <strong>36 FT Regal Commodore</strong>, a premier modern express cruiser available for private yacht rental in <strong>Miami River &amp; Downtown Miami</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines versatile lounge seating, swim platform access, and breezy South Florida cruising—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 36-foot modern express cruiser departing from the iconic Miami River.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 4-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami River &amp; Downtown Miami Charter Itineraries</h3>\n<p>Cruising departing from the iconic Miami River, your private charter puts you minutes away from the glittering Brickell &amp; Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>36 FT Regal Commodore</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 36 FT Regal Commodore in Miami River & Downtown Miami for up to 13 guests. Private modern express cruiser ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 36,
      "capacity": 13,
      "cabins": 1,
      "year": null,
      "manufacturer": "Regal",
      "model": "36 Commodore",
      "location": "555, Northwest South River Drive, Miami",
      "boat_hourly_rate": 163,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 4,
      "status": "active",
      "is_featured": false,
      "sort_order": 102,
      "photo_link": "https://clientyachtlink.com/l/a79ac4f4166840d2",
      "calendar_url": "https://clientyachtlink.com/api/link/207ac71216bd9efc/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/207ac71216bd9efc/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "36 FT Regal Commodore Yacht Rental Miami River & Downtown Miami (13 Guests) | YRSF",
      "seo_description": "Book the 36 FT Regal Commodore private yacht charter in Miami River & Downtown Miami for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "36 FT Regal Commodore charter Miami, 36ft yacht rental Miami River & Downtown Miami, Express Cruiser yacht charter South Florida, private boat rental Miami River & Downtown Miami 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 652,
        "price_mon": 652,
        "price_tue": 652,
        "price_wed": 652,
        "price_thu": 652,
        "price_fri": 678,
        "price_sat": 743,
        "price_sun": 678,
        "is_popular": true,
        "sort_order": 0
      },
      {
        "duration_hours": 5,
        "duration_label": "5 Hours",
        "price": 737,
        "price_mon": 737,
        "price_tue": 737,
        "price_wed": 737,
        "price_thu": 737,
        "price_fri": 776,
        "price_sat": 867,
        "price_sun": 776,
        "is_popular": false,
        "sort_order": 1
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 900,
        "price_mon": 900,
        "price_tue": 900,
        "price_wed": 900,
        "price_thu": 900,
        "price_fri": 926,
        "price_sat": 991,
        "price_sun": 926,
        "is_popular": false,
        "sort_order": 2
      },
      {
        "duration_hours": 8,
        "duration_label": "8 Hours",
        "price": 985.5,
        "price_mon": 985.5,
        "price_tue": 985.5,
        "price_wed": 985.5,
        "price_thu": 985.5,
        "price_fri": 1011.5,
        "price_sat": 1174,
        "price_sun": 1011.5,
        "is_popular": false,
        "sort_order": 3
      }
    ],
    "boat_images": [
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/5145b6b5-0199-4791-b089-daa9577eec97/1.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/6b1d3497-b1e6-4f1c-b4b6-459d4717d45b/2.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/88a260bc-e77e-484a-8263-bc8e08779f6d/6.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/efc4668f-5462-4f18-b05e-fff984a8499c/5.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/216b9ebc-cd9a-4951-8f4f-23998a346671/3.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/f9933daa-9149-47ed-a4d7-7f32d47c5fb1/4.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/26e53891-8efe-4a14-bb18-f94f45547c84/848b752b-8d3f-4df6-b283-4138a6128a11.jpeg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/d45fba7c-ffc9-4e67-b6f4-709d667bdd60/Photo+Feb+08+2025%2C+11+54+57+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/cf551dd6-0985-4ba8-9988-0c433a6082bc/Photo+Feb+08+2025%2C+11+50+34+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/31c28bbd-a82f-4e8f-9307-5202eb4b079f/Photo+Feb+08+2025%2C+11+49+27+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/ef5ecf66-dfe3-4b0e-97a5-dc6282825c6b/Photo+Feb+08+2025%2C+11+49+12+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/d3bcfbf5-70ca-4785-a2bd-ff2a7fde1abf/Photo+Feb+08+2025%2C+11+48+29+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a43a4f0d-cc97-4891-a000-ad7f56aaf131/Photo+Dec+08+2022%2C+11+56+10+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/12d8037b-cc44-4dee-a419-94411787bb91/Photo+Mar+10+2025%2C+1+28+59+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/4eeed7ab-d356-4fda-b5da-c0e1b6a4900b/Photo+Feb+24+2023%2C+2+16+12+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a6d6ffee-af13-4377-a23a-dc6a23e8db76/Photo+Feb+24+2023%2C+2+15+39+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/8aee4f49-7c62-4c47-b1c2-0dec6852568d/Photo+Feb+24+2023%2C+2+15+06+PM.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/bc7d6d1d-ccd3-49f8-ace3-7c7020dad454/DJI_0005-2.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/f8c3b096-ab6c-4a23-aa4b-0224b45f9f5d/IMG_1958.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a0034598-e06f-4e96-8ac1-617e125690a6/IMG_1957.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/afb2ce59-0ae3-4d37-92f9-a82c319c89a4/IMG_1956.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/435e691b-f8d1-45b0-99fa-f05fb83237fc/IMG_1953.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/e97a8ceb-0eaa-4c48-ab1c-85284260a4b7/IMG_1948.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 23",
        "is_primary": false,
        "sort_order": 22
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/eeba8cfb-b141-4d0f-a2fa-75792e94881b/DJI_0013.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 24",
        "is_primary": false,
        "sort_order": 23
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/f0cb079f-f2de-4548-9aeb-dc6b02ade885/DJI_0007.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 25",
        "is_primary": false,
        "sort_order": 24
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/5c7ecdc1-7156-40b4-8c13-d2c0b3e6cd18/IMG_1955.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 26",
        "is_primary": false,
        "sort_order": 25
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/46c23b77-85bb-43c1-b47d-7b987e2d5120/IMG_1952.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 27",
        "is_primary": false,
        "sort_order": 26
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/5af374a5-e00f-4cbd-94b6-3dca73014dc1/IMG_1951.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 28",
        "is_primary": false,
        "sort_order": 27
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/fd085d09-cd2e-4f55-898e-9f5d9b808bf9/IMG_1949.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 29",
        "is_primary": false,
        "sort_order": 28
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/e603536c-2edb-45f1-8389-1e7c6f3647d6/DJI_0039.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 30",
        "is_primary": false,
        "sort_order": 29
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/8082940b-e28f-410a-aef4-e22bd0dae626/IMG_1960.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 31",
        "is_primary": false,
        "sort_order": 30
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/49a82927-a37f-438c-a279-79fb06f6612c/IMG_1959.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 32",
        "is_primary": false,
        "sort_order": 31
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/99d121df-a60e-4da8-8a11-35986a8babae/IMG_1950.JPG?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 33",
        "is_primary": false,
        "sort_order": 32
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/70ced225-d4a4-499a-8d44-a75f376ffa5f/DJI_0011.jpg?format=1500w",
        "alt_text": "36 FT Regal Commodore Miami Yacht Charter — Photo 34",
        "is_primary": false,
        "sort_order": 33
      }
    ],
    "boat_amenities": [
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "36 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Regal",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "36 Commodore",
        "icon": "verified",
        "sort_order": 3
      }
    ]
  },
  {
    "id": "c9100195-fe86-4718-a81b-01751edd872e",
    "tier": "luxury",
    "boatRecord": {
      "id": "c9100195-fe86-4718-a81b-01751edd872e",
      "name": "42 FT Schaefer",
      "slug": "42ft-schaefer",
      "description": "<p>Experience South Florida on the water aboard the <strong>42 FT Schaefer</strong>, a premier private charter yacht available for private yacht rental in <strong>Miami River &amp; Downtown Miami</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines spacious sun lounges, shaded cockpit seating, and smooth coastal performance—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 42-foot private charter yacht departing from the iconic Miami River.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Floating Water Mat.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 4-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami River &amp; Downtown Miami Charter Itineraries</h3>\n<p>Cruising departing from the iconic Miami River, your private charter puts you minutes away from the glittering Brickell &amp; Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>42 FT Schaefer</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 42 FT Schaefer in Miami River & Downtown Miami for up to 13 guests. Private private charter yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 42,
      "capacity": 13,
      "cabins": 1,
      "year": 2020,
      "manufacturer": "Schaefer Yachts",
      "model": "Schaefer 420",
      "location": "555, Northwest South River Drive, Miami",
      "boat_hourly_rate": 312.5,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 4,
      "status": "active",
      "is_featured": false,
      "sort_order": 103,
      "photo_link": "https://clientyachtlink.com/l/1edd872eb8831b38",
      "calendar_url": "https://clientyachtlink.com/api/link/fe860718e81b0175/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/fe860718e81b0175/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "42 FT Schaefer Yacht Rental Miami River & Downtown Miami (13 Guests) | YRSF",
      "seo_description": "Book the 42 FT Schaefer private yacht charter in Miami River & Downtown Miami for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "42 FT Schaefer charter Miami, 42ft yacht rental Miami River & Downtown Miami, Schaefer Yachts yacht charter South Florida, private boat rental Miami River & Downtown Miami 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 1250,
        "price_mon": 1250,
        "price_tue": 1250,
        "price_wed": 1250,
        "price_thu": 1250,
        "price_fri": 1250,
        "price_sat": 1250,
        "price_sun": 1250,
        "is_popular": true,
        "sort_order": 0
      },
      {
        "duration_hours": 5,
        "duration_label": "5 Hours",
        "price": 1400,
        "price_mon": 1400,
        "price_tue": 1400,
        "price_wed": 1400,
        "price_thu": 1400,
        "price_fri": 1400,
        "price_sat": 1400,
        "price_sun": 1400,
        "is_popular": false,
        "sort_order": 1
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 1550,
        "price_mon": 1550,
        "price_tue": 1550,
        "price_wed": 1550,
        "price_thu": 1550,
        "price_fri": 1550,
        "price_sat": 1550,
        "price_sun": 1550,
        "is_popular": false,
        "sort_order": 2
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/70e51afc-0f46-4f7f-bd90-8494293269a2",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d3679425-eac4-43ae-bc00-a0b4c0c181cf",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/66c0fb0f-bd58-4c86-ac15-ec93682062fc",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/dbd416e8-edc1-43b2-bf85-5d7dc066e862",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/25bffb96-13f2-4078-b175-ae2adbcd63d1",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/0581d7c1-5f6d-4ba6-8d7b-4d9a6c483901",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6d60bcf9-7f53-48bd-a8d1-93eba381d07e",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/75b4c76b-5783-4333-a721-f79e1d9428e3",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f9907c74-8f4b-49af-a2aa-eee3b61df264",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/c3f6674e-2981-45ae-b0ab-cceb2d6e0d63",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f6509b78-bda4-4b52-8154-4005d7d863b5",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/ab0c8ed2-24f8-42c7-a253-88aeee91c3ae",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/85d9cc83-4fd3-4ea1-93a5-9608b777df19",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/ed17eae6-f3b8-4e01-bdef-682f3975e145",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3d11bccb-c688-4166-911d-b68c0d228f55",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/fc54cc72-ff25-482d-97df-d7581e06b2d5",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/0129f3bf-e195-43c2-9b54-50e193bf3d8d",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/74a11d35-3f6b-4f48-8321-af1a277e8d12",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5982af34-dfe4-4723-90c6-7c8066fca0bb",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/98602433-9b3b-4a9f-afe5-d7f0824c5644",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/c6905eec-ca9b-405b-82fc-631260f33cd9",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/8d6aca33-0fe7-41b5-817b-b2aa86f2bd26",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/b931930b-7a7a-4d95-ac7d-42657330e7b9",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 23",
        "is_primary": false,
        "sort_order": 22
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/ae73452b-cba2-42b7-8e5a-c37aba1b3607",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 24",
        "is_primary": false,
        "sort_order": 23
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/ed9a5215-b0f3-4b13-b284-5e58705ade75",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 25",
        "is_primary": false,
        "sort_order": 24
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/7b68d67d-8a9d-4bd9-a77e-38bbb90886d6",
        "alt_text": "42 FT Schaefer Miami Yacht Charter — Photo 26",
        "is_primary": false,
        "sort_order": 25
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Floating Water Mat",
        "icon": "pool"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "42 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Schaefer Yachts",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "Schaefer 420",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2020",
        "icon": "calendar_today",
        "sort_order": 4
      },
      {
        "label": "Cabins",
        "value": "1 Cabin",
        "icon": "bed",
        "sort_order": 5
      },
      {
        "label": "Restrooms",
        "value": "1 Head",
        "icon": "wc",
        "sort_order": 6
      }
    ]
  },
  {
    "id": "c9100088-bec4-4bf7-a4d1-eaa48c8f8747",
    "tier": "premium",
    "boatRecord": {
      "id": "c9100088-bec4-4bf7-a4d1-eaa48c8f8747",
      "name": "44 FT Meridian \"Crescendo\"",
      "slug": "44ft-meridian-crescendo",
      "description": "<p>Experience South Florida on the water aboard the <strong>44 FT Meridian &quot;Crescendo&quot;</strong>, a premier spacious bridge motor yacht available for private yacht rental in <strong>Miami Beach</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines elevated flybridge views, air-conditioned indoor salon, and roomy multi-level decks—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 44-foot spacious bridge motor yacht departing directly from Miami Beach.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 3-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami Beach Charter Itineraries</h3>\n<p>Cruising departing directly from Miami Beach, your private charter puts you minutes away from Star Island celebrity homes, Monument Island, Nixon Sandbar, Fisher Island, and the vibrant Biscayne Bay skyline. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>44 FT Meridian &quot;Crescendo&quot;</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 44 FT Meridian \"Crescendo\" in Miami Beach for up to 13 guests. Private spacious bridge motor yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 44,
      "capacity": 13,
      "cabins": 1,
      "year": 2015,
      "manufacturer": "Meridian",
      "model": "441 Sedan Bridge",
      "location": "300 Alton Rd, Miami Beach, FL 33139",
      "boat_hourly_rate": 215,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 3,
      "status": "active",
      "is_featured": true,
      "sort_order": 104,
      "photo_link": "https://clientyachtlink.com/l/8c8f874782c4c024",
      "calendar_url": "https://clientyachtlink.com/api/link/bec45bf7a4d1eaa4/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/bec45bf7a4d1eaa4/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "44 FT Meridian \"Crescendo\" Yacht Rental Miami Beach (13 Guests) | YRSF",
      "seo_description": "Book the 44 FT Meridian \"Crescendo\" private yacht charter in Miami Beach for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "44 FT Meridian \"Crescendo\" charter Miami, 44ft yacht rental Miami Beach, Motor Yacht yacht charter South Florida, private boat rental Miami Beach 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 3,
        "duration_label": "3 Hours",
        "price": 677.5,
        "price_mon": 677.5,
        "price_tue": 677.5,
        "price_wed": 677.5,
        "price_thu": 677.5,
        "price_fri": 677.5,
        "price_sat": 775,
        "price_sun": 775,
        "is_popular": false,
        "sort_order": 0
      },
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 860,
        "price_mon": 860,
        "price_tue": 860,
        "price_wed": 860,
        "price_thu": 860,
        "price_fri": 860,
        "price_sat": 990,
        "price_sun": 990,
        "is_popular": true,
        "sort_order": 1
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 1225,
        "price_mon": 1225,
        "price_tue": 1225,
        "price_wed": 1225,
        "price_thu": 1225,
        "price_fri": 1225,
        "price_sat": 1420,
        "price_sun": 1420,
        "is_popular": false,
        "sort_order": 2
      },
      {
        "duration_hours": 8,
        "duration_label": "8 Hours",
        "price": 1590,
        "price_mon": 1590,
        "price_tue": 1590,
        "price_wed": 1590,
        "price_thu": 1590,
        "price_fri": 1590,
        "price_sat": 1850,
        "price_sun": 1850,
        "is_popular": false,
        "sort_order": 3
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3f6d325d-2b1b-40da-9dea-39b53164bbc1",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/2c443708-8e19-44af-896f-22d2f8f6e55e",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3ec3636e-f4f9-4cb4-9417-be6eefd88f0f",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d140ac4e-4dc4-4d5c-9ff9-d035b5546339",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/a54fff75-fd65-426b-9f88-6f9d0c2435d3",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5ab1e925-7c5b-4cd4-b564-44f574775a5a",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/bbf72077-2aa0-41f7-8f00-a1c700e0be23",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/934fb2f6-6b99-4a40-8439-477e047a8af3",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/b43bf209-4e16-47cd-9b9e-d77ceeeb4611",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/aae3c0b8-501d-4b7b-a153-cd214c5e861c",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6c4fe457-5b5c-4369-80e5-3cac1e5947dc",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/e0b2b134-7eae-4052-988a-5641877a053c",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/8ed8f72c-e72a-4d77-805d-c82045d96b40",
        "alt_text": "44 FT Meridian \"Crescendo\" Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "44 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Meridian",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "441 Sedan Bridge",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2015",
        "icon": "calendar_today",
        "sort_order": 4
      },
      {
        "label": "Cabins",
        "value": "1 Cabin",
        "icon": "bed",
        "sort_order": 5
      },
      {
        "label": "Restrooms",
        "value": "1 Head",
        "icon": "wc",
        "sort_order": 6
      }
    ]
  },
  {
    "id": "c9100199-ba19-4389-b6fb-738d181f2e23",
    "tier": "premium",
    "boatRecord": {
      "id": "c9100199-ba19-4389-b6fb-738d181f2e23",
      "name": "44 FT Sea Ray Fly \"Don't Blink\"",
      "slug": "44ft-sea-ray-fly-dont-blink",
      "description": "<p>Experience South Florida on the water aboard the <strong>44 FT Sea Ray Fly &quot;Don&#39;t Blink&quot;</strong>, a premier sport cruiser yacht available for private yacht rental in <strong>Miami Beach</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines open-air cockpit seating, smooth coastal cruising, and effortless entertaining—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 44-foot sport cruiser yacht departing directly from Miami Beach.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Floating Water Mat.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 3-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami Beach Charter Itineraries</h3>\n<p>Cruising departing directly from Miami Beach, your private charter puts you minutes away from Star Island celebrity homes, Monument Island, Nixon Sandbar, Fisher Island, and the vibrant Biscayne Bay skyline. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>44 FT Sea Ray Fly &quot;Don&#39;t Blink&quot;</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 44 FT Sea Ray Fly \"Don't Blink\" in Miami Beach for up to 13 guests. Private sport cruiser yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 44,
      "capacity": 13,
      "cabins": 1,
      "year": 2015,
      "manufacturer": "Sea Ray",
      "model": "440 Sedan Bridge",
      "location": "300 Alton Rd, Miami Beach, FL 33139",
      "boat_hourly_rate": 215,
      "captain_hourly_rate": 45,
      "minimum_charter_duration": 3,
      "status": "active",
      "is_featured": true,
      "sort_order": 105,
      "photo_link": "https://clientyachtlink.com/l/181f2e239550ba3e",
      "calendar_url": "https://clientyachtlink.com/api/link/ba194389b6fb738d/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/ba194389b6fb738d/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "44 FT Sea Ray Fly \"Don't Blink\" Yacht Rental Miami Beach (13 Guests) | YRSF",
      "seo_description": "Book the 44 FT Sea Ray Fly \"Don't Blink\" private yacht charter in Miami Beach for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "44 FT Sea Ray Fly \"Don't Blink\" charter Miami, 44ft yacht rental Miami Beach, Sea Ray yacht charter South Florida, private boat rental Miami Beach 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 3,
        "duration_label": "3 Hours",
        "price": 677.5,
        "price_mon": 677.5,
        "price_tue": 677.5,
        "price_wed": 677.5,
        "price_thu": 677.5,
        "price_fri": 677.5,
        "price_sat": 775,
        "price_sun": 775,
        "is_popular": false,
        "sort_order": 0
      },
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 860,
        "price_mon": 860,
        "price_tue": 860,
        "price_wed": 860,
        "price_thu": 860,
        "price_fri": 860,
        "price_sat": 990,
        "price_sun": 990,
        "is_popular": true,
        "sort_order": 1
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 1225,
        "price_mon": 1225,
        "price_tue": 1225,
        "price_wed": 1225,
        "price_thu": 1225,
        "price_fri": 1225,
        "price_sat": 1420,
        "price_sun": 1420,
        "is_popular": false,
        "sort_order": 2
      },
      {
        "duration_hours": 8,
        "duration_label": "8 Hours",
        "price": 1590,
        "price_mon": 1590,
        "price_tue": 1590,
        "price_wed": 1590,
        "price_thu": 1590,
        "price_fri": 1590,
        "price_sat": 1850,
        "price_sun": 1850,
        "is_popular": false,
        "sort_order": 3
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/eb8c9ac2-d5d3-4fb1-a053-980634db95d2",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6329367f-4518-4ef6-9cc9-bd1b8fe32a46",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3270617f-1d5e-4f53-9c22-964addfd85ff",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f8264d45-e8b3-46a5-9c45-03a8cde3f81e",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/405b0bd2-1f16-4770-b1af-e3ebe3547daa",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/7378c55a-eaae-421d-97e1-a1b095b0f00a",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/1913e86b-134f-425c-8599-6b12f3be8e37",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6018d7cb-aaa6-4301-967b-d6c17f6aed76",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/4af7a9d4-61c7-40b0-bf04-9da78f854635",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/42cc3821-e7d1-4e21-8b95-ac9f6b26e84b",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/4df9bcf3-6bb9-4f5d-8038-dc2d16c1eee5",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6ad7d32a-ccc9-4673-a6ac-90758230dbcc",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/11d35a88-fdb0-4fe5-92e2-1280625201d3",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/d0679b75-b7f6-408f-bd8d-bebd860678f2",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6d9ef613-1095-476e-8675-a2fc7c562173",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/8923adf3-8c14-4ccb-ac71-d1ee7be7df3f",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/bdf9c265-b284-4a1f-981e-f3a2af0f78bc",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/81c455d2-3cfd-42d2-bb08-e9d89bed52da",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/9b2dbcbb-5668-4ff8-b089-fea213db744d",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6cdad635-1fc0-447a-b1a9-28f35b3ebe44",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/20a45e57-2cab-4167-b526-e341f76b1f51",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/790e6169-7539-452f-9c3a-34bc00182e68",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/1cd8cd88-dee6-47e1-84ed-db2e52eeaa3d",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 23",
        "is_primary": false,
        "sort_order": 22
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/61ef7b28-9bc2-4a80-92e2-00d55d322f10",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 24",
        "is_primary": false,
        "sort_order": 23
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/679af6ba-df07-4c27-a9b5-294e49b84d8d",
        "alt_text": "44 FT Sea Ray Fly \"Don't Blink\" Miami Yacht Charter — Photo 25",
        "is_primary": false,
        "sort_order": 24
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Floating Water Mat",
        "icon": "pool"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "44 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Sea Ray",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "440 Sedan Bridge",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2015",
        "icon": "calendar_today",
        "sort_order": 4
      },
      {
        "label": "Cabins",
        "value": "1 Cabin",
        "icon": "bed",
        "sort_order": 5
      },
      {
        "label": "Restrooms",
        "value": "1 Head",
        "icon": "wc",
        "sort_order": 6
      }
    ]
  },
  {
    "id": "c9100001-5358-49bc-8c2e-03fd457c0167",
    "tier": "luxury",
    "boatRecord": {
      "id": "c9100001-5358-49bc-8c2e-03fd457c0167",
      "name": "60 FT Sunseeker Predator",
      "slug": "60ft-sunseeker-predator",
      "description": "<p>Experience South Florida on the water aboard the <strong>60 FT Sunseeker Predator</strong>, a premier British performance motor yacht available for private yacht rental in <strong>Miami River &amp; Downtown Miami</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines bold sporty lines, plush lounge decks, and exhilarating open-water comfort—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 60-foot British performance motor yacht departing from the iconic Miami River.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 4-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami River &amp; Downtown Miami Charter Itineraries</h3>\n<p>Cruising departing from the iconic Miami River, your private charter puts you minutes away from the glittering Brickell &amp; Downtown Miami skyline, Star Island mansions, Monument Island, Miami Marine Stadium, and Biscayne Bay sandbars. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>60 FT Sunseeker Predator</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 60 FT Sunseeker Predator in Miami River & Downtown Miami for up to 13 guests. Private British performance motor yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 60,
      "capacity": 13,
      "cabins": 2,
      "year": null,
      "manufacturer": "Sunseeker",
      "model": "Predator 60",
      "location": "555, Northwest South River Drive, Miami",
      "boat_hourly_rate": 432.5,
      "captain_hourly_rate": 55,
      "minimum_charter_duration": 4,
      "status": "active",
      "is_featured": true,
      "sort_order": 106,
      "photo_link": "https://clientyachtlink.com/l/457c0167269873cb",
      "calendar_url": "https://clientyachtlink.com/api/link/535879bc4c2e03fd/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/535879bc4c2e03fd/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "60 FT Sunseeker Predator Yacht Rental Miami River & Downtown Miami (13 Guests) | YRSF",
      "seo_description": "Book the 60 FT Sunseeker Predator private yacht charter in Miami River & Downtown Miami for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "60 FT Sunseeker Predator charter Miami, 60ft yacht rental Miami River & Downtown Miami, Sunseeker yacht charter South Florida, private boat rental Miami River & Downtown Miami 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 1730,
        "price_mon": 1730,
        "price_tue": 1730,
        "price_wed": 1730,
        "price_thu": 1730,
        "price_fri": 1860,
        "price_sat": 1990,
        "price_sun": 1860,
        "is_popular": true,
        "sort_order": 0
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 2270,
        "price_mon": 2270,
        "price_tue": 2270,
        "price_wed": 2270,
        "price_thu": 2270,
        "price_fri": 2400,
        "price_sat": 2530,
        "price_sun": 2400,
        "is_popular": false,
        "sort_order": 1
      }
    ],
    "boat_images": [
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a339da11-f360-49b9-9198-bb5e08280d32/1.1.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/9d51cd64-a26a-4e51-911c-e18f840379f6/1.3.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/8fb7796c-9c09-42b6-afe2-a7bdf5650366/1.2.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/d8d6b97b-5890-4a72-bb53-e8c6a3474dd7/37.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/07adda2c-38da-4246-afdf-70bd5b1b1c56/27.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a453692f-52ee-4cae-8aae-e05313d791bb/29+%283%29.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/6538ccc4-7503-4c2a-94d2-1beb5654a289/24.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/3650a87d-f713-4ded-9e03-78125004fe81/41.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/b9d4e013-fcb9-45fd-86a1-252334b84fa4/40.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/6f54f13e-755f-492b-b0eb-d29517fceb03/9.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/14c99873-0b61-4ab5-9c7d-f3b6cf5e7394/6.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/a78bd2f5-4018-4815-a52e-8374dd14dd60/2.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/7cfff2d0-caa5-4c05-b207-99525d8d0947/39.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/1cf73686-e954-4331-842a-0635ad18e964/36.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 14",
        "is_primary": false,
        "sort_order": 13
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/2419732b-5777-4833-bf65-0f97a815ec16/35.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 15",
        "is_primary": false,
        "sort_order": 14
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/3d5c917f-8780-4095-b614-555f790ccf0c/34.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 16",
        "is_primary": false,
        "sort_order": 15
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/7e85188e-eca0-4925-a402-da5f7de85f7f/31.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 17",
        "is_primary": false,
        "sort_order": 16
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/4d8d2f18-9f07-4a53-8475-a0002c9aaa67/30.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 18",
        "is_primary": false,
        "sort_order": 17
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/6b2d1575-34b4-422c-9fe2-f9c719fc7ace/25.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 19",
        "is_primary": false,
        "sort_order": 18
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/59936865-fe40-4ec8-89e1-da6a71001b53/19.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 20",
        "is_primary": false,
        "sort_order": 19
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/cbf6d34d-97d7-449e-b0b2-fba698f95241/29+%282%29.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 21",
        "is_primary": false,
        "sort_order": 20
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/f083082a-c131-4fbe-a18c-9d608d5cb444/16.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 22",
        "is_primary": false,
        "sort_order": 21
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/87bfc648-b9e8-43a1-9c5f-3045bd346566/15.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 23",
        "is_primary": false,
        "sort_order": 22
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/443f875b-9edf-4011-a1b0-16fd99ce7fa3/7.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 24",
        "is_primary": false,
        "sort_order": 23
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/d82c1aba-6fef-4782-97af-97b87f3ca66d/14.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 25",
        "is_primary": false,
        "sort_order": 24
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/04955d37-7ac5-4f1f-b4cd-8eca93eb6a82/8.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 26",
        "is_primary": false,
        "sort_order": 25
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/c2fe8bad-71bf-41a0-89ae-79b8bf562d36/5.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 27",
        "is_primary": false,
        "sort_order": 26
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/ee2e5278-f411-438a-a575-47bafc414e7c/4.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 28",
        "is_primary": false,
        "sort_order": 27
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/d9b5776b-3391-49e9-a3df-578d414a4fb0/3.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 29",
        "is_primary": false,
        "sort_order": 28
      },
      {
        "url": "https://images.squarespace-cdn.com/content/v1/637529f9b832bd4d95ee3679/4a36ad24-87b0-41b6-939f-1965d537b1a3/13.jpg?format=1500w",
        "alt_text": "60 FT Sunseeker Predator Miami Yacht Charter — Photo 30",
        "is_primary": false,
        "sort_order": 29
      }
    ],
    "boat_amenities": [
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "60 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Sunseeker",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "Predator 60",
        "icon": "verified",
        "sort_order": 3
      }
    ]
  },
  {
    "id": "c9100198-1b17-493d-b2df-141d641fc143",
    "tier": "luxury",
    "boatRecord": {
      "id": "c9100198-1b17-493d-b2df-141d641fc143",
      "name": "72 FT Viking Princess",
      "slug": "72ft-viking-princess",
      "description": "<p>Experience South Florida on the water aboard the <strong>72 FT Viking Princess</strong>, a premier luxury flybridge motor yacht available for private yacht rental in <strong>Miami Beach</strong>. Designed for groups of up to <strong>13 guests</strong>, this yacht combines refined British craftsmanship, generous shaded lounging, and smooth stability—making every hour on Biscayne Bay effortless and unforgettable.</p>\n<h3>Yacht Highlights &amp; Charter Experience</h3>\n<ul>\n  <li><strong>Capacity &amp; Vessel:</strong> Up to 13 guests aboard a 72-foot luxury flybridge motor yacht departing directly from Miami Beach.</li>\n  <li><strong>Onboard Comfort:</strong> Bluetooth Premium Audio.</li>\n  <li><strong>Onboard Comfort:</strong> Floating Water Mat.</li>\n  <li><strong>Onboard Comfort:</strong> Cooler, Ice &amp; Bottled Water.</li>\n  <li><strong>Onboard Comfort:</strong> Spacious Sun Pads &amp; Lounge Seating.</li>\n  <li><strong>Onboard Comfort:</strong> Swim Platform &amp; Ladder.</li>\n  <li><strong>Onboard Comfort:</strong> Air-Conditioned Interior Cabin.</li>\n  <li><strong>Onboard Comfort:</strong> Onboard Restroom (Head).</li>\n  <li><strong>Flexible Charter Durations:</strong> Available for 4-hour half-day escapes, 6-hour sandbar adventures, and 8-hour full-day South Florida yacht charters.</li>\n  <li><strong>Occasions We Host:</strong> Bachelorette &amp; bachelor parties, birthday celebrations, romantic sunset cruises, family outings, and corporate yacht charters.</li>\n</ul>\n<h3>Popular Miami Beach Charter Itineraries</h3>\n<p>Cruising departing directly from Miami Beach, your private charter puts you minutes away from Star Island celebrity homes, Monument Island, Nixon Sandbar, Fisher Island, and the vibrant Biscayne Bay skyline. Anchor out to swim on a floating water mat, toast golden hour over the Miami skyline, or customize your route with your captain. Reserve the <strong>72 FT Viking Princess</strong> online with Yacht Rentals of South Florida for transparent pricing and concierge support from dock to departure.</p>",
      "short_description": "Charter the 72 FT Viking Princess in Miami Beach for up to 13 guests. Private luxury flybridge motor yacht ideal for Biscayne Bay cruises, sandbar parties, birthdays & sunset charters.",
      "length_ft": 72,
      "capacity": 13,
      "cabins": 3,
      "year": 2012,
      "manufacturer": "Viking Sport Cruisers",
      "model": "72 Flybridge Motor Yacht",
      "location": "300 Alton Rd, Miami Beach, FL 33139",
      "boat_hourly_rate": 737.5,
      "captain_hourly_rate": 75,
      "minimum_charter_duration": 4,
      "status": "active",
      "is_featured": true,
      "sort_order": 107,
      "photo_link": "https://clientyachtlink.com/l/641fc14337897192",
      "calendar_url": "https://clientyachtlink.com/api/link/1b17493df2df141d/calendar",
      "ical_feed_url": "https://clientyachtlink.com/api/link/1b17493df2df141d/calendar",
      "ical_feed_label": "External Calendar",
      "seo_title": "72 FT Viking Princess Yacht Rental Miami Beach (13 Guests) | YRSF",
      "seo_description": "Book the 72 FT Viking Princess private yacht charter in Miami Beach for up to 13 guests. Explore Biscayne Bay, Star Island & Miami sandbars with YRSF.",
      "seo_keywords": "72 FT Viking Princess charter Miami, 72ft yacht rental Miami Beach, Princess yacht charter South Florida, private boat rental Miami Beach 13 guests, Biscayne Bay sandbar yacht rental, Yacht Rentals of South Florida"
    },
    "boat_prices": [
      {
        "duration_hours": 4,
        "duration_label": "4 Hours",
        "price": 2950,
        "price_mon": 2950,
        "price_tue": 2950,
        "price_wed": 2950,
        "price_thu": 2950,
        "price_fri": 2950,
        "price_sat": 2950,
        "price_sun": 2950,
        "is_popular": true,
        "sort_order": 0
      },
      {
        "duration_hours": 6,
        "duration_label": "6 Hours",
        "price": 3450,
        "price_mon": 3450,
        "price_tue": 3450,
        "price_wed": 3450,
        "price_thu": 3450,
        "price_fri": 3450,
        "price_sat": 3450,
        "price_sun": 3450,
        "is_popular": false,
        "sort_order": 1
      }
    ],
    "boat_images": [
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/6a68a896-641a-44af-8cb5-1db49e9c94fd",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 1",
        "is_primary": true,
        "sort_order": 0
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/ebb9a2cf-61db-4100-b0ae-d28dc7c40633",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 2",
        "is_primary": false,
        "sort_order": 1
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3422180f-0332-4b1a-951a-3f199530751d",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 3",
        "is_primary": false,
        "sort_order": 2
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/b2aa16fd-3d9c-4d42-9c37-27dc5a40cf58",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 4",
        "is_primary": false,
        "sort_order": 3
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/711df867-bca5-4b5f-aa36-3a65177b67bc",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 5",
        "is_primary": false,
        "sort_order": 4
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/5a8621e5-69b7-4608-bfc4-cb5b48b1bf10",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 6",
        "is_primary": false,
        "sort_order": 5
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/fad71b4e-7d6e-442e-ab28-64f30cc7859c",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 7",
        "is_primary": false,
        "sort_order": 6
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/70118f77-e1d6-46cc-a630-61d37467be4d",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 8",
        "is_primary": false,
        "sort_order": 7
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/877b8954-c0ce-4730-b8ee-8b63904a2ef8",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 9",
        "is_primary": false,
        "sort_order": 8
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/3d7d9575-4878-4cd1-aa2e-99bc209e24b6",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 10",
        "is_primary": false,
        "sort_order": 9
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/33264945-5e21-4605-a1cd-afa0244f5d6b",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 11",
        "is_primary": false,
        "sort_order": 10
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/f97772e7-889c-4ff9-be7a-b82c65ef9067",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 12",
        "is_primary": false,
        "sort_order": 11
      },
      {
        "url": "https://clientyachtlink.com/api/storage/objects/uploads/68b96a9e-89e4-4dd3-9f8a-c20e494559cc",
        "alt_text": "72 FT Viking Princess Miami Yacht Charter — Photo 13",
        "is_primary": false,
        "sort_order": 12
      }
    ],
    "boat_amenities": [
      {
        "name": "Bluetooth Premium Audio",
        "icon": "speaker"
      },
      {
        "name": "Floating Water Mat",
        "icon": "pool"
      },
      {
        "name": "Cooler, Ice & Bottled Water",
        "icon": "local_drink"
      },
      {
        "name": "Spacious Sun Pads & Lounge Seating",
        "icon": "wb_sunny"
      },
      {
        "name": "Swim Platform & Ladder",
        "icon": "pool"
      },
      {
        "name": "Air-Conditioned Interior Cabin",
        "icon": "ac_unit"
      },
      {
        "name": "Onboard Restroom (Head)",
        "icon": "wc"
      }
    ],
    "boat_specs": [
      {
        "label": "Length",
        "value": "72 ft",
        "icon": "straighten",
        "sort_order": 0
      },
      {
        "label": "Capacity",
        "value": "Up to 13 Guests",
        "icon": "groups",
        "sort_order": 1
      },
      {
        "label": "Builder",
        "value": "Viking Sport Cruisers",
        "icon": "directions_boat",
        "sort_order": 2
      },
      {
        "label": "Model",
        "value": "72 Flybridge Motor Yacht",
        "icon": "verified",
        "sort_order": 3
      },
      {
        "label": "Year",
        "value": "2012",
        "icon": "calendar_today",
        "sort_order": 4
      },
      {
        "label": "Cabins",
        "value": "3 Cabins",
        "icon": "bed",
        "sort_order": 5
      },
      {
        "label": "Restrooms",
        "value": "2 Heads",
        "icon": "wc",
        "sort_order": 6
      }
    ]
  }
];

async function ensurePartnerCatalogBoatsSeeded(supabase, hasServiceRole = false) {
  if (_seedMemoDone || !hasServiceRole || !supabase) {
    return { seeded: false, insertedCount: 0 };
  }

  try {
    const { data: marker } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', SEED_MARKER_KEY)
      .maybeSingle();

    if (marker && marker.value && marker.value.completed === true) {
      _seedMemoDone = true;
      return { seeded: false, insertedCount: 0 };
    }

    // Fetch all existing boats across all statuses (active, hidden, maintenance)
    const { data: allExisting, error: fetchErr } = await supabase
      .from('boats')
      .select('id, name, slug, length_ft, status, photo_link, ical_feed_url');

    if (fetchErr || !Array.isArray(allExisting)) {
      return { seeded: false, insertedCount: 0, error: fetchErr?.message || 'Failed reading boats' };
    }

    let insertedCount = 0;
    const insertedIdsAndTiers = [];

    for (const entry of PARTNER_BOATS_SEED) {
      const target = entry.boatRecord;
      const duplicate = allExisting.find(b =>
        b.id === target.id ||
        b.slug === target.slug ||
        (target.ical_feed_url && b.ical_feed_url && String(b.ical_feed_url).trim() === String(target.ical_feed_url).trim()) ||
        (target.photo_link && b.photo_link && String(b.photo_link).trim() === String(target.photo_link).trim() && Number(b.length_ft) === Number(target.length_ft))
      );

      if (duplicate) {
        if (duplicate.status !== 'active') {
          const { id: _omitSeedId, slug: _omitSeedSlug, ...updatableFields } = target;
          const { error: updErr } = await supabase
            .from('boats')
            .update({ ...updatableFields, status: 'active' })
            .eq('id', duplicate.id);

          if (!updErr) {
            const boatId = duplicate.id;
            insertedCount++;
            await Promise.all([
              supabase.from('boat_prices').delete().eq('boat_id', boatId),
              supabase.from('boat_images').delete().eq('boat_id', boatId),
              supabase.from('boat_amenities').delete().eq('boat_id', boatId),
              supabase.from('boat_specs').delete().eq('boat_id', boatId)
            ]);
            const priceRows = entry.boat_prices.map(p => ({ boat_id: boatId, ...p }));
            const imgRows = entry.boat_images.map(img => ({ boat_id: boatId, ...img }));
            const amenRows = entry.boat_amenities.map(a => ({ boat_id: boatId, ...a }));
            const specRows = entry.boat_specs.map(s => ({ boat_id: boatId, ...s }));
            await Promise.all([
              priceRows.length ? supabase.from('boat_prices').insert(priceRows) : Promise.resolve(),
              imgRows.length ? supabase.from('boat_images').insert(imgRows) : Promise.resolve(),
              amenRows.length ? supabase.from('boat_amenities').insert(amenRows) : Promise.resolve(),
              specRows.length ? supabase.from('boat_specs').insert(specRows) : Promise.resolve()
            ]);
          }
        }
        insertedIdsAndTiers.push({ id: duplicate.id, tier: entry.tier });
        continue;
      }

      const { data: created, error: insErr } = await supabase
        .from('boats')
        .insert(target)
        .select('id')
        .single();

      if (insErr || !created?.id) {
        console.warn('[partner-seed] Skipping boat insert error for', target.slug, insErr?.message);
        continue;
      }

      const boatId = created.id;
      insertedCount++;
      insertedIdsAndTiers.push({ id: boatId, tier: entry.tier });

      const priceRows = entry.boat_prices.map(p => ({ boat_id: boatId, ...p }));
      const imgRows = entry.boat_images.map(img => ({ boat_id: boatId, ...img }));
      const amenRows = entry.boat_amenities.map(a => ({ boat_id: boatId, ...a }));
      const specRows = entry.boat_specs.map(s => ({ boat_id: boatId, ...s }));

      await Promise.all([
        priceRows.length ? supabase.from('boat_prices').insert(priceRows) : Promise.resolve(),
        imgRows.length ? supabase.from('boat_images').insert(imgRows) : Promise.resolve(),
        amenRows.length ? supabase.from('boat_amenities').insert(amenRows) : Promise.resolve(),
        specRows.length ? supabase.from('boat_specs').insert(specRows) : Promise.resolve()
      ]);
    }

    // Merge initial tiers into site_settings.boat_tier_categories if custom overrides exist
    const { data: tierSetting } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'boat_tier_categories')
      .maybeSingle();

    if (tierSetting && tierSetting.value && typeof tierSetting.value === 'object') {
      const nextMap = (tierSetting.value.value && typeof tierSetting.value.value === 'object')
        ? { ...tierSetting.value.value }
        : { ...tierSetting.value };
      let changed = false;
      for (const { id, tier } of insertedIdsAndTiers) {
        if (!nextMap[id]) {
          nextMap[id] = tier;
          changed = true;
        }
      }
      if (changed) {
        await supabase.from('site_settings').upsert({
          key: 'boat_tier_categories',
          value: { value: nextMap },
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
      }
    }

    await supabase.from('site_settings').upsert({
      key: SEED_MARKER_KEY,
      value: {
        completed: true,
        inserted_count: insertedCount,
        total_checked: PARTNER_BOATS_SEED.length,
        synced_at: new Date().toISOString()
      },
      updated_at: new Date().toISOString()
    }, { onConflict: 'key' });

    _seedMemoDone = true;
    return { seeded: insertedCount > 0, insertedCount };
  } catch (err) {
    console.warn('[partner-seed] Unexpected error:', err?.message || err);
    return { seeded: false, insertedCount: 0 };
  }
}

module.exports = {
  SEED_MARKER_KEY,
  ensurePartnerCatalogBoatsSeeded
};
