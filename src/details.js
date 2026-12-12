// Street-level detail from OpenStreetMap: every mapped tree, street lamp, bench, bus stop,
// fountain, flagpole, crosswalk and traffic light, plus parking lots (with parked cars),
// lane lines on the roads, grass and flower beds, and bridge decks.
// Things are placed where the map puts them; only what the map can't say (which trees
// are palms, which way a bench faces, car colors) is filled in, the same way every time.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointInPolygon } from './geo.js';
import { minRect } from './sports.js';

const CELL = 16;

// ---------- Small helpers ----------
function hash(n) {
  let x = Math.imul(Number(n) | 0 || 1, 2654435761) ^ 0x5bd1e995;
  x = Math.imul(x ^ (x >>> 15), 2246822519);
  x = Math.imul(x ^ (x >>> 13), 3266489917);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function seeded(seed) {
  let s = Math.floor(hash(seed) * 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });

function canvasTexture(w, h, draw, maxAnisotropy, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAnisotropy;
  return t;
}

function shapeGeometry(pts, y) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z))));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

// Roads and paths as segments with a width, to ask "how far to the pavement from here?"
function pavementGrid(lines) {
  const cells = new Map();
  const key = (i, j) => `${i},${j}`;
  for (const line of lines) {
    for (let k = 0; k < line.pts.length - 1; k++) {
      const a = line.pts[k];
      const b = line.pts[k + 1];
      const seg = { a, b, half: line.width / 2, line };
      for (let i = Math.floor(Math.min(a.x, b.x) / CELL); i <= Math.floor(Math.max(a.x, b.x) / CELL); i++) {
        for (let j = Math.floor(Math.min(a.z, b.z) / CELL); j <= Math.floor(Math.max(a.z, b.z) / CELL); j++) {
          if (!cells.has(key(i, j))) cells.set(key(i, j), []);
          cells.get(key(i, j)).push(seg);
        }
      }
    }
  }
  // The closest segment: distance to its center line and to its edge
  function nearest(x, z, filter = null) {
    let best = null;
    const ci = Math.floor(x / CELL);
    const cj = Math.floor(z / CELL);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const s of cells.get(key(i, j)) ?? []) {
          if (filter && !filter(s.line)) continue;
          const dx = s.b.x - s.a.x;
          const dz = s.b.z - s.a.z;
          const l2 = dx * dx + dz * dz || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / l2));
          const px = s.a.x + t * dx;
          const pz = s.a.z + t * dz;
          const d = Math.hypot(px - x, pz - z);
          if (!best || d - s.half < best.edge) best = { d, edge: d - s.half, seg: s, px, pz, dir: Math.atan2(dz, dx) };
        }
      }
    }
    return best;
  }
  return { nearest };
}

