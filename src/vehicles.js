// Rides: a panther, a bike and an e-scooter, built from simple shapes in meters,
// facing +z with the ground at y = 0 (like the characters).
// Each has a seat (where the rider's hips go), a riding pose, its speeds, and an
// animate(dt, speed) that moves its legs or wheels and returns how much to bob the rider.

import * as THREE from 'three';

const lambert = (color) => new THREE.MeshLambertMaterial({ color });
const shiny = (color, shininess = 70) => new THREE.MeshPhongMaterial({ color, shininess });

function part(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// A round bar from one point to another
function tube(a, b, r, material) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const len = from.distanceTo(to);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), material);
  m.position.copy(from).add(to).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  m.castShadow = true;
  return m;
}

export const VEHICLES = [
  { id: 'panther', key: '1', name: 'Panther', icon: '🐆', blurb: 'Fastest way across campus. Shift to sprint.', speed: 15, sprint: 25, radius: 0.8, accel: 6, turn: 6 },
  { id: 'bike', key: '2', name: 'Bike', icon: '🚲', blurb: 'Quick and quiet. Shift to pedal hard.', speed: 9, sprint: 13, radius: 0.5, accel: 4, turn: 7 },
  { id: 'scooter', key: '3', name: 'E-Scooter', icon: '🛴', blurb: 'Electric. Steady 11 m/s, no sweat.', speed: 11, sprint: 11, radius: 0.45, accel: 3, turn: 8 },
];

