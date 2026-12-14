/**
 * The Buttons card a game opens from its menu: a child (or a grown-up) changes which controller
 * button does each move, and moves or resizes the on-screen buttons. Saved per game on this
 * device (lib/control-map.mjs). Keyboard keys don't change here.
 *
 *   const panel = makeControlsPanel({ spec: CONTROLS, store, touch, onChange(controls) { ... } });
 *   openButton.onclick = () => panel.open();
 */
import {
  PAD_BUTTONS, SIZE, assignButton, buttonName, chipText, loadControls, padStyle, pressedButton, resetControls, saveControls, touchBadges,
} from './control-map.mjs?v=1';
import { readPad } from './pad-core.mjs';
import { isTouchDevice, realPads } from './touch-controls.mjs?v=touch4';

const STYLE_KEY = 'sprouts-pad-style';
const CSS = `
.sprouts-controls{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 12px max(12px,env(safe-area-inset-bottom));background:#0b1a1299;font:600 16px/1.3 system-ui,sans-serif;color:#17321f}
.sprouts-controls[hidden]{display:none}
.sprouts-controls .card{width:min(560px,100%);max-height:100%;overflow:auto;background:#fffdf5;border-radius:22px;padding:16px 18px;box-shadow:0 12px 40px #0008}
.sprouts-controls h2{margin:0 0 4px;font-size:22px}
.sprouts-controls h3{margin:14px 0 6px;font-size:16px;color:#3b6b45}
.sprouts-controls p{margin:4px 0;font-weight:500}
.sprouts-controls ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.sprouts-controls li{display:grid;grid-template-columns:34px 1fr auto auto;align-items:center;gap:8px;background:#eef6e6;border-radius:14px;padding:6px 8px}
.sprouts-controls li .icon{font-size:24px;text-align:center}
.sprouts-controls li kbd{font:800 15px system-ui,sans-serif;background:#17321f;color:#fff;border-radius:10px;padding:4px 8px;min-width:24px;text-align:center}
.sprouts-controls li.waiting{background:#ffe8a3}
.sprouts-controls button{font:800 15px system-ui,sans-serif;border:0;border-radius:12px;padding:9px 12px;background:#2f5d34;color:#fff;min-height:40px}
.sprouts-controls button.quiet{background:#dfe9d6;color:#17321f}
.sprouts-controls .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.sprouts-touch-edit{position:fixed;inset:0;z-index:71;background:#0b1a1266;touch-action:none;font:800 15px system-ui,sans-serif}
.sprouts-touch-edit[hidden]{display:none}
.sprouts-touch-edit .ghost{position:absolute;left:0;top:0;border-radius:50%;border:3px dashed #fff;background:#10201a99;color:#fff;display:flex;align-items:center;justify-content:center;font-size:34px;touch-action:none;cursor:grab}
.sprouts-touch-edit .ghost.picked{border-style:solid;border-color:#ffd43b;box-shadow:0 0 0 4px #ffd43b66}
.sprouts-touch-edit .ghost small{position:absolute;right:-6px;top:-8px;font:800 13px/22px system-ui;background:#10201a;border-radius:11px;padding:0 6px}
.sprouts-touch-edit .bar{position:absolute;left:50%;top:max(10px,env(safe-area-inset-top));transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:8px;background:#fffdf5;color:#17321f;border-radius:16px;padding:8px 10px;max-width:calc(100% - 20px)}
.sprouts-touch-edit .bar button{font:800 15px system-ui;border:0;border-radius:12px;padding:8px 12px;background:#2f5d34;color:#fff;min-height:40px}
.sprouts-touch-edit .bar button.quiet{background:#dfe9d6;color:#17321f}
.sprouts-touch-edit .bar span{align-self:center}
`;

