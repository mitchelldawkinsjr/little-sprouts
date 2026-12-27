/**
 * The garden's models, built from simple shapes. Each model is one geometry with its colors baked in,
 * so everything on the path shares one material and costs one draw call.
 */
import * as THREE from 'three';
import { BED_H, HIGH_FROM, LANE, RAMP } from './logic.mjs?v=1';

const m4 = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();

/** Join parts into one geometry. A part is [geometry, color, x, y, z, { r: [x, y, z], s: number | [x, y, z], under }]. */
export function join(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color(), dark = new THREE.Color();
  for (const [geo, color, x = 0, y = 0, z = 0, { r = [0, 0, 0], s = 1, under = 0.8 } = {}] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const scale = typeof s === 'number' ? [s, s, s] : s;
    m4.compose(new THREE.Vector3(x, y, z), quat.setFromEuler(euler.set(...r)), new THREE.Vector3(...scale));
    g.applyMatrix4(m4);
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    c.set(color);
    dark.copy(c).multiplyScalar(under);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      // Sides that face down are a little darker, for a soft hand-made look.
      const k = Math.max(0, Math.min(1, 0.5 - n.getY(i) * 0.5));
      col.push(c.r + (dark.r - c.r) * k, c.g + (dark.g - c.g) * k, c.b + (dark.b - c.b) * k);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}

let ball = new THREE.SphereGeometry(1, 12, 9);
let small = new THREE.SphereGeometry(1, 7, 5);
/** Rounder shapes on a fast device, simpler ones on a small tablet. Call before making any model. */
export function setDetail(rich) {
  ball = rich ? new THREE.SphereGeometry(1, 12, 9) : new THREE.SphereGeometry(1, 8, 6);
  small = rich ? new THREE.SphereGeometry(1, 7, 5) : new THREE.SphereGeometry(1, 5, 4);
}
const box = new THREE.BoxGeometry(1, 1, 1);
const tube = (top, bottom, h, seg = 12) => new THREE.CylinderGeometry(top, bottom, h, seg);
const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg);
const ring = (r, t, arc = Math.PI * 2, seg = 18) => new THREE.TorusGeometry(r, t, 6, seg, arc);
const disc = new THREE.CircleGeometry(1, 18);
const FLAT = [-Math.PI / 2, 0, 0];
/** A soft dark patch on the ground under a thing. */
const patch = (rx, rz, z = 0) => [disc, '#a07a4c', 0, 0.03, z, { r: FLAT, s: [rx, rz, 1], under: 1 }];

function flower(x, y, z, r, color, middle = '#ffd84d', tilt = 0) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    out.push([small, color, x + Math.cos(a) * r, y + Math.sin(a) * r * Math.cos(tilt), z + Math.sin(a) * r * Math.sin(tilt), { s: [r * 0.62, r * 0.62, r * 0.3] }]);
  }
  out.push([small, middle, x, y, z + r * 0.18, { s: r * 0.55 }]);
  return out;
}
const leaf = (x, y, z, size, turn, color = '#4f9a3d') => [small, color, x, y, z, { r: [0.5, turn, 0.4], s: [size * 0.45, size * 0.12, size] }];

/* ---------- things on the path ---------- */

