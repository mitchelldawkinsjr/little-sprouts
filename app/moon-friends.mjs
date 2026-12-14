/**
 * Moon shot with a friend on another device: a head-to-head 2-minute shootout.
 *
 * Both players shoot at the same time, each on their own screen. The host taps Start game and
 * picks the match id, which is also the seed for the ball spots, and its own level, which picks the
 * court (Moon, Mars or Earth). So both players get the same court and the same run of spots. Each
 * device sends its own numbers as they change (a tally), shows the friend's score in the HUD, and
 * at the buzzer the host sends one result that both screens show: the winner and a "You vs Friend"
 * stat card. Friend games are Arcade: no questions, no learning stars and no high-score board.
 *
 * It uses the same two-seat group room and transports as Garden tag and Sprout slam: a room on the
 * relay (four-letter code or invite link) or a room hosted on this device for the same Wi-Fi.
 * The messages and their limits are in logic/shootout-friends.mjs.
 */
import { GROUP, roomCode } from '../lib/group-room.mjs?v=moon-friends1';
import { relayGroup, localHost, localGuest } from '../lib/group-transport.mjs?v=moon-friends1';
import { SHOOTOUT, createShootout, clockText, shotValue } from '../logic/shootout.mjs?v=court2';
import {
  GAME, COUNT_IN_MS, FRIEND_SECONDS, MAX_SEED, TIE, friendClock, mirrorMoonOver, moonWinner, packMoonOver, packTally,
  readMoonOver, readMoonStart, readMoonTally, readTallyRow, resultLine, spotRun, versusRows, worldOf,
} from '../logic/shootout-friends.mjs?v=moon-friends1';

const $ = s => document.querySelector(s);
const ERRORS = {
  closed: 'Your friend left the room.',
  full: 'That room already has two players.',
  missing: 'That invite is no longer active.',
  unavailable: 'The room server is unavailable. Try Same Wi-Fi.',
  pairing: 'The pairing ended. Try again.',
  'game-mismatch': 'That invite is for a different game.',
};
// How long the host waits for the friend's last ball after its own, and the friend for the result.
const HOST_WAIT_MS = 8000, GUEST_WAIT_MS = 15000, RESEND_MS = 1500;

/** The room connection: online through the relay, or hosted on this device for the same Wi-Fi. */
export function makeMoonNet({ update, event, roster, lost }) {
  let transport, epoch = 0, state = {};
  const publish = values => { state = { ...state, ...values }; update(state); };
  const send = (t, fields = {}) => transport?.send({ t: GROUP, type: 'event', data: { t, ...fields } });
  function leave(status = '') {
    epoch++;
    const old = transport;
    transport = undefined;
    old?.close();
    state = {};
    publish({ status });
  }
  function incoming(msg) {
    if (msg.type === 'welcome') publish({ id: msg.id, code: msg.code, connected: true, status: '' });
    else if (msg.type === 'roster') {
      const players = Array.isArray(msg.players) ? msg.players : [];
      const me = players.find(p => p.id === state.id);
      publish({ players, host: me?.seat === 0 });
      roster(players);
    } else if (msg.type === 'event') event(msg.data);
  }
  function open(mode, code = '') {
    leave();
    const lease = epoch;
    const live = () => epoch === lease;
    publish({ active: true, mode, status: 'Opening a room…', players: [] });
    const ended = reason => {
      if (!live()) return;
      const connected = state.connected;
      leave(ERRORS[reason] || ERRORS.unavailable);
      if (connected) lost();
    };
    const message = msg => {
      if (!live()) return;
      if (msg.type === 'error' || msg.type === 'closed') ended(msg.reason || 'closed');
      else incoming(msg);
    };
    function pair(facade, role) {
      const pending = { closed: false, close() { pending.closed = true; pending.link?.close(); },
        send(payload) { pending.link?.send(payload); } };
      import('../lib/friend-link.mjs?v=group2').then(m => {
        if (!pending.closed) pending.link = m.pairLocal(facade, role);
      }).catch(() => { if (!pending.closed) facade.dispatchEvent(new Event('close')); });
      return pending;
    }
    try {
      if (mode === 'wifi-host') {
        transport = localHost({ game: GAME, message, pair,
          pairing: (pairing, status) => { if (live()) publish({ pairing, status: status || '' }); } });
        transport.add();
      } else if (mode === 'wifi-guest') {
        transport = localGuest({ game: GAME, message, ended, pair });
      } else {
        const url = new URL('/link', location.href);
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
        transport = relayGroup({ game: GAME, url, code, message, ended });
      }
    } catch { ended('unavailable'); }
  }
  return {
    host: () => open('relay'),
    join: code => { if (roomCode(code)) open('relay', code); },
    hostWifi: () => open('wifi-host'),
    guestWifi: () => open('wifi-guest'),
    add: () => transport?.add?.(),
    send,
    leave,
  };
}

