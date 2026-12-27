/**
 * Sprout Scamper rules, with no drawing and no page. The garden buddy runs up a path with three
 * lanes. `distance` is how far it has run, in meters; everything on the path sits at a distance
 * (`at`) in a lane (-1 left, 0 middle, 1 right).
 *
 * What stands on the path:
 *   low      a flower pot, watering can or melon: hop over it
 *   high     a vine arch: slide under it
 *   tall     a stack of hay: go round it
 *   pumpkin  rolls toward the buddy: hop over it or go round it
 *   bed      a long planter box. One with a ramp can be run up, and its top is a second path
 */

export const LANE = 2;
export const LANES = [-1, 0, 1];
export const MAX_HEARTS = 3;
export const VIEW = 72;           // how far ahead the path is filled in
export const BED_H = 1.4;
export const RAMP = 3.2;          // meters of ramp in front of a bed
export const STAND = 1.15;        // how tall the buddy is, for hits
export const CROUCH = 0.6;
export const GRAVITY = 30;
export const JUMP_V = 10.6;
export const DROP_V = -17;        // sliding in the air drops the buddy to the ground first
export const SLIDE_TIME = 0.68;
export const STEER_V = 11.5;
export const FLY_H = 3.7;
export const CHASE_START = 3.2;   // seconds the boss shows at the start of a run
export const CHASE_TIME = 6;      // and after a bump
export const BOSS_FAR = 9;        // too far behind to see
export const PLACE_LENGTH = 300;  // meters in each part of the garden

export const LOW_H = 0.85;
export const HIGH_FROM = 0.95;    // a vine arch hangs from here up
export const HIGH_TO = 2.6;
const HALF = { low: 0.42, high: 0.34, tall: 0.62, pumpkin: 0.55 };

// `grow` is the speed added for every 100 points, up to `top`. The room between things grows with it.
export const PACES = Object.freeze([
  { name: 'Easy', start: 7, grow: 0.35, top: 12.6, gap: 1.85 },
  { name: 'Harder', start: 9.2, grow: 0.5, top: 18.2, gap: 1.42 },
  { name: 'Very tough', start: 11.4, grow: 0.6, top: 22.2, gap: 1.16 },
]);
export const LEVEL_POINTS = 200;  // every so many points the game says that the run got faster

export const POWERS = Object.freeze({
  bees: { name: 'Bee friends', icon: '🐝', time: 9, note: 'Bees fetch every dewdrop.' },
  bubble: { name: 'Bubble', icon: '🫧', time: 0, note: 'It takes the next bump for you.' },
  puff: { name: 'Dandelion puff', icon: '🌬️', time: 6, note: 'Float over the garden.' },
  sun: { name: 'Sunshine', icon: '☀️', time: 10, note: 'Every point counts twice.' },
});
export const POWER_IDS = Object.keys(POWERS);

export const PLACES = Object.freeze(['Veggie Patch', 'Berry Lane', 'Pumpkin Field', 'Firefly Garden']);

// Questions: the run slows down, and the gates wait until the learner has picked a lane.
export const FIRST_GATE = 70;
export const GATE_GAP = 135;
export const GATE_LEAD = 46;
export const GATE_AGAIN = 27;
export const GATE_SPEED = 5.2;
export const GATE_WAIT = 5;       // the buddy waits this far in front of the gates

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const pace = value => (Number.isInteger(value) ? clamp(value, 1, PACES.length) : 1);
export const placeAt = distance => Math.floor(Math.max(0, distance) / PLACE_LENGTH) % PLACES.length;

/** A repeatable random source for tests. */
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How fast the buddy runs with this many points, in meters a second. */
export function speedAt(points, mode = 1) {
  const p = PACES[pace(mode) - 1];
  return Math.min(p.top, p.start + p.grow * Math.max(0, points) / 100);
}
/** The speed as a number to show: 1 at the start, one more for every LEVEL_POINTS, until the top speed. */
export function speedLevel(points, mode = 1) {
  const p = PACES[pace(mode) - 1];
  const most = 1 + Math.ceil((p.top - p.start) / p.grow * 100 / LEVEL_POINTS - 1e-9);
  return Math.min(most, 1 + Math.floor(Math.max(0, points) / LEVEL_POINTS));
}
/** About how fast the run will be when the buddy gets to `at`: a meter with its dewdrops is worth some 2 points. */
const speedThere = (run, at) => speedAt(run.points + Math.max(0, at - run.distance) * 2, run.mode);

