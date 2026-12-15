import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP, MAX_GROUP_BYTES, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { HOOP_X, STAT_KEYS, botInput, makeRun, slamStats, step } from '../sidecars/sprout-slam/logic.mjs';
import {
  MAX_EVENTS, MAX_SEEDS, mirrorEvent, mirrorOver, mirrorSnapshot, packEvents, packSlamSnapshot, packSlamStats, readEvents, readSlamInput,
  readSlamOver, readSlamSnapshot, readSlamStart,
} from '../sidecars/sprout-slam/friends.mjs';
import { sidecarGame } from '../lib/sidecar.js';

const root = new URL('../', import.meta.url);
const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), disconnect: () => room.detach(connection) };
};
const input = (fields = {}) => ({ t: 'input', x: 0, jump: 0, shoot: false, tap: 0, turbo: false, super: 0, ...fields });
// What the guest gets from the relay: the host's packet wrapped with the sender's id.
const wire = data => JSON.stringify({ t: GROUP, type: 'event', id: 1, data });

test('Sprout slam rooms hold two players, and only the host can run the game', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'sprout-slam', now: () => now });
  assert.equal(groupCapacity('sprout-slam'), 2);
  const host = peer(room), guest = peer(room);
  assert.equal(room.attach({ send(value) { assert.equal(value.reason, 'full'); } }), false);
  assert.equal(host.inbox[0].game, 'sprout-slam');

  for (const data of [{ t: 'start', mode: 1, seed: 2 }, { t: 'snap', p: [] }, { t: 'over', winner: 1, score: [0, 2] },
    { t: 'pause' }, { t: 'resume' }]) guest.send(data);
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'a guest cannot start, end, or steer the game');

  host.send(input({ shoot: true }));
  assert.equal(guest.inbox.some(x => x.type === 'event'), false, 'the host cannot pretend to be the guest');
  guest.send(input({ x: -1, shoot: true, turbo: true }));
  assert.equal(host.inbox.at(-1).data.shoot, true);
  assert.equal(host.inbox.at(-1).data.turbo, true);
  const count = host.inbox.length;
  now += 50;
  guest.send(input({ x: 3 }));
  now += 50;
  guest.send({ t: 'input', x: 0, jump: false });
  now += 50;
  guest.send(input({ super: 'yes' }));
  now += 50;
  guest.send(input({ jump: true }));
  now += 50;
  guest.send(input({ tap: 256 }));
  assert.equal(host.inbox.length, count, 'out-of-range or missing buttons never reach the host');
  now += 50;
  guest.send(input({ jump: 255, tap: 3 }));
  assert.equal(host.inbox.at(-1).data.jump, 255, 'a press is a count up to 255');
  assert.equal(host.inbox.at(-1).data.tap, 3);
  guest.send({ t: 'pause-request' });
  assert.equal(host.inbox.at(-1).data.t, 'pause-request');
  guest.send({ t: 'round', winner: 0, round: 1 });
  assert.equal(host.inbox.at(-1).data.t, 'pause-request', 'brawl rounds are not part of a hoops game');

  host.send({ t: 'start', mode: 2, seed: 7 });
  assert.equal(guest.inbox.at(-1).data.mode, 2);
  host.send({ t: 'start', mode: 5, seed: 7 });
  assert.equal(guest.inbox.at(-1).data.mode, 2, 'a bad court is dropped');
  host.send({ t: 'over', winner: 0, score: [-1, 4] });
  host.send({ t: 'over', winner: 2, score: [9, 4] });
  assert.equal(guest.inbox.at(-1).data.t, 'start', 'a bad final score is dropped');
  host.send({ t: 'over', winner: 0, score: [9, 4] });
  assert.deepEqual(guest.inbox.at(-1).data.score, [9, 4]);

  guest.disconnect();
  assert.equal(host.inbox.at(-1).type, 'roster');
  room.close();
});

