// Sprout slam rules: a 1v1 side-view arcade basketball game for Little Sprouts, in the spirit of
// two-player arcade hoops games (big dunks, a turbo meter, a hot streak, a super shot).
// Our own rules, numbers, art and names.
// Two garden buddies share one court with a hoop at each end. Buddy 0 shoots at the right hoop,
// buddy 1 at the left. Hold Shoot to jump and let go at the top for a perfect shot; near the
// hoop the same button dunks. Without the ball it steals. Jump blocks, Turbo runs and jumps
// farther, three baskets in a row puts a buddy in bloom, and a full super bar sends a sky slam
// that can't miss.
// x runs across the court, y is up, feet sit at (x, y). No DOM or renderer here, so tests can
// play whole games.

export const MATCH_SECONDS = 60;
export const COURT = 9.6;                       // walls at -COURT and +COURT
export const HOOP_X = 8;                        // rim centers at -HOOP_X and +HOOP_X
export const RIM_Y = 3.1, RIM_R = .42;          // rim height and half its width
export const BOARD = Object.freeze({ x: 8.6, y1: 2.85, y2: 4.4 }); // backboard, behind each rim
export const THREE_DIST = 5.6;                  // feet this far from the rim make a basket worth 3
export const TALL = 1.25, HALF_W = .38;         // a buddy's height and half its width
export const BALL_R = .2;
export const GRAVITY = 26, BALL_G = 18;
const FALL_MAX = 16;
const RUN = 6.2, ACCEL_GROUND = 60, ACCEL_AIR = 22, FRICTION = 48;
export const JUMP = 10, TURBO_JUMP = 12.4;      // apex heights about 1.9 and 3 court units
const TURBO_FAST = 1.45, DASH_FAST = 1.7, DASH_TIME = .28, DASH_COOL = .8, DOUBLE_TAP = .25;
export const TURBO_DRAIN = .5, TURBO_REGEN = .22;
// Shot timing: a release within PERFECT seconds of the top of the jump is perfect, within GOOD
// good. A press shorter than TAP is a tap, and a tap lets go by itself at the top, as a good shot.
export const PERFECT = .07, GOOD = .17, TAP = .09;
// Dunks: how far from the rim a buddy can take off, walking, on turbo, and in bloom.
export const DUNK_RANGE = 2.6, TURBO_DUNK = 4.2, BLOOM_DUNK = 4.8;
export const STREAK = 3, BLOOM_TIME = 20;       // baskets in a row to bloom, and how long it lasts
export const SUPER_FILL = Object.freeze({ basket: .22, steal: .15, block: .15 });
const STEAL_REACH = 1.2, STEAL_COOL = .42, SAFE_AFTER_STEAL = .5;
export const STEAL_ODDS = .32, WHOOSH_ODDS = .6, WHOOSH_COST = .25;
const SCORE_PAUSE = 1.1, READY = .7;
const SEED_FIRST = 8, SEED_EVERY = [12, 18], SEED_LIFE = 10, SEED_SIZE = .36, SEED_HOVER = 1.5;
export const DUNK_STYLES = Object.freeze(['tomahawk', 'windmill', 'spin', 'flip', 'double']);

// The rival buddy: think is seconds between decisions, speed its top speed (1 = yours), aimErr
// how far off the top of the jump it lets go, and how often it dunks, steals, blocks, uses turbo,
// takes a three (dunk: how often a shot that isn't a three is a drive to the rim) and uses a full super bar.
// Easy is a slow buddy that misses a lot, so a young child can win; Very tough is a real game for a grown-up.
export const MODES = Object.freeze([
  { name: 'Easy', think: .65, speed: .66, aimErr: .3, dunk: .25, steal: .06, block: .06, turbo: .1, three: .1, super: .3 },
  { name: 'Harder', think: .3, speed: .9, aimErr: .14, dunk: .55, steal: .26, block: .32, turbo: .42, three: .28, super: .7 },
  { name: 'Very tough', think: .13, speed: 1, aimErr: .085, dunk: .72, steal: .45, block: .62, turbo: .7, three: .4, super: .95 },
]);
// Where a winning streak on Very tough tops out.
export const TOP = Object.freeze({ name: 'Very tough', think: .08, speed: 1.04, aimErr: .05, dunk: .8, steal: .55, block: .75, turbo: .8, three: .45, super: 1 });
// One court for each mode; the tournament plays all three in order.
export const COURTS = Object.freeze([
  { name: 'Sunny court', sky: 'day' },
  { name: 'Lily pond court', sky: 'pond' },
  { name: 'Firefly court', sky: 'night' },
]);

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const sideOf = who => (who === 0 ? 1 : -1);   // which way a buddy shoots
export const hoopOf = who => sideOf(who) * HOOP_X;   // the rim a buddy shoots at
export function difficulty(value) {
  return Number.isInteger(value) ? clamp(value, 1, MODES.length) : 1;
}

