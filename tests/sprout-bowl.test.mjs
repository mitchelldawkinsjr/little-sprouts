import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { padMapFor, sidecarAlone, sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED, NEW_GAMES } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  betterSide, makeStats, recordCatch, recordKnock, recordPick, recordPlay, recordReturn, recordThrow, statRows, youLine,
} from '../sidecars/sprout-bowl/stats.mjs';

// padMapFor resolves the frame address against the page, as it does in a browser.
globalThis.location ??= { href: 'http://localhost/' };
const root = new URL('../', import.meta.url);
const page = new URL('../sidecars/sprout-bowl/', import.meta.url);
const row = (rows, label) => rows.find(r => r.label === label);

test('a Sprouts completion splits into air yards and yards after the catch', () => {
  const st = makeStats();
  recordThrow(st, 's');
  recordCatch(st, 's');
  // Thrown from the 25, caught at the 37.4, tackled at the 44.6: the banner says "Gain of 20".
  assert.equal(recordPlay(st, { team: 's', kind: 'tackle', los: 25, endY: 44.6, catchY: 37.4 }), 20);
  assert.deepEqual([st.s.comp, st.s.att, st.s.passYards, st.s.yac, st.s.yards], [1, 1, 12, 8, 20]);
  assert.equal(st.b.tackles, 1);
  assert.equal(st.you.tackles, 0);
});

test('the Beetles drive down the field, so their yards count the other way', () => {
  const st = makeStats();
  recordThrow(st, 'b');
  recordCatch(st, 'b');
  recordPlay(st, { team: 'b', kind: 'tackle', los: 60, endY: 41, catchY: 50, you: true });
  assert.deepEqual([st.b.passYards, st.b.yac, st.b.yards], [10, 9, 19]);
  assert.equal(st.s.tackles, 1);
  assert.equal(st.you.tackles, 1);
});

test('a touchdown counts to the goal line, even when the runner crosses it', () => {
  const st = makeStats();
  recordPlay(st, { team: 's', kind: 'td', los: 70, endY: 100.5, catchY: 82 });
  assert.deepEqual([st.s.td, st.s.yards, st.s.passYards, st.s.yac], [1, 30, 12, 18]);
  const beetles = makeStats();
  recordPlay(beetles, { team: 'b', kind: 'td', los: 20, endY: -0.5, catchY: 4 });
  assert.deepEqual([beetles.b.td, beetles.b.yards, beetles.b.passYards, beetles.b.yac], [1, 20, 16, 4]);
});

test('sacks take yards away from the offense and count for the defense', () => {
  const st = makeStats();
  // The quarterback stands 5 yards behind the line.
  assert.equal(recordPlay(st, { team: 'b', kind: 'sack', los: 50, endY: 55, you: true }), -5);
  assert.deepEqual([st.b.sacked, st.b.sackYards, st.b.yards, st.b.passYards], [1, 5, -5, 0]);
  assert.deepEqual([st.s.sacks, st.you.sacks], [1, 1]);
  recordPlay(st, { team: 's', kind: 'sack', los: 30, endY: 25 });
  assert.deepEqual([st.s.sacked, st.b.sacks, st.you.sacks], [1, 1, 1]);
});

test('an incomplete pass is an attempt and nothing else', () => {
  const st = makeStats();
  recordThrow(st, 's');
  recordPlay(st, { team: 's', kind: 'inc', los: 30, endY: 30 });
  recordKnock(st);
  assert.deepEqual([st.s.att, st.s.comp, st.s.yards, st.b.tackles, st.you.knocks], [1, 0, 0, 0, 1]);
});

test('picks and pick sixes go to the right side, and returns are not offense yards', () => {
  const st = makeStats();
  recordThrow(st, 'b');
  recordPick(st, 'b', true);
  recordReturn(st, { team: 's', kind: 'td' });
  assert.deepEqual([st.b.intThrown, st.s.ints, st.you.ints, st.s.td, st.s.pickSix, st.s.yards], [1, 1, 1, 1, 1, 0]);
  recordPick(st, 's');
  recordReturn(st, { team: 'b', kind: 'tackle', you: true });
  assert.deepEqual([st.s.intThrown, st.b.ints, st.s.tackles, st.you.tackles, st.b.pickSix], [1, 1, 1, 1, 0]);
});

