/**
 * Sprout Crush board rules, with no drawing, so they can be tested without a browser.
 *
 * The board is W × H cells, row by row from the top-left (index = y * W + x). A cell holds a piece
 * { k, s, id } or null while it waits to be refilled. k is the kind of garden piece (0 to 5), and s
 * is a special power or null:
 *   'row'     a row sprinkler, made by four in a row across. It waters (clears) its whole row.
 *   'col'     a column sprinkler, made by four in a column. It waters its whole column.
 *   'bomb'    a seed burst, made by an L or T of five. It clears the 3 × 3 square around it.
 *   'rainbow' a rainbow seed, made by five in a line. It has no kind (k is -1). Swap it with any
 *             piece to clear every piece of that kind.
 * Pieces clear when three or more of a kind line up after a swap. A swap that lines nothing up
 * slides back and costs no move.
 */
export const W = 8;
export const H = 8;
export const KINDS = ['strawberry', 'blueberry', 'sunflower', 'pea pod', 'carrot', 'grapes'];
export const PLURAL = ['strawberries', 'blueberries', 'sunflowers', 'pea pods', 'carrots', 'grapes'];
export const RAINBOW = -1;

/** A small seeded random number generator (mulberry32), so tests can replay a board. */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextId = 1;
export function piece(k, s = null) {
  return { k, s, id: nextId++ };
}

export const xy = i => [i % W, Math.floor(i / W)];
export const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x);
export function adjacent(a, b) {
  const [ax, ay] = xy(a);
  const [bx, by] = xy(b);
  return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
}
const kindAt = (board, i) => (i < 0 || !board[i] || board[i].k < 0 ? -2 : board[i].k);

/** How many pieces of the same kind line up through cell i, across and down. */
export function lineAt(board, i) {
  const k = kindAt(board, i);
  if (k < 0) return { h: 0, v: 0 };
  const [x, y] = xy(i);
  let l = x, r = x, u = y, d = y;
  while (kindAt(board, at(l - 1, y)) === k) l--;
  while (kindAt(board, at(r + 1, y)) === k) r++;
  while (kindAt(board, at(x, u - 1)) === k) u--;
  while (kindAt(board, at(x, d + 1)) === k) d++;
  return { h: r - l + 1, v: d - u + 1 };
}

function randomKind(rng, kinds) {
  return Math.floor(rng() * kinds);
}

/** A new board with no lines of three already made and at least one move. */
export function createBoard(rng, kinds = 6) {
  for (let tries = 0; tries < 200; tries++) {
    const board = new Array(W * H).fill(null);
    for (let i = 0; i < W * H; i++) {
      const [x, y] = xy(i);
      let k;
      do k = randomKind(rng, kinds);
      while ((x >= 2 && kindAt(board, i - 1) === k && kindAt(board, i - 2) === k)
        || (y >= 2 && kindAt(board, i - W) === k && kindAt(board, i - 2 * W) === k));
      board[i] = piece(k);
    }
    if (findMove(board)) return board;
  }
  throw new Error('could not make a board');
}

/**
 * Every line of three or more. Lines that share a cell are one group (an L, T or plus).
 * A group: { kind, cells: [index], runs: [{ dir: 'h' | 'v', cells }], longest }.
 */
