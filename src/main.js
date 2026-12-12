import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CENTER, OVERPASS_URLS, buildQuery } from './config.js';
import { createPlayer, CHARACTERS } from './player.js';
import { createMinimap } from './minimap.js';
import { createMissions } from './missions.js';
import { centroid, distanceToPolygon, closestPointOnPolygon, pointInPolygon } from './geo.js';
import { createCollider } from './collision.js';
import { createRouter, lengthOf } from './route.js';
import { createBuildingKit, styleFor } from './buildings.js';
import { buildSports } from './sports.js';
import { createFenceKit } from './fences.js';
import { buildDetails } from './details.js';
import { VEHICLES, createVehicle } from './vehicles.js';
import { createSky } from './sky.js';
import './style.css';

const statusEl = document.getElementById('status');
const setStatus = (msg) => (statusEl.textContent = msg);

// ---------- Lat/lon -> meters (x = east, z = south) ----------
const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LON = 111320 * Math.cos((CENTER.lat * Math.PI) / 180);
function project(lat, lon) {
  return {
    x: (lon - CENTER.lon) * M_PER_DEG_LON,
    z: -(lat - CENTER.lat) * M_PER_DEG_LAT,
  };
}

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(window.innerWidth, window.innerHeight);
labelRenderer.domElement.style.position = 'fixed';
labelRenderer.domElement.style.top = '0';
labelRenderer.domElement.style.pointerEvents = 'none';
document.body.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#a9d6f2');
scene.fog = new THREE.Fog('#a9d6f2', 900, 2600); // same color as the sky at the horizon

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 6000);
camera.position.set(250, 420, 650);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2.05;
controls.minDistance = 3;
controls.enablePan = false; // the camera stays centered on the player
controls.maxDistance = 2500;

// Lights: soft sky light + Miami sun
scene.add(new THREE.HemisphereLight('#ffffff', '#5d7d4a', 1.4));
const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
sun.position.set(-400, 700, 300);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 10, far: 2500 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// Sky: gradient, the sun where the light comes from, clouds and birds (see sky.js)
const sky = createSky(scene, sun.position);

// Ground
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(6000, 6000),
  new THREE.MeshLambertMaterial({ color: '#7fae5a' })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---------- Load map data ----------
async function loadMapData() {
  // 1) Saved file from `npm run fetch-map` (fast)
  try {
    const res = await fetch('/fiu-map.json');
    if (res.ok) {
      const data = JSON.parse(await res.text());
      if (data.elements) return data;
    }
  } catch {
    /* no saved file yet: fall through to live download */
  }

  // 2) Live download from OpenStreetMap
  for (const url of OVERPASS_URLS) {
    try {
      setStatus('Downloading campus from OpenStreetMap… (first load can take ~20s)');
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: buildQuery() }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.elements)) return data;
      }
    } catch {
      /* try next server */
    }
  }
  throw new Error('Could not load map data. Run "npm run fetch-map" in the terminal, then refresh.');
}

// ---------- Helpers ----------
function wayPoints(el) {
  const pts = el.geometry.map((g) => project(g.lat, g.lon));
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (pts.length > 1 && first.x === last.x && first.z === last.z) pts.pop();
  return pts;
}

// Shape in XY; after rotateX(-90deg), shape (x, y) lands on world (x, -y)
function toShape(pts) {
  return new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
}

function buildingHeight(tags) {
  const h = parseFloat(tags.height);
  if (!Number.isNaN(h) && h > 0) return h;
  const levels = parseFloat(tags['building:levels']);
  if (!Number.isNaN(levels) && levels > 0) return levels * 3.6;
  switch (tags.building) {
    case 'parking':
    case 'garage':
      return 16;
    case 'house':
    case 'shed':
      return 5;
    default:
      return 12;
  }
}

const ROAD_WIDTHS = {
  motorway: 16, trunk: 16, primary: 14, secondary: 12, tertiary: 10,
  residential: 7, unclassified: 7, service: 6, footway: 3, path: 3,
  pedestrian: 5, cycleway: 3, steps: 3,
};
const FOOT_TYPES = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps']);
const NOT_WALKABLE = new Set(['motorway', 'motorway_link', 'construction', 'corridor', 'proposed']);
const ROOF_ONLY = new Set(['roof', 'canopy', 'carport']); // covered walkways: you can walk under these

// Flat strip along a line (roads, sidewalks)
function ribbon(pts, width, y) {
  const pos = [];
  const half = width / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;
    const a1 = [a.x + nx, y, a.z + nz];
    const a2 = [a.x - nx, y, a.z - nz];
    const b1 = [b.x + nx, y, b.z + nz];
    const b2 = [b.x - nx, y, b.z - nz];
    pos.push(...a1, ...b1, ...a2, ...a2, ...b1, ...b2);
  }
  return pos;
}