/** Which symbols to show: the last controller seen on this device (PlayStation shapes by default). */
export function currentPadStyle(store) {
  const pad = realPads()[0];
  if (pad) {
    const style = padStyle(pad.id);
    try { store?.setItem?.(STYLE_KEY, style); } catch { /* not saved */ }
    return style;
  }
  try { return store?.getItem?.(STYLE_KEY) === 'xbox' ? 'xbox' : 'ps'; } catch { return 'ps'; }
}

export function makeControlsPanel({ spec, store, touch, onChange, onOpen, onClose }) {
  let controls = loadControls(store, spec);
  let style = currentPadStyle(store);
  let waiting = null; // { action, since, raf }
  if (!document.getElementById('sprouts-controls-style')) {
    const s = document.createElement('style');
    s.id = 'sprouts-controls-style';
    s.textContent = CSS;
    document.head.append(s);
  }
  const root = document.createElement('section');
  root.className = 'sprouts-controls';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', `Buttons for ${spec.title}`);
  root.setAttribute('data-touch-ignore', '');
  document.body.append(root);
  const editor = document.createElement('div');
  editor.className = 'sprouts-touch-edit';
  editor.hidden = true;
  editor.setAttribute('data-touch-ignore', '');
  document.body.append(editor);

  const changed = () => {
    controls = saveControls(store, spec, controls);
    touch?.setLayout?.(controls.touch);
    touch?.setBadges?.(touchBadges(spec, controls.pad, style));
    onChange?.(controls);
  };
  const padActions = spec.actions.filter(a => a.pad);
  const hasTouch = spec.actions.some(a => a.touch);

  function render() {
    const rows = padActions.map(a => {
      const wait = waiting?.action === a.id;
      return `<li data-action="${a.id}" class="${wait ? 'waiting' : ''}"><span class="icon" aria-hidden="true">${a.icon || ''}</span>`
        + `<b>${a.name}${a.hold ? ' <small>(hold)</small>' : ''}</b>`
        + `<kbd>${wait ? 'Press a button…' : chipText(controls.pad, a.id, style)}</kbd>`
        + `<button type="button" data-change="${a.id}" class="quiet">${wait ? 'Cancel' : 'Change'}</button></li>`;
    }).join('');
    root.innerHTML = `<div class="card"><h2>🎮 Buttons</h2><p>Pick a move, then press the button you want for it on your controller.</p>`
      + `<h3>Controller</h3><ul>${rows}</ul>`
      + (hasTouch ? '<h3>Screen buttons</h3><p>Drag the buttons where your thumbs like them, and make them bigger or smaller.</p>'
        + '<div class="row"><button type="button" data-touch-edit>✋ Move screen buttons</button></div>' : '')
      + '<div class="row"><button type="button" class="quiet" data-reset>↺ Back to normal</button><button type="button" data-close>Done</button></div></div>';
    // While waiting for a press, the card is not a menu, so the controller's press goes to the wait.
    if (waiting) root.removeAttribute('data-pad-menu'); else root.setAttribute('data-pad-menu', '');
  }

  function stopWaiting() {
    if (waiting) cancelAnimationFrame(waiting.raf);
    waiting = null;
  }
  function wait(action) {
    stopWaiting();
    waiting = { action, since: performance.now(), clear: false, raf: 0 };
    const tick = () => {
      if (!waiting) return;
      const pads = realPads().map(readPad);
      const down = pads.map(pressedButton).find(Boolean) || '';
      // First every button must be let go (the press that chose Change), then the next press counts.
      if (!waiting.clear) waiting.clear = !down;
      else if (down) {
        controls.pad = assignButton(controls.pad, action, down, spec);
        stopWaiting();
        changed();
        render();
        root.querySelector(`[data-change="${action}"]`)?.focus();
        return;
      }
      if (performance.now() - waiting.since > 10000) { stopWaiting(); render(); return; }
      waiting.raf = requestAnimationFrame(tick);
    };
    waiting.raf = requestAnimationFrame(tick);
    render();
  }

  root.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    if (b.dataset.change) {
      if (waiting?.action === b.dataset.change) { stopWaiting(); render(); } else wait(b.dataset.change);
    } else if (b.hasAttribute('data-reset')) {
      stopWaiting();
      controls = resetControls(store, spec);
      changed();
      render();
    } else if (b.hasAttribute('data-touch-edit')) {
      editTouch();
    } else if (b.hasAttribute('data-close')) {
      close();
    }
  });
  addEventListener('keydown', event => {
    if (root.hidden && editor.hidden) return;
    if (event.code === 'Escape') { event.stopPropagation(); if (!editor.hidden) finishEdit(); else if (waiting) { stopWaiting(); render(); } else close(); }
  }, true);

  // --- Moving the screen buttons -------------------------------------------------------------
  let picked = '';
  function editTouch() {
    stopWaiting();
    root.hidden = true;
    editor.hidden = false;
    touch?.setVisible?.(false);
    drawGhosts();
  }
  function drawGhosts() {
    const spots = touch?.layoutNow?.() || [];
    const sizeOf = id => controls.touch[id]?.size || 1;
    editor.innerHTML = '<div class="bar"><span>Drag a button. Tap one to pick it.</span>'
      + '<button type="button" class="quiet" data-smaller>➖ Smaller</button><button type="button" class="quiet" data-bigger>➕ Bigger</button>'
      + '<button type="button" class="quiet" data-touch-reset>↺ Normal</button><button type="button" data-done>Done</button></div>'
      + spots.map(s => `<div class="ghost${s.id === picked ? ' picked' : ''}" data-id="${s.id}" style="width:${s.radius * 2}px;height:${s.radius * 2}px;transform:translate(${s.x - s.radius}px,${s.y - s.radius}px)">`
        + `${s.label}${s.badge ? `<small>${s.badge}</small>` : ''}</div>`).join('');
    editor.dataset.sizes = spots.map(s => `${s.id}:${sizeOf(s.id)}`).join(',');
  }
  let drag = null;
  editor.addEventListener('pointerdown', event => {
    const ghost = event.target.closest('.ghost');
    if (!ghost) return;
    event.preventDefault();
    picked = ghost.dataset.id;
    const box = ghost.getBoundingClientRect();
    drag = { id: picked, pointer: event.pointerId, dx: event.clientX - (box.left + box.width / 2), dy: event.clientY - (box.top + box.height / 2) };
    try { ghost.setPointerCapture(event.pointerId); } catch { /* fine */ }
    editor.querySelectorAll('.ghost').forEach(g => g.classList.toggle('picked', g.dataset.id === picked));
  });
  editor.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointer) return;
    const x = (event.clientX - drag.dx) / innerWidth, y = (event.clientY - drag.dy) / innerHeight;
    controls.touch[drag.id] = { size: controls.touch[drag.id]?.size || 1, x, y };
    touch?.setLayout?.(controls.touch);
    drawGhosts();
  });
  const endDrag = event => { if (drag && event.pointerId === drag.pointer) { drag = null; changed(); drawGhosts(); } };
  editor.addEventListener('pointerup', endDrag);
  editor.addEventListener('pointercancel', endDrag);
  function resize(step) {
    const id = picked || touch?.layoutNow?.()[0]?.id;
    if (!id) return;
    picked = id;
    const now = touch.layoutNow().find(s => s.id === id);
    const cur = controls.touch[id] || { x: now.x / innerWidth, y: now.y / innerHeight, size: 1 };
    controls.touch[id] = { ...cur, size: Math.min(SIZE.max, Math.max(SIZE.min, (cur.size || 1) + step)) };
    changed();
    drawGhosts();
  }
  editor.addEventListener('click', event => {
    const b = event.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-bigger')) resize(0.15);
    else if (b.hasAttribute('data-smaller')) resize(-0.15);
    else if (b.hasAttribute('data-touch-reset')) { controls.touch = {}; changed(); drawGhosts(); }
    else if (b.hasAttribute('data-done')) finishEdit();
  });
  addEventListener('resize', () => { if (!editor.hidden) drawGhosts(); });
  function finishEdit() {
    drag = null;
    editor.hidden = true;
    root.hidden = false;
    render();
    root.querySelector('[data-touch-edit]')?.focus();
  }

  // ○ / B on a controller closes the card (or the screen-button editor), like a back button.
  // It must be let go first, so the press that opened the card or was just given to a move
  // does not close it.
  let backRaf = 0, backWas = true;
  function watchBack() {
    cancelAnimationFrame(backRaf);
    backWas = true;
    const tick = () => {
      if (root.hidden && editor.hidden) return;
      const down = realPads().map(readPad).some(p => (Number(p.b) || 0) > 0.5);
      if (waiting) backWas = true;
      else if (down && !backWas) {
        backWas = true;
        if (!editor.hidden) finishEdit(); else close();
        if (root.hidden && editor.hidden) return;
      } else backWas = down;
      backRaf = requestAnimationFrame(tick);
    };
    backRaf = requestAnimationFrame(tick);
  }
  function open() {
    controls = loadControls(store, spec);
    style = currentPadStyle(store);
    touch?.setBadges?.(touchBadges(spec, controls.pad, style));
    render();
    root.hidden = false;
    onOpen?.();
    root.querySelector('button')?.focus();
    watchBack();
  }
  function close() {
    stopWaiting();
    cancelAnimationFrame(backRaf);
    root.hidden = true;
    editor.hidden = true;
    onClose?.();
  }
  // The symbols follow the controller in use (shapes for PlayStation, letters for the rest).
  const restyle = () => { style = currentPadStyle(store); touch?.setBadges?.(touchBadges(spec, controls.pad, style)); onChange?.(controls); };
  addEventListener('gamepadconnected', restyle);
  touch?.setLayout?.(controls.touch);
  touch?.setBadges?.(touchBadges(spec, controls.pad, style));
  return {
    open,
    close,
    get isOpen() { return !root.hidden || !editor.hidden; },
    get controls() { return controls; },
    get style() { return style; },
    /** On a touch screen the editor for screen buttons is the main thing; with a controller, the button list. */
    get touchFirst() { return isTouchDevice(); },
    buttons: PAD_BUTTONS,
    name: b => buttonName(b, style),
  };
}