const LOW = [
  // A flower pot.
  () => join([
    patch(0.72, 0.5),
    [tube(0.48, 0.34, 0.5, 14), '#d9713f', 0, 0.27, 0], [tube(0.56, 0.54, 0.14, 14), '#e98a55', 0, 0.55, 0],
    [tube(0.46, 0.46, 0.04, 14), '#5d3d26', 0, 0.62, 0],
    ...[-0.22, 0.05, 0.26].flatMap((x, i) => flower(x, 0.84 - (i % 2) * 0.08, 0.16, 0.13, ['#ff7aa8', '#ffffff', '#b58cff'][i])),
    leaf(-0.3, 0.7, 0, 0.3, 0.7), leaf(0.3, 0.7, 0, 0.3, -0.7), leaf(0, 0.72, -0.2, 0.3, 0),
  ]),
  // A watering can.
  () => join([
    patch(0.8, 0.5),
    [tube(0.36, 0.42, 0.6, 14), '#3fb0c9', 0, 0.33, 0], [tube(0.37, 0.37, 0.05, 14), '#e9fbff', 0, 0.63, 0],
    [tube(0.07, 0.11, 0.62, 8), '#3fb0c9', 0.52, 0.45, 0, { r: [0, 0, -0.85] }],
    [tube(0.17, 0.09, 0.12, 10), '#ffd23f', 0.76, 0.67, 0, { r: [0, 0, -0.85] }],
    [ring(0.26, 0.05, Math.PI * 1.1), '#2b8fa8', -0.36, 0.42, 0, { r: [0, 0, Math.PI / 2] }],
    [ring(0.25, 0.045, Math.PI), '#2b8fa8', 0, 0.62, 0],
    ...flower(0, 0.36, 0.42, 0.1, '#ffffff'),
  ]),
  // Half a watermelon.
  () => join([
    patch(0.85, 0.5),
    [new THREE.SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), '#3c8f45', 0, 0.02, 0, { s: [0.78, 0.8, 0.44], under: 0.9 }],
    ...[-0.5, -0.25, 0, 0.25, 0.5].map(x => [ring(0.8 * Math.sqrt(1 - (x / 0.8) ** 2), 0.03, Math.PI, 14), '#a7dc7c', x, 0.03, 0, { r: [0, Math.PI / 2, 0], s: [0.56, 1.02, 1] }]),
    [tube(0.03, 0.04, 0.2, 6), '#7c5b33', 0, 0.86, 0, { r: [0, 0, 0.5] }],
    leaf(0.18, 0.86, 0, 0.3, 1.2),
  ]),
];

function vineArch(look) {
  const fruit = ['#ff5a4d', '#ff9ec4', '#8f6bff'][look];
  const parts = [patch(1, 0.25)];
  for (const side of [-1, 1]) {
    parts.push([tube(0.07, 0.08, 2.5, 7), '#b27a45', side * 0.88, 1.25, 0]);
    for (let i = 0; i < 5; i++) parts.push([small, i % 2 ? '#5fae45' : '#4a9638', side * (0.88 + (i % 2) * 0.05), 0.3 + i * 0.5, 0.05, { s: [0.14, 0.2, 0.12] }]);
  }
  parts.push([tube(0.06, 0.06, 1.95, 7), '#b27a45', 0, 2.42, 0, { r: [0, 0, Math.PI / 2] }]);
  parts.push([tube(0.05, 0.05, 1.8, 7), '#c98d52', 0, HIGH_FROM + 0.12, 0, { r: [0, 0, Math.PI / 2] }]);
  // A curtain of leaves, low enough that ducking is clearly the way.
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
    parts.push([small, ['#62b548', '#4f9e3c', '#76c656'][(i + row) % 3], -0.72 + i * 0.29 + (row % 2) * 0.05, 1.2 + row * 0.36, (i % 2) * 0.08 - 0.04, { s: [0.22, 0.24, 0.13] }]);
  }
  for (const [x, y] of [[-0.6, 1.25], [-0.15, 1.62], [0.35, 1.22], [0.62, 1.8], [-0.42, 2.02]]) parts.push([ball, fruit, x, y, 0.2, { s: 0.12 }]);
  return join(parts);
}

