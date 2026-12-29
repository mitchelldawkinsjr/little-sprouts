import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sidecarAlone, sidecarArcadeIds, sidecarGame, padMapFor } from '../lib/sidecar.js';
import { GAME_ADDED, NEW_GAMES } from '../lib/game-discovery.mjs';
import { contextFor } from '../lib/speech-core.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  BED_H, BOSS_FAR, CHASE_START, FIRST_GATE, FLOWERS, FLY_H, GATE_GAP, GATE_LEAD, GATE_WAIT, GOALS, LANE, LEVEL_POINTS, MAX_HEARTS, PACES, PIECE_NAMES, PLACES, POWERS, POWER_IDS, RAMP,
  addPiece, bossGap, floorAt, givePower, jump, makeRng, makeRun, markGate, moveBody, openGates, pace, placeAt, readSave, recordRun, skipGates, slide,
  speedAt, speedLevel, spotOf, statOf, steer, stepRun, touching,
} from '../sidecars/sprout-scamper/logic.mjs';
import { SWIPE, TAP, TURN, makeSwipes } from '../sidecars/sprout-scamper/swipe.mjs';

const root = new URL('../', import.meta.url);
const go = (run, seconds, each) => {
  const seen = [];
  for (let t = 0; t < seconds; t += 1 / 60) { each?.(run); seen.push(...stepRun(run, 1 / 60)); }
  return seen;
};
/** A run with nothing on the path but what the test puts there. */
const empty = (more = {}) => Object.assign(makeRun({ rng: makeRng(5), ...more }), { nextRow: Infinity, nextGift: Infinity, v: 7 });
const add = (run, kind, lane, at, more = {}) => {
  const o = { id: ++run.serial, kind, lane, at, look: 0, born: 0, hit: false, ...more };
  run.obs.push(o);
  return o;
};
const types = events => events.map(e => e.type);

/**
 * Look for a way through a stretch of path with no bump at all, by a player who presses at most one
 * thing every quarter of a second. Uses the game's own steps and hit test. `points` says what the score
 * is at each distance, since the score sets the speed.
 */
function wayThrough(obs, from, to, mode, points, press = 0.25) {
  const start = { distance: from, b: { lane: 0, x: 0, y: 0, vy: 0, slide: 0, hop: 0 } };
  let front = [-1, 0, 1].map(lane => ({ distance: from, b: { ...start.b, lane, x: lane * LANE } }));
  const near = obs.map(o => o);
  while (front.length) {
    const next = new Map();
    for (const s of front) {
      if (s.distance >= to) return true;
      for (const act of ['', 'left', 'right', 'jump', 'slide']) {
        const run = { over: false, puff: 0, quiz: null, obs: near, distance: s.distance, body: { ...s.b }, stats: { jumps: 0, slides: 0 } };
        if (act === 'left' || act === 'right') { if (steer(run, act === 'left' ? -1 : 1) !== 'steer') continue; }
        else if (act === 'jump') { if (!jump(run)) continue; }
        else if (act === 'slide' && !slide(run)) continue;
        let ok = true;
        for (let t = 0; t < press - 1e-9 && ok; t += 1 / 60) {
          const ahead = run.distance + speedAt(points(run.distance), mode) / 60;
          const move = moveBody(run.body, near, run.distance, ahead, 1 / 60);
          run.distance = ahead;
          ok = !move.wall && !touching(run.body, near, ahead);
        }
        if (!ok) continue;
        const b = run.body;
        next.set([b.lane, b.x.toFixed(1), b.y.toFixed(1), b.vy.toFixed(0), b.slide.toFixed(1)].join(), { distance: run.distance, b });
      }
    }
    front = [...next.values()];
  }
  return false;
}

test('every piece of path can be run without a bump, at every pace', () => {
  for (const mode of [1, 2, 3]) {
    for (const name of PIECE_NAMES) {
      for (let seed = 1; seed <= 25; seed++) {
        for (const score of [0, 700, 1500, 9000]) {
          const at = 100;
          const run = Object.assign(makeRun({ mode, rng: makeRng(seed * 31 + score) }), { distance: 28, points: score });
          const end = addPiece(run, name, at, score < 100 ? 0 : 2);
          // The buddy may come by with hardly a dewdrop, or with all of them in the sunshine.
          for (const each of [1, 4.6]) {
            assert.ok(wayThrough(run.obs, at - 22, end + 6, mode, d => score + (d - 28) * each), `${name} at pace ${mode}, seed ${seed}, ${score} points`);
          }
        }
      }
    }
  }
});

