import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP, MAX_GROUP_BYTES, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { DRAW, afterGoal, botInput, go, makeMatch, step } from '../sidecars/car-ball/logic.mjs';
import {
  MAX_EVENTS, carId, mirrorEvent, mirrorSnapshot, packBallSnapshot, packEvents, readBallInput, readBallOver,
  readBallSnapshot, readBallStart, readEvents,
} from '../sidecars/car-ball/friends.mjs';

const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), disconnect: () => room.detach(connection) };
};
const input = (fields = {}) => ({ t: 'input', throttle: 0, steer: 0, boost: false, jump: false, flip: false, ...fields });
const wire = data => JSON.stringify({ t: GROUP, type: 'event', id: 1, data });

test('Boost ball rooms hold two players, and only the host can run the match', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'car-ball', now: () => now });
  assert.equal(groupCapacity('car-ball'), 2);
  const host = peer(room), guest = peer(room);
  assert.equal(room.attach({ send(value) { assert.equal(value.reason, 'full'); } }), false);

  for (const data of [{ t: 'start', mode: 1, seed: 2, cars: ['buggy', 'sports'] }, { t: 'snap' }, { t: 'next' },
    { t: 'over', winner: 1, score: [0, 2] }, { t: 'pause' }, { t: 'resume' }]) guest.send(data);
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'a guest cannot start, end, or steer the match');

  host.send(input({ boost: true }));
  assert.equal(guest.inbox.some(x => x.type === 'event'), false, 'the host cannot pretend to be the guest');
  guest.send(input({ throttle: 1, steer: -.5, boost: true, flip: true }));
  assert.equal(host.inbox.at(-1).data.flip, true);
  const count = host.inbox.length;
  now += 50;
  guest.send(input({ throttle: 3 }));
  now += 50;
  guest.send({ t: 'input', throttle: 0, steer: 0, boost: false });
  now += 50;
  guest.send(input({ jump: 'yes' }));
  assert.equal(host.inbox.length, count, 'out-of-range or missing buttons never reach the host');
  guest.send({ t: 'pause-request' });
  assert.equal(host.inbox.at(-1).data.t, 'pause-request');

  host.send({ t: 'over', winner: 3, score: [1, 1] });
  assert.notEqual(guest.inbox.at(-1)?.data?.t, 'over', 'a winner that is not a team or a draw is dropped');
  host.send({ t: 'over', winner: DRAW, score: [1, 1] });
  assert.equal(guest.inbox.at(-1).data.winner, DRAW);
  guest.disconnect();
  assert.equal(host.inbox.at(-1).type, 'roster');
  room.close();
});

test('Garden tag and garden brawl rooms keep their own rules', () => {
  const room = makeGroupRoom({ game: 'garden-brawl', now: () => 1000 });
  const host = peer(room), guest = peer(room);
  guest.send(input({ throttle: 1 }));
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'car pedals are not brawl input');
  room.close();
});

test('Start and end settings are checked', () => {
  assert.deepEqual(readBallStart({ t: 'start', mode: 2, seed: 9, cars: ['buggy', 'supercar'] }), { mode: 2, seed: 9, cars: ['buggy', 'supercar'] });
  assert.equal(readBallStart({ t: 'start', mode: 4, seed: 9, cars: ['buggy', 'supercar'] }), null);
  assert.equal(readBallStart({ t: 'start', mode: 1, seed: 9, cars: ['buggy', 'tank'] }), null);
  assert.equal(readBallStart({ t: 'start', mode: 1, seed: 9, cars: ['buggy'] }), null);
  assert.deepEqual(readBallOver({ t: 'over', winner: 0, score: [3, 1] }), { winner: 0, score: [3, 1] });
  assert.equal(readBallOver({ t: 'over', winner: 0, score: [3, -1] }), null);
  assert.equal(carId('classic'), 'classic');
  assert.equal(carId('../evil'), '');
  assert.deepEqual(readBallInput(input({ steer: .25, jump: true })), { throttle: 0, steer: .25, boost: false, jump: true, flip: false });
  assert.equal(readBallInput(input({ steer: NaN })), null);
});

