import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind, drawBuddy } from '../../lib/buddy2d.mjs?v=gear2';
import { readPad } from '../../lib/pad-core.mjs';
import { attachTouchControls, buttonSpot, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch4';
import { loadControls, padDown } from '../../lib/control-map.mjs?v=1';
import { wireButtons } from '../../lib/controls-panel.mjs?v=1';
import { CONTROLS, KEYS } from './controls.mjs?v=1';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import {
  LADDER_KEY, LIVES, MODES, POWERS, ROUNDS_TO_WIN, afterMatch, brawlStats, difficulty, givePower, makeRun, nextRound, pickLevel, readLadder,
  sharpen, startLadder, statRows, step, streakTag, writeLadder,
} from './logic.mjs?v=3';
import { COLORS, makeView } from './view.mjs?v=3';
import {
  makeBrawlFriends, mirrorEvent, mirrorOver, packBrawlSnapshot, packBrawlStats, readBrawlInput, readBrawlNext, readBrawlOver, readBrawlRound,
  readBrawlSnapshot, readBrawlStart, roomCode,
} from './friends.mjs?v=2';

const $ = id => document.getElementById(id);
// With no learner question from Little Sprouts (Arcade, two players, this page on its own),
// gift boxes still ask: a simple counting, color, or shape question made here.
let localIndex = 0;
const quiz = makeQuiz({
  local() {
    const q = localQuestion(Math.random, localIndex++);
    q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
    return q;
  },
});
let mode = 1, run = makeRun(), phase = 'loading', learning = false, two = false;
let count = 0, goAfterCount, flashFor = 0, roundWait = 0, snapCamera = true;
let touchDevice = isTouchDevice();
let kinds = ['fox', 'bear'], names = ['You', 'Bear'];
// Play with a friend: room is the connection's state. In a match the host runs the fight and
// the guest sends its buttons (friendIn) and draws the host's snapshots.
const idle = () => ({ x: 0, y: 0, jump: false, hit: false, special: false, dodge: false, guard: false });
let room = {}, friendMatch = false, friendKind = 'bear', remoteInput = idle(), friendIn = idle();
let lastPublish = -Infinity, lastInput = -Infinity, publishTimer, hostEvents = [];
const invitedRoom = roomCode(new URLSearchParams(location.search).get('room'));
const guest = () => friendMatch && !room.host;
const canvas = $('world');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = makeView(ctx, { reduced });
// Which controller button does each move, and where the screen buttons sit (Buttons in the menu).
const store = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
let controls = loadControls(store, CONTROLS);
// The level against the rival buddy and the wins in a row on it (logic.mjs, the step-up ladder),
// kept on this device. Until Little Sprouts sends the learner's level, the saved one (or Easy).
const savedLadder = () => { try { return readLadder(store?.getItem(LADDER_KEY)); } catch { return readLadder(null); } };
let ladder = startLadder(savedLadder());
mode = ladder.level;
function saveLadder() {
  try { store?.setItem(LADDER_KEY, writeLadder(ladder)); } catch { /* not saved */ }
}
const touch = attachTouchControls({
  half: 'left',
  tint: '#7cc95a',
  hints: { move: 'Move' },
  // Guard sits left of the bop button, held down to keep the leaf shield up.
  buttons: CONTROLS.actions.filter(a => a.touch).map(({ touch: b }) => (b.spot === 'guard' ? { ...b, position: v => guardSpot(v) } : b)),
  layout: controls.touch,
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz, .sprouts-controls, .sprouts-touch-edit',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];
// Buttons: a child picks which controller button does each move and where the screen buttons sit.
const buttons = wireButtons({ spec: CONTROLS, store, touch, button: $('buttons'), menu: [$('menu'), $('levels')], onChange(next) { controls = next; } });
function guardSpot(v) {
  const jump = buttonSpot(0, v, 36), hit = buttonSpot(2, v, 36);
  return { x: hit.x - (jump.x - hit.x) + 4, y: hit.y + 6 };
}

function fit() {
  const ratio = Math.min(2, devicePixelRatio || 1);
  const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  view.resize(width, height, ratio);
}
addEventListener('resize', fit);
fit();

/** The learner's buddy comes from the saved profile; the rival is the next buddy after it (ADR 0001). */
function setBuddy() {
  const mine = buddyKind();
  const rival = friendMatch ? friendKind : BUDDIES[(BUDDIES.indexOf(mine) + 1) % BUDDIES.length] || 'bear';
  kinds = [mine, rival];
  names = friendMatch ? ['You', 'Friend'] : two ? ['P1', 'P2'] : ['You', rival[0].toUpperCase() + rival.slice(1)];
}
function freshRun() {
  run = makeRun(mode, learning, two, (Math.random() * 2 ** 32) >>> 0);
  // Wins in a row sharpen the rival buddy; two players and friend brawls have none.
  if (!two && !friendMatch && mode === ladder.level) sharpen(run, ladder.streak);
  view.reset();
  snapCamera = true;
}
function levelButtons() {
  modes.forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i + 1 === mode));
    button.disabled = phase !== 'menu';
  });
}
for (const button of modes) button.addEventListener('click', () => {
  // A level the child picks sticks, over the learner's level from Little Sprouts.
  ladder = pickLevel(ladder, difficulty(+button.value));
  saveLadder();
  mode = ladder.level;
  freshRun();
  levelButtons();
  target();
});
function target() {
  const streak = phase === 'menu' && mode === ladder.level ? streakTag(ladder.streak) : '';
  $('target').textContent = MODES[mode - 1].name + streak + ' · ' + run.stage.name;
}
const padCount = () => {
  try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; }
};
function syncTouch() {
  touch.setVisible(phase === 'run');
  // The how-to card shows the buttons for this device: the screen, the keyboard, and any controller.
  $('how').dataset.device = touchDevice ? 'touch' : 'keys';
  $('how').toggleAttribute('data-pad', padCount() > 0);
  buttons.paint();
  // Two players share one keyboard, or a controller each. Learning play stays one learner.
  $('two').hidden = learning || phase !== 'menu' || (touchDevice && !padCount());
  // A friend on another device: Arcade only, so questions and stars stay with the learner.
  $('friend').hidden = learning || phase !== 'menu';
}
addEventListener('gamepadconnected', syncTouch);
addEventListener('gamepaddisconnected', syncTouch);
function resetInput() {
  keys.clear();
  touch.reset();
  for (const p of [...pressed, ...carry]) p.jump = p.hit = p.special = p.dodge = false;
  padWas.length = 0;
}
function setPhase(next) {
  // Close the Buttons card first, so it puts the menus back before this phase sets them.
  if (!['menu', 'pause'].includes(next) && buttons.panel.isOpen) buttons.panel.close();
  phase = next;
  resetInput();
  const live = phase === 'run';
  canvas.toggleAttribute('data-touch-ignore', !live);
  $('menu').hidden = !['loading', 'menu', 'pause', 'win', 'friends'].includes(phase);
  if (phase !== 'win') $('versus').hidden = true;
  $('friend-room').hidden = phase !== 'friends';
  $('play').hidden = phase === 'friends';
  $('levels').hidden = phase !== 'menu';
  $('hud').hidden = ['loading', 'menu', 'win'].includes(phase);
  $('pause').disabled = phase !== 'run' && phase !== 'count';
  $('count').hidden = phase !== 'count';
  $('quit').hidden = phase !== 'pause';
  $('buttons').hidden = phase !== 'menu' && phase !== 'pause';
  document.documentElement.style.touchAction = document.body.style.touchAction = live ? 'none' : 'auto';
  syncTouch();
  levelButtons();
}
function notice(line, seconds = 1.6) {
  $('notice').hidden = !line;
  $('notice').textContent = line;
  flashFor = seconds;
}
/** The announcer: a big arcade call-out across the middle of the screen. */
let shoutTimer;
function shout(text, icon = '', color = '#ffd43b') {
  const el = $('shout');
  el.hidden = false;
  el.style.setProperty('--shout', color);
  el.querySelector('.icon').textContent = icon;
  el.querySelector('.text').textContent = text;
  el.classList.remove('go');
  void el.offsetWidth; // restart the pop-in
  el.classList.add('go');
  clearTimeout(shoutTimer);
  shoutTimer = setTimeout(() => { el.hidden = true; }, 1500);
}
const SHOUT_COLORS = {
  big: '#ff7a7a', speed: '#ffd43b', bubble: '#8fd6ff', star: '#ffd43b', feather: '#d3b8ff', honey: '#ffc069',
  spicy: '#ff7a5c', ice: '#bfefff', whirl: '#a8eadb', oneup: '#8ce99a',
};
function powerUp(who, id) {
  const power = POWERS[id];
  sfx('powerup');
  view.effect({ type: 'power', who, power: id }, run);
  shout((two || who === 1 ? names[who].toUpperCase() + ': ' : '') + power.shout, power.icon, SHOUT_COLORS[id]);
}
const DESCRIPTION = 'Bop the other buddy off the stump!';
function home() {
  friendMatch = false;
  two = false;
  // Back from a friend brawl (the host may have picked another stage): the level for playing alone.
  mode = ladder.level;
  setBuddy();
  freshRun();
  setPhase('menu');
  $('eyebrow').textContent = 'LITTLE SPROUTS · BOP & BOUNCE';
  $('headline').textContent = 'Garden brawl';
  $('description').textContent = DESCRIPTION;
  $('target').hidden = false;
  target();
  $('play').textContent = learning ? 'Start learning play' : 'Start brawl';
  $('play').disabled = false;
  $('play').onclick = () => start(false);
  $('two').onclick = () => start(true);
  $('how').hidden = false;
  notice('');
}
function start(twoPlayers) {
  two = twoPlayers;
  setBuddy();
  freshRun();
  paintHud();
  openRound();
}
/** Each round starts with a question in learning play: answer it right to step onto the stump. */
async function openRound() {
  const label = 'Round ' + run.round;
  if (learning) {
    setPhase('question');
    await quiz.ask({ title: '🥊 ' + label, note: 'Answer right to start the round.', cheer: 'Yes! Let’s brawl!' });
    if (phase !== 'question') return;
  }
  if (friendMatch) {
    // The friend's screen counts in with this one, from the same starting spots.
    publish();
    friend.send('next', { round: run.round });
  }
  countIn(roundLabel(run.round), play);
}
const roundLabel = n => 'Round ' + n + ' · ' + (ROUNDS_TO_WIN * 2 - 1 > n ? 'Bop!' : 'Last round!');
function countIn(hint, next, seconds = 2) {
  count = seconds;
  goAfterCount = next;
  $('count-label').textContent = hint;
  $('count-digit').textContent = String(Math.ceil(seconds));
  setPhase('count');
}
function play() {
  const fresh = phase === 'count' && /Round/.test($('count-label').textContent);
  setPhase('run');
  canvas.focus({ preventScroll: true });
  if (fresh) {
    sfx('bell');
    shout('GO!', '🥊');
  }
}
function pause(fromRoom = false) {
  if (phase !== 'run' && phase !== 'count') return;
  // In a friend match the host pauses both screens; the guest asks it to.
  if (friendMatch && !fromRoom && !room.host) { friend.send('pause-request'); return; }
  if (friendMatch && !fromRoom && room.host) friend.send('pause');
  const resume = phase === 'count' ? goAfterCount : play;
  remoteInput = idle();
  setPhase('pause');
  $('eyebrow').textContent = 'PAUSED';
  $('headline').textContent = 'Catch your breath';
  $('description').textContent = 'The stump will wait right here.';
  $('how').hidden = false;
  $('target').hidden = true;
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (!friendMatch) countIn('Back to the brawl', resume);
    else if (room.host) {
      friend.send('resume');
      countIn('Back to the brawl', resume);
    } else friend.send('resume-request');
  };
  $('play').focus();
}
$('pause').onclick = () => pause();
$('quit').onclick = () => {
  if (friendMatch) { friend.leave(); friendKind = 'bear'; }
  home();
};

