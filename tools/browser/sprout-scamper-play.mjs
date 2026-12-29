// Plays Sprout Scamper in a real browser at phone and tablet sizes: the cards fit, touch swipes, keys and
// a controller move the buddy, a question works from gate to stars, and swipes work inside the real app.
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

/**
 * Fingers on the glass, in page coordinates, on the page and through its frames. Chromium gets real touch
 * input, so the browser's own scrolling could take a finger away. WebKit's driver only taps, so there the
 * same pointer events are sent to whatever is under the finger.
 */
async function hands(context, page) {
  const down = new Map();
  if (engine === 'chromium') {
    const cdp = await context.newCDPSession(page);
    const tell = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, [x, y]]) => ({ id, x, y })) });
    return {
      async down(id, x, y) { down.set(id, [x, y]); await tell('touchStart'); },
      async move(id, x, y) { down.set(id, [x, y]); await tell('touchMove'); },
      async up(id) { down.delete(id); await tell(down.size ? 'touchMove' : 'touchEnd'); },
    };
  }
  const tell = (type, id) => page.evaluate(([kind, pointerId, [x, y]]) => {
    window.__held ||= new Map();
    if (kind === 'pointerdown') {
      let el = document.elementFromPoint(x, y), left = 0, top = 0;
      while (el?.tagName === 'IFRAME') {
        const box = el.getBoundingClientRect();
        left += box.left + el.clientLeft; top += box.top + el.clientTop;
        el = el.contentDocument.elementFromPoint(x - left, y - top);
      }
      window.__held.set(pointerId, { el, left, top });
    }
    const { el, left, top } = window.__held.get(pointerId);
    el.dispatchEvent(new el.ownerDocument.defaultView.PointerEvent(kind, { bubbles: true, cancelable: true, pointerId, pointerType: 'touch', isPrimary: pointerId === 1, clientX: x - left, clientY: y - top }));
  }, [type, id, down.get(id)]);
  return {
    async down(id, x, y) { down.set(id, [x, y]); await tell('pointerdown', id); },
    async move(id, x, y) { down.set(id, [x, y]); await tell('pointermove', id); },
    async up(id) { await tell('pointerup', id); down.delete(id); },
  };
}
/** Swipe from a point through each [dx, dy] in turn without lifting. steps: 1 is a flick. */
async function swipe(hand, x, y, legs, { steps = 4, id = 1 } = {}) {
  await hand.down(id, x, y);
  for (const [dx, dy] of legs) {
    for (let i = 1; i <= steps; i++) await hand.move(id, x + dx * i / steps, y + dy * i / steps);
    x += dx; y += dy;
  }
  await hand.up(id);
}
/** What the game made of it, once it has had a few frames to do too much. */
async function becomes(frame, want, what) {
  const now = () => frame.evaluate(() => { const { run } = window.__scamper; return { lane: run.body.lane, jumps: run.stats.jumps, slides: run.stats.slides }; });
  await frame.waitForFunction(w => { const { run } = window.__scamper; return (w.lane ?? run.body.lane) === run.body.lane && (w.jumps ?? 0) <= run.stats.jumps && (w.slides ?? 0) <= run.stats.slides; }, want, { timeout: 5000 }).catch(() => {});
  await frame.waitForTimeout(150);
  const got = await now();
  for (const [key, value] of Object.entries(want)) assert.equal(got[key], value, `${engine} ${what}: ${key} should be ${value}: ${JSON.stringify(got)}`);
}
const settled = frame => frame.waitForFunction(() => { const b = window.__scamper.run.body; return b.y === 0 && b.vy === 0 && b.slide === 0 && b.hop <= 0; });
const tally = frame => frame.evaluate(() => ({ jumps: window.__scamper.run.stats.jumps, slides: window.__scamper.run.stats.slides }));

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
  assert.equal(await page.locator('.vg-btn').count(), 0, `${engine} ${size.name}: no round buttons on the garden`);

  // Swipes with a real finger's length, from every part of the screen.
  await calm(page);
  const hand = await hands(context, page);
  const { width: w, height: h } = size;
  const at = `${size.name}`;
  const start = await tally(page);
  await swipe(hand, w * 0.6, h * 0.5, [[-120, 8]]);
  await becomes(page, { lane: -1, ...start }, `${at}, a long swipe left`);
  await swipe(hand, w * 0.3, h * 0.5, [[150, -10]], { steps: 12 });
  await becomes(page, { lane: 0, ...start }, `${at}, a long swipe right goes one lane, not two`);
  // Where the round buttons used to be: bottom left and bottom right.
  await swipe(hand, 50, h - 50, [[90, 0]]);
  await becomes(page, { lane: 1, ...start }, `${at}, a swipe from the bottom left corner`);
  await swipe(hand, w - 45, h - 50, [[-90, 0]], { steps: 1 });
  await becomes(page, { lane: 0, ...start }, `${at}, a flick from the bottom right corner`);
  await swipe(hand, w - 50, h - 50, [[4, -110]]);
  await becomes(page, { lane: 0, jumps: start.jumps + 1, slides: start.slides }, `${at}, a swipe up`);
  await settled(page);
  await swipe(hand, 60, h * 0.4, [[4, 110]]);
  await becomes(page, { lane: 0, jumps: start.jumps + 1, slides: start.slides + 1 }, `${at}, a swipe down`);
  await settled(page);
  // Over the numbers at the top.
  await swipe(hand, w * 0.4, 30, [[-80, 0]]);
  await becomes(page, { lane: -1 }, `${at}, a swipe over the numbers`);
  // Two moves in one touch: right, then up.
  await swipe(hand, w * 0.4, h * 0.7, [[70, 0], [3, -90]]);
  await becomes(page, { lane: 0, jumps: start.jumps + 2, slides: start.slides + 1 }, `${at}, right then up in one touch`);
  await settled(page);
  // A thumb resting on the glass does not get in the way of the other hand.
  await hand.down(1, 40, h - 60);
  await swipe(hand, w * 0.7, h * 0.5, [[-90, 0]], { id: 2 });
  await becomes(page, { lane: -1, jumps: start.jumps + 2 }, `${at}, a swipe while a thumb rests`);
  await hand.move(1, 70 + 40, h - 60);
  await hand.up(1);
  await becomes(page, { lane: 0, jumps: start.jumps + 2 }, `${at}, then the thumb swipes`);
  // A tap hops, and the pause button still pauses.
  await page.touchscreen.tap(w * 0.5, h * 0.6);
  await becomes(page, { lane: 0, jumps: start.jumps + 3 }, `${at}, a tap`);
  await page.locator('#pause').tap();
  assert.equal(await page.evaluate(() => window.__scamper.phase), 'pause');
  assert.match(await page.locator('#how').textContent(), /Swipe left or right/);
  assert.doesNotMatch(await page.locator('#how').textContent(), /button/);
  await context.close();
}

