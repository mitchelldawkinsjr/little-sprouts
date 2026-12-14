// Garden brawl rules: a side-view platform fighter after Brawlhalla. Two garden buddies bop each
// other around a floating stage; the more bonks a buddy has taken, the farther a hit sends it.
// Knock the other buddy past the edge of the world to win a life from it.
// x runs across the stage, y is up, feet sit at (x, y). No DOM or renderer here, so tests can
// play whole matches.

export const ROUNDS_TO_WIN = 2;          // best of three rounds
export const LIVES = 2;                  // lives in each round
export const ROUND_SECONDS = 90;
export const BLAST = Object.freeze({ left: -15, right: 15, bottom: -9.5, top: 15 });
export const HALF_W = .42, TALL = 1.25;  // a buddy's body: half its width, and its height
const GRAVITY = 34, FALL_MAX = 15, FAST_FALL = 22;
const RUN = 7, AIR = 6.4, ACCEL_GROUND = 70, ACCEL_AIR = 34, FRICTION = 46;
const LEDGE = .85; // feet this far under a stage edge still climb up onto it
const JUMP = 13.2, AIR_JUMP = 11.8, BLOCK_DEPTH = 3;
const DODGE_TIME = .3, DODGE_COOL = .85, DODGE_SPEED = 9.5;
const SPECIAL_COOL = 1.05, RESPAWN_WAIT = .9, RESPAWN_SAFE = 1.6, HIT_STOP = .055;
const GIFT_FIRST = 6, GIFT_EVERY = [9, 14], GIFT_FALL = 2.4, GIFT_LIFE = 12, GIFT_SIZE = .38;
export const SPAWNS = Object.freeze([-3, 3]);

/** What a falling gift gives. seconds: how long it lasts (honey heals at once). */
export const POWERS = Object.freeze({
  big: { icon: '🍄', name: 'Big buddy', seconds: 9 },
  speed: { icon: '⚡', name: 'Speed', seconds: 9 },
  bubble: { icon: '🫧', name: 'Bubble', seconds: 12 },
  star: { icon: '🌟', name: 'Star power', seconds: 9 },
  feather: { icon: '🪶', name: 'Feather', seconds: 12 },
  honey: { icon: '🍯', name: 'Honey', seconds: 0 },
});
const POWER_IDS = Object.keys(POWERS);
const TIMED = POWER_IDS.filter(id => POWERS[id].seconds > 0);

// The rival buddy: think is seconds between decisions, aim is how often it swings when close,
// dodge how often it dodges a swing, speed its top speed (1 = yours).
export const MODES = Object.freeze([
  { name: 'Easy', think: .5, aim: .45, dodge: .04, speed: .78, special: .12 },
  { name: 'Harder', think: .3, aim: .7, dodge: .16, speed: .9, special: .22 },
  { name: 'Very tough', think: .16, aim: .9, dodge: .32, speed: 1, special: .3 },
]);

// Platforms: { x1, x2, y, solid }. A solid one is the stage block (its top is y, it goes down
// BLOCK_DEPTH); the others are thin and can be jumped through from below or dropped through.
const plat = (x1, x2, y, solid = false) => Object.freeze({ x1, x2, y, solid });
export const STAGES = Object.freeze([
  { name: 'Sunny stump', sky: 'day', platforms: [plat(-6.5, 6.5, 0, true), plat(-4.6, -1.6, 3.1), plat(1.6, 4.6, 3.1)] },
  { name: 'Lily pond', sky: 'pond', platforms: [plat(-5.6, 5.6, 0, true), plat(-1.6, 1.6, 3.4), plat(-7.4, -4.6, 1.9), plat(4.6, 7.4, 1.9)] },
  { name: 'Firefly treetop', sky: 'night', platforms: [plat(-5, 5, 0, true), plat(-3.8, -1, 2.7), plat(1, 3.8, 2.7), plat(-1.3, 1.3, 5.2)] },
]);