// One instanced mesh from a list of { x, y, z, rot, sx, sy, sz, color }
function instanced(scene, geometry, material, list, { shadow = false } = {}) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, list.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  list.forEach((it, i) => {
    q.setFromAxisAngle(up, it.rot ?? 0);
    m.compose(new THREE.Vector3(it.x, it.y ?? 0, it.z), q, new THREE.Vector3(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1));
    mesh.setMatrixAt(i, m);
    if (it.color) mesh.setColorAt(i, color.set(it.color));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// A merged geometry from boxes given as [w, h, d, x, y, z]
function boxes(list) {
  return mergeGeometries(
    list.map(([w, h, d, x, y, z]) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      return g;
    })
  );
}

// ---------- Tree shapes ----------
// Palm fronds: strips that rise, then droop, around the top of the trunk (origin)
function palmCrown() {
  const pos = [];
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + (i % 2) * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const lift = i % 2 ? 0.7 : 0.35;
    let prev = null;
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      const r = t * 3.3;
      const y = lift * t - 2.0 * t * t;
      const w = 0.62 * Math.sin(Math.PI * Math.min(0.95, t * 0.9 + 0.08));
      const mid = [ca * r, y + 0.1, sa * r];
      const left = [ca * r - sa * w, y - 0.12 * w, sa * r + ca * w];
      const right = [ca * r + sa * w, y - 0.12 * w, sa * r - ca * w];
      if (prev) pos.push(...prev.left, ...left, ...prev.mid, ...prev.mid, ...left, ...mid, ...prev.mid, ...mid, ...prev.right, ...prev.right, ...mid, ...right);
      prev = { left, mid, right };
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function leafyCrown() {
  const parts = [
    [1, 0, 0, 0],
    [0.78, 0.62, -0.25, 0.3],
    [0.72, -0.55, -0.15, -0.38],
    [0.66, 0.05, 0.42, 0.1],
  ].map(([r, x, y, z]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.translate(x, y, z);
    return g;
  });
  return mergeGeometries(parts);
}

// ---------- Flags ----------
function flagTexture(kind, maxAnisotropy) {
  return canvasTexture(240, 144, (g, w, h) => {
    if (kind === 'us') {
      for (let i = 0; i < 13; i++) {
        g.fillStyle = i % 2 ? '#ffffff' : '#b22234';
        g.fillRect(0, (i * h) / 13, w, h / 13 + 1);
      }
      g.fillStyle = '#3c3b6e';
      g.fillRect(0, 0, w * 0.4, (h * 7) / 13);
      g.fillStyle = '#ffffff';
      for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) g.fillRect(6 + c * 15 + (r % 2) * 7, 5 + r * 8.2, 3, 3);
    } else if (kind === 'florida') {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#c8102e';
      g.lineWidth = 22;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, h);
      g.moveTo(w, 0);
      g.lineTo(0, h);
      g.stroke();
      g.fillStyle = '#e8c35a';
      g.beginPath();
      g.arc(w / 2, h / 2, 22, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = '#081e3f';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c9972f';
      g.font = 'bold 74px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FIU', w / 2, h / 2 + 4);
    }
  }, maxAnisotropy, false);
}