// One friend connection per Moon shot round, kept on rt.moonFriends while that round is open.
function friendsFor(rt, g, D) {
  if (rt.moonFriends?.g === g) return rt.moonFriends;
  rt.moonFriends?.close();
  const F = { g, D, room: {}, leftNote: '' };
  F.net = makeMoonNet({
    update(next) { F.room = next; paintRoom(rt, F); },
    roster(players) {
      if (players.length >= 2) { F.hadFriend = true; F.leftNote = ''; paintRoom(rt, F); return; }
      // Only a friend who was here can leave: the first roster has just this player in it.
      if (!F.hadFriend) return;
      F.hadFriend = false;
      F.leftNote = 'Your friend left. Invite them back to play again.';
      friendGone(rt, F);
    },
    event(data) { onEvent(rt, F, data); },
    lost() { F.hadFriend = false; friendGone(rt, F); },
  });
  // Leaving Moon shot (All games, another game) closes the room. While the Wi-Fi pairing card is up,
  // the app stays quiet so the pairing sound is the only sound (the same hush the framed games use).
  F.watch = setInterval(() => {
    if (rt.game !== g) { F.close(); return; }
    const card = document.querySelector('[data-friend-panel]');
    if (card && rt.hushed !== card) { rt.hushed = card; rt.stopSpeech?.(); }
  }, 500);
  F.close = () => {
    clearInterval(F.watch);
    F.net.leave();
    if (rt.moonFriends === F) rt.moonFriends = null;
  };
  rt.moonFriends = F;
  return F;
}

/** Back to the friend card: from the start card, after a game, or when the friend leaves. */
export function openFriends(rt, g, D, { join = '' } = {}) {
  if (rt.game !== g) return;
  const F = friendsFor(rt, g, D);
  clearTimeout(rt.moonWait);
  g.friendLobby = true;
  g.friendMatch = null;
  g.shootout = null;
  g.run = null;
  g.spot = null;
  g.buzzer = false;
  g.finished = false;
  g.phase = 'ready';
  g.prompt = 'Shoot against a friend.';
  rt.renderGame();
  if (join) F.net.join(join);
}

/** Leave the friend card for the start card, and close the room. */
function closeFriends(rt, g) {
  rt.moonFriends?.close();
  g.friendLobby = false;
  g.friendMatch = null;
  g.shootout = null;
  g.run = null;
  g.spot = null;
  g.buzzer = false;
  g.finished = false;
  g.phase = 'ready';
  // Back to this learner's own level and court for playing alone.
  g.level = rt.skillLevel?.('lunar') || g.level;
  g.world = worldOf(g.level);
  g.prompt = 'Two minutes, or practice?';
  rt.renderGame();
}

export function panelHtml() {
  return '<div class="moon-ready moon-friends" id="moonFriends">'
    + '<p>Shoot against a friend on another phone, tablet, or computer. Each of you shoots on your own screen, from the same spots, for 2 minutes. No questions or stars in friend games.</p>'
    + '<p id="mfStatus" role="status">Start a room, or type a room code to join.</p>'
    + '<p id="mfCodeShow" hidden></p>'
    + '<p id="mfInviteRow" hidden><a id="mfInvite" target="_blank" rel="noopener">Invite link</a> <button class="quiet" id="mfCopy" type="button">Copy link</button></p>'
    + '<p id="mfRoster" aria-live="polite"></p>'
    + '<div class="actions" id="mfSetup">'
    + '<button id="mfHost" type="button">🌍 Start room</button>'
    + '<button id="mfWifiHost" type="button">📶 Host on same Wi-Fi</button>'
    + '<button id="mfWifiJoin" type="button">📶 Join on same Wi-Fi</button>'
    + '<button id="mfWifiAdd" type="button" hidden>Add friend on Wi-Fi</button></div>'
    + '<div class="actions" id="mfCodeRow"><label for="mfCode">Room code</label>'
    + '<input id="mfCode" maxlength="4" autocomplete="off" autocapitalize="none" aria-label="Four letter room code">'
    + '<button id="mfJoin" type="button">Join room</button></div>'
    + '<div class="actions"><button class="primary" id="mfStart" type="button" hidden>Start game</button>'
    + '<button class="quiet" id="mfBack" type="button">Back</button></div></div>';
}