// Attacks. start: wind-up seconds, active: seconds the hit can land, end: recovery.
// box: where the hit reaches, from the feet ({ x forward, y up, w, h }). dmg adds bonks;
// base and grow set the knockback (more bonks, farther), angle is its launch angle in degrees.
// both: the hit pushes away from the attacker on either side.
export const MOVES = Object.freeze({
  bop: { start: .06, active: .09, end: .15, dmg: 6, base: 4.2, grow: .052, angle: 32, box: { x: .72, y: .66, w: .95, h: .72 } },
  up: { start: .07, active: .1, end: .16, dmg: 6, base: 4.4, grow: .052, angle: 84, box: { x: .12, y: 1.45, w: 1.15, h: .8 } },
  sweep: { start: .06, active: .1, end: .17, dmg: 5, base: 3.9, grow: .048, angle: 24, box: { x: .7, y: .22, w: 1.15, h: .46 } },
  spike: { start: .08, active: .1, end: .16, dmg: 7, base: 3.8, grow: .045, angle: -42, box: { x: .18, y: -.1, w: .95, h: .62 } },
  dash: { start: .1, active: .22, end: .2, dmg: 9, base: 5.4, grow: .075, angle: 38, box: { x: .62, y: .66, w: 1.05, h: .95 }, special: true },
  spin: { start: .04, active: .3, end: .22, dmg: 5, base: 5, grow: .045, angle: 80, box: { x: 0, y: .66, w: 1.9, h: 1.7 }, special: true, both: true },
  stomp: { start: .12, active: .14, end: .24, dmg: 9, base: 6, grow: .068, angle: 58, box: { x: 0, y: .2, w: 2.9, h: .62 }, special: true, both: true },
});

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export function difficulty(value) {
  return Number.isInteger(value) ? clamp(value, 1, MODES.length) : 1;
}
/** A seeded random number source, so tests and replays are steady. */
export function rng(seed = 1) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fighter(x, face) {
  return {
    x, y: 0, vx: 0, vy: 0, face, ground: true, on: null, airJumps: 1,
    damage: 0, lives: LIVES, out: 0, safe: 0, stun: 0, attack: null, cool: 0, spinUsed: false,
    dodge: 0, dodgeCool: 0, airDodged: false, drop: 0,
    big: 0, speed: 0, bubble: 0, star: 0, feather: 0, hits: 0, kos: 0,
  };
}

/** two: a second child plays the rival; otherwise the rival is a bot at this mode. */
export function makeRun(mode = 1, learning = false, two = false, seed = 1) {
  mode = difficulty(mode);
  const run = {
    mode, learning, two, spec: MODES[mode - 1], stage: STAGES[mode - 1], seed,
    random: rng(seed), round: 1, wins: [0, 0], winner: -1, roundWinner: -1, done: false, roundOver: false,
    time: 0, clock: ROUND_SECONDS, stop: 0, gifts: [], giftTimer: GIFT_FIRST, giftId: 0,
    players: [], bots: [{}, {}],
  };
  startRound(run);
  return run;
}

function startRound(run) {
  run.players = [fighter(SPAWNS[0], 1), fighter(SPAWNS[1], -1)];
  run.clock = ROUND_SECONDS;
  run.gifts = [];
  run.giftTimer = GIFT_FIRST;
  run.roundOver = false;
  run.roundWinner = -1;
  run.stop = 0;
  run.bots = [{}, {}];
}

/** After a round ends (and before the match is over), set up the next one. */
export function nextRound(run) {
  if (run.done || !run.roundOver) return false;
  run.round++;
  startRound(run);
  return true;
}

export const scaleOf = p => (p.big > 0 ? 1.3 : 1);
export const isOut = p => p.out > 0 || p.lives <= 0;
const invulnerable = p => p.safe > 0 || p.dodge > 0 || isOut(p);
export function mainPlatform(stage) {
  return stage.platforms.find(p => p.solid) || stage.platforms[0];
}

/** Which move a swing turns into, from the direction held. */
export function moveFor(kind, input, ground) {
  const up = (input.y || 0) > .5;
  const down = (input.y || 0) < -.5;
  if (kind === 'special') return up ? 'spin' : down ? 'stomp' : 'dash';
  if (up) return 'up';
  if (down) return ground ? 'sweep' : 'spike';
  return 'bop';
}

