/**
 * Boost ball rules: two cars, one big ball, a walled field with a goal at each end.
 * Kept free of three.js so the physics, scoring, and the bot can be tested in node.
 *
 * Units are metres and seconds. y is up, x runs across the field, z runs along it.
 * Team 0 (the learner) starts on the -z half and scores in the +z goal. Team 1 is the bot.
 * A car's heading is its yaw: forward is (sin yaw, 0, cos yaw). Steering right lowers the yaw,
 * because a camera behind a car that faces +z sees +x on its left.
 *
 * Boost never runs out. Jump, then press jump again with a direction to flip that way for a
 * burst of speed; a flip into the ball hits it harder. A goal sets off a blast that throws
 * both cars back. Each car is one of the Sketchpad Mega Ramp garage cars.
 */
import { GARAGE, garageVehicle } from '../sketchbook/garage.mjs';

export const FIELD = Object.freeze({
  halfW: 19,       // side walls at x = ±halfW
  halfL: 28,       // goal lines at z = ±halfL
  wallH: 12,       // the ceiling
  goalHalfW: 5.2,  // goal mouth from x = -goalHalfW to +goalHalfW
  goalH: 4.4,      // crossbar height
  goalD: 4,        // net depth behind the goal line
  corner: 5,       // the corners are cut at 45° so the ball never sticks there
  post: 0.18,      // post and crossbar thickness (radius)
});

export const BALL = Object.freeze({
  r: 1.3,
  gravity: 13,
  bounce: 0.62,     // off the floor
  wallBounce: 0.74, // off walls, the ceiling, and the net
  drag: 0.12,       // air, per second
  roll: 0.45,       // ground friction, per second
  max: 40,
});

export const CAR = Object.freeze({
  hx: 0.82, hy: 0.6, hz: 1.32, // half the hit box; its centre sits hy + lift above the ground
  lift: 0.12,
  radius: 1.3,      // for walls and the other car
  accel: 15,
  max: 17,
  reverseAccel: 12,
  reverse: 9,
  brake: 32,
  coast: 5,
  turn: 2.5,        // radians a second at full lock
  grip: 9,          // how fast sideways sliding dies away
  jump: 8.6,
  gravity: 22,
  airTurn: 1.8,
  boostAccel: 20,
  boostMax: 27,
  airBoost: 14,
  airLift: 7,       // boosting in the air also lifts a little, so a jump and boost reaches a high ball
  flyMax: 45,       // fastest a car may move at all (a goal blast throws it hard)
  hop: 4.5,         // the little hop when the flip button is pressed on the ground
  dodge: 10,        // speed a flip adds in its direction
  dodgeLift: 2.6,
  dodgeWindow: 1.6, // seconds after a jump that a second press still flips
  flipTime: 0.6,
  flipHit: 1.6,     // a flip into the ball hits it this much harder
});

/** A goal's blast: cars near the ball fly farthest, but everyone on the field gets pushed. */
export const BLAST = Object.freeze({ reach: 46, push: 30, lift: 11, tumble: 1.1 });

/**
 * A demolition: a car boosting at nearly full speed that rams the other car head on blows it up
 * (a cartoon boom). The other car is gone for a moment, then comes back on its own side.
 */
export const DEMO = Object.freeze({ speed: 0.85, approach: 12, respawn: 2.2, spawnZ: 24 });

/** A right answer in learning play: the next touch on the ball is a super kick. */
export const SUPER = Object.freeze({ power: 1.8, extra: 9 });

/** The cars to pick from: the Sketchpad Mega Ramp garage. Their speed and grip change the drive a little. */
export const VEHICLES = GARAGE;
export function vehicleStats(id) {
  const v = garageVehicle(id);
  return { id: v.id, speedK: 1 + (v.speed - 1) * 0.5, turnK: 1 + (v.grip - 1) * 0.5 };
}

export const MATCH_SECONDS = 120;
/** Overtime ends in a draw after this long, so a young player's match always finishes. */
export const OVERTIME_CAP = 90;
/** match.winner: -1 still playing, 0 the learner, 1 the bot, DRAW a tie after overtime. */
export const DRAW = 2;
export const KICKOFF_SPOTS = Object.freeze([[0, -20], [-7, -17], [7, -17]]);

