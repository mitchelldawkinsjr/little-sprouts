// Actual shipped Paint Rivals selection in phone portrait and short landscape.
// Run from repository root: npm --prefix tools/browser run test:rivals
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { chromium, webkit, devices } from 'playwright';

const engine = process.env.SPEECH_BROWSER || 'chromium';
const port = '4193';
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/serve.mjs'], {
  cwd: new URL('../../', import.meta.url), env: { ...process.env, PORT: port }, stdio: 'ignore'
});
let browser;
try {
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${origin}/healthz`).then(r => r.ok).catch(() => false)) break;
    if (i === 59) throw new Error('Test server did not start');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await ({ chromium, webkit }[engine]).launch({ headless: true });
  const folder = resolve('tools/browser/artifacts');
  mkdirSync(folder, { recursive: true });
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const sizes = [
    { name: 'iphone-portrait', width: 390, height: 844 },
    { name: 'small-phone', width: 360, height: 640 },
    { name: 'iphone-landscape', width: 844, height: 390 },
  ];
  for (const size of sizes) {
    const context = await browser.newContext({
      ...iphone, viewport: { width: size.width, height: size.height }, serviceWorkers: 'block'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(`${origin}/sidecars/paint/rivals.html`, { waitUntil: 'domcontentloaded' });
    await page.locator('#loadouts button').first().waitFor({ state: 'visible', timeout: 30000 });
    assert.equal(await page.locator('#loadouts button').count(), 4, 'all four weapon sets render');
    await page.locator('#loadouts button[data-id="sniper"]').click();
    assert.equal(await page.locator('#loadouts button[data-id="sniper"]').getAttribute('aria-pressed'), 'true');
    const metrics = await page.evaluate(() => {
      const play = document.querySelector('#play');
      const choices = [...document.querySelectorAll('#loadouts button')];
      const panel = document.querySelector('#menu-card');
      return {
        viewport: window.innerHeight, play: play.getBoundingClientRect().toJSON(),
        choices: choices.map(n => n.getBoundingClientRect().toJSON()),
        panel: panel.getBoundingClientRect().toJSON(),
        scroll: panel.scrollHeight - panel.clientHeight,
        openTips: document.querySelector('#controls-guide').open,
      };
    });
    assert.equal(metrics.openTips, false, 'instructions start folded rather than hiding loadouts');
    for (const rect of [metrics.play, ...metrics.choices]) {
      assert.ok(rect.top >= 0 && rect.bottom <= metrics.viewport - 2,
        `${engine} ${size.name}: choice or Play is below viewport: ${JSON.stringify(metrics)}`);
    }
    assert.ok(metrics.scroll <= 2, `${engine} ${size.name}: loadout card requires scrolling: ${JSON.stringify(metrics)}`);
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.screenshot({ path: resolve(folder, `paint-rivals-${engine}-${size.name}.png`), fullPage: false });
    await context.close();
    console.log(`${engine} ${size.name}: four loadouts and Play fit without scrolling`);
  }
} finally {
  await browser?.close();
  server.kill();
}
