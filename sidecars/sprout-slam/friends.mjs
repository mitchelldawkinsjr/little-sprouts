// Sprout slam with a friend on another device, online or on the same Wi-Fi. It shares the
// two-seat group relay and direct same-Wi-Fi pairing that Garden tag and Garden brawl use.
// The host runs the game; the guest only sends its buttons and draws checked snapshots.
// Friend games are Arcade: no questions or stars, and a golden seed fills the super bar at once.
import { GROUP, roomCode } from '../../lib/group-room.mjs?v=tag-friends1';
import { relayGroup, localHost, localGuest } from '../../lib/group-transport.mjs?v=tag-friends1';
import { BLOOM_TIME, COURT, DUNK_STYLES, MATCH_SECONDS, STAT_KEYS, STAT_MAX } from './logic.mjs?v=3';

export { roomCode };
export const GAME = 'sprout-slam';
const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const round = n => Math.round(n * 100) / 100;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));
const WIDE = COURT + 2;
const place = n => round(clamp(n, -WIDE, WIDE));
const flag = v => [0, 1].includes(v);
const seat = v => v === 0 || v === 1;
const QUALITIES = ['perfect', 'good', 'off'];
const KINDS = ['shot', 'dunk', 'super'];
const DUNK_KINDS = ['dunk', 'super'];
export const MAX_SEEDS = 2, MAX_EVENTS = 10, MAX_SCORE = 999;

// Each buddy is one row of numbers, in this order, with these limits.
const FIELDS = [
  ['x', -WIDE, WIDE], ['y', -1, 20], ['vx', -40, 40], ['vy', -60, 60], ['face', -1, 1], ['ground', 0, 1],
  ['turbo', 0, 1], ['super', 0, 1], ['bloom', 0, BLOOM_TIME], ['streak', 0, 99], ['stun', 0, 5], ['safe', 0, 5],
  ['swipe', 0, 5], ['turboOn', 0, 1], ['hang', 0, 5],
  ['shotT', 0, 5], ['shotApex', -1, 5], ['dunkT', 0, 5], ['dunkLength', 0, 5], ['dunkStyle', -1, DUNK_STYLES.length - 1], ['dunkKind', 0, 1],
  ['baskets', 0, MAX_SCORE], ['threes', 0, MAX_SCORE], ['dunks', 0, MAX_SCORE], ['steals', 0, MAX_SCORE], ['blocks', 0, MAX_SCORE],
];
const BOOLS = new Set(['ground', 'turboOn']);
const WHOLE = new Set(['face', 'streak', 'dunkStyle', 'dunkKind', 'baskets', 'threes', 'dunks', 'steals', 'blocks']);

function packPlayer(p) {
  const value = {
    ...p,
    shotT: p.shot ? p.shot.t : 0, shotApex: p.shot ? p.shot.apex : -1,
    dunkT: p.dunk ? p.dunk.t : 0, dunkLength: p.dunk ? p.dunk.T : 0,
    dunkStyle: p.dunk ? DUNK_STYLES.indexOf(p.dunk.style) : -1, dunkKind: p.dunk ? Math.max(0, DUNK_KINDS.indexOf(p.dunk.kind)) : 0,
  };
  return FIELDS.map(([k, min, max]) => {
    if (BOOLS.has(k)) return value[k] ? 1 : 0;
    if (k === 'face') return value.face < 0 ? -1 : 1;
    if (WHOLE.has(k)) return Math.round(clamp(value[k], min, max));
    // Rounding can't push a value past its limit.
    return clamp(round(clamp(value[k], min, max)), min, max);
  });
}
function readPlayer(row) {
  if (!Array.isArray(row) || row.length !== FIELDS.length) return null;
  const p = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const [k, min, max] = FIELDS[i], n = row[i];
    if (!finite(n, min, max) || (WHOLE.has(k) && !Number.isInteger(n)) || (BOOLS.has(k) && !flag(n))) return null;
    if (k === 'face' && n === 0) return null;
    p[k] = BOOLS.has(k) ? !!n : n;
  }
  // What the drawing needs of a shot (the meter) and a dunk (its spin and style).
  p.shot = p.shotApex >= 0 ? { t: p.shotT, apex: p.shotApex } : null;
  p.dunk = p.dunkStyle >= 0 ? { t: p.dunkT, T: Math.max(.01, p.dunkLength), style: DUNK_STYLES[p.dunkStyle], kind: DUNK_KINDS[p.dunkKind] } : null;
  for (const k of ['shotT', 'shotApex', 'dunkT', 'dunkLength', 'dunkStyle', 'dunkKind']) delete p[k];
  return p;
}

