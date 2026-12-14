import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  DUNK_RANGE, GOOD, HOOP_X, MODES, PERFECT, STREAK, TAP, THREE_DIST, TURBO_DUNK,
  STAT_KEYS, botInput, canDunk, giveSuper, makeChance, makeRun, qualityOf, slamStats, statRows, step,
} from '../sidecars/sprout-slam/logic.mjs';
import {
  LEVEL_UP_WINS, TOP, TOP_STEPS, afterMatch, botSpec, pickLevel, readLadder, sharpen, startLadder, streakTag, writeLadder,
} from '../sidecars/sprout-slam/logic.mjs';

const DT = 1 / 120;
// Two people at one keyboard: buddy 1 stands still unless told otherwise.
function court(seed = 5) {
  const run = makeRun(1, false, true, seed);
  run.freeze = 0;
  return run;
}
function park(p, x, face = 1) {
  Object.assign(p, { x, y: 0, vx: 0, vy: 0, ground: true, face, stun: 0, safe: 0, shot: null, dunk: null, hang: 0 });
}
function play(run, frames, input0 = () => ({}), input1 = () => ({})) {
  const events = [];
  for (let i = 0; i < frames && !run.done; i++) events.push(...step(run, DT, [input0(i), input1(i)]));
  return events;
}
const held = (from, to, extra = {}) => i => ({ ...extra, shoot: i >= from && i < to });

test('shot timing: the top of the jump is perfect, a little off is good, late is off', () => {
  assert.equal(qualityOf(.5, .5), 'perfect');
  assert.equal(qualityOf(.5 + PERFECT * .9, .5), 'perfect');
  assert.equal(qualityOf(.5 - (PERFECT + GOOD) / 2, .5), 'good');
  assert.equal(qualityOf(.5 + GOOD * 1.2, .5), 'off');
  for (const distance of [2, 4, THREE_DIST + .5]) {
    assert.ok(makeChance(distance, 'perfect') > makeChance(distance, 'good'));
    assert.ok(makeChance(distance, 'good') > makeChance(distance, 'off'));
    assert.ok(makeChance(distance, 'good', .55) < makeChance(distance, 'good'), 'a buddy in front makes it harder');
    assert.ok(makeChance(distance, 'off', 1, true) > makeChance(distance, 'off'), 'bloom helps');
  }
});

test('holding Shoot jumps, and letting go at the top is a perfect jump shot', () => {
  const run = court();
  park(run.players[0], HOOP_X - 4);
  park(run.players[1], -6, -1);
  const rise = play(run, 1, held(0, 999));
  assert.ok(rise.some(e => e.type === 'rise' && e.who === 0));
  const apex = run.players[0].shot.apex;
  const at = Math.round(apex / DT);
  const events = play(run, 200, held(0, at - 1));
  const shot = events.find(e => e.type === 'shoot');
  assert.equal(shot.quality, 'perfect');
  assert.equal(shot.three, false);
});

test('a quick tap of Shoot still shoots, as a good shot at the top', () => {
  const run = court();
  park(run.players[0], 0);
  park(run.players[1], -6, -1);
  const events = play(run, 120, held(0, Math.floor(TAP / DT) - 2));
  const shot = events.find(e => e.type === 'shoot');
  assert.equal(shot?.quality, 'good');
});

test('far shots are worth three', () => {
  const run = court();
  park(run.players[0], HOOP_X - THREE_DIST - 1);
  park(run.players[1], -6, -1);
  play(run, 1, held(0, 999));
  const at = Math.round(run.players[0].shot.apex / DT);
  const events = play(run, 200, held(0, at - 1));
  assert.equal(events.find(e => e.type === 'shoot').three, true);
  const basket = events.find(e => e.type === 'score');
  if (basket) assert.equal(basket.points, 3);
});

test('close to the hoop Shoot dunks for two; turbo dunks from farther out', () => {
  const run = court();
  park(run.players[0], HOOP_X - DUNK_RANGE + .3);
  park(run.players[1], -6, -1);
  assert.ok(canDunk(run, 0));
  const events = play(run, 240, held(0, 2));
  assert.ok(events.some(e => e.type === 'dunk' && e.who === 0));
  const basket = events.find(e => e.type === 'score');
  assert.equal(basket.kind, 'dunk');
  assert.equal(basket.points, 2);
  assert.equal(run.score[0], 2);

  const far = court();
  park(far.players[0], HOOP_X - (DUNK_RANGE + TURBO_DUNK) / 2);
  park(far.players[1], -6, -1);
  assert.equal(canDunk(far, 0), false);
  far.players[0].turboOn = true;
  assert.ok(canDunk(far, 0));
  const turbo = play(far, 4, held(0, 2, { turbo: true }));
  assert.ok(turbo.some(e => e.type === 'dunk'));
});