test('long runs always leave a way through', () => {
  for (const mode of [1, 2, 3]) {
    for (let seed = 1; seed <= 6; seed++) {
      const run = makeRun({ mode, rng: makeRng(seed * 977) });
      const all = new Map();
      // Lay the whole path the way the game does, a view ahead at a time.
      while (run.distance < 1500) {
        run.distance += 40;
        run.points = run.distance * 2;
        run.body.lane = 0;
        run.grace = 99;
        stepRun(run, 1 / 120);
        run.grace = 99;
        for (const o of run.obs) all.set(o.id, { ...o, hit: false });
      }
      const obs = [...all.values()].sort((a, b) => a.at - b.at);
      assert.ok(obs.length > 60, 'a real path');
      // Check it in overlapping stretches, so one search never carries the whole run.
      for (let from = 5; from < 1400; from += 120) {
        const part = obs.filter(o => o.at + (o.len || 0) > from - 4 && o.at < from + 190);
        const free = !part.some(o => o.at - RAMP < from + 6 && o.at + (o.len || 0) > from - 6);
        if (free) assert.ok(wayThrough(part, from, from + 130, mode, d => d * 2), `pace ${mode}, seed ${seed}, from ${from} m`);
      }
    }
  }
});

test('the buddy keeps to three lanes, hops, slides, and drops fast from the air', () => {
  const run = empty();
  assert.equal(steer(run, -1), 'steer');
  assert.equal(steer(run, -1), '', 'no fourth lane');
  go(run, 0.4);
  assert.equal(run.body.x, -LANE);
  assert.ok(jump(run));
  go(run, 0.3);
  assert.ok(run.body.y > 1.4);
  assert.equal(jump(run), false, 'no second hop in the air');
  assert.ok(slide(run));
  go(run, 0.15);
  assert.equal(run.body.y, 0);
  assert.ok(run.body.slide > 0, 'still low after landing');
  go(run, 0.8);
  assert.equal(run.body.slide, 0);
  // A hop pressed a moment too early still happens on landing.
  jump(run);
  go(run, 0.64);
  assert.equal(jump(run), false);
  assert.ok(types(go(run, 0.12)).includes('jump'));
});

test('pots are hopped, vine arches are slid under, hay is gone round', () => {
  const meet = (kind, act) => {
    const run = empty();
    add(run, kind, 0, 6);
    let done = false;
    return types(go(run, 1.6, r => { if (!done && r.distance > 3.6) { done = true; act?.(r); } }));
  };
  assert.ok(meet('low').includes('bump'));
  assert.ok(!meet('low', jump).includes('bump'));
  assert.ok(meet('high').includes('bump'));
  assert.ok(meet('high', jump).includes('bump'));
  assert.ok(!meet('high', slide).includes('bump'));
  assert.ok(meet('tall', jump).includes('bump'));
  assert.ok(meet('tall', slide).includes('bump'));
  assert.ok(!meet('tall', r => steer(r, 1)).includes('bump'));
});

test('a planter box: the ramp leads up, the side turns the buddy back, and its front gives a boost', () => {
  const run = empty();
  add(run, 'bed', 0, 10, { len: 12, ramp: true });
  assert.equal(floorAt(run.obs, 0, 10 - RAMP / 2).toFixed(2), (BED_H / 2).toFixed(2));
  assert.deepEqual(types(go(run, 2)).filter(t => t === 'bump'), []);
  assert.equal(run.body.y, BED_H);
  assert.equal(run.stats.beds, 1);
  go(run, 2);
  assert.equal(run.body.y, 0);

  const side = empty();
  add(side, 'bed', 1, 4, { len: 14, ramp: false });
  go(side, 1);
  assert.equal(steer(side, 1), 'nudge');
  assert.equal(side.body.lane, 0);
  assert.equal(side.hearts, MAX_HEARTS, 'a nudge costs nothing');

  const front = empty();
  add(front, 'bed', 0, 6, { len: 14, ramp: false });
  assert.ok(types(go(front, 2)).includes('bump'));
  assert.equal(front.hearts, MAX_HEARTS - 1);
  assert.equal(front.body.y, BED_H, 'up on the box, never stuck in it');
});

