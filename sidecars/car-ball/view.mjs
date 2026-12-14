import * as THREE from '../../vendor/three/build/three.module.js?v=r187';
import { makeBuddy } from '../../lib/buddy3d.mjs?v=gear2';
import { applyRendererTier, isPerformanceTier, rendererOptions, resolveAutoQuality } from '../../lib/device-tier.mjs?v=low-end1';
import { makeGarageBody, makeGarageWheelFace } from '../sketchbook/garage-models.mjs?v=sculpted1';
import { BALL, CAR, FIELD } from './logic.mjs?v=1';

/** Team colors: the learner is blue, the rival is orange. Each goal is the color of the team that guards it. */
export const COLORS = ['#2f7fe0', '#f08a2c'];
const LIGHT = ['#9cc8ff', '#ffd0a1'];

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const lite = () => (window.SproutsLite?.level || 0) > 0;
const { halfW, halfL, wallH, goalHalfW, goalH, goalD, corner, post } = FIELD;

// The car body sits with its wheels on the ground: the garage bodies put the axle line at y -0.36.
const RIDE = 0.7, TIRE = 0.34;
const WHEELS = [[-.7, -.787], [.7, -.787], [-.7, .864], [.7, .864]];

function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Mown grass in wide stripes, with the field's lines painted on. Corners are cut like the walls. */
function fieldTexture() {
  const S = 12; // pixels per metre
  return canvasTexture(halfW * 2 * S, halfL * 2 * S, (g, w, h) => {
    const stripes = 14;
    for (let i = 0; i < stripes; i++) {
      g.fillStyle = i % 2 ? '#5fae4e' : '#6cbd58';
      g.fillRect(0, i * h / stripes, w, h / stripes + 1);
    }
    g.strokeStyle = '#f4fbe9';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, h / 2); g.lineTo(w, h / 2);
    g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 7 * S, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#f4fbe9';
    g.beginPath(); g.arc(w / 2, h / 2, 0.5 * S, 0, Math.PI * 2); g.fill();
    // Goal boxes, tinted toward the team that guards each end. The texture's top row is -z.
    for (const [end, team] of [[0, 0], [1, 1]]) {
      const y = end ? h : 0, dir = end ? -1 : 1;
      g.fillStyle = COLORS[team] + '33';
      g.fillRect(w / 2 - 9 * S, Math.min(y, y + dir * 7 * S), 18 * S, 7 * S);
      g.strokeRect(w / 2 - 9 * S, Math.min(y, y + dir * 7 * S), 18 * S, 7 * S);
    }
    // The cut corners are outside the field.
    g.fillStyle = '#3f7a37';
    for (const [x, y, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) {
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + sx * corner * S, y); g.lineTo(x, y + sy * corner * S); g.fill();
    }
  });
}

