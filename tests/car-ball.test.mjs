import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  BALL, BLAST, CAR, DRAW, FIELD, MATCH_SECONDS, MODES, OVERTIME_CAP, VEHICLES,
  afterGoal, blast, botInput, closestOnCar, difficulty, forward, go, goalSide, kickoff, makeMatch, step, superKick, vehicleStats,
} from '../sidecars/car-ball/logic.mjs';

const DT = 1 / 120;
function run(match, seconds, inputs = () => [{}, {}]) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) events.push(...step(match, DT, inputs(i)));
  return events;
}
/** A match in play with both cars parked out of the way, so a test can move the ball alone. */
function quiet(opts = {}) {
  const match = makeMatch({ seed: 3, ...opts });
  go(match);
  Object.assign(match.cars[0], { x: -15, z: -20 });
  Object.assign(match.cars[1], { x: 15, z: 20 });
  return match;
}

test('modes, difficulty, and a fresh match', () => {
  assert.equal(MODES.length, 3);
  assert.deepEqual([difficulty(0), difficulty(2), difficulty(9), difficulty('x')], [1, 2, 3, 1]);
  // Easy's rival is slower and never boosts or jumps; the harder ones do.
  assert.ok(MODES[0].speed < MODES[1].speed && MODES[1].speed <= MODES[2].speed);
  assert.equal(MODES[0].boost, false);
  assert.ok(MODES[1].boost && MODES[2].jump);
  const match = makeMatch({ mode: 2 });
  assert.equal(match.state, 'kickoff');
  assert.equal(match.clock, MATCH_SECONDS);
  assert.deepEqual(match.score, [0, 0]);
  assert.equal(match.ball.y, BALL.r);
  // The two cars start on opposite halves, facing the ball.
  const [a, b] = match.cars;
  assert.ok(a.z < 0 && b.z > 0);
  for (const car of match.cars) {
    const [fx, fz] = forward(car.yaw);
    assert.ok(fx * -car.x + fz * -car.z > 0.99 * Math.hypot(car.x, car.z));
    assert.equal(car.super, false);
  }
  // Without a pick, you drive the buggy and the rival the sports car.
  assert.deepEqual(match.cars.map(c => c.id), ['buggy', 'sports']);
});

test('the cars come from the Mega Ramp garage, and faster ones really are faster', () => {
  assert.deepEqual(VEHICLES.map(v => v.id), ['classic', 'luxury-suv', 'sports', 'supercar', 'muscle', 'buggy']);
  assert.deepEqual(vehicleStats('classic'), { id: 'classic', speedK: 1, turnK: 1 });
  assert.ok(vehicleStats('supercar').speedK > vehicleStats('sports').speedK);
  assert.equal(vehicleStats('no-such-car').id, 'classic');
  const tops = {};
  for (const id of ['classic', 'supercar']) {
    const match = makeMatch({ seed: 3, cars: [id, 'buggy'] });
    go(match);
    const car = Object.assign(match.cars[0], { x: 0, z: -30, yaw: 0 });
    run(match, 3, () => { car.z = -30; car.x = 0; return [{ throttle: 1 }, {}]; });
    tops[id] = Math.hypot(car.vx, car.vz);
  }
  assert.ok(tops.supercar > tops.classic + 1, JSON.stringify(tops));
});

test('nothing moves until the kickoff count ends', () => {
  const match = makeMatch();
  const z = match.cars[0].z;
  assert.deepEqual(run(match, 1, () => [{ throttle: 1 }, { throttle: 1 }]), []);
  assert.equal(match.cars[0].z, z);
  go(match);
  run(match, .5, () => [{ throttle: 1 }, {}]);
  assert.ok(match.cars[0].z > z);
});

test('a car drives, steers, brakes, backs up, and keeps to its top speed', () => {
  const match = quiet({ cars: ['classic', 'buggy'] });
  const car = Object.assign(match.cars[0], { x: 0, z: -20, yaw: 0 });
  match.ball.x = 15;
  // Keep the car in one place so it never reaches a wall; only its speed builds.
  run(match, 4, () => { car.z = -20; return [{ throttle: 1 }, {}]; });
  const speed = Math.hypot(car.vx, car.vz);
  assert.ok(speed > CAR.max * .9 && speed <= CAR.max + 1e-9, 'top speed ' + speed);
  // Steering right turns the car toward -x (a camera behind it sees +x on its left).
  Object.assign(car, { x: 0, z: -20, yaw: 0, vx: 0, vz: 10 });
  run(match, .3, () => [{ throttle: 1, steer: 1 }, {}]);
  assert.ok(car.yaw < 0 && car.vx < 0);
  // Brake to a stop, then back up.
  Object.assign(car, { x: 0, z: -20, yaw: 0, vx: 0, vz: 12 });
  run(match, 2, () => [{ throttle: -1 }, {}]);
  assert.ok(car.vz < 0 && car.vz >= -CAR.reverse - 1e-9);
});

