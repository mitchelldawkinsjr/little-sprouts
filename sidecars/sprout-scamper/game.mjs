/**
 * Sprout Scamper: an endless run up a garden path with three lanes. The learner's garden buddy hops
 * pots, slides under vine arches, runs along planter boxes and catches dewdrops. After three bumps
 * the boss the child built catches up, munches the buddy, and the run is over. The higher the score,
 * the faster the run.
 *
 * Questions (Learning play): every so often the path clears and three flower gates come up, one
 * answer to a lane. The run slows down and waits until the learner picks a lane. The right gate gives
 * a power-up and a heart. A wrong gate costs nothing: the other gates come up again. The host sends
 * this learner's questions, grades each pick, and banks the stars. Arcade play has no questions.
 *
 * The rules are in logic.mjs, the drawing in view.mjs, the models in kit.mjs.
 */
import { gameSound, sfx } from '../../lib/game-sound.mjs?v=audio2';
import { buddyKind } from '../../lib/buddy3d.mjs?v=gear2';
import { attachTouchControls, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch3';
import { makeBossBuilder } from '../../lib/boss-builder.mjs';
import { BOSS_EMOJI, DEFAULT_BOSS, bossName, readBoss } from '../../lib/boss-design.mjs';
import { localQuestion, normalizeQuestion } from '../roll/quiz.mjs?v=roll1';
import {
  FLOWERS, GOALS, LANES, MAX_HEARTS, PACES, PLACES, POWERS, POWER_IDS, givePower, jump, makeRun, markGate, openGates, pace, placeAt, readSave,
  recordRun, skipGates, slide, speedLevel, spotOf, statOf, steer, stepRun,
} from './logic.mjs?v=2';
import { CATCH_SECONDS } from './chaser.mjs?v=1';
import { GATE_COLORS, makeView } from './view.mjs?v=2';

const $ = id => document.getElementById(id);
const canvas = $('world');
const embedded = window.parent !== window;
const CHANNEL = 'sprouts-sidecar';
const send = (type, more = {}) => { if (embedded) window.parent.postMessage({ source: CHANNEL, type, ...more }, location.origin); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SAVE_KEY = 'sprout-scamper-v1';

let save;
try { save = readSave(localStorage.getItem(SAVE_KEY)); } catch { save = readSave(null); }
function store() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode: kept for this visit */ } }

// phase: loading, menu, build, count, run, pause, over.
let phase = 'loading';
// context: null until the host says, then learning or arcade.
let context = embedded ? null : 'arcade';
let mode = pace(save.mode || 1), chosenPace = save.mode > 0;
let run = makeRun({ mode });
let count = 0, afterCount = null, noticeFor = 0, sound = true;
let touchDevice = isTouchDevice();
let view = null;
let newcomer = save.best.every(b => !b);

/* ---------- touch buttons ---------- */
const R = Math.round(Math.max(33, Math.min(56, innerWidth * 0.094, innerHeight * 0.13)));
const spotFor = (side, i) => v => ({
  x: side < 0 ? 14 + v.inset.left + R + i * (R * 2 + 10) : v.width - 14 - v.inset.right - R - i * (R * 2 + 10),
  y: v.height - 16 - v.inset.bottom - R,
});
const PRESS = { left: () => goSide(-1), right: () => goSide(1), slide: goDown, jump: goUp };
const touch = attachTouchControls({
  move: false,
  tint: '#ffd84d',
  buttons: [
    { id: 'left', label: '◀\uFE0E', radius: R, position: spotFor(-1, 0) },
    { id: 'right', label: '▶\uFE0E', radius: R, position: spotFor(-1, 1) },
    { id: 'slide', label: '▼', radius: R, position: spotFor(1, 1) },
    { id: 'jump', label: '▲', radius: R, position: spotFor(1, 0) },
  ],
  ignore: '#menu, #paces, #hud, #question',
  onFirstTouch() { touchDevice = true; paintHow(); },
});