test('a full super bar sends a sky slam that can not be blocked and scores three', () => {
  const run = court();
  park(run.players[0], 0);
  park(run.players[1], 2, -1);
  giveSuper(run, 0);
  // Buddy 1 jumps again and again under the rim, and still can't stop it.
  const events = play(run, 400, i => ({ super: i === 0 }), i => ({ jump: i % 30 === 0, x: 1 }));
  assert.ok(events.some(e => e.type === 'dunk' && e.kind === 'super'));
  assert.ok(!events.some(e => e.type === 'block'));
  assert.equal(events.find(e => e.type === 'score').points, 3);
  assert.equal(run.players[0].super, 0);
});

test('Shoot without the ball tries a steal, and a steal takes the ball', () => {
  let stole = false;
  for (let seed = 1; seed < 30 && !stole; seed++) {
    const run = court(seed);
    park(run.players[0], 0);
    park(run.players[1], .8, -1);
    const events = play(run, 240, () => ({}), i => ({ shoot: i % 60 < 2 }));
    assert.ok(events.some(e => e.type === 'swipe' || e.type === 'steal'));
    stole = events.some(e => e.type === 'steal' && e.who === 1) && run.ball.owner === 1;
  }
  assert.ok(stole);
});

test('a buddy who jumps in front of a jump shot can block it', () => {
  let blocks = 0;
  for (const gap of [.6, .8, 1, 1.2]) {
    for (const wait of [0, 4, 8, 12]) {
      const run = court();
      park(run.players[0], 0);
      park(run.players[1], gap, -1);
      play(run, 1, held(0, 999));
      const at = Math.round(run.players[0].shot.apex / DT);
      const events = play(run, 120, held(0, at - 1), i => ({ jump: i === wait }));
      if (events.some(e => e.type === 'block' && e.who === 1)) blocks++;
    }
  }
  assert.ok(blocks >= 3, 'blocks: ' + blocks);
});

test('three baskets in a row put a buddy in bloom; a basket by the other buddy wilts it', () => {
  const run = court();
  const events = [];
  for (let n = 0; n < STREAK; n++) {
    run.freeze = 0;
    run.dead = 0;
    if (run.ball.owner !== 0) { run.ball.owner = 0; run.ball.flight = null; run.ball.dead = false; }
    park(run.players[0], HOOP_X - 1.2);
    park(run.players[1], -6, -1);
    events.push(...play(run, 240, held(0, 2)));
  }
  assert.ok(events.some(e => e.type === 'bloom' && e.who === 0));
  assert.ok(run.players[0].bloom > 0);
  run.freeze = 0;
  run.dead = 0;
  run.ball.owner = 1;
  run.ball.flight = null;
  run.ball.dead = false;
  park(run.players[1], -HOOP_X + 1.2, -1);
  park(run.players[0], 6);
  const back = play(run, 240, () => ({}), held(0, 2));
  assert.ok(back.some(e => e.type === 'wilt'));
  assert.equal(run.players[0].bloom, 0);
});

test('a tie when time runs out means the next basket wins', () => {
  const run = makeRun(1, false, true, 3, 1);
  run.freeze = 0;
  park(run.players[0], 0);
  park(run.players[1], -6, -1);
  const events = play(run, 200);
  assert.ok(events.some(e => e.type === 'sudden'));
  assert.equal(run.done, false);
  run.freeze = 0;
  run.dead = 0;
  run.ball.owner = 0;
  run.ball.flight = null;
  run.ball.dead = false;
  park(run.players[0], HOOP_X - 1.2);
  const end = play(run, 240, held(0, 2));
  const final = end.find(e => e.type === 'final');
  assert.equal(final.winner, 0);
  assert.equal(run.done, true);
});

test('the rival buddy plays whole games on every level, and bot input stays in range', () => {
  for (const mode of [1, 2, 3]) {
    const run = makeRun(mode, false, false, 11);
    let t = 0;
    const seen = new Set();
    while (!run.done && t < 400) {
      const input = botInput(run, 0, DT);
      assert.ok(Math.abs(input.x) <= 1, MODES[mode - 1].name);
      for (const e of step(run, DT, [input])) seen.add(e.type);
      t += DT;
    }
    assert.ok(run.done, MODES[mode - 1].name + ' finished');
    assert.ok(run.score[0] + run.score[1] > 10);
    for (const kind of ['shoot', 'dunk', 'score', 'final']) assert.ok(seen.has(kind), kind);
  }
});

