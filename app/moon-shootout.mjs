/**
 * Moon shot shootout: the host side of the 2-minute high-score round.
 *
 * The court is games/lunar.js with its classic pull-back shot, worlds and drifting hoop.
 * The rules (clock, spots, multiplier, question timing, high scores) are logic/shootout.mjs.
 * This file joins them to the app: the start card, the HUD, the bonus-ball questions,
 * learning stars and the result screen.
 */
import { SHOOTOUT, createShootout, pickSpot, clockText, shootoutBoard, shootoutStandings } from '../logic/shootout.mjs?v=shoot1';

// This file loads on its own when Moon shot starts, so it stays out of the app bundle. The app's own
// applyRound, mountLunar and esc come in through use(), so nothing the bundle already has loads twice.
const D = {};
export function use(deps) { Object.assign(D, deps); }
const $ = s => document.querySelector(s);
const esc = s => D.esc(s);

const BOARD_KEY = 'sprouts-moon-board';

export function loadMoonBoard() {
  try {
    const list = JSON.parse(localStorage.getItem(BOARD_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveMoonBoard(rt, list) {
  try { localStorage.setItem(BOARD_KEY, JSON.stringify(list)); }
  catch { rt.storageOK = false; }
}

function boardHtml(rt, list) {
  const mine = String(rt.p()?.name || '').trim().toLowerCase();
  if (!list?.length) return '<p class="hint">No scores yet. Set the first one.</p>';
  return `<ol class="race-board moon-board">${list.map(row => `<li class="${row.name.toLowerCase() === mine ? 'mine' : ''}"><span>${esc(row.name)}</span><span>${row.score}</span></li>`).join('')}</ol>`;
}

function myBest(rt) {
  const mine = String(rt.p()?.name || '').trim().toLowerCase();
  return shootoutStandings(loadMoonBoard(), 1000).find(row => row.name.toLowerCase() === mine)?.score || 0;
}

/** The start card: how the shootout scores, the device's high scores, and the three ways to play. */
export function moonReadyBody(rt, g) {
  const learn = !g.freePlay;
  const ask = learn
    ? `<p>Every few shots a bonus ball comes up. Answer it right for ${SHOOTOUT.bonusSeconds} more seconds and a golden ball worth double. Miss with a ${SHOOTOUT.saverAt}× streak or more, and a question can save it.</p>`
    : '';
  return `<div class="moon-ready"><p class="hint">Shooting on ${esc(g.place)}.</p>`
    + `<p>The ball jumps to a new spot after every shot. ${g.level >= 2 ? 'Shots from behind the orange 3 mark are worth 3, the rest are worth 2. ' : 'Every make is worth 2. '}Makes in a row raise your multiplier, up to 10×, and a clean swish adds one more. A miss starts it over.</p>`
    + ask
    + `<p class="hint">High scores on this device</p>${boardHtml(rt, shootoutStandings(loadMoonBoard()))}`
    + `<div class="moon-modes"><button class="primary" id="moonTimed">Start the 2-minute shootout →</button> <button class="quiet" id="moonPractice">Practice, no clock</button> <button class="quiet" id="moonClassic">${learn ? 'Answer, then shoot' : 'Free shooting'}</button></div></div>`;
}

/** Wire the start card buttons. Each choice reloads the round in that way of playing. */
export function wireMoonReady(rt, g) {
  const pick = how => () => {
    if (rt.game !== g) return;
    if (how === 'classic') g.classic = true;
    else g.shootout = how;
    rt.question();
  };
  if ($('#moonTimed')) $('#moonTimed').onclick = pick('timed');
  if ($('#moonPractice')) $('#moonPractice').onclick = pick('practice');
  if ($('#moonClassic')) $('#moonClassic').onclick = pick('classic');
  $('#moonTimed')?.focus();
}

export function stopMoonShootout(rt) {
  clearInterval(rt.moonTick);
  clearTimeout(rt.moonWait);
  rt.moonTick = 0;
  rt.moonWait = 0;
}

/** Start (or restart after a remount) the shootout on the court in #arcade. */
export function startMoonShootout(rt, g) {
  stopMoonShootout(rt);
  const timed = g.shootout === 'timed';
  g.run ??= createShootout({ ask: !g.freePlay, seconds: timed ? SHOOTOUT.seconds : 0 });
  g.best ??= myBest(rt);
  const run = g.run;
  const wasBest = g.best;
  const feedback = line => { const el = $('#feedback'); if (el) el.textContent = line; };
  const paint = () => {
    const s = run.state;
    const cells = timed
      ? [{ label: 'Time', value: clockText(s.left), hot: s.left <= 10 }, { label: 'Score', value: s.score }, { label: 'Streak', value: `${s.mult}×`, hot: s.mult >= 3 }, { label: 'Best', value: Math.max(wasBest, s.score) }]
      : [{ label: 'Score', value: s.score }, { label: 'Streak', value: `${s.mult}×`, hot: s.mult >= 3 }, { label: 'Made', value: `${s.makes}/${s.shots}` }];
    rt.lunarCourt?.setHud(cells);
    const tally = $('#moonTally');
    if (tally) tally.textContent = timed ? `${clockText(s.left)} · ${s.score}` : `Practice · ${s.score}`;
  };
  const court = rt.lunarCourt = D.mountLunar($('#arcade'), {
    body: g.world,
    aim: true,
    learn: false,
    picker: false,
    dial: false,
    hud: true,
    motion: g.level >= 3 ? 'trick' : g.level >= 2 ? 'sway' : 'still',
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    sound: rt.data.sound,
    reset: false,
    aimToggle: false,
    keys: false,
    fast: true,
    spot: g.spot || pickSpot(Math.random, g.level),
    nextSpot: prev => (g.spot = pickSpot(Math.random, g.level, prev)),
    // Level 1 shots all start inside the far line, so the mark only shows when it matters.
    farLine: g.level >= 2 ? SHOOTOUT.farLine : 0,
    locked: !!g.asking || run.state.over,
    lockedHint: g.asking ? 'Answer the bonus ball' : 'Time',
    onShot() {
      if (rt.game !== g) return;
      run.shoot();
      paint();
    },
    onSwish(info) {
      if (rt.game !== g || g.finished) return;
      const late = run.timed && run.state.left <= 0;
      const r = run.make({ x: info?.spot, clean: !!info?.clean, late });
      court.setGolden(false);
      g.pendingAsk = r.ask;
      const why = late ? 'Buzzer beater!' : r.golden ? 'Golden ball!' : info?.clean ? 'Swish!' : info?.bank ? 'Off the glass!' : 'Nice shot!';
      const line = `${why} +${r.points}.${r.mult >= 3 ? ` ${r.mult}× streak.` : ''}`;
      feedback(line);
      if (late || r.golden) rt.say(why);
      paint();
    },
    onBrick() {
      if (rt.game !== g || g.finished) return;
      const r = run.miss();
      court.setGolden(false);
      g.pendingAsk = r.ask;
      feedback(r.ask === 'saver' ? `Missed! Answer to keep your ${r.lost}× streak.` : r.lost > 1 ? 'Missed. Back to 1×.' : 'Missed. Try the next spot.');
      paint();
    },
    onReady() {
      // onBrick runs right after the ball comes home, so look a moment later.
      queueMicrotask(() => afterBall(rt, g));
    }
  });
  court.setGolden(run.state.golden);
  g.paintShootout = paint;
  paint();
  let last = performance.now();
  rt.moonTick = setInterval(() => {
    if (rt.game !== g || g.finished) { stopMoonShootout(rt); return; }
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    // The clock waits for a question, a spoken line that blocks taps, a hidden app, or a grown-up dialog.
    const paused = !!g.asking || document.hidden || document.body.classList.contains('listen-first') || !!document.querySelector('dialog[open]');
    const before = run.state.left;
    const s = run.tick(dt, paused);
    // The score is part of the line, so it stays on the live voice like other counts.
    if (timed && before > 10 && s.left <= 10) rt.say(`Ten seconds left. You have ${s.score} points!`);
    if (timed && s.left <= 0 && !g.buzzer) buzzer(rt, g);
    paint();
  }, 200);
  if (g.asking) askMoon(rt, g, g.asking);
}

function buzzer(rt, g) {
  g.buzzer = true;
  rt.lunarCourt?.lock({ soft: true });
  // Shown, not spoken: the result says the score a moment later.
  const el = $('#feedback');
  if (el) el.textContent = 'Buzzer!';
  if (!rt.lunarCourt?.busy) { finishMoonShootout(rt, g); return; }
  // A ball let go before the buzzer still counts if it drops. Wait for it, but not forever.
  clearTimeout(rt.moonWait);
  rt.moonWait = setTimeout(() => finishMoonShootout(rt, g), 4000);
}

function afterBall(rt, g) {
  if (rt.game !== g || g.finished) return;
  if (g.buzzer) { finishMoonShootout(rt, g); return; }
  const kind = g.pendingAsk;
  g.pendingAsk = '';
  if (kind) askMoon(rt, g, kind);
}

/** Put a bonus-ball or streak-saver question over the court. The clock waits while it is up. */
function askMoon(rt, g, kind) {
  if (rt.game !== g || g.finished) return;
  g.asking = kind;
  g.done = false;
  g.missed = false;
  g.asked = g.run.state.asked;
  rt.lunarCourt?.lock();
  rt.fillPlayQuestion(g, g.level);
  g.options = rt.shuffle(g.options);
  rt.paintAsk(g);
  const keep = g.run.state.hold;
  const line = kind === 'saver'
    ? `Save your ${keep}× streak!`
    : `Bonus ball! A right answer adds ${SHOOTOUT.bonusSeconds} seconds and a golden ball.`;
  const el = $('#feedback');
  if (el) el.textContent = line;
  rt.askBeforePlay(`${line} ${g.prompt}`);
}

/** The answer to a shootout question. One try: a wrong pick shows the answer and play goes on. */
export function answerMoonShootout(rt, ok, b) {
  const g = rt.game;
  if (!g?.run || !g.asking || g.finished) return;
  const kind = g.asking;
  g.asking = '';
  g.done = true;
  g.run.answer(kind, ok);
  g.firstCorrect = g.run.state.right;
  document.querySelectorAll('#askChoices .choice').forEach(el => { el.disabled = true; });
  if (b?.classList.contains('choice')) b.classList.add(ok ? 'correct' : 'wrong');
  const s = g.run.state;
  if (ok && kind === 'bonus') rt.lunarCourt?.setGolden(true);
  const line = !ok
    ? `The answer was ${g.target}. Keep shooting!`
    : kind === 'bonus'
      ? (g.run.timed ? `${SHOOTOUT.bonusSeconds} more seconds and a golden ball!` : 'A golden ball! It is worth double.')
      : `Streak saved. Still ${s.mult}×.`;
  const el = $('#feedback');
  if (el) el.textContent = line;
  rt.say(line);
  g.paintShootout?.();
  clearTimeout(rt.moonWait);
  rt.moonWait = setTimeout(() => {
    if (rt.game !== g || g.finished) return;
    const box = $('#askChoices');
    if (box) { box.hidden = true; box.replaceChildren(); }
    const show = $('#askShow');
    if (show) show.replaceChildren();
    g.prompt = shootLine(g);
    g.subject = null;
    g.target = '';
    const title = $('#app h1');
    if (title) title.textContent = g.prompt;
    rt.lunarCourt?.unlock();
  }, ok ? 700 : 1600);
}

export function shootLine(g) {
  return g.shootout === 'timed' ? 'Score all you can in 2 minutes.' : 'Practice your shots. No clock.';
}

/** End the round: high score, learning stars for the questions, and the result screen. */
export function finishMoonShootout(rt, g, { stopped = false } = {}) {
  if (!g || g.finished || rt.game !== g) return;
  g.finished = true;
  stopMoonShootout(rt);
  rt.releaseListen();
  rt.leavePlayFullscreen();
  rt.stopLunar();
  const s = g.run.end();
  const timed = g.shootout === 'timed';
  const asked = Math.max(0, s.asked);
  const right = Math.min(asked, s.right);
  if (asked > 0) {
    Object.assign(rt.p(), D.applyRound(rt.p(), 'lunar', g.key, asked, right));
  }
  let mark = '';
  let board = '';
  if (timed) {
    const result = shootoutBoard(loadMoonBoard(), { name: rt.p().name, score: s.score, at: Date.now() });
    saveMoonBoard(rt, result.list);
    mark = result.newBest
      ? (result.rank === 1 ? 'A new high score on this device!' : `A new best for ${rt.p().name}.`)
      : `Best for ${rt.p().name} is ${result.best}.`;
    board = `<p class="hint">High scores on this device</p>${boardHtml(rt, result.list)}`;
  }
  rt.save();
  const title = timed ? `You scored ${s.score}!` : stopped ? `Practice: ${s.score} points.` : `You scored ${s.score}!`;
  const shots = `${s.makes} of ${s.shots} ${s.shots === 1 ? 'shot' : 'shots'} went in. Longest run: ${s.bestStreak} in a row.`;
  const stars = asked > 0 ? `<p>Questions: ${right} of ${asked} right.</p><p class="hint">+${asked} learning stars</p>` : '';
  $('#app').innerHTML = `<section class="playarea"><div class="result-star" aria-hidden="true">🌙</div><h1>${esc(title)}</h1><p>${esc(shots)}</p>${mark ? `<p>${esc(mark)}</p>` : ''}${stars}${board}${rt.starGardenHtml()}<button class="primary" id="again">${timed ? 'Shoot again' : 'Start the shootout'}</button> <button class="quiet" id="all">Choose a game</button></section>`;
  $('#again').onclick = () => {
    // Straight into a new 2-minute round, past the start card.
    rt.moonNext = 'timed';
    rt.start('lunar');
  };
  $('#all').onclick = rt.home;
  rt.say(mark ? `${title} ${mark}` : title);
  rt.focusHeading();
}