// The step-up ladder, for play against the rival buddy only (never two players, a friend game or
// the tournament, which already steps up one court at a time). Each win in a row sharpens the rival
// a notch, a third of the way to the next level's numbers; LEVEL_UP_WINS wins in a row move up a
// level. On Very tough wins keep sharpening it toward TOP, TOP_STEPS notches at most. A loss starts
// the streak over.
export const LEVEL_UP_WINS = 3, TOP_STEPS = 3;
export const LADDER_KEY = 'sprout-slam-level';
/** The rival's numbers on this level after `streak` wins in a row. */
export function botSpec(level, streak = 0) {
  level = difficulty(level);
  const top = level >= MODES.length;
  const from = MODES[level - 1], to = top ? TOP : MODES[level];
  const notches = top ? TOP_STEPS : LEVEL_UP_WINS;
  const k = clamp(Math.floor(+streak || 0), 0, top ? TOP_STEPS : LEVEL_UP_WINS - 1) / notches;
  if (!k) return from;
  const out = { ...from };
  for (const key of Object.keys(from)) if (typeof from[key] === 'number') out[key] = +(from[key] + (to[key] - from[key]) * k).toFixed(4);
  return Object.freeze(out);
}
/** Point a run's rival at the streak's numbers. Two players on one screen have no rival to change. */
export function sharpen(run, streak = 0) {
  if (!run.two) run.spec = botSpec(run.mode, streak);
  return run;
}
/** The saved ladder ({ level, streak, picked }) from its stored text; level 0 when nothing is saved. */
export function readLadder(text) {
  let raw = null;
  try { raw = JSON.parse(text); } catch { /* nothing saved */ }
  const level = raw && Number.isInteger(raw.level) ? clamp(raw.level, 1, MODES.length) : 0;
  return { level, streak: level ? clamp(Math.floor(+raw.streak || 0), 0, 99) : 0, picked: !!level && raw.picked === true };
}
export const writeLadder = ladder => JSON.stringify({ level: ladder.level, streak: ladder.streak, picked: !!ladder.picked });
/** Where play starts: a level the child picked wins. Otherwise the learner's level from Little
 * Sprouts (1 to 3; 0 while unknown), or the level the child already played up to if that is higher.
 * The streak carries on only on the same level. */
export function startLadder(saved, learner = 0) {
  const known = Math.round(+learner) >= 1 ? difficulty(Math.round(+learner)) : 0;
  const level = saved.picked ? saved.level : Math.max(known, saved.level) || 1;
  return { level, streak: level === saved.level ? saved.streak : 0, picked: !!saved.picked };
}
/** The child picked a level: it sticks from now on. Picking another level starts the streak over. */
export function pickLevel(ladder, level) {
  level = difficulty(level);
  return { level, streak: level === ladder.level ? ladder.streak : 0, picked: true };
}
/** After a game against the rival: a win adds to the streak, and the third in a row on a level
 * moves up to the next (levelUp true). A loss starts the streak over. */
export function afterMatch(ladder, won) {
  if (!won) return { ladder: { ...ladder, streak: 0 }, levelUp: false };
  const streak = Math.min(99, ladder.streak + 1);
  if (ladder.level < MODES.length && streak >= LEVEL_UP_WINS) return { ladder: { ...ladder, level: ladder.level + 1, streak: 0 }, levelUp: true };
  return { ladder: { ...ladder, streak }, levelUp: false };
}
/** The streak on the menu's target line, after the level's name: "Harder · 🔥2". */
export const streakTag = streak => (streak > 0 ? ' · 🔥' + streak : '');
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

function player(x, face) {
  return {
    x, y: 0, vx: 0, vy: 0, face, ground: true, turbo: 1, super: 0, bloom: 0, streak: 0,
    shot: null, dunk: null, hang: 0, stun: 0, safe: 0, swipe: 0, stealCool: 0,
    dash: 0, dashCool: 0, lastDir: 0, tapDir: 0, tapAt: -9, shootWas: false, turboOn: false,
    baskets: 0, threes: 0, dunks: 0, steals: 0, blocks: 0,
    // For the end-of-game stat card: shots and dunks tried, sky slams, baskets in a row without
    // the other buddy scoring (and the most of them), and times in bloom.
    tries: 0, supers: 0, row: 0, bestRow: 0, blooms: 0,
  };
}
function looseBall(x = 0, y = 2.5) {
  return { x, y, vx: 0, vy: 0, owner: -1, flight: null, dead: false, rest: false, last: -1 };
}