/* ---------- moves ---------- */
const live = () => phase === 'run' && !run.over;
function goSide(dir) {
  if (!live()) return;
  const did = steer(run, dir);
  if (did === 'steer') sfx('swipe');
  else if (did === 'nudge') { sfx('bop'); notice('A planter box is in the way!'); }
}
function goUp() { if (live() && jump(run)) sfx('jump'); }
function goDown() { if (live() && slide(run)) sfx('whoosh'); }
/** Go to a lane straight away (a tap on an answer). */
function goLane(lane) {
  if (!live() || !run.quiz) return;
  const from = run.body.lane;
  for (let i = 0; i < 2 && run.body.lane !== lane; i++) steer(run, lane - run.body.lane);
  run.quiz.touched = true;
  if (run.body.lane !== from) sfx('swipe');
}

const KEYS = {
  ArrowLeft: PRESS.left, KeyA: PRESS.left, ArrowRight: PRESS.right, KeyD: PRESS.right,
  ArrowUp: goUp, KeyW: goUp, Space: goUp, ArrowDown: goDown, KeyS: goDown,
};
addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (e.repeat) return;
    if (phase === 'pause') resume();
    else pause();
    return;
  }
  const act = KEYS[e.code];
  if (!act || phase !== 'run') return;
  if (e.code === 'Space' && e.target?.closest?.('button')) return;
  e.preventDefault();
  // One press, one move: a held key or stick does not run on across the lanes.
  if (!e.repeat) act();
});

// Swipe anywhere on the garden. One finger can keep going: right, then up, without lifting.
let finger = null;
canvas.addEventListener('pointerdown', e => {
  if (phase !== 'run' || finger || (e.pointerType === 'mouse' && e.button !== 0)) return;
  if (e.pointerType === 'touch' && touch.layoutNow().some(b => Math.hypot(b.x - e.clientX, b.y - e.clientY) <= b.radius + 6)) return;
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* a controller's pretend pointer */ }
});
canvas.addEventListener('pointermove', e => {
  if (!finger || finger.id !== e.pointerId) return;
  const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
  Object.assign(finger, { x: e.clientX, y: e.clientY, moved: true });
  if (Math.abs(dx) > Math.abs(dy)) goSide(Math.sign(dx));
  else if (dy < 0) goUp();
  else goDown();
});
function lift(e) {
  if (!finger || finger.id !== e.pointerId) return;
  const { moved } = finger;
  finger = null;
  if (moved || e.type === 'pointercancel' || !live()) return;
  // A tap on a lane picks it while the gates are up. Any other tap is a hop.
  if (run.quiz?.stage === 'open') {
    const box = canvas.getBoundingClientRect();
    const near = LANES.map(lane => [lane, Math.abs(view.screenAt(lane * 2, 1, run.distance - run.quiz.at).x - (e.clientX - box.left))]).sort((a, b) => a[1] - b[1])[0];
    goLane(near[0]);
  } else goUp();
}
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
function letGo() { finger = null; touch.reset(); }