/** The things that happen that the guest also sees and hears, and the numbers each one carries. */
const EVENTS = {
  shoot: ['who', 'quality', 'three'],
  dunk: ['who', 'style', 'kind'],
  score: ['who', 'points', 'kind', 'style', 'quality', 'three'],
  miss: ['who'],
  block: ['who', 'victim', 'dunk'],
  steal: ['who', 'from', 'whoosh'],
  swipe: ['who', 'whoosh'],
  grab: ['who'],
  bounce: ['hard'],
  dash: ['who'],
  jump: ['who', 'high'],
  rise: ['who'],
  bloom: ['who'],
  wilt: ['who'],
  drop: ['x'],
  gift: ['who'],
  sudden: [],
  final: [],
};
const EVENT_IDS = Object.keys(EVENTS);
const PLAYER_KEYS = new Set(['who', 'victim', 'from']);
const BOOL_KEYS = new Set(['three', 'dunk', 'whoosh', 'hard', 'high']);
// A score from a shot has no dunk style, and a dunk has no shot quality: -1 stands for none.
const OPTIONAL = new Set(['style', 'quality']);
function packValue(key, value) {
  if (key === 'quality') return QUALITIES.indexOf(value);
  if (key === 'style') return DUNK_STYLES.indexOf(value);
  if (key === 'kind') return KINDS.indexOf(value);
  if (BOOL_KEYS.has(key)) return value ? 1 : 0;
  if (key === 'x') return place(value);
  return value;
}
function readValue(key, n) {
  if (PLAYER_KEYS.has(key)) return seat(n) ? n : undefined;
  if (BOOL_KEYS.has(key)) return flag(n) ? !!n : undefined;
  if (key === 'quality') return Number.isInteger(n) && n >= -1 && n < QUALITIES.length ? QUALITIES[n] ?? null : undefined;
  if (key === 'style') return Number.isInteger(n) && n >= -1 && n < DUNK_STYLES.length ? DUNK_STYLES[n] ?? null : undefined;
  if (key === 'kind') return Number.isInteger(n) && n >= 0 && n < KINDS.length ? KINDS[n] : undefined;
  if (key === 'points') return n === 2 || n === 3 ? n : undefined;
  return finite(n, -WIDE, WIDE) ? n : undefined;
}

/** Only the events the guest needs, packed as [type, ...numbers]. A soft bounce makes no sound. */
export const sendable = e => !!EVENTS[e.type] && (e.type !== 'bounce' || !!e.hard);
export function packEvents(events) {
  const rows = [];
  for (const e of events) {
    const keys = EVENTS[e.type];
    if (!sendable(e)) continue;
    rows.push([EVENT_IDS.indexOf(e.type), ...keys.map(k => packValue(k, e[k]))]);
  }
  return rows.slice(-MAX_EVENTS);
}
export function readEvents(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_EVENTS) return null;
  const out = [];
  for (const row of rows) {
    if (!Array.isArray(row) || !Number.isInteger(row[0]) || !EVENT_IDS[row[0]]) return null;
    const type = EVENT_IDS[row[0]], keys = EVENTS[type];
    if (row.length !== keys.length + 1) return null;
    const e = { type };
    for (let i = 0; i < keys.length; i++) {
      const value = readValue(keys[i], row[i + 1]);
      if (value === undefined) return null;
      if (value === null && OPTIONAL.has(keys[i])) continue;
      e[keys[i]] = value;
    }
    out.push(e);
  }
  return out;
}

/** The guest's controls. Held buttons are true or false. A press (jump, tap, super) is a count
 * that goes up by one each time it is pressed, so a message the room drops loses no press:
 * the next message carries the same count, and the host sees the change. */
export const PRESSES = ['jump', 'tap', 'super'], MAX_PRESS = 255;
const count = n => Number.isInteger(n) && n >= 0 && n <= MAX_PRESS;
export function readSlamInput(value) {
  if (!value || value.t !== 'input' || !finite(value.x, -1, 1) ||
      typeof value.shoot !== 'boolean' || typeof value.turbo !== 'boolean' || PRESSES.some(b => !count(value[b]))) return null;
  const { x, jump, shoot, tap, turbo } = value;
  return { x, jump, shoot, tap, turbo, super: value.super };
}

