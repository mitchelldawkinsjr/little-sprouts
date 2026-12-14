// Sprout Bowl with a friend on another device, online or on the same Wi-Fi. It shares the two-seat
// group relay and direct same-Wi-Fi pairing that Boost ball and Sprout slam use.
// The host's device runs every play (all the random draws and the computer players) and sends
// snapshots; the guest plays the Beetles. It sends its picks, its steering and its throws.
// Friend games are Arcade: no questions or stars, and no golden ball.
// No DOM here: every message is packed and checked in this file, so the tests can run it.
import { GROUP, roomCode } from '../../lib/group-room.mjs?v=bowl-friends1';
import { relayGroup, localHost, localGuest } from '../../lib/group-transport.mjs?v=bowl-friends1';

export { roomCode };
export const GAME = 'sprout-bowl';
// Both devices must run the same Sprout Bowl. A different one says so instead of starting a game that would freeze.
export const FRIEND_VERSION = 1;
export const FW = 53.3;
export const MAX_EVENTS = 10, MAX_SCORE = 999, MAX_PICK = 9999, MAX_PRESS = 255, MAX_STAT = 999;
export const MODES = ['start', 'pick', 'quiz', 'set', 'live', 'air', 'run', 'dead', 'over'];
export const PLAY_COUNT = 8, DEF_COUNT = 3;
// What a pick is: a play (by its number), a defense, a field goal or a punt.
export const PICKS = ['play', 'defense', 'kick', 'punt'];
// Who made a play: nobody steered (the computer), the host's gold sprout, or the guest's beetle.
export const WHO = { none: 0, sprout: 1, beetle: 2 };
export const KINDS = ['sack', 'tackle', 'td', 'inc', 'int'];
// How a play ended, beyond the kind: what the banner adds and what happens to the ball next.
export const RESULTS = ['none', 'first', 'downs', 'safety', 'td', 'pick6', 'return'];

const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));
const tenth = (n, min, max) => Math.round(clamp(n, min, max) * 10);
const flag = v => v === 0 || v === 1;
const teamOf = n => (n === 0 ? 's' : 'b');
const teamNo = t => (t === 's' ? 0 : 1);

// A spot on the field in tenths of a yard: across (0 to the field's width, a little room either side)
// and along (the end zones and a little room past them).
const X_MIN = -5, X_MAX = 60, Y_MIN = -20, Y_MAX = 120;
// A player's flags: moving, stunned (just missed a tackle), spinning, juking, which way the juke goes,
// and which way a stunned tackler leans.
const F_MOVE = 1, F_STUN = 2, F_SPIN = 4, F_JUKE = 8, F_RIGHT = 16, F_LEAN = 32, F_MAX = 63;

/** One player as [x, y, flags], in tenths of a yard. */
export function packPlayer(p, t = 0, running = false) {
  if (!p) return 0;
  let f = 0;
  if (Math.hypot(p.vx || 0, p.vy || 0) > .5 || running) f |= F_MOVE;
  if (p.stun > t) { f |= F_STUN; if ((p.whiff?.side || 0) > 0) f |= F_LEAN; }
  if (p.fx && p.fx.k === 'spin' && t - p.fx.t0 < .45) f |= F_SPIN;
  if (p.fx && p.fx.k === 'juke' && t - p.fx.t0 < .4) { f |= F_JUKE; if (p.fx.side > 0) f |= F_RIGHT; }
  return [tenth(p.x, X_MIN, X_MAX), tenth(p.y, Y_MIN, Y_MAX), f];
}
function readPlayer(row) {
  if (!Array.isArray(row) || row.length !== 3 || !whole(row[0], X_MIN * 10, X_MAX * 10) ||
      !whole(row[1], Y_MIN * 10, Y_MAX * 10) || !whole(row[2], 0, F_MAX)) return null;
  const f = row[2];
  return { x: row[0] / 10, y: row[1] / 10, moving: !!(f & F_MOVE), stun: !!(f & F_STUN), lean: f & F_LEAN ? 1 : -1,
    spin: !!(f & F_SPIN), juke: f & F_JUKE ? (f & F_RIGHT ? 1 : -1) : 0 };
}
function readRows(rows, max) {
  if (!Array.isArray(rows) || rows.length > max) return null;
  const out = rows.map(readPlayer);
  return out.some(p => !p) ? null : out;
}
const readOne = row => (row === 0 ? null : readPlayer(row));

