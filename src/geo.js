// Small 2D geometry helpers on the ground plane (x = east, z = south, in meters).
// A polygon is an array of { x, z } points.

export function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const p of pts) {
    x += p.x;
    z += p.z;
  }
  return { x: x / pts.length, z: z / pts.length };
}

export function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// Closest point on the polygon's outline: { x, z, d } where d is the distance to it
export function closestPointOnPolygon(x, z, pts) {
  const best = { x: 0, z: 0, d: Infinity };
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
    const px = a.x + t * dx;
    const pz = a.z + t * dz;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) Object.assign(best, { x: px, z: pz, d });
  }
  return best;
}

// Distance from a point to the polygon's outline; 0 when the point is inside it
export function distanceToPolygon(x, z, pts) {
  if (pointInPolygon(x, z, pts)) return 0;
  return closestPointOnPolygon(x, z, pts).d;
}

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].z - pts[i].x * pts[j].z;
  return Math.abs(a / 2);
}