export const MODES = Object.freeze([
  { name: 'Easy', speed: 0.6, boost: false, jump: false, flip: false, think: 0.5, miss: 3.6 },
  { name: 'Harder', speed: 0.86, boost: true, jump: true, flip: true, think: 0.24, miss: 1.4 },
  { name: 'Very tough', speed: 1, boost: true, jump: true, flip: true, think: 0.1, miss: 0.4 },
]);

export function difficulty(value) {
  const n = Math.round(Number(value) || 1);
  return Math.max(1, Math.min(MODES.length, n));
}

/** Seeded random numbers, so a match can be replayed in a test. */
export function rng(seed = 1) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function makeCar(team, vehicle) {
  return {
    team, ...vehicleStats(vehicle), x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, ground: true, boosting: false,
    touch: 0, stuck: 0, air: 0, dodge: false, flip: 0, flipF: 0, flipR: 0, tumble: 0, tumbleTime: 0, super: false, demo: 0,
  };
}

export function makeMatch({ mode = 1, learning = false, seed = 1, seconds = MATCH_SECONDS, cars = ['buggy', 'sports'] } = {}) {
  const match = {
    mode: difficulty(mode),
    learning,
    rand: rng(seed),
    cars: [makeCar(0, cars[0]), makeCar(1, cars[1])],
    ball: { x: 0, y: BALL.r, z: 0, vx: 0, vy: 0, vz: 0 },
    score: [0, 0],
    clock: seconds,
    overtime: 0,
    state: 'kickoff',
    winner: -1,
    lastTouch: -1,
    goals: [],
    bots: {},
    time: 0,
  };
  kickoff(match);
  return match;
}

/** Cars back on their spots, the ball in the middle. A super kick not used yet is kept. */
export function kickoff(match, spot = Math.floor(match.rand() * KICKOFF_SPOTS.length)) {
  const [x, z] = KICKOFF_SPOTS[spot % KICKOFF_SPOTS.length];
  match.cars.forEach((car, i) => {
    const s = i === 0 ? 1 : -1;
    Object.assign(car, { x: x * s, y: 0, z: z * s, vx: 0, vy: 0, vz: 0, ground: true, boosting: false, touch: 0, stuck: 0, air: 0, dodge: false, flip: 0, tumble: 0, demo: 0 });
    car.yaw = Math.atan2(-car.x, -car.z); // face the ball
  });
  Object.assign(match.ball, { x: 0, y: BALL.r, z: 0, vx: 0, vy: 0, vz: 0 });
  match.bots = {};
  match.lastTouch = -1;
  match.state = match.winner >= 0 ? 'over' : 'kickoff';
  return match;
}

/** A right answer before a kickoff: the learner's next touch on the ball is a super kick. */
export function superKick(match, who = 0) {
  match.cars[who].super = true;
}

export const forward = yaw => [Math.sin(yaw), Math.cos(yaw)];

// --- Cars -----------------------------------------------------------------------------------

/**
 * A flip (dodge) toward the stick: forward, back, or to a side. With no direction, the second
 * jump press is a double jump; the flip button with no direction flips forward.
 */
function dodge(car, throttle, steer, forceDirection, events, who) {
  car.dodge = false;
  let f = throttle, r = steer;
  const len = Math.hypot(f, r);
  if (len < 0.3) {
    if (!forceDirection) {
      car.vy = Math.max(car.vy, 0) + CAR.jump * 0.7;
      events.push({ type: 'jump', who, double: true });
      return;
    }
    f = 1; r = 0;
  } else {
    f /= len; r /= len;
  }
  const [fx, fz] = forward(car.yaw);
  // Screen-right of the car is (-fz, fx).
  const dx = fx * f - fz * r, dz = fz * f + fx * r;
  car.vx += dx * CAR.dodge;
  car.vz += dz * CAR.dodge;
  car.vy = Math.max(car.vy * 0.25, CAR.dodgeLift);
  car.flip = CAR.flipTime;
  car.flipF = f;
  car.flipR = r;
  events.push({ type: 'flip', who, x: car.x, y: car.y, z: car.z });
}