test('Garden brawl rooms keep their own rules', () => {
  const room = makeGroupRoom({ game: 'garden-brawl', now: () => 1000 });
  const host = peer(room), guest = peer(room);
  guest.send(input({ shoot: true }));
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'hoops controls are not brawl controls');
  guest.send({ t: 'input', x: 0, y: 0, jump: 1, hit: false, special: false, dodge: false, guard: false });
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'brawl buttons stay true or false');
  guest.send({ t: 'input', x: 0, y: 0, jump: true, hit: false, special: false, dodge: false, guard: false });
  assert.equal(host.inbox.at(-1).data.jump, true);
  room.close();
});

/** Two bots play a whole game, so the snapshots carry shots, dunks, steals, blocks, and seeds. */
function hoops(onStep) {
  const run = makeRun(3, false, true, 77);
  for (let t = 0; t < 200 && !run.done; t += 1 / 120) {
    const events = step(run, 1 / 120, [botInput(run, 0, 1 / 120), botInput(run, 1, 1 / 120)]);
    onStep(run, events, t);
  }
  return run;
}

test('Snapshots of a real game fit the room message size and read back the same', () => {
  let biggest = 0, checked = 0, events = [];
  const kinds = new Set();
  let sawShot = false, sawDunk = false, sawFlight = false;
  const run = hoops((run, stepEvents, t) => {
    events.push(...stepEvents);
    if (Math.round(t * 120) % 5) return;
    const text = wire(packSlamSnapshot(run, events));
    events = [];
    biggest = Math.max(biggest, text.length);
    assert.ok(text.length <= 2048, 'snapshot at ' + t.toFixed(2) + ' s is ' + text.length + ' bytes');
    assert.equal(readGroup(text)?.data.t, 'snap');
    const back = readSlamSnapshot(JSON.parse(text).data);
    assert.ok(back, 'snapshot at ' + t.toFixed(2) + ' s reads back');
    for (const e of back.events) kinds.add(e.type);
    run.players.forEach((p, i) => {
      const q = back.players[i];
      assert.ok(Math.abs(q.x - p.x) < .02);
      assert.equal(q.face, p.face < 0 ? -1 : 1);
      assert.equal(!!q.shot, !!p.shot);
      assert.equal(q.dunk?.style, p.dunk?.style);
      sawShot ||= !!q.shot;
      sawDunk ||= !!q.dunk;
    });
    assert.deepEqual(back.score, run.score);
    assert.equal(back.ball.owner, run.ball.owner);
    assert.equal(back.ball.flight?.who, run.ball.flight?.who);
    sawFlight ||= !!back.ball.flight;
    checked++;
  });
  assert.ok(run.done, 'the whole game was sent');
  assert.ok(checked > 500);
  assert.ok(biggest < MAX_GROUP_BYTES);
  assert.ok(sawShot && sawDunk && sawFlight, 'shot meters, dunks, and the ball in the air are sent');
  for (const type of ['shoot', 'score', 'dunk', 'miss', 'steal', 'block', 'jump', 'drop', 'gift']) {
    assert.ok(kinds.has(type), 'saw ' + type + ' events');
  }
});

