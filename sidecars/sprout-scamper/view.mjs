/** Draws Sprout Scamper: the garden buddy from behind, the path ahead, and everything on it. */
import * as THREE from 'three';
import { makeBuddy } from '../../lib/buddy3d.mjs?v=gear2';
import { resolveAutoQuality, pixelRatioCap, rendererOptions } from '../../lib/device-tier.mjs?v=low-end1';
import { CHUNK, EVERY_MODEL, GATE_COLORS, GIFTS, bee, cloud, dewdrop, flowerBed, flowerGate, gardenChunk, goose as gooseParts, modelOf, puffBall, setDetail } from './kit.mjs?v=1';
import { FLY_H, LANE, SLIDE_TIME, VIEW, clamp, floorAt, placeAt, spotOf } from './logic.mjs?v=1';

const BEND = 0.0034;     // the garden curves away, like the top of a little hill
const BEND_FROM = 9;
const CHUNKS = 3;
const MAX_DROPS = 200, MAX_BITS = 90;

const LOOKS = [
  { sky: '#5cc0f5', low: '#d8f3ff', grass: '#7cc957', path: '#dcb57c', sun: '#fff3d0', bright: 2.5, fill: '#e9f7ff', under: '#9fc47c' },
  { sky: '#ff9fc6', low: '#ffe9dc', grass: '#86c873', path: '#dfae95', sun: '#ffe2c4', bright: 2.4, fill: '#fff0f4', under: '#c7a59a' },
  { sky: '#f7a64a', low: '#ffe9b5', grass: '#bfae4c', path: '#c98f5a', sun: '#ffd592', bright: 2.5, fill: '#fff1d6', under: '#b98d58' },
  { sky: '#1c2458', low: '#5a5fa8', grass: '#3d7a72', path: '#6c719c', sun: '#cdd6ff', bright: 1.5, fill: '#aab6ff', under: '#4a5a86' },
].map(look => ({ ...look, ...Object.fromEntries(['sky', 'low', 'grass', 'path', 'sun', 'fill', 'under'].map(k => [k, new THREE.Color(look[k])])) }));