export function findMatches(board) {
  const runs = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W;) {
      const k = kindAt(board, at(x, y));
      let e = x + 1;
      while (k >= 0 && e < W && kindAt(board, at(e, y)) === k) e++;
      if (k >= 0 && e - x >= 3) runs.push({ dir: 'h', kind: k, cells: Array.from({ length: e - x }, (_, j) => at(x + j, y)) });
      x = e;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H;) {
      const k = kindAt(board, at(x, y));
      let e = y + 1;
      while (k >= 0 && e < H && kindAt(board, at(x, e)) === k) e++;
      if (k >= 0 && e - y >= 3) runs.push({ dir: 'v', kind: k, cells: Array.from({ length: e - y }, (_, j) => at(x, y + j)) });
      y = e;
    }
  }
  // Runs that share a cell join one group.
  const parent = runs.map((_, j) => j);
  const find = j => (parent[j] === j ? j : (parent[j] = find(parent[j])));
  const owner = new Map();
  runs.forEach((run, j) => run.cells.forEach(c => {
    if (owner.has(c)) parent[find(j)] = find(owner.get(c));
    else owner.set(c, j);
  }));
  const groups = new Map();
  runs.forEach((run, j) => {
    const root = find(j);
    if (!groups.has(root)) groups.set(root, { kind: run.kind, cells: new Set(), runs: [] });
    const g = groups.get(root);
    g.runs.push(run);
    run.cells.forEach(c => g.cells.add(c));
  });
  return [...groups.values()].map(g => ({
    kind: g.kind,
    cells: [...g.cells],
    runs: g.runs,
    longest: Math.max(...g.runs.map(r => r.cells.length)),
  }));
}

/** The power a group makes, or null: five in a line, then an L or T, then four. */
export function specialFor(group) {
  if (group.longest >= 5) return 'rainbow';
  const across = group.runs.some(r => r.dir === 'h');
  const down = group.runs.some(r => r.dir === 'v');
  if (across && down) return 'bomb';
  if (group.longest === 4) return group.runs.find(r => r.cells.length === 4).dir === 'h' ? 'row' : 'col';
  return null;
}

/** Where a group's new power goes: a swapped cell in it, the corner of an L or T, or the middle. */
export function specialCell(group, prefer = []) {
  const hit = prefer.find(i => group.cells.includes(i));
  if (hit != null) return hit;
  const across = group.runs.filter(r => r.dir === 'h');
  const down = group.runs.filter(r => r.dir === 'v');
  for (const h of across) for (const v of down) {
    const both = h.cells.find(c => v.cells.includes(c));
    if (both != null) return both;
  }
  const run = group.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  return run.cells[Math.floor((run.cells.length - 1) / 2)];
}

/** The cells a power clears when it goes off at cell i. */
export function blastCells(board, i, s) {
  const [x, y] = xy(i);
  const out = [];
  if (s === 'row') for (let c = 0; c < W; c++) out.push(at(c, y));
  else if (s === 'col') for (let r = 0; r < H; r++) out.push(at(x, r));
  else if (s === 'bomb') {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = at(x + dx, y + dy);
      if (j >= 0) out.push(j);
    }
  } else if (s === 'rainbow') {
    // Set off by another power (not swapped): it clears the kind there is most of.
    const count = new Map();
    board.forEach(p => { if (p && p.k >= 0) count.set(p.k, (count.get(p.k) || 0) + 1); });
    let best = -1, n = 0;
    for (const [k, c] of count) if (c > n) { best = k; n = c; }
    board.forEach((p, j) => { if (p && p.k === best) out.push(j); });
    out.push(i);
  }
  return out;
}

/**
 * Grow a set of cells to clear: every power in it goes off and adds its own cells, and so on.
 * Returns { cells: Set, fired: [{ i, s }] } in the order they went off.
 */
export function expand(board, start) {
  const cells = new Set(start);
  const fired = [];
  const done = new Set();
  const queue = [...cells];
  while (queue.length) {
    const i = queue.shift();
    const p = board[i];
    if (!p || !p.s || done.has(i)) continue;
    done.add(i);
    fired.push({ i, s: p.s });
    for (const j of blastCells(board, i, p.s)) {
      if (!cells.has(j)) {
        cells.add(j);
        queue.push(j);
      }
    }
  }
  return { cells, fired };
}

/** A plain swap of two cells' pieces. */
export function swap(board, a, b) {
  const t = board[a];
  board[a] = board[b];
  board[b] = t;
}

const isPower = p => !!p?.s;

