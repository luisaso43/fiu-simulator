// Sports fields, courts, stadiums and parks, built from OpenStreetMap areas.
// Each field is drawn at its real outline and direction, with markings for its sport
// (from the OSM "sport" tag), goals/posts/nets/hoops, light poles when tagged lit=yes,
// see-through chain-link fences around the fields (see fences.js), and stands for the stadiums.

import * as THREE from 'three';
import { pointInPolygon, centroid, polygonArea } from './geo.js';

const GRASS = '#4f9a3c';
const TURF = '#3e9e4c';
const DIRT = '#b9875a';
const LINE = '#f4f4f0';
const FIU_BLUE = '#081e3f';
const FIU_GOLD = '#c9972f';
const YARD = 0.9144;

function sportOf(tags) {
  const s = (tags.sport || '').split(';');
  if (s.includes('american_football')) return 'football';
  if (s.includes('soccer')) return 'soccer';
  if (s.includes('baseball') || s.includes('softball')) return 'baseball';
  if (s.includes('tennis')) return 'tennis';
  if (s.includes('basketball')) return 'basketball';
  if (s.includes('beachvolleyball') || s.includes('volleyball')) return 'volleyball';
  return 'other';
}

function surfaceColor(tags) {
  switch (tags.surface) {
    case 'artificial_turf':
      return TURF;
    case 'sand':
      return '#e3cf9c';
    case 'clay':
      return '#c0603a';
    case 'concrete':
    case 'paved':
    case 'asphalt':
      return '#9a9ea3';
    default:
      return GRASS;
  }
}

// The smallest rectangle around an outline: center, direction of the long side, size
export function minRect(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const th = Math.atan2(b.z - a.z, b.x - a.x);
    const c = Math.cos(th);
    const s = Math.sin(th);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of pts) {
      const u = p.x * c + p.z * s;
      const v = -p.x * s + p.z * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, th, u0, u1, v0, v1 };
  }
  const { th, u0, u1, v0, v1 } = best;
  const uc = (u0 + u1) / 2;
  const vc = (v0 + v1) / 2;
  const c = Math.cos(th);
  const s = Math.sin(th);
  let L = u1 - u0;
  let W = v1 - v0;
  let angle = th;
  if (W > L) {
    [L, W] = [W, L];
    angle += Math.PI / 2;
  }
  return { cx: uc * c - vc * s, cz: uc * s + vc * c, angle, L, W };
}

// A point given in a rectangle's own coordinates (a along its length, b across it)
const world = (r, a, b) => ({
  x: r.cx + a * Math.cos(r.angle) - b * Math.sin(r.angle),
  z: r.cz + a * Math.sin(r.angle) + b * Math.cos(r.angle),
});

function rectPts(r, a, b, la, lb) {
  return [world(r, a - la / 2, b - lb / 2), world(r, a + la / 2, b - lb / 2), world(r, a + la / 2, b + lb / 2), world(r, a - la / 2, b + lb / 2)];
}

// ---------- Field markings, drawn on canvases ----------
// Canvas x runs along the field's length, canvas y across it.
function fieldCanvas(L, W, draw) {
  const k = Math.max(4, Math.min(24, 1024 / L)); // pixels per meter
  const c = document.createElement('canvas');
  c.width = Math.round(L * k);
  c.height = Math.max(8, Math.round(W * k));
  const g = c.getContext('2d');
  draw(g, k, c.width, c.height);
  return c;
}

function line(g, k, x0, y0, x1, y1, width = 0.12) {
  g.strokeStyle = LINE;
  g.lineWidth = Math.max(1.5, width * k);
  g.beginPath();
  g.moveTo(x0 * k, y0 * k);
  g.lineTo(x1 * k, y1 * k);
  g.stroke();
}

function box(g, k, x, y, w, h, width = 0.12) {
  g.strokeStyle = LINE;
  g.lineWidth = Math.max(1.5, width * k);
  g.strokeRect(x * k, y * k, w * k, h * k);
}

function stripes(g, w, h, base, n) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < n; i += 2) g.fillRect((i / n) * w, 0, w / n, h);
}

