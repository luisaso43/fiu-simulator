// Landmark buildings, modeled from photos of the real ones:
// - Graham Center: peach stucco panels, coral-stone entrance with the blue WELCOME
//   banner and an arched doorway, clock tower with a red tile roof, round glass rotunda
// - Green Library: white base with an arcade and arched windows, stepped central tower
//   with three tall arched windows and blue "FIU" letters, facing the lake
// - College of Business: beige precast walls with tall slit windows over a glass ground
//   floor, and the gold "FIU Business" sign wall on its steps
// - Ocean Bank Convocation Center: white box, two-story glass front with white columns,
//   canopy, navy panel, name sign, and the panther statue out front
// - Wellness and Recreation Center: glass walls, blue screen panels with giant "FIU"
//   letters, white pillars, big overhanging roof at the entrance
//
// Each building's outline still comes from OpenStreetMap; these add the details.

import * as THREE from 'three';
import { wallsByLength } from './buildings.js';
import { centroid } from './geo.js';

const anisotropy = { value: 8 };

// ---------- Small textures drawn on canvases ----------
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy.value;
  return t;
}

// Text on a transparent (or colored) background, scaled to fit
function textTexture(text, { color = '#1b3a8c', bg = null, font = 'Georgia, serif', weight = 'bold', w = 1024, h = 256, pad = 0.08 } = {}) {
  return canvasTexture(w, h, (g) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    let size = h * 0.8;
    g.font = `${weight} ${size}px ${font}`;
    while (g.measureText(text).width > w * (1 - pad * 2) && size > 10) {
      size -= 4;
      g.font = `${weight} ${size}px ${font}`;
    }
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + size * 0.05);
  });
}

// An arched opening: dark glass with a mullion grid, inside a stone-colored frame
function archTexture({ frame = '#e9e2d3', glassTop = '#6fa9b8', glassBottom = '#21414d', grid = true } = {}) {
  return canvasTexture(256, 512, (g, w, h) => {
    const r = w / 2 - 6;
    g.beginPath();
    g.moveTo(6, h);
    g.lineTo(6, r + 6);
    g.arc(w / 2, r + 6, r, Math.PI, 0);
    g.lineTo(w - 6, h);
    g.closePath();
    g.fillStyle = frame;
    g.fill();
    const inner = r - 18;
    g.beginPath();
    g.moveTo(24, h);
    g.lineTo(24, r + 6);
    g.arc(w / 2, r + 6, inner, Math.PI, 0);
    g.lineTo(w - 24, h);
    g.closePath();
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, glassTop);
    grad.addColorStop(1, glassBottom);
    g.fillStyle = grad;
    g.fill();
    if (grid) {
      g.save();
      g.clip();
      g.fillStyle = 'rgba(240,240,235,0.85)';
      for (let x = 24; x < w; x += 52) g.fillRect(x, 0, 4, h);
      for (let y = r + 6; y < h; y += 70) g.fillRect(0, y, w, 4);
      g.restore();
    }
  });
}

function clockTexture() {
  return canvasTexture(256, 256, (g) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(128, 128, 120, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 10;
    g.strokeStyle = '#333';
    g.stroke();
    g.fillStyle = '#222';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.fillRect(128 + Math.sin(a) * 96 - 4, 128 - Math.cos(a) * 96 - 4, 8, 8);
    }
    g.lineCap = 'round';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(128, 128);
    g.lineTo(128 + 50, 128 - 30); // hour hand
    g.moveTo(128, 128);
    g.lineTo(128 - 10, 128 - 85); // minute hand
    g.stroke();
  });
}

// ---------- Placing things relative to one wall of a building ----------
// A frame: origin at the middle of a wall, u runs along the wall (left to right as you
// face the building), n points out of the building. a = meters along u, b = meters along n.
function frameFor(pts, wall) {
  const n = { x: wall.nx, z: wall.nz };
  const u = { x: n.z, z: -n.x };
  const o = wall.mid;
  let umin = Infinity;
  let umax = -Infinity;
  let nmin = Infinity;
  let nmax = -Infinity;
  for (const p of pts) {
    const du = (p.x - o.x) * u.x + (p.z - o.z) * u.z;
    const dn = (p.x - o.x) * n.x + (p.z - o.z) * n.z;
    umin = Math.min(umin, du);
    umax = Math.max(umax, du);
    nmin = Math.min(nmin, dn);
    nmax = Math.max(nmax, dn);
  }
  return { o, u, n, umin, umax, nmin, nmax, len: wall.len, angle: Math.atan2(n.x, n.z) };
}

