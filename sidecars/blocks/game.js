import { englishLine } from '../../lib/english-voice.mjs?v=en1';
// Block meadow: an open voxel world on the Little Sprouts adventures shelf.
// The world engine in ./engine is forked from SimonDev's Quick_MinecraftClone2 (MIT, see engine/LICENSE):
// streamed 16-block chunks built in workers, biomes, trees, ambient occlusion, clouds, and the
// entity/component loop. This file is Little Sprouts' own: kid controls (touch, mouse, keys, and
// the shared controller layout), gift boxes that ask the learner's questions, block rewards,
// free build, and saving the world in this browser.
import * as THREE from '../../vendor/three/build/three.module.js?v=r187';
import { entity_manager } from './engine/entity-manager.js?v=blocks5';
import { entity } from './engine/entity.js?v=blocks5';
import { threejs_component } from './engine/threejs-component.js?v=blocks5';
import { sparse_voxel_cell_manager } from './engine/sparse-voxel-cell-manager.js?v=blocks5';
import { cloud_controller } from './engine/cloud-controller.js?v=blocks5';
import { player_controller } from './engine/player-controller.js?v=flight1';
import { voxel_tools } from './engine/voxel-tools.js?v=blocks5';
import { ui_controller } from './engine/ui-controller.js?v=group1';
import { hack_defs } from './engine/hack-defs.js?v=blocks5';
import { texture_defs } from './engine/texture-defs.js?v=blocks5';
import { voxel_block_builder } from './engine/voxel-block-builder.js?v=blocks5';
import { questionHolding } from '../../lib/hold.js?v=hold2';
import { actionDown, axisDir, held, moveDirs, nextIndex, readPad } from '../../lib/pad-core.mjs?v=pad-blocks';
import { resolveAutoQuality, pixelRatioCap, rendererOptions, isPerformanceTier } from '../../lib/device-tier.mjs?v=low-end1';
import { chestDistance, goalFrom, localQuestion, nextLetterOk, normalizeAsk, readSave } from './quiz.mjs?v=pet1';
import { BUGS, COME_FROM, CYCLE, LINES, MAX_BUGS, NIGHT, SHIELD, WAKE_RING, WEB, bugTarget, respawnSpot, canGrab, canWeb, feetBlock, flyHeight, nightBugs, sheltered, skyAt, stepToward, stepWeb } from './night.mjs?v=wake1';
import { bossName, randomBoss } from '../../lib/boss-design.mjs';
import { animate as animateBug, animateHedgehog, dropBug, makeBossBug, makeCaterpillar, makeDragon, makeHedgehog, makeSpider, makeWeb } from './bugs.js?v=pet1';
import { PET, PET_LINES, knockBack, nightsLeft, petGoal, petLastNight, petPrey } from './pet.mjs?v=pet1';
import { DAY_BOXES, KITS, NEW_DAY, POWERS, TOO_CLOSE, TOUGH_LINE, boosts, facingFromYaw, kitCells, kitToWorld, prizeFor, toughPrize, FIRST_HOME_CHOICES, NIGHT_ONLY, allRewards } from './prizes.mjs?v=pet1';
import { makeWorldFriends, mountWorldFriendControls } from '../../lib/world-friends.mjs';
import { SEND_EVERY, SKY_EVERY, STILL_EVERY, readEdit, readSpot, worldCollector, worldParts } from './friends.mjs?v=blocks5';
import { BUDDIES, buddyGear, buddyKind, makeBuddy } from '../../lib/buddy3d.mjs?v=gear2';

const SOURCE = 'sprouts-sidecar';
const SAVE_KEY = 'sprouts-blocks-v1';
const solo = window.parent === window;
const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
document.body.classList.toggle('touch', touch);

const tier = resolveAutoQuality({ embedded: !solo });
// Lite mode (lib/lite-mode.js) on a weak device: the low-GPU path always, and from level 2 a nearer horizon.
const liteLevel = window.SproutsLite?.level ?? 0;
const lowGpu = isPerformanceTier(tier) || liteLevel > 0;
hack_defs.WORLD_SIZE = liteLevel >= 2 ? 3 : lowGpu ? 4 : 7;
const viewBlocks = hack_defs.WORLD_SIZE * hack_defs.WORLD_BLOCK_SIZE;
const fogRange = [viewBlocks * 0.55, viewBlocks * 0.95];
const workers = Math.max(1, Math.min(lowGpu ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1));

const ALL_TYPES = Object.keys(texture_defs.DEFS).filter(t => t !== 'ocean');
function readOwnSave() {
  try { return readSave(localStorage.getItem(SAVE_KEY), { starter: texture_defs.STARTER, all: ALL_TYPES }); }
  catch { return null; }
}
// Opened from a friend's room link: start in a fresh world, which becomes the host's world.
// Your own world stays saved and comes back after.
const saved = readOwnSave();
const friend = { role: 'solo', peer: false, loading: false, ownWorld: true };
let soloInventory = null;


function send(type, extra) {
  if (solo) return;
  window.parent.postMessage({ source: SOURCE, type, ...extra }, '*');
}

// ---- Where to start: saved spot, or a grassy hill found from the same terrain the workers build.
function findSpawn() {
  if (saved?.pos) return new THREE.Vector3(...saved.pos);
  const ocean = voxel_block_builder.OCEAN_LEVEL;
  for (let r = 0; r < 6000; r += 48) {
    for (let a = 0; a < 8; a++) {
      const x = Math.round(512 + Math.cos(a * Math.PI / 4) * r);
      const z = Math.round(512 + Math.sin(a * Math.PI / 4) * r);
      const [type, h] = voxel_block_builder.TerrainSample(x, z);
      if (type === 'grass' && h > ocean + 2 && h < 40) return new THREE.Vector3(x, h + 3, z);
    }
  }
  return new THREE.Vector3(512, 40, 512);
}

// ---- Build the world with SimonDev's entity system.
const em = new entity_manager.EntityManager();
const view = $('view');
let renderer;
try {
  const r = new entity.Entity();
  r.AddComponent(new threejs_component.ThreeJSController({
    container: view,
    rendererOptions: rendererOptions(tier),
    pixelRatio: pixelRatioCap(tier)
  }));
  em.Add(r, 'renderer');
  renderer = r.GetComponent('ThreeJSController');
} catch (err) {
  $('loadingText').textContent = 'Block meadow needs WebGL 2. Update the browser or turn on hardware acceleration.';
  throw err;
}

const voxelEntity = new entity.Entity();
voxelEntity.AddComponent(new sparse_voxel_cell_manager.SparseVoxelCellManager({
  cellSize: hack_defs.WORLD_BLOCK_SIZE,
  worldSize: hack_defs.WORLD_SIZE,
  edits: saved?.edits || [],
  fogRange,
  workers
}));
em.Add(voxelEntity, 'voxels');
const voxels = voxelEntity.GetComponent('SparseVoxelCellManager');

let clouds = null;
if (!lowGpu) {
  const cloudEntity = new entity.Entity();
  cloudEntity.AddComponent(new cloud_controller.CloudController());
  em.Add(cloudEntity);
  clouds = cloudEntity.GetComponent('CloudController');
}

const playerEntity = new entity.Entity();
playerEntity.AddComponent(new player_controller.PlayerController({ yaw: saved?.yaw || 0, pitch: saved?.pitch || 0 }));
playerEntity.AddComponent(new voxel_tools.VoxelTools());
const startSpot = findSpawn();
playerEntity.SetPosition(startSpot);
em.Add(playerEntity, 'player');
const player = playerEntity.GetComponent('PlayerController');
const tools = playerEntity.GetComponent('VoxelTools');

const uiEntity = new entity.Entity();
uiEntity.AddComponent(new ui_controller.UIController({
  bar: $('bar'),
  unlocked: saved?.unlocked || texture_defs.STARTER,
  selected: saved?.selected,
  kits: saved?.kits || [],
  kitInfo: KITS,
  onMode: mode => setMode(mode)
}));
em.Add(uiEntity, 'ui');
const ui = uiEntity.GetComponent('UIController');

// ---- Little sounds, made on the spot. Quiet under the spoken question.
let audio = null;
let soundOn = true;
let ducked = false;
function blip(freq, length = 0.08, kind = 'triangle', gain = 0.12) {
  if (!soundOn || joinHold) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = kind;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + length);
    amp.gain.setValueAtTime(gain * (ducked ? 0.25 : 1), t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(amp).connect(audio.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  } catch { /* no audio here */ }
}
playerEntity._RegisterHandler('tools.placed', () => blip(520, 0.07));
playerEntity._RegisterHandler('tools.dug', () => blip(180, 0.1, 'square', 0.06));
playerEntity._RegisterHandler('tools.door', m => blip(m.value === 'open' ? 440 : 300, 0.09, 'sine', 0.1));

// ---- Notes and the HUD.
let noteTimer = 0;
function note(text, seconds = 2.2) {
  const el = $('note');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { el.hidden = true; }, seconds * 1000);
}

