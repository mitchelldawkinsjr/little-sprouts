// Garden Tag shares the existing two-device group relay and direct same-Wi-Fi pairing.
// The host runs the physics; the guest only sends controls and renders validated snapshots.
import { GROUP, roomCode } from '../../lib/group-room.mjs?v=tag-friends1';
import { relayGroup, localHost, localGuest } from '../../lib/group-transport.mjs?v=tag-friends1';
import { ARENA, POWERS, ROUND_SECONDS } from './logic.mjs';

export { roomCode };
const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const round = n => Math.round(n * 100) / 100;
const powers = Object.keys(POWERS);
const poseFields = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'ground', 'boost', 'shield', 'jump', 'slow', 'freeze', 'free'];
const limits = [
  [-ARENA, ARENA], [-1, 12], [-ARENA, ARENA], [-22, 22], [-32, 32], [-22, 22], [-4, 4],
  [0, 1], [0, 20], [0, 20], [0, 20], [0, 20], [0, 20], [0, ROUND_SECONDS + 1],
];

export function readTagInput(value) {
  if (!value || value.t !== 'input' || !finite(value.x, -1, 1) ||
      !finite(value.z, -1, 1) || typeof value.jump !== 'boolean') return null;
  return { x: value.x, z: value.z, jump: value.jump };
}

export function readTagStart(value) {
  if (value?.t !== 'start' || !Number.isInteger(value.mode) ||
      value.mode < 1 || value.mode > 3 || !Number.isSafeInteger(value.seed) ||
      value.seed < 0 || value.seed > 0xffffffff) return null;
  return { mode: value.mode, seed: value.seed };
}

export function packTagSnapshot(run) {
  return {
    t: 'snap', mode: run.mode, time: round(run.time), clock: round(run.clock),
    it: run.it, winner: run.winner, done: run.done,
    p: run.players.map(p => poseFields.map(k => k === 'ground' ? (p.ground ? 1 : 0) : round(p[k]))),
    g: run.gifts.map(g => [round(g.back), g.power]),
  };
}

export function readTagSnapshot(value) {
  if (value?.t !== 'snap' || !Number.isInteger(value.mode) || value.mode < 1 || value.mode > 3 ||
      !finite(value.time, 0, ROUND_SECONDS + .1) || !finite(value.clock, 0, ROUND_SECONDS + .1) ||
      ![0, 1].includes(value.it) || ![-1, 0, 1].includes(value.winner) ||
      typeof value.done !== 'boolean' || !Array.isArray(value.p) || value.p.length !== 2 ||
      !Array.isArray(value.g) || value.g.length !== 5) return null;
  const players = [];
  for (const row of value.p) {
    if (!Array.isArray(row) || row.length !== poseFields.length ||
        row.some((n, i) => !finite(n, ...limits[i])) || ![0, 1].includes(row[7])) return null;
    players.push(Object.fromEntries(poseFields.map((k, i) => [k, k === 'ground' ? !!row[i] : row[i]])));
  }
  const gifts = [];
  for (const item of value.g) {
    if (!Array.isArray(item) || item.length !== 2 || !finite(item[0], 0, 8) || !powers.includes(item[1])) return null;
    gifts.push({ back: item[0], power: item[1] });
  }
  return { mode: value.mode, time: value.time, clock: value.clock, it: value.it,
    winner: value.winner, done: value.done, players, gifts };
}

const errors = {
  closed: 'Your friend left the room.',
  full: 'That room already has two players.',
  missing: 'That invite is no longer active.',
  unavailable: 'The room server is unavailable. Try Same Wi-Fi.',
  pairing: 'The pairing ended. Try again.',
  'game-mismatch': 'That invite is for a different game.',
};

export function makeTagFriends({ kind, update, event, roster, lost }) {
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
        transport = localHost({ game: 'garden-tag', message, pair,
          pairing: (pairing, status) => { if (live()) publish({ pairing, status: status || '' }); } });
        transport.add();
      } else if (mode === 'wifi-guest') {
        transport = localGuest({ game: 'garden-tag', message, ended, pair });
      } else {
        const url = new URL('/link', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        transport = relayGroup({ game: 'garden-tag', url, code, message, ended });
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