/** A gift was answered right (or a bot touched it): the buddy gets its power. */
export function givePower(run, who, power) {
  const p = run.players[who];
  if (!p || !POWERS[power]) return;
  if (power === 'honey') p.damage = Math.max(0, p.damage - 35);
  else p[power] = POWERS[power].seconds;
  if (power === 'feather') p.airJumps = Math.max(p.airJumps, 3);
}

/** The hit box of a swing in the stage's units, or null when it can't land right now. */
export function hitBox(p) {
  const a = p.attack;
  if (!a) return null;
  const m = MOVES[a.id];
  if (a.t < m.start || a.t >= m.start + m.active) return null;
  const s = scaleOf(p);
  const cx = p.x + m.box.x * s * p.face;
  const cy = p.y + m.box.y * s;
  return { x1: cx - m.box.w * s / 2, x2: cx + m.box.w * s / 2, y1: cy - m.box.h * s / 2, y2: cy + m.box.h * s / 2 };
}
export function bodyBox(p) {
  const s = scaleOf(p);
  return { x1: p.x - HALF_W * s, x2: p.x + HALF_W * s, y1: p.y, y2: p.y + TALL * s };
}
const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** How hard a move sends a buddy that already has `damage` bonks (speed, in units per second). */
export function knockback(move, damage, power = 1, resist = 1) {
  return (move.base + damage * move.grow) * 2.25 * power * resist;
}

function land(p, platform) {
  p.ground = true;
  p.on = platform;
  p.vy = 0;
  p.airJumps = p.feather > 0 ? 3 : 1;
  p.airDodged = false;
  p.spinUsed = false;
}

function move(run, p, dt) {
  const s = scaleOf(p);
  const hw = HALF_W * s;
  const prevX = p.x;
  p.x += p.vx * dt;
  for (const b of run.stage.platforms) {
    if (!b.solid) continue;
    if (p.x + hw > b.x1 && p.x - hw < b.x2 && p.y < b.y - .02 && p.y + TALL * s > b.y - BLOCK_DEPTH) {
      if (p.y > b.y - LEDGE && p.vy < 4 && p.stun <= 0) {
        // Close enough to the top: climb onto the edge instead of sliding down the side.
        p.y = b.y;
        land(p, b);
        continue;
      }
      p.x = prevX <= (b.x1 + b.x2) / 2 ? b.x1 - hw : b.x2 + hw;
      p.vx = 0;
    }
  }
  const prevY = p.y; // after any climb onto an edge above
  p.y += p.vy * dt;
  const wasGround = p.ground;
  p.ground = false;
  p.on = null;
  for (const b of run.stage.platforms) {
    const feet = p.x + hw * .55 > b.x1 && p.x - hw * .55 < b.x2;
    if (!feet) continue;
    if (p.vy <= 0 && prevY >= b.y - .001 && p.y <= b.y && (b.solid || p.drop <= 0)) {
      p.y = b.y;
      if (!wasGround && run.events) run.events.push({ type: 'land', who: run.players.indexOf(p), hard: p.vy < -12 });
      land(p, b);
    } else if (b.solid && p.vy > 0 && prevY + TALL * s <= b.y - BLOCK_DEPTH && p.y + TALL * s > b.y - BLOCK_DEPTH) {
      p.y = b.y - BLOCK_DEPTH - TALL * s;
      p.vy = 0;
    }
  }
}

function startAttack(p, id, input = {}) {
  p.attack = { id, t: 0, landed: false };
  if (MOVES[id].special) p.cool = SPECIAL_COOL;
  if (id === 'spin') {
    p.spinUsed = true;
    p.vy = 14.5;
    p.vx = (input.x || 0) * AIR;
    p.ground = false;
  }
}