function setMode(mode) {
  tools.SetMode(mode);
  // A build kit is picked: the hand is empty, and a tap puts the whole kit down.
  if (uiEntity.GetComponent('UIController').Kit) tools.held_.visible = false;
  const dig = tools.Mode === 'dig';
  const sword = tools.Mode === 'sword';
  const bow = tools.Mode === 'bow';
  uiEntity.GetComponent('UIController').ShowMode(sword || bow ? 'dig' : tools.Mode);
  $('modeIcon').textContent = bow ? '🏹' : sword ? '⚔️' : dig ? '⛏' : '🧱';
  $('modeText').textContent = bow ? 'Bow' : sword ? 'Sword' : dig ? 'Dig' : 'Build';
  $('mode').classList.toggle('on', dig || sword || bow);
}
$('mode').addEventListener('click', () => setMode(tools.Mode === 'build' ? 'dig' : tools.Mode === 'dig' ? 'sword' : tools.Mode === 'sword' ? 'bow' : 'build'));

// ---- Save the world in this browser.
let saveDirty = false;
let combatStars = Math.max(0, Number(saved?.combatStars) || 0);
voxels.onEdit = () => { saveDirty = true; };
function save() {
  try {
    const p = player.camera_.position;
    // In a friend's world, keep your own world's blocks and spot as they were saved.
    const own = friend.ownWorld ? null : (JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || {});
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      edits: own ? own.edits || [] : [...voxels.Edits].slice(-40000),
      pos: own ? own.pos : [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10 + 0.5, Math.round(p.z * 10) / 10],
      yaw: own ? own.yaw : player.Yaw,
      pitch: own ? own.pitch : player.Pitch,
      unlocked: soloInventory?.unlocked ?? ui.Unlocked,
      selected: soloInventory?.selected ?? ui.Selected,
      kits: soloInventory?.kits ?? ui.Kits,
      combatStars
    }));
    saveDirty = false;
  } catch { /* storage full or blocked: the world still plays */ }
}
setInterval(() => { if (started) save(); }, 3000);
addEventListener('pagehide', () => { if (started) save(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && started) save(); });

// ---- Gift boxes and questions.
const quest = {
  ask: null,          // the question waiting in the next gift box
  solvedKey: '',      // a question already answered right, so a repeat ask is ignored
  rights: 0,
  goal: 5,
  free: false,
  arcade: false,
  dayAsks: 0,         // in free build: gift boxes left today (each new morning brings DAY_BOXES)
  chest: null,
  open: false,
  pending: false,     // a pick went to the host; waiting for its mark
  built: '',
  slipped: false,
  focus: 0,
  awayFromChest: true,
  localIndex: 0
};
const rnd = Math.random;

// Gift boxes come out until free build, and after that for a few boxes each new morning.
function asking() {
  return !soloInventory && (!quest.free || (!quest.arcade && quest.dayAsks > 0));
}

function newDay() {
  if (soloInventory || !quest.free || quest.arcade) return;
  quest.dayAsks = DAY_BOXES;
  // After the "good morning" line.
  setTimeout(() => {
    note(`🎁 ${NEW_DAY}`, 4.5);
    speakLine(NEW_DAY);
  }, 3500);
}

const chestTexture = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#e9b949'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#c4862b'; g.fillRect(0, 0, 64, 6); g.fillRect(0, 58, 64, 6); g.fillRect(0, 0, 6, 64); g.fillRect(58, 0, 6, 64);
  g.fillStyle = '#dc6253'; g.fillRect(27, 0, 10, 64); g.fillRect(0, 27, 64, 10);
  g.fillStyle = '#fff6d8'; g.font = '900 30px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('?', 32, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
})();
const chestMaterial = new THREE.MeshBasicMaterial({ map: chestTexture });
const beamMaterial = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
const sparks = [];

function clearChest() {
  if (!quest.chest) return;
  renderer.scene_.remove(quest.chest.group);
  quest.chest = null;
}

function spawnChest() {
  const p = player.camera_.position;
  const radius = chestDistance(quest.rights);
  for (let tries = 0; tries < 10; tries++) {
    const angle = rnd() * Math.PI * 2;
    const x = Math.round(p.x + Math.cos(angle) * radius);
    const z = Math.round(p.z + Math.sin(angle) * radius);
    const ground = voxels.GroundAt(x, z);
    if (ground == null) continue;
    // Not under water, and with room to stand.
    if (voxels.VoxelTypeAt(x, ground + 1, z) === 'ocean' || ground < voxel_block_builder.OCEAN_LEVEL) continue;
    const group = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), chestMaterial);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 40, 10, 1, true), beamMaterial);
    beam.position.y = 20;
    group.add(box, beam);
    group.position.set(x, ground + 1, z);
    renderer.scene_.add(group);
    quest.chest = { group, box, x, z, y: ground + 1, t: 0 };
    quest.awayFromChest = true;
    return true;
  }
  return false;
}

function burst(at) {
  const colours = [0xdc6253, 0xf5d400, 0x538cbf, 0x76a265, 0xa381c0, 0xe99d4d];
  for (let i = 0; i < (reduced ? 4 : 14); i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: colours[i % colours.length] }));
    m.position.copy(at);
    renderer.scene_.add(m);
    sparks.push({ m, v: new THREE.Vector3((rnd() - 0.5) * 6, 4 + rnd() * 4, (rnd() - 0.5) * 6), life: 1 });
  }
}

