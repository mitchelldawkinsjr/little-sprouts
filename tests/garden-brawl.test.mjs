import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  BLAST, LIVES, MODES, MOVES, POWERS, ROUNDS_TO_WIN, STAGES, botInput, givePower, knockback, makeRun, moveFor, nextRound, step,
} from '../sidecars/garden-brawl/logic.mjs';

const DT = 1 / 120;
function simulate(run, seconds, inputs = () => []) {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT) && !run.roundOver; i++) events.push(...step(run, DT, inputs(i)));
  return events;
}
function park(p, x, y = 0) {
  Object.assign(p, { x, y, vx: 0, vy: 0, ground: y === 0, stun: 0, attack: null, safe: 0, dodge: 0 });
}
// Two people at one keyboard: the rival stands still unless told otherwise.
const twoRun = (mode = 1) => makeRun(mode, false, true, 5);
const press = (input, frames = [0]) => i => [frames.includes(i) ? input : { x: input.x || 0, y: input.y || 0 }];

test('a bop adds bonks and sends a buddy farther the more bonks it has', () => {
  assert.ok(knockback(MOVES.bop, 120) > knockback(MOVES.bop, 0) * 2);
  const flights = [0, 100].map(damage => {
    const run = twoRun();
    park(run.players[0], -.5);
    park(run.players[1], .3);
    run.players[0].face = 1;
    run.players[1].damage = damage;
    const events = simulate(run, .2, press({ hit: true }));
    assert.ok(events.some(e => e.type === 'hit' && e.target === 1));
    assert.equal(run.players[1].damage, damage + MOVES.bop.dmg);
    return run.players[1].vx;
  });
  assert.ok(flights[0] > 0, 'bopped away from the attacker');
  assert.ok(flights[1] > flights[0] * 1.8);
});

test('the direction held picks the move', () => {
  assert.equal(moveFor('hit', { y: 0 }, true), 'bop');
  assert.equal(moveFor('hit', { y: 1 }, true), 'up');
  assert.equal(moveFor('hit', { y: -1 }, true), 'sweep');
  assert.equal(moveFor('hit', { y: -1 }, false), 'spike');
  assert.equal(moveFor('special', { y: 0 }, true), 'dash');
  assert.equal(moveFor('special', { y: 1 }, false), 'spin');
  assert.equal(moveFor('special', { y: -1 }, false), 'stomp');
});

test('flying past the edge of the world takes a life; losing both ends the round, and two rounds win', () => {
  const run = twoRun();
  const events = [];
  for (let round = 0; round < ROUNDS_TO_WIN; round++) {
    for (let life = 0; life < LIVES; life++) {
      run.players[1].out = 0;
      park(run.players[1], BLAST.right + 1, 2);
      events.push(...step(run, DT, []));
    }
    assert.ok(run.roundOver);
    assert.equal(run.roundWinner, 0);
    if (round < ROUNDS_TO_WIN - 1) {
      assert.equal(nextRound(run), true);
      assert.deepEqual(run.players.map(p => p.lives), [LIVES, LIVES]);
    }
  }
  assert.equal(events.filter(e => e.type === 'ko').length, LIVES * ROUNDS_TO_WIN);
  assert.ok(run.done);
  assert.equal(run.winner, 0);
  assert.deepEqual(run.wins, [ROUNDS_TO_WIN, 0]);
  assert.equal(nextRound(run), false);
});

test('a knocked-out buddy comes back safe, with its bonks cleared', () => {
  const run = twoRun();
  run.players[1].damage = 80;
  park(run.players[1], 0, BLAST.bottom - 1);
  const events = simulate(run, 1.2);
  assert.ok(events.some(e => e.type === 'respawn' && e.who === 1));
  assert.equal(run.players[1].damage, 0);
  assert.equal(run.players[1].lives, LIVES - 1);
  assert.ok(run.players[1].safe > 0, 'a moment where it cannot be bopped');
});

