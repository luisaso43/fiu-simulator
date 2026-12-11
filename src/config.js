// Map area for FIU's Modesto A. Maidique Campus (MMC).
// Change BBOX to grow or shrink the area that gets loaded.

export const CENTER = { lat: 25.7565, lon: -80.3755 };

export const BBOX = {
  south: 25.748,
  west: -80.385,
  north: 25.764,
  east: -80.366,
};

// Public Overpass API servers (free OpenStreetMap data). Tried in order; the rest are backups.
export const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export function buildQuery() {
  const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
  return `[out:json][timeout:60];
(
  way["building"](${b});
  way["highway"](${b});
  way["natural"="water"](${b});
  way["leisure"~"pitch|stadium|park|track"](${b});
  node["name"]["amenity"~"cafe|restaurant|fast_food|food_court|ice_cream"](${b});
  node["name"]["shop"](${b});
  node["name"]["tourism"~"artwork|gallery"](${b});
);
out geom tags;`;
}
