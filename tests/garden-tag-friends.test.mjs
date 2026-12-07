import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP, groupCapacity, makeGroupRoom, readGroup } from '../lib/group-room.mjs';
import { makeRun } from '../sidecars/garden-tag/logic.mjs';
import { packTagSnapshot, readTagInput, readTagSnapshot, readTagStart } from '../sidecars/garden-tag/friends.mjs';

const msg = data => ({ t: GROUP, type: 'event', data });
const peer = room => {
  const inbox = [];
  const connection = { send(value) { inbox.push(value); } };
  assert.equal(room.attach(connection), true);
  return { inbox, send: data => room.receive(connection, msg(data)), disconnect: () => room.detach(connection) };
};

test('Garden Tag room accepts exactly two players, and only the host can publish outcomes', () => {
  let now = 1000;
  const room = makeGroupRoom({ game: 'garden-tag', now: () => now });
  assert.equal(groupCapacity('garden-tag'), 2);
  const host = peer(room), guest = peer(room);
  const third = { send(value) { assert.equal(value.reason, 'full'); } };
  assert.equal(room.attach(third), false);
  assert.equal(host.inbox[0].game, 'garden-tag');
  assert.deepEqual(host.inbox.at(-1).players.map(p => p.seat), [0, 1]);

  guest.send({ t: 'start', mode: 1, seed: 22 });
  guest.send({ t: 'snap', p: [] });
  guest.send({ t: 'over', winner: 1 });
  assert.equal(host.inbox.some(x => x.type === 'event'), false, 'guests cannot declare state or results');

  host.send({ t: 'input', x: 1, z: 0, jump: false });
  assert.equal(guest.inbox.some(x => x.type === 'event'), false, 'host cannot impersonate guest input');
  guest.send({ t: 'input', x: 1, z: 0, jump: true });
  assert.equal(host.inbox.at(-1).data.t, 'input');
  assert.equal(host.inbox.at(-1).data.jump, true);
  now += 50;
  guest.send({ t: 'input', x: Infinity, z: 0, jump: false });
  assert.equal(host.inbox.at(-1).data.jump, true, 'invalid motion never reaches the host');
  host.send({ t: 'start', mode: 2, seed: 7 });
  assert.equal(guest.inbox.at(-1).data.mode, 2);
  now += 50;
  host.send({ t: 'snap', ...packTagSnapshot(makeRun(2, false, true, 7)) });
  assert.equal(guest.inbox.at(-1).data.t, 'snap');
  host.send({ t: 'over', winner: 0 });
  assert.equal(guest.inbox.at(-1).data.winner, 0);

  guest.disconnect();
  assert.equal(host.inbox.at(-1).type, 'roster');
  room.close();
});

test('Garden Tag snapshots preserve physics and power-ups, reject malformed state', () => {
  const run = makeRun(3, false, true, 123);
  run.players[0].x = -4.53;
  run.players[0].free = 12.35;
  run.players[1].boost = 3.5;
  run.gifts[0].power = 'shield';
  run.gifts[0].back = 5.1;
  const data = packTagSnapshot(run);
  assert.ok(JSON.stringify(msg(data)).length < 2048, 'fits the shared room payload limit');
  assert.deepEqual(readTagSnapshot(data).players[0].x, -4.53);
  assert.equal(readTagSnapshot(data).gifts[0].power, 'shield');
  assert.equal(readTagSnapshot({ ...data, p: [[...data.p[0].slice(0, 4), Infinity, ...data.p[0].slice(5)], data.p[1]] }), null);
  assert.equal(readTagSnapshot({ ...data, g: [[0, '__proto__'], ...data.g.slice(1)] }), null);
  assert.equal(readTagSnapshot({ ...data, clock: -1 }), null);
  assert.equal(readGroup(JSON.stringify(msg(data)))?.type, 'event');
});

test('Guest controls and start messages require bounded values', () => {
  assert.deepEqual(readTagInput({ t: 'input', x: .5, z: -1, jump: false }), { x: .5, z: -1, jump: false });
  assert.equal(readTagInput({ t: 'input', x: 100, z: 0, jump: false }), null);
  assert.equal(readTagInput({ t: 'input', x: 0, z: 0, jump: 'yes' }), null);
  assert.deepEqual(readTagStart({ t: 'start', mode: 2, seed: 0 }), { mode: 2, seed: 0 });
  assert.equal(readTagStart({ t: 'start', mode: 4, seed: 1 }), null);
  assert.equal(readTagStart({ t: 'start', mode: 2, seed: -1 }), null);
});
