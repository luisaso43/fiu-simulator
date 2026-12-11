// GPS: finds the shortest walk along sidewalks and roads (A* search),
// so the minimap can draw a line to the mission destination.

const keyOf = (p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`;

// A tiny binary heap ordered by score, for the search
class Heap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(id, score) {
    const a = this.items;
    a.push({ id, score });
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent].score <= a[i].score) break;
      [a[parent], a[i]] = [a[i], a[parent]];
      i = parent;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].score < a[m].score) m = l;
        if (r < a.length && a[r].score < a[m].score) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// lines: arrays of { x, z } points (paths and roads). Lines that share a point are connected.
// isBlocked(x, z): true inside a building; segments through buildings are left out.
export function createRouter(lines, isBlocked) {
  const ids = new Map();
  const nodes = []; // { x, z, edges: [{ to, w }] }

  const nodeFor = (p) => {
    const k = keyOf(p);
    let id = ids.get(k);
    if (id === undefined) {
      id = nodes.length;
      ids.set(k, id);
      nodes.push({ x: p.x, z: p.z, edges: [] });
    }
    return id;
  };

  for (const pts of lines) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (isBlocked((a.x + b.x) / 2, (a.z + b.z) / 2)) continue;
      const ia = nodeFor(a);
      const ib = nodeFor(b);
      const w = Math.hypot(a.x - b.x, a.z - b.z);
      nodes[ia].edges.push({ to: ib, w });
      nodes[ib].edges.push({ to: ia, w });
    }
  }

  // Reused between searches so finding a route doesn't create garbage
  const g = new Float64Array(nodes.length); // walking distance from the start
  const from = new Int32Array(nodes.length); // previous point on the best route
  const done = new Uint8Array(nodes.length);

  // The walkable point closest to (x, z), or the one that scores lowest with a custom distance
  function nearest(x, z, distance = (n) => Math.hypot(n.x - x, n.z - z)) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (!nodes[i].edges.length) continue;
      const d = distance(nodes[i]);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // Shortest path between two node ids, as a list of { x, z } points (null if not connected)
  function path(start, goal) {
    if (start < 0 || goal < 0) return null;
    g.fill(Infinity);
    from.fill(-1);
    done.fill(0);
    const gx = nodes[goal].x;
    const gz = nodes[goal].z;
    const h = (i) => Math.hypot(nodes[i].x - gx, nodes[i].z - gz);
    const open = new Heap();
    g[start] = 0;
    open.push(start, h(start));
    while (open.size) {
      const { id } = open.pop();
      if (id === goal) break;
      if (done[id]) continue;
      done[id] = 1;
      for (const { to, w } of nodes[id].edges) {
        const cost = g[id] + w;
        if (cost < g[to]) {
          g[to] = cost;
          from[to] = id;
          open.push(to, cost + h(to));
        }
      }
    }
    if (g[goal] === Infinity) return null;
    const out = [];
    for (let i = goal; i !== -1; i = from[i]) out.push({ x: nodes[i].x, z: nodes[i].z });
    return out.reverse();
  }

  return { nearest, path, nodes };
}

export function lengthOf(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return len;
}