export function makeView(canvas, { embedded = false, reduced = false, renderer: given = null, tier: forced = '' } = {}) {
  const tier = forced || resolveAutoQuality({ embedded });
  const rich = tier !== 'performance';
  setDetail(rich);
  const renderer = given || new THREE.WebGLRenderer({ canvas, ...rendererOptions(tier) });
  if (!given) renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, pixelRatioCap(tier)));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const curve = { value: 0 };
  /** Bend a material's points down with distance, the same for every thing on the path. */
  function bent(material) {
    material.onBeforeCompile = shader => {
      shader.uniforms.uCurve = curve;
      shader.vertexShader = 'uniform float uCurve;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        float bendBy = max(0.0, -mvPosition.z - ${BEND_FROM.toFixed(1)});
        bendBy *= bendBy;
        mvPosition.y -= bendBy * ${BEND.toFixed(5)};
        mvPosition.x += bendBy * uCurve;
        gl_Position = projectionMatrix * mvPosition;`);
    };
    return material;
  }

  const scene = new THREE.Scene();
  const fog = scene.fog = new THREE.Fog('#d8f3ff', 26, VIEW + 4);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 260);
  const light = new THREE.HemisphereLight('#ffffff', '#9fc47c', 1.5);
  const sun = new THREE.DirectionalLight('#fff3d0', 2.4);
  sun.position.set(-5, 9, 7);
  scene.add(light, sun);

  const paint = bent(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const add = (geo, mat, parent = scene) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; // the bend moves points the culling does not know about
    parent.add(mesh);
    return mesh;
  };

  /* ---------- sky and ground ---------- */
  const skyLook = { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } };
  const dome = add(new THREE.SphereGeometry(200, 20, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyLook,
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 low; varying float h; void main(){ gl_FragColor = vec4(mix(low, top, smoothstep(-0.02, 0.42, h)), 1.0);
      #include <colorspace_fragment>
    }`,
  }));
  dome.renderOrder = -2;
  const clouds = [1, 2, 3, 4].map(i => {
    const mesh = add(cloud(i), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#8f97a3', fog: false, transparent: true, opacity: 0.92 }));
    mesh.position.set([-34, 26, -12, 46][i - 1], [27, 33, 39, 24][i - 1], -120);
    mesh.scale.setScalar([2.2, 2.6, 1.7, 2][i - 1]);
    return mesh;
  });
  const orb = add(new THREE.SphereGeometry(7, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff2b0', fog: false }));
  orb.position.set(30, 36, -150);

  const strip = (w, y) => {
    const geo = new THREE.PlaneGeometry(w, 130, w > 20 ? 8 : 1, 52);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, -50);
    return geo;
  };
  const grass = add(strip(90, 0), bent(new THREE.MeshLambertMaterial({ color: '#7cc957' })));
  const lanes = [-1, 0, 1].map(lane => {
    const mesh = add(strip(LANE * 0.9, 0.014), lane ? grass.userData.path : (grass.userData.path = bent(new THREE.MeshLambertMaterial({ color: '#dcb57c' }))));
    mesh.position.x = lane * LANE;
    return mesh;
  });
  for (const lane of lanes) lane.material = grass.userData.path;
  const gardens = [];
  const chunkOf = place => (gardens[place] ||= gardenChunk(place, rich));
  const chunks = Array.from({ length: CHUNKS }, () => add(chunkOf(0), paint));

  /* ---------- things on the path ---------- */
  const things = new Map(); // obstacle or gift id -> { mesh, ... }
  const spare = [];
  function thing(geo) {
    const mesh = spare.pop() || add(geo, paint);
    mesh.geometry = geo;
    mesh.visible = true;
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(1);
    return mesh;
  }
  const giftModels = {};
  const giftModel = kind => (giftModels[kind] ||= GIFTS[kind]());

  const dropMesh = new THREE.InstancedMesh(dewdrop(), bent(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1583b8', emissiveIntensity: 0.55 })), MAX_DROPS);
  dropMesh.frustumCulled = false;
  scene.add(dropMesh);
  const bits = [];
  const bitMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#777777' }), MAX_BITS);
  bitMesh.frustumCulled = false;
  bitMesh.setColorAt(0, new THREE.Color('#fff'));
  scene.add(bitMesh);
  const spot = new THREE.Object3D();
  const tone = new THREE.Color();

  const gateModels = [];
  const gateModel = i => (gateModels[i] ||= flowerGate(i));
  const gateRows = []; // { at, meshes: [{ mesh, lane }] }
  let bedModel = null;

  /* ---------- the buddy ---------- */
  const place = new THREE.Group();   // where the buddy is
  const pose = new THREE.Group();    // tumbles, slides and leans
  place.add(pose);
  scene.add(place);
  let buddy = null;
  function setBuddy(kind) {
    if (buddy?.kind === kind) return;
    if (buddy) { pose.remove(buddy.group); buddy.dispose(); }
    buddy = makeBuddy(THREE, kind, { shadow: false });
    pose.add(buddy.group);
  }
  const shade = add(new THREE.CircleGeometry(0.46, 22), new THREE.MeshBasicMaterial({ color: '#3a2a1a', transparent: true, opacity: 0.3, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  const bubble = add(new THREE.SphereGeometry(0.86, 22, 16), new THREE.MeshPhongMaterial({ color: '#9fe2ff', emissive: '#2b6f93', transparent: true, opacity: 0.2, shininess: 140, specular: '#ffffff', depthWrite: false }), place);
  bubble.position.y = 0.68;
  const halo = add(new THREE.TorusGeometry(0.42, 0.05, 8, 26), new THREE.MeshBasicMaterial({ color: '#ffd23f' }), place);
  const puff = add(puffBall(1.15), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#666666' }), place);
  puff.position.set(0, 2.05, 0.1);
  const beeGeo = bee(1.3);
  const bees = [0, 1, 2].map(() => add(beeGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), place));

  const birdGeo = gooseParts();
  const bird = new THREE.Group();
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
  add(birdGeo.body, plain, bird);
  const wings = [-1, 1].map(side => { const w = add(birdGeo.wing, plain, bird); w.position.set(side * 0.31, 0.78, -0.02); return w; });
  const feet = [-1, 1].map(side => { const f = add(birdGeo.foot, plain, bird); f.position.set(side * 0.13, 0.36, 0); return f; });
  scene.add(bird);

  let time = 0, turn = 0, tumble = 0, shake = 0, lean = 0, birdZ = 5.6, lift = 0, camX = 0, fresh = true, stretch = 0;
  const colors = Object.fromEntries(Object.entries(LOOKS[0]).map(([k, v]) => [k, v?.isColor ? v.clone() : v]));

  function paintPlace(distance, dt) {
    const look = LOOKS[placeAt(distance)];
    const k = fresh ? 1 : 1 - Math.exp(-dt * 0.9);
    for (const key of Object.keys(colors)) {
      if (colors[key].isColor) colors[key].lerp(look[key], k);
      else colors[key] += (look[key] - colors[key]) * k;
    }
    skyLook.top.value.copy(colors.sky);
    skyLook.low.value.copy(colors.low);
    fog.color.copy(colors.low);
    grass.material.color.copy(colors.grass);
    grass.userData.path.color.copy(colors.path);
    light.color.copy(colors.fill);
    light.groundColor.copy(colors.under);
    sun.color.copy(colors.sun);
    sun.intensity = colors.bright;
    const night = clamp((2.4 - colors.bright) / 0.9, 0, 1);
    orb.material.color.setRGB(1, 0.93 + night * 0.04, 0.6 + night * 0.32);
    for (const c of clouds) c.material.opacity = 0.92 - night * 0.62;
  }

  function burst(x, y, z, tint, n = 8, power = 3) {
    if (reduced) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      if (bits.length >= MAX_BITS) bits.shift();
      const a = Math.random() * Math.PI * 2, up = 1 + Math.random() * power;
      bits.push({ x, y, z, vx: Math.cos(a) * power * 0.6, vy: up, vz: Math.sin(a) * power * 0.5, life: 0.5 + Math.random() * 0.3, tint });
    }
  }

  /** What the player sees when something happens. */
  function effect(e, run) {
    const b = run.body;
    if (e.type === 'drop') burst(b.x, b.y + 0.7, -0.4, '#8fe3ff', 3, 2);
    else if (e.type === 'power') { burst(b.x, b.y + 0.8, 0, '#ffe27a', 16, 4); stretch = 1; }
    else if (e.type === 'bump') { tumble = 1; shake = reduced ? 0 : 0.5; burst(b.x, b.y + 0.6, -0.4, '#fff1c9', 14, 4); }
    else if (e.type === 'popped') { shake = reduced ? 0 : 0.2; burst(b.x, b.y + 0.8, 0, '#bdeeff', 18, 5); }
    else if (e.type === 'land') { stretch = -0.8; burst(b.x, b.y + 0.05, 0.1, '#e9d2a4', 4, 1.4); }
    else if (e.type === 'right') { burst(b.x, b.y + 1.2, -0.8, '#ffd23f', 12, 5); burst(b.x, b.y + 1.2, -0.8, '#ff8fb5', 12, 5); stretch = 1; }
  }

  function drawThings(run, dt) {
    const seen = new Set();
    for (const o of run.obs) {
      const z = run.distance - spotOf(o, run.distance);
      if (z < -VIEW - 4) continue;
      seen.add(o.id);
      let t = things.get(o.id);
      if (!t) things.set(o.id, t = { mesh: thing(modelOf(o)), hit: 0 });
      const { mesh } = t;
      // What appears nearby grows out of the ground instead of blinking in.
      const grow = reduced || o.born === 0 ? 1 : clamp((run.time - o.born) / 0.45, 0.02, 1);
      const size = 1 - (1 - grow) ** 3;
      mesh.position.set(o.lane * LANE, 0, z);
      mesh.scale.set(1, size, 1);
      if (o.kind === 'pumpkin') {
        mesh.position.y = 0.46;
        mesh.scale.setScalar(size);
        mesh.rotation.set(-spotOf(o, run.distance) / 0.5, 0, 0);
      }
      if (o.hit && o.kind !== 'bed') {
        t.hit += dt;
        const k = Math.min(1, t.hit / 0.45);
        mesh.position.y += Math.sin(k * Math.PI) * 1.6 + k;
        mesh.position.z -= k * 3;
        mesh.rotation.x -= k * 3;
        mesh.scale.setScalar(Math.max(0.01, 1 - k));
      }
    }
    for (const g of run.gifts) {
      const z = run.distance - g.at;
      if (z < -VIEW) continue;
      seen.add(g.id);
      let t = things.get(g.id);
      if (!t) things.set(g.id, t = { mesh: thing(giftModel(g.kind)) });
      t.mesh.position.set(g.lane * LANE, g.y + 0.25 + (reduced ? 0 : Math.sin(time * 3) * 0.12), z);
      t.mesh.rotation.y = reduced ? 0 : Math.sin(time * 1.6) * 0.8;
      t.mesh.scale.setScalar(1.25);
    }
    for (const [id, t] of things) {
      if (seen.has(id)) continue;
      t.mesh.visible = false;
      spare.push(t.mesh);
      things.delete(id);
    }

    let n = 0;
    for (const d of run.drops) {
      const z = run.distance - d.at;
      if (z < -VIEW || n >= MAX_DROPS) continue;
      spot.position.set(d.lane * LANE, d.y + (reduced ? 0 : Math.sin(time * 4 + d.at) * 0.05), z);
      spot.rotation.set(0, reduced ? 0 : time * 2.4 + d.at * 0.3, 0);
      spot.scale.setScalar(reduced || d.born === 0 ? 1 : clamp((run.time - d.born) / 0.4, 0.01, 1));
      spot.updateMatrix();
      dropMesh.setMatrixAt(n++, spot.matrix);
    }
    dropMesh.count = n;
    dropMesh.instanceMatrix.needsUpdate = true;
  }

  function drawGates(run) {
    const q = run.quiz;
    if (q?.gates.length && !gateRows.some(r => r.at === q.at)) {
      const row = { at: q.at, meshes: [] };
      for (const lane of [-1, 0, 1]) {
        const gate = q.gates.find(g => g.lane === lane);
        const geo = gate ? gateModel(lane + 1) : (bedModel ||= flowerBed());
        row.meshes.push({ lane, mesh: thing(geo) });
      }
      row.from = time;
      gateRows.push(row);
    }
    for (let i = gateRows.length - 1; i >= 0; i--) {
      const row = gateRows[i];
      const z = run.distance - row.at;
      const stale = z > 2 || z < -VIEW * 2;
      for (const { mesh, lane } of row.meshes) {
        mesh.position.set(lane * LANE, 0, z);
        // Up they come, and down again behind the buddy, so they never block the picture.
        mesh.scale.set(1, Math.min(reduced ? 1 : clamp((time - row.from) / 0.5, 0.02, 1), clamp((2 - z) / 1.6, 0.02, 1)), 1);
        if (stale) { mesh.visible = false; spare.push(mesh); }
      }
      if (stale) gateRows.splice(i, 1);
    }
  }

  function drawBuddy(run, dt, { menu = false } = {}) {
    const b = run.body;
    const flying = run.puff > 0;
    const sitting = run.over;
    place.position.set(b.x, b.y, 0);
    // Facing the player on the start card, then off up the path.
    const face = menu || sitting ? 0 : Math.PI;
    turn = fresh ? face : turn + (face - turn) * Math.min(1, dt * 9);
    lean += ((b.lane * LANE - b.x) * 0.24 - lean) * Math.min(1, dt * 14);
    tumble = Math.max(0, tumble - dt / 0.6);
    const down = b.slide > 0 && !flying ? Math.min(1, (SLIDE_TIME - b.slide) / 0.1 + 0.3) : 0;
    pose.rotation.set(-down * 1.3 - (reduced ? 0 : tumble * Math.PI * 2) - (flying ? 0.55 : 0), 0, menu || sitting ? 0 : -lean);
    pose.position.set(0, down * 0.3 + (reduced ? 0 : Math.sin(tumble * Math.PI) * 0.6) - (sitting ? 0.16 : 0), down * 0.35);
    stretch += (0 - stretch) * Math.min(1, dt * 8);
    const tall = 1 + stretch * 0.16;
    pose.scale.set(1.12 / Math.sqrt(tall), 1.12 * tall, 1.12 / Math.sqrt(tall));
    buddy.group.rotation.y = turn;
    const air = b.y > floorAt(run.obs, clamp(Math.round(b.x / LANE), -1, 1), run.distance) + 0.1 && !flying;
    buddy.animate(dt, menu || sitting ? 0 : flying ? 0.25 : air || down ? 0.12 : clamp(run.v / 9, 0, 1), time);
    if (sitting) { buddy.legs[0].rotation.x = buddy.legs[1].rotation.x = -1.35; }
    else if (air) { buddy.legs[0].rotation.x = -0.9; buddy.legs[1].rotation.x = 0.7; buddy.arms[0].rotation.z = -2.2; buddy.arms[1].rotation.z = 2.2; }
    else if (flying) { buddy.arms[0].rotation.z = -2.7; buddy.arms[1].rotation.z = 2.7; }
    else if (menu) { buddy.arms[0].rotation.z = -0.35; buddy.arms[1].rotation.z = reduced ? 1.8 : 2.2 + Math.sin(time * 7) * 0.35; }
    else { buddy.arms[0].rotation.z = -0.35; buddy.arms[1].rotation.z = 0.35; }
    // After a bump the buddy flickers for a moment: nothing can bump it again yet.
    pose.visible = sitting || run.grace <= 0 || run.grace > 5 || (reduced ? true : tumble > 0 || Math.sin(run.grace * 30) > -0.3);

    const floor = floorAt(run.obs, clamp(Math.round(b.x / LANE), -1, 1), run.distance);
    shade.position.set(b.x, floor + 0.05, 0);
    shade.material.opacity = 0.32 / (1 + (b.y - floor) * 0.9);
    bubble.visible = run.bubble;
    bubble.scale.setScalar(reduced ? 1 : 1 + Math.sin(time * 5) * 0.03);
    halo.visible = run.sun > 0 && (run.sun > 2 || Math.sin(time * 14) > 0);
    halo.position.y = 1.72 + (reduced ? 0 : Math.sin(time * 4) * 0.05);
    halo.rotation.x = Math.PI / 2.3;
    puff.visible = flying;
    puff.rotation.z = Math.sin(time * 2) * 0.1;
    bees.forEach((one, i) => {
      one.visible = run.bees > 0 && (run.bees > 2 || Math.sin(time * 14) > 0);
      const a = time * (reduced ? 1 : 3.2) + i * 2.09;
      one.position.set(Math.cos(a) * 0.95, 1.15 + Math.sin(a * 1.7) * 0.2, Math.sin(a) * 0.7);
      one.rotation.y = -a;
    });
  }

  // The goose trots along behind for a while after a bump, and says hello when the run is over.
  function drawGoose(run, dt) {
    const near = run.over ? 0.35 : run.goose > 0 ? 2.7 - Math.min(1, run.goose) * 1.05 : 8;
    birdZ = fresh ? 8 : birdZ + (near - birdZ) * Math.min(1, dt * 2.4);
    bird.visible = birdZ < 6.5;
    const side = run.body.x > 0.5 ? -1 : 1;
    const wantX = run.body.x + side * (run.over ? 1.02 : 1.15);
    bird.position.x += (wantX - bird.position.x) * Math.min(1, dt * 6);
    bird.position.set(bird.position.x, run.over ? run.body.y : 0, birdZ);
    const still = run.over && birdZ < 0.8;
    bird.rotation.y = still ? 0 - side * 0.5 : Math.PI;
    bird.rotation.z = still || reduced ? 0 : Math.sin(time * 13) * 0.12;
    feet.forEach((f, i) => { f.rotation.x = still ? 0 : Math.sin(time * 13 + i * Math.PI) * 0.7; });
    wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * (still ? 0.15 : 0.5 + Math.sin(time * 16) * 0.35); });
  }

  function drawBits(dt) {
    let n = 0;
    for (let i = bits.length - 1; i >= 0; i--) {
      const p = bits[i];
      p.life -= dt;
      if (p.life <= 0) { bits.splice(i, 1); continue; }
      p.vy -= 11 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      spot.position.set(p.x, p.y, p.z);
      spot.rotation.set(p.life * 9, p.life * 7, 0);
      spot.scale.setScalar(Math.min(1, p.life * 3));
      spot.updateMatrix();
      bitMesh.setMatrixAt(n, spot.matrix);
      bitMesh.setColorAt(n++, tone.set(p.tint));
    }
    bitMesh.count = n;
    bitMesh.instanceMatrix.needsUpdate = true;
    if (bitMesh.instanceColor) bitMesh.instanceColor.needsUpdate = true;
  }

  // Models are made one at a time while a card is up, so nothing new holds up a frame in the run.
  const ahead = [1, 2, 3].map(p => () => chunkOf(p)).concat(EVERY_MODEL.map(o => () => modelOf(o)), Object.keys(GIFTS).map(k => () => giftModel(k)),
    [0, 1, 2].map(i => () => gateModel(i)), () => (bedModel ||= flowerBed()));

  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  let width = 1, height = 1, inset = { x: 0, y: 0 };
  function drawCamera(run, dt, { menu = false } = {}) {
    const b = run.body;
    const tall = camera.aspect < 0.85;
    lift += (b.y - lift) * Math.min(1, dt * (run.puff > 0 ? 4 : 7));
    camX += (b.x * (tall ? 0.86 : 0.7) - camX) * Math.min(1, dt * 9);
    if (fresh) { lift = b.y; camX = b.x; }
    if (menu || run.over) {
      eye.set(b.x * 0.9, 1.7 + b.y, tall ? 6.4 : 5.2);
      look.set(b.x * 0.9, (run.over ? 0.9 : 0.95) + b.y, 0);
    } else {
      eye.set(camX, (tall ? 4.5 : 3.65) + lift * 0.86, tall ? 7 : 6);
      look.set(camX * 0.86, 1.05 + lift * 0.62, -6.5);
    }
    const ease = fresh ? 1 : menu || run.over ? Math.min(1, dt * 4) : Math.min(1, dt * 7 + 0.0);
    camera.position.lerp(eye, menu || run.over || moving < 1 ? ease : 1);
    aim.lerp(look, menu || run.over || moving < 1 ? ease : 1);
    moving = menu || run.over ? 0 : Math.min(1, moving + dt * 0.9);
    shake = Math.max(0, shake - dt);
    if (shake > 0) camera.position.x += Math.sin(time * 55) * shake * 0.16;
    camera.lookAt(aim);
    // The card covers part of the screen: keep the buddy in the part it leaves free.
    const shift = menu || run.over ? inset : { x: 0, y: 0 };
    camera.setViewOffset(width, height, shift.x, shift.y, width, height);
  }
  const aim = new THREE.Vector3(0, 1, 0);
  let moving = 0;

  const point = new THREE.Vector3();
  /** Where a spot on the path is on the screen, with the same bend the shader makes. In CSS pixels. */
  function screenAt(x, y, z) {
    point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -point.z;
    const by = Math.max(0, depth - BEND_FROM) ** 2;
    point.y -= by * BEND;
    point.x += by * curve.value;
    point.applyMatrix4(camera.projectionMatrix);
    return { x: (point.x + 1) / 2 * width, y: (1 - point.y) / 2 * height, scale: height / (2 * Math.tan(camera.fov * Math.PI / 360)) / Math.max(0.5, depth), depth };
  }

  return {
    camera, renderer, scene, setBuddy, effect, screenAt,
    /** Shift the start and end pictures so the buddy is clear of the card (CSS pixels). */
    setInset(x, y) { inset = { x, y }; },
    /** Make the next model that is not made yet. */
    warm() { ahead.shift()?.(); },
    /** Forget the last run: the next frame jumps straight to where things are. */
    reset() {
      fresh = true;
      tumble = shake = stretch = lean = 0;
      bits.length = 0;
      const old = [...[...things.values()].map(t => t.mesh), ...gateRows.flatMap(row => row.meshes.map(m => m.mesh))];
      for (const mesh of old) { mesh.visible = false; spare.push(mesh); }
      things.clear();
      gateRows.length = 0;
    },
    resize(w, h) {
      width = Math.max(1, w); height = Math.max(1, h);
      camera.aspect = width / height;
      camera.fov = clamp(50 / Math.sqrt(Math.min(1.5, camera.aspect)), 42, 68);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    },
    draw(run, dt, options = {}) {
      time += dt;
      curve.value = reduced ? 0 : Math.sin(run.distance / 85) * 0.0011;
      paintPlace(run.distance, dt);
      const first = Math.floor((run.distance - 9) / CHUNK);
      for (let i = 0; i < CHUNKS; i++) {
        const n = first + i;
        const mesh = chunks[(n + CHUNKS) % CHUNKS];
        const geo = chunkOf(placeAt((n + 0.5) * CHUNK));
        if (mesh.geometry !== geo) mesh.geometry = geo;
        mesh.position.z = run.distance - n * CHUNK;
      }
      clouds.forEach((c, i) => { c.position.x += dt * (0.4 + i * 0.12); if (c.position.x > 75) c.position.x = -75; });
      drawThings(run, dt);
      drawGates(run);
      drawBuddy(run, dt, options);
      drawGoose(run, dt);
      drawBits(dt);
      drawCamera(run, dt, options);
      fresh = false;
      renderer.render(scene, camera);
    },
  };
}
export { FLY_H, GATE_COLORS };