function control(run, p, input, dt, events, who) {
  const speedUp = p.speed > 0 ? 1.32 : 1;
  const x = clamp(input.x || 0, -1, 1);
  const y = clamp(input.y || 0, -1, 1);
  const busy = !!p.attack;
  // Run and drift. Swings keep a little air drift but plant the feet on the ground.
  const top = (p.ground ? RUN : AIR) * speedUp;
  const spinning = p.attack?.id === 'spin';
  const want = busy && !spinning ? (p.ground ? 0 : x * top * .5) : x * top;
  const accel = p.ground ? (Math.abs(want) > .01 ? ACCEL_GROUND : FRICTION) : ACCEL_AIR;
  const diff = want - p.vx;
  if (!(p.attack?.id === 'dash')) p.vx += clamp(diff, -accel * dt, accel * dt);
  if (!busy && Math.abs(x) > .3) p.face = x > 0 ? 1 : -1;

  // Drop through a thin platform by holding down.
  if (p.ground && !p.on?.solid && y < -.6 && !busy && p.drop <= 0 && input.drop !== false) {
    p.drop = .28;
    p.ground = false;
    p.y -= .04;
    p.vy = -2;
  }
  // Fast fall.
  if (!p.ground && y < -.6 && p.vy < 3 && !busy) p.vy = Math.min(p.vy, -FAST_FALL * .85);

  if (input.jump && !busy) {
    if (p.ground) {
      p.vy = JUMP * (p.speed > 0 ? 1.08 : 1);
      p.ground = false;
      events.push({ type: 'jump', who });
    } else if (p.airJumps > 0) {
      p.airJumps--;
      p.vy = AIR_JUMP;
      events.push({ type: 'jump', who, air: true });
    }
  }
  if (input.dodge && !busy && p.dodgeCool <= 0 && !(p.airDodged && !p.ground)) {
    p.dodge = DODGE_TIME;
    p.dodgeCool = DODGE_COOL;
    if (!p.ground) p.airDodged = true;
    const len = Math.hypot(x, y);
    if (len > .3) {
      p.vx = x / len * DODGE_SPEED;
      if (!p.ground) p.vy = y / len * DODGE_SPEED * .8;
    } else if (!p.ground) p.vy = Math.max(p.vy, 0);
    events.push({ type: 'dodge', who });
    return;
  }
  if (input.special && !busy && p.cool <= 0) {
    const id = moveFor('special', { y }, p.ground);
    if (id === 'spin' && p.spinUsed) return;
    if (Math.abs(x) > .3) p.face = x > 0 ? 1 : -1;
    startAttack(p, id, { x });
    events.push({ type: 'swing', who, move: id });
  } else if (input.hit && !busy) {
    if (Math.abs(x) > .3) p.face = x > 0 ? 1 : -1;
    const id = moveFor('hit', { y }, p.ground);
    startAttack(p, id);
    events.push({ type: 'swing', who, move: id });
  }
}

function advanceAttack(p, dt) {
  const a = p.attack;
  if (!a) return;
  const m = MOVES[a.id];
  if (a.id === 'stomp' && !p.ground && a.t >= m.start) {
    // In the air the stomp dives first and lands its shockwave when the feet touch down.
    // It gives up after a short dive, so stomping off the edge is not a sure fall.
    a.dive = (a.dive || 0) + dt;
    if (a.dive < .6) {
      p.vy = -FAST_FALL;
      p.vx *= .9;
      return;
    }
  }
  a.t += dt;
  if (a.id === 'dash' && a.t < m.start + m.active) {
    p.vx = p.face * (a.t < m.start ? 3 : 13.5) * (p.speed > 0 ? 1.15 : 1);
    if (!p.ground) p.vy = Math.max(p.vy, 0);
  }
  if (a.t >= m.start + m.active + m.end) p.attack = null;
}

