// Plays Sprout Scamper in a real browser at phone and tablet sizes: the cards fit, the round buttons
// are on the screen, swipes, keys and a controller move the buddy, and a question works from gate to stars.
// Run from repository root: npm --prefix tools/browser run test:scamper
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const engine = process.env.SPEECH_BROWSER || 'chromium';
const port = '4194';
const origin = `http://127.0.0.1:${port}`;
const folder = fileURLToPath(new URL('./artifacts/', import.meta.url));
mkdirSync(folder, { recursive: true });
const server = spawn(process.execPath, ['server/serve.mjs'], {
  cwd: new URL('../../', import.meta.url), env: { ...process.env, PORT: port }, stdio: 'ignore',
});
const GAME = `${origin}/sidecars/sprout-scamper/index.html?debug`;
// A stand-in for the app around the game. It grades picks the way the app does and keeps every message.
const HOST = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style>
<iframe src="${GAME}"></iframe><script>
  const Q = { source: 'sprouts-sidecar', type: 'ask', prompt: 'How many strawberries? Count them!', round: 0, level: 1, sound: true, buddy: 'bunny',
    show: '<div class="countrow">' + '<span>🍓</span>'.repeat(4) + '</div>',
    choices: [{ label: '3', ok: false }, { label: '4', ok: true }, { label: '5', ok: false }] };
  window.heard = [];
  addEventListener('message', e => {
    const m = e.data;
    if (m?.source !== 'sprouts-sidecar') return;
    heard.push(m);
    const say = data => e.source.postMessage({ source: 'sprouts-sidecar', ...data }, '*');
    if (m.type === 'ready' || m.type === 'need') say(location.hash === '#arcade' ? { type: 'arcade', buddy: 'frog' } : Q);
    if (m.type === 'pick') { say({ type: 'mark', index: m.index, ok: !!Q.choices[m.index].ok }); if (Q.choices[m.index].ok) say(Q); }
  });
