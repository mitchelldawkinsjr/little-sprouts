import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP, MAX_GROUP_BYTES, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { makeRun, nextRound, step } from '../sidecars/garden-brawl/logic.mjs';
import {
  MAX_EVENTS, mirrorEvent, packBrawlSnapshot, packEvents, readBrawlInput, readBrawlNext, readBrawlOver,
  readBrawlRound, readBrawlSnapshot, readBrawlStart, readEvents,
} from '../sidecars/garden-brawl/friends.mjs';

const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), disconnect: () => room.detach(connection) };
};
const input = (fields = {}) => ({ t: 'input', x: 0, y: 0, jump: false, hit: false, special: false, dodge: false, guard: false, ...fields });
// What the guest gets from the relay: the host's packet wrapped with the sender's id.
const wire = data => JSON.stringify({ t: GROUP, type: 'event', id: 1, data });

test('Garden brawl rooms hold two players, and only the host can run the fight', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'garden-brawl', now: () => now });
  assert.equal(groupCapacity('garden-brawl'), 2);
  const host = peer(room), guest = peer(room);
  assert.equal(room.attach({ send(value) { assert.equal(value.reason, 'full'); } }), false);
  assert.equal(host.inbox[0].game, 'garden-brawl');

  for (const data of [{ t: 'start', mode: 1, seed: 2 }, { t: 'snap', p: [] }, { t: 'round', winner: 1, round: 1 },
    { t: 'next', round: 2 }, { t: 'over', winner: 1, wins: [0, 2], kos: [0, 4] }, { t: 'pause' }, { t: 'resume' }]) guest.send(data);
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'a guest cannot start, end, or steer the fight');

  host.send(input({ hit: true }));
  assert.equal(guest.inbox.some(x => x.type === 'event'), false, 'the host cannot pretend to be the guest');
  guest.send(input({ x: -1, hit: true, guard: true }));
  assert.equal(host.inbox.at(-1).data.hit, true);
  assert.equal(host.inbox.at(-1).data.guard, true);
  const count = host.inbox.length;
  now += 50;
  guest.send(input({ y: 3 }));
  now += 50;
  guest.send({ t: 'input', x: 0, y: 0, jump: false });
  now += 50;
  guest.send(input({ special: 'yes' }));
  assert.equal(host.inbox.length, count, 'out-of-range or missing buttons never reach the host');
  guest.send({ t: 'pause-request' });
  assert.equal(host.inbox.at(-1).data.t, 'pause-request');

  host.send({ t: 'start', mode: 2, seed: 7 });
  assert.equal(guest.inbox.at(-1).data.mode, 2);
  host.send({ t: 'start', mode: 5, seed: 7 });
  assert.equal(guest.inbox.at(-1).data.mode, 2, 'a bad stage is dropped');
  host.send({ t: 'round', winner: 0, round: 1 });
  host.send({ t: 'round', winner: 2, round: 1 });
  assert.equal(guest.inbox.at(-1).data.winner, 0);
  host.send({ t: 'next', round: 2 });
  assert.equal(guest.inbox.at(-1).data.t, 'next');
  host.send({ t: 'over', winner: 0, wins: [2, 1], kos: [4, 3] });
  assert.equal(guest.inbox.at(-1).data.t, 'over');

  guest.disconnect();
  assert.equal(host.inbox.at(-1).type, 'roster');
  room.close();
});

test('Garden tag rooms keep their own rules', () => {
  const room = makeGroupRoom({ game: 'garden-tag', now: () => 1000 });
  const host = peer(room), guest = peer(room);
  guest.send({ t: 'input', x: 1, z: 0, jump: true });
  assert.equal(host.inbox.at(-1).data.z, 0);
  host.send({ t: 'round', winner: 0, round: 1 });
  assert.notEqual(guest.inbox.at(-1).data?.t, 'round', 'brawl-only messages stay out of tag rooms');
  room.close();
});

/** Two scripted buddies run at each other and swing, so the fight makes hits, shots, and KOs. */
function brawl(seconds, onStep) {
  const run = makeRun(3, false, true, 99);
  const brain = (i, t) => {
    const me = run.players[i], foe = run.players[1 - i];
    const x = Math.sign(foe.x - me.x) || 1;
    return {
      x, y: Math.sin(t * 3 + i) > .6 ? 1 : 0, jump: (Math.floor(t * 4) + i) % 9 === 0, hit: Math.floor(t * 20) % 3 === i,
      special: Math.floor(t * 7) % 5 === i, dodge: false, guard: Math.floor(t * 2) % 7 === 3 + i,
    };
  };
  for (let t = 0; t < seconds && !run.done; t += 1 / 120) {
    const events = step(run, 1 / 120, [brain(0, t), brain(1, t)]);
    onStep(run, events, t);
    if (run.roundOver) nextRound(run);
  }
  return run;
}

