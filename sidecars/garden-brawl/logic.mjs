// Garden brawl rules: a side-view platform fighter after Brawlhalla. Two garden buddies bop each
// other around a floating stage; the more bonks a buddy has taken, the farther a hit sends it.
// Knock the other buddy past the edge of the world to win a life from it.
// From the Aftershift fighter demo it borrows four rules: a guard with a meter that can break,
// a short buffer that keeps a press made just early, a projectile special, and bodies that push
// apart instead of passing through each other.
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
const JUMP = 13.2, AIR_JUMP = 12.6, BLOCK_DEPTH = 3;
// Air jumps a buddy gets back on landing (more with the feather), and the reach of the ledge grab:
// falling beside a stump edge, this far out and this far below its top, pulls the buddy up onto it.
export const AIR_JUMPS = 2, FEATHER_JUMPS = 4;
const GRAB_X = .75, GRAB_Y = 1.5;
const DODGE_TIME = .3, DODGE_COOL = .85, DODGE_SPEED = 9.5;
const SPECIAL_COOL = 1.05, RESPAWN_WAIT = .9, RESPAWN_SAFE = 1.6, HIT_STOP = .055;
// Guard: a full meter is 1. Blocked hits drain it by their gdmg; empty, the guard breaks and the
// buddy is dizzy for GUARD_BREAK seconds, then can't raise it again until it is half full.
export const GUARD_MAX = 1;
const GUARD_REGEN = .3, GUARD_BREAK = .75, GUARD_BACK = .5;
// A jump, bop, special or dodge pressed up to BUFFER seconds before the buddy is free still happens.
export const BUFFER = .1;
const PRESSES = ['jump', 'hit', 'special', 'dodge'];
// The seed shot: how fast it flies, how long it lasts, and its size.
export const SHOT = Object.freeze({ speed: 12.5, life: .8, r: .24 });
const GIFT_FIRST = 6, GIFT_EVERY = [9, 14], GIFT_FALL = 2.4, GIFT_LIFE = 12, GIFT_SIZE = .38;
export const SPAWNS = Object.freeze([-3, 3]);

/** What a falling gift gives. seconds: how long it lasts (honey and 1-up work at once). shout: what
 * the announcer calls out. odds: how often it falls compared with the others. */
export const POWERS = Object.freeze({
  big: { icon: '🍄', name: 'Big buddy', shout: 'SUPER SIZE!', seconds: 9, odds: 1 },
  speed: { icon: '⚡', name: 'Speed', shout: 'ZOOM ZOOM!', seconds: 9, odds: 1 },
  bubble: { icon: '🫧', name: 'Bubble', shout: 'BUBBLE SHIELD!', seconds: 12, odds: 1 },
  star: { icon: '🌟', name: 'Star power', shout: 'STAR POWER!', seconds: 9, odds: 1 },
  feather: { icon: '🪶', name: 'Feather', shout: 'FLOATY FEATHER!', seconds: 12, odds: 1 },
  honey: { icon: '🍯', name: 'Honey', shout: 'HONEY HEAL!', seconds: 0, odds: 1 },
  spicy: { icon: '🌶️', name: 'Spicy seeds', shout: 'SPICY SEEDS!', seconds: 10, odds: 1 },
  ice: { icon: '🧊', name: 'Freeze touch', shout: 'FREEZE TOUCH!', seconds: 10, odds: 1 },
  whirl: { icon: '🌪️', name: 'Whirlwind', shout: 'WHIRLWIND!', seconds: 8, odds: 1 },
  oneup: { icon: '💚', name: '1-Up', shout: 'ONE UP!', seconds: 0, odds: .45 },
});
const POWER_IDS = Object.keys(POWERS);
const ODDS = POWER_IDS.reduce((sum, id) => sum + POWERS[id].odds, 0);
// Freeze touch: a hit locks the other buddy in ice this long, moving at ICE_SLOW of its speed.
export const ICE_TIME = .8;
const ICE_SLOW = .25;
// Whirlwind: the wind ring's reach, and how often it can push the same buddy.
export const WHIRL_R = 1.5;
const WHIRL_EVERY = .55;
const TIMED = POWER_IDS.filter(id => POWERS[id].seconds > 0);

