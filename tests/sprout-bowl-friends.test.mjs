import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP, MAX_GROUP_BYTES, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { sidecarGame } from '../lib/sidecar.js';
import {
  DEF_COUNT, FRIEND_VERSION, FW, MAX_EVENTS, PLAY_COUNT, freshEvents, makeEventLog, packBowlInput, packBowlOver,
  packBowlPick, packBowlSnapshot, packEvents, readBowlInput, readBowlOver, readBowlPick, readBowlSnapshot,
  readBowlStart, readEvents,
} from '../sidecars/sprout-bowl/friends.mjs';
import {
  makeStats, mirrorStats, recordCatch, recordKnock, recordPick, recordPlay, recordThrow, statRows, youLine,
} from '../sidecars/sprout-bowl/stats.mjs';

const page = new URL('../sidecars/sprout-bowl/', import.meta.url);
const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), disconnect: () => room.detach(connection) };
};
const events = list => list.filter(x => x.type === 'event').map(x => x.data);
const wire = data => JSON.stringify({ t: GROUP, type: 'event', id: 1, data });
const input = (fields = {}) => ({ ...packBowlInput({ n: 3, aim: { x: 20, y: 40 }, th: 1, r: 2 }), ...fields });

test('Sprout Bowl rooms hold two players, and only the host runs the game', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'sprout-bowl', now: () => now });
  assert.equal(groupCapacity('sprout-bowl'), 2);
  const host = peer(room), guest = peer(room);
  assert.equal(room.attach({ send(value) { assert.equal(value.reason, 'full'); } }), false);

  const snap = packBowlSnapshot(fieldState(), { play: 2, pick: 3 });
  for (const data of [{ t: 'start', v: 1 }, snap, packBowlOver([7, 0], makeStats()), { t: 'pause' }, { t: 'resume' }]) {
    now += 50; guest.send(data);
  }
  assert.deepEqual(events(host.inbox), [], 'the guest cannot start, run, pause, or end the game');
  host.send(input());
  host.send(packBowlPick(3, 'play', 1));
  host.send({ t: 'pause-request' });
  assert.deepEqual(events(guest.inbox), [], 'the host does not send the guest\'s controls or picks');

  now += 50; guest.send(input());
  assert.equal(events(host.inbox).at(-1).t, 'input');
  const count = events(host.inbox).length;
  for (const bad of [input({ kx: 2 }), input({ mx: 99 }), input({ my: -40 }), input({ th: 256 }), input({ r: 3 }),
    input({ aim: true }), input({ n: 1.5 }), input({ sx: NaN }), { t: 'input' }]) { now += 50; guest.send(bad); }
  for (const bad of [packBowlPick(3, 'play', 8), { t: 'pick', n: 3, k: 4, i: 0 }, { t: 'pick', n: -1, k: 0, i: 0 }]) guest.send(bad);
  guest.send({ t: 'hello' });
  assert.equal(events(host.inbox).length, count, 'out-of-range controls and picks never reach the host');
  guest.send(packBowlPick(3, 'defense', 2));
  guest.send({ t: 'pause-request' });
  assert.deepEqual(events(host.inbox).slice(-2).map(d => d.t), ['pick', 'pause-request']);

  host.send({ t: 'start', v: 0 });
  host.send({ t: 'over', score: [7, -1] });
  assert.deepEqual(events(guest.inbox), [], 'a bad version or score is dropped');
  host.send({ t: 'start', v: FRIEND_VERSION });
  now += 50; host.send(snap);
  host.send(packBowlOver([14, 7], makeStats()));
  assert.deepEqual(events(guest.inbox).map(d => d.t), ['start', 'snap', 'over']);
  guest.disconnect();
  assert.equal(host.inbox.at(-1).type, 'roster');
  room.close();
});

test('Other friend games keep their own rules', () => {
  for (const game of ['car-ball', 'sprout-slam', 'moon-shot']) {
    const room = makeGroupRoom({ game, now: () => 1000 });
    const host = peer(room), guest = peer(room);
    guest.send(input());
    guest.send(packBowlPick(1, 'play', 0));
    assert.deepEqual(events(host.inbox), [], game + ' does not take football controls');
    room.close();
  }
});

