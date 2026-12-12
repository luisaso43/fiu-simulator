// Building looks: facades, roofs, parapets, entrances, atriums and rooftop details.
// The main campus buildings get their own style; the rest get one of a few common
// facade types so the campus doesn't look like one building copied 900 times.
//
// Landmarks built from photos of the real buildings (see landmarks.js):
//   Graham Center, Green Library, College of Business, Ocean Bank Convocation Center,
//   Wellness and Recreation Center.
// Styles based on public descriptions:
// - Cejas School of Architecture (Bernard Tschumi): orange, red and yellow tile skin
// - Frost Art Museum: stone-clad, with a three-story glass atrium entrance

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointInPolygon, closestPointOnPolygon, polygonArea } from './geo.js';
import { buildLandmarks } from './landmarks.js';

const FLOOR = 3.6; // meters per floor
const BAY = 4; // meters per window bay

const WALL_COLORS = ['#efe6d6', '#e3d6bd', '#d8c9ad', '#f3efe6', '#cdb99a', '#e9e4dc'];

const STYLES = {
  // Common facade types, used for most buildings
  punched: { facade: 'punched' }, // separate windows in a plain wall
  ribbon: { facade: 'ribbon' }, // long horizontal bands of windows
  panel: { facade: 'panel' }, // precast panels with deep-set windows
  dorm: { facade: 'dorm' }, // smaller windows and balcony ledges
  garage: { facade: 'garage', color: '#b9bbbe', roof: '#8e9094', parapet: false, units: false },
  // Main buildings with their own facade
  cejas: { facade: 'tile', color: '#ffffff', entrance: true },
  frost: { facade: 'stone', color: '#dcd8d0', atrium: 3 },
  // Landmarks: built by landmarks.js from photos (floors = height of the main block)
  graham: { landmark: true, floors: 3 },
  library: { landmark: true, floors: 3 },
  business: { landmark: true, floors: 4 },
  arena: { landmark: true, floors: 4 },
  rec: { landmark: true, floors: 4 },
};

const BY_NAME = {
  'Steven and Dorothea Green Library': 'library',
  'Ernest R. Graham Center': 'graham',
  'Paul L. Cejas School of Architecture': 'cejas',
  'Patricia & Phillip Frost Art Museum': 'frost',
  'Ocean Bank Convocation Center': 'arena',
  'College of Business Complex': 'business',
  'Wellness and Recreation Center': 'rec',
};

export function hash(n) {
  let h = Number(n) % 2147483647 || 1;
  h = (h * 16807) % 2147483647;
  return h;
}

