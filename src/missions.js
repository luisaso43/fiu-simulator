// Missions: one errand at a time around real FIU spots (from OpenStreetMap).
// Get there before the timer runs out. When it's over, main.js asks what to do next.

import { distanceToPolygon } from './geo.js';

// Each mission sends you to a place (a shop or spot on the map) or a whole building.
// When a mission lists several options, the closest one that is far enough away is used.
const MISSIONS = [
  { title: 'Cafecito run', goal: (n) => `Grab a cafecito at ${n}`, places: ['Cafe Bustelo', "Vicky's"], passed: 'Cafecito secured. Now you can function.' },
  { title: 'Leg day', goal: (n) => `Get a workout in at the ${n}`, buildings: ['Wellness and Recreation Center'], passed: 'Workout done. Dale!' },
  { title: 'Post-workout', goal: (n) => `Grab a smoothie at ${n}`, places: ['Tropical Smoothie Cafe', 'Juiceblendz'], passed: 'Smoothie in hand. Gains protected.' },
  { title: 'Exam prep', goal: (n) => `Study for your exam at the ${n}`, buildings: ['Steven and Dorothea Green Library'], passed: 'Locked in at the library.' },
  { title: 'Textbook pickup', goal: (n) => `Pick up your textbook at ${n}`, places: ['Barnes & Noble'], passed: 'Textbook acquired. Wallet hurt.' },
  { title: 'Dead laptop', goal: (n) => `Get a new charger at ${n}`, places: ['PantherTech'], passed: 'Charger bought. Back to 100%.' },
  { title: 'Lunch with the crew', goal: (n) => `Meet your friends at the ${n}`, places: ['Graham Center Food Court'], passed: 'Made it before the line got long.' },
  { title: 'Lunch break', goal: (n) => `Grab lunch at ${n}`, places: ["Sergio's Cuban Cafe and Grill", 'Pollo Tropical', 'Chick-fil-A'], passed: 'Lunch secured.' },
  { title: 'Empanada break', goal: (n) => `Grab empanadas at ${n}`, places: ['Half Moon Empanadas'], passed: 'Empanadas acquired.' },
  { title: 'Photo op', goal: (n) => `Take a picture with the ${n}`, places: ['Panther Statue'], passed: 'Posted. Go Panthers!' },
  { title: 'Laundry day', goal: (n) => `Wash your clothes at the ${n}`, places: ['University Towers Laundry Room'], passed: 'Clean clothes. Crisis avoided.' },
  { title: 'Art assignment', goal: (n) => `Check out the exhibit at the ${n}`, buildings: ['Patricia & Phillip Frost Art Museum'], places: ['Student Art Gallery'], passed: 'Exhibit reviewed. Very cultured.' },
  { title: 'Game night', goal: (n) => `Catch the basketball game at the ${n}`, buildings: ['Ocean Bank Convocation Center'], passed: 'Made it for tip-off.' },
  { title: 'Business class', goal: (n) => `Get to your business class at the ${n}`, buildings: ['College of Business Complex', 'Ryder Business Building'], passed: 'Made it before attendance.' },
  { title: 'Studio deadline', goal: (n) => `Turn in your model at the ${n}`, buildings: ['Paul L. Cejas School of Architecture'], passed: 'Model turned in. Sleep is next.' },
  { title: 'Rehearsal', goal: (n) => `Make it to rehearsal at the ${n}`, buildings: ['Herbert and Nicole Wertheim Performing Arts Center'], passed: 'Made it before warm-ups.' },
];