test('Snapshots of a real fight fit the room message size and read back the same', () => {
  let biggest = 0, checked = 0, events = [], kinds = new Set();
  const run = brawl(60, (run, stepEvents, t) => {
    events.push(...stepEvents);
    if (Math.round(t * 120) % 7) return;
    const snap = packBrawlSnapshot(run, events);
    events = [];
    const text = wire(snap);
    biggest = Math.max(biggest, text.length);
    assert.ok(text.length <= 2048, 'snapshot at ' + t.toFixed(2) + ' s is ' + text.length + ' bytes');
    assert.equal(readGroup(text)?.data.t, 'snap');
    const back = readBrawlSnapshot(JSON.parse(text).data);
    assert.ok(back, 'snapshot at ' + t.toFixed(2) + ' s reads back');
    for (const e of back.events) kinds.add(e.type);
    run.players.forEach((p, i) => {
      assert.ok(Math.abs(back.players[i].x - p.x) < .02 || Math.abs(p.x) > 40);
      assert.equal(back.players[i].lives, p.lives);
      assert.equal(back.players[i].attack?.id, p.attack?.id);
    });
    assert.deepEqual(back.wins, run.wins);
    checked++;
  });
  assert.ok(run.done, 'the whole match was sent');
  assert.ok(checked > 300);
  assert.ok(biggest < MAX_GROUP_BYTES);
  for (const type of ['hit', 'swing', 'jump', 'ko', 'respawn', 'drop']) assert.ok(kinds.has(type), 'saw ' + type + ' events');
});

test('A snapshot carries power-ups, seeds, gifts, and the events the guest needs', () => {
  const run = makeRun(1, false, true, 5);
  const [a, b] = run.players;
  a.big = 4.2; a.ice = 3; a.feather = 9; a.airJumps = 4; a.guarding = true; a.guard = .4;
  b.damage = 137; b.lives = 1; b.kos = 2; b.attack = { id: 'spin', t: .12 }; b.face = -1;
  run.shots = Array.from({ length: 9 }, (_, i) => ({ id: i, owner: 0, x: i - 4, y: 1, vx: 15, vy: -3.2, life: .5, hot: i % 2 === 0 }));
  run.gifts = [{ id: 1, x: 1.2, y: 11, vy: -2.4, landed: false, life: 12, power: 'whirl' }, { id: 2, x: 0, y: 0, landed: true, life: 0, power: 'big' }];
  const events = [
    { type: 'hit', who: 0, target: 1, move: 'stomp', dmg: 14, strong: true, kb: 30, side: -1, x: 2, y: 1.1, ice: true },
    { type: 'land', who: 1, hard: false },
    { type: 'gift', who: 1, power: 'oneup', id: 3, bot: false },
    { type: 'round', winner: 0, round: 1 },
    { type: 'pop', x: 1, y: 1 },
  ];
  const back = readBrawlSnapshot(JSON.parse(wire(packBrawlSnapshot(run, events))).data);
  assert.equal(back.players[0].big, 4.2);
  assert.equal(back.players[0].guarding, true);
  assert.equal(back.players[0].airJumps, 4);
  assert.deepEqual(back.players[1].attack, { id: 'spin', t: .12 });
  assert.equal(back.players[1].damage, 137);
  assert.equal(back.shots.length, 6, 'only the newest seeds fit');
  assert.deepEqual(back.shots.map(s => s.hot), [false, true, false, true, false, true]);
  assert.deepEqual(back.gifts, [{ x: 1.2, y: 11, landed: false, life: 12, power: 'whirl' }], 'opened gifts are left out');
  assert.deepEqual(back.events.map(e => e.type), ['hit', 'gift', 'pop'], 'soft landings and round ends are not sent');
  assert.deepEqual(back.events[0], { type: 'hit', who: 0, target: 1, move: 'stomp', dmg: 14, strong: true, side: -1, x: 2, y: 1.1, ice: true });
  assert.deepEqual(back.events[2], { type: 'pop', x: 1, y: 1, fade: false });
});