/** two: a second child plays buddy 1; otherwise buddy 1 is a bot at this mode. */
export function makeRun(mode = 1, learning = false, two = false, seed = 1, seconds = MATCH_SECONDS) {
  mode = difficulty(mode);
  const run = {
    mode, learning, two, spec: MODES[mode - 1], court: COURTS[mode - 1], seed, random: rng(seed),
    players: [player(-1.5, 1), player(1.5, -1)], ball: looseBall(), score: [0, 0],
    clock: seconds, seconds, time: 0, dead: 0, freeze: READY, inbound: 0, sudden: false, done: false, winner: -1,
    seeds: [], seedTimer: SEED_FIRST, seedId: 0, bots: [{}, {}],
  };
  give(run, 0);
  return run;
}

/** Hand the ball to a buddy (the start, and after the other one scores). */
function give(run, who) {
  run.ball = looseBall();
  run.ball.owner = who;
  run.ball.last = who;
  holdBall(run, who);
}
export const isTurbo = p => p.turboOn;
const facingHoop = (p, who) => p.face === sideOf(who);
export function dunkRange(p) {
  return p.bloom > 0 ? BLOOM_DUNK : p.turboOn ? TURBO_DUNK : DUNK_RANGE;
}
/** Can this buddy dunk from where it stands? */
export function canDunk(run, who) {
  const p = run.players[who];
  const d = Math.abs(hoopOf(who) - p.x);
  return p.ground && d <= dunkRange(p) && (facingHoop(p, who) || d < 1.5);
}
/** Where a buddy's hands are: the ball sits here when it is held. */
export function handOf(p) {
  if (p.dunk || p.hang > 0) return { x: p.x + p.face * .2, y: p.y + TALL + .35 };
  if (p.shot) return { x: p.x + p.face * .15, y: p.y + TALL + .25 };
  return { x: p.x + p.face * .5, y: p.y + .55 };
}
/** Where a buddy in the air without the ball can swat: both arms up, over its head. */
export function reachOf(p) {
  return { x: p.x + p.face * .25, y: p.y + TALL + .4 };
}
function holdBall(run, who) {
  const h = handOf(run.players[who]);
  run.ball.x = h.x;
  run.ball.y = h.y;
  run.ball.vx = run.ball.vy = 0;
}

/** How likely a jump shot goes in: distance, the release, a buddy in the way, and bloom. */
export function makeChance(distance, quality, contest = 1, bloom = false) {
  const three = distance >= THREE_DIST;
  const base = distance < 2.5 ? .72 : three ? .44 : .6;
  let chance = quality === 'perfect' ? (three ? .86 : .95) : quality === 'good' ? base : base * .45;
  chance *= contest;
  if (bloom) chance += .25;
  return clamp(chance, .04, .97);
}
export function qualityOf(t, apex) {
  const off = Math.abs(t - apex);
  return off <= PERFECT ? 'perfect' : off <= GOOD ? 'good' : 'off';
}

/** A ball flying from (x0, y0) to (x1, y1) in T seconds, falling under BALL_G. */
function arc(x0, y0, x1, y1, T) {
  return { x0, y0, T, vx: (x1 - x0) / T, vy: (y1 - y0 + .5 * BALL_G * T * T) / T };
}
export function flightAt(f, t) {
  return { x: f.x0 + f.vx * t, y: f.y0 + f.vy * t - .5 * BALL_G * t * t };
}

function release(run, who, quality, events) {
  const p = run.players[who], o = run.players[1 - who], side = sideOf(who), rim = hoopOf(who);
  p.shot = null;
  const distance = Math.abs(rim - p.x);
  // A buddy in front, between the shooter and the rim, makes it harder: more if it jumped.
  const front = Math.sign(o.x - p.x) === side && Math.abs(o.x - p.x) < 1.4 && !o.dunk;
  const contest = front ? (o.ground ? .82 : .55) : 1;
  const chance = makeChance(distance, quality, contest, p.bloom > 0);
  const make = run.random() < chance;
  const three = distance >= THREE_DIST;
  const h = handOf(p);
  // A made shot drops through the middle of the rim; a miss hits the front or the back of it.
  const miss = run.random() < .5 ? -1 : 1;
  const tx = make ? rim : rim + side * miss * RIM_R * .95;
  const T = .55 + distance * .055;
  run.ball.owner = -1;
  run.ball.flight = { ...arc(h.x, h.y, tx, RIM_Y + (make ? .08 : .02), T), t: 0, who, make, points: three ? 3 : 2, kind: 'shot', quality, rim };
  run.ball.last = who;
  p.tries++;
  events.push({ type: 'shoot', who, quality, three, make, contest: front });
}