function drive(car, input, dt, events, who) {
  const throttle = clamp(Number(input?.throttle) || 0, -1, 1);
  const steer = clamp(Number(input?.steer) || 0, -1, 1);
  const tumbling = car.tumble > 0;
  // Boost never runs out.
  const wantsBoost = !!input?.boost && !tumbling;
  car.boosting = wantsBoost;
  car.flip = Math.max(0, car.flip - dt);
  car.tumble = Math.max(0, car.tumble - dt);
  const top = CAR.max * car.speedK, boostTop = CAR.boostMax * car.speedK;
  let [fx, fz] = forward(car.yaw);

  if (tumbling) {
    // Thrown by a goal blast: no driving until the car comes down.
  } else if (input?.flip) {
    if (car.ground) {
      car.vy = CAR.hop;
      car.ground = false;
      car.air = 0;
      car.dodge = true;
    }
    if (car.dodge && car.air < CAR.dodgeWindow) dodge(car, throttle, steer, true, events, who);
  } else if (input?.jump) {
    if (car.ground) {
      car.vy = CAR.jump;
      car.ground = false;
      car.air = 0;
      car.dodge = true;
      events.push({ type: 'jump', who });
    } else if (car.dodge && car.air < CAR.dodgeWindow) {
      dodge(car, throttle, steer, false, events, who);
    }
  }

  if (car.ground) {
    let v = car.vx * fx + car.vz * fz;
    let lat = car.vx * fz - car.vz * fx; // sideways speed, + is to the right
    const gas = wantsBoost ? Math.max(throttle, 1) : throttle;
    if (gas > 0) {
      if (v < 0) v = Math.min(0, v + CAR.brake * gas * dt);
      else if (v < top) v = Math.min(top, v + CAR.accel * car.speedK * gas * (1 - 0.55 * v / top) * dt);
    } else if (gas < 0) {
      if (v > 0) v = Math.max(0, v + CAR.brake * gas * dt);
      else v = Math.max(-CAR.reverse, v + CAR.reverseAccel * gas * dt);
    } else {
      v -= Math.sign(v) * Math.min(Math.abs(v), CAR.coast * dt);
    }
    // A flip can carry the car past its top speed for a moment; then it settles back.
    if (wantsBoost) v = v < boostTop ? Math.min(boostTop, v + CAR.boostAccel * dt) : Math.max(boostTop, v - 6 * dt);
    else if (v > top) v = Math.max(top, v - 8 * dt);
    // A slow car still turns a little, so a young driver never gets stuck nose-first on a wall.
    const turnScale = 0.35 + 0.65 * Math.min(1, Math.abs(v) / 5);
    const direction = v < -0.5 ? -1 : 1;
    car.yaw = wrap(car.yaw - steer * CAR.turn * car.turnK * turnScale * direction * dt);
    lat *= Math.exp(-CAR.grip * dt);
    [fx, fz] = forward(car.yaw);
    car.vx = fx * v + fz * lat;
    car.vz = fz * v - fx * lat;
    car.vy = 0;
  } else {
    if (!tumbling) car.yaw = wrap(car.yaw - steer * CAR.airTurn * dt);
    [fx, fz] = forward(car.yaw);
    if (wantsBoost) {
      if (Math.hypot(car.vx, car.vz) < boostTop) {
        car.vx += fx * CAR.airBoost * dt;
        car.vz += fz * CAR.airBoost * dt;
      }
      car.vy += CAR.airLift * dt;
    }
    const h = Math.hypot(car.vx, car.vz);
    if (h > CAR.flyMax) { car.vx *= CAR.flyMax / h; car.vz *= CAR.flyMax / h; }
    car.vy -= CAR.gravity * dt;
  }

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.z += car.vz * dt;
  if (!car.ground) car.air += dt;
  if (car.y <= 0 && !car.ground) {
    if (car.vy < -7) events.push({ type: 'land', who, hard: car.vy < -11 });
    car.y = 0;
    car.vy = 0;
    car.ground = true;
    car.air = 0;
    car.dodge = false;
  }
  car.y = Math.min(car.y, FIELD.wallH - 2 * CAR.hy);
}