/** The things that happen that the guest also sees and hears, and the whole numbers each one carries. */
const EVENTS = {
  set: ['team'],
  hike: [],
  kick: ['team', 'ok', 'd'],
  punt: ['team', 'tb'],
  kickoff: ['team'],
  end: ['team', 'kind', 'who', 'gain', 'res', 'why', 'y'],
  throw: ['team', 'r'],
  catch: ['team', 'r', 'how'],
  int: ['team', 'who'],
  move: ['spin'],
  half: [],
};
const EVENT_IDS = Object.keys(EVENTS);
const RANGES = {
  team: [0, 1], ok: [0, 1], tb: [0, 1], spin: [0, 1], why: [0, 1],
  d: [0, 120], kind: [0, KINDS.length - 1], who: [0, 2], gain: [-120, 120], res: [0, RESULTS.length - 1],
  y: [0, 100], r: [0, 2], how: [0, 2],
};
// Teams travel as 0 (Sprouts) and 1 (Beetles), kinds and results by their number in the lists above.
function packValue(key, value) {
  if (key === 'team') return teamNo(value);
  if (key === 'kind') return Math.max(0, KINDS.indexOf(value));
  if (key === 'res') return Math.max(0, RESULTS.indexOf(value));
  if (typeof value === 'boolean') return value ? 1 : 0;
  const [min, max] = RANGES[key];
  return Math.round(clamp(value, min, max));
}
function readValue(key, n) {
  const [min, max] = RANGES[key];
  if (!whole(n, min, max)) return undefined;
  if (key === 'team') return teamOf(n);
  if (key === 'kind') return KINDS[n];
  if (key === 'res') return RESULTS[n];
  if (['ok', 'tb', 'spin', 'why'].includes(key)) return !!n;
  return n;
}

/** Events packed as [type, ...numbers]. Any type the guest does not need is left out. */
export function packEvents(events) {
  const rows = [];
  for (const e of events) {
    const keys = EVENTS[e.k];
    if (!keys) continue;
    rows.push([EVENT_IDS.indexOf(e.k), ...keys.map(key => packValue(key, e[key]))]);
  }
  return rows.slice(-MAX_EVENTS);
}
export function readEvents(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_EVENTS) return null;
  const out = [];
  for (const row of rows) {
    if (!Array.isArray(row) || !Number.isInteger(row[0]) || !EVENT_IDS[row[0]]) return null;
    const k = EVENT_IDS[row[0]], keys = EVENTS[k];
    if (row.length !== keys.length + 1) return null;
    const e = { k };
    for (let i = 0; i < keys.length; i++) {
      const value = readValue(keys[i], row[i + 1]);
      if (value === undefined) return null;
      e[keys[i]] = value;
    }
    out.push(e);
  }
  return out;
}

// The player who has the ball, as a group and a place in it: receivers, defenders, the offensive line,
// the defensive line, the quarterback, the gold sprout, the guest's beetle. -1 is nobody.
const GROUPS = ['rcv', 'def', 'ol', 'dl', 'qb', 'me', 'foe'];
const SIZES = { rcv: 3, def: 5, ol: 5, dl: 4, qb: 1, me: 1, foe: 1 };
function carrierCode(s) {
  if (!s.car) return -1;
  for (let g = 0; g < GROUPS.length; g++) {
    const list = [].concat(s[GROUPS[g]] || []);
    const i = list.indexOf(s.car);
    if (i >= 0) return g * 8 + i;
  }
  return -1;
}
export const MAX_SEQ = 0x7fffffff;