function flatGeometry(positions) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- Building looks (see buildings.js) ----------
const buildingKit = createBuildingKit(renderer.capabilities.getMaxAnisotropy());

// ---------- Build the campus ----------
const namedBuildings = []; // { name, pts, center, height, label }: labels, missions, top bar
const solidBuildings = []; // { pts, height, name }: buildings you can't walk through
const places = []; // shops and spots: { name, x, z, building }
const walkLines = []; // paths and roads, for the GPS
const mapFeatures = { buildings: [], roads: [], paths: [], water: [], fields: [], parking: [] }; // for the minimap
const spots = {}; // special places the landmarks report back (e.g. where to start)
const FENCE_KINDS = { fence: 'chain', wall: 'wall', hedge: 'hedge', guard_rail: 'guard_rail' };

function buildCampus(data) {
  const waterGeoms = [];
  const sportsAreas = [];
  const roadPos = [];
  const footPos = [];
  let buildingCount = 0;
  const fences = createFenceKit();
  const detail = {
    trees: [], treeRows: [], lamps: [], benches: [], busStops: [], shelters: [], fountains: [], fountainAreas: [],
    flagpoles: [], crossings: [], signals: [], picnic: [], bikeRacks: [], parking: [], grass: [], flowerbeds: [], bridges: [],
  };

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.geometry || !el.tags) continue;
    const tags = el.tags;
    const pts = wayPoints(el);
    const g0 = el.geometry[0];
    const g1 = el.geometry[el.geometry.length - 1];
    const closed = el.geometry.length > 2 && g0.lat === g1.lat && g0.lon === g1.lon;

    try {
      if (tags.building && pts.length >= 3) {
        const style = styleFor(tags, el.id);
        const height = buildingKit.heightFor(style, tags, buildingHeight(tags));
        buildingCount++;
        mapFeatures.buildings.push(pts);

        if (ROOF_ONLY.has(tags.building) || tags.amenity === 'shelter') {
          if (tags.amenity === 'shelter') detail.shelters.push(centroid(pts));
          buildingKit.addCanopyRoof(pts); // a roof on posts: you can walk under it
          continue;
        }

        solidBuildings.push({ pts, height, name: tags.name ?? null });
        for (const extra of buildingKit.addBuilding(el.id, style, pts, height, tags.name ?? null)) {
          solidBuildings.push({ pts: extra, height, name: null }); // e.g. a glass atrium
        }

        if (tags.name) {
          const center = centroid(pts);
          const div = document.createElement('div');
          div.className = 'label';
          div.textContent = tags.name;
          const label = new CSS2DObject(div);
          // Kept low so it's on screen when you walk past, even for tall buildings
          label.position.set(center.x, Math.min(height, 12) + 3, center.z);
          scene.add(label);
          namedBuildings.push({ name: tags.name, kind: tags.building, pts, center, height, label });
        }
      } else if (tags.highway && pts.length >= 2) {
        const w = ROAD_WIDTHS[tags.highway] ?? 5;
        if (FOOT_TYPES.has(tags.highway)) {
          footPos.push(...ribbon(pts, w, 0.12));
          mapFeatures.paths.push({ pts, width: w });
        } else if (!['corridor', 'proposed'].includes(tags.highway)) {
          roadPos.push(...ribbon(pts, w, 0.08));
          mapFeatures.roads.push({ pts, width: w, tags });
        }
        if (!NOT_WALKABLE.has(tags.highway) && !tags.indoor && !tags.tunnel) walkLines.push(pts);
      } else if (tags.natural === 'water' && pts.length >= 3) {
        mapFeatures.water.push(pts);
        const g = new THREE.ShapeGeometry(toShape(pts));
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0.05, 0);
        waterGeoms.push(g);
      } else if (tags.leisure && pts.length >= 3) {
        mapFeatures.fields.push(pts);
        sportsAreas.push({ tags, pts }); // fields, courts, stadiums, parks (see sports.js)
      } else if (tags.natural === 'wood' && pts.length >= 3) {
        sportsAreas.push({ tags, pts }); // woods get trees (see sports.js)
      } else if (tags.barrier && FENCE_KINDS[tags.barrier] && pts.length >= 2) {
        const kind = tags.barrier === 'fence' && tags.fence_type === 'railing' ? 'railing' : FENCE_KINDS[tags.barrier];
        fences.add(pts, { closed, kind, solid: kind !== 'guard_rail' });
      } else if (tags.amenity === 'parking' && pts.length >= 3) {
        detail.parking.push({ pts, tags, id: el.id });
        mapFeatures.parking.push(pts);
      } else if (tags.amenity === 'fountain' && pts.length >= 3) {
        detail.fountainAreas.push(pts);
      } else if (tags.landuse === 'flowerbed' && pts.length >= 3) {
        detail.flowerbeds.push(pts);
      } else if ((tags.landuse === 'grass' || tags.landuse === 'recreation_ground') && pts.length >= 3) {
        detail.grass.push(pts);
      } else if (tags.natural === 'tree_row' && pts.length >= 2) {
        detail.treeRows.push(pts);
      } else if (tags.man_made === 'bridge' && pts.length >= 3) {
        detail.bridges.push(pts);
      }
    } catch {
      /* skip shapes OpenStreetMap drew oddly */
    }
  }

  const addMerged = (geoms, material, { shadow = false } = {}) => {
    if (!geoms.length) return;
    const merged = mergeGeometries(geoms);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  };
  const plain = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });

  // Landmarks are built last (they need to know where the lakes are)
  for (const extra of buildingKit.finish(scene, { water: mapFeatures.water, paths: walkLines, spots })) {
    solidBuildings.push({ pts: extra, height: 10, name: null });
  }
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  for (const extra of buildSports(sportsAreas, scene, { maxAnisotropy, fences })) {
    solidBuildings.push({ pts: extra, height: 10, name: null }); // grandstands
  }

  // Street-level detail from the map's points: trees, lamps, benches, bus stops...
  for (const el of data.elements) {
    if (el.type !== 'node' || !el.tags) continue;
    const t = el.tags;
    const p = { ...project(el.lat, el.lon), id: el.id, tags: t };
    if (t.natural === 'tree') detail.trees.push(p);
    else if (t.highway === 'street_lamp') detail.lamps.push(p);
    else if (t.highway === 'bus_stop') detail.busStops.push(p);
    else if (t.highway === 'crossing') detail.crossings.push(p);
    else if (t.highway === 'traffic_signals') detail.signals.push(p);
    else if (t.amenity === 'bench') detail.benches.push(p);
    else if (t.amenity === 'fountain') detail.fountains.push(p);
    else if (t.amenity === 'bicycle_parking') detail.bikeRacks.push(p);
    else if (t.amenity === 'shelter') detail.shelters.push(p);
    else if (t.man_made === 'flagpole') detail.flagpoles.push(p);
    else if (t.leisure === 'picnic_table') detail.picnic.push(p);
  }
  const buildingsSoFar = createCollider(solidBuildings.map((b) => b.pts));
  const detailSolids = buildDetails(detail, scene, {
    roads: mapFeatures.roads,
    paths: mapFeatures.paths,
    isInside: buildingsSoFar.isInside,
    water: mapFeatures.water,
    pitches: sportsAreas.filter((a) => a.tags.leisure === 'pitch').map((a) => a.pts),
    fences,
    extraTrees: spots.trees,
    extraLamps: spots.lamps,
    maxAnisotropy,
  });
  for (const extra of detailSolids) solidBuildings.push({ pts: extra, height: 2, name: null });
  for (const extra of fences.finish(scene, { walkLines, maxAnisotropy })) solidBuildings.push({ pts: extra, height: 2, name: null });
  addMerged(waterGeoms, plain('#3f8fd2'));
  if (roadPos.length) addMerged([flatGeometry(roadPos)], plain('#43464d'));
  if (footPos.length) addMerged([flatGeometry(footPos)], plain('#ddd5c4'));

  // Shops and spots (points on the map), and which building each one is inside
  for (const el of data.elements) {
    if (el.type !== 'node' || !el.tags?.name) continue;
    const p = project(el.lat, el.lon);
    const building = solidBuildings.find((b) => pointInPolygon(p.x, p.z, b.pts)) ?? null;
    places.push({ name: el.tags.name, x: p.x, z: p.z, building });
  }

  return buildingCount;
}