export function wirePanel(rt, g, D) {
  const F = friendsFor(rt, g, D);
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  on('#mfHost', () => F.net.host());
  on('#mfWifiHost', () => F.net.hostWifi());
  on('#mfWifiJoin', () => F.net.guestWifi());
  on('#mfWifiAdd', () => F.net.add());
  on('#mfJoin', () => {
    const code = roomCode(String($('#mfCode')?.value || '').trim().toLowerCase());
    if (code) F.net.join(code);
    else if ($('#mfStatus')) $('#mfStatus').textContent = 'Type the four-letter room code from your friend.';
  });
  on('#mfStart', () => {
    if (!F.room.host || F.room.players?.length !== 2 || rt.game !== g) return;
    const settings = { m: 1 + Math.floor(Math.random() * MAX_SEED), level: Math.min(3, Math.max(1, g.level | 0 || 1)) };
    F.net.send('start', settings);
    startMatch(rt, g, settings, true);
  });
  on('#mfBack', () => closeFriends(rt, g));
  on('#mfCopy', async () => {
    try {
      await navigator.clipboard.writeText($('#mfInvite').href);
      $('#mfStatus').textContent = 'Invite link copied!';
    } catch { $('#mfStatus').textContent = 'Copy the invite address shown above.'; }
  });
  const tally = $('#moonTally');
  if (tally) tally.textContent = 'Friend game';
  paintRoom(rt, F);
  $('#mfHost')?.focus();
}

/** An invite opens the app on Moon shot with ?room=code. */
export function inviteLink(code) {
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('room', code);
  url.hash = 'play/lunar';
  return url.href;
}

function paintRoom(rt, F) {
  if (!$('#moonFriends') || rt.game !== F.g || !F.g.friendLobby) return;
  const room = F.room;
  const players = room.players || [];
  const host = !!room.host, active = !!room.active, code = room.code || '';
  const ready = players.length === 2;
  const set = (id, fn) => { const el = $(id); if (el) fn(el); };
  set('#mfStatus', el => {
    el.textContent = room.status || F.leftNote ||
      (!active ? 'Start a room, or type a room code to join.' :
        !room.connected ? 'Connecting to the room…' :
        !ready ? 'Waiting for your friend…' :
        host ? 'Your friend is here! Start the game when you are ready.' : 'Connected! Waiting for your friend to start.');
  });
  set('#mfRoster', el => { el.textContent = room.connected ? players.map(p => p.id === room.id ? 'You' : 'Friend').join(' · ') : ''; });
  for (const id of ['#mfHost', '#mfWifiHost', '#mfWifiJoin']) set(id, el => { el.hidden = active; });
  set('#mfCodeRow', el => { el.hidden = active; });
  set('#mfStart', el => { el.hidden = !host || !room.connected; el.disabled = !ready; });
  set('#mfWifiAdd', el => { el.hidden = !host || room.mode !== 'wifi-host' || ready; el.disabled = !!room.pairing; });
  const showCode = !!code && host && !ready;
  set('#mfInviteRow', el => { el.hidden = !showCode; });
  set('#mfInvite', el => { if (code) { el.href = inviteLink(code); el.textContent = el.href; } });
  set('#mfCodeShow', el => { el.hidden = !showCode; el.textContent = code ? 'Room code: ' + code.toUpperCase() : ''; });
}

/** The friend left or the room closed: a game in play stops and goes back to the friend card.
 * A player looking at the final result keeps it; Play again opens the friend card. */