function hayStack(look) {
  const bale = (x, y, z, turn = 0) => [
    [box, '#f0c24e', x, y, z, { s: [1.02, 0.72, 0.9], r: [0, turn, 0] }],
    [box, '#d99a34', x - 0.27, y, z, { s: [0.08, 0.75, 0.93], r: [0, turn, 0] }],
    [box, '#d99a34', x + 0.27, y, z, { s: [0.08, 0.75, 0.93], r: [0, turn, 0] }],
  ];
  const parts = [patch(1.05, 0.7), ...bale(-0.42, 0.37, 0).map(p => p), ...bale(0.42, 0.37, 0.05), ...bale(0, 1.1, 0, 0.12), ...bale(0.04, 1.82, 0, -0.1)];
  if (look === 1) parts.push(...flower(-0.3, 1.2, 0.5, 0.15, '#ff8fb5'), ...flower(0.34, 0.5, 0.55, 0.13, '#ffffff'));
  else if (look === 2) parts.push([ball, '#f08a2c', 0, 2.36, 0, { s: [0.3, 0.24, 0.3] }], [tube(0.04, 0.05, 0.16, 6), '#5d7d35', 0, 2.62, 0]);
  else for (const [x, z] of [[-0.2, 0.1], [0.15, -0.1], [0.3, 0.2]]) parts.push([cone(0.05, 0.34, 4), '#ffdf7e', x, 2.3, z, { r: [z, 0, x] }]);
  return join(parts);
}

function pumpkin() {
  const parts = [];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2;
    parts.push([ball, i % 2 ? '#f5892b' : '#ee7a1f', Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3, { s: [0.34, 0.5, 0.34] }]);
  }
  parts.push([tube(0.05, 0.09, 0.28, 6), '#5d7d35', 0.03, 0.55, 0, { r: [0, 0, -0.3] }], leaf(0.2, 0.52, 0, 0.32, 1));
  return join(parts);
}

/** A long planter box to run along. The front is at z = 0 and it reaches back to z = -len. */
function planter(len, ramp) {
  const w = LANE * 0.94;
  const parts = [[box, '#7a5232', 0, 0.02, -len / 2, { s: [w + 0.2, 0.04, len + 0.2] }]];
  const n = Math.ceil(len / 3);
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const z = -step * (i + 0.5);
    for (let row = 0; row < 3; row++) {
      parts.push([box, ['#c98a4e', '#bd7d43', '#d3965a'][(i + row) % 3], 0, 0.22 + row * 0.42, z, { s: [w, 0.4, step - 0.05], under: 0.7 }]);
    }
    for (const side of [-1, 1]) {
      parts.push([box, '#94602f', side * (w / 2), 0.68, z + step / 2 - 0.08, { s: [0.12, 1.36, 0.16] }]);
      // Lettuces and little blooms along the edges, clear of the middle where the buddy runs.
      const x = side * (w / 2 - 0.13);
      parts.push([small, i % 2 ? '#8fd15c' : '#74bd4a', x, BED_H + 0.05, z, { s: [0.17, 0.16, 0.24] }], [small, '#a9e074', x, BED_H + 0.12, z - 0.02, { s: [0.1, 0.12, 0.14] }]);
      if ((i + (side > 0 ? 1 : 0)) % 2) parts.push(...flower(x, BED_H + 0.26, z + step * 0.32, 0.08, ['#ff8fb5', '#ffffff', '#ffb03b'][i % 3]));
    }
    parts.push([box, i % 2 ? '#9b6a3e' : '#a57346', 0, BED_H - 0.03, z, { s: [w - 0.1, 0.06, step], under: 1 }]);
  }
  if (ramp) {
    const slope = Math.atan2(BED_H, RAMP), long = Math.hypot(BED_H, RAMP);
    for (let i = 0; i < 6; i++) {
      const k = (i + 0.5) / 6;
      parts.push([box, i % 2 ? '#ffd76a' : '#ffc53d', 0, BED_H * k - 0.05, RAMP * (1 - k), { s: [w * 0.86, 0.1, long / 6 - 0.04], r: [slope, 0, 0] }]);
    }
    for (const side of [-1, 1]) parts.push([box, '#b9803f', side * w * 0.4, BED_H / 2 - 0.14, RAMP / 2, { s: [0.12, 0.14, long], r: [slope, 0, 0] }]);
  } else {
    // No way up from here: a cheerful warning board.
    parts.push([box, '#ff6b5e', 0, 0.98, 0.04, { s: [w * 0.8, 0.3, 0.05] }]);
    for (const x of [-0.5, 0, 0.5]) parts.push([box, '#fff6e6', x, 0.98, 0.075, { s: [0.17, 0.3, 0.02], r: [0, 0, 0.5] }]);
  }
  return join(parts);
}