export function makeRun({ mode = 1, learning = false, rng = Math.random } = {}) {
  mode = pace(mode);
  return {
    mode, learning, rng,
    time: 0, distance: 0, v: PACES[mode - 1].start * 0.55,
    body: { lane: 0, x: 0, y: 0, vy: 0, slide: 0, hop: 0 },
    hearts: MAX_HEARTS, grace: 0, chase: CHASE_START, over: false,
    points: 0, bees: 0, puff: 0, sun: 0, bubble: false, soft: false,
    obs: [], drops: [], gifts: [],
    nextRow: 22, nextGift: 95, nextGate: learning ? FIRST_GATE : Infinity, quiz: null,
    last: '', serial: 0,
    stats: { drops: 0, jumps: 0, slides: 0, beds: 0, powers: 0, gates: 0 },
  };
}

/* ---------- the path ---------- */

const pickFrom = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
function shuffled(rng, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function put(run, kind, lane, at, more = {}) {
  const o = { id: ++run.serial, kind, lane, at, look: Math.floor(run.rng() * 3), born: run.time, hit: false, ...more };
  run.obs.push(o);
  return o;
}
const drop = (run, lane, at, y = 0.55) => run.drops.push({ id: ++run.serial, lane, at, y, born: run.time, taken: false });
function dropLine(run, lane, from, n, y = 0.55, step = 1.5) {
  for (let i = 0; i < n; i++) drop(run, lane, from + i * step, y);
}
/** Dewdrops over something to hop, on the curve a jump makes. */
function dropArc(run, lane, at, speed) {
  const reach = speed * (2 * JUMP_V / GRAVITY);
  for (let i = 0; i < 5; i++) {
    const k = (i + 0.5) / 5;
    const t = k * 2 * JUMP_V / GRAVITY;
    drop(run, lane, at - reach / 2 + reach * k, 0.55 + Math.max(0, JUMP_V * t - GRAVITY * t * t / 2) * 0.85);
  }
}

/** Where a rolling pumpkin is now. It starts when the buddy gets close, and stands still when the run does. */
export function spotOf(o, distance) {
  if (o.kind !== 'pumpkin') return o.at;
  return o.at - 0.42 * clamp(34 - (o.at - distance), 0, 80);
}

/*
 * Each piece of path starts at `at` and returns its length. `gap` is the room the learner needs
 * to see one thing and get ready for the next at this speed. Every piece leaves a way through.
 */
const PIECES = {
  // One row: a thing or two to hop over.
  hops(run, at, gap, speed, tier) {
    const n = tier === 0 ? 1 : 1 + Math.floor(run.rng() * 3);
    const lanes = shuffled(run.rng, LANES).slice(0, n);
    lanes.forEach(lane => put(run, 'low', lane, at));
    dropArc(run, lanes[0], at, speed);
    return 0;
  },
  // One row of vine arches to slide under.
  arches(run, at, gap, speed, tier) {
    const n = tier === 0 ? 1 : 1 + Math.floor(run.rng() * 3);
    const lanes = shuffled(run.rng, LANES).slice(0, n);
    lanes.forEach(lane => put(run, 'high', lane, at));
    dropLine(run, lanes[0], at - 3, 5, 0.4);
    return 0;
  },
  // Hay to go round, with one lane always open.
  hay(run, at, gap, speed, tier) {
    const lanes = shuffled(run.rng, LANES);
    put(run, 'tall', lanes[0], at);
    if (tier > 0) put(run, tier > 1 && run.rng() < 0.6 ? 'tall' : pickFrom(run.rng, ['low', 'high']), lanes[1], at);
    dropLine(run, lanes[2], at - 3.5, 6);
    return 0;
  },
  // Two rows close together: hop, then slide.
  hopSlide(run, at, gap) {
    const lane = pickFrom(run.rng, LANES);
    const first = run.rng() < 0.5;
    const next = at + Math.max(gap * 0.85, 9);
    for (const l of LANES) {
      put(run, l === lane ? (first ? 'low' : 'high') : pickFrom(run.rng, ['tall', 'low']), l, at);
      if (l === lane || run.rng() < 0.6) put(run, first ? 'high' : 'low', l, next);
    }
    dropLine(run, lane, at + 2, Math.max(3, Math.floor((next - at - 4) / 1.5)));
    return next - at;
  },
  // A planter box with a ramp: up and along the top for the good drops.
  bed(run, at, gap, speed, tier) {
    const lanes = shuffled(run.rng, LANES);
    const len = pickFrom(run.rng, [12, 18]) + (tier > 1 ? 6 : 0);
    const from = at + RAMP;
    put(run, 'bed', lanes[0], from, { len, ramp: true });
    dropLine(run, lanes[0], from + 1, Math.floor((len - 2) / 1.5), BED_H + 0.55);
    if (tier > 0) put(run, 'tall', lanes[1], at);
    if (tier > 1 || run.rng() < 0.5) put(run, pickFrom(run.rng, ['low', 'high']), lanes[2], from + len * 0.6);
    return RAMP + len;
  },
  // Two planter boxes side by side. One has a ramp; the open lane stays on the ground.
  twoBeds(run, at) {
    const lanes = shuffled(run.rng, LANES);
    const from = at + RAMP;
    const len = 18;
    put(run, 'bed', lanes[0], from, { len, ramp: true });
    put(run, 'bed', lanes[1], from, { len, ramp: run.rng() < 0.5 });
    put(run, pickFrom(run.rng, ['low', 'high']), lanes[2], from + len * 0.55);
    dropLine(run, lanes[0], from + 1, 5, BED_H + 0.55);
    dropLine(run, lanes[1], from + 9, 5, BED_H + 0.55);
    return RAMP + len;
  },
  // Box, hop, box. Falling between them is fine: the lanes beside are open.
  bedHop(run, at, gap, speed) {
    const lane = pickFrom(run.rng, LANES);
    const from = at + RAMP;
    const jump = Math.max(4, speed * 0.42);
    put(run, 'bed', lane, from, { len: 12, ramp: true });
    put(run, 'bed', lane, from + 12 + jump, { len: 12, ramp: false });
    dropLine(run, lane, from + 2, 5, BED_H + 0.55);
    dropArcAt(run, lane, from + 12 + jump / 2, BED_H, speed);
    dropLine(run, lane, from + 15 + jump, 5, BED_H + 0.55);
    const side = LANES.filter(l => l !== lane);
    put(run, 'low', side[0], from + 4);
    put(run, 'high', side[1], from + 6);
    return RAMP + 24 + jump;
  },
  // Pumpkins roll down one or two lanes.
  pumpkins(run, at, gap, speed, tier) {
    const lanes = shuffled(run.rng, LANES);
    put(run, 'pumpkin', lanes[0], at + 24);
    if (tier > 1) put(run, 'pumpkin', lanes[1], at + 24 + Math.max(8, gap * 0.8));
    dropLine(run, lanes[2], at + 4, 7);
    return 26 + (tier > 1 ? Math.max(8, gap * 0.8) : 0);
  },
  // Nothing in the way: a trail of dewdrops that winds from lane to lane.
  trail(run, at, gap, speed) {
    let lane = pickFrom(run.rng, LANES);
    const step = Math.max(6, speed * 0.75);
    for (let i = 0; i < 3; i++) {
      dropLine(run, lane, at + i * step, 4, 0.55, Math.min(1.5, step / 5));
      lane = lane === 0 ? pickFrom(run.rng, [-1, 1]) : 0;
    }
    return step * 3;
  },
};
function dropArcAt(run, lane, at, base, speed) {
  const before = run.drops.length;
  dropArc(run, lane, at, speed);
  for (const d of run.drops.slice(before)) d.y += base;
}

const TIERS = [
  ['hops', 'arches', 'hay', 'trail', 'bed'],
  ['hops', 'arches', 'hay', 'hopSlide', 'bed', 'bed', 'twoBeds', 'pumpkins', 'trail'],
  ['hops', 'arches', 'hay', 'hay', 'hopSlide', 'hopSlide', 'bed', 'twoBeds', 'bedHop', 'bedHop', 'pumpkins', 'trail'],
];
export const PIECE_NAMES = Object.keys(PIECES);

export function tierAt(distance, mode) {
  const easy = [140, 420], usual = [80, 260];
  const [one, two] = mode === 1 ? easy : usual;
  return distance < one ? 0 : distance < two ? 1 : 2;
}

/** Put one piece on the path (tests use this to check each kind). Returns where it ends. */
export function addPiece(run, name, at, tier = 2) {
  const speed = speedThere(run, at);
  return at + PIECES[name](run, at, speed * PACES[run.mode - 1].gap, speed, tier);
}

function fillPath(run) {
  // While the gates are up the path past them stays clear.
  while (!run.quiz && run.nextRow < run.distance + VIEW) {
    const at = run.nextRow;
    const speed = speedThere(run, at);
    const gap = speed * PACES[run.mode - 1].gap;
    if (at > run.nextGate - 34) {
      // Room for the last piece to finish before the question.
      if (at > run.nextGate) return;
      dropLine(run, 0, at, 4);
      run.nextRow = run.nextGate + 0.01;
      return;
    }
    const tier = tierAt(at, run.mode);
    const names = TIERS[tier].filter(n => n !== run.last);
    const name = pickFrom(run.rng, names);
    run.last = name;
    const end = addPiece(run, name, at, tier);
    run.nextRow = end + gap + run.rng() * 3;
    if (run.nextRow > run.nextGift && run.nextRow < run.nextGate - 20) {
      const kind = pickFrom(run.rng, POWER_IDS);
      run.gifts.push({ id: ++run.serial, kind, lane: pickFrom(run.rng, LANES), at: end + gap * 0.5, y: 0.8, born: run.time, taken: false });
      run.nextGift = run.nextRow + (run.learning ? 190 : 130) + run.rng() * 60;
    }
  }
}

/* ---------- moving ---------- */

const laneOf = x => clamp(Math.round(x / LANE), -1, 1);

/** The height of the path under a lane: 0 on the ground, the ramp's slope, or a planter's top. */
export function floorAt(obs, lane, distance) {
  let h = 0;
  for (const o of obs) {
    if (o.kind !== 'bed' || o.lane !== lane) continue;
    if (distance >= o.at && distance <= o.at + o.len) h = Math.max(h, BED_H);
    else if (o.ramp && distance > o.at - RAMP && distance < o.at) h = Math.max(h, BED_H * (distance - o.at + RAMP) / RAMP);
  }
  return h;
}

/** One small step for the buddy's body. `ahead` is the distance after this step. */
export function moveBody(b, obs, before, ahead, dt, fly = false) {
  const target = b.lane * LANE;
  b.x += clamp(target - b.x, -STEER_V * dt, STEER_V * dt);
  if (fly) {
    b.y += (FLY_H - b.y) * Math.min(1, dt * 5);
    b.vy = 0;
    b.slide = 0;
    return { ground: 0, wall: false, landed: false };
  }
  const lane = laneOf(b.x);
  const ground = floorAt(obs, lane, ahead);
  const was = floorAt(obs, lane, before);
  const falling = b.y > was + 0.001 || b.vy > 0;
  let landed = false, wall = false;
  if (falling) {
    b.vy -= GRAVITY * dt;
    b.y += b.vy * dt;
    if (b.y <= ground && b.vy <= 0) {
      if (ground - b.y > 0.5) wall = true;
      else { b.y = ground; b.vy = 0; landed = true; }
    }
  } else if (ground - b.y > 0.5) wall = true;
  else if (ground >= b.y) { b.y = ground; b.vy = 0; }
  if (b.slide > 0 && b.y <= ground + 0.02) b.slide = Math.max(0, b.slide - dt);
  return { ground, wall, landed };
}

/** What the buddy is touching, or null. */
export function touching(b, obs, distance) {
  const tall = b.slide > 0 ? CROUCH : STAND;
  for (const o of obs) {
    if (o.kind === 'bed' || o.hit) continue;
    if (Math.abs(spotOf(o, distance) - distance) > HALF[o.kind] || Math.abs(o.lane * LANE - b.x) > 1.15) continue;
    if ((o.kind === 'low' || o.kind === 'pumpkin') && b.y > LOW_H) continue;
    if (o.kind === 'high' && (b.y + tall < HIGH_FROM || b.y > HIGH_TO)) continue;
    if (o.kind === 'tall' && b.y > 2.4) continue;
    return o;
  }
  return null;
}

const awake = run => !run.over;
/** Any press tells the gates that the learner is choosing. */
function chose(run) { if (run.quiz?.stage === 'open') run.quiz.touched = true; }

/** Move one lane. Returns 'steer', 'nudge' (a planter box is in the way) or ''. */
export function steer(run, dir) {
  const b = run.body;
  if (!awake(run) || !dir) return '';
  chose(run);
  const lane = clamp(b.lane + Math.sign(dir), -1, 1);
  if (lane === b.lane) return '';
  if (run.puff <= 0 && floorAt(run.obs, lane, run.distance) - b.y > 0.5) return 'nudge';
  b.lane = lane;
  return 'steer';
}

export function jump(run) {
  const b = run.body;
  if (!awake(run) || run.puff > 0) return false;
  chose(run);
  const ground = floorAt(run.obs, laneOf(b.x), run.distance);
  if (b.y > ground + 0.05 || b.vy > 0) {
    b.hop = 0.14; // pressed just before landing: hop as soon as the feet touch
    return false;
  }
  b.vy = JUMP_V;
  b.slide = 0;
  b.hop = 0;
  run.stats.jumps++;
  return true;
}

export function slide(run) {
  const b = run.body;
  if (!awake(run) || run.puff > 0) return false;
  chose(run);
  if (b.slide > SLIDE_TIME * 0.6) return false;
  const ground = floorAt(run.obs, laneOf(b.x), run.distance);
  if (b.y > ground + 0.05) b.vy = Math.min(b.vy, DROP_V);
  b.slide = SLIDE_TIME;
  b.hop = 0;
  run.stats.slides++;
  return true;
}

/* ---------- power-ups ---------- */

export function givePower(run, kind) {
  if (!POWERS[kind]) return;
  run.stats.powers++;
  if (kind === 'bubble') run.bubble = true;
  else run[kind] = POWERS[kind].time;
  if (kind === 'puff') {
    // A trail of dewdrops in the air, winding across the lanes while the buddy floats.
    let lane = run.body.lane;
    const speed = flyingSpeed(run);
    const end = run.distance + speed * (POWERS.puff.time - 0.5);
    for (let at = run.distance + speed * 0.8, i = 0; at < end; at += 1.6, i++) {
      if (i && i % 7 === 0) lane = lane === 0 ? pickFrom(run.rng, [-1, 1]) : 0;
      drop(run, lane, at, FLY_H + 0.6);
    }
  }
}
const flyingSpeed = run => speedAt(run.points, run.mode) + 2;

/* ---------- the boss behind ---------- */

/**
 * How close the boss is behind the buddy, in meters. It shows at the start, comes close after a bump,
 * and stays on the buddy's heels while there is one heart left. It never hurries a question.
 */
export function bossGap(run) {
  if (run.over) return 0;
  if (run.quiz || run.puff > 0) return BOSS_FAR;
  if (run.chase > 0) return run.hearts < MAX_HEARTS ? 2.5 : 3.1;
  return run.hearts === 1 ? 3.1 : BOSS_FAR;
}

/* ---------- question gates ---------- */

/**
 * Put up the gates for a question: the right answer and up to two others, one to a lane.
 * Choices are { index, label, ok, fill, shape }. False when there is nothing to choose.
 */
export function openGates(run, choices, lead = GATE_LEAD) {
  const right = choices.filter(c => c.ok);
  const wrong = shuffled(run.rng, choices.filter(c => !c.ok)).slice(0, 2);
  if (right.length !== 1) return false;
  const shown = shuffled(run.rng, [right[0], ...wrong]);
  const lanes = shown.length === 3 ? LANES : shown.length === 2 ? [-1, 1] : [pickFrom(run.rng, LANES)];
  run.quiz = {
    stage: 'open', at: run.distance + lead, touched: false, picked: null,
    gates: shown.map((c, i) => ({ ...c, lane: lanes[i] })),
  };
  return true;
}
/** No question to ask right now: run on, and try again later. */
export function skipGates(run) {
  run.quiz = null;
  run.nextGate = run.distance + GATE_GAP / 2;
  run.nextRow = run.distance + 26;
}
/** The answer to the gate the buddy ran through. A miss puts the other gates up again. */
export function markGate(run, index, ok) {
  const q = run.quiz;
  if (!q || q.stage !== 'wait' || q.picked !== index) return false;
  if (ok) {
    run.quiz = null;
    run.stats.gates++;
    run.hearts = Math.min(MAX_HEARTS, run.hearts + 1);
    run.nextGate = run.distance + GATE_GAP;
    run.nextRow = run.distance + 26;
  } else openGates(run, q.gates.filter(g => g.index !== index), GATE_AGAIN);
  return true;
}

/* ---------- the run ---------- */

function targetSpeed(run) {
  if (run.puff > 0) return flyingSpeed(run);
  const q = run.quiz;
  if (q) {
    const lane = laneOf(run.body.x);
    // Nobody has picked yet, or this lane has no gate: slow to a stop just in front and wait.
    if (q.stage === 'open' && (!q.touched || !q.gates.some(g => g.lane === lane && run.body.lane === lane))) {
      const ease = clamp((q.at - GATE_WAIT - run.distance) * 1.7, 0, GATE_SPEED);
      return ease < 0.1 ? 0 : ease;
    }
    return GATE_SPEED;
  }
  return speedAt(run.points, run.mode) * (run.grace > 0.8 ? 0.6 : 1);
}

/** Move the run on by dt seconds. Returns what happened: [{ type, ... }]. */
export function stepRun(run, dt) {
  const events = [];
  const b = run.body;
  for (let left = clamp(dt, 0, 0.1); left > 1e-7 && !run.over;) {
    const t = Math.min(left, 1 / 120);
    left -= t;
    run.time += t;
    const want = targetSpeed(run);
    run.v += clamp(want - run.v, -16 * t, 7 * t);
    if (run.quiz?.stage === 'open' && want === 0) run.v = 0;
    const before = run.distance, level = speedLevel(run.points, run.mode);
    run.distance += run.v * t;
    run.points += run.v * t * (run.sun > 0 ? 2 : 1);
    for (const k of ['bees', 'sun', 'grace', 'chase']) run[k] = Math.max(0, run[k] - t);
    if (b.hop > 0) b.hop = Math.max(0, b.hop - t);
    if (run.puff > 0) {
      run.puff = Math.max(0, run.puff - t);
      if (run.puff === 0) { run.soft = true; events.push({ type: 'down' }); }
    }
    if (placeAt(run.distance) !== placeAt(before)) events.push({ type: 'place', place: placeAt(run.distance) });
    fillPath(run);

    const flying = run.puff > 0;
    const move = moveBody(b, run.obs, before, run.distance, t, flying);
    if (move.landed) {
      events.push({ type: 'land' });
      if (run.soft) { run.soft = false; run.grace = Math.max(run.grace, 0.7); }
      if (b.hop > 0 && jump(run)) events.push({ type: 'jump' });
    }
    // Walking into the front of a planter box: a bump, and a boost up onto it.
    if (move.wall) {
      b.y = BED_H;
      b.vy = 5;
      b.slide = 0;
      bump(run, events, null);
    }
    if (!flying && b.y >= BED_H && move.ground === BED_H) {
      const bed = run.obs.find(o => o.kind === 'bed' && o.lane === laneOf(b.x) && run.distance >= o.at && run.distance <= o.at + o.len);
      if (bed && !bed.climbed) { bed.climbed = true; run.stats.beds++; }
    }
    if (!flying && !run.over) {
      const o = touching(b, run.obs, run.distance);
      if (o) { o.hit = true; bump(run, events, o); }
    }

    for (const d of run.drops) {
      if (d.taken || d.at - run.distance > 3.2 || run.distance - d.at > 1.2) continue;
      const close = Math.abs(d.at - run.distance) < 0.75 && Math.abs(d.lane * LANE - b.x) < 0.95 && Math.abs(d.y - (b.y + 0.6)) < 1.05;
      if (!close && run.bees <= 0) continue;
      d.taken = true;
      run.stats.drops++;
      run.points += run.sun > 0 ? 4 : 2;
      events.push({ type: 'drop', id: d.id });
    }
    for (const g of run.gifts) {
      if (g.taken || Math.abs(g.at - run.distance) > 0.9 || Math.abs(g.lane * LANE - b.x) > 1.1 || b.y > g.y + 1.1) continue;
      g.taken = true;
      givePower(run, g.kind);
      events.push({ type: 'power', kind: g.kind });
    }

    if (speedLevel(run.points, run.mode) > level) events.push({ type: 'faster', level: speedLevel(run.points, run.mode) });

    const q = run.quiz;
    if (!q && run.distance >= run.nextGate && run.puff <= 0 && !run.soft) {
      // The game answers with openGates or skipGates.
      run.quiz = { stage: 'soon', at: Infinity, gates: [], touched: false, picked: null };
      events.push({ type: 'gate' });
    } else if (q?.stage === 'open' && run.distance >= q.at) {
      const gate = q.gates.find(g => g.lane === laneOf(b.x)) || q.gates[0];
      q.stage = 'wait';
      q.picked = gate.index;
      events.push({ type: 'pick', index: gate.index, lane: gate.lane });
    }
  }
  const behind = run.distance - 9;
  if (run.obs.length && run.obs.some(o => o.at + (o.len || 0) < behind)) run.obs = run.obs.filter(o => o.at + (o.len || 0) >= behind);
  if (run.drops[0] && run.drops.some(d => d.taken || d.at < behind)) run.drops = run.drops.filter(d => !d.taken && d.at >= behind);
  if (run.gifts.some(g => g.taken || g.at < behind)) run.gifts = run.gifts.filter(g => !g.taken && g.at >= behind);
  return events;
}

function bump(run, events, o) {
  if (run.grace > 0) return;
  if (run.bubble) {
    run.bubble = false;
    run.grace = 0.8;
    events.push({ type: 'popped', id: o?.id });
    return;
  }
  run.hearts--;
  run.grace = 1.7;
  run.chase = CHASE_TIME;
  events.push({ type: 'bump', id: o?.id });
  if (run.hearts <= 0) {
    run.over = true;
    events.push({ type: 'over' });
  }
}

/* ---------- what is kept between runs ---------- */

/** One goal at a time. Each one done grows a flower on the start card. */
export const GOALS = Object.freeze([
  { stat: 'drops', n: 30, text: 'Catch 30 dewdrops in one run' },
  { stat: 'jumps', n: 8, text: 'Hop 8 times in one run' },
  { stat: 'slides', n: 6, text: 'Slide 6 times in one run' },
  { stat: 'beds', n: 2, text: 'Run on top of 2 planter boxes in one run' },
  { stat: 'meters', n: 300, text: 'Reach Berry Lane, 300 meters' },
  { stat: 'powers', n: 2, text: 'Get 2 power-ups in one run' },
  { stat: 'drops', n: 90, text: 'Catch 90 dewdrops in one run' },
  { stat: 'meters', n: 600, text: 'Reach the Pumpkin Field, 600 meters' },
  { stat: 'beds', n: 6, text: 'Run on top of 6 planter boxes in one run' },
  { stat: 'jumps', n: 30, text: 'Hop 30 times in one run' },
  { stat: 'meters', n: 900, text: 'Reach the Firefly Garden, 900 meters' },
  { stat: 'drops', n: 200, text: 'Catch 200 dewdrops in one run' },
]);
export const FLOWERS = ['🌷', '🌻', '🌼', '🪻', '🌺', '🌹', '🌸', '🪷', '💐', '🏵️', '🌾', '🍀'];

export const statOf = (run, stat) => (stat === 'meters' ? Math.floor(run.distance) : run.stats[stat] || 0);

export function readSave(text) {
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* start fresh */ }
  const whole = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return {
    best: [0, 1, 2].map(i => whole(raw?.best?.[i])),
    goal: Math.min(GOALS.length, whole(raw?.goal)),
    drops: whole(raw?.drops),
    mode: raw && Number.isInteger(raw.mode) ? clamp(raw.mode, 0, PACES.length) : 0,
  };
}

/** Add a finished run to what is kept. Returns { save, points, best (a new best), grew (goals done) }. */
export function recordRun(old, run) {
  const points = Math.floor(run.points);
  const best = [...old.best];
  const isBest = points > best[run.mode - 1];
  if (isBest) best[run.mode - 1] = points;
  const grew = [];
  let goal = old.goal;
  // One run can finish the goal on the card, not a whole row of them.
  if (goal < GOALS.length && statOf(run, GOALS[goal].stat) >= GOALS[goal].n) grew.push(goal++);
  return { save: { ...old, best, goal, drops: old.drops + run.stats.drops }, points, best: isBest, grew };
}
