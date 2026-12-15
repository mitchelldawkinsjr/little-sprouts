/**
 * The reward loop around a round: a play streak, sprout growth, a perfect-round bonus,
 * stickers, per-game mastery stars, and the next star shop treasure.
 *
 * Profile fields (all optional, so older saves still work):
 *   streak    { days, last, best }: days in a row with a game started; `last` is a local
 *             YYYY-MM-DD. A missed day starts the count again at 1, with no penalty.
 *   perfect   rounds finished with every answer right on the first try.
 *   stickers  ids of stickers the learner has already been shown.
 *
 * Everything here is pure, so it can be tested without the page.
 */
import { GEAR, ownedGear, starsToSpend } from './shop.mjs?v=shop3';
import { spriteGrow } from './profiles.mjs?v=buddy1';

const count = (value) => Math.max(0, Math.floor(+value) || 0);

/** Stars at which the sprout reaches growth stages 2 to 5 (see spriteGrow). */
export const GROW_AT = [1, 8, 20, 40];

/** How far the sprout is toward its next growth stage. `need` is 0 once it is fully grown. */
export function growProgress(stars) {
  const n = count(stars);
  const stage = spriteGrow(n);
  const next = GROW_AT.find(at => at > n) || 0;
  if (!next) return { stage, next: 0, need: 0, pct: 100 };
  const from = [...GROW_AT].reverse().find(at => at <= n) || 0;
  return { stage, next, need: next - n, pct: Math.round((n - from) / (next - from) * 100) };
}

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayNumber(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) : NaN;
}

/** Days in a row up to today. 0 when the last play was before yesterday (or never). */
export function playStreak(profile, today = dayKey()) {
  const streak = profile?.streak;
  const gap = dayNumber(today) - dayNumber(streak?.last);
  return gap === 0 || gap === 1 ? Math.max(1, count(streak?.days)) : 0;
}

/** Count today as a play day. The same day twice changes nothing. */
export function markPlayDay(profile, today = dayKey()) {
  const streak = profile?.streak || {};
  const gap = dayNumber(today) - dayNumber(streak.last);
  if (gap === 0) return profile;
  const days = gap === 1 ? Math.max(1, count(streak.days)) + 1 : 1;
  return { ...profile, streak: { days, last: today, best: Math.max(count(streak.best), days) } };
}

/** One bonus star for a whole round right on the first try. Short rounds do not count. */
export function perfectBonus(rounds, firstRight) {
  const n = count(rounds);
  return n >= 5 && count(firstRight) >= n ? 1 : 0;
}

/** Games this learner has finished at least one round of. */
export function gamesTried(profile) {
  return Object.keys(profile?.skills || {}).length;
}

export const STICKERS = [
  { id: 'first-round', icon: '🌱', name: 'First round', about: 'Finish a round.', test: p => count(p.sessions) >= 1 },
  { id: 'ten-rounds', icon: '🌿', name: 'Ten rounds', about: 'Finish 10 rounds.', test: p => count(p.sessions) >= 10 },
  { id: 'fifty-rounds', icon: '🌳', name: 'Big tree', about: 'Finish 50 rounds.', test: p => count(p.sessions) >= 50 },
  { id: 'perfect', icon: '🎯', name: 'Perfect round', about: 'Get every answer right on the first try.', test: p => count(p.perfect) >= 1 },
  { id: 'perfect-five', icon: '🦅', name: 'Sharp eyes', about: 'Play 5 perfect rounds.', test: p => count(p.perfect) >= 5 },
  { id: 'explorer', icon: '🧭', name: 'Explorer', about: 'Try 5 different games.', test: p => gamesTried(p) >= 5 },
  { id: 'adventurer', icon: '🗺️', name: 'Adventurer', about: 'Try 15 different games.', test: p => gamesTried(p) >= 15 },
  { id: 'stars-25', icon: '⭐', name: '25 stars', about: 'Earn 25 learning stars.', test: p => count(p.stars) >= 25 },
  { id: 'stars-100', icon: '🌟', name: '100 stars', about: 'Earn 100 learning stars.', test: p => count(p.stars) >= 100 },
  { id: 'streak-3', icon: '💧', name: 'Three days', about: 'Play 3 days in a row.', test: p => count(p.streak?.best) >= 3 },
  { id: 'streak-7', icon: '🌈', name: 'Whole week', about: 'Play 7 days in a row.', test: p => count(p.streak?.best) >= 7 },
  { id: 'dressed', icon: '🎩', name: 'Dressed up', about: 'Get something from the star shop.', test: p => ownedGear(p).length >= 1 }
];

/** Ids of every sticker this profile has earned, in book order. */
export function earnedStickers(profile) {
  const p = profile || {};
  return STICKERS.filter(sticker => sticker.test(p)).map(sticker => sticker.id);
}

/**
 * Stickers earned but not yet shown. Returns { fresh, profile }: `fresh` is the sticker
 * objects to celebrate, and `profile` remembers them so they are celebrated once.
 */
export function collectStickers(profile) {
  const seen = Array.isArray(profile?.stickers) ? profile.stickers : [];
  const earned = earnedStickers(profile);
  const freshIds = earned.filter(id => !seen.includes(id));
  if (!freshIds.length) return { fresh: [], profile };
  return {
    fresh: STICKERS.filter(sticker => freshIds.includes(sticker.id)),
    profile: { ...profile, stickers: earned }
  };
}

/**
 * Mastery stars for one game at one level, from its practice record:
 * 0 not played, 1 played, 2 at least 60% first tries, 3 at least 80% over 10 or more questions.
 */
export function masteryStars(record) {
  const total = count(record?.total);
  if (!total) return 0;
  const rate = count(record?.correct) / total;
  if (total >= 10 && rate >= 0.8) return 3;
  return rate >= 0.6 ? 2 : 1;
}

/**
 * The next thing to save for in the star shop.
 * { item, need }: need is 0 when the learner can buy it now. null when everything is owned.
 * Prefers the cheapest thing still out of reach, so there is always a goal ahead; when
 * every remaining item is affordable, it is the priciest one they can buy.
 */
export function nextTreasure(profile) {
  const owned = ownedGear(profile);
  const have = starsToSpend(profile);
  const left = GEAR.filter(item => !owned.includes(item.id)).sort((a, b) => a.price - b.price);
  if (!left.length) return null;
  const ahead = left.find(item => item.price > have);
  const item = ahead || left[left.length - 1];
  return { item, need: Math.max(0, item.price - have) };
}

/** True when the learner can buy at least one thing right now. */
export function canBuySomething(profile) {
  const owned = ownedGear(profile);
  const have = starsToSpend(profile);
  return GEAR.some(item => !owned.includes(item.id) && item.price <= have);
}
