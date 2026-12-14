import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind } from '../../lib/buddy2d.mjs?v=gear2';
import { readPad } from '../../lib/pad-core.mjs';
import { attachTouchControls, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch3';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { COURTS, MODES, difficulty, giveSuper, makeRun, step } from './logic.mjs?v=1';
import { COLORS, makeView } from './view.mjs?v=1';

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
const canvas = $('world');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = makeView(ctx, { reduced });
const touch = attachTouchControls({
  half: 'left',
  tint: '#f08a24',
  hints: { move: 'Move' },
  buttons: [
    { id: 'jump', label: '⬆️', slot: 0, radius: 36 },
    { id: 'super', label: '⭐', slot: 1, radius: 30 },
    { id: 'shoot', label: '🏀', slot: 2, radius: 40 },
    { id: 'turbo', label: '💨', slot: 3, radius: 32 },
  ],
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];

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
  kinds = [mine, rival];
  names = two ? ['P1', 'P2'] : ['You', rival[0].toUpperCase() + rival.slice(1)];
}
function freshRun() {
  run = makeRun(mode, learning, two, (Math.random() * 2 ** 32) >>> 0);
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
  mode = difficulty(+button.value);
  freshRun();
  levelButtons();
  target();
});
function target() {
  $('target').textContent = MODES[mode - 1].name + ' · ' + COURTS[mode - 1].name;
}
const padCount = () => {
  try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; }
};
function syncTouch() {
  touch.setVisible(phase === 'run');
  $('how').dataset.device = touchDevice ? 'touch' : 'keys';
  $('how').toggleAttribute('data-pad', padCount() > 0);
  // Two players share one keyboard, or a controller each. Learning play stays one learner.
  $('two').hidden = learning || phase !== 'menu' || (touchDevice && !padCount());
  $('tour').hidden = phase !== 'menu';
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
  phase = next;
  resetInput();
  const live = phase === 'run';
  canvas.toggleAttribute('data-touch-ignore', !live);
  $('menu').hidden = !['loading', 'menu', 'pause', 'win'].includes(phase);
  $('levels').hidden = phase !== 'menu';
  $('hud').hidden = ['loading', 'menu', 'win'].includes(phase);
  $('pause').disabled = phase !== 'run' && phase !== 'count';
  $('count').hidden = phase !== 'count';
  $('quit').hidden = phase !== 'pause';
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
    await quiz.ask({ title: '🏀 ' + label, note: 'Answer right for the tip off.' });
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
function pause() {
  if (phase !== 'run' && phase !== 'count') return;
  const resume = phase === 'count' ? goAfterCount : play;
  setPhase('pause');
  $('eyebrow').textContent = 'TIME OUT';
  $('headline').textContent = 'Catch your breath';
  $('description').textContent = 'The court will wait right here.';
  $('how').hidden = false;
  $('target').hidden = true;
  $('quit').textContent = tour ? 'Leave tournament' : 'Leave game';
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => countIn('Back to the game', resume, 1);
  $('play').focus();
}
$('pause').onclick = () => pause();
$('quit').onclick = () => home();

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
  setPhase('question');
  await quiz.ask({ title: (two ? names[e.who] + ' · ' : '') + '✨ Golden seed', note: 'Answer right to fill your ⭐ super bar.' });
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
  const whose = two ? names[e.who].toUpperCase() + ' ' : '';
  if (e.kind === 'super') shout(whose + 'SKY SLAM!', '🌠', '#ffd43b');
  else if (e.kind === 'dunk') shout(whose + DUNK_CALLS[e.style], '💥', '#ff7a5c');
  else if (e.three) shout(whose + 'THREE!', '🎯', '#8fd6ff');
  else if (e.quality === 'perfect') shout(whose + 'SWISH!', '✨', '#8ce99a');
}
function gameOver() {
  setPhase('win');
  const who = run.winner, [a, b] = run.score;
  const mine = who === 0;
  $('eyebrow').textContent = 'FINAL · ' + a + ' TO ' + b;
  $('target').hidden = true;
  $('how').hidden = true;
  const me = run.players[0];
  const stats = me.dunks + ' dunks, ' + me.threes + ' threes, ' + me.steals + ' steals.';
  $('play').disabled = false;
  if (two) {
    $('headline').textContent = names[who] + ' wins!';
    $('description').textContent = 'P1 scored ' + a + ' and P2 scored ' + b + '.';
    $('play').textContent = 'Play again';
    $('play').onclick = () => home();
  } else if (tour && mine && tour.game < 2) {
    $('headline').textContent = 'You win game ' + (tour.game + 1) + '!';
    $('description').textContent = stats + ' Next up: ' + COURTS[tour.game + 1].name + '.';
    $('play').textContent = 'Next game';
    $('play').onclick = () => { tour.game++; tourGame(); };
  } else if (tour && mine) {
    $('headline').textContent = '🏆 Tournament champ!';
    $('description').textContent = 'You won all three games! ' + stats;
    $('play').textContent = learning ? 'See my stars' : 'Play again';
    $('play').onclick = () => finishOrHome();
  } else if (tour) {
    $('headline').textContent = names[1] + ' wins this time';
    $('description').textContent = stats + ' Try game ' + (tour.game + 1) + ' again!';
    $('play').textContent = 'Try again';
    $('play').onclick = () => tourGame();
  } else {
    $('headline').textContent = mine ? 'You win!' : names[1] + ' wins this time';
    $('description').textContent = mine ? stats : stats + ' Try again!';
    $('play').textContent = learning ? 'See my stars' : 'Play again';
    $('play').onclick = () => finishOrHome();
  }
  $('quit').hidden = !tour || (mine && tour.game >= 2);
  $('quit').textContent = 'Leave tournament';
  $('play').focus();
}
function finishOrHome() {
  if (learning) {
    $('play').disabled = true;
    quiz.finish((tour ? 'Tournament: ' : '') + run.score[0] + ' to ' + run.score[1]);
  } else home();
}