export function seededRandom(seed) {
  let s = Number(seed) % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function styleFor(tags, id) {
  if (BY_NAME[tags.name]) return BY_NAME[tags.name];
  if (['parking', 'garage'].includes(tags.building) || tags.amenity === 'parking') return 'garage';
  if (['dormitory', 'apartments', 'residential'].includes(tags.building)) return 'dorm';
  const common = ['punched', 'punched', 'ribbon', 'panel'];
  return common[hash(id) % common.length];
}

// ---------- Facade textures: one tile = one window bay wide and one floor tall ----------
export function drawFacade(kind) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const glass = (y0, y1, top = '#8fb0cc', bottom = '#3f5a75') => {
    const grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, top);
    grad.addColorStop(1, bottom);
    return grad;
  };
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);

  switch (kind) {
    case 'punched':
      g.fillStyle = '#dcd6cc';
      g.fillRect(0, 118, 128, 10); // floor line
      g.fillStyle = glass(30, 100);
      g.fillRect(16, 30, 96, 72);
      g.fillStyle = '#ece8e0';
      g.fillRect(62, 30, 4, 72);
      g.fillRect(16, 98, 96, 5);
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(20, 34, 36, 10);
      break;
    case 'ribbon':
      g.fillStyle = '#d6d0c6';
      g.fillRect(0, 112, 128, 16);
      g.fillStyle = glass(34, 96);
      g.fillRect(0, 34, 128, 62);
      g.fillStyle = '#e9e5de'; // thin mullions
      for (const x of [0, 42, 85]) g.fillRect(x, 34, 3, 62);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(0, 38, 128, 8);
      break;
    case 'curtain':
      g.fillStyle = glass(0, 128, '#a9cbe4', '#3b5d7f');
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#c9d3dc'; // aluminum frame
      g.fillRect(0, 0, 4, 128);
      g.fillRect(62, 0, 4, 128);
      g.fillRect(0, 120, 128, 8);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(8, 10, 48, 30);
      break;
    case 'panel':
      g.fillStyle = '#d9d3c8'; // shadow inside the deep window opening
      g.fillRect(20, 16, 88, 96);
      g.fillStyle = glass(22, 106, '#7f9fba', '#34506b');
      g.fillRect(26, 22, 76, 84);
      g.fillStyle = '#ebe7e0'; // fins between bays
      g.fillRect(0, 0, 12, 128);
      g.fillRect(116, 0, 12, 128);
      break;
    case 'dorm':
      g.fillStyle = glass(34, 88);
      g.fillRect(14, 34, 40, 54);
      g.fillRect(74, 34, 40, 54);
      g.fillStyle = '#cfcac1'; // balcony ledge and railing
      g.fillRect(0, 100, 128, 8);
      g.fillRect(0, 86, 128, 3);
      break;
    case 'stone':
      g.fillStyle = '#cfc9bf'; // joints between stone panels
      g.fillRect(0, 63, 128, 2);
      g.fillRect(63, 0, 2, 128);
      g.fillRect(0, 126, 128, 2);
      g.fillStyle = glass(14, 114, '#7c95ab', '#3a5068');
      g.fillRect(28, 14, 8, 100); // narrow slit window
      break;
    case 'tile': {
      // A skin of orange, red and yellow ceramic tiles
      const colors = ['#d9452b', '#e8742a', '#f2b632', '#c7332a', '#f08c2c', '#e85a2a'];
      const rand = seededRandom(7);
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          g.fillStyle = colors[Math.floor(rand() * colors.length)];
          g.fillRect(x * 16, y * 16, 16, 16);
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.12)'; // grout lines
      for (let i = 0; i <= 8; i++) {
        g.fillRect(i * 16, 0, 1, 128);
        g.fillRect(0, i * 16, 128, 1);
      }
      g.fillStyle = glass(48, 80, '#7f9fba', '#34506b');
      g.fillRect(64, 48, 48, 32); // a few windows cut into the tile
      break;
    }
    case 'gc-stucco': // big smooth stucco panels with scored joints
      g.fillStyle = 'rgba(0,0,0,0.10)';
      g.fillRect(0, 0, 128, 2);
      g.fillRect(0, 0, 2, 128);
      g.fillRect(0, 64, 128, 1);
      break;
    case 'coral': { // speckled coral stone
      const rand = seededRandom(11);
      for (let i = 0; i < 900; i++) {
        const v = 150 + Math.floor(rand() * 90);
        g.fillStyle = `rgba(${v - 40},${v - 50},${v - 70},0.35)`;
        g.fillRect(rand() * 128, rand() * 128, 1 + rand() * 3, 1 + rand() * 3);
      }
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(0, 0, 128, 1);
      g.fillRect(0, 0, 1, 128);
      break;
    }
    case 'gl-arcade': // ground floor of the library: brick behind white columns
      g.fillStyle = '#b8603f';
      g.fillRect(18, 16, 92, 112);
      g.fillStyle = '#2f4a55';
      g.fillRect(50, 60, 28, 40); // small window in the brick
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 128, 16); // beam
      break;
    case 'gl-arch': { // upper floor of the library base: arched windows in white tile
      g.fillStyle = 'rgba(0,0,0,0.07)';
      for (let i = 0; i <= 128; i += 32) {
        g.fillRect(i, 0, 1, 128);
        g.fillRect(0, i, 128, 1);
      }
      g.fillStyle = glass(30, 120, '#7fc0c4', '#2f6670');
      g.beginPath();
      g.moveTo(22, 120);
      g.lineTo(22, 62);
      g.arc(64, 62, 42, Math.PI, 0);
      g.lineTo(106, 120);
      g.closePath();
      g.fill();
      g.fillStyle = '#f4f4f0';
      g.fillRect(62, 22, 4, 98);
      g.fillRect(22, 80, 84, 3);
      break;
    }
    case 'gl-gray': // library tower sides: smooth stone, a band at each floor, one small window
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(0, 0, 128, 3);
      g.fillStyle = 'rgba(0,0,0,0.05)';
      g.fillRect(0, 64, 128, 2);
      g.fillStyle = glass(40, 84, '#9fb6dc', '#6d84b8');
      g.fillRect(50, 40, 28, 40);
      break;
    case 'gl-tower': // library tower: white tile, small square windows, a khaki panel
      g.fillStyle = 'rgba(0,0,0,0.07)';
      for (let i = 0; i <= 128; i += 32) {
        g.fillRect(i, 0, 1, 128);
        g.fillRect(0, i, 128, 1);
      }
      g.fillStyle = '#d8cfa0';
      g.fillRect(96, 0, 32, 128);
      g.fillStyle = glass(20, 110, '#8fd0d4', '#3a7480');
      for (const [x, y] of [[14, 20], [52, 20], [14, 70], [52, 70]]) g.fillRect(x, y, 28, 34);
      break;
    case 'slit': // beige precast panels with tall narrow windows
      g.fillStyle = 'rgba(0,0,0,0.09)';
      g.fillRect(0, 0, 2, 128);
      g.fillRect(0, 0, 128, 2);
      g.fillStyle = glass(8, 120, '#8aa6bb', '#3a5068');
      g.fillRect(58, 12, 9, 104);
      break;
    case 'white-panel':
      g.fillStyle = 'rgba(0,0,0,0.06)';
      g.fillRect(0, 0, 128, 2);
      g.fillRect(0, 0, 2, 128);
      break;
    case 'storefront': // ground floor glass with white mullions
      g.fillStyle = glass(0, 128, '#b9d4e4', '#4f7088');
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#f2f2f2';
      g.fillRect(0, 0, 10, 128);
      g.fillRect(0, 34, 128, 4);
      g.fillRect(63, 38, 3, 90);
      break;
    case 'obcc-glass': // two stories of glass, white frames, lit interior
      g.fillStyle = glass(0, 128, '#c8dbe6', '#6d8ea6');
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = 'rgba(255,240,200,0.25)';
      g.fillRect(10, 70, 108, 50);
      g.fillStyle = '#f5f5f5';
      g.fillRect(0, 0, 128, 6);
      g.fillRect(0, 60, 128, 5);
      g.fillRect(0, 0, 5, 128);
      g.fillRect(64, 0, 3, 128);
      break;
    case 'blue-mesh': // the Rec Center's blue screen panels
      g.fillStyle = glass(0, 128, '#3f56d6', '#1f2f9a');
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      for (let y = 0; y < 128; y += 6) g.fillRect(0, y, 128, 2);
      g.fillStyle = 'rgba(160,190,255,0.35)';
      g.fillRect(0, 0, 128, 4);
      break;
    case 'garage':
      g.fillStyle = '#34373c';
      g.fillRect(0, 30, 128, 70);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 30, 8, 70);
      g.fillRect(120, 30, 8, 70);
      g.fillStyle = '#d5d5d5';
      g.fillRect(0, 100, 128, 6);
      break;
  }
  return c;
}