// ---------- Player ----------
const savedCharacter = (() => {
  try {
    return localStorage.getItem('fiu-character');
  } catch {
    return null;
  }
})();
let player = createPlayer(savedCharacter ?? 'pitbull');
scene.add(player.object);

const WALK_SPEED = 5; // meters per second
const RUN_SPEED = 12;
const PLAYER_RADIUS = 0.4; // how close he can get to a wall
const EYE_HEIGHT = 1.6; // the camera orbits around this point on the player

let collider = null; // set up once the map has loaded
let router = null;

// ---------- Title menu and game state ----------
// mode: 'menu' (menu open, camera circles), 'flying' (camera swoops to the player),
//       'playing', or 'after' (a mission just ended: choose what's next)
// game: 'free' (walk around) or 'mission'; null before the first start
let mode = 'menu';
let game = null;
controls.enabled = false;

const $ = (id) => document.getElementById(id);
const menuEl = $('menu');
const afterEl = $('after');
const locationEl = $('location');
const staminaEl = $('stamina');
const staminaFill = $('stamina-fill');
const playBtn = $('btn-play');
const missionBtn = $('btn-class');
const gameUi = [$('hud'), $('topbar'), $('radar'), $('hotbar')]; // shown only while playing

let missions = null;
let minimap = null;

