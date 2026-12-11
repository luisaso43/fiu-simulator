import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CENTER, OVERPASS_URLS, buildQuery } from './config.js';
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
scene.background = new THREE.Color('#8fc8ee');
scene.fog = new THREE.Fog('#8fc8ee', 900, 2600);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 6000);
camera.position.set(250, 420, 650);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2.05;
controls.minDistance = 20;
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
      return 16;
    case 'house':
    case 'shed':
      return 5;
    case 'roof':
      return 6;
    default:
      return 12;
  }
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const BUILDING_COLORS = ['#efe6d6', '#e3d6bd', '#d8c9ad', '#f3efe6', '#cdb99a'];
const ROAD_WIDTHS = {
  motorway: 16, trunk: 16, primary: 14, secondary: 12, tertiary: 10,
  residential: 7, unclassified: 7, service: 6, footway: 3, path: 3,
  pedestrian: 5, cycleway: 3, steps: 3,
};
const FOOT_TYPES = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'steps']);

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

// ---------- Build the campus ----------
const labels = [];

function buildCampus(data) {
  const buildingGeoms = BUILDING_COLORS.map(() => []);
  const parkingGeoms = [];
  const waterGeoms = [];
  const fieldGeoms = [];
  const roadPos = [];
  const footPos = [];
  let buildingCount = 0;

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.geometry || !el.tags) continue;
    const tags = el.tags;
    const pts = wayPoints(el);

    try {
      if (tags.building && pts.length >= 3) {
        const height = buildingHeight(tags);
        const geom = new THREE.ExtrudeGeometry(toShape(pts), { depth: height, bevelEnabled: false });
        geom.rotateX(-Math.PI / 2);
        if (tags.building === 'parking' || tags.amenity === 'parking') parkingGeoms.push(geom);
        else buildingGeoms[hashString(String(el.id)) % BUILDING_COLORS.length].push(geom);
        buildingCount++;

        if (tags.name) {
          const c = pts.reduce((acc, p) => ({ x: acc.x + p.x / pts.length, z: acc.z + p.z / pts.length }), { x: 0, z: 0 });
          const div = document.createElement('div');
          div.className = 'label';
          div.textContent = tags.name;
          const label = new CSS2DObject(div);
          label.position.set(c.x, height + 6, c.z);
          scene.add(label);
          labels.push(label);
        }
      } else if (tags.highway && pts.length >= 2) {
        const w = ROAD_WIDTHS[tags.highway] ?? 5;
        if (FOOT_TYPES.has(tags.highway)) footPos.push(...ribbon(pts, w, 0.12));
        else roadPos.push(...ribbon(pts, w, 0.08));
      } else if (tags.natural === 'water' && pts.length >= 3) {
        const g = new THREE.ShapeGeometry(toShape(pts));
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0.05, 0);
        waterGeoms.push(g);
      } else if (tags.leisure && pts.length >= 3) {
        const g = new THREE.ShapeGeometry(toShape(pts));
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0.03, 0);
        fieldGeoms.push(g);
      }
    } catch {
      /* skip shapes OpenStreetMap drew oddly */
    }
  }

  const addMerged = (geoms, color, { shadow = false } = {}) => {
    if (!geoms.length) return;
    const merged = mergeGeometries(geoms);
    if (!merged) return;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide })
    );
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  };

  buildingGeoms.forEach((geoms, i) => addMerged(geoms, BUILDING_COLORS[i], { shadow: true }));
  addMerged(parkingGeoms, '#a3a5a8', { shadow: true });
  addMerged(fieldGeoms, '#5f9e45');
  addMerged(waterGeoms, '#3f8fd2');
  if (roadPos.length) addMerged([flatGeometry(roadPos)], '#43464d');
  if (footPos.length) addMerged([flatGeometry(footPos)], '#ddd5c4');

  return buildingCount;
}

// ---------- Keyboard movement (WASD / arrows) ----------
const keys = new Set();
addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
function moveWithKeys(dt) {
  const speed = (keys.has('shift') ? 400 : 140) * dt;
  camera.getWorldDirection(forward);
  forward.y = 0;
  forward.normalize();
  right.crossVectors(forward, camera.up).normalize();

  const move = new THREE.Vector3();
  if (keys.has('w') || keys.has('arrowup')) move.add(forward);
  if (keys.has('s') || keys.has('arrowdown')) move.sub(forward);
  if (keys.has('d') || keys.has('arrowright')) move.add(right);
  if (keys.has('a') || keys.has('arrowleft')) move.sub(right);
  if (move.lengthSq() === 0) return;
  move.normalize().multiplyScalar(speed);
  camera.position.add(move);
  controls.target.add(move);
}

// ---------- Loop ----------
const timer = new THREE.Timer();
function animate() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  moveWithKeys(dt);
  controls.update();

  // Only show building names when you're close enough to read them
  for (const label of labels) {
    label.visible = camera.position.distanceTo(label.position) < 550;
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
  console.log(`FIU Simulator: built ${count} buildings`);
  renderer.setAnimationLoop(animate);
  document.getElementById('loading').classList.add('hidden');
} catch (err) {
  console.error(err);
  setStatus(err.message);
}
