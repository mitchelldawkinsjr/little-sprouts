import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { padMapFor, sidecarAlone, sidecarArcadeIds, sidecarGame } from '../lib/sidecar.js';
import { contextFor } from '../lib/speech-core.mjs';
import { GAME_ADDED, NEW_GAMES } from '../lib/game-discovery.mjs';
import { inventory } from '../tools/static-files.mjs';
import {
  H, KINDS, LEVELS, W, adjacent, applyClear, at, comboCells, createBoard, expand, fall, findMatches, findMove,
  goalProgress, levelDone, levelSpec, lineAt, makeRng, piece, planClear, playTurn, readSave, recordWin, shuffle,
  specialCell, specialFor, starsFor, swapKind,
} from '../sidecars/sprout-crush/logic.mjs';

// padMapFor resolves the frame address against the page, as it does in a browser.
globalThis.location ??= { href: 'http://localhost/' };
const root = new URL('../', import.meta.url);

/** A board from rows of digits; '.' is an empty cell, 'r' a rainbow seed. Missing rows are a pattern with no lines. */
function board(rows) {
  const out = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = rows[y]?.[x];
      if (c === '.') out.push(null);
      else if (c === 'r') out.push(piece(-1, 'rainbow'));
      else if (c != null) out.push(piece(+c));
      // Filler: a pattern that never lines up three (kinds 4 and 5 in a 2x2 checker of pairs).
      else out.push(piece(4 + ((Math.floor(x / 2) + y) % 2)));
    }
  }
  return out;
}
const noLines = b => findMatches(b).length === 0;
const full = b => b.every(Boolean);

test('a new board has no lines yet, has a move, and replays from the same seed', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const b = createBoard(makeRng(seed), seed % 2 ? 4 : 6);
    assert.equal(b.length, W * H);
    assert.ok(full(b));
    assert.ok(noLines(b), `seed ${seed}`);
    assert.ok(findMove(b), `seed ${seed}`);
    assert.ok(b.every(p => p.k >= 0 && p.k < (seed % 2 ? 4 : 6)));
  }
  const kinds = b => b.map(p => p.k).join('');
  assert.equal(kinds(createBoard(makeRng(7))), kinds(createBoard(makeRng(7))));
});

test('the filler used by these tests never lines up three', () => {
  assert.ok(noLines(board([])));
});

test('three in a row is one group with no power', () => {
  const b = board(['000']);
  const groups = findMatches(b);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].cells.sort((a, c) => a - c), [0, 1, 2]);
  assert.equal(specialFor(groups[0]), null);
});

test('four makes a sprinkler that faces the line, an L makes a seed burst, five makes a rainbow seed', () => {
  assert.equal(specialFor(findMatches(board(['0000']))[0]), 'row');
  assert.equal(specialFor(findMatches(board(['0', '0', '0', '0']))[0]), 'col');
  const ell = findMatches(board(['0', '0', '000']));
  assert.equal(ell.length, 1);
  assert.equal(specialFor(ell[0]), 'bomb');
  // The burst goes in the corner of the L.
  assert.equal(specialCell(ell[0]), at(0, 2));
  assert.equal(specialFor(findMatches(board(['00000']))[0]), 'rainbow');
  // A swapped cell in the group is where the power goes.
  assert.equal(specialCell(findMatches(board(['0000']))[0], [at(3, 0)]), at(3, 0));
});

test('a swap that lines nothing up slides back; one that does is a match', () => {
  const b = board(['001', '..0'].map(r => r.replace(/\./g, '5')));
  // Moving the 0 at (2,1) up to (2,0) makes 0 0 0 across.
  assert.equal(swapKind(b, at(2, 0), at(2, 1)), 'match');
  assert.equal(swapKind(b, at(0, 0), at(0, 1)), null);
  // Not neighbors: never a swap.
  assert.equal(swapKind(b, at(0, 0), at(2, 0)), null);
  assert.ok(adjacent(at(7, 0), at(7, 1)));
  assert.ok(!adjacent(at(7, 0), at(0, 1)));
});

test('a refused turn leaves the board as it was and costs nothing', () => {
  const b = board([]);
  const before = b.map(p => p.id).join();
  const turn = playTurn(b, makeRng(1), 6, at(0, 0), at(1, 0));
  assert.equal(turn.ok, false);
  assert.equal(b.map(p => p.id).join(), before);
});