/** Keep a car inside the walls. It may drive into a goal, but only through the mouth. */
function wallCar(car) {
  const { halfW, halfL, goalHalfW, goalD, corner } = FIELD;
  const r = CAR.radius;
  let hit = 0;
  const stop = (nx, nz) => {
    const into = car.vx * nx + car.vz * nz;
    if (into < 0) { car.vx -= into * nx; car.vz -= into * nz; hit = Math.max(hit, -into); }
  };
  const mouth = Math.abs(car.x) < goalHalfW - r * 0.6;
  const inGoal = Math.abs(car.z) > halfL - r;
  if (inGoal) {
    // In the net: the net's sides and back are walls too.
    if (Math.abs(car.x) > goalHalfW - r) { const s = Math.sign(car.x); car.x = s * (goalHalfW - r); stop(-s, 0); }
    const back = halfL + goalD - r;
    if (Math.abs(car.z) > back) { const s = Math.sign(car.z); car.z = s * back; stop(0, -s); }
  } else {
    if (Math.abs(car.x) > halfW - r) { const s = Math.sign(car.x); car.x = s * (halfW - r); stop(-s, 0); }
    if (!mouth && Math.abs(car.z) > halfL - r) { const s = Math.sign(car.z); car.z = s * (halfL - r); stop(0, -s); }
  }
  // Cut corners: |x| + |z| stays under halfW + halfL - corner, pushed back along the diagonal.
  const limit = (halfW + halfL - corner) - r * Math.SQRT2;
  const over = Math.abs(car.x) + Math.abs(car.z) - limit;
  if (over > 0 && !inGoal) {
    const sx = Math.sign(car.x) || 1, sz = Math.sign(car.z) || 1;
    car.x -= sx * over / 2;
    car.z -= sz * over / 2;
    stop(-sx / Math.SQRT2, -sz / Math.SQRT2);
  }
  return hit;
}

/** How hard `car` is ramming along (nx, nz) right now, if it counts as a demolition hit. */
export function ramSpeed(car, nx, nz) {
  if (!car.boosting || car.demo > 0 || car.tumble > 0) return 0;
  const speed = Math.hypot(car.vx, car.vz);
  if (speed < CAR.boostMax * car.speedK * DEMO.speed) return 0;
  const approach = car.vx * nx + car.vz * nz;
  return approach >= DEMO.approach ? approach : 0;
}

/** Blow up car `who` (rammed by car `by`): a boom where it was, then it waits to come back. */
export function demolish(match, who, by, events = []) {
  const car = match.cars[who];
  events.push({ type: 'demo', who, by, x: car.x, y: car.y + CAR.lift + CAR.hy, z: car.z });
  Object.assign(car, { demo: DEMO.respawn, vx: 0, vy: 0, vz: 0, boosting: false, flip: 0, tumble: 0, dodge: false });
  return events;
}

/** Back on its own side, facing the field, after a demolition. */
export function respawn(match, who, events = []) {
  const car = match.cars[who];
  const side = car.team === 0 ? -1 : 1;
  Object.assign(car, {
    x: 0, y: 0, z: side * DEMO.spawnZ, yaw: car.team === 0 ? 0 : Math.PI, vx: 0, vy: 0, vz: 0,
    ground: true, boosting: false, touch: 0, stuck: 0, air: 0, dodge: false, flip: 0, tumble: 0, demo: 0,
  });
  events.push({ type: 'respawn', who });
  return events;
}

function carsBump(a, b, events, match) {
  if (a.demo > 0 || b.demo > 0) return;
  const dx = b.x - a.x, dz = b.z - a.z;
  if (Math.abs(a.y - b.y) > CAR.hy * 2) return;
  const d = Math.hypot(dx, dz), min = CAR.radius * 2;
  if (d >= min || d === 0) return;
  const nx = dx / d, nz = dz / d, push = (min - d) / 2;
  // Full speed with boost straight into the other car: it blows up. If both ram, the faster one wins.
  if (match) {
    const ramA = ramSpeed(a, nx, nz), ramB = ramSpeed(b, -nx, -nz);
    if (ramA || ramB) {
      const [who, by] = ramA >= ramB ? [1, 0] : [0, 1];
      demolish(match, who, by, events);
      return;
    }
  }
  a.x -= nx * push; a.z -= nz * push;
  b.x += nx * push; b.z += nz * push;
  const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rel < 0) {
    const j = -rel * 0.9;
    a.vx -= nx * j * 0.5; a.vz -= nz * j * 0.5;
    b.vx += nx * j * 0.5; b.vz += nz * j * 0.5;
    if (-rel > 8) events.push({ type: 'bump', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, strength: Math.min(1, -rel / 25) });
  }
}

