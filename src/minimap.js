// GTA-style minimap: the campus drawn from above, turning with the camera,
// with the player's arrow near the middle and a yellow dot for the mission target.

const COLORS = {
  ground: '#2f3d2d',
  field: '#3c5634',
  water: '#3b6c9c',
  path: '#6d726c',
  parking: '#4b4f55',
  road: '#a7adb3',
  building: '#5b5f66',
  buildingEdge: '#44474d',
};

const METERS_ACROSS = 280; // how much of campus fits across the minimap

export function createMinimap(canvas, features) {
  // 1) Draw the whole campus once into a big offscreen image
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const all = [
    ...features.buildings,
    ...features.water,
    ...features.fields,
    ...features.roads.map((r) => r.pts),
    ...features.paths.map((r) => r.pts),
  ];
  for (const pts of all) {
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      minZ = Math.min(minZ, p.z);
      maxX = Math.max(maxX, p.x);
      maxZ = Math.max(maxZ, p.z);
    }
  }
  minX -= 100;
  minZ -= 100;
  maxX += 100;
  maxZ += 100;

  const ppm = Math.min(2, 4096 / Math.max(maxX - minX, maxZ - minZ)); // pixels per meter
  const map = document.createElement('canvas');
  map.width = Math.ceil((maxX - minX) * ppm);
  map.height = Math.ceil((maxZ - minZ) * ppm);
  const g = map.getContext('2d');
  g.scale(ppm, ppm);
  g.translate(-minX, -minZ);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  g.fillStyle = COLORS.ground;
  g.fillRect(minX, minZ, maxX - minX, maxZ - minZ);

  const fillPolys = (polys, color) => {
    g.fillStyle = color;
    for (const pts of polys) {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
      g.closePath();
      g.fill();
    }
  };
  const strokeLines = (lines, color, extra = 0) => {
    g.strokeStyle = color;
    for (const { pts, width } of lines) {
      g.lineWidth = width + extra;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
      g.stroke();
    }
  };

  fillPolys(features.fields, COLORS.field);
  fillPolys(features.water, COLORS.water);
  fillPolys(features.parking ?? [], COLORS.parking);
  strokeLines(features.paths, COLORS.path);
  strokeLines(features.roads, COLORS.road, 2);
  fillPolys(features.buildings, COLORS.building);
  g.strokeStyle = COLORS.buildingEdge;
  g.lineWidth = 1.2;
  for (const pts of features.buildings) {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
    g.closePath();
    g.stroke();
  }

  // 2) Each frame, show the part around the player
  const ctx = canvas.getContext('2d');

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
  }
  resize();
  addEventListener('resize', resize);

  // Rotate a ground vector into minimap screen space
  const turn = (x, z, angle) => ({
    x: x * Math.cos(angle) - z * Math.sin(angle),
    y: x * Math.sin(angle) + z * Math.cos(angle),
  });

  // Pull a point back inside the minimap if it falls outside (like GTA's edge blips)
  function clampToEdge(cx, cy, dx, dy, margin) {
    const W = canvas.width;
    const H = canvas.height;
    let k = 1;
    if (dx > 0) k = Math.min(k, (W - cx - margin) / dx);
    if (dx < 0) k = Math.min(k, (cx - margin) / -dx);
    if (dy > 0) k = Math.min(k, (H - cy - margin) / dy);
    if (dy < 0) k = Math.min(k, (cy - margin) / -dy);
    return { x: cx + dx * k, y: cy + dy * k };
  }

  function dot(x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = r * 0.35;
    ctx.strokeStyle = '#111';
    ctx.stroke();
  }

  // player: { x, z }, facing: player's y rotation, forward: camera direction,
  // target: { x, z } or null, route: [{ x, z }, ...] GPS line to the target, or null
  function draw(player, facing, forward, target, route) {
    const W = canvas.width;
    const H = canvas.height;
    const scale = W / METERS_ACROSS;
    const cx = W / 2;
    const cy = H * 0.6;
    const spin = -Math.atan2(forward.x, -forward.z); // camera's view direction points up

    ctx.save();
    ctx.fillStyle = COLORS.ground;
    ctx.fillRect(0, 0, W, H);
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.scale(scale, scale);
    ctx.translate(-player.x, -player.z);
    ctx.drawImage(map, minX, minZ, map.width / ppm, map.height / ppm);

    // GPS route: a dark outline under a gold line
    if (route?.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      route.forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.lineWidth = (7 * W) / 240 / scale;
      ctx.stroke();
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = (4 * W) / 240 / scale;
      ctx.stroke();
    }
    ctx.restore();

    const u = W / 240; // size unit, so markers look the same on any screen

    // North marker on the edge
    const n = turn(0, -1, spin);
    const np = clampToEdge(cx, cy, n.x * 2000, n.y * 2000, 11 * u);
    dot(np.x, np.y, 8 * u, '#1d2a3a');
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${10 * u}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', np.x, np.y + 0.5 * u);

    // Mission target
    if (target) {
      const t = turn(target.x - player.x, target.z - player.z, spin);
      const tp = clampToEdge(cx, cy, t.x * scale, t.y * scale, 9 * u);
      dot(tp.x, tp.y, 6 * u, '#f5c542');
    }

    // Player arrow
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin + Math.atan2(Math.sin(facing), -Math.cos(facing)));
    ctx.beginPath();
    ctx.moveTo(0, -9 * u);
    ctx.lineTo(6.5 * u, 7 * u);
    ctx.lineTo(0, 3.5 * u);
    ctx.lineTo(-6.5 * u, 7 * u);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 1.5 * u;
    ctx.strokeStyle = '#111';
    ctx.stroke();
    ctx.restore();
  }

  return { draw };
}