function startDunk(run, who, kind, events) {
  const p = run.players[who], side = sideOf(who), rim = hoopOf(who);
  const big = kind === 'super';
  const x1 = rim - side * .28, y1 = RIM_Y - TALL - .15;
  const distance = Math.abs(x1 - p.x);
  const T = big ? 1.05 : .42 + distance * .07;
  // The top of the leap: a little over the rim walking, much higher on turbo, sky high for a super.
  const peak = y1 + (big ? 4.6 : p.turboOn || p.bloom > 0 ? 1.5 : .65);
  const pool = big ? ['flip', 'spin', 'double'] : p.turboOn || p.bloom > 0 ? DUNK_STYLES.slice(1) : DUNK_STYLES.slice(0, 3);
  const style = pool[Math.floor(run.random() * pool.length)];
  p.dunk = { t: 0, T, x0: p.x, y0: p.y, x1, y1, peak, style, kind, side };
  p.shot = null;
  p.ground = false;
  p.face = side;
  p.tries++;
  if (big) p.super = 0;
  else if (p.turboOn && p.bloom <= 0) p.turbo = Math.max(0, p.turbo - .2);
  events.push({ type: 'dunk', who, style, kind });
}
/** Where a dunking buddy is, u = 0 at take-off and 1 at the rim. */
export function dunkAt(d, u) {
  // A quadratic curve whose highest point is about peak.
  const c = 2 * d.peak - (d.y0 + d.y1) / 2;
  const y = (1 - u) * (1 - u) * d.y0 + 2 * u * (1 - u) * c + u * u * d.y1;
  const ease = u < .85 ? u / .85 * .9 : .9 + (u - .85) / .15 * .1;
  return { x: d.x0 + (d.x1 - d.x0) * ease, y: Math.max(d.y1 * u, y) };
}

function advanceDunk(run, who, dt, events) {
  const p = run.players[who], d = p.dunk, o = run.players[1 - who];
  d.t += dt;
  const u = Math.min(1, d.t / d.T);
  const at = dunkAt(d, u);
  p.vx = (at.x - p.x) / Math.max(dt, 1e-6);
  p.x = at.x;
  p.y = at.y;
  holdBall(run, who);
  // A buddy in the air can swat a walking or turbo dunk on the way up. A super can't be stopped.
  if (d.kind !== 'super' && u < .75 && !o.ground && !o.dunk && o.stun <= 0) {
    const h = reachOf(o);
    if (Math.hypot(h.x - run.ball.x, h.y - run.ball.y) < .7) {
      p.dunk = null;
      p.vx = -d.side * 2.5;
      p.vy = 1.5;
      blocked(run, 1 - who, who, events, true);
      return;
    }
  }
  if (u >= 1) {
    p.dunk = null;
    p.hang = .32;
    p.vx = p.vy = 0;
    p.dunks++;
    if (d.kind === 'super') p.supers++;
    scored(run, who, d.kind === 'super' ? 3 : 2, d.kind === 'super' ? 'super' : 'dunk', events, { style: d.style });
  }
}

function blocked(run, who, victim, events, dunk = false) {
  const p = run.players[who];
  const b = run.ball;
  b.owner = -1;
  b.flight = null;
  b.vx = -sideOf(victim) * (3 + run.random() * 2);
  b.vy = 2.5 + run.random() * 2;
  b.last = who;
  p.blocks++;
  p.super = Math.min(1, p.super + SUPER_FILL.block);
  events.push({ type: 'block', who, victim, dunk });
}

function scored(run, who, points, kind, events, extra = {}) {
  const p = run.players[who], o = run.players[1 - who];
  run.score[who] += points;
  p.baskets++;
  if (points === 3 && kind === 'shot') p.threes++;
  p.streak++;
  o.streak = 0;
  p.row++;
  p.bestRow = Math.max(p.bestRow, p.row);
  o.row = 0;
  if (o.bloom > 0) {
    o.bloom = 0;
    events.push({ type: 'wilt', who: 1 - who });
  }
  if (kind !== 'super') p.super = Math.min(1, p.super + SUPER_FILL.basket);
  events.push({ type: 'score', who, points, kind, ...extra });
  if (p.streak === STREAK && p.bloom <= 0) {
    p.bloom = BLOOM_TIME;
    p.blooms++;
    events.push({ type: 'bloom', who });
  } else if (p.bloom > 0) p.bloom = BLOOM_TIME;
  // The ball drops through the net and the game takes a breath before the other buddy brings it up.
  const b = run.ball;
  b.owner = -1;
  b.flight = null;
  b.dead = true;
  b.x = hoopOf(who);
  b.y = RIM_Y - .15;
  b.vx = 0;
  b.vy = -2;
  run.dead = SCORE_PAUSE;
  run.inbound = 1 - who;
  if (run.sudden || (run.clock <= 0 && run.score[0] !== run.score[1])) finish(run, events);
}

function finish(run, events) {
  if (run.done) return;
  run.done = true;
  run.winner = run.score[0] > run.score[1] ? 0 : 1;
  events.push({ type: 'final', winner: run.winner, score: [...run.score] });
}