function drawFootball(L, W, base, { endzones = null, endzoneText = '', centerText = '' } = {}) {
  return fieldCanvas(L, W, (g, k, w, h) => {
    const s = L / (120 * YARD); // stretch to the field's real length
    const yd = (y) => y * YARD * s; // yards -> meters along the field
    stripes(g, w, h, base, 24);
    if (endzones) {
      g.fillStyle = endzones;
      g.fillRect(0, 0, yd(10) * k, h);
      g.fillRect(yd(110) * k, 0, yd(10) * k, h);
      if (endzoneText) {
        g.fillStyle = FIU_GOLD;
        g.font = `900 ${Math.min(W * 0.16, yd(6)) * k}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (const [x, rot] of [[yd(5), -Math.PI / 2], [yd(115), Math.PI / 2]]) {
          g.save();
          g.translate(x * k, h / 2);
          g.rotate(rot);
          g.fillText(endzoneText, 0, 0);
          g.restore();
        }
      }
    }
    box(g, k, 0.1, 0.1, L - 0.2, W - 0.2, 0.2);
    for (let y = 10; y <= 110; y += 5) line(g, k, yd(y), 0, yd(y), W, y === 10 || y === 110 ? 0.3 : 0.12);
    // Hash marks every yard (college hashes, 40 ft apart)
    for (let y = 11; y < 110; y++) {
      for (const hy of [W / 2 - 6.1, W / 2 + 6.1, 0.6, W - 0.6]) line(g, k, yd(y), hy - 0.3, yd(y), hy + 0.3, 0.1);
    }
    // Yard numbers
    g.fillStyle = LINE;
    g.font = `bold ${1.8 * k}px Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let y = 20; y <= 100; y += 10) {
      const n = String(y <= 60 ? y - 10 : 110 - y);
      g.fillText(n, yd(y) * k, (W * 0.18) * k);
      g.save();
      g.translate(yd(y) * k, W * 0.82 * k);
      g.rotate(Math.PI);
      g.fillText(n, 0, 0);
      g.restore();
    }
    if (centerText) {
      g.fillStyle = FIU_GOLD;
      g.font = `900 ${W * 0.22 * k}px Georgia, serif`;
      g.fillText(centerText, (L / 2) * k, (W / 2) * k);
    }
  });
}

function drawSoccer(L, W, base) {
  return fieldCanvas(L, W, (g, k, w, h) => {
    stripes(g, w, h, base, 14);
    const m = 1; // lines start 1 m inside the mapped area
    const fl = L - 2 * m;
    const fw = W - 2 * m;
    box(g, k, m, m, fl, fw);
    line(g, k, L / 2, m, L / 2, W - m);
    g.strokeStyle = LINE;
    g.lineWidth = Math.max(1.5, 0.12 * k);
    g.beginPath();
    g.arc((L / 2) * k, (W / 2) * k, 9.15 * k, 0, Math.PI * 2);
    g.stroke();
    const pw = Math.min(40.3, fw - 2);
    const gw = Math.min(18.3, fw - 4);
    for (const end of [0, 1]) {
      const x = end ? L - m : m;
      const dir = end ? -1 : 1;
      box(g, k, end ? x - 16.5 : x, W / 2 - pw / 2, 16.5, pw);
      box(g, k, end ? x - 5.5 : x, W / 2 - gw / 2, 5.5, gw);
      g.fillStyle = LINE;
      g.beginPath();
      g.arc((x + dir * 11) * k, (W / 2) * k, 0.25 * k, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      const a = Math.acos(5.5 / 9.15);
      g.arc((x + dir * 11) * k, (W / 2) * k, 9.15 * k, end ? Math.PI - a : -a, end ? Math.PI + a : a);
      g.stroke();
    }
  });
}

function drawTennis(L, W) {
  return fieldCanvas(L, W, (g, k, w, h) => {
    g.fillStyle = '#3f7d5c';
    g.fillRect(0, 0, w, h);
    const cl = Math.min(23.77, L - 1);
    const cw = Math.min(10.97, W - 0.6);
    const x0 = (L - cl) / 2;
    const y0 = (W - cw) / 2;
    g.fillStyle = '#2f62a0';
    g.fillRect(x0 * k, y0 * k, cl * k, cw * k);
    box(g, k, x0, y0, cl, cw, 0.08);
    const single = 8.23 * (cw / 10.97);
    line(g, k, x0, W / 2 - single / 2, x0 + cl, W / 2 - single / 2, 0.06);
    line(g, k, x0, W / 2 + single / 2, x0 + cl, W / 2 + single / 2, 0.06);
    const sv = 6.4 * (cl / 23.77);
    line(g, k, L / 2 - sv, W / 2 - single / 2, L / 2 - sv, W / 2 + single / 2, 0.06);
    line(g, k, L / 2 + sv, W / 2 - single / 2, L / 2 + sv, W / 2 + single / 2, 0.06);
    line(g, k, L / 2 - sv, W / 2, L / 2 + sv, W / 2, 0.06);
  });
}

function drawBasketball(L, W, base) {
  return fieldCanvas(L, W, (g, k, w, h) => {
    g.fillStyle = '#7f858c';
    g.fillRect(0, 0, w, h);
    const cl = Math.min(28, L - 1);
    const cw = Math.min(15, W - 1);
    const x0 = (L - cl) / 2;
    const y0 = (W - cw) / 2;
    g.fillStyle = base === GRASS ? '#3b5f8a' : base;
    g.fillRect(x0 * k, y0 * k, cl * k, cw * k);
    box(g, k, x0, y0, cl, cw, 0.06);
    line(g, k, L / 2, y0, L / 2, y0 + cw, 0.06);
    g.strokeStyle = LINE;
    g.lineWidth = Math.max(1.5, 0.06 * k);
    g.beginPath();
    g.arc((L / 2) * k, (W / 2) * k, 1.8 * k, 0, Math.PI * 2);
    g.stroke();
    for (const end of [0, 1]) {
      const bx = end ? x0 + cl - 1.575 : x0 + 1.575; // basket
      const dir = end ? -1 : 1;
      box(g, k, end ? x0 + cl - 5.8 : x0, W / 2 - 2.45, 5.8, 4.9, 0.06);
      g.beginPath();
      const a = Math.asin(Math.min(1, (cw / 2 - 0.9) / 6.75));
      g.arc(bx * k, (W / 2) * k, 6.75 * k, end ? Math.PI - a : -a, end ? Math.PI + a : a);
      g.stroke();
      g.beginPath();
      g.arc((bx + dir * 4.225) * k, (W / 2) * k, 1.8 * k, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

function drawVolleyball(L, W) {
  return fieldCanvas(L, W, (g, k, w, h) => {
    g.fillStyle = '#e3cf9c';
    g.fillRect(0, 0, w, h);
    const cl = Math.min(16, L - 0.5);
    const cw = Math.min(8, W - 0.5);
    g.strokeStyle = '#2f62a0';
    g.lineWidth = Math.max(1.5, 0.05 * k);
    g.strokeRect(((L - cl) / 2) * k, ((W - cw) / 2) * k, cl * k, cw * k);
  });
}

// ---------- The builder ----------
export function buildSports(areas, scene, { maxAnisotropy = 8, fences } = {}) {
  const solids = [];
  const textureCache = new Map();
  const lambert = new Map();
  const mat = (color) => {
    if (!lambert.has(color)) lambert.set(color, new THREE.MeshLambertMaterial({ color }));
    return lambert.get(color);
  };
  const add = (geometry, material, { shadow = true } = {}) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = shadow;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const textureFrom = (key, make) => {
    if (!textureCache.has(key)) {
      const t = new THREE.CanvasTexture(make());
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = maxAnisotropy;
      textureCache.set(key, t);
    }
    return textureCache.get(key);
  };

  // A flat textured rectangle lying on the ground
  function groundRect(r, y, texture) {
    const g = new THREE.PlaneGeometry(r.L, r.W);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-r.angle);
    g.translate(r.cx, y, r.cz);
    add(g, new THREE.MeshLambertMaterial({ map: texture }), { shadow: false });
  }

  // A flat outline lying on the ground
  function groundShape(pts, y, color) {
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    return add(g, mat(color), { shadow: false });
  }

  // A box placed in a rectangle's coordinates
  function boxAt(r, a, b, y0, la, h, lb, material) {
    const g = new THREE.BoxGeometry(la, h, lb);
    g.rotateY(-r.angle);
    const p = world(r, a, b);
    g.translate(p.x, y0 + h / 2, p.z);
    return add(g, material);
  }

  function pole(p, y0, h, rad, material) {
    const g = new THREE.CylinderGeometry(rad, rad * 1.2, h, 10);
    g.translate(p.x, y0 + h / 2, p.z);
    return add(g, material);
  }

  // Light poles at the corners of a field
  function lights(r, height = 22, out = 4) {
    const steel = mat('#9aa0a6');
    for (const sa of [-1, 1]) {
      for (const sb of [-1, 1]) {
        const p = world(r, sa * r.L * 0.42, sb * (r.W / 2 + out));
        pole(p, 0, height, 0.3, steel);
        boxAt({ ...r, cx: p.x, cz: p.z }, 0, 0, height, 4, 1.6, 0.8, mat('#f4f1e2'));
      }
    }
  }

  // Fences go through the shared fence kit (gates where paths cross, see-through mesh)
  const fence = (pts, height) => fences?.add(pts, { closed: true, height });
  const fenceAround = (pts, opts = {}) => fences?.addAround(pts, opts);
  const fenceRect = (r, ends, sides) => [
    world(r, -r.L / 2 - ends, -r.W / 2 - sides),
    world(r, r.L / 2 + ends, -r.W / 2 - sides),
    world(r, r.L / 2 + ends, r.W / 2 + sides),
    world(r, -r.L / 2 - ends, r.W / 2 + sides),
  ];

  // ---------- Equipment ----------
  function footballPosts(r) {
    const yellow = mat('#f2c230');
    for (const s of [-1, 1]) {
      const a = s * (r.L / 2 + 0.6);
      boxAt(r, a, 0, 0, 0.25, 3.05, 0.25, yellow);
      boxAt(r, a, 0, 3.0, 0.2, 0.2, 5.64, yellow);
      for (const b of [-2.82, 2.82]) boxAt(r, a, b, 3.05, 0.15, 6.1, 0.15, yellow);
    }
  }

  function soccerGoals(r) {
    const white = mat('#f6f6f6');
    const net = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
    for (const s of [-1, 1]) {
      const a = s * (r.L / 2 - 1);
      for (const b of [-3.66, 3.66]) boxAt(r, a, b, 0, 0.12, 2.44, 0.12, white);
      boxAt(r, a, 0, 2.38, 0.12, 0.12, 7.44, white);
      boxAt(r, a + s * 1, 0, 0, 2, 2.44, 7.32, net);
    }
  }

  function net(r, height, width) {
    const white = mat('#f2f2f2');
    for (const b of [-width / 2, width / 2]) boxAt(r, 0, b, 0, 0.1, height, 0.1, white);
    boxAt(r, 0, 0, height - 0.9, 0.02, 0.9, width, new THREE.MeshLambertMaterial({ color: '#1a1a1a', transparent: true, opacity: 0.55 }));
  }

  function hoops(r) {
    const steel = mat('#5e646b');
    for (const s of [-1, 1]) {
      const a = s * (Math.min(28, r.L - 1) / 2 - 1.2);
      boxAt(r, a + s * 1.1, 0, 0, 0.18, 3.6, 0.18, steel);
      boxAt(r, a, 0, 2.9, 0.05, 1.05, 1.8, mat('#f2f2f2'));
      const rim = new THREE.TorusGeometry(0.23, 0.02, 6, 16);
      rim.rotateX(Math.PI / 2);
      const p = world(r, a - s * 0.38, 0);
      rim.translate(p.x, 3.05, p.z);
      add(rim, mat('#e2552b'));
    }
  }

  // ---------- Baseball: the diamond at the corner where the foul lines meet ----------
  function baseball(pts, tags) {
    // The foul lines are the two longest straight edges, roughly at right angles.
    // Home plate is where they meet (OSM often cuts that corner off with a short
    // backstop edge, so extend the two lines until they cross).
    const n = pts.length;
    const edges = pts.map((a, i) => {
      const b = pts[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      return { a, b, len, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
    });
    const byLength = [...edges].sort((p, q) => q.len - p.len);
    const e1 = byLength[0];
    const e2 = byLength.find((e) => e !== e1 && Math.abs(e.dx * e1.dx + e.dz * e1.dz) < 0.5) ?? byLength[1];
    // Where the two lines cross
    const den = e1.dx * e2.dz - e1.dz * e2.dx;
    const t = den ? ((e2.a.x - e1.a.x) * e2.dz - (e2.a.z - e1.a.z) * e2.dx) / den : 0;
    const H = { x: e1.a.x + e1.dx * t, z: e1.a.z + e1.dz * t };
    // Each foul line points from home toward the far end of its edge
    const far = (e) => (Math.hypot(e.a.x - H.x, e.a.z - H.z) > Math.hypot(e.b.x - H.x, e.b.z - H.z) ? e.a : e.b);
    const f1 = far(e1);
    const f2 = far(e2);
    const l1 = Math.hypot(f1.x - H.x, f1.z - H.z);
    const l2 = Math.hypot(f2.x - H.x, f2.z - H.z);
    const fwd = { x: (f1.x - H.x) / l1 + (f2.x - H.x) / l2, z: (f1.z - H.z) / l1 + (f2.z - H.z) / l2 };
    const fl = Math.hypot(fwd.x, fwd.z) || 1;
    fwd.x /= fl;
    fwd.z /= fl;
    // The outline follows the fence, which runs a few meters outside the foul lines and
    // well behind home plate: move home in from the fence corner
    H.x += fwd.x * 12;
    H.z += fwd.z * 12;
    const side = { x: fwd.z, z: -fwd.x };
    const S = Math.max(...pts.map((p) => Math.hypot(p.x - H.x, p.z - H.z))) * 1.05;

    // Canvas covers s in [-S, S] (across) and f in [0, S] (toward center field)
    const tex = textureFrom(`baseball|${Math.round(S)}`, () => {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 512;
      const g = c.getContext('2d');
      const X = (s) => ((s + S) / (2 * S)) * 1024;
      const Y = (f) => (1 - f / S) * 512;
      const k = 1024 / (2 * S);
      g.fillStyle = GRASS;
      g.fillRect(0, 0, 1024, 512);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      for (let i = 0; i < 20; i += 2) g.fillRect(0, (i / 20) * 512, 1024, 512 / 20);
      // Infield dirt: an arc around the mound, inside the foul lines
      g.save();
      g.beginPath();
      g.moveTo(X(0), Y(-3));
      g.lineTo(X(-S - 4), Y(S + 1));
      g.lineTo(X(S + 4), Y(S + 1));
      g.closePath();
      g.clip();
      g.fillStyle = DIRT;
      g.beginPath();
      g.arc(X(0), Y(18.44), 29 * k, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // Infield grass inside the base paths
      g.fillStyle = GRASS;
      g.beginPath();
      g.moveTo(X(0), Y(3.2));
      g.lineTo(X(16.6), Y(19.4));
      g.lineTo(X(0), Y(35.6));
      g.lineTo(X(-16.6), Y(19.4));
      g.closePath();
      g.fill();
      // Mound and home plate area
      g.fillStyle = DIRT;
      for (const [f, r] of [[18.44, 2.74], [0, 3.96]]) {
        g.beginPath();
        g.arc(X(0), Y(f), r * k, 0, Math.PI * 2);
        g.fill();
      }
      // Foul lines
      g.strokeStyle = LINE;
      g.lineWidth = Math.max(2, 0.12 * k);
      g.beginPath();
      g.moveTo(X(0), Y(0));
      g.lineTo(X(-S), Y(S));
      g.moveTo(X(0), Y(0));
      g.lineTo(X(S), Y(S));
      g.stroke();
      // Bases
      g.fillStyle = '#ffffff';
      const b = 0.6 * k;
      for (const [s, f] of [[19.4, 19.4], [0, 38.8], [-19.4, 19.4], [0, 0]]) g.fillRect(X(s) - b / 2, Y(f) - b / 2, b, b);
      return c;
    });

    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.06, 0);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - H.x;
      const dz = pos.getZ(i) - H.z;
      const s = dx * side.x + dz * side.z;
      const f = dx * fwd.x + dz * fwd.z;
      uv.setXY(i, (s + S) / (2 * S), f / S);
    }
    add(g, new THREE.MeshLambertMaterial({ map: tex }), { shadow: false });

    // Pitcher's mound bump and a backstop behind home
    const mound = new THREE.SphereGeometry(2.74, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    mound.scale(1, 0.1, 1);
    mound.translate(H.x + fwd.x * 18.44, 0.06, H.z + fwd.z * 18.44);
    add(mound, mat(DIRT), { shadow: false });
    // The outline follows the outfield fence; it's taller behind home (the backstop)
    const near = (p) => Math.hypot(p.x - H.x, p.z - H.z) < 30;
    const height = (a, b) => (near(a) && near(b) ? 6 : 2.4);
    if (tags.barrier === 'fence') fence(pts, height);
    else fenceAround(pts, { height, avoid: otherFields(pts) });
  }

  // ---------- Stands ----------
  // A sloped grandstand along one side of a field: seats rise from `inner` to `outer`
  // meters away from the field's center line. side = +1 or -1 (which side), along = length.
  const seatTex = textureFrom('seats', () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    for (let y = 0; y < 256; y += 16) {
      g.fillStyle = (y / 16) % 2 ? '#8d939a' : '#a9afb6';
      g.fillRect(0, y, 256, 16);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(0, y + 13, 256, 3);
    }
    g.fillStyle = '#c9cdd2'; // aisle
    g.fillRect(120, 0, 16, 256);
    return c;
  });
  seatTex.wrapS = seatTex.wrapT = THREE.RepeatWrapping;
  const seatMat = new THREE.MeshLambertMaterial({ map: seatTex, side: THREE.DoubleSide });

  function grandstand(r, axis, side, inner, outer, along, height, frontHeight = 1.4) {
    // Work in the field's coordinates: "across" is b (or a when axis = 'end')
    const P = (along0, across, y) => {
      const p = axis === 'side' ? world(r, along0, side * across) : world(r, side * across, along0);
      return [p.x, y, p.z];
    };
    const a0 = -along / 2;
    const a1 = along / 2;
    const depth = outer - inner;
    const rows = depth / 0.9;
    const pos = [];
    const uv = [];
    const quad = (p1, p2, p3, p4, uvq) => {
      pos.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
      uv.push(...uvq[0], ...uvq[1], ...uvq[2], ...uvq[0], ...uvq[2], ...uvq[3]);
    };
    // Seating slope
    quad(P(a0, inner, frontHeight), P(a1, inner, frontHeight), P(a1, outer, height), P(a0, outer, height), [[0, 0], [along / 12, 0], [along / 12, rows / 16], [0, rows / 16]]);
    const seat = new THREE.BufferGeometry();
    seat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    seat.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    seat.computeVertexNormals();
    add(seat, seatMat);

    // Concrete back and ends, and a blue wall along the front
    const walls = [];
    const wq = (p1, p2, p3, p4) => walls.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
    wq(P(a0, outer, 0), P(a1, outer, 0), P(a1, outer, height + 1.2), P(a0, outer, height + 1.2)); // back wall
    for (const a of [a0, a1]) {
      walls.push(...P(a, inner, 0), ...P(a, outer, 0), ...P(a, outer, height), ...P(a, inner, 0), ...P(a, outer, height), ...P(a, inner, frontHeight));
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3));
    wg.computeVertexNormals();
    add(wg, new THREE.MeshLambertMaterial({ color: '#e7e5e0', side: THREE.DoubleSide }));
    const front = [];
    front.push(...P(a0, inner, 0), ...P(a1, inner, 0), ...P(a1, inner, frontHeight), ...P(a0, inner, 0), ...P(a1, inner, frontHeight), ...P(a0, inner, frontHeight));
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(front, 3));
    fg.computeVertexNormals();
    add(fg, new THREE.MeshLambertMaterial({ color: '#1d2c5e', side: THREE.DoubleSide }));

    // Its footprint blocks the player
    const corners = [P(a0, inner, 0), P(a1, inner, 0), P(a1, outer, 0), P(a0, outer, 0)].map(([x, , z]) => ({ x, z }));
    solids.push(corners);
    return { P, a0, a1 };
  }

  // Room between a field's edge and the stadium outline, on each side
  function roomAround(r, outline) {
    let a0 = 0;
    let a1 = 0;
    let b0 = 0;
    let b1 = 0;
    for (const p of outline) {
      const dx = p.x - r.cx;
      const dz = p.z - r.cz;
      const a = dx * Math.cos(r.angle) + dz * Math.sin(r.angle);
      const b = -dx * Math.sin(r.angle) + dz * Math.cos(r.angle);
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    return { endMinus: -a0 - r.L / 2, endPlus: a1 - r.L / 2, sideMinus: -b0 - r.W / 2, sidePlus: b1 - r.W / 2 };
  }

  function bigStadium(outline, field) {
    const r = minRect(field.pts);
    const room = roomAround(r, outline);
    let tallest = null;
    // Grandstands along both sidelines
    for (const [side, space] of [[1, room.sidePlus], [-1, room.sideMinus]]) {
      if (space < 12) continue;
      const inner = r.W / 2 + 6;
      const outer = r.W / 2 + Math.min(space - 3, 40);
      const height = 2 + (outer - inner) * 0.5;
      const along = Math.min(r.L * 0.95, r.L + Math.min(room.endMinus, room.endPlus));
      const stand = grandstand(r, 'side', side, inner, outer, along, height);
      if (!tallest || height > tallest.height) tallest = { side, outer, height, along, stand };
    }
    // Seats behind one end zone, the scoreboard at the other
    const seatsEnd = room.endMinus > room.endPlus ? -1 : 1;
    const endSpace = Math.max(room.endMinus, room.endPlus);
    if (endSpace > 14) {
      const inner = r.L / 2 + 6;
      const outer = r.L / 2 + Math.min(endSpace - 3, 22);
      grandstand(r, 'end', seatsEnd, inner, outer, r.W + 8, 2 + (outer - inner) * 0.45);
    }
    const sb = -seatsEnd * (r.L / 2 + Math.min(Math.min(room.endMinus, room.endPlus) - 2, 14));
    for (const b of [-5, 5]) boxAt(r, sb, b, 0, 0.6, 10, 0.6, mat('#7c8288'));
    const board = boxAt(r, sb, 0, 10, 1, 8, 18, mat('#1b1d22'));
    board.castShadow = true;
    const screen = new THREE.PlaneGeometry(17, 7);
    screen.rotateY((seatsEnd > 0 ? Math.PI / 2 : -Math.PI / 2) - r.angle); // facing the field
    const sp = world(r, sb + seatsEnd * 0.52, 0);
    screen.translate(sp.x, 14, sp.z);
    add(screen, new THREE.MeshBasicMaterial({ map: textureFrom('scoreboard', () => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 210;
      const g = c.getContext('2d');
      g.fillStyle = FIU_BLUE;
      g.fillRect(0, 0, 512, 210);
      g.fillStyle = FIU_GOLD;
      g.font = '900 110px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FIU', 256, 90);
      g.fillStyle = '#ffffff';
      g.font = 'bold 34px Arial, sans-serif';
      g.fillText('PANTHERS', 256, 170);
      return c;
    }) }), { shadow: false });

    // Press box on top of the taller side
    if (tallest) {
      boxAt(r, 0, tallest.side * (tallest.outer - 3.5), tallest.height, Math.min(60, tallest.along * 0.55), 8, 7, mat('#f1f1ee'));
      const glass = new THREE.PlaneGeometry(Math.min(58, tallest.along * 0.53), 4);
      glass.rotateY(-r.angle + (tallest.side > 0 ? Math.PI : 0));
      const gp = world(r, 0, tallest.side * (tallest.outer - 7.05));
      glass.translate(gp.x, tallest.height + 4.5, gp.z);
      add(glass, new THREE.MeshPhongMaterial({ color: '#3f8fa0', shininess: 90, side: THREE.DoubleSide }), { shadow: false });
      // Stadium lights at the ends of the sideline stands
      const steel = mat('#9aa0a6');
      for (const s of [-1, 1]) {
        for (const a of [-1, 1]) {
          const p = world(r, a * (r.L / 2), s * (r.W / 2 + Math.min((s > 0 ? room.sidePlus : room.sideMinus) - 2, 40)));
          pole(p, 0, tallest.height + 22, 0.5, steel);
          boxAt({ ...r, cx: p.x, cz: p.z }, 0, 0, tallest.height + 22, 7, 3, 1, mat('#f4f1e2'));
        }
      }
    }
  }

  function smallStadium(outline, field) {
    const r = minRect(field.pts);
    const room = roomAround(r, outline);
    const side = room.sidePlus >= room.sideMinus ? 1 : -1;
    const space = Math.max(room.sidePlus, room.sideMinus);
    if (space > 6) {
      const inner = r.W / 2 + 3;
      const outer = r.W / 2 + Math.min(space - 1, 14);
      grandstand(r, 'side', side, inner, outer, r.L * 0.6, 1 + (outer - inner) * 0.45, 1);
    }
  }

  // ---------- Go through the areas ----------
  const stadiums = areas.filter((a) => a.tags.leisure === 'stadium');
  const pitches = areas.filter((a) => a.tags.leisure === 'pitch');
  const otherFields = (pts) => pitches.filter((p) => p.pts !== pts).map((p) => p.pts);
  for (const s of stadiums) if (s.tags.barrier === 'fence') fence(s.pts);
  const inStadium = (x, z) => stadiums.some((s) => pointInPolygon(x, z, s.pts));
  const tennis = [];

  // Ground: parks and woods, then stadium grounds, then fields on top
  const treeSpots = [];
  for (const { tags, pts } of areas) {
    if (tags.leisure === 'pitch' || tags.leisure === 'stadium') continue;
    const wood = tags.natural === 'wood';
    groundShape(pts, 0.02, wood ? '#3d7333' : '#6aa64f');
    if (wood) {
      // Trees scattered through the woods (the same every time)
      let s = Math.abs(Math.round(pts[0].x * 31 + pts[0].z * 17)) || 1;
      const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const xs = pts.map((p) => p.x);
      const zs = pts.map((p) => p.z);
      const want = Math.min(700, Math.floor(polygonArea(pts) / 70));
      for (let i = 0, tries = 0; i < want && tries < want * 4; tries++) {
        const x = Math.min(...xs) + rand() * (Math.max(...xs) - Math.min(...xs));
        const z = Math.min(...zs) + rand() * (Math.max(...zs) - Math.min(...zs));
        if (!pointInPolygon(x, z, pts)) continue;
        treeSpots.push({ x, z, h: 6 + rand() * 6, r: 2.2 + rand() * 2 });
        i++;
      }
    }
  }
  for (const { pts } of stadiums) groundShape(pts, 0.03, '#b9b6ae');

  for (const { tags, pts } of pitches) {
    try {
      const sport = sportOf(tags);
      const base = surfaceColor(tags);
      if (sport === 'baseball') {
        baseball(pts, tags);
        continue;
      }
      const r = minRect(pts);
      const inBigStadium = stadiums.some((s) => Number(s.tags.capacity) >= 10000 && pointInPolygon(r.cx, r.cz, s.pts));
      let tex;
      if (sport === 'football') {
        tex = inBigStadium
          ? textureFrom(`fb-stadium|${Math.round(r.L)}|${Math.round(r.W)}`, () => drawFootball(r.L, r.W, base, { endzones: FIU_BLUE, endzoneText: 'PAWS UP', centerText: 'FIU' }))
          : textureFrom(`fb|${Math.round(r.L)}|${Math.round(r.W)}|${base}`, () => drawFootball(r.L, r.W, base));
      } else if (sport === 'soccer') tex = textureFrom(`soc|${Math.round(r.L)}|${Math.round(r.W)}|${base}`, () => drawSoccer(r.L, r.W, base));
      else if (sport === 'tennis') tex = textureFrom(`ten|${Math.round(r.L)}|${Math.round(r.W)}`, () => drawTennis(r.L, r.W));
      else if (sport === 'basketball') tex = textureFrom(`bb|${Math.round(r.L)}|${Math.round(r.W)}|${base}`, () => drawBasketball(r.L, r.W, base));
      else if (sport === 'volleyball') tex = textureFrom(`vb|${Math.round(r.L)}|${Math.round(r.W)}`, () => drawVolleyball(r.L, r.W));

      if (tex) groundRect(r, 0.06, tex);
      else groundShape(pts, 0.06, base);

      if (sport === 'football') footballPosts(r);
      if (sport === 'soccer') soccerGoals(r);
      if (sport === 'tennis') net(r, 1.07, Math.min(12.8, r.W + 1));
      if (sport === 'volleyball') net(r, 2.43, Math.min(10, r.W + 1));
      if (sport === 'basketball') hoops(r);
      if (tags.lit === 'yes' && (sport === 'football' || sport === 'soccer')) lights(r);
      // Fences: football and soccer fields get one a few meters out (not inside stadiums,
      // which have stands and their own fence); tennis courts are fenced in groups below
      if (tags.barrier === 'fence') fence(pts);
      else if ((sport === 'football' || sport === 'soccer') && !inStadium(r.cx, r.cz)) fenceAround(fenceRect(r, 6, 3.5), { avoid: otherFields(pts) });
      else if (sport === 'tennis') tennis.push(r);
    } catch (err) {
      console.warn('Skipped a sports field:', err);
    }
  }

  // Stands: the biggest field inside each stadium outline
  for (const s of stadiums) {
    try {
      const inside = pitches.filter((p) => {
        const c = centroid(p.pts);
        return pointInPolygon(c.x, c.z, s.pts);
      });
      if (!inside.length) continue;
      const field = inside.reduce((a, b) => (polygonArea(b.pts) > polygonArea(a.pts) ? b : a));
      if (Number(s.tags.capacity) >= 10000) bigStadium(s.pts, field);
      else smallStadium(s.pts, field);
    } catch (err) {
      console.warn(`Skipped stands for ${s.tags.name}:`, err);
    }
  }

  // Tennis: courts side by side share one fence around the group
  const groups = [];
  for (const r of tennis) {
    const g = groups.find((g) => g.some((o) => Math.hypot(o.cx - r.cx, o.cz - r.cz) < 30 && Math.abs(Math.sin(o.angle - r.angle)) < 0.17));
    if (g) g.push(r);
    else groups.push([r]);
  }
  for (const g of groups) {
    try {
      const corners = g.flatMap((r) => fenceRect(r, 6.4, 3.7));
      fenceAround(fenceRect(minRect(corners), 0, 0), { avoid: [] });
    } catch (err) {
      console.warn('Skipped a tennis fence:', err);
    }
  }

  // Trees, all drawn together
  if (treeSpots.length) {
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.35, 1, 6), mat('#6b4f35'), treeSpots.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat('#2f6b2a'), treeSpots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    treeSpots.forEach((t, i) => {
      m.compose(new THREE.Vector3(t.x, t.h * 0.3, t.z), q, new THREE.Vector3(1, t.h * 0.6, 1));
      trunks.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(t.x, t.h * 0.7, t.z), q, new THREE.Vector3(t.r, t.r * 0.85, t.r));
      crowns.setMatrixAt(i, m);
    });
    crowns.castShadow = true;
    scene.add(trunks, crowns);
  }

  return solids;
}