const at = (f, a, b) => ({ x: f.o.x + f.u.x * a + f.n.x * b, z: f.o.z + f.u.z * a + f.n.z * b });

function rect(f, a, b, w, d) {
  return [at(f, a - w / 2, b - d / 2), at(f, a + w / 2, b - d / 2), at(f, a + w / 2, b + d / 2), at(f, a - w / 2, b + d / 2)];
}

function circlePts(c, r, n = 10) {
  return Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * Math.PI * 2) * r, z: c.z + Math.sin((i / n) * Math.PI * 2) * r }));
}

function scaleUv(g, sx, sy) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return g;
}

// ---------- The builder ----------
export function buildLandmarks(jobs, kit, { water = [] } = {}) {
  const solids = [];
  const meshes = [];
  const materials = new Map();
  const mat = (key, make) => {
    if (!materials.has(key)) materials.set(key, make());
    return materials.get(key);
  };
  const lambert = (color) => mat(`l|${color}`, () => new THREE.MeshLambertMaterial({ color }));
  const decalMat = (key, map, { transparent = false, shiny = false, color = '#ffffff' } = {}) =>
    mat(`d|${key}`, () => {
      const opts = { map, color, transparent, alphaTest: transparent ? 0.4 : 0, polygonOffset: true, polygonOffsetFactor: -2 };
      return shiny ? new THREE.MeshPhongMaterial({ ...opts, shininess: 80 }) : new THREE.MeshLambertMaterial(opts);
    });
  const repeating = (kind) => kit.texture(kind); // facade textures repeat

  function addMesh(geometry, material, shadow = true) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = shadow;
    m.receiveShadow = true;
    meshes.push(m);
    return m;
  }

  // A box with its width along the wall (u) and depth out from it (n), sitting at height y0
  function box(f, a, b, y0, w, h, d, material) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateY(f.angle);
    const p = at(f, a, b);
    g.translate(p.x, y0 + h / 2, p.z);
    return addMesh(g, material);
  }

  // A flat picture on the face of a wall, facing out
  function decal(f, a, b, y0, w, h, material, uv = null) {
    const g = new THREE.PlaneGeometry(w, h);
    if (uv) scaleUv(g, uv[0], uv[1]);
    g.rotateY(f.angle);
    const p = at(f, a, b);
    g.translate(p.x, y0 + h / 2, p.z);
    return addMesh(g, material, false);
  }

  function column(p, y0, h, r, material) {
    const g = new THREE.CylinderGeometry(r, r, h, 12);
    g.translate(p.x, y0 + h / 2, p.z);
    return addMesh(g, material);
  }

  // Walls, roof and parapet for an outline
  function block(pts, bottom, top, facade, color, { floors = 0, parapet = '#b7b0a5', roof = '#c9c3b8' } = {}) {
    kit.add(`${facade}|${color}`, kit.facadeMaterial(facade, color), kit.wallGeometry(pts, bottom, top, true, floors));
    kit.add(`roof|${roof}`, kit.plain(roof), kit.roofGeometry(pts, top));
    if (parapet) kit.add(`parapet|${parapet}`, kit.plain(parapet), kit.wallGeometry(pts, top, top + 0.9, false));
  }

  // The wall facing the nearest lake (for the library), or else the longest wall
  function frontWall(pts, preferWater = false) {
    const walls = wallsByLength(pts);
    if (!preferWater || !water.length) return walls;
    const c = centroid(pts);
    let lake = null;
    let best = Infinity;
    for (const w of water) {
      const wc = centroid(w);
      const d = Math.hypot(wc.x - c.x, wc.z - c.z);
      if (d < best) {
        best = d;
        lake = wc;
      }
    }
    const dx = (lake.x - c.x) / best;
    const dz = (lake.z - c.z) / best;
    const scored = walls.filter((w) => w.len > 15).sort((p, q) => q.nx * dx + q.nz * dz - (p.nx * dx + p.nz * dz));
    return scored.length ? [scored[0], ...walls.filter((w) => w !== scored[0])] : walls;
  }

  // ---------- Graham Center ----------
  function graham({ pts, height }) {
    const PEACH = '#e8c3a6';
    block(pts, 0, height, 'gc-stucco', PEACH);
    const walls = frontWall(pts);
    if (!walls[0]) return;
    const f = frameFor(pts, walls[0]);

    // Coral-stone entrance block with the arched doorway and WELCOME banner
    const tw = Math.min(16, f.len * 0.35);
    const coral = kit.facadeMaterial('coral', '#d9cfb9')();
    const entrance = box(f, 0, 1, 0, tw, height + 0.8, 5, coral);
    scaleUv(entrance.geometry, 3, 3);
    solids.push(rect(f, 0, 1, tw, 5));
    decal(f, 0, 3.56, 0, tw * 0.55, Math.min(7, height * 0.55), decalMat('gc-arch', archTexture({ frame: '#efe8da' }), { transparent: true }));
    decal(f, 0, 3.56, height * 0.62, tw * 0.86, 2.1, decalMat('gc-welcome', textTexture('WELCOME', { color: '#f2c14e', bg: '#21409a', font: 'Georgia, serif' })));

    // Clock tower with a red tile hip roof
    const towerTop = height + 6;
    box(f, 0, 0.5, height + 0.8, 10, towerTop - height - 0.8, 7, lambert(PEACH));
    const roof = new THREE.ConeGeometry(7.4, 3, 4);
    roof.rotateY(Math.PI / 4 + f.angle);
    const rp = at(f, 0, 0.5);
    roof.translate(rp.x, towerTop + 1.5, rp.z);
    addMesh(roof, lambert('#c4553b'));
    decal(f, 0, 4.06, height + 1.6, 3.6, 3.6, decalMat('gc-clock', clockTexture(), { transparent: true }));

    // Steps up to the doors
    for (let i = 0; i < 3; i++) box(f, 0, 4 + i * 1.1, 0, tw + 6, 0.36 * (3 - i), 1.1, lambert('#e3ddd2'));

    // Round glass rotunda on another side
    const side = walls[1] ?? walls[0];
    const f2 = frameFor(pts, side);
    const r = Math.min(11, side.len * 0.3);
    const h = Math.min(height + 2, 14);
    const c = at(f2, side === walls[0] ? f2.len * 0.3 : 0, r * 0.45);
    const cyl = new THREE.CylinderGeometry(r, r, h, 40, 1, true);
    scaleUv(cyl, (2 * Math.PI * r) / 3.2, h / 3.4);
    cyl.translate(c.x, h / 2, c.z);
    addMesh(cyl, mat('gc-rotunda', () => new THREE.MeshPhongMaterial({ color: '#cdeee6', map: repeating('curtain'), shininess: 90, side: THREE.DoubleSide })));
    const cap = new THREE.CircleGeometry(r + 0.3, 40);
    cap.rotateX(-Math.PI / 2);
    cap.translate(c.x, h, c.z);
    addMesh(cap, lambert('#f1f1f1'));
    solids.push(circlePts(c, r));
  }

  // ---------- Green Library ----------
  function library({ pts, height }) {
    const WHITE = '#f1eee6';
    // Base: arcade on the ground floor, arched windows above
    block(pts, 0, 4.5, 'gl-arcade', WHITE, { floors: 1, parapet: null, roof: '#e9e5dc' });
    block(pts, 4.5, height, 'gl-arch', WHITE, { floors: 1 });
    const walls = frontWall(pts, true);
    if (!walls[0]) return;
    const f = frameFor(pts, walls[0]);
    const uLen = f.umax - f.umin;
    const depth = -f.nmin;
    const uc = (f.umin + f.umax) / 2;

    // Stepped tower in the middle: a tall center with lower blocks on each side
    const tw = Math.max(24, Math.min(uLen * 0.42, 70));
    const td = Math.max(16, Math.min(depth * 0.55, 45));
    const tb = -Math.max(td / 2 + 3, depth * 0.45);
    const mainW = tw * 0.6;
    block(rect(f, uc, tb, mainW, td), height, 40, 'gl-tower', WHITE);
    for (const s of [-1, 1]) block(rect(f, uc + s * (mainW / 2 + tw * 0.1), tb, tw * 0.2, td * 0.85), height, 33, 'gl-tower', WHITE);

    // On the tower's front: three tall arched windows and the FIU letters
    const front = tb + td / 2 + 0.06;
    const archMat = decalMat('gl-archwin', archTexture({ frame: '#f4f2ec', glassTop: '#8fd3d6', glassBottom: '#2f6670' }), { transparent: true });
    for (const k of [-1, 0, 1]) decal(f, uc + k * mainW * 0.3, front, 27, 5, 8.5, archMat);
    decal(f, uc, front, 36, 9, 3.4, decalMat('gl-fiu', textTexture('FIU', { color: '#1b3a8c', font: 'Georgia, serif' }), { transparent: true }));
    // Antenna on the roof
    column(at(f, uc + mainW * 0.25, tb), 40.9, 12, 0.15, lambert('#c9c9c9'));

    // Tall arched main entrance in the base
    decal(f, uc, 0.07, 0, 11, height - 0.5, decalMat('gl-entry', archTexture({ frame: '#f4f2ec', glassTop: '#7fbcc4', glassBottom: '#22414a' }), { transparent: true }));
  }

  // ---------- College of Business ----------
  function business(group) {
    for (const { pts, height } of group) {
      block(pts, 0, 4.4, 'storefront', '#ffffff', { floors: 1, parapet: null, roof: '#d9d4c8' });
      block(pts, 4.4, height, 'slit', '#d8ccb1');
    }
    // The gold sign wall on its steps, in front of the biggest part
    const main = group.reduce((a, b) => (polygonSize(b.pts) > polygonSize(a.pts) ? b : a));
    const walls = frontWall(main.pts);
    if (!walls[0]) return;
    const f = frameFor(main.pts, walls[0]);
    const w = Math.min(18, f.len * 0.6);
    const b = 9;
    box(f, 0, b, 0, w, 1.4, 1.3, lambert('#d9978a')); // pink terrazzo base
    box(f, 0, b, 1.4, w, 5, 1.2, lambert('#e2ad35')); // gold wall
    decal(f, 0, b + 0.62, 2.2, w * 0.92, w * 0.92 * 0.22, decalMat('cbc-sign', textTexture('FIU | Business', { color: '#1b3a8c', font: 'Georgia, serif' }), { transparent: true }));
    for (let i = 0; i < 4; i++) box(f, 0, b + 1.1 + i * 0.9, 0, w + 4, 1.4 - i * 0.35, 0.9, lambert('#e6d3ad'));
    solids.push(rect(f, 0, b, w, 1.4));
  }

  // ---------- Ocean Bank Convocation Center ----------
  function arena({ pts, height }) {
    block(pts, 0, height, 'white-panel', '#eceef0', { parapet: '#e2e4e6', roof: '#c9ccd0' });
    const walls = frontWall(pts);
    if (!walls[0]) return;
    const f = frameFor(pts, walls[0]);
    const L = f.len;
    const g0 = -L / 2 + L * 0.24;
    const g1 = L / 2 - L * 0.04;
    const gw = g1 - g0;
    const gc = (g0 + g1) / 2;

    // Navy panel on the left, glass across the rest, canopy and white columns
    decal(f, -L / 2 + L * 0.12, 0.06, 0, L * 0.22, height, lambert('#22325e'));
    decal(f, gc, 0.06, 0, gw, 4.2, decalMat('obcc-store', repeating('storefront'), { shiny: true }), [gw / 4, 1]);
    decal(f, gc, 0.06, 4.6, gw, height - 6.2, decalMat('obcc-glass', repeating('obcc-glass'), { shiny: true }), [gw / 5, 1]);
    box(f, gc, 1.9, 4.2, gw, 0.45, 3.8, lambert('#f4f4f4'));
    const white = lambert('#f6f6f6');
    const n = Math.max(2, Math.round(gw / 9));
    for (let i = 0; i <= n; i++) column(at(f, g0 + (gw * i) / n, 0.9), 0, height - 1.4, 0.45, white);
    decal(f, gc, 0.08, height - 1.5, Math.min(gw * 0.9, 46), 1.6, decalMat('obcc-sign', textTexture('OCEAN BANK CONVOCATION CENTER', { color: '#1d4fb8', font: 'Arial, sans-serif', w: 2048, h: 128 }), { transparent: true }));

    // Panther statue on a round pedestal out front
    const sc = at(f, gc, 16);
    const pedestal = new THREE.CylinderGeometry(2.8, 3, 1, 28);
    pedestal.translate(sc.x, 0.5, sc.z);
    addMesh(pedestal, lambert('#4a4d52'));
    const panther = new THREE.Group();
    const bronze = mat('panther', () => new THREE.MeshPhongMaterial({ color: '#1c1a18', shininess: 60, specular: '#555' }));
    const piece = (g, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(g, bronze);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      panther.add(m);
      return m;
    };
    const ball = new THREE.SphereGeometry(1, 16, 12);
    piece(ball, 0, 1.6, 0, 1.6, 0.55, 0.6); // body
    piece(ball, 1.7, 2.0, 0, 0.45, 0.4, 0.4); // head
    piece(ball, 1.2, 1.85, 0, 0.5, 0.5, 0.5); // shoulders
    const leg = new THREE.CylinderGeometry(0.16, 0.12, 1.2, 8);
    for (const [x, z] of [[1.0, 0.35], [1.0, -0.35], [-1.0, 0.35], [-1.0, -0.35]]) piece(leg, x, 0.9, z);
    const tail = piece(new THREE.CylinderGeometry(0.1, 0.06, 1.8, 8), -2.1, 1.3, 0);
    tail.rotation.z = -1.0;
    panther.rotation.y = f.angle - Math.PI / 2; // facing along the wall
    panther.position.set(sc.x, 0.95, sc.z);
    meshes.push(panther);
    solids.push(circlePts(sc, 3));
  }

  // ---------- Wellness and Recreation Center ----------
  function rec({ pts, height }) {
    block(pts, 0, 5, 'storefront', '#ffffff', { floors: 1, parapet: null, roof: '#dfe3e6' });
    block(pts, 5, height, 'curtain', '#e8f2fa', { parapet: '#f4f6f8', roof: '#d5d9dc' });
    const walls = frontWall(pts);
    if (!walls[0]) return;
    const f = frameFor(pts, walls[0]);
    const L = f.len;

    // Blue screen panels with giant F, I, U letters
    const pw = Math.min(9, L * 0.16);
    const ph = height - 6.5;
    const mesh = decalMat('rec-mesh', repeating('blue-mesh'), { shiny: true });
    ['F', 'I', 'U'].forEach((letter, i) => {
      const a = -L * 0.15 + (i - 1) * (pw + 0.8);
      decal(f, a, 0.08, 5.6, pw, ph, mesh, [1, 2]);
      decal(f, a, 0.14, 5.6 + ph * 0.12, pw * 0.8, ph * 0.76, decalMat(`rec-${letter}`, textTexture(letter, { color: '#eef2ff', font: 'Georgia, serif', w: 256, h: 256 }), { transparent: true }));
    });
    // Blue band above the glass on the other half
    decal(f, L * 0.2, 0.08, height - 2.4, L * 0.4, 1.6, lambert('#2440b3'));

    // White pillars along the ground floor
    const white = lambert('#f8f8f8');
    for (let a = -L / 2 + 3; a <= L / 2 - 3; a += 7) column(at(f, a, 0.7), 0, 5, 0.45, white);

    // Big flat roof sticking out over the entrance, on tall white columns
    const ca = L / 2 - 9;
    box(f, ca, 6, height + 0.5, 18, 0.7, 12, white);
    box(f, ca, 12, height + 0.5, 18, 0.7, 0.25, lambert('#2440b3'));
    for (const da of [-7, 7]) column(at(f, ca + da, 10.5), 0, height + 0.5, 0.35, white);
  }

  const polygonSize = (p) => {
    const xs = p.map((q) => q.x);
    const zs = p.map((q) => q.z);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
  };

  const builders = { graham, library, arena, rec };
  const businessParts = [];
  for (const job of jobs) {
    try {
      if (job.style === 'business') businessParts.push(job);
      else builders[job.style]?.(job);
    } catch (err) {
      console.warn(`Couldn't build ${job.name}:`, err);
    }
  }
  if (businessParts.length) {
    try {
      business(businessParts);
    } catch (err) {
      console.warn("Couldn't build the College of Business:", err);
    }
  }

  for (const m of meshes) kit.scene.add(m);
  return solids;
}
