import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  AIR_JUMPS, BLAST, BUFFER, FEATHER_JUMPS, GUARD_MAX, ICE_TIME, LIVES, MODES, MOVES, POWERS, ROUNDS_TO_WIN, STAGES, WHIRL_R,
  STAT_KEYS, botInput, brawlStats, givePower, knockback, makeRun, moveFor, nextRound, statRows, step,
} from '../sidecars/garden-brawl/logic.mjs';
import {
  LEVEL_UP_WINS, TOP, TOP_STEPS, afterMatch, botSpec, pickLevel, readLadder, sharpen, startLadder, streakTag, writeLadder,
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
  assert.equal(moveFor('special', { y: 0 }, true), 'shot');
  assert.equal(moveFor('special', { x: 1, y: 0 }, true), 'dash');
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
  assert.equal(run.players[0].airJumps, FEATHER_JUMPS);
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
  if (POWERS[id].seconds) assert.equal(run.players[0][id], 0);

  const rival = makeRun(1, false, false, 3);
  simulate(rival, 7, () => [{}]);
  const box = rival.gifts[0];
  park(rival.players[0], 99, 99);
  rival.players[0].out = 5;
  park(rival.players[1], box.x, box.y);
  const taken = simulate(rival, .1, () => [{}]).find(e => e.type === 'gift');
  assert.equal(taken.bot, true);
  if (POWERS[taken.power].seconds) assert.ok(rival.players[1][taken.power] > 0);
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

// Mechanics borrowed from the Aftershift fighter demo: guard, input buffer, projectile, pushboxes.
function facing(run, gap = .8) {
  park(run.players[0], -gap / 2);
  park(run.players[1], gap / 2);
  run.players[0].face = 1;
  run.players[1].face = -1;
}
const both = (a, b) => i => [a(i)[0], b(i)];

test('a guard facing the bop blocks it and drains the guard meter, with no bonks', () => {
  const run = twoRun();
  facing(run);
  const events = simulate(run, .3, both(press({ hit: true }), () => ({ guard: true })));
  const block = events.find(e => e.type === 'guard');
  assert.ok(block, 'blocked');
  assert.equal(run.players[1].damage, 0);
  assert.ok(run.players[1].guard < GUARD_MAX);
  assert.ok(!events.some(e => e.type === 'hit'));
});

test('a guard does not stop the stomp', () => {
  const stomp = twoRun();
  facing(stomp, 1);
  const hits = simulate(stomp, .6, both(press({ special: true, y: -1 }), () => ({ guard: true })));
  assert.ok(hits.some(e => e.type === 'hit' && e.move === 'stomp'), 'the stomp goes under a guard');
});

test('an empty guard breaks and leaves the buddy dizzy; it fills back up when let go', () => {
  const run = twoRun();
  facing(run);
  run.players[1].guard = .1;
  const events = simulate(run, .3, both(press({ hit: true }), () => ({ guard: true })));
  assert.ok(events.some(e => e.type === 'guard-break' && e.who === 1));
  assert.ok(run.players[1].stun > 0 || run.players[1].broken);
  assert.equal(run.players[1].guarding, false);
  const filled = run.players[1].guard;
  simulate(run, 3, () => [{}, {}]);
  assert.ok(run.players[1].guard > filled + .5);
  assert.equal(run.players[1].broken, false);
});

test('a press made just before the buddy is free still happens', () => {
  const run = twoRun();
  park(run.players[0], 0);
  run.players[1].out = 5;
  // Start a bop, then press jump during its wind-down: the jump comes out when the bop ends.
  const m = MOVES.bop;
  const end = Math.round((m.start + m.active + m.end) / DT);
  const early = end - Math.floor(BUFFER / DT) + 2;
  const events = simulate(run, .6, i => [i === 0 ? { hit: true } : i === early ? { jump: true } : {}]);
  assert.ok(events.some(e => e.type === 'jump' && e.who === 0));
  // Too early (before the buffer) is dropped.
  const late = twoRun();
  park(late.players[0], 0);
  late.players[1].out = 5;
  const missed = simulate(late, .6, i => [i === 0 ? { hit: true } : i === 2 ? { jump: true } : {}]);
  assert.ok(!missed.some(e => e.type === 'jump'));
});

test('a special with no direction throws a seed that flies and lands a hit', () => {
  const run = twoRun();
  park(run.players[0], -3);
  park(run.players[1], 2);
  run.players[0].face = 1;
  const events = simulate(run, .8, press({ special: true }));
  assert.ok(events.some(e => e.type === 'shot' && e.who === 0));
  const hit = events.find(e => e.type === 'hit' && e.move === 'shot');
  assert.ok(hit, 'the seed hits');
  assert.equal(run.players[1].damage, MOVES.shot.dmg);
  assert.equal(run.shots.length, 0);
});

test('seeds from both buddies pop each other', () => {
  const run = twoRun();
  park(run.players[0], -4);
  park(run.players[1], 4);
  run.players[0].face = 1;
  run.players[1].face = -1;
  const events = simulate(run, .8, () => [{ special: true }, { special: true }].map((x, i) => x));
  assert.ok(events.filter(e => e.type === 'shot').length >= 2);
  assert.ok(!events.some(e => e.type === 'hit'));
  assert.equal(run.players[0].damage + run.players[1].damage, 0);
});

test('buddies push apart instead of standing inside each other, and never off the stump', () => {
  const run = twoRun();
  park(run.players[0], 0);
  park(run.players[1], .1);
  const main = run.stage.platforms.find(p => p.solid);
  simulate(run, .1, () => [{}, {}]);
  assert.ok(run.players[1].x - run.players[0].x >= .84 - 1e-6);
  // Walking into a buddy at the very edge leaves it on the stump.
  const edge = twoRun();
  park(edge.players[1], main.x2 - .05);
  park(edge.players[0], main.x2 - 1.2);
  simulate(edge, .6, () => [{ x: 1 }, {}]);
  assert.equal(edge.players[1].ground, true);
  assert.ok(edge.players[1].x <= main.x2 + 1e-6);
  assert.ok(edge.players[0].x < edge.players[1].x);
  // A dodge slips through.
  const roll = twoRun();
  park(roll.players[0], -.5);
  park(roll.players[1], .5);
  simulate(roll, .25, i => [i === 0 ? { dodge: true, x: 1 } : { x: 1 }, {}]);
  assert.ok(roll.players[0].x > roll.players[1].x - .5);
});

test('three jumps in all, an air jump steers, and a short jump grabs the edge', () => {
  const run = twoRun();
  run.players[1].out = 5;
  park(run.players[0], 0);
  assert.equal(run.players[0].airJumps, AIR_JUMPS);
  const jumps = simulate(run, 1, i => [{ jump: i % 20 === 0, x: i > 30 ? 1 : 0 }]).filter(e => e.type === 'jump');
  assert.equal(jumps.length, 1 + AIR_JUMPS);
  assert.ok(jumps.slice(1).every(e => e.air));

  const ledge = twoRun();
  ledge.players[1].out = 5;
  const main = ledge.stage.platforms.find(p => p.solid);
  park(ledge.players[0], main.x2 + .6, main.y - 1);
  Object.assign(ledge.players[0], { ground: false, vy: -1, airJumps: 0 });
  const events = simulate(ledge, .4, () => [{ x: -1 }]);
  assert.ok(events.some(e => e.type === 'ledge'));
  assert.equal(ledge.players[0].on, main);
  // Not when drifting away from it.
  const away = twoRun();
  away.players[1].out = 5;
  park(away.players[0], main.x2 + .6, main.y - 1);
  Object.assign(away.players[0], { ground: false, vy: -1, airJumps: 0 });
  assert.ok(!simulate(away, .4, () => [{ x: 1 }]).some(e => e.type === 'ledge'));
});

test('the new power-ups: spicy seeds fan out, freeze touch, whirlwind, and a 1-up', () => {
  const spicy = twoRun();
  park(spicy.players[0], -3);
  spicy.players[1].out = 5;
  givePower(spicy, 0, 'spicy');
  const shots = simulate(spicy, .3, press({ special: true })).filter(e => e.type === 'shot');
  assert.equal(shots.length, 3);
  assert.ok(shots.every(e => e.hot));

  const ice = twoRun();
  facing(ice);
  givePower(ice, 0, 'ice');
  const hit = simulate(ice, .2, press({ hit: true })).find(e => e.type === 'hit');
  assert.ok(hit.ice);
  assert.ok(ice.players[1].frozen > 0 && ice.players[1].frozen <= ICE_TIME);

  const whirl = twoRun();
  park(whirl.players[0], 0);
  park(whirl.players[1], WHIRL_R * .6);
  givePower(whirl, 0, 'whirl');
  const gusts = simulate(whirl, .1, () => [{}, {}]).filter(e => e.type === 'hit' && e.move === 'whirl');
  assert.equal(gusts.length, 1);
  assert.ok(whirl.players[1].vx > 0);

  const up = twoRun();
  up.players[0].lives = 1;
  givePower(up, 0, 'oneup');
  assert.equal(up.players[0].lives, 2);
  givePower(up, 0, 'oneup');
  givePower(up, 0, 'oneup');
  assert.equal(up.players[0].lives, LIVES + 1);
  for (const id of Object.keys(POWERS)) assert.ok(POWERS[id].shout && POWERS[id].icon && POWERS[id].odds > 0, id);
});

test('the rival buddy guards and throws seeds', () => {
  let guarded = 0, threw = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const run = makeRun(3, false, false, seed);
    const events = simulate(run, 20, i => [{ x: Math.sin(i / 50), hit: i % 30 === 0, special: i % 90 === 0 }]);
    guarded += events.filter(e => e.type === 'guard-up' && e.who === 1).length;
    threw += events.filter(e => e.type === 'shot' && e.who === 1).length;
  }
  assert.ok(guarded > 0, 'guards');
  assert.ok(threw > 0, 'throws seeds');
});