/** After a basket: the buddy scored on brings the ball up from the middle, the scorer guards. */
function inbound(run, events) {
  const who = run.inbound, side = sideOf(who);
  const p = run.players[who], o = run.players[1 - who];
  Object.assign(p, { x: -side * 1.5, y: 0, vx: 0, vy: 0, face: side, ground: true, shot: null, dunk: null, hang: 0, stun: 0, safe: .6 });
  Object.assign(o, { x: side * 1.5, y: 0, vx: 0, vy: 0, face: -side, ground: true, shot: null, dunk: null, hang: 0, stun: 0 });
  give(run, who);
  run.freeze = READY;
  events.push({ type: 'inbound', who });
}

function trySteal(run, who, events) {
  const p = run.players[who], owner = run.ball.owner;
  p.swipe = .22;
  p.stealCool = STEAL_COOL;
  const whoosh = p.turboOn && p.turbo > .15;
  if (whoosh && p.bloom <= 0) p.turbo = Math.max(0, p.turbo - WHOOSH_COST);
  const c = owner >= 0 && owner !== who ? run.players[owner] : null;
  const reach = c && Math.abs(c.x - p.x) < STEAL_REACH && Math.abs(c.y - p.y) < 1.1;
  // A buddy rising to shoot or dunk can't be stripped: jump to block instead.
  if (!reach || c.shot || c.dunk || c.safe > 0) {
    events.push({ type: 'swipe', who, whoosh });
    return;
  }
  const odds = (whoosh ? WHOOSH_ODDS : STEAL_ODDS) + (p.bloom > 0 ? .15 : 0);
  if (run.random() >= odds) {
    events.push({ type: 'swipe', who, whoosh });
    return;
  }
  run.ball.owner = who;
  run.ball.last = who;
  c.stun = whoosh ? .45 : .18;
  c.vx = Math.sign(c.x - p.x || 1) * (whoosh ? 4 : 1.5);
  p.safe = SAFE_AFTER_STEAL;
  p.steals++;
  p.super = Math.min(1, p.super + SUPER_FILL.steal);
  holdBall(run, who);
  events.push({ type: 'steal', who, from: owner, whoosh });
}

function control(run, who, input, dt, events) {
  const p = run.players[who];
  const bot = who === 1 && !run.two;
  const hasBall = run.ball.owner === who;
  const shoot = !!input.shoot;
  const pressed = shoot && !p.shootWas, letGo = !shoot && p.shootWas;
  p.shootWas = shoot;
  if (p.dunk) { advanceDunk(run, who, dt, events); return; }
  if (p.hang > 0) {
    // Hanging on the rim for a moment after a dunk.
    p.hang -= dt;
    p.vx = p.vy = 0;
    return;
  }
  const stunned = p.stun > 0;
  const x = stunned ? 0 : clamp(+input.x || 0, -1, 1);
  // Turbo: held, with some left (or free in bloom), it runs faster and jumps higher.
  const wantTurbo = !stunned && !!input.turbo;
  p.turboOn = wantTurbo && (p.turbo > 0 || p.bloom > 0);
  if (p.turboOn && p.bloom <= 0 && (Math.abs(x) > .2 || !p.ground)) p.turbo = Math.max(0, p.turbo - TURBO_DRAIN * dt);
  else if (!wantTurbo) p.turbo = Math.min(1, p.turbo + TURBO_REGEN * dt);
  // Double-tap a direction for a quick dash.
  const dir = Math.abs(x) > .5 ? Math.sign(x) : 0;
  if (dir && dir !== p.lastDir) {
    if (dir === p.tapDir && run.time - p.tapAt < DOUBLE_TAP && p.dashCool <= 0 && p.ground) {
      p.dash = DASH_TIME;
      p.dashCool = DASH_COOL;
      events.push({ type: 'dash', who });
    }
    p.tapDir = dir;
    p.tapAt = run.time;
  }
  p.lastDir = dir;
  let top = RUN * (bot ? run.spec.speed : 1);
  if (p.turboOn) top *= TURBO_FAST;
  if (p.dash > 0) top = Math.max(top, RUN * DASH_FAST);
  if (p.shot && p.ground === false) top *= .5;
  const want = x * top;
  const accel = p.ground ? (x ? ACCEL_GROUND : FRICTION) : ACCEL_AIR;
  p.vx += clamp(want - p.vx, -accel * dt, accel * dt);
  if (x && !p.shot) p.face = Math.sign(x);
  if (stunned) return;

  // Jump and Shoot pressed together with the ball: Shoot wins, so it is a jump shot or a dunk.
  if (input.jump && p.ground && !(hasBall && pressed)) {
    p.vy = p.turboOn ? TURBO_JUMP : JUMP;
    p.ground = false;
    if (p.turboOn && p.bloom <= 0) p.turbo = Math.max(0, p.turbo - .12);
    events.push({ type: 'jump', who, high: p.turboOn });
  }
  if (input.super && hasBall && p.super >= 1) {
    startDunk(run, who, 'super', events);
    return;
  }
  if (hasBall) {
    if (pressed) {
      if (canDunk(run, who)) { startDunk(run, who, 'dunk', events); return; }
      if (p.ground) {
        // A jump shot: the buddy jumps, and the shot goes when Shoot is let go.
        p.vy = p.turboOn ? JUMP * 1.1 : JUMP;
        p.ground = false;
        p.face = sideOf(who);
        p.shot = { t: 0, apex: p.vy / GRAVITY, tap: false };
        events.push({ type: 'rise', who });
      } else if (!p.shot) {
        // Already in the air: near the rim it is a dunk, anywhere else the shot goes now.
        const near = Math.abs(hoopOf(who) - p.x) < 1.6 && p.y + TALL > RIM_Y - .4;
        if (near) { startDunk(run, who, 'dunk', events); return; }
        p.face = sideOf(who);
        release(run, who, Math.abs(p.vy) < 3 ? 'good' : 'off', events);
      }
    } else if (letGo && p.shot && !p.shot.tap) {
      if (p.shot.t < TAP) p.shot.tap = true;
      else release(run, who, qualityOf(p.shot.t, p.shot.apex), events);
    }
  } else if (pressed && p.stealCool <= 0 && !p.shot) {
    trySteal(run, who, events);
  }
}

