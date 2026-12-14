import { sfx } from '../../lib/game-sound.mjs?v=audio2';
import { BUDDIES, buddyKind } from '../../lib/buddy3d.mjs?v=gear2';
import { attachTouchControls, isTouchDevice } from '../../lib/touch-controls.mjs?v=touch3';
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { MODES, POWERS, difficulty, makeRun, openGift, step } from './logic.mjs?v=gift1';
import { makeView } from './view.mjs?v=friend1';
import { makeTagFriends, packTagSnapshot, readTagInput, readTagSnapshot, readTagStart, roomCode } from './friends.mjs';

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
let room = {}, friendMatch = false, friendKind = 'bear', remoteInput = {}, lastSnap = -Infinity;
let lastInput = -Infinity, pendingJump = false, lastPublish = -Infinity;
const invitedRoom = roomCode(new URLSearchParams(location.search).get('room'));
let count = 0, goAfterCount, flashFor = 0;
let touchDevice = isTouchDevice();
let names = ['You', 'Bear'];
const keys = new Set();
const jumps = [false, false];
const view = makeView($('stage'));
// Each player's camera direction (radians); a camera sits behind its buddy looking this way.
const yaws = [Math.PI, 0];
let snapCamera = true;
if (!view) {
  $('description').textContent = 'Garden tag needs 3D graphics, and this browser could not start them. Try another browser or device.';
  throw new Error('Garden tag: WebGL unavailable');
}
const touch = attachTouchControls({
  half: 'left',
  tint: '#7cc95a',
  hints: { move: 'Run' },
  buttons: [{ id: 'jump', label: '↑', slot: 0, radius: 36 }],
  ignore: '#menu, #levels, #hud, #count, #sprouts-quiz',
  onFirstTouch() { touchDevice = true; syncTouch(); },
});
const modes = [...$('levels').querySelectorAll('button')];

/** The learner's buddy comes from the saved profile; the rival is the next buddy after it (ADR 0001). */
function setBuddy() {
  const mine = buddyKind();
  const rival = friendMatch ? friendKind : BUDDIES[(BUDDIES.indexOf(mine) + 1) % BUDDIES.length] || 'bear';
  view.setBuddies(mine, rival);
  names = friendMatch ? ['You', 'Friend'] : two ? ['P1', 'P2'] : ['You', rival[0].toUpperCase() + rival.slice(1)];
}