const made = new Map();
const once = (key, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); };
export function modelOf(o) {
  if (o.kind === 'low') return once('low' + o.look % 3, LOW[o.look % 3]);
  if (o.kind === 'high') return once('high' + o.look % 3, () => vineArch(o.look % 3));
  if (o.kind === 'tall') return once('tall' + o.look % 3, () => hayStack(o.look % 3));
  if (o.kind === 'pumpkin') return once('pumpkin', pumpkin);
  return once(`bed${o.len}${o.ramp ? 'r' : ''}`, () => planter(o.len, o.ramp));
}

/** One of everything that can stand on the path, to make ahead of time. */
export const EVERY_MODEL = [
  ...['low', 'high', 'tall'].flatMap(kind => [0, 1, 2].map(look => ({ kind, look }))), { kind: 'pumpkin' },
  ...[12, 18, 24].flatMap(len => [true, false].map(ramp => ({ kind: 'bed', len, ramp }))),
];

/* ---------- things to catch ---------- */

export const dewdrop = () => join([
  [ball, '#38c3f2', 0, 0, 0, { s: 0.21, under: 0.85 }],
  [cone(0.178, 0.3, 8), '#38c3f2', 0, 0.225, 0],
  [small, '#ffffff', -0.08, 0.06, 0.16, { s: [0.05, 0.075, 0.04], under: 1 }],
]);
export const GIFTS = {
  bees: () => bee(1.9),
  bubble: () => join([[ring(0.42, 0.05), '#9be8ff', 0, 0, 0], [ring(0.42, 0.05), '#d6f6ff', 0, 0, 0, { r: [0, Math.PI / 2, 0] }], [ball, '#ffffff', 0, 0, 0, { s: 0.2 }]]),
  puff: () => puffBall(1),
  sun: () => join([
    [ball, '#ffc62e', 0, 0, 0, { s: 0.3 }],
    ...Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2; return [cone(0.09, 0.22, 5), '#ff9f1c', Math.cos(a) * 0.43, Math.sin(a) * 0.43, 0, { r: [0, 0, a - Math.PI / 2] }]; }),
  ]),
};
export function bee(size = 1) {
  const s = size * 0.1;
  return join([
    [ball, '#ffc92e', 0, 0, 0, { s: [s * 1.2, s * 1.1, s * 1.7] }], [tube(1, 1, 0.5, 12), '#40301f', 0, 0, -s * 0.35, { r: [Math.PI / 2, 0, 0], s: [s * 1.2, s * 0.9, s * 1.12] }],
    [ball, '#40301f', 0, s * 0.1, s * 1.6, { s: s * 0.75 }],
    [small, '#ffffff', -s * 1.2, s * 1.2, 0, { s: [s * 1.1, s * 0.12, s * 0.7], r: [0, 0, -0.5] }], [small, '#ffffff', s * 1.2, s * 1.2, 0, { s: [s * 1.1, s * 0.12, s * 0.7], r: [0, 0, 0.5] }],
  ]);
}
export function puffBall(size = 1) {
  const parts = [[tube(0.025, 0.03, 0.9, 6), '#7fb554', 0, -0.62 * size, 0], [small, '#c9b583', 0, 0, 0, { s: 0.1 * size }]];
  for (let i = 0; i < 34; i++) {
    const y = 1 - (i + 0.5) / 34 * 2, a = i * 2.4, r = Math.sqrt(1 - y * y);
    parts.push([small, i % 3 ? '#ffffff' : '#e8f4ff', Math.cos(a) * r * 0.34 * size, y * 0.34 * size, Math.sin(a) * r * 0.34 * size, { s: 0.085 * size, under: 0.92 }]);
  }
  return join(parts);
}

/* ---------- question gates ---------- */