export function readSlamStart(value) {
  if (value?.t !== 'start' || !Number.isInteger(value.mode) ||
      value.mode < 1 || value.mode > 3 || !Number.isSafeInteger(value.seed) ||
      value.seed < 0 || value.seed > 0xffffffff) return null;
  return { mode: value.mode, seed: value.seed };
}

const scorePair = list => Array.isArray(list) && list.length === 2 && list.every(n => Number.isInteger(n) && n >= 0 && n <= MAX_SCORE);
/** Both buddies' stat card numbers (logic.mjs slamStats) as two short rows of whole numbers. */
export function packSlamStats(stats) {
  return stats.map(s => STAT_KEYS.map(k => Math.round(clamp(s[k], 0, STAT_MAX))));
}
function readStatRow(row) {
  if (!Array.isArray(row) || row.length !== STAT_KEYS.length || !row.every(n => Number.isInteger(n) && n >= 0 && n <= STAT_MAX)) return null;
  const s = Object.fromEntries(STAT_KEYS.map((k, i) => [k, row[i]]));
  return s.made <= s.tries ? s : null;
}
/** The game is over: who won (in the host's seats), the final score, and the stat card's
 * numbers in the host's seats. A host without stats sends none, and stats is null. */
export function readSlamOver(value) {
  if (value?.t !== 'over' || !seat(value.winner) || !scorePair(value.score)) return null;
  let stats = null;
  if (value.stats !== undefined) {
    if (!Array.isArray(value.stats) || value.stats.length !== 2) return null;
    stats = value.stats.map(readStatRow);
    if (stats.some(s => !s)) return null;
  }
  return { winner: value.winner, score: value.score.slice(), stats };
}
/** The final message seen from the guest's side, where the guest is buddy 0. */
export function mirrorOver(over) {
  return { winner: 1 - over.winner, score: [over.score[1], over.score[0]], stats: over.stats ? [over.stats[1], over.stats[0]] : null };
}

/** `events` are the host's recent events and `first` is the number of the first one. The host
 * sends each event in a few snapshots in a row, so one the room drops is not lost; the guest
 * plays each number once. */
export const MAX_SEQ = 0x7fffffff;
export function packSlamSnapshot(run, events = [], first = 0) {
  const b = run.ball;
  return {
    t: 'snap', mode: run.mode, time: round(clamp(run.time, 0, 3600)),
    clock: round(clamp(run.clock, 0, MATCH_SECONDS)), sudden: run.sudden ? 1 : 0,
    score: run.score.map(n => Math.round(clamp(n, 0, MAX_SCORE))),
    p: run.players.map(packPlayer),
    b: [place(b.x), round(clamp(b.y, -1, 20)), round(clamp(b.vx, -40, 40)), round(clamp(b.vy, -40, 40)),
      seat(b.owner) ? b.owner : -1, seat(b.flight?.who) ? b.flight.who : -1],
    s: run.seeds.slice(-MAX_SEEDS).map(s => [place(s.x), round(clamp(s.y, -1, 20)), round(clamp(s.life, 0, 60)), Math.round(clamp(s.id, 0, 9999))]),
    e: packEvents(events), q: first,
  };
}

export function readSlamSnapshot(value) {
  if (value?.t !== 'snap' || !Number.isInteger(value.mode) || value.mode < 1 || value.mode > 3 ||
      !finite(value.time, 0, 3600) || !finite(value.clock, 0, MATCH_SECONDS) || !flag(value.sudden) ||
      !scorePair(value.score) || !Array.isArray(value.p) || value.p.length !== 2 ||
      !Array.isArray(value.b) || value.b.length !== 6 ||
      !Array.isArray(value.s) || value.s.length > MAX_SEEDS) return null;
  const players = value.p.map(readPlayer);
  if (players.some(p => !p)) return null;
  const [x, y, vx, vy, owner, flight] = value.b;
  if (!finite(x, -WIDE, WIDE) || !finite(y, -1, 20) || !finite(vx, -40, 40) || !finite(vy, -40, 40) ||
      ![-1, 0, 1].includes(owner) || ![-1, 0, 1].includes(flight)) return null;
  const ball = { x, y, vx, vy, owner, flight: flight >= 0 ? { who: flight } : null };
  const seeds = [];
  for (const row of value.s) {
    if (!Array.isArray(row) || row.length !== 4 || !finite(row[0], -WIDE, WIDE) || !finite(row[1], -1, 20) ||
        !finite(row[2], 0, 60) || !Number.isInteger(row[3]) || !finite(row[3], 0, 9999)) return null;
    seeds.push({ x: row[0], y: row[1], life: row[2], id: row[3] });
  }
  const events = readEvents(value.e ?? []);
  const first = value.q ?? 0;
  if (!events || !Number.isInteger(first) || first < 0 || first > MAX_SEQ) return null;
  return { mode: value.mode, time: value.time, clock: value.clock, sudden: !!value.sudden,
    score: value.score.slice(), players, ball, seeds, events, first };
}