/**
 * What a swap does, before the board changes: 'combo' when a rainbow seed or two powers meet,
 * 'match' when it lines up three, or null (it slides back).
 */
export function swapKind(board, a, b) {
  if (!adjacent(a, b) || !board[a] || !board[b]) return null;
  const pa = board[a], pb = board[b];
  if (pa.s === 'rainbow' || pb.s === 'rainbow' || (isPower(pa) && isPower(pb))) return 'combo';
  swap(board, a, b);
  const la = lineAt(board, a), lb = lineAt(board, b);
  swap(board, a, b);
  return la.h >= 3 || la.v >= 3 || lb.h >= 3 || lb.v >= 3 ? 'match' : null;
}

/**
 * The cells a combo swap clears (the pieces are already swapped: the moved piece now sits at b).
 * Both swapped powers are used up here, so expand() does not set them off a second time.
 * Returns { cells, fired, converted } where converted lists cells that turned into powers.
 */
export function comboCells(board, a, b) {
  const pa = board[a], pb = board[b];
  const cells = new Set([a, b]);
  const fired = [];
  const converted = [];
  const all = (fn) => board.forEach((p, j) => { if (p && fn(p)) cells.add(j); });
  if (pa.s === 'rainbow' && pb.s === 'rainbow') {
    all(() => true);
    fired.push({ i: a, s: 'rainbow' }, { i: b, s: 'rainbow' });
    pa.s = null;
    pb.s = null;
  } else if (pa.s === 'rainbow' || pb.s === 'rainbow') {
    const [ri, oi] = pa.s === 'rainbow' ? [a, b] : [b, a];
    const other = board[oi];
    fired.push({ i: ri, s: 'rainbow', kind: other.k });
    if (other.s) {
      // Every piece of that kind turns into the same power, then they all go off.
      board.forEach((p, j) => {
        if (p && p.k === other.k && j !== oi) {
          if (!p.s) { p.s = other.s === 'bomb' ? 'bomb' : (j % 2 ? 'row' : 'col'); converted.push(j); }
          cells.add(j);
        }
      });
      cells.add(oi);
    } else {
      all(p => p.k === other.k);
    }
    board[ri].s = null;
  } else {
    // Two powers swapped together make one big blast where they meet.
    const [bx, by] = xy(b);
    const kinds = [pa.s, pb.s];
    const bombs = kinds.filter(s => s === 'bomb').length;
    const add = (x, y) => { const j = at(x, y); if (j >= 0) cells.add(j); };
    if (bombs === 2) {
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) add(bx + dx, by + dy);
    } else if (bombs === 1) {
      for (let d = -1; d <= 1; d++) {
        for (let c = 0; c < W; c++) add(c, by + d);
        for (let r = 0; r < H; r++) add(bx + d, r);
      }
    } else {
      for (let c = 0; c < W; c++) add(c, by);
      for (let r = 0; r < H; r++) add(bx, r);
    }
    fired.push({ i: b, s: bombs === 2 ? 'bomb2' : bombs === 1 ? 'cross3' : 'cross' });
    pa.s = null;
    pb.s = null;
  }
  const more = expand(board, cells);
  return { cells: more.cells, fired: [...fired, ...more.fired], converted };
}

/**
 * Plan one clearing step from the lines on the board. prefer: cells the player just swapped, where
 * a new power is placed. Returns { cells, fired, make: [{ i, k, s }], groups } or null with no lines.
 */
export function planClear(board, prefer = []) {
  const groups = findMatches(board);
  if (!groups.length) return null;
  const start = new Set();
  const make = [];
  for (const g of groups) {
    g.cells.forEach(c => start.add(c));
    const s = specialFor(g);
    if (s) make.push({ i: specialCell(g, prefer), k: s === 'rainbow' ? RAINBOW : g.kind, s });
  }
  const { cells, fired } = expand(board, start);
  return { cells, fired, make, groups };
}

