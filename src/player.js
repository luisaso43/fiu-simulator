// Player characters, built from simple shapes in meters, feet at y = 0, facing +z.
// Every character shares the same skeleton (legs and arms that swing from hip and
// shoulder) so they all walk the same way. Pick one with createPlayer(id).
// The character can also ride a vehicle (see vehicles.js): mount() sits them on it and
// switches the arms and legs to a riding pose.

import * as THREE from 'three';

const lambert = (color) => new THREE.MeshLambertMaterial({ color });
const shiny = (color, shininess = 60) => new THREE.MeshPhongMaterial({ color, shininess });
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ball = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);

function part(geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

// A leg that swings from the hip. Optional "upper" covers the top part (shorts).
function makeLeg(side, { leg, shoe, upper }) {
  const hip = new THREE.Group();
  hip.position.set(0.11 * side, 0.95, 0);
  hip.add(part(box(0.18, 0.9, 0.21), leg, 0, -0.45, 0));
  if (upper) hip.add(part(box(0.2, 0.42, 0.23), upper, 0, -0.2, 0));
  hip.add(part(box(0.15, 0.1, 0.32), shoe, 0, -0.9, 0.05));
  return hip;
}

// An arm that swings from the shoulder: a sleeve, then bare arm (if the sleeve is short), then a hand.
function makeArm(side, { sleeve, sleeveLength = 0.62, skin, hand, handSize = 0.06, cuff }) {
  const shoulder = new THREE.Group();
  shoulder.position.set(0.32 * side, 1.55, 0);
  shoulder.add(part(box(0.15, sleeveLength, 0.17), sleeve, 0, -sleeveLength / 2, 0));
  if (sleeveLength < 0.62) {
    const rest = 0.62 - sleeveLength;
    shoulder.add(part(box(0.12, rest, 0.13), skin, 0, -sleeveLength - rest / 2, 0));
  }
  if (cuff) shoulder.add(part(box(0.12, 0.04, 0.14), cuff, 0, -0.63, 0));
  shoulder.add(part(ball(handSize, 12, 8), hand ?? skin, 0, -0.7, 0));
  return shoulder;
}

// ---------- Pitbull: bald, black suit, white shirt, black sunglasses, beard and a smirk ----------
function pitbull(body) {
  const SUIT = lambert('#16171a');
  const SHIRT = lambert('#f4f4f2');
  const SKIN = lambert('#c99a74');
  const BEARD = lambert('#2a2420');
  const LIPS = lambert('#6b3a2e');
  const SHADES = new THREE.MeshPhongMaterial({ color: '#050505', specular: '#888888', shininess: 120 });

  // Suit jacket with the white shirt showing in a V, and lapels
  body.add(part(box(0.52, 0.66, 0.28), SUIT, 0, 1.27, 0));
  body.add(part(box(0.16, 0.36, 0.02), SHIRT, 0, 1.43, 0.141));
  body.add(part(box(0.22, 0.05, 0.02), SHIRT, 0, 1.6, 0.141)); // open collar
  const lapel = box(0.07, 0.38, 0.025);
  const lapelL = part(lapel, SUIT, -0.09, 1.42, 0.15);
  const lapelR = part(lapel, SUIT, 0.09, 1.42, 0.15);
  lapelL.rotation.z = -0.25;
  lapelR.rotation.z = 0.25;
  body.add(lapelL, lapelR);

  // Bald head
  body.add(part(new THREE.CylinderGeometry(0.065, 0.07, 0.1, 12), SKIN, 0, 1.64, 0));
  const head = part(ball(0.13, 24, 16), SKIN, 0, 1.8, 0);
  head.scale.set(0.95, 1.1, 1);
  body.add(head);
  const ear = ball(0.03, 8, 6);
  body.add(part(ear, SKIN, -0.125, 1.79, 0), part(ear, SKIN, 0.125, 1.79, 0));

  // Face (in the head's own coordinates, head radius 0.13): beard, mustache, smirk
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.134, 24, 8, 0, Math.PI, 2.1, 0.85), BEARD));
  head.add(part(box(0.075, 0.014, 0.012), BEARD, 0, -0.034, 0.126));
  const side = box(0.012, 0.045, 0.012);
  head.add(part(side, BEARD, -0.04, -0.055, 0.118), part(side, BEARD, 0.04, -0.055, 0.118));
  head.add(part(box(0.04, 0.008, 0.008), LIPS, -0.006, -0.054, 0.12));
  const corner = part(box(0.018, 0.008, 0.008), LIPS, 0.019, -0.05, 0.119);
  corner.rotation.z = 0.5;
  head.add(corner);

  // Sunglasses
  const lens = box(0.085, 0.045, 0.02);
  body.add(part(lens, SHADES, -0.048, 1.815, 0.135), part(lens, SHADES, 0.048, 1.815, 0.135));
  body.add(part(box(0.24, 0.015, 0.015), SHADES, 0, 1.835, 0.135));
  const temple = box(0.012, 0.015, 0.14);
  body.add(part(temple, SHADES, -0.128, 1.825, 0.065), part(temple, SHADES, 0.128, 1.825, 0.065));

  return {
    legs: { leg: SUIT, shoe: shiny('#0b0b0b') },
    arms: { sleeve: SUIT, skin: SKIN, cuff: SHIRT },
  };
}