// Walls around an outline from y = bottom to top. UVs count window bays and floors,
// so each wall gets whole windows that line up with its corners.
export function wallGeometry(pts, bottom, top, withUv = true, floorsOverride = 0) {
  const pos = [];
  const uv = [];
  const floors = floorsOverride || Math.max(1, Math.round((top - bottom) / FLOOR));
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const bays = len < BAY * 0.75 ? len / BAY : Math.round(len / BAY);
    pos.push(a.x, bottom, a.z, b.x, bottom, b.z, b.x, top, b.z, a.x, bottom, a.z, b.x, top, b.z, a.x, top, a.z);
    uv.push(0, 0, bays, 0, bays, floors, 0, 0, bays, floors, 0, floors);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

export function roofGeometry(pts, y) {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  g.deleteAttribute('uv');
  return g.toNonIndexed(); // same layout as walls without UVs, so they can be merged
}

// A box standing on the ground plane, turned to face along a wall
export function orientedBox(w, h, d, x, y, z, angle) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateY(angle);
  g.translate(x, y, z);
  return g;
}

// The longest walls of an outline, with the direction pointing out of the building
export function wallsByLength(pts) {
  const walls = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 8) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let nx = dz / len;
    let nz = -dx / len;
    if (pointInPolygon(mid.x + nx * 0.5, mid.z + nz * 0.5, pts)) {
      nx = -nx;
      nz = -nz;
    }
    walls.push({ len, mid, nx, nz, angle: Math.atan2(-dz, dx) });
  }
  return walls.sort((p, q) => q.len - p.len);
}

