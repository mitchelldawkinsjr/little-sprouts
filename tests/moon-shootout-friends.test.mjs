import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GROUP, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { SHOOTOUT, createShootout } from '../logic/shootout.mjs';
import {
  GAME, MAX_SHOT, MAX_SEED, TALLY_KEYS, TIE, friendClock, mirrorMoonOver, moonWinner, packMoonOver, packTally, readMoonOver,
  readMoonStart, readMoonTally, readTallyRow, resultLine, seededRandom, spotRun, versusRows, worldOf,
} from '../logic/shootout-friends.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), leave: () => room.detach(connection), events: () => inbox.filter(x => x.type === 'event').map(x => x.data) };
};

/** A short shootout: a swish, a deep make, a miss, a make. */
function played(extra = 0) {
  const run = createShootout({ ask: false });
  run.shoot(); run.make({ x: 0.4, clean: true });
  run.shoot(); run.make({ x: 0.1 });
  run.shoot(); run.miss();
  run.shoot(); run.make({ x: 0.28 });
  for (let i = 0; i < extra; i++) { run.shoot(); run.make({ x: 0.4 }); }
  return run.state;
}

test('Moon shot friend rooms hold two players; only the host starts and ends a game, both send tallies', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: GAME, now: () => now });
  assert.equal(GAME, 'moon-shot');
  assert.equal(groupCapacity('moon-shot'), 2);
  const host = peer(room), guest = peer(room);
  assert.equal(room.attach({ send(value) { assert.equal(value.reason, 'full'); } }), false);
  assert.equal(host.inbox[0].game, 'moon-shot');

  const tally = (fields = {}) => ({ t: 'tally', m: 7, n: packTally(played()), done: 0, ...fields });
  const over = { t: 'over', ...packMoonOver(7, played(1), played()) };
  guest.send({ t: 'start', m: 7, level: 2 });
  guest.send(over);
  assert.deepEqual(host.events(), [], 'a guest cannot start or end the game');

  host.send({ t: 'start', m: 7, level: 2 });
  assert.deepEqual(guest.events().at(-1), { t: 'start', m: 7, level: 2 });
  host.send(tally());
  assert.equal(guest.events().at(-1).t, 'tally', 'the host sends its own numbers too');
  guest.send(tally({ done: 1 }));
  assert.equal(host.events().at(-1).done, 1);
  host.send(over);
  assert.equal(guest.events().at(-1).t, 'over');

  const before = host.inbox.length;
  for (const bad of [
    { t: 'tally', m: 7, n: [1, 2, 3], done: 0 },
    tally({ m: 0 }), tally({ m: MAX_SEED + 1 }), tally({ m: 1.5 }), tally({ done: 2 }), tally({ done: true }),
    tally({ n: packTally(played()).map((n, i) => i === 0 ? 10000 : n) }),
    tally({ n: packTally(played()).map((n, i) => i === 0 ? 2.5 : n) }),
    tally({ n: packTally(played()).map((n, i) => i === 0 ? -1 : n) }),
    { t: 'snap', m: 7 }, { t: 'input', x: 0 }, { t: 'hi', kind: 'fox' }, { t: 'pause' },
  ]) guest.send(bad);
  assert.equal(host.inbox.length, before, 'odd, out-of-range or unknown messages never reach the friend');
  for (const bad of [{ t: 'start', m: 7, level: 4 }, { t: 'start', m: 7, level: 0 }, { t: 'start', level: 1 },
    { ...over, winner: 3 }, { ...over, stats: [over.stats[0]] }, { ...over, stats: [over.stats[0], [1]] }]) host.send(bad);
  assert.equal(guest.events().at(-1).t, 'over', 'the host is checked the same way');
  assert.equal(guest.events().length, 3);

  // The guest's tallies have a budget per second, like the other games' events.
  now += 2000;
  for (let i = 0; i < 100; i++) guest.send(tally());
  assert.equal(host.events().filter(d => d.t === 'tally').length, 1 + 80);
});

