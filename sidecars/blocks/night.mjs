// Block meadow's day and night, and the night bugs' rules. No Three.js here, so tests can load it.
//
// Each visit starts in the morning. The day is long enough to find a gift box or two and put up
// walls and a roof. Then the light fades, a big caterpillar, a big spider and a dragon come out, and
// anyone standing inside something they built (a roof overhead, walls on every side) is safe.
// Flying is no hiding place: the dragon flies too, and the spider shoots webs that pull you down.

export const DAY = 150;       // seconds of full light
export const DUSK = 12;       // light fading
export const NIGHT = 60;      // the bugs are out
export const DAWN = 10;       // light coming back, the bugs go home
export const WARN = 25;       // seconds before dusk that the "Night is coming" warning shows
export const CYCLE = DAY + DUSK + NIGHT + DAWN;

const smooth = x => x * x * (3 - 2 * x);

/**
 * Where in the day `t` seconds falls.
 * daylight: 1 in the day, 0 at night. phase: day, dusk, night, or dawn.
 * warn: the last WARN seconds of the day. bugs: true from the end of dusk until dawn starts.
 * night: which night this is (0 for the first), so each night's bugs can be told apart.
 */
export function skyAt(t) {
  const time = Math.max(0, t);
  const night = Math.floor(time / CYCLE);
  const s = time - night * CYCLE;
  if (s < DAY) return { phase: 'day', daylight: 1, warn: s >= DAY - WARN, bugs: false, night, left: DAY - s };
  if (s < DAY + DUSK) {
    const k = (s - DAY) / DUSK;
    return { phase: 'dusk', daylight: 1 - smooth(k), warn: true, bugs: false, night, left: DAY + DUSK - s };
  }
  if (s < DAY + DUSK + NIGHT) return { phase: 'night', daylight: 0, warn: false, bugs: true, night, left: DAY + DUSK + NIGHT - s };
  const k = (s - DAY - DUSK - NIGHT) / DAWN;
  return { phase: 'dawn', daylight: smooth(k), warn: false, bugs: false, night, left: CYCLE - s };
}

/** Blend two [r, g, b] colours. */
export function mixRgb(a, b, k) {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export const ROOF_REACH = 12;   // a roof this many blocks above the head still counts
export const WALL_REACH = 8;    // walls this far out on each side still count

/**
 * Is the player inside a shelter? `solidAt(x, y, z)` says whether a block is solid there.
 * (x, z) is the column the player stands in, and feetY the block the feet are in.
 * Safe means: something solid overhead, and on each of the four sides a wall at head height
 * or at feet height. A shut door is a wall. An open door is a gap, so look past it.
 * Caves and holes dug into hills count too: they keep the bugs out just the same.
 */
export function sheltered(solidAt, x, feetY, z) {
  const head = feetY + 1;
  let roof = false;
  for (let d = 1; d <= ROOF_REACH && !roof; d++) roof = solidAt(x, head + d, z);
  if (!roof) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    let wall = false;
    for (let d = 1; d <= WALL_REACH && !wall; d++) {
      wall = solidAt(x + dx * d, head, z + dz * d) && solidAt(x + dx * d, feetY, z + dz * d);
    }
    if (!wall) return false;
  }
  return true;
}

/** Feet block for a camera at eye height `eyeY` (the eye is 1.6 above the soles). */
export function feetBlock(eyeY) {
  return Math.round(eyeY - 1.6 + 0.5);
}

export const BUGS = {
  caterpillar: { speed: 3.1, reach: 1.7, delay: 0, label: 'caterpillar' },
  spider: { speed: 4.0, reach: 1.8, delay: 7, label: 'spider' },
  // Flies in over everything, high up, then swoops down to the player's height to grab.
  dragon: { speed: 4.6, reach: 2.2, delay: 10, label: 'dragon', flies: true },
  // Made fresh each night from the Boss chase parts (lib/boss-design.mjs).
  boss: { speed: 3.5, reach: 1.8, delay: 12, label: 'night bug' }
};
export const MAX_BUGS = 8;

/**
 * Who comes out on night n (0 for the first): the caterpillar, the spider and the dragon, then one
 * more made-up bug each night after, up to MAX_BUGS. Later ones wait a little longer to set out.
 */
const FIRST = ['caterpillar', 'spider', 'dragon'];
export function nightBugs(n) {
  const count = Math.min(MAX_BUGS, FIRST.length + Math.max(0, Math.floor(n) || 0));
  return Array.from({ length: count }, (_, i) => i < FIRST.length ? { kind: FIRST[i], delay: BUGS[FIRST[i]].delay }
    : { kind: 'boss', delay: BUGS.boss.delay + (i - FIRST.length) * 5 });
}

export const CRUISE = 6;   // a flying bug cruises this high over the ground (or the player) while far off
export const SWOOP = 7;    // within this distance it drops to the player's height

