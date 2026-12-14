/**
 * Button maps for Little Sprouts games: which controller buttons do which move, and where the
 * on-screen buttons sit, saved per game on this device. No browser parts, so the tests can
 * check every game's map.
 *
 * One rule across the games, so a button means the same kind of move everywhere:
 *
 *   ✕ / A          jump
 *   □ / X          the main move (bop, shoot, flip)
 *   ○ / B, R1 / RB go fast (dodge, turbo, boost)
 *   △ / Y          super move (or the game's extra button)
 *   L1 / LB, L2 / LT  defend or back up (shield, reverse)
 *   R2 / RT        gas in a driving game, go fast in the others
 *   Start          pause (never changes)
 *
 * A game describes its moves once (see sidecars/<game>/controls.mjs):
 *   { game: 'car-ball', actions: [{ id: 'boost', name: 'Boost', icon: '🔥', pad: ['b', 'rb'], hold: true }] }
 * and reads a controller with padActions(readPad(raw), map).
 */

/** Buttons a child may give a move. Start pauses and the d-pad moves, so they are never offered. */
export const PAD_BUTTONS = Object.freeze(['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'ls', 'rs']);

const PS = { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', ls: 'L3', rs: 'R3' };
const XBOX = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', ls: 'LS', rs: 'RS' };
export const SYMBOLS = Object.freeze({ ps: Object.freeze(PS), xbox: Object.freeze(XBOX) });

/** PlayStation pads show shapes; every other pad shows letters. */
export function padStyle(id = '') {
  const name = String(id);
  if (/xbox|045e/i.test(name)) return 'xbox';
  return /054c|playstation|dualsense|dualshock|wireless controller|ps[345]/i.test(name) ? 'ps' : 'xbox';
}

/** A button's name as the child sees it on their controller. */
export function buttonName(button, style = 'ps') {
  return (SYMBOLS[style] || PS)[button] || String(button || '').toUpperCase();
}

/** The default map from a game's description: { action: [buttons] }. */
export function defaultPadMap(spec) {
  return Object.fromEntries((spec?.actions || []).filter(a => a.pad).map(a => [a.id, [...a.pad]]));
}

/**
 * A saved map made safe: every move the game knows gets its saved buttons when they are real
 * buttons, or its default ones. Anything missing, unknown, or broken falls back to the default.
 */
export function sanitizePadMap(saved, spec) {
  const defaults = defaultPadMap(spec);
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults;
  const out = {};
  const used = new Set();
  // One button does one move: a button an earlier move already has is dropped from a later one.
  for (const [action, fallback] of Object.entries(defaults)) {
    const list = Array.isArray(saved[action]) ? [...new Set(saved[action].filter(b => PAD_BUTTONS.includes(b) && !used.has(b)))] : [];
    const free = fallback.filter(b => !used.has(b));
    out[action] = list.length ? list : free.length ? free : fallback;
    out[action].forEach(b => used.add(b));
  }
  return out;
}

/** How far a move's buttons are pressed, 0 to 1 (triggers are analog). */
export function padValue(pad, buttons = []) {
  let v = 0;
  for (const b of buttons) v = Math.max(v, Number(pad?.[b]) || 0);
  return v;
}

/** True while any of a move's buttons is down. */
export function padDown(pad, buttons = []) {
  return padValue(pad, buttons) > 0.5;
}

/** Every move's state on one controller: { jump: true, boost: false, ... }. */
export function padActions(pad, map) {
  return Object.fromEntries(Object.entries(map || {}).map(([action, buttons]) => [action, padDown(pad, buttons)]));
}

/** The first button now down on a controller that a move could take, or ''. */
export function pressedButton(pad) {
  return PAD_BUTTONS.find(b => (Number(pad?.[b]) || 0) > 0.5) || '';
}

/**
 * Give `button` to `action` as its main button. The move that had `button` gets the action's
 * old main button instead, so the two simply swap and nothing is lost. The action keeps its
 * other buttons (Boost keeps R1 when ○ moves).
 */
export function assignButton(map, action, button, spec) {
  if (!PAD_BUTTONS.includes(button)) return { ...map };
  const safe = sanitizePadMap(map, spec);
  if (!(action in safe)) return safe;
  const mine = safe[action];
  if (mine.includes(button)) return { ...safe, [action]: [button, ...mine.filter(b => b !== button)] };
  const old = mine[0];
  const out = { ...safe, [action]: [button, ...mine.slice(1)] };
  for (const [a, list] of Object.entries(safe)) {
    if (a === action || !list.includes(button)) continue;
    out[a] = list.map(b => (b === button ? old : b)).filter((b, i, all) => all.indexOf(b) === i);
  }
  return out;
}

/** A saved on-screen layout made safe: { id: { x, y (0..1 of the screen), size (0.7..1.6) } }. */
export const SIZE = Object.freeze({ min: 0.7, max: 1.6 });
export function sanitizeTouchLayout(saved, ids = []) {
  const out = {};
  if (!saved || typeof saved !== 'object') return out;
  for (const id of ids) {
    const s = saved[id];
    if (!s || typeof s !== 'object') continue;
    const x = Number(s.x), y = Number(s.y), size = s.size == null ? 1 : Number(s.size);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size)) continue;
    out[id] = {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      size: Math.min(SIZE.max, Math.max(SIZE.min, size)),
    };
  }
  return out;
}

const VERSION = 1;
export const storageKey = game => `sprouts-controls:${game}`;
const touchIds = spec => (spec?.actions || []).filter(a => a.touch).map(a => a.touch.id || a.id);

/** This device's saved map for a game, always valid: a broken save reads as the defaults. */
export function loadControls(store, spec) {
  let saved = null;
  try { saved = JSON.parse(store?.getItem?.(storageKey(spec.game)) || 'null'); } catch { saved = null; }
  if (!saved || saved.v !== VERSION) saved = {};
  return { pad: sanitizePadMap(saved.pad, spec), touch: sanitizeTouchLayout(saved.touch, touchIds(spec)) };
}

export function saveControls(store, spec, controls) {
  const clean = { v: VERSION, pad: sanitizePadMap(controls?.pad, spec), touch: sanitizeTouchLayout(controls?.touch, touchIds(spec)) };
  try { store?.setItem?.(storageKey(spec.game), JSON.stringify(clean)); } catch { /* private mode: keep it for this visit */ }
  return clean;
}

export function resetControls(store, spec) {
  try { store?.removeItem?.(storageKey(spec.game)); } catch { /* nothing saved */ }
  return loadControls(null, spec);
}

/** The controller symbol shown on each on-screen button: its move's first button. */
export function touchBadges(spec, map, style = 'ps') {
  const out = {};
  for (const a of spec?.actions || []) {
    if (!a.touch) continue;
    const b = map?.[a.id]?.[0];
    if (b) out[a.touch.id || a.id] = buttonName(b, style);
  }
  return out;
}

/** "✕" or "○ · R1": every button a move has, for the help card. */
export function chipText(map, action, style = 'ps') {
  return (map?.[action] || []).map(b => buttonName(b, style)).join(' · ');
}