export const GATE_COLORS = ['#ff7fae', '#ffc53d', '#8b7bff'];
/** A flower gate over one lane, with a blank board. */
export function flowerGate(which) {
  const color = GATE_COLORS[which];
  const parts = [];
  for (const side of [-1, 1]) {
    parts.push([tube(0.09, 0.1, 2, 8), '#ffffff', side * 0.9, 1, 0], [tube(0.26, 0.2, 0.32, 10), '#d9713f', side * 0.9, 0.16, 0]);
    for (let i = 0; i < 4; i++) parts.push([small, i % 2 ? color : '#5fae45', side * 0.9, 0.5 + i * 0.42, 0.08, { s: 0.15 }]);
  }
  parts.push([ring(0.9, 0.08, Math.PI, 20), '#ffffff', 0, 2, 0]);
  for (let i = 0; i <= 10; i++) {
    const a = i / 10 * Math.PI;
    if (i % 2) parts.push([small, '#5fae45', Math.cos(a) * 0.95, 2 + Math.sin(a) * 0.95, 0.02, { s: 0.2 }]);
    else parts.push(...flower(Math.cos(a) * 0.95, 2 + Math.sin(a) * 0.95, 0.12, 0.15, color));
  }
  parts.push([box, '#ffffff', 0, 1.95, 0.05, { s: [1.5, 0.82, 0.08], under: 1 }], [box, color, 0, 1.5, 0.05, { s: [1.56, 0.1, 0.12] }]);
  return join(parts);
}
/** A round flower bed that fills a lane with no answer in it. */
export function flowerBed() {
  const parts = [patch(1, 0.9), [tube(0.86, 0.94, 0.4, 18), '#cfc5b4', 0, 0.2, 0], [ball, '#5fae45', 0, 0.4, 0, { s: [0.8, 0.5, 0.8] }]];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 0.2 + (i % 3) * 0.2;
    parts.push(...flower(Math.cos(a) * r, 0.92 - r * 0.45, Math.sin(a) * r + 0.12, 0.13, ['#ff8fb5', '#ffffff', '#b58cff'][i % 3]));
  }
  return join(parts);
}

/* ---------- the goose ---------- */

export function goose() {
  return {
    body: join([
      [ball, '#ffffff', 0, 0.62, 0, { s: [0.32, 0.32, 0.46], under: 0.86 }], [cone(0.17, 0.34, 8), '#ffffff', 0, 0.74, -0.5, { r: [-1.9, 0, 0] }],
      [tube(0.1, 0.15, 0.62, 10), '#ffffff', 0, 1.02, 0.32, { r: [0.12, 0, 0], under: 0.86 }],
      [ball, '#ffffff', 0, 1.36, 0.38, { s: [0.16, 0.16, 0.19] }], [cone(0.085, 0.26, 8), '#ff9a2e', 0, 1.33, 0.62, { r: [Math.PI / 2, 0, 0] }],
      [small, '#2c2a28', -0.12, 1.41, 0.47, { s: 0.032 }], [small, '#2c2a28', 0.12, 1.41, 0.47, { s: 0.032 }],
      [ring(0.14, 0.05), '#ff6b8f', 0, 1.1, 0.33, { r: [1.45, 0, 0] }],
    ]),
    wing: join([[ball, '#eef3f7', 0, -0.16, 0, { s: [0.07, 0.24, 0.34] }]]),
    foot: join([[tube(0.03, 0.03, 0.3, 6), '#ff9a2e', 0, -0.15, 0], [small, '#ff9a2e', 0, -0.3, 0.07, { s: [0.11, 0.03, 0.15] }]]),
  };
}

/* ---------- the garden on both sides ---------- */

export const CHUNK = 44;
const seeded = seed => () => ((seed = seed * 16807 % 2147483647) / 2147483647);