test('Starts, controls, and picks are read back only when every number is in range', () => {
  assert.deepEqual(readBowlStart({ t: 'start', v: FRIEND_VERSION }), { v: FRIEND_VERSION });
  assert.equal(readBowlStart({ t: 'start', v: 'x' }), null);
  const g = readBowlInput(packBowlInput({ n: 4, aim: { x: 70, y: 200 }, kx: -3, ky: .2, steer: 12.34, th: 257, r: 1 }));
  assert.deepEqual(g, { n: 4, aim: true, mx: FW, my: 120, kx: -1, ky: 1, st: true, sx: 12.3, th: 1, r: 1 });
  assert.equal(readBowlInput({ ...packBowlInput(), mx: -1 }), null);
  assert.equal(readBowlInput({ ...packBowlInput(), aim: 2 }), null);
  assert.deepEqual(readBowlPick(packBowlPick(9, 'play', PLAY_COUNT - 1)), { n: 9, kind: 'play', i: PLAY_COUNT - 1 });
  assert.deepEqual(readBowlPick(packBowlPick(9, 'punt', 5)), { n: 9, kind: 'punt', i: 0 });
  assert.equal(readBowlPick(packBowlPick(9, 'defense', DEF_COUNT)), null);
  assert.equal(readBowlPick(packBowlPick(9, 'play', PLAY_COUNT)), null);
});

/** A full field: the quarterback, 3 receivers, 5 defenders, both lines, both steered players and the ball. */
function fieldState(t = 0) {
  const p = (x, y, extra = {}) => ({ x, y, vx: 1, vy: 2, ...extra });
  const s = {
    mode: 'air', paused: false, sp: 21, be: 17, half: 2, clock: 63.4, poss: 's', down: 3, los: 47.5, fd: 52.5,
    t, th: t - 1.2, intRet: false, golden: false,
    qb: p(26.6, 40.1), rcv: [p(5.2, 60.3), p(26.4, 58.8), p(48.1, 61.7)],
    def: [p(6, 62, { stun: t + 1, whiff: { side: 1 } }), p(25, 61), p(47, 63), p(18, 70), p(35, 71)],
    ol: [0, 1, 2, 3, 4].map(i => p(20.6 + i * 3, 46.5)), dl: [0, 1, 2, 3].map(i => p(22 + i * 3, 48.5)),
    me: p(30.3, 44.2, { fx: { k: 'juke', t0: t, side: -1 } }), foe: p(33.3, 66.6, { fx: { k: 'spin', t0: t } }),
  };
  s.ball = { x: 30.1, y: 52.2, h: 6.5, x1: 48.1, y1: 61.7, r: s.rcv[2], golden: true };
  s.car = s.rcv[1];
  return s;
}

test('A full snapshot with every event fits the room\'s message size and reads back the same', () => {
  const s = fieldState(5);
  const busy = [
    { k: 'nope', team: 's' }, { k: 'hike' }, { k: 'kick', team: 's', ok: true, d: 47 }, { k: 'punt', team: 'b', tb: false }, { k: 'kickoff', team: 's' },
    { k: 'throw', team: 's', r: 2 }, { k: 'catch', team: 's', r: 2, how: 2 }, { k: 'int', team: 'b', who: 2 },
    { k: 'move', spin: true }, { k: 'set', team: 'b' }, { k: 'hike' },
    { k: 'end', team: 'b', kind: 'int', who: 2, gain: -12, res: 'pick6', why: true, y: 100 }, { k: 'half' },
  ];
  const text = wire(packBowlSnapshot(s, { play: PLAY_COUNT - 1, pick: 9999, picked: true, events: busy, first: 123456 }));
  assert.ok(text.length < 2048, 'a busy snapshot is ' + text.length + ' bytes');
  assert.ok(text.length < MAX_GROUP_BYTES);
  assert.equal(readGroup(text)?.data.t, 'snap');
  const back = readBowlSnapshot(JSON.parse(text).data);
  assert.ok(back);
  assert.equal(back.events.length, MAX_EVENTS, 'at most ten events, the newest ones');
  assert.deepEqual(back.events[0], { k: 'punt', team: 'b', tb: false }, 'unknown events are left out, then the oldest');
  assert.deepEqual(back.events.at(-1), { k: 'half' });
  assert.deepEqual(back.events.find(e => e.k === 'end'), busy.at(-2));
  assert.deepEqual([back.sp, back.be, back.half, back.clock, back.poss, back.down, back.los, back.fd], [21, 17, 2, 63.4, 's', 3, 47.5, 52.5]);
  assert.deepEqual(back.car, { group: 'rcv', i: 1 });
  assert.equal(back.ball.r, 2);
  assert.equal(back.ball.golden, true);
  assert.equal(back.def[0].stun, true);
  assert.equal(back.def[0].lean, 1);
  assert.equal(back.me.juke, -1);
  assert.equal(back.foe.spin, true);
  assert.ok(Math.abs(back.foe.x - 33.3) < .051 && Math.abs(back.foe.y - 66.6) < .051);
  assert.equal(back.lt, 1.2);
  assert.equal(back.pick, 9999);
  assert.equal(back.picked, true);
});