function freshRun() {
  run = makeRun(mode, learning, two, (Math.random() * 2 ** 32) >>> 0);
  run.players.forEach((p, i) => { yaws[i] = p.yaw; });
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
  $('target').textContent = MODES[mode - 1].name + ' · ' + run.map.name;
}
function syncTouch() {
  touch.setVisible(phase === 'run');
  $('help-keys').hidden = touchDevice;
  $('help-touch').hidden = !touchDevice;
  // Two players share one keyboard and play without questions.
  $('two').hidden = touchDevice || learning || phase !== 'menu';
  $('friend').hidden = learning || phase !== 'menu';
}
function resetInput() {
  keys.clear();
  touch.reset();
  jumps[0] = jumps[1] = false;
}
function setPhase(next) {
  phase = next;
  resetInput();
  const live = phase === 'run';
  view.area.toggleAttribute('data-touch-ignore', !live);
  $('menu').hidden = !['loading', 'menu', 'pause', 'win', 'friends'].includes(phase);
  $('friend-room').hidden = phase !== 'friends';
  $('play').hidden = phase === 'friends';
  $('levels').hidden = phase !== 'menu';
  $('hud').hidden = ['loading', 'menu', 'win'].includes(phase);
  $('pause').disabled = phase !== 'run' && phase !== 'count';
  $('count').hidden = phase !== 'count';
  document.documentElement.style.touchAction = document.body.style.touchAction = live ? 'none' : 'auto';
  syncTouch();
  levelButtons();
}
function notice(line, seconds = 1.6) {
  $('notice').hidden = !line;
  $('notice').textContent = line;
  flashFor = seconds;
}
function home() {
  friendMatch = false;
  two = false;
  setBuddy();
  freshRun();
  setPhase('menu');
  $('eyebrow').textContent = 'LITTLE SPROUTS · RUN & TAG';
  $('headline').textContent = 'Garden tag';
  $('description').textContent = 'Whoever has the bee is it. Tag the other buddy to pass the bee along. Open gift boxes for power-ups.';
  $('target').hidden = false;
  target();
  $('play').textContent = learning ? 'Start learning play' : 'Start tag';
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
  countIn(two ? 'P2 has the bee. P1, run!' : names[1] + ' has the bee. Run!', play);
}
function countIn(hint, next, seconds = 2) {
  count = seconds;
  goAfterCount = next;
  $('count-label').textContent = hint;
  $('count-digit').textContent = String(Math.ceil(seconds));
  setPhase('count');
}
function play() {
  setPhase('run');
  view.area.focus({ preventScroll: true });
}
function powersOf(p) {
  const on = [];
  if (p.boost > 0) on.push('⚡');
  if (p.shield > 0) on.push('🫧');
  if (p.jump > 0) on.push('🚀');
  if (p.slow > 0) on.push('🐌');
  return on.join(' ');
}
function paintHud() {
  const clock = String(Math.ceil(run.clock));
  if ($('clock').textContent !== clock) $('clock').textContent = clock;
  const it = run.it === 0 ? (two ? 'P1 is it!' : 'You are it! Tag ' + names[1] + '.') : (two ? 'P2 is it!' : 'Run from ' + names[1] + '!');
  if ($('who-it').textContent !== it) $('who-it').textContent = it;
  const powers = two ? run.players.map((p, i) => powersOf(p) && names[i] + ' ' + powersOf(p)).filter(Boolean).join(' · ') : powersOf(run.players[0]);
  if ($('powers').textContent !== powers) $('powers').textContent = powers;
  $('powers').hidden = !powers;
}
function pause(fromRoom = false) {
  if (phase !== 'run' && phase !== 'count') return;
  if (friendMatch && !fromRoom && !room.host) { friend.send('pause-request'); return; }
  if (friendMatch && !fromRoom && room.host) friend.send('pause');
  const resume = phase === 'count' ? goAfterCount : play;
  remoteInput = {};
  setPhase('pause');
  $('eyebrow').textContent = 'PAUSED';
  $('headline').textContent = 'Catch your breath';
  $('description').textContent = 'The bee will wait right here.';
  $('how').hidden = true;
  $('target').hidden = true;
  $('play').textContent = 'Keep playing';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (!friendMatch) countIn('Back to the garden', resume);
    else if (room.host) {
      friend.send('resume');
      countIn('Back to the garden', play);
    } else friend.send('resume-request');
  };
  $('play').focus();
}
$('pause').onclick = () => pause();
function timeUp(winner) {
  run.done = true;
  setPhase('win');
  const free = run.players.map(p => Math.round(p.free));
  $('eyebrow').textContent = 'GARDEN TAG · TIME';
  $('headline').textContent = two ? (winner === 0 ? 'P1' : 'P2') + ' got away!' : winner === 0 ? 'You got away!' : names[1] + ' got away!';
  $('description').textContent = two ? 'P1 ran free ' + free[0] + ' s, P2 ' + free[1] + ' s.' : 'You ran free for ' + free[0] + ' seconds.';
  $('target').hidden = true;
  $('how').hidden = true;
  $('play').textContent = learning ? 'See my stars' : 'Play again';
  $('play').disabled = false;
  $('play').onclick = () => {
    if (learning) { $('play').disabled = true; quiz.finish(free[0] + ' seconds free'); }
    else if (friendMatch) friendPanel();
    else home();
  };
  $('play').focus();
}

/** A gift box was touched: ask a question, and open it once it is answered right. */
async function gift(e) {
  const power = POWERS[e.power];
  sfx('pop');
  // Every power-up is behind a right answer. Only the learner's own questions count toward stars.
  setPhase('question');
  await quiz.ask({ title: (two ? names[e.who] + ' · ' : '') + power.icon + ' ' + power.name, note: 'Answer right to open the gift.', cheer: 'Yes! ' + power.name + '!' });
  if (phase !== 'question') return;
  openGift(run);
  sfx('sparkle');
  countIn(power.icon + ' ' + power.name + '!', play, 1);
}