/**
 * Clear cells and place new powers. Returns how many of each kind were picked (cleared), for goals.
 */
export function applyClear(board, cells, make = []) {
  const picked = new Array(KINDS.length).fill(0);
  for (const i of cells) {
    const p = board[i];
    if (p && p.k >= 0) picked[p.k]++;
    board[i] = null;
  }
  for (const m of make) board[m.i] = piece(m.k, m.s);
  return picked;
}

/**
 * Pieces fall into the gaps and new ones drop in from the top.
 * Returns [{ id, x, from, to }] where from and to are rows (from is above the board for new pieces).
 */
export function fall(board, rng, kinds = 6) {
  const moves = [];
  for (let x = 0; x < W; x++) {
    let write = H - 1;
    for (let y = H - 1; y >= 0; y--) {
      const p = board[at(x, y)];
      if (!p) continue;
      if (write !== y) {
        board[at(x, write)] = p;
        board[at(x, y)] = null;
        moves.push({ id: p.id, x, from: y, to: write });
      }
      write--;
    }
    const missing = write + 1;
    for (let y = write; y >= 0; y--) {
      const p = piece(randomKind(rng, kinds));
      board[at(x, y)] = p;
      moves.push({ id: p.id, x, from: y - missing, to: y, fresh: true });
    }
  }
  return moves;
}

/** A swap that does something, for hints and to spot a stuck board: { a, b } or null. */
export function findMove(board) {
  let best = null;
  for (let i = 0; i < W * H; i++) {
    const [x, y] = xy(i);
    for (const j of [x < W - 1 ? i + 1 : -1, y < H - 1 ? i + W : -1]) {
      if (j < 0) continue;
      const kind = swapKind(board, i, j);
      if (kind === 'combo') return { a: i, b: j };
      if (kind && !best) best = { a: i, b: j };
    }
  }
  return best;
}

/** Mix the pieces when no swap is left. Powers stay powers. */
export function shuffle(board, rng, kinds = 6) {
  const pieces = board.filter(Boolean);
  for (let tries = 0; tries < 300; tries++) {
    for (let i = pieces.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
    }
    pieces.forEach((p, i) => { board[i] = p; });
    if (!findMatches(board).length && findMove(board)) return true;
  }
  // Very unlucky: plant a fresh board (the powers go too, so nothing can line up by itself).
  createBoard(rng, kinds).forEach((p, i) => { board[i] = p; });
  return false;
}

/**
 * A whole turn without animation, the same steps the game shows one at a time: swap, clear, fall,
 * and clear again while new lines form. Returns { ok, picked, score, steps, made } and leaves the
 * board settled (shuffled if no move was left). The game runs these steps itself, with pictures.
 */
export function playTurn(board, rng, kinds, a, b) {
  const kind = swapKind(board, a, b);
  const picked = new Array(KINDS.length).fill(0);
  if (!kind) return { ok: false, picked, score: 0, steps: 0, made: 0 };
  swap(board, a, b);
  let score = 0, steps = 0, made = 0;
  const add = got => got.forEach((n, k) => { picked[k] += n; });
  if (kind === 'combo') {
    const { cells } = comboCells(board, a, b);
    steps++;
    add(applyClear(board, cells));
    score += stepScore(cells.size, steps);
    fall(board, rng, kinds);
  }
  for (let plan = planClear(board, [a, b]); plan; plan = planClear(board)) {
    steps++;
    add(applyClear(board, plan.cells, plan.make));
    made += plan.make.length;
    score += stepScore(plan.cells.size, steps, plan.make.length);
    fall(board, rng, kinds);
    if (steps > 500) break;
  }
  if (!findMove(board)) shuffle(board, rng, kinds);
  return { ok: true, picked, score, steps, made };
}