test('A snapshot carries a shot, a dunk, the ball, the seeds, and the events the guest needs', () => {
  const run = makeRun(2, false, true, 5);
  const [a, b] = run.players;
  a.shot = { t: .21, apex: .38, tap: false };
  a.bloom = 12.5; a.streak = 3; a.turboOn = true; a.baskets = 4; a.dunks = 2;
  b.dunk = { t: .3, T: 1.05, style: 'windmill', kind: 'super', x0: 1, y0: 0, x1: 7, y1: 1.7, peak: 6, side: -1 };
  b.super = 1; b.stun = .2; b.face = -1;
  run.ball.owner = -1;
  run.ball.flight = { who: 0, t: .1 };
  run.score = [12, 9];
  run.seeds = [{ id: 1, x: 2, y: 3, life: 8 }, { id: 2, x: -1, y: 5, life: 9 }, { id: 3, x: 4, y: 7, life: 10 }];
  const events = [
    { type: 'score', who: 1, points: 3, kind: 'super', style: 'flip' },
    { type: 'score', who: 0, points: 3, kind: 'shot', quality: 'perfect', three: true },
    { type: 'bounce', hard: false },
    { type: 'land', who: 0 },
    { type: 'final', winner: 0, score: [12, 9] },
    { type: 'steal', who: 0, from: 1, whoosh: true },
    { type: 'drop', x: 3.25 },
  ];
  const back = readSlamSnapshot(JSON.parse(wire(packSlamSnapshot(run, events))).data);
  assert.deepEqual(back.players[0].shot, { t: .21, apex: .38 });
  assert.equal(back.players[0].bloom, 12.5);
  assert.equal(back.players[0].turboOn, true);
  assert.equal(back.players[0].dunks, 2);
  assert.deepEqual(back.players[1].dunk, { t: .3, T: 1.05, style: 'windmill', kind: 'super' });
  assert.equal(back.players[1].super, 1);
  assert.deepEqual(back.ball.flight, { who: 0 });
  assert.deepEqual(back.score, [12, 9]);
  assert.equal(back.seeds.length, MAX_SEEDS, 'only the newest seeds fit');
  assert.deepEqual(back.events.map(e => e.type), ['score', 'score', 'final', 'steal', 'drop'], 'soft bounces and landings are not sent');
  assert.deepEqual(back.events[0], { type: 'score', who: 1, points: 3, kind: 'super', style: 'flip', three: false });
  assert.deepEqual(back.events[1], { type: 'score', who: 0, points: 3, kind: 'shot', quality: 'perfect', three: true });
  assert.deepEqual(back.events[3], { type: 'steal', who: 0, from: 1, whoosh: true });
});

test('Snapshots with bad numbers or too much are refused', () => {
  const run = makeRun(1, false, true, 8);
  const good = packSlamSnapshot(run, [{ type: 'miss', who: 1 }]);
  assert.ok(readSlamSnapshot(good));
  const row = (i, value) => good.p.map((r, k) => (k ? r : r.map((n, j) => (j === i ? value : n))));
  assert.equal(readSlamSnapshot({ ...good, p: row(0, Infinity) }), null);
  assert.equal(readSlamSnapshot({ ...good, p: row(4, 0) }), null, 'a buddy faces left or right');
  assert.equal(readSlamSnapshot({ ...good, p: row(9, 1.5) }), null, 'a streak is whole');
  assert.equal(readSlamSnapshot({ ...good, p: [good.p[0]] }), null);
  assert.equal(readSlamSnapshot({ ...good, b: [0, 1, 0, 0, 2, -1] }), null, 'only buddy 0 or 1 holds the ball');
  assert.equal(readSlamSnapshot({ ...good, b: [0, 1, 0, 0] }), null);
  assert.equal(readSlamSnapshot({ ...good, s: Array(MAX_SEEDS + 1).fill([0, 1, 2, 3]) }), null);
  assert.equal(readSlamSnapshot({ ...good, score: [1000, 0] }), null);
  assert.equal(readSlamSnapshot({ ...good, clock: -1 }), null);
  assert.equal(readSlamSnapshot({ ...good, sudden: 2 }), null);
  assert.equal(readSlamSnapshot({ ...good, e: [[42]] }), null);
  assert.equal(readSlamSnapshot({ ...good, e: [[good.e[0][0], 2]] }), null, 'only buddy 0 or 1');
  assert.equal(readSlamSnapshot({ ...good, e: Array(MAX_EVENTS + 1).fill(good.e[0]) }), null);
  assert.equal(readSlamSnapshot({ ...good, q: -1 }), null, 'events are numbered from 0');
  assert.equal(readSlamSnapshot({ ...good, q: 1.5 }), null);
  assert.equal(readSlamSnapshot(packSlamSnapshot(run, [{ type: 'final', winner: 0, score: [1, 0] }], 41)).first, 41,
    'the number of the first event comes back');
  assert.deepEqual(readSlamSnapshot(packSlamSnapshot(run, [{ type: 'final', winner: 0, score: [1, 0] }])).events,
    [{ type: 'final' }], 'the final whistle reaches the guest');
  assert.equal(packEvents(Array(30).fill({ type: 'dash', who: 0 })).length, MAX_EVENTS);
  assert.deepEqual(readEvents([]), []);
});

