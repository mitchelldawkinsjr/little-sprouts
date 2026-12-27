/**
 * The boss that chases the garden buddy: the one the child built (every boss game shares it). It stands
 * by on the start card, turns about for the builder, runs behind the buddy in a run, and at the end of
 * the run it catches the buddy, turns round with it and has a good munch.
 */
import * as THREE from 'three';
import { makeBoss } from '../../lib/boss-model.mjs';
import { BOSS_CHOMP_SECONDS, makeBossCatch } from '../../lib/boss-catch.mjs';
import { BOSS_FAR, LANE, bossGap, clamp, floorAt } from './logic.mjs?v=2';

/** The catch, in seconds: a leap to the buddy, then a turn to face the player. */
export const LEAP = 0.4, TURN = 0.7;
/** How long the catch plays before the end card comes up. */
export const CATCH_SECONDS = LEAP + BOSS_CHOMP_SECONDS + 0.5;
const SIZE = 0.62, TALLEST = 2;   // how big a boss is next to the buddy
const AWAY = Math.PI;             // running up the path; 0 looks at the player
const HIDE = 7.6;                 // this far behind, it is under the camera

const soft = k => k * k * (3 - 2 * k);

export function makeChaser(scene, { bent = m => m, reduced = false, onMunch } = {}) {
  let boss = null, parts = [], grip = null, held = false, caughtBuddy = null;
  let z = BOSS_FAR, age = -1, from = null, fresh = true, reach = 0, aside = 0;
  const shade = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: '#3a2a1a', transparent: true, opacity: 0.26, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  const all = new THREE.Group();
  all.add(shade);
  scene.add(all);

  function letGo() {
    if (held) {
      grip.release();
      // A bird's running pose leaves these alone, so take the last wriggle out of them here.
      for (const arm of caughtBuddy.arms) arm.rotation.x = 0;
    }
    held = false;
  }
  /** Put a new boss on the path. */
  function set(design) {
    letGo();
    for (const p of parts) all.remove(p.node);
    boss?.dispose();
    boss = makeBoss(design);
    boss.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(boss.group);
    const nose = new THREE.Box3().setFromObject(boss.lead).max.x;
    const size = Math.min(SIZE, TALLEST / (box.max.y - box.min.y));
    parts = [boss.lead, ...boss.segs.map(s => s.group)].map((piece, i) => {
      const node = new THREE.Group();
      node.scale.setScalar(size);
      piece.position.set(0, -box.min.y, 0); // the lowest part, the legs, stands on the path
      node.add(piece);
      all.add(node);
      return { node, piece, gap: i ? boss.spacing[i - 1] * size : 0 };
    });
    all.traverse(o => { if (o.isMesh && o !== shade) { o.frustumCulled = false; bent(o.material); } });
    // How much further than a caterpillar its nose sticks out: a long snout keeps that much further back.
    reach = Math.max(0, nose * size - 1);
    // A tall one with no body, like the octopus, keeps to the side, so the buddy stays in the picture.
    aside = boss.segs.length ? 0 : 1.05;
    shade.scale.setScalar(boss.radius * size * 1.05);
    fresh = true;
  }

  /** Lay the boss out from its head. `turnOf(i)` is which way each piece looks: 0 is at the player. */
  function lay(x, y, headZ, turnOf) {
    parts.forEach((p, i) => {
      const a = turnOf(i);
      if (i) { x -= Math.sin(a) * p.gap; headZ -= Math.cos(a) * p.gap; }
      p.node.position.set(x, y, headZ);
      p.node.rotation.set(0, a - Math.PI / 2, 0);
    });
  }
  const hop = (i, time, high) => (reduced ? 0 : Math.abs(Math.sin(time * 11 - i * 0.8)) * high);

  function chase(run, dt, time, wide) {
    // A wide screen shows less of the path behind the buddy, so there the boss runs a little closer.
    const near = bossGap(run), want = near < BOSS_FAR ? near * (wide ? 0.76 : 1) + reach : BOSS_FAR;
    z += (want - z) * Math.min(1, dt * (want < z ? 2.6 : 1.5));
    all.visible = z < HIDE;
    const head = parts[0].node.position;
    if (!all.visible) { head.x = run.body.x; fresh = true; return; }
    const settle = fresh, wantX = run.body.x + (run.body.x > 0.5 ? -aside : aside);
    parts.forEach((p, i) => {
      const at = p.node.position;
      if (!i) {
        at.x += (wantX - at.x) * (settle ? 1 : Math.min(1, dt * 7));
        at.z = z;
        p.node.rotation.set(0, Math.PI / 2 - clamp((wantX - at.x) * 0.35, -0.5, 0.5), 0);
      } else {
        // The body follows the head like a chain, while the garden slides by under it.
        const lead = parts[i - 1].node.position;
        let dx = settle ? 0 : at.x - lead.x, dz = settle ? 1 : at.z + run.v * dt - lead.z;
        const far = Math.hypot(dx, dz) || 1;
        dx /= far; dz /= far;
        if (dz < 0.3) { dx = 0; dz = 1; }
        at.x = lead.x + dx * p.gap;
        at.z = lead.z + dz * p.gap;
        p.node.rotation.set(0, Math.atan2(dz, -dx), 0);
      }
      const ground = floorAt(run.obs, clamp(Math.round(at.x / LANE), -1, 1), run.distance - at.z);
      p.y = settle || p.y === undefined ? ground : p.y + (ground - p.y) * Math.min(1, dt * 14);
      at.y = p.y + hop(i, time, 0.14);
    });
    shade.position.set(head.x, parts[0].y + 0.04, head.z);
    fresh = false;
    boss.animate(time, reduced ? 0.4 : 1.3, 0.7, Math.sin(time * 2.3) > 0.97 ? 0.1 : 1);
  }

  function caught(run, dt, time, buddy) {
    if (age < 0) {
      age = 0;
      from = all.visible && !fresh ? { x: parts[0].node.position.x, z } : { x: run.body.x, z: 5 };
    }
    age += dt;
    all.visible = true;
    const x = run.body.x, y = run.body.y;
    const leap = clamp(age / LEAP, 0, 1), spin = i => soft(clamp((age - LEAP - i * 0.045) / TURN, 0, 1));
    const headZ = leap < 1 ? from.z + (0.7 - from.z) * soft(leap) : 0.7 - spin(0) * 0.9;
    const up = reduced ? 0 : Math.sin(leap * Math.PI) * 0.45 + Math.sin(spin(0) * Math.PI) * 0.3;
    // Round it comes, the long way for its tail, and its body rests in a curve behind it.
    lay(from.x + (x - from.x) * leap, y + up, headZ, i => AWAY + spin(i) * (Math.PI + 0.42 + i * 0.06));
    // Up go its head and front, so the player sees who it has got.
    parts.slice(0, 3).forEach((p, i) => {
      const tall = parts.length > 1 ? 1 : 0.25;
      p.node.position.y += spin(0) * [0.62, 0.34, 0.12][i] * tall;
      p.node.rotateZ(spin(0) * [0.3, 0.42, 0.28][i] * tall);
    });
    shade.position.set(parts[0].node.position.x, y + 0.04, headZ);
    if (!held && leap === 1) {
      held = true;
      caughtBuddy = buddy;
      grip = makeBossCatch(buddy.group);
      grip.grab(boss, 0.95);
      // Feet first in the jaw, with its head and arms sticking out.
      buddy.group.rotation.set(0, Math.PI / 2, 0);
      buddy.group.rotateX(0.3);
      // A beak or fangs open under the face, so there it sits lower than in a big jaw.
      buddy.group.position.set(-0.25, ['squid', 'octopus', 'spider'].includes(boss.design.head) ? -0.6 : 0, 0);
      onMunch?.(parts[0].node.position);
    }
    const chewing = age < LEAP + BOSS_CHOMP_SECONDS + 0.3;
    boss.animate(time, 0.25, chewing ? 1 : 0.35, Math.sin(time * 2.3) > 0.94 ? 0.1 : 1);
    if (held && !reduced) grip.wriggle(buddy, chewing ? time : time * 0.45);
  }

  return {
    set,
    get held() { return held; },
    get near() { return z; },
    /** Forget the last run. */
    reset() { letGo(); age = -1; z = BOSS_FAR; fresh = true; },
    draw(run, dt, time, buddy, { menu = false, build = false, wide = false } = {}) {
      if (!boss) return;
      if (menu || build) {
        letGo();
        age = -1;
        fresh = true;
        all.visible = true;
        const turn = build ? 0.7 + (reduced ? 0 : Math.sin(time * 0.7) * 0.55) : -0.35;
        const at = build ? { x: 0.2 - reach * 0.7, z: -reach * 0.4 } : { x: 1.25, z: -2.1 };
        lay(at.x, 0, at.z, i => turn + i * (build ? 0.05 : -0.1));
        parts.forEach((p, i) => { p.node.position.y = hop(i, time * 0.35, 0.08); });
        shade.position.set(at.x, 0.04, at.z);
        boss.animate(time, 0.5, 0, Math.sin(time * 2.3) > 0.97 ? 0.1 : 1);
        return;
      }
      if (run.over) caught(run, dt, time, buddy);
      else { letGo(); age = -1; chase(run, dt, time, wide); }
    },
  };
}