function stepSparks(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    s.v.y -= 14 * dt;
    s.m.position.addScaledVector(s.v, dt);
    s.m.rotation.x += dt * 6;
    if (s.life <= 0) {
      renderer.scene_.remove(s.m);
      s.m.geometry.dispose();
      s.m.material.dispose();
      sparks.splice(i, 1);
    }
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function face(choice) {
  if (choice.shape) return `<span class="shape ${esc(choice.shape)}" style="--shape-color:${esc(choice.fill || '#5d7a45')}"></span><span>${esc(choice.label)}</span>`;
  if (choice.fill) return `<span class="swatch" style="background:${esc(choice.fill)}"></span><span>${esc(choice.label)}</span>`;
  return `<span>${esc(choice.label)}</span>`;
}

function cardButtons() {
  return [...document.querySelectorAll('#card button')].filter(b => !b.disabled && !b.hidden);
}
function setFocus(index) {
  const buttons = cardButtons();
  buttons.forEach(b => b.classList.remove('focus'));
  if (!buttons.length) return;
  quest.focus = (index + buttons.length) % buttons.length;
  buttons[quest.focus].classList.add('focus');
}

function paintCard() {
  const ask = quest.ask;
  $('cardPrompt').textContent = ask.prompt || 'Pick one.';
  $('cardShow').innerHTML = ask.show || '';
  $('cardSay').textContent = ask.tough ? (quest.missed ? 'Get it right for a little house.' : '🏰 Tough question! Right the first time wins a fortress.') : '';
  const choices = $('cardChoices');
  const spelling = ask.kind === 'spell';
  $('cardSlots').hidden = !spelling;
  if (spelling) {
    quest.built = '';
    quest.slipped = false;
    $('cardSlots').textContent = ask.word.split('').map(() => '_').join(' ');
    choices.innerHTML = ask.letters.map((l, i) => `<button type="button" class="choice letter" data-i="${i}">${esc(l)}</button>`).join('');
    choices.querySelectorAll('button').forEach(b => b.addEventListener('click', () => spellTap(b)));
  } else {
    choices.innerHTML = ask.choices.map((c, i) => `<button type="button" class="choice" data-i="${i}">${face(c)}</button>`).join('');
    choices.querySelectorAll('button').forEach(b => b.addEventListener('click', () => choose(+b.dataset.i, b)));
  }
  setFocus(0);
}

function openCard() {
  if (quest.open || !quest.ask) return;
  quest.open = true;
  quest.pending = false;
  paintCard();
  $('card').hidden = false;
  player.input.frozen = true;
  tools.enabled = false;
  blip(660, 0.15, 'sine', 0.1);
  send('show');
}

function closeCard() {
  quest.open = false;
  $('card').hidden = true;
  player.input.frozen = false;
  tools.enabled = true;
  quest.awayFromChest = false;
}
$('later').addEventListener('click', () => { if (!quest.pending) closeCard(); });

function choose(index, button) {
  if (!quest.open || quest.pending || questionHolding()) return;
  quest.pending = true;
  quest.picked = button;
  if (solo) setTimeout(() => mark(!!quest.ask.choices[index]?.ok), 150);
  else send('pick', { index });
}

function spellTap(button) {
  if (!quest.open || quest.pending || button.disabled || questionHolding()) return;
  const ask = quest.ask;
  const letter = ask.letters[+button.dataset.i];
  if (!nextLetterOk(ask.word, quest.built, letter)) {
    button.classList.add('wrong');
    setTimeout(() => button.classList.remove('wrong'), 300);
    $('cardSay').textContent = 'Not that letter. Try another.';
    quest.missed = true;
    if (!quest.slipped) {
      quest.slipped = true;
      send('slip');
    }
    return;
  }
  quest.built += letter;
  button.disabled = true;
  $('cardSlots').textContent = ask.word.split('').map((l, i) => (i < quest.built.length ? l : '_')).join(' ');
  setFocus(quest.focus);
  if (quest.built.length < ask.word.length) return;
  quest.pending = true;
  if (solo) setTimeout(() => mark(true), 150);
  else send('pick', { index: 0 });
}

// Use the same accessible picker for the opening home and defeating a boss.
function pickReward(options, title, onPick) {
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', title);
  Object.assign(overlay.style, { position: 'fixed', inset: '0', zIndex: '1000', background: '#142d28e8', display: 'grid', placeItems: 'center', padding: '16px', overflowY: 'auto' });
  const panel = document.createElement('div');
  Object.assign(panel.style, { background: '#fff8e6', borderRadius: '20px', padding: '20px', maxWidth: '520px', width: '100%', color: '#243c32', textAlign: 'center' });
  const heading = document.createElement('h2'); heading.textContent = title; panel.append(heading);
  const grid = document.createElement('div');
  Object.assign(grid.style, { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(125px,1fr))', gap: '10px' });
  for (const prize of options) {
    const item = prize.kind === 'kit' ? KITS[prize.id] : POWERS[prize.id];
    const button = document.createElement('button'); button.type = 'button';
    button.textContent = `${item.icon} ${item.label}`;
    Object.assign(button.style, { padding: '16px 8px', fontSize: '17px', borderRadius: '12px', background: '#d7f1c4', color: '#173927', border: '2px solid #5d9951', cursor: 'pointer' });
    button.addEventListener('click', () => { overlay.remove(); player.input.frozen = false; tools.enabled = true; onPick(prize); });
    grid.append(button);
  }
  panel.append(grid); overlay.append(panel); document.body.append(overlay);
  player.input.frozen = true; tools.enabled = false;
  grid.querySelector('button')?.focus();
}

function grantPrize(prize) {
  const won = prize.kind === 'kit' ? KITS[prize.id] : POWERS[prize.id];
  if (prize.kind === 'kit') ui.AddKit(prize.id);
  else powerUp(prize.id);
  note(`${won.icon} ${won.line}`, 4.5);
  speakLine(won.line);
  saveDirty = true;
}

function mark(ok) {
  if (!quest.open) return;
  quest.pending = false;
  if (!ok) {
    quest.missed = true;
    if (quest.picked) {
      quest.picked.classList.add('wrong');
      quest.picked.disabled = true;
    }
    $('cardSay').textContent = 'Not yet. Try another one.';
    blip(200, 0.18, 'sine', 0.08);
    setFocus(0);
    return;
  }
  quest.picked?.classList.add('right');
  quest.rights++;
  const tough = !!quest.ask.tough;
  quest.solvedKey = quest.ask.key;
  quest.ask = null;
  const reward = texture_defs.REWARDS.find(t => !ui.Unlocked.includes(t));
  if (reward) ui.Unlock(reward);
  const firstHome = quest.rights === 1;
  const prize = tough ? { kind: 'kit', id: toughPrize(quest.missed) } : prizeFor(quest.rights);
  // With the bugs turned off there is no night, so a lantern would never light and the hedgehog has no bugs.
  if (bugsOff && NIGHT_ONLY.includes(prize.id)) prize.id = 'jump';
  const won = prize.kind === 'kit' ? KITS[prize.id] : POWERS[prize.id];
  if (!firstHome) {
    if (prize.kind === 'kit') ui.AddKit(prize.id);
    else powerUp(prize.id);
  }
  if (quest.chest) burst(quest.chest.group.position);
  clearChest();
  blip(780, 0.12, 'sine', 0.12);
  setTimeout(() => blip(1040, 0.16, 'sine', 0.12), 110);
  setTimeout(() => {
    closeCard();
    const colour = reward ? ` And ${texture_defs.DEFS[reward].label} blocks.` : '';
    if (quest.free) {
      quest.dayAsks = Math.max(0, quest.dayAsks - 1);
      note(`${won.icon} ${won.line}${quest.dayAsks ? '' : ' More gift boxes come tomorrow morning.'}`, 4.5);
    } else if (quest.rights >= quest.goal) startFree();
    else if (!firstHome) note(`${won.icon} ${won.line}${colour}`, 4.5);
    saveDirty = true;
    if (firstHome) pickReward(FIRST_HOME_CHOICES.map(id => ({ kind: 'kit', id })), 'Choose your first home!', grantPrize);
  }, reduced ? 300 : 700);
  // After the host's own "yes", so the two do not talk over each other.
  if (!firstHome) setTimeout(() => speakLine(won.line), 1300);
  paintHud();
}

function startFree(arcade = false) {
  quest.free = true;
  quest.arcade = arcade;
  quest.ask = null;
  clearChest();
  if (quest.open) closeCard();
  texture_defs.REWARDS.forEach(t => ui.Unlock(t));
  ui.Select(1);
  $('done').hidden = solo;
  note(arcade ? 'Free build. Every block is yours.' : 'Free build! Every block is yours now. More gift boxes come every morning.', 4);
  saveDirty = true;
  paintHud();
}
$('done').addEventListener('click', () => {
  save();
  send('finish', { detail: 'build' });
});

function takeAsk(ask) {
  if (!ask || !asking()) return;
  if (ask.key === quest.solvedKey) return;
  if (quest.ask && quest.ask.key === ask.key) return;
  soundOn = ask.sound;
  quest.goal = goalFrom(ask, quest.goal);
  quest.ask = ask;
  quest.missed = false;
  if (ask.tough) {
    note(`🏰 ${TOUGH_LINE}`, 4.5);
    speakLine(TOUGH_LINE);
  } else if (petNext()) {
    note(`${POWERS.hedgehog.icon} ${PET_LINES.question}`, 4.5);
    speakLine(PET_LINES.question);
  }
  if (quest.open) paintCard();
  paintHud();
}

// Is the next right answer the one that wins the pet hedgehog?
function petNext() {
  return !bugsOff && prizeFor(quest.rights + 1).id === 'hedgehog';
}

function localAsk() {
  takeAsk(localQuestion(rnd, quest.localIndex++, { pet: petNext() }));
}

addEventListener('message', event => {
  const data = event.data;
  if (!data || data.source !== SOURCE || event.source !== window.parent) return;
  if (data.type === 'ask') takeAsk(normalizeAsk(data));
  else if (data.type === 'mark') mark(!!data.ok);
  else if (data.type === 'clear') { if (!quest.free) startFree(); else { quest.dayAsks = 0; quest.ask = null; clearChest(); } }
  else if (data.type === 'arcade') startFree(true);
  else if (data.type === 'duck') ducked = !!data.on;
});

function stepQuest(dt) {
  if (!asking()) {
    if (quest.chest && !quest.open) clearChest();
    return;
  }
  if (!quest.ask) {
    if (solo && !quest.open) localAsk();
    return;
  }
  if (!quest.chest && !spawnChest()) return;
  const c = quest.chest;
  c.t += dt;
  c.box.position.y = reduced ? 0 : Math.sin(c.t * 2.4) * 0.12;
  c.box.rotation.y += dt * (reduced ? 0 : 0.8);
  const p = player.camera_.position;
  const near = Math.hypot(p.x - c.x, p.z - c.z);
  if (near > 3.5) quest.awayFromChest = true;
  if (!quest.open && quest.awayFromChest && near < 2.2 && Math.abs(p.y - 1.6 - c.y) < 2.5 && !questionHolding()) openCard();
}

let lastHud = '';
function paintHud() {
  const c = quest.chest;
  const questEl = $('quest');
  questEl.hidden = !asking() || !c;
  $('stars').hidden = !!soloInventory || (quest.free && combatStars === 0) || (solo && quest.rights === 0 && combatStars === 0);
  $('starCount').textContent = `${quest.rights} / ${quest.goal} · ⚔️ ${combatStars}`;
  if (!c || !asking()) return;
  const p = player.camera_.position;
  const dx = c.x - p.x;
  const dz = c.z - p.z;
  const steps = Math.round(Math.hypot(dx, dz));
  // Camera faces (-sin yaw, -cos yaw). Turn the arrow by the angle from there to the box.
  const fx = -Math.sin(player.Yaw);
  const fz = -Math.cos(player.Yaw);
  const angle = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
  $('arrow').style.transform = `rotate(${angle}rad)`;
  const text = steps <= 2 ? 'Open the gift box' : `Gift box · ${steps} steps`;
  if (text !== lastHud) {
    lastHud = text;
    $('questText').textContent = text;
  }
}

// ---- Night: the light fades, the bugs come out, and a house keeps you safe.
// ?bugs=off keeps the day going with no bugs, for a calm world.
const bugsOff = new URLSearchParams(location.search).get('bugs') === 'off';
let sproutsVoice = null;
if (solo) import('../../lib/speech.js?v=offline4').then(mod => { sproutsVoice = mod; }).catch(() => {});
function speakLine(text) {
  if (!soundOn || joinHold) return;
  if (!solo) { send('say', { text }); return; }
  let data = {};
  try { data = JSON.parse(localStorage.getItem('sprouts-v1')) || {}; } catch { /* no settings */ }
  if (data.sound === false) return;
  try {
    if (sproutsVoice) {
      const context = sproutsVoice.contextFor('blocks');
      sproutsVoice.speak(text, sproutsVoice.voiceFor(context, data.voice, data.characterVoices), { context });
      return;
    }
    speechSynthesis.cancel();
    speechSynthesis.speak(englishLine(text));
  } catch { /* no voice here */ }
}

const nightLights = (() => {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6a6a7a, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(-1, 3, 1);
  renderer.scene_.add(hemi, sun);
  const ui = [];
  renderer.uiScene_.traverse(o => { if (o.isLight) ui.push({ light: o, base: o.intensity }); });
  return { hemi, sun, ui };
})();
const nightColour = new THREE.Color(0xaab4ff);
const white = new THREE.Color(0xffffff);

const night = {
  t: 0,
  sky: skyAt(0),
  said: '',            // the last spoken phase line, so each one is said once
  safe: false,
  safeAt: 0,
  safeSpot: null,      // the last place the player was safe, where a caught player is set down
  bugs: [],            // { kind, model, x, z, y, spin, t, state: 'come' | 'grab' | 'leave', fade }
  webs: [],            // { mesh, x, y, z, age } spider webs in the air
  stuckUntil: 0,       // a web hit: the player can't move until this time (ms)
  shieldUntil: 0,      // just woken up after a munch: no bug can grab or web the player until this time (ms)
  spawned: new Set(),  // `${night}:${kind}` already out this night
  grab: null           // { bug, t, from, look }
};

function applyDaylight(daylight) {
  voxels.daylight = daylight;
  // The bugs keep enough light to be seen: a cool moonlight at night.
  nightLights.hemi.intensity = 2.2 - 0.6 * daylight;
  nightLights.sun.intensity = 0.5 + 0.7 * daylight;
  nightLights.hemi.color.copy(nightColour).lerp(white, daylight);
  for (const { light, base } of nightLights.ui) light.intensity = base * (0.35 + 0.65 * daylight);
  if (clouds) clouds.group_.visible = daylight > 0.35;
}

function playerFeet() {
  const p = player.camera_.position;
  return { x: p.x, z: p.z, y: p.y - 1.6 };
}

function checkSafe(now) {
  if (now < night.safeAt) return night.safe;
  night.safeAt = now + 250;
  const p = player.camera_.position;
  const x = Math.round(p.x);
  const z = Math.round(p.z);
  night.safe = sheltered((a, b, c) => voxels.IsSolidAt(a, b, c), x, feetBlock(p.y), z);
  if (night.safe && !night.grab) night.safeSpot = p.clone();
  return night.safe;
}

function groundUnder(x, z, fallback) {
  const g = voxels.GroundAt(Math.round(x), Math.round(z));
  if (g == null) return fallback;
  return Math.max(g, voxel_block_builder.OCEAN_LEVEL - 1) + 0.5;
}

function spawnBug(kind) {
  const feet = playerFeet();
  for (let tries = 0; tries < 16; tries++) {
    const far = tries < 10 ? COME_FROM : COME_FROM * 0.6;
    const angle = rnd() * Math.PI * 2;
    const x = feet.x + Math.cos(angle) * far;
    const z = feet.z + Math.sin(angle) * far;
    const ground = groundUnder(x, z, null);
    if (ground == null) continue;
    const y = BUGS[kind].flies ? flyHeight(ground, feet.y, COME_FROM) : ground;
    const design = kind === 'boss' ? randomBoss(rnd) : null;
    const model = design ? makeBossBug(design) : kind === 'spider' ? makeSpider() : kind === 'dragon' ? makeDragon() : makeCaterpillar();
    model.segs.forEach(seg => seg.position.set(x, y, z));
    renderer.scene_.add(model.group);
    const bug = { kind, model, name: design ? bossName(design) : '', x, z, y, spin: angle, heading: angle + Math.PI, t: rnd() * 10, state: 'come', fade: 0, hp: kind === 'boss' ? 6 : kind === 'dragon' ? 4 : kind === 'spider' ? 3 : 2, nextWeb: 0 };
    placeBug(bug, 0);
    night.bugs.push(bug);
    return true;
  }
  return false;
}

// Put the bug's meshes where it is. The caterpillar's body blocks follow the head like a chain.
function placeBug(bug, dt) {
  const m = bug.model;
  const size = bug.state === 'leave' ? Math.max(0.01, 1 - bug.fade) : Math.min(1, bug.fade + 0.01);
  const base = m.base ?? (bug.kind === 'spider' ? 1.3 : 1.25);
  const lift = (m.lift || 0) * base * size;
  m.lead.position.set(bug.x, bug.y + lift, bug.z);
  m.lead.rotation.y = bug.heading - Math.PI / 2;
  m.lead.scale.setScalar(base * size);
  for (let i = 1; i < m.segs.length; i++) {
    const seg = m.segs[i];
    const ahead = m.segs[i - 1].position;
    const dx = seg.position.x - ahead.x;
    const dz = seg.position.z - ahead.z;
    const far = Math.hypot(dx, dz) || 1;
    const gap = (m.gaps?.[i] ?? m.gap) * size;
    if (far > gap) {
      seg.position.x = ahead.x + (dx / far) * gap;
      seg.position.z = ahead.z + (dz / far) * gap;
    }
    const y = groundUnder(seg.position.x, seg.position.z, seg.position.y - lift) + lift;
    seg.position.y += (y - seg.position.y) * Math.min(1, dt * 8 || 1);
    seg.rotation.y = Math.atan2(-dx, -dz) - Math.PI / 2;
    seg.scale.setScalar(base * size);
  }
}

function stepBugs(dt, now) {
  const sky = night.sky;
  const feet = playerFeet();
  const paused = quest.open || questionHolding();
  if (sky.bugs && !bugsOff) {
    const into = sky.phase === 'night' ? NIGHT - sky.left : 0;
    // Two bugs the first night, one more each night after. Fewer on a low-power device.
    nightBugs(sky.night).slice(0, lowGpu ? 5 : MAX_BUGS).forEach(({ kind, delay }, i) => {
      const key = `${sky.night}:${i}`;
      if (!night.spawned.has(key) && into >= delay && spawnBug(kind)) night.spawned.add(key);
    });
  }
  // A lit lantern, or the shield after waking up, keeps the bugs off just like a house: they circle at a distance.
  const safe = checkSafe(now) || powers.lantern === 'lit' || now < night.shieldUntil;
  for (let i = night.bugs.length - 1; i >= 0; i--) {
    const bug = night.bugs[i];
    const rule = BUGS[bug.kind];
    bug.t += dt;
    if (!sky.bugs && bug.state === 'come') bug.state = 'leave';
    let pace = 0;
    if (bug.state === 'come' && !paused && !night.grab) {
      bug.spin += dt * 0.25;
      const step = stepToward(bug, bugTarget(bug, feet, safe), rule.speed, dt);
      if (step.heading != null) bug.heading = step.heading;
      pace = Math.hypot(step.x - bug.x, step.z - bug.z) / Math.max(dt, 1e-4) / rule.speed;
      bug.x = step.x;
      bug.z = step.z;
      // While circling a safe player, turn to face them.
      if (safe && step.far < 0.5) bug.heading = Math.atan2(feet.x - bug.x, feet.z - bug.z);
      bug.fade = Math.min(1, bug.fade + dt / 1.2);
      if (!player.waiting_ && canGrab(bug, feet, safe, rule.reach * 1.3)) startGrab(bug);
      // Up high where it can't reach: the spider shoots a web instead.
      if (!player.waiting_ && !night.grab && now >= night.stuckUntil && bug.t >= bug.nextWeb && bug.fade >= 1 && canWeb(bug, feet, safe)) {
        shootWeb(bug);
        bug.nextWeb = bug.t + WEB.every;
      }
    } else if (bug.state === 'leave') {
      const away = stepToward(bug, { x: bug.x * 2 - feet.x, z: bug.z * 2 - feet.z }, rule.speed * 1.4, dt);
      if (away.heading != null) bug.heading = away.heading;
      bug.x = away.x;
      bug.z = away.z;
      pace = 1.4;
      bug.fade = Math.min(1, bug.fade + dt / 2.5);
      if (bug.fade >= 1) {
        dropBug(renderer.scene_, bug.model);
        night.bugs.splice(i, 1);
        continue;
      }
    }
    const ground = groundUnder(bug.x, bug.z, bug.y);
    const height = !rule.flies ? ground
      : bug.state === 'leave' ? ground + 12
      : flyHeight(ground, feet.y, Math.hypot(feet.x - bug.x, feet.z - bug.z));
    bug.y += (height - bug.y) * Math.min(1, dt * (rule.flies ? 2.5 : 8));
    animateBug(bug.model, bug.t, Math.max(0.15, Math.min(1.4, pace)), night.grab?.bug === bug);
    placeBug(bug, dt);
  }
}

// The spider's webs. A web flies at the player; one that hits stops the flying, so they drop to the
// ground, and holds them still a moment, stuck in the web, where the bugs can reach them.
function shootWeb(bug) {
  const mesh = makeWeb();
  const web = { mesh, x: bug.x, y: bug.y + 2.2, z: bug.z, age: 0 };
  mesh.position.set(web.x, web.y, web.z);
  renderer.scene_.add(mesh);
  night.webs.push(web);
  blip(520, 0.18, 'triangle', 0.06);
}

function clearWebs() {
  for (const web of night.webs) renderer.scene_.remove(web.mesh);
  night.webs.length = 0;
}

function stepWebs(dt, now) {
  const paused = quest.open || questionHolding() || night.grab;
  const eye = player.camera_.position;
  for (let i = night.webs.length - 1; i >= 0; i--) {
    const web = night.webs[i];
    if (!paused) {
      web.age += dt;
      const next = stepWeb(web, { x: eye.x, y: eye.y - 0.5, z: eye.z }, dt);
      Object.assign(web, { x: next.x, y: next.y, z: next.z });
      web.mesh.position.set(web.x, web.y, web.z);
      web.mesh.lookAt(eye);
      web.mesh.rotateZ(web.age * 4);
      web.mesh.scale.setScalar(0.6 + Math.min(1, web.age * 2));
      if (next.hit && !player.waiting_) webbed(now);
      if (!next.hit && web.age < WEB.life) continue;
    } else if (!night.grab) continue;
    renderer.scene_.remove(web.mesh);
    night.webs.splice(i, 1);
  }
  if (night.stuckUntil && now >= night.stuckUntil) unstick();
}

function webbed(now) {
  if (night.stuckUntil > now) return;
  night.stuckUntil = now + WEB.stuck * 1000;
  player.flying = false;
  player.input.frozen = true;
  $('webbed').hidden = false;
  blip(300, 0.25, 'sawtooth', 0.06);
  note('🕸️ Splat! A spider web got you. Wiggle free!', 2.5);
  speakLine(LINES.webbed);
}

function unstick() {
  night.stuckUntil = 0;
  $('webbed').hidden = true;
  // A question card or a prize picker that opened meanwhile keeps the player still until it closes.
  if (!quest.open && tools.enabled) player.input.frozen = false;
}

// Caught: the camera is lifted to the bug's mouth, it munches, the screen goes dark, and the player
// wakes up back in the last safe spot (or where this visit started). That bug goes home for the night.
const grabLook = new THREE.Vector3();
const grabSpot = new THREE.Vector3();
function startGrab(bug) {
  if (night.grab) return;
  if (night.stuckUntil) unstick();
  clearWebs();
  night.grab = { bug, t: 0, from: player.camera_.position.clone(), fromQ: player.camera_.quaternion.clone(), said: false };
  bug.heading = Math.atan2(player.camera_.position.x - bug.x, player.camera_.position.z - bug.z);
  player.input.held = true;
  tools.enabled = false;
  renderer.uiScene_.visible = false;
  document.body.classList.add('grabbed');
  blip(140, 0.3, 'sawtooth', 0.08);
}

function stepGrab(dt) {
  const g = night.grab;
  if (!g) return;
  g.t += dt;
  const m = g.bug.model;
  m.group.updateMatrixWorld(true);
  m.mouth.getWorldPosition(grabSpot);
  m.face.getWorldPosition(grabLook);
  const cam = player.camera_;
  const k = Math.min(1, g.t / 0.45);
  const ease = k * k * (3 - 2 * k);
  const shake = reduced ? 0 : Math.sin(g.t * 30) * 0.05 * (g.t < 2 ? 1 : 0);
  cam.position.lerpVectors(g.from, grabSpot, ease);
  cam.position.y += shake;
  const lookQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(cam.position, grabLook, new THREE.Vector3(0, 1, 0)));
  cam.quaternion.copy(g.fromQ).slerp(lookQ, ease);
  if (g.t > 0.5 && !g.said) {
    g.said = true;
    $('munch').hidden = false;
    blip(220, 0.12, 'square', 0.07);
    setTimeout(() => blip(180, 0.12, 'square', 0.07), 260);
    setTimeout(() => blip(150, 0.16, 'square', 0.07), 520);
    speakLine(LINES[g.bug.kind]);
  }
  if (g.t > 2.1) $('fade').classList.add('on');
  if (g.t > 2.6) letGo();
}

function letGo() {
  const g = night.grab;
  night.grab = null;
  $('munch').hidden = true;
  g.bug.state = 'leave';
  g.bug.fade = 0.6;
  // Wake up back in the last shelter; with none, at the quiet spot near the start farthest from the bugs.
  const ring = Array.from({ length: 8 }, (_, i) => {
    const x = startSpot.x + Math.cos(i * Math.PI / 4) * WAKE_RING;
    const z = startSpot.z + Math.sin(i * Math.PI / 4) * WAKE_RING;
    const ground = voxels.GroundAt(Math.round(x), Math.round(z));
    return ground != null && ground > voxel_block_builder.OCEAN_LEVEL + 1 ? new THREE.Vector3(x, ground + 3, z) : null;
  }).filter(Boolean);
  const spot = respawnSpot(night.safeSpot, [startSpot, ...ring], night.bugs);
  night.shieldUntil = performance.now() + SHIELD * 1000;
  document.body.classList.add('shielded');
  player.input.held = false;
  renderer.uiScene_.visible = true;
  document.body.classList.remove('grabbed');
  player.Teleport(spot.clone());
  tools.enabled = !quest.open;
  note(`${g.bug.name || `The ${BUGS[g.bug.kind].label}`} let you go. 🛡️ You're safe for a moment: run inside a house!`, 4.5);
  setTimeout(() => $('fade').classList.remove('on'), 250);
}

// ---- The pet hedgehog (pet.mjs): trots behind the child, and at night rolls into the bugs.
const pet = { model: null, x: 0, z: 0, y: 0, heading: 0, t: 0, spin: 0, rest: 0, last: 0 };

function summonPet() {
  // A second hedgehog prize while one is here: the same one stays longer.
  pet.last = petLastNight(night.sky);
  if (pet.model) return;
  pet.model = makeHedgehog();
  renderer.scene_.add(pet.model.group);
  placePetBehind();
}

function placePetBehind() {
  const feet = playerFeet();
  pet.x = feet.x + Math.sin(player.Yaw) * PET.follow;
  pet.z = feet.z + Math.cos(player.Yaw) * PET.follow;
  pet.y = groundUnder(pet.x, pet.z, feet.y);
}

function petGoesHome() {
  renderer.scene_.remove(pet.model.group);
  pet.model = null;
  note(`${POWERS.hedgehog.icon} ${PET_LINES.bye}`, 5);
  // After the morning line, so the two do not talk over each other.
  setTimeout(() => speakLine(PET_LINES.bye), 2500);
}

function stepPet(dt) {
  if (!pet.model) return;
  if (nightsLeft(pet.last, night.sky) === 0) { petGoesHome(); return; }
  const feet = playerFeet();
  // Left far behind (flown off, or set down after a munch): it catches up at once.
  if (Math.hypot(pet.x - feet.x, pet.z - feet.z) > COME_FROM) placePetBehind();
  const paused = quest.open || questionHolding() || night.grab;
  pet.t += dt;
  pet.rest = Math.max(0, pet.rest - dt);
  let pace = 0;
  let rolling = false;
  if (!paused) {
    const prey = pet.rest > 0 ? null : petPrey(feet, night.bugs, (x, z) => groundUnder(x, z, feet.y));
    const goal = petGoal(pet, feet, prey);
    rolling = !!prey;
    if (goal.speed) {
      const step = stepToward(pet, goal, goal.speed, dt);
      if (step.heading != null) pet.heading = step.heading;
      pace = Math.hypot(step.x - pet.x, step.z - pet.z) / Math.max(dt, 1e-4) / PET.walk;
      pet.x = step.x;
      pet.z = step.z;
    } else pet.heading = Math.atan2(feet.x - pet.x, feet.z - pet.z);
    if (prey && Math.hypot(prey.x - pet.x, prey.z - pet.z) < PET.hit) bonk(prey);
  }
  if (rolling && !reduced) pet.spin += dt * PET.roll / 0.5;
  const ground = groundUnder(pet.x, pet.z, pet.y);
  pet.y += (ground - pet.y) * Math.min(1, dt * 10);
  const m = pet.model;
  m.lead.position.set(pet.x, pet.y, pet.z);
  m.lead.rotation.y = pet.heading - Math.PI / 2;
  animateHedgehog(m, pet.t, Math.max(0.2, Math.min(1.6, pace)), rolling, pet.spin);
}

function bonk(bug) {
  pet.rest = PET.rest;
  const back = knockBack(pet, bug);
  bug.x = back.x;
  bug.z = back.z;
  bug.hp -= 1;
  burst(new THREE.Vector3(bug.x, bug.y + 1, bug.z));
  blip(560, 0.12, 'triangle', 0.09);
  const name = bug.name || `the ${BUGS[bug.kind].label}`;
  if (bug.hp <= 0) {
    bug.state = 'leave';
    bug.fade = 0;
    note(`${POWERS.hedgehog.icon} Bonk! Your hedgehog sent ${name} home.`, 2.5);
  } else note(`${POWERS.hedgehog.icon} Bonk! Your hedgehog bumped ${name}.`, 2);
}

let lastPhase = 'day';
let lastWarn = false;
function stepNight(dt, now) {
  if (bugsOff) {
    // No night, but the days still go by, and each new one brings gift boxes back.
    const day = Math.floor(night.t / CYCLE);
    if (!quest.open) night.t += dt;
    if (Math.floor(night.t / CYCLE) > day) newDay();
    return;
  }
  if (!quest.open && !night.grab) night.t += dt;
  const sky = skyAt(night.t);
  night.sky = sky;
  applyDaylight(sky.daylight);
  if (sky.warn && sky.phase === 'day' && !lastWarn) {
    note('🌙 Night is coming. Build a house with a roof, and go inside!', 4.5);
    speakLine(LINES.warn);
  }
  if (sky.phase === 'night' && lastPhase !== 'night') {
    note('🌙 Night! The bugs are out. Stay inside!', 4);
    speakLine(LINES.night);
  }
  if (sky.phase === 'dawn' && lastPhase === 'night') {
    note('☀️ Good morning! The bugs went home.', 3.5);
    speakLine(LINES.morning);
    newDay();
  }
  lastWarn = sky.warn && sky.phase === 'day';
  lastPhase = sky.phase;
  stepBugs(dt, now);
  stepPet(dt);
  stepWebs(dt, now);
  stepGrab(dt);
  paintSky();
}

let lastSky = '';
function paintSky() {
  const sky = night.sky;
  const el = $('sky');
  const show = sky.warn || sky.phase !== 'day';
  let text = '';
  let icon = '🌙';
  let kind = 'night';
  const shield = night.shieldUntil - performance.now();
  if (shield <= 0 && night.shieldUntil) { night.shieldUntil = 0; document.body.classList.remove('shielded'); }
  if (show) {
    if (shield > 0 && !night.safe) { icon = '🛡️'; text = `Safe for ${Math.ceil(shield / 1000)}s · run to a house!`; kind = 'safe'; }
    else if (night.safe) { icon = '🏠'; text = sky.phase === 'dawn' ? 'Morning is coming' : 'Safe inside'; kind = 'safe'; }
    else if (powers.lantern === 'lit') { icon = POWERS.lantern.icon; text = 'The lantern keeps the bugs away'; kind = 'safe'; }
    else if (sky.phase === 'day') text = 'Night is coming';
    else if (sky.phase === 'dawn') { icon = '☀️'; text = 'Morning is coming'; kind = ''; }
    else text = 'Go inside!';
  }
  const key = `${show}|${icon}|${text}|${kind}`;
  if (key === lastSky) return;
  lastSky = key;
  el.hidden = !show;
  el.className = `pill ${kind}`;
  $('skyIcon').textContent = icon;
  $('skyText').textContent = text;
}

// ---- Input: keys, mouse, touch, and the controller all fill player.input.
const keys = new Set();
addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement) return;
  if (quest.open) {
    if (event.code === 'ArrowLeft' || event.code === 'ArrowUp') { setFocus(quest.focus - 1); event.preventDefault(); }
    else if (event.code === 'ArrowRight' || event.code === 'ArrowDown') { setFocus(quest.focus + 1); event.preventDefault(); }
    else if (event.code === 'Escape') { if (!quest.pending) closeCard(); }
    return;
  }
  keys.add(event.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) return;
  if (event.code === 'KeyE' || event.code === 'Enter') act(null);
  else if (event.code === 'KeyQ' || event.code === 'Tab') { event.preventDefault(); setMode(tools.Mode === 'dig' ? 'build' : 'dig'); }
  else if (event.code === 'BracketLeft') ui.CycleBuildIcon_(-1);
  else if (event.code === 'BracketRight') ui.CycleBuildIcon_(1);
  else if (/^Digit[0-9]$/.test(event.code)) ui.Select(+event.code.slice(5));
});
addEventListener('keyup', event => keys.delete(event.code));
addEventListener('blur', () => keys.clear());
view.addEventListener('wheel', event => { event.preventDefault(); ui.CycleBuildIcon_(event.deltaY > 0 ? 1 : -1); }, { passive: false });
// Over the block bar, the mouse wheel scrolls it sideways.
$('bar').addEventListener('wheel', event => {
  if (!event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  event.preventDefault();
  $('bar').scrollLeft += event.deltaY;
}, { passive: false });

function ndcOf(event) {
  const rect = renderer.threejs_.domElement.getBoundingClientRect();
  return { x: ((event.clientX - rect.left) / rect.width) * 2 - 1, y: -((event.clientY - rect.top) / rect.height) * 2 + 1 };
}

// Tapping or clicking the gift box opens it from a few steps away.
const pickRay = new THREE.Raycaster();
function tappedChest(ndc) {
  if (!quest.chest || !asking()) return false;
  pickRay.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), renderer.camera_);
  const hit = pickRay.intersectObject(quest.chest.box)[0];
  if (!hit || hit.distance > 8) return false;
  quest.awayFromChest = true;
  openCard();
  return true;
}