/* ---------- words on the screen ---------- */
function write(id, value) { const el = $(id); if (el.textContent !== value) el.textContent = value; }
function notice(line, seconds = 1.5, big = false) {
  $('notice').hidden = !line;
  $('notice').textContent = line;
  $('notice').classList.toggle('big', big);
  noticeFor = seconds;
}
let heartsShown = -1, speedShown = 0;
function paintHud() {
  write('points', Math.floor(run.points).toLocaleString('en-US'));
  write('drops', String(run.stats.drops));
  const level = speedLevel(run.points, run.mode);
  if (speedShown !== level) {
    speedShown = level;
    write('speed', '⚡' + level);
    $('speed').setAttribute('aria-label', 'Speed ' + level);
    $('speed').classList.remove('up');
    if (level > 1) { void $('speed').offsetWidth; $('speed').classList.add('up'); }
  }
  if (heartsShown !== run.hearts) {
    heartsShown = run.hearts;
    $('hearts').innerHTML = '♥'.repeat(run.hearts) + `<i>${'♥'.repeat(MAX_HEARTS - run.hearts)}</i>`;
    $('hearts').setAttribute('aria-label', run.hearts === 1 ? '1 heart' : `${run.hearts} hearts`);
  }
  // The power with the least time left leads; a bubble has no clock.
  const on = POWER_IDS.filter(k => k !== 'bubble' && run[k] > 0).sort((a, b) => run[a] - run[b]);
  const icons = [...on, ...(run.bubble ? ['bubble'] : [])].map(k => POWERS[k].icon).join('');
  $('power').hidden = !icons;
  if (icons) {
    if ($('power').dataset.icons !== icons) {
      $('power').dataset.icons = icons;
      $('power').innerHTML = `<span aria-hidden="true" style="font-size:1.15rem">${icons}</span>${on.length ? '<i><b></b></i>' : ''}`;
    }
    const bar = $('power').querySelector('b');
    if (bar) bar.style.width = Math.round(run[on[0]] / POWERS[on[0]].time * 100) + '%';
  }
}
function paintHow() {
  $('how').textContent = touchDevice
    ? 'Swipe left or right to change lanes, up to hop, down to slide. Or tap the round buttons.'
    : '← → change lanes · ↑ or Space hop · ↓ slide · P pause. On a controller: stick or d-pad, A to hop, X to slide.';
}
function paintGoal() {
  const goal = GOALS[save.goal];
  $('goal').innerHTML = goal ? '<b>Garden goal:</b> <span></span>' : '<b>Your whole garden is in bloom!</b>';
  if (goal) $('goal').querySelector('span').textContent = goal.text;
  $('flowers').innerHTML = FLOWERS.map((f, i) => (i < save.goal ? f : `<i>${f}</i>`)).join('');
  $('flowers').setAttribute('aria-label', `${save.goal} of ${FLOWERS.length} flowers grown`);
}
function paintPaces() {
  $('paces').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.value === mode)));
}
$('paces').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
  mode = save.mode = pace(+b.value);
  chosenPace = true;
  store();
  if (phase === 'over') menu();
  else { run = makeRun({ mode }); paintPaces(); describe(); }
}));

/* ---------- screens ---------- */
function setPhase(next) {
  phase = next;
  letGo();
  const playing = phase === 'run' || phase === 'count';
  $('menu').hidden = !['menu', 'build', 'pause', 'over', 'loading'].includes(phase);
  $('menu').querySelector('.card').hidden = phase === 'build';
  $('builder').hidden = phase !== 'build';
  // Controller B closes the builder, the same as Done.
  $('done').toggleAttribute('data-pad-back', phase === 'build');
  $('paces').hidden = !['menu', 'over'].includes(phase);
  $('hud').hidden = !playing;
  $('count').hidden = phase !== 'count';
  $('question').hidden = !playing || !shown;
  $('signs').hidden = !playing;
  touch.setVisible(phase === 'run');
  canvas.toggleAttribute('data-touch-ignore', phase !== 'run');
  document.documentElement.style.touchAction = document.body.style.touchAction = phase === 'run' ? 'none' : 'auto';
  if (!playing) notice('', 0);
  placeBuddy();
}
/** Tell the view which part of the screen the card leaves free. */
function placeBuddy() {
  if (!view) return;
  const box = $('menu').hidden ? null : (phase === 'build' ? $('builder') : $('menu').querySelector('.card')).getBoundingClientRect();
  if (!box) { view.setInset(0, 0); return; }
  const beside = innerWidth - box.right > box.top;
  view.setInset(beside ? -box.right / 2 : 0, beside ? 0 : Math.round((innerHeight - box.top) / 2 - 24));
}
function buttons({ play, practice = false, stars = false, home = false, build = false }) {
  $('play').textContent = play;
  $('play').disabled = false;
  $('practice').hidden = !practice;
  $('build').hidden = !build;
  $('stars').hidden = !stars;
  $('stars').disabled = false;
  $('home').hidden = !home;
  // Controller B goes back to the run from the pause card. On the other cards it leaves the game.
  $('play').toggleAttribute('data-pad-back', home);
}
function describe() {
  const best = save.best[mode - 1];
  $('description').textContent = (context === 'learning'
    ? 'Run up the garden path, then dash through the flower gate with the right answer.'
    : 'Hop the pots, slide under the vines, and catch the dewdrops.')
    + ` Don’t let ${bossName(boss)} munch you!`
    + (best ? ` Best at ${PACES[mode - 1].name}: ${best.toLocaleString('en-US')} points.` : '');
}
function menu() {
  run = makeRun({ mode });
  hideQuestion();
  view.reset();
  $('eyebrow').textContent = context === 'learning' ? 'LITTLE SPROUTS · LEARNING PLAY' : 'LITTLE SPROUTS · ARCADE PLAY';
  $('headline').textContent = 'Sprout Scamper';
  $('score').hidden = true;
  $('goal').hidden = $('flowers').hidden = $('how').hidden = false;
  describe();
  paintGoal();
  paintPaces();
  paintHow();
  buttons({ play: 'Start running', practice: !embedded, build: true });
  $('play').onclick = () => start(context === 'learning');
  $('practice').onclick = () => start(true);
  setPhase('menu');
  $('play').focus({ preventScroll: true });
}