test('three bumps end the run kindly, one mistake costs one heart, and a bubble takes a bump', () => {
  const run = empty();
  for (const at of [6, 7.4, 30, 54]) add(run, 'tall', 0, at);
  run.bubble = true;
  add(run, 'low', 0, 1);
  const seen = types(go(run, 14));
  assert.equal(seen.filter(t => t === 'popped').length, 1);
  assert.equal(seen.filter(t => t === 'bump').length, 3, 'the second hay stack right behind the first one is forgiven');
  assert.equal(seen.at(-1), 'over');
  assert.equal(run.hearts, 0);
  const at = run.distance;
  assert.deepEqual(stepRun(run, 0.1), []);
  assert.equal(run.distance, at);
  assert.equal(steer(run, 1), '');
});

test('pumpkins roll to the buddy, and wait when the run waits', () => {
  const o = { kind: 'pumpkin', lane: 0, at: 60 };
  assert.equal(spotOf(o, 10), 60);
  assert.ok(spotOf(o, 40) < 56);
  assert.equal(spotOf(o, 40), spotOf(o, 40));
});

test('power-ups: bees fetch from every lane, sunshine doubles, the puff floats and lands softly', () => {
  const near = kind => {
    const run = empty();
    if (kind) givePower(run, kind);
    for (let i = 0; i < 6; i++) run.drops.push({ id: 900 + i, lane: 1, at: 4 + i, y: 0.55, born: 0, taken: false });
    go(run, 2);
    return run;
  };
  assert.equal(near('').stats.drops, 0);
  assert.equal(near('bees').stats.drops, 6);
  const plain = near('');
  const sunny = near('sun');
  assert.ok(sunny.points > plain.points * 1.9);

  const run = empty();
  for (let at = 6; at < 200; at += 9) for (const lane of [-1, 0, 1]) add(run, 'tall', lane, at);
  givePower(run, 'puff');
  const seen = types(go(run, POWERS.puff.time + 0.05));
  assert.ok(run.body.y > FLY_H - 0.3);
  assert.equal(run.hearts, MAX_HEARTS);
  assert.ok(seen.includes('down'));
  assert.ok(run.stats.drops > 0, 'there is a trail in the air');
  for (const k of POWER_IDS) assert.ok(POWERS[k].name && POWERS[k].icon && POWERS[k].note);
});

const choices = n => Array.from({ length: n }, (_, index) => ({ index, label: 'c' + index, ok: index === 1 }));
/** Run up to the first question, with a clear path. */
function atQuestion(seed = 3) {
  const run = makeRun({ learning: true, rng: makeRng(seed) });
  let seen = [];
  for (let i = 0; i < 60 * 60 && !seen.includes('gate'); i++) { run.grace = 9; seen = types(stepRun(run, 1 / 60)); }
  run.grace = 0;
  assert.ok(seen.includes('gate'));
  return run;
}

test('questions put one answer in each lane on a clear path, and never more than three', () => {
  for (let seed = 1; seed < 30; seed++) {
    const run = atQuestion(seed);
    assert.ok(run.distance >= FIRST_GATE);
    assert.equal(run.obs.filter(o => o.at + (o.len || 0) > run.distance + 1).length, 0, 'nothing to dodge while reading');
    assert.ok(openGates(run, choices(5)));
    assert.deepEqual(run.quiz.gates.map(g => g.lane).sort(), [-1, 0, 1].sort());
    assert.equal(run.quiz.gates.filter(g => g.ok).length, 1);
    const two = atQuestion(seed);
    openGates(two, choices(2));
    assert.deepEqual(two.quiz.gates.map(g => g.lane), [-1, 1], 'two answers: the learner has to pick a side');
  }
  assert.equal(openGates(makeRun(), [{ index: 0, ok: false }]), false);
});