// Hits earn stars, while bugs can still grab and munch the player between attacks.
let lastAttack = -Infinity;
function attackBug(weapon) {
  const now = performance.now();
  const cooldown = weapon === 'bow' ? 850 : 550;
  if (now - lastAttack < cooldown) return;
  lastAttack = now;
  tools.SwingSword();
  blip(weapon === 'bow' ? 650 : 430, 0.13, 'triangle', 0.1);
  const p = playerFeet();
  const fx = -Math.sin(player.Yaw), fz = -Math.cos(player.Yaw);
  const reach = weapon === 'bow' ? 24 : 4;
  let target = null, nearest = Infinity;
  for (const bug of night.bugs) {
    if (bug.state !== 'come') continue;
    const dx = bug.x - p.x, dz = bug.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > reach || dist < 0.1 || (dx * fx + dz * fz) / dist < (weapon === 'bow' ? 0.94 : 0.55)) continue;
    if (dist < nearest) { target = bug; nearest = dist; }
  }
  if (!target) return;
  const damage = weapon === 'sword' && powers.strength > 0 ? 3 : 1;
  target.hp -= damage;
  combatStars += damage;
  burst(new THREE.Vector3(target.x, target.y + 1, target.z));
  blip(820, 0.17, 'sine', 0.1);
  note(`⭐ +${damage} star${damage === 1 ? '' : 's'}! ${target.hp > 0 ? 'Hit again!' : 'Bug defeated!'}`, 2);
  if (target.hp <= 0) {
    target.state = 'leave'; target.fade = 0;
    combatStars += target.kind === 'boss' ? 10 : 3;
    if (target.kind === 'boss') {
      pickReward(allRewards().filter(r => !bugsOff || !NIGHT_ONLY.includes(r.id)), '🏆 Boss defeated! Choose any reward!', grantPrize);
    }
  }
  saveDirty = true;
  paintHud();
}

