import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SHOOTOUT, shotValue, nextMultiplier, pickSpot, clockText,
  createShootout, shootoutStandings, shootoutBoard, shootoutStats
} from '../logic/shootout.mjs';

const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

test('Moon shot shootout: the farther the shot, the more it is worth (2, 3 or 4)', () => {
  const [three, four] = SHOOTOUT.zones;
  assert.equal(shotValue(0.45), 2);
  assert.equal(shotValue(three), 3);
  assert.equal(shotValue(0.28), 3);
  assert.equal(shotValue(four), 4);
  assert.equal(shotValue(0.1), 4);
  assert.ok(four < three, 'the deep line is farther from the hoop');
});

test('Moon shot shootout: makes in a row raise the multiplier, a swish adds one, and it stops at 10', () => {
  assert.equal(nextMultiplier(1, false), 2);
  assert.equal(nextMultiplier(1, true), 3);
  assert.equal(nextMultiplier(9, true), 10);
  assert.equal(nextMultiplier(10, false), 10);
});

test('Moon shot shootout: ball spots stay on the court for each level and move away from the last spot', () => {
  for (const level of [1, 2, 3]) {
    for (let i = 0; i < 200; i++) {
      const x = pickSpot(Math.random, level);
      assert.ok(x >= 0.07 && x <= 0.5, `level ${level} spot ${x}`);
      if (level === 1) assert.ok(x > SHOOTOUT.zones[1], 'level 1 stays inside the deep line');
    }
  }
  // Level 1 reaches 2- and 3-point spots; only level 2 and up reach the 4-point zone.
  assert.equal(shotValue(pickSpot(() => 0, 1)), 3);
  assert.equal(shotValue(pickSpot(() => 0.999, 1)), 2);
  assert.equal(shotValue(pickSpot(() => 0, 3)), 4);
  const prev = 0.3;
  const next = pickSpot(() => (0.3 - 0.22) / (0.5 - 0.22), 1, prev);
  assert.ok(Math.abs(next - prev) >= 0.06, `moved from ${prev} to ${next}`);
});

test('Moon shot shootout: the clock reads like a game clock', () => {
  assert.equal(clockText(120), '2:00');
  assert.equal(clockText(65.2), '1:06');
  assert.equal(clockText(9), '0:09');
  assert.equal(clockText(-3), '0:00');
});

test('Moon shot shootout: a two-minute round scores by distance times the streak', () => {
  const run = createShootout();
  assert.equal(run.state.left, 120);
  assert.equal(run.state.mult, 1);
  run.shoot();
  assert.equal(run.make({ x: 0.4 }).points, 2);
  run.shoot();
  assert.equal(run.make({ x: 0.1 }).points, 8, 'a deep shot (4) at 2x');
  run.shoot();
  const swish = run.make({ x: 0.4, clean: true });
  assert.equal(swish.points, 6, 'a near shot at 3x');
  assert.equal(run.state.mult, 5, 'the swish added an extra step');
  run.shoot();
  run.miss();
  assert.equal(run.state.mult, 1);
  assert.equal(run.state.streak, 0);
  assert.equal(run.state.bestStreak, 3);
  assert.equal(run.state.score, 16);
  assert.equal(run.state.makes, 3);
  assert.equal(run.state.shots, 4);
});

test('Moon shot shootout: the clock runs down, waits while paused, and stops shots at the buzzer', () => {
  const run = createShootout();
  run.tick(30);
  assert.equal(run.state.left, 90);
  run.tick(30, true);
  assert.equal(run.state.left, 90, 'paused for a question');
  run.tick(200);
  assert.equal(run.state.left, 0);
  assert.equal(run.shoot(), false, 'no new shots after the buzzer');
  assert.equal(run.dueAsk(), '', 'no questions after the buzzer');
});

test('Moon shot shootout: a ball let go before the buzzer that drops after it earns the buzzer bonus', () => {
  const run = createShootout({ ask: false });
  run.shoot();
  run.tick(120);
  const r = run.make({ x: 0.4, late: true });
  assert.equal(r.points, 2 + SHOOTOUT.buzzerBonus);
  assert.equal(r.late, true);
});

test('Moon shot shootout: every fourth shot brings a bonus ball; a right answer adds time and a golden ball', () => {
  const run = createShootout();
  for (let i = 0; i < 3; i++) { run.shoot(); assert.equal(run.make({ x: 0.4 }).ask, ''); }
  run.shoot();
  assert.equal(run.make({ x: 0.4 }).ask, 'bonus');
  run.tick(50);
  run.answer('bonus', true);
  assert.equal(run.state.left, 120 - 50 + SHOOTOUT.bonusSeconds);
  assert.equal(run.state.golden, true);
  assert.equal(run.dueAsk(), '', 'the count starts over');
  run.shoot();
  const gold = run.make({ x: 0.4 });
  assert.equal(gold.golden, true);
  assert.equal(gold.points, 2 * 5 * 2, 'double points at 5x');
  assert.equal(run.state.golden, false, 'one golden ball only');
  assert.equal(run.state.asked, 1);
  assert.equal(run.state.right, 1);
});