test('the buddy waits in front of the gates until the learner picks', () => {
  const run = atQuestion();
  openGates(run, choices(3));
  const at = run.quiz.at;
  assert.ok(!types(go(run, 40)).includes('pick'), 'a learner who needs time is never marked wrong');
  assert.ok(run.distance < at - GATE_WAIT + 0.5 && run.distance > at - GATE_WAIT - 1);
  slide(run); // any press says "this one"
  const pick = go(run, 4).find(e => e.type === 'pick');
  assert.equal(pick.lane, 0);
  assert.equal(run.quiz.stage, 'wait');

  // With two answers the middle has no gate, so the buddy waits there even after a press.
  const two = atQuestion();
  openGates(two, choices(2));
  jump(two);
  assert.ok(!types(go(two, 30)).includes('pick'));
  steer(two, 1);
  assert.equal(go(two, 4).find(e => e.type === 'pick').lane, 1);
  // There is time to read before the gates come close.
  assert.ok(GATE_LEAD / 5.2 > 8);
});

test('a wrong gate costs no heart and comes back without that answer; a right one heals and runs on', () => {
  const run = atQuestion();
  run.hearts = 1;
  openGates(run, choices(3));
  const laneOf = ok => run.quiz.gates.find(g => g.ok === ok).lane;
  const toLane = lane => { while (run.body.lane !== lane) steer(run, lane - run.body.lane); if (!run.quiz.touched) jump(run); };
  toLane(laneOf(false));
  const wrong = go(run, 15).find(e => e.type === 'pick');
  assert.equal(markGate(run, 99, false), false, 'only the gate that was picked can be marked');
  assert.ok(markGate(run, wrong.index, false));
  assert.equal(run.hearts, 1);
  assert.equal(run.quiz.gates.length, 2);
  assert.ok(run.quiz.gates.every(g => g.index !== wrong.index));
  assert.equal(run.quiz.touched, false);
  toLane(laneOf(true));
  const right = go(run, 12).find(e => e.type === 'pick');
  assert.equal(right.index, 1);
  assert.ok(markGate(run, right.index, true));
  assert.equal(markGate(run, right.index, true), false, 'marked once');
  assert.equal(run.quiz, null);
  assert.equal(run.hearts, 2);
  assert.ok(Math.abs(run.nextGate - run.distance - GATE_GAP) < 1e-6);
  stepRun(run, 1 / 60);
  assert.ok(run.obs.every(o => o.at > run.distance + 20), 'the garden grows back a little way off');
});

test('a missing question never stops the run, and Arcade play never asks', () => {
  const run = atQuestion();
  skipGates(run);
  const from = run.distance;
  run.grace = 99;
  go(run, 3);
  assert.ok(run.distance > from + 10);
  const arcade = makeRun({ rng: makeRng(8) });
  assert.equal(arcade.nextGate, Infinity);
  for (let i = 0; i < 60 * 100; i++) { arcade.grace = 9; assert.ok(!types(stepRun(arcade, 1 / 60)).includes('gate')); }
});

test('the higher the score, the faster the run, one number at a time', () => {
  for (const mode of [1, 2, 3]) {
    const run = empty({ mode });
    const seen = [];
    let v = 0;
    for (let points = 0; points < 2000; points += 100) {
      run.points = points;
      go(run, 1.5);
      assert.ok(run.v >= v - 1e-9, 'never slower for a better score');
      v = run.v;
    }
    assert.ok(v > PACES[mode - 1].start * 1.6, 'much faster than at the start');
    const climb = empty({ mode });
    climb.points = LEVEL_POINTS - 3;
    seen.push(...go(climb, 1).filter(e => e.type === 'faster'));
    assert.deepEqual(seen, [{ type: 'faster', level: 2 }], 'the game says so once');
    // The number stops where the speed does.
    const top = speedLevel(1e6, mode);
    assert.equal(speedAt((top - 1) * LEVEL_POINTS, mode), PACES[mode - 1].top);
    assert.ok(speedAt((top - 2) * LEVEL_POINTS, mode) < PACES[mode - 1].top);
  }
});