// The rival buddy: think is seconds between decisions, aim is how often it swings when close,
// dodge how often it dodges a swing, guard how often it blocks one instead, speed its top speed (1 = yours),
// recover how often it heads straight back after a bop sends it off the stump (otherwise it flails a moment).
// Easy is a slow, wobbly buddy a young child can beat; Very tough is quick and sharp enough for a grown-up.
export const MODES = Object.freeze([
  { name: 'Easy', think: .7, aim: .3, dodge: 0, guard: .03, speed: .62, special: .06, recover: .5 },
  { name: 'Harder', think: .32, aim: .68, dodge: .16, guard: .2, speed: .88, special: .2, recover: .85 },
  { name: 'Very tough', think: .12, aim: .95, dodge: .42, guard: .45, speed: 1, special: .34, recover: 1 },
]);
// Where a winning streak on Very tough tops out.
export const TOP = Object.freeze({ name: 'Very tough', think: .07, aim: 1, dodge: .58, guard: .55, speed: 1, special: .42, recover: 1 });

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
// both: the hit pushes away from the attacker on either side. gdmg: how much guard a blocked
// hit drains. unblockable: the stomp's shockwave goes under a guard. shot: throws a seed instead
// of swinging (it has no box of its own; the seed is the hit).
export const MOVES = Object.freeze({
  bop: { start: .06, active: .09, end: .15, dmg: 6, base: 4.2, grow: .052, angle: 32, gdmg: .17, box: { x: .72, y: .66, w: .95, h: .72 } },
  up: { start: .07, active: .1, end: .16, dmg: 6, base: 4.4, grow: .052, angle: 84, gdmg: .17, box: { x: .12, y: 1.45, w: 1.15, h: .8 } },
  sweep: { start: .06, active: .1, end: .17, dmg: 5, base: 3.9, grow: .048, angle: 24, gdmg: .2, box: { x: .7, y: .22, w: 1.15, h: .46 } },
  spike: { start: .08, active: .1, end: .16, dmg: 7, base: 3.8, grow: .045, angle: -42, gdmg: .2, box: { x: .18, y: -.1, w: .95, h: .62 } },
  dash: { start: .1, active: .22, end: .2, dmg: 9, base: 5.4, grow: .075, angle: 38, gdmg: .38, box: { x: .62, y: .66, w: 1.05, h: .95 }, special: true },
  spin: { start: .04, active: .3, end: .22, dmg: 5, base: 5, grow: .045, angle: 80, gdmg: .2, box: { x: 0, y: .66, w: 1.9, h: 1.7 }, special: true, both: true },
  stomp: { start: .12, active: .14, end: .24, dmg: 9, base: 6, grow: .068, angle: 58, box: { x: 0, y: .2, w: 2.9, h: .62 }, special: true, both: true, unblockable: true },
  shot: { start: .14, active: .04, end: .26, dmg: 5, base: 3.4, grow: .036, angle: 20, gdmg: .22, special: true, shot: true },
  // The whirlwind power's wind ring (never chosen with a button).
  whirl: { start: 0, active: 0, end: 0, dmg: 3, base: 3.6, grow: .03, angle: 48, gdmg: .12, both: true, shot: true },
});

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export function difficulty(value) {
  return Number.isInteger(value) ? clamp(value, 1, MODES.length) : 1;
}

