// Boost ball with a friend on another device, online or on the same Wi-Fi. It shares the
// two-seat group relay and direct same-Wi-Fi pairing that Garden tag and Garden brawl use.
// The host runs the match; the guest only sends its pedals and buttons and draws checked snapshots.
// Friend matches are Arcade: no questions, stars, or super kicks.
import { GROUP, roomCode } from '../../lib/group-room.mjs?v=ball-friends1';
import { relayGroup, localHost, localGuest } from '../../lib/group-transport.mjs?v=ball-friends1';
import { CAR, DEMO, DRAW, MATCH_SECONDS, OVERTIME_CAP, VEHICLES } from './logic.mjs?v=3';

export { roomCode };
export const GAME = 'car-ball';
// Both devices must run the same Boost ball: version 2 added the crash boom to each car's row.
// An older game sends no version, and its friend says so instead of starting a match that would freeze.
export const FRIEND_VERSION = 2;
const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const round = n => Math.round(n * 100) / 100;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));
const flag = v => v === 0 || v === 1;
const BUTTONS = ['boost', 'jump', 'flip'];
const CAR_IDS = VEHICLES.map(v => v.id);
const STATES = ['kickoff', 'play', 'goal', 'over'];
// The most events one snapshot carries; the rest of a busy moment is only sound and sparkle.
export const MAX_EVENTS = 10;
const SPOT = 60, SPEED = 80;

// Each car is one row of numbers, in this order, with these limits.
const CAR_FIELDS = [
  ['x', -SPOT, SPOT], ['y', -2, 20], ['z', -SPOT, SPOT], ['yaw', -4, 4],
  ['vx', -SPEED, SPEED], ['vy', -SPEED, SPEED], ['vz', -SPEED, SPEED],
  ['ground', 0, 1], ['boosting', 0, 1], ['flip', 0, CAR.flipTime], ['flipF', -1, 1], ['flipR', -1, 1],
  ['tumble', 0, 5], ['tumbleTime', 0, 5], ['demo', 0, DEMO.respawn],
];
const BALL_FIELDS = [['x', -SPOT, SPOT], ['y', -2, 20], ['z', -SPOT, SPOT], ['vx', -SPEED, SPEED], ['vy', -SPEED, SPEED], ['vz', -SPEED, SPEED]];
const BOOLS = new Set(['ground', 'boosting']);

/** The things that happen that the guest also sees and hears, and the numbers each one carries. */
const EVENTS = {
  jump: ['who'],
  flip: ['who', 'x', 'y', 'z'],
  land: ['who', 'hard'],
  hit: ['who', 'strength', 'flip', 'x', 'y', 'z'],
  bounce: ['strength'],
  bump: ['strength'],
  goal: ['team', 'own'],
  overtime: [],
  end: ['winner'],
  demo: ['who', 'by', 'x', 'y', 'z'],
  respawn: ['who'],
};
const EVENT_IDS = Object.keys(EVENTS);
const EVENT_BOOLS = new Set(['flip', 'own', 'hard']);
function packValue(key, value) {
  if (EVENT_BOOLS.has(key)) return value ? 1 : 0;
  if (key === 'strength') return round(clamp(value, 0, 1));
  if (key === 'x' || key === 'y' || key === 'z') return round(clamp(value, -SPOT, SPOT));
  return value;
}
function readValue(key, n) {
  if (key === 'who' || key === 'by' || key === 'team') return flag(n) ? n : undefined;
  if (key === 'winner') return n === 0 || n === 1 || n === DRAW ? n : undefined;
  if (EVENT_BOOLS.has(key)) return flag(n) ? !!n : undefined;
  if (key === 'strength') return finite(n, 0, 1) ? n : undefined;
  return finite(n, -SPOT, SPOT) ? n : undefined;
}