test('boost goes past top speed and never runs out', () => {
  const match = quiet({ cars: ['classic', 'buggy'] });
  const car = Object.assign(match.cars[0], { x: 0, z: -24, yaw: 0 });
  run(match, 6, () => { car.z = -20; return [{ throttle: 1, boost: true }, {}]; });
  assert.ok(car.boosting);
  assert.ok(Math.hypot(car.vx, car.vz) > CAR.max + 1);
  assert.ok(Math.hypot(car.vx, car.vz) <= CAR.boostMax + 1e-6);
  // A blast tumble stops the boost until the car lands.
  car.tumble = 1;
  run(match, .05, () => [{ throttle: 1, boost: true }, {}]);
  assert.equal(car.boosting, false);
});

test('a flip dashes the way you steer, and a second jump flips too', () => {
  const ahead = quiet({ cars: ['classic', 'buggy'] });
  const car = Object.assign(ahead.cars[0], { x: 0, z: -20, yaw: 0, vx: 0, vz: 0 });
  const events = run(ahead, .05, i => [{ flip: i === 0, throttle: 1 }, {}]);
  assert.ok(events.some(e => e.type === 'flip' && e.who === 0));
  assert.ok(car.vz >= CAR.dodge - .5 && Math.abs(car.vx) < .5, car.vx + ',' + car.vz);
  assert.ok(car.flip > 0 && car.flipF === 1);
  // Steering right while facing +z dashes toward -x (screen right).
  const side = quiet();
  const c2 = Object.assign(side.cars[0], { x: 0, z: -20, yaw: 0, vx: 0, vz: 0 });
  run(side, .05, i => [{ flip: i === 0, steer: 1 }, {}]);
  assert.ok(c2.vx < -CAR.dodge + .5 && Math.abs(c2.vz) < .5, c2.vx + ',' + c2.vz);
  // Jump, then jump again with a direction: a flip. With no direction: a higher double jump.
  const two = quiet();
  const c3 = Object.assign(two.cars[0], { x: 0, z: -20, yaw: 0, vx: 0, vz: 0 });
  const flips = run(two, .4, i => [{ jump: i === 0 || i === 30, throttle: i === 30 ? 1 : 0 }, {}]);
  assert.ok(flips.some(e => e.type === 'flip'));
  assert.ok(c3.vz > CAR.dodge - 1);
  const dbl = quiet();
  const dEvents = run(dbl, .4, i => [{ jump: i === 0 || i === 30 }, {}]);
  assert.ok(dEvents.some(e => e.type === 'jump' && e.double));
  assert.ok(!dEvents.some(e => e.type === 'flip'));
  // Only one flip per jump, and it has to come soon after leaving the ground.
  const once = quiet();
  const onceEvents = run(once, .6, i => [{ jump: i === 0 || i === 20 || i === 40, throttle: 1 }, {}]);
  assert.equal(onceEvents.filter(e => e.type === 'flip').length, 1);
});

test('flipping into the ball hits harder, and a super kick hits hardest once', () => {
  function shot(input, prep = () => {}) {
    const match = quiet({ cars: ['classic', 'buggy'] });
    Object.assign(match.cars[0], { x: 0, z: -6.5, yaw: 0, vx: 0, vz: 12 });
    prep(match);
    const events = run(match, .35, i => [{ throttle: 1, ...(i === 0 ? input : {}) }, {}]);
    return { match, speed: Math.hypot(match.ball.vx, match.ball.vy, match.ball.vz), hit: events.find(e => e.type === 'hit') };
  }
  const plain = shot({});
  const flip = shot({ flip: true });
  const zap = shot({}, m => superKick(m, 0));
  assert.ok(plain.hit && flip.hit && zap.hit);
  assert.ok(flip.hit.flip, 'the flip hit is marked');
  assert.ok(flip.speed > plain.speed * 1.2, flip.speed + ' vs ' + plain.speed);
  assert.ok(zap.hit.super && zap.speed > plain.speed * 1.4, zap.speed + ' vs ' + plain.speed);
  assert.equal(zap.match.cars[0].super, false, 'the super kick is used up');
  // A super kick waits through kickoffs until it is used.
  const match = makeMatch();
  superKick(match, 0);
  kickoff(match);
  assert.equal(match.cars[0].super, true);
  assert.equal(match.cars[1].super, false);
});