function friendGone(rt, F) {
  const g = F.g;
  if (rt.game !== g) return;
  if (g.friendLobby) { paintRoom(rt, F); return; }
  if (g.friendMatch && !g.finished) openFriends(rt, g, F.D);
}

function onEvent(rt, F, data) {
  const g = F.g;
  if (rt.game !== g || !data) return;
  const host = !!F.room.host;
  if (data.t === 'start' && !host) {
    const settings = readMoonStart(data);
    // A start for this screen only while it waits on the friend card or looks at a result.
    if (settings && F.room.players?.length === 2 && (g.friendLobby || g.finished)) startMatch(rt, g, settings, false);
    return;
  }
  const fm = g.friendMatch;
  if (!fm) return;
  if (data.t === 'tally') {
    const got = readMoonTally(data);
    if (!got || got.m !== fm.m) return;
    // Numbers only go up during a game: an older tally arriving late is skipped.
    if (got.tally.shots < fm.theirs.shots) return;
    fm.theirs = got.tally;
    if (got.done) fm.theirDone = true;
    if (host) {
      if (fm.over) sendOver(F, fm); // the friend missed the result: send it again
      else if (fm.mineDone && fm.theirDone) hostOver(rt, g);
    }
    paintHud(rt, g);
  } else if (data.t === 'over' && !host) {
    const over = readMoonOver(data);
    if (!over || over.m !== fm.m || fm.shown) return;
    fm.over = over;
    endMine(rt, g);
    showResult(rt, g, mirrorMoonOver(over));
  }
}

/** Both screens start the same game: the same court, the same spots, a 3-second count-in, then 2:00. */
function startMatch(rt, g, { m, level }, host) {
  if (rt.game !== g) return;
  clearTimeout(rt.moonWait);
  g.friendLobby = false;
  g.finished = false;
  g.buzzer = false;
  g.asking = '';
  g.pendingAsk = '';
  g.phase = 'play';
  g.shootout = 'friend';
  g.level = level;
  g.world = worldOf(level);
  g.run = createShootout({ ask: false, seconds: FRIEND_SECONDS });
  const spots = spotRun(m, level);
  g.spot = spots.first;
  g.friendMatch = {
    m, level, host, spots, startedAt: performance.now() + COUNT_IN_MS,
    theirs: readTallyRow(packTally({})), theirDone: false, mineDone: false, over: null, shown: false,
  };
  g.prompt = 'Score more than your friend in 2 minutes.';
  rt.renderGame();
}

function sendTally(rt, g, done = false) {
  const fm = g.friendMatch;
  rt.moonFriends?.net.send('tally', { m: fm.m, n: packTally(g.run.state), done: done ? 1 : 0 });
}

function paintHud(rt, g) {
  const fm = g.friendMatch;
  if (!fm || !g.run) return;
  const s = g.run.state, theirs = fm.theirs.score;
  const left = fm.mineDone ? 0 : friendClock(fm.startedAt, performance.now());
  rt.lunarCourt?.setHud([
    { label: 'Time', value: clockText(left), hot: left <= 10 },
    { label: 'You', value: s.score, hot: s.score > theirs },
    { label: 'Friend', value: theirs, hot: theirs > s.score },
    { label: 'Streak', value: `${s.mult}×`, hot: s.mult >= 3 },
  ]);
  const tally = $('#moonTally');
  if (tally) tally.textContent = `${clockText(left)} · You ${s.score} · Friend ${theirs}`;
}