// Alone, any of the keys works. With two players, P1 has the left of the keyboard, P2 the right.
const KEYS = {
  solo: [{
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
    jump: ['Space', 'ArrowUp', 'KeyW'], shoot: ['KeyJ', 'KeyZ', 'Enter'], super: ['KeyK', 'KeyX'], turbo: ['KeyL', 'KeyC', 'ShiftLeft', 'ShiftRight'],
  }],
  two: [
    { left: ['KeyA'], right: ['KeyD'], jump: ['KeyW', 'Space'], shoot: ['KeyF'], super: ['KeyG'], turbo: ['KeyH'] },
    { left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['ArrowUp'], shoot: ['Period', 'Numpad1'], super: ['Slash', 'Numpad2'], turbo: ['Comma', 'Numpad3', 'ShiftRight'] },
  ],
};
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

// Controllers: stick or d-pad moves, A jumps, X or B shoots (held), RB or Y super, LB, LT or RT turbo, Start pauses.
const padWas = [];
function readPads() {
  let pads = [];
  try { pads = [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { pads = []; }
  return pads.map((raw, i) => {
    const pad = readPad(raw);
    const was = padWas[i] || {};
    const now = { jump: pad.a > .5, super: pad.rb > .5 || pad.y > .5, shoot: pad.x > .5 || pad.b > .5, start: pad.start > .5 };
    padWas[i] = now;
    const edge = b => now[b] && !was[b];
    const stick = Math.abs(pad.lx) > .3;
    return {
      x: stick ? pad.lx : (pad.right > .5) - (pad.left > .5),
      jump: edge('jump'), super: edge('super'), shoot: now.shoot, tap: edge('shoot'), start: edge('start'),
      turbo: pad.lb > .5 || pad.lt > .5 || pad.rt > .5,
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
  if (!two) return [merge(fromKeys[0], fromTouch, ...pads)];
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
  } else if (phase === 'run') {
    const inputs = readInputs(pads);
    // Presses from keys, controllers and touch are kept until a step has seen them: on a fast
    // screen some frames run no step, and a press on one of those frames must still count.
    inputs.forEach((input, i) => {
      if (input.jump) pressed[i].jump = true;
      if (input.super) pressed[i].super = true;
      if (input.tap) pressed[i].shoot = true;
    });
    accumulator += dt;
    while (phase === 'run' && accumulator >= 1 / 120) {
      const now = inputs.map((input, i) => ({ ...input, jump: !!pressed[i].jump, super: !!pressed[i].super, shoot: input.shoot || !!pressed[i].shoot }));
      const events = step(run, 1 / 120, now);
      // Each press counts once.
      for (const p of pressed) p.jump = p.super = p.shoot = false;
      accumulator -= 1 / 120;
      for (const e of events) {
        const sound = SOUNDS[e.type]?.(e);
        if (sound) sfx(sound);
        view.effect(e, run);
        if (e.type === 'score') scoreCall(e);
        else if (e.type === 'bloom') shout((two || e.who === 1 ? names[e.who].toUpperCase() + ' IS ' : "YOU'RE ") + 'IN BLOOM!', '🌸', '#ff8fab');
        else if (e.type === 'block' && e.dunk) shout('DENIED!', '✋', '#8fd6ff');
        else if (e.type === 'drop') notice('✨ A golden seed! Grab it!');
        else if (e.type === 'sudden') { shout('NEXT BASKET WINS!', '⏱️', '#ffd43b'); notice('Tie game! Next basket wins.', 2.4); }
        else if (e.type === 'shoot' && e.quality === 'off' && e.who === 0 && !two) notice(touchDevice ? 'Let go of 🏀 at the top of the jump!' : 'Let go at the top of the jump!');
        else if (e.type === 'gift') gift(e);
        else if (e.type === 'final') { setPhase('end'); endWait = 1.6; }
      }
    }
  } else {
    accumulator = 0;
    if (phase === 'end' && (endWait -= dt) <= 0) gameOver();
  }
  if (phase !== 'menu' && phase !== 'loading') paintHud();
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(run, kinds, phase === 'run' || phase === 'end' ? dt : 0, snapCamera);
  snapCamera = false;
  requestAnimationFrame(frame);
}

for (const i of [0, 1]) $('card' + i).style.setProperty('--player', COLORS[i]);
setBuddy();
setPhase('loading');
$('play').disabled = true;
if (new URLSearchParams(location.search).has('debug')) window.__slam = { run: () => run, phase: () => phase };
if (!quiz.live) {
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline4');
}
quiz.ready().then(ready => {
  learning = ready;
  home();
});
requestAnimationFrame(frame);
