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
  node["natural"="tree"](${b});
  way["natural"~"tree_row|wood"](${b});
  way["amenity"~"parking|fountain|shelter"](${b});
  way["landuse"~"grass|flowerbed|recreation_ground"](${b});
  way["barrier"~"fence|wall|hedge|guard_rail"](${b});
  way["man_made"="bridge"](${b});
  node["highway"~"street_lamp|bus_stop|crossing|traffic_signals"](${b});
  node["amenity"~"bench|fountain|bicycle_parking|shelter"](${b});
  node["man_made"="flagpole"](${b});
  node["leisure"="picnic_table"](${b});
);
out geom tags;`;
}