const ARRIVE_DISTANCE = 6; // meters from the building's walls, or from the spot
const MIN_TRIP = 90; // don't pick a destination closer than this

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// buildings: [{ name, pts, center, height }]
// places: [{ name, x, z, building }] where building is the building it's inside (or null)
export function createMissions(buildings, places) {
  const buildingByName = new Map(buildings.map((b) => [b.name, b]));

  // Turn a mission's options into destinations we can walk to
  function destinationsFor(m) {
    const out = [];
    for (const name of m.buildings ?? []) {
      const b = buildingByName.get(name);
      if (b) out.push({ name, center: b.center, pts: b.pts, height: b.height, inside: null });
    }
    for (const name of m.places ?? []) {
      for (const p of places.filter((p) => p.name === name)) {
        out.push({
          name,
          center: { x: p.x, z: p.z },
          // A shop inside a building: reaching the building counts
          pts: p.building?.pts ?? null,
          height: p.building?.height ?? 0,
          inside: p.building?.name ?? null,
        });
      }
    }
    return out;
  }
  const available = MISSIONS.map((m) => ({ ...m, destinations: destinationsFor(m) })).filter(
    (m) => m.destinations.length
  );

  const $ = (id) => document.getElementById(id);
  const el = {
    box: $('objective'),
    title: $('obj-title'),
    timer: $('obj-timer'),
    goal: $('obj-goal'),
    where: $('obj-where'),
    dist: $('obj-dist'),
    toast: $('toast'),
    toastTitle: $('toast-title'),
    toastSub: $('toast-sub'),
  };

  const state = { mission: null, target: null, timeLeft: 0, lastTitle: null, passed: 0, failed: 0 };

  const distanceTo = (t, pos) =>
    t.pts ? distanceToPolygon(pos.x, pos.z, t.pts) : Math.hypot(t.center.x - pos.x, t.center.z - pos.z);

  // Start a new mission. measure(target) gives the walking distance in meters (for the timer).
  function start(pos, measure) {
    const fresh = available.filter((m) => m.title !== state.lastTitle);
    const options = [];
    for (const m of fresh.length ? fresh : available) {
      const far = m.destinations.filter((t) => distanceTo(t, pos) >= MIN_TRIP);
      if (far.length) {
        far.sort((a, b) => distanceTo(a, pos) - distanceTo(b, pos));
        options.push({ m, t: far[0] });
      }
    }
    const choice = options.length ? pick(options) : null;
    if (!choice) return false;

    state.mission = choice.m;
    state.target = choice.t;
    state.lastTitle = choice.m.title;
    // About 20 s plus 1 s per 7 m of walking: you'll need to run part of the way
    state.timeLeft = Math.round(20 + measure(choice.t) / 7);

    el.title.textContent = choice.m.title;
    el.goal.textContent = choice.m.goal(choice.t.name);
    el.where.textContent = choice.t.inside ? `Inside ${choice.t.inside}` : '';
    el.timer.textContent = formatTime(state.timeLeft);
    el.timer.classList.remove('urgent');
    el.box.classList.remove('hidden');
    return true;
  }

  function toast(title, sub, passed) {
    el.toastTitle.textContent = title;
    el.toastSub.textContent = sub;
    el.toast.className = '';
    void el.toast.offsetWidth; // restart the animation
    el.toast.className = passed ? 'show passed' : 'show failed';
  }

  function end() {
    state.mission = null;
    state.target = null;
    el.box.classList.add('hidden');
  }

  // Call every frame. routeLength: meters left along the GPS route.
  // Returns 'passed' or 'failed' when the mission ends, otherwise null.
  function update(dt, pos, routeLength) {
    if (!state.target) return null;
    state.timeLeft -= dt;
    if (distanceTo(state.target, pos) <= ARRIVE_DISTANCE) {
      state.passed++;
      toast('Mission passed', `${state.mission.passed} (${formatTime(state.timeLeft)} to spare)`, true);
      end();
      return 'passed';
    }
    if (state.timeLeft <= 0) {
      state.failed++;
      toast('Mission failed', `You didn't make it to ${state.target.name} in time.`, false);
      end();
      return 'failed';
    }
    el.timer.textContent = formatTime(state.timeLeft);
    el.timer.classList.toggle('urgent', state.timeLeft < 10);
    el.dist.textContent = `${Math.round(routeLength)} m`;
    return null;
  }

  return {
    start,
    update,
    stop: end,
    get target() {
      return state.target;
    },
    get score() {
      return { passed: state.passed, failed: state.failed };
    },
  };
}