// --- Ball -----------------------------------------------------------------------------------

/** Closest point on a car's hit box to p, in world space. The box turns with the car's yaw. */
export function closestOnCar(car, p) {
  const [fx, fz] = forward(car.yaw);
  const cy = car.y + CAR.lift + CAR.hy;
  const dx = p.x - car.x, dy = p.y - cy, dz = p.z - car.z;
  // right = (fz, -fx), forward = (fx, fz)
  const lx = clamp(dx * fz - dz * fx, -CAR.hx, CAR.hx);
  const ly = clamp(dy, -CAR.hy, CAR.hy);
  const lz = clamp(dx * fx + dz * fz, -CAR.hz, CAR.hz);
  return { x: car.x + fz * lx + fx * lz, y: cy + ly, z: car.z - fx * lx + fz * lz };
}

function hitBall(match, car, who, events) {
  const ball = match.ball;
  const c = closestOnCar(car, ball);
  let nx = ball.x - c.x, ny = ball.y - c.y, nz = ball.z - c.z;
  let d = Math.hypot(nx, ny, nz);
  if (d >= BALL.r) return;
  if (d < 1e-6) {
    // The ball's centre is inside the box: push it out away from the car's middle.
    nx = ball.x - car.x; ny = 0.4; nz = ball.z - car.z;
    d = 0;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  ball.x += nx * (BALL.r - d);
  ball.y += ny * (BALL.r - d);
  ball.z += nz * (BALL.r - d);
  const rel = (ball.vx - car.vx) * nx + (ball.vy - car.vy) * ny + (ball.vz - car.vz) * nz;
  if (rel >= 0) return;
  // The car is far heavier than the ball: the ball bounces off it, then gets an arcade kick
  // along the line from the car's middle through the ball, flattened so shots stay low.
  ball.vx -= 1.55 * rel * nx;
  ball.vy -= 1.55 * rel * ny;
  ball.vz -= 1.55 * rel * nz;
  const cy = car.y + CAR.lift + CAR.hy;
  let kx = ball.x - car.x, ky = (ball.y - cy) * 0.35, kz = ball.z - car.z;
  const kl = Math.hypot(kx, ky, kz) || 1;
  // A flip into the ball, or a super kick, sends it much harder.
  const flipping = car.flip > 0;
  const zap = car.super;
  let power = -rel * 0.55;
  if (flipping) power = power * CAR.flipHit + 5;
  if (zap) power = power * SUPER.power + SUPER.extra;
  car.super = false;
  ball.vx += kx / kl * power;
  ball.vy += Math.max(0, ky / kl) * power + power * 0.16;
  ball.vz += kz / kl * power;
  capBall(ball, zap ? BALL.max * 1.25 : BALL.max);
  car.vx *= 0.94; car.vz *= 0.94;
  match.lastTouch = who;
  if (car.touch <= 0 || zap) events.push({ type: 'hit', who, strength: zap ? 1 : Math.min(1, (-rel / 30) * (flipping ? 1.6 : 1)), flip: flipping, super: zap, x: ball.x, y: ball.y, z: ball.z });
  car.touch = 0.12;
}

function capBall(ball, max = BALL.max) {
  const s = Math.hypot(ball.vx, ball.vy, ball.vz);
  if (s > max) { const k = max / s; ball.vx *= k; ball.vy *= k; ball.vz *= k; }
}

/** Bounce the ball off a round bar (a post or the crossbar), the segment from a to b. */
function bar(ball, ax, ay, az, bx, by, bz) {
  const ex = bx - ax, ey = by - ay, ez = bz - az;
  const t = clamp(((ball.x - ax) * ex + (ball.y - ay) * ey + (ball.z - az) * ez) / (ex * ex + ey * ey + ez * ez), 0, 1);
  const px = ax + ex * t, py = ay + ey * t, pz = az + ez * t;
  let nx = ball.x - px, ny = ball.y - py, nz = ball.z - pz;
  const d = Math.hypot(nx, ny, nz), min = BALL.r + FIELD.post;
  if (d >= min || d === 0) return 0;
  nx /= d; ny /= d; nz /= d;
  ball.x = px + nx * min; ball.y = py + ny * min; ball.z = pz + nz * min;
  const v = ball.vx * nx + ball.vy * ny + ball.vz * nz;
  if (v >= 0) return 0;
  const k = (1 + BALL.wallBounce) * v;
  ball.vx -= k * nx; ball.vy -= k * ny; ball.vz -= k * nz;
  return -v;
}

function moveBall(match, dt, events) {
  const ball = match.ball;
  const { halfW, halfL, wallH, goalHalfW, goalH, goalD, corner } = FIELD;
  const r = BALL.r;
  ball.vy -= BALL.gravity * dt;
  const air = Math.exp(-BALL.drag * dt);
  ball.vx *= air; ball.vz *= air;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  let loud = 0;
  const bounce = (axis, sign, limit, k = BALL.wallBounce) => {
    // Keep ball[axis] * sign at or under limit; reflect the speed going out.
    if (ball[axis] * sign > limit) {
      ball[axis] = limit * sign;
      const v = 'v' + axis;
      if (ball[v] * sign > 0) { loud = Math.max(loud, Math.abs(ball[v])); ball[v] = -ball[v] * k; }
    }
  };
  // Floor and ceiling.
  if (ball.y < r) {
    ball.y = r;
    if (ball.vy < 0) {
      if (ball.vy < -3) loud = Math.max(loud, -ball.vy * 0.6);
      ball.vy = -ball.vy * BALL.bounce;
      if (ball.vy < 1.2) ball.vy = 0;
    }
  }
  if (ball.y <= r + 0.01 && ball.vy === 0) {
    const roll = Math.exp(-BALL.roll * dt);
    ball.vx *= roll; ball.vz *= roll;
  }
  bounce('y', 1, wallH - r);

  const ends = Math.abs(ball.z) > halfL; // past a goal line: inside a net
  if (ends) {
    bounce('x', 1, goalHalfW - r);
    bounce('x', -1, goalHalfW - r);
    bounce('y', 1, goalH - r);
    bounce('z', 1, halfL + goalD - r);
    bounce('z', -1, halfL + goalD - r);
  } else {
    bounce('x', 1, halfW - r);
    bounce('x', -1, halfW - r);
    const inMouth = Math.abs(ball.x) < goalHalfW && ball.y < goalH;
    if (!inMouth) { bounce('z', 1, halfL - r); bounce('z', -1, halfL - r); }
    // Cut corners.
    const limit = (halfW + halfL - corner) - r * Math.SQRT2;
    const over = Math.abs(ball.x) + Math.abs(ball.z) - limit;
    if (over > 0) {
      const sx = Math.sign(ball.x) || 1, sz = Math.sign(ball.z) || 1;
      ball.x -= sx * over / 2; ball.z -= sz * over / 2;
      const nx = -sx / Math.SQRT2, nz = -sz / Math.SQRT2;
      const v = ball.vx * nx + ball.vz * nz;
      if (v < 0) { loud = Math.max(loud, -v); const k = (1 + BALL.wallBounce) * v; ball.vx -= k * nx; ball.vz -= k * nz; }
    }
  }
  // Posts and crossbars.
  for (const s of [1, -1]) {
    const z = s * halfL;
    loud = Math.max(loud,
      bar(ball, -goalHalfW, 0, z, -goalHalfW, goalH, z),
      bar(ball, goalHalfW, 0, z, goalHalfW, goalH, z),
      bar(ball, -goalHalfW, goalH, z, goalHalfW, goalH, z));
  }
  if (loud > 6) events.push({ type: 'bounce', strength: Math.min(1, loud / 25), x: ball.x, y: ball.y, z: ball.z });
}

/** Which goal the ball is all the way inside: 1 for +z (team 0 scores), -1 for -z (team 1 scores), else 0. */
export function goalSide(ball) {
  if (Math.abs(ball.z) <= FIELD.halfL + BALL.r) return 0;
  if (Math.abs(ball.x) > FIELD.goalHalfW || ball.y > FIELD.goalH) return 0;
  return Math.sign(ball.z);
}

// --- One step -------------------------------------------------------------------------------

/**
 * Advance the match by dt (use small steps, 1/120 s). inputs[i] drives car i:
 * { throttle -1..1, steer -1..1 (+ is right), boost, jump and flip (presses, not holds) }.
 * Returns what happened: jump, flip, land, hit, bounce, bump, goal, blast, overtime, end.
 */
export function step(match, dt, inputs = []) {
  const events = [];
  if (match.state === 'over' || match.state === 'kickoff') return events;
  match.time += dt;
  match.cars.forEach((car, i) => {
    // A blown-up car sits out for a moment, then comes back on its own side.
    if (car.demo > 0) {
      car.demo = Math.max(0, car.demo - dt);
      if (car.demo === 0) respawn(match, i, events);
      return;
    }
    car.touch -= dt;
    drive(car, inputs[i], dt, events, i);
    const wall = wallCar(car);
    if (wall > 9) events.push({ type: 'bump', x: car.x, z: car.z, strength: Math.min(1, wall / 25) });
  });
  carsBump(match.cars[0], match.cars[1], events, match);
  moveBall(match, dt, events);
  match.cars.forEach((car, i) => { if (!(car.demo > 0)) hitBall(match, car, i, events); });

  if (match.state === 'play') {
    const side = goalSide(match.ball);
    if (side) {
      const team = side > 0 ? 0 : 1;
      match.score[team]++;
      match.goals.push({ team, at: match.overtime ? -match.overtime : match.clock, by: match.lastTouch });
      match.state = 'goal';
      events.push({ type: 'goal', team, own: match.lastTouch >= 0 && match.lastTouch !== team, score: [...match.score] });
      blast(match, events);
      if (match.overtime) finish(match, team, events);
      return events;
    }
    if (match.overtime) {
      match.overtime += dt;
      if (match.overtime >= OVERTIME_CAP) finish(match, DRAW, events);
    }
    else {
      match.clock = Math.max(0, match.clock - dt);
      if (match.clock <= 0) {
        if (match.score[0] !== match.score[1]) finish(match, match.score[0] > match.score[1] ? 0 : 1, events);
        else { match.overtime = 1e-6; events.push({ type: 'overtime' }); }
      }
    }
  }
  return events;
}

/** The goal blast: every car is thrown away from the ball and tumbles, the closest ones farthest. */
export function blast(match, events = []) {
  const b = match.ball;
  for (const car of match.cars) {
    if (car.demo > 0) continue;
    let dx = car.x - b.x, dz = car.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.1) { dx = 0; dz = -Math.sign(b.z) || -1; } else { dx /= d; dz /= d; }
    const k = clamp(1 - d / BLAST.reach, 0.3, 1);
    car.vx = car.vx * 0.2 + dx * BLAST.push * k;
    car.vz = car.vz * 0.2 + dz * BLAST.push * k;
    car.vy = BLAST.lift * k;
    car.ground = false;
    car.dodge = false;
    car.flip = 0;
    car.air = 0;
    car.tumble = car.tumbleTime = BLAST.tumble * (0.6 + 0.4 * k);
  }
  events.push({ type: 'blast', x: b.x, y: b.y, z: b.z });
  return events;
}

