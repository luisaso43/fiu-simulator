// Fences, walls and hedges. Each one is a line on the ground (x, z) that gets:
// - an opening wherever a path or road from the map crosses it (that's where the gates are),
// - a see-through chain-link (or railing, wall, hedge) look,
// - thin outlines the player can't walk through.
// Lines come from OpenStreetMap (barrier=fence/wall/hedge) and from the sports fields,
// which get a fence around them unless one is already there.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointInPolygon } from './geo.js';

const KINDS = {
  chain: { height: 2.4, thick: 0.3 }, // chain-link
  railing: { height: 1.1, thick: 0.3 }, // metal bars
  wall: { height: 1.8, thick: 0.35 },
  hedge: { height: 1.4, thick: 1.0 },
  guard_rail: { height: 0.8, thick: 0.3 },
};
const GATE = 3.2; // meters cut out where a path crosses
const CELL = 12;

function canvasTexture(w, h, draw, maxAnisotropy) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAnisotropy;
  return t;
}

// Where two segments cross: the fraction along the first one, or null
function crossAt(a, b, c, d) {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

function segDist(px, pz, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l2));
  return Math.hypot(a.x + t * dx - px, a.z + t * dz - pz);
}

// A grid of segments, to find the ones near a spot quickly
function segmentGrid() {
  const cells = new Map();
  const key = (i, j) => `${i},${j}`;
  function add(a, b, data) {
    const s = { a, b, data };
    const i0 = Math.floor(Math.min(a.x, b.x) / CELL);
    const i1 = Math.floor(Math.max(a.x, b.x) / CELL);
    const j0 = Math.floor(Math.min(a.z, b.z) / CELL);
    const j1 = Math.floor(Math.max(a.z, b.z) / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(s);
      }
    }
  }
  // Segments in the cells around a box
  function near(x0, z0, x1, z1) {
    const out = new Set();
    for (let i = Math.floor(Math.min(x0, x1) / CELL); i <= Math.floor(Math.max(x0, x1) / CELL); i++) {
      for (let j = Math.floor(Math.min(z0, z1) / CELL); j <= Math.floor(Math.max(z0, z1) / CELL); j++) {
        for (const s of cells.get(key(i, j)) ?? []) out.add(s);
      }
    }
    return out;
  }
  function distance(x, z, within) {
    let best = Infinity;
    for (const s of near(x - within, z - within, x + within, z + within)) best = Math.min(best, segDist(x, z, s.a, s.b));
    return best;
  }
  return { add, near, distance };
}

