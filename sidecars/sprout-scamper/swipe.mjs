/**
 * Swipes, kept apart from the page so they can be tested without a screen.
 *
 * One swipe is one move, however long it is: a long swipe never runs on across two lanes. A finger can
 * still make two moves without lifting by turning: right, then up. Each finger is followed on its own,
 * so a thumb resting on the glass does not block the other hand.
 */
/** How far a finger goes before it is a swipe, in CSS pixels. */
export const SWIPE = 24;
/** How far it goes the new way before a turn is a second move. A little more, so a curved swipe is one move. */
export const TURN = 32;
/** A quick flick can lift before SWIPE. Past this it is still a move; under it, it is a tap. */
export const TAP = 14;

const WAYS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const wayOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down');

export function makeSwipes() {
  const fingers = new Map();
  /** The finger is here now. Returns the move it just made, or ''. */
  function move(id, x, y) {
    const f = fingers.get(id);
    if (!f) return '';
    const dx = x - f.x, dy = y - f.y;
    if (f.way) {
      // Still going the same way: the turn is measured from the furthest point.
      const [wx, wy] = WAYS[f.way];
      const along = dx * wx + dy * wy, across = Math.abs(dx * wy) + Math.abs(dy * wx);
      if (along > 0 && along >= across) { f.x = x; f.y = y; return ''; }
    }
    if (Math.max(Math.abs(dx), Math.abs(dy)) < (f.way ? TURN : SWIPE)) return '';
    f.way = wayOf(dx, dy);
    f.x = x;
    f.y = y;
    return f.way;
  }
  return {
    move,
    down(id, x, y) { fingers.set(id, { x, y, way: '' }); },
    has: id => fingers.has(id),
    /** The finger lifted. `way` is a last move, if any; `tap` says it never went anywhere; `swiped` that it made a move. */
    up(id, x, y) {
      const f = fingers.get(id);
      if (!f) return { way: '', tap: false, swiped: false };
      let way = move(id, x, y);
      const dx = x - f.x, dy = y - f.y;
      if (!f.way && Math.max(Math.abs(dx), Math.abs(dy)) >= TAP) way = f.way = wayOf(dx, dy);
      fingers.delete(id);
      return { way, tap: !f.way, swiped: !!f.way };
    },
    drop(id) { fingers.delete(id); },
    clear() { fingers.clear(); },
  };
}