test('Bad snapshots are refused', () => {
  const snap = packBowlSnapshot(fieldState());
  assert.ok(readBowlSnapshot(snap));
  const bad = changes => readBowlSnapshot({ ...JSON.parse(JSON.stringify(snap)), ...changes });
  assert.equal(bad({ m: 99 }), null);
  assert.equal(bad({ g: [1, 2, 3] }), null);
  assert.equal(bad({ g: [1, 2, 3, 600, 0, 1, 250, 350] }), null, 'half 3');
  assert.equal(bad({ r: [[1, 2, 3], [1, 2, 3], [1, 2, 3], [1, 2, 3]] }), null, 'four receivers');
  assert.equal(bad({ d: [[1e9, 2, 3]] }), null);
  assert.equal(bad({ c: 8 * 4 + 1 }), null, 'a second quarterback cannot carry the ball');
  assert.deepEqual(bad({ c: 8 * 6 }).car, { group: 'foe', i: 0 }, 'the guest beetle can carry the ball');
  assert.equal(bad({ fo: 0, c: 8 * 6 }), null, 'a missing player cannot carry the ball');
  assert.equal(bad({ b: [1, 2] }), null);
  assert.equal(bad({ e: [[99]] }), null);
  assert.equal(bad({ e: [[5, 0, 1, 9, 0, 0, 0, 0]] }), null, 'an end with an unknown kind');
  assert.equal(bad({ pl: PLAY_COUNT }), null);
  assert.equal(bad({ q: -1 }), null);
  assert.equal(readBowlSnapshot(null), null);
  assert.equal(readEvents(Array.from({ length: MAX_EVENTS + 1 }, () => [1])), null);
  assert.equal(packEvents(Array.from({ length: 30 }, () => ({ k: 'hike' }))).length, MAX_EVENTS);
});

test('Each event plays once on the guest, even when snapshots are dropped or come twice', () => {
  const log = makeEventLog(700);
  let last = 0, now = 0;
  const seen = [], sent = [];
  for (let i = 0; i < 400; i++) {
    now += 60;
    if (i % 7 === 0) { const e = { k: 'set', team: i % 2 ? 'b' : 's' }; log.push(e, now); sent.push(e); }
    if (i % 11 === 0) { const e = { k: 'move', spin: !!(i % 2) }; log.push(e, now); sent.push(e); }
    const { events, first } = log.take(now);
    // The room drops a third of the snapshots and sends some twice.
    if (i % 3 === 1) continue;
    for (let copy = 0; copy < (i % 5 === 0 ? 2 : 1); copy++) {
      const back = readBowlSnapshot(JSON.parse(wire(packBowlSnapshot(fieldState(), { events, first }))).data);
      const news = freshEvents(back, last);
      last = news.last;
      seen.push(...news.events);
    }
  }
  assert.deepEqual(seen, sent);
  log.reset();
  assert.deepEqual(log.take(now), { events: [], first: 1 });
});

/**
 * A whole friend game, scripted: the host's numbers change drive by drive and play by play, and each
 * 60 ms the host sends a snapshot through the room. The guest's picks and controls go the other way.
 * At the end both screens build the stat card from the same numbers, each from its own side.
 */
