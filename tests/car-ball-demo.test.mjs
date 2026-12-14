import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, DEMO, blast, go, kickoff, makeMatch, step } from '../sidecars/car-ball/logic.mjs';
import { mirrorSnapshot, packBallSnapshot, readBallSnapshot } from '../sidecars/car-ball/friends.mjs';

const DT = 1 / 120;
/** Car 0 boosting along +z toward car 1, parked ahead of it, with the ball out of the way. */
function ram({ speed = CAR.boostMax, boost = true, gap = 4 } = {}) {
  const match = makeMatch({ seed: 5, cars: ['sports', 'sports'] });
  go(match);
  Object.assign(match.ball, { x: 18, z: 0 });
  Object.assign(match.cars[0], { x: 0, z: -gap, yaw: 0, vx: 0, vz: speed * match.cars[0].speedK });
  Object.assign(match.cars[1], { x: 0, z: 0, yaw: Math.PI, vx: 0, vz: 0 });
  return match;
}
const drive = (match, seconds, input) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) events.push(...step(match, DT, [input, {}]));
  return events;
};

test('Boost ball: a full-speed boosted crash into the other car blows it up', () => {
  const match = ram();
  const events = drive(match, 0.3, { throttle: 1, boost: true });
  const boom = events.find(e => e.type === 'demo');
  assert.ok(boom, 'a demolition happened');
  assert.equal(boom.who, 1);
  assert.equal(boom.by, 0);
  assert.ok(match.cars[1].demo > 0, 'the rammed car is out for a moment');
  // The rammer keeps driving; the other car does not move or touch anything while it is out.
  const where = { x: match.cars[1].x, z: match.cars[1].z };
  drive(match, 0.5, { throttle: 1, boost: true });
  assert.deepEqual({ x: match.cars[1].x, z: match.cars[1].z }, where);
});

test('Boost ball: an ordinary bump, or a fast one without boost, is only a bump', () => {
  const slow = ram({ speed: CAR.max * 0.9 });
  const a = drive(slow, 0.4, { throttle: 1, boost: false });
  assert.ok(!a.some(e => e.type === 'demo'));
  assert.ok(a.some(e => e.type === 'bump'));
  assert.equal(slow.cars[1].demo, 0);
  // Boosting but still slow (just started): no boom.
  const start = ram({ speed: 6, gap: 3 });
  assert.ok(!drive(start, 0.15, { throttle: 1, boost: true }).some(e => e.type === 'demo'));
  // Fast with boost but only grazing past from the side: no boom.
  const side = ram();
  Object.assign(side.cars[0], { x: 0, z: 0, vx: 0, vz: CAR.boostMax });
  Object.assign(side.cars[1], { x: CAR.radius * 1.9, z: 0.4 });
  assert.ok(!drive(side, 0.05, { throttle: 1, boost: true }).some(e => e.type === 'demo'));
});

test('Boost ball: the exploded car comes back on its own side, and the other keeps playing', () => {
  const match = ram();
  drive(match, 0.3, { throttle: 1, boost: true });
  assert.ok(match.cars[1].demo > 0);
  const events = drive(match, DEMO.respawn + 0.1, {});
  const back = events.find(e => e.type === 'respawn');
  assert.ok(back);
  assert.equal(back.who, 1);
  const car = match.cars[1];
  assert.equal(car.demo, 0);
  // Car 1 (team 1) defends the +z goal, so it comes back at +z, facing the field.
  assert.equal(car.z, DEMO.spawnZ);
  assert.ok(Math.abs(Math.cos(car.yaw) + 1) < 1e-9);
  assert.equal(match.state, 'play');
  // The other way round: car 0 comes back at -z facing +z.
  const other = makeMatch({ seed: 2 });
  go(other);
  other.cars[0].demo = DT / 2;
  step(other, DT, [{}, {}]);
  assert.equal(other.cars[0].z, -DEMO.spawnZ);
  assert.equal(other.cars[0].yaw, 0);
});

test('Boost ball: a blown-up car is skipped by the goal blast and put back at kickoff', () => {
  const match = ram();
  drive(match, 0.3, { throttle: 1, boost: true });
  const was = { ...match.cars[1] };
  blast(match);
  assert.equal(match.cars[1].vy, was.vy);
  kickoff(match);
  assert.equal(match.cars[1].demo, 0);
});

test('Boost ball: a friend sees the boom and the car disappear and come back', () => {
  const match = ram();
  const events = drive(match, 0.3, { throttle: 1, boost: true });
  const snap = readBallSnapshot(JSON.parse(JSON.stringify(packBallSnapshot(match, events))));
  assert.ok(snap);
  assert.ok(snap.cars[1].demo > 0);
  const boom = snap.events.find(e => e.type === 'demo');
  assert.deepEqual([boom.who, boom.by], [1, 0]);
  // On the friend's screen the cars swap: the friend's own car blew up.
  const mine = mirrorSnapshot(snap);
  assert.ok(mine.cars[0].demo > 0);
  assert.deepEqual([mine.events.find(e => e.type === 'demo').who, mine.events.find(e => e.type === 'demo').by], [0, 1]);
  const later = drive(match, DEMO.respawn + 0.1, {});
  const snap2 = readBallSnapshot(JSON.parse(JSON.stringify(packBallSnapshot(match, later))));
  assert.equal(snap2.cars[1].demo, 0);
  assert.ok(snap2.events.some(e => e.type === 'respawn' && e.who === 1));
});