// The step-up ladder, for play against the rival buddy only (never two players or a friend game).
// Each win in a row sharpens the rival a notch, a third of the way to the next level's numbers;
// LEVEL_UP_WINS wins in a row move up a level. On Very tough wins keep sharpening it toward TOP,
// TOP_STEPS notches at most. A loss starts the streak over.
export const LEVEL_UP_WINS = 3, TOP_STEPS = 3;
export const LADDER_KEY = 'garden-brawl-level';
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
/** After a match against the rival: a win adds to the streak, and the third in a row on a level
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

function fighter(x, face) {
  return {
    x, y: 0, vx: 0, vy: 0, face, ground: true, on: null, airJumps: AIR_JUMPS,
    damage: 0, lives: LIVES, out: 0, safe: 0, stun: 0, attack: null, cool: 0, spinUsed: false,
    dodge: 0, dodgeCool: 0, airDodged: false, drop: 0,
    guard: GUARD_MAX, guarding: false, broken: false, buf: { jump: 0, hit: 0, special: 0, dodge: 0 },
    big: 0, speed: 0, bubble: 0, star: 0, feather: 0, spicy: 0, ice: 0, whirl: 0, frozen: 0, gust: 0, hits: 0, kos: 0,
  };
}

/** two: a second child plays the rival; otherwise the rival is a bot at this mode. */
export function makeRun(mode = 1, learning = false, two = false, seed = 1) {
  mode = difficulty(mode);
  const run = {
    mode, learning, two, spec: MODES[mode - 1], stage: STAGES[mode - 1], seed,
    random: rng(seed), round: 1, wins: [0, 0], winner: -1, roundWinner: -1, done: false, roundOver: false,
    time: 0, clock: ROUND_SECONDS, stop: 0, gifts: [], giftTimer: GIFT_FIRST, giftId: 0, shots: [], shotId: 0,
    players: [], bots: [{}, {}],
    // The whole match's numbers for the end-of-match stat card (a buddy's own start over each round).
    stats: [freshStats(), freshStats()],
  };
  startRound(run);
  return run;
}

function startRound(run) {
  run.players = [fighter(SPAWNS[0], 1), fighter(SPAWNS[1], -1)];
  run.clock = ROUND_SECONDS;
  run.gifts = [];
  run.shots = [];
  run.giftTimer = GIFT_FIRST;
  run.roundOver = false;
  run.roundWinner = -1;
  run.stop = 0;
  run.bots = [{}, {}];
}

/** The end-of-match stat card. STAT_KEYS is the order a friend match's final message carries the
 * numbers in: knock-outs, hits landed, damage dealt (in %), gifts opened, and super moves. */
export const STAT_KEYS = Object.freeze(['kos', 'hits', 'damage', 'gifts', 'supers']);
export const STAT_MAX = Object.freeze({ kos: 99, hits: 999, damage: 9999, gifts: 99, supers: 999 });
function freshStats() {
  return { kos: 0, hits: 0, damage: 0, gifts: 0, supers: 0 };
}
/** Each buddy's numbers for the stat card, in seat order, with the rounds each one won. */
export function brawlStats(run) {
  return [0, 1].map(who => {
    const s = run.stats?.[who] || freshStats();
    const out = { wins: clamp(run.wins[who] | 0, 0, ROUNDS_TO_WIN) };
    for (const k of STAT_KEYS) out[k] = clamp(Math.round(+s[k] || 0), 0, STAT_MAX[k]);
    return out;
  });
}
/** The stat card's rows, both buddies side by side: text is what each side shows, and lead the
 * buddy with more (-1 for a tie). The rounds won are the card's big numbers, above the rows.
 * Gifts are left out when neither buddy opened one. */