test('the stat card counts the whole match: hits, damage, KOs, gifts, and super moves', () => {
  const run = twoRun();
  for (const s of brawlStats(run)) for (const k of ['wins', ...STAT_KEYS]) assert.equal(s[k], 0, k);
  // A bop lands.
  park(run.players[0], -.5);
  park(run.players[1], .3);
  run.players[0].face = 1;
  simulate(run, .2, press({ hit: true }));
  let [a, b] = brawlStats(run);
  assert.equal(a.hits, 1);
  assert.equal(a.damage, MOVES.bop.dmg);
  assert.equal(b.hits, 0);
  // A guarded bop is no hit and no damage.
  park(run.players[0], -.5);
  park(run.players[1], .3);
  run.players[0].face = 1;
  run.players[1].face = -1;
  simulate(run, .3, i => [i === 0 ? { hit: true } : {}, { guard: true }]);
  [a] = brawlStats(run);
  assert.equal(a.hits, 1);
  // A special is a super move, landed or not.
  park(run.players[0], -4);
  park(run.players[1], 4);
  simulate(run, .5, press({ special: true }));
  [a] = brawlStats(run);
  assert.equal(a.supers, 1);
  // A gift opened.
  givePower(run, 1, 'speed');
  givePower(run, 1, 'nothing');
  assert.equal(brawlStats(run)[1].gifts, 1);
  // KOs and rounds won add up over the match, though each round starts fresh buddies.
  for (let round = 0; round < ROUNDS_TO_WIN; round++) {
    for (let life = 0; life < LIVES; life++) {
      run.players[1].out = 0;
      park(run.players[1], BLAST.right + 1, 2);
      step(run, DT, []);
    }
    nextRound(run);
  }
  [a, b] = brawlStats(run);
  assert.equal(a.kos, LIVES * ROUNDS_TO_WIN);
  assert.equal(a.wins, ROUNDS_TO_WIN);
  assert.equal(b.wins, 0);
  assert.equal(a.hits, 1, 'the match keeps its numbers across rounds');
  const rows = statRows([a, b]);
  const row = label => rows.find(r => r.label === label);
  assert.equal(row('Bopped off').lead, 0);
  assert.deepEqual(row('Bopped off').values, [LIVES * ROUNDS_TO_WIN, 0]);
  assert.deepEqual(row('Damage dealt').text, [MOVES.bop.dmg + '%', '0%']);
  assert.equal(row('Gifts opened').lead, 1);
  assert.equal(row('Rounds won'), undefined, 'the rounds won are the big numbers at the top, not a row');
});