/* ---------- build your boss: the builder every boss game shares, with the boss on the path behind it ---------- */
let boss = readBoss() ?? DEFAULT_BOSS, cameFrom = 'menu';
function setBoss(design) {
  boss = design;
  view.setBoss(boss);
  write('build', `${BOSS_EMOJI[boss.head]} Build your boss`);
}
const builder = makeBossBuilder({
  presets: $('presets'), picks: $('picks'), name: $('bossName'), surprise: $('surprise'), done: $('done'),
  onChange(design) { setBoss(design); sfx('pop'); },
  onSave(design) {
    setBoss(design);
    describe();
    if (cameFrom === 'over') caughtLine();
    setPhase(cameFrom);
    $('play').focus({ preventScroll: true });
  },
});
$('build').onclick = () => {
  cameFrom = phase;
  builder.set(boss);
  setPhase('build');
  $('done').focus({ preventScroll: true });
};
const caughtLine = () => write('description', `Munch! ${bossName(boss)} caught you. Ready to run again?`);

let learning = false;
function start(withQuestions) {
  learning = withQuestions;
  run = makeRun({ mode, learning });
  hideQuestion();
  heartsShown = -1;
  speedShown = 0;
  hints = newcomer ? { low: false, high: false, tall: false } : null;
  view.reset();
  paintHud();
  countIn(() => {
    if (!embedded) gameSound.startMusic('sprout-scamper', () => phase === 'run' || phase === 'count' || phase === 'pause');
  });
}
function countIn(next) {
  count = 1.8;
  afterCount = next;
  setPhase('count');
  canvas.focus({ preventScroll: true });
}
function pause() {
  if (phase !== 'run' || run.over) return;
  setPhase('pause');
  $('eyebrow').textContent = 'PAUSED';
  $('headline').textContent = 'Take a breather';
  $('description').textContent = 'Your garden buddy is waiting right here.';
  $('score').hidden = true;
  $('goal').hidden = $('flowers').hidden = false;
  paintGoal();
  $('how').hidden = false;
  buttons({ play: 'Keep running', home: true });
  $('play').onclick = resume;
  placeBuddy();
  $('play').focus({ preventScroll: true });
}
function resume() { if (phase === 'pause') countIn(null); }
$('pause').onclick = pause;
$('home').onclick = menu;
$('stars').onclick = () => { $('stars').disabled = true; send('finish', { detail: `Sprout Scamper: ${Math.floor(run.distance)} meters` }); };