test('A scripted friend game reaches the guest whole, and both stat cards agree', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'sprout-bowl', now: () => now });
  const host = peer(room), guest = peer(room);
  const log = makeEventLog();
  const st = makeStats();
  const s = { ...fieldState(), mode: 'dead', sp: 0, be: 0, half: 1, clock: 120, poss: 's', down: 1, los: 25, fd: 35, ball: null, car: null };
  let pick = 0, picked = false, last = 0, gotPicks = 0, gotInputs = 0;
  const said = [], heard = [];
  const say = e => { log.push(e, now); said.push(e); };
  const send = () => host.send(packBowlSnapshot(s, { play: s.play ?? -1, pick, picked, events: log.take(now).events, first: log.take(now).first }));
  const tick = (ms = 60) => {
    for (let t = 0; t < ms; t += 60) {
      now += 60; s.t = (s.t || 0) + .06; send();
      // The guest reads each snapshot and answers with its controls.
      const data = events(guest.inbox).at(-1);
      guest.inbox.length = 0;
      if (data?.t === 'snap') {
        const back = readBowlSnapshot(data);
        assert.ok(back, 'every snapshot reads back');
        assert.deepEqual([back.sp, back.be, back.half, back.poss, back.down], [s.sp, s.be, s.half, s.poss, s.down]);
        assert.ok(Math.abs(back.clock - s.clock) < .051);
        const news = freshEvents(back, last); last = news.last; heard.push(...news.events);
        if (back.mode === 'pick' && !back.picked) guest.send(packBowlPick(back.pick, back.poss === 'b' ? 'play' : 'defense', 1));
        else if (back.mode !== 'pick') guest.send(packBowlInput({ n: back.pick, aim: { x: 20, y: 50 }, th: pick % 256, r: 1 }));
      }
      for (const d of events(host.inbox)) {
        if (d.t === 'pick') { const g = readBowlPick(d); if (g && g.n === pick && !picked) { picked = true; gotPicks++; } }
        if (d.t === 'input' && readBowlInput(d)?.n === pick) gotInputs++;
      }
      host.inbox.length = 0;
    }
  };
  // One play: a pick from each side, the set and the hike, a throw and a catch, then the end.
  function play(team, { gain, td = false, int = false }) {
    pick++; picked = false; s.mode = 'pick'; s.poss = team; s.play = undefined; tick(300);
    assert.ok(picked, 'the guest\'s pick reached the host');
    s.play = pick % PLAY_COUNT; s.mode = 'set'; say({ k: 'set', team }); tick(600);
    say({ k: 'hike' }); s.mode = 'live'; tick(400);
    recordThrow(st, team); say({ k: 'throw', team, r: 1 }); s.mode = 'air'; s.ball = { x: 26, y: s.los + 5, h: 3, x1: 26, y1: s.los + 15, r: s.rcv[1] }; tick(500);
    s.ball = null;
    if (int) {
      const other = team === 's' ? 'b' : 's';
      recordPick(st, team, other === 'b' ? 'friend' : true); say({ k: 'int', team: other, who: other === 'b' ? 2 : 1 });
      s.mode = 'dead'; say({ k: 'end', team, kind: 'int', who: other === 'b' ? 2 : 1, gain: 0, res: 'none', why: false, y: s.los });
      s.poss = other; s.down = 1; tick(900); return;
    }
    recordCatch(st, team); say({ k: 'catch', team, r: 1, how: 0 }); s.mode = 'run'; s.car = s.rcv[1]; tick(700);
    s.car = null; s.mode = 'dead';
    recordPlay(st, { team, kind: td ? 'td' : 'tackle', los: s.los, endY: s.los + gain, catchY: s.los + 5, you: team === 's' ? false : 'friend' });
    if (td) { if (team === 's') s.sp += 7; else s.be += 7; s.down = 1; } else s.down = s.down % 4 + 1;
    say({ k: 'end', team, kind: td ? 'td' : 'tackle', who: 0, gain, res: td ? 'td' : 'none', why: false, y: Math.min(100, s.los + gain) });
    s.clock = Math.max(0, s.clock - 14); tick(900);
  }
  host.send({ t: 'start', v: FRIEND_VERSION });
  assert.deepEqual(readBowlStart(events(guest.inbox).at(-1)), { v: FRIEND_VERSION });
  guest.inbox.length = 0;
  say({ k: 'kickoff', team: 's' }); tick(1400);
  play('s', { gain: 12 }); play('s', { gain: 30, td: true });
  say({ k: 'kickoff', team: 'b' }); tick(1400);
  play('b', { gain: 8 }); play('b', { gain: 0, int: true });
  recordKnock(st, 'friend'); recordKnock(st, true);
  s.clock = 0; say({ k: 'half' }); tick(1000);
  s.half = 2; s.clock = 120;
  say({ k: 'kickoff', team: 'b' }); tick(1400);
  play('b', { gain: 40, td: true });
  say({ k: 'kick', team: 's', ok: true, d: 33 }); s.sp += 3; tick(900);
  s.mode = 'over'; tick(300);
  assert.deepEqual(heard, said, 'every event reached the guest once, in order');
  assert.equal(gotPicks, 5);
  assert.ok(gotInputs > 50, 'the guest\'s controls reached the host');

  // The final message: the guest's card is the host's, seen from the other side.
  host.send(packBowlOver([s.sp, s.be], st));
  const over = readBowlOver(events(guest.inbox).at(-1));
  assert.ok(over);
  assert.deepEqual(over.score, [10, 7]);
  assert.deepEqual(over.stats, { s: st.s, b: st.b, you: st.you, friend: st.friend });
  const hostRows = statRows(st, { s: 10, b: 7 }), guestRows = statRows(mirrorStats(over.stats), { s: 7, b: 10 });
  assert.equal(hostRows.length, guestRows.length);
  hostRows.forEach((row, i) => assert.deepEqual([row.label, row.s, row.b], [guestRows[i].label, guestRows[i].b, guestRows[i].s]));
  assert.equal(youLine(mirrorStats(over.stats)), youLine({ ...st, you: st.friend }), 'the guest\'s own line is its beetle\'s');
  assert.equal(over.stats.you.ints, 1);
  assert.equal(over.stats.b.intThrown, 1);
  assert.equal(over.stats.friend.knocks, 1);
  room.close();
});