// ---------- Panther: FIU gold, with a blue and gold saddle ----------
function panther() {
  const root = new THREE.Group();
  const FUR = lambert('#b0782c');
  const BELLY = lambert('#e3c99a');
  const DARK = lambert('#1d1610');
  const EYE = lambert('#d8e04a');
  const BLUE = lambert('#081e3f');
  const GOLD = shiny('#d4a640');

  const spine = new THREE.Group(); // everything but the legs: bobs while running
  root.add(spine);
  const torso = part(new THREE.CapsuleGeometry(0.4, 1.3, 6, 14), FUR, 0, 1.08, 0);
  torso.rotation.x = Math.PI / 2;
  torso.scale.set(0.9, 1, 1);
  spine.add(torso);
  const belly = part(new THREE.CapsuleGeometry(0.3, 1.0, 6, 12), BELLY, 0, 0.9, 0.05);
  belly.rotation.x = Math.PI / 2;
  spine.add(belly);
  spine.add(part(new THREE.SphereGeometry(0.44, 16, 12), FUR, 0, 1.1, 0.62)); // chest and shoulders
  spine.add(part(new THREE.SphereGeometry(0.42, 16, 12), FUR, 0, 1.12, -0.66)); // haunches

  // Neck and head
  const neck = part(new THREE.CylinderGeometry(0.2, 0.27, 0.55, 12), FUR, 0, 1.36, 0.98);
  neck.rotation.x = 0.8;
  spine.add(neck);
  const head = new THREE.Group();
  head.position.set(0, 1.55, 1.25);
  spine.add(head);
  const skull = part(new THREE.SphereGeometry(0.28, 18, 14), FUR);
  skull.scale.set(1, 0.85, 1.08);
  head.add(skull);
  const muzzle = part(new THREE.SphereGeometry(0.15, 14, 10), BELLY, 0, -0.08, 0.24);
  muzzle.scale.set(1.15, 0.8, 1);
  head.add(muzzle);
  head.add(part(new THREE.SphereGeometry(0.05, 8, 6), DARK, 0, -0.02, 0.38)); // nose
  for (const s of [-1, 1]) {
    head.add(part(new THREE.SphereGeometry(0.045, 8, 6), EYE, 0.12 * s, 0.07, 0.22));
    head.add(part(new THREE.SphereGeometry(0.022, 6, 4), DARK, 0.125 * s, 0.07, 0.26));
    const ear = part(new THREE.ConeGeometry(0.09, 0.16, 8), FUR, 0.17 * s, 0.24, -0.02);
    ear.rotation.z = -0.35 * s;
    head.add(ear);
  }

  // Saddle: an FIU-blue blanket with gold trim, and a seat on top
  spine.add(part(new THREE.BoxGeometry(0.86, 0.06, 0.9), BLUE, 0, 1.47, -0.05));
  spine.add(part(new THREE.BoxGeometry(0.88, 0.04, 0.92), GOLD, 0, 1.44, -0.05));
  for (const s of [-1, 1]) spine.add(part(new THREE.BoxGeometry(0.04, 0.42, 0.7), BLUE, 0.44 * s, 1.27, -0.05));
  spine.add(part(new THREE.BoxGeometry(0.42, 0.1, 0.5), lambert('#2a1c12'), 0, 1.53, -0.08));

  // Tail: a chain of pieces that curls up at the end
  const tail = new THREE.Group();
  tail.position.set(0, 1.18, -1.05);
  spine.add(tail);
  let link = tail;
  const links = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group();
    g.position.set(0, 0, i ? -0.24 : 0);
    g.rotation.x = i ? -0.22 : 0.9;
    g.add(part(new THREE.CylinderGeometry(0.06 - i * 0.006, 0.07 - i * 0.006, 0.26, 8).rotateX(Math.PI / 2), i === 4 ? DARK : FUR, 0, 0, -0.12));
    link.add(g);
    links.push(g);
    link = g;
  }

  // Legs: upper and lower parts and a paw, swinging from the shoulder or hip
  const legs = [];
  for (const [x, z, y] of [[-0.24, 0.66, 1.0], [0.24, 0.66, 1.0], [-0.24, -0.68, 1.02], [0.24, -0.68, 1.02]]) {
    const hip = new THREE.Group();
    hip.position.set(x, y, z);
    hip.add(part(new THREE.CylinderGeometry(0.13, 0.1, 0.55, 10), FUR, 0, -0.27, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.52, 0);
    knee.add(part(new THREE.CylinderGeometry(0.085, 0.075, 0.42, 10), FUR, 0, -0.21, 0));
    knee.add(part(new THREE.SphereGeometry(0.11, 10, 8).scale(1, 0.55, 1.3), BELLY, 0, -0.43, 0.04));
    hip.add(knee);
    root.add(hip);
    legs.push({ hip, knee });
  }

  let phase = 0;
  let run = 0;
  let idle = 0;
  function animate(dt, speed) {
    run += ((speed > 0.5 ? 1 : 0) - run) * Math.min(1, dt * 6);
    phase += dt * (2.5 + speed * 0.5);
    idle += dt;
    // A bounding gallop: front legs together, back legs together, half a stride apart
    const offsets = [0, 0.35, Math.PI, Math.PI + 0.35];
    legs.forEach(({ hip, knee }, i) => {
      const s = Math.sin(phase + offsets[i]);
      hip.rotation.x = s * 0.75 * run;
      knee.rotation.x = (i < 2 ? -1 : 1) * Math.max(0, Math.cos(phase + offsets[i])) * 0.8 * run;
    });
    const bob = Math.abs(Math.sin(phase)) * 0.12 * run + Math.sin(idle * 2) * 0.01 * (1 - run);
    spine.position.y = bob;
    spine.rotation.x = Math.cos(phase) * 0.06 * run;
    head.rotation.x = -Math.cos(phase) * 0.1 * run;
    links.forEach((l, i) => (l.rotation.y = Math.sin(idle * 2.2 - i * 0.6) * (0.12 + 0.1 * (1 - run))));
    return bob;
  }
  return { object: root, seat: { y: 1.58, z: -0.08 }, pose: 'straddle', animate };
}