function sunflower(x, z, h) {
  const parts = [[tube(0.09, 0.13, h, 7), '#5a9c3e', x, h / 2, z], leaf(x - 0.35, h * 0.45, z, 0.7, -1.3, '#66ad47'), leaf(x + 0.35, h * 0.6, z, 0.7, 1.3, '#66ad47')];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    parts.push([small, i % 2 ? '#ffc928' : '#ffb714', x + Math.cos(a) * 0.62, h + Math.sin(a) * 0.62, z + 0.05, { s: [0.27, 0.15, 0.07], r: [0, 0, a] }]);
  }
  parts.push([ball, '#7a4a22', x, h, z + 0.08, { s: [0.46, 0.46, 0.16] }]);
  return parts;
}
const bush = (x, z, s, color, dot) => [
  [ball, color, x, s * 0.55, z, { s: [s, s * 0.8, s] }], [ball, color, x + s * 0.7, s * 0.4, z + 0.2, { s: s * 0.62 }], [ball, color, x - s * 0.65, s * 0.42, z - 0.1, { s: s * 0.66 }],
  ...(dot ? [[0.2, 0.9, 0.75], [-0.55, 0.6, 0.55], [0.6, 0.5, 0.75], [-0.1, 0.45, 0.98]].map(([dx, dy, dz]) => [small, dot, x + dx * s, dy * s, z + dz * s, { s: s * 0.14 }]) : []),
];
const tree = (x, z, s, color) => [
  [tube(0.16 * s, 0.24 * s, 1.8 * s, 7), '#8c5d39', x, 0.9 * s, z],
  [ball, color, x, 2.4 * s, z, { s: [1.1 * s, 1 * s, 1.1 * s] }], [ball, color, x + 0.7 * s, 2 * s, z + 0.2, { s: 0.7 * s }], [ball, color, x - 0.7 * s, 2.1 * s, z, { s: 0.72 * s }],
];
const mushroom = (x, z, s, cap) => [
  [tube(0.16 * s, 0.22 * s, 0.7 * s, 9), '#fff3df', x, 0.35 * s, z],
  [new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), cap, x, 0.62 * s, z, { s: [0.62 * s, 0.5 * s, 0.62 * s] }],
  ...[[0.2, 0.42, 0.42], [-0.3, 0.38, 0.32], [0.02, 0.48, 0.1]].map(([dx, dy, dz]) => [small, '#ffffff', x + dx * s, (0.62 + dy) * s, z + dz * s, { s: 0.09 * s }]),
];
const bigPumpkin = (x, z, s) => [
  ...[0, 1, 2, 3, 4, 5].map(i => [ball, i % 2 ? '#f5892b' : '#e87a22', x + Math.cos(i * 1.047) * 0.3 * s, 0.42 * s, z + Math.sin(i * 1.047) * 0.3 * s, { s: [0.36 * s, 0.46 * s, 0.36 * s] }]),
  [tube(0.05 * s, 0.09 * s, 0.26 * s, 6), '#5d7d35', x, 0.95 * s, z],
];
const berry = (x, z, s) => [
  [cone(0.42 * s, 0.85 * s, 12), '#f0384f', x, 0.42 * s, z, { r: [Math.PI, 0, 0] }], [ball, '#f0384f', x, 0.8 * s, z, { s: [0.42 * s, 0.26 * s, 0.42 * s] }],
  ...[0, 1, 2, 3, 4].map(i => [small, '#5fae45', x + Math.cos(i * 1.257) * 0.2 * s, 1.04 * s, z + Math.sin(i * 1.257) * 0.2 * s, { s: [0.2 * s, 0.05 * s, 0.1 * s], r: [0, -i * 1.257, 0] }]),
];