function act(ndc) {
  if (friend.loading || quest.open || questionHolding() || night.grab) return;
  if (tappedChest(ndc || { x: 0, y: 0 })) return;
  if (tools.Mode === 'sword' || tools.Mode === 'bow') { attackBug(tools.Mode); return; }
  if (tools.Mode === 'build' && ui.Kit) { placeKit(ui.Kit, ndc); return; }
  tools.Act(ndc);
}

// ---- Prizes: build kits go down with one tap, power-ups run for a while.
// A kit is built facing the way the child looks, starting at the spot tapped.
function placeKit(id, ndc) {
  const target = tools.FindTarget_(ndc);
  if (!target || !target.side) return;
  const facing = facingFromYaw(player.Yaw);
  const cells = kitCells(id).map(c => ({ pos: kitToWorld(c, target.side, facing), type: c.type }));
  if (cells.some(c => c.type && player.Overlaps(...c.pos))) {
    note(TOO_CLOSE, 2.5);
    speakLine(TOO_CLOSE);
    return;
  }
  for (const { pos, type } of cells) {
    if (type) voxels.PlaceVoxel(pos, type);
    else if (voxels.VoxelTypeAt(...pos)) voxels.DigVoxel(pos);
  }
  ui.UseKit();
  blip(520, 0.07);
  setTimeout(() => blip(700, 0.1, 'sine', 0.1), 90);
  burst(new THREE.Vector3(...target.side).add(new THREE.Vector3(0, 1, 0)));
  saveDirty = true;
}