/**
 * The host's game for the guest's screen. `s` is the game state (Sprout Bowl's S), `play` the number
 * of the play being run (-1 for none), `pick` the pick counter and whether the guest's pick is in.
 * `events` are the host's recent events and `first` the number of the first one: each event goes out
 * in a few snapshots in a row, so one the room drops is not lost; the guest plays each number once.
 */
export function packBowlSnapshot(s, { play = -1, pick = 0, picked = false, events = [], first = 0 } = {}) {
  const t = s.t || 0, run = s.mode === 'run';
  const row = p => packPlayer(p, t, run && p === s.car);
  const b = s.ball;
  return {
    t: 'snap',
    m: Math.max(0, MODES.indexOf(s.mode)),
    pz: s.paused ? 1 : 0,
    g: [Math.round(clamp(s.sp, 0, MAX_SCORE)), Math.round(clamp(s.be, 0, MAX_SCORE)), s.half === 2 ? 2 : 1,
      tenth(s.clock, 0, 120), teamNo(s.poss), Math.round(clamp(s.down, 1, 4)), tenth(s.los, 0, 100), tenth(s.fd, 0, 100)],
    n: Math.round(clamp(pick, 0, MAX_PICK)), gp: picked ? 1 : 0,
    pl: Number.isInteger(play) && play >= 0 && play < PLAY_COUNT ? play : -1,
    lt: tenth(t - (s.th || 0), 0, 99), ir: s.intRet ? 1 : 0,
    c: carrierCode(s),
    qb: s.qb ? row(s.qb) : 0,
    r: (s.rcv || []).slice(0, 3).map(row), d: (s.def || []).slice(0, 5).map(row),
    o: (s.ol || []).slice(0, 5).map(row), l: (s.dl || []).slice(0, 4).map(row),
    me: s.me ? row(s.me) : 0, fo: s.foe ? row(s.foe) : 0,
    b: b ? [tenth(b.x, X_MIN, X_MAX), tenth(b.y, Y_MIN, Y_MAX), tenth(b.h, 0, 30), tenth(b.x1, X_MIN, X_MAX),
      tenth(b.y1, Y_MIN, Y_MAX), clamp(Math.max(0, (s.rcv || []).indexOf(b.r)), 0, 2), b.golden ? 1 : 0] : 0,
    e: packEvents(events), q: Math.round(clamp(first, 0, MAX_SEQ)),
  };
}

export function readBowlSnapshot(value) {
  if (value?.t !== 'snap' || !whole(value.m, 0, MODES.length - 1) || !flag(value.pz) ||
      !Array.isArray(value.g) || value.g.length !== 8 || !whole(value.n, 0, MAX_PICK) || !flag(value.gp) ||
      !whole(value.pl, -1, PLAY_COUNT - 1) || !whole(value.lt, 0, 990) || !flag(value.ir) ||
      !whole(value.c, -1, GROUPS.length * 8 - 1) || !whole(value.q, 0, MAX_SEQ)) return null;
  const [sp, be, half, clock, poss, down, los, fd] = value.g;
  if (!whole(sp, 0, MAX_SCORE) || !whole(be, 0, MAX_SCORE) || !whole(half, 1, 2) || !whole(clock, 0, 1200) ||
      !flag(poss) || !whole(down, 1, 4) || !whole(los, 0, 1000) || !whole(fd, 0, 1000)) return null;
  const rcv = readRows(value.r, 3), def = readRows(value.d, 5), ol = readRows(value.o, 5), dl = readRows(value.l, 4);
  if (!rcv || !def || !ol || !dl) return null;
  const qb = readOne(value.qb), me = readOne(value.me), foe = readOne(value.fo);
  if ((value.qb !== 0 && !qb) || (value.me !== 0 && !me) || (value.fo !== 0 && !foe)) return null;
  let ball = null;
  if (value.b !== 0) {
    const b = value.b;
    if (!Array.isArray(b) || b.length !== 7 || !whole(b[0], X_MIN * 10, X_MAX * 10) || !whole(b[1], Y_MIN * 10, Y_MAX * 10) ||
        !whole(b[2], 0, 300) || !whole(b[3], X_MIN * 10, X_MAX * 10) || !whole(b[4], Y_MIN * 10, Y_MAX * 10) ||
        !whole(b[5], 0, 2) || !flag(b[6])) return null;
    ball = { x: b[0] / 10, y: b[1] / 10, h: b[2] / 10, x1: b[3] / 10, y1: b[4] / 10, r: b[5], golden: !!b[6] };
  }
  // The player with the ball must be one that is on the field.
  let car = null;
  if (value.c >= 0) {
    const group = GROUPS[value.c >> 3], i = value.c & 7;
    const list = { rcv, def, ol, dl, qb: qb ? [qb] : [], me: me ? [me] : [], foe: foe ? [foe] : [] }[group];
    if (i >= SIZES[group] || !list[i]) return null;
    car = { group, i };
  }
  const events = readEvents(value.e ?? []);
  if (!events) return null;
  return {
    mode: MODES[value.m], paused: !!value.pz, sp, be, half, clock: clock / 10, poss: teamOf(poss), down,
    los: los / 10, fd: fd / 10, pick: value.n, picked: !!value.gp, play: value.pl, lt: value.lt / 10,
    intRet: !!value.ir, car, qb, rcv, def, ol, dl, me, foe, ball, events, first: value.q,
  };
}