test('golden seeds ask a question first; the rival buddy fills its own super bar', () => {
  const run = makeRun(2, false, false, 9);
  const gifts = [];
  for (let t = 0; t < 60 && !run.done; t += DT) {
    for (const e of step(run, DT, [botInput(run, 0, DT)])) if (e.type === 'gift') gifts.push(e);
  }
  assert.ok(gifts.length > 0);
  for (const g of gifts.filter(e => e.who === 0)) assert.equal(g.bot, false);
  for (const g of gifts.filter(e => e.who === 1)) assert.equal(g.bot, true);
});

test('the shelf, controller, speech, discovery, and offline bundle include Sprout slam', () => {
  const spec = sidecarGame('sprout-slam');
  assert.equal(spec.shelf, 'run-jump-dodge');
  assert.equal(spec.banks, true);
  assert.ok(sidecarArcadeIds().includes(spec.id));
  assert.equal(contextFor(spec.id), 'gameHost');
  assert.ok(GAME_ADDED['sprout-slam']);
  const root = new URL('../', import.meta.url);
  // lib/pad.js must leave the game alone: it reads one controller per player itself.
  assert.match(readFileSync(new URL('lib/pad.js', root), 'utf8'), /path\.includes\('\/sprout-slam\/'\)/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/sprout-slam/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'slam.css', 'game.mjs', 'logic.mjs', 'view.mjs']) {
    assert.ok(files['./sidecars/sprout-slam/' + path], path);
  }
  assert.ok(files['./icons/gameplay/sprout-slam.jpg']);
  const docker = readFileSync(new URL('Dockerfile', root), 'utf8');
  assert.match(docker, /COPY sidecars\/sprout-slam /);
});

test('the page has its buttons, and every module it loads is there', () => {
  const root = new URL('../sidecars/sprout-slam/', import.meta.url);
  const html = readFileSync(new URL('index.html', root), 'utf8');
  for (const id of ['world', 'levels', 'hud', 'play', 'tour', 'two', 'quit', 'pause', 'shout', 'count']) {
    assert.match(html, new RegExp('id="' + id + '"'), id);
  }
  const game = readFileSync(new URL('game.mjs', root), 'utf8');
  for (const [, id] of game.matchAll(/\$\('([a-z0-9-]+)'\)/g)) {
    if (!/^(name|score|turbo|super|badge|card)$/.test(id)) assert.match(html, new RegExp('id="' + id + '"'), id);
  }
});

test('Jump and Shoot pressed together with the ball make a jump shot, not a wasted one', () => {
  const run = court();
  park(run.players[0], HOOP_X - 4);
  park(run.players[1], -6, -1);
  const events = play(run, 2, i => ({ shoot: true, jump: i === 0 }));
  assert.ok(events.some(e => e.type === 'rise'));
  assert.ok(!events.some(e => e.type === 'shoot'));
  assert.ok(run.players[0].shot);
});

test('a jump shot started before the buzzer still counts', () => {
  const run = makeRun(1, false, true, 3, .05);
  run.freeze = 0;
  park(run.players[0], HOOP_X - 4);
  park(run.players[1], -6, -1);
  const events = play(run, 400, held(0, 2));
  const shot = events.findIndex(e => e.type === 'shoot');
  const end = events.findIndex(e => e.type === 'final' || e.type === 'sudden');
  assert.ok(shot >= 0 && end > shot, 'the shot goes before the game ends');
});

test('after a bloom wilts by time, three more in a row bloom again', () => {
  const run = court();
  const basket = () => {
    run.freeze = 0;
    run.dead = 0;
    run.ball.owner = 0;
    run.ball.flight = null;
    run.ball.dead = false;
    park(run.players[0], HOOP_X - 1.2);
    park(run.players[1], -6, -1);
    return play(run, 240, held(0, 2));
  };
  for (let n = 0; n < STREAK; n++) basket();
  assert.ok(run.players[0].bloom > 0);
  run.players[0].bloom = .01;
  run.freeze = 0;
  run.dead = 0;
  play(run, 2);
  assert.equal(run.players[0].bloom, 0);
  const again = [];
  for (let n = 0; n < STREAK; n++) again.push(...basket());
  assert.ok(again.some(e => e.type === 'bloom' && e.who === 0));
});