// Where the camera sits relative to the player while playing (kept when you pause)
const playOffset = new THREE.Vector3(3, 4, 9);
const fly = { t: 0, fromPos: new THREE.Vector3(), fromTarget: new THREE.Vector3() };
const FLY_SECONDS = 2;

function showGameUi(show) {
  for (const el of gameUi) el.classList.toggle('hidden', !show);
}

function openMenu() {
  mode = 'menu';
  keys.clear();
  controls.enabled = false;
  playOffset.copy(camera.position).sub(controls.target);
  menuEl.classList.remove('hidden');
  showGameUi(false);
  $('btn-resume').hidden = !game;
  showView('main');
  showTourStop(tour.i);
}

function startGame(type) {
  if (mode !== 'menu') return;
  if (type === 'free') endMission();
  if (type === 'mission' && !missions.target && !beginMission()) type = 'free';
  game = type;
  mode = 'flying';
  fly.t = 0;
  fly.fromPos.copy(camera.position);
  fly.fromTarget.copy(controls.target);
  menuEl.classList.add('hidden');
  document.activeElement?.blur(); // so Enter/Space don't press a hidden menu button
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const flyTarget = new THREE.Vector3();
const flyCamera = new THREE.Vector3();
function updateFly(dt) {
  fly.t = Math.min(1, fly.t + dt / FLY_SECONDS);
  const k = easeInOut(fly.t);
  flyTarget.copy(player.object.position).setY(EYE_HEIGHT);
  flyCamera.copy(flyTarget).add(playOffset);
  controls.target.lerpVectors(fly.fromTarget, flyTarget, k);
  camera.position.lerpVectors(fly.fromPos, flyCamera, k);
  if (fly.t === 1) {
    mode = 'playing';
    controls.enabled = true;
    showGameUi(true);
  }
}

// ---------- Menu screens ----------
let menuView = 'main';

function showView(name) {
  menuView = name;
  for (const v of menuEl.querySelectorAll('.view')) v.hidden = v.dataset.view !== name;
  $('pager').querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('on', i === (name === 'main' ? 0 : 1)));
  if (name === 'customize') showPreview();
  const first = menuEl.querySelector(`.view[data-view="${name}"] :is(.item, .char):not(:disabled):not([hidden])`);
  (name === 'customize' ? menuEl.querySelector('.char.selected') : first)?.focus();
}

// Up/down arrows move between the options on the current screen
function moveMenuFocus(step) {
  const view = menuEl.querySelector(`.view[data-view="${menuView}"]`);
  const items = [...view.querySelectorAll('.item, .char')].filter((b) => !b.disabled && !b.hidden);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  items[(i + step + items.length) % items.length].focus();
}

// ---------- Characters ----------
const charList = $('char-list');
for (const c of CHARACTERS) {
  const b = document.createElement('button');
  b.className = 'char';
  b.dataset.id = c.id;
  b.innerHTML = `<strong></strong><span></span>`;
  b.querySelector('strong').textContent = c.name;
  b.querySelector('span').textContent = c.blurb;
  b.addEventListener('click', () => setCharacter(c.id));
  charList.append(b);
}

function setCharacter(id) {
  const next = createPlayer(id);
  if (player.vehicle) next.mount(createVehicle(player.vehicle.id));
  next.object.position.copy(player.object.position);
  next.object.rotation.copy(player.object.rotation);
  scene.remove(player.object);
  scene.add(next.object);
  player = next;
  try {
    localStorage.setItem('fiu-character', id);
  } catch {
    /* private mode: the choice just won't be remembered */
  }
  showCharacterChoice();
  showRide();
  if (menuView === 'customize') showPreview();
}

function showCharacterChoice() {
  const c = CHARACTERS.find((c) => c.id === player.id);
  $('current-char').textContent = c.name;
  for (const b of charList.children) b.classList.toggle('selected', b.dataset.id === player.id);
}
showCharacterChoice();