const DAMAGE_COLORS = [[40, '#2f7d3a'], [80, '#b45309'], [120, '#c2410c'], [Infinity, '#b91c1c']];
const hudParts = [0, 1].map(i => ({ name: $('name' + i), damage: $('damage' + i), lives: $('lives' + i), wins: $('wins' + i), powers: $('powers' + i) }));
function set(el, text) { if (el.textContent !== text) el.textContent = text; }
function paintHud() {
  set($('clock'), String(Math.ceil(run.clock)));
  run.players.forEach((p, i) => {
    const part = hudParts[i];
    set(part.name, names[i]);
    set(part.damage, Math.round(p.damage) + '%');
    part.damage.style.color = DAMAGE_COLORS.find(([top]) => p.damage < top)[1];
    set(part.lives, '❤️'.repeat(Math.max(0, p.lives)) + '🤍'.repeat(Math.max(0, LIVES - p.lives)));
    set(part.wins, '⭐'.repeat(run.wins[i]) + '☆'.repeat(ROUNDS_TO_WIN - run.wins[i]));
    set(part.powers, Object.keys(POWERS).filter(id => POWERS[id].seconds > 0 && p[id] > 0).map(id => POWERS[id].icon).join(''));
  });
}

/** A gift box was grabbed: ask a question, and open it once it is answered right. */
async function gift(e) {
  const power = POWERS[e.power];
  sfx('pop');
  if (e.bot) { powerUp(1, e.power); return; }
  if (friendMatch) {
    // Friend matches have no questions: a grabbed gift opens at once, on both screens.
    givePower(run, e.who, e.power);
    powerUp(e.who, e.power);
    return;
  }
  // Every power-up is behind a right answer. Only the learner's own questions count toward stars.
  setPhase('question');
  await quiz.ask({ title: (two ? names[e.who] + ' · ' : '') + power.icon + ' ' + power.name, note: 'Answer right to open the gift.', cheer: 'Yes! ' + power.name + '!' });
  if (phase !== 'question') return;
  givePower(run, e.who, e.power);
  countIn(power.icon + ' ' + power.name + '!', () => { play(); powerUp(e.who, e.power); }, 1);
}
function roundOver(e) {
  if (friendMatch && room.host) {
    publish();
    friend.send('round', { winner: e.winner, round: e.round });
  }
  setPhase('round');
  const who = e.winner;
  notice(two ? names[who] + ' wins round ' + e.round + '!' : who === 0 ? 'You win round ' + e.round + '!' : names[1] + ' wins round ' + e.round + '.', 2);
  sfx(who === 0 || two ? 'sparkle' : 'swish');
  roundWait = 2;
}
function afterRound() {
  if (run.done) { matchOver(); return; }
  nextRound(run);
  view.reset();
  snapCamera = true;
  paintHud();
  openRound();
}
/** stats: the stat card's numbers for the whole match. On a friend's screen they are the ones the
 * host sent, and null (no card) from a host that sent none. */
