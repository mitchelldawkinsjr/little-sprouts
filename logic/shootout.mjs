/**
 * Moon shot shootout: a timed high-score round for the Moon shot freethrow.
 *
 * Pure rules, so the clock, scoring, ball spots and question timing can be tested
 * without a canvas. The court (games/lunar.js) reports shots and makes; the host
 * (app/mounts.mjs) feeds them in here and paints what comes back.
 */
export const SHOOTOUT = Object.freeze({
  seconds: 120,
  maxMult: 10,
  // A right bonus-ball answer adds time and makes the next ball golden (double points).
  bonusSeconds: 5,
  // Ask a bonus-ball question after this many shots, made or missed.
  askEvery: 4,
  // A miss at this multiplier or higher asks a "streak saver" question first.
  saverAt: 3,
  // A ball let go before the buzzer that drops after it.
  buzzerBonus: 5,
  // Ball spots are a fraction of the court width, with the hoop at about 0.68. Each line a shot
  // starts behind adds a point: 2 up close, 3 behind the first line, 4 behind the deep line.
  zones: Object.freeze([0.34, 0.2]),
  board: 8
});

// Spots move all over the court. Level 1 reaches the 3-point line; levels 2 and 3 go deep.
const SPOTS = [[0.22, 0.5], [0.12, 0.5], [0.07, 0.5]];

/** Points for one make before the multiplier: farther shots score more (2, 3 or 4). */
export function shotValue(x, zones = SHOOTOUT.zones) {
  return 2 + zones.filter(line => Number(x) <= line).length;
}

/** The multiplier after a make: one more for every make in a row, one extra for a clean swish. */
export function nextMultiplier(mult, clean, max = SHOOTOUT.maxMult) {
  const now = Math.max(1, Number(mult) || 1);
  return Math.min(max, now + 1 + (clean ? 1 : 0));
}

/**
 * A random spot for the next ball, anywhere on the level's part of the court.
 * A new spot is never right on top of the last one.
 */
export function pickSpot(rng = Math.random, level = 1, prev = null) {
  const [lo, hi] = SPOTS[Math.min(3, Math.max(1, level | 0)) - 1];
  let x = lo + rng() * (hi - lo);
  if (prev != null && Math.abs(x - prev) < 0.06) {
    // Hop to the far side of the last spot so the shooter has to aim again.
    x = prev - lo > hi - prev ? Math.max(lo, prev - 0.12) : Math.min(hi, prev + 0.12);
  }
  return Math.round(x * 1000) / 1000;
}