test('the stat card counts shots tried and made, dunks, sky slams, and baskets in a row', () => {
  const run = court();
  const fresh = slamStats(run);
  for (const s of fresh) for (const k of STAT_KEYS) assert.equal(s[k], 0, k);
  // A dunk, then a sky slam, by buddy 0.
  park(run.players[0], HOOP_X - DUNK_RANGE + .3);
  park(run.players[1], -6, -1);
  play(run, 240, held(0, 2));
  run.freeze = run.dead = 0;
  run.ball.owner = 0;
  run.ball.dead = false;
  park(run.players[0], 0);
  park(run.players[1], -6, -1);
  giveSuper(run, 0);
  play(run, 400, i => ({ super: i === 0 }));
  let [a, b] = slamStats(run);
  assert.equal(a.made, 2);
  assert.equal(a.tries, 2);
  assert.equal(a.dunks, 2, 'a sky slam is a dunk too');
  assert.equal(a.supers, 1);
  assert.equal(a.bestRow, 2);
  assert.equal(b.made, 0);
  // A jump shot tried counts, made or not.
  run.freeze = run.dead = 0;
  run.ball = { ...run.ball, owner: 0, flight: null, dead: false };
  park(run.players[0], HOOP_X - THREE_DIST - 1);
  park(run.players[1], -6, -1);
  play(run, 200, held(0, 30));
  [a, b] = slamStats(run);
  assert.equal(a.tries, 3);
  assert.ok(a.made >= 2 && a.made <= a.tries);
  // A basket by the other buddy ends the run in a row, but the best one stays.
  run.freeze = run.dead = 0;
  run.ball = { ...run.ball, owner: 1, flight: null, dead: false };
  park(run.players[1], -HOOP_X + DUNK_RANGE - .3, -1);
  park(run.players[0], 6);
  play(run, 240, () => ({}), held(0, 2));
  [a, b] = slamStats(run);
  assert.equal(b.made, 1);
  assert.equal(b.dunks, 1);
  assert.equal(b.bestRow, 1);
  assert.equal(run.players[0].row, 0);
  assert.ok(a.bestRow >= 2);
});

test('the stat card counts steals, blocks and blooms, and its rows compare both buddies', () => {
  const run = court();
  run.players[0].steals = 2;
  run.players[1].blocks = 3;
  const basket = () => {
    run.freeze = 0;
    run.dead = 0;
    run.ball.owner = 0;
    run.ball.flight = null;
    run.ball.dead = false;
    park(run.players[0], HOOP_X - 1.2);
    park(run.players[1], -6, -1);
    play(run, 240, held(0, 2));
  };
  for (let n = 0; n < STREAK; n++) basket();
  const stats = slamStats(run);
  assert.equal(stats[0].blooms, 1);
  assert.equal(stats[0].bestRow, STREAK);
  const rows = statRows(stats);
  const row = label => rows.find(r => r.label === label);
  assert.deepEqual(row('Baskets').text, [STREAK + '/' + STREAK, '0/0']);
  assert.deepEqual(row('Baskets').sub, ['100%', '–']);
  assert.equal(row('Baskets').lead, 0);
  assert.equal(row('Steals').lead, 0);
  assert.deepEqual(row('Blocks').values, [0, 3]);
  assert.equal(row('Blocks').lead, 1);
  assert.equal(row('Threes').lead, -1, 'a tie leads nobody');
  assert.ok(row('Times in bloom'));
  assert.equal(row('Sky slams'), undefined, 'a stat nobody got is left off');
  // Numbers stay whole and small, whatever the game holds.
  run.players[1].steals = 5000;
  run.players[1].tries = NaN;
  const [, wild] = slamStats(run);
  assert.equal(wild.steals, 999);
  assert.equal(wild.tries, 0);
});

test('every whole game, bots and all, keeps the stat card honest', () => {
  for (const mode of [1, 2, 3]) {
    const run = makeRun(mode, false, false, 11 + mode);
    run.freeze = 0;
    for (let i = 0; i < 120 * 180 && !run.done; i++) step(run, DT, [botInput(run, 0, DT)]);
    assert.ok(run.done, "the game ends");
    const stats = slamStats(run);
    stats.forEach((s, who) => {
      assert.ok(s.made <= s.tries, 'made ' + s.made + ' of ' + s.tries);
      assert.ok(s.threes + s.dunks <= s.made);
      assert.ok(s.supers <= s.dunks);
      assert.ok(s.bestRow <= s.made);
      const points = run.score[who];
      assert.ok(points >= 2 * s.made && points <= 3 * s.made, 'points ' + points + ' for ' + s.made + ' baskets');
    });
    assert.ok(stats[0].tries + stats[1].tries > 0, 'shots were tried');
  }
});

