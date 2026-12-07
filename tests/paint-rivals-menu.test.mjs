import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const file = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Paint Rivals offers a four-choice opening loadout with a Play button on the same viewport', () => {
  const html = file('sidecars/paint/rivals.html');
  const css = file('sidecars/paint/rivals-layout.css');
  const bundle = file('sidecars/paint/assets/index-BWiZe2Gw.js');
  assert.match(html, /id="play"/);
  assert.match(html, /id="friend"/);
  assert.match(html, /id="controls-guide"/);
  assert.match(html, /rivals-layout\.css\?v=/);
  assert.match(css, /#menu-card:has\(#loadouts\)/);
  assert.match(css, /grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /#menu-card:has\(#loadouts\) \.actions/);
  assert.match(bundle, /function hE\(\).*?s\.id="loadouts"/);
  assert.match(bundle, /gr\.hidden=It&&Wi!=="arcade",pi\.disabled=!1/);
  assert.match(bundle, /Nl\.parentElement\.before\(s\)/, "loadouts must be outside collapsed tips");
  assert.match(bundle, /this\.linkRole==="host"\?this\.driveRivalGuest\(e\)/, "host uses friend input instead of bot AI");
  assert.match(bundle, /rivals:!0,hostLoadout:this\.loadout/, "host announces the Paint Rivals duel");
  assert.match(bundle, /this\.rivals\.time=Number\.isFinite\(e\.rv\.time\)/, "guest sees the synchronized clock");
  assert.doesNotMatch(bundle, /gr\.hidden=It\|\|pt/);
  assert.match(html, /\.\/link\.js/);
});