</script>`;
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small-phone', width: 360, height: 640 },
  { name: 'phone-sideways', width: 844, height: 390 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'tablet-sideways', width: 1180, height: 820 },
];

let browser;
const errors = [];
async function open(size, touch = true) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: touch, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  page.on('pageerror', error => errors.push(`${size.name}: ${error}`));
  await page.route('**/__host.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: HOST }));
  return { context, page };
}
const inside = (r, size, what) => assert.ok(r && r.x >= -1 && r.y >= -1 && r.x + r.width <= size.width + 1 && r.y + r.height <= size.height + 1, `${engine} ${size.name}: ${what} is off the screen: ${JSON.stringify(r)}`);
const apart = (a, b, size, what) => assert.ok(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1, `${engine} ${size.name}: ${what} overlap: ${JSON.stringify([a, b])}`);
const running = frame => frame.waitForFunction(() => window.__scamper?.phase === 'run');
/** Keep the path clear so a slow test machine cannot lose the run. */
const calm = frame => frame.evaluate(() => { const { run } = window.__scamper; run.obs = []; run.nextRow = 1e9; run.nextGift = 1e9; run.hearts = 3; });
const shot = (page, name) => page.screenshot({ path: `${folder}sprout-scamper-${engine}-${name}.png` });

async function ownPage(size) {
  const { context, page } = await open(size);
  await page.goto(GAME, { waitUntil: 'domcontentloaded' });
  await page.locator('#play:enabled').waitFor();
  await page.waitForTimeout(1200);
  const card = await page.locator('.card').boundingBox();
  inside(card, size, 'the start card');
  for (const id of ['#play', '#practice', '#paces']) inside(await page.locator(id).boundingBox(), size, id);
  apart(card, await page.locator('#paces').boundingBox(), size, 'the card and the pace buttons');
  await shot(page, `${size.name}-start`);

  // Build your boss: the card fits, a tap changes the boss, and it is kept for the next visit.
  await page.locator('#build').click();
  const builder = page.locator('#builder');
  await builder.waitFor();
  assert.equal(await page.locator('.card').isVisible(), false);
  inside(await builder.boundingBox(), size, 'the boss builder');
  assert.ok(await builder.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), `${engine} ${size.name}: the whole builder shows without scrolling`);
  for (const box of await builder.locator('button').evaluateAll(list => list.map(n => n.getBoundingClientRect().toJSON()))) {
    inside(box, size, 'a builder button');
    assert.ok(box.width >= 36 && box.height >= 40, `${engine} ${size.name}: builder buttons are big enough to tap: ${JSON.stringify(box)}`);
  }
  // Whole words, for early readers: no part name runs past its box.
  for (const what of await page.evaluate(() => [...document.querySelectorAll('.pick')].flatMap(row => Array.from({ length: 8 }, () => {
    row.lastElementChild.click();
    const el = row.querySelector('.what');
    return { text: el.textContent, wide: el.scrollWidth, box: el.clientWidth };
  })))) assert.ok(what.wide <= what.box, `${engine} ${size.name}: ${JSON.stringify(what)}`);
  await page.getByRole('button', { name: 'Shark' }).click();
  await page.getByRole('button', { name: 'Next Color' }).click();
  await page.waitForTimeout(700);
  await shot(page, `${size.name}-builder`);
  await page.locator('#done').click();
  assert.deepEqual(await page.evaluate(() => [window.__scamper.boss.head, JSON.parse(localStorage.getItem('sprouts-boss-v1')).color]), ['shark', 'teal']);
  assert.match(await page.locator('#description').textContent(), /Bitey Finn/);

  await page.locator('#play').click();
  await running(page);
  await page.waitForTimeout(900);
  await shot(page, `${size.name}-chase`);
  // A stretch of garden with a bit of everything, for the picture.
  await page.evaluate(() => {
    const { run } = window.__scamper;
    run.obs = []; run.drops = []; run.gifts = []; run.nextRow = 1e9; run.nextGift = 1e9; run.chase = 0;
    const at = run.distance + 9;
    const put = (kind, lane, d, look = 0, more = {}) => run.obs.push({ id: ++run.serial, kind, lane, at: at + d, look, born: 0, hit: false, ...more });
    put('low', -1, 9, 1); put('tall', 1, 12, 2); put('high', 0, 19); put('bed', -1, 22, 0, { len: 18, ramp: true }); put('pumpkin', 1, 40); put('low', 0, 34);
    for (let i = 0; i < 8; i++) run.drops.push({ id: ++run.serial, lane: 0, at: at + i * 1.6, y: 0.55, born: 0, taken: false });
    run.gifts.push({ id: ++run.serial, kind: 'bees', lane: 1, at: at + 4, y: 0.8, born: 0, taken: false });
  });
  await page.waitForTimeout(500);
  await shot(page, `${size.name}-run`);
  const pads = await page.locator('.vg-btn').evaluateAll(list => list.filter(n => getComputedStyle(n).display !== 'none').map(n => n.getBoundingClientRect().toJSON()));
  assert.equal(pads.length, 4, `${engine} ${size.name}: four round buttons show on a touch screen`);
  pads.forEach((r, i) => { inside(r, size, 'a round button'); pads.slice(i + 1).forEach(o => apart(r, o, size, 'two round buttons')); });
  assert.ok(pads.every(r => r.width >= 60), 'round buttons are big enough for small thumbs');

  // Swipes on the garden, then a round button.
  await calm(page);
  const lane = () => page.evaluate(() => window.__scamper.run.body.lane);
  const swipe = async (dx, dy) => {
    const x = size.width / 2, y = size.height * 0.45;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 3 }); await page.mouse.up();
  };
  await swipe(-40, 2);
  assert.equal(await lane(), -1, `${engine} ${size.name}: a swipe changes lanes once`);
  await swipe(40, 2);
  assert.equal(await lane(), 0);
  const count = k => page.evaluate(key => window.__scamper.run.stats[key], k);
  const slides = await count('slides');
  await swipe(0, 40);
  assert.equal(await count('slides'), slides + 1, 'a swipe down slides');
  await page.waitForFunction(() => window.__scamper.run.body.slide === 0);
  const jumps = await count('jumps');
  await swipe(0, -40);
  assert.equal(await count('jumps'), jumps + 1, 'a swipe up hops');
  const right = [...pads].sort((a, b) => a.x - b.x)[1];
  await page.touchscreen.tap(right.x + right.width / 2, right.y + right.height / 2);
  await page.waitForFunction(() => window.__scamper.run.body.lane === 1);
  assert.equal(await count('jumps'), jumps + 1, 'a tap on a round button is not a hop as well');
  await context.close();
}

async function learning(size) {
  const { context, page } = await open(size);
  await page.goto(`${origin}/__host.html`);
  const frame = page.frames().find(f => f !== page.mainFrame());
  await frame.locator('#play:enabled').waitFor();
  assert.equal(await frame.evaluate(() => window.__scamper.context), 'learning');
  await frame.locator('#play').click();
  await running(frame);
  await calm(frame);
  await frame.evaluate(() => { const { run } = window.__scamper; run.drops = []; run.nextGate = run.distance; run.hearts = 1; });
  await frame.locator('#question').waitFor({ state: 'visible' });
  const panel = await frame.locator('#question').boundingBox();
  inside(panel, size, 'the question');
  assert.equal(await frame.locator('.answer').count(), 3);
  assert.ok(await page.evaluate(() => heard.some(m => m.type === 'show' && /^Yes! /.test(m.cheer))), 'the app is told to say the question');
  // Closer, so the signs on the gates can be read, but nothing picked yet.
  await frame.evaluate(() => { const { run } = window.__scamper; run.distance = run.quiz.at - 13; });
  await page.waitForTimeout(1500);
  await shot(page, `${size.name}-question`);
  for (const pill of await frame.locator('.pill:visible').evaluateAll(list => list.map(n => n.getBoundingClientRect().toJSON()))) apart(panel, pill, size, 'the question and the numbers at the top');
  for (const box of await frame.locator('.answer').evaluateAll(list => list.map(n => n.getBoundingClientRect().toJSON()))) inside(box, size, 'an answer');
  for (const pad of await frame.locator('.vg-btn').evaluateAll(list => list.filter(n => getComputedStyle(n).display !== 'none').map(n => n.getBoundingClientRect().toJSON()))) apart(panel, pad, size, 'the question and a round button');
  // Slow machines draw only a few frames a second here, so skip most of the walk up to the gates.
  await frame.evaluate(() => { const { run } = window.__scamper; run.distance = Math.max(run.distance, run.quiz.at - 5.3); });
  await frame.waitForFunction(() => window.__scamper.run.v === 0);
  assert.equal(await page.evaluate(() => heard.filter(m => m.type === 'pick').length), 0, 'waiting never counts as an answer');

  const press = label => frame.locator('.answer', { hasText: label }).click();
  const closer = () => frame.evaluate(() => { const { run } = window.__scamper; run.distance = Math.max(run.distance, run.quiz.at - 1); });
  await press('3');
  await closer();
  await frame.waitForFunction(() => document.querySelectorAll('button.answer').length === 2);
  assert.equal(await frame.evaluate(() => window.__scamper.run.hearts), 1, 'a wrong gate costs no heart');
  await press('4');
  await closer();
  await frame.locator('#question').waitFor({ state: 'hidden' });
  assert.equal(await frame.evaluate(() => window.__scamper.run.hearts), 2, 'a right gate gives a heart');
  assert.deepEqual(await page.evaluate(() => heard.filter(m => m.type === 'pick').map(m => m.index)), [0, 1]);
  await shot(page, `${size.name}-right`);

  // Pause, go on, and finish the run.
  await frame.locator('#pause').click();
  inside(await frame.locator('.card').boundingBox(), size, 'the pause card');
  await frame.locator('#play').click();
  await running(frame);
  await frame.evaluate(() => {
    const { run } = window.__scamper;
    Object.assign(run, { hearts: 1, grace: 0, bubble: false, puff: 0, points: 486 });
    run.body.y = 0;
    for (const lane of [-1, 0, 1]) run.obs.push({ id: ++run.serial, kind: 'tall', lane, at: run.distance + 6, look: 0, born: 0, hit: false });
  });
  await frame.waitForFunction(() => window.__scamper.run.over);
  await page.waitForTimeout(1300);
  await shot(page, `${size.name}-munch`);
  await frame.waitForFunction(() => window.__scamper.phase === 'over');
  await page.waitForTimeout(1500);
  inside(await frame.locator('.card').boundingBox(), size, 'the end card');
  apart(await frame.locator('.card').boundingBox(), await frame.locator('#paces').boundingBox(), size, 'the end card and the pace buttons');
  await shot(page, `${size.name}-end`);
  // A new boss can be built from here too, and it comes back to the same card.
  await frame.locator('#build').click();
  await frame.getByRole('button', { name: 'Octopus' }).click();
  await frame.locator('#done').click();
  assert.equal(await frame.evaluate(() => window.__scamper.phase), 'over');
  assert.match(await frame.locator('#description').textContent(), /Inky Blob/);
  // Leaving in the middle of a question leaves nothing of it behind in the next run.
  await frame.locator('#play').click();
  await running(frame);
  await calm(frame);
  await frame.evaluate(() => { const { run } = window.__scamper; run.nextGate = run.distance; });
  await frame.locator('#question').waitFor({ state: 'visible' });
  await frame.locator('#pause').click();
  await frame.locator('#home').click();
  await frame.locator('#play').click();
  await running(frame);
  assert.equal(await frame.locator('.sign').count(), 0);
  assert.equal(await frame.locator('#question').isVisible(), false);
  await calm(frame);
  await frame.evaluate(() => { const { run } = window.__scamper; run.hearts = 1; run.grace = 0; for (const lane of [-1, 0, 1]) run.obs.push({ id: ++run.serial, kind: 'tall', lane, at: run.distance + 3, look: 0, born: 0, hit: false }); });
  await frame.waitForFunction(() => window.__scamper.phase === 'over');
  await frame.locator('#stars').click();
  await page.waitForFunction(() => heard.some(m => m.type === 'finish'));
  await context.close();
}

async function keysAndController() {
  const size = { name: 'computer', width: 1280, height: 720 };
  const { context, page } = await open(size, false);
  await page.addInitScript(() => {
    window.__pad = null;
    navigator.getGamepads = () => [window.__pad];
    window.press = (list = [], x = 0, y = 0) => {
      window.__pad = { id: 'Test pad', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [x, y, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: list.includes(i), touched: false, value: list.includes(i) ? 1 : 0 })) };
    };
  });
  await page.goto(GAME, { waitUntil: 'domcontentloaded' });
  await page.locator('#play:enabled').waitFor();
  await page.keyboard.press('Enter');
  await running(page);
  await calm(page);
  const run = key => page.evaluate(k => k.split('.').reduce((o, part) => o[part], window.__scamper.run), key);
  await page.keyboard.press('ArrowRight');
  assert.equal(await run('body.lane'), 1);
  await page.keyboard.press('a');
  assert.equal(await run('body.lane'), 0);
  await page.keyboard.press('Space');
  assert.equal(await run('stats.jumps'), 1);
  await page.waitForFunction(() => window.__scamper.run.body.y === 0 && window.__scamper.run.stats.jumps === 1);
  await page.keyboard.press('ArrowDown');
  assert.equal(await run('stats.slides'), 1);
  await page.keyboard.press('p');
  assert.equal(await page.evaluate(() => window.__scamper.phase), 'pause');
  await page.keyboard.press('p');
  await running(page);

  // The controller: hold the stick, and the buddy still moves one lane.
  const pad = async (list, x = 0, y = 0, ms = 500) => { await page.evaluate(([l, a, b]) => window.press(l, a, b), [list, x, y]); await page.waitForTimeout(ms); };
  await calm(page);
  await pad([]);
  await pad([], -1, 0, 900);
  assert.equal(await run('body.lane'), -1, 'a held stick moves one lane');
  await pad([]);
  const hops = await run('stats.jumps');
  await pad([0]);
  assert.equal(await run('stats.jumps'), hops + 1, 'A hops');
  await pad([], 0, 0, 1200);
  const slides = await run('stats.slides');
  await pad([2]);
  assert.equal(await run('stats.slides'), slides + 1, 'X slides');
  await pad([]);
  await pad([9]);
  await page.waitForFunction(() => window.__scamper.phase === 'pause');
  await pad([]);
  await pad([0]);
  await pad([]);
  await running(page);
  assert.equal(await run('stats.jumps'), hops + 1, 'the A that closes the pause card is not a hop');
  await shot(page, 'computer-run');
  // The start card opens on Start running, so A starts the run.
  await page.keyboard.press('p');
  await page.locator('#home').click();
  await pad([]);
  await pad([0]);
  await pad([]);
  await running(page);
  await context.close();
}

async function arcade() {
  const size = SIZES[0];
  const { context, page } = await open(size);
  await page.goto(`${origin}/__host.html#arcade`);
  const frame = page.frames().find(f => f !== page.mainFrame());
  await frame.locator('#play:enabled').waitFor();
  assert.equal(await frame.evaluate(() => window.__scamper.context), 'arcade');
  await frame.locator('#play').click();
  await running(frame);
  assert.equal(await frame.evaluate(() => window.__scamper.run.nextGate), Infinity);
  assert.equal(await page.evaluate(() => heard.filter(m => ['show', 'pick', 'progress'].includes(m.type)).length), 0, 'Arcade play sends no question progress');
  await context.close();
}

try {
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${origin}/healthz`).then(r => r.ok).catch(() => false)) break;
    if (i === 59) throw new Error('Test server did not start');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await ({ chromium, webkit }[engine]).launch({ headless: true, args: engine === 'chromium' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [] });
  const probe = await browser.newPage();
  const webgl = await probe.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  // How fast this machine draws, so a slow one is easy to tell from a stuck game.
  console.log(`${engine} frames in a second: ${await probe.evaluate(() => new Promise(done => { let n = 0; const t = performance.now(); (function f() { n++; performance.now() - t > 1000 ? done(n) : requestAnimationFrame(f); })(); }))}`);
  await probe.close();
  if (!webgl) console.log(`${engine} has no WebGL 2 on this machine: Sprout Scamper was not played in it.`);
  else {
    const jobs = [...SIZES.map(size => [`${size.name}: cards, buttons and swipes`, () => ownPage(size)]), ...SIZES.map(size => [`${size.name}: a question from gate to stars`, () => learning(size)]),
      ['keyboard and controller', keysAndController], ['Arcade play', arcade]];
    for (const [name, job] of jobs) { await job(); console.log(`${engine} ${name}`); }
    assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  server.kill();
}