test('The final stats keep yards that go below zero and refuse impossible numbers', () => {
  const st = makeStats();
  st.s.yards = -8; st.s.sackYards = -8; st.s.comp = 2; st.s.att = 3;
  const back = readBowlOver(packBowlOver([0, 3], st));
  assert.equal(back.stats.s.yards, -8);
  const wire = packBowlOver([0, 3], st);
  assert.equal(readBowlOver({ ...wire, s: wire.s.map((n, i) => (i === 3 ? 9 : n)) }), null, 'more catches than throws');
  assert.equal(readBowlOver({ ...wire, you: [1, 2] }), null);
  assert.equal(readBowlOver({ ...wire, score: [1000, 0] }), null);
});

test('The page has the friend room, and the shelf says friends can play', () => {
  const html = readFileSync(new URL('index.html', page), 'utf8');
  const game = readFileSync(new URL('game.mjs', page), 'utf8');
  const ids = ['friend-room', 'friend-title', 'friend-status', 'friend-code-show', 'friend-invite-row', 'friend-invite',
    'friend-copy', 'friend-roster', 'friend-setup', 'friend-host', 'friend-wifi-host', 'friend-wifi-join', 'friend-wifi-add',
    'friend-code-row', 'friend-code', 'friend-join', 'friend-start', 'friend-back', 'quit'];
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const [, id] of game.matchAll(/\$\('([\w-]+)'\)/g)) assert.match(html, new RegExp(`id="${id}"`), 'game.mjs uses #' + id);
  assert.match(html, /id="friend-back"[^>]*data-pad-back/);
  assert.match(html, /id="friend-room" class="overlay" data-pad-menu/);
  // Friend games are Arcade: the button is not offered while learning, and no question is asked in one.
  assert.match(game, /if\(!learning\)\{[^}]*Play with a friend/);
  assert.match(game, /if\(!FRIEND&&!await driveQuestion\(\)\)/);
  const spec = sidecarGame('sprout-bowl');
  assert.match(spec.arcade, /friend on another device/);
  assert.match(spec.howTo, /Play with a friend/);
  assert.match(spec.howTo, /room code or on the same Wi-Fi/);
  assert.match(spec.src, /\?v=2$/);
});