test('Wild values from the game are kept inside the limits instead of breaking the snapshot', () => {
  const run = makeRun(1, false, true, 3);
  run.players[0].x = -80;
  run.players[0].vy = -400;
  run.players[0].steals = 4000;
  run.players[1].face = 0.3;
  run.ball.x = 99;
  const back = readSlamSnapshot(packSlamSnapshot(run, [{ type: 'drop', x: -99 }]));
  assert.ok(back);
  assert.ok(back.players[0].x < -9 && back.players[0].x >= -12);
  assert.equal(back.players[0].steals, 999);
  assert.equal(back.players[1].face, 1);
  assert.ok(back.ball.x > 9);
  assert.ok(back.events[0].x < -9);
});

test('Guest controls, starts, and the final score are checked', () => {
  assert.deepEqual(readSlamInput(input({ x: .5, tap: 7, shoot: true })),
    { x: .5, jump: 0, shoot: true, tap: 7, turbo: false, super: 0 });
  assert.equal(readSlamInput(input({ x: 2 })), null);
  assert.equal(readSlamInput(input({ tap: true })), null, 'a press is a count');
  assert.equal(readSlamInput(input({ jump: -1 })), null);
  assert.equal(readSlamInput(input({ super: 256 })), null);
  assert.equal(readSlamInput(input({ turbo: 1 })), null, 'a held button is true or false');
  assert.equal(readSlamInput({ t: 'input', x: 0 }), null);
  assert.deepEqual(readSlamStart({ t: 'start', mode: 3, seed: 0 }), { mode: 3, seed: 0 });
  assert.equal(readSlamStart({ t: 'start', mode: 0, seed: 1 }), null);
  assert.deepEqual(readSlamOver({ t: 'over', winner: 1, score: [8, 11] }), { winner: 1, score: [8, 11], stats: null }, 'a host with no stats');
  assert.equal(readSlamOver({ t: 'over', winner: 1, score: [8] }), null);
  assert.equal(readSlamOver({ t: 'over', winner: -1, score: [8, 11] }), null);
});

test('The guest sees itself as buddy 0, shooting at the right hoop like the host', () => {
  assert.deepEqual(mirrorEvent({ type: 'steal', who: 0, from: 1, whoosh: true }), { type: 'steal', who: 1, from: 0, whoosh: true });
  assert.deepEqual(mirrorEvent({ type: 'drop', x: 2 }), { type: 'drop', x: -2 });
  // The host's buddy 1 attacks the left hoop. On the guest's screen it is buddy 0 attacking the right one.
  const run = makeRun(2, false, true, 41);
  run.players[1].x = -6; run.players[1].vx = -4; run.players[1].face = -1;
  run.ball.owner = 1;
  run.score = [4, 7];
  run.seeds = [{ id: 1, x: 3, y: 2, life: 5 }];
  const host = readSlamSnapshot(packSlamSnapshot(run, [{ type: 'score', who: 1, points: 2, kind: 'dunk', style: 'spin' }]));
  const guest = mirrorSnapshot(host);
  assert.equal(guest.players[0].x, 6);
  assert.equal(guest.players[0].vx, 4);
  assert.equal(guest.players[0].face, 1);
  assert.ok(Math.abs(guest.players[0].x - HOOP_X) < Math.abs(guest.players[0].x + HOOP_X), 'near its own hoop, on the right');
  assert.equal(guest.ball.owner, 0);
  assert.deepEqual(guest.score, [7, 4]);
  assert.equal(guest.seeds[0].x, -3);
  assert.equal(guest.events[0].who, 0, 'the guest scored');
  assert.deepEqual(mirrorSnapshot(guest).players.map(p => p.x), host.players.map(p => p.x), 'turning round twice is the same court');
});

