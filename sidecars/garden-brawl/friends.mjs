// Garden brawl with a friend on another device, online or on the same Wi-Fi. It shares the
// two-seat group relay and direct same-Wi-Fi pairing that Garden tag uses.
// The host runs the fight; the guest only sends its buttons and draws checked snapshots.
// Friend matches are Arcade: no questions or stars, and gifts open as soon as they are grabbed.
import { GROUP, roomCode } from '../../lib/group-room.mjs?v=tag-friends1';
import { relayGroup, localHost, localGuest } from '../../lib/group-transport.mjs?v=tag-friends1';
import { AIR_JUMPS, FEATHER_JUMPS, GUARD_MAX, LIVES, MOVES, POWERS, ROUNDS_TO_WIN, ROUND_SECONDS, STAT_KEYS, STAT_MAX } from './logic.mjs?v=3';

export { roomCode };
export const GAME = 'garden-brawl';
const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const round = n => Math.round(n * 100) / 100;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));
const place = n => round(clamp(n, -40, 40));
const flag = v => [0, 1].includes(v);
const MOVE_IDS = Object.keys(MOVES);
const POWER_IDS = Object.keys(POWERS);
const BUTTONS = ['jump', 'hit', 'special', 'dodge', 'guard'];
// The most a snapshot carries of each list; more would not fit the room's message size.
export const MAX_SHOTS = 6, MAX_GIFTS = 3, MAX_EVENTS = 10;

// Each buddy is one row of numbers, in this order, with these limits.
const FIELDS = [
  ['x', -40, 40], ['y', -40, 40], ['vx', -90, 90], ['vy', -90, 90], ['face', -1, 1], ['ground', 0, 1],
  ['airJumps', 0, Math.max(AIR_JUMPS, FEATHER_JUMPS)], ['damage', 0, 999], ['lives', 0, LIVES + 1],
  ['out', 0, 10], ['safe', 0, 10], ['stun', 0, 10], ['dodge', 0, 5], ['guard', 0, GUARD_MAX],
  ['guarding', 0, 1], ['broken', 0, 1], ['big', 0, 30], ['speed', 0, 30], ['bubble', 0, 30], ['star', 0, 30],
  ['feather', 0, 30], ['spicy', 0, 30], ['ice', 0, 30], ['whirl', 0, 30], ['frozen', 0, 10], ['kos', 0, 99],
  ['move', -1, MOVE_IDS.length - 1], ['moveTime', 0, 5],
];
const BOOLS = new Set(['ground', 'guarding', 'broken']);
const WHOLE = new Set(['face', 'airJumps', 'lives', 'kos', 'move']);

/** The things that happen that the guest also sees and hears, and the numbers each one carries. */
const EVENTS = {
  hit: ['who', 'target', 'move', 'dmg', 'strong', 'side', 'x', 'y', 'ice'],
  guard: ['who', 'target', 'x', 'y'],
  'guard-break': ['who', 'x', 'y'],
  jump: ['who', 'air'],
  swing: ['who', 'move'],
  dodge: ['who'],
  ledge: ['who', 'x', 'y'],
  pop: ['x', 'y', 'fade'],
  blocked: ['who', 'target', 'x', 'y'],
  ko: ['who', 'x', 'y'],
  respawn: ['who'],
  drop: ['power'],
  land: ['who', 'hard'],
  gift: ['who', 'power'],
  sudden: [],
};
const EVENT_IDS = Object.keys(EVENTS);
const PLAYER_KEYS = new Set(['who', 'target']);
const BOOL_KEYS = new Set(['strong', 'ice', 'air', 'fade', 'hard']);
function packValue(key, value) {
  if (key === 'move') return MOVE_IDS.indexOf(value);
  if (key === 'power') return POWER_IDS.indexOf(value);
  if (BOOL_KEYS.has(key)) return value ? 1 : 0;
  if (key === 'x' || key === 'y') return place(value);
  if (key === 'dmg') return Math.round(clamp(value, 0, 99));
  return value;
}
function readValue(key, n) {
  if (PLAYER_KEYS.has(key) || BOOL_KEYS.has(key)) return flag(n) ? (BOOL_KEYS.has(key) ? !!n : n) : undefined;
  if (key === 'move') return Number.isInteger(n) ? MOVE_IDS[n] : undefined;
  if (key === 'power') return Number.isInteger(n) ? POWER_IDS[n] : undefined;
  if (key === 'side') return n === 1 || n === -1 ? n : undefined;
  if (key === 'dmg') return Number.isInteger(n) && n >= 0 && n <= 99 ? n : undefined;
  return finite(n, -40, 40) ? n : undefined;
}