test('Moon shot shootout: a wrong bonus answer gives no time and no golden ball, but play goes on', () => {
  const run = createShootout();
  for (let i = 0; i < 4; i++) { run.shoot(); run.miss(); }
  assert.equal(run.dueAsk(), 'bonus');
  run.answer('bonus', false);
  assert.equal(run.state.left, 120);
  assert.equal(run.state.golden, false);
  assert.equal(run.state.asked, 1);
  assert.equal(run.state.right, 0);
});

test('Moon shot shootout: a miss on a big streak asks a saver question that can keep the multiplier', () => {
  const run = createShootout();
  run.shoot(); run.make({ x: 0.4 });
  run.shoot(); run.make({ x: 0.4 });
  assert.equal(run.state.mult, 3);
  run.shoot();
  const miss = run.miss();
  assert.deepEqual(miss, { lost: 3, ask: 'saver' });
  assert.equal(run.state.mult, 1);
  run.answer('saver', true);
  assert.equal(run.state.mult, 3, 'saved');
  assert.equal(run.state.saved, 1);

  run.shoot();
  run.miss();
  run.answer('saver', false);
  assert.equal(run.state.mult, 1, 'a wrong answer lets the streak go');
});

test('Moon shot shootout: Arcade play asks no questions and practice has no clock', () => {
  const arcade = createShootout({ ask: false });
  for (let i = 0; i < 6; i++) { arcade.shoot(); arcade.make({ x: 0.4 }); }
  arcade.shoot();
  assert.deepEqual(arcade.miss(), { lost: 7, ask: '' });

  const practice = createShootout({ seconds: 0 });
  assert.equal(practice.timed, false);
  practice.tick(500);
  assert.equal(practice.shoot(), true, 'practice never runs out');
  practice.answer('bonus', true);
  assert.equal(practice.state.golden, true, 'a right answer still earns a golden ball');
  assert.equal(practice.state.left, Infinity);
});

test('Moon shot shootout: the device high scores keep each player’s best and say when it is a new best', () => {
  const list = [
    { name: 'Ava', score: 40, at: 1 },
    { name: 'Leo', score: 55, at: 2 },
    { name: 'ava', score: 12, at: 3 },
    { name: '', score: 99, at: 4 },
    { name: 'Bad', score: -1, at: 5 }
  ];
  assert.deepEqual(shootoutStandings(list).map(r => [r.name, r.score]), [['Leo', 55], ['Ava', 40]]);
  const lower = shootoutBoard(list, { name: 'Ava', score: 20, at: 9 });
  assert.equal(lower.newBest, false);
  assert.equal(lower.best, 40);
  assert.equal(lower.rank, 2);
  const higher = shootoutBoard(list, { name: 'Ava', score: 80, at: 9 });
  assert.equal(higher.newBest, true);
  assert.equal(higher.rank, 1);
  assert.deepEqual(higher.list.map(r => r.score), [80, 55]);
  const first = shootoutBoard([], { name: 'Mia', score: 0, at: 1 });
  assert.equal(first.newBest, false, 'a zero is not a high score');
  assert.equal(first.list.length, 1);
  assert.ok(shootoutBoard(Array.from({ length: 20 }, (_, i) => ({ name: `P${i}`, score: i })), { name: 'Z', score: 3 }).list.length <= SHOOTOUT.board);
});

