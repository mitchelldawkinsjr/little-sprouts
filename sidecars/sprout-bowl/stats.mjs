/**
 * Sprout Bowl's box score: what each team really did in one game, for the 1v1 card at the end.
 * Teams are 's' (the Sprouts, the player's team) and 'b' (the Beetles). The Sprouts drive up the
 * field (yards grow), the Beetles drive down. Yards are rounded per play, the same way the play's
 * banner says them ("Gain of 7"), so the totals add up to what the child saw.
 *
 * Total yards are yards from scrimmage: air yards and yards after the catch on completions, minus
 * yards lost on sacks. Interception returns are not in them.
 */
export const TEAMS = ['s', 'b'];
const other = team => (team === 's' ? 'b' : 's');
const dirOf = team => (team === 's' ? 1 : -1);
const onField = y => Math.max(0, Math.min(100, Number(y) || 0));

function team() {
  return {
    td: 0, yards: 0, passYards: 0, comp: 0, att: 0, yac: 0, intThrown: 0, sacked: 0, sackYards: 0,
    tackles: 0, sacks: 0, ints: 0, pickSix: 0,
  };
}

export function makeStats() {
  // `you` is the gold YOU sprout on defense, the one the child steers. `friend` is the beetle a friend
  // steers on another device in a friend game (the computer plays the Beetles otherwise, and it stays 0).
  const line = () => ({ tackles: 0, sacks: 0, ints: 0, knocks: 0 });
  return { s: team(), b: team(), you: line(), friend: line() };
}
// Whose own line a play counts for: `you` is true for the gold sprout, 'friend' for the friend's beetle.
const lineOf = (st, you) => (you === 'friend' ? st.friend : you ? st.you : null);

/** The same box score seen from the Beetles' side: they are "You", the Sprouts the other team. */
export function mirrorStats(st) {
  return { s: st.b, b: st.s, you: st.friend, friend: st.you };
}

/** A pass is thrown. */
export function recordThrow(st, team) {
  st[team].att++;
}

/** The pass is caught. */
export function recordCatch(st, team) {
  st[team].comp++;
}

/** The pass is picked off. `team` threw it; `you` when the gold sprout made the pick. */
export function recordPick(st, team, you = false) {
  st[team].intThrown++;
  st[other(team)].ints++;
  const line = lineOf(st, you);
  if (line) line.ints++;
}

/** The gold sprout knocked a Beetles pass away ('friend': the friend's beetle knocked a Sprouts pass away). */
export function recordKnock(st, you = true) {
  const line = lineOf(st, you);
  if (line) line.knocks++;
}

/**
 * A play from scrimmage ended. kind: 'sack', 'tackle', 'td', or 'inc' (nothing to add).
 * los is the line of scrimmage, endY where the ball ended, catchY where it was caught.
 * `you` when the gold sprout made the sack or the tackle. Returns the play's gain.
 */
export function recordPlay(st, { team, kind, los, endY, catchY, you = false }) {
  const t = st[team];
  const d = st[other(team)];
  const dir = dirOf(team);
  if (kind === 'sack') {
    const gain = Math.round(dir * (Number(endY) - los));
    t.sacked++;
    t.sackYards -= gain;
    t.yards += gain;
    d.sacks++;
    if (lineOf(st, you)) lineOf(st, you).sacks++;
    return gain;
  }
  if (kind !== 'tackle' && kind !== 'td') return 0;
  const end = kind === 'td' ? (team === 's' ? 100 : 0) : Number(endY);
  const caught = Number.isFinite(Number(catchY)) ? onField(catchY) : end;
  const gain = Math.round(dir * (end - los));
  const air = Math.round(dir * (caught - los));
  t.passYards += air;
  t.yac += gain - air;
  t.yards += gain;
  if (kind === 'td') t.td++;
  else {
    d.tackles++;
    if (lineOf(st, you)) lineOf(st, you).tackles++;
  }
  return gain;
}

/** An interception return ended. `team` returned it: 'td' is a pick six, 'tackle' a stop by the other team. */
export function recordReturn(st, { team, kind, you = false }) {
  if (kind === 'td') {
    st[team].td++;
    st[team].pickSix++;
  } else if (kind === 'tackle') {
    st[other(team)].tackles++;
    if (lineOf(st, you)) lineOf(st, you).tackles++;
  }
}

/**
 * The rows of the 1v1 card: You (the Sprouts) against the Beetles. `better` says which way wins a
 * row ('high' or 'low'), so the card can bold the better side; null for rows that are just facts.
 */
export function statRows(st, score = { s: 0, b: 0 }) {
  const row = (label, key, better = 'high', hint = '') => ({ label, hint, you: st.s[key], them: st.b[key], better });
  const passing = team => `${st[team].comp}/${st[team].att}`;
  return [
    { section: 'Offense' },
    { label: 'Points', hint: '', you: score.s | 0, them: score.b | 0, better: 'high' },
    row('Touchdowns', 'td'),
    row('Total yards', 'yards', 'high', 'passing + after the catch − sacks'),
    row('Passing yards', 'passYards'),
    { label: 'Catches / throws', hint: '', you: passing('s'), them: passing('b'), better: null },
    row('Run after catch', 'yac', 'high', 'yards'),
    row('Interceptions thrown', 'intThrown', 'low'),
    row('Times sacked', 'sacked', 'low'),
    { section: 'Defense' },
    row('Tackles', 'tackles', null),
    row('Sacks', 'sacks'),
    row('Interceptions', 'ints'),
    row('Pick sixes', 'pickSix'),
  ];
}

/** Which side a row bolds: 'you', 'them', or '' for a tie or a row without a better side. */
export function betterSide(row) {
  if (!row.better || typeof row.you !== 'number' || row.you === row.them) return '';
  const youWin = row.better === 'high' ? row.you > row.them : row.you < row.them;
  return youWin ? 'you' : 'them';
}

/** The gold sprout's own line: "3 tackles · 1 sack · 1 knock-away". Empty when it did none of these. */
export function youLine(st) {
  const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const parts = [];
  if (st.you.tackles) parts.push(n(st.you.tackles, 'tackle', 'tackles'));
  if (st.you.sacks) parts.push(n(st.you.sacks, 'sack', 'sacks'));
  if (st.you.ints) parts.push(n(st.you.ints, 'interception', 'interceptions'));
  if (st.you.knocks) parts.push(n(st.you.knocks, 'knock-away', 'knock-aways'));
  return parts.join(' · ');
}
