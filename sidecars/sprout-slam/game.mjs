import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind, drawBuddy } from '../../lib/buddy2d.mjs?v=gear2';
import { readPad } from '../../lib/pad-core.mjs';
import { attachTouchControls, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch4';
import { loadControls, padDown } from '../../lib/control-map.mjs?v=1';
import { wireButtons } from '../../lib/controls-panel.mjs?v=1';
import { CONTROLS, KEYS } from './controls.mjs?v=1';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import {
  BALL_G, BALL_R, COURT, COURTS, GRAVITY, HALF_W, LADDER_KEY, MODES, afterMatch, difficulty, giveSuper, handOf, makeRun, pickLevel, readLadder,
  sharpen, slamStats, startLadder, statRows, step, streakTag, writeLadder,
} from './logic.mjs?v=3';
import { COLORS, makeView } from './view.mjs?v=3';
import { MAX_EVENTS, MAX_PRESS, PRESSES as SENT_PRESSES, makeSlamFriends, mirrorOver, mirrorSnapshot, packSlamSnapshot, packSlamStats, readSlamInput, readSlamOver, readSlamSnapshot, readSlamStart, roomCode, sendable } from './friends.mjs?v=3';

const $ = id => document.getElementById(id);
// With no learner question from Little Sprouts (Arcade, two players, this page on its own),
// the golden seed still asks: a simple counting, color, or shape question made here.
let localIndex = 0;
const quiz = makeQuiz({
  local() {
    const q = localQuestion(Math.random, localIndex++);
    q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
    return q;
  },
});
let mode = 1, run = makeRun(), phase = 'loading', learning = false, two = false;
// The tournament: three games in a row, one on each court, each rival tougher than the last.
let tour = null;
let count = 0, goAfterCount, flashFor = 0, endWait = 0, snapCamera = true, tipped = false;
let touchDevice = isTouchDevice();
let kinds = ['fox', 'bear'], names = ['You', 'Bear'];
// Play with a friend: room is the connection's state. In a game the host runs it and the guest
// sends its buttons (friendIn) and draws the host's snapshots, seen from its own side of the court.
const idle = () => ({ x: 0, jump: false, shoot: false, tap: false, turbo: false, super: false });
// What the guest sends: held buttons, and a count for each press (see friends.mjs).
const idleSend = () => ({ x: 0, shoot: false, turbo: false, jump: 0, tap: 0, super: 0 });
const noPresses = () => ({ jump: 0, tap: 0, super: 0 });
let room = {}, friendMatch = false, friendKind = 'bear', remoteInput = idle(), friendIn = idleSend();
let remoteAt = -Infinity, seenPresses = noPresses();
// The host's recent events (each sent in a few snapshots) and the number of the first one;
// the guest's number of the last event it has shown.
let eventLog = [], firstEvent = 0, lastEvent = -1;
let lastPublish = -Infinity, lastInput = -Infinity, publishTimer, leftNote = '', soloMode = null;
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
// The tournament keeps its own climb, one court at a time, and leaves the ladder alone.
const savedLadder = () => { try { return readLadder(store?.getItem(LADDER_KEY)); } catch { return readLadder(null); } };
let ladder = startLadder(savedLadder());
mode = ladder.level;
function saveLadder() {
  try { store?.setItem(LADDER_KEY, writeLadder(ladder)); } catch { /* not saved */ }
}
const touch = attachTouchControls({
  half: 'left',
  tint: '#f08a24',
  hints: { move: 'Move' },
  buttons: CONTROLS.actions.filter(a => a.touch).map(a => a.touch),
  layout: controls.touch,
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz, .sprouts-controls, .sprouts-touch-edit',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];
// Buttons: a child picks which controller button does each move and where the screen buttons sit.
const buttons = wireButtons({ spec: CONTROLS, store, touch, button: $('buttons'), menu: [$('menu'), $('levels')], onChange(next) { controls = next; } });

function fit() {
  const ratio = Math.min(2, devicePixelRatio || 1);
  const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  view.resize(width, height, ratio);
}
addEventListener('resize', fit);
fit();

/** The learner's buddy comes from the saved profile; the rival is another buddy (ADR 0001).
 * In the tournament each game brings the next buddy along. */
function setBuddy(offset = 1) {
  const mine = buddyKind();
  const at = BUDDIES.indexOf(mine);
  let rival = BUDDIES[(at + offset) % BUDDIES.length] || 'bear';
  if (rival === mine) rival = BUDDIES[(at + offset + 1) % BUDDIES.length] || 'bear';
  if (friendMatch) rival = friendKind;
  kinds = [mine, rival];
  names = friendMatch ? ['You', 'Friend'] : two ? ['P1', 'P2'] : ['You', rival[0].toUpperCase() + rival.slice(1)];
}
function freshRun() {
  run = makeRun(mode, learning, two, (Math.random() * 2 ** 32) >>> 0);
  // Wins in a row sharpen the rival buddy; two players, friend games and the tournament have none.
  if (!two && !friendMatch && !tour && mode === ladder.level) sharpen(run, ladder.streak);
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
  $('target').textContent = MODES[mode - 1].name + streak + ' · ' + COURTS[mode - 1].name;
}
const padCount = () => {
  try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; }
};
function syncTouch() {
  touch.setVisible(phase === 'run');
  $('how').dataset.device = touchDevice ? 'touch' : 'keys';
  $('how').toggleAttribute('data-pad', padCount() > 0);
  buttons.paint();
  // Two players share one keyboard, or a controller each. Learning play stays one learner.
  $('two').hidden = learning || phase !== 'menu' || (touchDevice && !padCount());
  $('tour').hidden = phase !== 'menu';
  // A friend on another device: Arcade only, so questions and stars stay with the learner.
  $('friend').hidden = learning || phase !== 'menu';
}
addEventListener('gamepadconnected', syncTouch);
addEventListener('gamepaddisconnected', syncTouch);
function resetInput() {
  keys.clear();
  touch.reset();
  for (const p of pressed) p.jump = p.super = p.shoot = false;
  // padWas stays: a controller button still held from a menu must not count as a new press.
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
function notice(line, seconds = 1.8) {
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
const DUNK_CALLS = {
  tomahawk: 'SLAM DUNK!', windmill: 'WINDMILL!', spin: 'SPIN SLAM!', flip: 'FLIP SLAM!', double: 'DOUBLE SPIN!',
};
const DESCRIPTION = 'Dunk it, swish it, win it!';
function home() {
  // Leaving the friend games puts back the court and level picked for playing alone.
  if (soloMode !== null) { mode = soloMode; soloMode = null; }
  // That level is the ladder's (after a tournament too, which walks the courts by itself).
  mode = ladder.level;
  friendMatch = false;
  two = false;
  tour = null;
  setBuddy();
  freshRun();
  setPhase('menu');
  $('eyebrow').textContent = 'LITTLE SPROUTS · ONE ON ONE';
  $('headline').textContent = 'Sprout slam';
  $('description').textContent = DESCRIPTION;
  $('target').hidden = false;
  target();
  $('play').textContent = learning ? 'Start learning play' : 'Start game';
  $('play').disabled = false;
  $('play').onclick = () => start(false);
  $('two').onclick = () => start(true);
  $('tour').onclick = () => startTour();
  $('how').hidden = false;
  notice('');
}
function start(twoPlayers) {
  two = twoPlayers;
  setBuddy();
  freshRun();
  paintHud();
  tipOff();
}
function startTour() {
  two = false;
  tour = { game: 0 };
  tourGame();
}
function tourGame() {
  mode = tour.game + 1;
  setBuddy(tour.game + 1);
  freshRun();
  paintHud();
  tipOff();
}
/** Each game starts with a question in learning play: answer it right for the tip off. */
async function tipOff() {
  const label = tour ? 'Game ' + (tour.game + 1) + ' of 3 · ' + run.court.name : run.court.name;
  if (learning) {
    setPhase('question');
    await quiz.ask({ title: '🏀 ' + label, note: 'Answer right for the tip off.', cheer: 'Yes! Tip off!' });
    if (phase !== 'question') return;
  }
  countIn(label, play, 2);
}
function countIn(hint, next, seconds = 2) {
  count = seconds;
  goAfterCount = next;
  $('count-label').textContent = hint;
  $('count-digit').textContent = String(Math.ceil(seconds));
  setPhase('count');
}
function play() {
  const fresh = run.time === 0;
  setPhase('run');
  // Keys were let go for the question or the pause: a jump shot in the air waits for a new
  // press and let go, instead of firing by itself.
  for (const p of run.players) p.shootWas = false;
  canvas.focus({ preventScroll: true });
  if (fresh) {
    sfx('bell');
    shout('TIP OFF!', '🏀');
    if (!tipped) {
      tipped = true;
      notice(touchDevice ? 'Hold 🏀, let go at the top!' : 'Hold Shoot, let go at the top!', 2.6);
    }
  }
}
function pause(fromRoom = false) {
  if (phase !== 'run' && phase !== 'count') return;
  // In a friend game the host pauses both screens; the guest asks it to.
  if (friendMatch && !fromRoom && !room.host) { friend.send('pause-request'); return; }
  if (friendMatch && !fromRoom && room.host) friend.send('pause');
  const resume = phase === 'count' ? goAfterCount : play;
  remoteInput = idle();
  setPhase('pause');
  $('eyebrow').textContent = 'TIME OUT';
  $('headline').textContent = 'Catch your breath';
  $('description').textContent = 'The court will wait right here.';
  $('how').hidden = false;
  $('target').hidden = true;
  $('quit').textContent = tour ? 'Leave tournament' : 'Leave game';
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (!friendMatch) countIn('Back to the game', resume, 1);
    else if (room.host) {
      friend.send('resume');
      countIn('Back to the game', resume, 1);
    } else friend.send('resume-request');
  };
  $('play').focus();
}
$('pause').onclick = () => pause();
$('quit').onclick = () => {
  if (friendMatch) { friend.leave(); friendKind = 'bear'; }
  home();
};

const hudParts = [0, 1].map(i => ({ name: $('name' + i), score: $('score' + i), turbo: $('turbo' + i), super: $('super' + i), badge: $('badge' + i) }));
function set(el, text) { if (el.textContent !== text) el.textContent = text; }
function paintHud() {
  set($('clock'), run.sudden ? '⏱️' : String(Math.ceil(run.clock)));
  run.players.forEach((p, i) => {
    const part = hudParts[i];
    set(part.name, names[i]);
    set(part.score, String(run.score[i]));
    part.turbo.style.width = Math.round((p.bloom > 0 ? 1 : p.turbo) * 100) + '%';
    part.super.style.width = Math.round(p.super * 100) + '%';
    part.super.classList.toggle('full', p.super >= 1);
    set(part.badge, p.bloom > 0 ? '🌸' : p.streak >= 2 ? '🌱' : '');
  });
}

/** The golden seed was grabbed: ask a question, and fill the super bar once it is answered right. */
async function gift(e) {
  sfx('pop');
  if (e.bot) { superReady(e.who); return; }
  if (friendMatch) {
    // Friend games have no questions: the golden seed fills the super bar at once, on both screens.
    giveSuper(run, e.who);
    superReady(e.who);
    return;
  }
  setPhase('question');
  await quiz.ask({ title: (two ? names[e.who] + ' · ' : '') + '✨ Golden seed', note: 'Answer right to fill your ⭐ super bar.', cheer: 'Yes! Super slam ready!' });
  if (phase !== 'question') return;
  giveSuper(run, e.who);
  countIn('⭐ Super slam ready!', () => { play(); superReady(e.who); }, 1);
}
function superReady(who) {
  sfx('powerup');
  view.effect({ type: 'super', who }, run);
  shout((two || who === 1 ? names[who].toUpperCase() + ': ' : '') + 'SUPER READY!', '⭐');
}
function scoreCall(e) {
  const whose = two || (friendMatch && e.who === 1) ? names[e.who].toUpperCase() + ' ' : '';
  if (e.kind === 'super') shout(whose + 'SKY SLAM!', '🌠', '#ffd43b');
  else if (e.kind === 'dunk') shout(whose + DUNK_CALLS[e.style], '💥', '#ff7a5c');
  else if (e.three) shout(whose + 'THREE!', '🎯', '#8fd6ff');
  else if (e.quality === 'perfect') shout(whose + 'SWISH!', '✨', '#8ce99a');
}
/** stats: the stat card's numbers. On a friend's screen they are the ones the host sent, and null
 * (no card) from a host that sent none. */
function gameOver(stats = slamStats(run)) {
  if (friendMatch && room.host) friend.send('over', { winner: run.winner, score: run.score.slice(), stats: packSlamStats(stats) });
  setPhase('win');
  const who = run.winner, [a, b] = run.score;
  const mine = who === 0;
  $('eyebrow').textContent = 'FINAL · ' + a + ' TO ' + b;
  $('target').hidden = true;
  $('how').hidden = true;
  if (stats) paintVersus(statRows(stats), run.score, 'points', who);
  $('play').disabled = false;
  if (friendMatch) {
    $('headline').textContent = mine ? 'You win!' : 'Your friend wins!';
    $('description').textContent = mine ? 'What a game!' : 'So close! Play again?';
    $('play').textContent = 'Play again';
    $('play').onclick = () => friendPanel();
  } else if (two) {
    $('headline').textContent = names[who] + ' wins!';
    $('description').textContent = 'P1 scored ' + a + ' and P2 scored ' + b + '.';
    $('play').textContent = 'Play again';
    $('play').onclick = () => home();
  } else if (tour && mine && tour.game < 2) {
    $('headline').textContent = 'You win game ' + (tour.game + 1) + '!';
    $('description').textContent = 'Next up: ' + COURTS[tour.game + 1].name + '.';
    $('play').textContent = 'Next game';
    $('play').onclick = () => { tour.game++; tourGame(); };
  } else if (tour && mine) {
    $('headline').textContent = '🏆 Tournament champ!';
    $('description').textContent = 'You won all three games!';
    $('play').textContent = learning ? 'See my stars' : 'Play again';
    $('play').onclick = () => finishOrHome();
  } else if (tour) {
    $('headline').textContent = names[1] + ' wins this time';
    $('description').textContent = 'Try game ' + (tour.game + 1) + ' again!';
    $('play').textContent = 'Try again';
    $('play').onclick = () => tourGame();
  } else {
    $('headline').textContent = mine ? 'You win!' : names[1] + ' wins this time';
    $('description').textContent = mine ? 'What a game!' : 'So close! Try again!';
    $('play').textContent = learning ? 'See my stars' : 'Play again';
    $('play').onclick = () => finishOrHome();
    // Against the rival buddy: wins in a row sharpen it, and three in a row move up a level.
    if (!run.laddered && run.mode === ladder.level) {
      run.laddered = true;
      const next = afterMatch(ladder, mine);
      ladder = next.ladder;
      saveLadder();
      if (next.levelUp) {
        $('description').textContent += ' Level up! ' + MODES[ladder.level - 1].name + ' buddy next.';
        shout('LEVEL UP!', '🔥', '#ffd43b');
      } else if (ladder.streak > 1) $('description').textContent += ' 🔥 ' + ladder.streak + ' wins in a row!';
    }
  }
  $('quit').hidden = !tour || (mine && tour.game >= 2);
  $('quit').textContent = 'Leave tournament';
  $('play').focus();
}
/** The end-of-game stat card, one on one: both buddies side by side with their score (the winner
 * gets the trophy), then a row for each stat with both numbers, the bigger one in its buddy's color. */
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
function finishOrHome() {
  if (learning) {
    $('play').disabled = true;
    quiz.finish((tour ? 'Tournament: ' : '') + run.score[0] + ' to ' + run.score[1]);
  } else home();
}

// Keys (controls.mjs): alone, any of them works. With two players, P1 has the left of the keyboard, P2 the right.
// Jump and super are presses. Shoot is held, but a press is kept until a step sees it, so a
// quick tap never slips between two frames.
const PRESSES = ['jump', 'super', 'shoot'];
const ALL = new Set(Object.values(KEYS).flat().flatMap(set => Object.values(set).flat()));
const keys = new Set();
const pressed = [{}, {}];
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
    keySets().forEach((set, i) => { for (const b of PRESSES) if (set[b].includes(event.code)) pressed[i][b] = true; });
  }
  keys.add(event.code);
});
addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });

// Controllers: stick or d-pad moves, Start pauses, and the buttons follow this device's map
// (controls.mjs; a child can change it in Buttons): jump, shoot (held), super slam, turbo (held).
const padWas = [];
function readPads() {
  let pads = [];
  try { pads = [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { pads = []; }
  return pads.map((raw, i) => {
    const pad = readPad(raw);
    const was = padWas[i] || {};
    const map = controls.pad;
    const now = { jump: padDown(pad, map.jump), super: padDown(pad, map.super), shoot: padDown(pad, map.shoot), start: pad.start > .5 };
    padWas[i] = now;
    const edge = b => now[b] && !was[b];
    const stick = Math.abs(pad.lx) > .3;
    return {
      x: stick ? pad.lx : (pad.right > .5) - (pad.left > .5),
      jump: edge('jump'), super: edge('super'), shoot: now.shoot, tap: edge('shoot'), start: edge('start'),
      turbo: padDown(pad, map.turbo),
    };
  });
}
function merge(...inputs) {
  const out = { x: 0, jump: false, shoot: false, tap: false, super: false, turbo: false };
  for (const input of inputs) {
    if (!input) continue;
    if (Math.abs(input.x) > Math.abs(out.x)) out.x = input.x;
    for (const b of ['jump', 'shoot', 'tap', 'super', 'turbo']) out[b] ||= !!input[b];
  }
  return out;
}
function readInputs(pads) {
  const fromKeys = keySets().map(set => ({ x: +any(set.right) - +any(set.left), shoot: any(set.shoot), turbo: any(set.turbo) }));
  const fromTouch = touch.move.active || ['jump', 'shoot', 'super', 'turbo'].some(b => touch.down(b) || touch.tapped(b))
    ? { x: touch.move.x, jump: touch.tapped('jump'), super: touch.tapped('super'), shoot: touch.down('shoot'), tap: touch.tapped('shoot'), turbo: touch.down('turbo') }
    : null;
  if (!two) {
    const mine = merge(fromKeys[0], fromTouch, ...pads);
    return friendMatch && room.host ? [mine, remoteInput] : [mine];
  }
  // Two controllers: one each. One controller: it is P2's, and P1 plays on the keyboard or by touch.
  if (pads.length >= 2) return [merge(fromKeys[0], fromTouch, pads[0]), merge(fromKeys[1], pads[1])];
  return [merge(fromKeys[0], fromTouch), merge(fromKeys[1], pads[0])];
}
const SOUNDS = {
  jump: () => 'jump', rise: () => 'flap', shoot: () => 'shoot', dunk: e => (e.kind === 'super' ? 'rise' : 'whoosh'),
  score: e => (e.kind === 'shot' ? 'swish' : e.kind === 'super' ? 'boom' : 'wham'),
  miss: () => 'bump', block: () => 'block', steal: () => 'snap', swipe: () => 'swipe', grab: () => 'tap',
  bounce: () => 'bounce', dash: () => 'dash', bloom: () => 'sparkle', drop: () => 'drop', sudden: () => 'bell', final: () => 'bell',
};

/** What a player sees and hears when something happens in the game (both screens in a friend game). */
function happened(e) {
  const sound = SOUNDS[e.type]?.(e);
  if (sound) sfx(sound);
  view.effect(e, run);
  if (e.type === 'score') scoreCall(e);
  else if (e.type === 'bloom') shout((two || e.who === 1 ? names[e.who].toUpperCase() + ' IS ' : "YOU'RE ") + 'IN BLOOM!', '🌸', '#ff8fab');
  else if (e.type === 'block' && e.dunk) shout('DENIED!', '✋', '#8fd6ff');
  else if (e.type === 'drop') notice('✨ A golden seed! Grab it!');
  else if (e.type === 'sudden') { shout('NEXT BASKET WINS!', '⏱️', '#ffd43b'); notice('Tie game! Next basket wins.', 2.4); }
  else if (e.type === 'shoot' && e.quality === 'off' && e.who === 0 && !two) notice(touchDevice ? 'Let go of 🏀 at the top of the jump!' : 'Let go at the top of the jump!');
}
function finalWhistle() {
  setPhase('end');
  endWait = 1.6;
}
/** The host sends the game to the friend's screen, at most every 40 ms (the room drops faster ones). */
function publish(now = false) {
  clearTimeout(publishTimer);
  if (!friendMatch || !room.host) return;
  const wait = 40 - (performance.now() - lastPublish);
  if (wait > 0 && !now) { publishTimer = setTimeout(publish, wait); return; }
  if (wait > 0) {
    // The last snapshot must not be dropped by the room: send it as soon as the room takes one.
    publishTimer = setTimeout(() => publish(true), wait);
    return;
  }
  const at = performance.now();
  // Each event goes out in the snapshots of the next 400 ms, so one the room drops still arrives.
  while (eventLog.length > MAX_EVENTS || (eventLog.length && at - eventLog[0].at > 400)) { eventLog.shift(); firstEvent++; }
  friend.send('snap', packSlamSnapshot(run, eventLog.map(item => item.e), firstEvent));
  lastPublish = at;
}
/** Between the host's snapshots the guest's screen keeps things moving the way they were going,
 * for a moment, so running and falling look smooth. The next snapshot puts everything back exactly. */
let lastSnapshot = -Infinity;
function glide(dt, now) {
  if (now - lastSnapshot > 120) return;
  const wall = COURT - HALF_W;
  for (const p of run.players) {
    if (p.dunk || p.hang > 0) continue;
    p.x = Math.max(-wall, Math.min(wall, p.x + p.vx * dt));
    if (!p.ground) {
      p.vy -= GRAVITY * dt;
      p.y = Math.max(0, p.y + p.vy * dt);
    }
  }
  const b = run.ball;
  if (b.owner >= 0) Object.assign(b, handOf(run.players[b.owner]));
  else if (!b.flight) {
    b.vy -= BALL_G * dt;
    b.x = Math.max(-COURT + BALL_R, Math.min(COURT - BALL_R, b.x + b.vx * dt));
    b.y = Math.max(BALL_R, b.y + b.vy * dt);
  }
}
/** The guest's buttons. Each press adds one to its count, and every message carries the counts,
 * so a message the room drops loses no press. */
function sendFriendInput(input, now) {
  // The guest sees the court from the other side: its right is the host's left.
  friendIn.x = -input.x;
  friendIn.shoot = !!input.shoot;
  friendIn.turbo = !!input.turbo;
  const press = b => { friendIn[b] = (friendIn[b] + 1) % (MAX_PRESS + 1); };
  if (input.jump || pressed[0].jump) press('jump');
  if (input.super || pressed[0].super) press('super');
  if (input.tap || pressed[0].shoot) press('tap');
  for (const p of pressed) p.jump = p.super = p.shoot = false;
  if (now - lastInput < 50) return;
  friend.send('input', { ...friendIn });
  lastInput = now;
}

let last = performance.now(), accumulator = 0;
function frame(now) {
  const dt = Math.min(.075, Math.max(0, (now - last) / 1000));
  last = now;
  touch.update();
  // Controllers are read every frame, so a button held on a menu never fires in the game.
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
    // Only the host runs the game. The guest sends its buttons and draws the snapshots.
    sendFriendInput(readInputs(pads)[0], now);
    glide(dt, now);
    accumulator = 0;
  } else if (phase === 'run') {
    // A friend who stops sending (a hidden tab, a lost connection) lets go of every button.
    if (friendMatch && now - remoteAt > 250) remoteInput = idle();
    const inputs = readInputs(pads);
    // Presses from keys, controllers and touch are kept until a step has seen them: on a fast
    // screen some frames run no step, and a press on one of those frames must still count.
    inputs.forEach((input, i) => {
      if (input.jump) pressed[i].jump = true;
      if (input.super) pressed[i].super = true;
      if (input.tap) pressed[i].shoot = true;
    });
    // The friend's presses are kept in pressed[1] now, so they count once.
    if (friendMatch) remoteInput = { ...remoteInput, jump: false, super: false, tap: false };
    accumulator += dt;
    while (phase === 'run' && accumulator >= 1 / 120) {
      const now = inputs.map((input, i) => ({ ...input, jump: !!pressed[i].jump, super: !!pressed[i].super, shoot: input.shoot || !!pressed[i].shoot }));
      const events = step(run, 1 / 120, now);
      // Each press counts once.
      for (const p of pressed) p.jump = p.super = p.shoot = false;
      accumulator -= 1 / 120;
      if (friendMatch) for (const e of events) if (sendable(e)) eventLog.push({ e, at: performance.now() });
      for (const e of events) {
        happened(e);
        if (e.type === 'gift') gift(e);
        else if (e.type === 'final') {
          // The friend's screen gets the winning basket before the final whistle.
          if (friendMatch) publish(true);
          finalWhistle();
        }
      }
    }
    if (friendMatch && phase === 'run' && now - lastPublish >= 60) publish();
  } else {
    accumulator = 0;
    // The guest waits for the host's final score. The host keeps sending the last snapshot
    // until then, so the winning basket and the whistle reach the guest.
    if (phase === 'end' && friendMatch && room.host && now - lastPublish >= 60) publish();
    if (phase === 'end' && !guest() && (endWait -= dt) <= 0) gameOver();
  }
  if (phase !== 'menu' && phase !== 'loading') paintHud();
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(run, kinds, phase === 'run' || phase === 'end' ? dt : 0, snapCamera);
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
  if (ready) leftNote = '';
  $('friend-status').textContent = room.status || leftNote ||
    (!active ? 'Start a room, or type a room code to join.' :
      !room.connected ? 'Connecting to the room…' :
      !ready ? 'Waiting for your friend…' :
      host ? 'Your friend is here! Start the game when you are ready.' : 'Connected! Waiting for your friend to start.');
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
  // The host picks the court; the guest plays on it.
  $('friend-courts').hidden = !!active && !host;
  courtButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i + 1 === mode)));
}
const courtButtons = [...document.querySelectorAll('#friend-courts button')];
for (const button of courtButtons) button.addEventListener('click', () => {
  mode = difficulty(+button.value);
  paintRoom();
});
function friendPanel() {
  clearTimeout(publishTimer);
  friendMatch = false;
  two = false;
  tour = null;
  setBuddy();
  freshRun();
  setPhase('friends');
  $('eyebrow').textContent = 'LITTLE SPROUTS · FRIEND GAME';
  $('headline').textContent = 'Hoops with a friend';
  $('description').textContent = 'Each of you plays on your own screen.';
  $('target').hidden = true;
  $('how').hidden = true;
  notice('');
  paintRoom();
}
function startFriendRun(settings, host) {
  friendMatch = true;
  two = false;
  tour = null;
  mode = settings.mode;
  // Both screens start from the same seed. The host's run has no bot: the friend plays buddy 1.
  run = makeRun(mode, false, true, settings.seed);
  view.reset();
  snapCamera = true;
  remoteInput = idle();
  friendIn = idleSend();
  seenPresses = noPresses();
  eventLog = [];
  firstEvent = 0;
  lastEvent = -1;
  lastPublish = lastInput = remoteAt = -Infinity;
  setBuddy();
  if (!host) {
    // On the guest's screen the guest is buddy 0 and shoots at the right hoop, like the host does.
    // The host starts with the ball, so here the friend (buddy 1) holds it until the first snapshot.
    run.ball.owner = run.ball.last = 1;
  }
  paintHud();
  if (host) publish(true);
  countIn(run.court.name, play, 2);
}
function useSnapshot(data) {
  const raw = readSlamSnapshot(data);
  if (!raw || raw.mode !== run.mode || raw.time < run.time || phase === 'win') return;
  const state = mirrorSnapshot(raw);
  lastSnapshot = performance.now();
  run.time = state.time;
  run.clock = state.clock;
  run.sudden = state.sudden;
  run.score = state.score;
  run.players.forEach((p, i) => Object.assign(p, state.players[i]));
  Object.assign(run.ball, state.ball);
  run.seeds = state.seeds;
  // The host sends each event in a few snapshots: show each one once.
  state.events.forEach((e, i) => {
    if (state.first + i <= lastEvent) return;
    lastEvent = state.first + i;
    happened(e);
    if (e.type === 'gift') { sfx('pop'); superReady(e.who); }
  });
}
const friend = makeSlamFriends({
  kind: () => buddyKind(),
  update(next) { room = next; if (phase === 'friends') paintRoom(); },
  roster(players) {
    if (friendMatch && players.length < 2) {
      leftNote = 'Your friend left. Invite them back to play again.';
      // A kid looking at the final score keeps it; Play again opens the friend panel.
      if (phase !== 'win') friendPanel();
    }
  },
  event(data) {
    if (!data) return;
    if (data.t === 'hi' && BUDDIES.includes(data.kind)) {
      friendKind = data.kind;
      if (friendMatch) setBuddy();
    } else if (data.t === 'start' && !room.host) {
      const settings = readSlamStart(data);
      if (settings && room.players?.length === 2) startFriendRun(settings, false);
    } else if (data.t === 'input' && room.host && friendMatch) {
      const input = readSlamInput(data);
      if (!input) return;
      // A press is a count that changed. It waits for the host's next frame, even if newer controls arrive first.
      const fresh = SENT_PRESSES.filter(b => input[b] !== seenPresses[b]);
      for (const b of SENT_PRESSES) seenPresses[b] = input[b];
      // Controls sent just before a pause are not played after it.
      if (phase !== 'run') return;
      remoteInput = { x: input.x, shoot: input.shoot, turbo: input.turbo,
        ...Object.fromEntries(SENT_PRESSES.map(b => [b, remoteInput[b] || fresh.includes(b)])) };
      remoteAt = performance.now();
    } else if (data.t === 'snap' && guest()) {
      useSnapshot(data);
    } else if (data.t === 'over' && guest() && phase !== 'win') {
      const over = readSlamOver(data);
      if (!over) return;
      // The host's seats turned round: on this screen the guest is buddy 0.
      const mine = mirrorOver(over);
      run.done = true;
      run.winner = mine.winner;
      run.score = mine.score;
      gameOver(mine.stats);
    } else if (data.t === 'pause-request' && room.host && friendMatch) pause();
    else if (data.t === 'pause' && guest()) pause(true);
    else if (data.t === 'resume-request' && room.host && friendMatch && phase === 'pause') $('play').click();
    else if (data.t === 'resume' && guest() && phase === 'pause') countIn('Back to the game', play, 1);
  },
  lost() { if (phase !== 'win' && (friendMatch || phase === 'friends')) friendPanel(); },
});
$('friend').onclick = () => { soloMode ??= mode; friendPanel(); };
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
if (new URLSearchParams(location.search).has('debug')) window.__slam = { run: () => run, phase: () => phase, room: () => room };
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
    soloMode ??= mode;
    friendPanel();
    friend.join(invitedRoom);
  }
});
requestAnimationFrame(frame);