/** A ball of our own design: cream with green leaf spots and a sunny band. */
function ballTexture() {
  return canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#fff8e8';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd54a';
    g.fillRect(0, h / 2 - 12, w, 24);
    g.fillStyle = '#3aa35a';
    for (let i = 0; i < 8; i++) {
      for (const row of [0.22, 0.78]) {
        const x = (i + (row > .5 ? .5 : 0)) * w / 8 + 32, y = row * h;
        g.beginPath();
        g.ellipse(x, y, 26, 14, (i % 2 ? .6 : -.6), 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

function netTexture(color) {
  const tex = canvasTexture(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.strokeRect(0, 0, w, h);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function wallPanel(group, mat, rail, x, z, length, height, y0, yaw) {
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(length, height), mat);
  panel.position.set(x, y0 + height / 2, z);
  panel.rotation.y = yaw;
  group.add(panel);
  if (rail) {
    const top = new THREE.Mesh(new THREE.BoxGeometry(length, .18, .18), rail);
    top.position.set(x, y0 + height, z);
    top.rotation.y = yaw;
    group.add(top);
  }
}

function buildArena(low) {
  const arena = new THREE.Group();
  // Grass outside, then the field.
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshLambertMaterial({ color: '#4c8f43' }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -.02;
  arena.add(outside);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, halfL * 2), new THREE.MeshLambertMaterial({ map: fieldTexture() }));
  floor.rotation.x = -Math.PI / 2;
  arena.add(floor);
  // Goal floors, inside each net.
  for (const s of [1, -1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(goalHalfW * 2, goalD), new THREE.MeshLambertMaterial({ color: '#58a14a' }));
    g.rotation.x = -Math.PI / 2;
    g.position.set(0, -.005, s * (halfL + goalD / 2));
    arena.add(g);
  }

  // See-through walls with a white rail along the top, so the ball and cars stay visible behind them.
  const glass = new THREE.MeshBasicMaterial({ color: '#dff3ff', transparent: true, opacity: low ? .16 : .12, side: THREE.DoubleSide, depthWrite: false });
  const rail = new THREE.MeshLambertMaterial({ color: '#f8fbff' });
  const sideLen = (halfL - corner) * 2;
  for (const s of [1, -1]) {
    wallPanel(arena, glass, rail, s * halfW, 0, sideLen, wallH, 0, Math.PI / 2);
    // End walls: either side of the goal mouth, and above the crossbar.
    const piece = halfW - corner - goalHalfW;
    for (const side of [1, -1]) wallPanel(arena, glass, rail, side * (goalHalfW + piece / 2), s * halfL, piece, wallH, 0, 0);
    wallPanel(arena, glass, null, 0, s * halfL, goalHalfW * 2, wallH - goalH, goalH, 0);
    // The cut corners.
    for (const side of [1, -1]) {
      const cx = side * (halfW - corner / 2), cz = s * (halfL - corner / 2);
      wallPanel(arena, glass, rail, cx, cz, corner * Math.SQRT2, wallH, 0, Math.atan2(-s, -side));
    }
  }
  // Low colored boards along the bottom of the walls, like a stadium's ad boards (blank).
  const board = new THREE.MeshLambertMaterial({ color: '#2d4a3a' });
  for (const s of [1, -1]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(.3, .6, sideLen), board);
    b.position.set(s * (halfW + .15), .3, 0);
    arena.add(b);
  }

  // Goals: posts and crossbar in the guarding team's color, and a net.
  for (const [s, team] of [[-1, 0], [1, 1]]) {
    const z = s * halfL;
    const frame = new THREE.MeshLambertMaterial({ color: COLORS[team], emissive: COLORS[team], emissiveIntensity: .25 });
    const postGeo = new THREE.CylinderGeometry(post * 1.4, post * 1.4, goalH, 10);
    for (const x of [-goalHalfW, goalHalfW]) {
      const p = new THREE.Mesh(postGeo, frame);
      p.position.set(x, goalH / 2, z);
      arena.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(post * 1.4, post * 1.4, goalHalfW * 2, 10), frame);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, goalH, z);
    arena.add(bar);
    const tex = netTexture(LIGHT[team]);
    const net = (w, h) => {
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(w / .6, h / .6);
      return new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    };
    const back = new THREE.Mesh(new THREE.PlaneGeometry(goalHalfW * 2, goalH), net(goalHalfW * 2, goalH));
    back.position.set(0, goalH / 2, z + s * goalD);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(goalHalfW * 2, goalD), net(goalHalfW * 2, goalD));
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, goalH, z + s * goalD / 2);
    arena.add(back, roof);
    for (const x of [-goalHalfW, goalHalfW]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(goalD, goalH), net(goalD, goalH));
      side.rotation.y = Math.PI / 2;
      side.position.set(x, goalH / 2, z + s * goalD / 2);
      arena.add(side);
    }
  }

  // A few round trees and a hill outside, so the field feels like it is in the garden.
  if (!low) {
    const trunk = new THREE.MeshLambertMaterial({ color: '#7a5634' });
    const leaf = new THREE.MeshLambertMaterial({ color: '#3f9a4a' });
    for (let i = 0; i < 22; i++) {
      const a = i / 22 * Math.PI * 2;
      const x = Math.cos(a) * (halfW + 14 + (i % 3) * 4), z = Math.sin(a) * (halfL + 14 + (i % 2) * 5);
      const t = new THREE.Mesh(new THREE.CylinderGeometry(.5, .7, 4, 7), trunk);
      t.position.set(x, 2, z);
      const c = new THREE.Mesh(new THREE.SphereGeometry(3 + (i % 3) * .7, 10, 8), leaf);
      c.position.set(x, 5.6, z);
      arena.add(t, c);
    }
  }
  return arena;
}