/** Only the events the guest needs, packed as [type, ...numbers]. A soft landing makes no sound. */
export function packEvents(events) {
  const rows = [];
  for (const e of events) {
    const keys = EVENTS[e.type];
    if (!keys || (e.type === 'land' && !e.hard) || (e.type === 'gift' && e.bot)) continue;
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
      e[keys[i]] = value;
    }
    out.push(e);
  }
  return out;
}

export function readBrawlInput(value) {
  if (!value || value.t !== 'input' || !finite(value.x, -1, 1) || !finite(value.y, -1, 1) ||
      BUTTONS.some(b => typeof value[b] !== 'boolean')) return null;
  const { x, y, jump, hit, special, dodge, guard } = value;
  return { x, y, jump, hit, special, dodge, guard };
}

export function readBrawlStart(value) {
  if (value?.t !== 'start' || !Number.isInteger(value.mode) ||
      value.mode < 1 || value.mode > 3 || !Number.isSafeInteger(value.seed) ||
      value.seed < 0 || value.seed > 0xffffffff) return null;
  return { mode: value.mode, seed: value.seed };
}

const MAX_ROUND = ROUNDS_TO_WIN * 2 + 3;
/** A round ended (winner 0 or 1, in the host's seats). */
export function readBrawlRound(value) {
  if (value?.t !== 'round' || !flag(value.winner) || !Number.isInteger(value.round) ||
      value.round < 1 || value.round > MAX_ROUND) return null;
  return { winner: value.winner, round: value.round };
}
/** The host is counting in the next round. */
export function readBrawlNext(value) {
  if (value?.t !== 'next' || !Number.isInteger(value.round) || value.round < 1 || value.round > MAX_ROUND) return null;
  return { round: value.round };
}
/** Both buddies' stat card numbers (logic.mjs brawlStats) as two short rows of whole numbers.
 * The rounds won travel in the message's own wins. */
export function packBrawlStats(stats) {
  return stats.map(s => STAT_KEYS.map(k => Math.round(clamp(s[k], 0, STAT_MAX[k]))));
}
function readStatRow(row) {
  if (!Array.isArray(row) || row.length !== STAT_KEYS.length ||
      !row.every((n, i) => Number.isInteger(n) && n >= 0 && n <= STAT_MAX[STAT_KEYS[i]])) return null;
  return Object.fromEntries(STAT_KEYS.map((k, i) => [k, row[i]]));
}
/** The match is over: who won, the rounds each won, how many times each bopped the other off,
 * and the stat card's numbers (null from a host that sends none), all in the host's seats. */
export function readBrawlOver(value) {
  const pair = (list, top) => Array.isArray(list) && list.length === 2 && list.every(n => Number.isInteger(n) && n >= 0 && n <= top);
  if (value?.t !== 'over' || !flag(value.winner) || !pair(value.wins, ROUNDS_TO_WIN) || !pair(value.kos, 99)) return null;
  let stats = null;
  if (value.stats !== undefined) {
    if (!Array.isArray(value.stats) || value.stats.length !== 2) return null;
    stats = value.stats.map(readStatRow);
    if (stats.some(s => !s)) return null;
    stats = stats.map((s, i) => ({ wins: value.wins[i], ...s }));
  }
  return { winner: value.winner, wins: value.wins, kos: value.kos, stats };
}
/** The final message seen from the guest's side, where the guest is buddy 0. */
export function mirrorOver(over) {
  const swap = list => [list[1], list[0]];
  return { winner: 1 - over.winner, wins: swap(over.wins), kos: swap(over.kos), stats: over.stats ? swap(over.stats) : null };
}