// Seconds left on super jump and super speed. The lantern is held until night, then lit all night.
const powers = { jump: 0, speed: 0, strength: 0, lantern: 'off' };   // lantern: 'off' | 'held' | 'lit'
function powerUp(id) {
  if (id === 'hedgehog') summonPet();
  else if (id === 'lantern') powers.lantern = night.sky?.phase === 'night' ? 'lit' : 'held';
  else powers[id] = POWERS[id].seconds;
}

function stepPowers(dt) {
  const paused = quest.open || questionHolding() || night.grab;
  if (!paused) {
    powers.jump = Math.max(0, powers.jump - dt);
    powers.speed = Math.max(0, powers.speed - dt);
    powers.strength = Math.max(0, powers.strength - dt);
  }
  const phase = night.sky?.phase;
  if (powers.lantern === 'held' && phase === 'night') powers.lantern = 'lit';
  else if (powers.lantern === 'lit' && phase !== 'night') powers.lantern = 'off';
  Object.assign(player.boost, boosts(powers));
  paintPowers();
}

let lastPowers = '';
function paintPowers() {
  const parts = [];
  // A lit lantern shows in the night pill instead.
  if (powers.lantern === 'held') parts.push(`${POWERS.lantern.icon} Lantern for tonight`);
  if (powers.jump > 0) parts.push(`${POWERS.jump.icon} ${Math.ceil(powers.jump)}`);
  if (powers.speed > 0) parts.push(`${POWERS.speed.icon} ${Math.ceil(powers.speed)}`);
  if (pet.model) {
    const left = nightsLeft(pet.last, night.sky);
    parts.push(`${POWERS.hedgehog.icon} ${left} night${left === 1 ? '' : 's'}`);
  }
  const text = parts.join(' · ');
  if (text === lastPowers) return;
  lastPowers = text;
  $('powers').hidden = !text;
  $('powersText').textContent = text;
}