test('a goal blast throws every car away from the ball and tumbles it', () => {
  const match = quiet();
  Object.assign(match.ball, { x: 0, y: BALL.r, z: 30 });
  Object.assign(match.cars[0], { x: 0, z: 24, vx: 0, vy: 0, vz: 10, ground: true });
  Object.assign(match.cars[1], { x: 10, z: -10, vx: 0, vy: 0, vz: 0, ground: true });
  const events = blast(match);
  assert.equal(events[0].type, 'blast');
  const [near, far] = match.cars;
  assert.ok(near.vz < -BLAST.push * .5, 'near car thrown back ' + near.vz);
  assert.ok(far.vz < 0 && far.vx > 0, 'far car thrown away too');
  assert.ok(Math.hypot(near.vx, near.vz) > Math.hypot(far.vx, far.vz), 'closer cars fly further');
  for (const car of match.cars) {
    assert.ok(car.vy > 0 && car.tumble > 0 && !car.ground);
  }
  // In a real goal the blast comes with it, and the cars land before the next kickoff.
  const g = quiet();
  Object.assign(g.ball, { x: 0, y: BALL.r, z: FIELD.halfL - 1, vx: 0, vy: 0, vz: 25 });
  const goalEvents = run(g, .5);
  assert.ok(goalEvents.some(e => e.type === 'goal') && goalEvents.some(e => e.type === 'blast'));
  run(g, 3);
  for (const car of g.cars) {
    assert.ok(car.ground && car.tumble === 0);
    assert.ok(Math.abs(car.x) <= FIELD.halfW && Math.abs(car.z) <= FIELD.halfL + 1e-6);
  }
});

test('jumping leaves the ground and lands again', () => {
  const match = quiet();
  const car = match.cars[0];
  const events = run(match, 2, i => [{ jump: i === 0 }, {}]);
  assert.ok(events.some(e => e.type === 'jump'));
  assert.equal(car.ground, true);
  assert.equal(car.y, 0);
  const peak = quiet();
  let top = 0;
  for (let i = 0; i < 120; i++) { step(peak, DT, [{ jump: i === 0 }, {}]); top = Math.max(top, peak.cars[0].y); }
  assert.ok(top > 1.4 && top < 2.2, 'jump height ' + top);
});

test('the ball bounces, rolls to a stop, and stays inside the walls', () => {
  const match = quiet();
  Object.assign(match.ball, { x: 0, y: 8, z: 0 });
  const events = run(match, 1.2);
  assert.ok(events.some(e => e.type === 'bounce'));
  Object.assign(match.ball, { x: 0, y: BALL.r, z: 0, vx: 30, vy: 0, vz: 12 });
  for (let i = 0; i < 2400; i++) {
    step(match, DT, [{}, {}]);
    const b = match.ball;
    assert.ok(Math.abs(b.x) <= FIELD.halfW - BALL.r + 1e-6);
    assert.ok(b.y >= BALL.r - 1e-6 && b.y <= FIELD.wallH - BALL.r + 1e-6);
    assert.ok(Math.abs(b.x) + Math.abs(b.z) <= FIELD.halfW + FIELD.halfL - FIELD.corner + 1e-6);
    if (match.state !== 'play') break;
  }
});

test('driving into the ball knocks it forward', () => {
  const match = quiet();
  Object.assign(match.cars[0], { x: 0, z: -8, yaw: 0, vx: 0, vz: 15 });
  const events = run(match, .6, () => [{ throttle: 1 }, {}]);
  const hit = events.find(e => e.type === 'hit');
  assert.ok(hit && hit.who === 0);
  assert.ok(match.ball.vz > 10, 'ball speed ' + match.ball.vz);
  assert.equal(match.lastTouch, 0);
  // The car's hit box turns with it.
  const car = { x: 0, y: 0, z: 0, yaw: Math.PI / 2 };
  const p = closestOnCar(car, { x: 10, y: 1, z: 0 });
  assert.ok(Math.abs(p.x - CAR.hz) < 1e-9 && Math.abs(p.z) < 1e-9);
});

