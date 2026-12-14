// Sprout slam drawing: a 2D canvas, side view of a garden court. The whole court fits on a wide
// screen; a narrow one follows the ball. Nothing here changes the game; game.mjs passes the run
// in each frame.
import { drawBuddy } from '../../lib/buddy2d.mjs?v=gear2';
import { BALL_R, BOARD, COURT, HOOP_X, RIM_R, RIM_Y, TALL, THREE_DIST, sideOf } from './logic.mjs?v=3';

export const COLORS = ['#2f7d3a', '#c2410c'];
const SKIES = {
  day: { top: '#9fdcff', low: '#e9f8ff', hill: ['#a8dc8f', '#86c96e'], sun: '#fff3a6' },
  pond: { top: '#a7e3da', low: '#f0fbf3', hill: ['#93d0a6', '#6fb98a'], sun: '#fff7c2' },
  night: { top: '#1c2950', low: '#4b5b92', hill: ['#2c4d4a', '#21403c'], sun: '#f4f1d0' },
};
const PETALS = ['#ff8fab', '#ffc2d1', '#ffd43b', '#ffffff'];
const CONFETTI = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2'];
const SPINS = { tomahawk: 0, windmill: 0, spin: 1, flip: 1, double: 2 };

/** ctx: a 2D canvas context. reduced: true for prefers-reduced-motion (no shaking or spinning). */
export function makeView(ctx, { reduced = false } = {}) {
  let w = 1, h = 1, dpr = 1;
  const cam = { x: 0, zoom: 40, ready: false };
  const looks = [0, 1].map(() => ({ step: 0, squash: 0, flash: 0, trail: 0, pop: '' }));
  let parts = [], rings = [], words = [], shake = 0, clock = 0, net = [0, 0], cheer = 0, spin = 0;
  const stars = Array.from({ length: 40 }, (_, i) => ({ x: (i * 97.3) % 1, y: ((i * 53.1) % 1) * .45, r: .6 + (i % 3) * .4 }));
  // The crowd: sunflowers and tulips in pots along the back, who bounce when someone scores.
  const crowd = Array.from({ length: 26 }, (_, i) => ({ x: -COURT + .4 + i * (COURT * 2 - .8) / 25, kind: i % 3, phase: i * 1.7, tint: ['#ffd43b', '#ff8fab', '#ffa94d'][i % 3] }));

  function resize(width, height, ratio = 1) {
    w = Math.max(1, width);
    h = Math.max(1, height);
    dpr = ratio;
  }
  const floorY = () => h * .8;
  const sx = x => (x - cam.x) * cam.zoom + w / 2;
  const sy = y => floorY() - y * cam.zoom;

  /** The whole court on a wide screen; on a narrow one, a closer view that follows the ball. */
  function aim(run, dt, snap) {
    const fit = Math.min(w / (COURT * 2 + 1.2), h * .78 / 8.2);
    const zoom = w / h > 1.5 ? fit : Math.min(w / 12.5, h * .78 / 8.2);
    const half = w / 2 / zoom;
    const room = Math.max(0, COURT + .6 - half);
    const target = Math.max(-room, Math.min(room, run.ball.x));
    const k = snap || !cam.ready ? 1 : 1 - Math.exp(-dt * 4);
    cam.zoom += (zoom - cam.zoom) * (snap || !cam.ready ? 1 : .2);
    cam.x += (target - cam.x) * k;
    cam.ready = true;
  }

  function roundRect(x, y, rw, rh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + rw, y, x + rw, y + rh, r);
    ctx.arcTo(x + rw, y + rh, x, y + rh, r);
    ctx.arcTo(x, y + rh, x, y, r);
    ctx.arcTo(x, y, x + rw, y, r);
    ctx.closePath();
  }

  function sky(run) {
    const look = SKIES[run.court.sky] || SKIES.day;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, look.top);
    g.addColorStop(1, look.low);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (run.court.sky === 'night') {
      ctx.fillStyle = '#fffbe6';
      for (const s of stars) {
        ctx.globalAlpha = .5 + .5 * Math.sin(clock * 1.3 + s.x * 40);
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r * Math.max(1, dpr * .6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = look.sun;
    ctx.beginPath();
    ctx.arc(w * .82 - cam.x * 3, h * .15, Math.min(w, h) * .065, 0, Math.PI * 2);
    ctx.fill();
    look.hill.forEach((fill, row) => {
      const slow = row ? .35 : .18;
      const base = floorY() - cam.zoom * (row ? 2.6 : 3.6);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 40; x += 40) {
        const wx = x / w * 6 + cam.x * slow * .25 + row * 2;
        ctx.lineTo(x, base - Math.sin(wx * 1.7) * h * .04 - Math.sin(wx * .6 + 1) * h * .03);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    });
    if (run.court.sky === 'night') {
      // Fireflies drift over the hills.
      ctx.fillStyle = '#fff59d';
      for (let i = 0; i < 12; i++) {
        const fx = ((i * .137 + clock * .02 * (1 + i % 3)) % 1) * w, fy = floorY() - cam.zoom * (3 + Math.sin(clock + i) * .8 + i % 4);
        ctx.globalAlpha = .4 + .4 * Math.sin(clock * 3 + i);
        ctx.beginPath();
        ctx.arc(fx, fy, 2.5 * Math.max(1, dpr * .6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (run.court.sky === 'pond') {
      // A pond behind the crowd, with lily pads that bob.
      const z = cam.zoom, top = sy(0) - z * 2.1, deep = z * 1.4;
      ctx.fillStyle = '#7cc6e0';
      ctx.fillRect(0, top, w, deep);
      ctx.fillStyle = '#b9e6f2';
      ctx.fillRect(0, top, w, Math.max(2, z * .08));
      for (let i = 0; i < 9; i++) {
        const lx = ((i * .123 + .05) % 1) * w - cam.x * z * .2, ly = top + deep * (.3 + (i % 3) * .2) + Math.sin(clock * 1.5 + i) * z * .03;
        ctx.fillStyle = i % 2 ? '#4caf50' : '#66bb6a';
        ctx.beginPath();
        ctx.ellipse(lx, ly, z * .42, z * .14, 0, .25, Math.PI * 2 - .25);
        ctx.lineTo(lx, ly);
        ctx.fill();
        if (i % 3 === 1) {
          ctx.fillStyle = '#ff8fab';
          ctx.beginPath();
          ctx.arc(lx + z * .1, ly - z * .08, z * .09, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function fans() {
    const z = cam.zoom;
    const back = sy(0) - z * .75;
    for (const f of crowd) {
      const x = sx(f.x);
      if (x < -z || x > w + z) continue;
      const hop = reduced ? 0 : Math.max(0, Math.sin(clock * 9 + f.phase)) * cheer * z * .35 + Math.sin(clock * 2 + f.phase) * z * .03;
      // Stem and leaf.
      ctx.strokeStyle = '#3f8f3a';
      ctx.lineWidth = Math.max(1.5, z * .07);
      ctx.beginPath();
      ctx.moveTo(x, back);
      ctx.lineTo(x, back - z * .9 - hop);
      ctx.stroke();
      ctx.fillStyle = '#5fb547';
      ctx.beginPath();
      ctx.ellipse(x + z * .14, back - z * .45, z * .16, z * .07, -.6, 0, Math.PI * 2);
      ctx.fill();
      // Flower head with a little smile.
      const hy = back - z * 1.05 - hop, r = z * (f.kind === 0 ? .26 : .21);
      ctx.fillStyle = f.tint;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + (f.kind === 1 ? 0 : clock * .3);
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * r * .8, hy + Math.sin(a) * r * .8, r * .5, r * .3, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = f.kind === 0 ? '#7a4a1e' : '#fff3bf';
      ctx.beginPath();
      ctx.arc(x, hy, r * .55, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3b2a1a';
      ctx.lineWidth = Math.max(1, z * .025);
      ctx.beginPath();
      ctx.arc(x, hy + r * .05, r * .25, .2, Math.PI - .2);
      ctx.stroke();
      // Pot.
      ctx.fillStyle = '#c2703d';
      ctx.beginPath();
      ctx.moveTo(x - z * .22, back - z * .05);
      ctx.lineTo(x + z * .22, back - z * .05);
      ctx.lineTo(x + z * .16, back + z * .25);
      ctx.lineTo(x - z * .16, back + z * .25);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** The floor: a wooden deck seen a little from above, with painted lines. */
  function floor() {
    const z = cam.zoom, top = sy(0) - z * .55, front = sy(0) + z * .55, x1 = sx(-COURT), x2 = sx(COURT);
    ctx.fillStyle = '#6aa84f';
    ctx.fillRect(0, top - z * .2, w, h);
    ctx.fillStyle = '#e8b878';
    ctx.fillRect(x1, top, x2 - x1, front - top);
    ctx.strokeStyle = '#d29a58';
    ctx.lineWidth = Math.max(1, z * .03);
    for (let i = 1; i < 4; i++) {
      const y = top + (front - top) * i / 4;
      ctx.beginPath();
      ctx.moveTo(x1, y);
      ctx.lineTo(x2, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#b97a3e';
    ctx.fillRect(x1, front, x2 - x1, z * .35);
    // Painted lines: the edge, the middle, the middle circle, the three-point arcs and the keys.
    ctx.strokeStyle = '#fffaf0';
    ctx.lineWidth = Math.max(2, z * .06);
    roundRect(x1 + z * .15, top + z * .08, x2 - x1 - z * .3, front - top - z * .16, z * .1);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx(0), top + z * .08);
    ctx.lineTo(sx(0), front - z * .08);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(sx(0), sy(0), z * 1.2, z * .38, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (const side of [-1, 1]) {
      const rim = side * HOOP_X;
      ctx.beginPath();
      ctx.ellipse(sx(rim), sy(0), THREE_DIST * z, z * .45, 0, side > 0 ? Math.PI / 2 : -Math.PI / 2, side > 0 ? Math.PI * 1.5 : Math.PI / 2);
      ctx.stroke();
      ctx.fillStyle = side > 0 ? '#f2a65a88' : '#7fd06288';
      const key = sx(rim - side * 3.2);
      ctx.fillRect(Math.min(key, sx(side * COURT) - side * z * .15), top + z * .14, Math.abs(sx(side * COURT) - key) - z * .15, front - top - z * .28);
    }
  }

  /** A hoop on a tree trunk: a leafy backboard, an orange rim and a vine net. */
  function hoop(side) {
    const z = cam.zoom, rim = side * HOOP_X;
    const bx = sx(side * BOARD.x), top = sy(BOARD.y2), bottom = sy(BOARD.y1);
    // Trunk from behind the board down to the floor, and a branch out to the board.
    ctx.fillStyle = '#8a5a35';
    ctx.strokeStyle = '#4a3020';
    ctx.lineWidth = Math.max(1, z * .04);
    const tx = sx(side * (COURT - .15));
    ctx.beginPath();
    ctx.moveTo(tx - z * .18, sy(0) - z * .3);
    ctx.lineTo(tx - z * .12, top - z * .3);
    ctx.lineTo(tx + z * .12, top - z * .3);
    ctx.lineTo(tx + z * .18, sy(0) - z * .3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(Math.min(bx, tx), sy(BOARD.y1 + .55), Math.abs(tx - bx), z * .16);
    ctx.fillStyle = '#5fb547';
    ctx.beginPath();
    ctx.arc(tx, top - z * .45, z * .55, 0, Math.PI * 2);
    ctx.arc(tx - side * z * .35, top - z * .2, z * .4, 0, Math.PI * 2);
    ctx.fill();
    // The board, seen side on, as a thick leafy plank.
    ctx.fillStyle = '#fffdf5';
    ctx.strokeStyle = '#2f7d3a';
    ctx.lineWidth = Math.max(2, z * .07);
    roundRect(bx - z * .1, top, z * .2, bottom - top, z * .08);
    ctx.fill();
    ctx.stroke();
    // Rim and net. The net stretches down for a moment after a basket.
    const stretch = net[side > 0 ? 1 : 0];
    const rx1 = sx(rim - RIM_R), rx2 = sx(rim + RIM_R), ry = sy(RIM_Y);
    ctx.strokeStyle = '#5fa04a';
    ctx.lineWidth = Math.max(1, z * .035);
    const depth = z * (.75 + stretch * .5), narrow = z * (.16 - stretch * .05);
    for (let i = 0; i <= 4; i++) {
      const u = i / 4;
      ctx.beginPath();
      ctx.moveTo(rx1 + (rx2 - rx1) * u, ry);
      ctx.lineTo(rx1 + narrow + (rx2 - rx1 - narrow * 2) * u, ry + depth);
      ctx.stroke();
    }
    for (let j = 1; j <= 2; j++) {
      const y = ry + depth * j / 3, inset = narrow * j / 3;
      ctx.beginPath();
      ctx.moveTo(rx1 + inset, y);
      ctx.lineTo(rx2 - inset, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = Math.max(3, z * .1);
    ctx.beginPath();
    ctx.ellipse(sx(rim), ry, (rx2 - rx1) / 2, z * .08, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(rx2 * (side > 0 ? 1 : 0) + rx1 * (side > 0 ? 0 : 1), ry);
    ctx.lineTo(bx, ry);
    ctx.stroke();
  }

  function ballAt(x, y, turn, glow = false) {
    const z = cam.zoom, r = Math.max(4, BALL_R * z * 1.15);
    ctx.save();
    if (glow) {
      ctx.fillStyle = '#ffd43b66';
      ctx.beginPath();
      ctx.arc(x, y, r * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f08a24';
    ctx.strokeStyle = '#7a3b0e';
    ctx.lineWidth = Math.max(1, r * .12);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.moveTo(0, -r);
    ctx.lineTo(0, r);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-r, 0, r * .55, r, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(r, 0, r * .55, r, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    ctx.restore();
  }

  /** Where the ball is drawn: a held ball bounces off the floor while its buddy runs. */
  function ball(run) {
    const b = run.ball, z = cam.zoom;
    let x = b.x, y = b.y;
    const owner = b.owner >= 0 ? run.players[b.owner] : null;
    if (owner && owner.ground && !owner.shot && !owner.dunk) {
      const phase = Math.abs(Math.sin(looks[b.owner].step * .5 + clock * 5));
      y = BALL_R + (y - BALL_R) * phase;
    }
    spin += (b.owner >= 0 ? .1 : Math.hypot(b.vx, b.vy) * .02 + (b.flight ? .2 : 0)) * (reduced ? .3 : 1);
    // Shadow on the floor.
    ctx.fillStyle = '#00000026';
    ctx.beginPath();
    ctx.ellipse(sx(x), sy(0), BALL_R * z * Math.max(.4, 1.2 - y * .1), BALL_R * z * .35, 0, 0, Math.PI * 2);
    ctx.fill();
    const hot = b.flight ? run.players[b.flight.who].bloom > 0 : owner ? owner.bloom > 0 : false;
    if (hot && Math.random() < .5) parts.push({ x, y, vx: 0, vy: .3, life: .5, max: .5, color: PETALS[Math.floor(Math.random() * 4)], size: .1 });
    ballAt(sx(x), sy(y), spin, hot);
  }

  function shadow(p) {
    const z = cam.zoom;
    ctx.fillStyle = '#00000022';
    ctx.beginPath();
    ctx.ellipse(sx(p.x), sy(0), z * .45 * Math.max(.4, 1 - p.y * .12), z * .12, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function buddy(run, p, who, kinds, dt) {
    const look = looks[who];
    if (p.ground) look.step += Math.abs(p.vx) * dt * 2.4;
    else look.step = 0;
    look.squash += ((p.shot ? -.1 : p.ground ? 0 : .08) - look.squash) * Math.min(1, dt * 14);
    look.flash = Math.max(0, look.flash - dt);
    const z = cam.zoom, tall = TALL * z * 1.12;
    const wobble = !reduced && p.stun > 0 ? Math.sin(clock * 50) * z * .08 : 0;
    const x = sx(p.x) + wobble, feet = sy(p.y);
    shadow(p);
    if (p.bloom > 0) {
      // In bloom: a warm glow and petals that swirl around the buddy.
      ctx.save();
      ctx.globalAlpha = .35 + .15 * Math.sin(clock * 10);
      ctx.fillStyle = '#ffd43b';
      ctx.beginPath();
      ctx.ellipse(x, feet - tall * .5, tall * .6, tall * .68, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if ((look.trail -= dt) <= 0) {
        look.trail = .06;
        parts.push({ x: p.x + (Math.random() - .5) * .8, y: p.y + Math.random() * TALL, vx: -p.vx * .1, vy: .8, life: .7, max: .7, color: PETALS[Math.floor(Math.random() * 4)], size: .09 });
      }
    }
    if (p.turboOn && Math.abs(p.vx) > 3 && Math.random() < .6) {
      parts.push({ x: p.x - p.face * .3, y: p.y + .1 + Math.random() * .3, vx: -p.vx * .15, vy: .4, life: .3, max: .3, color: '#ffffffcc', size: .12 });
    }
    // A dunk spins or flips the buddy on the way up, by its style.
    let turn = 0;
    if (p.dunk && !reduced) {
      const u = Math.min(1, p.dunk.t / p.dunk.T);
      const spins = SPINS[p.dunk.style] + (p.dunk.kind === 'super' ? 1 : 0);
      turn = spins * Math.PI * 2 * Math.min(1, u / .8) * -p.face;
      if (p.dunk.style === 'windmill' || p.dunk.style === 'tomahawk') turn = Math.sin(u * Math.PI) * .5 * -p.face;
    }
    ctx.save();
    if (turn) {
      ctx.translate(x, feet - tall * .5);
      ctx.rotate(turn);
      ctx.translate(-x, -(feet - tall * .5));
    }
    ctx.lineWidth = Math.max(1, z * .04);
    drawBuddy(ctx, kinds[who], x, feet, tall, {
      flip: p.face < 0, step: look.step, squash: look.squash, alpha: p.safe > 0 && Math.floor(p.safe * 12) % 2 ? .6 : 1,
      // Player 1 wears the gear the learner picked in the star shop; the rival wears none.
      ...(who === 1 ? { gear: '' } : {}),
    });
    ctx.restore();
    if (p.swipe > 0) {
      // A steal reach: a quick arc in front of the buddy.
      ctx.save();
      ctx.strokeStyle = p.turboOn ? '#8fd6ff' : '#ffffff';
      ctx.globalAlpha = Math.min(1, p.swipe * 6);
      ctx.lineWidth = Math.max(3, z * .1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, feet - tall * .45, z * 1, p.face > 0 ? -.7 : Math.PI - .2, p.face > 0 ? .2 : Math.PI + .7);
      ctx.stroke();
      ctx.restore();
    }
    if (p.shot) meter(p, x, feet, tall);
    if (p.super >= 1 && !p.dunk) {
      ctx.save();
      ctx.font = `${Math.round(z * .42)}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.globalAlpha = .7 + .3 * Math.sin(clock * 8);
      ctx.fillText('⭐', x, feet - tall - z * .35);
      ctx.restore();
    }
  }

  /** The shot meter beside a buddy rising to shoot: let go when it reaches the green band. */
  function meter(p, x, feet, tall) {
    const z = cam.zoom, full = p.shot.apex + .45;
    const bw = Math.max(8, z * .22), bh = tall * 1.05;
    const mx = x - p.face * (z * .85) - bw / 2, my = feet - tall * 1.1;
    const at = v => my + bh - bh * Math.min(1, v / full);
    ctx.save();
    ctx.fillStyle = '#1f3d22cc';
    roundRect(mx - 2, my - 2, bw + 4, bh + 4, bw / 2);
    ctx.fill();
    // Good band, then the perfect band at the top of the jump.
    ctx.fillStyle = '#ffd43b';
    ctx.fillRect(mx, at(p.shot.apex + .17), bw, at(p.shot.apex - .17) - at(p.shot.apex + .17));
    ctx.fillStyle = '#51cf66';
    ctx.fillRect(mx, at(p.shot.apex + .07), bw, at(p.shot.apex - .07) - at(p.shot.apex + .07));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx - 3, at(p.shot.t) - 2, bw + 6, 4);
    ctx.restore();
  }

  function seeds(run) {
    const z = cam.zoom;
    for (const s of run.seeds) {
      const x = sx(s.x), y = sy(s.y), r = z * .3;
      ctx.save();
      ctx.globalAlpha = .45 + .2 * Math.sin(clock * 6);
      ctx.fillStyle = '#fff3a6';
      ctx.beginPath();
      ctx.arc(x, y, r * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = s.life < 2 && Math.floor(s.life * 6) % 2 ? .4 : 1;
      ctx.fillStyle = '#f5b301';
      ctx.strokeStyle = '#8a5a00';
      ctx.lineWidth = Math.max(1, z * .04);
      ctx.beginPath();
      ctx.ellipse(x, y, r * .75, r, Math.sin(clock * 3) * .3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#5fb547';
      ctx.beginPath();
      ctx.ellipse(x + r * .4, y - r * 1.05, r * .45, r * .2, -.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (Math.random() < .2) parts.push({ x: s.x + (Math.random() - .5) * .6, y: s.y + (Math.random() - .5) * .6, vx: 0, vy: .4, life: .4, max: .4, color: '#fff3a6', size: .06 });
    }
  }

  function pops(dt) {
    for (const q of rings) {
      q.life -= dt;
      const t = 1 - q.life / q.max;
      const r = q.size * cam.zoom * (.5 + t * .9);
      ctx.save();
      ctx.globalAlpha = Math.max(0, .85 * (1 - t));
      ctx.fillStyle = q.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, cam.zoom * .06);
      ctx.beginPath();
      const spikes = 9;
      for (let i = 0; i <= spikes * 2; i++) {
        const a = i / (spikes * 2) * Math.PI * 2 + q.turn;
        const len = i % 2 ? r * .45 : r;
        ctx[i ? 'lineTo' : 'moveTo'](sx(q.x) + Math.cos(a) * len, sy(q.y) + Math.sin(a) * len);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    rings = rings.filter(q => q.life > 0);
    for (const q of words) {
      q.life -= dt;
      q.y += q.rise * dt;
      const t = 1 - q.life / q.max;
      const grow = reduced ? 1 : t < .15 ? .6 + t / .15 * .6 : 1.2 - Math.min(.2, (t - .15));
      const fs = Math.max(12, Math.round(q.size * cam.zoom * grow));
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, q.life / q.max * 2.2));
      ctx.font = `900 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, fs * .2);
      ctx.strokeStyle = '#1f3d22';
      ctx.strokeText(q.text, sx(q.x), sy(q.y));
      ctx.fillStyle = q.color;
      ctx.fillText(q.text, sx(q.x), sy(q.y));
      ctx.restore();
    }
    words = words.filter(q => q.life > 0);
  }

  /** Bursts, comic words and crowd cheers for what just happened (events from logic.step). */
  function effect(e, run) {
    const add = (x, y, n, color, speed, life, size) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (.4 + Math.random() * .8);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size });
      }
    };
    const word = (x, y, text, color, size = .62, life = .8) => words.push({ x, y, text, color, size, life, max: life, rise: 1.4 });
    const burst = (x, y, size, color) => rings.push({ x, y, size, color, life: .25, max: .25, turn: Math.random() });
    if (e.type === 'score') {
      const rim = sideOf(e.who) * HOOP_X;
      net[e.who === 0 ? 1 : 0] = 1;
      cheer = 1.6;
      const big = e.kind !== 'shot';
      burst(rim, RIM_Y, big ? 1.5 : 1, big ? '#ffb020' : '#fff27a');
      for (const c of CONFETTI) add(rim, RIM_Y, big ? 7 : 4, c, big ? 11 : 7, .9, .14);
      word(rim - sideOf(e.who) * 1.2, RIM_Y + 1.3, '+' + e.points, '#ffffff', .7, 1);
      if (big && !reduced) shake = Math.max(shake, e.kind === 'super' ? .45 : .28);
    } else if (e.type === 'shoot') {
      const p = run.players[e.who];
      const text = e.quality === 'perfect' ? 'PERFECT!' : e.quality === 'good' ? 'GOOD' : 'OOPS';
      const color = e.quality === 'perfect' ? '#69db7c' : e.quality === 'good' ? '#ffd43b' : '#ffa8a8';
      word(p.x, p.y + TALL + 1.1, text, color, e.quality === 'perfect' ? .55 : .42, .7);
    } else if (e.type === 'miss') {
      const rim = sideOf(e.who) * HOOP_X;
      add(rim, RIM_Y, 6, '#f97316', 4, .3, .1);
      word(rim, RIM_Y + .8, 'CLANK!', '#ffa94d', .5, .6);
    } else if (e.type === 'block') {
      const b = run.ball;
      burst(b.x, b.y, 1, '#8fd6ff');
      add(b.x, b.y, 12, '#c9f0ff', 7, .4, .13);
      word(b.x, b.y + .8, e.dunk ? 'DENIED!' : 'BLOCKED!', '#8fd6ff', .75, .9);
      if (!reduced) shake = Math.max(shake, .2);
    } else if (e.type === 'steal') {
      const p = run.players[e.who];
      add(p.x + p.face * .5, p.y + .6, 10, e.whoosh ? '#8fd6ff' : '#fff6a0', 6, .35, .12);
      word(p.x, p.y + TALL + .9, e.whoosh ? 'WHOOSH!' : 'STOLEN!', e.whoosh ? '#8fd6ff' : '#ffd43b', .6, .8);
      looks[e.from].flash = .2;
    } else if (e.type === 'dunk') {
      const p = run.players[e.who];
      add(p.x, p.y + .05, 10, '#ffffff', 4, .35, .14);
    } else if (e.type === 'jump' && e.high) {
      const p = run.players[e.who];
      add(p.x, p.y, 8, '#ffffff', 3.5, .3, .13);
    } else if (e.type === 'dash') {
      const p = run.players[e.who];
      add(p.x - p.face * .3, p.y + .2, 8, '#ffffff', 4, .3, .12);
    } else if (e.type === 'bloom') {
      const p = run.players[e.who];
      burst(p.x, p.y + .7, 1.6, '#ff8fab');
      for (const c of PETALS) add(p.x, p.y + .7, 8, c, 8, .9, .14);
    } else if (e.type === 'gift') {
      const p = run.players[e.who];
      add(p.x, p.y + 1, 14, '#fff2a8', 6, .5, .14);
    } else if (e.type === 'super') {
      const p = run.players[e.who];
      burst(p.x, p.y + .7, 1.4, '#ffd43b');
      add(p.x, p.y + .7, 20, '#ffd43b', 8, .7, .16);
    } else if (e.type === 'bounce' && e.hard) {
      add(run.ball.x, .05, 4, '#d6c4a0', 2, .25, .08);
    }
  }

  function particles(dt) {
    for (const q of parts) {
      q.life -= dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy -= 9 * dt;
      if (q.y < 0) { q.y = 0; q.vy = 0; q.vx *= .8; }
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(sx(q.x), sy(q.y), Math.max(1.5, q.size * cam.zoom), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    parts = parts.filter(q => q.life > 0);
    if (parts.length > 400) parts = parts.slice(-400);
  }

  /** A buddy way off screen (a narrow screen) shows as a bubble at the edge. */
  function offscreen(run, kinds) {
    run.players.forEach((p, who) => {
      const x = sx(p.x), y = sy(p.y + TALL / 2), pad = 30;
      if (x > -10 && x < w + 10 && y > -10) return;
      const cx = Math.min(w - pad, Math.max(pad, x)), cy = Math.min(h - pad, Math.max(pad, y));
      ctx.save();
      ctx.fillStyle = '#fffdf5';
      ctx.strokeStyle = COLORS[who];
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#2b2b2b';
      drawBuddy(ctx, kinds[who], cx, cy, 30, { part: 'head', ...(who === 1 ? { gear: '' } : {}), shadow: false });
      ctx.restore();
    });
  }

  /** kinds: buddy kinds for player 1 and 2. */
  function draw(run, kinds, dt, snap = false) {
    clock += dt;
    cheer = Math.max(0, cheer - dt);
    net = net.map(n => Math.max(0, n - dt * 2.2));
    aim(run, dt, snap);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let ox = 0, oy = 0;
    if (shake > 0) {
      shake = Math.max(0, shake - dt);
      ox = (Math.random() - .5) * shake * 30;
      oy = (Math.random() - .5) * shake * 30;
    }
    ctx.translate(ox, oy);
    sky(run);
    fans();
    floor();
    hoop(-1);
    hoop(1);
    seeds(run);
    // The ball carrier draws on top, so the ball is never hidden behind the other buddy.
    const order = run.ball.owner === 0 ? [1, 0] : [0, 1];
    for (const who of order) buddy(run, run.players[who], who, kinds, dt);
    ball(run);
    particles(dt);
    pops(dt);
    offscreen(run, kinds);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  return { resize, draw, effect, reset() { parts = []; rings = []; words = []; shake = 0; cam.ready = false; } };
}
