// Block meadow prizes. No Three.js here, so tests can load it.
//
// Every right answer still unlocks a new block colour. On top of that, the prizes take turns:
// a build kit (a ready-made thing the child puts down with one tap), then a power-up
// (a lantern for the night, a pet hedgehog, super jump, or super speed), then the next kit, and so on.

export const KITS = {
  house: { label: 'little house', icon: '🏠', line: 'You got a little house! Tap the ground to put it down.' },
  fortress: { label: 'fortress', icon: '🏰', line: 'You got a fortress! Tap the ground to put it down.' },
  stairs: { label: 'stairs', icon: '🪜', line: 'You got stairs! Tap the ground to put them down.' },
  bridge: { label: 'bridge', icon: '🌉', line: 'You got a bridge! Tap the ground to put it down.' },
  pyramid: { label: 'pyramid', icon: '🔺', line: 'You got a pyramid! Tap the ground to put it down, then climb it.' },
  garden: { label: 'flower garden', icon: '🌷', line: 'You got a flower garden! Tap the ground to put it down.' },
  rainbow: { label: 'rainbow wall', icon: '🌈', line: 'You got a rainbow wall! Tap the ground to put it down.' },
  skyscraper: { label: 'skyscraper', icon: '🏙️', line: 'You got a skyscraper! Tap the ground to build a tall tower.' },
  tree: { label: 'tree', icon: '🌳', line: 'You got a tree! Tap the ground to put it down.' }
};
// The home (a fortress, or the little house) comes from the tough question; these take turns after it.
export const KIT_ORDER = ['stairs', 'bridge', 'pyramid', 'garden', 'rainbow', 'tree', 'skyscraper'];

// The first gift box of every visit asks a tough question. Right the first time: a fortress.
// Right after a miss: the little house. Either way every visit gets a home.
export const TOUGH_LINE = 'A tough question! Get it right the first time to win a fortress.';
export function toughPrize(missed) {
  return missed ? 'house' : 'fortress';
}

// seconds: how long it lasts once on. The lantern waits for the night, then lasts all night.
export const POWERS = {
  lantern: { label: 'Lantern', icon: '🏮', line: 'You got a lantern! At night, the bugs stay away from you.' },
  jump: { label: 'Super jump', icon: '🦘', seconds: 90, jump: 1.45, line: 'Super jump! You can jump extra high for a little while.' },
  strength: { label: 'Strong sword', icon: '💪', seconds: 60, line: 'Strong sword! Your sword hits harder for one minute.' },
  speed: { label: 'Super speed', icon: '⚡', seconds: 40, speed: 1.8, line: 'Super speed! You can run extra fast for a little while.' },
  // Stays for nights, not seconds: see pet.mjs.
  hedgehog: { label: 'Pet hedgehog', icon: '🦔', line: 'You got a pet hedgehog! For three nights, it rolls into the bugs to help you.' }
};
export const POWER_ORDER = ['lantern', 'hedgehog', 'jump', 'speed', 'strength'];
// Both only help at night, so with the bugs turned off they are swapped for super jump.
export const NIGHT_ONLY = ['lantern', 'hedgehog'];
export const FIRST_HOME_CHOICES = ['fortress', 'house', 'skyscraper'];
export function allRewards() { return [...Object.keys(KITS).map(id => ({ kind: 'kit', id })), ...POWER_ORDER.map(id => ({ kind: 'power', id }))]; }

export const TOO_CLOSE = 'Too close. Step back, then try again.';

// After free build starts, each new morning brings this many gift boxes back, for more prizes.
export const DAY_BOXES = 3;
export const NEW_DAY = 'A new day! Find the gift boxes for a house or a power-up.';

/** Every prize line, for baking voice clips. */
export const PRIZE_LINES = [
  ...Object.values(KITS).map(kit => kit.line),
  TOUGH_LINE,
  ...POWER_ORDER.map(id => POWERS[id].line),
  TOO_CLOSE,
  NEW_DAY
];

/**
 * The prize for the nth right answer (1 for the first). Odd answers give a kit, even ones a power-up,
 * each list going round in order.
 */
export function prizeFor(n) {
  const k = Math.max(1, Math.floor(n)) - 1;
  const turn = Math.floor(k / 2);
  if (k % 2 === 0) return { kind: 'kit', id: KIT_ORDER[turn % KIT_ORDER.length] };
  return { kind: 'power', id: POWER_ORDER[turn % POWER_ORDER.length] };
}

/**
 * The blocks of a kit, in the kit's own frame: r to the right, f forward (away from the child),
 * y up from the spot that was tapped. type '' clears the cell, so a house is hollow inside.
 */