test('a whole match against the rival buddy keeps the stat card honest', () => {
  for (const mode of [1, 3]) {
    const run = makeRun(mode, false, false, 31 + mode);
    let kos = [0, 0];
    for (let t = 0; t < 600 && !run.done; t += DT) {
      for (const e of step(run, DT, [botInput(run, 0, DT)])) if (e.type === 'ko') kos[1 - e.who]++;
      if (run.roundOver) nextRound(run);
    }
    assert.ok(run.done, MODES[mode - 1].name);
    const stats = brawlStats(run);
    assert.deepEqual(stats.map(s => s.kos), kos);
    assert.deepEqual(stats.map(s => s.wins), run.wins);
    for (const s of stats) {
      assert.ok(s.damage >= s.hits * 3, 'each hit deals some damage');
      assert.ok(s.hits + s.supers > 0);
    }
  }
  assert.equal(statRows(brawlStats(makeRun())).some(r => r.label === 'Gifts opened'), false, 'no gifts, no gift row');
});

test('the three levels play far apart: Easy is slow and wobbly, Very tough quick and sharp', () => {
  const [easy, , tough] = MODES;
  assert.ok(easy.think >= tough.think * 4, 'Easy thinks much slower');
  assert.ok(easy.aim <= tough.aim / 3, 'Easy swings far less often');
  assert.ok(easy.speed <= .65 && tough.speed === 1);
  assert.equal(easy.dodge, 0);
  assert.ok(easy.recover < MODES[1].recover && tough.recover === 1);
  // Bot against bot: a Very tough rival beats an Easy one.
  let tough_wins = 0;
  for (const seed of [3, 5, 8]) {
    const run = makeRun(3, false, false, seed);
    for (let t = 0; t < 600 && !run.done; t += DT) {
      run.spec = MODES[0];
      const easyInput = botInput(run, 0, DT);
      run.spec = MODES[2];
      step(run, DT, [easyInput]);
      if (run.roundOver) nextRound(run);
    }
    if (run.winner === 1) tough_wins++;
  }
  assert.ok(tough_wins >= 2, 'Very tough won ' + tough_wins + ' of 3');
});