/** Mount the court for a friend game (or mount it again after the app redraws the screen). */
export function startFriendCourt(rt, g, D) {
  const fm = g.friendMatch;
  if (!fm || rt.game !== g || g.finished) return;
  friendsFor(rt, g, D);
  clearInterval(rt.moonTick);
  clearTimeout(rt.moonWait);
  const run = g.run;
  const feedback = line => { const el = $('#feedback'); if (el) el.textContent = line; };
  if (fm.mineDone) { waitForResult(rt, g); return; }
  // The screen was redrawn after the buzzer, while the last ball was in the air: that ball is gone.
  if (g.buzzer) { endMine(rt, g); return; }
  let counting = performance.now() < fm.startedAt;
  const court = rt.lunarCourt = D.mountLunar($('#arcade'), {
    body: g.world,
    aim: true,
    learn: false,
    picker: false,
    dial: false,
    hud: true,
    motion: g.level >= 3 ? 'trick' : g.level >= 2 ? 'sway' : 'still',
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    sound: false,
    reset: false,
    aimToggle: false,
    keys: false,
    fast: true,
    // Both players get the same spots, ball by ball, from the shared seed.
    spot: g.spot,
    nextSpot: prev => (g.spot = fm.spots.next(prev)),
    court: true,
    zones: SHOOTOUT.zones,
    valueOf: x => shotValue(x),
    fit: 340,
    locked: counting || g.buzzer,
    lockedHint: g.buzzer ? 'Time' : 'Get ready',
    onShot() {
      if (rt.game !== g || g.finished) return;
      run.shoot();
      D.sfx?.('whoosh');
      sendTally(rt, g);
      paintHud(rt, g);
    },
    onSwish(info) {
      if (rt.game !== g || g.finished || fm.mineDone) return;
      const late = run.state.left <= 0;
      const r = run.make({ x: info?.spot, clean: !!info?.clean, late });
      const why = late ? 'Buzzer beater!' : info?.clean ? 'Swish!' : info?.bank ? 'Off the glass!' : 'Nice shot!';
      feedback(`${why} +${r.points}.${r.mult >= 3 ? ` ${r.mult}× streak.` : ''}`);
      D.sfx?.('swish');
      const now = run.state.mult;
      if (late || (r.mult < 5 && now >= 5) || (r.mult < SHOOTOUT.maxMult && now >= SHOOTOUT.maxMult)) setTimeout(() => D.sfx?.('powerup'), 180);
      else if (now >= 3 && now > r.mult) setTimeout(() => D.sfx?.('sparkle'), 180);
      sendTally(rt, g);
      paintHud(rt, g);
    },
    onBrick() {
      if (rt.game !== g || g.finished || fm.mineDone) return;
      const r = run.miss();
      D.sfx?.('drop');
      feedback(r.lost > 1 ? 'Missed. Back to 1×.' : 'Missed. Try the next spot.');
      sendTally(rt, g);
      paintHud(rt, g);
    },
    onReady() {
      queueMicrotask(() => { if (g.buzzer && rt.game === g) endMine(rt, g); });
    }
  });
  paintHud(rt, g);
  let said = 0;
  // The shared clock runs on time since the start, so it never pauses: a hidden screen still loses time,
  // the same as a friend who looks away. Both players get the same 2 minutes.
  rt.moonTick = setInterval(() => {
    if (rt.game !== g || g.finished) { clearInterval(rt.moonTick); return; }
    const now = performance.now();
    if (counting) {
      const n = Math.ceil((fm.startedAt - now) / 1000);
      if (n > 0) {
        if (n !== said) { said = n; feedback(`${n}…`); }
      } else {
        counting = false;
        rt.releaseListen?.();
        court.unlock();
        feedback('Go! Shoot!');
        rt.say?.('Go!');
        D.sfx?.('sparkle');
      }
    }
    const left = friendClock(fm.startedAt, now);
    const before = run.state.left;
    run.tick(Math.max(0, before - left));
    if (before > 10 && left <= 10) rt.say?.('Ten seconds left!');
    if (left <= 0 && !g.buzzer) friendBuzzer(rt, g);
    paintHud(rt, g);
  }, 200);
  if (counting) feedback('Get ready…');
}

function friendBuzzer(rt, g) {
  g.buzzer = true;
  rt.lunarCourt?.lock({ soft: true });
  rt.moonFriends?.D?.sfx?.('bell');
  const el = $('#feedback');
  if (el) el.textContent = 'Buzzer!';
  if (!rt.lunarCourt?.busy) { endMine(rt, g); return; }
  // A ball let go before the buzzer still counts if it drops. Wait for it, but not forever.
  clearTimeout(rt.moonWait);
  rt.moonWait = setTimeout(() => endMine(rt, g), 4000);
}

/** This player's 2 minutes are over and the last ball has landed. */
function endMine(rt, g) {
  const fm = g.friendMatch;
  if (!fm || fm.mineDone || rt.game !== g) return;
  fm.mineDone = true;
  g.buzzer = true;
  clearTimeout(rt.moonWait);
  g.run.end();
  sendTally(rt, g, true);
  fm.doneAt = performance.now();
  if (fm.host && fm.theirDone) { hostOver(rt, g); return; }
  waitForResult(rt, g);
}