/** The app itself, with the game in the frame the app puts it in, while the app reads the question out. */
async function insideTheApp(size) {
  const { context, page } = await open(size);
  await context.addInitScript(() => {
    if (/sprout-scamper/.test(location.pathname)) { history.replaceState(null, '', location.pathname + '?debug'); return; }
    localStorage.setItem('sprouts-v1', JSON.stringify({ active: 0, sound: true, music: false, voice: 'af_heart', camera: false,
      profiles: [{ name: 'Swipe check', sprite: 'fox', stage: 'grade2', level: 1, rounds: 5, style: 'tap', words: ['see', 'can', 'the'], stars: 0 }] }));
    // A voice that starts and does not finish: play must go on while a question is read.
    Object.defineProperty(window, 'speechSynthesis', { value: { paused: false, getVoices: () => [], cancel() {}, resume() {}, speak(line) { setTimeout(() => line.onstart?.(), 20); } } });
    window.Worker = class { postMessage(m) { if (m.type === 'SYNTHESIZE') setTimeout(() => this.onmessage?.({ data: { type: 'ERROR', kind: 'miss', id: m.id } }), 50); } };
  });
  await page.goto(`${origin}/#play/sprout-scamper`);
  await page.locator('iframe.sidecar-frame').waitFor();
  const frame = await (await page.locator('iframe.sidecar-frame').elementHandle()).contentFrame();
  await frame.locator('#play:enabled').waitFor();
  assert.equal(await frame.evaluate(() => window.__scamper.context), 'learning');
  await frame.locator('#play').tap();
  await running(frame);
  await calm(frame);
  await frame.evaluate(() => { window.__scamper.run.nextGate = 1e9; });
  const box = await page.locator('iframe.sidecar-frame').boundingBox();
  const hand = await hands(context, page);
  const x = part => box.x + box.width * part, y = part => box.y + box.height * part;
  const start = await tally(frame);
  const what = `the app at ${size.name}`;
  await swipe(hand, x(0.5), y(0.6), [[-110, 5]]);
  await becomes(frame, { lane: -1, ...start }, `${what}, a swipe left`);
  await swipe(hand, x(0.12), y(0.93), [[120, 0]], { steps: 1 });
  await becomes(frame, { lane: 0, ...start }, `${what}, a flick right from the bottom corner`);
  await swipe(hand, x(0.4), y(0.8), [[80, 0], [0, -80]]);
  await becomes(frame, { lane: 1, jumps: start.jumps + 1, slides: start.slides }, `${what}, right then up in one touch`);
  await settled(frame);
  await swipe(hand, x(0.85), y(0.5), [[0, 90]]);
  await becomes(frame, { lane: 1, slides: start.slides + 1 }, `${what}, a swipe down`);
  assert.deepEqual(await page.evaluate(() => [scrollX, scrollY]), [0, 0], `${what} did not scroll`);
  // The question comes up and is read out. Swipes and taps on an answer both still work.
  await calm(frame);
  await frame.evaluate(() => { const { run } = window.__scamper; run.nextGate = run.distance; });
  await frame.locator('#question').waitFor({ state: 'visible' });
  await page.waitForTimeout(400);
  await swipe(hand, x(0.7), y(0.8), [[-90, 0]]);
  await becomes(frame, { lane: 0 }, `${what}, a swipe while the question is up`);
  await frame.evaluate(() => { const { run } = window.__scamper; run.distance = run.quiz.at - 13; run.quiz.touched = false; });
  await shot(page, `app-${size.name}`);
  await frame.locator('button.answer').first().tap();
  const picked = await frame.locator('button.answer').first().getAttribute('data-lane');
  await becomes(frame, { lane: Number(picked) }, `${what}, a tap on an answer`);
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
  // Slow machines draw only a few frames a second here, so skip most of the walk up to the gates.
  await frame.evaluate(() => { const { run } = window.__scamper; run.distance = Math.max(run.distance, run.quiz.at - 5.3); });
  await frame.waitForFunction(() => window.__scamper.run.v === 0);
  assert.equal(await page.evaluate(() => heard.filter(m => m.type === 'pick').length), 0, 'waiting never counts as an answer');

  // A swipe picks a lane from anywhere, even straight across the question, and starting on an answer.
  const hand = await hands(context, page);
  // Back to waiting, so the buddy is not through a gate before the next check.
  const wait = () => frame.evaluate(() => { const { run } = window.__scamper; run.distance = run.quiz.at - 5.3; run.quiz.touched = false; });
  await swipe(hand, size.width * 0.3, size.height * 0.85, [[100, 0]]);
  await becomes(frame, { lane: 1 }, `${size.name}, a swipe at the gates`);
  await wait();
  const last = await frame.locator('.answer').last().boundingBox();
  await swipe(hand, last.x + last.width / 2, last.y + last.height / 2, [[-100, 0]]);
  await becomes(frame, { lane: 0 }, `${size.name}, a swipe across the answers`);
  await wait();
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
    const jobs = [...SIZES.map(size => [`${size.name}: cards and swipes`, () => ownPage(size)]), ...SIZES.map(size => [`${size.name}: a question from gate to stars`, () => learning(size)]),
      ...[SIZES[0], SIZES[2], SIZES[3]].map(size => [`${size.name}: swipes inside the app`, () => insideTheApp(size)]),
      ['keyboard and controller', keysAndController], ['Arcade play', arcade]];
    for (const [name, job] of jobs) { await job(); console.log(`${engine} ${name}`); }
    assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  server.kill();
}