// ---------- The builder ----------
export function buildDetails(d, scene, ctx) {
  const { roads = [], paths = [], isInside = () => false, water = [], pitches = [], fences, maxAnisotropy = 8 } = ctx;
  const solids = [];
  const pave = pavementGrid([...roads, ...paths]);
  const roadsOnly = pavementGrid(roads);
  const inWater = (x, z) => water.some((w) => pointInPolygon(x, z, w));
  const inField = (x, z) => pitches.some((p) => pointInPolygon(x, z, p));
  const octagon = (x, z, r) => Array.from({ length: 8 }, (_, i) => ({ x: x + Math.cos((i * Math.PI) / 4) * r, z: z + Math.sin((i * Math.PI) / 4) * r }));
  const boxOutline = (x, z, rot, w, l) => {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // local x = width, local z = length; rotation about y like three.js
    return [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]].map(([a, b]) => ({ x: x + a * c + b * s, z: z - a * s + b * c }));
  };
  // Turn so local +z points from (x, z) toward (tx, tz)
  const facing = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

  // ---- Grass and flower beds (under everything else) ----
  const grassGeoms = d.grass.map((pts) => shapeGeometry(pts, 0.015));
  if (grassGeoms.length) scene.add(Object.assign(new THREE.Mesh(mergeGeometries(grassGeoms), lambert('#6aab4a')), { receiveShadow: true }));
  if (d.flowerbeds.length) {
    const tex = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#4f8a35';
      g.fillRect(0, 0, 128, 128);
      const rand = seeded(7);
      const colors = ['#e8475f', '#f2c230', '#f07ab8', '#ffffff', '#e86a2c'];
      for (let i = 0; i < 260; i++) {
        g.fillStyle = colors[i % colors.length];
        g.beginPath();
        g.arc(rand() * 128, rand() * 128, 1.5 + rand() * 2, 0, Math.PI * 2);
        g.fill();
      }
    }, maxAnisotropy);
    const geoms = d.flowerbeds.map((pts) => {
      const g = shapeGeometry(pts, 0.14);
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
      return g;
    });
    scene.add(Object.assign(new THREE.Mesh(mergeGeometries(geoms), lambert('#ffffff', { map: tex })), { receiveShadow: true }));
  }

  // ---- Parking lots: asphalt with painted stalls, and parked cars ----
  const STALL_W = 2.75;
  const MODULE = 18; // stall row (5.5) + aisle (7) + stall row (5.5)
  const lotTex = canvasTexture(64, 416, (g, w, h) => {
    g.fillStyle = '#55585d';
    g.fillRect(0, 0, w, h);
    const rand = seeded(3);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},0.05)`;
      g.fillRect(rand() * w, rand() * h, 2, 2);
    }
    g.fillStyle = '#ecebe4';
    const m = h / MODULE;
    g.fillRect(0, 0, 3, 5.5 * m); // stall dividers
    g.fillRect(0, 12.5 * m, 3, 5.5 * m);
    g.fillRect(0, 0, w, 2); // back lines
  }, maxAnisotropy);
  const lotGeoms = [];
  const plainLots = [];
  const cars = [];
  const CAR_COLORS = ['#f2f2f2', '#c9ccd0', '#1c1d20', '#5d6268', '#8b1e22', '#1d3f73', '#2b2f36', '#cbb89a', '#e6e6e6', '#7d8a96'];
  for (const lot of d.parking) {
    const { pts, tags, id } = lot;
    try {
      if (tags.surface === 'grass') {
        plainLots.push(shapeGeometry(pts, 0.05));
        continue;
      }
      const r = minRect(pts);
      const c = Math.cos(r.angle);
      const s = Math.sin(r.angle);
      const g = shapeGeometry(pts, 0.07);
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const dx = p.getX(i) - r.cx;
        const dz = p.getZ(i) - r.cz;
        const a = dx * c + dz * s; // along the rows
        const b = -dx * s + dz * c; // across them
        uv.setXY(i, (a + r.L / 2) / STALL_W, (b + r.W / 2) / MODULE);
      }
      lotGeoms.push(g);

      // Cars in the stalls (not on the driving lanes the map shows, not in buildings)
      const rand = seeded(id);
      const fill = 0.55 + rand() * 0.3;
      for (let b0 = -r.W / 2; b0 < r.W / 2; b0 += MODULE) {
        for (const band of [b0 + 2.75, b0 + 15.25]) {
          for (let a = -r.L / 2 + STALL_W / 2; a < r.L / 2; a += STALL_W) {
            if (rand() > fill) continue;
            const x = r.cx + a * c - band * s;
            const z = r.cz + a * s + band * c;
            const rot = Math.atan2(-s, c) + (rand() > 0.5 ? 0 : Math.PI); // nose toward the aisle or not
            const outline = boxOutline(x, z, rot, 1.9, 4.5);
            if (!outline.every((q) => pointInPolygon(q.x, q.z, pts))) continue;
            const near = pave.nearest(x, z);
            if (near && near.edge < 2.6) continue;
            if (isInside(x, z)) continue;
            cars.push({ x, z, rot, color: CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)] });
            solids.push(outline);
          }
        }
      }
    } catch {
      /* odd outline: skip */
    }
  }
  if (lotGeoms.length) scene.add(Object.assign(new THREE.Mesh(mergeGeometries(lotGeoms), lambert('#ffffff', { map: lotTex })), { receiveShadow: true }));
  if (plainLots.length) scene.add(Object.assign(new THREE.Mesh(mergeGeometries(plainLots), lambert('#7a9a55')), { receiveShadow: true }));
  if (cars.length) {
    const body = boxes([[1.84, 0.62, 4.5, 0, 0.55, 0], [1.7, 0.18, 4.3, 0, 0.92, 0]]);
    const cabin = boxes([[1.62, 0.55, 2.3, 0, 1.28, -0.25]]);
    const wheels = mergeGeometries(
      [[-0.86, 1.45], [0.86, 1.45], [-0.86, -1.45], [0.86, -1.45]].map(([x, z]) => {
        const g = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
        g.rotateZ(Math.PI / 2);
        g.translate(x, 0.34, z);
        return g;
      })
    );
    instanced(scene, body, lambert('#ffffff'), cars, { shadow: true });
    instanced(scene, cabin, new THREE.MeshPhongMaterial({ color: '#1e2a33', shininess: 90, specular: '#88a0b0' }), cars.map((c) => ({ ...c, color: null })));
    instanced(scene, wheels, lambert('#141414'), cars.map((c) => ({ ...c, color: null })));
  }

  // ---- Lane lines on the roads ----
  const yellow = [];
  const white = [];
  function strip(out, pts, offset, width, y, dash = 0, gap = 0) {
    let travelled = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const pieces = [];
      if (!dash) pieces.push([0, len]);
      else {
        const period = dash + gap;
        let t = -(travelled % period);
        for (; t < len; t += period) {
          const t0 = Math.max(0, t);
          const t1 = Math.min(len, t + dash);
          if (t1 > t0) pieces.push([t0, t1]);
        }
      }
      for (const [t0, t1] of pieces) {
        const p0 = { x: a.x + ux * t0 + nx * offset, z: a.z + uz * t0 + nz * offset };
        const p1 = { x: a.x + ux * t1 + nx * offset, z: a.z + uz * t1 + nz * offset };
        const hx = nx * (width / 2);
        const hz = nz * (width / 2);
        out.push(p0.x + hx, y, p0.z + hz, p1.x + hx, y, p1.z + hz, p0.x - hx, y, p0.z - hz);
        out.push(p0.x - hx, y, p0.z - hz, p1.x + hx, y, p1.z + hz, p1.x - hx, y, p1.z - hz);
      }
      travelled += len;
    }
  }
  for (const road of roads) {
    const kind = road.tags?.highway;
    if (!['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk'].includes(kind)) continue;
    const oneway = road.tags.oneway === 'yes';
    const big = ['primary', 'secondary', 'trunk', 'tertiary'].includes(kind);
    if (!oneway) {
      if (kind === 'primary' || kind === 'secondary' || kind === 'trunk') {
        strip(yellow, road.pts, 0.12, 0.12, 0.09);
        strip(yellow, road.pts, -0.12, 0.12, 0.09);
      } else strip(yellow, road.pts, 0, 0.13, 0.09, 3, 6);
    } else if (big) strip(white, road.pts, 0, 0.13, 0.09, 3, 9); // lanes in one direction
    if (big) {
      strip(white, road.pts, road.width / 2 - 0.45, 0.13, 0.09);
      strip(white, road.pts, -road.width / 2 + 0.45, 0.13, 0.09);
    }
  }
  const lineMesh = (pos, color) => {
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, lambert(color, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 })));
  };
  lineMesh(yellow, '#e8bd2c');
  lineMesh(white, '#efefea');

  // ---- Crosswalks ----
  const zebraTex = canvasTexture(128, 16, (g) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = '#f1f1ec';
      g.fillRect(i * 16 + 3, 0, 10, 16);
    }
  }, maxAnisotropy, false);
  const zebras = [];
  for (const c of d.crossings) {
    if (c.tags.crossing === 'unmarked' || c.tags.crossing === 'no') continue;
    const near = roadsOnly.nearest(c.x, c.z);
    if (!near || near.d > 3) continue;
    // Stripes run with the traffic, laid across the whole road
    zebras.push({ x: near.px, y: 0.135, z: near.pz, rot: -near.dir, sx: 3, sz: near.seg.half * 2 });
  }
  {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    g.rotateY(Math.PI / 2); // texture stripes across the road's width
    instanced(scene, g, lambert('#ffffff', { map: zebraTex, transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -2 }), zebras);
  }

  // ---- Trees ----
  const palms = [];
  const leafy = [];
  const addTree = (x, z, seed, { palm = null, height = null } = {}) => {
    if (isInside(x, z) || inWater(x, z) || inField(x, z)) return;
    const near = pave.nearest(x, z);
    if (near && near.edge < 0.3 && !palm) return; // a tree in the middle of a path: skip it
    const rand = seeded(seed);
    const isPalm = palm ?? rand() < 0.45;
    if (isPalm) {
      const h = height ?? 7 + rand() * 7;
      palms.push({ x, z, h, rot: rand() * Math.PI * 2, s: 0.8 + rand() * 0.45, lean: (rand() - 0.5) * 0.12 });
    } else {
      const h = height ?? 6 + rand() * 5;
      leafy.push({ x, z, h, rot: rand() * Math.PI * 2, r: 2.2 + rand() * 1.8, shade: rand() });
    }
    solids.push(octagon(x, z, isPalm ? 0.28 : 0.35));
  };
  for (const t of d.trees) addTree(t.x, t.z, t.id, { palm: t.tags?.leaf_type === 'broadleaved' ? false : null });
  for (const row of d.treeRows) {
    for (let i = 0; i < row.length - 1; i++) {
      const a = row[i];
      const b = row[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let t = 0; t < len; t += 8) addTree(a.x + ((b.x - a.x) * t) / len, a.z + ((b.z - a.z) * t) / len, Math.round(a.x * 13 + t * 7));
    }
  }
  for (const t of ctx.extraTrees ?? []) addTree(t.x, t.z, Math.round(t.x * 31 + t.z * 7), { palm: t.palm, height: t.h });

  const trunkGeo = new THREE.CylinderGeometry(0.17, 0.26, 1, 7);
  trunkGeo.translate(0, 0.5, 0);
  instanced(scene, trunkGeo, lambert('#8a7560'), palms.map((p) => ({ x: p.x, z: p.z, sy: p.h, sx: p.s, sz: p.s })), { shadow: true });
  instanced(
    scene,
    palmCrown(),
    lambert('#ffffff', { side: THREE.DoubleSide }),
    palms.map((p) => ({ x: p.x, y: p.h, z: p.z, rot: p.rot, sx: p.s, sy: p.s, sz: p.s, color: p.h > 11 ? '#3f7f2f' : '#4c8a34' })),
    { shadow: true }
  );
  const leafTrunk = new THREE.CylinderGeometry(0.22, 0.34, 1, 7);
  leafTrunk.translate(0, 0.5, 0);
  instanced(scene, leafTrunk, lambert('#6b5038'), leafy.map((t) => ({ x: t.x, z: t.z, sy: t.h * 0.55 })), { shadow: true });
  instanced(
    scene,
    leafyCrown(),
    lambert('#ffffff', { flatShading: true }),
    leafy.map((t) => ({
      x: t.x,
      y: t.h * 0.68,
      z: t.z,
      rot: t.rot,
      sx: t.r,
      sy: t.r * 0.78,
      sz: t.r,
      color: t.shade < 0.33 ? '#3a7430' : t.shade < 0.66 ? '#47843a' : '#558f3f',
    })),
    { shadow: true }
  );

  // ---- Street lamps ----
  const lamps = [...d.lamps, ...(ctx.extraLamps ?? [])].filter((l) => !isInside(l.x, l.z));
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.11, 1, 8);
  poleGeo.translate(0, 0.5, 0);
  instanced(scene, poleGeo, lambert('#2c3034'), lamps.map((l) => ({ x: l.x, z: l.z, sy: 5.2 })), { shadow: true });
  const headGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.28, 0.18, 0.5, 8).translate(0, 5.45, 0),
    new THREE.ConeGeometry(0.36, 0.25, 8).translate(0, 5.82, 0),
  ]);
  instanced(scene, headGeo, lambert('#fff3cf', { emissive: '#ffe6a6', emissiveIntensity: 0.55 }), lamps.map((l) => ({ x: l.x, z: l.z })));
  for (const l of lamps) solids.push(octagon(l.x, l.z, 0.15));

  // ---- Benches (facing the nearest path) ----
  const benchGeo = boxes([
    [1.8, 0.06, 0.45, 0, 0.45, 0],
    [1.8, 0.38, 0.05, 0, 0.72, -0.21],
    [0.06, 0.45, 0.45, -0.8, 0.225, 0],
    [0.06, 0.45, 0.45, 0.8, 0.225, 0],
  ]);
  const benches = d.benches.map((b) => {
    const near = pave.nearest(b.x, b.z);
    return { x: b.x, z: b.z, rot: near && near.d > 0.2 ? facing(b.x, b.z, near.px, near.pz) : 0 };
  });
  instanced(scene, benchGeo, lambert('#8a5a35'), benches, { shadow: true });

  // ---- Picnic tables ----
  const tableGeo = boxes([
    [1.9, 0.06, 0.8, 0, 0.75, 0],
    [1.9, 0.05, 0.3, 0, 0.45, 0.65],
    [1.9, 0.05, 0.3, 0, 0.45, -0.65],
    [0.08, 0.75, 1.6, -0.75, 0.375, 0],
    [0.08, 0.75, 1.6, 0.75, 0.375, 0],
  ]);
  instanced(scene, tableGeo, lambert('#7d5634'), d.picnic.map((p) => ({ x: p.x, z: p.z, rot: hash(Math.round(p.x * 10)) * Math.PI })), { shadow: true });

  // ---- Bike racks ----
  const rackGeo = mergeGeometries(
    [-1.2, -0.4, 0.4, 1.2].map((x) => {
      const g = new THREE.TorusGeometry(0.38, 0.03, 6, 16, Math.PI);
      g.translate(x, 0.05, 0);
      return g;
    })
  );
  instanced(scene, rackGeo, lambert('#9aa0a6'), d.bikeRacks.map((b) => {
    const near = pave.nearest(b.x, b.z);
    return { x: b.x, z: b.z, rot: near ? -near.dir : 0 };
  }));

  // ---- Bus stops: a blue sign, and a shelter with a bench where none is mapped ----
  const signs = [];
  const shelters = [];
  for (const b of d.busStops) {
    const near = roadsOnly.nearest(b.x, b.z);
    const rot = near && near.d > 0.2 ? facing(b.x, b.z, near.px, near.pz) : 0;
    signs.push({ x: b.x, z: b.z, rot });
    const mapped = d.shelters.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < 15);
    if (!mapped) {
      // set back from the curb, opening toward the road
      const bx = b.x - Math.sin(rot) * 1.5;
      const bz = b.z - Math.cos(rot) * 1.5;
      shelters.push({ x: bx, z: bz, rot });
      solids.push(boxOutline(bx, bz - 0, rot, 3.6, 0.3).map((p) => ({ x: p.x - Math.sin(rot) * 0.8, z: p.z - Math.cos(rot) * 0.8 })));
    }
  }
  const signPole = new THREE.CylinderGeometry(0.04, 0.04, 2.7, 6).translate(0, 1.35, 0);
  instanced(scene, signPole, lambert('#9aa0a6'), signs);
  instanced(scene, boxes([[0.5, 0.4, 0.04, 0, 2.5, 0]]), lambert('#1f5fb0'), signs);
  instanced(scene, boxes([[3.8, 0.1, 1.9, 0, 2.55, 0], [0.08, 2.5, 0.08, -1.8, 1.25, -0.8], [0.08, 2.5, 0.08, 1.8, 1.25, -0.8], [0.08, 2.5, 0.08, -1.8, 1.25, 0.8], [0.08, 2.5, 0.08, 1.8, 1.25, 0.8], [3.2, 0.06, 0.4, 0, 0.45, -0.55]]), lambert('#8d949b'), shelters, { shadow: true });
  instanced(scene, boxes([[3.6, 2.0, 0.04, 0, 1.4, -0.8]]), new THREE.MeshPhongMaterial({ color: '#bfe0ea', transparent: true, opacity: 0.35, shininess: 90 }), shelters);

  // ---- Traffic lights ----
  const signals = d.signals.map((s) => {
    const near = roadsOnly.nearest(s.x, s.z);
    return { x: s.x, z: s.z, rot: near ? -near.dir + Math.PI / 2 : 0 };
  });
  instanced(scene, new THREE.CylinderGeometry(0.09, 0.11, 4.6, 8).translate(0, 2.3, 0), lambert('#3a3d40'), signals);
  instanced(scene, boxes([[0.34, 1.0, 0.3, 0, 4.45, 0]]), lambert('#1c1d1f'), signals);
  const lightsGeo = (y) => mergeGeometries([new THREE.SphereGeometry(0.1, 8, 6).translate(0, y, 0.16), new THREE.SphereGeometry(0.1, 8, 6).translate(0, y, -0.16)]);
  instanced(scene, lightsGeo(4.75), new THREE.MeshBasicMaterial({ color: '#ff3b2f' }), signals);
  instanced(scene, lightsGeo(4.45), new THREE.MeshBasicMaterial({ color: '#4a3b10' }), signals);
  instanced(scene, lightsGeo(4.15), new THREE.MeshBasicMaterial({ color: '#103a1c' }), signals);

  // ---- Fountains: a basin on land, a spray plume out on a lake ----
  const basins = [];
  const plumes = [];
  for (const f of d.fountains) {
    if (inWater(f.x, f.z)) plumes.push({ x: f.x, z: f.z, sy: 1.6, sx: 1.4, sz: 1.4 });
    else {
      basins.push({ x: f.x, z: f.z });
      plumes.push({ x: f.x, y: 0.55, z: f.z, sx: 0.3, sy: 0.55, sz: 0.3 });
      solids.push(octagon(f.x, f.z, 2.5));
    }
  }
  instanced(scene, new THREE.CylinderGeometry(2.4, 2.6, 0.6, 24).translate(0, 0.3, 0), lambert('#d8d2c4'), basins, { shadow: true });
  instanced(scene, new THREE.CircleGeometry(2.15, 24).rotateX(-Math.PI / 2).translate(0, 0.56, 0), lambert('#4a9ad6'), basins);
  const sprayMat = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false });
  instanced(scene, new THREE.ConeGeometry(1, 3, 12, 1, true).translate(0, 1.5, 0), sprayMat, plumes);
  instanced(scene, new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.6, 0.5, 1.6), sprayMat, plumes);
  for (const pts of d.fountainAreas) {
    const ring = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      ring.push(a.x, 0, a.z, b.x, 0, b.z, b.x, 0.6, b.z, a.x, 0, a.z, b.x, 0.6, b.z, a.x, 0.6, a.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, lambert('#d8d2c4', { side: THREE.DoubleSide })));
    scene.add(new THREE.Mesh(shapeGeometry(pts, 0.45), lambert('#4a9ad6')));
    solids.push(pts);
  }

  // ---- Flagpoles (US, Florida and FIU flags) ----
  const kinds = ['us', 'florida', 'fiu'];
  d.flagpoles.forEach((f, i) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 12, 8).translate(0, 6, 0), lambert('#f0f0f0'));
    pole.position.set(f.x, 0, f.z);
    pole.castShadow = true;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.56, 8, 1), lambert('#ffffff', { map: flagTexture(kinds[i % 3], maxAnisotropy), side: THREE.DoubleSide }));
    const p = flag.geometry.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin((p.getX(k) + 1.3) * 2.4) * 0.12 * ((p.getX(k) + 1.3) / 2.6)); // a ripple
    flag.geometry.computeVertexNormals();
    flag.position.set(f.x - 1.35, 11, f.z); // the sea breeze blows from the east
    flag.castShadow = true;
    scene.add(pole, flag);
    solids.push(octagon(f.x, f.z, 0.15));
  });

  // ---- Bridges over the lakes: a deck with railings on the long sides ----
  for (const pts of d.bridges) {
    try {
      scene.add(Object.assign(new THREE.Mesh(shapeGeometry(pts, 0.1), lambert('#cfc9bd')), { receiveShadow: true }));
      const edges = pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length], len: Math.hypot(pts[(i + 1) % pts.length].x - a.x, pts[(i + 1) % pts.length].z - a.z) }));
      edges.sort((p, q) => q.len - p.len);
      for (const e of edges.slice(0, 2)) fences?.add([e.a, e.b], { kind: 'railing', solid: false });
    } catch {
      /* skip */
    }
  }

  return solids;
}
