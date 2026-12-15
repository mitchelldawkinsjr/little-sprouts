import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GROW_AT, STICKERS, canBuySomething, collectStickers, dayKey, earnedStickers, gamesTried, growProgress,
  markPlayDay, masteryStars, nextTreasure, perfectBonus, playStreak
} from '../logic/rewards.mjs';
import { spriteGrow } from '../logic/profiles.mjs';

test('growth progress follows the sprout stages', () => {
  GROW_AT.forEach((at, i) => {
    assert.equal(spriteGrow(at), i + 2);
    assert.equal(spriteGrow(at - 1), i + 1);
  });
  assert.deepEqual(growProgress(0), { stage: 1, next: 1, need: 1, pct: 0 });
  assert.deepEqual(growProgress(14), { stage: 3, next: 20, need: 6, pct: 50 });
  assert.deepEqual(growProgress(40), { stage: 5, next: 0, need: 0, pct: 100 });
  assert.equal(growProgress('junk').stage, 1);
});

test('a play streak counts days in a row and restarts gently', () => {
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
  let p = markPlayDay({}, '2026-01-05');
  assert.deepEqual(p.streak, { days: 1, last: '2026-01-05', best: 1 });
  assert.equal(markPlayDay(p, '2026-01-05'), p);
  p = markPlayDay(p, '2026-01-06');
  p = markPlayDay(p, '2026-01-07');
  assert.equal(p.streak.days, 3);
  assert.equal(playStreak(p, '2026-01-07'), 3);
  assert.equal(playStreak(p, '2026-01-08'), 3, 'still alive the next morning');
  assert.equal(playStreak(p, '2026-01-09'), 0);
  p = markPlayDay(p, '2026-01-10');
  assert.deepEqual(p.streak, { days: 1, last: '2026-01-10', best: 3 });
  // Month and year edges.
  assert.equal(markPlayDay({ streak: { days: 2, last: '2025-12-31', best: 2 } }, '2026-01-01').streak.days, 3);
  assert.equal(playStreak({}, '2026-01-01'), 0);
  assert.equal(playStreak({ streak: { days: 4, last: 'nonsense' } }, '2026-01-01'), 0);
});

test('a perfect round of five or more earns one bonus star', () => {
  assert.equal(perfectBonus(5, 5), 1);
  assert.equal(perfectBonus(10, 10), 1);
  assert.equal(perfectBonus(5, 4), 0);
  assert.equal(perfectBonus(3, 3), 0);
  assert.equal(perfectBonus(0, 0), 0);
});

test('stickers come from the profile and are celebrated once', () => {
  assert.deepEqual(earnedStickers({}), []);
  assert.deepEqual(earnedStickers(null), []);
  const p = { sessions: 1, perfect: 1, stars: 30, skills: { shapes: {}, count: {} }, streak: { best: 3 }, gear: ['hat'] };
  assert.equal(gamesTried(p), 2);
  assert.deepEqual(earnedStickers(p), ['first-round', 'perfect', 'stars-25', 'streak-3', 'dressed']);
  const first = collectStickers(p);
  assert.deepEqual(first.fresh.map(s => s.id), ['first-round', 'perfect', 'stars-25', 'streak-3', 'dressed']);
  const again = collectStickers(first.profile);
  assert.deepEqual(again.fresh, []);
  assert.equal(again.profile, first.profile);
  const more = collectStickers({ ...first.profile, sessions: 10 });
  assert.deepEqual(more.fresh.map(s => s.id), ['ten-rounds']);
  assert.equal(new Set(STICKERS.map(s => s.id)).size, STICKERS.length);
});

test('mastery stars read a practice record', () => {
  assert.equal(masteryStars(undefined), 0);
  assert.equal(masteryStars({ total: 5, correct: 1 }), 1);
  assert.equal(masteryStars({ total: 5, correct: 3 }), 2);
  assert.equal(masteryStars({ total: 5, correct: 5 }), 2, 'three stars need ten questions');
  assert.equal(masteryStars({ total: 10, correct: 8 }), 3);
});

test('the next treasure is always a goal ahead when one exists', () => {
  const broke = nextTreasure({ stars: 0 });
  assert.equal(broke.item.id, 'flower');
  assert.equal(broke.need, 3);
  assert.equal(canBuySomething({ stars: 0 }), false);
  const some = nextTreasure({ stars: 4 });
  assert.equal(some.item.price, 5);
  assert.equal(some.need, 1);
  assert.equal(canBuySomething({ stars: 4 }), true);
  const rich = nextTreasure({ stars: 500 });
  assert.equal(rich.need, 0);
  assert.equal(rich.item.price, 20);
  const spent = nextTreasure({ stars: 10, spent: 8 });
  assert.equal(spent.need, 1);
});
