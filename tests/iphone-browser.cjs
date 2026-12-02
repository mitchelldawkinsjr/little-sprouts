const { webkit, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  fs.mkdirSync('iphone-screenshots', { recursive: true });
  const browser = await webkit.launch();
  try {
    for (const width of [320, 375, 390, 430, 800, 1440]) {
      const page = await browser.newPage({
        ...(width <= 430 ? devices['iPhone 13'] : {}),
        viewport: { width, height: width <= 430 ? 844 : 900 }
      });
      await page.addInitScript(() => {
        localStorage.setItem('sprouts-v1', JSON.stringify({
          active: 0, sound: true, voice: 'af_heart', profiles: [
            { name: 'Test learner', stage: 'kindergarten', sprite: 'frog', rounds: 5, level: 1, progress: {} }
          ]
        }));
      });
      await page.goto('http://127.0.0.1:8000/', { waitUntil: 'domcontentloaded' });
      await page.locator('.gcard').first().waitFor({ timeout: 30000 });
      await page.screenshot({ path: 'iphone-screenshots/home-' + width + '.png' });
      await page.locator('.gcard').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: 'iphone-screenshots/cards-' + width + '.png' });
      const layout = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        cards: [...document.querySelectorAll('.gcard')].map(el => {
          const r = el.getBoundingClientRect();
          const play = el.querySelector('.gcard-play');
          return { left: r.left, right: r.right, width: r.width, play: play ? play.getBoundingClientRect().width : 0 };
        }),
        nav: document.querySelector('.subnav-tab').getBoundingClientRect().width
      }));
      assert.ok(layout.scroll <= layout.viewport + 1, JSON.stringify(layout));
      assert.ok(layout.nav >= 100, 'Navigation is compressed');
      for (const card of layout.cards) {
        assert.ok(card.left >= -1 && card.right <= layout.viewport + 1, JSON.stringify(card));
        assert.ok(card.width >= 140 && card.play >= 90, JSON.stringify(card));
      }
      if (width === 390) {
        // Exercise the real speech module with a trusted tap. WebKit CI cannot
        // establish audible output; observe the unlock attempt instead.
        await page.evaluate(async () => {
          await import('/lib/speech.js?v=offline4');
          window.unlockAttempts = [];
          const synth = window.speechSynthesis;
          if (!synth) throw new Error('Speech synthesis unavailable');
          synth.speak = utterance => {
            window.unlockAttempts.push({ text: utterance.text, volume: utterance.volume });
            if (utterance.volume === 0) utterance.onstart?.();
          };
        });
        await page.locator('.greet h1').tap();
        const attempts = await page.evaluate(() => window.unlockAttempts);
        assert.ok(attempts.some(a => a.text === 'Ready' && a.volume === 0), JSON.stringify(attempts));
      }
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