test('when the clock runs out, more lives wins, then fewer bonks, and a full tie goes to sudden bonk', () => {
  const lives = twoRun();
  lives.players[0].lives = 1;
  lives.clock = DT / 2;
  step(lives, DT, []);
  assert.equal(lives.roundWinner, 1);

  const bonks = twoRun();
  bonks.players[1].damage = 40;
  bonks.clock = DT / 2;
  step(bonks, DT, []);
  assert.equal(bonks.roundWinner, 0);

  const tie = twoRun();
  tie.clock = DT / 2;
  const events = step(tie, DT, []);
  assert.ok(events.some(e => e.type === 'sudden'));
  assert.ok(!tie.roundOver);
  assert.deepEqual(tie.players.map(p => p.lives), [1, 1]);
});

test('jump up through a thin log, stand on it, and hold down to drop back through; the stump stays solid', () => {
  const run = twoRun();
  const log = STAGES[0].platforms.find(p => !p.solid);
  const p = run.players[0];
  park(p, (log.x1 + log.x2) / 2);
  simulate(run, 1.2, press({ jump: true }, [0, 30]));
  assert.ok(p.ground && p.on === log, 'standing on the log');
  simulate(run, .8, () => [{ y: -1 }]);
  assert.ok(p.ground && p.on.solid, 'dropped down to the stump');
  simulate(run, .5, () => [{ y: -1 }]);
  assert.equal(p.y, 0, 'down does not fall through the stump');
});

test('a buddy just under the stump edge climbs onto it', () => {
  const run = twoRun();
  const stump = STAGES[0].platforms[0];
  const p = run.players[0];
  park(p, stump.x2 + .6, -.5);
  p.ground = false;
  simulate(run, .3, () => [{ x: -1 }]);
  assert.ok(p.ground && p.on === stump);
});

test('the spinning up special lifts a falling buddy once per jump', () => {
  const run = twoRun();
  const p = run.players[0];
  park(p, 8, -1);
  Object.assign(p, { ground: false, airJumps: 0, vy: -3 });
  simulate(run, .05, press({ y: 1, special: true }));
  assert.equal(p.attack?.id, 'spin');
  assert.ok(p.vy > 10);
  simulate(run, 1.2, press({ y: 1, special: true }, [0, 100]));
  assert.ok(p.spinUsed);
  assert.notEqual(p.attack?.id, 'spin', 'no second spin before landing');
});

test('a dodge slips through a bop', () => {
  const run = twoRun();
  park(run.players[0], -.5);
  park(run.players[1], .3);
  run.players[0].face = 1;
  const events = simulate(run, .25, i => [i === 6 ? { hit: true } : {}, i === 0 ? { dodge: true } : {}]);
  assert.ok(!events.some(e => e.type === 'hit'));
  assert.equal(run.players[1].damage, 0);
});

test('each power does its job', () => {
  // Bubble: blocks the next bop, then pops.
  const bubble = twoRun();
  park(bubble.players[0], -.5);
  park(bubble.players[1], .3);
  givePower(bubble, 1, 'bubble');
  const blocked = simulate(bubble, .2, press({ hit: true }));
  assert.ok(blocked.some(e => e.type === 'blocked'));
  assert.equal(bubble.players[1].damage, 0);
  assert.equal(bubble.players[1].bubble, 0);

  // Star: a bop sends the other buddy farther.
  const launch = star => {
    const run = twoRun();
    park(run.players[0], -.5);
    park(run.players[1], .3);
    run.players[1].damage = 60;
    if (star) givePower(run, 0, 'star');
    simulate(run, .2, press({ hit: true }));
    return Math.hypot(run.players[1].vx, run.players[1].vy);
  };
  assert.ok(launch(true) > launch(false) * 1.3);

  // Honey heals; feather gives more air jumps; big and speed last a while.
  const run = twoRun();
  run.players[0].damage = 50;
  givePower(run, 0, 'honey');
  assert.equal(run.players[0].damage, 15);
  givePower(run, 0, 'feather');
  park(run.players[0], 0);
  simulate(run, .1, press({ jump: true }));
  assert.equal(run.players[0].airJumps, 3);
  for (const id of ['big', 'speed']) {
    givePower(run, 1, id);
    assert.equal(run.players[1][id], POWERS[id].seconds);
  }
  const ends = simulate(run, POWERS.big.seconds + .2);
  assert.ok(ends.some(e => e.type === 'power-end' && e.power === 'big'));
});