/** Points for a clearing step: 20 a piece, times the cascade (1 for the swap's own lines). */
export function stepScore(cleared, cascade, made = 0) {
  return cleared * 20 * Math.min(cascade, 6) + made * 60;
}

/**
 * Levels. Each has a number of moves, how many kinds of piece are on the board, and goals:
 * { k, n } pick n pieces of kind k, or { score } reach that score. More pieces kinds make a
 * harder board. After the last level, levelSpec() keeps making new ones.
 */
export const LEVELS = [
  { moves: 20, kinds: 4, goals: [{ k: 0, n: 12 }] },
  { moves: 20, kinds: 4, goals: [{ k: 2, n: 15 }, { k: 1, n: 15 }] },
  { moves: 20, kinds: 5, goals: [{ score: 2500 }] },
  { moves: 22, kinds: 5, goals: [{ k: 3, n: 18 }, { k: 4, n: 18 }] },
  { moves: 22, kinds: 5, goals: [{ k: 0, n: 24 }] },
  { moves: 22, kinds: 5, goals: [{ score: 4000 }] },
  { moves: 24, kinds: 6, goals: [{ k: 5, n: 16 }, { k: 2, n: 16 }] },
  { moves: 24, kinds: 6, goals: [{ score: 3800 }] },
  { moves: 26, kinds: 6, goals: [{ k: 1, n: 14 }, { k: 3, n: 14 }, { k: 4, n: 14 }] },
  { moves: 26, kinds: 6, goals: [{ score: 4200 }] },
  { moves: 28, kinds: 6, goals: [{ k: 0, n: 20 }, { k: 5, n: 20 }] },
  { moves: 28, kinds: 6, goals: [{ score: 4800 }] },
];

export function levelSpec(n) {
  if (n >= 1 && n <= LEVELS.length) return LEVELS[n - 1];
  // Past the list: goals take turns and grow a little each time.
  const extra = n - LEVELS.length;
  const round = Math.floor((extra - 1) / 2);
  if (extra % 2) {
    const a = extra % 6, b = (extra + 3) % 6;
    return { moves: 28, kinds: 6, goals: [{ k: a, n: Math.min(30, 20 + round) }, { k: b, n: Math.min(30, 20 + round) }] };
  }
  return { moves: 28, kinds: 6, goals: [{ score: Math.min(7000, 4800 + 300 * round) }] };
}

/** How far each goal is along: [{ ...goal, have, done }]. */
export function goalProgress(spec, picked, score) {
  return spec.goals.map(g => {
    const have = g.score != null ? score : (picked[g.k] || 0);
    const need = g.score != null ? g.score : g.n;
    return { ...g, have: Math.min(have, need), need, done: have >= need };
  });
}

export const levelDone = (spec, picked, score) => goalProgress(spec, picked, score).every(g => g.done);

/** Stars for a finished level: moves left over give more. */
export function starsFor(spec, movesLeft) {
  const share = movesLeft / spec.moves;
  return share >= 0.3 ? 3 : share >= 0.1 ? 2 : 1;
}

/** Saved progress: { unlocked, stars: { [level]: 1-3 }, best } from whatever was stored. */
export function readSave(raw) {
  let data = null;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { data = null; }
  const stars = {};
  if (data && typeof data.stars === 'object' && data.stars) {
    for (const [k, v] of Object.entries(data.stars)) {
      const n = +k, s = +v;
      if (Number.isInteger(n) && n > 0 && n < 1000 && s >= 1 && s <= 3) stars[n] = Math.floor(s);
    }
  }
  const unlocked = Number.isInteger(data?.unlocked) && data.unlocked > 0 && data.unlocked < 1000 ? data.unlocked : 1;
  return { unlocked, stars };
}

export function recordWin(save, level, stars) {
  return {
    unlocked: Math.min(999, Math.max(save.unlocked, level + 1)),
    stars: { ...save.stars, [level]: Math.max(save.stars[level] || 0, stars) },
  };
}