test('a sprinkler set off waters its line, and a power it reaches goes off too', () => {
  const b = board([]);
  b[at(2, 3)] = piece(0, 'row');
  b[at(6, 3)] = piece(1, 'col');
  const { cells, fired } = expand(b, [at(2, 3)]);
  assert.deepEqual(fired.map(f => f.s), ['row', 'col']);
  for (let x = 0; x < W; x++) assert.ok(cells.has(at(x, 3)));
  for (let y = 0; y < H; y++) assert.ok(cells.has(at(6, y)));
  assert.equal(cells.size, W + H - 1);
});

test('a seed burst clears the square around it, even at the edge', () => {
  const b = board([]);
  b[0] = piece(2, 'bomb');
  assert.equal(expand(b, [0]).cells.size, 4);
  b[at(4, 4)] = piece(2, 'bomb');
  assert.equal(expand(b, [at(4, 4)]).cells.size, 9);
});

test('a rainbow seed swapped with a piece clears every piece of that kind', () => {
  const b = board([]);
  b[at(0, 0)] = piece(-1, 'rainbow');
  b[at(1, 0)] = piece(2);
  b[at(5, 5)] = piece(2);
  assert.equal(swapKind(b, at(0, 0), at(1, 0)), 'combo');
  const twos = b.filter(p => p.k === 2).length;
  const { cells } = comboCells(b, at(1, 0), at(0, 0));
  assert.equal(cells.size, twos + 1);
  const picked = applyClear(b, cells);
  assert.equal(picked[2], twos);
  assert.ok(!b.some(p => p && p.k === 2));
});

test('two powers swapped together make one bigger blast and are both used up', () => {
  const b = board([]);
  b[at(3, 3)] = piece(0, 'row');
  b[at(4, 3)] = piece(1, 'col');
  assert.equal(swapKind(b, at(3, 3), at(4, 3)), 'combo');
  const { cells, fired } = comboCells(b, at(3, 3), at(4, 3));
  assert.equal(fired[0].s, 'cross');
  assert.equal(cells.size, W + H - 1);
  b[at(3, 3)] = piece(0, 'bomb');
  b[at(4, 3)] = piece(1, 'bomb');
  assert.equal(comboCells(b, at(3, 3), at(4, 3)).cells.size, 25);
  const twoRainbows = board([]);
  twoRainbows[0] = piece(-1, 'rainbow');
  twoRainbows[1] = piece(-1, 'rainbow');
  assert.equal(comboCells(twoRainbows, 0, 1).cells.size, W * H);
});

test('pieces fall into the gaps and new ones drop in from above', () => {
  const b = board([]);
  const top = b[at(3, 0)].id;
  b[at(3, 5)] = null;
  b[at(3, 6)] = null;
  const moves = fall(b, makeRng(2), 6);
  assert.ok(full(b));
  // The piece that was at the top of column 3 is now two rows lower.
  assert.equal(b[at(3, 2)].id, top);
  const fresh = moves.filter(m => m.fresh);
  assert.equal(fresh.length, 2);
  assert.ok(fresh.every(m => m.from < 0 && m.x === 3));
  assert.ok(moves.filter(m => !m.fresh).every(m => m.to > m.from));
});

test('a stuck board is mixed into one with a move and no lines', () => {
  // A board with no move at all: stripes of kinds that never meet three.
  const b = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b.push(piece([0, 1, 2, 3][(x + 2 * y) % 4]));
  assert.equal(findMove(b), null);
  shuffle(b, makeRng(3), 4);
  assert.ok(full(b));
  assert.ok(noLines(b));
  assert.ok(findMove(b));
});

test('random play never leaves gaps, leftover lines, or a stuck board', () => {
  for (let game = 0; game < 25; game++) {
    const rng = makeRng(100 + game);
    const spec = levelSpec(1 + (game % 14));
    const b = createBoard(rng, spec.kinds);
    let score = 0;
    const picked = new Array(KINDS.length).fill(0);
    for (let t = 0; t < 30; t++) {
      const move = findMove(b);
      assert.ok(move);
      const turn = playTurn(b, rng, spec.kinds, move.a, move.b);
      assert.ok(turn.ok);
      assert.ok(turn.score > 0);
      score += turn.score;
      turn.picked.forEach((n, k) => { picked[k] += n; });
      assert.ok(full(b));
      assert.ok(noLines(b));
      assert.ok(b.every(p => p.s === 'rainbow' ? p.k === -1 : p.k >= 0 && p.k < spec.kinds));
    }
    assert.ok(picked.reduce((a, c) => a + c, 0) > 30 * 3 - 1);
    assert.ok(score > 0);
  }
});

test('lineAt counts across and down through a cell', () => {
  const b = board(['000', '0', '0']);
  assert.deepEqual(lineAt(b, 0), { h: 3, v: 3 });
  assert.equal(planClear(b, [0]).make[0].s, 'bomb');
});