test('Moon shot friend messages stay small: the biggest result fits the room\'s limit', () => {
  const big = Object.fromEntries(TALLY_KEYS.map(k => [k, 99999]));
  const over = { t: GROUP, type: 'event', data: { t: 'over', ...packMoonOver(MAX_SEED, big, big) } };
  const text = JSON.stringify(over);
  assert.ok(text.length < 400, `a result is ${text.length} bytes`);
  assert.ok(readGroup(text));
  const tally = JSON.stringify({ t: GROUP, type: 'event', data: { t: 'tally', m: MAX_SEED, n: packTally(big), done: 1 } });
  assert.ok(tally.length < 200, `a tally is ${tally.length} bytes`);
});

test('Moon shot with a friend: the same seed gives both players the same court and the same spots, ball by ball', () => {
  for (const level of [1, 2, 3]) {
    const a = spotRun(123456, level), b = spotRun(123456, level);
    assert.equal(a.first, b.first);
    let pa = a.first, pb = b.first;
    for (let i = 0; i < 60; i++) {
      pa = a.next(pa);
      pb = b.next(pb);
      assert.equal(pa, pb, `spot ${i + 1} on level ${level}`);
    }
  }
  const one = spotRun(1, 3), two = spotRun(2, 3);
  const seq = run => { let p = run.first; return [p, ...Array.from({ length: 8 }, () => (p = run.next(p)))]; };
  assert.notDeepEqual(seq(one), seq(two), 'another game has other spots');
  // Level 1 stays near the hoop; deeper levels reach the 4-point line.
  assert.ok(seq(spotRun(9, 1)).every(x => x >= 0.22 && x <= 0.5));
  assert.ok(seq(spotRun(9, 3)).every(x => x >= 0.07 && x <= 0.5));
  assert.deepEqual([1, 2, 3, 0, 9].map(worldOf), ['moon', 'mars', 'earth', 'moon', 'earth']);
  const r = seededRandom(5);
  const first = [r(), r(), r()];
  assert.ok(first.every(n => n >= 0 && n < 1));
  const again = seededRandom(5);
  assert.deepEqual([again(), again(), again()], first);
});

test('Moon shot with a friend: a tally carries the stat list numbers, and odd rows are turned away', () => {
  const s = played(2);
  const row = packTally(s);
  assert.equal(row.length, TALLY_KEYS.length);
  const back = readTallyRow(row);
  for (const k of TALLY_KEYS) assert.equal(back[k], s[k], k);
  assert.deepEqual(readTallyRow(packTally({})), { ...Object.fromEntries(TALLY_KEYS.map(k => [k, 0])), mult: 1, topMult: 1 });

  const swap = (k, v) => row.map((n, i) => TALLY_KEYS[i] === k ? v : n);
  for (const [k, v] of [['makes', s.shots + 1], ['bestStreak', s.makes + 1], ['streak', s.bestStreak + 1], ['mult', 11],
    ['topMult', 0], ['bestShot', MAX_SHOT + 1], ['swishes', s.makes + 1], ['score', 1], ['shots', 1000]]) {
    assert.equal(readTallyRow(swap(k, v)), null, `${k} ${v}`);
  }
  assert.equal(readTallyRow(row.slice(1)), null);
  assert.equal(readTallyRow('1,2,3'), null);
  assert.equal(readTallyRow(row.map(n => String(n))), null);

  // The best single shot the rules allow fits under MAX_SHOT.
  const run = createShootout({ ask: true });
  for (let i = 0; i < 12; i++) { run.shoot(); run.make({ x: 0.1, clean: true }); }
  run.answer('bonus', true);
  run.tick(999);
  const last = run.make({ x: 0.1, late: true });
  assert.ok(last.points <= MAX_SHOT, `${last.points} <= ${MAX_SHOT}`);
  assert.equal(last.points, MAX_SHOT);
  assert.equal(SHOOTOUT.maxMult, 10);
});

