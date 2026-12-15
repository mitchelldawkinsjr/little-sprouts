/**
 * The reward loop on screen: the celebration on a round's result, the play streak chip,
 * the sticker book, and the "star shop" nudge. Rules live in logic/rewards.mjs.
 */
import {
  STICKERS, canBuySomething, collectStickers, earnedStickers, growProgress, markPlayDay, nextTreasure, perfectBonus, playStreak
} from '../logic/rewards.mjs?v=loop1';
import { starsToSpend } from '../logic/shop.mjs?v=shop3';
import { esc } from './runtime.mjs?v=lean-r2';

const CONFETTI = ['#f8ce6c', '#8caa6a', '#e8836b', '#7fb7d6', '#c79be0', '#ffd34d'];

/** Falling paper for a result screen. Pure CSS, hidden when the device asks for less motion. */
function confettiHtml(pieces = 28) {
  const bits = Array.from({ length: pieces }, (_, i) => {
    const left = (i * 37 + 11) % 100;
    const delay = ((i * 53) % 90) / 100;
    const spin = (i % 2 ? 1 : -1) * (240 + (i * 29) % 300);
    return `<i style="left:${left}%;background:${CONFETTI[i % CONFETTI.length]};animation-delay:${delay}s;--spin:${spin}deg;--drift:${((i * 17) % 60) - 30}px"></i>`;
  }).join('');
  return `<div class="confetti" aria-hidden="true">${bits}</div>`;
}

export function registerRewards(rt) {
  /** Starting any game counts today toward the play streak. */
  function notePlayDay() {
    const at = rt.data.active;
    const next = markPlayDay(rt.p());
    if (next !== rt.p()) rt.data.profiles[at] = next;
  }

  function streakChip() {
    const days = playStreak(rt.p());
    if (days < 2) return '';
    return `<span class="chip chip-water" title="Days in a row with a game played"><span aria-hidden="true">💧</span> ${days} days in a row</span>`;
  }

  /**
   * Call once after a learning round's stars are added. Adds the perfect-round bonus and any
   * new stickers to the profile, saves, and returns what the result screen shows and says.
   *   rounds, firstRight  the round, for the bonus (pass rounds 0 where a bonus makes no sense)
   *   starsBefore         lifetime stars before this round, to notice the sprout growing
   */
  function roundRewards({ rounds = 0, firstRight = 0, starsBefore = 0 } = {}) {
    const at = rt.data.active;
    let profile = rt.p();
    const bonus = perfectBonus(rounds, firstRight);
    if (bonus) {
      profile = {
        ...profile,
        stars: profile.stars + bonus,
        earned: (profile.earned | 0) + bonus,
        perfect: (profile.perfect | 0) + 1
      };
    }
    const collected = collectStickers(profile);
    profile = collected.profile;
    rt.data.profiles[at] = profile;
    rt.save();

    const lines = [];
    const spoken = [];
    if (bonus) {
      lines.push('<p class="reward-line gold"><span aria-hidden="true">🎯</span> Perfect round! <b>+1 bonus star</b></p>');
      spoken.push('Perfect round! One bonus star.');
    }
    const grew = growProgress(profile.stars).stage > growProgress(starsBefore).stage;
    if (grew) {
      lines.push('<p class="reward-line leaf"><span aria-hidden="true">🌱</span> Your sprout grew!</p>');
      spoken.push('Your sprout grew!');
    }
    const days = playStreak(profile);
    if (days >= 2) lines.push(`<p class="reward-line water"><span aria-hidden="true">💧</span> ${days} days in a row</p>`);
    if (collected.fresh.length) {
      const chips = collected.fresh.map(s => `<span class="sticker on new"><i aria-hidden="true">${s.icon}</i><b>${esc(s.name)}</b></span>`).join('');
      lines.push(`<div class="reward-stickers"><small>NEW ${collected.fresh.length === 1 ? 'STICKER' : 'STICKERS'}</small><div>${chips}</div></div>`);
      spoken.push(collected.fresh.length === 1 ? `New sticker: ${collected.fresh[0].name}.` : `${collected.fresh.length} new stickers!`);
    }
    // The shop nudge: stars ready to spend come first; otherwise the next thing to save for.
    const goal = nextTreasure(profile);
    const have = starsToSpend(profile);
    let shop = '';
    if (canBuySomething(profile)) {
      shop = `<button type="button" class="reward-shop ready" id="resultShop"><span aria-hidden="true">🛍</span> <span>You have <b>${have === 1 ? '1 star' : `${have} stars`}</b> to spend in the Star shop!</span></button>`;
    } else if (goal) {
      shop = `<button type="button" class="reward-shop" id="resultShop"><span aria-hidden="true">🛍</span> <span>${goal.need === 1 ? '1 more star' : `${goal.need} more stars`} for the <b>${esc(goal.item.name)}</b></span></button>`;
    }
    const celebrate = bonus || grew || collected.fresh.length;
    return {
      bonus,
      html: `${celebrate ? confettiHtml() : ''}<div class="rewards">${lines.join('')}${shop}</div>`,
      spoken: spoken.join(' '),
      wire() {
        const btn = document.getElementById('resultShop');
        if (btn) btn.onclick = () => rt.openShop();
        if (celebrate) window.sproutsSfx?.('sparkle');
      }
    };
  }

  /** The sticker book on the home screen: earned stickers in color, the rest as goals. */
  function stickerBookHtml() {
    const earned = earnedStickers(rt.p());
    const cells = STICKERS.map(s => {
      const on = earned.includes(s.id);
      return `<li class="sticker${on ? ' on' : ''}" title="${esc(s.about)}"><i aria-hidden="true">${on ? s.icon : '❔'}</i><b>${esc(s.name)}</b><small>${esc(s.about)}</small></li>`;
    }).join('');
    return `<section class="sticker-book" aria-label="Sticker book"><div class="sectionhead"><h2>Sticker book</h2><span>${earned.length} of ${STICKERS.length} collected</span></div><ul class="sticker-grid">${cells}</ul></section>`;
  }

  Object.assign(rt, { notePlayDay, streakChip, roundRewards, stickerBookHtml, confettiHtml });
}
