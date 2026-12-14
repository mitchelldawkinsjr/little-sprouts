import test from 'node:test';
import assert from 'node:assert/strict';
import { readPad } from '../lib/pad-core.mjs';
import {
  PAD_BUTTONS, assignButton, buttonName, defaultPadMap, loadControls, padActions, padStyle, padValue, pressedButton,
  resetControls, sanitizePadMap, sanitizeTouchLayout, saveControls, storageKey, touchBadges,
} from '../lib/control-map.mjs';
import * as ball from '../sidecars/car-ball/controls.mjs';
import * as brawl from '../sidecars/garden-brawl/controls.mjs';
import * as slam from '../sidecars/sprout-slam/controls.mjs';

const INDEX = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
/** A standard controller with one button held. */
function rawPad(button) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  if (button) buttons[INDEX[button]] = { pressed: true, value: 1 };
  return { axes: [0, 0, 0, 0], buttons };
}
/** For each button: the moves it does in this game with the default map. */
function whatEachButtonDoes(spec) {
  const map = defaultPadMap(spec);
  return Object.fromEntries(PAD_BUTTONS.map(b => [b, Object.entries(padActions(readPad(rawPad(b)), map)).filter(([, on]) => on).map(([a]) => a).sort()]));
}
function memoryStore() {
  const data = new Map();
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k), data };
}

// The default controller buttons of today's games. A change here changes what a child's
// controller does, so it should only ever be on purpose.
const PINNED = {
  'car-ball': { a: ['jump'], b: ['boost'], x: ['flip'], y: ['cam'], lb: [], rb: ['boost'], lt: ['back'], rt: ['gas'], ls: [], rs: [] },
  'garden-brawl': { a: ['jump'], b: [], x: ['hit'], y: [], lb: ['dodge'], rb: ['special'], lt: ['guard'], rt: ['special'], ls: [], rs: [] },
  'sprout-slam': { a: ['jump'], b: ['shoot'], x: ['shoot'], y: ['super'], lb: ['turbo'], rb: ['super'], lt: ['turbo'], rt: ['turbo'], ls: [], rs: [] },
};

test('Controls: each game\'s default controller buttons are pinned', () => {
  assert.deepEqual(whatEachButtonDoes(ball.CONTROLS), PINNED['car-ball']);
  assert.deepEqual(whatEachButtonDoes(brawl.CONTROLS), PINNED['garden-brawl']);
  assert.deepEqual(whatEachButtonDoes(slam.CONTROLS), PINNED['sprout-slam']);
});

test('Controls: keyboard keys stay as they were', () => {
  assert.deepEqual(ball.KEYS, {
    gas: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    jump: ['Space', 'KeyJ'], flip: ['KeyF', 'KeyL'], boost: ['ShiftLeft', 'ShiftRight', 'KeyK'],
  });
  assert.deepEqual(brawl.KEYS.solo[0].hit, ['KeyJ', 'KeyZ', 'Enter']);
  assert.deepEqual(brawl.KEYS.solo[0].guard, ['KeyI', 'KeyV']);
  assert.deepEqual(brawl.KEYS.two.map(k => k.jump), [['KeyW', 'Space'], ['ArrowUp']]);
  assert.deepEqual(slam.KEYS.solo[0].shoot, ['KeyJ', 'KeyZ', 'Enter']);
  assert.deepEqual(slam.KEYS.two.map(k => k.turbo), [['KeyH'], ['Comma', 'Numpad3', 'ShiftRight']]);
});

test('Controls: every game keeps its on-screen buttons', () => {
  const touchIds = spec => spec.actions.filter(a => a.touch).map(a => a.touch.id).sort();
  assert.deepEqual(touchIds(brawl.CONTROLS), ['dodge', 'guard', 'hit', 'jump', 'special']);
  assert.deepEqual(touchIds(slam.CONTROLS), ['jump', 'shoot', 'super', 'turbo']);
  assert.ok(['boost', 'flip', 'jump'].every(id => touchIds(ball.CONTROLS).includes(id)));
});
