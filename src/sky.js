// The sky: a blue gradient dome, the sun (lined up with the scene's sunlight), puffy
// clouds drifting west on the sea breeze, and a few flocks of birds circling over campus.
// createSky(scene, sunDirection) → { update(dt, camera, focus) }, called every frame.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WIND = 4; // meters per second, toward -x (the flags fly the same way)
const CLOUD_AREA = 5200; // clouds wrap around inside a square this wide, around the camera

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,250,1)');
  grad.addColorStop(0.12, 'rgba(255,253,235,1)');
  grad.addColorStop(0.2, 'rgba(255,240,190,0.55)');
  grad.addColorStop(0.45, 'rgba(255,230,170,0.16)');
  grad.addColorStop(1, 'rgba(255,230,170,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// One cumulus cloud: flattened lumps, a flat-ish bottom and a puffy top
function cloudGeometry(rand) {
  const lumps = [];
  const n = 6 + Math.floor(rand() * 6);
  const length = 120 + rand() * 160;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5;
    const r = (45 + rand() * 35) * (1 - Math.abs(t) * 0.9);
    const g = new THREE.IcosahedronGeometry(r, 2);
    g.scale(1.25, 0.7, 1);
    g.translate(t * length + (rand() - 0.5) * 20, r * 0.25 + rand() * 12, (rand() - 0.5) * 50);
    lumps.push(g);
  }
  const merged = mergeGeometries(lumps);
  // Flatten the underside
  const p = merged.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.25);
  merged.computeVertexNormals();
  return merged;
}

function makeBird(material) {
  const bird = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.6, 6).rotateX(Math.PI / 2), material);
  bird.add(body);
  const wings = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    const wing = new THREE.Mesh(new THREE.BufferGeometry(), material);
    // A swept-back triangle, from the body out to the wing tip
    wing.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, s * 0.75, 0, -0.12, 0, 0, -0.18], 3));
    wing.geometry.computeVertexNormals();
    shoulder.add(wing);
    bird.add(shoulder);
    wings.push({ shoulder, s });
  }
  return { object: bird, wings };
}

export function createSky(scene, sunDirection) {
  const sunDir = sunDirection.clone().normalize();
  const holder = new THREE.Group(); // follows the camera, so the sky never gets closer
  scene.add(holder);

  // ---- Gradient dome ----
  const dome = new THREE.SphereGeometry(5000, 32, 16);
  const colors = [];
  const top = new THREE.Color('#2f7fd0');
  const horizon = new THREE.Color('#a9d6f2');
  const c = new THREE.Color();
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const h = Math.max(0, p.getY(i) / 5000);
    c.copy(horizon).lerp(top, Math.pow(h, 0.6));
    colors.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const domeMesh = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  domeMesh.renderOrder = -2;
  holder.add(domeMesh);

  // ---- Sun: a bright disc with a soft glow, far out along the sunlight direction ----
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), fog: false, depthWrite: false, transparent: true }));
  sunSprite.scale.setScalar(1300);
  sunSprite.position.copy(sunDir).multiplyScalar(4600);
  sunSprite.renderOrder = -1;
  holder.add(sunSprite);

  // ---- Clouds ----
  const rand = seeded(12345);
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c9d6e6', emissiveIntensity: 0.45 });
  const shapes = Array.from({ length: 6 }, () => cloudGeometry(rand));
  const clouds = [];
  for (let i = 0; i < 34; i++) {
    const m = new THREE.Mesh(shapes[i % shapes.length], cloudMat);
    const s = 0.6 + rand() * 0.9;
    m.scale.set(s, s * (0.8 + rand() * 0.4), s);
    m.rotation.y = rand() * Math.PI;
    // Positions are kept relative to a point that drifts with the wind
    clouds.push({ mesh: m, x: (rand() - 0.5) * CLOUD_AREA, z: (rand() - 0.5) * CLOUD_AREA, y: 320 + rand() * 260 });
    scene.add(m);
  }
  let drift = 0;

  // ---- Birds: small flocks flying loose circles, drifting toward wherever you are ----
  const birdMat = new THREE.MeshLambertMaterial({ color: '#2b2b2e', side: THREE.DoubleSide });
  const flocks = [];
  for (let f = 0; f < 3; f++) {
    const count = 4 + Math.floor(rand() * 4);
    const birds = [];
    for (let i = 0; i < count; i++) {
      const b = makeBird(birdMat);
      const row = Math.ceil(i / 2);
      // A loose V: the leader in front, the rest behind on either side
      b.offset = new THREE.Vector3((i % 2 ? -1 : 1) * row * 1.6, (rand() - 0.5) * 1.2, -row * 1.8);
      b.phase = rand() * Math.PI * 2;
      b.object.scale.setScalar(1.6);
      scene.add(b.object);
      birds.push(b);
    }
    flocks.push({
      birds,
      center: new THREE.Vector3((rand() - 0.5) * 400, 0, (rand() - 0.5) * 400),
      radius: 50 + rand() * 70,
      height: 28 + rand() * 30,
      speed: (0.09 + rand() * 0.05) * (f % 2 ? -1 : 1),
      angle: rand() * Math.PI * 2,
    });
  }
  const tmp = new THREE.Vector3();
  const look = new THREE.Vector3();

  function update(dt, camera, focus) {
    holder.position.copy(camera.position);

    drift += WIND * dt;
    const half = CLOUD_AREA / 2;
    for (const cl of clouds) {
      // Wrap each cloud so there are always clouds around the camera
      let x = cl.x - drift - camera.position.x;
      let z = cl.z - camera.position.z;
      x = ((((x + half) % CLOUD_AREA) + CLOUD_AREA) % CLOUD_AREA) - half;
      z = ((((z + half) % CLOUD_AREA) + CLOUD_AREA) % CLOUD_AREA) - half;
      cl.mesh.position.set(camera.position.x + x, cl.y, camera.position.z + z);
    }

    for (const fl of flocks) {
      if (focus) fl.center.lerp(tmp.set(focus.x, 0, focus.z), Math.min(1, dt * 0.02));
      fl.angle += fl.speed * dt * (90 / fl.radius);
      const dir = Math.sign(fl.speed);
      const lead = tmp.set(
        fl.center.x + Math.cos(fl.angle) * fl.radius,
        fl.height + Math.sin(fl.angle * 2.3) * 4,
        fl.center.z + Math.sin(fl.angle) * fl.radius
      );
      // Heading: along the circle
      const heading = Math.atan2(-Math.sin(fl.angle) * dir, Math.cos(fl.angle) * dir);
      for (const b of fl.birds) {
        b.object.rotation.set(0, heading, 0);
        look.copy(b.offset).applyAxisAngle(THREE.Object3D.DEFAULT_UP, heading);
        b.object.position.copy(lead).add(look);
        b.object.rotation.z = -dir * 0.25; // bank into the turn
        // Flap, then glide for a bit
        b.phase += dt * 9;
        const cycle = b.phase % (Math.PI * 6);
        const flap = cycle < Math.PI * 4 ? Math.sin(b.phase) * 0.7 : 0.12;
        for (const w of b.wings) w.shoulder.rotation.z = w.s * flap;
      }
    }
  }

  return { update };
}