export function kitCells(id) {
  const cells = [];
  const add = (r, y, f, type) => cells.push({ r, y, f, type });
  if (id === 'house') {
    // Five by five, walls three high, a roof, and a shut door facing the child.
    // Inside it counts as shelter: a roof overhead and a wall (or the shut door) on every side.
    for (let r = -2; r <= 2; r++) for (let f = 0; f <= 4; f++) {
      add(r, -1, f, 'planks');
      add(r, 3, f, 'roof');
      const edge = Math.abs(r) === 2 || f === 0 || f === 4;
      for (let y = 0; y <= 2; y++) {
        if (!edge) add(r, y, f, '');
        else if (r === 0 && f === 0 && y < 2) add(r, y, f, y === 0 ? 'door' : 'door_top');
        else if (y === 1 && ((Math.abs(r) === 2 && f === 2) || (r === 0 && f === 4))) add(r, y, f, 'window');
        else add(r, y, f, 'planks');
      }
    }
  } else if (id === 'stairs') {
    // Two wide and six steps up, each one block higher, so walking climbs it.
    for (let f = 0; f < 6; f++) for (let r = 0; r <= 1; r++) for (let y = 0; y <= f; y++) add(r, y, f, 'stone');
  } else if (id === 'bridge') {
    // Three wide and ten long, level with the ground the child taps, so it reaches over water.
    for (let f = 0; f < 10; f++) for (let r = -1; r <= 1; r++) add(r, -1, f, 'planks');
  } else if (id === 'fortress') {
    // Nine by nine stone walls four high, a flat roof, battlements, four corner towers, and a door
    // facing the child. Hollow inside, so it counts as shelter from the night bugs.
    for (let r = -4; r <= 4; r++) for (let f = 0; f <= 8; f++) {
      add(r, -1, f, 'planks');
      const edge = Math.abs(r) === 4 || f === 0 || f === 8;
      const corner = Math.abs(r) >= 3 && (f <= 1 || f >= 7);
      const top = corner ? 6 : 3;
      for (let y = 0; y <= top; y++) {
        if (!edge && !corner) add(r, y, f, y === 3 ? 'stone' : '');
        else if (r === 0 && f === 0 && y < 2) add(r, y, f, y === 0 ? 'door' : 'door_top');
        else if (y === 1 && ((Math.abs(r) === 2 && (f === 0 || f === 8)) || (Math.abs(r) === 4 && f === 4))) add(r, y, f, 'window');
        else add(r, y, f, corner && y >= 4 ? 'brick' : 'stone');
      }
      // Battlements: every other block along the top of the walls.
      if (edge && !corner && (r + f) % 2 === 0) add(r, 4, f, 'brick');
      // Tower tops get a red flag block in the very corner.
      if (Math.abs(r) === 4 && (f === 0 || f === 8)) add(r, 7, f, 'red');
    }
  } else if (id === 'pyramid') {
    // Seven by seven sand steps, each layer one block in, so walking up climbs it.
    for (let y = 0; y <= 3; y++) for (let r = -3 + y; r <= 3 - y; r++) for (let f = y; f <= 6 - y; f++) add(r, y, f, y === 3 ? 'yellow' : 'sand');
  } else if (id === 'garden') {
    // A five by five flower bed in the ground with a low brick edge round it.
    for (let r = -3; r <= 3; r++) for (let f = 0; f <= 6; f++) {
      const edge = Math.abs(r) === 3 || f === 0 || f === 6;
      add(r, -1, f, edge ? 'brick' : 'flower');
      if (edge) add(r, 0, f, 'brick');
    }
  } else if (id === 'rainbow') {
    // A wall seven blocks long, one stripe of each colour from the bottom up.
    const stripes = ['purple', 'blue', 'green', 'yellow', 'orange', 'red'];
    for (let r = -3; r <= 3; r++) stripes.forEach((type, y) => add(r, y, 1, type));
  } else if (id === 'skyscraper') {
    // Compact hollow 7x7 tower, twelve floors high, with windows and a roof.
    for (let y = 0; y <= 35; y++) for (let r = -3; r <= 3; r++) for (let f = 0; f <= 6; f++) {
      const edge = Math.abs(r) === 3 || f === 0 || f === 6;
      if (y === 0 || y === 35 || (y % 4 === 0)) add(r, y, f, 'stone');
      else if (edge) add(r, y, f, y % 4 === 2 ? 'window' : 'brick');
      else add(r, y, f, '');
    }
    // An entrance on the front, with a two-block-tall door.
    add(0, 1, 0, 'door'); add(0, 2, 0, 'door_top');
  } else if (id === 'tree') {
    const f0 = 1;
    for (let y = 0; y <= 3; y++) add(0, y, f0, 'tree_bark');
    for (let r = -2; r <= 2; r++) for (let f = -2; f <= 2; f++) for (let y = 3; y <= 5; y++) {
      if (r === 0 && f === 0 && y === 3) continue;
      if (Math.abs(r) + Math.abs(f) + Math.max(0, y - 4) * 2 > 3) continue;
      add(r, y, f0 + f, 'tree_leaves');
    }
  }
  return cells;
}

/** The world axis the child faces, snapped to x or z, from the camera yaw. */
export function facingFromYaw(yaw) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return Math.abs(fx) > Math.abs(fz) ? [Math.sign(fx), 0] : [0, Math.sign(fz) || -1];
}

/** A kit cell in the world, from the tapped spot `base` [x, y, z] and the facing [fx, fz]. */
export function kitToWorld(cell, base, [fx, fz]) {
  // Right of forward, with y up: (-fz, fx).
  const rx = -fz;
  const rz = fx;
  return [base[0] + cell.r * rx + cell.f * fx, base[1] + cell.y, base[2] + cell.r * rz + cell.f * fz];
}

/** Keep only kit names this game knows, for a save read back. */
export function cleanKits(list) {
  return Array.isArray(list) ? list.filter(id => id in KITS).slice(0, 20) : [];
}

/**
 * Power-ups that are on right now, from the time left on each.
 * `left` is { jump: seconds, speed: seconds }. lantern is a flag: held (waiting for night) or lit.
 */
export function boosts(left) {
  return {
    jump: left.jump > 0 ? POWERS.jump.jump : 1,
    speed: left.speed > 0 ? POWERS.speed.speed : 1
  };
}