/** The host's court turned round, so the guest is always buddy 0, shooting at the right hoop,
 * on its own screen: seats swap and the court is seen from the other side. */
export function mirrorEvent(e) {
  const out = { ...e };
  for (const key of PLAYER_KEYS) if (key in out) out[key] = 1 - out[key];
  if ('x' in out) out.x = -out.x;
  return out;
}
export function mirrorSnapshot(state) {
  const flip = p => ({ ...p, x: -p.x, vx: -p.vx, face: -p.face });
  const b = state.ball;
  return {
    ...state,
    score: [state.score[1], state.score[0]],
    players: [flip(state.players[1]), flip(state.players[0])],
    ball: { ...b, x: -b.x, vx: -b.vx, owner: b.owner >= 0 ? 1 - b.owner : -1, flight: b.flight ? { who: 1 - b.flight.who } : null },
    seeds: state.seeds.map(s => ({ ...s, x: -s.x })),
    events: state.events.map(mirrorEvent),
  };
}

const errors = {
  closed: 'Your friend left the room.',
  full: 'That room already has two players.',
  missing: 'That invite is no longer active.',
  unavailable: 'The room server is unavailable. Try Same Wi-Fi.',
  pairing: 'The pairing ended. Try again.',
  'game-mismatch': 'That invite is for a different game.',
};

/** The room connection: online through the relay, or hosted on this device for the same Wi-Fi. */
export function makeSlamFriends({ kind, update, event, roster, lost }) {
  let transport, epoch = 0, state = {};
  const publish = values => { state = { ...state, ...values }; update(state); };
  const send = (t, fields = {}) => transport?.send({ t: GROUP, type: 'event', data: { t, ...fields } });
  function leave(status = '') {
    epoch++;
    const old = transport;
    transport = undefined;
    old?.close();
    state = {};
    publish({ status });
  }
  function incoming(msg) {
    if (msg.type === 'welcome') {
      publish({ id: msg.id, code: msg.code, connected: true, status: '' });
      send('hi', { kind: kind() });
    } else if (msg.type === 'roster') {
      const players = msg.players || [];
      const me = players.find(p => p.id === state.id);
      publish({ players, host: me?.seat === 0 });
      if (players.length === 2) send('hi', { kind: kind() });
      roster(players);
    } else if (msg.type === 'event') {
      event(msg.data, msg.id);
    }
  }
  function open(mode, code = '') {
    leave();
    const lease = epoch;
    const live = () => epoch === lease;
    publish({ active: true, mode, status: 'Opening a room…', players: [] });
    const ended = reason => {
      if (!live()) return;
      const connected = state.connected;
      leave(errors[reason] || errors.unavailable);
      if (connected) lost();
    };
    const message = msg => {
      if (!live()) return;
      if (msg.type === 'error' || msg.type === 'closed') ended(msg.reason || 'closed');
      else incoming(msg);
    };
    function pair(facade, role) {
      const pending = { closed: false, close() { pending.closed = true; pending.link?.close(); },
        send(payload) { pending.link?.send(payload); } };
      import('../../lib/friend-link.mjs?v=group2').then(m => {
        if (!pending.closed) pending.link = m.pairLocal(facade, role);
      }).catch(() => { if (!pending.closed) facade.dispatchEvent(new Event('close')); });
      return pending;
    }
    try {
      if (mode === 'wifi-host') {
        transport = localHost({ game: GAME, message, pair,
          pairing: (pairing, status) => { if (live()) publish({ pairing, status: status || '' }); } });
        transport.add();
      } else if (mode === 'wifi-guest') {
        transport = localGuest({ game: GAME, message, ended, pair });
      } else {
        const url = new URL('/link', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        transport = relayGroup({ game: GAME, url, code, message, ended });
      }
    } catch { ended('unavailable'); }
  }
  return {
    host: () => open('relay'),
    join: code => { if (roomCode(code)) open('relay', code); },
    hostWifi: () => open('wifi-host'),
    guestWifi: () => open('wifi-guest'),
    add: () => transport?.add?.(),
    send,
    leave,
  };
}
