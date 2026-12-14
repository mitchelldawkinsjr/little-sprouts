// The same room authority runs on the relay and on the Wi-Fi host. Transports supply
// a send function per connection. A payload can never choose its own sender or seat.
export const GROUP = 'sprouts-group/1';
export const GAME = 'canyon-pods';
export const SEATS = 4;
export const GROUP_GAMES = Object.freeze({
  [GAME]: SEATS, sketchbook: 4, station: 4, blocks: 4, cabin: 3, 'garden-tag': 2, 'garden-brawl': 2, 'sprout-slam': 2,
  'car-ball': 2,
  'moon-shot': 2,
  'sprout-bowl': 2,
});
export const groupCapacity = game => typeof game === 'string' && Object.hasOwn(GROUP_GAMES, game) ? GROUP_GAMES[game] : 0;
const WORLD_ACTIONS = {
  sketchbook: ['sketchbook/1'],
  station: ['hi', 'me'],
  blocks: ['hi', 'me', 'ed', 'commit', 'world', 'spot', 'sky'],
  cabin: ['hi', 'me', 'spray', 'snap', 'home', 'ouch', 'wave', 'round', 'busy', 'over', 'restart'],
  'garden-tag': ['hi', 'input', 'start', 'snap', 'over', 'pause-request', 'pause', 'resume-request', 'resume'],
  'garden-brawl': ['hi', 'input', 'start', 'snap', 'round', 'next', 'over', 'pause-request', 'pause', 'resume-request', 'resume'],
  'sprout-slam': ['hi', 'input', 'start', 'snap', 'over', 'pause-request', 'pause', 'resume-request', 'resume'],
  'car-ball': ['hi', 'input', 'start', 'snap', 'next', 'over', 'pause-request', 'pause', 'resume-request', 'resume'],
  'moon-shot': ['start', 'tally', 'over'],
  'sprout-bowl': ['input', 'pick', 'start', 'snap', 'over', 'pause-request', 'pause', 'resume-request', 'resume'],
};
const HOST_ACTIONS = {
  blocks: ['commit', 'world', 'spot', 'sky'],
  cabin: ['snap', 'home', 'ouch', 'wave', 'round', 'over', 'restart'],
  'garden-tag': ['start', 'snap', 'over', 'pause', 'resume'],
  'garden-brawl': ['start', 'snap', 'round', 'next', 'over', 'pause', 'resume'],
  'sprout-slam': ['start', 'snap', 'over', 'pause', 'resume'],
  'car-ball': ['start', 'snap', 'next', 'over', 'pause', 'resume'],
  'moon-shot': ['start', 'over'],
  'sprout-bowl': ['start', 'snap', 'over', 'pause', 'resume'],
};
// Two-player duels: the host runs the game, so only the guest sends controls.
const DUELS = ['garden-tag', 'garden-brawl', 'sprout-slam', 'car-ball', 'sprout-bowl'];
const BRAWL_BUTTONS = ['jump', 'hit', 'special', 'dodge', 'guard'];
// Sprout slam's held buttons are true or false; its presses are counts (0 to 255) that go up per press.
const SLAM_HELD = ['shoot', 'turbo'], SLAM_PRESSES = ['jump', 'tap', 'super'];
const score = list => Array.isArray(list) && list.length === 2 && list.every(n => Number.isInteger(n) && bounded(n, 0, 999));
function duelEventOk(game, data, seat) {
  if (seat === 0 && ['input', 'pause-request', 'resume-request'].includes(data.t)) return false;
  if (data.t === 'hi') return BUDDIES.includes(data.kind);
  if (game === 'sprout-bowl') return bowlEventOk(data, seat);
  if (data.t === 'start') return Number.isInteger(data.mode) && bounded(data.mode, 1, 3) &&
    Number.isSafeInteger(data.seed) && bounded(data.seed, 0, 0xffffffff);
  if (game === 'car-ball') {
    // Boost ball: the guest's pedals and buttons; the host's next kickoff; the final score (2 is a draw).
    if (data.t === 'input') return bounded(data.throttle, -1, 1) && bounded(data.steer, -1, 1) &&
      ['boost', 'jump', 'flip'].every(b => typeof data[b] === 'boolean');
    if (data.t === 'over') return [0, 1, 2].includes(data.winner) && score(data.score);
    return true;
  }
  if (data.t === 'input') return bounded(data.x, -1, 1) && (game === 'garden-tag'
    ? bounded(data.z, -1, 1) && typeof data.jump === 'boolean'
    : game === 'sprout-slam' ? SLAM_HELD.every(b => typeof data[b] === 'boolean') &&
      SLAM_PRESSES.every(b => Number.isInteger(data[b]) && bounded(data[b], 0, 255))
    : bounded(data.y, -1, 1) && BRAWL_BUTTONS.every(b => typeof data[b] === 'boolean'));
  if (data.t === 'over' && game === 'garden-tag') return [0, 1].includes(data.winner);
  if (data.t === 'over' && game === 'sprout-slam') return [0, 1].includes(data.winner) && score(data.score);
  if (data.t === 'round' || data.t === 'next' || data.t === 'over') {
    const round = data.t === 'over' || Number.isInteger(data.round) && bounded(data.round, 1, 9);
    return round && (data.t === 'next' || [0, 1].includes(data.winner));
  }
  return true;
}
// Sprout bowl: the guest plays the Beetles. Its controls (an aim point, keys, a steer, a throw count and
// receiver) and its pick of a play or defense; the host's version check and final score.
// sidecars/sprout-bowl/friends.mjs checks every number of the host's snapshots and final stats.
const whole = (n, min, max) => Number.isInteger(n) && bounded(n, min, max);
function bowlEventOk(data, seat) {
  if (seat === 0 && data.t === 'pick') return false;
  if (data.t === 'start') return whole(data.v, 1, 99);
  if (data.t === 'input') return whole(data.n, 0, 9999) && [0, 1].includes(data.aim) && [0, 1].includes(data.st) &&
    [-1, 0, 1].includes(data.kx) && [-1, 0, 1].includes(data.ky) && bounded(data.mx, 0, 54) && bounded(data.my, -20, 120) &&
    bounded(data.sx, 0, 54) && whole(data.th, 0, 255) && whole(data.r, 0, 2);
  if (data.t === 'pick') return whole(data.n, 0, 9999) && whole(data.k, 0, 3) && whole(data.i, 0, 7);
  if (data.t === 'over') return score(data.score);
  return true;
}
// Moon shot: both players shoot on their own device. Each sends its own numbers (a tally of 12 whole
// numbers); the host starts the game and sends the result. logic/shootout-friends.mjs checks each number.
const moonRow = row => Array.isArray(row) && row.length === 12 && row.every(n => Number.isInteger(n) && bounded(n, 0, 9999));
function moonEventOk(data) {
  if (!Number.isInteger(data.m) || !bounded(data.m, 1, 0xffffffff)) return false;
  if (data.t === 'start') return Number.isInteger(data.level) && bounded(data.level, 1, 3);
  if (data.t === 'tally') return [0, 1].includes(data.done) && moonRow(data.n);
  return [0, 1, 2].includes(data.winner) && Array.isArray(data.stats) && data.stats.length === 2 && data.stats.every(moonRow);
}
export const COUNTDOWN_MS = 3000;
export const RACE_LIMIT_MS = 120_000;
export const MAX_GROUP_BYTES = 8192;
export const roomCode = value => typeof value === 'string' && /^[a-hj-km-np-z2-9]{4}$/.test(value) ? value : '';
const BUDDIES = ['fox', 'bear', 'bunny', 'frog', 'owl', 'chick'];
const bounded = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;

