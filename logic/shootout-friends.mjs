/**
 * Moon shot with a friend: a head-to-head shootout, each player on their own device.
 *
 * Pure rules and message checks, no DOM, so they can be tested in node. Both devices shoot
 * at the same time on their own court. The host picks a seed and a level, so both get the
 * same court (Moon, Mars or Earth) and the same run of ball spots. Each device sends its own
 * numbers (a tally) as they change; the host sends the final result to both screens.
 * Friend games are Arcade: no questions and no learning stars.
 */
import { SHOOTOUT, pickSpot, shootoutStats } from './shootout.mjs?v=court2';

export const GAME = 'moon-shot';
// The friend game is always the 2-minute shootout, after a short count-in.
export const FRIEND_SECONDS = SHOOTOUT.seconds;
export const COUNT_IN_MS = 3000;
export const MAX_SEED = 0xffffffff;
export const MAX_SCORE = 9999, MAX_SHOTS = 999;
// The best one shot: a deep 4 at the top streak on a golden ball, plus a buzzer bonus.
export const MAX_SHOT = 4 * SHOOTOUT.maxMult * 2 + SHOOTOUT.buzzerBonus;
// A winner in the host's seats: 0 the host, 1 the guest, 2 a tie.
export const TIE = 2;

/** The numbers in a tally, in this order, with their limits. */
export const TALLY_KEYS = Object.freeze(['score', 'shots', 'makes', 'mult', 'streak', 'bestStreak', 'topMult', 'deep', 'bestShot', 'swishes', 'goldens', 'buzzers']);
const LIMITS = {
  score: [0, MAX_SCORE], shots: [0, MAX_SHOTS], makes: [0, MAX_SHOTS], mult: [1, SHOOTOUT.maxMult],
  streak: [0, MAX_SHOTS], bestStreak: [0, MAX_SHOTS], topMult: [1, SHOOTOUT.maxMult], deep: [0, MAX_SHOTS],
  bestShot: [0, MAX_SHOT], swishes: [0, MAX_SHOTS], goldens: [0, MAX_SHOTS], buzzers: [0, MAX_SHOTS],
};
const whole = (n, [min, max]) => Number.isInteger(n) && n >= min && n <= max;
const clampWhole = (n, [min, max]) => Math.min(max, Math.max(min, Math.round(Number.isFinite(+n) ? +n : 0)));
const matchId = m => Number.isInteger(m) && m >= 1 && m <= MAX_SEED;

/** A small seeded random number source (mulberry32): the same seed gives the same numbers. */
export function seededRandom(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The run of ball spots for one friend game. Both devices build it from the same seed and level,
 * so the first ball, the second ball and every one after sit on the same spots for both players,
 * however fast each one shoots. `first` is the opening spot; `next(prev)` is the spot after a shot.
 */
export function spotRun(seed, level) {
  const rng = seededRandom(seed);
  const lvl = Math.min(3, Math.max(1, level | 0));
  const first = pickSpot(rng, lvl);
  return { first, next: prev => pickSpot(rng, lvl, prev) };
}

/** The court each level plays on: the same as the 2-minute game. */
export const WORLDS = Object.freeze(['moon', 'mars', 'earth']);
export const worldOf = level => WORLDS[Math.min(3, Math.max(1, level | 0)) - 1];

/** Seconds left on the shared clock, from when this device's clock started. */
export function friendClock(startedAt, now, seconds = FRIEND_SECONDS) {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now)) return seconds;
  return Math.max(0, Math.min(seconds, seconds - (now - startedAt) / 1000));
}

/** A shootout state (logic/shootout.mjs) as one short row of whole numbers. */
export function packTally(state) {
  return TALLY_KEYS.map(k => clampWhole(state?.[k] ?? LIMITS[k][0], LIMITS[k]));
}

/** A row of numbers back into a tally, or null when any number is out of range or they can't go together. */
export function readTallyRow(row) {
  if (!Array.isArray(row) || row.length !== TALLY_KEYS.length) return null;
  const s = {};
  for (let i = 0; i < TALLY_KEYS.length; i++) {
    const k = TALLY_KEYS[i];
    if (!whole(row[i], LIMITS[k])) return null;
    s[k] = row[i];
  }
  if (s.makes > s.shots || s.bestStreak > s.makes || s.streak > s.bestStreak || s.mult > s.topMult) return null;
  if (['deep', 'swishes', 'goldens', 'buzzers'].some(k => s[k] > s.makes)) return null;
  if (s.makes > 0 && s.score < 2) return null;
  return s;
}

/** The host starts a game: the match id (also the seed for the spots) and the court level. */
export function readMoonStart(value) {
  if (value?.t !== 'start' || !matchId(value.m) || !Number.isInteger(value.level) || value.level < 1 || value.level > 3) return null;
  return { m: value.m, level: value.level };
}

/** A player's numbers so far. `done` is 1 once their buzzer has gone and their last ball has landed. */
export function readMoonTally(value) {
  if (value?.t !== 'tally' || !matchId(value.m) || ![0, 1].includes(value.done)) return null;
  const tally = readTallyRow(value.n);
  return tally ? { m: value.m, tally, done: value.done === 1 } : null;
}

/** Who won, by score. Ties are ties: two friends with the same score share it. */
export function moonWinner(a, b) {
  const x = Number(a?.score) || 0, y = Number(b?.score) || 0;
  return x === y ? TIE : x > y ? 0 : 1;
}

/** The host's final message: the winner (host's seats) and both rows of numbers (host first). */
export function packMoonOver(m, host, guest) {
  return { m, winner: moonWinner(host, guest), stats: [packTally(host), packTally(guest)] };
}
export function readMoonOver(value) {
  if (value?.t !== 'over' || !matchId(value.m) || ![0, 1, TIE].includes(value.winner) ||
      !Array.isArray(value.stats) || value.stats.length !== 2) return null;
  const stats = value.stats.map(readTallyRow);
  if (stats.some(s => !s)) return null;
  // The winner has to be the one the numbers show, so both screens tell the same story.
  if (moonWinner(stats[0], stats[1]) !== value.winner) return null;
  return { m: value.m, winner: value.winner, stats };
}
/** The final result seen from the guest's side: the guest's numbers first. */
export function mirrorMoonOver(over) {
  return { ...over, winner: over.winner === TIE ? TIE : 1 - over.winner, stats: [over.stats[1], over.stats[0]] };
}

/** The headline at the buzzer, from this player's side: 0 is this player. */
export function resultLine(winner, mine, theirs) {
  if (winner === TIE) return `It's a tie, ${mine} to ${theirs}!`;
  return winner === 0 ? `You win, ${mine} to ${theirs}!` : `Your friend wins, ${theirs} to ${mine}.`;
}

/**
 * The side-by-side stat card: the same rows as the 2-minute game's stat list, one column each.
 * A row that only matters when it happens (swishes, buzzer beaters) shows when either player has one.
 */
const ORDER = shootoutStats({ makes: 1, shots: 1, bestShot: 1, swishes: 1, goldens: 1, buzzers: 1 }).map(r => r.label);
export function versusRows(mine, theirs) {
  const a = new Map(shootoutStats(mine).map(r => [r.label, r]));
  const b = new Map(shootoutStats(theirs).map(r => [r.label, r]));
  const none = label => label === 'Best shot' ? '+0' : '0';
  return ORDER.filter(label => a.has(label) || b.has(label)).map(label => ({
    icon: (a.get(label) || b.get(label)).icon,
    label,
    you: a.get(label)?.value ?? none(label),
    friend: b.get(label)?.value ?? none(label),
  }));
}