test('the three levels play far apart: Easy is slow and misses, Very tough quick and sharp', () => {
  const [easy, , tough] = MODES;
  assert.ok(easy.think >= tough.think * 4, 'Easy thinks much slower');
  assert.ok(easy.aimErr >= tough.aimErr * 3.5, 'Easy lets go far from the top');
  assert.ok(easy.aimErr > GOOD && tough.aimErr < PERFECT * 1.25, 'Easy often misses; Very tough is mostly perfect');
  assert.ok(easy.speed <= .7 && tough.speed === 1);
  assert.ok(easy.dunk < tough.dunk / 2 && easy.steal < tough.steal / 4 && easy.block < tough.block / 4);
  // Bot against bot: a Very tough rival beats an Easy one.
  let toughWins = 0;
  for (const seed of [3, 5, 8]) {
    const run = makeRun(3, false, false, seed);
    for (let t = 0; t < 400 && !run.done; t += DT) {
      run.spec = MODES[0];
      const easyInput = botInput(run, 0, DT);
      run.spec = MODES[2];
      step(run, DT, [easyInput]);
    }
    if (run.winner === 1) toughWins++;
  }
  assert.ok(toughWins >= 2, 'Very tough won ' + toughWins + ' of 3');
});

test('each win in a row sharpens the rival a third of the way to the next level', () => {
  assert.equal(botSpec(1, 0), MODES[0]);
  const one = botSpec(1, 1), two = botSpec(1, 2);
  assert.equal(one.name, 'Easy');
  assert.ok(Math.abs(one.aimErr - (MODES[0].aimErr + (MODES[1].aimErr - MODES[0].aimErr) / 3)) < 1e-3);
  assert.ok(Math.abs(two.speed - (MODES[0].speed + (MODES[1].speed - MODES[0].speed) * 2 / 3)) < 1e-3);
  assert.ok(MODES[0].think > one.think && one.think > two.think && two.think > MODES[1].think);
  assert.deepEqual(botSpec(2, 9), botSpec(2, LEVEL_UP_WINS - 1));
  assert.ok(botSpec(3, 1).block > MODES[2].block);
  for (const key of ['think', 'aimErr', 'steal', 'block', 'speed']) assert.ok(Math.abs(botSpec(3, TOP_STEPS)[key] - TOP[key]) < 1e-3, key);
  assert.deepEqual(botSpec(3, 50), botSpec(3, TOP_STEPS));
  assert.equal(sharpen(makeRun(2, false, false, 1), 1).spec.think, botSpec(2, 1).think);
  assert.equal(sharpen(makeRun(2, false, true, 1), 2).spec, MODES[1], 'two players have no rival to change');
  // A sharpened rival still plays a whole game with its buttons in range.
  const run = sharpen(makeRun(3, false, false, 4), 3);
  for (let t = 0; t < 120 && !run.done; t += DT) {
    const input = botInput(run, 0, DT);
    assert.ok(Math.abs(input.x) <= 1);
    step(run, DT, [input]);
  }
  assert.ok(run.done);
});

test('the ladder: learner level first, a picked level sticks, three wins in a row move up', () => {
  const none = readLadder(undefined);
  assert.deepEqual(none, { level: 0, streak: 0, picked: false });
  assert.deepEqual(readLadder('nope'), none);
  assert.equal(startLadder(none, 0).level, 1);
  assert.equal(startLadder(none, 2).level, 2);
  const played = readLadder(writeLadder({ level: 2, streak: 2, picked: false }));
  assert.deepEqual(startLadder(played, 1), { level: 2, streak: 2, picked: false });
  assert.deepEqual(startLadder(played, 3), { level: 3, streak: 0, picked: false });
  const picked = pickLevel(played, 1);
  assert.deepEqual(picked, { level: 1, streak: 0, picked: true });
  assert.deepEqual(startLadder(readLadder(writeLadder(picked)), 3), picked);
  let ladder = { level: 1, streak: 0, picked: true };
  const ups = [];
  for (const won of [true, true, true, true, true, true, false]) {
    const next = afterMatch(ladder, won);
    ladder = next.ladder;
    ups.push(next.levelUp);
  }
  assert.deepEqual(ups, [false, false, true, false, false, true, false]);
  assert.deepEqual(ladder, { level: 3, streak: 0, picked: true });
  assert.deepEqual(afterMatch({ level: 3, streak: 4, picked: false }, true), { ladder: { level: 3, streak: 5, picked: false }, levelUp: false });
  assert.equal(MODES[1].name + streakTag(2), 'Harder · 🔥2');
});