/** Waiting for the friend's last ball (host) or for the host's result (guest). */
function waitForResult(rt, g) {
  const fm = g.friendMatch;
  if (fm.shown) return;
  rt.lunarCourt?.lock();
  const el = $('#feedback');
  if (el) el.textContent = 'Time! Waiting for your friend…';
  paintHud(rt, g);
  clearInterval(rt.moonTick);
  rt.moonTick = setInterval(() => {
    if (rt.game !== g || fm.shown) { clearInterval(rt.moonTick); return; }
    const waited = performance.now() - fm.doneAt;
    if (fm.host) {
      if (fm.theirDone || waited >= HOST_WAIT_MS) hostOver(rt, g);
      return;
    }
    // The guest says it is done again until the result comes, in case a message was lost.
    sendTally(rt, g, true);
    // No result from the host: show the numbers this screen has, so the game still ends.
    if (waited >= GUEST_WAIT_MS) {
      const mine = g.run.state;
      showResult(rt, g, { winner: moonWinner(mine, fm.theirs), stats: [readTallyRow(packTally(mine)), fm.theirs] });
    }
  }, RESEND_MS);
}

function sendOver(F, fm) {
  F.net.send('over', fm.over);
}

/** The host decides the result from both players' numbers and sends it to the friend. */
function hostOver(rt, g) {
  const fm = g.friendMatch;
  if (!fm || fm.over || rt.game !== g) return;
  fm.over = packMoonOver(fm.m, g.run.state, fm.theirs);
  if (rt.moonFriends) sendOver(rt.moonFriends, fm);
  const over = readMoonOver({ t: 'over', ...fm.over });
  showResult(rt, g, over || { winner: fm.over.winner, stats: [readTallyRow(fm.over.stats[0]), fm.theirs] });
}

/** The result screen, the same on both devices: who won, and "You vs Friend" side by side. */
function showResult(rt, g, view) {
  const fm = g.friendMatch;
  if (!fm || fm.shown || rt.game !== g) return;
  fm.shown = true;
  g.finished = true;
  clearInterval(rt.moonTick);
  clearTimeout(rt.moonWait);
  rt.releaseListen?.();
  rt.leavePlayFullscreen?.();
  rt.stopLunar?.();
  const D = rt.moonFriends?.D;
  const esc = s => D?.esc ? D.esc(s) : String(s);
  const [mine, theirs] = view.stats;
  const title = resultLine(view.winner, mine.score, theirs.score);
  const rows = versusRows(mine, theirs);
  const card = '<table class="moon-versus" aria-label="You and your friend"><thead><tr><th scope="col"><span class="sr-only">Stat</span></th><th scope="col">You</th><th scope="col">Friend</th></tr></thead><tbody>'
    + `<tr class="moon-versus-score"><th scope="row">Score</th><td>${mine.score}</td><td>${theirs.score}</td></tr>`
    + rows.map(r => `<tr><th scope="row"><span aria-hidden="true">${esc(r.icon)}</span> ${esc(r.label)}</th><td>${esc(r.you)}</td><td>${esc(r.friend)}</td></tr>`).join('')
    + '</tbody></table>';
  const icon = view.winner === TIE ? '🤝' : view.winner === 0 ? '🏆' : '🌙';
  const left = rt.moonFriends?.leftNote ? `<p class="hint">${esc(rt.moonFriends.leftNote)}</p>` : '';
  $('#app').innerHTML = `<section class="playarea"><div class="result-star" aria-hidden="true">${icon}</div><h1>${esc(title)}</h1>${card}${left}<p class="hint">Friend games have no questions or stars.</p><button class="primary" id="again">Play again</button> <button class="quiet" id="all">Choose a game</button></section>`;
  if (view.winner !== 1) D?.sfx?.('powerup');
  $('#again').onclick = () => openFriends(rt, g, D);
  $('#all').onclick = () => { rt.moonFriends?.close(); rt.home(); };
  rt.say?.(title);
  rt.focusHeading?.();
}