function move(run, who, dt, events) {
  const p = run.players[who];
  if (p.dunk) return;
  for (const k of ['stun', 'safe', 'swipe', 'stealCool', 'dash', 'dashCool']) p[k] = Math.max(0, p[k] - dt);
  if (p.bloom > 0 && (p.bloom -= dt) <= 0) {
    p.bloom = 0;
    p.streak = 0; // three more in a row to bloom again
    events.push({ type: 'wilt', who });
  }
  if (p.hang > 0) return;
  if (p.shot) {
    p.shot.t += dt;
    if (p.shot.tap && p.shot.t >= p.shot.apex) release(run, who, 'good', events);
    else if (p.shot.t > p.shot.apex + .45) release(run, who, 'off', events);
  }
  if (!p.ground) p.vy = Math.max(-FALL_MAX, p.vy - GRAVITY * dt);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  const wall = COURT - HALF_W;
  if (Math.abs(p.x) > wall) { p.x = Math.sign(p.x) * wall; p.vx = 0; }
  if (p.y <= 0 && !p.ground) {
    p.y = 0;
    p.vy = 0;
    p.ground = true;
    events.push({ type: 'land', who });
    // Landing still holding the ball in a jump shot: it goes as the feet touch down.
    if (p.shot) release(run, who, 'off', events);
  }
}

function stepBall(run, dt, events) {
  const b = run.ball;
  if (b.owner >= 0) { holdBall(run, b.owner); return; }
  if (b.flight) {
    const f = b.flight;
    f.t += dt;
    const at = flightAt(f, Math.min(f.t, f.T));
    b.x = at.x;
    b.y = at.y;
    // On the way up the other buddy can swat it, if its hands are there in the air.
    const o = run.players[1 - f.who];
    if (f.t < f.T * .6 && !o.ground && !o.dunk) {
      const h = reachOf(o);
      if (Math.hypot(h.x - b.x, h.y - b.y) < .65) { blocked(run, 1 - f.who, f.who, events); return; }
    }
    if (f.t >= f.T) {
      b.flight = null;
      if (f.make) { scored(run, f.who, f.points, 'shot', events, { quality: f.quality, three: f.points === 3 }); return; }
      // Off the rim: a bounce back out over the court.
      const side = Math.sign(f.rim);
      b.vx = -side * (1 + run.random() * 3.2);
      b.vy = 3 + run.random() * 3;
      b.rest = false;
      events.push({ type: 'miss', who: f.who });
    }
    return;
  }
  // Loose: it falls, bounces on the floor, and comes off the walls and backboards.
  b.vy -= BALL_G * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  const wall = COURT - BALL_R;
  if (Math.abs(b.x) > wall) { b.x = Math.sign(b.x) * wall; b.vx *= -.6; }
  const board = BOARD.x - BALL_R;
  if (!b.dead && Math.abs(b.x) > board && Math.abs(b.x) < BOARD.x + .2 && b.y > BOARD.y1 && b.y < BOARD.y2) {
    b.x = Math.sign(b.x) * board;
    b.vx = -Math.abs(b.vx) * .55 * Math.sign(b.x);
  }
  if (b.y < BALL_R) {
    b.y = BALL_R;
    if (b.vy < -1.6) {
      b.vy = -b.vy * .62;
      events.push({ type: 'bounce', hard: b.vy > 4 });
    } else b.vy = 0;
    b.vx *= .9;
  }
}

function pickUp(run, events) {
  const b = run.ball;
  if (b.owner >= 0 || b.flight || b.dead || run.done) return;
  for (const who of [0, 1]) {
    const p = run.players[who];
    if (p.dunk || p.stun > 0 || p.hang > 0) continue;
    const reach = p.ground ? TALL + .3 : TALL + .6;
    if (Math.abs(b.x - p.x) < HALF_W + BALL_R + .25 && b.y > p.y - .2 && b.y < p.y + reach) {
      const rebound = b.last >= 0;
      b.owner = who;
      b.last = who;
      b.vx = b.vy = 0;
      holdBall(run, who);
      events.push({ type: 'grab', who, rebound });
      return;
    }
  }
}