// Alone, either set of keys moves you. With two players, WASD is P1 and the arrows are P2.
const KEYS = {
  solo: [{ left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'], jump: ['Space'] }],
  two: [
    { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['Space'] },
    { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], jump: ['Enter', 'ShiftRight'] },
  ],
};
const ALL = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'Enter', 'ShiftRight'];
const any = codes => codes.some(k => keys.has(k));
addEventListener('keydown', event => {
  if (event.target?.closest?.('button')) return;
  if ((event.code === 'Escape' || event.code === 'KeyP') && !event.repeat) { pause(); return; }
  if (phase !== 'run' || !ALL.includes(event.code)) return;
  event.preventDefault();
  if (!event.repeat && !keys.has(event.code)) {
    (two ? KEYS.two : KEYS.solo).forEach((set, i) => { if (set.jump.includes(event.code)) jumps[i] = true; });
  }
  keys.add(event.code);
});
addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', resetInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetInput(); });
// Drag with the mouse to look around; otherwise the camera swings in behind the buddy as it runs.
view.area.addEventListener('pointermove', event => {
  if (phase === 'run' && event.pointerType === 'mouse' && event.buttons) yaws[0] -= event.movementX * .006;
});
function followCameras(dt) {
  run.players.forEach((p, i) => {
    if (Math.hypot(p.vx, p.vz) < 1) return;
    const d = Math.atan2(Math.sin(p.yaw - yaws[i]), Math.cos(p.yaw - yaws[i]));
    // Running back toward the camera should not spin it around.
    if (Math.abs(d) < 2.2) yaws[i] += d * Math.min(1, dt * 1.6);
  });
}
function readInputs() {
  const sets = two && !friendMatch ? KEYS.two : KEYS.solo;
  // Up is "away from the camera"; turn that into a world-space direction for each buddy.
  const sticks = sets.map(set => ({ side: +any(set.right) - +any(set.left), ahead: +any(set.up) - +any(set.down) }));
  if (touch.move.active) sticks[0] = { side: touch.move.x, ahead: -touch.move.y };
  const inputs = sticks.map(({ side, ahead }, i) => {
    const a = yaws[i];
    return { x: Math.sin(a) * ahead - Math.cos(a) * side, z: Math.cos(a) * ahead + Math.sin(a) * side, jump: jumps[i] };
  });
  if (touch.tapped('jump')) inputs[0].jump = true;
  return inputs;
}

let last = performance.now(), accumulator = 0;
function frame(now) {
  const dt = Math.min(.075, Math.max(0, (now - last) / 1000));
  last = now;
  touch.update();
  if (phase === 'count') {
    count -= dt;
    $('count-digit').textContent = String(Math.max(1, Math.ceil(count)));
    if (count <= 0) goAfterCount();
  } else if (phase === 'run') {
    const inputs = readInputs();
    if (friendMatch && !room.host) {
      // Only the host steps physics. Guests send camera-relative motion in world axes.
      pendingJump ||= !!inputs[0].jump;
      if (now - lastInput >= 50) {
        friend.send('input', { x: inputs[0].x, z: inputs[0].z, jump: pendingJump });
        lastInput = now;
        pendingJump = false;
        jumps[0] = false;
      }
      accumulator = 0;
    } else {
      if (friendMatch) inputs[1] = remoteInput;
      accumulator += dt;
      while (phase === 'run' && accumulator >= 1 / 120) {
        const events = step(run, 1 / 120, inputs);
        for (const input of inputs) input.jump = false;
        jumps[0] = jumps[1] = false;
        accumulator -= 1 / 120;
        for (const e of events) {
          sfx({ jump: 'jump', bounce: 'bounce', tag: 'bop', blocked: 'zap', end: 'swish' }[e.type]);
          if (e.type === 'tag') notice(two && !friendMatch ? (e.it === 0 ? 'P1 has the bee!' : 'P2 has the bee!') : e.it === 0 ? 'Tagged! Now you are it.' : 'You tagged ' + names[1] + '! Run!');
          else if (e.type === 'blocked') notice('The bubble blocked the tag!');
          else if (e.type === 'gift' && friendMatch) {
            // Arcade friend rooms are question-free; both players get earned gifts immediately.
            openGift(run);
            notice(POWERS[e.power].icon + ' ' + POWERS[e.power].name + '!');
          } else if (e.type === 'gift') gift(e);
          else if (e.type === 'end') {
            if (friendMatch) {
              friend.send('snap', packTagSnapshot(run));
              friend.send('over', { winner: e.winner });
            }
            timeUp(e.winner);
          }
        }
      }
      if (friendMatch && room.host && now - lastPublish >= 85) {
        friend.send('snap', packTagSnapshot(run));
        lastPublish = now;
      }
    }
    followCameras(dt);
    paintHud();
  } else {
    accumulator = 0;
  }
  if (flashFor > 0 && (flashFor -= dt) <= 0) notice('', 0);
  view.draw(run, names, yaws, dt, snapCamera, two && !friendMatch);
  snapCamera = false;
  requestAnimationFrame(frame);
}