test('a goal scores for the attacking team, then the next kickoff lines up', () => {
  const match = quiet();
  assert.equal(goalSide({ x: 0, z: FIELD.halfL + BALL.r + .1 }), 1);
  assert.equal(goalSide({ x: 0, z: 0 }), 0);
  // The learner (team 0) attacks +z.
  Object.assign(match.ball, { x: 0, y: BALL.r, z: FIELD.halfL - 3, vx: 0, vy: 0, vz: 20 });
  const events = run(match, 1);
  const goal = events.find(e => e.type === 'goal');
  assert.ok(goal);
  assert.equal(goal.team, 0);
  assert.deepEqual(match.score, [1, 0]);
  assert.equal(match.state, 'goal');
  assert.equal(events.filter(e => e.type === 'goal').length, 1);
  // The ball can't sneak in over the crossbar: it hits the wall above it.
  const high = quiet();
  Object.assign(high.ball, { x: 0, y: FIELD.goalH + BALL.r + 1, z: FIELD.halfL - 4, vx: 0, vy: 0, vz: 20 });
  assert.ok(!run(high, .6).some(e => e.type === 'goal'));
  assert.ok(high.ball.vz < 0);
  afterGoal(match);
  assert.equal(match.state, 'kickoff');
  assert.equal(match.ball.x, 0);
  assert.equal(match.ball.z, 0);
  // The bot scores in the other end.
  go(match);
  Object.assign(match.ball, { x: 0, y: BALL.r, z: -FIELD.halfL + 3, vx: 0, vy: 0, vz: -20 });
  assert.equal(run(match, 1).find(e => e.type === 'goal').team, 1);
  assert.deepEqual(match.score, [1, 1]);
});

test('the clock ends the match; a tie goes to overtime, where the next goal wins or time runs out', () => {
  const win = quiet({ seconds: 1 });
  win.score = [2, 1];
  const end = run(win, 1.2).find(e => e.type === 'end');
  assert.equal(end.winner, 0);
  assert.equal(win.state, 'over');
  assert.deepEqual(run(win, 1, () => [{ throttle: 1 }, {}]), []);

  const tie = quiet({ seconds: 1 });
  assert.ok(run(tie, 1.2).some(e => e.type === 'overtime'));
  assert.equal(tie.state, 'play');
  assert.ok(tie.overtime > 0);
  Object.assign(tie.ball, { x: 0, y: BALL.r, z: -FIELD.halfL + 3, vx: 0, vy: 0, vz: -20 });
  const events = run(tie, 1);
  assert.equal(events.find(e => e.type === 'end').winner, 1);
  afterGoal(tie);
  assert.equal(tie.state, 'over');

  const long = quiet({ seconds: 1 });
  run(long, 1 + OVERTIME_CAP + .5);
  assert.equal(long.state, 'over');
  assert.equal(long.winner, DRAW);
  kickoff(long);
  assert.equal(long.state, 'over');
});

test('bot input stays in range, and bot matches finish with goals', () => {
  for (const mode of [1, 2, 3]) {
    let goals = 0;
    for (const seed of [1, 2]) {
      const match = makeMatch({ mode, seed, cars: [VEHICLES[seed].id, VEHICLES[mode + 2].id] });
      go(match);
      let wait = 0;
      for (let t = 0; t < 400 && match.state !== 'over'; t += DT) {
        if (match.state === 'goal' && (wait += DT) > 1) { afterGoal(match); go(match); wait = 0; }
        const inputs = [botInput(match, 0, DT), botInput(match, 1, DT)];
        for (const input of inputs) {
          assert.ok(Math.abs(input.throttle) <= 1 && Math.abs(input.steer) <= 1);
          if (!MODES[mode - 1].boost) assert.equal(input.boost, false);
          if (!MODES[mode - 1].jump) assert.equal(input.jump, false);
          if (!MODES[mode - 1].flip) assert.ok(!input.flip);
        }
        step(match, DT, inputs);
      }
      assert.equal(match.state, 'over', 'mode ' + mode + ' seed ' + seed);
      goals += match.score[0] + match.score[1];
    }
    assert.ok(goals >= 1, 'mode ' + mode + ' scored ' + goals);
  }
});

test('the shelf, controller, speech, discovery, and offline bundle include Boost ball', () => {
  const spec = sidecarGame('car-ball');
  assert.equal(spec.shelf, 'drive-fly-aim');
  assert.equal(spec.banks, true);
  assert.ok(sidecarArcadeIds().includes(spec.id));
  assert.equal(contextFor(spec.id), 'gameHost');
  assert.ok(GAME_ADDED['car-ball']);
  const root = new URL('../', import.meta.url);
  // lib/pad.js must leave Boost ball alone: it reads the triggers and stick itself.
  assert.match(readFileSync(new URL('lib/pad.js', root), 'utf8'), /path\.includes\('\/car-ball\/'\)/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/car-ball/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'car-ball.css', 'game.mjs', 'logic.mjs', 'view.mjs']) {
    assert.ok(files['./sidecars/car-ball/' + path], path);
  }
  // The car bodies and the garage list come from Mega Ramp, so those files have to be in the offline bundle too.
  assert.ok(files['./sidecars/sketchbook/garage-models.mjs']);
  assert.ok(files['./sidecars/sketchbook/garage.mjs']);
  assert.ok(files['./icons/gameplay/car-ball.jpg']);
  const docker = readFileSync(new URL('Dockerfile', root), 'utf8');
  assert.match(docker, /COPY sidecars\/car-ball /);
});