export function createFenceKit() {
  const runs = []; // { pts, closed, kind, heightAt, solid, needGate }
  const existing = segmentGrid(); // fences added so far, so new ones don't double up

  function register(run) {
    runs.push(run);
    const n = run.closed ? run.pts.length : run.pts.length - 1;
    for (let i = 0; i < n; i++) existing.add(run.pts[i], run.pts[(i + 1) % run.pts.length]);
  }

  // A fence exactly where the map draws it
  function add(pts, { closed = false, kind = 'chain', height, solid = true, needGate = closed } = {}) {
    if (pts.length < 2) return;
    const h = height ?? KINDS[kind].height;
    register({ pts, closed, kind, heightAt: typeof h === 'function' ? h : () => h, solid, needGate });
  }

  // A fence around a field: skips the stretches that already have a fence close by,
  // or that would cut through a building or another field (avoid: outlines)
  function addAround(pts, { kind = 'chain', height, avoid = [] } = {}) {
    const h = height ?? KINDS[kind].height;
    const heightAt = typeof h === 'function' ? h : () => h;
    const keep = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.round(len / 2));
      for (let k = 0; k < steps; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps };
        const q = { x: a.x + ((b.x - a.x) * (k + 1)) / steps, z: a.z + ((b.z - a.z) * (k + 1)) / steps };
        const mx = (p.x + q.x) / 2;
        const mz = (p.z + q.z) / 2;
        const ok = existing.distance(mx, mz, 3) > 2.5 && !avoid.some((o) => pointInPolygon(mx, mz, o));
        keep.push(ok ? [p, q] : null);
      }
    }
    // Join the kept pieces into runs (the outline wraps around, so the last run may join the first)
    const pieces = [];
    let cur = null;
    for (const s of keep) {
      if (!s) {
        cur = null;
        continue;
      }
      if (!cur) {
        cur = [s[0]];
        pieces.push(cur);
      }
      cur.push(s[1]);
    }
    if (pieces.length > 1 && keep[0] && keep.at(-1)) {
      const first = pieces.shift();
      pieces[pieces.length - 1].push(...first.slice(1));
    }
    const all = keep.every(Boolean);
    const group = { gates: 0 };
    for (const p of pieces) register({ pts: all ? p.slice(0, -1) : p, closed: all, kind, heightAt, solid: true, needGate: true, group });
  }

  // Cut the gates, build the meshes, and return the outlines the player can't walk through
  function finish(scene, { walkLines = [], maxAnisotropy = 8 } = {}) {
    const walks = segmentGrid();
    const walkPoints = segmentGrid();
    for (const line of walkLines) {
      for (let i = 0; i < line.length - 1; i++) walks.add(line[i], line[i + 1]);
      for (const p of line) walkPoints.add(p, p);
    }

    // 1) Split each run into the pieces that stay up
    const pieces = []; // { a, b, kind, h0, h1, solid }
    for (const run of runs) {
      const n = run.closed ? run.pts.length : run.pts.length - 1;
      const segs = [];
      let crossings = 0;
      for (let i = 0; i < n; i++) {
        const a = run.pts[i];
        const b = run.pts[(i + 1) % run.pts.length];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.05) continue;
        const cuts = [];
        for (const s of walks.near(a.x, a.z, b.x, b.z)) {
          const t = crossAt(a, b, s.a, s.b);
          if (t !== null) cuts.push(t);
        }
        crossings += cuts.length;
        segs.push({ a, b, len, cuts, h: run.heightAt(a, b) });
      }
      // No path goes through a closed fence: open a gate where it comes closest to one
      if (run.needGate && crossings === 0 && !(run.group && run.group.gates > 0) && segs.length) {
        let best = null;
        let bestD = Infinity;
        for (const s of segs) {
          if (s.len < GATE + 1) continue;
          const mx = (s.a.x + s.b.x) / 2;
          const mz = (s.a.z + s.b.z) / 2;
          const d = walkPoints.distance(mx, mz, 60);
          if (d < bestD) {
            bestD = d;
            best = s;
          }
        }
        if (best) {
          best.cuts.push(0.5);
          crossings++;
        }
      }
      if (run.group) run.group.gates += crossings;
      for (const s of segs) {
        const half = GATE / 2 / s.len;
        const gaps = s.cuts.map((t) => [t - half, t + half]).sort((p, q) => p[0] - q[0]);
        let t0 = 0;
        const keep = [];
        for (const [g0, g1] of gaps) {
          if (g0 > t0) keep.push([t0, g0]);
          t0 = Math.max(t0, g1);
        }
        if (t0 < 1) keep.push([t0, 1]);
        for (const [u0, u1] of keep) {
          if ((u1 - u0) * s.len < 0.3) continue;
          const lerp = (t) => ({ x: s.a.x + (s.b.x - s.a.x) * t, z: s.a.z + (s.b.z - s.a.z) * t });
          pieces.push({ a: lerp(u0), b: lerp(u1), kind: run.kind, h: s.h, solid: run.solid });
        }
      }
    }

    // 2) Meshes
    const chainTex = canvasTexture(64, 64, (g) => {
      g.strokeStyle = 'rgba(62,70,74,1)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(64, 64);
      g.moveTo(64, 0);
      g.lineTo(0, 64);
      g.stroke();
    }, maxAnisotropy);
    const railTex = canvasTexture(64, 128, (g) => {
      g.fillStyle = '#26292c';
      g.fillRect(0, 0, 64, 10);
      g.fillRect(0, 112, 64, 8);
      g.fillRect(28, 0, 8, 128);
    }, maxAnisotropy);
    const seeThrough = (map) =>
      new THREE.MeshLambertMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.02 });

    const panels = { chain: [], railing: [] }; // positions + uvs
    const boxes = { wall: [], hedge: [], guard_rail: [] };
    const rails = [];
    const posts = []; // { x, z, h }
    const TILE = 0.3; // chain-link: one diamond per 30 cm
    for (const p of pieces) {
      const dx = p.b.x - p.a.x;
      const dz = p.b.z - p.a.z;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(-dz, dx);
      const mid = { x: (p.a.x + p.b.x) / 2, z: (p.a.z + p.b.z) / 2 };
      if (p.kind === 'chain' || p.kind === 'railing') {
        const arr = panels[p.kind];
        const u1 = p.kind === 'chain' ? len / TILE : len / 0.5;
        const v1 = p.kind === 'chain' ? p.h / TILE : 1;
        arr.push(
          [p.a.x, 0, p.a.z, 0, 0], [p.b.x, 0, p.b.z, u1, 0], [p.b.x, p.h, p.b.z, u1, v1],
          [p.a.x, 0, p.a.z, 0, 0], [p.b.x, p.h, p.b.z, u1, v1], [p.a.x, p.h, p.a.z, 0, v1]
        );
        const n = Math.max(1, Math.round(len / 3));
        for (let k = 0; k <= n; k++) posts.push({ x: p.a.x + (dx * k) / n, z: p.a.z + (dz * k) / n, h: p.h + 0.05 });
        if (p.kind === 'chain') {
          const g = new THREE.BoxGeometry(len, 0.05, 0.05);
          g.rotateY(ang);
          g.translate(mid.x, p.h, mid.z);
          rails.push(g);
        }
      } else {
        const k = KINDS[p.kind];
        const g = p.kind === 'guard_rail' ? new THREE.BoxGeometry(len, 0.32, 0.08) : new THREE.BoxGeometry(len, p.h, k.thick);
        g.rotateY(ang);
        g.translate(mid.x, p.kind === 'guard_rail' ? 0.6 : p.h / 2, mid.z);
        boxes[p.kind].push(g);
        if (p.kind === 'guard_rail') {
          const n = Math.max(1, Math.round(len / 2));
          for (let i = 0; i <= n; i++) posts.push({ x: p.a.x + (dx * i) / n, z: p.a.z + (dz * i) / n, h: 0.75 });
        }
      }
    }

    const addMesh = (geometry, material, shadow) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = shadow;
      m.receiveShadow = true;
      scene.add(m);
    };
    for (const [kind, verts] of Object.entries(panels)) {
      if (!verts.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts.flatMap((v) => v.slice(0, 3)), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(verts.flatMap((v) => v.slice(3)), 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, seeThrough(kind === 'chain' ? chainTex : railTex));
      m.renderOrder = 1;
      scene.add(m);
    }
    const colors = { wall: '#cfc8bb', hedge: '#3d7a31', guard_rail: '#b9bec2' };
    for (const [kind, geoms] of Object.entries(boxes)) {
      if (geoms.length) addMesh(mergeGeometries(geoms), new THREE.MeshLambertMaterial({ color: colors[kind] }), kind !== 'guard_rail');
    }
    if (rails.length) addMesh(mergeGeometries(rails), new THREE.MeshLambertMaterial({ color: '#7d858a' }), false);
    if (posts.length) {
      const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6), new THREE.MeshLambertMaterial({ color: '#7d858a' }), posts.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      posts.forEach((p, i) => {
        m.compose(new THREE.Vector3(p.x, p.h / 2, p.z), q, new THREE.Vector3(1, p.h, 1));
        mesh.setMatrixAt(i, m);
      });
      scene.add(mesh);
    }

    // 3) Thin outlines to bump into
    const solids = [];
    for (const p of pieces) {
      if (!p.solid) continue;
      const t = KINDS[p.kind].thick / 2;
      const dx = p.b.x - p.a.x;
      const dz = p.b.z - p.a.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * t;
      const nz = (dx / len) * t;
      solids.push([
        { x: p.a.x + nx, z: p.a.z + nz },
        { x: p.b.x + nx, z: p.b.z + nz },
        { x: p.b.x - nx, z: p.b.z - nz },
        { x: p.a.x - nx, z: p.a.z - nz },
      ]);
    }
    return solids;
  }

  return { add, addAround, finish };
}