// A small turntable view of the chosen character, with its own renderer
let preview = null;
function showPreview() {
  if (!preview) {
    const canvas = $('preview');
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(canvas.clientWidth, canvas.clientHeight, false);
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight('#ffffff', '#3a4660', 2.2));
    const key = new THREE.DirectionalLight('#fff4dd', 2.2);
    key.position.set(2, 3, 4);
    s.add(key);
    const cam = new THREE.PerspectiveCamera(30, canvas.clientWidth / canvas.clientHeight, 0.1, 50);
    cam.position.set(0, 1.25, 5.4);
    cam.lookAt(0, 1.05, 0);
    preview = { r, s, cam, model: null };
  }
  if (preview.model) preview.s.remove(preview.model.object);
  preview.model = createPlayer(player.id);
  preview.model.object.rotation.y = 0.5;
  preview.s.add(preview.model.object);
}

function updatePreview(dt) {
  if (!preview?.model) return;
  preview.model.object.rotation.y += dt * 0.9;
  preview.model.animate(dt, 3); // walk in place
  preview.r.render(preview.s, preview.cam);
}

// ---------- Menu background: a camera tour of campus buildings ----------
// Short descriptions for the tour card. Kept to what each building is used for.
const TOUR = [
  ['Steven and Dorothea Green Library', "FIU's main library: study floors, computer labs, and a Starbucks inside."],
  ['Ernest R. Graham Center', 'The student union, known as GC: food court, Barnes & Noble, PantherTech and places to hang out between classes.'],
  ['Wellness and Recreation Center', 'The campus gym and rec center. Tropical Smoothie Cafe is inside for after your workout.'],
  ['Ocean Bank Convocation Center', "FIU's arena, home to Panthers basketball and volleyball games."],
  ['Charles E. Perry Building / Primera Casa (PC)', "Known as PC, one of the university's original buildings."],
  ['Patricia & Phillip Frost Art Museum', "FIU's art museum, open to students and the public."],
  ['Herbert and Nicole Wertheim Performing Arts Center', 'Concert halls and theaters for music, theatre and dance.'],
  ['College of Business Complex', 'Classrooms and offices for FIU Business.'],
  ['Paul L. Cejas School of Architecture', 'Home of the architecture school and its design studios.'],
  ['Steven J. Green School of International and Public Affairs', 'Home of SIPA, the school of international and public affairs.'],
  ['Computing, Arts, Sciences and Education', 'Known as CASE: classrooms and labs.'],
  ['Panther Parking Garage', 'A campus parking garage. Good luck finding a spot at 10 a.m.'],
];
const TOUR_STOP_SECONDS = 11;
let tourStops = [];
const tour = { i: 0, t: 0, angle: 0.6 };
const tourTarget = new THREE.Vector3();
const tourCamera = new THREE.Vector3();

function setupTour() {
  tourStops = TOUR.map(([name, desc]) => {
    const b = namedBuildings.find((b) => b.name === name);
    if (!b) return null;
    const xs = b.pts.map((p) => p.x);
    const zs = b.pts.map((p) => p.z);
    const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const radius = Math.min(230, Math.max(75, size * 0.9 + 35));
    return { ...b, desc, radius, camHeight: b.height + radius * 0.5 };
  }).filter(Boolean);
  const progress = $('tour-progress');
  progress.innerHTML = '<i></i>'.repeat(30);
  showTourStop(0);
}

const pad2 = (n) => String(n).padStart(2, '0');
function toLatLon(x, z) {
  const lat = CENTER.lat - z / M_PER_DEG_LAT;
  const lon = CENTER.lon + x / M_PER_DEG_LON;
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
}

function showTourStop(i) {
  const s = tourStops[i];
  if (!s) return;
  $('tour-count').textContent = `Tour ${pad2(i + 1)}/${pad2(tourStops.length)}`;
  $('tour-name').textContent = s.name;
  $('tour-coords').textContent = toLatLon(s.center.x, s.center.z);
  $('tour-desc').textContent = s.desc;
  const card = $('tour-card');
  card.classList.remove('swap');
  void card.offsetWidth; // restart the fade-in
  card.classList.add('swap');
}

const miamiTime = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/New_York', timeZoneName: 'short',
});
const miamiDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'America/New_York' });

