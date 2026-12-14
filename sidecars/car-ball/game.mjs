import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind } from '../../lib/buddy3d.mjs?v=gear2';
import { readPad } from '../../lib/pad-core.mjs';
import { attachTouchControls, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch4';
import { loadControls, padDown, padValue } from '../../lib/control-map.mjs?v=1';
import { wireButtons } from '../../lib/controls-panel.mjs?v=1';
import { CONTROLS, KEYS } from './controls.mjs?v=1';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { garageChoice, saveGarageChoice } from '../sketchbook/garage.mjs';
import { BALL, DRAW, MATCH_SECONDS, MODES, VEHICLES, afterGoal, botInput, difficulty, go, makeMatch, step, superKick } from './logic.mjs?v=3';
import { COLORS, makeView } from './view.mjs?v=3';
import {
  FRIEND_VERSION, carId, makeBallFriends, mirrorSnapshot, packBallSnapshot, readBallInput, readBallOver, readBallSnapshot, readBallStart, roomCode,
} from './friends.mjs?v=2';

const $ = id => document.getElementById(id);
// With no learner question from Little Sprouts (Arcade, this page on its own),
// the kickoff question is a simple counting, color, or shape question made here.
let localIndex = 0;
const quiz = makeQuiz({
  local() {
    const q = localQuestion(Math.random, localIndex++);
    q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
    return q;
  },
});
let mode = 1, match = makeMatch(), phase = 'loading', learning = false;
let count = 0, goAfterCount, flashFor = 0, wait = 0, snapCamera = true, steerShown = 0;
let touchDevice = isTouchDevice();
let kinds = ['fox', 'bear'], rivalName = 'Bear';
// The car comes from the Sketchpad Mega Ramp garage, and the pick is shared with that game.
const store = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
let myCar = garageChoice(store).id, rivalCar = 'sports';
// Which controller button does which move, and where the screen buttons sit (Buttons in the menu).
let controls = loadControls(store, CONTROLS);
// Play with a friend: room is the connection's state. In a match the host runs it, and
// the guest sends its pedals and buttons (friendIn) and draws the host's snapshots.
const idle = () => ({ throttle: 0, steer: 0, boost: false, jump: false, flip: false });
let room = {}, friendMatch = false, friendVersion = 0, friendKind = 'bear', friendCar = 'sports', remoteInput = idle(), friendIn = idle();
let pausedFrom = () => {}, lastPublish = -Infinity, lastInput = -Infinity, lastSnap = -Infinity, publishTimer, hostEvents = [];
const invitedRoom = roomCode(new URLSearchParams(location.search).get('room'));
const guest = () => friendMatch && !room.host;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const view = makeView($('stage'), { reduced });
if (!view) {
  $('description').textContent = 'This game needs 3D graphics, and this browser has them turned off.';
  throw new Error('Boost ball: WebGL unavailable');
}
const canvas = view.area;
const touch = attachTouchControls({
  half: 'left',
  tint: '#5aa8ff',
  hints: { move: 'Drive' },
  buttons: CONTROLS.actions.filter(a => a.touch).map(a => a.touch),
  // The gas pedal sits beside Boost: a thumb between them presses both.
  chords: CONTROLS.chords,
  layout: controls.touch,
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz, .sprouts-controls, .sprouts-touch-edit',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];
// Buttons: a child picks which controller button does each move and where the screen buttons sit.
const buttons = wireButtons({ spec: CONTROLS, store, touch, button: $('buttons'), menu: [$('menu'), $('levels')], onChange(next) { controls = next; } });

/** The learner's buddy comes from the saved profile; the rival is the next buddy after it (ADR 0001). */
function setBuddy() {
  const mine = buddyKind();
  const rival = friendMatch ? friendKind : BUDDIES[(BUDDIES.indexOf(mine) + 1) % BUDDIES.length] || 'bear';
  kinds = [mine, rival];
  rivalName = friendMatch ? 'Friend' : rival[0].toUpperCase() + rival.slice(1);
  view.setLook([myCar, friendMatch ? friendCar : rivalCar], kinds);
}
/** The rival drives a different garage car each match. */
function pickRivalCar() {
  const others = VEHICLES.filter(v => v.id !== myCar);
  rivalCar = others[Math.floor(Math.random() * others.length)]?.id || 'sports';
}
const carButtons = [...$('cars').querySelectorAll('button')];
function carButtonsState() {
  carButtons.forEach(button => {
    button.setAttribute('aria-pressed', String(button.value === myCar));
    button.disabled = phase !== 'menu' && phase !== 'friends';
  });
}
for (const button of carButtons) button.addEventListener('click', () => {
  myCar = saveGarageChoice(store, button.value).id;
  pickRivalCar();
  setBuddy();
  carButtonsState();
  // A friend in the room sees the new car too.
  if (room.connected) friend.send('hi', hello());
  sfx('click');
});
function freshMatch() {
  match = makeMatch({ mode, learning, seed: (Math.random() * 2 ** 32) >>> 0, cars: [myCar, rivalCar] });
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
  freshMatch();
  levelButtons();
  target();
});
const TARGETS = ['The rival drives slowly and never boosts.', 'The rival boosts, jumps, and flips.', 'The rival is quick and clever!'];
function target() {
  $('target').textContent = MODES[mode - 1].name + ' · ' + TARGETS[mode - 1];
}
const padCount = () => {
  try { return [...(navigator.getGamepads?.() || [])].filter(Boolean).length; } catch { return 0; }
};
function syncTouch() {
  touch.setVisible(phase === 'run' || phase === 'goal');
  $('how').dataset.device = touchDevice ? 'touch' : 'keys';
  $('how').toggleAttribute('data-pad', padCount() > 0);
  buttons.paint();
}
addEventListener('gamepadconnected', syncTouch);
addEventListener('gamepaddisconnected', syncTouch);
function resetInput() {
  keys.clear();
  touch.reset();
  pressed.jump = false;
  pressed.flip = false;
  padWas.length = 0;
}
function setPhase(next) {
  // Close the Buttons card first, so it puts the menus back before this phase sets them.
  if (!['menu', 'pause'].includes(next) && buttons.panel.isOpen) buttons.panel.close();
  phase = next;
  resetInput();
  const live = phase === 'run' || phase === 'goal';
  canvas.toggleAttribute('data-touch-ignore', !live);
  $('menu').hidden = !['loading', 'menu', 'pause', 'win', 'friends'].includes(phase);
  $('levels').hidden = phase !== 'menu';
  $('cars').hidden = phase !== 'menu' && phase !== 'friends';
  // A friend on another device: Arcade only, so questions and stars stay with the learner.
  $('friend').hidden = learning || phase !== 'menu';
  $('friend-room').hidden = phase !== 'friends';
  $('play').hidden = phase === 'friends';
  $('hud').hidden = ['loading', 'menu', 'win', 'friends'].includes(phase);
  $('pause').disabled = phase !== 'run' && phase !== 'count';
  $('count').hidden = phase !== 'count';
  $('quit').hidden = phase !== 'pause';
  $('buttons').hidden = phase !== 'menu' && phase !== 'pause';
  document.documentElement.style.touchAction = document.body.style.touchAction = live ? 'none' : 'auto';
  syncTouch();
  levelButtons();
  carButtonsState();
}
function notice(line, seconds = 1.8) {
  $('notice').hidden = !line;
  $('notice').textContent = line;
  flashFor = seconds;
}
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

const DESCRIPTION = 'Pick your car, then drive into the big ball and push it into the orange goal!';
function home() {
  clearTimeout(publishTimer);
  friendMatch = false;
  pickRivalCar();
  setBuddy();
  freshMatch();
  setPhase('menu');
  $('eyebrow').textContent = 'LITTLE SPROUTS · DRIVE & SCORE';
  $('headline').textContent = 'Boost ball';
  $('description').textContent = DESCRIPTION;
  $('target').hidden = false;
  target();
  $('play').textContent = learning ? 'Start learning play' : 'Start match';
  $('play').disabled = false;
  $('play').onclick = () => start();
  $('how').hidden = false;
  notice('');
}
function start() {
  setBuddy();
  freshMatch();
  paintHud();
  openKickoff();
}
/** Before each kickoff in learning play, a question: a right answer gives a super kick. */
async function openKickoff() {
  if (friendMatch) {
    // The friend's screen counts in with this one, from the same kickoff spots.
    publish();
    friend.send('next');
  }
  if (learning && !friendMatch && !match.cars[0].super) {
    setPhase('question');
    const right = await quiz.ask({ title: '⚽ Kickoff', note: 'Answer right for a super kick: your next hit blasts the ball!', cheer: 'Yes! Super kick!' });
    if (phase !== 'question') return;
    if (right) superKick(match, 0);
  }
  const first = match.score[0] + match.score[1] === 0 && match.clock >= MATCH_SECONDS;
  countIn(first ? 'Kickoff!' : match.overtime ? 'Next goal wins!' : 'Kickoff', play, first ? 3 : 2);
}
function countIn(hint, next, seconds = 2) {
  count = seconds;
  goAfterCount = next;
  $('count-label').textContent = hint;
  $('count-digit').textContent = String(Math.ceil(seconds));
  setPhase('count');
}
function play() {
  const kickoff = match.state === 'kickoff';
  setPhase('run');
  go(match);
  canvas.focus({ preventScroll: true });
  if (kickoff) {
    sfx('bell');
    shout('GO!', '🚗');
  }
}
function pause(fromRoom = false) {
  if (phase !== 'run' && phase !== 'count') return;
  // In a friend match the host pauses both screens; the guest asks it to.
  if (friendMatch && !fromRoom && !room.host) { friend.send('pause-request'); return; }
  if (friendMatch && !fromRoom && room.host) friend.send('pause');
  remoteInput = idle();
  const resume = phase === 'count' ? goAfterCount : play;
  pausedFrom = resume;
  setPhase('pause');
  $('eyebrow').textContent = 'PAUSED';
  $('headline').textContent = 'Pit stop';
  $('description').textContent = 'Your car will wait right here.';
  $('how').hidden = false;
  $('target').hidden = true;
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (!friendMatch) countIn('Back to the match', resume);
    else if (room.host) {
      friend.send('resume');
      countIn('Back to the match', resume);
    } else friend.send('resume-request');
  };
  $('play').focus();
}
$('pause').onclick = () => pause();
$('quit').onclick = () => {
  if (friendMatch) { friend.leave(); friendKind = 'bear'; friendVersion = 0; }
  home();
};
function toggleBallCam() {
  view.ballCam = !view.ballCam;
  $('cam').setAttribute('aria-pressed', String(view.ballCam));
  $('cam').textContent = view.ballCam ? '⚽ Ball cam' : '🚗 Car cam';
}
$('cam').onclick = () => { toggleBallCam(); canvas.focus({ preventScroll: true }); };

function set(el, text) { if (el.textContent !== text) el.textContent = text; }
function clockText() {
  const s = match.overtime ? Math.floor(match.overtime) : Math.ceil(match.clock);
  return (match.overtime ? '+' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function paintHud() {
  set($('score0'), String(match.score[0]));
  set($('score1'), String(match.score[1]));
  set($('name1'), rivalName);
  set($('clock'), clockText());
  const ready = !!match.cars[0].super && !['loading', 'menu', 'win'].includes(phase);
  if ($('super').hidden === ready) $('super').hidden = !ready;
}

function scored(e) {
  setPhase('goal');
  wait = 2.6;
  const mine = e.team === 0;
  sfx('boom');
  setTimeout(() => sfx(mine ? 'sparkle' : 'swish'), 250);
  shout('GOAL!', mine ? '🎉' : '💥', mine ? '#8fd6ff' : '#ffc069');
  if (e.own) notice(mine ? rivalName + ' bumped it into its own goal!' : 'Oops, that one bounced in off you.', 2.4);
  else notice(mine ? 'You scored!' : rivalName + ' scored. You get the next kickoff.', 2.4);
}
function afterScore() {
  // The guest waits for the host to line up the next kickoff, or to end the match.
  if (guest()) return;
  afterGoal(match);
  if (match.state === 'over') { matchOver(); return; }
  view.reset();
  snapCamera = true;
  openKickoff();
}
function matchOver() {
  clearTimeout(publishTimer);
  if (friendMatch && room.host) {
    publish();
    friend.send('over', { winner: match.winner, score: match.score.slice() });
  }
  setPhase('win');
  const [a, b] = match.score;
  $('eyebrow').textContent = 'BOOST BALL · ' + a + ' TO ' + b;
  $('headline').textContent = match.winner === 0 ? 'You win!' : match.winner === DRAW ? 'A draw!' : rivalName + ' wins this time';
  $('description').textContent = match.winner === 0 ? 'You scored ' + a + (a === 1 ? ' goal.' : ' goals.') + ' Great driving!'
    : match.winner === DRAW ? 'Nobody scored in overtime. Good game!'
      : friendMatch ? 'You scored ' + a + '. Ask for a rematch!' : 'You scored ' + a + '. Try again, or pick an easier stage.';
  $('target').hidden = true;
  $('how').hidden = true;
  $('play').textContent = learning && !friendMatch ? 'See my stars' : 'Play again';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (learning && !friendMatch) { $('play').disabled = true; quiz.finish(a + ' to ' + b); }
    else if (friendMatch) friendPanel();
    else home();
  };
  $('play').focus();
}

// Keyboard (controls.mjs): WASD or the arrows drive, Space jumps (again in the air to flip), F or L flips,
// Shift or K boosts, C swaps the camera, P or Esc pauses.
const ALL = new Set(Object.values(KEYS).flat());
const keys = new Set();
const pressed = { jump: false, flip: false };
const any = codes => codes.some(k => keys.has(k));
addEventListener('keydown', event => {
  if (event.target?.closest?.('button, input')) return;
  // The Little Sprouts controller helper also sends arrow keys; this game reads controllers itself.
  if (!event.isTrusted) return;
  if ((event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) { pause(); return; }
  if (event.code === 'KeyC' && !event.repeat && (phase === 'run' || phase === 'goal' || phase === 'count')) { toggleBallCam(); return; }
  if ((phase !== 'run' && phase !== 'goal') || !ALL.has(event.code)) return;
  event.preventDefault();
  if (!event.repeat && KEYS.jump.includes(event.code)) pressed.jump = true;
  if (!event.repeat && KEYS.flip.includes(event.code)) pressed.flip = true;
  keys.add(event.code);
});
addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });

// Controllers: the left stick steers (push it up to drive), Start pauses, and the buttons follow
// this device's map (controls.mjs; a child can change it in Buttons): gas, back up, jump (again in
// the air to flip), flip, boost, and the ball camera.
const padWas = [];
function readPads() {
  let pads = [];
  try { pads = [...(navigator.getGamepads?.() || [])].filter(Boolean); } catch { pads = []; }
  return pads.map((raw, i) => {
    const pad = readPad(raw);
    const was = padWas[i] || {};
    const map = controls.pad;
    const now = { jump: padDown(pad, map.jump), flip: padDown(pad, map.flip), cam: padDown(pad, map.cam), start: pad.start > .5 };
    padWas[i] = now;
    const edge = b => now[b] && !was[b];
    const stickX = Math.abs(pad.lx) > .2 ? pad.lx : (pad.right > .5) - (pad.left > .5);
    const stickY = Math.abs(pad.ly) > .45 ? -pad.ly : (pad.up > .5) - (pad.down > .5);
    const triggers = padValue(pad, map.gas) - padValue(pad, map.back);
    return {
      throttle: Math.abs(triggers) > .1 ? triggers : stickY,
      steer: stickX,
      boost: padDown(pad, map.boost),
      jump: edge('jump'), flip: edge('flip'), cam: edge('cam'), start: edge('start'),
    };
  });
}
function readInput(pads) {
  const out = { throttle: +any(KEYS.gas) - +any(KEYS.back), steer: +any(KEYS.right) - +any(KEYS.left), boost: any(KEYS.boost), jump: pressed.jump, flip: pressed.flip };
  if (touch.move.active) {
    out.throttle = Math.max(-1, Math.min(1, -touch.move.y * 1.5));
    out.steer = Math.max(-1, Math.min(1, touch.move.x * 1.3));
  }
  if (touch.down('gas')) out.throttle = 1;
  out.boost ||= touch.down('boost');
  out.jump ||= touch.tapped('jump');
  out.flip ||= touch.tapped('flip');
  for (const p of pads) {
    if (Math.abs(p.throttle) > Math.abs(out.throttle)) out.throttle = p.throttle;
    if (Math.abs(p.steer) > Math.abs(out.steer)) out.steer = p.steer;
    out.boost ||= p.boost;
    out.jump ||= p.jump;
    out.flip ||= p.flip;
  }
  return out;
}

const SOUNDS = {
  jump: () => 'jump',
  land: e => (e.hard ? 'thump' : 'land'),
  flip: () => 'whoosh',
  hit: e => (e.super || e.strength > .6 ? 'wham' : e.strength > .25 ? 'bop' : 'tap'),
  bounce: e => (e.strength > .4 ? 'bump' : null),
  bump: () => 'bump',
  overtime: () => 'bell',
  demo: () => 'boom',
  respawn: () => 'pop',
};

/** What a player sees and hears when something happens in the match (both screens in a friend match). */
function happened(e) {
  const sound = SOUNDS[e.type]?.(e);
  if (sound) sfx(sound);
  view.effect(e, match);
  if (e.type === 'goal') scored(e);
  else if (e.type === 'overtime') { shout('OVERTIME', '⏱️', '#ffd43b'); notice('Tie game! The next goal wins.', 2.6); }
  else if (e.type === 'end' && phase === 'run') { setPhase('goal'); wait = 1.6; shout((e.winner ?? match.winner) === 0 ? 'YOU WIN!' : 'TIME!', '🏁'); }
  else if (e.type === 'hit' && e.super && e.who === 0) shout('SUPER KICK!', '⭐', '#ffd43b');
  // A full-speed boosted crash blows the other car up; it comes back on its own side.
  else if (e.type === 'demo') {
    shout(e.who === 0 ? 'KABOOM!' : 'BOOM!', '💥', '#ff8a3d');
    if (e.who === 0) notice('Your car blew up! It comes back in a moment.', 2);
  } else if (e.type === 'respawn' && e.who === 0) { snapCamera = true; notice(''); }
}
/** The host sends the match to the friend's screen, at most every 45 ms (the room drops faster ones). */
function publish() {
  clearTimeout(publishTimer);
  if (!friendMatch || !room.host) return;
  const wait = 45 - (performance.now() - lastPublish);
  if (wait > 0) { publishTimer = setTimeout(publish, wait); return; }
  friend.send('snap', packBallSnapshot(match, hostEvents));
  hostEvents = [];
  lastPublish = performance.now();
}
/** The guest's pedals and buttons: presses add up until the next message so none is lost. */
function sendFriendInput(input, now) {
  friendIn.throttle = input.throttle;
  friendIn.steer = input.steer;
  friendIn.boost = !!input.boost;
  friendIn.jump ||= !!input.jump;
  friendIn.flip ||= !!input.flip;
  pressed.jump = pressed.flip = false;
  if (now - lastInput < 50) return;
  friend.send('input', { ...friendIn });
  lastInput = now;
  friendIn.jump = friendIn.flip = false;
}
/** Between the host's snapshots, the guest's screen carries everything on along its speed. */
function coast(dt) {
  if (performance.now() - lastSnap > 200) return;
  for (const thing of [match.ball, ...match.cars]) {
    thing.x += thing.vx * dt;
    thing.z += thing.vz * dt;
    thing.y += thing.vy * dt;
  }
  match.ball.vy -= BALL.gravity * dt;
  match.ball.y = Math.max(BALL.r, match.ball.y);
  for (const car of match.cars) car.y = Math.max(0, car.y);
  match.time += dt;
}

let last = performance.now(), accumulator = 0;
const STEP = 1 / 120;
function frame(now) {
  const dt = Math.min(.075, Math.max(0, (now - last) / 1000));
  last = now;
  touch.update();
  // Controllers are read every frame, so a button held on a menu never fires in the match.
  const pads = readPads();
  if (pads.some(p => p.start)) {
    if (phase === 'run' || phase === 'count') pause();
    else if (phase === 'pause') $('play').click();
  }
  if (pads.some(p => p.cam) && phase !== 'menu') toggleBallCam();
  steerShown = 0;
  if (phase === 'count') {
    count -= dt;
    // A guest waiting for the host's kickoff sees dots, not a long countdown.
    $('count-digit').textContent = count > 9 ? '…' : String(Math.max(1, Math.ceil(count)));
    if (count <= 0) goAfterCount();
  } else if ((phase === 'run' || phase === 'goal') && guest()) {
    // Only the host runs the match. The guest sends its pedals and buttons and draws the snapshots.
    const input = readInput(pads);
    steerShown = input.steer;
    sendFriendInput(input, now);
    coast(dt);
    accumulator = 0;
  } else if (phase === 'run' || phase === 'goal') {
    const input = readInput(pads);
    steerShown = input.steer;
    accumulator += dt;
    while ((phase === 'run' || phase === 'goal') && accumulator >= STEP) {
      const rival = friendMatch ? remoteInput : botInput(match, 1, STEP);
      const events = step(match, STEP, [input, rival]);
      input.jump = input.flip = false;
      pressed.jump = pressed.flip = false;
      // A friend's press is used once; its pedals stay down until the next message.
      if (friendMatch) remoteInput = { ...remoteInput, jump: false, flip: false };
      accumulator -= STEP;
      if (friendMatch) hostEvents.push(...events);
      for (const e of events) happened(e);
    }
    if (friendMatch && now - lastPublish >= 50) publish();
    if (phase === 'goal' && (wait -= dt) <= 0) afterScore();
  } else {
    accumulator = 0;
  }
  if (phase !== 'menu' && phase !== 'loading') paintHud();
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(match, steerShown, phase === 'run' || phase === 'goal' ? dt : 0, snapCamera);
  snapCamera = false;
  requestAnimationFrame(frame);
}

// Play with a friend, each on their own device, through a room online or on the same Wi-Fi.
const hello = () => ({ kind: buddyKind(), car: myCar, v: FRIEND_VERSION });
const OLDER_FRIEND = 'Your friend has an older Boost ball. Ask them to close Little Sprouts and open it again, then join again.';
const sameGame = () => friendVersion === FRIEND_VERSION;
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
      !sameGame() ? OLDER_FRIEND :
      host ? 'Your friend is here! Start the match when you are ready.' : 'Connected! Waiting for your friend to start.');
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
  setBuddy();
  freshMatch();
  setPhase('friends');
  $('eyebrow').textContent = 'LITTLE SPROUTS · FRIEND MATCH';
  $('headline').textContent = 'Boost ball with a friend';
  $('description').textContent = 'Pick your car. Each of you drives on your own screen.';
  $('target').hidden = true;
  $('how').hidden = true;
  paintRoom();
}
function startFriendRun(settings, host) {
  friendMatch = true;
  mode = settings.mode;
  // Each screen shows its own car as car 0, in blue, driving at the far goal.
  const [hostCar, guestCar] = settings.cars;
  myCar = host ? hostCar : guestCar;
  friendCar = host ? guestCar : hostCar;
  match = makeMatch({ mode, learning: false, seed: settings.seed, cars: [myCar, friendCar] });
  view.reset();
  snapCamera = true;
  remoteInput = idle();
  friendIn = idle();
  hostEvents = [];
  lastPublish = lastInput = lastSnap = -Infinity;
  setBuddy();
  paintHud();
  if (host) openKickoff();
  else {
    setPhase('count');
    count = 99;
    goAfterCount = play;
    $('count-label').textContent = 'Get ready!';
    $('count-digit').textContent = '…';
  }
}
function useSnapshot(data) {
  const read = readBallSnapshot(data);
  if (!read || phase === 'win') return;
  const state = mirrorSnapshot(read);
  match.time = state.time;
  match.clock = state.clock;
  match.overtime = state.overtime;
  match.score = state.score;
  match.state = state.state;
  Object.assign(match.ball, state.ball);
  state.cars.forEach((c, i) => Object.assign(match.cars[i], c));
  lastSnap = performance.now();
  if (phase === 'run' || phase === 'goal') for (const e of state.events) happened(e);
}
const friend = makeBallFriends({
  hello,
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
      friendVersion = data.v === FRIEND_VERSION ? FRIEND_VERSION : 0;
      if (phase === 'friends') paintRoom();
      friendCar = carId(data.car) || friendCar;
      if (!friendMatch) setBuddy();
    } else if (data.t === 'start' && !room.host) {
      const settings = readBallStart(data);
      if (!sameGame()) $('friend-status').textContent = OLDER_FRIEND;
      else if (settings && room.players?.length === 2 && ['friends', 'win'].includes(phase)) startFriendRun(settings, false);
    } else if (data.t === 'input' && room.host && friendMatch) {
      const input = readBallInput(data);
      // A press waits for the host's next step even if newer pedals arrive first.
      if (input) remoteInput = { ...input, jump: input.jump || remoteInput.jump, flip: input.flip || remoteInput.flip };
    } else if (data.t === 'snap' && guest()) {
      useSnapshot(data);
    } else if (data.t === 'next' && guest() && phase !== 'win') {
      view.reset();
      snapCamera = true;
      const first = match.score[0] + match.score[1] === 0 && !match.overtime;
      countIn(first ? 'Kickoff!' : match.overtime ? 'Next goal wins!' : 'Kickoff', play, first ? 3 : 2);
    } else if (data.t === 'over' && guest() && phase !== 'win') {
      const over = readBallOver(data);
      if (!over) return;
      match.winner = over.winner === DRAW ? DRAW : 1 - over.winner;
      match.score = [over.score[1], over.score[0]];
      match.state = 'over';
      matchOver();
    } else if (data.t === 'pause-request' && room.host && friendMatch) pause(true);
    else if (data.t === 'pause' && guest()) pause(true);
    else if (data.t === 'resume-request' && room.host && friendMatch && phase === 'pause') $('play').click();
    else if (data.t === 'resume' && guest() && phase === 'pause') countIn('Back to the match', pausedFrom);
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
  if (!sameGame()) { $('friend-status').textContent = OLDER_FRIEND; return; }
  const settings = { mode, seed: (Math.random() * 0x100000000) >>> 0, cars: [myCar, friendCar] };
  friend.send('start', settings);
  startFriendRun(settings, true);
};
$('friend-back').onclick = () => { friend.leave(); friendKind = 'bear'; friendVersion = 0; home(); };
$('friend-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('friend-invite').href);
    $('friend-status').textContent = 'Invite link copied!';
  } catch { $('friend-status').textContent = 'Copy the invite address shown above.'; }
};

$('card0').style.setProperty('--player', COLORS[0]);
$('card1').style.setProperty('--player', COLORS[1]);
setBuddy();
setPhase('loading');
$('play').disabled = true;
$('cars').hidden = true;
if (new URLSearchParams(location.search).has('debug')) window.__carBall = { match: () => match, phase: () => phase, room: () => room };
if (!quiz.live) {
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline5');
}
quiz.ready().then(ready => {
  learning = ready;
  home();
  if (invitedRoom && !learning) {
    friendPanel();
    friend.join(invitedRoom);
  }
});
requestAnimationFrame(frame);