// ---------- Bike: FIU-blue frame, gold rims ----------
function bike() {
  const root = new THREE.Group();
  const FRAME = shiny('#123a8c');
  const TIRE = lambert('#151515');
  const RIM = shiny('#d4a640');
  const STEEL = shiny('#b8bcc0');
  const R = 0.34;

  const wheels = [];
  for (const z of [-0.55, 0.55]) {
    const w = new THREE.Group();
    w.position.set(0, R, z);
    w.add(part(new THREE.TorusGeometry(R, 0.035, 8, 28).rotateY(Math.PI / 2), TIRE));
    w.add(part(new THREE.TorusGeometry(R - 0.04, 0.012, 6, 28).rotateY(Math.PI / 2), RIM));
    for (let i = 0; i < 4; i++) {
      const spoke = part(new THREE.BoxGeometry(0.01, (R - 0.04) * 2, 0.01), STEEL);
      spoke.rotation.x = (i * Math.PI) / 4;
      w.add(spoke);
    }
    root.add(w);
    wheels.push(w);
  }
  const rear = [0, R, -0.55];
  const front = [0, R, 0.55];
  const bb = [0, 0.32, -0.05]; // where the pedals turn
  const seat = [0, 0.92, -0.25];
  const headTop = [0, 0.96, 0.42];
  const headBottom = [0, 0.74, 0.46];
  root.add(tube(bb, seat, 0.025, FRAME), tube(seat, headTop, 0.025, FRAME), tube(bb, headBottom, 0.028, FRAME));
  root.add(tube(rear, bb, 0.018, FRAME), tube(rear, seat, 0.016, FRAME), tube(front, headBottom, 0.02, FRAME));
  root.add(tube(headTop, [0, 1.08, 0.4], 0.02, STEEL), tube([-0.3, 1.08, 0.4], [0.3, 1.08, 0.4], 0.016, STEEL));
  for (const s of [-1, 1]) root.add(part(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 8).rotateZ(Math.PI / 2), TIRE, 0.28 * s, 1.08, 0.4));
  root.add(part(new THREE.BoxGeometry(0.14, 0.06, 0.26), lambert('#1a1a1a'), 0, 0.96, -0.27));
  root.add(tube(seat, [0, 0.95, -0.27], 0.015, STEEL));
  const crank = new THREE.Group();
  crank.position.set(...bb);
  crank.add(part(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 16).rotateZ(Math.PI / 2), STEEL));
  for (const s of [-1, 1]) {
    const arm = part(new THREE.BoxGeometry(0.02, 0.17, 0.03), STEEL, 0.07 * s, -0.08 * s, 0);
    crank.add(arm);
    crank.add(part(new THREE.BoxGeometry(0.1, 0.02, 0.06), TIRE, 0.12 * s, -0.16 * s, 0));
  }
  root.add(crank);

  function animate(dt, speed) {
    for (const w of wheels) w.rotation.x += (speed / R) * dt;
    crank.rotation.x += speed * 1.5 * dt;
    return 0;
  }
  return { object: root, seat: { y: 1.0, z: -0.27 }, pose: 'pedal', animate };
}

// ---------- E-scooter: black with gold accents ----------
function scooter() {
  const root = new THREE.Group();
  const BLACK = shiny('#1b1c1f', 40);
  const GOLD = shiny('#d4a640');
  const TIRE = lambert('#111111');
  root.add(part(new THREE.BoxGeometry(0.18, 0.06, 0.86), BLACK, 0, 0.13, 0));
  root.add(part(new THREE.BoxGeometry(0.16, 0.012, 0.7), lambert('#2e2f33'), 0, 0.166, -0.03)); // grip tape
  root.add(part(new THREE.BoxGeometry(0.19, 0.02, 0.86), GOLD, 0, 0.1, 0));
  const wheels = [];
  for (const z of [-0.42, 0.44]) {
    const w = part(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16).rotateZ(Math.PI / 2), TIRE, 0, 0.1, z);
    root.add(w);
    wheels.push(w);
  }
  root.add(tube([0, 0.12, 0.44], [0, 1.04, 0.38], 0.025, BLACK));
  root.add(tube([-0.26, 1.04, 0.38], [0.26, 1.04, 0.38], 0.016, BLACK));
  root.add(part(new THREE.BoxGeometry(0.12, 0.05, 0.06), lambert('#9fe0ff'), 0, 0.92, 0.42)); // the little screen
  root.add(part(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff6d0' }), 0, 0.62, 0.43)); // headlight
  function animate(dt, speed) {
    for (const w of wheels) w.rotation.x += (speed / 0.1) * dt;
    return 0;
  }
  return { object: root, seat: { y: 1.12, z: -0.05 }, pose: 'stand', animate };
}

const BUILDERS = { panther, bike, scooter };

export function createVehicle(id) {
  const info = VEHICLES.find((v) => v.id === id);
  if (!info) return null;
  return { ...info, ...BUILDERS[id]() };
}