function updateTour(dt) {
  if (!tourStops.length) return;
  tour.t += dt;
  if (tour.t > TOUR_STOP_SECONDS) {
    tour.t = 0;
    tour.i = (tour.i + 1) % tourStops.length;
    showTourStop(tour.i);
  }
  const s = tourStops[tour.i];
  tour.angle += dt * 0.09;
  tourTarget.set(s.center.x, s.height * 0.4, s.center.z);
  tourCamera.set(s.center.x + Math.cos(tour.angle) * s.radius, s.camHeight, s.center.z + Math.sin(tour.angle) * s.radius);
  const k = 1 - Math.exp(-dt * 1.1); // glide smoothly from stop to stop
  controls.target.lerp(tourTarget, k);
  camera.position.lerp(tourCamera, k);

  const now = new Date();
  $('tour-time').textContent = miamiTime.format(now).replace(/^24/, '00');
  $('tour-date').textContent = miamiDate.format(now).toUpperCase();
  $('tour-alt').textContent = `ALT ${Math.round(camera.position.y)} m`;
  const filled = Math.floor((tour.t / TOUR_STOP_SECONDS) * 30);
  [...$('tour-progress').children].forEach((dot, i) => dot.classList.toggle('on', i <= filled));
}

// ---------- Missions and GPS ----------
const gps = { goal: -1, route: null, length: 0, refresh: 0 };

// The walkable point the GPS heads for: near the spot, or the closest one to the building
function goalNodeFor(t) {
  return router.nearest(0, 0, (n) =>
    t.pts
      ? distanceToPolygon(n.x, n.z, t.pts) + 0.3 * Math.hypot(n.x - t.center.x, n.z - t.center.z)
      : Math.hypot(n.x - t.center.x, n.z - t.center.z)
  );
}

// Walking route from pos to target t, as points (always starts at pos, ends at the destination)
function planRoute(pos, t, goal = goalNodeFor(t)) {
  const path = router.path(router.nearest(pos.x, pos.z), goal) ?? [];
  const end = t.pts && !t.inside ? closestPointOnPolygon(path.at(-1)?.x ?? pos.x, path.at(-1)?.z ?? pos.z, t.pts) : t.center;
  return [{ x: pos.x, z: pos.z }, ...path, { x: end.x, z: end.z }];
}

function updateGps(dt) {
  const t = missions.target;
  if (!t) {
    gps.route = null;
    return;
  }
  gps.refresh -= dt;
  if (gps.refresh <= 0 || !gps.route) {
    gps.refresh = 0.5;
    gps.route = planRoute(player.object.position, t, gps.goal);
    gps.length = lengthOf(gps.route);
  } else {
    gps.route[0] = { x: player.object.position.x, z: player.object.position.z }; // keep the line attached to him
  }
}

function beginMission() {
  const pos = player.object.position;
  const ok = missions.start(pos, (t) => lengthOf(planRoute(pos, t)));
  if (!ok) return false;
  gps.goal = goalNodeFor(missions.target);
  gps.route = null;
  game = 'mission';
  return true;
}

function endMission() {
  missions.stop();
  gps.route = null;
}

let afterDelay = 0;
function missionOver() {
  mode = 'after';
  keys.clear();
  gps.route = null;
  afterDelay = 1.4; // let the MISSION PASSED banner show first
  const { passed, failed } = missions.score;
  $('after-score').textContent = `Missions passed: ${passed} · Failed: ${failed}`;
}

function anotherMission() {
  afterEl.classList.add('hidden');
  mode = 'playing';
  if (!beginMission()) game = 'free';
}

function justWalk() {
  afterEl.classList.add('hidden');
  mode = 'playing';
  game = 'free';
}

playBtn.addEventListener('click', () => startGame('free'));
missionBtn.addEventListener('click', () => startGame('mission'));
$('btn-resume').addEventListener('click', () => startGame(game));
for (const b of menuEl.querySelectorAll('[data-go]')) b.addEventListener('click', () => showView(b.dataset.go));
$('btn-again').addEventListener('click', anotherMission);
$('btn-roam').addEventListener('click', justWalk);