function capture(el, id) {
  try { el.setPointerCapture(id); } catch { /* the pointer already ended */ }
}

const drags = new Map();
const canvas = renderer.threejs_.domElement;
canvas.addEventListener('pointerdown', event => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  capture(canvas, event.pointerId);
  drags.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: 0, t: performance.now(), type: event.pointerType });
});
canvas.addEventListener('pointermove', event => {
  if (event.pointerType === 'mouse') {
    usingPad = false;
    tools.aim = ndcOf(event);
  }
  const d = drags.get(event.pointerId);
  if (!d) return;
  const dx = event.clientX - d.x;
  const dy = event.clientY - d.y;
  d.moved += Math.abs(dx) + Math.abs(dy);
  d.x = event.clientX;
  d.y = event.clientY;
  if (d.moved > 8 && !quest.open) {
    const rate = d.type === 'mouse' ? 0.0045 : 0.0065;
    player.input.lookX += dx * rate;
    player.input.lookY += dy * rate;
  }
});
function endDrag(event) {
  const d = drags.get(event.pointerId);
  if (!d) return;
  drags.delete(event.pointerId);
  if (event.type !== 'pointerup') return;
  if (d.moved <= 10 && performance.now() - d.t < 450) act(ndcOf(event));
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') tools.aim = null; });
canvas.addEventListener('contextmenu', event => event.preventDefault());

// Thumb stick for phones and tablets.
const stick = { id: null, x: 0, z: 0 };
const stickEl = $('stick');
function stickMove(event) {
  const rect = stickEl.getBoundingClientRect();
  const r = rect.width / 2;
  let x = (event.clientX - rect.left - r) / r;
  let y = (event.clientY - rect.top - r) / r;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  stick.x = x;
  stick.z = -y;
  $('knob').style.transform = `translate(${x * r * 0.6}px, ${y * r * 0.6}px)`;
}
stickEl.addEventListener('pointerdown', event => {
  stick.id = event.pointerId;
  capture(stickEl, event.pointerId);
  stickMove(event);
});
stickEl.addEventListener('pointermove', event => { if (event.pointerId === stick.id) stickMove(event); });
function stickEnd(event) {
  if (event.pointerId !== stick.id) return;
  stick.id = null;
  stick.x = stick.z = 0;
  $('knob').style.transform = '';
}
stickEl.addEventListener('pointerup', stickEnd);
stickEl.addEventListener('pointercancel', stickEnd);

let jumpHeld = false;
let descendHeld = false;
const jumpEl = $('jump');
const descendEl = $('descend');
descendEl.addEventListener('pointerdown', event => { event.preventDefault(); descendHeld = true; });
['pointerup', 'pointercancel', 'pointerleave'].forEach(type => descendEl.addEventListener(type, () => { descendHeld = false; }));
addEventListener('blur', () => { jumpHeld = descendHeld = false; });
jumpEl.addEventListener('pointerdown', event => { event.preventDefault(); jumpHeld = true; });
['pointerup', 'pointercancel', 'pointerleave'].forEach(type => jumpEl.addEventListener(type, () => { jumpHeld = false; }));

// The controller. Same layout as every Little Sprouts game: left stick or d-pad moves, the right
// stick looks, and A or the right trigger acts (build, dig, open, pick). B, Y, and Start stay with
// the host page (back, hear it again, next). Extra for this world: X jumps, the shoulders change
// the block, and the left trigger switches build and dig. lib/pad.js leaves this frame alone.
const padWas = { action: false, x: false, lb: false, rb: false, lt: false, menuDir: '' };
let usingPad = false;
let menuRepeat = 0;
function padInput(dt) {
  let raw = null;
  for (const candidate of navigator.getGamepads?.() || []) if (candidate) raw = candidate;
  document.body.classList.toggle('pad', !!raw && usingPad);
  if (!raw) {
    padWas.action = padWas.x = padWas.lb = padWas.rb = padWas.lt = false;
    return { moveX: 0, moveZ: 0, jump: false };
  }
  const pad = readPad(raw);
  const action = actionDown(pad, padWas.action);
  const fresh = action && !padWas.action;
  padWas.action = action;
  const jump = held(pad.x, padWas.x);
  padWas.x = jump;
  const lb = held(pad.lb, padWas.lb);
  const rb = held(pad.rb, padWas.rb);
  const lt = held(pad.lt, padWas.lt);
  const freshLb = lb && !padWas.lb;
  const freshRb = rb && !padWas.rb;
  const freshLt = lt && !padWas.lt;
  padWas.lb = lb; padWas.rb = rb; padWas.lt = lt;
  const dirs = moveDirs(pad);
  const any = fresh || jump || lb || rb || lt || dirs.x || dirs.y || axisDir(pad.rx) || axisDir(pad.ry);
  if (any && !usingPad) {
    usingPad = true;
    tools.aim = null;
  }

  if (quest.open) {
    const key = `${dirs.x}${dirs.y}`;
    const now = performance.now();
    if ((dirs.x || dirs.y) && (key !== padWas.menuDir || now >= menuRepeat)) {
      const buttons = cardButtons();
      const rects = buttons.map(b => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
      setFocus(nextIndex(rects, quest.focus, dirs));
      menuRepeat = now + 240;
    }
    padWas.menuDir = key;
    if (fresh) cardButtons()[quest.focus]?.click();
    return { moveX: 0, moveZ: 0, jump: false };
  }

  if (freshLb && !player.flying) ui.CycleBuildIcon_(-1);
  if (freshRb) ui.CycleBuildIcon_(1);
  if (freshLt) setMode(tools.Mode === 'dig' ? 'build' : 'dig');
  if (fresh) act(null);

  const look = 2.6 * dt;
  if (axisDir(pad.rx, 0.18)) player.input.lookX += pad.rx * look;
  if (axisDir(pad.ry, 0.18)) player.input.lookY += pad.ry * look * 0.8;
  const stickX = axisDir(pad.lx, 0.2) ? pad.lx : 0;
  const stickY = axisDir(pad.ly, 0.2) ? pad.ly : 0;
  return {
    moveX: pad.left || pad.right ? dirs.x : stickX,
    moveZ: pad.up || pad.down ? -dirs.y : -stickY,
    jump,
    descend: lb
  };
}

function gatherInput(dt) {
  const pad = padInput(dt);
  const k = code => (keys.has(code) ? 1 : 0);
  const kx = k('KeyD') - k('KeyA');
  const kz = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown');
  const turn = k('ArrowRight') - k('ArrowLeft');
  if (turn) player.input.lookX += turn * 2.2 * dt;
  let mx = kx + stick.x + pad.moveX;
  let mz = kz + stick.z + pad.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const holding = questionHolding();
  player.input.moveX = holding ? 0 : mx;
  player.input.moveZ = holding ? 0 : mz;
  player.input.jump = !holding && (keys.has('Space') || jumpHeld || pad.jump);
  player.input.descend = !holding && (keys.has('ShiftLeft') || keys.has('ShiftRight') || descendHeld || !!pad.descend);
  document.body.classList.toggle('flying', player.flying);
  jumpEl.classList.toggle('on', player.flying);
  if (!player.flying) descendHeld = false;
}

// In group Free Build the host is the only authority for edits and snapshots.
const knownBlock = type => ALL_TYPES.includes(type);
let collector = worldCollector(), editQueue = [], friendSpot = null;
const myBuddy = buddyKind();
const remotes = new Map();
let sendAt = 0, stillAt = 0, friendSkyAt = 0, lastSent = '';
const feet = new THREE.Vector3();

const link = makeWorldFriends({
  game: 'blocks',
  update(room) {
    friend.peer = !!room.others.length;
    paintFriend(room);
  },
  admit({ role }) {
    if (friend.ownWorld && started) save();
    friend.role = role;
    if (role === 'guest') {
      friend.ownWorld = false;
      friend.loading = true;
      collector = worldCollector();
      editQueue = [];
      friendSpot = null;
    }
    soloInventory = { unlocked: ui.Unlocked, selected: ui.Selected, kits: ui.Kits };
    if (quest.open) closeCard();
    clearChest();
    ui.UseInventory({ unlocked: ALL_TYPES.filter(type => !type.endsWith('_top') && !type.startsWith('door_open')),
      selected: soloInventory.selected, kits: [] });
    note('Free build with friends. Your learning progress stays yours.', 4);
  },
  arrived({ id }) {
    link.send({ t: 'hi', buddy: myBuddy, gear: buddyGear(myBuddy) }, id);
    lastSent = '';
    if (friend.role !== 'host') return;
    const p = player.camera_.position;
    link.send({ t: 'sky', at: night.t }, id);
    link.send({ t: 'spot', p: [p.x, p.y, p.z] }, id);
    // The ordered connection delivers this snapshot before subsequent commits.
    for (const part of worldParts(voxels.Edits, 128)) link.send(part, id);
  },
  departed({ id }) { dropFriend(id); },
  leave({ role }) {
    friend.role = 'solo';
    if (role === 'guest') leaveFriendWorld();
    const inventory = soloInventory;
    soloInventory = null;
    if (inventory) ui.UseInventory(inventory);
  },
  receive(msg, peer) {
    if (msg.t === 'hi') {
      const previous = remotes.get(peer.id);
      dropFriend(peer.id);
      const model = makeBuddy(THREE, BUDDIES.includes(msg.buddy) ? msg.buddy : 'fox', {
        gear: typeof msg.gear === 'string' ? msg.gear.slice(0, 160) : '',
      });
      model.group.scale.setScalar(1.25);
      model.group.visible = false;
      renderer.scene_.add(model.group);
      remotes.set(peer.id, { model, aim: previous?.aim, time: 0 });
    } else if (msg.t === 'me') {
      const p = readSpot(msg.p), remote = remotes.get(peer.id);
      if (p && remote) remote.aim = { p, yaw: Number.isFinite(msg.yaw) ? msg.yaw : 0 };
    } else if (msg.t === 'ed' && friend.role === 'host') {
      const e = readEdit(msg.k, msg.v, knownBlock);
      if (!e) return;
      voxels.ApplyEdit(e.pos, e.type);
      link.send({ t: 'commit', k: msg.k, v: e.type });
    } else if (msg.t === 'commit' && peer.seat === 0 && friend.role === 'guest') {
      const e = readEdit(msg.k, msg.v, knownBlock);
      if (!e) return;
      if (friend.loading) editQueue.push(e);
      else voxels.ApplyEdit(e.pos, e.type);
    } else if (peer.seat === 0 && friend.role === 'guest') {
      if (msg.t === 'world' && friend.loading) {
        const edits = collector.add(msg, knownBlock);
        if (edits) joinFriendWorld(edits, link.state.others.length);
      } else if (msg.t === 'spot' && friend.loading) friendSpot = readSpot(msg.p);
      else if (msg.t === 'sky' && Number.isFinite(msg.at) && Math.abs(night.t - msg.at) > 1.5) night.t = Math.max(0, msg.at);
    }
  },
});

function joinFriendWorld(edits, count) {
  voxels.ResetEdits(edits);
  editQueue.splice(0).forEach(e => voxels.ApplyEdit(e.pos, e.type));
  friend.loading = false;
  const spread = 1 + count * .5;
  const at = friendSpot ? new THREE.Vector3(friendSpot[0] + spread, friendSpot[1] + .5, friendSpot[2] + spread)
    : player.camera_.position.clone();
  player.Teleport(at);
  if (night.grab) letGo();
  note('You are in your friend’s world. Build together!', 3.5);
}

function leaveFriendWorld() {
  if (friend.ownWorld) return;
  friend.loading = false;
  editQueue = [];
  const own = readOwnSave();
  voxels.ResetEdits(own?.edits || []);
  player.Teleport(own?.pos ? new THREE.Vector3(...own.pos) : startSpot.clone());
  friend.ownWorld = true;
  if (new URLSearchParams(location.search).has('room')) history.replaceState(null, '', location.pathname);
  note('You are back in your own world.', 3.5);
}

function dropFriend(id) {
  const remote = remotes.get(id);
  if (!remote) return;
  renderer.scene_.remove(remote.model.group);
  remote.model.dispose?.();
  remotes.delete(id);
}

function stepFriend(dt) {
  if (!friend.peer) return;
  for (const remote of remotes.values()) {
    if (!remote.aim) continue;
    const { model, aim } = remote, g = model.group;
    feet.set(aim.p[0], aim.p[1] - 1.6, aim.p[2]);
    if (!g.visible) g.position.copy(feet);
    g.visible = true;
    const away = Math.hypot(feet.x - g.position.x, feet.z - g.position.z);
    g.position.lerp(feet, Math.min(1, dt * 10));
    const turn = aim.yaw + Math.PI - g.rotation.y;
    g.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 10);
    remote.time += dt;
    model.animate?.(dt, Math.min(1, away * 4), remote.time);
  }
  if (friend.loading) return;
  sendAt += dt;
  stillAt += dt;
  friendSkyAt += dt;
  const p = player.camera_.position;
  const me = { t: 'me', p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], yaw: +player.Yaw.toFixed(2) };
  const key = `${me.p}|${me.yaw}`;
  if ((sendAt >= SEND_EVERY && key !== lastSent) || stillAt >= STILL_EVERY) {
    link.send(me);
    lastSent = key;
    sendAt = stillAt = 0;
  }
  if (friend.role === 'host' && friendSkyAt >= SKY_EVERY) {
    friendSkyAt = 0;
    link.send({ t: 'sky', at: night.t });
  }
}