// ---------- Roary the Panther: FIU's mascot, in a blue and gold jersey ----------
function roary(body, root) {
  const FUR = lambert('#b8862f');
  const MUZZLE = lambert('#f0dfb8');
  const JERSEY = lambert('#081e3f');
  const GOLD = lambert('#d4a640');
  const DARK = lambert('#1a1410');
  const WHITE = lambert('#ffffff');

  // Jersey with gold trim, a bit chunkier than a person
  body.add(part(box(0.58, 0.68, 0.32), JERSEY, 0, 1.27, 0));
  body.add(part(box(0.59, 0.06, 0.33), GOLD, 0, 0.96, 0)); // bottom trim
  body.add(part(box(0.26, 0.05, 0.02), GOLD, 0, 1.58, 0.161)); // collar
  body.add(part(box(0.2, 0.22, 0.02), GOLD, 0, 1.3, 0.161)); // chest patch

  // Big mascot head
  body.add(part(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 12), FUR, 0, 1.65, 0));
  body.add(part(ball(0.21, 24, 16), FUR, 0, 1.88, 0));
  const muzzle = part(ball(0.1), MUZZLE, 0, 1.8, 0.15);
  muzzle.scale.set(1.25, 0.8, 1);
  body.add(muzzle);
  body.add(part(ball(0.035), DARK, 0, 1.84, 0.245)); // nose
  body.add(part(box(0.06, 0.012, 0.012), DARK, 0, 1.76, 0.24)); // mouth
  for (const s of [-1, 1]) {
    body.add(part(ball(0.04), WHITE, 0.075 * s, 1.95, 0.17)); // eyes
    body.add(part(ball(0.02), DARK, 0.075 * s, 1.95, 0.205));
    const ear = part(ball(0.065), FUR, 0.14 * s, 2.06, 0);
    ear.scale.set(1, 1, 0.5);
    body.add(ear);
    body.add(part(ball(0.035), DARK, 0.14 * s, 2.06, 0.02)); // inside of the ear
  }

  // Tail
  const tail = part(new THREE.CylinderGeometry(0.035, 0.03, 0.7, 8), FUR, 0, 0.75, -0.3);
  tail.rotation.x = -0.9;
  root.add(tail);
  root.add(part(ball(0.05), DARK, 0, 0.97, -0.57)); // dark tip at the raised end

  return {
    legs: { leg: FUR, shoe: shiny('#f4f4f4', 30), upper: JERSEY },
    arms: { sleeve: JERSEY, sleeveLength: 0.24, skin: FUR, hand: MUZZLE, handSize: 0.075 },
  };
}

