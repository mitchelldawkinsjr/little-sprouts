import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind } from '../../lib/buddy2d.mjs?v=gear2';
import { readPad } from '../../lib/pad-core.mjs';
import { attachTouchControls, buttonSpot, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch3';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { LIVES, MODES, POWERS, ROUNDS_TO_WIN, difficulty, givePower, makeRun, nextRound, step } from './logic.mjs?v=2';
import { COLORS, makeView } from './view.mjs?v=2';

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
const canvas = $('world');
const ctx = canvas.getContext('2d');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = makeView(ctx, { reduced });
const touch = attachTouchControls({
  half: 'left',
  tint: '#7cc95a',
  hints: { move: 'Move' },
  buttons: [
    { id: 'jump', label: '⬆️', slot: 0, radius: 36 },
    { id: 'special', label: '⭐', slot: 1, radius: 32 },
    { id: 'hit', label: '💥', slot: 2, radius: 36 },
    { id: 'dodge', label: '💨', slot: 3, radius: 30 },
    // Guard sits left of the bop button, held down to keep the leaf shield up.
    { id: 'guard', label: '🛡️', radius: 30, position: v => guardSpot(v) },
  ],
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];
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
  const rival = BUDDIES[(BUDDIES.indexOf(mine) + 1) % BUDDIES.length] || 'bear';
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
  $('target').textContent = MODES[mode - 1].name + ' · ' + run.stage.name;
}
const padCount = () => {
  try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; }
};
function syncTouch() {
  touch.setVisible(phase === 'run');
  // The how-to card shows the buttons for this device: the screen, the keyboard, and any controller.
  $('how').dataset.device = touchDevice ? 'touch' : 'keys';
  $('how').toggleAttribute('data-pad', padCount() > 0);
  // Two players share one keyboard, or a controller each. Learning play stays one learner.
  $('two').hidden = learning || phase !== 'menu' || (touchDevice && !padCount());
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
  two = false;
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
    await quiz.ask({ title: '🥊 ' + label, note: 'Answer right to start the round.' });
    if (phase !== 'question') return;
  }
  countIn(label + ' · ' + (ROUNDS_TO_WIN * 2 - 1 > run.round ? 'Bop!' : 'Last round!'), play);
}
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
function pause() {
  if (phase !== 'run' && phase !== 'count') return;
  const resume = phase === 'count' ? goAfterCount : play;
  setPhase('pause');
  $('eyebrow').textContent = 'PAUSED';
  $('headline').textContent = 'Catch your breath';
  $('description').textContent = 'The stump will wait right here.';
  $('how').hidden = false;
  $('target').hidden = true;
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => countIn('Back to the brawl', resume);
  $('play').focus();
}
$('pause').onclick = () => pause();
$('quit').onclick = () => home();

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
  // Every power-up is behind a right answer. Only the learner's own questions count toward stars.
  setPhase('question');
  await quiz.ask({ title: (two ? names[e.who] + ' · ' : '') + power.icon + ' ' + power.name, note: 'Answer right to open the gift.' });
  if (phase !== 'question') return;
  givePower(run, e.who, e.power);
  countIn(power.icon + ' ' + power.name + '!', () => { play(); powerUp(e.who, e.power); }, 1);
}
function roundOver(e) {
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
function matchOver() {
  setPhase('win');
  const who = run.winner;
  const kos = run.players.map(p => p.kos);
  $('eyebrow').textContent = 'GARDEN BRAWL · ' + run.wins[0] + ' TO ' + run.wins[1];
  $('headline').textContent = two ? names[who] + ' wins the brawl!' : who === 0 ? 'You win the brawl!' : names[1] + ' wins this time';
  $('description').textContent = two
    ? 'P1 bopped P2 off ' + kos[0] + ' times, and P2 bopped P1 off ' + kos[1] + ' times.'
    : who === 0 ? 'You bopped ' + names[1] + ' off the stump ' + kos[0] + ' times.' : 'You bopped ' + names[1] + ' off ' + kos[0] + ' times. Try again!';
  $('target').hidden = true;
  $('how').hidden = true;
  $('play').textContent = learning ? 'See my stars' : 'Play again';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (learning) { $('play').disabled = true; quiz.finish(run.wins[0] + ' rounds won'); }
    else home();
  };
  $('play').focus();
}

// Alone, any of the keys works. With two players, P1 has the left of the keyboard, P2 the right.
const KEYS = {
  solo: [{
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
    jump: ['Space', 'ArrowUp', 'KeyW'], hit: ['KeyJ', 'KeyZ', 'Enter'], special: ['KeyK', 'KeyX'], dodge: ['KeyL', 'KeyC', 'ShiftLeft', 'ShiftRight'],
    guard: ['KeyI', 'KeyV'],
  }],
  two: [
    { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['KeyW', 'Space'], hit: ['KeyF'], special: ['KeyG'], dodge: ['KeyH'], guard: ['KeyR'] },
    {
      left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], jump: ['ArrowUp'],
      hit: ['Period', 'Numpad1'], special: ['Slash', 'Numpad2'], dodge: ['Comma', 'Numpad3', 'ShiftRight'], guard: ['KeyM', 'Numpad0'],
    },
  ],
};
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

// Controllers: stick or d-pad moves, A jumps, X hits, RB or RT special, LB dodges, LT held guards, Start pauses.
const padWas = [];
function readPads() {
  let pads = [];
  try { pads = [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { pads = []; }
  return pads.map((raw, i) => {
    const pad = readPad(raw);
    const was = padWas[i] || {};
    const now = {
      jump: pad.a > .5, hit: pad.x > .5, special: pad.rb > .5 || pad.rt > .5, dodge: pad.lb > .5, start: pad.start > .5,
    };
    padWas[i] = now;
    const edge = b => now[b] && !was[b];
    const stick = Math.hypot(pad.lx, pad.ly) > .3;
    return {
      x: stick ? pad.lx : (pad.right > .5) - (pad.left > .5),
      y: stick ? -pad.ly : (pad.up > .5) - (pad.down > .5),
      jump: edge('jump'), hit: edge('hit'), special: edge('special'), dodge: edge('dodge'), start: edge('start'),
      guard: pad.lt > .5,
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
  if (!two) return [merge(fromKeys[0], fromTouch, ...pads)];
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
      for (const e of events) {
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
        else if (e.type === 'gift') gift(e);
        else if (e.type === 'round') roundOver(e);
      }
    }
  } else {
    accumulator = 0;
    if (phase === 'round' && (roundWait -= dt) <= 0) afterRound();
  }
  if (phase !== 'menu' && phase !== 'loading') paintHud();
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(run, kinds, names, phase === 'run' || phase === 'round' ? dt : 0, snapCamera);
  snapCamera = false;
  requestAnimationFrame(frame);
}

for (const i of [0, 1]) $('card' + i).style.setProperty('--player', COLORS[i]);
setBuddy();
setPhase('loading');
$('play').disabled = true;
if (new URLSearchParams(location.search).has('debug')) window.__brawl = { run: () => run, phase: () => phase };
if (!quiz.live) {
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline4');
}
quiz.ready().then(ready => {
  learning = ready;
  home();
});
requestAnimationFrame(frame);