voxels.onChange = (pos, type) => {
  if (!friend.peer || friend.loading) return;
  const edit = { k: pos.join('.'), v: type };
  if (friend.role === 'host') link.send({ t: 'commit', ...edit });
  else link.send({ t: 'ed', ...edit }, link.state.host);
};

const paintFriend = mountWorldFriendControls({
  room: link, button: $('friend'), box: $('friendBox'), text: $('friendText'),
  row: $('friendBox').querySelector('.row'),
  beforeOpen() {
    if (!started || quest.open) { note('Close the question or wait for the meadow to finish loading.', 3); return false; }
    return true;
  },
});

// ---- Main loop.
let started = false;
let last = 0;
let needAt = 0;
// ---- Joining a friend: while the join card (lib/friend-panel.mjs) is up, the game holds still
// and goes quiet, so the only sound is the card's own (it talks to the other device by sound).
// The night clock, the bugs, power-ups, and gift boxes all wait. The friend link keeps going.
const joiningFriend = () => !!document.querySelector('[data-friend-panel]');
let joinHold = false;
function holdForJoin(on) {
  if (on === joinHold) return;
  joinHold = on;
  if (on) {
    try { sproutsVoice?.stop?.(); } catch { /* nothing playing */ }
    try { speechSynthesis.cancel(); } catch { /* no voice here */ }
    audio?.suspend?.().catch(() => {});
    keys.clear();
    jumpHeld = descendHeld = false;
    Object.assign(player.input, { moveX: 0, moveZ: 0, jump: false, descend: false, lookX: 0, lookY: 0 });
  } else {
    audio?.resume?.().catch(() => {});
  }
  // Inside Little Sprouts, the app stops talking too.
  send('hush', { on });
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = last ? Math.min(1 / 30, (now - last) / 1000) : 0;
  last = now;
  const joining = joiningFriend();
  holdForJoin(joining);
  if (!joining) gatherInput(dt);
  em.Update(dt);
  if (!started && !player.waiting_) {
    started = true;
    link.fromInvite();
    $('loading').hidden = true;
    send('ready');
    note(quest.free ? 'Free build.' : 'Walk to the glowing gift box.', 3);
  }
  if (started && joining) {
    stepFriend(dt);
  } else if (started) {
    stepNight(dt, now);
    stepPowers(dt);
    stepFriend(dt);
    stepQuest(dt);
    stepSparks(dt);
    paintHud();
    if (!solo && asking() && !quest.ask && now > needAt) {
      needAt = now + 1000;
      // In free build, ask the host for one more question past the usual count.
      send('need', quest.free ? { more: true } : undefined);
    }
  }
  renderer.Render();
}
requestAnimationFrame(frame);
setMode('build');
if (['localhost', '127.0.0.1'].includes(location.hostname)) globalThis.blockMeadow = { quest, player, tools, voxels, ui, save, night, powers, pet, mark, placeKit, friend, remotes, get link() { return link; } };
