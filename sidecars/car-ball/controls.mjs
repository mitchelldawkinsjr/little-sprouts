/**
 * Boost ball's buttons: one place for the keyboard keys, the controller map (which a child can
 * change in Buttons), and the on-screen buttons. See lib/control-map.mjs for the shared rule.
 */
export const KEYS = Object.freeze({
  gas: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  jump: ['Space', 'KeyJ'], flip: ['KeyF', 'KeyL'], boost: ['ShiftLeft', 'ShiftRight', 'KeyK'],
});

export const CONTROLS = Object.freeze({
  game: 'car-ball',
  title: 'Boost ball',
  actions: [
    { id: 'gas', name: 'Gas', icon: '🟢', pad: ['rt'], hold: true },
    { id: 'back', name: 'Back up', icon: '↩️', pad: ['lt'], hold: true },
    { id: 'jump', name: 'Jump', icon: '⬆️', pad: ['a'], touch: { id: 'jump', label: '⬆️', slot: 0, radius: 38 } },
    { id: 'boost', name: 'Boost', icon: '🔥', pad: ['b', 'rb'], hold: true, touch: { id: 'boost', label: '🔥', slot: 1, radius: 34 } },
    { id: 'flip', name: 'Flip', icon: '🔄', pad: ['x'], touch: { id: 'flip', label: '🔄', slot: 2, radius: 34 } },
    { id: 'cam', name: 'Ball cam', icon: '⚽', pad: ['y'] },
  ],
});