/** Two buddies can't stand inside each other on the floor: they slide apart. */
function separate(run) {
  const [a, c] = run.players;
  if (a.dunk || c.dunk || !a.ground || !c.ground) return;
  const gap = c.x - a.x, need = HALF_W * 1.7;
  if (Math.abs(gap) >= need) return;
  const push = (need - Math.abs(gap)) / 2 * (Math.sign(gap) || 1);
  a.x -= push;
  c.x += push;
}

/** The golden seed: it floats down over the court; a buddy that touches it gets a question, and a
 * right answer fills the super bar. */
function stepSeeds(run, dt, events) {
  if ((run.seedTimer -= dt) <= 0 && !run.seeds.length) {
    run.seedTimer = SEED_EVERY[0] + run.random() * (SEED_EVERY[1] - SEED_EVERY[0]);
    const x = (run.random() * 2 - 1) * 5.5;
    run.seeds.push({ id: ++run.seedId, x, y: 7, life: SEED_LIFE });
    events.push({ type: 'drop', x });
  }
  for (const s of run.seeds) {
    s.life -= dt;
    s.y = Math.max(SEED_HOVER + Math.sin(run.time * 3 + s.id) * .15, s.y - 2.4 * dt);
    for (const who of [0, 1]) {
      const p = run.players[who];
      if (s.gone || p.dunk) continue;
      if (Math.abs(p.x - s.x) < HALF_W + SEED_SIZE && s.y > p.y - SEED_SIZE && s.y < p.y + TALL + SEED_SIZE) {
        s.gone = true;
        const bot = who === 1 && !run.two;
        if (bot) p.super = 1;
        events.push({ type: 'gift', who, bot });
      }
    }
    if (s.life <= 0) s.gone = true;
  }
  run.seeds = run.seeds.filter(s => !s.gone);
}
/** A right answer on the golden seed's question: the super bar fills. */
export function giveSuper(run, who) {
  run.players[who].super = 1;
}

/** The end-of-game stat card. STAT_KEYS is the order a friend game's final message carries the
 * numbers in; each is a whole number from 0 to STAT_MAX. */
export const STAT_KEYS = Object.freeze(['made', 'tries', 'threes', 'dunks', 'supers', 'steals', 'blocks', 'bestRow', 'blooms']);
export const STAT_MAX = 999;
const whole = n => clamp(Math.round(+n || 0), 0, STAT_MAX);
/** Each buddy's numbers for the stat card, in seat order. */
export function slamStats(run) {
  return run.players.map(p => ({
    made: whole(p.baskets), tries: Math.max(whole(p.tries), whole(p.baskets)), threes: whole(p.threes), dunks: whole(p.dunks),
    supers: whole(p.supers), steals: whole(p.steals), blocks: whole(p.blocks), bestRow: whole(p.bestRow), blooms: whole(p.blooms),
  }));
}
/** The stat card's rows, both buddies side by side: text is what each side shows, sub a small
 * line under it, and lead the buddy with more (-1 for a tie). Rows that only matter when they
 * happen (sky slams, blooms) are left out when both buddies have none. */
export function statRows(stats) {
  const row = (icon, label, key, always = true, text = s => String(s[key]), sub = null) => {
    const [a, b] = stats.map(s => s[key]);
    if (!always && !a && !b) return null;
    return { icon, label, values: [a, b], text: stats.map(text), sub: sub ? stats.map(sub) : null, lead: a === b ? -1 : a > b ? 0 : 1 };
  };
  const pct = s => (s.tries ? Math.round(s.made / s.tries * 100) + '%' : '–');
  return [
    row('🏀', 'Baskets', 'made', true, s => s.made + '/' + s.tries, pct),
    row('🎯', 'Threes', 'threes'),
    row('💥', 'Dunks', 'dunks'),
    row('🌠', 'Sky slams', 'supers', false),
    row('🤚', 'Steals', 'steals'),
    row('✋', 'Blocks', 'blocks'),
    row('🔥', 'Most in a row', 'bestRow'),
    row('🌸', 'Times in bloom', 'blooms', false),
  ].filter(Boolean);
}

/** One physics step. inputs[i] = { x, jump, shoot, turbo, super }: jump and super are presses,
 * shoot and turbo are held. With no second player, buddy 1 is the bot. */