export function statRows(stats) {
  const row = (icon, label, key, always = true, text = s => String(s[key])) => {
    const [a, b] = stats.map(s => s[key]);
    if (!always && !a && !b) return null;
    return { icon, label, values: [a, b], text: stats.map(text), sub: null, lead: a === b ? -1 : a > b ? 0 : 1 };
  };
  return [
    row('💫', 'Bopped off', 'kos'),
    row('🥊', 'Hits landed', 'hits'),
    row('💢', 'Damage dealt', 'damage', true, s => s.damage + '%'),
    row('✨', 'Super moves', 'supers'),
    row('🎁', 'Gifts opened', 'gifts', false),
  ].filter(Boolean);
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

/** Which move a swing turns into, from the direction held. A special with no direction throws a seed. */
export function moveFor(kind, input, ground) {
  const up = (input.y || 0) > .5;
  const down = (input.y || 0) < -.5;
  if (kind === 'special') return up ? 'spin' : down ? 'stomp' : Math.abs(input.x || 0) > .3 ? 'dash' : 'shot';
  if (up) return 'up';
  if (down) return ground ? 'sweep' : 'spike';
  return 'bop';
}

/** A gift was answered right (or a bot touched it): the buddy gets its power. */
export function givePower(run, who, power) {
  const p = run.players[who];
  if (!p || !POWERS[power]) return;
  if (run.stats?.[who]) run.stats[who].gifts++;
  if (power === 'honey') p.damage = Math.max(0, p.damage - 35);
  else if (power === 'oneup') p.lives = Math.min(LIVES + 1, p.lives + 1);
  else p[power] = POWERS[power].seconds;
  if (power === 'feather') p.airJumps = Math.max(p.airJumps, FEATHER_JUMPS);
}

/** The hit box of a swing in the stage's units, or null when it can't land right now. */
export function hitBox(p) {
  const a = p.attack;
  if (!a) return null;
  const m = MOVES[a.id];
  if (!m.box || a.t < m.start || a.t >= m.start + m.active) return null;
  const s = scaleOf(p);
  const cx = p.x + m.box.x * s * p.face;
  const cy = p.y + m.box.y * s;
  return { x1: cx - m.box.w * s / 2, x2: cx + m.box.w * s / 2, y1: cy - m.box.h * s / 2, y2: cy + m.box.h * s / 2 };
}
export function bodyBox(p) {
  const s = scaleOf(p);
  return { x1: p.x - HALF_W * s, x2: p.x + HALF_W * s, y1: p.y, y2: p.y + TALL * s };
}
/** A flying seed's box. */
export function shotBox(shot) {
  return { x1: shot.x - SHOT.r, x2: shot.x + SHOT.r, y1: shot.y - SHOT.r, y2: shot.y + SHOT.r };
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
  p.airJumps = p.feather > 0 ? FEATHER_JUMPS : AIR_JUMPS;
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
  // Ledge grab: falling just beside a stump's edge, a free buddy holding toward it (or drifting in)
  // is pulled up onto the edge, so a jump that comes up a little short still makes it back.
  if (!p.ground && p.vy <= 2 && p.stun <= 0 && p.dodge <= 0) {
    for (const b of run.stage.platforms) {
      if (!b.solid || p.y > b.y || p.y < b.y - GRAB_Y) continue;
      const side = p.x < b.x1 ? -1 : p.x > b.x2 ? 1 : 0;
      if (!side) continue;
      const gap = side < 0 ? b.x1 - (p.x + hw) : (p.x - hw) - b.x2;
      const toward = p.hold === -side || -side * (p.vx || 0) > 1;
      if (gap > GRAB_X || !toward) continue;
      p.x = side < 0 ? b.x1 + hw * .6 : b.x2 - hw * .6;
      p.y = b.y;
      p.vx = 0;
      land(p, b);
      if (run.events) run.events.push({ type: 'ledge', who: run.players.indexOf(p), x: p.x, y: p.y });
      return;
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
    p.vy = 15.5;
    p.vx = (input.x || 0) * AIR;
    p.ground = false;
  }
}

function control(run, p, input, dt, events, who) {
  const speedUp = p.speed > 0 ? 1.32 : 1;
  const x = clamp(input.x || 0, -1, 1);
  const y = clamp(input.y || 0, -1, 1);
  const busy = !!p.attack;
  const buf = p.buf;
  p.hold = Math.abs(x) > .3 ? Math.sign(x) : 0;
  // Guard: held on the ground while free. It turns to face the other buddy and plants the feet.
  const guard = !!input.guard && p.ground && !busy && p.dodge <= 0 && p.guard > (p.broken ? GUARD_BACK : 0);
  if (guard && !p.guarding) events.push({ type: 'guard-up', who });
  p.guarding = guard;
  if (guard) {
    const foe = run.players[1 - who];
    if (!isOut(foe) && foe.x !== p.x) p.face = foe.x > p.x ? 1 : -1;
    p.vx += clamp(-p.vx, -FRICTION * dt, FRICTION * dt);
    // A dodge (roll) still works straight out of a guard; jumps and swings wait in the buffer.
    if (!(buf.dodge > 0 && p.dodgeCool <= 0)) return;
    p.guarding = false;
  }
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

  if (buf.jump > 0 && !busy && (p.ground || p.airJumps > 0)) {
    buf.jump = 0;
    if (p.ground) {
      p.vy = JUMP * (p.speed > 0 ? 1.08 : 1);
      p.ground = false;
      events.push({ type: 'jump', who });
    } else {
      p.airJumps--;
      p.vy = AIR_JUMP;
      // An air jump also turns the buddy the way the stick points, to steer back to the stump.
      if (Math.abs(x) > .3) p.vx = x * AIR * speedUp;
      events.push({ type: 'jump', who, air: true });
    }
  }
  if (buf.dodge > 0 && !busy && p.dodgeCool <= 0 && !(p.airDodged && !p.ground)) {
    buf.dodge = 0;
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
  if (buf.special > 0 && !busy && p.cool <= 0) {
    const id = moveFor('special', { x, y }, p.ground);
    if (id === 'spin' && p.spinUsed) return;
    buf.special = 0;
    if (run.stats?.[who]) run.stats[who].supers++;
    if (Math.abs(x) > .3) p.face = x > 0 ? 1 : -1;
    startAttack(p, id, { x });
    events.push({ type: 'swing', who, move: id });
  } else if (buf.hit > 0 && !busy) {
    buf.hit = 0;
    if (Math.abs(x) > .3) p.face = x > 0 ? 1 : -1;
    const id = moveFor('hit', { y }, p.ground);
    startAttack(p, id);
    events.push({ type: 'swing', who, move: id });
  }
}

function advanceAttack(run, who, p, dt, events) {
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
  if (m.shot && !a.fired && a.t >= m.start) {
    a.fired = true;
    const s = scaleOf(p);
    // Spicy seeds: three hot seeds in a fan, a little faster.
    const fan = p.spicy > 0 ? [-3.2, 0, 3.2] : [0];
    for (const vy of fan) {
      const shot = { id: ++run.shotId, owner: who, x: p.x + p.face * .62 * s, y: p.y + .66 * s, vx: p.face * SHOT.speed * (p.spicy > 0 ? 1.2 : 1), vy, life: SHOT.life, hot: p.spicy > 0 };
      run.shots.push(shot);
      events.push({ type: 'shot', who, id: shot.id, x: shot.x, y: shot.y, hot: shot.hot });
    }
  }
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
  // The contact point: where the swing's box meets the body.
  const body = bodyBox(foe);
  const at = { x: (Math.max(box.x1, body.x1) + Math.min(box.x2, body.x2)) / 2, y: (Math.max(box.y1, body.y1) + Math.min(box.y2, body.y2)) / 2 };
  strike(run, who, p.attack.id, side, p.x, at, events);
}

/** A swing or a seed from `who` reached the other buddy: a bubble or a guard stops it, or it lands. */
function strike(run, who, id, side, fromX, at, events) {
  const p = run.players[who];
  const foe = run.players[1 - who];
  const m = MOVES[id];
  if (foe.bubble > 0) {
    foe.bubble = 0;
    foe.vx = side * 5;
    if (!m.shot) p.vx = -side * 4;
    foe.safe = .35;
    events.push({ type: 'blocked', who, target: 1 - who, x: foe.x, y: foe.y + TALL / 2 });
    return;
  }
  // A guard stops what comes from the side it faces.
  if (foe.guarding && !m.unblockable && Math.sign(fromX - foe.x) !== -foe.face) {
    foe.guard = Math.max(0, foe.guard - m.gdmg);
    foe.vx = side * 2.6;
    if (!m.shot) p.vx = -side * 1.4;
    run.stop = HIT_STOP * .6;
    events.push({ type: 'guard', who, target: 1 - who, move: id, left: foe.guard, x: at.x, y: at.y });
    if (foe.guard <= 0) {
      foe.guarding = false;
      foe.broken = true;
      foe.stun = GUARD_BREAK;
      events.push({ type: 'guard-break', who: 1 - who, x: foe.x, y: foe.y + TALL * scaleOf(foe) });
    }
    return;
  }
  const before = foe.damage;
  foe.damage = Math.min(999, foe.damage + Math.round(m.dmg * (p.big > 0 ? 1.3 : 1)));
  if (run.stats?.[who]) {
    run.stats[who].hits++;
    run.stats[who].damage += foe.damage - before;
  }
  const kb = knockback(m, foe.damage, p.star > 0 ? 1.4 : 1, foe.big > 0 ? .82 : 1);
  const angle = m.angle * Math.PI / 180;
  foe.vx = Math.cos(angle) * kb * side;
  foe.vy = Math.sin(angle) * kb;
  foe.ground = false;
  foe.on = null;
  foe.stun = .1 + kb * .028;
  foe.attack = null;
  foe.dodge = 0;
  foe.guarding = false;
  foe.spinUsed = false; // a hit gives back the recovery spin
  foe.airJumps = Math.max(foe.airJumps, 1);
  foe.y += .02;
  if (p.ice > 0) {
    foe.frozen = ICE_TIME;
    foe.stun += ICE_TIME;
  }
  p.hits++;
  run.stop = HIT_STOP + Math.min(.08, kb * .002);
  events.push({ type: 'hit', who, target: 1 - who, move: id, dmg: m.dmg, strong: kb > 22, kb, side, x: at.x, y: at.y, ice: p.ice > 0 });
}

/** Seeds fly straight. They pop on a buddy, on the stump's side, or on a seed coming the other way. */
function stepShots(run, dt, events) {
  for (const shot of run.shots) {
    if (shot.life <= 0) continue;
    shot.x += shot.vx * dt;
    shot.y += (shot.vy || 0) * dt;
    shot.life -= dt;
    const box = shotBox(shot);
    const foe = run.players[1 - shot.owner];
    if (!invulnerable(foe) && overlaps(box, bodyBox(foe))) {
      shot.life = 0;
      strike(run, shot.owner, 'shot', Math.sign(shot.vx), shot.x - Math.sign(shot.vx), { x: shot.x, y: shot.y }, events);
      continue;
    }
    const wall = run.stage.platforms.some(b => b.solid && shot.x > b.x1 && shot.x < b.x2 && shot.y < b.y && shot.y > b.y - BLOCK_DEPTH);
    const clash = run.shots.find(o => o !== shot && o.life > 0 && o.owner !== shot.owner && overlaps(box, shotBox(o)));
    if (clash) clash.life = 0;
    if (wall || clash) {
      shot.life = 0;
      events.push({ type: 'pop', x: shot.x, y: shot.y });
    } else if (shot.life <= 0) events.push({ type: 'pop', x: shot.x, y: shot.y, fade: true });
  }
  run.shots = run.shots.filter(shot => shot.life > 0 && shot.x > BLAST.left && shot.x < BLAST.right);
}

/** Bodies push apart (half each), so buddies can't stand inside each other. A dodge slips through,
 * and a buddy on a platform is never pushed off its edge: the other one moves the rest of the way. */
/** Whirlwind: the wind ring around a buddy pushes the other one out, now and then. */
function stepWhirl(run, events) {
  for (let who = 0; who < 2; who++) {
    const p = run.players[who];
    const foe = run.players[1 - who];
    if (p.whirl <= 0 || isOut(p) || isOut(foe) || foe.gust > 0 || invulnerable(foe)) continue;
    const s = scaleOf(p);
    const dx = foe.x - p.x, dy = (foe.y + TALL / 2) - (p.y + TALL * s / 2);
    if (dx * dx + dy * dy > (WHIRL_R * s) ** 2) continue;
    foe.gust = WHIRL_EVERY;
    strike(run, who, 'whirl', Math.sign(dx) || -foe.face, p.x, { x: (p.x + foe.x) / 2, y: foe.y + TALL / 2 }, events);
  }
}

function separate(run) {
  const [a, b] = run.players;
  if (isOut(a) || isOut(b) || a.dodge > 0 || b.dodge > 0) return;
  if ((a.stun > 0 && !a.ground) || (b.stun > 0 && !b.ground)) return;
  const A = bodyBox(a), B = bodyBox(b);
  if (!overlaps(A, B)) return;
  const need = Math.min(A.x2, B.x2) - Math.max(A.x1, B.x1);
  const dir = a.x === b.x ? -a.face || -1 : Math.sign(a.x - b.x);
  const room = (p, d) => (p.ground && p.on ? clamp(p.x + d, p.on.x1, p.on.x2) - p.x : d);
  let ma = room(a, dir * need / 2);
  const mb = room(b, -dir * (need - Math.abs(ma)));
  if (Math.abs(ma) + Math.abs(mb) < need - 1e-6) ma = room(a, dir * (need - Math.abs(mb)));
  a.x += ma;
  b.x += mb;
}

function knockedOut(p) {
  return p.x < BLAST.left || p.x > BLAST.right || p.y < BLAST.bottom || p.y > BLAST.top;
}

function respawn(run, who) {
  const p = run.players[who];
  Object.assign(p, {
    x: SPAWNS[who] * .6, y: 6.5, vx: 0, vy: 0, damage: 0, ground: false, on: null, airJumps: AIR_JUMPS, stun: 0,
    attack: null, cool: 0, dodge: 0, dodgeCool: 0, safe: RESPAWN_SAFE, spinUsed: false, airDodged: false,
    guard: GUARD_MAX, guarding: false, broken: false, buf: { jump: 0, hit: 0, special: 0, dodge: 0 },
    big: 0, speed: 0, bubble: 0, star: 0, feather: 0, spicy: 0, ice: 0, whirl: 0, frozen: 0, gust: 0, face: who === 0 ? 1 : -1,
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
  let pick = r() * ODDS;
  const power = POWER_IDS.find(id => (pick -= POWERS[id].odds) < 0) || POWER_IDS[0];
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
 * Move the brawl on by dt seconds. inputs: [{ x, y (up is +), jump, hit, special, dodge, guard }] with
 * jump/hit/special/dodge true only on the frame they are pressed, and guard true while held.
 * Returns what happened.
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
    p.gust = Math.max(0, p.gust - dt);
    p.frozen = Math.max(0, p.frozen - dt);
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
    // A press waits a moment for the buddy to be free (it keeps through a bop's wind-down).
    for (const b of PRESSES) p.buf[b] = input[b] ? BUFFER : Math.max(0, p.buf[b] - dt);
    if (!p.guarding && p.stun <= 0) {
      p.guard = Math.min(GUARD_MAX, p.guard + GUARD_REGEN * dt);
      if (p.guard >= GUARD_BACK) p.broken = false;
    }
    if (p.stun > 0) {
      p.stun -= dt;
      p.guarding = false;
      p.vx *= Math.exp(-.9 * dt);
    } else control(run, p, input, dt, events, who);
    advanceAttack(run, who, p, dt, events);
    if (p.dodge > 0 && !p.ground) p.vy -= GRAVITY * .35 * dt;
    else p.vy -= GRAVITY * dt;
    // Falls top out, faster when diving; a buddy flying from a big hit keeps its speed.
    const diving = p.attack?.id === 'stomp' || ((input.y || 0) < -.6 && p.stun <= 0);
    const limit = p.stun > 0 ? Math.max(FALL_MAX, -p.vy) : diving ? FAST_FALL : FALL_MAX;
    p.vy = Math.max(p.vy, -limit);
    move(run, p, p.frozen > 0 ? dt * ICE_SLOW : dt);
  }
  separate(run);
  for (let who = 0; who < 2; who++) {
    if (!isOut(run.players[who]) && run.players[who].stun <= 0) hit(run, who, events);
  }
  stepShots(run, dt, events);
  stepWhirl(run, events);
  for (let who = 0; who < 2; who++) {
    const p = run.players[who];
    if (isOut(p) || !knockedOut(p)) continue;
    p.lives--;
    run.players[1 - who].kos++;
    if (run.stats?.[1 - who]) run.stats[1 - who].kos++;
    events.push({ type: 'ko', who, lives: p.lives, x: clamp(p.x, BLAST.left, BLAST.right), y: clamp(p.y, BLAST.bottom, BLAST.top) });
    run.shots = run.shots.filter(shot => shot.owner !== who);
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
  const out = { x: bot.x || 0, y: bot.y || 0, jump: false, hit: false, special: false, dodge: false, guard: false };
  const main = mainPlatform(run.stage);
  const beside = me.x < main.x1 - .2 || me.x > main.x2 + .2;
  const under = !beside && me.y < main.y - .3;
  // Getting back to the stage can't wait for the next think.
  if ((beside || under) && !me.ground) {
    // An easier rival sometimes flails a moment before it heads back, still pushing the way the bop
    // sent it, so a good bop can win a life.
    if (!bot.adrift) {
      bot.adrift = true;
      bot.flail = spec.recover < 1 && r() >= spec.recover ? .35 + r() * .45 : 0;
    }
    if (bot.flail > 0) {
      if (me.stun <= 0) bot.flail -= dt; // the flailing starts once the bop's daze is over
      bot.x = Math.sign(me.vx);
      return { ...out, x: bot.x, y: 0 };
    }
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
  bot.adrift = false;
  bot.jumped = false;
  // Keep a guard up for a moment once it decides to block.
  if (bot.guardFor > 0) {
    bot.guardFor -= dt;
    if (me.ground && !me.attack) return { ...out, x: 0, y: 0, guard: true };
    bot.guardFor = 0;
  }
  // Dodge or block a swing that is about to land, or a seed flying in.
  const swing = foe.attack && !MOVES[foe.attack.id].shot && Math.abs(foe.x - me.x) < 2.3 && Math.abs(foe.y - me.y) < 1.8;
  const seed = run.shots.some(s => s.owner !== who && Math.abs(s.y - (me.y + .6)) < 1 && (me.x - s.x) * s.vx > 0 && Math.abs(me.x - s.x) < 4);
  if ((swing || seed) && !me.attack) {
    if (me.dodgeCool <= 0 && r() < spec.dodge * dt * 12) {
      out.dodge = true;
      out.x = Math.sign(me.x - foe.x) || 1;
      return out;
    }
    if (me.ground && me.guard > .3 && r() < spec.guard * dt * 12) {
      bot.guardFor = .3 + r() * .25;
      return { ...out, x: 0, y: 0, guard: true };
    }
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
  } else if (!isOut(foe) && me.ground && me.cool <= 0 && Math.abs(fdy) < .8 && Math.abs(fdx) >= 4.5 && Math.abs(fdx) < 9
    && r() < spec.special * .6) {
    // Far away on the same level: throw a seed.
    me.face = fdx >= 0 ? 1 : -1;
    out.x = 0;
    out.y = 0;
    bot.x = 0;
    out.special = true;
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
