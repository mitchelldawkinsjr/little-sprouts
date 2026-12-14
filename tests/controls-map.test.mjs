import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFaceButtons, readPad } from '../lib/pad-core.mjs';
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
// controller does, so it should only ever be on purpose. One rule across the games:
// ✕/A jump, □/X main move, ○/B R1 R2 go fast, △/Y super, L1/L2 defend or back up.
const PINNED = {
  'car-ball': { a: ['jump'], b: ['boost'], x: ['flip'], y: ['cam'], lb: [], rb: ['boost'], lt: ['back'], rt: ['gas'], ls: [], rs: [] },
  'garden-brawl': { a: ['jump'], b: ['dodge'], x: ['hit'], y: ['special'], lb: ['guard'], rb: ['dodge'], lt: ['guard'], rt: ['dodge'], ls: [], rs: [] },
  'sprout-slam': { a: ['jump'], b: ['turbo'], x: ['shoot'], y: ['super'], lb: [], rb: ['turbo'], lt: [], rt: ['turbo'], ls: [], rs: [] },
};
// What the buttons did before the shared rule (Dec 14 2026), kept so the change stays visible.
const BEFORE = {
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

test('Controls: the same button does the same kind of move in every game', () => {
  const games = [ball.CONTROLS, brawl.CONTROLS, slam.CONTROLS].map(whatEachButtonDoes);
  // ✕/A always jumps; △/Y is never a jump or a main move; nothing sits on the stick clicks.
  for (const g of games) {
    assert.deepEqual(g.a, ['jump']);
    assert.ok(!g.y.includes('jump') && !g.y.includes('hit') && !g.y.includes('shoot'));
    assert.deepEqual([g.ls, g.rs], [[], []]);
  }
  // □/X is the main move, ○/B and R1 go fast.
  assert.deepEqual(games.map(g => g.x[0]), ['flip', 'hit', 'shoot']);
  assert.deepEqual(games.map(g => g.b[0]), ['boost', 'dodge', 'turbo']);
  assert.deepEqual(games.map(g => g.rb[0]), ['boost', 'dodge', 'turbo']);
  // Only Garden brawl and Sprout slam moved, and jump and the main move stayed put.
  for (const [spec, game] of [[brawl.CONTROLS, 'garden-brawl'], [slam.CONTROLS, 'sprout-slam']]) {
    const now = whatEachButtonDoes(spec);
    assert.deepEqual(now.a, BEFORE[game].a);
    assert.equal(now.x[0], BEFORE[game].x[0]);
  }
});

test('Controls: a broken or old save falls back to the normal buttons', () => {
  for (const spec of [ball.CONTROLS, brawl.CONTROLS, slam.CONTROLS]) {
    const store = memoryStore();
    for (const junk of ['{', 'null', '[]', '"x"', JSON.stringify({ v: 99, pad: { jump: ['b'] } }), JSON.stringify({ v: 1, pad: { jump: ['start'], nope: ['a'] }, touch: { jump: { x: 'left' } } })]) {
      store.setItem(storageKey(spec.game), junk);
      const c = loadControls(store, spec);
      assert.deepEqual(c.pad, defaultPadMap(spec), junk);
      assert.deepEqual(c.touch, {}, junk);
    }
  }
  assert.deepEqual(sanitizePadMap({ jump: ['b', 'b', 'start', 7] }, slam.CONTROLS).jump, ['b']);
  // A save that gives one button to two moves keeps it on the first and gives the other its own.
  const dup = sanitizePadMap({ jump: ['b'], boost: ['b'] }, ball.CONTROLS);
  assert.deepEqual([dup.jump, dup.boost], [['b'], ['rb']]);
  assert.deepEqual(loadControls(null, brawl.CONTROLS).pad, defaultPadMap(brawl.CONTROLS));
  const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.deepEqual(loadControls(throwing, ball.CONTROLS).pad, defaultPadMap(ball.CONTROLS));
  assert.doesNotThrow(() => saveControls(throwing, ball.CONTROLS, { pad: {}, touch: {} }));
});

test('Controls: giving a move a new button swaps, so no move is left without one', () => {
  const spec = slam.CONTROLS;
  // Shoot takes ✕: jump gets shoot's old □.
  const swapped = assignButton(defaultPadMap(spec), 'shoot', 'a', spec);
  assert.deepEqual(swapped.shoot, ['a']);
  assert.deepEqual(swapped.jump, ['x']);
  // Turbo takes L1 as its main button and keeps R1 and R2; nothing else had L1, so nothing else changes.
  const more = assignButton(swapped, 'turbo', 'lb', spec);
  assert.deepEqual(more.turbo, ['lb', 'rb', 'rt']);
  assert.deepEqual(more.super, ['y']);
  for (const list of Object.values(more)) assert.ok(list.length > 0);
  // Start and the d-pad are never given away.
  assert.deepEqual(assignButton(defaultPadMap(spec), 'jump', 'start', spec), defaultPadMap(spec));
  // Boost ball: boost on R2 takes it from gas, gas gets boost's old ○, and boost keeps R1.
  const ball2 = assignButton(defaultPadMap(ball.CONTROLS), 'boost', 'rt', ball.CONTROLS);
  assert.deepEqual([ball2.boost, ball2.gas], [['rt', 'rb'], ['b']]);
  // Jump on ○: boost gets jump's old ✕, so ✕ still does something.
  const ball3 = assignButton(defaultPadMap(ball.CONTROLS), 'jump', 'b', ball.CONTROLS);
  assert.deepEqual([ball3.jump, ball3.boost], [['b'], ['a', 'rb']]);
  // Picking a button the move already has just makes it the main one.
  assert.deepEqual(assignButton(defaultPadMap(ball.CONTROLS), 'boost', 'rb', ball.CONTROLS).boost, ['rb', 'b']);
  // After any change, no button does two moves.
  for (const m of [swapped, more, ball2, ball3]) {
    const all = Object.values(m).flat();
    assert.equal(new Set(all).size, all.length);
  }
  assert.equal(pressedButton(readPad(rawPad('rt'))), 'rt');
  assert.equal(pressedButton(readPad(rawPad('start'))), '');
});

test('Controls: saving, loading and Back to normal round-trip on one device', () => {
  const store = memoryStore();
  const spec = brawl.CONTROLS;
  const pad = assignButton(defaultPadMap(spec), 'hit', 'b', spec);
  saveControls(store, spec, { pad, touch: { hit: { x: 0.8, y: 0.9, size: 1.4 }, bogus: { x: 0, y: 0 } } });
  const back = loadControls(store, spec);
  assert.deepEqual(back.pad, pad);
  assert.deepEqual(back.touch, { hit: { x: 0.8, y: 0.9, size: 1.4 } });
  // Other games on the device keep their own buttons.
  assert.deepEqual(loadControls(store, slam.CONTROLS).pad, defaultPadMap(slam.CONTROLS));
  assert.deepEqual(resetControls(store, spec).pad, defaultPadMap(spec));
  assert.equal(store.getItem(storageKey(spec.game)), null);
  assert.deepEqual(sanitizeTouchLayout({ jump: { x: -3, y: 9, size: 40 } }, ['jump']), { jump: { x: 0, y: 1, size: 1.6 } });
});

test('Controls: screen buttons show the matching controller symbol', () => {
  assert.equal(padStyle('Sony Interactive Entertainment Wireless Controller (STANDARD GAMEPAD Vendor: 054c)'), 'ps');
  assert.equal(padStyle('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)'), 'xbox');
  assert.deepEqual(touchBadges(ball.CONTROLS, defaultPadMap(ball.CONTROLS), 'ps'), { gas: 'R2', jump: '✕', boost: '○', flip: '□' });
  assert.deepEqual(touchBadges(slam.CONTROLS, defaultPadMap(slam.CONTROLS), 'xbox'), { jump: 'A', shoot: 'X', super: 'Y', turbo: 'B' });
  assert.equal(buttonName('lt', 'ps'), 'L2');
  assert.equal(padValue(readPad(rawPad('rt')), ['lt', 'rt']), 1);
});

test('Controls: Boost ball has a gas pedal beside Boost that presses both together', () => {
  assert.deepEqual(ball.CONTROLS.chords, [['gas', 'boost']]);
  const touchIds = ball.CONTROLS.actions.filter(a => a.touch).map(a => a.touch.id);
  assert.ok(touchIds.includes('gas') && touchIds.includes('boost'));
});

test('Controls: in a match, B and Y belong to the game; menus and the app own questions still use them', () => {
  // Other games: the app's B (back) and Y (hear) work as before.
  assert.equal(hostFaceButtons({ ownPadGame: false }), true);
  // Garden brawl, Boost ball, Sprout slam mid-match: B boosts or dodges, so it never leaves the match.
  assert.equal(hostFaceButtons({ ownPadGame: true }), false);
  // Their menus and question cards: B goes back as before.
  assert.equal(hostFaceButtons({ ownPadGame: true, gameMenu: true }), true);
  // The Buttons card is open: the card reads B itself (it closes the card) and every button when changing one.
  assert.equal(hostFaceButtons({ ownPadGame: true, gameMenu: true, buttonsCard: true }), false);
  // The app's own Leave round? box always answers B.
  assert.equal(hostFaceButtons({ ownPadGame: true, dialog: true, buttonsCard: true }), true);
});
