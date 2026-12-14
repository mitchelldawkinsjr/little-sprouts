// Standard gamepad layout, shared by the browser poller and the tests.
// Buttons: 0 A, 1 B, 2 X, 3 Y, 4/5 shoulders, 6 left trigger, 7 right trigger, 12–15 d-pad.
// The host maps common actions. Individual game maps can also use stick clicks, X, and the shoulders.
const DEAD = 0.28;
const TRIGGER_ON = 0.5;
const TRIGGER_OFF = 0.28;

export function axisDir(value, dead = DEAD) {
  const n = Number(value) || 0;
  if (n <= -dead) return -1;
  if (n >= dead) return 1;
  return 0;
}

function buttonValue(button) {
  if (!button) return 0;
  if (typeof button === 'number') return button > 0 ? button : 0;
  if (button.pressed) return button.value > 0 ? button.value : 1;
  return button.value > 0 ? button.value : 0;
}

export function readPad(pad) {
  const button = i => buttonValue(pad?.buttons?.[i]);
  const axis = i => Number(pad?.axes?.[i]) || 0;
  return {
    lx: axis(0),
    ly: axis(1),
    rx: axis(2),
    ry: axis(3),
    rt: button(7),
    lt: button(6),
    lb: button(4),
    rb: button(5),
    a: button(0),
    b: button(1),
    x: button(2),
    y: button(3),
    start: button(9),
    ls: button(10),
    rs: button(11),
    up: button(12),
    down: button(13),
    left: button(14),
    right: button(15)
  };
}

export function held(value, was, on = TRIGGER_ON, off = TRIGGER_OFF) {
  const n = Number(value) || 0;
  return was ? n >= off : n >= on;
}

// Left stick and d-pad agree on one direction. A later active direction wins.
export function moveDirs(pad) {
  const parts = [
    { x: axisDir(pad.lx), y: axisDir(pad.ly) },
    { x: (pad.right >= TRIGGER_ON ? 1 : 0) - (pad.left >= TRIGGER_ON ? 1 : 0), y: (pad.down >= TRIGGER_ON ? 1 : 0) - (pad.up >= TRIGGER_ON ? 1 : 0) }
  ];
  let x = 0;
  let y = 0;
  for (const part of parts) {
    if (part.x) x = part.x;
    if (part.y) y = part.y;
  }
  return { x, y };
}

// Right trigger and the bottom face button are the same action: gas, shoot, or click.
export function actionDown(pad, was) {
  return held(Math.max(pad.rt || 0, pad.a || 0), was);
}

// kind: menu | choice | button | canvas | sky | frame | none
export function actionFor(kind) {
  if (kind === 'menu' || kind === 'choice' || kind === 'button') return { click: true, pointer: false, space: false, gas: false };
  if (kind === 'canvas') return { click: false, pointer: true, space: false, gas: true };
  if (kind === 'frame') return { click: false, pointer: false, space: false, gas: true };
  if (kind === 'sky') return { click: false, pointer: false, space: true, gas: true };
  return { click: false, pointer: false, space: true, gas: true };
}

export function nextIndex(rects, index, dir) {
  if (!rects.length) return 0;
  const current = rects[Math.max(0, Math.min(index, rects.length - 1))];
  const cx = current.x + current.w / 2;
  const cy = current.y + current.h / 2;
  let best = index;
  let bestScore = Infinity;
  rects.forEach((rect, i) => {
    if (i === index) return;
    const x = rect.x + rect.w / 2 - cx;
    const y = rect.y + rect.h / 2 - cy;
    const along = dir.x ? dir.x * x : dir.y * y;
    if (along < 20) return;
    const cross = Math.abs(dir.x ? y : x);
    const score = along + cross * 1.6;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

// Per-game controller maps (the `pad` field on a sidecar in lib/sidecar.js).
//   move  'arrows' (default) or 'wasd': which keys the left stick holds down in that game.
//   keys  { a, x, y, lb, rb, lt, rt, ls, rs, start: KeyboardEvent.code }: game keys.
//   look  'drag': the right stick looks around by dragging on the `lookOn` element.
//   menu  CSS selector of buttons the d-pad walks through and A presses, while they show.
//   menuOpen / menuBack: buttons that Start opens in play and B activates in a hard menu.
export const PAD_BUTTONS = ['a', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'ls', 'rs', 'start'];
const KEY_NAMES = { Space: ' ', Enter: 'Enter', Escape: 'Escape', ShiftLeft: 'Shift', ShiftRight: 'Shift', Tab: 'Tab' };

/** The `key` value a game would see for a KeyboardEvent code. */
export function keyName(code) {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return code;
}

/** Which movement keys are down for a direction: [code, key, on] for each of the four. */
export function moveKeys(dirs, move = 'arrows') {
  const codes = move === 'wasd' ? ['KeyA', 'KeyD', 'KeyW', 'KeyS'] : ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  const on = [dirs.x < 0, dirs.x > 0, dirs.y < 0, dirs.y > 0];
  return codes.map((code, i) => [code, keyName(code), on[i]]);
}

/** Mapped buttons that changed: [{ button, code, down }]. `was` is updated in place. */
export function buttonEdges(pad, keys, was) {
  const out = [];
  for (const button of PAD_BUTTONS) {
    const code = keys?.[button];
    if (!code) continue;
    const now = held(pad[button], !!was[button]);
    if (now !== !!was[button]) out.push({ button, code, down: now });
    was[button] = now;
  }
  return out;
}

/** How far the right stick drags the view this frame, in screen pixels, past a small dead zone. */
export function lookDelta(pad, dt, speed = 520) {
  const shape = v => (Math.abs(v) < 0.18 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.18) / 0.82) ** 1.6);
  return { dx: shape(Number(pad.rx) || 0) * speed * dt, dy: shape(Number(pad.ry) || 0) * speed * dt };
}

// B (back to All games) and Y (hear it again) belong to the app, except while a game that reads
// the controller itself is being played: there they are that game's buttons (boost, turbo...),
// so a child is not sent out of a match. In the game's own menus, or with a dialog open, B goes
// back as always.
export function hostFaceButtons({ ownPadGame = false, gameMenu = false, dialog = false, buttonsCard = false } = {}) {
  return !ownPadGame || dialog || (gameMenu && !buttonsCard);
}
