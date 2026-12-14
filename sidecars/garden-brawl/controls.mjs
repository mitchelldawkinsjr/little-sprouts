/**
 * Garden brawl's buttons: one place for the keyboard keys, the controller map (which a child can
 * change in Buttons), and the on-screen buttons. See lib/control-map.mjs for the shared rule.
 */
export const KEYS = Object.freeze({
  solo: [{
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
    jump: ['Space', 'ArrowUp', 'KeyW'], hit: ['KeyJ', 'KeyZ', 'Enter'], special: ['KeyK', 'KeyX'], dodge: ['KeyL', 'KeyC', 'ShiftLeft', 'ShiftRight'],
    guard: ['KeyI', 'KeyV'],
  }],
  two: [
    { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'], jump: ['KeyW', 'Space'], hit: ['KeyF'], special: ['KeyG'], dodge: ['KeyH'], guard: ['KeyR'] },
    {
      left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'], jump: ['ArrowUp'],
      hit: ['Period', 'Numpad1'], special: ['Slash', 'Numpad2'], dodge: ['Comma', 'Numpad3', 'ShiftRight'], guard: ['KeyM', 'Numpad0'],
    },
  ],
});

export const CONTROLS = Object.freeze({
  game: 'garden-brawl',
  title: 'Garden brawl',
  actions: [
    { id: 'jump', name: 'Jump', icon: '⬆️', pad: ['a'], touch: { id: 'jump', label: '⬆️', slot: 0, radius: 36 } },
    { id: 'hit', name: 'Bop', icon: '💥', pad: ['x'], touch: { id: 'hit', label: '💥', slot: 2, radius: 36 } },
    { id: 'special', name: 'Super move', icon: '⭐', pad: ['y'], touch: { id: 'special', label: '⭐', slot: 1, radius: 32 } },
    { id: 'dodge', name: 'Dodge', icon: '💨', pad: ['b', 'rb', 'rt'], touch: { id: 'dodge', label: '💨', slot: 3, radius: 30 } },
    // Guard sits left of the bop button, held down to keep the leaf shield up.
    { id: 'guard', name: 'Shield', icon: '🛡️', pad: ['lb', 'lt'], hold: true, touch: { id: 'guard', label: '🛡️', radius: 30, spot: 'guard' } },
  ],
});