export function createBuildingKit(maxAnisotropy = 1) {
  const textures = new Map();
  const texture = (kind) => {
    if (!textures.has(kind)) {
      const t = new THREE.CanvasTexture(drawFacade(kind));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = maxAnisotropy;
      textures.set(kind, t);
    }
    return textures.get(kind);
  };

  // Pieces are collected per material and merged into one mesh each at the end (fast to draw)
  const groups = new Map();
  function add(key, makeMaterial, geom) {
    if (!groups.has(key)) groups.set(key, { material: makeMaterial(), geoms: [] });
    groups.get(key).geoms.push(geom);
  }
  const SHINY = new Set(['curtain', 'tile', 'storefront', 'obcc-glass', 'blue-mesh']);
  const facadeMaterial = (kind, color) => () =>
    SHINY.has(kind)
      ? new THREE.MeshPhongMaterial({ color, map: texture(kind), shininess: kind === 'tile' ? 25 : 70, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ color, map: texture(kind), side: THREE.DoubleSide });
  const plain = (color) => () => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const glassBox = () =>
    new THREE.MeshPhongMaterial({ color: '#8fb6d4', specular: '#ffffff', shininess: 90, transparent: true, opacity: 0.82 });

  const units = []; // rooftop AC units, drawn together at the end

  // The height a building should be built at
  function heightFor(styleName, tags, height) {
    const s = STYLES[styleName];
    return s.floors ? s.floors * FLOOR + 1 : height;
  }

  // Build one building. Returns extra outlines the player shouldn't walk through (atriums).
  const landmarkJobs = []; // built at the end, once the lakes are known

  function addBuilding(id, styleName, pts, height, name = null) {
    const s = STYLES[styleName];
    if (s.landmark) {
      landmarkJobs.push({ id, style: styleName, pts, height, name });
      return [];
    }
    const color = s.color ?? WALL_COLORS[hash(id) % WALL_COLORS.length];
    const solids = [];

    // Walls (with glass floors on top for some buildings)
    const glassFrom = s.glassTop ? height - s.glassTop * FLOOR : height;
    add(`${s.facade}|${color}`, facadeMaterial(s.facade, color), wallGeometry(pts, 0, glassFrom));
    if (s.glassTop) add('curtain|#ffffff', facadeMaterial('curtain', '#ffffff'), wallGeometry(pts, glassFrom, height));

    // Roof, and a low wall around its edge
    const roofColor = s.roof ?? '#c9c3b8';
    add(`roof|${roofColor}`, plain(roofColor), roofGeometry(pts, height));
    if (s.parapet !== false && height >= 6) {
      add('parapet', plain('#b7b0a5'), wallGeometry(pts, height, height + 0.9, false));
    }

    const walls = wallsByLength(pts);

    // Glass atrium sticking out of the longest wall
    if (s.atrium && walls[0]) {
      const w = walls[0];
      const width = Math.min(w.len * 0.4, 22);
      const depth = 7;
      const h = Math.min(height, s.atrium * FLOOR + 1);
      const cx = w.mid.x + w.nx * depth / 2;
      const cz = w.mid.z + w.nz * depth / 2;
      add('atrium', glassBox, orientedBox(width, h, depth, cx, h / 2, cz, w.angle));
      add('atrium-frame', plain('#d7d9dc'), orientedBox(width + 0.6, 0.6, depth + 0.6, cx, h + 0.3, cz, w.angle));
      // Its footprint, so the player bumps into the glass
      const ux = Math.cos(w.angle);
      const uz = -Math.sin(w.angle);
      const corner = (a, b) => ({ x: cx + ux * a + w.nx * b, z: cz + uz * a + w.nz * b });
      solids.push([corner(-width / 2, -depth / 2), corner(width / 2, -depth / 2), corner(width / 2, depth / 2), corner(-width / 2, depth / 2)]);
    }

    // Main entrance: dark glass doors under a canopy on posts
    const doorWall = s.atrium ? walls[1] : walls[0];
    if ((s.entrance || height >= 10) && doorWall && styleName !== 'garage') {
      const w = doorWall;
      const width = Math.min(6, w.len * 0.4);
      const at = (out) => ({ x: w.mid.x + w.nx * out, z: w.mid.z + w.nz * out });
      const door = at(0.1);
      add('doors', plain('#2b3a48'), orientedBox(width, 2.8, 0.2, door.x, 1.4, door.z, w.angle));
      const canopy = at(1.6);
      add('canopy', plain('#e9e7e2'), orientedBox(width + 2, 0.35, 3.2, canopy.x, 3.7, canopy.z, w.angle));
      const ux = Math.cos(w.angle);
      const uz = -Math.sin(w.angle);
      const post = at(3);
      for (const side of [-1, 1]) {
        const off = (width / 2 + 0.6) * side;
        add('posts', plain('#d0cdc6'), orientedBox(0.3, 3.6, 0.3, post.x + ux * off, 1.8, post.z + uz * off, w.angle));
      }
    }

    // A few air conditioning units on bigger roofs
    const area = polygonArea(pts);
    if (s.units !== false && area > 250) {
      const rand = seededRandom(id);
      const want = Math.min(4, 1 + Math.floor(area / 700));
      const xs = pts.map((p) => p.x);
      const zs = pts.map((p) => p.z);
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      for (let tries = 0, placed = 0; tries < 20 && placed < want; tries++) {
        const x = x0 + rand() * (x1 - x0);
        const z = z0 + rand() * (z1 - z0);
        if (!pointInPolygon(x, z, pts) || closestPointOnPolygon(x, z, pts).d < 3) continue;
        units.push({ x, z, y: height, sx: 2 + rand() * 2.5, sy: 1.2 + rand(), sz: 1.8 + rand() * 1.5, rot: rand() * Math.PI });
        placed++;
      }
    }

    return solids;
  }

  // A thin roof on posts you can walk under (covered walkways)
  function addCanopyRoof(pts) {
    add('roof|#c9c3b8', plain('#c9c3b8'), roofGeometry(pts, 4.4));
    add('roof|#c9c3b8', plain('#c9c3b8'), roofGeometry(pts, 4.0));
    add('roof|#c9c3b8', plain('#c9c3b8'), wallGeometry(pts, 4.0, 4.4, false));
  }

  // Merge everything and add it to the scene. Returns extra outlines the player
  // can't walk through (landmark entrances, rotundas, statues).
  function finish(scene, context = {}) {
    const landmarkKit = { add, texture, facadeMaterial, plain, scene, wallGeometry, roofGeometry, units };
    const solids = buildLandmarks(landmarkJobs, landmarkKit, context);
    for (const [key, { material, geoms }] of groups) {
      const merged = mergeGeometries(geoms);
      if (!merged) {
        console.warn(`Could not merge building pieces: ${key}`);
        continue;
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = key !== 'atrium';
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    if (units.length) {
      const mesh = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshLambertMaterial({ color: '#b4b7bb' }),
        units.length
      );
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      units.forEach((u, i) => {
        q.setFromAxisAngle(up, u.rot);
        m.compose(new THREE.Vector3(u.x, u.y + u.sy / 2, u.z), q, new THREE.Vector3(u.sx, u.sy, u.sz));
        mesh.setMatrixAt(i, m);
      });
      mesh.castShadow = true;
      scene.add(mesh);
    }
    return solids;
  }

  return { addBuilding, addCanopyRoof, heightFor, finish };
}