function makePadMesh(big) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(big ? 1.3 : .8, big ? 1.4 : .9, .1, 20), new THREE.MeshLambertMaterial({ color: '#465a52' }));
  base.position.y = .05;
  const glow = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: .95 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(big ? 1 : .6, .1, 6, 24), glow);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = .13;
  g.add(base, ring);
  let orb = null;
  if (big) {
    orb = new THREE.Mesh(new THREE.SphereGeometry(.55, 16, 12), glow);
    orb.position.y = 1.1;
    g.add(orb);
  }
  g.userData = { glow, orb, ring };
  return g;
}

function blob(radius) {
  const tex = canvasTexture(64, 64, (g, w) => {
    const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grad.addColorStop(0, 'rgba(0,0,0,.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, w);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

function makeCar(team) {
  const car = new THREE.Group();
  const body = makeGarageBody(THREE, 'buggy');
  const [paint, inset] = body.userData.garageMaterials;
  paint.color.set(COLORS[team]);
  inset.color.set(COLORS[team]).multiplyScalar(.58);
  body.position.y = RIDE;
  car.add(body);
  const tire = new THREE.MeshLambertMaterial({ color: '#22262b' });
  const rim = new THREE.MeshLambertMaterial({ color: '#d9e2e8', side: THREE.DoubleSide });
  const tireGeo = new THREE.CylinderGeometry(TIRE, TIRE, .26, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const faceGeo = makeGarageWheelFace(THREE);
  const wheels = WHEELS.map(([x, z]) => {
    const w = new THREE.Group();
    w.position.set(x, TIRE, z);
    w.add(new THREE.Mesh(tireGeo, tire));
    const face = new THREE.Mesh(faceGeo, rim);
    face.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
    face.position.x = x > 0 ? .135 : -.135;
    face.scale.setScalar(1.9);
    w.add(face);
    car.add(w);
    return w;
  });
  // Boost: a flame out of the back.
  const flame = new THREE.Mesh(new THREE.ConeGeometry(.32, 1.5, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false }));
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, RIDE + .1, -1.95);
  flame.visible = false;
  car.add(flame);
  const shadow = blob(1.7);
  shadow.scale.set(1, 1.6, 1);
  return { group: car, wheels, flame, shadow, body, buddy: null, spin: 0 };
}

export function makeView(host, { reduced = still } = {}) {
  const tier = resolveAutoQuality();
  const low = isPerformanceTier(tier) || lite();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer(rendererOptions(low ? 'performance' : tier));
  } catch {
    return null;
  }
  applyRendererTier(renderer, THREE, low ? 'performance' : tier);
  renderer.shadowMap.enabled = false; // soft blob shadows are cheaper and enough here
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.id = 'world';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Boost ball. Drive your car into the big ball and push it into the orange goal.');
  host.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bfe6ff');
  scene.fog = new THREE.Fog('#bfe6ff', 70, 150);
  const hemi = new THREE.HemisphereLight('#ffffff', '#4f7d45', 1.7);
  const sun = new THREE.DirectionalLight('#fff4d6', 1.5);
  sun.position.set(12, 30, 8);
  scene.add(hemi, sun, buildArena(low));
  const camera = new THREE.PerspectiveCamera(62, 1, .1, 260);

  const pads = [];
  const cars = [makeCar(0), makeCar(1)];
  for (const c of cars) scene.add(c.group, c.shadow);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.r, low ? 20 : 32, low ? 14 : 22), new THREE.MeshLambertMaterial({ map: ballTexture() }));
  const ballShadow = blob(BALL.r * 1.2);
  scene.add(ball, ballShadow);
  // A small marker over the ball when it flies high, so a young player can see where it will land.
  const marker = new THREE.Mesh(new THREE.RingGeometry(BALL.r * .9, BALL.r * 1.1, 24), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .55, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  scene.add(marker);

  // Confetti for a goal. Reduced motion skips it.
  const confetti = [];
  const confettiGeo = new THREE.PlaneGeometry(.25, .4);
  function burst(x, y, z, color) {
    if (reduced || low) return;
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(confettiGeo, new THREE.MeshBasicMaterial({ color: i % 3 ? color : '#ffe066', side: THREE.DoubleSide }));
      m.position.set(x, y, z);
      m.userData = { vx: (Math.random() - .5) * 16, vy: 6 + Math.random() * 10, vz: (Math.random() - .5) * 16, life: 2.4, spin: Math.random() * 8 };
      scene.add(m);
      confetti.push(m);
    }
  }
  // A quick white puff where the ball is hit hard.
  const puffs = [];
  function puff(x, y, z, size) {
    if (reduced) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(.6, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .7, depthWrite: false }));
    m.position.set(x, y, z);
    m.userData = { life: .35, size };
    scene.add(m);
    puffs.push(m);
  }

  let kinds = [];
  function setBuddies(a, b) {
    if (kinds[0] === a && kinds[1] === b) return;
    kinds = [a, b];
    cars.forEach((car, i) => {
      if (car.buddy) { car.body.remove(car.buddy.group); car.buddy.dispose?.(); }
      // The rival never wears the learner's star-shop gear (ADR 0001).
      car.buddy = makeBuddy(THREE, kinds[i], i === 0 ? { shadow: false } : { shadow: false, gear: '' });
      car.buddy.group.scale.setScalar(.55);
      car.buddy.group.position.set(-.19, .02, -.2);
      car.body.add(car.buddy.group);
    });
  }

  function size() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    camera.aspect = w / h;
    // Portrait phones need a wider view to see the ball.
    camera.fov = w < h ? 78 : 62;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', size);
  size();

  const camPos = new THREE.Vector3(), camGoal = new THREE.Vector3(), look = new THREE.Vector3(), lookGoal = new THREE.Vector3();
  const spinAxis = new THREE.Vector3(), spinQ = new THREE.Quaternion();
  let ballCamOn = true;

  return {
    area: canvas,
    setBuddies,
    get ballCam() { return ballCamOn; },
    set ballCam(on) { ballCamOn = !!on; },
    reset() {
      for (const m of confetti.splice(0)) scene.remove(m);
      for (const m of puffs.splice(0)) scene.remove(m);
    },
    effect(e, match) {
      if (e.type === 'goal') {
        const b = match.ball;
        burst(b.x, b.y, b.z, COLORS[e.team]);
      } else if (e.type === 'hit' && e.strength > .35) puff(e.x, e.y, e.z, e.strength);
    },
    draw(match, steer, dt, snap = false) {
      if (!pads.length) {
        for (const p of match.pads) {
          const m = makePadMesh(p.big);
          m.position.set(p.x, 0, p.z);
          scene.add(m);
          pads.push(m);
        }
      }
      const t = match.time;
      match.pads.forEach((p, i) => {
        const { glow, orb, ring } = pads[i].userData;
        const on = p.wait <= 0;
        glow.opacity = on ? .95 : .18;
        if (orb) {
          orb.visible = on;
          orb.position.y = 1.1 + (reduced ? 0 : Math.sin(t * 3 + i) * .15);
        }
        ring.rotation.z = reduced ? 0 : t * (on ? 1.6 : .3);
      });

      match.cars.forEach((c, i) => {
        const v = cars[i];
        v.group.position.set(c.x, c.y, c.z);
        v.group.rotation.y = c.yaw;
        // In the air the nose follows the jump a little.
        v.group.rotation.x = c.ground ? 0 : Math.max(-.35, Math.min(.35, -c.vy * .03));
        const speed = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
        v.spin += speed * dt / TIRE;
        for (const w of v.wheels) w.rotation.x = v.spin;
        // The front wheels turn with the steering. Steering right lowers the yaw.
        const s = i === 0 ? -(steer || 0) * .45 : 0;
        v.wheels[2].rotation.y = v.wheels[3].rotation.y = s;
        v.flame.visible = c.boosting;
        if (c.boosting) v.flame.scale.set(1, reduced ? 1 : .8 + Math.random() * .5, 1);
        v.shadow.position.set(c.x, .03, c.z);
        v.shadow.rotation.z = c.yaw;
        v.shadow.material.opacity = Math.max(.25, 1 - c.y / 8);
        v.buddy?.animate(reduced ? 0 : dt, 0, reduced ? 0 : t);
      });

      const b = match.ball;
      ball.position.set(b.x, b.y, b.z);
      const hs = Math.hypot(b.vx, b.vz);
      if (hs > .01 && !reduced) {
        spinAxis.set(b.vz, 0, -b.vx).normalize();
        spinQ.setFromAxisAngle(spinAxis, hs * dt / BALL.r);
        ball.quaternion.premultiply(spinQ);
      }
      ballShadow.position.set(b.x, .025, b.z);
      ballShadow.material.opacity = Math.max(.2, 1 - (b.y - BALL.r) / 10);
      marker.visible = b.y > 4;
      marker.position.set(b.x, .04, b.z);

      for (let i = confetti.length - 1; i >= 0; i--) {
        const m = confetti[i], u = m.userData;
        u.life -= dt;
        u.vy -= 14 * dt;
        m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt;
        m.rotation.x += u.spin * dt; m.rotation.z += u.spin * dt * .7;
        if (u.life <= 0 || m.position.y < 0) { scene.remove(m); m.material.dispose(); confetti.splice(i, 1); }
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const m = puffs[i], u = m.userData;
        u.life -= dt;
        m.scale.setScalar(1 + (0.35 - u.life) * 8 * (0.5 + u.size));
        m.material.opacity = Math.max(0, u.life * 2);
        if (u.life <= 0) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); puffs.splice(i, 1); }
      }

      // The camera: behind the learner's car, looking along it, or (ball cam) looking past it at the ball.
      const me = match.cars[0];
      let dx = Math.sin(me.yaw), dz = Math.cos(me.yaw);
      if (ballCamOn) {
        const bx = b.x - me.x, bz = b.z - me.z, bl = Math.hypot(bx, bz);
        if (bl > 2) { dx = bx / bl; dz = bz / bl; }
      }
      const back = 8.5, up = 3.6;
      camGoal.set(me.x - dx * back, Math.max(me.y + up, 2), me.z - dz * back);
      camGoal.x = Math.max(-halfW + .6, Math.min(halfW - .6, camGoal.x));
      camGoal.y = Math.min(wallH - .5, camGoal.y);
      camGoal.z = Math.max(-halfL - goalD + .6, Math.min(halfL + goalD - .6, camGoal.z));
      if (ballCamOn) lookGoal.set((me.x + b.x * 2) / 3, Math.max(1, (me.y + 1 + b.y) / 2), (me.z + b.z * 2) / 3);
      else lookGoal.set(me.x + dx * 4, me.y + 1.4, me.z + dz * 4);
      if (snap) { camPos.copy(camGoal); look.copy(lookGoal); }
      else {
        const k = 1 - Math.exp(-dt * (reduced ? 4 : 7));
        camPos.lerp(camGoal, k);
        look.lerp(lookGoal, 1 - Math.exp(-dt * 10));
      }
      camera.position.copy(camPos);
      camera.lookAt(look);
      renderer.render(scene, camera);
    },
  };
}

/** For tests: where a body piece sits relative to the logic's car box. */
export const CAR_LOOK = Object.freeze({ ride: RIDE, tire: TIRE, wheels: WHEELS, box: CAR });