function matchOver(stats = brawlStats(run)) {
  if (friendMatch && room.host) {
    friend.send('over', { winner: run.winner, wins: run.wins.slice(), kos: stats.map(s => s.kos), stats: packBrawlStats(stats) });
  }
  setPhase('win');
  const who = run.winner;
  const kos = stats ? stats.map(s => s.kos) : run.players.map(p => p.kos);
  $('eyebrow').textContent = 'GARDEN BRAWL · ' + run.wins[0] + ' TO ' + run.wins[1];
  $('headline').textContent = two ? names[who] + ' wins the brawl!' : who === 0 ? 'You win the brawl!' : friendMatch ? 'Your friend wins!' : names[1] + ' wins this time';
  const times = n => n + (n === 1 ? ' time' : ' times');
  $('description').textContent = two
    ? 'P1 bopped P2 off ' + times(kos[0]) + ', and P2 bopped P1 off ' + times(kos[1]) + '.'
    : who === 0 ? 'You bopped ' + names[1] + ' off the stump ' + times(kos[0]) + '.' : 'You bopped ' + names[1] + ' off ' + times(kos[0]) + '. Try again!';
  // Against the rival buddy: wins in a row sharpen it, and three in a row move up a level.
  if (!two && !friendMatch && !run.laddered && run.mode === ladder.level) {
    run.laddered = true;
    const next = afterMatch(ladder, who === 0);
    ladder = next.ladder;
    saveLadder();
    if (next.levelUp) {
      $('description').textContent += ' Level up! ' + MODES[ladder.level - 1].name + ' buddy next.';
      shout('LEVEL UP!', '🔥', '#ffd43b');
    } else if (ladder.streak > 1) $('description').textContent += ' 🔥 ' + ladder.streak + ' wins in a row!';
  }
  $('target').hidden = true;
  $('how').hidden = true;
  if (stats) paintVersus(statRows(stats), run.wins, 'rounds won', who);
  $('play').textContent = learning ? 'See my stars' : 'Play again';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (learning) { $('play').disabled = true; quiz.finish(run.wins[0] + ' rounds won'); }
    else if (friendMatch) friendPanel();
    else home();
  };
  $('play').focus();
}