test('the boss chases at the start and after a bump, stays close at one heart, and never hurries a question', () => {
  const run = empty();
  assert.ok(bossGap(run) < BOSS_FAR);
  go(run, CHASE_START + 0.1);
  assert.equal(bossGap(run), BOSS_FAR);
  add(run, 'tall', 0, run.distance + 2);
  assert.ok(types(go(run, 1)).includes('bump'));
  const close = bossGap(run);
  assert.ok(close < BOSS_FAR);
  go(run, 8);
  assert.equal(bossGap(run), BOSS_FAR, 'two hearts: it falls behind again');
  run.hearts = 1;
  assert.ok(bossGap(run) < BOSS_FAR && bossGap(run) >= close);
  run.quiz = { stage: 'open' };
  assert.equal(bossGap(run), BOSS_FAR);
  run.quiz = null;
  run.over = true;
  assert.equal(bossGap(run), 0);
});

test('paces build up and stop at a top speed; the garden changes along the way', () => {
  for (const mode of [1, 2, 3]) {
    assert.ok(speedAt(300, mode) > speedAt(0, mode));
    assert.equal(speedAt(1e6, mode), PACES[mode - 1].top);
  }
  assert.ok(speedAt(0, 1) < speedAt(0, 2) && speedAt(0, 2) < speedAt(0, 3));
  assert.equal(pace(9), 3);
  assert.equal(pace('x'), 1);
  assert.deepEqual([0, 299, 300, 900, 1200].map(placeAt), [0, 0, 1, 3, 0]);
  assert.equal(PLACES.length, 4);
});

test('the best points and the garden goals are kept, and a broken save starts fresh', () => {
  assert.equal(FLOWERS.length, GOALS.length);
  const run = makeRun({ mode: 2 });
  run.points = 412.9;
  run.stats.drops = GOALS[0].n;
  const first = recordRun(readSave('oops'), run);
  assert.equal(first.points, 412);
  assert.ok(first.best);
  assert.deepEqual(first.save.best, [0, 412, 0]);
  assert.deepEqual(first.grew, [0]);
  assert.equal(statOf({ ...run, distance: 88.8 }, 'meters'), 88);
  const again = recordRun(readSave(JSON.stringify(first.save)), { ...run, points: 100 });
  assert.equal(again.best, false);
  assert.equal(again.save.best[1], 412);
  assert.equal(readSave(JSON.stringify({ best: [-4, 'x', 1e3], goal: 99, mode: 7 })).goal, GOALS.length);
  assert.deepEqual(readSave(JSON.stringify({ best: [-4, 'x', 1e3] })).best, [0, 0, 1000]);
});

test('Sprout Scamper is on the shelf with a controller map, Arcade play, a picture, and an offline copy', async () => {
  const spec = sidecarGame('sprout-scamper');
  assert.equal(spec.shelf, 'run-jump-dodge');
  assert.ok(spec.banks);
  assert.ok(sidecarArcadeIds().includes('sprout-scamper'));
  assert.equal(sidecarAlone(spec).href, 'sidecars/sprout-scamper/index.html');
  assert.equal(contextFor('sprout-scamper'), 'gameHost');
  assert.equal(GAME_ADDED['sprout-scamper'], '2026-12-27');
  assert.equal(NEW_GAMES[0], 'sprout-scamper');
  globalThis.location = new URL('http://localhost/');
  const map = padMapFor('http://localhost/sidecars/sprout-scamper/index.html');
  assert.equal(map.keys.a, 'Space');
  assert.equal(map.menuOpen, '#pause');
  // No friend game yet, so the relay does not know it.
  assert.doesNotMatch(readFileSync(new URL('lib/group-room.mjs', root), 'utf8'), /sprout-scamper/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/sprout-scamper/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'scamper.css', 'game.mjs', 'kit.mjs', 'logic.mjs', 'view.mjs', 'chaser.mjs', 'swipe.mjs']) assert.ok(files['./sidecars/sprout-scamper/' + path], path);
  assert.ok(files['./icons/gameplay/sprout-scamper.jpg']);
  assert.match(readFileSync(new URL('Dockerfile', root), 'utf8'), /COPY sidecars\/sprout-scamper /);
  // Every script and style it loads is part of the site: nothing comes from another host.
  for (const lib of ['boss-design', 'boss-builder', 'boss-model', 'boss-catch']) assert.ok(files[`./lib/${lib}.mjs`], lib);
  for (const path of ['index.html', 'scamper.css', 'game.mjs', 'kit.mjs', 'logic.mjs', 'view.mjs', 'chaser.mjs', 'swipe.mjs']) {
    assert.doesNotMatch(readFileSync(new URL('sidecars/sprout-scamper/' + path, root), 'utf8'), /https?:\/\//, path);
  }
  // The question is said while the game goes on: waiting for the voice would freeze the frame's touches.
  const mounts = readFileSync(new URL('app/mounts.mjs', root), 'utf8');
  assert.equal(mounts.match(/mode === 'sprout-scamper'\) (?:\{ if \(!rt\.game\.finished\) )?rt\.say\(rt\.game\.prompt\)/g)?.length, 2);
});