test('Snapshots with bad numbers, unknown powers, or too much are refused', () => {
  const run = makeRun(2, false, true, 8);
  const good = packBrawlSnapshot(run, [{ type: 'ko', who: 1, x: 15, y: 2 }]);
  assert.ok(readBrawlSnapshot(good));
  const row = (i, value) => good.p.map((r, k) => (k ? r : r.map((n, j) => (j === i ? value : n))));
  assert.equal(readBrawlSnapshot({ ...good, p: row(0, Infinity) }), null);
  assert.equal(readBrawlSnapshot({ ...good, p: row(4, 0) }), null, 'a buddy faces left or right');
  assert.equal(readBrawlSnapshot({ ...good, p: row(8, 1.5) }), null, 'lives are whole');
  assert.equal(readBrawlSnapshot({ ...good, p: [good.p[0]] }), null);
  assert.equal(readBrawlSnapshot({ ...good, g: [[0, 0, 0, 3, 99]] }), null);
  assert.equal(readBrawlSnapshot({ ...good, g: [[0, 0, 0, 3, '__proto__']] }), null);
  assert.equal(readBrawlSnapshot({ ...good, s: Array(7).fill([0, 0, 0, 0, 0]) }), null);
  assert.equal(readBrawlSnapshot({ ...good, wins: [3, 0] }), null);
  assert.equal(readBrawlSnapshot({ ...good, clock: -1 }), null);
  assert.equal(readBrawlSnapshot({ ...good, e: [[42]] }), null);
  assert.equal(readBrawlSnapshot({ ...good, e: [[good.e[0][0], 2, 0, 0]] }), null, 'only buddy 0 or 1');
  assert.equal(readBrawlSnapshot({ ...good, e: Array(MAX_EVENTS + 1).fill(good.e[0]) }), null);
  assert.equal(packEvents(Array(30).fill({ type: 'dodge', who: 0 })).length, MAX_EVENTS);
  assert.deepEqual(readEvents([]), []);
});

test('Wild values from the fight are kept inside the limits instead of breaking the snapshot', () => {
  const run = makeRun(1, false, true, 3);
  run.players[0].x = -80;
  run.players[0].vy = -400;
  run.players[0].damage = 4000;
  run.players[1].stun = 30;
  run.players[1].face = 0.3;
  const back = readBrawlSnapshot(packBrawlSnapshot(run, [{ type: 'ko', who: 0, x: -99, y: 3 }]));
  assert.ok(back);
  assert.equal(back.players[0].x, -40);
  assert.equal(back.players[0].damage, 999);
  assert.equal(back.players[1].face, 1);
  assert.equal(back.events[0].x, -40);
});

test('Guest controls, starts, rounds, and the final score are checked', () => {
  assert.deepEqual(readBrawlInput(input({ x: .5, y: -1, dodge: true })),
    { x: .5, y: -1, jump: false, hit: false, special: false, dodge: true, guard: false });
  assert.equal(readBrawlInput(input({ x: 2 })), null);
  assert.equal(readBrawlInput({ t: 'input', x: 0, y: 0 }), null);
  assert.deepEqual(readBrawlStart({ t: 'start', mode: 3, seed: 0 }), { mode: 3, seed: 0 });
  assert.equal(readBrawlStart({ t: 'start', mode: 0, seed: 1 }), null);
  assert.deepEqual(readBrawlRound({ t: 'round', winner: 1, round: 2 }), { winner: 1, round: 2 });
  assert.equal(readBrawlRound({ t: 'round', winner: -1, round: 2 }), null);
  assert.deepEqual(readBrawlNext({ t: 'next', round: 3 }), { round: 3 });
  assert.equal(readBrawlNext({ t: 'next', round: 0 }), null);
  assert.deepEqual(readBrawlOver({ t: 'over', winner: 0, wins: [2, 1], kos: [5, 4] }), { winner: 0, wins: [2, 1], kos: [5, 4] });
  assert.equal(readBrawlOver({ t: 'over', winner: 0, wins: [3, 1], kos: [5, 4] }), null);
});

test('The guest sees itself as buddy 0: seats turn round on its screen', () => {
  assert.deepEqual(mirrorEvent({ type: 'hit', who: 0, target: 1, x: 2 }), { type: 'hit', who: 1, target: 0, x: 2 });
  assert.deepEqual(mirrorEvent({ type: 'pop', x: 1, y: 1 }), { type: 'pop', x: 1, y: 1 });
  // The host's buddy 1 starts on the right; the guest's own run starts it there too, as buddy 0.
  const host = makeRun(2, false, true, 41), guest = makeRun(2, false, true, 41);
  guest.players.reverse();
  assert.equal(guest.players[0].x, host.players[1].x);
  assert.equal(guest.stage, host.stage, 'the same seed and stage on both screens');
});