// ---------- FIU Student: gold FIU tee, jeans, sneakers and a backpack ----------
function student(body) {
  const SKIN = lambert('#d9a577');
  const TEE = lambert('#b6862c');
  const HAIR = lambert('#3a2618');
  const PACK = lambert('#081e3f');
  const DARK = lambert('#1d1d1d');

  body.add(part(box(0.5, 0.66, 0.27), TEE, 0, 1.27, 0));
  // Backpack and its straps
  body.add(part(box(0.38, 0.46, 0.16), PACK, 0, 1.3, -0.22));
  for (const s of [-1, 1]) body.add(part(box(0.05, 0.5, 0.02), PACK, 0.14 * s, 1.35, 0.14));

  body.add(part(new THREE.CylinderGeometry(0.06, 0.065, 0.1, 12), SKIN, 0, 1.64, 0));
  const head = part(ball(0.13, 24, 16), SKIN, 0, 1.8, 0);
  head.scale.set(0.95, 1.08, 1);
  body.add(head);
  // Hair: a cap over the top and back of the head
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.137, 24, 12, 0, Math.PI * 2, 0, 1.25), HAIR));
  const back = new THREE.Mesh(new THREE.SphereGeometry(0.136, 24, 12, Math.PI, Math.PI, 0, 2.0), HAIR);
  head.add(back);
  for (const s of [-1, 1]) head.add(part(ball(0.014, 8, 6), DARK, 0.045 * s, 0.01, 0.122)); // eyes
  head.add(part(box(0.05, 0.01, 0.01), lambert('#7a3b2e'), 0, -0.05, 0.12)); // smile
  const ear = ball(0.03, 8, 6);
  body.add(part(ear, SKIN, -0.125, 1.79, 0), part(ear, SKIN, 0.125, 1.79, 0));

  return {
    legs: { leg: lambert('#3d5f8f'), shoe: shiny('#f2f2f2', 30) },
    arms: { sleeve: TEE, sleeveLength: 0.22, skin: SKIN },
  };
}

export const CHARACTERS = [
  { id: 'pitbull', name: 'Pitbull', blurb: 'Mr. Worldwide. Suit, shades, smirk.', build: pitbull },
  { id: 'roary', name: 'Roary the Panther', blurb: 'The FIU mascot, in blue and gold.', build: roary },
  { id: 'student', name: 'FIU Student', blurb: 'Gold tee, backpack, running late.', build: student },
];

export function createPlayer(id = 'pitbull') {
  const character = CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
  const root = new THREE.Group(); // moves and turns around the map
  root.name = character.name;
  const figure = new THREE.Group(); // the character, lifted onto a seat when riding
  root.add(figure);
  const body = new THREE.Group();
  const look = character.build(body, figure);
  figure.add(body);

  const legs = [makeLeg(-1, look.legs), makeLeg(1, look.legs)];
  const arms = [makeArm(-1, look.arms), makeArm(1, look.arms)];
  figure.add(...legs, ...arms);

  let vehicle = null;
  function mount(v) {
    if (vehicle) root.remove(vehicle.object);
    vehicle = v;
    for (const limb of [...legs, ...arms]) limb.rotation.set(0, 0, 0);
    body.position.y = 0;
    if (v) {
      root.add(v.object);
      figure.position.set(0, v.seat.y - 0.95, v.seat.z); // hips on the seat
    } else figure.position.set(0, 0, 0);
  }

  let phase = 0;
  let swing = 0;
  function animate(dt, speed) {
    if (vehicle) {
      const bob = vehicle.animate(dt, speed) ?? 0;
      figure.position.y = vehicle.seat.y - 0.95 + bob;
      phase += dt * speed * 1.5;
      const [l, r] = legs;
      if (vehicle.pose === 'straddle') {
        // Astride the panther: legs out over its sides, hands forward on its shoulders
        l.rotation.set(-0.35, 0, -0.75);
        r.rotation.set(-0.35, 0, 0.75);
        for (const a of arms) a.rotation.set(-0.95, 0, 0);
      } else if (vehicle.pose === 'pedal') {
        // On the bike: pedaling, hands on the handlebars
        const p = speed > 0.1 ? Math.sin(phase) * 0.45 : 0.3;
        l.rotation.set(-0.62 + p, 0, 0);
        r.rotation.set(-0.62 - p, 0, 0);
        for (const a of arms) a.rotation.set(-0.88, 0, 0);
      } else {
        // Standing on the scooter: one foot ahead of the other, hands on the bar
        l.rotation.set(-0.12, 0, 0);
        r.rotation.set(0.2, 0, 0);
        for (const a of arms) a.rotation.set(-0.72, 0, 0);
      }
      return;
    }
    // Walk cycle: legs and arms swing in opposite directions
    const moving = speed > 0.1;
    swing += ((moving ? 1 : 0) - swing) * Math.min(1, dt * 10);
    if (moving) phase += dt * (4 + speed * 0.9);
    const a = Math.sin(phase) * 0.6 * swing;
    legs[0].rotation.x = a;
    legs[1].rotation.x = -a;
    arms[0].rotation.x = -a * 0.8;
    arms[1].rotation.x = a * 0.8;
    body.position.y = Math.abs(Math.cos(phase)) * 0.04 * swing; // slight bounce
  }

  return { id: character.id, object: root, animate, mount, get vehicle() { return vehicle; } };
}