/** The end-of-match stat card, one on one: both buddies side by side with the rounds they won
 * (the winner gets the trophy), then a row for each stat with both numbers, the bigger one in its buddy's color. */
function paintVersus(rows, head, unit, winner) {
  const box = $('versus');
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const side = i => {
    const part = el('div', 'vs-side' + (i === winner ? ' won' : ''));
    part.style.setProperty('--player', COLORS[i]);
    const face = el('canvas', 'vs-face');
    face.setAttribute('aria-hidden', 'true');
    const ratio = Math.min(2, devicePixelRatio || 1), size = 72;
    face.width = face.height = Math.round(size * ratio);
    const g = face.getContext('2d');
    if (g) {
      g.scale(ratio, ratio);
      drawBuddy(g, kinds[i], size / 2, size / 2 + 2, 49, { part: 'head', ...(i === 1 ? { gear: '' } : {}), shadow: false });
    }
    part.append(el('span', 'vs-crown', i === winner ? '🏆' : ''), face, el('strong', 'vs-name', names[i]), el('b', 'vs-score', String(head[i])), el('small', 'vs-unit', unit));
    return part;
  };
  const top = el('div', 'vs-head');
  top.append(side(0), el('span', 'vs-mid', 'VS'), side(1));
  const list = el('ul', 'vs-rows');
  rows.forEach((row, n) => {
    const item = el('li', 'vs-row');
    item.style.setProperty('--n', String(n));
    // A screen reader hears one sentence for the row; the pieces on screen are for the eyes.
    item.append(el('span', 'vs-sr', row.label + ': ' + names[0] + ' ' + row.text[0] + ', ' + names[1] + ' ' + row.text[1] + '.'));
    const value = i => {
      const v = el('span', 'vs-val' + (row.lead === i ? ' lead' : ''), row.text[i]);
      v.style.setProperty('--player', COLORS[i]);
      if (row.sub) v.append(el('small', '', row.sub[i]));
      v.setAttribute('aria-hidden', 'true');
      return v;
    };
    const label = el('span', 'vs-label', row.icon + ' ' + row.label);
    label.setAttribute('aria-hidden', 'true');
    // A bar under the row splits by who had more, so the bigger number shows at a glance.
    const [a, b] = row.values, total = a + b;
    const bar = el('span', 'vs-bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--a', String(total ? a / total : .5));
    if (!total) bar.classList.add('none');
    item.append(value(0), label, value(1), bar);
    list.append(item);
  });
  box.style.setProperty('--c0', COLORS[0]);
  box.style.setProperty('--c1', COLORS[1]);
  box.replaceChildren(top, list);
  box.hidden = false;
}