/** Only the events the guest needs, packed as [type, ...numbers]. */
export function packEvents(events) {
  const rows = [];
  for (const e of events) {
    const keys = EVENTS[e.type];
    if (!keys) continue;
    rows.push([EVENT_IDS.indexOf(e.type), ...keys.map(k => packValue(k, e[k]))]);
  }
  // A goal or the final whistle must never be the one left out.
  const key = rows.filter(r => ['goal', 'end', 'overtime', 'demo', 'respawn'].includes(EVENT_IDS[r[0]]));
  const rest = rows.filter(r => !key.includes(r));
  return [...rest.slice(-(MAX_EVENTS - key.length)), ...key].slice(-MAX_EVENTS);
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

/** The guest's pedals and buttons. */
export function readBallInput(value) {
  if (!value || value.t !== 'input' || !finite(value.throttle, -1, 1) || !finite(value.steer, -1, 1) ||
      BUTTONS.some(b => typeof value[b] !== 'boolean')) return null;
  const { throttle, steer, boost, jump, flip } = value;
  return { throttle, steer, boost, jump, flip };
}

/** A garage car's id, or '' when it is not one. */
export const carId = value => typeof value === 'string' && CAR_IDS.includes(value) ? value : '';

/** The host starts: a seed, and the two cars (the host's first). */
export function readBallStart(value) {
  if (value?.t !== 'start' || !Number.isInteger(value.mode) || value.mode < 1 || value.mode > 3 ||
      !Number.isSafeInteger(value.seed) || value.seed < 0 || value.seed > 0xffffffff ||
      !Array.isArray(value.cars) || value.cars.length !== 2 || !value.cars.every(carId)) return null;
  return { mode: value.mode, seed: value.seed, cars: value.cars.slice() };
}

/** The match is over: who won (2 is a draw) and the score, in the host's seats. */
export function readBallOver(value) {
  const goals = n => Number.isInteger(n) && n >= 0 && n <= 99;
  if (value?.t !== 'over' || ![0, 1, DRAW].includes(value.winner) ||
      !Array.isArray(value.score) || value.score.length !== 2 || !value.score.every(goals)) return null;
  return { winner: value.winner, score: value.score.slice() };
}

const packRow = (thing, fields) => fields.map(([k, min, max]) => {
  if (BOOLS.has(k)) return thing[k] ? 1 : 0;
  if (k === 'yaw') return round(Math.atan2(Math.sin(thing.yaw), Math.cos(thing.yaw)));
  // Rounding can't push a value past its limit.
  return clamp(round(clamp(thing[k], min, max)), min, max);
});
function readRow(row, fields) {
  if (!Array.isArray(row) || row.length !== fields.length) return null;
  const out = {};
  for (let i = 0; i < fields.length; i++) {
    const [k, min, max] = fields[i], n = row[i];
    if (!finite(n, min, max) || (BOOLS.has(k) && !flag(n))) return null;
    out[k] = BOOLS.has(k) ? !!n : n;
  }
  return out;
}

export function packBallSnapshot(match, events = []) {
  return {
    t: 'snap',
    time: round(clamp(match.time, 0, 3600)),
    clock: round(clamp(match.clock, 0, MATCH_SECONDS)),
    ot: round(clamp(match.overtime, 0, OVERTIME_CAP + 1)),
    score: match.score.map(n => Math.min(99, n)),
    state: Math.max(0, STATES.indexOf(match.state)),
    b: packRow(match.ball, BALL_FIELDS),
    c: match.cars.map(car => packRow(car, CAR_FIELDS)),
    e: packEvents(events),
  };
}

export function readBallSnapshot(value) {
  if (value?.t !== 'snap' || !finite(value.time, 0, 3600) || !finite(value.clock, 0, MATCH_SECONDS) ||
      !finite(value.ot, 0, OVERTIME_CAP + 1) || !Array.isArray(value.score) || value.score.length !== 2 ||
      !value.score.every(n => Number.isInteger(n) && n >= 0 && n <= 99) ||
      !Number.isInteger(value.state) || !STATES[value.state] ||
      !Array.isArray(value.c) || value.c.length !== 2) return null;
  const ball = readRow(value.b, BALL_FIELDS);
  const cars = value.c.map(row => readRow(row, CAR_FIELDS));
  const events = readEvents(value.e ?? []);
  if (!ball || cars.some(c => !c) || !events) return null;
  return { time: value.time, clock: value.clock, overtime: value.ot, score: value.score.slice(),
    state: STATES[value.state], ball, cars, events };
}

/**
 * The host's match turned round, so the guest is always car 0, driving at the far (+z) goal,
 * on its own screen: the cars swap, and the field turns half a circle.
 */
export function mirrorSnapshot(state) {
  const turn = o => ({ ...o, x: -o.x, z: -o.z, vx: -o.vx, vz: -o.vz });
  const yaw = a => Math.atan2(Math.sin(a + Math.PI), Math.cos(a + Math.PI));
  return {
    ...state,
    score: [state.score[1], state.score[0]],
    ball: turn(state.ball),
    cars: [state.cars[1], state.cars[0]].map(c => ({ ...turn(c), yaw: yaw(c.yaw) })),
    events: state.events.map(mirrorEvent),
  };
}
export function mirrorEvent(e) {
  const out = { ...e };
  if ('who' in out) out.who = 1 - out.who;
  if ('by' in out) out.by = 1 - out.by;
  if ('team' in out) out.team = 1 - out.team;
  if ('winner' in out && out.winner !== DRAW) out.winner = 1 - out.winner;
  if ('x' in out) out.x = -out.x;
  if ('z' in out) out.z = -out.z;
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
export function makeBallFriends({ hello, update, event, roster, lost }) {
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
      send('hi', hello());
    } else if (msg.type === 'roster') {
      const players = msg.players || [];
      const me = players.find(p => p.id === state.id);
      publish({ players, host: me?.seat === 0 });
      if (players.length === 2) send('hi', hello());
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