/**
 * The guest's controls. aim and (mx, my): where its beetle should run (a spot on the field), kx and ky:
 * arrow keys (-1, 0, 1), already turned to the host's field. st and sx: where its runner should steer.
 * th: a count that goes up by one per throw, so a message the room drops loses no throw; r: the receiver.
 * n: the pick counter of the play these controls are for, so old controls never steer a new play.
 */
export function readBowlInput(value) {
  if (value?.t !== 'input' || !whole(value.n, 0, MAX_PICK) || !flag(value.aim) || !finite(value.mx, 0, FW) ||
      !finite(value.my, Y_MIN, Y_MAX) || ![-1, 0, 1].includes(value.kx) || ![-1, 0, 1].includes(value.ky) ||
      !flag(value.st) || !finite(value.sx, 0, FW) || !whole(value.th, 0, MAX_PRESS) || !whole(value.r, 0, 2)) return null;
  const { n, aim, mx, my, kx, ky, st, sx, th, r } = value;
  return { n, aim: !!aim, mx, my, kx, ky, st: !!st, sx, th, r };
}
export function packBowlInput({ n = 0, aim = null, kx = 0, ky = 0, steer = null, th = 0, r = 0 } = {}) {
  const sign = v => (v > 0 ? 1 : v < 0 ? -1 : 0);
  return {
    t: 'input', n: Math.round(clamp(n, 0, MAX_PICK)), aim: aim ? 1 : 0,
    mx: aim ? clamp(Math.round(aim.x * 10) / 10, 0, FW) : 0, my: aim ? clamp(Math.round(aim.y * 10) / 10, Y_MIN, Y_MAX) : 0,
    kx: sign(kx), ky: sign(ky), st: steer == null ? 0 : 1, sx: steer == null ? 0 : clamp(Math.round(steer * 10) / 10, 0, FW),
    th: ((th % (MAX_PRESS + 1)) + MAX_PRESS + 1) % (MAX_PRESS + 1), r: Math.round(clamp(r, 0, 2)),
  };
}

/** The guest's pick for pick number n: k is play, defense, kick or punt, and i is the play or the defense. */
export function readBowlPick(value) {
  if (value?.t !== 'pick' || !whole(value.n, 0, MAX_PICK) || !whole(value.k, 0, PICKS.length - 1) ||
      !whole(value.i, 0, PLAY_COUNT - 1)) return null;
  const kind = PICKS[value.k];
  if (kind === 'defense' && value.i >= DEF_COUNT) return null;
  return { n: value.n, kind, i: kind === 'play' || kind === 'defense' ? value.i : 0 };
}
export const packBowlPick = (n, kind, i = 0) => ({ t: 'pick', n, k: Math.max(0, PICKS.indexOf(kind)), i });