test('levels have reachable goals, and levels past the list keep coming', () => {
  for (let n = 1; n <= LEVELS.length + 10; n++) {
    const spec = levelSpec(n);
    assert.ok(spec.moves >= 15 && spec.moves <= 30, `level ${n}`);
    assert.ok(spec.kinds >= 4 && spec.kinds <= KINDS.length);
    assert.ok(spec.goals.length >= 1);
    for (const g of spec.goals) {
      if (g.score != null) assert.ok(g.score > 0);
      else assert.ok(g.k < spec.kinds && g.n > 0, `level ${n}`);
    }
  }
  const spec = LEVELS[1];
  const picked = [0, 15, 14, 0, 0, 0];
  assert.equal(levelDone(spec, picked, 0), false);
  picked[2] = 20;
  assert.ok(levelDone(spec, picked, 0));
  assert.deepEqual(goalProgress(spec, picked, 0).map(g => g.have), [15, 15]);
  assert.ok(levelDone(LEVELS[2], [], 2500));
  assert.equal(starsFor(spec, 10), 3);
  assert.equal(starsFor(spec, 3), 2);
  assert.equal(starsFor(spec, 0), 1);
});

test('saved progress survives junk and only ever goes up', () => {
  assert.deepEqual(readSave(null), { unlocked: 1, stars: {} });
  assert.deepEqual(readSave('not json'), { unlocked: 1, stars: {} });
  assert.deepEqual(readSave('{"unlocked":-4,"stars":{"1":9,"x":2,"2":2}}'), { unlocked: 1, stars: { 2: 2 } });
  let save = readSave(null);
  save = recordWin(save, 1, 2);
  assert.deepEqual(save, { unlocked: 2, stars: { 1: 2 } });
  save = recordWin(save, 1, 1);
  assert.deepEqual(save, { unlocked: 2, stars: { 1: 2 } });
  assert.deepEqual(readSave(JSON.stringify(recordWin(save, 2, 3))), { unlocked: 3, stars: { 1: 2, 2: 3 } });
  // The last level a save can hold still reads back.
  assert.equal(readSave(JSON.stringify(recordWin(save, 999, 1))).unlocked, 999);
});

test('the shelf, controller, speech, discovery, and offline bundle include Sprout Crush', () => {
  const spec = sidecarGame('sprout-crush');
  assert.equal(spec.title, 'Sprout Crush');
  assert.equal(spec.shelf, 'calm-create');
  assert.equal(spec.banks, true);
  assert.ok(spec.howTo.length > 200);
  assert.ok(sidecarArcadeIds().includes(spec.id));
  assert.equal(sidecarAlone(spec).href, 'sidecars/sprout-crush/index.html');
  assert.equal(contextFor(spec.id), 'gameHost');
  assert.equal(GAME_ADDED['sprout-crush'], '2026-12-19');
  assert.ok(NEW_GAMES.includes('sprout-crush'));
  // A simple controller map: lib/pad.js turns the stick into arrows and the buttons into keys.
  const map = padMapFor('http://localhost/sidecars/sprout-crush/index.html');
  assert.deepEqual(map.keys, { a: 'Space', rt: 'Space', x: 'KeyH' });
  assert.equal(map.menuOpen, '#pause');
  assert.doesNotMatch(readFileSync(new URL('lib/pad.js', root), 'utf8'), /sprout-crush/);
  // One player: no friend room is registered for it.
  assert.doesNotMatch(readFileSync(new URL('lib/group-room.mjs', root), 'utf8'), /sprout-crush/);
  const built = inventory(fileURLToPath(root));
  assert.ok(built.sidecars().includes('sidecars/sprout-crush/index.html'));
  const files = built.offline();
  for (const path of ['index.html', 'crush.css', 'game.mjs', 'logic.mjs']) assert.ok(files['./sidecars/sprout-crush/' + path], path);
  assert.ok(files['./sidecars/roll/quiz.mjs']);
  assert.ok(files['./lib/sidecar-quiz.mjs']);
  assert.ok(files['./lib/buddy2d.mjs']);
  assert.ok(files['./icons/gameplay/sprout-crush.jpg']);
  assert.match(readFileSync(new URL('Dockerfile', root), 'utf8'), /COPY sidecars\/sprout-crush /);
  // The page loads only local files.
  const html = readFileSync(new URL('sidecars/sprout-crush/index.html', root), 'utf8');
  assert.doesNotMatch(html, /https?:\/\//);
  assert.match(html, /game\.mjs/);
});