function hit(run, who, events) {
  const p = run.players[who];
  const foe = run.players[1 - who];
  const box = hitBox(p);
  if (!box || p.attack.landed || invulnerable(foe) || !overlaps(box, bodyBox(foe))) return;
  p.attack.landed = true;
  const m = MOVES[p.attack.id];
  const side = m.both ? (Math.sign(foe.x - p.x) || p.face) : p.face;
  if (foe.bubble > 0) {
    foe.bubble = 0;
    foe.vx = side * 5;
    p.vx = -side * 4;
    foe.safe = .35;
    events.push({ type: 'blocked', who, target: 1 - who, x: foe.x, y: foe.y + TALL / 2 });
    return;
  }
  foe.damage = Math.min(999, foe.damage + Math.round(m.dmg * (p.big > 0 ? 1.3 : 1)));
  const kb = knockback(m, foe.damage, p.star > 0 ? 1.4 : 1, foe.big > 0 ? .82 : 1);
  const angle = m.angle * Math.PI / 180;
  foe.vx = Math.cos(angle) * kb * side;
  foe.vy = Math.sin(angle) * kb;
  foe.ground = false;
  foe.on = null;
  foe.stun = .1 + kb * .028;
  foe.attack = null;
  foe.dodge = 0;
  foe.spinUsed = false; // a hit gives back the recovery spin
  foe.airJumps = Math.max(foe.airJumps, 1);
  foe.y += .02;
  p.hits++;
  run.stop = HIT_STOP + Math.min(.08, kb * .002);
  events.push({ type: 'hit', who, target: 1 - who, move: p.attack.id, dmg: m.dmg, strong: kb > 22, kb, x: foe.x, y: foe.y + TALL / 2 });
}

function knockedOut(p) {
  return p.x < BLAST.left || p.x > BLAST.right || p.y < BLAST.bottom || p.y > BLAST.top;
}

function respawn(run, who) {
  const p = run.players[who];
  Object.assign(p, {
    x: SPAWNS[who] * .6, y: 6.5, vx: 0, vy: 0, damage: 0, ground: false, on: null, airJumps: 1, stun: 0,
    attack: null, cool: 0, dodge: 0, dodgeCool: 0, safe: RESPAWN_SAFE, spinUsed: false, airDodged: false,
    big: 0, speed: 0, bubble: 0, star: 0, feather: 0, face: who === 0 ? 1 : -1,
  });
}

function endRound(run, winner, events) {
  run.roundOver = true;
  run.roundWinner = winner;
  if (winner >= 0) run.wins[winner]++;
  events.push({ type: 'round', winner, round: run.round });
  if (winner >= 0 && run.wins[winner] >= ROUNDS_TO_WIN) {
    run.done = true;
    run.winner = winner;
    events.push({ type: 'match', winner });
  }
}

function timeUp(run, events) {
  const [a, b] = run.players;
  let winner = -1;
  if (a.lives !== b.lives) winner = a.lives > b.lives ? 0 : 1;
  else if (a.damage !== b.damage) winner = a.damage < b.damage ? 0 : 1;
  // A true tie goes to sudden bonk: both on their last life with a short clock.
  if (winner < 0) {
    for (const p of run.players) { p.lives = 1; }
    run.clock = 20;
    events.push({ type: 'sudden' });
    return;
  }
  endRound(run, winner, events);
}

function spawnGift(run, events) {
  const r = run.random;
  const spots = run.stage.platforms;
  const spot = spots[Math.floor(r() * spots.length)];
  const x = spot.x1 + .5 + r() * Math.max(0, spot.x2 - spot.x1 - 1);
  const power = POWER_IDS[Math.floor(r() * POWER_IDS.length)];
  const gift = { id: ++run.giftId, x, y: 11, vy: -GIFT_FALL, landed: false, life: GIFT_LIFE, power };
  run.gifts.push(gift);
  events.push({ type: 'drop', id: gift.id, power });
}

function stepGifts(run, dt, events) {
  if (!run.gifts.length) {
    run.giftTimer -= dt;
    if (run.giftTimer <= 0) {
      spawnGift(run, events);
      run.giftTimer = GIFT_EVERY[0] + run.random() * (GIFT_EVERY[1] - GIFT_EVERY[0]);
    }
  }
  for (const g of run.gifts) {
    if (!g.landed) {
      const prev = g.y;
      g.y += g.vy * dt;
      for (const b of run.stage.platforms) {
        if (g.x > b.x1 && g.x < b.x2 && prev >= b.y && g.y <= b.y) { g.y = b.y; g.landed = true; }
      }
      if (g.y < BLAST.bottom) g.life = 0;
    } else g.life -= dt;
    if (g.life <= 0) continue;
    const box = { x1: g.x - GIFT_SIZE, x2: g.x + GIFT_SIZE, y1: g.y, y2: g.y + GIFT_SIZE * 2 };
    for (let who = 0; who < 2; who++) {
      const p = run.players[who];
      if (isOut(p) || p.stun > 0 || g.life <= 0 || !overlaps(box, bodyBox(p))) continue;
      g.life = 0;
      g.taken = who;
      const bot = !run.two && who === 1;
      if (bot) givePower(run, who, g.power); // the rival buddy has no questions to answer
      events.push({ type: 'gift', who, power: g.power, id: g.id, bot });
    }
  }
  run.gifts = run.gifts.filter(g => g.life > 0);
}