export function readBowlStart(value) {
  return value?.t === 'start' && whole(value.v, 1, 99) ? { v: value.v } : null;
}

// The end-of-game stat card: each team's box score and each steered player's own line (stats.mjs).
export const TEAM_KEYS = ['td', 'yards', 'passYards', 'comp', 'att', 'yac', 'intThrown', 'sacked', 'sackYards', 'tackles', 'sacks', 'ints', 'pickSix'];
export const YOU_KEYS = ['tackles', 'sacks', 'ints', 'knocks'];
// Yards can go below zero (a sack, a catch behind the line); everything else is a count.
const SIGNED = new Set(['yards', 'passYards', 'yac', 'sackYards']);
const statOk = (key, n) => whole(n, SIGNED.has(key) ? -MAX_STAT : 0, MAX_STAT);
const packRow = (obj, keys) => keys.map(k => Math.round(clamp(obj?.[k], SIGNED.has(k) ? -MAX_STAT : 0, MAX_STAT)));
function readRow(row, keys) {
  if (!Array.isArray(row) || row.length !== keys.length || !row.every((n, i) => statOk(keys[i], n))) return null;
  return Object.fromEntries(keys.map((k, i) => [k, row[i]]));
}

/** The game is over: the final score (Sprouts, Beetles) and the whole stat card, in the host's seats. */
export function packBowlOver(score, st) {
  return { t: 'over', score: score.map(n => Math.round(clamp(n, 0, MAX_SCORE))), s: packRow(st.s, TEAM_KEYS),
    b: packRow(st.b, TEAM_KEYS), you: packRow(st.you, YOU_KEYS), fr: packRow(st.friend, YOU_KEYS) };
}
export function readBowlOver(value) {
  if (value?.t !== 'over' || !Array.isArray(value.score) || value.score.length !== 2 ||
      !value.score.every(n => whole(n, 0, MAX_SCORE))) return null;
  const s = readRow(value.s, TEAM_KEYS), b = readRow(value.b, TEAM_KEYS);
  const you = readRow(value.you, YOU_KEYS), friend = readRow(value.fr, YOU_KEYS);
  if (!s || !b || !you || !friend || s.comp > s.att || b.comp > b.att) return null;
  return { score: value.score.slice(), stats: { s, b, you, friend } };
}
/**
 * The host's recent events, numbered in order. Each one stays in the snapshots for `keepMs` (about ten
 * snapshots), so one the room drops is sent again; `take` gives the list and the number of its first.
 */
export function makeEventLog(keepMs = 700) {
  let seq = 0, list = [];
  return {
    push(e, now) { seq = seq >= MAX_SEQ ? 1 : seq + 1; list.push({ seq, e, at: now }); },
    take(now) {
      list = list.filter(x => now - x.at < keepMs).slice(-MAX_EVENTS);
      return { events: list.map(x => x.e), first: list.length ? list[0].seq : Math.min(seq + 1, MAX_SEQ) };
    },
    reset() { seq = 0; list = []; },
  };
}
/** The guest's side: only the events numbered after `last`, each once, and the new last number. */
export function freshEvents(snap, last) {
  const events = [];
  snap.events.forEach((e, i) => { const n = snap.first + i; if (n > last) { events.push(e); last = n; } });
  return { events, last };
}

/** The guest sees the field from the Beetles' end: turned half a circle, so it also drives up the screen. */
export const mirrorX = x => FW - x;
export const mirrorY = y => 100 - y;

const errors = {
  closed: 'Your friend left the room.',
  full: 'That room already has two players.',
  missing: 'That invite is no longer active.',
  unavailable: 'The room server is unavailable. Try Same Wi-Fi.',
  pairing: 'The pairing ended. Try again.',
  'game-mismatch': 'That invite is for a different game.',
};

/** The room connection: online through the relay, or hosted on this device for the same Wi-Fi. */
export function makeBowlFriends({ update, event, roster, lost }) {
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
    } else if (msg.type === 'roster') {
      const players = msg.players || [];
      const me = players.find(p => p.id === state.id);
      publish({ players, host: me?.seat === 0 });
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
