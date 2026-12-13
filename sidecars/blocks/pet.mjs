// Block meadow's pet hedgehog. No Three.js here, so tests can load it.
//
// A right answer on the pet question brings a hedgehog. In a real garden, hedgehogs wake up at night
// and eat the bugs, so this one does too: it trots after the child by day, and at night it curls into
// a spiky ball and rolls into any bug that comes close, bumping it back. Three bonks send a bug home.
// It can only reach bugs on the ground, so a high-flying dragon has to swoop low first.
// After its third night it goes home to sleep.

export const PET = {
  nights: 3,     // it stays for this many nights
  follow: 2.4,   // by day it trots this far behind the child
  walk: 5.5,     // trotting speed
  roll: 8.5,     // rolling speed, faster than every bug
  sense: 10,     // it goes after bugs this close to the child
  hit: 1.8,      // a bonk lands this close
  rest: 1.2,     // seconds between bonks
  knock: 4,      // a bonk pushes the bug back this far
  reachUp: 2.5   // it can reach a flying bug no higher than this over the ground
};

/** The last night (a skyAt `night` index) the pet stays for, when it arrives at this `sky`. */
export function petLastNight(sky) {
  // Arriving at dawn, tonight is already over: its first night is the next one.
  const first = sky.phase === 'dawn' ? sky.night + 1 : sky.night;
  return first + PET.nights - 1;
}

/** Nights left with the pet, counting tonight; 0 once it has gone home (at dawn after its last night). */
export function nightsLeft(last, sky) {
  const next = sky.phase === 'dawn' ? sky.night + 1 : sky.night;
  return Math.max(0, last - next + 1);
}

/**
 * The bug the pet goes after: the nearest one still coming, close to the child, low enough to reach.
 * `groundAt(x, z)` is the ground height there. Returns null when there is none.
 */
export function petPrey(player, bugs, groundAt) {
  let prey = null;
  let best = Infinity;
  for (const bug of bugs) {
    if (bug.state !== 'come' || bug.fade < 1) continue;
    const far = Math.hypot(bug.x - player.x, bug.z - player.z);
    if (far > PET.sense || bug.y - groundAt(bug.x, bug.z) > PET.reachUp) continue;
    if (far < best) { best = far; prey = bug; }
  }
  return prey;
}

/** Where the pet heads, and how fast: at its prey if it has one, else to a spot just behind the child. */
export function petGoal(pet, player, prey) {
  if (prey) return { x: prey.x, z: prey.z, speed: PET.roll };
  const dx = pet.x - player.x;
  const dz = pet.z - player.z;
  const far = Math.hypot(dx, dz);
  if (far <= PET.follow) return { x: pet.x, z: pet.z, speed: 0 };
  return { x: player.x + (dx / far) * PET.follow, z: player.z + (dz / far) * PET.follow, speed: PET.walk };
}

/** Where a bonked bug ends up: pushed straight away from the pet. */
export function knockBack(pet, bug) {
  const dx = bug.x - pet.x;
  const dz = bug.z - pet.z;
  const far = Math.hypot(dx, dz) || 1;
  return { x: bug.x + (dx / far) * PET.knock, z: bug.z + (dz / far) * PET.knock };
}

/** Spoken lines. Each one is baked in lib/speech-core.mjs. */
export const PET_LINES = {
  question: 'A pet question! Get it right, and a hedgehog comes to help you at night.',
  bye: 'Your hedgehog helped for three nights. Now it is going home to sleep. Bye bye, hedgehog!'
};
