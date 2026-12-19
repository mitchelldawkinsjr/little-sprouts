/**
 * Sprout Crush: a garden match-three. Swap two pieces next to each other to line up three or more
 * of a kind: strawberries, blueberries, sunflowers, pea pods, carrots and grapes. Four in a line makes
 * a sprinkler that waters a whole row or column, an L or T makes a seed burst, and five in a line makes
 * a rainbow seed that clears every piece of the kind you swap it with. Each level has a few moves and
 * a goal (pick some of a kind, or reach a score). The learner's garden buddy cheers from the side.
 *
 * Questions (lib/sidecar-quiz.mjs): before each level, answer right to start with a rainbow seed on
 * the board. Out of moves, a question gives the watering can: 5 more moves, twice a level. Inside
 * Little Sprouts the host sends this learner's questions and grades them; in Arcade and on this page
 * on its own, the card asks a simple counting, color, or shape question made here.
 *
 * The board rules are in logic.mjs.
 */
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { buddyKind, drawBuddy } from '../../lib/buddy2d.mjs?v=gear2';
import {
  H, KINDS, PLURAL, RAINBOW, W, adjacent, applyClear, at, comboCells, createBoard, fall, findMove, goalProgress,
  levelDone, levelSpec, makeRng, planClear, readSave, recordWin, shuffle, starsFor, stepScore, swap, swapKind, xy,
} from './logic.mjs?v=1';

let localIndex = 0;
const quiz = makeQuiz({
  local() {
    const q = localQuestion(Math.random, localIndex++);
    q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
    return q;
  },
});
// Learning play: the host sent this learner's first question. Arcade and this page on its own: false.
let learning = false;
const reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FONT = 'ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif';
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const SAVE_KEY = 'sprout-crush-v1';
const RESCUES = 2, RESCUE_MOVES = 5;
const buddy = buddyKind();

/* ---------- saved levels ---------- */
function loadSave() {
  try { return readSave(localStorage.getItem(SAVE_KEY)); } catch { return readSave(null); }
}
let save = loadSave();
function storeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode: progress lasts this visit */ }
}

/* ---------- audio ---------- */
let ac = null, muted = false;
function tone(f, d, type = 'triangle', v = 0.05, f2) {
  if (muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + d);
  } catch { /* no audio here */ }
}
const NOTES = [523, 587, 659, 784, 880, 988, 1046, 1175];
const sfx = {
  pick: () => tone(700, 0.06, 'sine', 0.04),
  swap: () => tone(420, 0.1, 'triangle', 0.04, 560),
  nope: () => { tone(260, 0.1, 'square', 0.03); setTimeout(() => tone(200, 0.14, 'square', 0.03), 90); },
  pop: step => tone(NOTES[Math.min(step - 1, NOTES.length - 1)], 0.16, 'triangle', 0.06, NOTES[Math.min(step, NOTES.length - 1)] * 1.5),
  power: () => tone(300, 0.35, 'sawtooth', 0.035, 1200),
  rainbow: () => [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'sine', 0.05), i * 60)),
  made: () => tone(880, 0.22, 'sine', 0.05, 1320),
  win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => tone(f, 0.2, 'square', 0.045), i * 120)),
  out: () => tone(330, 0.4, 'triangle', 0.05, 180),
  mix: () => tone(500, 0.4, 'sine', 0.04, 250),
};
$('mute').onclick = () => { muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; };

/* ---------- game state ---------- */
// mode: start (the first card), play (waiting for a swap), busy (pieces moving), quiz, win, out.
const G = {
  level: 1, spec: levelSpec(1), board: [], rng: Math.random, moves: 0, score: 0, picked: [0, 0, 0, 0, 0, 0],
  rescues: 0, mode: 'start', cursor: at(3, 4), grabbed: null, sel: null, kb: false, idle: 0, hint: null, run: 0,
};
let T = 0, paused = false, last = 0;
const disp = new Map();   // piece id -> { x, y, v } where it is drawn, in cells
const dying = [];         // cleared pieces shrinking away
const parts = [], beams = [], rings = [], floats = [], confetti = [];
let say = null;           // the buddy's speech bubble { text, until }
let hopAt = -9;
let banner = null;        // { text, small, until }

/* ---------- timing ---------- */
// Waits run on game time, so a pause holds them. A new level bumps G.run and old waits never wake.
const timers = [];
function wait(ms) { return new Promise(r => timers.push({ at: T + (ms / 1000) * (reduced ? 0.5 : 1), r })); }
const settlers = [];
function settled() { return new Promise(r => settlers.push(r)); }
function runTimers() {
  for (let i = 0; i < timers.length;) {
    if (timers[i].at <= T) timers.splice(i, 1)[0].r();
    else i++;
  }
}

/* ---------- layout ---------- */
const L = { w: 0, h: 0, cs: 40, bx: 0, by: 0, panel: { x: 0, y: 0, w: 0, h: 0 }, wide: false };
let dpr = 1;
function resize() {
  const box = $('stage');
  const w = Math.max(280, box.clientWidth);
  // The room left on screen below the board's top, less the button bar under it.
  const room = Math.max(360, (window.innerHeight || 700) - Math.max(0, box.getBoundingClientRect().top) - 56);
  L.wide = w > room * 1.15;
  if (L.wide) {
    const pw = Math.max(170, Math.min(280, w * 0.3));
    L.cs = Math.floor(Math.min(w - pw - 28, room - 16) / W);
    const total = pw + 12 + L.cs * W;
    const ox = Math.max(8, (w - total) / 2);
    L.w = w;
    L.h = L.cs * H + 16;
    L.panel = { x: ox, y: 8, w: pw, h: L.cs * H };
    L.bx = ox + pw + 12;
    L.by = 8;
  } else {
    const ph = Math.max(118, Math.min(160, room * 0.22));
    L.cs = Math.floor(Math.min(w - 16, room - ph - 16) / W);
    L.w = w;
    L.h = ph + L.cs * H + 16;
    L.panel = { x: 8, y: 6, w: w - 16, h: ph - 10 };
    L.bx = Math.round((w - L.cs * W) / 2);
    L.by = ph + 4;
  }
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(L.w * dpr);
  cv.height = Math.round(L.h * dpr);
  cv.style.height = L.h + 'px';
}
addEventListener('resize', resize);
if (typeof ResizeObserver === 'function') new ResizeObserver(() => resize()).observe($('stage'));