test('an Easy rival sometimes flails off the stump; a Very tough one always heads straight back', () => {
  const comeBack = (mode, seed) => {
    const run = makeRun(mode, false, false, seed);
    const main = run.stage.platforms.find(p => p.solid);
    park(run.players[0], -3);
    // Just after a big bop flung it off the right edge, dazed for a moment.
    park(run.players[1], main.x2 + 1, 1.5);
    Object.assign(run.players[1], { ground: false, vx: 14, vy: 8.7, stun: .5, airJumps: 2 });
    simulate(run, 3, () => [{}]);
    return run.players[1].lives === LIVES;
  };
  const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
  assert.ok(seeds.every(seed => comeBack(3, seed)), 'Very tough');
  assert.ok(seeds.some(seed => !comeBack(1, seed)), 'Easy falls now and then');
  assert.ok(seeds.some(seed => comeBack(1, seed)), 'Easy still gets back sometimes');
});

test('each win in a row sharpens the rival a third of the way to the next level', () => {
  assert.equal(botSpec(1, 0), MODES[0]);
  const one = botSpec(1, 1), two = botSpec(1, 2);
  assert.equal(one.name, 'Easy');
  assert.ok(Math.abs(one.think - (MODES[0].think + (MODES[1].think - MODES[0].think) / 3)) < 1e-3);
  assert.ok(Math.abs(two.aim - (MODES[0].aim + (MODES[1].aim - MODES[0].aim) * 2 / 3)) < 1e-3);
  assert.ok(MODES[0].think > one.think && one.think > two.think && two.think > MODES[1].think);
  // Below the top level the streak never reaches the next level's numbers (it moves up instead).
  assert.deepEqual(botSpec(2, 9), botSpec(2, LEVEL_UP_WINS - 1));
  // On Very tough it keeps sharpening, up to TOP.
  assert.ok(botSpec(3, 1).dodge > MODES[2].dodge);
  for (const key of ['think', 'aim', 'dodge', 'guard', 'special']) assert.ok(Math.abs(botSpec(3, TOP_STEPS)[key] - TOP[key]) < 1e-3, key);
  assert.deepEqual(botSpec(3, 50), botSpec(3, TOP_STEPS));
  for (let level = 1; level <= 3; level++) for (let s = 0; s <= 5; s++) assert.ok(botSpec(level, s).speed <= 1);
  // sharpen points a run at the streak's numbers; two players have no rival to change.
  assert.equal(sharpen(makeRun(2, false, false, 1), 1).spec.think, botSpec(2, 1).think);
  assert.equal(sharpen(makeRun(2, false, true, 1), 2).spec, MODES[1]);
});