export function readGroup(text) {
  if (typeof text !== 'string' || text.length > MAX_GROUP_BYTES) return null;
  try {
    const msg = JSON.parse(text);
    if (text.length > 2048 && !(msg?.type === 'event' && msg.data?.t === 'world')) return null;
    return msg?.t === GROUP && typeof msg.type === 'string' ? msg : null;
  } catch { return null; }
}

export function readLoadout(value) {
  if (!Number.isInteger(value?.pod) || !bounded(value.pod, 0, 2) || !BUDDIES.includes(value.kind)) return null;
  return { pod: value.pod, kind: value.kind };
}

export function readMotion(value) {
  if (!value || !bounded(value.d, 0, 2000) || !bounded(value.x, -10, 10) ||
      !bounded(value.speed, 0, 66) || !bounded(value.steer, -1, 1) ||
      typeof value.boost !== 'boolean') return null;
  const { d, x, speed, steer, boost } = value;
  return { d, x, speed, steer, boost };
}

export function makeGroupRoom({ game = GAME, code = '', now = Date.now, schedule = setTimeout, unschedule = clearTimeout, ended = () => {} } = {}) {
  const capacity = groupCapacity(game);
  if (!capacity) throw new RangeError('Unknown group game');
  const gridSeats = Array.from({ length: capacity }, (_, i) => i);
  const players = new Map();
  const racing = game === GAME;
  let sequence = 0, round = 0, state = 'lobby', startAt = 0, grid = [], deadline;
  const result = new Map();
  const emit = (member, type, extra) => member.connection.send({ t: GROUP, type, ...extra });
  const all = (type, extra, except) => {
    for (const member of players.values()) if (member !== except) emit(member, type, extra);
  };
  const info = ({ id, seat, ready, loadout }) => ({ id, seat, ready, loadout });
  const roster = () => all('roster', { players: [...players.values()].map(info), state });
  const reject = (connection, reason) => connection.send({ t: GROUP, type: 'error', reason });

  function results(force = false) {
    if (state !== 'race' || (!force && result.size !== grid.length)) return;
    unschedule(deadline);
    state = 'results';
    for (const { id } of grid) if (!result.has(id)) result.set(id, null);
    all('results', { round, finishes: grid.map(({ id, seat }) => ({ id, seat, ms: result.get(id) })) });
  }

  function close() {
    if (state === 'closed') return;
    state = 'closed';
    unschedule(deadline);
    const old = [...players.values()];
    players.clear();
    ended();
    for (const member of old) {
      emit(member, 'closed');
      member.connection.close?.();
    }
  }

  return {
    attach(connection) {
      if (players.has(connection)) return false;
      if (state === 'closed') { reject(connection, 'missing'); return false; }
      if (players.size >= capacity) { reject(connection, 'full'); return false; }
      if (state === 'race') { reject(connection, 'in-progress'); return false; }
      const seats = new Set([...players.values()].map(p => p.seat));
      const seat = gridSeats.find(i => !seats.has(i));
      const player = { connection, seat, id: ++sequence, ready: false, loadout: null };
      players.set(connection, player);
      emit(player, 'welcome', { id: player.id, code, game, capacity });
      roster();
      return true;
    },
    receive(connection, msg) {
      const p = players.get(connection);
      if (!p || msg?.t !== GROUP) return;
      const at = now();
      if (!racing) {
        const data = msg.data;
        if (msg.type !== 'event' || !WORLD_ACTIONS[game].includes(data?.t)) return;
        if (p.seat !== 0 && HOST_ACTIONS[game]?.includes(data.t)) return;
        if (DUELS.includes(game) && !duelEventOk(game, data, p.seat)) return;
        if (game === 'moon-shot' && !moonEventOk(data)) return;
        // Only the host commits edits. A joining guest's snapshot and a hit to one
        // cabin player must not reach anyone else's game state.
        const needsTarget = (game === 'blocks' && ['ed', 'world', 'spot'].includes(data.t))
          || (game === 'cabin' && ['ouch', 'busy'].includes(data.t));
        if ((needsTarget && !Number.isSafeInteger(msg.to)) ||
            (game === 'blocks' && data.t === 'ed' && p.seat === 0)) return;
        if (['me', 'sketchbook/1', 'snap', 'input'].includes(data.t)) {
          if (at - (p.lastMotion ?? -Infinity) < 35) return;
          p.lastMotion = at;
        } else if (p.seat !== 0) {
          // Reliable non-motion events from guests have their own budget.
          if (at - (p.eventStart ?? -Infinity) >= 1000) { p.eventStart = at; p.events = 0; }
          if (++p.events > (game === 'blocks' ? 512 : 80)) return;
        }
        const packet = { id: p.id, data };
        if (Number.isSafeInteger(msg.to)) {
          const recipient = [...players.values()].find(other => other.id === msg.to);
          const hostOnlyRecipient = game === 'blocks' && data.t === 'ed' || game === 'cabin' && data.t === 'busy';
          if (recipient && (!hostOnlyRecipient || recipient.seat === 0)) emit(recipient, 'event', packet);
        } else all('event', packet, p);
        return;
      }
      if (msg.type === 'clock' && Number.isSafeInteger(msg.sample) && at - (p.lastClock ?? -Infinity) >= 200) {
        p.lastClock = at;
        emit(p, 'clock', { sample: msg.sample, at });
      } else if (msg.type === 'ready' && state === 'lobby') {
        const loadout = readLoadout(msg.loadout);
        if (!loadout || p.ready) return;
        p.loadout = loadout;
        p.ready = true;
        roster();
      } else if (msg.type === 'start' && state === 'lobby' && p.seat === 0 &&
                  players.size >= 2 && [...players.values()].every(p => p.ready)) {
        round++;
        state = 'race';
        startAt = at + COUNTDOWN_MS;
        grid = [...players.values()].map(info);
        result.clear();
        for (const player of players.values()) { player.lastAt = -Infinity; player.lastD = 0; }
        deadline = schedule(() => results(true), COUNTDOWN_MS + RACE_LIMIT_MS);
        all('start', { round, startAt, at, grid });
      } else if (msg.type === 'rematch' && state === 'results') {
        state = 'lobby';
        for (const player of players.values()) { player.ready = false; player.loadout = null; }
        roster();
      } else if (state === 'race' && msg.round === round && !result.has(p.id) && at >= startAt - 250) {
        if (msg.type === 'pose' && at - p.lastAt >= 35) {
          const pose = readMotion(msg.pose);
          if (!pose || pose.d < p.lastD) return;
          p.lastAt = at;
          p.lastD = pose.d;
          all('pose', { round, id: p.id, pose }, p);
        } else if (msg.type === 'finish' && Number.isSafeInteger(msg.ms) &&
                   bounded(msg.ms, 1000, RACE_LIMIT_MS) && msg.ms <= at - startAt + 500) {
          result.set(p.id, msg.ms);
          all('finish', { round, id: p.id, ms: msg.ms });
          results();
        }
      }
    },
    detach(connection) {
      const p = players.get(connection);
      if (!p) return;
      players.delete(connection);
      if (p.seat === 0) { close(); return; }
      if (state === 'race' && !result.has(p.id)) {
        result.set(p.id, null);
        all('finish', { round, id: p.id, ms: null });
        results();
      }
      roster();
    },
    close,
  };
}