export function packBrawlSnapshot(run, events = []) {
  return {
    t: 'snap', mode: run.mode, round: Math.min(run.round, MAX_ROUND), time: round(clamp(run.time, 0, 3600)),
    clock: round(clamp(run.clock, 0, ROUND_SECONDS)),
    wins: run.wins.slice(),
    p: run.players.map(p => FIELDS.map(([k, min, max]) => {
      if (k === 'move') return p.attack ? MOVE_IDS.indexOf(p.attack.id) : -1;
      if (k === 'moveTime') return p.attack ? round(clamp(p.attack.t, 0, 5)) : 0;
      if (BOOLS.has(k)) return p[k] ? 1 : 0;
      if (k === 'face') return p.face < 0 ? -1 : 1;
      if (WHOLE.has(k)) return Math.round(clamp(p[k], min, max));
      // Rounding can't push a value past its limit.
      return clamp(round(clamp(p[k], min, max)), min, max);
    })),
    s: run.shots.slice(-MAX_SHOTS).map(s => [place(s.x), place(s.y), place(s.vx), place(s.vy || 0), s.hot ? 1 : 0]),
    g: run.gifts.filter(g => g.life > 0).slice(-MAX_GIFTS)
      .map(g => [place(g.x), place(g.y), g.landed ? 1 : 0, round(clamp(g.life, 0, 60)), POWER_IDS.indexOf(g.power)]),
    e: packEvents(events),
  };
}

export function readBrawlSnapshot(value) {
  if (value?.t !== 'snap' || !Number.isInteger(value.mode) || value.mode < 1 || value.mode > 3 ||
      !Number.isInteger(value.round) || value.round < 1 || value.round > MAX_ROUND ||
      !finite(value.time, 0, 3600) || !finite(value.clock, 0, ROUND_SECONDS + .1) ||
      !Array.isArray(value.wins) || value.wins.length !== 2 ||
      !value.wins.every(n => Number.isInteger(n) && n >= 0 && n <= ROUNDS_TO_WIN) ||
      !Array.isArray(value.p) || value.p.length !== 2 ||
      !Array.isArray(value.s) || value.s.length > MAX_SHOTS ||
      !Array.isArray(value.g) || value.g.length > MAX_GIFTS) return null;
  const players = [];
  for (const row of value.p) {
    if (!Array.isArray(row) || row.length !== FIELDS.length) return null;
    const p = {};
    for (let i = 0; i < FIELDS.length; i++) {
      const [k, min, max] = FIELDS[i], n = row[i];
      if (!finite(n, min, max) || (WHOLE.has(k) && !Number.isInteger(n)) || (BOOLS.has(k) && !flag(n))) return null;
      if (k === 'face' && n === 0) return null;
      p[k] = BOOLS.has(k) ? !!n : n;
    }
    p.attack = p.move >= 0 ? { id: MOVE_IDS[p.move], t: p.moveTime } : null;
    delete p.move;
    delete p.moveTime;
    players.push(p);
  }
  const shots = [];
  for (const row of value.s) {
    if (!Array.isArray(row) || row.length !== 5 || !finite(row[0], -40, 40) || !finite(row[1], -40, 40) ||
        !finite(row[2], -40, 40) || !finite(row[3], -40, 40) || !flag(row[4])) return null;
    shots.push({ x: row[0], y: row[1], vx: row[2], vy: row[3], hot: !!row[4] });
  }
  const gifts = [];
  for (const row of value.g) {
    if (!Array.isArray(row) || row.length !== 5 || !finite(row[0], -40, 40) || !finite(row[1], -40, 40) ||
        !flag(row[2]) || !finite(row[3], 0, 60) || !Number.isInteger(row[4]) || !POWER_IDS[row[4]]) return null;
    gifts.push({ x: row[0], y: row[1], landed: !!row[2], life: row[3], power: POWER_IDS[row[4]] });
  }
  const events = readEvents(value.e ?? []);
  if (!events) return null;
  return { mode: value.mode, round: value.round, time: value.time, clock: value.clock,
    wins: value.wins.slice(), players, shots, gifts, events };
}

/** The host's seats turned round, so the guest is always buddy 0 on its own screen. */
export function mirrorEvent(e) {
  const out = { ...e };
  if ('who' in out) out.who = 1 - out.who;
  if ('target' in out) out.target = 1 - out.target;
  return out;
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
export function makeBrawlFriends({ kind, update, event, roster, lost }) {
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