test('the ladder: learner level first, a picked level sticks, three wins in a row move up', () => {
  const none = readLadder(null);
  assert.deepEqual(none, { level: 0, streak: 0, picked: false });
  assert.deepEqual(readLadder('{bad'), none);
  assert.deepEqual(readLadder('{"level":9,"streak":-3,"picked":"yes"}'), { level: 3, streak: 0, picked: false });
  // Nothing saved: the learner's level, or Easy while it is unknown.
  assert.equal(startLadder(none, 0).level, 1);
  assert.equal(startLadder(none, 2).level, 2);
  assert.equal(startLadder(none, 3.2).level, 3);
  // Played up to Harder by winning: a level-1 learner stays on Harder; a level-3 learner starts there, streak fresh.
  const played = readLadder(writeLadder({ level: 2, streak: 1, picked: false }));
  assert.deepEqual(startLadder(played, 1), { level: 2, streak: 1, picked: false });
  assert.deepEqual(startLadder(played, 3), { level: 3, streak: 0, picked: false });
  // Picked by the child: that level wins over the learner's.
  const picked = pickLevel(startLadder(none, 3), 1);
  assert.deepEqual(picked, { level: 1, streak: 0, picked: true });
  assert.deepEqual(startLadder(readLadder(writeLadder(picked)), 3), picked);
  assert.equal(pickLevel({ level: 2, streak: 2, picked: false }, 2).streak, 2, 'the same level keeps the streak');
  // Wins and losses.
  let ladder = { level: 1, streak: 0, picked: false };
  const ups = [];
  for (const won of [true, false, true, true, true, true]) {
    const next = afterMatch(ladder, won);
    ladder = next.ladder;
    ups.push(next.levelUp);
  }
  assert.deepEqual(ups, [false, false, false, false, true, false]);
  assert.deepEqual(ladder, { level: 2, streak: 1, picked: false });
  ladder = { level: 3, streak: 0, picked: true };
  for (let i = 0; i < 5; i++) assert.equal(afterMatch(ladder, true).levelUp, false), ladder = afterMatch(ladder, true).ladder;
  assert.deepEqual(ladder, { level: 3, streak: 5, picked: true });
  assert.equal(afterMatch(ladder, false).ladder.streak, 0);
  assert.equal(streakTag(0), '');
  assert.equal(MODES[1].name + streakTag(2), 'Harder · 🔥2');
});