/**
 * Move the brawl on by dt seconds. inputs: [{ x, y (up is +), jump, hit, special, dodge }] with
 * jump/hit/special/dodge true only on the frame they are pressed. Returns what happened.
 */
export function step(run, dt, inputs = []) {
  const events = [];
  if (run.done || run.roundOver) return events;
  run.events = events;
  if (run.stop > 0) {
    run.stop -= dt;
    run.events = null;
    return events;
  }
  run.time += dt;
  run.clock = Math.max(0, run.clock - dt);
  for (let who = 0; who < 2; who++) {
    const p = run.players[who];
    for (const id of TIMED) if (p[id] > 0) {
      p[id] = Math.max(0, p[id] - dt);
      if (p[id] === 0) events.push({ type: 'power-end', who, power: id });
    }
    p.cool = Math.max(0, p.cool - dt);
    p.dodgeCool = Math.max(0, p.dodgeCool - dt);
    p.dodge = Math.max(0, p.dodge - dt);
    p.safe = Math.max(0, p.safe - dt);
    p.drop = Math.max(0, p.drop - dt);
    if (p.out > 0) {
      p.out -= dt;
      if (p.out <= 0) {
        respawn(run, who);
        events.push({ type: 'respawn', who });
      }
      continue;
    }
    if (p.lives <= 0) continue;
    const input = !run.two && who === 1 ? botInput(run, who, dt) : inputs[who] || {};
    if (p.stun > 0) {
      p.stun -= dt;
      p.vx *= Math.exp(-.9 * dt);
    } else control(run, p, input, dt, events, who);
    advanceAttack(p, dt);
    if (p.dodge > 0 && !p.ground) p.vy -= GRAVITY * .35 * dt;
    else p.vy -= GRAVITY * dt;
    // Falls top out, faster when diving; a buddy flying from a big hit keeps its speed.
    const diving = p.attack?.id === 'stomp' || ((input.y || 0) < -.6 && p.stun <= 0);
    const limit = p.stun > 0 ? Math.max(FALL_MAX, -p.vy) : diving ? FAST_FALL : FALL_MAX;
    p.vy = Math.max(p.vy, -limit);
    move(run, p, dt);
  }
  for (let who = 0; who < 2; who++) {
    if (!isOut(run.players[who]) && run.players[who].stun <= 0) hit(run, who, events);
  }
  for (let who = 0; who < 2; who++) {
    const p = run.players[who];
    if (isOut(p) || !knockedOut(p)) continue;
    p.lives--;
    run.players[1 - who].kos++;
    events.push({ type: 'ko', who, lives: p.lives, x: clamp(p.x, BLAST.left, BLAST.right), y: clamp(p.y, BLAST.bottom, BLAST.top) });
    if (p.lives > 0) p.out = RESPAWN_WAIT;
    else {
      p.out = 0;
      endRound(run, 1 - who, events);
      run.events = null;
      return events;
    }
  }
  stepGifts(run, dt, events);
  if (run.clock <= 0 && !run.roundOver) timeUp(run, events);
  run.events = null;
  return events;
}