function paintRoom() {
  const players = room.players || [];
  const host = !!room.host;
  const active = !!room.active;
  const code = room.code || '';
  const ready = players.length === 2;
  $('friend-status').textContent = room.status ||
    (!active ? 'Start a room, or enter a room code to join.' :
      !room.connected ? 'Connecting to the room…' :
      !ready ? 'Waiting for the second player…' :
      host ? 'Your friend is here! Start tag when you are ready.' : 'Connected! Waiting for the host to start.');
  $('friend-roster').textContent = room.connected
    ? players.map(p => p.id === room.id ? 'You' : 'Friend').join(' · ') : '';
  for (const id of ['friend-host', 'friend-wifi-host', 'friend-wifi-join'])
    $(id).hidden = active;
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
}
function friendPanel() {
  friendMatch = false;
  two = false;
  setBuddy();
  freshRun();
  setPhase('friends');
  $('eyebrow').textContent = 'LITTLE SPROUTS · FRIEND TAG';
  $('headline').textContent = 'Garden tag with friends';
  $('description').textContent = 'Run and tag with one friend, each on your own screen.';
  $('target').hidden = true;
  $('how').hidden = true;
  paintRoom();
}
function startFriendRun(settings, host) {
  friendMatch = true;
  two = host; // Host simulates both humans; guest renders one full-screen view.
  mode = settings.mode;
  run = makeRun(mode, false, host, settings.seed);
  if (!host) {
    run.players.reverse();
    run.it = 0; // Relative to the guest: the host's player one is now player zero.
  }
  yaws[0] = run.players[0].yaw;
  yaws[1] = run.players[1].yaw;
  snapCamera = true;
  remoteInput = {};
  lastPublish = -Infinity;
  lastInput = -Infinity;
  pendingJump = false;
  setBuddy();
  paintHud();
  countIn(host ? 'Friend has the bee. Run!' : 'You have the bee. Catch your friend!', play);
}
function useSnapshot(data) {
  const state = readTagSnapshot(data);
  if (!state || state.mode !== run.mode || state.time < run.time || phase === 'win') return;
  run.time = state.time;
  run.clock = state.clock;
  run.it = 1 - state.it;
  run.winner = state.winner < 0 ? -1 : 1 - state.winner;
  run.done = state.done;
  Object.assign(run.players[0], state.players[1]);
  Object.assign(run.players[1], state.players[0]);
  state.gifts.forEach((gift, i) => Object.assign(run.gifts[i], gift));
}
const friend = makeTagFriends({
  kind: () => buddyKind(),
  update(next) { room = next; if (phase === 'friends') paintRoom(); },
  roster(players) {
    if (friendMatch && players.length < 2) {
      friendMatch = false;
      friendPanel();
      $('friend-status').textContent = 'Your friend disconnected. Invite them back to play again.';
    }
  },
  event(data) {
    if (!data) return;
    if (data.t === 'hi' && BUDDIES.includes(data.kind)) {
      friendKind = data.kind;
      if (friendMatch) setBuddy();
    } else if (data.t === 'start' && !room.host) {
      const settings = readTagStart(data);
      if (settings && room.players?.length === 2) startFriendRun(settings, false);
    } else if (data.t === 'input' && room.host && friendMatch) {
      const input = readTagInput(data);
      if (input) remoteInput = input;
    } else if (data.t === 'snap' && !room.host && friendMatch) {
      useSnapshot(data);
    } else if (data.t === 'over' && !room.host && friendMatch && phase !== 'win' &&
      (data.winner === 0 || data.winner === 1)) {
      timeUp(1 - data.winner);
    } else if (data.t === 'pause-request' && room.host) pause();
    else if (data.t === 'pause' && !room.host) pause(true);
    else if (data.t === 'resume-request' && room.host && phase === 'pause') $('play').click();
    else if (data.t === 'resume' && !room.host && phase === 'pause') countIn('Back to the garden', play);
  },
  lost() { friendMatch = false; friendPanel(); },
});
$('friend').onclick = friendPanel;
$('friend-host').onclick = () => friend.host();
$('friend-wifi-host').onclick = () => friend.hostWifi();
$('friend-wifi-join').onclick = () => friend.guestWifi();
$('friend-wifi-add').onclick = () => friend.add();
$('friend-join').onclick = () => {
  const code = roomCode($('friend-code').value.trim().toLowerCase());
  if (code) friend.join(code);
  else $('friend-status').textContent = 'Enter the four-character code from your friend.';
};
$('friend-start').onclick = () => {
  if (!room.host || room.players?.length !== 2) return;
  const settings = { mode, seed: (Math.random() * 0x100000000) >>> 0 };
  friend.send('start', settings);
  startFriendRun(settings, true);
};
$('friend-back').onclick = () => { friend.leave(); friendKind = 'bear'; home(); };
$('friend-copy').onclick = async () => {
  const url = $('friend-invite').href;
  try {
    await navigator.clipboard.writeText(url);
    $('friend-status').textContent = 'Invite link copied!';
  } catch { $('friend-status').textContent = 'Copy the invite address shown above.'; }
};

setBuddy();
setPhase('loading');
$('play').disabled = true;
if (new URLSearchParams(location.search).has('debug')) window.__tag = { run: () => run, phase: () => phase };
if (!quiz.live) {
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline4');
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