test('gifts float down; a player waits for the question, the rival buddy opens its own', () => {
  const run = makeRun(1, true, false, 3);
  const drops = simulate(run, 7, () => [{}]);
  assert.ok(drops.some(e => e.type === 'drop'));
  const gift = run.gifts[0];
  // Park the player on the gift: the event comes, and no power until the question is answered.
  for (const p of run.players) park(p, 99, 99);
  park(run.players[0], gift.x, gift.y);
  run.players[1].out = 5;
  const events = simulate(run, .1, () => [{}]);
  const got = events.find(e => e.type === 'gift');
  assert.equal(got.who, 0);
  assert.equal(got.bot, false);
  assert.equal(run.gifts.length, 0);
  const id = got.power;
  if (id !== 'honey') assert.equal(run.players[0][id], 0);

  const rival = makeRun(1, false, false, 3);
  simulate(rival, 7, () => [{}]);
  const box = rival.gifts[0];
  park(rival.players[0], 99, 99);
  rival.players[0].out = 5;
  park(rival.players[1], box.x, box.y);
  const taken = simulate(rival, .1, () => [{}]).find(e => e.type === 'gift');
  assert.equal(taken.bot, true);
  if (taken.power !== 'honey') assert.ok(rival.players[1][taken.power] > 0);
});

test('the rival buddy gets back onto the stump after a big bop', () => {
  for (const mode of [1, 2, 3]) {
    const run = makeRun(mode, false, false, 11);
    const main = run.stage.platforms.find(p => p.solid);
    park(run.players[0], -3);
    park(run.players[1], main.x2 + 2.2, 1.5);
    Object.assign(run.players[1], { ground: false, vx: 4, vy: 3, airJumps: 1 });
    let back = false;
    simulate(run, 3, () => {
      back ||= run.players[1].ground && run.players[1].on === main;
      return [{}];
    });
    assert.equal(run.players[1].lives, LIVES, MODES[mode - 1].name);
    assert.ok(back, MODES[mode - 1].name);
  }
});

test('the rival buddy beats a learner who stands still, faster on harder stages', () => {
  const times = [1, 3].map(mode => {
    const run = makeRun(mode, false, false, 21);
    let t = 0;
    while (!run.roundOver && t < 300) { step(run, DT, [{}]); t += DT; }
    assert.equal(run.roundWinner, 1, MODES[mode - 1].name);
    return t;
  });
  assert.ok(times[1] < times[0]);
});

test('bot input only asks for moves the rules know', () => {
  const run = makeRun(3, false, false, 4);
  for (let i = 0; i < 600; i++) {
    const input = botInput(run, 1, DT);
    assert.ok(Math.abs(input.x) <= 1 && Math.abs(input.y) <= 1);
    step(run, DT, [{}]);
    if (run.roundOver) break;
  }
});

test('the shelf, controller, speech, discovery, and offline bundle include Garden brawl', () => {
  const spec = sidecarGame('garden-brawl');
  assert.equal(spec.shelf, 'run-jump-dodge');
  assert.equal(spec.banks, true);
  assert.ok(sidecarArcadeIds().includes(spec.id));
  assert.equal(contextFor(spec.id), 'gameHost');
  assert.ok(GAME_ADDED['garden-brawl']);
  const root = new URL('../', import.meta.url);
  // lib/pad.js must leave the brawl alone: it reads one controller per player itself.
  assert.match(readFileSync(new URL('lib/pad.js', root), 'utf8'), /path\.includes\('\/garden-brawl\/'\)/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/garden-brawl/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'brawl.css', 'game.mjs', 'logic.mjs', 'view.mjs']) {
    assert.ok(files['./sidecars/garden-brawl/' + path], path);
  }
  assert.ok(files['./icons/gameplay/garden-brawl.jpg']);
  const docker = readFileSync(new URL('Dockerfile', root), 'utf8');
  assert.match(docker, /COPY sidecars\/garden-brawl /);
});