/** The rival buddy's thumbs: a small plan it rethinks every `think` seconds. */
export function botInput(run, who, dt) {
  const me = run.players[who];
  const foe = run.players[1 - who];
  const spec = run.spec;
  const bot = run.bots[who] || (run.bots[who] = {});
  const r = run.random;
  bot.wait = (bot.wait || 0) - dt;
  const out = { x: bot.x || 0, y: bot.y || 0, jump: false, hit: false, special: false, dodge: false };
  const main = mainPlatform(run.stage);
  const beside = me.x < main.x1 - .2 || me.x > main.x2 + .2;
  const under = !beside && me.y < main.y - .3;
  // Getting back to the stage can't wait for the next think.
  if ((beside || under) && !me.ground) {
    const center = (main.x1 + main.x2) / 2;
    // Under the stage, first get out past the nearer edge; beside it, head back in.
    out.x = under ? (me.x < center ? -1 : 1) : me.x < center ? 1 : -1;
    out.y = 0;
    const far = Math.min(Math.abs(me.x - main.x1), Math.abs(me.x - main.x2));
    if (!under && me.vy < 0 && me.airJumps > 0 && me.y < main.y + 1.2 + far * .25) out.jump = true;
    else if (!under && me.vy < 0 && me.airJumps === 0 && !me.spinUsed && me.cool <= 0 && !me.attack && me.y < main.y + 1.4) {
      out.y = 1;
      out.special = true;
    } else if (under && me.y < main.y - 2.2 && me.vy < 0 && me.airJumps > 0
      && Math.min(Math.abs(me.x - main.x1), Math.abs(me.x - main.x2)) < .6) out.jump = true;
    bot.x = out.x;
    return out;
  }
  bot.jumped = false;
  // Dodge a swing that is about to land.
  if (foe.attack && !me.attack && me.dodgeCool <= 0 && Math.abs(foe.x - me.x) < 2.3 && Math.abs(foe.y - me.y) < 1.8 && r() < spec.dodge * dt * 12) {
    out.dodge = true;
    out.x = Math.sign(me.x - foe.x) || 1;
    return out;
  }
  if (bot.wait > 0) return { ...out, x: bot.x || 0, y: bot.y || 0 };
  bot.wait = spec.think * (.7 + r() * .6);
  let goal = foe.x;
  let goalY = foe.y;
  const gift = run.gifts.find(g => g.landed || g.y < 6);
  if (gift && (isOut(foe) || Math.abs(gift.x - me.x) < Math.abs(foe.x - me.x) * 1.3)) { goal = gift.x; goalY = gift.y; }
  if (isOut(foe)) { goal = gift ? gift.x : 0; goalY = gift ? gift.y : 0; }
  // Stay on the stage: don't chase a buddy off the edge.
  goal = clamp(goal, main.x1 + .8, main.x2 - .8);
  const dx = goal - me.x;
  const dy = goalY - me.y;
  const fdx = foe.x - me.x;
  const fdy = foe.y - me.y;
  bot.x = Math.abs(dx) > .9 ? Math.sign(dx) * spec.speed : 0;
  bot.y = 0;
  if (dy > 1.6 && (me.ground || (me.vy < 2 && me.airJumps > 0))) out.jump = true;
  if (dy < -1.4 && me.ground && !me.on?.solid) bot.y = -1;
  const close = !isOut(foe) && foe.safe <= 0 && Math.abs(fdx) < 1.55 * scaleOf(me) && fdy > -1 && fdy < 1.9;
  if (close && r() < spec.aim) {
    me.face = fdx >= 0 ? 1 : -1;
    const special = me.cool <= 0 && r() < spec.special;
    const aim = fdy > .9 ? 1 : fdy < -.6 && !me.ground ? -1 : 0;
    out.y = aim;
    out.x = aim ? 0 : me.face;
    if (special) out.special = true;
    else out.hit = true;
    bot.x = 0;
  } else if (!isOut(foe) && me.cool <= 0 && Math.abs(fdy) < .6 && Math.abs(fdx) > 2 && Math.abs(fdx) < 4.5
    && me.x + Math.sign(fdx) * 4 > main.x1 && me.x + Math.sign(fdx) * 4 < main.x2 && r() < spec.special * .5) {
    // A dash only when it ends over the stump, not off the edge.
    out.x = Math.sign(fdx);
    out.special = true;
  }
  out.x = out.x || bot.x;
  out.y = out.y || bot.y;
  return out;
}