export function step(run, dt, inputs = []) {
  const events = [];
  if (run.done) return events;
  run.time += dt;
  if (run.freeze > 0) {
    run.freeze -= dt;
    // A Shoot still held from before the pause is not a new press when play starts.
    run.players.forEach((p, i) => { p.shootWas = !!(i === 0 || run.two ? inputs[i]?.shoot : false); });
    return events;
  }
  const all = [inputs[0] || {}, run.two ? inputs[1] || {} : botInput(run, 1, dt)];
  for (const who of [0, 1]) control(run, who, run.dead > 0 ? {} : all[who], dt, events);
  for (const who of [0, 1]) move(run, who, dt, events);
  separate(run);
  stepBall(run, dt, events);
  if (run.done) return events;
  pickUp(run, events);
  if (run.dead > 0) {
    if ((run.dead -= dt) <= 0) {
      run.dead = 0;
      inbound(run, events);
    }
    return events;
  }
  stepSeeds(run, dt, events);
  if (!run.sudden) {
    run.clock = Math.max(0, run.clock - dt);
    // At zero, a shot already started still counts.
    if (run.clock <= 0 && !run.ball.flight && !run.players.some(p => p.dunk || p.shot)) {
      if (run.score[0] === run.score[1]) {
        run.sudden = true;
        events.push({ type: 'sudden' });
      } else finish(run, events);
    }
  }
  return events;
}

/** The rival buddy's buttons this step. */
export function botInput(run, who, dt) {
  const b = run.bots[who], p = run.players[who], o = run.players[1 - who], spec = run.spec, R = run.random;
  const out = { x: 0, jump: false, shoot: false, turbo: false, super: false };
  if (run.dead > 0 || run.freeze > 0 || p.stun > 0) return out;
  const side = sideOf(who), rim = hoopOf(who), ball = run.ball;
  b.think = (b.think || 0) - dt;
  // In a jump shot: keep holding until the planned release.
  if (p.shot) { out.shoot = p.shot.t < p.shot.apex + (b.releaseErr ?? 0); return out; }
  if (p.dunk || p.hang > 0) return out;
  let tx = p.x;
  if (ball.owner === who) {
    b.hold = (b.hold || 0) + dt;
    if (b.think <= 0) {
      b.think = spec.think;
      if (!b.plan) b.plan = R() < spec.three ? 'three' : R() < spec.dunk ? 'drive' : 'mid';
      b.turbo = p.turbo > .35 && R() < spec.turbo;
      if (p.super >= 1 && R() < spec.super) { out.super = true; b.plan = null; b.hold = 0; return out; }
    }
    out.turbo = !!b.turbo;
    const distance = Math.abs(rim - p.x);
    const spot = b.plan === 'three' ? THREE_DIST + .3 : b.plan === 'mid' ? 3.6 : 0;
    tx = rim - side * spot;
    const range = p.bloom > 0 ? BLOOM_DUNK : b.turbo && p.turbo > 0 ? TURBO_DUNK : DUNK_RANGE;
    const atSpot = b.plan !== 'drive' && Math.abs(p.x - tx) < .45;
    const dunkNow = b.plan === 'drive' && distance <= range - .2 && facingHoop(p, who) && p.ground;
    if (p.ground && !b.shootWas && (dunkNow || atSpot || b.hold > 4)) {
      out.shoot = true;
      if (!dunkNow) b.releaseErr = (R() * 2 - 1) * spec.aimErr;
      b.plan = null;
      b.hold = 0;
    }
  } else {
    b.plan = null;
    b.hold = 0;
    if (ball.owner === 1 - who) {
      // Guard: stand between the ball and the rim this buddy defends, and reach in sometimes.
      tx = o.x + sideOf(1 - who) * .95;
      const close = Math.abs(o.x - p.x) < 1.1;
      if (b.think <= 0) {
        b.think = spec.think;
        b.turbo = Math.abs(tx - p.x) > 3 && p.turbo > .3 && R() < spec.turbo;
        if (close && R() < spec.steal) { out.shoot = true; out.turbo = p.turbo > .3 && R() < spec.turbo * .6; }
      }
      out.turbo ||= !!b.turbo;
    } else if (ball.flight) {
      // A shot in the air: get under that rim for the rebound, and jump to block if it is close.
      tx = ball.flight.rim - Math.sign(ball.flight.rim) * 1.3;
    } else {
      tx = ball.x;
      out.turbo = p.turbo > .5 && Math.abs(ball.x - p.x) > 3;
      if (ball.y > 1.7 && Math.abs(ball.x - p.x) < 1 && p.ground) out.jump = true;
    }
    // Block: when the other buddy rises to shoot or dunk close by.
    const rising = (o.shot || o.dunk) && Math.abs(o.x - p.x) < 1.8;
    if (rising && !b.blockTried) {
      b.blockTried = true;
      if (p.ground && R() < spec.block) out.jump = true;
    }
    if (!rising) b.blockTried = false;
  }
  b.shootWas = out.shoot;
  const dx = tx - p.x;
  out.x = Math.abs(dx) < .15 ? 0 : clamp(dx * 1.6, -1, 1);
  return out;
}