test('the 1v1 card lists every row for You and the Beetles, and bolds the better side honestly', () => {
  const st = makeStats();
  recordThrow(st, 's'); recordCatch(st, 's');
  recordPlay(st, { team: 's', kind: 'td', los: 75, endY: 100.5, catchY: 90 });
  recordThrow(st, 's');
  recordPick(st, 's');
  recordThrow(st, 'b');
  const rows = statRows(st, { s: 7, b: 3 });
  assert.deepEqual(rows.filter(r => r.section).map(r => r.section), ['Offense', 'Defense']);
  assert.deepEqual(rows.filter(r => !r.section).map(r => r.label), [
    'Points', 'Touchdowns', 'Total yards', 'Passing yards', 'Catches / throws', 'Run after catch',
    'Interceptions thrown', 'Times sacked', 'Tackles', 'Sacks', 'Interceptions', 'Pick sixes',
  ]);
  assert.deepEqual([row(rows, 'Points').you, row(rows, 'Points').them], [7, 3]);
  assert.equal(row(rows, 'Catches / throws').you, '1/2');
  assert.equal(row(rows, 'Catches / throws').them, '0/1');
  assert.equal(betterSide(row(rows, 'Points')), 'you');
  // Fewer interceptions thrown is better.
  assert.equal(betterSide(row(rows, 'Interceptions thrown')), 'them');
  assert.equal(betterSide(row(rows, 'Times sacked')), '');
  assert.equal(betterSide(row(rows, 'Catches / throws')), '');
  assert.equal(betterSide(row(rows, 'Tackles')), '');
  // Total yards are what the plays added up to.
  const t = row(rows, 'Total yards').you;
  assert.equal(t, row(rows, 'Passing yards').you + row(rows, 'Run after catch').you - st.s.sackYards);
});

test('the gold sprout gets its own line, only for what it really did', () => {
  const st = makeStats();
  assert.equal(youLine(st), '');
  st.you.tackles = 1;
  st.you.sacks = 2;
  st.you.knocks = 1;
  assert.equal(youLine(st), '1 tackle · 2 sacks · 1 knock-away');
});

test('the shelf, controller, speech, discovery, and offline bundle include Sprout Bowl', () => {
  const spec = sidecarGame('sprout-bowl');
  assert.equal(spec.title, 'Sprout Bowl');
  assert.equal(spec.icon, '🏈');
  assert.equal(spec.shelf, 'run-jump-dodge');
  assert.equal(spec.banks, true);
  assert.ok(spec.howTo.length > 200);
  assert.ok(sidecarArcadeIds().includes(spec.id));
  assert.equal(sidecarAlone(spec).href, 'sidecars/sprout-bowl/index.html');
  assert.equal(contextFor(spec.id), 'gameHost');
  assert.ok(GAME_ADDED['sprout-bowl']);
  assert.ok(NEW_GAMES.includes('sprout-bowl'));
  // A simple controller map: lib/pad.js turns the stick into arrows and the buttons into keys.
  const map = padMapFor('http://localhost/sidecars/sprout-bowl/index.html');
  assert.deepEqual(map.keys, { a: 'Space', rt: 'Space', x: 'Digit1', y: 'Digit2', rb: 'Digit3' });
  assert.equal(map.menuOpen, '#pause');
  assert.doesNotMatch(readFileSync(new URL('lib/pad.js', root), 'utf8'), /sprout-bowl/);
  // A friend game: registered for the relay as a two-seat duel (tests/sprout-bowl-friends.test.mjs checks its rules).
  assert.match(readFileSync(new URL('lib/group-room.mjs', root), 'utf8'), /'sprout-bowl': 2/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/sprout-bowl/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'bowl.css', 'game.mjs', 'stats.mjs', 'friends.mjs']) assert.ok(files['./sidecars/sprout-bowl/' + path], path);
  assert.ok(files['./sidecars/roll/quiz.mjs']);
  assert.ok(files['./lib/sidecar-quiz.mjs']);
  assert.ok(files['./icons/gameplay/sprout-bowl.jpg']);
  assert.match(readFileSync(new URL('Dockerfile', root), 'utf8'), /COPY sidecars\/sprout-bowl /);
});

test('the page has its buttons and menus, loads only local files, and every module it imports is there', () => {
  const html = readFileSync(new URL('index.html', page), 'utf8');
  for (const id of ['game', 'hud', 'cv', 'pick', 'cards', 'card', 'box', 'pause', 'paused', 'resume', 'mute']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  // The controller walks the play picker, the cards, and the pause card; B on the pause card keeps playing.
  assert.match(html, /id="pick" data-pad-menu/);
  assert.match(html, /id="card" class="overlay" data-pad-menu/);
  assert.match(html, /id="resume"[^>]*data-pad-back/);
  assert.match(html, /<body data-game-touch-canvas>/);
  assert.match(html, /\/lib\/game-touch\.css/);
  const css = readFileSync(new URL('bowl.css', page), 'utf8');
  assert.match(css, /canvas#cv\{[^}]*touch-action:none/);
  const game = readFileSync(new URL('game.mjs', page), 'utf8');
  for (const text of [html, css, game]) {
    assert.doesNotMatch(text, /https?:\/\//);
    assert.doesNotMatch(text, /Baloo|fonts\.googleapis/);
  }
  const imports = [...game.matchAll(/^import [^;]*? from '([^']+)'/gm), ...game.matchAll(/import\('([^']+)'\)/g)];
  assert.equal(imports.length, 5);
  for (const m of imports) {
    const url = new URL(m[1].split('?')[0], page);
    assert.ok(existsSync(url), m[1]);
  }
  // Questions: the card asks before a Sprouts drive, and only the host's own flow grades and finishes.
  assert.match(game, /makeQuiz\(\{/);
  assert.match(game, /quiz\.ask\(\{title:'🏈 Golden ball'/);
  assert.match(game, /cheer:'Yes! Golden ball!'/);
  assert.match(game, /quiz\.finish\(/);
  assert.doesNotMatch(game, /quiz\.progress\(/);
});