/**
 * The usual wiring for a game: the Buttons button opens the card (hiding the game's own menu while
 * it is open), the help card's chips and the screen buttons' symbols follow the map.
 *   const buttons = wireButtons({ spec: CONTROLS, store, touch, button: $('buttons'), menu: $('menu'), onChange: c => { controls = c; } });
 * Chips: <kbd data-action="jump"> shows that move's buttons (data-extra adds text after them);
 * <span data-chip="back"> does the same inside a sentence.
 */
export function wireButtons({ spec, store, touch, button, menu, onChange }) {
  // menu: the game's menu element, or a list of them (its card and its stage picker).
  const menus = (Array.isArray(menu) ? menu : [menu]).filter(Boolean);
  let shown = [];
  const paint = () => {
    const pad = panel.controls.pad;
    for (const chip of document.querySelectorAll('kbd[data-action]')) chip.textContent = chipText(pad, chip.dataset.action, panel.style) + (chip.dataset.extra || '');
    for (const chip of document.querySelectorAll('[data-chip]')) chip.textContent = chipText(pad, chip.dataset.chip, panel.style);
    touch?.setBadges?.(touchBadges(spec, pad, panel.style));
  };
  const panel = makeControlsPanel({
    spec,
    store,
    touch,
    onChange(next) { onChange?.(next); paint(); },
    onOpen() { shown = menus.filter(m => !m.hidden); for (const m of menus) m.hidden = true; },
    onClose() { for (const m of shown) m.hidden = false; shown = []; button?.focus(); },
  });
  if (button) button.onclick = () => panel.open();
  paint();
  return { panel, paint };
}