/** Two bots play a whole match, goals, overtime and all. */
function match(seconds, onStep) {
  const m = makeMatch({ mode: 3, seed: 42, cars: ['supercar', 'buggy'] });
  go(m);
  for (let t = 0; t < seconds && m.state !== 'over'; t += 1 / 120) {
    const events = step(m, 1 / 120, [botInput(m, 0, 1 / 120), botInput(m, 1, 1 / 120)]);
    onStep(m, events, t);
    if (m.state === 'goal') { afterGoal(m); if (m.state !== 'over') go(m); }
  }
  return m;
}

test('Snapshots of a real match fit the room message size and read back the same', () => {
  let biggest = 0, checked = 0, events = [];
  const kinds = new Set();
  const m = match(240, (m, stepEvents, t) => {
    events.push(...stepEvents);
    if (Math.round(t * 120) % 6) return;
    const text = wire(packBallSnapshot(m, events));
    events = [];
    biggest = Math.max(biggest, text.length);
    assert.ok(text.length <= 2048, 'snapshot at ' + t.toFixed(2) + ' s is ' + text.length + ' bytes');
    assert.equal(readGroup(text)?.data.t, 'snap');
    const back = readBallSnapshot(JSON.parse(text).data);
    assert.ok(back, 'snapshot at ' + t.toFixed(2) + ' s reads back');
    for (const e of back.events) kinds.add(e.type);
    assert.ok(Math.abs(back.ball.x - m.ball.x) < .02);
    m.cars.forEach((c, i) => assert.ok(Math.abs(back.cars[i].z - c.z) < .02));
    assert.deepEqual(back.score, m.score);
    checked++;
  });
  assert.ok(checked > 300);
  assert.ok(biggest < MAX_GROUP_BYTES);
  assert.ok(m.score[0] + m.score[1] > 0, 'the bots scored');
  for (const type of ['hit', 'goal']) assert.ok(kinds.has(type), 'saw ' + type + ' events');
});

test('A busy moment keeps the goal, and bad snapshots are refused', () => {
  const m = makeMatch({ seed: 3 });
  const noise = Array.from({ length: 30 }, (_, i) => ({ type: 'bounce', strength: i }));
  const rows = packEvents([...noise, { type: 'goal', team: 1, own: false }]);
  assert.ok(rows.length <= MAX_EVENTS);
  assert.ok(readEvents(rows).some(e => e.type === 'goal' && e.team === 1));
  const snap = packBallSnapshot(m, []);
  assert.ok(readBallSnapshot(snap));
  assert.equal(readBallSnapshot({ ...snap, b: [1, 2] }), null);
  assert.equal(readBallSnapshot({ ...snap, score: [1] }), null);
  assert.equal(readBallSnapshot({ ...snap, state: 9 }), null);
  const bad = JSON.parse(JSON.stringify(snap));
  bad.c[0][0] = 1e9;
  assert.equal(readBallSnapshot(bad), null);
});

test('The guest sees itself as the blue car driving at the far goal', () => {
  const m = makeMatch({ seed: 3, cars: ['classic', 'muscle'] });
  m.ball.x = 3; m.ball.z = 10; m.ball.vz = 5;
  m.cars[0].x = -4; m.cars[0].z = -20; m.cars[0].yaw = 0;
  m.cars[1].x = 2; m.cars[1].z = 18; m.cars[1].yaw = Math.PI;
  m.score = [2, 1];
  const seen = mirrorSnapshot(readBallSnapshot(packBallSnapshot(m, [{ type: 'goal', team: 0, own: false }, { type: 'end', winner: 1 }])));
  assert.deepEqual(seen.score, [1, 2]);
  assert.ok(Math.abs(seen.ball.x + 3) < .01 && Math.abs(seen.ball.z + 10) < .01 && seen.ball.vz < 0);
  assert.ok(Math.abs(seen.cars[0].x + 2) < .01 && Math.abs(seen.cars[0].z + 18) < .01);
  assert.ok(Math.abs(Math.cos(seen.cars[0].yaw) - 1) < .01, 'the guest car faces the same way as the host car does');
  assert.equal(seen.events[0].team, 1, 'the host scoring is the other team on the guest screen');
  assert.equal(seen.events[1].winner, 0);
  assert.equal(mirrorEvent({ type: 'end', winner: DRAW }).winner, DRAW);
});