/* ---------- drawing the garden pieces ---------- */
// Each kind has its own shape as well as its own color, so they are easy to tell apart.
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function leafy(cx, cy, r, n = 5, color = '#3f9a3a') {
  ctx.fillStyle = color;
  for (let j = 0; j < n; j++) {
    const a = -Math.PI / 2 + (j - (n - 1) / 2) * 0.55;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5, r * 0.55, r * 0.22, a, 0, 7);
    ctx.fill();
  }
}
function drawKind(k, cx, cy, r) {
  ctx.lineWidth = Math.max(1.2, r * 0.07);
  if (k === 0) { // strawberry
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.2, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#ff7a6e'); g.addColorStop(1, '#d42a2a');
    ctx.fillStyle = g; ctx.strokeStyle = '#8f1717';
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 0.92);
    ctx.bezierCurveTo(cx - r * 1.05, cy + r * 0.25, cx - r * 0.95, cy - r * 0.72, cx, cy - r * 0.5);
    ctx.bezierCurveTo(cx + r * 0.95, cy - r * 0.72, cx + r * 1.05, cy + r * 0.25, cx, cy + r * 0.92);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe27a';
    for (const [dx, dy] of [[-0.4, -0.15], [0, -0.2], [0.4, -0.15], [-0.25, 0.2], [0.25, 0.2], [0, 0.5]]) {
      ctx.beginPath(); ctx.ellipse(cx + dx * r, cy + dy * r, r * 0.06, r * 0.1, 0, 0, 7); ctx.fill();
    }
    leafy(cx, cy - r * 0.55, r * 0.7, 5, '#3f9a3a');
  } else if (k === 1) { // blueberry
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#8fb0ff'); g.addColorStop(1, '#2f4fb8');
    ctx.fillStyle = g; ctx.strokeStyle = '#1d2f73';
    ctx.beginPath(); ctx.arc(cx, cy + r * 0.05, r * 0.82, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1d2f73';
    ctx.beginPath();
    for (let j = 0; j < 10; j++) {
      const a = -Math.PI / 2 + j * Math.PI / 5, rad = j % 2 ? r * 0.1 : r * 0.24;
      ctx.lineTo(cx + Math.cos(a) * rad, cy - r * 0.38 + Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff88';
    ctx.beginPath(); ctx.ellipse(cx - r * 0.38, cy + r * 0.05, r * 0.12, r * 0.22, 0.5, 0, 7); ctx.fill();
  } else if (k === 2) { // sunflower
    ctx.fillStyle = '#ffcf1f'; ctx.strokeStyle = '#c98a00';
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6;
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58, r * 0.36, r * 0.16, a, 0, 7);
      ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#6b3d14'; ctx.strokeStyle = '#3d2208';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a86a2a';
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4, d = r * 0.22 * Math.sqrt((j + 1) / 7);
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 0.055, 0, 7); ctx.fill();
    }
  } else if (k === 3) { // pea pod
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.55);
    const g = ctx.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
    g.addColorStop(0, '#9be26a'); g.addColorStop(1, '#3c9a2c');
    ctx.fillStyle = g; ctx.strokeStyle = '#25661b';
    ctx.beginPath();
    ctx.moveTo(-r * 0.95, 0);
    ctx.quadraticCurveTo(-r * 0.5, -r * 0.62, r * 0.2, -r * 0.5);
    ctx.quadraticCurveTo(r * 0.95, -r * 0.4, r * 0.95, 0);
    ctx.quadraticCurveTo(r * 0.6, r * 0.55, -r * 0.1, r * 0.5);
    ctx.quadraticCurveTo(-r * 0.7, r * 0.45, -r * 0.95, 0);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c9f59a';
    for (const px of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.arc(px * r, -r * 0.02, r * 0.2, 0, 7); ctx.fill(); }
    ctx.restore();
  } else if (k === 4) { // carrot
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(0.5);
    leafy(0, -r * 0.62, r * 0.75, 3, '#2f8f2f');
    const g = ctx.createLinearGradient(-r * 0.4, 0, r * 0.4, 0);
    g.addColorStop(0, '#ffa64a'); g.addColorStop(1, '#e66a12');
    ctx.fillStyle = g; ctx.strokeStyle = '#a54406';
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, -r * 0.5);
    ctx.quadraticCurveTo(0, -r * 0.72, r * 0.42, -r * 0.5);
    ctx.quadraticCurveTo(r * 0.3, r * 0.3, 0, r * 0.98);
    ctx.quadraticCurveTo(-r * 0.3, r * 0.3, -r * 0.42, -r * 0.5);
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#c4560c';
    for (const yy of [-0.15, 0.15, 0.45]) {
      ctx.beginPath(); ctx.moveTo(-r * 0.22, yy * r); ctx.lineTo(-r * 0.05, yy * r + r * 0.04); ctx.stroke();
    }
    ctx.restore();
  } else if (k === 5) { // grapes
    ctx.strokeStyle = '#4b1f6b';
    const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r * 1.1);
    g.addColorStop(0, '#d3a4f5'); g.addColorStop(1, '#7a35b0');
    ctx.fillStyle = g;
    const gr = r * 0.27;
    for (const [dx, dy] of [[-0.5, -0.3], [0, -0.3], [0.5, -0.3], [-0.25, 0.12], [0.25, 0.12], [0, 0.54]]) {
      ctx.beginPath(); ctx.arc(cx + dx * r, cy + dy * r, gr, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.strokeStyle = '#6b4a22'; ctx.lineWidth = Math.max(1.5, r * 0.09);
    ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.55); ctx.lineTo(cx + r * 0.1, cy - r * 0.85); ctx.stroke();
    ctx.fillStyle = '#3f9a3a';
    ctx.beginPath(); ctx.ellipse(cx + r * 0.32, cy - r * 0.75, r * 0.28, r * 0.13, -0.4, 0, 7); ctx.fill();
  }
}
const RAINBOW_COLORS = ['#ff5a5a', '#ff9f3a', '#ffd93a', '#5fd35a', '#4aa8ff', '#a66bff'];
function drawPiece(p, cx, cy, r) {
  if (p.s === 'rainbow') {
    for (let j = 0; j < RAINBOW_COLORS.length; j++) {
      ctx.fillStyle = RAINBOW_COLORS[(j + Math.floor(T * 6)) % 6];
      ctx.beginPath(); ctx.arc(cx, cy + r * 0.05, r * (0.86 - j * 0.12), 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#fff8dc';
    ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.08, r * 0.2, r * 0.27, 0, 0, 7); ctx.fill();
    leafy(cx, cy - r * 0.15, r * 0.45, 2, '#3f9a3a');
    sparkle(cx + r * 0.55, cy - r * 0.55, r * 0.22 * (0.7 + 0.3 * Math.sin(T * 8)));
    return;
  }
  if (p.s === 'bomb') {
    const pulse = 0.85 + 0.15 * Math.sin(T * 6);
    ctx.fillStyle = '#fff1a8';
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.02 * pulse, 0, 7); ctx.fill();
    ctx.strokeStyle = '#e0a400'; ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.setLineDash([r * 0.2, r * 0.14]);
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.98 * pulse, T * 2, T * 2 + 7); ctx.stroke();
    ctx.setLineDash([]);
  }
  drawKind(p.k, cx, cy, p.s === 'bomb' ? r * 0.78 : r);
  if (p.s === 'row' || p.s === 'col') {
    ctx.save();
    ctx.translate(cx, cy);
    if (p.s === 'col') ctx.rotate(Math.PI / 2);
    ctx.strokeStyle = '#ffffffd9'; ctx.lineWidth = Math.max(2, r * 0.13); ctx.lineCap = 'round';
    for (const yy of [-0.28, 0.28]) { ctx.beginPath(); ctx.moveTo(-r * 0.7, yy * r); ctx.lineTo(r * 0.7, yy * r); ctx.stroke(); }
    ctx.fillStyle = '#4ab3ff';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * r * 1.02, 0); ctx.lineTo(s * r * 0.72, -r * 0.22); ctx.lineTo(s * r * 0.72, r * 0.22);
      ctx.closePath(); ctx.fill();
      // a little water drop at each end
      const dx = s * r * (0.55 + 0.1 * Math.sin(T * 7));
      ctx.beginPath(); ctx.arc(dx, -r * 0.62, r * 0.09, 0, 7); ctx.arc(dx, r * 0.62, r * 0.09, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
}
function sparkle(x, y, s) {
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  for (let j = 0; j < 8; j++) {
    const a = j * Math.PI / 4, d = j % 2 ? s * 0.3 : s;
    ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  ctx.closePath(); ctx.fill();
}

/* ---------- drawing the board and panel ---------- */
const cellX = x => L.bx + (x + 0.5) * L.cs;
const cellY = y => L.by + (y + 0.5) * L.cs;
function drawBoard() {
  const { bx, by, cs } = L;
  ctx.fillStyle = '#7a4e2c';
  rr(bx - 7, by - 7, cs * W + 14, cs * H + 14, 16); ctx.fill();
  ctx.save();
  rr(bx, by, cs * W, cs * H, 11); ctx.clip();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#a7d67a' : '#93c86a';
    ctx.fillRect(bx + x * cs, by + y * cs, cs, cs);
  }
  // Hint: the two pieces of a good swap wiggle after a while.
  const hint = G.mode === 'play' && G.hint && G.idle > 6 ? G.hint : null;
  const r = cs * 0.4;
  for (let i = 0; i < W * H; i++) {
    const p = G.board[i];
    if (!p) continue;
    const d = disp.get(p.id);
    if (!d) continue;
    let ox = 0, oy = 0;
    if (hint && (i === hint.a || i === hint.b)) {
      const [ax, ay] = xy(hint.a), [hx, hy] = xy(hint.b);
      const s = Math.sin(T * 14) * cs * 0.06 * (i === hint.a ? 1 : -1);
      ox = (hx - ax) * s; oy = (hy - ay) * s;
    }
    const lift = G.grabbed === i || G.sel === i ? 1.12 : 1;
    drawPiece(p, bx + (d.x + 0.5) * cs + ox, by + (d.y + 0.5) * cs + oy, r * lift);
  }
  for (const dd of dying) {
    const t = (T - dd.t0) / 0.22;
    if (t >= 1) continue;
    ctx.globalAlpha = 1 - t;
    drawPiece(dd.p, bx + (dd.x + 0.5) * cs, by + (dd.y + 0.5) * cs, r * (1 + t * 0.4));
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // Selection rings: the tapped piece, and the keyboard or controller cursor.
  const ring = (i, color, wdt) => {
    const [x, y] = xy(i);
    ctx.strokeStyle = color; ctx.lineWidth = wdt;
    rr(bx + x * cs + 3, by + y * cs + 3, cs - 6, cs - 6, cs * 0.22); ctx.stroke();
  };
  if (G.mode === 'play' || G.mode === 'busy') {
    if (G.sel != null) ring(G.sel, '#ffd21f', 4);
    if (G.kb) ring(G.cursor, G.grabbed != null ? '#ffd21f' : '#ffffff', G.grabbed != null ? 5 : 3.5);
  }
  drawFx();
}
function drawFx() {
  const { cs } = L;
  for (const b of beams) {
    const t = (T - b.t0) / 0.4;
    if (t >= 1) continue;
    ctx.globalAlpha = 1 - t;
    const [x, y] = xy(b.i);
    const g = b.dir === 'row'
      ? ctx.createLinearGradient(0, cellY(y) - cs * 0.4, 0, cellY(y) + cs * 0.4)
      : ctx.createLinearGradient(cellX(x) - cs * 0.4, 0, cellX(x) + cs * 0.4, 0);
    g.addColorStop(0, '#4ab3ff00'); g.addColorStop(0.5, '#d9f1ff'); g.addColorStop(1, '#4ab3ff00');
    ctx.fillStyle = g;
    if (b.dir === 'row') ctx.fillRect(L.bx, cellY(y) - cs * 0.4, cs * W, cs * 0.8);
    else ctx.fillRect(cellX(x) - cs * 0.4, L.by, cs * 0.8, cs * H);
    ctx.globalAlpha = 1;
  }
  for (const g of rings) {
    const t = (T - g.t0) / 0.45;
    if (t >= 1) continue;
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = g.color || '#ffe066';
    ctx.lineWidth = cs * 0.2 * (1 - t) + 2;
    ctx.beginPath(); ctx.arc(g.x, g.y, cs * (0.3 + g.size * t), 0, 7); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const p of parts) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const f of floats) {
    const t = (T - f.t0) / 0.9;
    if (t >= 1) continue;
    ctx.globalAlpha = 1 - t * t;
    ctx.font = `800 ${Math.round(cs * 0.42)}px ${FONT}`;
    ctx.lineWidth = 4; ctx.strokeStyle = '#2d2416';
    // Points float up, but not past the top of the board.
    const fy = Math.max(L.by + cs * 0.5, f.y - t * cs * 0.8);
    ctx.strokeText(f.text, f.x, fy);
    ctx.fillStyle = f.color || '#fff';
    ctx.fillText(f.text, f.x, fy);
  }
  ctx.globalAlpha = 1;
  for (const c of confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.a);
    ctx.fillStyle = c.color; ctx.fillRect(-c.s, -c.s * 0.5, c.s * 2, c.s);
    ctx.restore();
  }
  if (banner && T < banner.until) {
    const k = Math.min(1, (T - banner.t0) * 6);
    ctx.globalAlpha = Math.min(1, (banner.until - T) * 4);
    ctx.font = `800 ${Math.round(L.cs * 0.75 * (0.6 + 0.4 * k))}px ${FONT}`;
    ctx.lineWidth = 7; ctx.strokeStyle = '#2d2416'; ctx.fillStyle = '#ffd21f';
    const mx = L.bx + L.cs * W / 2, my = L.by + L.cs * H / 2;
    ctx.strokeText(banner.text, mx, my); ctx.fillText(banner.text, mx, my);
    if (banner.small) {
      ctx.font = `700 ${Math.round(L.cs * 0.34)}px ${FONT}`;
      ctx.lineWidth = 5; ctx.fillStyle = '#fff';
      ctx.strokeText(banner.small, mx, my + L.cs * 0.6); ctx.fillText(banner.small, mx, my + L.cs * 0.6);
    }
    ctx.globalAlpha = 1;
  }
}
function goalChip(g, x, y, s) {
  // s is the chip height. A kind goal shows the piece and how many are still to pick; a score goal a bar.
  if (g.score != null) {
    sparkle(x + s * 0.4, y + s * 0.5, s * 0.36);
    ctx.fillStyle = '#ffd21f';
    ctx.beginPath(); ctx.arc(x + s * 0.4, y + s * 0.5, s * 0.16, 0, 7); ctx.fill();
  } else {
    drawKind(g.k, x + s * 0.4, y + s * 0.52, s * 0.38);
  }
  ctx.textAlign = 'left';
  ctx.font = `800 ${Math.round(s * 0.42)}px ${FONT}`;
  ctx.fillStyle = '#2d2416';
  const left = g.score != null ? `${g.have.toLocaleString()} / ${g.need.toLocaleString()}` : `${g.need - g.have}`;
  ctx.fillText(g.done ? '✓' : left, x + s * 0.88, y + s * 0.66);
}
function drawPanel() {
  const P = L.panel;
  ctx.fillStyle = '#f5e6c4';
  rr(P.x, P.y, P.w, P.h, 16); ctx.fill();
  ctx.strokeStyle = '#d6bf8e'; ctx.lineWidth = 3; ctx.stroke();
  const goals = goalProgress(G.spec, G.picked, G.score);
  const showMoves = G.mode !== 'start';
  if (!L.wide) {
    const bh = P.h * 0.86;
    drawBuddyAt(P.x + P.h * 0.42, P.y + P.h - 6, bh);
    const mr = P.h * 0.36, mx = P.x + P.w - mr - 10, my = P.y + P.h / 2;
    if (showMoves) movesBadge(mx, my, mr);
    const gx = P.x + P.h * 0.85, gw = mx - mr - 10 - gx;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#2e7a39';
    ctx.font = `800 ${Math.round(Math.min(22, P.h * 0.18))}px ${FONT}`;
    ctx.fillText(`Level ${G.level}`, gx, P.y + P.h * 0.26);
    ctx.fillStyle = '#6b5530';
    ctx.font = `700 ${Math.round(Math.min(15, P.h * 0.13))}px ${FONT}`;
    ctx.fillText(`Score ${G.score.toLocaleString()}`, gx, P.y + P.h * 0.44);
    const s = Math.min(P.h * 0.38, 40);
    const each = goals.length ? Math.min(gw / goals.length, s * 3.2) : 0;
    goals.forEach((g, j) => goalChip(g, gx + j * each, P.y + P.h * 0.5, s));
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#2e7a39';
    ctx.font = `800 ${Math.round(P.w * 0.11)}px ${FONT}`;
    ctx.fillText(`Level ${G.level}`, P.x + P.w / 2, P.y + P.w * 0.15);
    const mr = P.w * 0.17;
    if (showMoves) movesBadge(P.x + P.w / 2, P.y + P.w * 0.38, mr);
    ctx.fillStyle = '#6b5530';
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(P.w * 0.07)}px ${FONT}`;
    ctx.fillText(`Score ${G.score.toLocaleString()}`, P.x + P.w / 2, P.y + P.w * 0.62);
    const s = Math.min(P.w * 0.2, 44);
    goals.forEach((g, j) => goalChip(g, P.x + P.w * 0.2, P.y + P.w * 0.68 + j * s * 1.05, s));
    const top = P.y + P.w * 0.68 + goals.length * s * 1.05 + 20;
    const bh = Math.min(P.y + P.h - 8 - top, P.w * 0.7);
    if (bh > 50) drawBuddyAt(P.x + P.w / 2, P.y + P.h - 8, bh);
  }
}
function movesBadge(x, y, r) {
  ctx.fillStyle = G.moves <= 3 && G.mode === 'play' ? '#e8574a' : '#2e7a39';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = `800 ${Math.round(r * 0.85)}px ${FONT}`;
  ctx.fillText(String(G.moves), x, y + r * 0.22);
  ctx.font = `700 ${Math.round(r * 0.3)}px ${FONT}`;
  ctx.fillText('moves', x, y + r * 0.62);
}
function drawBuddyAt(x, feet, h) {
  const t = T - hopAt;
  const hop = t < 0.5 ? Math.sin((t / 0.5) * Math.PI) * h * 0.18 : 0;
  const bob = reduced ? 0 : Math.sin(T * 2.2) * h * 0.01;
  drawBuddy(ctx, buddy, x, feet - hop + bob, h * 0.92, { step: t < 0.5 ? t * 14 : 0, squash: t < 0.08 ? 0.3 : 0 });
  if (say && T < say.until) {
    ctx.font = `800 ${Math.round(Math.max(13, h * 0.17))}px ${FONT}`;
    // The bubble stays inside the panel, so the board never covers it.
    const P = L.panel, th = Math.max(22, h * 0.26), tw = Math.min(ctx.measureText(say.text).width + 16, P.w - 12);
    const bx = Math.max(P.x + 6, Math.min(x + h * 0.22, P.x + P.w - tw - 6));
    const by = Math.max(P.y + 4, feet - h - th * 0.4);
    ctx.fillStyle = '#fff';
    rr(bx, by, tw, th, th / 2); ctx.fill();
    ctx.strokeStyle = '#2e7a39'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#2e7a39'; ctx.textAlign = 'left';
    ctx.fillText(say.text, bx + 8, by + th * 0.7);
  }
}
function cheer(text, hop = true) {
  say = { text, until: T + 1.4 };
  if (hop) hopAt = T;
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, L.w, L.h);
  drawPanel();
  drawBoard();
}

/* ---------- moving pieces ---------- */
function syncDisp(dropAll = false) {
  const seen = new Set();
  G.board.forEach((p, i) => {
    if (!p) return;
    seen.add(p.id);
    if (!disp.has(p.id)) {
      const [x, y] = xy(i);
      disp.set(p.id, { x, y: dropAll ? y - H - 1 - (W - x) * 0.15 : y, v: 0 });
    }
  });
  for (const id of disp.keys()) if (!seen.has(id)) disp.delete(id);
}
function stepPieces(dt) {
  let moving = false;
  const max = reduced ? 30 : 16;
  G.board.forEach((p, i) => {
    if (!p) return;
    const d = disp.get(p.id);
    if (!d) return;
    const [x, y] = xy(i);
    const dx = x - d.x, dy = y - d.y, dist = Math.hypot(dx, dy);
    if (dist < 0.001) { d.v = 0; d.x = x; d.y = y; return; }
    moving = true;
    d.v = Math.min(max, d.v + 55 * dt);
    const step = d.v * dt;
    if (step >= dist) { d.x = x; d.y = y; d.v = 0; } else { d.x += (dx / dist) * step; d.y += (dy / dist) * step; }
  });
  if (!moving && settlers.length) settlers.splice(0).forEach(r => r());
}
function stepFx(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 600 * dt;
    if (p.life <= 0) parts.splice(i, 1);
  }
  for (let i = confetti.length - 1; i >= 0; i--) {
    const c = confetti[i];
    c.x += c.vx * dt; c.y += c.vy * dt; c.vy += 120 * dt; c.a += c.va * dt;
    if (c.y > L.h + 20) confetti.splice(i, 1);
  }
  const keep = (list, life) => { for (let i = list.length - 1; i >= 0; i--) if (T - list[i].t0 > life) list.splice(i, 1); };
  keep(beams, 0.4); keep(rings, 0.45); keep(floats, 0.9); keep(dying, 0.22);
}
const KIND_COLOR = ['#e8413c', '#4a6fd8', '#ffcf1f', '#5cc23e', '#ff8a2a', '#9b4fd1'];
function burst(i, k) {
  if (reduced) return;
  const [x, y] = xy(i), cx = cellX(x), cy = cellY(y);
  for (let j = 0; j < 6; j++) {
    const a = Math.random() * 7, s = 80 + Math.random() * 140;
    parts.push({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life: 0.55, max: 0.55, size: 2 + Math.random() * 3, color: k >= 0 ? KIND_COLOR[k] : RAINBOW_COLORS[j] });
  }
}
function throwConfetti() {
  if (reduced) return;
  for (let j = 0; j < 90; j++) {
    confetti.push({ x: Math.random() * L.w, y: -10 - Math.random() * 120, vx: (Math.random() - 0.5) * 80, vy: 60 + Math.random() * 120, a: Math.random() * 6, va: (Math.random() - 0.5) * 10, s: 3 + Math.random() * 4, color: RAINBOW_COLORS[j % 6] });
  }
}
function showBanner(text, small, secs = 1.2) { banner = { text, small, t0: T, until: T + secs }; }

/* ---------- a turn ---------- */
const WORDS = ['', '', 'Nice!', 'Blooming!', 'Super sprout!', 'Garden party!'];
async function blast(cells, fired, make, step, run) {
  for (const f of fired) {
    const [x, y] = xy(f.i);
    if (f.s === 'row' || f.s === 'col') beams.push({ i: f.i, dir: f.s, t0: T });
    else if (f.s === 'cross' || f.s === 'cross3') { beams.push({ i: f.i, dir: 'row', t0: T }, { i: f.i, dir: 'col', t0: T }); }
    else rings.push({ x: cellX(x), y: cellY(y), t0: T, size: f.s === 'bomb2' ? 3 : f.s === 'rainbow' ? 4 : 1.8, color: f.s === 'rainbow' ? '#ffffff' : '#ffe066' });
  }
  if (fired.some(f => f.s === 'rainbow')) sfx.rainbow();
  else if (fired.length) sfx.power();
  sfx.pop(step);
  let sx = 0, sy = 0;
  for (const i of cells) {
    const p = G.board[i];
    if (!p) continue;
    const d = disp.get(p.id) || { x: xy(i)[0], y: xy(i)[1] };
    dying.push({ p: { k: p.k, s: p.s }, x: d.x, y: d.y, t0: T });
    burst(i, p.k);
    sx += cellX(xy(i)[0]); sy += cellY(xy(i)[1]);
  }
  const got = applyClear(G.board, cells, make);
  got.forEach((n, k) => { G.picked[k] += n; });
  const points = stepScore(cells.size, step, make.length);
  G.score += points;
  if (cells.size) floats.push({ text: '+' + points, x: sx / cells.size, y: sy / cells.size, t0: T, color: step > 1 ? '#ffd21f' : '#fff' });
  syncDisp();
  if (make.length) {
    sfx.made();
    const m = make.find(x => x.s === 'rainbow') || make.find(x => x.s === 'bomb') || make[0];
    cheer(m.s === 'rainbow' ? 'Rainbow seed!' : m.s === 'bomb' ? 'Seed burst!' : 'Sprinkler!');
  } else if (WORDS[Math.min(step, 5)]) cheer(WORDS[Math.min(step, 5)]);
  await wait(230);
  if (run !== G.run) return false;
  for (const f of fall(G.board, G.rng, G.spec.kinds)) {
    if (f.fresh) disp.set(f.id, { x: f.x, y: f.from, v: 0 });
  }
  syncDisp();
  await settled();
  return run === G.run;
}

async function turn(a, b) {
  if (G.mode !== 'play' || a == null || b == null || a === b || !adjacent(a, b)) return;
  const run = G.run;
  const kind = swapKind(G.board, a, b);
  G.mode = 'busy'; G.sel = null; G.grabbed = null; G.idle = 0; G.hint = null;
  sfx.swap();
  swap(G.board, a, b);
  await settled();
  if (run !== G.run) return;
  if (!kind) {
    sfx.nope();
    swap(G.board, a, b);
    await settled();
    if (run === G.run) G.mode = 'play';
    return;
  }
  G.moves--;
  let step = 0;
  if (kind === 'combo') {
    const { cells, fired } = comboCells(G.board, a, b);
    step++;
    if (!(await blast(cells, fired, [], step, run))) return;
  }
  for (let plan = planClear(G.board, [a, b]); plan; plan = planClear(G.board)) {
    step++;
    if (!(await blast(plan.cells, plan.fired, plan.make, step, run))) return;
    if (step > 500) break;
  }
  // A board with no swap left is mixed now, so it is ready after the watering can too.
  if (!(await unstick(run))) return;
  if (levelDone(G.spec, G.picked, G.score)) return win();
  if (G.moves <= 0) return outOfMoves();
  G.hint = findMove(G.board);
  G.mode = 'play';
}
async function unstick(run) {
  if (findMove(G.board) && !planClear(G.board)) return true;
  sfx.mix();
  showBanner('Mixing the garden!', null, 1.2);
  shuffle(G.board, G.rng, G.spec.kinds);
  syncDisp();
  await settled();
  return run === G.run;
}

/* ---------- levels ---------- */
function goalText(spec) {
  return spec.goals.map(g => g.score != null ? `Reach ${g.score.toLocaleString()} points` : `Pick ${g.n} ${PLURAL[g.k]}`).join(' and ');
}
function setupLevel(n) {
  G.run++;
  timers.length = 0;
  settlers.length = 0;
  G.level = n;
  G.spec = levelSpec(n);
  G.rng = makeRng((Math.random() * 2 ** 31) | 0);
  G.board = createBoard(G.rng, G.spec.kinds);
  G.moves = G.spec.moves;
  G.score = 0;
  G.picked = [0, 0, 0, 0, 0, 0];
  G.rescues = 0;
  G.sel = null; G.grabbed = null; G.idle = 0; G.hint = findMove(G.board);
  dying.length = parts.length = beams.length = rings.length = floats.length = confetti.length = 0;
  disp.clear();
  syncDisp(true);
}
function levelCard(n) {
  setupLevel(n);
  G.mode = 'start';
  const spec = G.spec;
  card(`Level ${n}`, `${goalText(spec)} in ${spec.moves} moves.`, [
    { label: 'Play', fn: () => beginLevel() },
    { label: 'All levels', fn: startCard, cls: 'soft' },
  ], n === 1 ? tips() : null);
}
function tips() {
  const ol = document.createElement('ol');
  for (const line of [
    'Swap two pieces next to each other: slide one, or tap one and then the other.',
    'Line up three or more of a kind to pick them.',
    'Four in a line makes a sprinkler. An L or T makes a seed burst. Five makes a rainbow seed.',
    'Answer a question before a level to start with a rainbow seed.',
  ]) { const li = document.createElement('li'); li.textContent = line; ol.append(li); }
  return ol;
}
async function beginLevel() {
  hideCard();
  const run = G.run;
  G.mode = 'quiz';
  const ok = await quiz.ask({ title: '🌈 Rainbow seed', note: 'Answer right to start with a rainbow seed on the board.', cheer: 'Yes! Rainbow seed!' });
  if (run !== G.run) return;
  if (ok) {
    const spots = G.board.map((p, i) => (p && !p.s ? i : -1)).filter(i => i >= 0 && i !== G.cursor);
    const i = spots[Math.floor(G.rng() * spots.length)];
    G.board[i].k = RAINBOW;
    G.board[i].s = 'rainbow';
    const [x, y] = xy(i);
    rings.push({ x: cellX(x), y: cellY(y), t0: T, size: 2, color: '#ffffff' });
    sfx.rainbow();
    cheer('Rainbow seed!');
  }
  G.hint = findMove(G.board);
  G.mode = 'play';
  showBanner(`Level ${G.level}`, goalText(G.spec), 1.6);
  focusBoard();
}
function win() {
  G.mode = 'win';
  const stars = starsFor(G.spec, G.moves);
  const bonus = G.moves * 100;
  G.score += bonus;
  save = recordWin(save, G.level, stars);
  storeSave();
  sfx.win();
  throwConfetti();
  cheer('We did it!');
  showBanner('Garden grown!', bonus ? `+${bonus} for moves left` : null, 1.4);
  const run = G.run;
  wait(1300).then(() => {
    if (run !== G.run) return;
    const buttons = [{ label: 'Next level', fn: () => levelCard(G.level + 1) }];
    if (learning) buttons.push({ label: 'See my stars', cls: 'soft', fn: e => { e.target.disabled = true; quiz.finish(`Sprout Crush level ${G.level}: ${stars} of 3 stars`); } });
    buttons.push({ label: 'All levels', fn: startCard, cls: 'soft' });
    card(`Level ${G.level} done!`, `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}  ·  Score ${G.score.toLocaleString()}`, buttons);
    $('box').querySelector('p').classList.add('stars');
  });
}
function outOfMoves() {
  G.mode = 'out';
  sfx.out();
  const left = goalProgress(G.spec, G.picked, G.score).filter(g => !g.done)
    .map(g => g.score != null ? `${(g.need - g.have).toLocaleString()} more points` : `${g.need - g.have} more ${PLURAL[g.k]}`).join(' and ');
  const buttons = [];
  if (G.rescues < RESCUES) buttons.push({ label: `💧 ${RESCUE_MOVES} more moves`, fn: rescue });
  buttons.push({ label: 'Try again', fn: () => levelCard(G.level), cls: G.rescues < RESCUES ? 'soft' : '' });
  buttons.push({ label: 'All levels', fn: startCard, cls: 'soft' });
  card('Out of moves', `So close! You need ${left}.` + (G.rescues < RESCUES ? ' Answer a question for the watering can: 5 more moves.' : ''), buttons);
}
async function rescue() {
  hideCard();
  const run = G.run;
  G.mode = 'quiz';
  await quiz.ask({ title: '💧 Watering can', note: `Answer right for ${RESCUE_MOVES} more moves.`, cheer: 'Yes! Five more moves!' });
  if (run !== G.run) return;
  G.rescues++;
  G.moves += RESCUE_MOVES;
  cheer('More moves!');
  G.mode = 'play';
  G.hint = findMove(G.board);
  focusBoard();
}

/* ---------- cards ---------- */
function card(title, text, buttons, extra) {
  const box = $('box');
  box.innerHTML = '';
  const h = document.createElement('h2');
  h.id = 'box-title';
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = text;
  box.append(h, p);
  if (extra) box.append(extra);
  const actions = document.createElement('div');
  actions.className = 'actions';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'btn' + (b.cls ? ' ' + b.cls : '');
    el.textContent = b.label;
    el.onclick = b.fn;
    actions.append(el);
  }
  box.append(actions);
  $('card').classList.add('on');
  setTimeout(() => box.querySelector('button')?.focus({ preventScroll: true }), 40);
}
function hideCard() { $('card').classList.remove('on'); }
const cardOpen = () => $('card').classList.contains('on');
function startCard() {
  setupLevel(Math.min(save.unlocked, 999));
  G.mode = 'start';
  const grid = document.createElement('div');
  grid.className = 'levels';
  const top = Math.max(save.unlocked, 1);
  for (let n = 1; n <= top; n++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lv' + (n === top ? ' next' : '');
    const s = save.stars[n] || 0;
    b.innerHTML = `<b>${n}</b><small>${s ? '★'.repeat(s) + '☆'.repeat(3 - s) : 'new'}</small>`;
    b.setAttribute('aria-label', `Level ${n}${s ? `, ${s} stars` : ''}`);
    b.onclick = () => levelCard(n);
    grid.append(b);
  }
  card('Sprout Crush', 'Swap garden pieces to line up three or more. Pick a level.', [
    { label: `Play level ${top}`, fn: () => levelCard(top) },
  ], grid);
}

/* ---------- pause ---------- */
const canPause = () => !paused && (G.mode === 'play' || G.mode === 'busy') && !cardOpen() && !quiz.busy;
let down = null;
function resetInputs() { down = null; G.sel = null; G.grabbed = null; }
function pause() {
  if (!canPause()) return;
  paused = true;
  resetInputs();
  $('paused').classList.add('on');
  setTimeout(() => $('resume').focus({ preventScroll: true }), 30);
}
function resume() {
  if (!paused) return;
  paused = false;
  resetInputs();
  $('paused').classList.remove('on');
  focusBoard();
}
function focusBoard() { cv.focus({ preventScroll: true }); }
$('pause').onclick = pause;
$('resume').onclick = resume;
$('quit').onclick = () => { paused = false; $('paused').classList.remove('on'); startCard(); };
addEventListener('blur', resetInputs);
document.addEventListener('visibilitychange', () => { resetInputs(); if (document.hidden) pause(); });
function syncPause() {
  const hide = !(G.mode === 'play' || G.mode === 'busy') || paused;
  if ($('pause').hidden !== hide) $('pause').hidden = hide;
  if ($('hint').hidden !== hide) $('hint').hidden = hide;
}

/* ---------- input ---------- */
function cellAt(e) {
  // The canvas can be drawn a little narrower or wider than it was laid out for; scale back to layout pixels.
  const b = cv.getBoundingClientRect();
  const px = (e.clientX - b.left) * (L.w / (b.width || L.w)), py = (e.clientY - b.top) * (L.h / (b.height || L.h));
  return at(Math.floor((px - L.bx) / L.cs), Math.floor((py - L.by) / L.cs));
}
const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
function neighbor(i, [dx, dy]) { const [x, y] = xy(i); return at(x + dx, y + dy); }
cv.addEventListener('pointerdown', e => {
  if (paused || G.mode !== 'play') return;
  const i = cellAt(e);
  G.kb = false;
  G.idle = 0;
  if (i < 0) { G.sel = null; return; }
  down = { i, x: e.clientX, y: e.clientY, id: e.pointerId, swiped: false };
  cv.setPointerCapture?.(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  if (!down || down.swiped || down.id !== e.pointerId || paused) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  if (Math.hypot(dx, dy) < L.cs * 0.35) return;
  down.swiped = true;
  const j = neighbor(down.i, Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);
  if (j >= 0) turn(down.i, j);
});
cv.addEventListener('pointerup', e => {
  if (!down || down.id !== e.pointerId) return;
  const { i, swiped } = down;
  down = null;
  if (swiped || paused || G.mode !== 'play') return;
  if (G.sel != null && G.sel !== i && adjacent(G.sel, i)) turn(G.sel, i);
  else if (G.sel === i) G.sel = null;
  else { G.sel = i; sfx.pick(); }
});
cv.addEventListener('pointercancel', () => { down = null; });
let lastKey = 0;
addEventListener('keydown', e => {
  if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
    if (paused) { resume(); e.preventDefault(); } else if (canPause()) { pause(); e.preventDefault(); }
    return;
  }
  if (paused || quiz.busy || cardOpen() || G.mode !== 'play') return;
  const dir = DIRS[e.key];
  if (dir) {
    e.preventDefault();
    // A held stick or key repeats; a short gap keeps the cursor easy to steer.
    const now = performance.now();
    if (e.repeat && now - lastKey < 170) return;
    lastKey = now;
    G.idle = 0;
    if (!G.kb) { G.kb = true; return; }
    const j = neighbor(G.cursor, dir);
    if (j < 0) return;
    if (G.grabbed != null) {
      // The cursor follows the piece: onto the new cell when the swap works, back home when it slides back.
      const from = G.grabbed;
      if (swapKind(G.board, from, j)) G.cursor = j;
      turn(from, j);
    }
    else { G.cursor = j; G.sel = null; }
    return;
  }
  const pressed = e.key === ' ' || e.key === 'Enter' || e.code === 'Space';
  if (pressed && !e.target?.closest?.('button')) {
    e.preventDefault();
    if (e.repeat) return;
    G.kb = true; G.sel = null; G.idle = 0;
    G.grabbed = G.grabbed == null ? G.cursor : null;
    if (G.grabbed != null) sfx.pick();
  } else if (e.key === 'h' || e.key === 'H') showHint();
});
function showHint() {
  if (G.mode !== 'play' || paused) return;
  G.hint = findMove(G.board);
  G.idle = 99;
}
$('hint').onclick = () => { showHint(); focusBoard(); };

/* ---------- loop ---------- */
function loop(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000 || 0);
  last = ts;
  if (!paused) {
    T += dt;
    runTimers();
    stepPieces(dt);
    stepFx(dt);
    if (G.mode === 'play') G.idle += dt;
  }
  syncPause();
  draw();
  requestAnimationFrame(loop);
}

/* ---------- start ---------- */
resize();
setupLevel(Math.min(save.unlocked, 999));
if (!quiz.live) {
  // On its own page, Little Sprouts' controller layer runs here too (the map is in lib/sidecar.js).
  document.documentElement.setAttribute('data-pad-standalone', '');
  void import('../../lib/pad.js?v=offline5');
}
if (new URLSearchParams(location.search).has('debug')) globalThis.__crush = { G, quiz, turn, win, outOfMoves, levelCard, save: () => save };
card('Sprout Crush', 'Loading…', [{ label: 'Play', fn: () => {} }]);
$('box').querySelector('button').disabled = true;
quiz.ready().then(ready => { learning = ready; startCard(); });
requestAnimationFrame(loop);
// The board grows with the page; a late layout (fonts, the frame settling) gets one more measure.
setTimeout(resize, 300);