/** Seconds as the clock shows them: 2:00, 0:09. */
export function clockText(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * One shootout round. `ask: false` is Arcade or practice play: no questions.
 * `seconds: 0` is practice: no clock, so the round only ends when the player stops.
 */
export function createShootout({ ask = true, seconds = SHOOTOUT.seconds, rules = {} } = {}) {
  const R = { ...SHOOTOUT, ...rules };
  const timed = seconds > 0;
  const s = {
    left: timed ? seconds : Infinity,
    score: 0, shots: 0, makes: 0, streak: 0, bestStreak: 0, mult: 1,
    // For the stat card at the end: clean swishes, makes from behind a line (3 or 4 points),
    // golden balls made, buzzer beaters, the biggest multiplier reached, and the best single shot.
    swishes: 0, deep: 0, goldens: 0, buzzers: 0, topMult: 1, bestShot: 0,
    golden: false, sinceAsk: 0, asked: 0, right: 0, saved: 0, over: false,
    // The multiplier held while a streak-saver question is up.
    hold: 0
  };
  const view = () => ({ ...s, timed });
  return {
    get state() { return view(); },
    get timed() { return timed; },
    /** Run the clock. Nothing moves while it is paused (a question is up, the app is hidden). */
    tick(dt, paused = false) {
      if (!timed || s.over || paused) return view();
      s.left = Math.max(0, s.left - Math.max(0, Number(dt) || 0));
      return view();
    },
    /** The buzzer has gone and no ball is in the air. */
    end() {
      s.over = true;
      if (timed) s.left = 0;
      return view();
    },
    /** A ball was let go. Shots count only while the clock runs. */
    shoot() {
      if (s.over || s.left <= 0) return false;
      s.shots += 1;
      s.sinceAsk += 1;
      return true;
    },
    /**
     * A make. `x` is where the ball was shot from, `clean` a swish that touched nothing,
     * `late` a ball let go before the buzzer that dropped after it.
     */
    make({ x = 0.4, clean = false, late = false } = {}) {
      const base = shotValue(x, R.zones);
      const gold = s.golden ? 2 : 1;
      const points = base * s.mult * gold + (late ? R.buzzerBonus : 0);
      const used = s.mult;
      s.score += points;
      s.makes += 1;
      if (clean) s.swishes += 1;
      if (base >= 3) s.deep += 1;
      if (gold > 1) s.goldens += 1;
      if (late) s.buzzers += 1;
      s.bestShot = Math.max(s.bestShot, points);
      s.streak += 1;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.mult = nextMultiplier(s.mult, clean, R.maxMult);
      s.topMult = Math.max(s.topMult, s.mult);
      s.golden = false;
      return { points, base, mult: used, golden: gold > 1, late, ask: this.dueAsk() };
    },
    /** A miss resets the streak. A big streak asks a saver question before it is lost. */
    miss() {
      const was = s.mult;
      s.streak = 0;
      s.golden = false;
      s.mult = 1;
      if (ask && !s.over && s.left > 0 && was >= R.saverAt) {
        s.hold = was;
        return { lost: was, ask: 'saver' };
      }
      return { lost: was, ask: this.dueAsk() };
    },
    /** Whether a bonus-ball question is due now. */
    dueAsk() {
      if (!ask || s.over || s.left <= 0) return '';
      return s.sinceAsk >= R.askEvery ? 'bonus' : '';
    },
    /** A question was answered. Each answer counts once, first try only. */
    answer(kind, ok) {
      s.asked += 1;
      if (ok) s.right += 1;
      if (kind === 'bonus') {
        s.sinceAsk = 0;
        if (ok) {
          if (timed) s.left += R.bonusSeconds;
          s.golden = true;
        }
      }
      if (kind === 'saver') {
        if (ok) { s.mult = Math.max(1, s.hold); s.saved += 1; }
        s.hold = 0;
      }
      return view();
    }
  };
}

/**
 * The stat card at the end of a round: the player's own shooting, one row each. Moon shot is one
 * shooter against the clock, so there is no second column. Rows that only matter when they
 * happen (swishes, golden balls, buzzer beaters) are left out at zero.
 */
export function shootoutStats(state) {
  const n = v => Math.max(0, Math.round(Number(v) || 0));
  const makes = n(state?.makes), shots = Math.max(makes, n(state?.shots));
  const rows = [
    { icon: '🏀', label: 'Made', value: `${makes} of ${shots}`, show: true },
    { icon: '🎯', label: 'Shooting', value: shots ? `${Math.round(makes / shots * 100)}%` : '–', show: true },
    { icon: '🔥', label: 'Most in a row', value: String(n(state?.bestStreak)), show: true },
    { icon: '⚡', label: 'Top streak', value: `${Math.max(1, n(state?.topMult))}×`, show: true },
    { icon: '📏', label: 'Long shots made', value: String(n(state?.deep)), show: true },
    { icon: '💫', label: 'Best shot', value: `+${n(state?.bestShot)}`, show: n(state?.bestShot) > 0 },
    { icon: '✨', label: 'Swishes', value: String(n(state?.swishes)), show: n(state?.swishes) > 0 },
    { icon: '🌟', label: 'Golden balls made', value: String(n(state?.goldens)), show: n(state?.goldens) > 0 },
    { icon: '⏰', label: 'Buzzer beaters', value: String(n(state?.buzzers)), show: n(state?.buzzers) > 0 }
  ];
  return rows.filter(r => r.show).map(({ icon, label, value }) => ({ icon, label, value }));
}

function boardEntry(entry) {
  const name = String(entry?.name || '').trim().slice(0, 24);
  const score = Math.round(+entry?.score);
  if (!name || !Number.isFinite(score) || score < 0) return null;
  return { name, score, at: +entry.at || 0 };
}

/** Best score per name, highest first. Ties go to whoever got there first. */
export function shootoutStandings(entries, limit = SHOOTOUT.board) {
  const byName = new Map();
  for (const entry of entries || []) {
    const item = boardEntry(entry);
    if (!item) continue;
    const key = item.name.toLowerCase();
    const prev = byName.get(key);
    if (!prev || item.score > prev.score) byName.set(key, item);
  }
  return [...byName.values()]
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, Math.max(1, limit | 0));
}

/**
 * Add a finished round to the device's high scores. `best` is this player's best before
 * this round, so the host can say "New best" only when it really is one.
 */
export function shootoutBoard(entries, next, limit = SHOOTOUT.board) {
  const row = boardEntry(next) || { name: 'Learner', score: 0, at: 0 };
  const key = row.name.toLowerCase();
  const before = shootoutStandings(entries, 1000).find(item => item.name.toLowerCase() === key)?.score ?? 0;
  const full = shootoutStandings([...(Array.isArray(entries) ? entries : []), row], 1000);
  const rank = full.findIndex(item => item.name.toLowerCase() === key) + 1;
  const top = full[0]?.score ?? row.score;
  return {
    list: full.slice(0, Math.max(1, limit | 0)),
    rank,
    score: row.score,
    best: Math.max(before, row.score),
    newBest: row.score > before,
    top
  };
}