let overAt = 0;
function over() {
  const result = recordRun(save, run);
  save = result.save;
  newcomer = false;
  store();
  hideQuestion();
  const grew = result.grew[0];
  $('eyebrow').textContent = `${PLACES[placeAt(run.distance)].toUpperCase()} · ${PACES[mode - 1].name.toUpperCase()}`;
  $('headline').textContent = result.best ? 'A new best!' : 'What a run!';
  caughtLine();
  $('score').innerHTML = [[result.points, 'points'], [Math.floor(run.distance), 'meters'], [run.stats.drops, 'dewdrops']]
    .map(([n, name]) => `<div><strong>${n.toLocaleString('en-US')}</strong>${name}</div>`).join('');
  $('score').hidden = false;
  paintGoal();
  if (grew !== undefined) {
    $('goal').innerHTML = `<b>${FLOWERS[grew]} You grew a flower!</b> <span></span>`;
    $('goal').querySelector('span').textContent = GOALS[save.goal] ? 'Next: ' + GOALS[save.goal].text + '.' : 'Your whole garden is in bloom!';
    sfx('sparkle');
  } else if (GOALS[save.goal]) {
    const goal = GOALS[save.goal];
    $('goal').querySelector('span').textContent = `${goal.text} (${Math.min(goal.n, statOf(run, goal.stat))} of ${goal.n})`;
  }
  $('goal').hidden = $('flowers').hidden = false;
  $('how').hidden = true;
  buttons({ play: 'Run again', stars: embedded && learning && answered > 0, build: true });
  $('play').onclick = () => start(learning);
  paintPaces();
  setPhase('over');
  $('play').focus({ preventScroll: true });
}

/* ---------- questions ---------- */
let current = null;       // the question ready to ask
let shown = null;         // { q, reward } while its gates are up
let answered = 0, localIndex = 0;
let gateSince = 0, neededAt = 0, pickedAt = 0;