// ---------- Keyboard ----------
// In the menu, Enter presses the highlighted button (the browser does that for us).
const keys = new Set();
addEventListener('keydown', (e) => {
  const afterShown = mode === 'after' && afterDelay <= 0;
  if (afterShown && e.key === 'Enter') anotherMission();
  else if (afterShown && e.key === 'Escape') justWalk();
  else if (e.key === 'Escape') {
    if (mode === 'playing') openMenu();
    else if (mode === 'menu' && menuView !== 'main') showView('main'); // back out of a sub-menu
    else if (mode === 'menu' && game) startGame(game); // Esc again to resume
  } else if (mode === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    moveMenuFocus(e.key === 'ArrowDown' ? 1 : -1);
  } else if (mode === 'playing') {
    const ride = VEHICLES.find((v) => v.key === e.key);
    if (ride && !e.repeat) toggleRide(ride.id);
    else keys.add(e.key.toLowerCase());
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear()); // don't keep walking after switching windows

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const move = new THREE.Vector3();
const before = new THREE.Vector3();

// Turn toward an angle the short way round
function turnToward(current, target, amount) {
  let diff = target - current;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return current + diff * Math.min(1, amount);
}

// Stamina: running drains it, walking or standing refills it.
// Run it all the way down and you're winded until it's partly back.
const RUN_SECONDS = 8; // full bar to empty while running
const RECOVER_SECONDS = 5; // empty to full while not running
let stamina = 1;
let winded = false;

const velocity = new THREE.Vector3();
const step = new THREE.Vector3();

function movePlayer(dt) {
  // WASD is relative to where the camera is looking
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  right.crossVectors(forward, camera.up).normalize();

  move.set(0, 0, 0);
  if (keys.has('w') || keys.has('arrowup')) move.add(forward);
  if (keys.has('s') || keys.has('arrowdown')) move.sub(forward);
  if (keys.has('d') || keys.has('arrowright')) move.add(right);
  if (keys.has('a') || keys.has('arrowleft')) move.sub(right);

  const ride = player.vehicle;
  const moving = move.lengthSq() > 0;
  const canSprint = !ride || ride.sprint > ride.speed; // the e-scooter has one speed
  const running = moving && keys.has('shift') && !winded && canSprint;
  if (running) {
    stamina -= dt / RUN_SECONDS;
    if (stamina <= 0) {
      stamina = 0;
      winded = true;
    }
  } else {
    stamina = Math.min(1, stamina + dt / RECOVER_SECONDS);
    if (winded && stamina >= 0.35) winded = false;
  }
  staminaFill.style.width = `${stamina * 100}%`;
  staminaEl.classList.toggle('winded', winded);

  // Target velocity; on foot you change speed at once, rides speed up and slow down
  const top = ride ? (running ? ride.sprint : ride.speed) : running ? RUN_SPEED : WALK_SPEED;
  if (moving) move.normalize().multiplyScalar(top);
  if (ride) velocity.lerp(move, 1 - Math.exp(-ride.accel * dt));
  else velocity.copy(move);
  if (velocity.lengthSq() < 0.01 && !moving) velocity.set(0, 0, 0);

  let speed = 0;
  if (velocity.lengthSq() > 0) {
    const radius = ride ? ride.radius : PLAYER_RADIUS;
    const p = player.object.position;
    before.copy(p);
    // Move in small steps so nothing fast can pass through a thin fence
    step.copy(velocity).multiplyScalar(dt);
    const n = Math.max(1, Math.ceil(step.length() / 0.25));
    step.divideScalar(n);
    for (let i = 0; i < n; i++) {
      p.add(step);
      collider.resolve(p, radius); // slide along walls instead of going through them
    }
    // The camera moves along with him, so it keeps the same angle and distance
    move.subVectors(p, before);
    camera.position.add(move);
    controls.target.add(move);
    speed = move.length() / dt;
    if (ride) velocity.copy(move).divideScalar(dt); // bumping into something slows you down
    const facing = Math.atan2(move.x, move.z);
    if (move.lengthSq() > 1e-6) player.object.rotation.y = turnToward(player.object.rotation.y, facing, dt * (ride ? ride.turn : 12));
  }
  player.animate(dt, speed);
}

// ---------- Rides (1, 2, 3) and the bar that shows them ----------
const hotbar = $('hotbar');
for (const v of VEHICLES) {
  const b = document.createElement('button');
  b.className = 'slot';
  b.dataset.id = v.id;
  b.title = v.blurb;
  b.innerHTML = '<kbd></kbd><span class="icon"></span><span class="name"></span><span class="speed"></span>';
  b.querySelector('kbd').textContent = v.key;
  b.querySelector('.icon').textContent = v.icon;
  b.querySelector('.name').textContent = v.name;
  b.querySelector('.speed').textContent = `${Math.round(v.sprint * 2.237)} mph`;
  b.addEventListener('click', () => {
    toggleRide(v.id);
    b.blur();
  });
  hotbar.append(b);
}
const walkSlot = document.createElement('div');
walkSlot.className = 'slot-hint';
hotbar.append(walkSlot);

function showRide() {
  const id = player.vehicle?.id ?? null;
  for (const b of hotbar.querySelectorAll('.slot')) b.classList.toggle('active', b.dataset.id === id);
  walkSlot.textContent = id ? `Press ${player.vehicle.key} again to hop off` : 'On foot';
}

function toggleRide(id) {
  if (mode !== 'playing') return;
  const next = player.vehicle?.id === id ? null : createVehicle(id);
  player.mount(next);
  velocity.set(0, 0, 0);
  if (next) collider.resolve(player.object.position, next.radius); // room for it
  showRide();
}
showRide();

// ---------- Building names and the location at the top ----------
const LABEL_RANGE = 35; // a building's name shows when you're this close (meters)
const LOCATION_RANGE = 25; // the top bar names a building when you're this close

// The mission destination always has its own gold name tag
const targetTag = document.createElement('div');
targetTag.className = 'label target';
const targetLabel = new CSS2DObject(targetTag);
scene.add(targetLabel);

function updateLabels() {
  const p = player.object.position;
  const target = missions?.target;
  let here = null;
  let hereDist = LOCATION_RANGE;
  for (const b of namedBuildings) {
    const d = distanceToPolygon(p.x, p.z, b.pts);
    const covered = target?.name === b.name; // the gold tag shows this one instead
    b.label.element.classList.toggle('show', mode === 'playing' && d < LABEL_RANGE && !covered);
    if (d < hereDist) {
      hereDist = d;
      here = b;
    }
  }
  const text = here ? here.name : 'FIU Campus';
  if (locationEl.textContent !== text) locationEl.textContent = text;

  targetTag.classList.toggle('show', Boolean(target) && mode === 'playing');
  if (target) {
    if (targetTag.textContent !== target.name) targetTag.textContent = target.name;
    targetLabel.position.set(target.center.x, Math.min(target.height, 12) + 6, target.center.z);
  }
}

// ---------- Mission marker: a gold beam over the destination ----------
const beam = new THREE.Mesh(
  new THREE.CylinderGeometry(4, 4, 1, 32, 1, true),
  new THREE.MeshBasicMaterial({
    color: '#f5c542',
    transparent: true,
    opacity: 0.3,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false, // visible from across campus
  })
);
beam.visible = false;
scene.add(beam);

function updateBeam(time) {
  const t = missions?.target;
  beam.visible = Boolean(t);
  if (!t) return;
  const h = t.height + 80;
  beam.scale.y = h;
  beam.position.set(t.center.x, h / 2, t.center.z);
  beam.material.opacity = 0.25 + 0.1 * Math.sin(time * 3);
}

// ---------- Loop ----------
const timer = new THREE.Timer();
const cameraDir = new THREE.Vector3();
function animate() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  if (mode === 'playing') {
    movePlayer(dt);
    updateGps(dt);
    if (missions.update(dt, player.object.position, gps.length)) missionOver();
  } else {
    player.animate(dt, 0);
  }
  if (mode === 'after' && afterDelay > 0) {
    afterDelay -= dt;
    if (afterDelay <= 0) afterEl.classList.remove('hidden');
  }
  if (mode === 'menu') updateTour(dt);
  if (mode === 'menu' && menuView === 'customize') updatePreview(dt);
  if (mode === 'flying') updateFly(dt);
  controls.update();

  sky.update(dt, camera, mode === 'menu' ? controls.target : player.object.position);
  updateLabels();
  updateBeam(timer.getElapsed());
  if (mode !== 'menu') {
    camera.getWorldDirection(cameraDir);
    minimap.draw(player.object.position, player.object.rotation.y, cameraDir, missions.target?.center ?? null, gps.route);
  }

  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- Start ----------
try {
  const data = await loadMapData();
  setStatus('Building the campus…');
  const count = buildCampus(data);
  collider = createCollider(solidBuildings.map((b) => b.pts));
  router = createRouter(walkLines, collider.isInside);
  console.log(
    `FIU Simulator: ${count} buildings, ${namedBuildings.length} named, ${places.length} places, ${router.nodes.length} path points`
  );

  // Start in front of the Green Library, looking up at its entrance, with the camera
  // behind him toward the lake. (No library in the map: the middle of campus.)
  const front = spots.libraryFront;
  const spawn = front ?? router.nodes[router.nearest(0, 0)] ?? { x: 0, z: 0 };
  player.object.position.set(spawn.x, 0.13, spawn.z); // just above the sidewalk surface
  collider.resolve(player.object.position, PLAYER_RADIUS);
  player.object.rotation.y = front ? front.facing : Math.PI;
  if (front) playOffset.set(front.out.x * 9, 2.6, front.out.z * 9);

  missions = createMissions(namedBuildings, places);
  setupTour();
  minimap = createMinimap($('minimap'), mapFeatures);
  renderer.setAnimationLoop(animate);
  $('loading').classList.add('hidden');
  menuEl.classList.remove('hidden');
  showView('main');
} catch (err) {
  console.error(err);
  setStatus(err.message);
}