test('Moon shot with a friend: start, tally and result checks', () => {
  assert.deepEqual(readMoonStart({ t: 'start', m: 42, level: 3 }), { m: 42, level: 3 });
  for (const bad of [null, {}, { t: 'start', m: 42 }, { t: 'start', m: 0, level: 1 }, { t: 'start', m: 42, level: 1.5 }, { t: 'tally', m: 42, level: 1 }]) {
    assert.equal(readMoonStart(bad), null);
  }
  const n = packTally(played());
  assert.equal(readMoonTally({ t: 'tally', m: 3, n, done: 1 }).done, true);
  assert.equal(readMoonTally({ t: 'tally', m: 3, n, done: 0 }).tally.score, played().score);
  assert.equal(readMoonTally({ t: 'tally', m: 3, n, done: '1' }), null);
  assert.equal(readMoonTally({ t: 'tally', m: 3, n: [...n, 0], done: 0 }), null);

  const host = played(3), guest = played();
  const over = packMoonOver(9, host, guest);
  assert.equal(over.winner, 0);
  const read = readMoonOver({ t: 'over', ...over });
  assert.equal(read.stats[0].score, host.score);
  assert.equal(readMoonOver({ t: 'over', ...over, winner: 1 }), null, 'the winner has to be the one the numbers show');
  assert.equal(readMoonOver({ t: 'over', ...over, winner: TIE }), null);
  assert.equal(readMoonOver({ t: 'over', ...over, stats: [over.stats[0], over.stats[0].slice(2)] }), null);

  // The guest sees the same result from its own side.
  const mine = mirrorMoonOver(read);
  assert.equal(mine.winner, 1);
  assert.equal(mine.stats[0].score, guest.score);
  assert.equal(mine.stats[1].score, host.score);
  const tie = readMoonOver({ t: 'over', ...packMoonOver(9, guest, guest) });
  assert.equal(tie.winner, TIE);
  assert.equal(mirrorMoonOver(tie).winner, TIE, 'a tie is a tie on both screens');

  assert.equal(moonWinner({ score: 10 }, { score: 4 }), 0);
  assert.equal(moonWinner({ score: 4 }, { score: 10 }), 1);
  assert.equal(moonWinner({ score: 4 }, { score: 4 }), TIE);
  assert.equal(resultLine(0, 30, 12), 'You win, 30 to 12!');
  assert.equal(resultLine(1, 12, 30), 'Your friend wins, 30 to 12.');
  assert.equal(resultLine(TIE, 20, 20), "It's a tie, 20 to 20!");
});

test('Moon shot with a friend: the result card puts the stat list side by side, You and Friend', () => {
  const mine = readTallyRow(packTally(played(1)));
  const theirs = readTallyRow(packTally({}));
  const rows = versusRows(mine, theirs);
  const labels = rows.map(r => r.label);
  assert.deepEqual(labels.slice(0, 5), ['Made', 'Shooting', 'Most in a row', 'Top streak', 'Long shots made']);
  assert.ok(labels.includes('Swishes'), 'a row one player has shows for both');
  assert.equal(rows.find(r => r.label === 'Swishes').friend, '0');
  assert.equal(rows.find(r => r.label === 'Best shot').friend, '+0');
  assert.equal(rows.find(r => r.label === 'Made').you, `${mine.makes} of ${mine.shots}`);
  assert.equal(rows.find(r => r.label === 'Made').friend, '0 of 0');
  assert.ok(!labels.includes('Buzzer beaters'), 'a row nobody has stays off');
  const flipped = versusRows(theirs, mine);
  assert.deepEqual(flipped.map(r => r.label), labels, 'both screens show the same rows');
  assert.deepEqual(flipped.map(r => r.you), rows.map(r => r.friend));
});

test('Moon shot with a friend: the shared clock counts in, runs 2 minutes from the start, and never goes below 0', () => {
  assert.equal(friendClock(1000, 0), 120, 'the count-in keeps the full 2 minutes');
  assert.equal(friendClock(1000, 1000), 120);
  assert.equal(friendClock(1000, 31000), 90);
  assert.equal(friendClock(1000, 1000 + 125000), 0);
  assert.equal(friendClock(NaN, 5), 120);
});