function getLocal() {
  const q = localQuestion(Math.random, localIndex++);
  q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
  return normalizeQuestion(q);
}
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = v => (/^#[0-9a-f]{3,8}$|^[a-z]+$/i.test(v) ? v : '#5d7a45');
function face(c, words = true) {
  const label = `<span>${esc(c.label)}</span>`;
  if (c.shape) return `<span class="shape ${esc(c.shape)}" style="--fill:${color(c.fill)}"></span>${words ? label : ''}`;
  if (c.fill) return `<span class="swatch" style="--fill:${color(c.fill)}"></span>${words ? label : ''}`;
  return label;
}
/** The gates are due: put up the question that is ready, or run on when none comes. */
function askNow(now) {
  if (!embedded && !current) current = getLocal();
  if (current && openGates(run, current.choices)) {
    shown = { q: current, reward: POWER_IDS[Math.floor(Math.random() * POWER_IDS.length)] };
    paintQuestion();
    const p = POWERS[shown.reward];
    write('ask-note', `Pick a lane. The right gate gives you ${p.icon} ${p.name}!`);
    send('show', { cheer: `Yes! ${p.name}!` });
    sfx('bell');
    return;
  }
  if (now - gateSince > 5000) { skipGates(run); return; }
  if (now - neededAt > 1200) { neededAt = now; send('need'); }
}
function paintQuestion() {
  write('prompt', shown.q.prompt);
  // Pictures to count are the host's own markup, from the same site.
  $('show').innerHTML = shown.q.show || '';
  $('hear').hidden = !sound || (!embedded && !('speechSynthesis' in window));
  const { gates } = run.quiz;
  $('answers').innerHTML = LANES.map(lane => {
    const g = gates.find(x => x.lane === lane);
    return g ? `<button type="button" class="answer" data-lane="${lane}" style="--gate:${GATE_COLORS[lane + 1]}">${face(g)}</button>`
      : '<div class="answer blank" aria-hidden="true">🌼</div>';
  }).join('');
  $('answers').querySelectorAll('button').forEach(b => { b.onclick = () => { goLane(+b.dataset.lane); canvas.focus({ preventScroll: true }); }; });
  $('signs').innerHTML = gates.map(g => `<div class="sign${String(g.label).length > 6 ? ' long' : ''}" data-lane="${g.lane}">${face(g, !g.shape && !g.fill)}</div>`).join('');
  $('question').hidden = phase !== 'run' && phase !== 'count';
}
function hideQuestion() {
  shown = null;
  $('question').hidden = true;
  $('signs').innerHTML = '';
}
/** The words on the flower gates follow them up the path, and the answer in the buddy's lane lights up. */
function drawSigns() {
  const q = run.quiz;
  if (!shown || !q?.gates.length) return;
  for (const b of $('answers').querySelectorAll('button')) b.classList.toggle('on', +b.dataset.lane === run.body.lane && q.touched);
  for (const el of $('signs').children) {
    const at = view.screenAt(+el.dataset.lane * 2, 1.98, run.distance - q.at + 0.1);
    el.hidden = at.depth < 1.5 || at.scale < 9;
    el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) scale(${(at.scale * 1.42 / 96).toFixed(3)})`;
  }
}
$('hear').onclick = () => {
  canvas.focus({ preventScroll: true });
  if (embedded) send('replay');
  else if (shown && 'speechSynthesis' in window) {
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(shown.q.prompt));
  }
};
function graded(index, ok) {
  if (!shown || !markGate(run, index, ok)) return;
  if (!ok) {
    sfx('bop');
    notice('Not yet. Here come the other gates!', 2);
    paintQuestion();
    write('ask-note', 'Look again and pick another lane.');
    return;
  }
  const { reward } = shown;
  current = null;
  answered++;
  hideQuestion();
  givePower(run, reward);
  view.effect({ type: 'right' }, run);
  sfx('powerup');
  notice(`${POWERS[reward].icon} ${POWERS[reward].name}! ${POWERS[reward].note}`, 2.2, true);
}
addEventListener('message', e => {
  if (!embedded || e.source !== window.parent || e.origin !== location.origin || e.data?.source !== CHANNEL) return;
  const msg = e.data;
  if (msg.type === 'ask') {
    const q = normalizeQuestion(msg);
    if (!q) return;
    if (!shown) current = { ...q, show: typeof msg.show === 'string' ? msg.show : '' };
    sound = msg.sound !== false;
    view?.setBuddy(buddyKind(msg.buddy));
    // Until the learner picks a pace, start at their own level.
    if (!chosenPace && !context) mode = pace(Number(msg.level));
    settle('learning');
  } else if (msg.type === 'arcade') {
    view?.setBuddy(buddyKind(msg.buddy));
    settle('arcade');
  } else if (msg.type === 'mark') graded(msg.index, msg.ok === true);
});
function settle(kind) {
  if (context) return;
  context = kind;
  if (view) menu();
}

/* ---------- the first run: a word before each new thing ---------- */
let hints = null;
const HINTS = {
  low: () => (touchDevice ? 'Swipe up to hop!' : 'Press ↑ to hop!'),
  high: () => (touchDevice ? 'Swipe down to slide!' : 'Press ↓ to slide!'),
  tall: () => (touchDevice ? 'Swipe left or right to go round!' : 'Press ← or → to go round!'),
};
function coach() {
  if (!hints || run.quiz) return;
  const o = run.obs.find(x => HINTS[x.kind] && !hints[x.kind] && x.lane === run.body.lane && spotOf(x, run.distance) - run.distance < 15 && spotOf(x, run.distance) - run.distance > 7);
  if (!o) return;
  hints[o.kind] = true;
  notice(HINTS[o.kind](), 1.8, true);
}

/* ---------- the loop ---------- */
const SOUNDS = { land: 'land', popped: 'pop', bump: 'bump', power: 'powerup', place: 'sparkle', jump: 'jump' };
let dropSound = 0;
/** The boss has the buddy: a few good chomps. */
function munch() {
  if (phase !== 'run') return;
  notice('MUNCH!', 1.6, true);
  sfx('chomp');
  for (const ms of [420, 840, 1260]) setTimeout(() => { if (run.over) sfx('chomp'); }, ms);
}
function happened(e, now) {
  if (SOUNDS[e.type]) sfx(SOUNDS[e.type]);
  view.effect(e, run);
  if (e.type === 'drop' && now - dropSound > 75) { dropSound = now; sfx('tap'); }
  else if (e.type === 'power') notice(`${POWERS[e.kind].icon} ${POWERS[e.kind].name}! ${POWERS[e.kind].note}`, 2, true);
  else if (e.type === 'popped') notice('Pop! The bubble took that one.');
  else if (e.type === 'bump' && run.hearts > 0) notice(run.hearts === 1 ? `One heart left! ${bossName(boss)} is right behind you!` : `Oops! Here comes ${bossName(boss)}!`);
  // Never over a hint or a warning: the number by the score shows it too.
  else if (e.type === 'faster' && !run.quiz && noticeFor <= 0) { sfx('whoosh'); notice(`⚡ Speed ${e.level}!`, 1.2, true); }
  else if (e.type === 'place') notice(`Welcome to the ${PLACES[e.place]}!`, 2.2, true);
  else if (e.type === 'gate') { gateSince = now; neededAt = 0; }
  else if (e.type === 'pick') {
    pickedAt = now;
    if (embedded) send('pick', { index: e.index });
    else graded(e.index, !!shown?.q.choices.find(c => c.index === e.index)?.ok);
  } else if (e.type === 'over') overAt = now;
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.06, Math.max(0, (now - last) / 1000));
  last = now;
  touch.update();
  if (phase === 'count') {
    count -= dt;
    write('count-digit', count > 0.6 ? String(Math.ceil((count - 0.6) / 0.6)) : 'Go!');
    if (count <= 0) { setPhase('run'); afterCount?.(); afterCount = null; }
  } else if (phase === 'run') {
    for (const id of Object.keys(PRESS)) if (touch.tapped(id)) PRESS[id]();
    if (!run.over) {
      for (const e of stepRun(run, dt)) happened(e, now);
      if (run.quiz?.stage === 'soon') askNow(now);
      // No word back about a pick: run on, and ask again later.
      else if (run.quiz?.stage === 'wait' && now - pickedAt > 4000) { skipGates(run); hideQuestion(); }
      coach();
      paintHud();
    } else if (now - overAt > CATCH_SECONDS * 1000) over();
  }
  if (noticeFor > 0 && (noticeFor -= dt) <= 0) notice('', 0);
  if (phase !== 'run') view.warm();
  if (phase !== 'pause') view.draw(run, dt, { menu: phase === 'menu' || phase === 'loading', build: phase === 'build' });
  drawSigns();
}

function resize() {
  view.resize(canvas.clientWidth, canvas.clientHeight);
  placeBuddy();
  if (phase === 'pause') view.draw(run, 0, {});
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', letGo);

try {
  view = makeView(canvas, { embedded, reduced, onMunch: munch });
  view.setBuddy(buddyKind());
  setBoss(boss);
  resize();
  addEventListener('resize', resize);
  paintHow();
  paintGoal();
  if (context) menu();
  else setPhase('loading');
  requestAnimationFrame(frame);
  setTimeout(resize, 300);
} catch (err) {
  console.warn('Sprout Scamper could not start.', err);
  $('headline').textContent = 'The garden gate is stuck';
  $('description').textContent = 'This device couldn’t start the 3D garden. Pick another game to keep playing.';
  $('play').hidden = $('goal').hidden = $('flowers').hidden = true;
}
if (embedded) {
  send('ready');
  const nudge = setInterval(() => { if (context) clearInterval(nudge); else send('need'); }, 1200);
} else {
  // On its own page, Little Sprouts' controller layer runs here too (the map is in lib/sidecar.js).
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline5');
}
if (new URLSearchParams(location.search).has('debug')) {
  globalThis.__scamper = { get run() { return run; }, get boss() { return boss; }, get phase() { return phase; }, get context() { return context; }, start, goLane };
}