/** Draw a path with one finger, a few pixels at a time, and list the moves it makes. */
function draw(points, { step = 4, swipes = makeSwipes(), id = 1 } = {}) {
  let [x, y] = points[0];
  const moves = [];
  swipes.down(id, x, y);
  for (const [toX, toY] of points.slice(1)) {
    const n = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y) / step)), fromX = x, fromY = y;
    for (let i = 1; i <= n; i++) {
      x = fromX + (toX - fromX) * i / n;
      y = fromY + (toY - fromY) * i / n;
      moves.push(swipes.move(id, x, y));
    }
  }
  const end = swipes.up(id, x, y);
  return { moves: [...moves, end.way].filter(Boolean), tap: end.tap };
}

test('one swipe is one move, however long, fast or slow it is', () => {
  for (const [way, dx, dy] of [['left', -1, 0.2], ['right', 1, -0.2], ['up', 0.2, -1], ['down', -0.2, 1]]) {
    for (const far of [SWIPE + 1, 60, 120, 300]) {
      for (const step of [1, 4, 17, 1000]) {
        assert.deepEqual(draw([[200, 400], [200 + dx * far, 400 + dy * far]], { step }), { moves: [way], tap: false }, `${way}, ${far} pixels, ${step} at a time`);
      }
    }
  }
});

test('a flick that lifts early is still a move, and only a still finger is a tap', () => {
  assert.deepEqual(draw([[200, 400], [200 - TAP - 2, 402]]), { moves: ['left'], tap: false });
  assert.deepEqual(draw([[200, 400], [203, 396]]), { moves: [], tap: true });
  assert.ok(TAP < SWIPE && SWIPE < TURN);
});

test('one finger makes two moves by turning, and a curved swipe stays one', () => {
  assert.deepEqual(draw([[100, 500], [170, 495], [175, 430]]).moves, ['right', 'up']);
  assert.deepEqual(draw([[100, 500], [170, 500], [90, 500]]).moves, ['right', 'left']);
  assert.deepEqual(draw([[100, 500], [100, 420], [30, 420]], { step: 25 }).moves, ['up', 'left']);
  // A thumb swings in an arc: it goes right and sinks a little at the end.
  assert.deepEqual(draw([[100, 500], [150, 490], [190, 497], [205, 515]]).moves, ['right']);
});

test('a thumb resting on the glass does not block the other hand', () => {
  const swipes = makeSwipes();
  swipes.down(1, 40, 700);
  assert.deepEqual(draw([[250, 500], [170, 500]], { swipes, id: 2 }).moves, ['left']);
  assert.equal(swipes.move(1, 41, 701), '');
  assert.deepEqual(swipes.up(1, 41, 701), { way: '', tap: true, swiped: false });
  swipes.down(3, 10, 10);
  swipes.clear();
  assert.equal(swipes.move(3, 200, 10), '');
  assert.deepEqual(swipes.up(3, 200, 10), { way: '', tap: false, swiped: false });
});

test('phones and tablets play by swipe: no round buttons, and the words on the screen say so', () => {
  const read = path => readFileSync(new URL(path, root), 'utf8');
  const game = read('sidecars/sprout-scamper/game.mjs');
  assert.doesNotMatch(game, /attachTouchControls/);
  for (const text of [game, sidecarGame('sprout-scamper').howTo]) assert.doesNotMatch(text, /tap the round buttons/i);
  assert.match(sidecarGame('sprout-scamper').howTo, /swipe anywhere on the garden/);
  // A swipe can cross the question too, so the browser must not take it there for a scroll.
  assert.match(read('sidecars/sprout-scamper/index.html'), /<section id="question"[^>]*\bdata-game-touch\b/);
});