test('Moon shot with a friend: a full game through the room ends with the same result on both screens', () => {
  let now = 0;
  const room = makeGroupRoom({ game: GAME, now: () => now });
  const host = peer(room), guest = peer(room);
  host.send({ t: 'start', m: 31337, level: 1 });
  const start = readMoonStart(guest.events().at(-1));
  assert.deepEqual(start, { m: 31337, level: 1 });
  const h = createShootout({ ask: false }), g = createShootout({ ask: false });
  const hs = spotRun(start.m, start.level), gs = spotRun(31337, 1);
  let hp = hs.first, gp = gs.first;
  for (let i = 0; i < 6; i++) {
    now += 100;
    h.shoot(); i % 3 ? h.make({ x: hp }) : h.miss();
    g.shoot(); i % 2 ? g.make({ x: gp }) : g.miss();
    hp = hs.next(hp); gp = gs.next(gp);
    assert.equal(hp, gp);
    host.send({ t: 'tally', m: start.m, n: packTally(h.state), done: 0 });
    guest.send({ t: 'tally', m: start.m, n: packTally(g.state), done: 0 });
  }
  h.end(); g.end();
  guest.send({ t: 'tally', m: start.m, n: packTally(g.state), done: 1 });
  const last = readMoonTally(host.events().at(-1));
  assert.equal(last.done, true);
  assert.equal(last.tally.score, g.state.score, 'the host has the friend\'s final numbers');
  assert.equal(readMoonTally(guest.events().at(-1)).tally.score, h.state.score, 'the friend sees the host\'s live score');
  host.send({ t: 'over', ...packMoonOver(start.m, h.state, last.tally) });
  const result = readMoonOver(guest.events().at(-1));
  const seen = mirrorMoonOver(result);
  assert.equal(seen.stats[0].score, g.state.score);
  assert.equal(seen.stats[1].score, h.state.score);
  const hostLine = resultLine(result.winner, h.state.score, g.state.score);
  const guestLine = resultLine(seen.winner, g.state.score, h.state.score);
  assert.equal(result.winner, h.state.score > g.state.score ? 0 : h.state.score < g.state.score ? 1 : TIE);
  assert.ok(/win|tie/.test(hostLine) && /win|tie/.test(guestLine));

  // The friend leaves: the host's room goes on with one player and can be joined again.
  guest.leave();
  assert.equal(host.inbox.at(-1).type, 'roster');
  assert.equal(host.inbox.at(-1).players.length, 1);
  const back = peer(room);
  assert.equal(back.inbox[0].type, 'welcome');
  assert.equal(host.inbox.at(-1).players.length, 2);
  // The host leaving closes the room for the friend.
  host.leave();
  assert.equal(back.inbox.at(-1).type, 'closed');
});

test('Moon shot: Play with a friend is on the Arcade start card and keeps the solo game as it was', () => {
  const host = read('app/moon-shootout.mjs');
  const glue = read('app/moon-friends.mjs');
  const mounts = read('app/mounts.mjs');
  assert.match(mounts, /import\('\.\/moon-shootout\.mjs\?v=court3'\)/);
  assert.match(host, /g\.freePlay \? '<button class="quiet" id="moonFriend"[^']*>🤝 Play with a friend<\/button>'/);
  assert.match(host, /import\('\.\/moon-friends\.mjs\?v=moon-friends1'\)/, 'the friend code loads only when asked for');
  assert.doesNotMatch(host, /from '\.\/moon-friends\.mjs/);
  assert.match(host, /if \(g\.shootout === 'friend'\)/);
  // The solo game still asks bonus-ball questions and saves the high score.
  assert.match(host, /createShootout\(\{ ask: !g\.freePlay, seconds: timed \? SHOOTOUT\.seconds : 0 \}\)/);
  assert.match(host, /saveMoonBoard\(rt, result\.list\)/);
  // The friend game: no questions, no stars, no high-score board.
  assert.match(glue, /createShootout\(\{ ask: false, seconds: FRIEND_SECONDS \}\)/);
  assert.doesNotMatch(glue, /applyRound|saveMoonBoard|fillPlayQuestion|askBeforePlay/);
  for (const words of ['🌍 Start room', '📶 Host on same Wi-Fi', '📶 Join on same Wi-Fi', 'Room code', 'Join room', 'Start game', 'Invite link', 'No questions or stars in friend games.']) {
    assert.ok(glue.includes(words), words);
  }
  assert.match(glue, /from '\.\.\/lib\/group-transport\.mjs\?v=moon-friends1'/);
  assert.match(glue, /url\.hash = 'play\/lunar'/, 'an invite opens the app on Moon shot');
});