function finish(match, winner, events) {
  match.winner = winner;
  match.state = 'over';
  events.push({ type: 'end', winner, score: [...match.score] });
}

/** After a goal, the game waits a moment, then calls this to line up the next kickoff. */
export function afterGoal(match) {
  if (match.winner >= 0) { match.state = 'over'; return match; }
  return kickoff(match);
}

/** The countdown before a kickoff ends: the cars may go. */
export function go(match) {
  if (match.state !== 'over') match.state = 'play';
}

// --- The bot ---------------------------------------------------------------------------------

/**
 * The rival car's buttons for this step. It thinks every few tenths of a second (faster on the
 * harder modes): it lines up behind the ball and pushes it at the learner's goal, or it hurries
 * home when the ball gets past it. Easy mode drives slower, misses more, and never boosts.
 */
export function botInput(match, who, dt) {
  const car = match.cars[who];
  const ball = match.ball;
  const spec = MODES[match.mode - 1];
  const bot = match.bots[who] || (match.bots[who] = { wait: 0, tx: 0, tz: 0, charge: false, back: 0, offset: 0 });
  const attack = car.team === 0 ? 1 : -1;
  const { halfL, halfW } = FIELD;
  bot.wait -= dt;
  if (bot.wait <= 0) {
    bot.wait = spec.think * (0.7 + match.rand() * 0.6);
    bot.offset = (match.rand() - 0.5) * 2 * spec.miss;
    const speed = Math.hypot(car.vx, car.vz);
    const dist = Math.hypot(ball.x - car.x, ball.z - car.z);
    const lead = clamp(dist / Math.max(8, speed + 4), 0, 1.1);
    const bx = clamp(ball.x + ball.vx * lead, -halfW + 2, halfW - 2);
    const bz = clamp(ball.z + ball.vz * lead, -halfL + 1, halfL - 1);
    const ownZ = -attack * halfL;
    if ((bz - car.z) * attack < -2.5) {
      // The ball is behind: get back between it and our goal, off to one side so we don't knock it in.
      bot.charge = false;
      bot.tx = bx + (bx > car.x ? -4 : 4);
      bot.tz = (bz + ownZ) / 2;
    } else {
      const gx = 0, gz = attack * (halfL + 2);
      let ax = bx - gx, az = bz - gz;
      const al = Math.hypot(ax, az) || 1;
      ax /= al; az /= al;
      const behindX = bx + ax * (BALL.r + 2.2), behindZ = bz + az * (BALL.r + 2.2);
      const lined = Math.hypot(behindX - car.x, behindZ - car.z) < 3.5 || ((car.z - bz) * attack < -1 && Math.abs(car.x - bx) < 2.5);
      bot.charge = lined;
      bot.tx = (lined ? bx : behindX) + bot.offset;
      bot.tz = lined ? bz : behindZ;
    }
  }
  const dx = bot.tx - car.x, dz = bot.tz - car.z;
  const dist = Math.hypot(dx, dz);
  const diff = wrap(Math.atan2(dx, dz) - car.yaw);
  const out = { throttle: 0, steer: clamp(-diff * 2.4, -1, 1), boost: false, jump: false, flip: false };
  // Slow down for a sharp turn, so the bot doesn't circle a target inside its turning circle.
  const v = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
  const sharp = Math.abs(diff);
  const want = CAR.max * spec.speed * (sharp < 0.35 ? 1 : clamp(dist / (sharp * 7), 0.22, 1));
  out.throttle = v < want ? spec.speed : v > want + 2 ? -0.7 : 0;
  if (dist < 2 && !bot.charge) out.throttle *= 0.4;
  // Stuck on a wall: back up for a moment.
  const speed = Math.hypot(car.vx, car.vz);
  bot.back -= dt;
  if (car.ground && speed < 1 && out.throttle > 0.3) car.stuck += dt; else car.stuck = 0;
  if (car.stuck > 1.2) { bot.back = 0.8; car.stuck = 0; }
  if (bot.back > 0) { out.throttle = -1; out.steer = -out.steer; return out; }
  out.boost = spec.boost && bot.charge && Math.abs(diff) < 0.3 && dist > 7;
  if (car.ground) {
    const bd = Math.hypot(ball.x - car.x, ball.z - car.z);
    const ahead = (ball.x - car.x) * Math.sin(car.yaw) + (ball.z - car.z) * Math.cos(car.yaw) > 0;
    if (spec.jump) out.jump = bd < 4.5 && ball.y > 2.4 && ball.y < 5.5 && ahead;
    // Lined up on a low ball: flip into it for a harder shot.
    if (spec.flip && !out.jump) out.flip = bot.charge && bd < 5.2 && ball.y < 2.6 && ahead && Math.abs(diff) < 0.25 && match.rand() < 0.5;
    if (out.flip) out.throttle = 1;
  }
  return out;
}
