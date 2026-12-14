/**
 * Sprout slam's buttons: one place for the keyboard keys, the controller map (which a child can
 * change in Buttons), and the on-screen buttons. See lib/control-map.mjs for the shared rule.
 */
export const KEYS = Object.freeze({
  solo: [{
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
    jump: ['Space', 'ArrowUp', 'KeyW'], shoot: ['KeyJ', 'KeyZ', 'Enter'], super: ['KeyK', 'KeyX'], turbo: ['KeyL', 'KeyC', 'ShiftLeft', 'ShiftRight'],
  }],
  two: [
    { left: ['KeyA'], right: ['KeyD'], jump: ['KeyW', 'Space'], shoot: ['KeyF'], super: ['KeyG'], turbo: ['KeyH'] },
    { left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['ArrowUp'], shoot: ['Period', 'Numpad1'], super: ['Slash', 'Numpad2'], turbo: ['Comma', 'Numpad3', 'ShiftRight'] },
  ],
});

export const CONTROLS = Object.freeze({
  game: 'sprout-slam',
  title: 'Sprout slam',
  actions: [
    { id: 'jump', name: 'Jump', icon: '⬆️', pad: ['a'], touch: { id: 'jump', label: '⬆️', slot: 0, radius: 36 } },
    { id: 'shoot', name: 'Shoot', icon: '🏀', pad: ['x', 'b'], hold: true, touch: { id: 'shoot', label: '🏀', slot: 2, radius: 40 } },
    { id: 'super', name: 'Super slam', icon: '⭐', pad: ['rb', 'y'], touch: { id: 'super', label: '⭐', slot: 1, radius: 30 } },
    { id: 'turbo', name: 'Turbo', icon: '💨', pad: ['lb', 'lt', 'rt'], hold: true, touch: { id: 'turbo', label: '💨', slot: 3, radius: 32 } },
  ],
});
