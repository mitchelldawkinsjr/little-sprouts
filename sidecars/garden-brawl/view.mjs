// Garden brawl drawing: a 2D canvas, side view. The camera zooms to keep both buddies in sight.
// Nothing here changes the brawl; game.mjs passes the run in each frame.
import { drawBuddy } from '../../lib/buddy2d.mjs?v=gear2';
import { BLAST, MOVES, POWERS, TALL, hitBox, isOut, scaleOf } from './logic.mjs?v=1';

export const COLORS = ['#2f7d3a', '#c2410c'];
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif';
const SKIES = {
  day: { top: '#9fdcff', low: '#e9f8ff', hill: ['#a8dc8f', '#86c96e'], sun: '#fff3a6' },
  pond: { top: '#a7e3da', low: '#f0fbf3', hill: ['#93d0a6', '#6fb98a'], sun: '#fff7c2' },
  night: { top: '#1c2950', low: '#4b5b92', hill: ['#2c4d4a', '#21403c'], sun: '#f4f1d0' },
};
const GIFT_TINT = { big: '#e85d5d', speed: '#f2b630', bubble: '#5bb8e8', star: '#f59e0b', feather: '#9b7bd8', honey: '#d98c2b' };

/** ctx: a 2D canvas context. reduced: true for prefers-reduced-motion (no shaking). */
export function makeView(ctx, { reduced = false } = {}) {
  let w = 1, h = 1, dpr = 1;
  const cam = { x: 0, y: 2, zoom: 40, ready: false };
  const looks = [{ step: 0, squash: 0 }, { step: 0, squash: 0 }];
  let parts = [], shake = 0, clock = 0;
  const stars = Array.from({ length: 40 }, (_, i) => ({ x: (i * 97.3) % 1, y: ((i * 53.1) % 1) * .55, r: .6 + (i % 3) * .4 }));

  function resize(width, height, ratio = 1) {
    w = Math.max(1, width);
    h = Math.max(1, height);
    dpr = ratio;
  }
  const sx = x => (x - cam.x) * cam.zoom + w / 2;
  const sy = y => h * .56 - (y - cam.y) * cam.zoom;

  /** Point the camera at the buddies (and the stage) so the fight fills the screen. */
  function aim(run, dt, snap) {
    const main = run.stage.platforms.find(p => p.solid);
    let x1 = main.x1 - 1, x2 = main.x2 + 1, y1 = -1.5, y2 = 5.5;
    for (const p of run.players) {
      if (isOut(p)) continue;
      x1 = Math.min(x1, p.x - 2.2);
      x2 = Math.max(x2, p.x + 2.2);
      y1 = Math.min(y1, p.y - 1.5);
      y2 = Math.max(y2, p.y + TALL * scaleOf(p) + 1.8);
    }
    for (const g of run.gifts) {
      x1 = Math.min(x1, g.x - 1.5);
      x2 = Math.max(x2, g.x + 1.5);
      y2 = Math.max(y2, g.y + (g.landed ? 1.5 : 3));
    }
    x1 = Math.max(x1, BLAST.left);
    x2 = Math.min(x2, BLAST.right);
    y1 = Math.max(y1, BLAST.bottom);
    y2 = Math.min(y2, BLAST.top);
    const zoom = Math.max(Math.min(w / (x2 - x1 + 2), h / (y2 - y1 + 1.5), w / 13, h / 7.5), Math.min(w / 34, h / 18));
    const tx = (x1 + x2) / 2;
    const ty = (y1 + y2) / 2 - (h * .06) / zoom;
    const k = snap || !cam.ready ? 1 : 1 - Math.exp(-dt * 3.2);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    cam.zoom += (zoom - cam.zoom) * k;
    cam.ready = true;
  }

  function sky(run) {
    const look = SKIES[run.stage.sky] || SKIES.day;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, look.top);
    g.addColorStop(1, look.low);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (run.stage.sky === 'night') {
      ctx.fillStyle = '#fffbe6';
      for (const s of stars) {
        ctx.globalAlpha = .5 + .5 * Math.sin(clock * 1.3 + s.x * 40);
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r * Math.max(1, dpr * .6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // Sun or moon, then two rows of hills that move slower than the stage.
    ctx.fillStyle = look.sun;
    ctx.beginPath();
    ctx.arc(w * .82 - cam.x * 2, h * .17, Math.min(w, h) * .07, 0, Math.PI * 2);
    ctx.fill();
    look.hill.forEach((fill, row) => {
      const slow = row ? .35 : .18;
      const base = h * (row ? .78 : .7) - (cam.y - 2) * cam.zoom * slow;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 40; x += 40) {
        const wx = x / w * 6 + cam.x * slow * .25 + row * 2;
        ctx.lineTo(x, base - Math.sin(wx * 1.7) * h * .05 - Math.sin(wx * .6 + 1) * h * .04);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    });
    if (run.stage.sky === 'pond') {
      ctx.fillStyle = '#7cc7d9';
      ctx.fillRect(0, sy(-6), w, h);
    }
  }

  function platforms(run) {
    for (const b of run.stage.platforms) {
      const x1 = sx(b.x1), x2 = sx(b.x2), y = sy(b.y), z = cam.zoom;
      ctx.lineWidth = Math.max(1, z * .05);
      ctx.strokeStyle = '#4a3020';
      if (b.solid) {
        // A tree stump: bark sides narrowing to roots, rings on top, grass along the edge.
        const bottom = sy(b.y - 3);
        ctx.fillStyle = '#8a5a35';
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.lineTo(x2 - z * .7, bottom);
        ctx.quadraticCurveTo((x1 + x2) / 2, bottom + z * .9, x1 + z * .7, bottom);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#6d4426';
        for (let x = x1 + z * 1.2; x < x2 - z * .8; x += z * 1.6) {
          ctx.beginPath();
          ctx.moveTo(x, y + z * .5);
          ctx.lineTo(x + z * .2, bottom - z * .2);
          ctx.stroke();
        }
        ctx.fillStyle = '#5fb547';
        roundRect(x1 - z * .15, y - z * .12, x2 - x1 + z * .3, z * .42, z * .2);
        ctx.fill();
        ctx.fillStyle = '#7fd062';
        roundRect(x1 - z * .1, y - z * .12, x2 - x1 + z * .2, z * .18, z * .1);
        ctx.fill();
      } else {
        // A thin log plank: hop up through it, hold down to drop through.
        ctx.fillStyle = '#b07a46';
        roundRect(x1, y - z * .04, x2 - x1, z * .32, z * .16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#7fd062';
        roundRect(x1 + z * .08, y - z * .1, x2 - x1 - z * .16, z * .14, z * .07);
        ctx.fill();
      }
    }
  }

  function roundRect(x, y, rw, rh, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, rw, rh, Math.min(r, rw / 2, rh / 2));
    else ctx.rect(x, y, rw, rh);
  }

  function gifts(run) {
    for (const g of run.gifts) {
      if (g.landed && g.life < 3 && Math.floor(g.life * 6) % 2) continue;
      const x = sx(g.x), y = sy(g.y), s = cam.zoom * .76;
      if (!g.landed) {
        // A big leaf parachute on two strings.
        ctx.strokeStyle = '#3f6d32';
        ctx.lineWidth = Math.max(1, s * .04);
        ctx.beginPath();
        ctx.moveTo(x - s * .4, y - s);
        ctx.lineTo(x - s * .75, y - s * 1.75);
        ctx.moveTo(x + s * .4, y - s);
        ctx.lineTo(x + s * .75, y - s * 1.75);
        ctx.stroke();
        ctx.fillStyle = '#6cc04a';
        ctx.beginPath();
        ctx.ellipse(x, y - s * 1.8, s * .95, s * .5, 0, Math.PI, 0);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = GIFT_TINT[g.power] || '#e85d5d';
      ctx.strokeStyle = '#5b2d10';
      ctx.lineWidth = Math.max(1, s * .05);
      roundRect(x - s * .5, y - s, s, s, s * .14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff4c7';
      ctx.fillRect(x - s * .08, y - s, s * .16, s);
      ctx.font = `${Math.round(s * .62)}px ${EMOJI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(POWERS[g.power].icon, x, y - s * 1.45 - (g.landed ? Math.sin(clock * 4) * s * .08 : -s * .7));
    }
  }

  function swoosh(p, who) {
    const a = p.attack;
    if (!a) return;
    const m = MOVES[a.id];
    const box = hitBox(p);
    ctx.save();
    ctx.strokeStyle = who ? '#ffd2a8' : '#e6ffd1';
    ctx.fillStyle = who ? 'rgba(255,170,100,.32)' : 'rgba(180,255,140,.32)';
    ctx.lineWidth = Math.max(2, cam.zoom * .09);
    if (a.id === 'dash' && a.t < m.start + m.active) {
      for (let i = 0; i < 4; i++) {
        const y = sy(p.y + .25 + i * .3);
        ctx.beginPath();
        ctx.moveTo(sx(p.x - p.face * (.6 + i * .1)), y);
        ctx.lineTo(sx(p.x - p.face * (1.8 + i * .25)), y);
        ctx.stroke();
      }
    }
    if (!box) { ctx.restore(); return; }
    const cx = sx((box.x1 + box.x2) / 2), cy = sy((box.y1 + box.y2) / 2);
    const rx = (box.x2 - box.x1) / 2 * cam.zoom, ry = (box.y2 - box.y1) / 2 * cam.zoom;
    ctx.beginPath();
    if (a.id === 'spin') {
      const turn = a.t * 22;
      ctx.ellipse(cx, cy, rx, ry, 0, turn, turn + Math.PI * 1.4);
      ctx.stroke();
    } else if (a.id === 'stomp') {
      ctx.ellipse(cx, sy(p.y), rx, ry * .6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // An arc in front of the buddy, opening the way it faces.
      const mid = p.face > 0 ? 0 : Math.PI;
      ctx.ellipse(cx, cy, rx, ry, 0, mid - 1.2, mid + 1.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * .8, ry * .8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function fighter(run, p, who, kinds, names, dt) {
    if (isOut(p)) return;
    const look = looks[who];
    const s = scaleOf(p);
    if (p.ground) look.step += Math.abs(p.vx) * dt * 2.4;
    else look.step = 0;
    look.squash += ((p.attack ? -.12 : p.ground ? 0 : .08) - look.squash) * Math.min(1, dt * 14);
    const x = sx(p.x), feet = sy(p.y), tall = TALL * s * cam.zoom * 1.12;
    const blink = p.safe > 0 && Math.floor(p.safe * 10) % 2 === 0;
    const alpha = p.dodge > 0 ? .45 : blink ? .5 : 1;
    if (p.star > 0) {
      ctx.save();
      ctx.globalAlpha = .45 + .25 * Math.sin(clock * 12);
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.ellipse(x, feet - tall * .5, tall * .55, tall * .62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    swoosh(p, who);
    ctx.save();
    ctx.lineWidth = Math.max(1, cam.zoom * .04);
    drawBuddy(ctx, kinds[who], x, feet, tall, {
      flip: p.face < 0, step: look.step, squash: look.squash, alpha,
      // Player 1 wears the gear the learner picked in the star shop; the rival wears none.
      ...(who === 1 ? { gear: '' } : {}),
    });
    ctx.restore();
    if (p.stun > 0) {
      // Little stars spin over a buddy that was just bopped.
      ctx.font = `${Math.round(cam.zoom * .38)}px ${EMOJI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 3; i++) {
        const t = clock * 7 + i * 2.1;
        ctx.fillText('💫', x + Math.cos(t) * tall * .35, feet - tall * 1.05 + Math.sin(t) * tall * .08);
      }
    }
    if (p.bubble > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(120,200,255,.9)';
      ctx.fillStyle = 'rgba(170,225,255,.25)';
      ctx.lineWidth = Math.max(2, cam.zoom * .07);
      ctx.beginPath();
      ctx.arc(x, feet - tall * .5, tall * .66, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // Name tag and the powers this buddy has on.
    const tag = names[who];
    const fs = Math.max(11, Math.round(cam.zoom * .34));
    ctx.font = `800 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(tag).width + fs;
    const ty = feet - tall - fs * 1.1;
    ctx.fillStyle = COLORS[who];
    roundRect(x - tw / 2, ty - fs * .7, tw, fs * 1.4, fs * .7);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(tag, x, ty + 1);
    const on = Object.keys(POWERS).filter(id => POWERS[id].seconds > 0 && p[id] > 0).map(id => POWERS[id].icon).join('');
    if (on) {
      ctx.font = `${fs}px ${EMOJI}`;
      ctx.fillText(on, x, ty - fs * 1.4);
    }
  }

  /** A buddy flying off screen shows up as a bubble at the edge, pointing where it is. */
  function offscreen(run, kinds) {
    run.players.forEach((p, who) => {
      if (isOut(p)) return;
      const x = sx(p.x), y = sy(p.y + TALL / 2);
      const pad = 34;
      if (x > -10 && x < w + 10 && y > -10 && y < h + 10) return;
      const cx = Math.min(w - pad, Math.max(pad, x)), cy = Math.min(h - pad, Math.max(pad, y));
      ctx.save();
      ctx.fillStyle = '#fffdf5';
      ctx.strokeStyle = COLORS[who];
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const a = Math.atan2(y - cy, x - cx);
      ctx.fillStyle = COLORS[who];
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34);
      ctx.lineTo(cx + Math.cos(a + .4) * 24, cy + Math.sin(a + .4) * 24);
      ctx.lineTo(cx + Math.cos(a - .4) * 24, cy + Math.sin(a - .4) * 24);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#2b2b2b';
      drawBuddy(ctx, kinds[who], cx, cy, 34, { part: 'head', ...(who === 1 ? { gear: '' } : {}), shadow: false });
      ctx.restore();
    });
  }

  /** Bursts and dust for what just happened (events from logic.step). */
  function effect(e, run) {
    const add = (x, y, n, color, speed, life, size) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (.4 + Math.random() * .8);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size });
      }
    };
    if (e.type === 'hit') {
      add(e.x, e.y, e.strong ? 16 : 8, e.strong ? '#ffb020' : '#fff6a0', e.strong ? 9 : 6, .4, .16);
      if (e.strong && !reduced) shake = Math.max(shake, .22);
    } else if (e.type === 'blocked') add(e.x, e.y, 10, '#8fd6ff', 6, .45, .14);
    else if (e.type === 'ko') {
      const colors = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2'];
      for (const c of colors) add(e.x, e.y, 6, c, 13, .9, .22);
      if (!reduced) shake = Math.max(shake, .4);
    } else if (e.type === 'land' && e.hard) {
      const p = run.players[e.who];
      add(p.x, p.y + .05, 6, '#d6c4a0', 3, .35, .12);
    } else if (e.type === 'gift') {
      const p = run.players[e.who];
      add(p.x, p.y + 1, 12, '#fff2a8', 6, .5, .14);
    }
  }

  function particles(dt) {
    for (const q of parts) {
      q.life -= dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy -= 9 * dt;
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(sx(q.x), sy(q.y), Math.max(1.5, q.size * cam.zoom), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    parts = parts.filter(q => q.life > 0);
  }

  /** kinds: buddy kinds for player 1 and 2. names: their tags. */
  function draw(run, kinds, names, dt, snap = false) {
    clock += dt;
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
    platforms(run);
    gifts(run);
    // The buddy who swung last draws on top, so its swoosh is never hidden.
    const order = run.players[0].attack && !run.players[1].attack ? [1, 0] : [0, 1];
    for (const who of order) fighter(run, run.players[who], who, kinds, names, dt);
    particles(dt);
    offscreen(run, kinds);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  return { resize, draw, effect, reset() { parts = []; shake = 0; cam.ready = false; } };
}