test('The page and the shelf offer play with a friend in Arcade', () => {
  const html = readFileSync(new URL('sidecars/sprout-slam/index.html', root), 'utf8');
  for (const id of ['friend', 'friend-room', 'friend-courts', 'friend-status', 'friend-code-show', 'friend-invite-row', 'friend-invite',
    'friend-copy', 'friend-roster', 'friend-host', 'friend-wifi-host', 'friend-wifi-join', 'friend-wifi-add', 'friend-code-row',
    'friend-code', 'friend-join', 'friend-start', 'friend-back']) assert.match(html, new RegExp('id="' + id + '"'), id);
  const game = readFileSync(new URL('sidecars/sprout-slam/game.mjs', root), 'utf8');
  assert.match(game, /from '\.\/friends\.mjs\?v=3'/);
  for (const id of [...game.matchAll(/\$\('([\w-]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp('id="' + id + '"'), 'the page has #' + id);
  const spec = sidecarGame('sprout-slam');
  assert.match(spec.arcade, /another device/);
  assert.match(spec.howTo, /Play with a friend/);
});

test('The final message carries both stat cards, small and checked, and the guest sees its own first', () => {
  const run = makeRun(2, false, false, 17);
  run.freeze = 0;
  for (let i = 0; i < 120 * 180 && !run.done; i++) step(run, 1 / 120, [botInput(run, 0, 1 / 120)]);
  assert.ok(run.done);
  const stats = slamStats(run);
  const over = { t: 'over', winner: run.winner, score: run.score.slice(), stats: packSlamStats(stats) };
  assert.equal(over.stats[0].length, STAT_KEYS.length);
  assert.ok(JSON.stringify(over).length < 200, 'the message stays small: ' + JSON.stringify(over).length);
  // It goes through the room like any other message.
  const back = readSlamOver(JSON.parse(wire(over)).data);
  assert.deepEqual(back.stats, stats);
  const mine = mirrorOver(back);
  assert.equal(mine.winner, 1 - run.winner);
  assert.deepEqual(mine.score, [run.score[1], run.score[0]]);
  assert.deepEqual(mine.stats, [stats[1], stats[0]], 'the guest is buddy 0 on its own screen');
  assert.equal(mirrorOver({ winner: 0, score: [3, 1], stats: null }).stats, null);
  // Wild numbers from the game are kept inside the limits before they are sent.
  const packed = packSlamStats([{ ...stats[0], steals: 1e6, made: -3, tries: 2.6 }, stats[1]]);
  assert.equal(packed[0][STAT_KEYS.indexOf('steals')], 999);
  assert.equal(packed[0][STAT_KEYS.indexOf('made')], 0);
  assert.equal(packed[0][STAT_KEYS.indexOf('tries')], 3);
  // Anything else is refused.
  const good = over.stats;
  const row = good[0];
  for (const bad of [
    [row], [row, row, row], 'stats', [row, row.slice(1)], [row, [...row, 0]],
    [row, row.map((n, i) => (i === 2 ? 1000 : n))], [row, row.map((n, i) => (i === 2 ? -1 : n))],
    [row, row.map((n, i) => (i === 2 ? 1.5 : n))], [row, row.map((n, i) => (i === 2 ? '3' : n))],
    // More baskets made than tried can't happen.
    [row, STAT_KEYS.map(k => (k === 'made' ? 5 : k === 'tries' ? 4 : 0))],
  ]) assert.equal(readSlamOver({ ...over, stats: bad }), null, JSON.stringify(bad));
});

test('Both screens build the stat card from the same numbers', () => {
  const game = readFileSync(new URL('sidecars/sprout-slam/game.mjs', root), 'utf8');
  assert.match(game, /friend\.send\('over', \{[^}]*stats: packSlamStats\(stats\)/);
  assert.match(game, /function gameOver\(stats = slamStats\(run\)\)/);
  assert.match(game, /gameOver\(mine\.stats\)/);
  const html = readFileSync(new URL('sidecars/sprout-slam/index.html', root), 'utf8');
  assert.match(html, /<section id="versus"[^>]*hidden><\/section>\s*<div class="actions">/, 'the card sits above the end screen buttons');
  const css = readFileSync(new URL('sidecars/sprout-slam/slam.css', root), 'utf8');
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.vs-row\{animation:none\}/);
});
