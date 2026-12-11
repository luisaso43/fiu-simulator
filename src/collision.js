// Keeps the player out of buildings. Buildings are flat outlines on the ground (x, z);
// the player is a circle that gets pushed back out whenever it overlaps one.

import { pointInPolygon, closestPointOnPolygon } from './geo.js';

const CELL = 40; // meters: buildings are sorted into a grid so we only check nearby ones

export function createCollider(polygons) {
  const items = polygons.map((pts) => {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      minZ = Math.min(minZ, p.z);
      maxX = Math.max(maxX, p.x);
      maxZ = Math.max(maxZ, p.z);
    }
    return { pts, minX, minZ, maxX, maxZ };
  });

  const grid = new Map();
  const key = (cx, cz) => `${cx},${cz}`;
  items.forEach((it, i) => {
    for (let cx = Math.floor((it.minX - 2) / CELL); cx <= Math.floor((it.maxX + 2) / CELL); cx++) {
      for (let cz = Math.floor((it.minZ - 2) / CELL); cz <= Math.floor((it.maxZ + 2) / CELL); cz++) {
        const k = key(cx, cz);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  });

  const nearby = (x, z) => grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];

  // Is this spot inside a building?
  function isInside(x, z) {
    for (const i of nearby(x, z)) {
      const it = items[i];
      if (x < it.minX || x > it.maxX || z < it.minZ || z > it.maxZ) continue;
      if (pointInPolygon(x, z, it.pts)) return true;
    }
    return false;
  }

  // Push a circle of radius r at pos ({ x, z }, changed in place) out of any building it overlaps
  function resolve(pos, r) {
    for (let pass = 0; pass < 3; pass++) {
      let pushed = false;
      for (const i of nearby(pos.x, pos.z)) {
        const it = items[i];
        if (pos.x < it.minX - r || pos.x > it.maxX + r || pos.z < it.minZ - r || pos.z > it.maxZ + r) continue;
        const inside = pointInPolygon(pos.x, pos.z, it.pts);
        const c = closestPointOnPolygon(pos.x, pos.z, it.pts);
        if (!inside && c.d >= r) continue;
        const d = c.d || 1e-6;
        // Outside: push away from the wall. Inside: push through the nearest wall to the outside.
        const dirX = inside ? (c.x - pos.x) / d : (pos.x - c.x) / d;
        const dirZ = inside ? (c.z - pos.z) / d : (pos.z - c.z) / d;
        pos.x = c.x + dirX * r;
        pos.z = c.z + dirZ * r;
        pushed = true;
      }
      if (!pushed) break;
    }
  }

  return { isInside, resolve };
}