/**
 * The height a flying bug heads for: high over the ground and the player while far away, then
 * down to the player's feet height (never below the ground) once it is close enough to swoop.
 */
export function flyHeight(ground, playerY, far) {
  if (far > SWOOP) return Math.max(ground + CRUISE, playerY + 2);
  return Math.max(ground + 0.3, playerY);
}

// The spider's webs: shot at a player it cannot reach because they are up high (flying, or on top
// of a tower). A web that hits stops the flying, so the player drops to the ground, stuck a moment.
export const WEB = { range: 18, above: 2.6, every: 3.5, speed: 12, life: 2.6, hit: 1.4, stuck: 1.8 };

/** Can this bug shoot a web at the player right now? Only the spider, only out in the open, only up high. */
export function canWeb(bug, player, safe) {
  if (safe || bug.kind !== 'spider') return false;
  return player.y - bug.y >= WEB.above && Math.hypot(player.x - bug.x, player.z - bug.z) <= WEB.range;
}

/** Fly a web toward a target (it bends a little to follow). Returns the new spot and whether it hit. */
export function stepWeb(web, target, dt) {
  const dx = target.x - web.x, dy = target.y - web.y, dz = target.z - web.z;
  const far = Math.hypot(dx, dy, dz);
  if (far <= WEB.hit) return { x: web.x, y: web.y, z: web.z, hit: true };
  const go = Math.min(far, WEB.speed * dt);
  const k = go / far;
  const next = { x: web.x + dx * k, y: web.y + dy * k, z: web.z + dz * k };
  return { ...next, hit: Math.hypot(target.x - next.x, target.y - next.y, target.z - next.z) <= WEB.hit };
}
export const COME_FROM = 30;    // the bugs start this far away, out in the dark
export const CIRCLE = 7;        // around a safe player, they keep this far off

/**
 * Where a bug heads this frame, on the ground plane.
 * Toward the player while they are out in the open; around them, at CIRCLE, while they are safe.
 * `spin` is the bug's own angle around the player (it creeps round while circling).
 */
export function bugTarget(bug, player, safe) {
  if (!safe) return { x: player.x, z: player.z };
  return { x: player.x + Math.cos(bug.spin) * CIRCLE, z: player.z + Math.sin(bug.spin) * CIRCLE };
}

/** Step (x, z) toward a target at `speed`, never past it. Returns the new spot and the heading. */
export function stepToward(from, target, speed, dt) {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const far = Math.hypot(dx, dz);
  if (far < 1e-6) return { x: from.x, z: from.z, heading: null, far: 0 };
  const go = Math.min(far, speed * dt);
  return { x: from.x + (dx / far) * go, z: from.z + (dz / far) * go, heading: Math.atan2(dx, dz), far: far - go };
}

/**
 * Can the bug grab the player? Only out in the open, close by, and at about the same height.
 * bug.y and player.y are the heights their feet stand on.
 */
export function canGrab(bug, player, safe, reach) {
  if (safe) return false;
  return Math.hypot(player.x - bug.x, player.z - bug.z) < reach && Math.abs(player.y - bug.y) < 2.6;
}

// After a munch the player wakes up shielded for a moment: the bugs can't grab them or web them,
// and back off to circle, as they do round a house. Time to run for shelter.
export const SHIELD = 3;        // seconds
export const WAKE_RING = 14;    // with no shelter to go back to, look this far around the start for a quiet spot

/**
 * Where a munched player wakes up: the last place they were safe (inside a house) when there is one;
 * otherwise, of the candidate spots, the one farthest from the nearest bug still coming.
 * Spots and bugs are { x, z }.
 */
export function respawnSpot(safeSpot, candidates, bugs) {
  if (safeSpot) return safeSpot;
  const coming = bugs.filter(bug => bug.state === 'come');
  let best = candidates[0];
  let bestFar = -1;
  for (const spot of candidates) {
    const far = Math.min(Infinity, ...coming.map(bug => Math.hypot(bug.x - spot.x, bug.z - spot.z)));
    if (far > bestFar) { bestFar = far; best = spot; }
  }
  return best;
}

/** Spoken and shown lines. Each one is baked in lib/speech-core.mjs. */
export const LINES = {
  warn: 'Night is coming. Build a house with a roof, and go inside!',
  night: 'It is night. The bugs are out. Stay inside!',
  morning: 'Good morning! The bugs went home.',
  caterpillar: 'Munch! The caterpillar got you. Hide inside a house at night.',
  spider: 'Munch! The spider got you. Hide inside a house at night.',
  dragon: 'Chomp! The dragon got you. Flying is not safe at night. Hide inside a house.',
  webbed: 'Splat! A spider web got you. Wiggle free!',
  boss: 'Munch! A night bug got you. Hide inside a house at night.'
};