// Keys (controls.mjs): alone, any of them works. With two players, P1 has the left of the keyboard, P2 the right.
const BUTTONS = ['jump', 'hit', 'special', 'dodge'];
const ALL = new Set(Object.values(KEYS).flat().flatMap(set => Object.values(set).flat()));
const keys = new Set();
// Buttons pressed since the last physics step, per player.
const pressed = [{}, {}];
const carry = [{}, {}];
const any = codes => codes.some(k => keys.has(k));
const keySets = () => (two ? KEYS.two : KEYS.solo);
addEventListener('keydown', event => {
  if (event.target?.closest?.('button, input')) return;
  // The Little Sprouts controller helper also sends arrow keys; this game reads controllers itself.
  if (!event.isTrusted) return;
  if ((event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) { pause(); return; }
  if (phase !== 'run' || !ALL.has(event.code)) return;
  event.preventDefault();
  if (!event.repeat && !keys.has(event.code)) {
    keySets().forEach((set, i) => { for (const b of BUTTONS) if (set[b].includes(event.code)) pressed[i][b] = true; });
  }
  keys.add(event.code);
});
addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });

// Controllers: stick or d-pad moves, Start pauses, and the buttons follow this device's map
// (controls.mjs; a child can change it in Buttons): jump, bop, super move, dodge, and shield (held).
const padWas = [];
function readPads() {
  let pads = [];
  try { pads = [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { pads = []; }
  return pads.map((raw, i) => {
    const pad = readPad(raw);
    const was = padWas[i] || {};
    const map = controls.pad;
    const now = {
      jump: padDown(pad, map.jump), hit: padDown(pad, map.hit), special: padDown(pad, map.special), dodge: padDown(pad, map.dodge), start: pad.start > .5,
    };
    padWas[i] = now;
    const edge = b => now[b] && !was[b];
    const stick = Math.hypot(pad.lx, pad.ly) > .3;
    return {
      x: stick ? pad.lx : (pad.right > .5) - (pad.left > .5),
      y: stick ? -pad.ly : (pad.up > .5) - (pad.down > .5),
      jump: edge('jump'), hit: edge('hit'), special: edge('special'), dodge: edge('dodge'), start: edge('start'),
      guard: padDown(pad, map.guard),
    };
  });
}
function merge(...inputs) {
  const out = { x: 0, y: 0, jump: false, hit: false, special: false, dodge: false, guard: false };
  for (const input of inputs) {
    if (!input) continue;
    if (Math.abs(input.x) > Math.abs(out.x)) out.x = input.x;
    if (Math.abs(input.y) > Math.abs(out.y)) out.y = input.y;
    for (const b of BUTTONS) out[b] ||= !!input[b];
    out.guard ||= !!input.guard;
  }
  return out;
}
function readInputs(pads) {
  const fromKeys = keySets().map((set, i) => ({
    x: +any(set.right) - +any(set.left), y: +any(set.up) - +any(set.down), ...pressed[i], guard: any(set.guard),
  }));
  const fromTouch = touch.move.active || BUTTONS.some(b => touch.tapped(b)) || touch.down('guard')
    ? {
      x: touch.move.x, y: -touch.move.y, jump: touch.tapped('jump'), hit: touch.tapped('hit'), special: touch.tapped('special'), dodge: touch.tapped('dodge'),
      guard: touch.down('guard'),
    }
    : null;
  if (!two) {
    const mine = merge(fromKeys[0], fromTouch, ...pads);
    return friendMatch && room.host ? [mine, remoteInput] : [mine];
  }
  // Two controllers: one each. One controller: it is P2's, and P1 plays on the keyboard or by touch.
  if (pads.length >= 2) return [merge(fromKeys[0], fromTouch, pads[0]), merge(fromKeys[1], pads[1])];
  return [merge(fromKeys[0], fromTouch), merge(fromKeys[1], pads[0])];
}
// Each thing that happens has its own sound: light and big hits, blocks, each kind of swing.
const SWINGS = { shot: 'shoot', dash: 'dash', spin: 'whirl', stomp: 'whoosh' };
const SOUNDS = {
  jump: e => (e.air ? 'flap' : 'jump'),
  swing: e => SWINGS[e.move] || 'swipe',
  hit: e => (e.ice ? 'freeze' : e.move === 'whirl' ? 'gust' : e.strong ? 'wham' : 'smack'),
  guard: () => 'block',
  'guard-break': () => 'shatter',
  blocked: () => 'zap',
  ko: () => 'boom',
  respawn: () => 'rise',
  drop: () => 'drop',
  dodge: () => 'swish',
  ledge: () => 'grab',
  pop: e => (e.fade ? null : 'tap'),
  land: e => (e.hard ? 'thump' : null),
};

/** What a player sees and hears when something happens in the fight (both screens in a friend match). */
function happened(e) {
  const sound = SOUNDS[e.type]?.(e);
  if (sound) sfx(sound);
  view.effect(e, run);
  if (e.type === 'ko') {
    shout('K.O.!', '💥', '#ff7a5c');
    notice(e.who === 0 ? (two ? 'P1 flew off!' : 'Whoops! Back you come.') : (two ? 'P2 flew off!' : 'You bopped ' + names[1] + ' off!'));
  } else if (e.type === 'blocked') notice('The bubble blocked the bop!');
  else if (e.type === 'guard-break') notice('Shield broke! Wait for it to grow back.');
  else if (e.type === 'drop') notice('🎁 A gift is falling! Grab it!');
  else if (e.type === 'sudden') notice('Tie! Sudden bonk: one life each.', 2.4);
}
/** The host sends the fight to the friend's screen, at most every 40 ms (the room drops faster ones). */
function publish() {
  clearTimeout(publishTimer);
  if (!friendMatch || !room.host) return;
  const wait = 40 - (performance.now() - lastPublish);
  if (wait > 0) { publishTimer = setTimeout(publish, wait); return; }
  friend.send('snap', packBrawlSnapshot(run, hostEvents));
  hostEvents = [];
  lastPublish = performance.now();
}
/** The guest's buttons: presses add up until the next message so none is lost. */
function sendFriendInput(input, now) {
  friendIn.x = input.x;
  friendIn.y = input.y;
  friendIn.guard = !!input.guard;
  for (const b of BUTTONS) friendIn[b] ||= !!input[b];
  for (const p of [...pressed, ...carry]) for (const b of BUTTONS) p[b] = false;
  if (now - lastInput < 50) return;
  friend.send('input', { ...friendIn });
  lastInput = now;
  for (const b of BUTTONS) friendIn[b] = false;
}

let last = performance.now(), accumulator = 0;
function frame(now) {
  const dt = Math.min(.075, Math.max(0, (now - last) / 1000));
  last = now;
  touch.update();
  // Controllers are read every frame, so a button held on a menu never fires in the brawl.
  const pads = readPads();
  if (pads.some(p => p.start)) {
    if (phase === 'run' || phase === 'count') pause();
    else if (phase === 'pause') $('play').click();
  }
  if (phase === 'count') {
    count -= dt;
    $('count-digit').textContent = String(Math.max(1, Math.ceil(count)));
    if (count <= 0) goAfterCount();
  } else if (phase === 'run' && guest()) {
    // Only the host runs the fight. The guest sends its buttons and draws the snapshots.
    sendFriendInput(readInputs(pads)[0], now);
    accumulator = 0;
  } else if (phase === 'run') {
    const inputs = readInputs(pads);
    // A press waits until a step takes it (the short freeze after a bop skips input).
    inputs.forEach((input, i) => { for (const b of BUTTONS) carry[i][b] = input[b] ||= carry[i][b]; });
    accumulator += dt;
    while (phase === 'run' && accumulator >= 1 / 120) {
      const frozen = run.stop > 0;
      const events = step(run, 1 / 120, inputs);
      if (!frozen) {
        for (const input of inputs) for (const b of BUTTONS) input[b] = false;
        for (const p of [...pressed, ...carry]) for (const b of BUTTONS) p[b] = false;
      }
      accumulator -= 1 / 120;
      if (friendMatch) hostEvents.push(...events);
      for (const e of events) {
        happened(e);
        if (e.type === 'gift') gift(e);
        else if (e.type === 'round') roundOver(e);
      }
    }
    if (friendMatch && phase === 'run' && now - lastPublish >= 60) publish();
  } else {
    accumulator = 0;
    // The guest waits for the host to count in the next round.
    if (phase === 'round' && !guest() && (roundWait -= dt) <= 0) afterRound();
  }
  if (phase !== 'menu' && phase !== 'loading') paintHud();
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(run, kinds, names, phase === 'run' || phase === 'round' ? dt : 0, snapCamera);
  snapCamera = false;
  requestAnimationFrame(frame);
}

// Play with a friend, each on their own device, through a room online or on the same Wi-Fi.
function paintRoom() {
  const players = room.players || [];
  const host = !!room.host;
  const active = !!room.active;
  const code = room.code || '';
  const ready = players.length === 2;
  $('friend-status').textContent = room.status ||
    (!active ? 'Start a room, or type a room code to join.' :
      !room.connected ? 'Connecting to the room…' :
      !ready ? 'Waiting for your friend…' :
      host ? 'Your friend is here! Start the brawl when you are ready.' : 'Connected! Waiting for your friend to start.');
  $('friend-roster').textContent = room.connected
    ? players.map(p => p.id === room.id ? 'You' : 'Friend').join(' · ') : '';
  for (const id of ['friend-host', 'friend-wifi-host', 'friend-wifi-join']) $(id).hidden = active;
  $('friend-code-row').hidden = active;
  $('friend-start').hidden = !host || !room.connected;
  $('friend-start').disabled = !ready;
  $('friend-wifi-add').hidden = !host || room.mode !== 'wifi-host' || ready;
  $('friend-wifi-add').disabled = !!room.pairing;
  const invite = new URL('index.html', location.href);
  invite.searchParams.delete('debug');
  invite.searchParams.set('room', code);
  $('friend-invite-row').hidden = !code || !host || ready;
  $('friend-invite').href = invite.href;
  $('friend-invite').textContent = invite.href;
  $('friend-code-show').hidden = !code || !host || ready;
  $('friend-code-show').textContent = code ? 'Room code: ' + code.toUpperCase() : '';
}
function friendPanel() {
  clearTimeout(publishTimer);
  friendMatch = false;
  two = false;
  setBuddy();
  freshRun();
  setPhase('friends');
  $('eyebrow').textContent = 'LITTLE SPROUTS · FRIEND BRAWL';
  $('headline').textContent = 'Brawl a friend';
  $('description').textContent = 'Each of you plays on your own screen.';
  $('target').hidden = false;
  target();
  $('how').hidden = true;
  paintRoom();
}
function startFriendRun(settings, host) {
  friendMatch = true;
  two = false;
  mode = settings.mode;
  run = makeRun(mode, false, true, settings.seed);
  // On the guest's screen the guest is buddy 0, starting on the right where the host's buddy 1 stands.
  if (!host) run.players.reverse();
  view.reset();
  snapCamera = true;
  remoteInput = idle();
  friendIn = idle();
  hostEvents = [];
  lastPublish = lastInput = -Infinity;
  setBuddy();
  paintHud();
  if (host) openRound();
  else {
    setPhase('round');
    notice('Get ready!');
  }
}
function useSnapshot(data) {
  const state = readBrawlSnapshot(data);
  if (!state || state.mode !== run.mode || state.time < run.time || phase === 'win') return;
  run.time = state.time;
  run.clock = state.clock;
  run.round = state.round;
  run.wins = [state.wins[1], state.wins[0]];
  Object.assign(run.players[0], state.players[1]);
  Object.assign(run.players[1], state.players[0]);
  run.shots = state.shots;
  run.gifts = state.gifts;
  for (const e of state.events.map(mirrorEvent)) {
    happened(e);
    if (e.type === 'gift') powerUp(e.who, e.power);
  }
}
const friend = makeBrawlFriends({
  kind: () => buddyKind(),
  update(next) { room = next; if (phase === 'friends') paintRoom(); },
  roster(players) {
    if (friendMatch && players.length < 2) {
      friendPanel();
      $('friend-status').textContent = 'Your friend left. Invite them back to play again.';
    }
  },
  event(data) {
    if (!data) return;
    if (data.t === 'hi' && BUDDIES.includes(data.kind)) {
      friendKind = data.kind;
      if (friendMatch) setBuddy();
    } else if (data.t === 'start' && !room.host) {
      const settings = readBrawlStart(data);
      if (settings && room.players?.length === 2) startFriendRun(settings, false);
    } else if (data.t === 'input' && room.host && friendMatch) {
      const input = readBrawlInput(data);
      // A press waits for the host's next step even if newer controls arrive first.
      if (input) for (const b of BUTTONS) input[b] ||= remoteInput[b];
      if (input) remoteInput = input;
    } else if (data.t === 'snap' && guest()) {
      useSnapshot(data);
    } else if (data.t === 'round' && guest()) {
      const result = readBrawlRound(data);
      if (result && phase !== 'win') roundOver({ winner: 1 - result.winner, round: result.round });
    } else if (data.t === 'next' && guest() && phase !== 'win') {
      const next = readBrawlNext(data);
      if (!next) return;
      view.reset();
      snapCamera = true;
      countIn(roundLabel(next.round), play);
    } else if (data.t === 'over' && guest() && phase !== 'win') {
      const over = readBrawlOver(data);
      if (!over) return;
      // The host's seats turned round: on this screen the guest is buddy 0.
      const mine = mirrorOver(over);
      run.done = true;
      run.winner = mine.winner;
      run.wins = mine.wins;
      run.players[0].kos = mine.kos[0];
      run.players[1].kos = mine.kos[1];
      matchOver(mine.stats);
    } else if (data.t === 'pause-request' && room.host && friendMatch) pause();
    else if (data.t === 'pause' && guest()) pause(true);
    else if (data.t === 'resume-request' && room.host && friendMatch && phase === 'pause') $('play').click();
    else if (data.t === 'resume' && guest() && phase === 'pause') countIn('Back to the brawl', play);
  },
  lost() { if (friendMatch || phase === 'friends') friendPanel(); },
});
$('friend').onclick = friendPanel;
$('friend-host').onclick = () => friend.host();
$('friend-wifi-host').onclick = () => friend.hostWifi();
$('friend-wifi-join').onclick = () => friend.guestWifi();
$('friend-wifi-add').onclick = () => friend.add();
$('friend-join').onclick = () => {
  const code = roomCode($('friend-code').value.trim().toLowerCase());
  if (code) friend.join(code);
  else $('friend-status').textContent = 'Type the four-letter room code from your friend.';
};
$('friend-start').onclick = () => {
  if (!room.host || room.players?.length !== 2) return;
  const settings = { mode, seed: (Math.random() * 0x100000000) >>> 0 };
  friend.send('start', settings);
  startFriendRun(settings, true);
};
$('friend-back').onclick = () => { friend.leave(); friendKind = 'bear'; home(); };
$('friend-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('friend-invite').href);
    $('friend-status').textContent = 'Invite link copied!';
  } catch { $('friend-status').textContent = 'Copy the invite address shown above.'; }
};

for (const i of [0, 1]) $('card' + i).style.setProperty('--player', COLORS[i]);
setBuddy();
setPhase('loading');
$('play').disabled = true;
if (new URLSearchParams(location.search).has('debug')) window.__brawl = { run: () => run, phase: () => phase, room: () => room };
if (!quiz.live) {
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline5');
}
quiz.ready().then(ready => {
  learning = ready;
  // Inside Little Sprouts the rival starts at the learner's level, unless the child picked one here.
  ladder = startLadder(savedLadder(), quiz.level);
  home();
  if (invitedRoom && !learning) {
    friendPanel();
    friend.join(invitedRoom);
  }
});
requestAnimationFrame(frame);