test('Moon shot: only the 2-minute game and practice remain, and the host grades only shootout questions', () => {
  const mounts = readFileSync(new URL('../app/mounts.mjs', import.meta.url), 'utf8');
  const round = readFileSync(new URL('../app/round.mjs', import.meta.url), 'utf8');
  const host = readFileSync(new URL('../app/moon-shootout.mjs', import.meta.url), 'utf8');
  const court = readFileSync(new URL('../games/lunar.js', import.meta.url), 'utf8');
  const bundle = readFileSync(new URL('../tools/build/bundle.mjs', import.meta.url), 'utf8');
  assert.match(mounts, /\.outerHTML = m\.moonReadyBody\(rt, g\)/);
  assert.match(mounts, /m\.startMoonShootout\(rt, g\)/);
  assert.doesNotMatch(mounts + host, /armShot|moonClassic|g\.classic/, 'the answer-then-shoot round is gone');
  assert.match(round, /g\.mode === 'lunar' && g\.shootout\)[\s\S]{0,80}if \(!g\.asking\) return;/);
  assert.match(host, /id="moonTimed"/);
  assert.match(host, /id="moonPractice"/);
  assert.ok(host.indexOf('id="moonTimed"') < host.indexOf('id="moonPractice"'), 'the 2-minute game comes first');
  assert.match(host, /\$\('#moonTimed'\)\?\.focus\(\)/, 'the 2-minute game is the default pick');
  assert.doesNotMatch(round, /lunar[^\n]*freePlay[^\n]*words/);
  assert.match(host, /D\.applyRound\(rt\.p\(\), 'lunar'/);
  for (const hook of ['nextSpot', 'onReady', 'setHud', 'setGolden', 'drawCourt', 'zones', 'valueOf', 'get busy']) assert.ok(court.includes(hook), `court has ${hook}`);
  // The shootout loads on demand and stays out of the app bundle, which is near its size budget.
  assert.match(mounts, /import\('\.\/moon-shootout\.mjs\?v=/);
  assert.doesNotMatch(mounts + round, /from '\.\/moon-shootout\.mjs/);
  assert.match(bundle, /\/app\/moon-shootout\.mjs/);
  // The court loads on demand too.
  assert.match(mounts, /import\('\.\.\/games\/lunar\.js\?v=/);
  assert.doesNotMatch(mounts, /from '\.\.\/games\/lunar\.js/);
  assert.match(bundle, /\/games\/lunar\.js/);
  // It takes the app's own court and helpers, so no second copy of them loads.
  assert.doesNotMatch(host, /from '\.\.\/(games\/lunar\.js|logic\.mjs)|from '\.\/runtime/);
  assert.match(mounts, /m\.use\(\{ applyRound, mountLunar: court\.mountLunar, esc, sfx \}\)/);
});

test('Moon shot: a basketball court with distance lines, shared game sounds, and a full-screen stage', () => {
  const host = readFileSync(new URL('../app/moon-shootout.mjs', import.meta.url), 'utf8');
  const helpers = readFileSync(new URL('../app/helpers.mjs', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.match(host, /court: true,\s*zones: SHOOTOUT\.zones/);
  assert.match(host, /sound: false/, 'the court\'s own beeps are off so sounds do not double up');
  for (const kind of ['whoosh', 'swish', 'sparkle', 'powerup', 'drop', 'bell']) assert.match(host, new RegExp(`D\\.sfx\\?\\.\\('${kind}'\\)`), `plays ${kind}`);
  const own = helpers.match(/OWN_AUDIO = new Set\(\[([^\]]*)\]/);
  assert.ok(own && !own[1].includes("'lunar'"), 'Moon shot uses the shared game sounds');
  assert.match(css, /body:has\(\.playtop\) #arcade \.lj-stage\{flex:1;height:auto/);
});

test('Moon shot shootout: same seed, same spots', () => {
  const a = [pickSpot(seq(0.1, 0.9, 0.5), 2), pickSpot(seq(0.9), 2, 0.3)];
  const b = [pickSpot(seq(0.1, 0.9, 0.5), 2), pickSpot(seq(0.9), 2, 0.3)];
  assert.deepEqual(a, b);
});

test('Moon shot shootout: the stat card counts swishes, long shots, golden balls, buzzer beaters and the top streak', () => {
  const run = createShootout();
  const start = run.state;
  for (const k of ['swishes', 'deep', 'goldens', 'buzzers', 'bestShot']) assert.equal(start[k], 0, k);
  assert.equal(start.topMult, 1);
  run.shoot();
  run.make({ x: 0.4, clean: true });           // 2 points, a swish: 1x then 3x
  run.shoot();
  run.make({ x: 0.1 });                        // a deep 4 at 3x = 12
  run.shoot();
  run.miss();
  for (let i = 0; i < 4; i++) run.shoot();
  run.answer('bonus', true);                   // a golden ball next
  run.make({ x: 0.28 });                       // a 3 at 1x, golden: 6
  let s = run.state;
  assert.equal(s.swishes, 1);
  assert.equal(s.deep, 2);
  assert.equal(s.goldens, 1);
  assert.equal(s.topMult, 4, 'the biggest multiplier reached stays after a miss');
  assert.equal(s.bestShot, 12);
  run.tick(999);
  run.make({ x: 0.4, late: true });
  s = run.state;
  assert.equal(s.buzzers, 1);
  const rows = shootoutStats(s);
  const row = label => rows.find(r => r.label === label)?.value;
  assert.equal(row('Made'), `${s.makes} of ${s.shots}`);
  assert.equal(row('Shooting'), `${Math.round(s.makes / s.shots * 100)}%`);
  assert.equal(row('Most in a row'), '2');
  assert.equal(row('Top streak'), '4×');
  assert.equal(row('Long shots made'), '2');
  assert.equal(row('Best shot'), '+12');
  assert.equal(row('Swishes'), '1');
  assert.equal(row('Golden balls made'), '1');
  assert.equal(row('Buzzer beaters'), '1');
});

test('Moon shot shootout: a round with no makes still has a clean stat card', () => {
  const rows = shootoutStats(createShootout().state);
  assert.deepEqual(rows.map(r => r.label), ['Made', 'Shooting', 'Most in a row', 'Top streak', 'Long shots made']);
  assert.equal(rows[0].value, '0 of 0');
  assert.equal(rows[1].value, '–');
  assert.equal(shootoutStats({ makes: 3, shots: NaN })[0].value, '3 of 3', 'odd numbers never make more makes than shots');
  const host = readFileSync(new URL('../app/moon-shootout.mjs', import.meta.url), 'utf8');
  assert.match(host, /shootoutStats\(s\)\.map/);
  assert.match(host, /from '\.\.\/logic\/shootout\.mjs\?v=court2'/);
});