/** One stretch of garden, CHUNK meters long, for a place (0 to 3). The path runs down the middle. */
export function gardenChunk(place, rich = true) {
  const rnd = seeded(97 + place * 613);
  const parts = [];
  // Flat stones and tufts in the lanes and between them, so the ground can be seen moving.
  const stone = ['#e9cf9f', '#efc6b0', '#e3b98a', '#8b93b5'][place], tuft = ['#6fbf4c', '#7cc06a', '#b3b04a', '#4c8f7a'][place];
  for (let i = 0; i < 33; i++) {
    const lane = (i % 3) - 1;
    parts.push([disc, stone, lane * LANE + (rnd() - 0.5) * 0.7, 0.024, -(i + rnd() * 0.7) * CHUNK / 33, { r: FLAT, s: [0.26 + rnd() * 0.22, 0.2 + rnd() * 0.12, 1], under: 1 }]);
  }
  for (let i = 0; i < 40; i++) {
    const x = [-3, -1, 1, 3][i % 4] + (rnd() - 0.5) * 0.12;
    parts.push([cone(0.08, 0.24 + rnd() * 0.12, 4), tuft, x, 0.13, -(i + rnd() * 0.6) * CHUNK / 40, { r: [0, rnd() * 3, (rnd() - 0.5) * 0.5] }]);
  }
  // A low fence.
  const paint = ['#fffaf0', '#ffe3ec', '#e7c08a', '#aeb8e6'][place];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 22; i++) {
      parts.push([box, paint, side * 3.75, 0.42, -(i + 0.5) * 2, { s: [0.09, 0.84, 0.26] }], [cone(0.18, 0.2, 4), paint, side * 3.75, 0.94, -(i + 0.5) * 2, { r: [0, Math.PI / 4, 0], s: [0.36, 1, 1] }]);
      if (i % 2 === 0) for (const y of [0.32, 0.64]) parts.push([box, paint, side * 3.79, y, -(i + 1) * 2, { s: [0.05, 0.09, 4] }]);
    }
  }
  const n = rich ? 15 : 9;
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const z = -(i + 0.2 + rnd() * 0.6) * CHUNK / n;
      const near = side * (4.7 + rnd() * 1.4), far = side * (7.4 + rnd() * 5);
      const kind = (i + (side > 0 ? 2 : 0)) % 4;
      if (place === 0) {
        if (kind === 0) parts.push(...sunflower(near + side * 0.5, z, 2.9 + rnd() * 1.4));
        else if (kind === 1) parts.push(...bush(near, z, 0.62 + rnd() * 0.3, '#8ace5b'));
        else if (kind === 2) parts.push(...bush(near, z, 0.7, '#5caa46', '#ff5a4d'));
        parts.push(...(i % 2 ? tree(far, z, 1.3 + rnd() * 0.6, '#5db052') : sunflower(far, z, 3.6 + rnd() * 1.2)));
      } else if (place === 1) {
        if (kind < 2) parts.push(...berry(near, z, 0.9 + rnd() * 0.9));
        else parts.push(...bush(near, z, 0.7 + rnd() * 0.3, '#5fa657', kind === 2 ? '#4a58d8' : '#ff4d78'));
        parts.push(...tree(far, z, 1.3 + rnd() * 0.7, i % 2 ? '#ffa3c4' : '#ff8fb5'));
      } else if (place === 2) {
        if (kind < 3) parts.push(...bigPumpkin(near, z, 0.8 + rnd() * 1.3));
        else parts.push(...sunflower(near + side * 0.4, z, 2.7 + rnd()));
        parts.push(...tree(far, z, 1.3 + rnd() * 0.7, ['#ee9a35', '#d96c35', '#e8bf3f'][i % 3]));
      } else {
        parts.push(...mushroom(near, z, 1 + rnd() * 1.5, ['#ff6f91', '#7a6cff', '#35c4b5'][i % 3]));
        parts.push(...tree(far, z, 1.4 + rnd() * 0.7, i % 2 ? '#3f6f86' : '#4a5f9b'));
        if (rich || i % 2) for (let k = 0; k < 3; k++) parts.push([small, '#fff59a', side * (4 + rnd() * 6), 0.9 + rnd() * 2.6, z + rnd() * 2, { s: 0.07, under: 1 }]);
      }
    }
  }
  return join(parts);
}

export function cloud(seed) {
  const rnd = seeded(seed * 77 + 5);
  return join(Array.from({ length: 6 }, (_, i) => [ball, '#ffffff', (i - 2.5) * 1.5, rnd() * 0.8, rnd(), { s: [1.5 + rnd(), 1 + rnd() * 0.6, 1.2], under: 0.93 }]));
}
